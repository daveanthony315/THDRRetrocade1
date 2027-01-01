import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface MountedDriveInfo {
  id: string;
  label: string;
  rootPath: string;
  driveType: 'usb' | 'removable' | 'fixed' | 'network';
  isExternal: boolean;
  totalBytes: number;
  freeBytes: number;
  fileSystem?: string;
}

export interface ScannedDriveRom {
  fullPath: string;
  relativePath: string;
  fileName: string;
  title: string;
  extension: string;
  sizeBytes: number;
  systemId: string;
  folderHint: string;
  isBios: boolean;
}

export interface DriveScanResult {
  rootPath: string;
  driveLabel: string;
  scannedFiles: number;
  roms: ScannedDriveRom[];
  biosFiles: ScannedDriveRom[];
  systemCounts: Record<string, number>;
  truncated: boolean;
}

const FOLDER_TO_SYSTEM: Record<string, string> = {
  nes: 'NES',
  nesh: 'NES',
  famicom: 'NES',
  fc: 'NES',
  snes: 'SNES',
  sfc: 'SNES',
  snesh: 'SNES',
  superfamicom: 'SNES',
  gb: 'GB',
  gameboy: 'GB',
  dmg: 'GB',
  gbc: 'GBC',
  gameboycolor: 'GBC',
  gba: 'GBA',
  gameboyadvance: 'GBA',
  genesis: 'GENESIS',
  megadrive: 'GENESIS',
  md: 'GENESIS',
  mastersystem: 'GENESIS',
  sms: 'GENESIS',
  gamegear: 'GAMEGEAR',
  gg: 'GAMEGEAR',
  atari2600: 'ATARI2600',
  '2600': 'ATARI2600',
  atari5200: 'ATARI5200',
  '5200': 'ATARI5200',
  atari7800: 'ATARI7800',
  '7800': 'ATARI7800',
  atarilynx: 'ATARILYNX',
  lynx: 'ATARILYNX',
  arcade: 'ARCADE',
  mame: 'MAME',
  mame2003: 'MAME',
  fbneo: 'FBNEO',
  fba: 'FBNEO',
  neogeo: 'FBNEO',
  cps1: 'CPS1',
  cps2: 'CPS2',
  cps3: 'CPS3',
  amstradcpc: 'AMSTRADCPC',
  cpc: 'AMSTRADCPC',
  ngp: 'NGPC',
  ngpc: 'NGPC',
  pcengine: 'PCENGINE',
  pce: 'PCENGINE',
  tg16: 'PCENGINE',
  psx: 'PLAYSTATION',
  ps1: 'PLAYSTATION',
  psone: 'PLAYSTATION',
  playstation: 'PLAYSTATION',
};

const EXT_TO_SYSTEM: Record<string, string> = {
  '.nes': 'NES',
  '.unf': 'NES',
  '.fds': 'NES',
  '.sfc': 'SNES',
  '.smc': 'SNES',
  '.fig': 'SNES',
  '.swc': 'SNES',
  '.gb': 'GB',
  '.gbc': 'GBC',
  '.gba': 'GBA',
  '.md': 'GENESIS',
  '.gen': 'GENESIS',
  '.smd': 'GENESIS',
  '.sms': 'GENESIS',
  '.gg': 'GAMEGEAR',
  '.a26': 'ATARI2600',
  '.2600': 'ATARI2600',
  '.a52': 'ATARI5200',
  '.5200': 'ATARI5200',
  '.car': 'ATARI5200',
  '.a78': 'ATARI7800',
  '.7800': 'ATARI7800',
  '.lnx': 'ATARILYNX',
  '.lyx': 'ATARILYNX',
  '.dsk': 'AMSTRADCPC',
  '.cdt': 'AMSTRADCPC',
  '.sna': 'AMSTRADCPC',
  '.cpr': 'AMSTRADCPC',
  '.ngc': 'NGPC',
  '.ngp': 'NGPC',
  '.npc': 'NGPC',
  '.pce': 'PCENGINE',
  '.sgx': 'PCENGINE',
  '.pbp': 'PLAYSTATION',
  '.chd': 'PLAYSTATION',
  '.iso': 'PLAYSTATION',
  '.cue': 'PLAYSTATION',
};

const SUPPORTED_EXTS = new Set<string>([
  ...Object.keys(EXT_TO_SYSTEM),
  '.zip',
  '.7z',
  '.bin',
  '.rom',
]);

const SKIP_DIRS = new Set<string>([
  '$recycle.bin',
  'system volume information',
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  'node_modules',
  '.git',
  '__macosx',
  '.trash-1000',
]);

const PS1_BIOS_SIZE = 524288;

export function inferSystemForDriveFile(
  relativePath: string,
  fileName: string,
  sizeBytes: number,
): { systemId: string; folderHint: string; isBios: boolean } | null {
  const ext = path.extname(fileName).toLowerCase();
  if (!SUPPORTED_EXTS.has(ext)) return null;

  const lowerName = fileName.toLowerCase();
  const segments = relativePath
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.toLowerCase());

  // Ignore small README/LICENSE .md files that aren't Genesis ROMs
  if (ext === '.md' && sizeBytes < 16384) return null;

  // BIOS detection (PS1 512KB BIOS & Neo Geo / PGM arcade BIOS zips)
  if (lowerName === 'neogeo.zip' || lowerName === 'pgm.zip') {
    return { systemId: 'ARCADE', folderHint: 'bios', isBios: true };
  }
  const hasBiosSegment = segments.some((seg) => seg === 'bios' || seg === 'firmware');
  if (
    (ext === '.bin' || ext === '.rom') &&
    sizeBytes === PS1_BIOS_SIZE &&
    (hasBiosSegment || /scph[-_]?\d{4}/i.test(lowerName) || /ps[x1]|bios/i.test(lowerName))
  ) {
    return { systemId: 'PLAYSTATION', folderHint: 'bios', isBios: true };
  }

  // Check folder aliases from deepest parent up
  let folderSystem: string | null = null;
  let folderHint = '';
  for (let idx = segments.length - 2; idx >= 0; idx--) {
    const cleaned = segments[idx].replace(/[^a-z0-9]/g, '');
    if (FOLDER_TO_SYSTEM[cleaned]) {
      folderSystem = FOLDER_TO_SYSTEM[cleaned];
      folderHint = segments[idx];
      break;
    }
  }

  // Extension-based inference
  const extSystem = EXT_TO_SYSTEM[ext] ?? null;

  // For ambiguous extensions (.zip, .7z, .bin, .rom), rely on folder hint or sensible defaults
  if (ext === '.zip' || ext === '.7z') {
    return {
      systemId: folderSystem ?? 'ARCADE',
      folderHint: folderHint || 'arcade',
      isBios: false,
    };
  }

  if (ext === '.bin') {
    // Large .bin (> 16 MB) is usually a PlayStation disc track; smaller in Genesis folder is Genesis
    if (folderSystem) {
      return { systemId: folderSystem, folderHint, isBios: false };
    }
    if (sizeBytes >= 16 * 1024 * 1024) {
      return { systemId: 'PLAYSTATION', folderHint: 'playstation', isBios: false };
    }
    return { systemId: 'GENESIS', folderHint: 'genesis', isBios: false };
  }

  if (ext === '.rom') {
    if (!folderSystem) return null;
    return { systemId: folderSystem, folderHint, isBios: false };
  }

  const finalSystem = folderSystem && ext === '.bin' ? folderSystem : extSystem ?? folderSystem;
  if (!finalSystem) return null;

  return {
    systemId: finalSystem,
    folderHint: folderHint || finalSystem.toLowerCase(),
    isBios: false,
  };
}

export function cleanDriveRomTitle(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || fileName;
}

/**
 * Lists connected storage drives with special emphasis on Windows 11 USB external hard drives.
 */
export async function listMountedDrives(): Promise<MountedDriveInfo[]> {
  if (process.platform === 'win32') {
    try {
      const psScript = [
        '$ErrorActionPreference = "SilentlyContinue"',
        '$usbLetters = @()',
        'Get-Disk | Where-Object { $_.BusType -eq "USB" } | Get-Partition | Where-Object { $_.DriveLetter } | ForEach-Object { $usbLetters += ($_.DriveLetter + ":") }',
        '$disks = Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,3 } | ForEach-Object {',
        '  $isUsb = ($_.DriveType -eq 2) -or ($usbLetters -contains $_.DeviceID)',
        '  [PSCustomObject]@{',
        '    id = $_.DeviceID',
        '    label = if ($_.VolumeName) { "$($_.VolumeName) ($($_.DeviceID))" } else { "Drive ($($_.DeviceID))" }',
        '    rootPath = "$($_.DeviceID)\\"',
        '    driveType = if ($usbLetters -contains $_.DeviceID) { "usb" } elseif ($_.DriveType -eq 2) { "removable" } else { "fixed" }',
        '    isExternal = [bool]$isUsb',
        '    totalBytes = [int64]($_.Size)',
        '    freeBytes = [int64]($_.FreeSpace)',
        '    fileSystem = $_.FileSystem',
        '  }',
        '}',
        '$disks | ConvertTo-Json -Compress',
      ].join('; ');

      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        { timeout: 6000 },
      );

      const trimmed = stdout.trim();
      if (trimmed) {
        const parsed = JSON.parse(trimmed);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        return list
          .filter((d) => d && typeof d.rootPath === 'string')
          .sort((a, b) => Number(b.isExternal) - Number(a.isExternal));
      }
    } catch {
      // Fallback to simple Windows drive-letter probe D:\ .. Z:\ + C:\
      const drives: MountedDriveInfo[] = [];
      for (const code of 'DEFGHIJKLMNOPQRSTUVWXYZC') {
        const rootPath = `${code}:\\`;
        try {
          if (fs.existsSync(rootPath)) {
            drives.push({
              id: `${code}:`,
              label: code === 'C' ? 'System Drive (C:)' : `External / Local Drive (${code}:)`,
              rootPath,
              driveType: code === 'C' ? 'fixed' : 'removable',
              isExternal: code !== 'C',
              totalBytes: 0,
              freeBytes: 0,
            });
          }
        } catch {
          // ignore inaccessible letters
        }
      }
      return drives;
    }
  }

  // Linux / macOS mounted USB & local ROM directories
  const candidates: MountedDriveInfo[] = [];
  const mountParents = ['/media', '/mnt', '/run/media', '/Volumes'];
  for (const parent of mountParents) {
    try {
      if (!fs.existsSync(parent)) continue;
      for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const full = path.join(parent, entry.name);
        // Handle /media/<user>/<drive>
        if (parent === '/media' || parent === '/run/media') {
          try {
            const subEntries = fs.readdirSync(full, { withFileTypes: true });
            let addedSub = false;
            for (const sub of subEntries) {
              if (!sub.isDirectory()) continue;
              const subPath = path.join(full, sub.name);
              candidates.push({
                id: subPath,
                label: `${sub.name} (USB Drive)`,
                rootPath: subPath,
                driveType: 'usb',
                isExternal: true,
                totalBytes: 0,
                freeBytes: 0,
              });
              addedSub = true;
            }
            if (addedSub) continue;
          } catch {
            // fall through
          }
        }
        candidates.push({
          id: full,
          label: `${entry.name} (${parent})`,
          rootPath: full,
          driveType: 'usb',
          isExternal: true,
          totalBytes: 0,
          freeBytes: 0,
        });
      }
    } catch {
      // ignore permission errors
    }
  }

  // Always offer the user's Home directory as an accessible local root on non-Windows dev environments
  const homeDir = os.homedir();
  candidates.push({
    id: homeDir,
    label: `Local Home (${path.basename(homeDir)})`,
    rootPath: homeDir,
    driveType: 'fixed',
    isExternal: false,
    totalBytes: 0,
    freeBytes: 0,
  });

  return candidates;
}

/**
 * Recursively scans a USB gaming hard drive or folder for ROMs & BIOS images without copying them.
 */
export function scanDriveForRoms(
  rootPath: string,
  options?: { maxDepth?: number; maxFiles?: number; driveLabel?: string },
): DriveScanResult {
  if (
    process.platform !== 'win32' &&
    /^[A-Za-z]:[\\/]/.test(rootPath.trim())
  ) {
    throw new Error(
      'This web server runs in the cloud and cannot access Windows drives like E:\\ directly. Use the Windows 11 desktop app for USB drive scanning, or use the browser File Explorer picker below.',
    );
  }

  const resolvedRoot = path.resolve(rootPath);
  if (!fs.existsSync(resolvedRoot)) {
    throw new Error(`Drive or folder not found: ${resolvedRoot}`);
  }
  const stat = fs.statSync(resolvedRoot);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${resolvedRoot}`);
  }

  const maxDepth = options?.maxDepth ?? 6;
  const maxFiles = options?.maxFiles ?? 4000;
  const roms: ScannedDriveRom[] = [];
  const biosFiles: ScannedDriveRom[] = [];
  const systemCounts: Record<string, number> = {};
  let scannedFiles = 0;
  let truncated = false;

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || truncated) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (truncated) return;
      const lower = entry.name.toLowerCase();
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(lower) || lower.startsWith('.')) continue;
        walk(path.join(dir, entry.name), depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;

      scannedFiles++;
      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(resolvedRoot, fullPath);
      let sizeBytes = 0;
      try {
        sizeBytes = fs.statSync(fullPath).size;
      } catch {
        continue;
      }
      if (sizeBytes <= 0) continue;

      const match = inferSystemForDriveFile(relativePath, entry.name, sizeBytes);
      if (!match) continue;

      const item: ScannedDriveRom = {
        fullPath,
        relativePath,
        fileName: entry.name,
        title: cleanDriveRomTitle(entry.name),
        extension: path.extname(entry.name).toLowerCase(),
        sizeBytes,
        systemId: match.systemId,
        folderHint: match.folderHint,
        isBios: match.isBios,
      };

      if (match.isBios) {
        biosFiles.push(item);
      } else {
        roms.push(item);
        systemCounts[match.systemId] = (systemCounts[match.systemId] || 0) + 1;
      }

      if (roms.length + biosFiles.length >= maxFiles) {
        truncated = true;
        return;
      }
    }
  };

  walk(resolvedRoot, 0);
  roms.sort((a, b) => a.title.localeCompare(b.title));

  return {
    rootPath: resolvedRoot,
    driveLabel: options?.driveLabel || path.basename(resolvedRoot) || resolvedRoot,
    scannedFiles,
    roms,
    biosFiles,
    systemCounts,
    truncated,
  };
}

/**
 * Validates that a requested file path resides strictly inside one of the authorized mounted drive roots.
 */
export function isPathInsideAllowedRoots(
  candidatePath: string,
  allowedRoots: Iterable<string>,
): string | null {
  const resolved = path.resolve(candidatePath);
  const normCandidate = process.platform === 'win32' ? resolved.toLowerCase() : resolved;

  for (const root of allowedRoots) {
    const resolvedRoot = path.resolve(root);
    const normRoot = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot;
    const prefix = normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`;
    if (normCandidate === normRoot || normCandidate.startsWith(prefix)) {
      return resolved;
    }
  }
  return null;
}
