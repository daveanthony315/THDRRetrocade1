import { unzipSync } from 'fflate';
import {
  BiosEntry,
  computeSha256Hex,
  deriveGameTitle,
  GameEntry,
  getFileExtension,
  SystemId,
} from '../domain/game';
import { isCoreRunnable } from '../emulation/emulatorCore';
import {
  base64ToArrayBuffer,
  ClassicArcadeStorage,
  NativeSafImportResult,
} from '../platform/androidBridge';
import {
  classifyBiosCandidate,
  detectWithZipInspection,
  PS1_BIOS_EXPECTED_SIZE,
} from './gameRepository';

export type StagedCandidateStatus = 'ready' | 'duplicate' | 'unsupported';
export type StagedTargetKind = 'rom' | 'bios';

export interface StagedRomCandidate {
  id: string;
  fileName: string;
  title: string;
  sourcePath: string;
  folderGroup: string;
  extension: string;
  sizeBytes: number;
  sha256: string;
  targetKind: StagedTargetKind;
  detectedSystemId: SystemId | null;
  overrideSystemId: SystemId | null;
  headerSummary: string;
  status: StagedCandidateStatus;
  reason?: string;
  selected: boolean;
  file?: File;
  nativeStoragePath?: string;
  extractedFromZip?: string;
  archiveRoot?: string;
  nestingDepth?: number;
  biosModel?: string;
  biosRegion?: string;
  biosStatus?: BiosEntry['status'];
  canToggleBiosMode?: boolean;
}

export interface SkippedArchiveEntry {
  id: string;
  fileName: string;
  sourcePath: string;
  sizeBytes: number;
  reason: string;
  archiveRoot: string;
}

export interface ScanSourceItem {
  file: File;
  sourcePath?: string;
  nativeStoragePath?: string;
}

export interface ScanProgressUpdate {
  done: number;
  total: number;
  label?: string;
  unpackedZips: number;
  romCount: number;
  biosCount: number;
}

export interface ScanBatchResult {
  candidates: StagedRomCandidate[];
  skippedEntries: SkippedArchiveEntry[];
  warnings: string[];
  unpackedZipCount: number;
  romCount: number;
  biosCount: number;
}

// Guardrails against malformed/oversized ZIP archives (zip bombs & memory exhaustion on Android WebView)
export const MAX_ZIP_NESTING_DEPTH = 3;
export const MAX_ZIP_ARCHIVE_BYTES = 128 * 1024 * 1024; // 128 MB compressed archive cap
export const MAX_ZIP_UNPACKED_TOTAL_BYTES = 128 * 1024 * 1024; // 128 MB cumulative unpacked cap
export const MAX_ZIP_SINGLE_ENTRY_BYTES = 64 * 1024 * 1024; // 64 MB single extracted entry cap
export const MAX_ZIP_ENTRIES = 300;

const CONSOLE_ROM_EXTENSIONS = new Set([
  '.nes',
  '.unf',
  '.fds',
  '.sfc',
  '.smc',
  '.fig',
  '.swc',
  '.md',
  '.gen',
  '.smd',
  '.sms',
  '.gg',
  '.gb',
  '.gbc',
  '.gba',
  '.a26',
  '.2600',
  '.a52',
  '.5200',
  '.car',
  '.a78',
  '.7800',
  '.lnx',
  '.lyx',
  '.o',
  '.dsk',
  '.cdt',
  '.sna',
  '.cpr',
  '.ngc',
  '.ngp',
  '.npc',
  '.pce',
  '.sgx',
  '.cue',
  '.chd',
  '.iso',
  '.pbp',
]);

const BIOS_CANDIDATE_EXTENSIONS = new Set(['.bin', '.rom']);
const ARCADE_BIOS_ARCHIVE_NAMES = new Set(['neogeo.zip', 'pgm.zip']);

// Obvious artwork/docs/metadata files commonly found inside ROM folders (e.g., emudeck-homebrew-main)
const NON_GAME_SKIP_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.bmp',
  '.ico',
  '.json',
  '.txt',
  '.nfo',
  '.xml',
  '.yml',
  '.yaml',
  '.html',
  '.htm',
  '.css',
  '.js',
  '.ts',
  '.pdf',
  '.csv',
  '.ini',
  '.cfg',
  '.sh',
  '.bat',
  '.ps1',
  '.gitignore',
  '.gitattributes',
  '.license',
]);

function isMarkdownDocFile(fileName: string, sizeBytes: number): boolean {
  const lower = fileName.toLowerCase();
  if (!lower.endsWith('.md')) return false;
  if (
    /^(readme|license|changelog|contributing|security|code_of_conduct|notice|authors|credits)\.md$/i.test(
      lower,
    )
  ) {
    return true;
  }
  // Sega Genesis ROMs are at least 16 KB; tiny .md files are docs
  return sizeBytes < 16384;
}

function isZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function isJunkPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, '/');
  if (normalized.endsWith('/')) return true;
  if (normalized.includes('..') || normalized.startsWith('/')) return true;
  const parts = normalized.split('/');
  return parts.some(
    (part) =>
      part === '__MACOSX' ||
      part.startsWith('.') ||
      part.startsWith('._') ||
      part.toLowerCase() === 'thumbs.db' ||
      part.toLowerCase() === 'desktop.ini',
  );
}

function baseFileName(filePath: string): string {
  const clean = filePath.replace(/\\/g, '/');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function computeFolderGroup(sourcePath: string, archiveRoot?: string): string {
  const normalized = sourcePath.replace(/\\/g, '/').replace(/\s*→\s*/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 1) {
    return archiveRoot || 'Selected Files';
  }
  return parts.slice(0, -1).join(' / ');
}

function isLikelyBiosEntryMeta(entryPath: string, originalSize: number): boolean {
  const name = baseFileName(entryPath);
  const lowerName = name.toLowerCase();
  if (ARCADE_BIOS_ARCHIVE_NAMES.has(lowerName) && originalSize > 0) {
    return true;
  }

  const ext = getFileExtension(name);
  if (!BIOS_CANDIDATE_EXTENSIONS.has(ext)) return false;

  const lowerPath = entryPath.toLowerCase().replace(/\\/g, '/');
  const hasBiosFolder = /(^|\/)(bios|firmware|system)(\/|$)/i.test(lowerPath);
  const hasBiosName =
    /scph[-_]?\d{4}/i.test(lowerName) ||
    /(^|[^a-z])(psx|ps1|psone|playstation).*bios/i.test(lowerName) ||
    /^bios.*\.(bin|rom)$/i.test(lowerName);

  if (originalSize === PS1_BIOS_EXPECTED_SIZE) return true;
  return hasBiosFolder || hasBiosName;
}

function hasArcadeFolderHint(pathHint: string): boolean {
  return /(^|\/)(arcade|mame|fbneo|fba|neogeo|cps1|cps2|cps3)(\/|$)/i.test(
    pathHint.replace(/\\/g, '/'),
  );
}

export function getEffectiveSystemId(
  candidate: StagedRomCandidate,
): SystemId | null {
  return candidate.overrideSystemId ?? candidate.detectedSystemId;
}

export function isCandidatePlayable(candidate: StagedRomCandidate): boolean {
  if (candidate.targetKind === 'bios') return false;
  const sys = getEffectiveSystemId(candidate);
  return sys !== null && isCoreRunnable(sys);
}

interface UnpackBudget {
  totalEntries: number;
  totalUnpackedBytes: number;
  unpackedZips: number;
  warnings: string[];
  skippedEntries: SkippedArchiveEntry[];
  limitWarned: boolean;
}

interface ExtractedArchiveItem {
  file: File;
  sourcePath: string;
  archiveRoot: string;
  nestingDepth: number;
  extractedFromZip: string;
}

/**
 * Recursively inspects and unpacks a ZIP archive containing subfolders, console ROMs,
 * PlayStation BIOS images, and nested ZIP files (up to MAX_ZIP_NESTING_DEPTH levels),
 * while keeping multi-chip Arcade/MAME romset ZIPs intact.
 */
export function unpackZipArchiveRecursively(
  zipFileName: string,
  bytes: Uint8Array,
  options: {
    archiveRoot?: string;
    breadcrumbPrefix?: string;
    depth?: number;
    budget?: UnpackBudget;
    preserveSingleConsoleZip?: boolean;
  } = {},
): {
  mode: 'unpacked' | 'keep_intact';
  extracted: ExtractedArchiveItem[];
  skippedEntries: SkippedArchiveEntry[];
  warnings: string[];
  unpackedZipCount: number;
} {
  const archiveRoot = options.archiveRoot || zipFileName;
  const breadcrumbPrefix = options.breadcrumbPrefix || zipFileName;
  const depth = options.depth ?? 1;
  const budget: UnpackBudget = options.budget ?? {
    totalEntries: 0,
    totalUnpackedBytes: 0,
    unpackedZips: 0,
    warnings: [],
    skippedEntries: [],
    limitWarned: false,
  };

  if (!isZipSignature(bytes)) {
    return {
      mode: 'keep_intact',
      extracted: [],
      skippedEntries: budget.skippedEntries,
      warnings: budget.warnings,
      unpackedZipCount: budget.unpackedZips,
    };
  }

  if (bytes.byteLength > MAX_ZIP_ARCHIVE_BYTES) {
    budget.warnings.push(
      `"${zipFileName}" exceeds the 128 MB in-app ZIP unpacking cap and will be inspected as a single archive.`,
    );
    return {
      mode: 'keep_intact',
      extracted: [],
      skippedEntries: budget.skippedEntries,
      warnings: budget.warnings,
      unpackedZipCount: budget.unpackedZips,
    };
  }

  // Pass 1: inspect directory entries cheaply without decompressing payload bytes
  interface EntryMeta {
    name: string;
    originalSize: number;
    kind: 'console_rom' | 'bios_bin' | 'nested_zip' | 'other';
  }
  const metas: EntryMeta[] = [];
  const allowedToExtract = new Set<string>();

  try {
    unzipSync(bytes, {
      filter(file) {
        if (isJunkPath(file.name)) return false;
        const ext = getFileExtension(file.name);
        let kind: EntryMeta['kind'] = 'other';
        if (
          CONSOLE_ROM_EXTENSIONS.has(ext) &&
          !isMarkdownDocFile(file.name, file.originalSize)
        ) {
          kind = 'console_rom';
        } else if (ext === '.zip') {
          kind = 'nested_zip';
        } else if (isLikelyBiosEntryMeta(file.name, file.originalSize)) {
          kind = 'bios_bin';
        }
        metas.push({
          name: file.name,
          originalSize: file.originalSize,
          kind,
        });
        return false; // Metadata pass only
      },
    });
  } catch {
    budget.warnings.push(
      `Could not open "${zipFileName}" — it may be corrupted or password-protected.`,
    );
    return {
      mode: 'keep_intact',
      extracted: [],
      skippedEntries: budget.skippedEntries,
      warnings: budget.warnings,
      unpackedZipCount: budget.unpackedZips,
    };
  }

  const consoleMetas = metas.filter((m) => m.kind === 'console_rom');
  const biosMetas = metas.filter((m) => m.kind === 'bios_bin');
  const nestedZipMetas = metas.filter((m) => m.kind === 'nested_zip');
  const otherMetas = metas.filter((m) => m.kind === 'other');

  // Protect multi-chip Arcade/MAME/FBNeo romsets:
  // If there are NO console ROMs, NO BIOS files, and NO nested ZIPs, keep the ZIP intact!
  const hasUnpackableTargets =
    consoleMetas.length > 0 || biosMetas.length > 0 || nestedZipMetas.length > 0;

  if (!hasUnpackableTargets) {
    return {
      mode: 'keep_intact',
      extracted: [],
      skippedEntries: budget.skippedEntries,
      warnings: budget.warnings,
      unpackedZipCount: budget.unpackedZips,
    };
  }

  // If caller asked to keep single-ROM archives intact (legacy pack check)
  if (
    options.preserveSingleConsoleZip &&
    consoleMetas.length < 2 &&
    biosMetas.length === 0 &&
    nestedZipMetas.length === 0
  ) {
    return {
      mode: 'keep_intact',
      extracted: [],
      skippedEntries: budget.skippedEntries,
      warnings: budget.warnings,
      unpackedZipCount: budget.unpackedZips,
    };
  }

  // If this ZIP lives inside an arcade/mame/fbneo/cps1/cps2/cps3 folder and only contains chip dumps (not 512KB PS1 BIOS)
  if (
    hasArcadeFolderHint(breadcrumbPrefix) &&
    consoleMetas.length === 0 &&
    nestedZipMetas.length === 0 &&
    biosMetas.every((b) => b.originalSize !== PS1_BIOS_EXPECTED_SIZE)
  ) {
    return {
      mode: 'keep_intact',
      extracted: [],
      skippedEntries: budget.skippedEntries,
      warnings: budget.warnings,
      unpackedZipCount: budget.unpackedZips,
    };
  }

  // Record non-game files inside this ZIP for transparent archive preview
  for (const other of otherMetas) {
    if (budget.skippedEntries.length < 200) {
      budget.skippedEntries.push({
        id: `skip_${crypto.randomUUID()}`,
        fileName: baseFileName(other.name),
        sourcePath: `${breadcrumbPrefix} → ${other.name}`,
        sizeBytes: other.originalSize,
        reason: 'Non-ROM / non-BIOS archive file',
        archiveRoot,
      });
    }
  }

  // Decide which entries fit within safety limits
  const targets = [...consoleMetas, ...biosMetas, ...nestedZipMetas];
  for (const target of targets) {
    if (target.originalSize > MAX_ZIP_SINGLE_ENTRY_BYTES) {
      budget.skippedEntries.push({
        id: `skip_${crypto.randomUUID()}`,
        fileName: baseFileName(target.name),
        sourcePath: `${breadcrumbPrefix} → ${target.name}`,
        sizeBytes: target.originalSize,
        reason: 'Exceeds 64 MB single-file unpacking cap',
        archiveRoot,
      });
      continue;
    }
    if (budget.totalEntries >= MAX_ZIP_ENTRIES) {
      if (!budget.limitWarned) {
        budget.limitWarned = true;
        budget.warnings.push(
          `Reached the ${MAX_ZIP_ENTRIES}-file safety limit while unpacking "${archiveRoot}". Remaining archive entries were skipped.`,
        );
      }
      continue;
    }
    if (budget.totalUnpackedBytes + target.originalSize > MAX_ZIP_UNPACKED_TOTAL_BYTES) {
      if (!budget.limitWarned) {
        budget.limitWarned = true;
        budget.warnings.push(
          `Reached the 128 MB unpacked memory cap for "${archiveRoot}". Split larger packs into smaller ZIPs if needed.`,
        );
      }
      budget.skippedEntries.push({
        id: `skip_${crypto.randomUUID()}`,
        fileName: baseFileName(target.name),
        sourcePath: `${breadcrumbPrefix} → ${target.name}`,
        sizeBytes: target.originalSize,
        reason: 'Skipped after 128 MB cumulative archive cap',
        archiveRoot,
      });
      continue;
    }
    budget.totalEntries++;
    budget.totalUnpackedBytes += target.originalSize;
    allowedToExtract.add(target.name);
  }

  if (allowedToExtract.size === 0) {
    return {
      mode: 'unpacked',
      extracted: [],
      skippedEntries: budget.skippedEntries,
      warnings: budget.warnings,
      unpackedZipCount: budget.unpackedZips,
    };
  }

  // Pass 2: actually decompress only the approved entries
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(bytes, {
      filter(file) {
        return allowedToExtract.has(file.name);
      },
    });
  } catch {
    budget.warnings.push(
      `Failed while decompressing entries inside "${zipFileName}".`,
    );
    return {
      mode: 'keep_intact',
      extracted: [],
      skippedEntries: budget.skippedEntries,
      warnings: budget.warnings,
      unpackedZipCount: budget.unpackedZips,
    };
  }

  budget.unpackedZips++;
  const extracted: ExtractedArchiveItem[] = [];

  for (const [innerPath, data] of Object.entries(unzipped)) {
    if (isJunkPath(innerPath) || data.byteLength === 0) continue;
    const cleanName = baseFileName(innerPath);
    const ext = getFileExtension(cleanName);
    const fullBreadcrumb = `${breadcrumbPrefix} → ${innerPath}`;

    if (ext === '.zip' && !ARCADE_BIOS_ARCHIVE_NAMES.has(cleanName.toLowerCase())) {
      if (depth < MAX_ZIP_NESTING_DEPTH) {
        const nestedResult = unpackZipArchiveRecursively(cleanName, data, {
          archiveRoot,
          breadcrumbPrefix: fullBreadcrumb,
          depth: depth + 1,
          budget,
        });
        if (nestedResult.mode === 'unpacked') {
          extracted.push(...nestedResult.extracted);
          continue;
        }
        // Intact Arcade romset inside the folder -> stage the inner .zip as an Arcade candidate!
      } else {
        budget.warnings.push(
          `Skipped unpacking "${cleanName}" (nested deeper than ${MAX_ZIP_NESTING_DEPTH} ZIP levels) — staged as an archive.`,
        );
      }
    }

    const copied = new Uint8Array(data.byteLength);
    copied.set(data);
    const file = new File([copied.buffer], cleanName, {
      type: 'application/octet-stream',
    });
    extracted.push({
      file,
      sourcePath: fullBreadcrumb,
      archiveRoot,
      nestingDepth: depth,
      extractedFromZip: archiveRoot,
    });
  }

  return {
    mode: 'unpacked',
    extracted,
    skippedEntries: budget.skippedEntries,
    warnings: budget.warnings,
    unpackedZipCount: budget.unpackedZips,
  };
}

/**
 * Backward-compatible helper for inspecting a ZIP for multi-ROM packs.
 */
export function inspectZipForMultiRomPack(
  zipFileName: string,
  bytes: Uint8Array,
): {
  mode: 'multi_rom_pack' | 'keep_intact';
  extracted: Array<{ file: File; innerPath: string }>;
  warning?: string;
} {
  const res = unpackZipArchiveRecursively(zipFileName, bytes, {
    preserveSingleConsoleZip: true,
  });
  if (res.mode !== 'unpacked' || res.extracted.length === 0) {
    return {
      mode: 'keep_intact',
      extracted: [],
      warning: res.warnings[0],
    };
  }
  return {
    mode: 'multi_rom_pack',
    extracted: res.extracted.map((item) => ({
      file: item.file,
      innerPath: item.sourcePath.replace(`${zipFileName} → `, ''),
    })),
    warning: res.warnings[0],
  };
}

/**
 * Scans a list of local Files (from file picker, folder picker, Unzip Folder picker, or drag-and-drop),
 * recursively unpacks zipped folders and nested ZIPs, classifies ROMs and BIOS files,
 * and checks SHA-256 duplicates against both the Game Library and BIOS Vault.
 */
export async function scanFilesForInstall(
  items: ScanSourceItem[],
  existingGames: GameEntry[],
  alreadyStagedHashes: Set<string> = new Set(),
  onProgress?: (update: ScanProgressUpdate) => void,
  existingBios: BiosEntry[] = [],
): Promise<ScanBatchResult> {
  const existingRomHashes = new Set<string>([
    ...existingGames.map((g) => g.sha256),
    ...alreadyStagedHashes,
  ]);
  const existingBiosHashes = new Set<string>([
    ...existingBios.map((b) => b.sha256),
    ...alreadyStagedHashes,
  ]);

  const candidates: StagedRomCandidate[] = [];
  const skippedEntries: SkippedArchiveEntry[] = [];
  const warnings: string[] = [];
  let unpackedZipCount = 0;
  let romCount = 0;
  let biosCount = 0;

  // Filter out obvious macOS/hidden junk files from folder picks
  const cleanedItems = items.filter((item) => {
    const itemPath =
      item.sourcePath || item.file.webkitRelativePath || item.file.name;
    return !isJunkPath(itemPath);
  });

  const total = cleanedItems.length;
  let processed = 0;

  const pushSingleCandidate = async (
    file: File,
    sourcePath: string,
    nativeStoragePath?: string,
    extractedFromZip?: string,
    archiveRoot?: string,
    nestingDepth?: number,
  ) => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const sha256 = await computeSha256Hex(buffer);
    const ext = getFileExtension(file.name);
    const folderGroup = computeFolderGroup(sourcePath, archiveRoot);

    // 1. Check whether this file is a System BIOS image (e.g. PlayStation 512 KB BIOS)
    const biosMatch = classifyBiosCandidate(
      file.name,
      file.size,
      sha256,
      sourcePath,
    );

    if (biosMatch) {
      if (existingBiosHashes.has(sha256)) {
        candidates.push({
          id: `stage_${crypto.randomUUID()}`,
          fileName: file.name,
          title: file.name,
          sourcePath,
          folderGroup,
          extension: ext,
          sizeBytes: file.size,
          sha256,
          targetKind: 'bios',
          detectedSystemId: biosMatch.systemId,
          overrideSystemId: null,
          headerSummary: `${biosMatch.detectedModel} · ${biosMatch.region}`,
          status: 'duplicate',
          reason: 'Already stored in your BIOS Vault (identical SHA-256 checksum).',
          selected: false,
          file,
          nativeStoragePath,
          extractedFromZip,
          archiveRoot,
          nestingDepth,
          biosModel: biosMatch.detectedModel,
          biosRegion: biosMatch.region,
          biosStatus: biosMatch.status,
          canToggleBiosMode: ext === '.bin',
        });
        return;
      }

      if (biosMatch.status === 'invalid_size') {
        candidates.push({
          id: `stage_${crypto.randomUUID()}`,
          fileName: file.name,
          title: file.name,
          sourcePath,
          folderGroup,
          extension: ext,
          sizeBytes: file.size,
          sha256,
          targetKind: 'bios',
          detectedSystemId: biosMatch.systemId,
          overrideSystemId: null,
          headerSummary: biosMatch.detectedModel,
          status: 'unsupported',
          reason: `${biosMatch.detectedModel}. PlayStation BIOS images must be exactly 524,288 bytes (512 KB).`,
          selected: false,
          file,
          nativeStoragePath,
          extractedFromZip,
          archiveRoot,
          nestingDepth,
          biosModel: biosMatch.detectedModel,
          biosRegion: biosMatch.region,
          biosStatus: biosMatch.status,
          canToggleBiosMode: ext === '.bin',
        });
        return;
      }

      existingBiosHashes.add(sha256);
      biosCount++;
      candidates.push({
        id: `stage_${crypto.randomUUID()}`,
        fileName: file.name,
        title: file.name,
        sourcePath,
        folderGroup,
        extension: ext,
        sizeBytes: file.size,
        sha256,
        targetKind: 'bios',
        detectedSystemId: biosMatch.systemId,
        overrideSystemId: null,
        headerSummary: `${biosMatch.detectedModel} · ${biosMatch.region}`,
        status: 'ready',
        selected: true,
        file,
        nativeStoragePath,
        extractedFromZip,
        archiveRoot,
        nestingDepth,
        biosModel: biosMatch.detectedModel,
        biosRegion: biosMatch.region,
        biosStatus: biosMatch.status,
        canToggleBiosMode: ext === '.bin',
      });
      return;
    }

    // 2. Otherwise inspect as a Console or Arcade ROM (passing subfolder path for auto-routing)
    const detection = detectWithZipInspection(file.name, bytes, sourcePath);

    if (existingRomHashes.has(sha256)) {
      candidates.push({
        id: `stage_${crypto.randomUUID()}`,
        fileName: file.name,
        title: deriveGameTitle(file.name),
        sourcePath,
        folderGroup,
        extension: ext,
        sizeBytes: file.size,
        sha256,
        targetKind: 'rom',
        detectedSystemId: detection?.systemId ?? null,
        overrideSystemId: null,
        headerSummary:
          detection?.headerInfo.formatLabel ?? `${ext.toUpperCase() || 'FILE'}`,
        status: 'duplicate',
        reason: 'Already in your library (identical SHA-256 checksum).',
        selected: false,
        file,
        nativeStoragePath,
        extractedFromZip,
        archiveRoot,
        nestingDepth,
        canToggleBiosMode: ext === '.bin',
      });
      return;
    }

    if (!detection) {
      candidates.push({
        id: `stage_${crypto.randomUUID()}`,
        fileName: file.name,
        title: deriveGameTitle(file.name),
        sourcePath,
        folderGroup,
        extension: ext,
        sizeBytes: file.size,
        sha256,
        targetKind: 'rom',
        detectedSystemId: null,
        overrideSystemId: null,
        headerSummary: ext ? `${ext.toUpperCase()} File` : 'Unknown File',
        status: 'unsupported',
        reason: `Unsupported file type (${ext || 'no extension'}). Pick a console below to force-import if valid.`,
        selected: false,
        file,
        nativeStoragePath,
        extractedFromZip,
        archiveRoot,
        nestingDepth,
      });
      return;
    }

    existingRomHashes.add(sha256);
    romCount++;
    candidates.push({
      id: `stage_${crypto.randomUUID()}`,
      fileName: file.name,
      title: deriveGameTitle(file.name),
      sourcePath,
      folderGroup,
      extension: ext,
      sizeBytes: file.size,
      sha256,
      targetKind: 'rom',
      detectedSystemId: detection.systemId,
      overrideSystemId: null,
      headerSummary: detection.headerInfo.formatLabel,
      status: 'ready',
      selected: true,
      file,
      nativeStoragePath,
      extractedFromZip,
      archiveRoot,
      nestingDepth,
      canToggleBiosMode: ext === '.bin',
    });
  };

  for (const item of cleanedItems) {
    const file = item.file;
    const relPath =
      item.sourcePath || file.webkitRelativePath || file.name;
    const ext = getFileExtension(file.name);

    const isKnownArcadeBiosZip = ARCADE_BIOS_ARCHIVE_NAMES.has(
      file.name.trim().toLowerCase(),
    );

    if (ext === '.zip' && !isKnownArcadeBiosZip) {
      onProgress?.({
        done: processed,
        total,
        label: `Unpacking ${file.name}...`,
        unpackedZips: unpackedZipCount,
        romCount,
        biosCount,
      });

      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const unpacked = unpackZipArchiveRecursively(file.name, bytes, {
        archiveRoot: file.name,
        breadcrumbPrefix: relPath,
        depth: 1,
      });

      if (unpacked.warnings.length > 0) {
        warnings.push(...unpacked.warnings);
      }
      if (unpacked.skippedEntries.length > 0) {
        skippedEntries.push(...unpacked.skippedEntries);
      }

      if (unpacked.mode === 'unpacked') {
        unpackedZipCount += unpacked.unpackedZipCount;
        for (let idx = 0; idx < unpacked.extracted.length; idx++) {
          const inner = unpacked.extracted[idx];
          await pushSingleCandidate(
            inner.file,
            inner.sourcePath,
            undefined,
            inner.extractedFromZip,
            inner.archiveRoot,
            inner.nestingDepth,
          );
          if (idx % 6 === 0) {
            onProgress?.({
              done: processed,
              total,
              label: `Inspecting ${inner.file.name} (${idx + 1}/${unpacked.extracted.length})...`,
              unpackedZips: unpackedZipCount,
              romCount,
              biosCount,
            });
            // Yield to keep mobile/desktop UI responsive during large ZIP scans
            await new Promise((r) => setTimeout(r, 0));
          }
        }
        processed++;
        onProgress?.({
          done: processed,
          total,
          label: `Finished unpacking ${file.name}`,
          unpackedZips: unpackedZipCount,
          romCount,
          biosCount,
        });
        continue;
      }
    }

    if (
      NON_GAME_SKIP_EXTENSIONS.has(ext) ||
      isMarkdownDocFile(file.name, file.size) ||
      file.name.toLowerCase() === 'license'
    ) {
      if (skippedEntries.length < 300) {
        skippedEntries.push({
          id: `skip_${crypto.randomUUID()}`,
          fileName: file.name,
          sourcePath: relPath,
          sizeBytes: file.size,
          reason: 'Metadata, artwork, or documentation file',
          archiveRoot: relPath.split('/')[0] || 'Folder',
        });
      }
      processed++;
      onProgress?.({
        done: processed,
        total,
        label: `Scanning ${file.name}...`,
        unpackedZips: unpackedZipCount,
        romCount,
        biosCount,
      });
      continue;
    }

    await pushSingleCandidate(file, relPath, item.nativeStoragePath);
    processed++;
    onProgress?.({
      done: processed,
      total,
      label: `Inspecting ${file.name}...`,
      unpackedZips: unpackedZipCount,
      romCount,
      biosCount,
    });
  }

  return {
    candidates,
    skippedEntries,
    warnings,
    unpackedZipCount,
    romCount,
    biosCount,
  };
}

/**
 * Stages files returned from Android's native Storage Access Framework
 * (multi-file picker, ZIP picker, or recursive folder tree picker) into the
 * exact same preview & review queue used on desktop.
 */
export async function stageAndroidSafResult(
  safResult: NativeSafImportResult,
  existingGames: GameEntry[],
  alreadyStagedHashes: Set<string> = new Set(),
  onProgress?: (update: ScanProgressUpdate) => void,
  existingBios: BiosEntry[] = [],
): Promise<ScanBatchResult> {
  const sourceItems: ScanSourceItem[] = [];
  const duplicateCandidates: StagedRomCandidate[] = safResult.duplicates.map(
    (d) => ({
      id: `stage_${crypto.randomUUID()}`,
      fileName: d.fileName,
      title: deriveGameTitle(d.fileName),
      sourcePath: d.sourcePath || d.fileName,
      folderGroup: computeFolderGroup(d.sourcePath || d.fileName),
      extension: getFileExtension(d.fileName),
      sizeBytes: d.sizeBytes,
      sha256: d.sha256,
      targetKind: 'rom',
      detectedSystemId: null,
      overrideSystemId: null,
      headerSummary: 'Android Private Vault',
      status: 'duplicate',
      reason: 'Already stored in Android app-private vault (identical SHA-256).',
      selected: false,
    }),
  );

  for (const item of safResult.imported) {
    try {
      const readRes = await ClassicArcadeStorage.readPrivateFile({
        relativePath: item.relativePath,
      });
      const arrayBuffer = base64ToArrayBuffer(readRes.base64Data);
      const file = new File([arrayBuffer], item.fileName, {
        type: 'application/octet-stream',
      });
      sourceItems.push({
        file,
        sourcePath: item.sourcePath || item.fileName,
        nativeStoragePath: item.relativePath,
      });
    } catch {
      // Skip unreadable file
    }
  }

  const scanned = await scanFilesForInstall(
    sourceItems,
    existingGames,
    alreadyStagedHashes,
    onProgress,
    existingBios,
  );

  return {
    candidates: [...scanned.candidates, ...duplicateCandidates],
    skippedEntries: scanned.skippedEntries,
    warnings: scanned.warnings,
    unpackedZipCount: scanned.unpackedZipCount,
    romCount: scanned.romCount,
    biosCount: scanned.biosCount,
  };
}

/**
 * Recursively collects Files from a desktop Drag & Drop DataTransfer,
 * supporting dropped folders as well as individual files and ZIP packs.
 */
export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer,
): Promise<ScanSourceItem[]> {
  const items = Array.from(dataTransfer.items || []);
  const results: ScanSourceItem[] = [];

  type WebkitEntry = {
    isFile: boolean;
    isDirectory: boolean;
    name: string;
    fullPath: string;
    file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
    createReader?: () => {
      readEntries: (
        cb: (entries: WebkitEntry[]) => void,
        err?: (e: unknown) => void,
      ) => void;
    };
  };

  const walkEntry = async (
    entry: WebkitEntry,
    depth: number,
  ): Promise<void> => {
    if (depth > 6 || results.length >= 600) return;
    if (entry.isFile && entry.file) {
      const file = await new Promise<File | null>((resolve) => {
        entry.file!(
          (f) => resolve(f),
          () => resolve(null),
        );
      });
      if (file) {
        const cleanPath = entry.fullPath.replace(/^\/+/, '') || file.name;
        results.push({ file, sourcePath: cleanPath });
      }
    } else if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      let batch: WebkitEntry[] = [];
      do {
        batch = await new Promise<WebkitEntry[]>((resolve) => {
          reader.readEntries(
            (entries) => resolve(entries),
            () => resolve([]),
          );
        });
        for (const child of batch) {
          await walkEntry(child, depth + 1);
          if (results.length >= 600) break;
        }
      } while (batch.length > 0 && results.length < 600);
    }
  };

  const entries: WebkitEntry[] = [];
  for (const item of items) {
    const maybeEntry = (
      item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntry | null }
    ).webkitGetAsEntry?.();
    if (maybeEntry) {
      entries.push(maybeEntry);
    }
  }

  if (entries.length > 0) {
    for (const entry of entries) {
      await walkEntry(entry, 0);
    }
    return results;
  }

  return Array.from(dataTransfer.files || []).map((file) => ({
    file,
    sourcePath: file.name,
  }));
}
