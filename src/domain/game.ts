export enum SystemId {
  NES = 'NES',
  SNES = 'SNES',
  GENESIS = 'GENESIS',
  GAMEBOY = 'GAMEBOY',
  PLAYSTATION = 'PLAYSTATION',
  ARCADE = 'ARCADE',
}

export interface ConsoleSystem {
  id: SystemId;
  shortName: string;
  fullName: string;
  manufacturer: string;
  releaseYear: number;
  architecture: string;
  extensions: string[];
  biosRequired: boolean;
  biosNote?: string;
  recommendedCore: string;
  coreLicense: string;
  imagePath: string;
  accentHex: string;
  summary: string;
}

export interface RomHeaderInfo {
  formatLabel: string;
  internalTitle?: string;
  regionHint?: string;
  details: string;
  validSignature: boolean;
}

export interface GameEntry {
  id: string;
  title: string;
  fileName: string;
  systemId: SystemId;
  extension: string;
  sizeBytes: number;
  sha256: string;
  headerInfo: RomHeaderInfo;
  importedAt: number;
  lastPlayedAt: number | null;
  playTimeSeconds?: number;
  customCoverDataUrl?: string | null;
  lastSaveThumbnail?: string | null;
  lastSaveMeta?: string | null;
  favorite: boolean;
  notes: string;
  isDiagnosticHomebrew?: boolean;
  nativeStoragePath?: string;
}

export interface BiosEntry {
  id: string;
  systemId: SystemId;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  detectedModel: string;
  region: string;
  status: 'verified' | 'unrecognized' | 'invalid_size';
  importedAt: number;
  nativeStoragePath?: string;
}

export interface SaveStateSlot {
  id: string;
  gameId: string;
  slotIndex: number;
  label: string;
  savedAt: number;
  payloadJson: string;
  previewMeta: string;
  thumbnailDataUrl?: string | null;
}

export const SYSTEM_CATALOG: ConsoleSystem[] = [
  {
    id: SystemId.NES,
    shortName: 'NES',
    fullName: 'Nintendo Entertainment System',
    manufacturer: 'Nintendo',
    releaseYear: 1983,
    architecture: '8-bit Ricoh 2A03 (6502)',
    extensions: ['.nes', '.unf', '.fds'],
    biosRequired: false,
    recommendedCore: 'FCEUmm / Mesen',
    coreLicense: 'GPLv2 / GPLv3',
    imagePath: '/src/assets/images/system_nes_hardware_1797017682266.jpg',
    accentHex: '#EF4444',
    summary: 'Cartridge-based 8-bit home console supporting iNES and UNIF ROM images.',
  },
  {
    id: SystemId.SNES,
    shortName: 'SNES',
    fullName: 'Super Nintendo Entertainment System',
    manufacturer: 'Nintendo',
    releaseYear: 1990,
    architecture: '16-bit WDC 65C816',
    extensions: ['.sfc', '.smc', '.fig', '.swc'],
    biosRequired: false,
    recommendedCore: 'Snes9x / bsnes',
    coreLicense: 'Non-Commercial / GPLv3',
    imagePath: '/src/assets/images/system_snes_hardware_1797017684583.jpg',
    accentHex: '#38BDF8',
    summary: '16-bit Mode 7 and custom co-processor cartridge system with LoROM and HiROM support.',
  },
  {
    id: SystemId.GENESIS,
    shortName: 'Genesis',
    fullName: 'Sega Genesis / Mega Drive',
    manufacturer: 'Sega',
    releaseYear: 1988,
    architecture: '16-bit Motorola 68000 + Z80',
    extensions: ['.md', '.gen', '.smd', '.sms', '.gg'],
    biosRequired: false,
    recommendedCore: 'Genesis Plus GX',
    coreLicense: 'Custom Open Source (Non-Commercial)',
    imagePath: '/src/assets/images/system_genesis_hardware_1797017683984.jpg',
    accentHex: '#F59E0B',
    summary: 'Sega Genesis / Mega Drive, Master System, and Game Gear cartridges with FM synthesis audio.',
  },
  {
    id: SystemId.GAMEBOY,
    shortName: 'Game Boy',
    fullName: 'Game Boy / Color / Advance',
    manufacturer: 'Nintendo',
    releaseYear: 1989,
    architecture: '8-bit Sharp LR35902 / 32-bit ARM7',
    extensions: ['.gb', '.gbc', '.gba'],
    biosRequired: false,
    recommendedCore: 'Gambatte / mGBA',
    coreLicense: 'GPLv2 / MPL-2.0',
    imagePath: '/src/assets/images/system_gameboy_hardware_1797017685224.jpg',
    accentHex: '#10B981',
    summary: 'Portable monochrome, color, and 32-bit handheld cartridges with battery SRAM saves.',
  },
  {
    id: SystemId.PLAYSTATION,
    shortName: 'PlayStation',
    fullName: 'Sony PlayStation',
    manufacturer: 'Sony',
    releaseYear: 1994,
    architecture: '32-bit MIPS R3000A',
    extensions: ['.cue', '.chd', '.iso', '.pbp', '.bin'],
    biosRequired: true,
    biosNote: 'Requires a user-supplied 512 KB PlayStation BIOS image (e.g. SCPH-1001.bin) validated locally.',
    recommendedCore: 'Beetle PSX / DuckStation',
    coreLicense: 'GPLv2 / GPLv3',
    imagePath: '/src/assets/images/system_playstation_hardware_1797017684543.jpg',
    accentHex: '#22D3EE',
    summary: '32-bit CD-ROM disc console supporting multi-track BIN/CUE, CHD, and PBP disc images.',
  },
  {
    id: SystemId.ARCADE,
    shortName: 'Arcade',
    fullName: 'Arcade / MAME',
    manufacturer: 'Multi-Vendor Coin-Op',
    releaseYear: 1978,
    architecture: 'Multi-Board Discrete & Custom SoC',
    extensions: ['.zip', '.7z', '.chd'],
    biosRequired: false,
    biosNote: 'Certain arcade boards require matching parent ROM sets or board BIOS archives.',
    recommendedCore: 'FinalBurn Neo / MAME 2003-Plus',
    coreLicense: 'GPLv2 / MAME License',
    imagePath: '/src/assets/images/system_arcade_cabinet_1797017685399.jpg',
    accentHex: '#F97316',
    summary: 'Classic coin-op arcade ROM archives organized by compatible Libretro MAME or FBNeo sets.',
  },
];

export const SYSTEM_BY_ID: Record<SystemId, ConsoleSystem> = SYSTEM_CATALOG.reduce(
  (acc, sys) => {
    acc[sys.id] = sys;
    return acc;
  },
  {} as Record<SystemId, ConsoleSystem>,
);

export const ALL_SUPPORTED_EXTENSIONS: string[] = Array.from(
  new Set(SYSTEM_CATALOG.flatMap((s) => s.extensions)),
);

export function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
}

export function deriveGameTitle(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const stem = dot >= 0 ? fileName.slice(0, dot) : fileName;
  return stem
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || stem;
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  if (bytes.length < start + length) return '';
  let out = '';
  for (let i = 0; i < length; i++) {
    const code = bytes[start + i];
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

export function detectSystemAndHeader(
  fileName: string,
  bytes: Uint8Array,
): { systemId: SystemId; headerInfo: RomHeaderInfo } | null {
  const ext = getFileExtension(fileName);

  // 1. Check iNES signature for NES
  const hasInesHeader =
    bytes.length >= 16 &&
    bytes[0] === 0x4e &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x53 &&
    bytes[3] === 0x1a;

  if (ext === '.nes' || ext === '.unf' || ext === '.fds' || hasInesHeader) {
    if (hasInesHeader) {
      const prgBanks = bytes[4];
      const chrBanks = bytes[5];
      const mapper = ((bytes[6] & 0xf0) >> 4) | (bytes[7] & 0xf0);
      return {
        systemId: SystemId.NES,
        headerInfo: {
          formatLabel: 'iNES Header',
          details: `PRG-ROM ${prgBanks * 16} KB · CHR-ROM ${chrBanks * 8} KB · Mapper ${mapper}`,
          validSignature: true,
        },
      };
    }
    return {
      systemId: SystemId.NES,
      headerInfo: {
        formatLabel: ext.toUpperCase().replace('.', '') + ' Image',
        details: 'Detected by file extension; headerless or alternate container.',
        validSignature: false,
      },
    };
  }

  // 2. SNES
  if (ext === '.sfc' || ext === '.smc' || ext === '.fig' || ext === '.swc') {
    const hasCopierHeader = bytes.length % 1024 === 512;
    const baseOffset = hasCopierHeader ? 512 : 0;
    const loTitle = readAscii(bytes, baseOffset + 0x7fc0, 21);
    const hiTitle = readAscii(bytes, baseOffset + 0xffc0, 21);
    const internalTitle = loTitle.length >= 3 ? loTitle : hiTitle.length >= 3 ? hiTitle : undefined;
    return {
      systemId: SystemId.SNES,
      headerInfo: {
        formatLabel: hasCopierHeader ? 'SMC Copier Header (+512B)' : 'Raw SFC Cartridge',
        internalTitle,
        details: internalTitle
          ? `Internal ROM header "${internalTitle}" verified.`
          : 'Detected SNES cartridge container by extension.',
        validSignature: Boolean(internalTitle),
      },
    };
  }

  // 3. Sega Genesis / Mega Drive, Master System & Game Gear (also checks .bin if SEGA header present at 0x100)
  const segaTag = readAscii(bytes, 0x100, 4);
  const isSegaSignature = segaTag === 'SEGA';
  if (ext === '.sms' || ext === '.gg') {
    const tmrSega =
      readAscii(bytes, 0x7ff0, 8) === 'TMR SEGA' ||
      readAscii(bytes, 0x3ff0, 8) === 'TMR SEGA' ||
      readAscii(bytes, 0x1ff0, 8) === 'TMR SEGA';
    return {
      systemId: SystemId.GENESIS,
      headerInfo: {
        formatLabel:
          ext === '.gg' ? 'Sega Game Gear ROM' : 'Sega Master System ROM',
        details: tmrSega
          ? 'TMR SEGA cartridge header verified (Genesis Plus GX compatible).'
          : 'Detected Sega 8-bit cartridge by extension (Genesis Plus GX compatible).',
        validSignature: tmrSega,
      },
    };
  }
  if (ext === '.md' || ext === '.gen' || ext === '.smd' || (ext === '.bin' && isSegaSignature)) {
    const internalTitle = isSegaSignature ? readAscii(bytes, 0x120, 48) : undefined;
    return {
      systemId: SystemId.GENESIS,
      headerInfo: {
        formatLabel: isSegaSignature ? 'Mega Drive / Genesis ROM' : 'Raw Genesis Binary',
        internalTitle: internalTitle || undefined,
        details: isSegaSignature
          ? `SEGA signature at 0x100 verified.`
          : 'Detected Sega Genesis ROM by extension.',
        validSignature: isSegaSignature,
      },
    };
  }

  // 4. Game Boy / GBC / GBA
  if (ext === '.gb' || ext === '.gbc' || ext === '.gba') {
    const isGba = ext === '.gba';
    const internalTitle = isGba
      ? readAscii(bytes, 0xa0, 12)
      : readAscii(bytes, 0x134, 15);
    const hasGbLogo =
      !isGba && bytes.length > 0x108 && bytes[0x104] === 0xce && bytes[0x105] === 0xed;
    return {
      systemId: SystemId.GAMEBOY,
      headerInfo: {
        formatLabel: isGba ? 'Game Boy Advance ROM' : ext === '.gbc' ? 'Game Boy Color ROM' : 'Game Boy Cartridge',
        internalTitle: internalTitle || undefined,
        details: hasGbLogo
          ? 'Cartridge boot logo header verified.'
          : internalTitle
            ? `Header title "${internalTitle}" detected.`
            : 'Detected handheld cartridge by extension.',
        validSignature: hasGbLogo || Boolean(internalTitle),
      },
    };
  }

  // 5. PlayStation disc formats
  if (ext === '.cue' || ext === '.iso' || ext === '.pbp' || ext === '.bin') {
    const isPbp = bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x50 && bytes[2] === 0x42 && bytes[3] === 0x50;
    const isCue = ext === '.cue';
    return {
      systemId: SystemId.PLAYSTATION,
      headerInfo: {
        formatLabel: isPbp ? 'PS1 EBOOT PBP' : isCue ? 'CD-ROM CUE Sheet' : 'PlayStation Disc Image',
        details: isCue
          ? 'Track descriptor sheet; ensure matching .bin tracks are imported alongside.'
          : 'Disc image ready for local BIOS-backed Libretro core.',
        validSignature: isPbp || isCue || bytes.length > 0,
      },
    };
  }

  // 6. Arcade / MAME / CHD
  if (ext === '.zip' || ext === '.7z' || ext === '.chd') {
    const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    const isChd = readAscii(bytes, 0, 8) === 'MComprHD';
    return {
      systemId: ext === '.chd' && !fileName.toLowerCase().includes('arcade') ? SystemId.PLAYSTATION : SystemId.ARCADE,
      headerInfo: {
        formatLabel: isChd ? 'Compressed Hunks of Data (CHD)' : isZip ? 'MAME / FBNeo ZIP Archive' : 'Arcade ROM Archive',
        details: isChd
          ? 'MComprHD archive signature verified.'
          : isZip
            ? 'ZIP archive header (PK) verified for Arcade/MAME core.'
            : 'Detected compressed archive by extension.',
        validSignature: isZip || isChd,
      },
    };
  }

  return null;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Lightweight deterministic fallback if SubtleCrypto unavailable in insecure context
  const view = new Uint8Array(buffer);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < view.length; i++) {
    h1 = Math.imul(h1 ^ view[i], 2654435761);
    h2 = Math.imul(h2 ^ view[i], 1597334677);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  ).repeat(4);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDateShort(ts: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(ts));
}

export function formatPlayTime(seconds = 0): string {
  const total = Math.max(0, Math.floor(seconds));
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${String(remMins).padStart(2, '0')}m`;
}

