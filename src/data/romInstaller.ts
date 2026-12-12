import { unzipSync } from 'fflate';
import {
  computeSha256Hex,
  deriveGameTitle,
  detectSystemAndHeader,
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
import { detectWithZipInspection } from './gameRepository';

export type StagedCandidateStatus = 'ready' | 'duplicate' | 'unsupported';

export interface StagedRomCandidate {
  id: string;
  fileName: string;
  title: string;
  sourcePath: string;
  extension: string;
  sizeBytes: number;
  sha256: string;
  detectedSystemId: SystemId | null;
  overrideSystemId: SystemId | null;
  headerSummary: string;
  status: StagedCandidateStatus;
  reason?: string;
  selected: boolean;
  file?: File;
  nativeStoragePath?: string;
  extractedFromZip?: string;
}

export interface ScanSourceItem {
  file: File;
  sourcePath?: string;
  nativeStoragePath?: string;
}

export interface ScanBatchResult {
  candidates: StagedRomCandidate[];
  warnings: string[];
  unpackedZipCount: number;
}

// Guardrails against malformed/oversized ZIP archives (zip bombs & memory exhaustion)
const MAX_ZIP_ARCHIVE_BYTES = 48 * 1024 * 1024; // 48 MB compressed archive cap
const MAX_ZIP_UNPACKED_TOTAL_BYTES = 64 * 1024 * 1024; // 64 MB unpacked total cap
const MAX_ZIP_SINGLE_ENTRY_BYTES = 32 * 1024 * 1024; // 32 MB single extracted ROM cap
const MAX_ZIP_ENTRIES = 100;

const CONSOLE_ROM_EXTENSIONS = new Set([
  '.nes',
  '.sfc',
  '.smc',
  '.fig',
  '.swc',
  '.md',
  '.gen',
  '.smd',
  '.gb',
  '.gbc',
  '.gba',
  '.cue',
  '.chd',
  '.iso',
  '.pbp',
]);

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

function baseFileName(path: string): string {
  const clean = path.replace(/\\/g, '/');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function getEffectiveSystemId(
  candidate: StagedRomCandidate,
): SystemId | null {
  return candidate.overrideSystemId ?? candidate.detectedSystemId;
}

export function isCandidatePlayable(candidate: StagedRomCandidate): boolean {
  const sys = getEffectiveSystemId(candidate);
  return sys !== null && isCoreRunnable(sys);
}

/**
 * Inspects a ZIP file in memory. If it contains 2 or more distinct console ROMs
 * (e.g., an NES/SNES/GB pack), returns them as individual extracted Files.
 * Single-ROM ZIPs (like EmuDeck homebrew) and Arcade romsets are preserved intact.
 */
export function inspectZipForMultiRomPack(
  zipFileName: string,
  bytes: Uint8Array,
): {
  mode: 'multi_rom_pack' | 'keep_intact';
  extracted: Array<{ file: File; innerPath: string }>;
  warning?: string;
} {
  if (!isZipSignature(bytes)) {
    return { mode: 'keep_intact', extracted: [] };
  }
  if (bytes.byteLength > MAX_ZIP_ARCHIVE_BYTES) {
    return {
      mode: 'keep_intact',
      extracted: [],
      warning: `"${zipFileName}" exceeds the 48 MB in-app ZIP unpacking cap and will be inspected as a single archive.`,
    };
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    let seenEntries = 0;
    let totalUnpacked = 0;
    unzipped = unzipSync(bytes, {
      filter(file) {
        if (isJunkPath(file.name)) return false;
        const ext = getFileExtension(file.name);
        if (!CONSOLE_ROM_EXTENSIONS.has(ext)) return false;
        seenEntries++;
        if (seenEntries > MAX_ZIP_ENTRIES) return false;
        if (file.originalSize > MAX_ZIP_SINGLE_ENTRY_BYTES) return false;
        if (totalUnpacked + file.originalSize > MAX_ZIP_UNPACKED_TOTAL_BYTES) {
          return false;
        }
        totalUnpacked += file.originalSize;
        return true;
      },
    });
  } catch {
    return {
      mode: 'keep_intact',
      extracted: [],
      warning: `Could not unpack "${zipFileName}" — inspecting it as a single archive instead.`,
    };
  }

  const consoleEntries = Object.entries(unzipped).filter(([name, data]) => {
    if (isJunkPath(name) || data.byteLength === 0) return false;
    return CONSOLE_ROM_EXTENSIONS.has(getFileExtension(name));
  });

  // Only split into individual ROMs when the ZIP is genuinely a multi-ROM bundle (2+ console ROMs).
  // Single-ROM ZIPs (e.g., Abbaye_des_Morts.zip) and Arcade board ZIPs stay intact!
  if (consoleEntries.length < 2) {
    return { mode: 'keep_intact', extracted: [] };
  }

  const extracted = consoleEntries.map(([innerPath, data]) => {
    const cleanName = baseFileName(innerPath);
    const copied = new Uint8Array(data.byteLength);
    copied.set(data);
    const file = new File([copied.buffer], cleanName, {
      type: 'application/octet-stream',
    });
    return { file, innerPath };
  });

  return { mode: 'multi_rom_pack', extracted };
}

/**
 * Scans a list of local Files (from file picker, folder picker, ZIP picker, or drag-and-drop),
 * safely unpacks multi-ROM ZIP packs, detects consoles/headers, and checks SHA-256 duplicates.
 */
export async function scanFilesForInstall(
  items: ScanSourceItem[],
  existingGames: GameEntry[],
  alreadyStagedHashes: Set<string> = new Set(),
  onProgress?: (scanned: number, total: number) => void,
): Promise<ScanBatchResult> {
  const existingHashes = new Set<string>([
    ...existingGames.map((g) => g.sha256),
    ...alreadyStagedHashes,
  ]);
  const candidates: StagedRomCandidate[] = [];
  const warnings: string[] = [];
  let unpackedZipCount = 0;

  // Filter out obvious macOS/hidden junk files from folder picks
  const cleanedItems = items.filter((item) => {
    const path = item.sourcePath || item.file.webkitRelativePath || item.file.name;
    return !isJunkPath(path);
  });

  const total = cleanedItems.length;
  let processed = 0;

  const pushSingleCandidate = async (
    file: File,
    sourcePath: string,
    nativeStoragePath?: string,
    extractedFromZip?: string,
  ) => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const sha256 = await computeSha256Hex(buffer);
    const ext = getFileExtension(file.name);
    const detection = detectWithZipInspection(file.name, bytes);

    if (existingHashes.has(sha256)) {
      candidates.push({
        id: `stage_${crypto.randomUUID()}`,
        fileName: file.name,
        title: deriveGameTitle(file.name),
        sourcePath,
        extension: ext,
        sizeBytes: file.size,
        sha256,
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
      });
      return;
    }

    if (!detection) {
      candidates.push({
        id: `stage_${crypto.randomUUID()}`,
        fileName: file.name,
        title: deriveGameTitle(file.name),
        sourcePath,
        extension: ext,
        sizeBytes: file.size,
        sha256,
        detectedSystemId: null,
        overrideSystemId: null,
        headerSummary: ext ? `${ext.toUpperCase()} File` : 'Unknown File',
        status: 'unsupported',
        reason: `Unsupported file type (${ext || 'no extension'}). Pick a console below to force-import if valid.`,
        selected: false,
        file,
        nativeStoragePath,
        extractedFromZip,
      });
      return;
    }

    existingHashes.add(sha256);
    candidates.push({
      id: `stage_${crypto.randomUUID()}`,
      fileName: file.name,
      title: deriveGameTitle(file.name),
      sourcePath,
      extension: ext,
      sizeBytes: file.size,
      sha256,
      detectedSystemId: detection.systemId,
      overrideSystemId: null,
      headerSummary: detection.headerInfo.formatLabel,
      status: 'ready',
      selected: true,
      file,
      nativeStoragePath,
      extractedFromZip,
    });
  };

  for (const item of cleanedItems) {
    const file = item.file;
    const relPath =
      item.sourcePath || file.webkitRelativePath || file.name;
    const ext = getFileExtension(file.name);

    if (ext === '.zip') {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const packCheck = inspectZipForMultiRomPack(file.name, bytes);
      if (packCheck.warning) {
        warnings.push(packCheck.warning);
      }

      if (packCheck.mode === 'multi_rom_pack') {
        unpackedZipCount++;
        for (const inner of packCheck.extracted) {
          await pushSingleCandidate(
            inner.file,
            `${relPath} → ${inner.innerPath}`,
            undefined,
            file.name,
          );
        }
        processed++;
        onProgress?.(processed, total);
        continue;
      }
    }

    await pushSingleCandidate(file, relPath, item.nativeStoragePath);
    processed++;
    onProgress?.(processed, total);
  }

  return { candidates, warnings, unpackedZipCount };
}

/**
 * Stages files returned from Android's native Storage Access Framework
 * (either multi-file picker or recursive folder tree picker) into the
 * exact same review queue used on desktop.
 */
export async function stageAndroidSafResult(
  safResult: NativeSafImportResult,
  existingGames: GameEntry[],
  alreadyStagedHashes: Set<string> = new Set(),
  onProgress?: (scanned: number, total: number) => void,
): Promise<ScanBatchResult> {
  const sourceItems: ScanSourceItem[] = [];
  const duplicateCandidates: StagedRomCandidate[] = safResult.duplicates.map(
    (d) => ({
      id: `stage_${crypto.randomUUID()}`,
      fileName: d.fileName,
      title: deriveGameTitle(d.fileName),
      sourcePath: d.sourcePath || d.fileName,
      extension: getFileExtension(d.fileName),
      sizeBytes: d.sizeBytes,
      sha256: d.sha256,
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
  );

  return {
    candidates: [...scanned.candidates, ...duplicateCandidates],
    warnings: scanned.warnings,
    unpackedZipCount: scanned.unpackedZipCount,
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
    if (depth > 5 || results.length >= 200) return;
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
          if (results.length >= 200) break;
        }
      } while (batch.length > 0 && results.length < 200);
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
