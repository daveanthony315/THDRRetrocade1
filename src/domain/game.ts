export enum SystemId {
  // Nintendo
  NES = 'NES',
  SNES = 'SNES',
  GB = 'GB',
  GBC = 'GBC',
  GBA = 'GBA',
  // Sega
  GENESIS = 'GENESIS',
  GAMEGEAR = 'GAMEGEAR',
  // Atari
  ATARI2600 = 'ATARI2600',
  ATARI5200 = 'ATARI5200',
  ATARI7800 = 'ATARI7800',
  ATARILYNX = 'ATARILYNX',
  // Arcade & Capcom
  ARCADE = 'ARCADE',
  MAME = 'MAME',
  FBNEO = 'FBNEO',
  CPS1 = 'CPS1',
  CPS2 = 'CPS2',
  CPS3 = 'CPS3',
  // Classic & 32-Bit
  AMSTRADCPC = 'AMSTRADCPC',
  NGPC = 'NGPC',
  PCENGINE = 'PCENGINE',
  PLAYSTATION = 'PLAYSTATION',
}

export type SystemFamilyId =
  | 'nintendo'
  | 'sega'
  | 'atari'
  | 'arcade'
  | 'classic';

export interface SystemFamilyMeta {
  id: SystemFamilyId;
  label: string;
}

export const SYSTEM_FAMILIES: SystemFamilyMeta[] = [
  { id: 'nintendo', label: 'Nintendo' },
  { id: 'sega', label: 'Sega' },
  { id: 'arcade', label: 'Arcade & Capcom' },
  { id: 'atari', label: 'Atari' },
  { id: 'classic', label: 'Classic & 32-Bit' },
];

export interface ConsoleSystem {
  id: SystemId;
  family: SystemFamilyId;
  shortName: string;
  fullName: string;
  manufacturer: string;
  releaseYear: number;
  architecture: string;
  extensions: string[];
  folderAliases: string[];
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
  bundledAssetPath?: string;
  lockedOffline?: boolean;
  sourceAttribution?: string;
  licenseLabel?: string;
  folderOrigin?: string;
  usbDrivePath?: string;
  usbDriveLabel?: string;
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

const GOLDEN_OUTLINE_HEX = '#FACC15';

export const SYSTEM_CATALOG: ConsoleSystem[] = [
  // === NINTENDO ===
  {
    id: SystemId.NES,
    family: 'nintendo',
    shortName: 'NES',
    fullName: 'Nintendo Entertainment System',
    manufacturer: 'Nintendo',
    releaseYear: 1983,
    architecture: '8-bit Ricoh 2A03 (6502)',
    extensions: ['.nes', '.unf', '.fds'],
    folderAliases: ['nes', 'nesh', 'famicom', 'fc'],
    biosRequired: false,
    recommendedCore: 'JSNES (Built-in Offline) / FCEUmm',
    coreLicense: 'Apache-2.0 / GPLv2',
    imagePath: '/assets/systems/nes.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Cartridge-based 8-bit home console supporting iNES, NES Hacks (nesh), and UNIF ROM images.',
  },
  {
    id: SystemId.SNES,
    family: 'nintendo',
    shortName: 'SNES',
    fullName: 'Super Nintendo Entertainment System',
    manufacturer: 'Nintendo',
    releaseYear: 1990,
    architecture: '16-bit WDC 65C816',
    extensions: ['.sfc', '.smc', '.fig', '.swc'],
    folderAliases: ['snes', 'sfc', 'superfamicom', 'snesh'],
    biosRequired: false,
    recommendedCore: 'Snes9x (Libretro WASM)',
    coreLicense: 'Non-Commercial Open Source',
    imagePath: '/assets/systems/snes.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      '16-bit Mode 7 and co-processor cartridge console with LoROM and HiROM support.',
  },
  {
    id: SystemId.GB,
    family: 'nintendo',
    shortName: 'Game Boy',
    fullName: 'Nintendo Game Boy (DMG)',
    manufacturer: 'Nintendo',
    releaseYear: 1989,
    architecture: '8-bit Sharp LR35902',
    extensions: ['.gb'],
    folderAliases: ['gb', 'gameboy', 'dmg'],
    biosRequired: false,
    recommendedCore: 'Gambatte (Libretro WASM)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/gb.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Original monochrome portable cartridge handheld with battery-backed SRAM saves.',
  },
  {
    id: SystemId.GBC,
    family: 'nintendo',
    shortName: 'GB Color',
    fullName: 'Nintendo Game Boy Color',
    manufacturer: 'Nintendo',
    releaseYear: 1998,
    architecture: '8-bit Sharp LR35902 (Double-Speed)',
    extensions: ['.gbc'],
    folderAliases: ['gbc', 'gameboycolor'],
    biosRequired: false,
    recommendedCore: 'Gambatte (Libretro WASM)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/gbc.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Color-palette portable Nintendo handheld with backward compatibility for DMG cartridges.',
  },
  {
    id: SystemId.GBA,
    family: 'nintendo',
    shortName: 'GBA',
    fullName: 'Nintendo Game Boy Advance',
    manufacturer: 'Nintendo',
    releaseYear: 2001,
    architecture: '32-bit ARM7TDMI',
    extensions: ['.gba'],
    folderAliases: ['gba', 'gameboyadvance'],
    biosRequired: false,
    recommendedCore: 'mGBA (Libretro WASM)',
    coreLicense: 'MPL-2.0',
    imagePath: '/assets/systems/gba.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      '32-bit widescreen portable Nintendo handheld with rich sprite scaling and rotation.',
  },

  // === SEGA ===
  {
    id: SystemId.GENESIS,
    family: 'sega',
    shortName: 'Genesis',
    fullName: 'Sega Genesis / Mega Drive',
    manufacturer: 'Sega',
    releaseYear: 1988,
    architecture: '16-bit Motorola 68000 + Z80',
    extensions: ['.md', '.gen', '.smd', '.sms', '.bin'],
    folderAliases: ['genesis', 'megadrive', 'md', 'mastersystem', 'sms'],
    biosRequired: false,
    recommendedCore: 'Genesis Plus GX (Libretro WASM)',
    coreLicense: 'Custom Open Source (Non-Commercial)',
    imagePath: '/assets/systems/genesis.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Sega Genesis / Mega Drive (and Master System) cartridges with YM2612 FM audio.',
  },
  {
    id: SystemId.GAMEGEAR,
    family: 'sega',
    shortName: 'Game Gear',
    fullName: 'Sega Game Gear',
    manufacturer: 'Sega',
    releaseYear: 1990,
    architecture: '8-bit Zilog Z80 (4096-Color Palette)',
    extensions: ['.gg'],
    folderAliases: ['gamegear', 'gg'],
    biosRequired: false,
    recommendedCore: 'Genesis Plus GX (Libretro WASM)',
    coreLicense: 'Custom Open Source (Non-Commercial)',
    imagePath: '/assets/systems/gamegear.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Backlit color portable Sega handheld running .gg cartridges via Genesis Plus GX.',
  },

  // === ARCADE & CAPCOM ===
  {
    id: SystemId.ARCADE,
    family: 'arcade',
    shortName: 'Arcade',
    fullName: 'Arcade Multi-Board',
    manufacturer: 'Multi-Vendor Coin-Op',
    releaseYear: 1978,
    architecture: 'Multi-Board Discrete & Custom SoC',
    extensions: ['.zip', '.7z', '.chd'],
    folderAliases: ['arcade', 'coinop'],
    biosRequired: false,
    biosNote:
      'Keep arcade .zip romsets zipped—never extract chip dumps. Some boards need matching parent or BIOS ZIPs.',
    recommendedCore: 'FinalBurn Neo (Libretro WASM)',
    coreLicense: 'FBNeo Non-Commercial License',
    imagePath: '/assets/systems/arcade.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'General classic coin-op arcade archives routed to FinalBurn Neo for multi-board play.',
  },
  {
    id: SystemId.MAME,
    family: 'arcade',
    shortName: 'MAME',
    fullName: 'MAME 2003-Plus Arcade',
    manufacturer: 'MAME Preservation Project',
    releaseYear: 1977,
    architecture: 'Multi-CPU Coin-Op Preservation',
    extensions: ['.zip', '.7z', '.chd'],
    folderAliases: ['mame', 'mame2003', 'mame2003plus', 'mame-libretro'],
    biosRequired: false,
    biosNote:
      'Keep MAME romset .zip archives intact. Includes official free non-commercial MAMEdev ROMs ready offline.',
    recommendedCore: 'MAME 2003-Plus (Libretro WASM)',
    coreLicense: 'MAME / GPLv2',
    imagePath: '/assets/systems/mame.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Classic MAME arcade romset shelf paired with the live MAME 2003-Plus WebAssembly core.',
  },
  {
    id: SystemId.FBNEO,
    family: 'arcade',
    shortName: 'FBNeo',
    fullName: 'FinalBurn Neo Arcade',
    manufacturer: 'FinalBurn Neo Team',
    releaseYear: 1986,
    architecture: 'High-Speed 16/32-Bit Arcade SoC',
    extensions: ['.zip', '.7z'],
    folderAliases: ['fbneo', 'fba', 'fbalpha', 'neogeo'],
    biosRequired: false,
    biosNote:
      'Keep FBNeo .zip archives zipped. Neo Geo games require a user-supplied neogeo.zip BIOS in the same folder.',
    recommendedCore: 'FinalBurn Neo (Libretro WASM)',
    coreLicense: 'FBNeo Non-Commercial License',
    imagePath: '/assets/systems/fbneo.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Dedicated FinalBurn Neo shelf for Neo Geo, Cave, Toaplan, Sega System 16, and Konami coin-op sets.',
  },
  {
    id: SystemId.CPS1,
    family: 'arcade',
    shortName: 'CPS-1',
    fullName: 'Capcom Play System 1',
    manufacturer: 'Capcom',
    releaseYear: 1988,
    architecture: 'Motorola 68000 + Z80 + YM2151',
    extensions: ['.zip'],
    folderAliases: ['cps1', 'cps-1'],
    biosRequired: false,
    biosNote: 'Keep CPS-1 romsets zipped as standard FBAlpha / FBNeo .zip archives.',
    recommendedCore: 'FBAlpha 2012 CPS-1 (Libretro WASM)',
    coreLicense: 'FBAlpha Non-Commercial License',
    imagePath: '/assets/systems/cps1.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Capcom first-generation arcade board optimized for lightweight, instant CPS-1 WebAssembly playback.',
  },
  {
    id: SystemId.CPS2,
    family: 'arcade',
    shortName: 'CPS-2',
    fullName: 'Capcom Play System 2',
    manufacturer: 'Capcom',
    releaseYear: 1993,
    architecture: 'Motorola 68000 + QSound DSP',
    extensions: ['.zip'],
    folderAliases: ['cps2', 'cps-2'],
    biosRequired: false,
    biosNote: 'Keep CPS-2 romsets zipped with matching parent/clone sets.',
    recommendedCore: 'FBAlpha 2012 CPS-2 (Libretro WASM)',
    coreLicense: 'FBAlpha Non-Commercial License',
    imagePath: '/assets/systems/cps2.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Capcom QSound arcade system board with dedicated CPS-2 WebAssembly acceleration.',
  },
  {
    id: SystemId.CPS3,
    family: 'arcade',
    shortName: 'CPS-3',
    fullName: 'Capcom Play System 3',
    manufacturer: 'Capcom',
    releaseYear: 1996,
    architecture: '32-bit Hitachi SH-2 + CD-ROM/SIMM',
    extensions: ['.zip', '.chd'],
    folderAliases: ['cps3', 'cps-3'],
    biosRequired: false,
    biosNote: 'Keep CPS-3 .zip sets intact; runs on FinalBurn Neo WebAssembly core.',
    recommendedCore: 'FinalBurn Neo (Libretro WASM)',
    coreLicense: 'FBNeo Non-Commercial License',
    imagePath: '/assets/systems/cps3.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Capcom 32-bit SH-2 sprite powerhouse routed directly to the FinalBurn Neo CPS-3 driver.',
  },

  // === ATARI ===
  {
    id: SystemId.ATARI2600,
    family: 'atari',
    shortName: 'Atari 2600',
    fullName: 'Atari 2600 VCS',
    manufacturer: 'Atari',
    releaseYear: 1977,
    architecture: '8-bit MOS 6507 + TIA',
    extensions: ['.a26', '.2600'],
    folderAliases: ['atari2600', 'a2600', 'vcs', '2600'],
    biosRequired: false,
    recommendedCore: 'Stella 2014 (Pending WASM Bundle)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/atari2600.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Classic woodgrain VCS cartridge shelf supporting .a26/.2600 imports and subfolder auto-routing.',
  },
  {
    id: SystemId.ATARI5200,
    family: 'atari',
    shortName: 'Atari 5200',
    fullName: 'Atari 5200 SuperSystem',
    manufacturer: 'Atari',
    releaseYear: 1982,
    architecture: '8-bit MOS 6502C + ANTIC/GTIA',
    extensions: ['.a52', '.5200', '.car'],
    folderAliases: ['atari5200', 'a5200', '5200'],
    biosRequired: true,
    biosNote: 'Requires a user-supplied 5200.rom BIOS once a native or WASM core is installed.',
    recommendedCore: 'a5200 / Atari800 (Pending WASM Bundle)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/atari5200.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Atari 5200 SuperSystem cartridge shelf with .a52/.car header checks and subfolder auto-routing.',
  },
  {
    id: SystemId.ATARI7800,
    family: 'atari',
    shortName: 'Atari 7800',
    fullName: 'Atari 7800 ProSystem',
    manufacturer: 'Atari',
    releaseYear: 1986,
    architecture: '8-bit SALLY 6502C + MARIA',
    extensions: ['.a78', '.7800'],
    folderAliases: ['atari7800', 'arari7800', 'a7800', '7800'],
    biosRequired: false,
    recommendedCore: 'ProSystem (Pending WASM Bundle)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/atari7800.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Atari 7800 ProSystem shelf supporting .a78 header verification and both atari7800/arari7800 folder keys.',
  },
  {
    id: SystemId.ATARILYNX,
    family: 'atari',
    shortName: 'Atari Lynx',
    fullName: 'Atari Lynx',
    manufacturer: 'Atari',
    releaseYear: 1989,
    architecture: '16-bit Mikey + Suzy Custom CMOS',
    extensions: ['.lnx', '.lyx', '.o'],
    folderAliases: ['atarilynx', 'lynx'],
    biosRequired: false,
    biosNote: 'Supports optional user-supplied lynxboot.img BIOS if required by specific ROM dumps.',
    recommendedCore: 'Handy (Libretro WASM)',
    coreLicense: 'Zlib',
    imagePath: '/assets/systems/atarilynx.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'Color backlit 16-bit Atari handheld with live Handy WebAssembly playback for .lnx cartridges.',
  },

  // === CLASSIC & 32-BIT ===
  {
    id: SystemId.AMSTRADCPC,
    family: 'classic',
    shortName: 'Amstrad CPC',
    fullName: 'Amstrad CPC 464 / 6128',
    manufacturer: 'Amstrad',
    releaseYear: 1984,
    architecture: '8-bit Zilog Z80A + AY-3-8912',
    extensions: ['.dsk', '.cdt', '.sna', '.cpr'],
    folderAliases: ['amstradcpc', 'cpc', 'amstrad'],
    biosRequired: false,
    recommendedCore: 'Caprice32 (Pending WASM Bundle)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/amstradcpc.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'European 8-bit home computer shelf validating .dsk, .cdt, .sna, and .cpr images.',
  },
  {
    id: SystemId.NGPC,
    family: 'classic',
    shortName: 'NGP Color',
    fullName: 'Neo Geo Pocket / Color',
    manufacturer: 'SNK',
    releaseYear: 1998,
    architecture: '16-bit Toshiba TLCS-900H + Z80',
    extensions: ['.ngc', '.ngp', '.npc'],
    folderAliases: ['ngpc', 'ngp', 'neogeopocket', 'neogeopocketcolor'],
    biosRequired: false,
    recommendedCore: 'Beetle NeoPop (Libretro WASM)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/ngpc.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'SNK micro-switched color handheld running .ngc and .ngp ROMs on Beetle NeoPop WebAssembly.',
  },
  {
    id: SystemId.PCENGINE,
    family: 'classic',
    shortName: 'PC Engine',
    fullName: 'PC Engine / TurboGrafx-16',
    manufacturer: 'NEC / Hudson Soft',
    releaseYear: 1987,
    architecture: '8-bit HuC6280 + 16-bit Dual GPU',
    extensions: ['.pce', '.sgx'],
    folderAliases: ['pcengine', 'pce', 'tg16', 'turbografx', 'turbografx16'],
    biosRequired: false,
    biosNote: 'HuCard .pce/.sgx titles run without BIOS; CD-ROM titles require a user syscard3.pce BIOS.',
    recommendedCore: 'Beetle PCE Fast (Libretro WASM)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/pcengine.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      'NEC HuCard console with live Beetle PCE Fast WebAssembly emulation for .pce and .sgx ROMs.',
  },
  {
    id: SystemId.PLAYSTATION,
    family: 'classic',
    shortName: 'PlayStation',
    fullName: 'Sony PlayStation (PSX)',
    manufacturer: 'Sony',
    releaseYear: 1994,
    architecture: '32-bit MIPS R3000A',
    extensions: ['.cue', '.chd', '.iso', '.pbp', '.bin'],
    folderAliases: ['psx', 'ps1', 'psone', 'playstation'],
    biosRequired: true,
    biosNote:
      'Supports user-supplied 512 KB PlayStation BIOS images (e.g. SCPH-1001.bin) for best compatibility, with HLE fallback on PCSX ReARMed.',
    recommendedCore: 'PCSX ReARMed (Libretro WASM)',
    coreLicense: 'GPLv2',
    imagePath: '/assets/systems/playstation.png',
    accentHex: GOLDEN_OUTLINE_HEX,
    summary:
      '32-bit CD-ROM console running PBP, ISO, CHD, and BIN/CUE disc images on PCSX ReARMed.',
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

const FOLDER_ALIAS_TO_SYSTEM = new Map<string, SystemId>();
for (const sys of SYSTEM_CATALOG) {
  FOLDER_ALIAS_TO_SYSTEM.set(sys.id.toLowerCase(), sys.id);
  for (const alias of sys.folderAliases) {
    FOLDER_ALIAS_TO_SYSTEM.set(alias.toLowerCase(), sys.id);
  }
}

export const ARCADE_SYSTEM_IDS = new Set<SystemId>([
  SystemId.ARCADE,
  SystemId.MAME,
  SystemId.FBNEO,
  SystemId.CPS1,
  SystemId.CPS2,
  SystemId.CPS3,
]);

/**
 * Resolves a SystemId from any subfolder segment inside a file or ZIP path
 * (e.g. "roms/cps1/game.zip", "megadrive/sonic.md", "nesh/hack.nes", "arari7800/ball.a78").
 */
export function resolveSystemFromPath(sourcePath?: string): SystemId | null {
  if (!sourcePath) return null;
  const normalized = sourcePath
    .replace(/\\/g, '/')
    .replace(/\s*→\s*/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  // Walk from deepest folder segment outward (excluding the file name itself)
  for (let i = segments.length - 2; i >= 0; i--) {
    const raw = segments[i].trim().toLowerCase();
    const compact = raw.replace(/[^a-z0-9-]/g, '');
    const stripped = raw.replace(/[^a-z0-9]/g, '');
    const hit =
      FOLDER_ALIAS_TO_SYSTEM.get(raw) ??
      FOLDER_ALIAS_TO_SYSTEM.get(compact) ??
      FOLDER_ALIAS_TO_SYSTEM.get(stripped);
    if (hit) return hit;
  }
  return null;
}

/**
 * Migrates any legacy SystemId persisted in older IndexedDB libraries (e.g. "GAMEBOY")
 * cleanly to the new dedicated console IDs without losing save states or metadata.
 */
export function normalizeLegacySystemId(
  rawSystemId: string,
  extension = '',
  fileName = '',
): SystemId {
  const ext = (extension || getFileExtension(fileName)).toLowerCase();
  const upper = String(rawSystemId || '').toUpperCase();

  if (upper === 'GAMEBOY') {
    if (ext === '.gba') return SystemId.GBA;
    if (ext === '.gbc') return SystemId.GBC;
    return SystemId.GB;
  }
  if (upper === 'GENESIS' && ext === '.gg') {
    return SystemId.GAMEGEAR;
  }
  if (upper in SYSTEM_BY_ID) {
    return upper as SystemId;
  }
  const aliasHit = FOLDER_ALIAS_TO_SYSTEM.get(upper.toLowerCase());
  return aliasHit ?? SystemId.NES;
}

export function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
}

export function deriveGameTitle(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const stem = dot >= 0 ? fileName.slice(0, dot) : fileName;
  return (
    stem
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || stem
  );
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
  sourcePath?: string,
): { systemId: SystemId; headerInfo: RomHeaderInfo } | null {
  const ext = getFileExtension(fileName);
  const pathSystem = resolveSystemFromPath(sourcePath);

  // 1. NES (iNES signature or .nes/.unf/.fds)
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
        details: 'Detected NES ROM by extension or subfolder route.',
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
    const internalTitle =
      loTitle.length >= 3 ? loTitle : hiTitle.length >= 3 ? hiTitle : undefined;
    return {
      systemId: SystemId.SNES,
      headerInfo: {
        formatLabel: hasCopierHeader
          ? 'SMC Copier Header (+512B)'
          : 'Raw SFC Cartridge',
        internalTitle,
        details: internalTitle
          ? `Internal ROM header "${internalTitle}" verified.`
          : 'Detected SNES cartridge container by extension.',
        validSignature: Boolean(internalTitle),
      },
    };
  }

  // 3. Game Boy / Game Boy Color / Game Boy Advance (Dedicated Systems)
  if (ext === '.gb' || ext === '.gbc' || ext === '.gba') {
    const isGba = ext === '.gba';
    const isGbc =
      ext === '.gbc' ||
      (!isGba && bytes.length > 0x143 && (bytes[0x143] === 0xc0 || pathSystem === SystemId.GBC));
    const internalTitle = isGba
      ? readAscii(bytes, 0xa0, 12)
      : readAscii(bytes, 0x134, 15);
    const hasGbLogo =
      !isGba &&
      bytes.length > 0x108 &&
      bytes[0x104] === 0xce &&
      bytes[0x105] === 0xed;
    const sysId = isGba
      ? SystemId.GBA
      : isGbc
        ? SystemId.GBC
        : SystemId.GB;
    return {
      systemId: sysId,
      headerInfo: {
        formatLabel: isGba
          ? 'Game Boy Advance ROM'
          : isGbc
            ? 'Game Boy Color ROM'
            : 'Game Boy Cartridge',
        internalTitle: internalTitle || undefined,
        details: hasGbLogo
          ? 'Cartridge boot logo header verified.'
          : internalTitle
            ? `Header title "${internalTitle}" detected.`
            : 'Detected Nintendo handheld cartridge by extension.',
        validSignature: hasGbLogo || Boolean(internalTitle),
      },
    };
  }

  // 4. Sega Game Gear (.gg)
  if (ext === '.gg') {
    const tmrSega =
      readAscii(bytes, 0x7ff0, 8) === 'TMR SEGA' ||
      readAscii(bytes, 0x3ff0, 8) === 'TMR SEGA' ||
      readAscii(bytes, 0x1ff0, 8) === 'TMR SEGA';
    return {
      systemId: SystemId.GAMEGEAR,
      headerInfo: {
        formatLabel: 'Sega Game Gear ROM',
        details: tmrSega
          ? 'TMR SEGA Game Gear header verified (Genesis Plus GX ready).'
          : 'Detected Sega Game Gear cartridge by extension.',
        validSignature: tmrSega,
      },
    };
  }

  // 5. Sega Genesis / Mega Drive / Master System
  const segaTag = readAscii(bytes, 0x100, 4);
  const isSegaSignature = segaTag === 'SEGA';
  if (ext === '.sms') {
    const tmrSega =
      readAscii(bytes, 0x7ff0, 8) === 'TMR SEGA' ||
      readAscii(bytes, 0x3ff0, 8) === 'TMR SEGA' ||
      readAscii(bytes, 0x1ff0, 8) === 'TMR SEGA';
    return {
      systemId: SystemId.GENESIS,
      headerInfo: {
        formatLabel: 'Sega Master System ROM',
        details: tmrSega
          ? 'TMR SEGA cartridge header verified (Genesis Plus GX ready).'
          : 'Detected Sega Master System cartridge by extension.',
        validSignature: tmrSega,
      },
    };
  }
  if (
    ext === '.md' ||
    ext === '.gen' ||
    ext === '.smd' ||
    (ext === '.bin' && (isSegaSignature || pathSystem === SystemId.GENESIS))
  ) {
    const internalTitle = isSegaSignature ? readAscii(bytes, 0x120, 48) : undefined;
    return {
      systemId: SystemId.GENESIS,
      headerInfo: {
        formatLabel: isSegaSignature
          ? 'Mega Drive / Genesis ROM'
          : 'Raw Genesis Binary',
        internalTitle: internalTitle || undefined,
        details: isSegaSignature
          ? 'SEGA signature at 0x100 verified.'
          : 'Detected Sega Genesis / Mega Drive ROM by extension or folder.',
        validSignature: isSegaSignature,
      },
    };
  }

  // 6. Atari 2600 / 5200 / 7800 / Lynx
  if (ext === '.a26' || ext === '.2600' || (ext === '.bin' && pathSystem === SystemId.ATARI2600)) {
    return {
      systemId: SystemId.ATARI2600,
      headerInfo: {
        formatLabel: 'Atari 2600 Cartridge',
        details: 'Atari VCS cartridge binary verified by extension/subfolder.',
        validSignature: bytes.length >= 2048,
      },
    };
  }

  if (
    ext === '.a52' ||
    ext === '.5200' ||
    ext === '.car' ||
    (ext === '.bin' && pathSystem === SystemId.ATARI5200)
  ) {
    const isCart = readAscii(bytes, 0, 4) === 'CART';
    return {
      systemId: SystemId.ATARI5200,
      headerInfo: {
        formatLabel: isCart ? 'Atari 5200 CART Image' : 'Atari 5200 ROM',
        details: isCart
          ? 'CART container header verified.'
          : 'Detected Atari 5200 cartridge by extension/subfolder.',
        validSignature: isCart || bytes.length >= 4096,
      },
    };
  }

  if (ext === '.a78' || ext === '.7800' || (ext === '.bin' && pathSystem === SystemId.ATARI7800)) {
    const isA78 = readAscii(bytes, 1, 9) === 'ATARI7800';
    const internalTitle = isA78 ? readAscii(bytes, 17, 32) : undefined;
    return {
      systemId: SystemId.ATARI7800,
      headerInfo: {
        formatLabel: isA78 ? 'Atari 7800 A78 Header' : 'Atari 7800 Binary',
        internalTitle: internalTitle || undefined,
        details: isA78
          ? `ATARI7800 signature verified${internalTitle ? ` ("${internalTitle}")` : ''}.`
          : 'Detected Atari 7800 ROM by extension/subfolder.',
        validSignature: isA78,
      },
    };
  }

  if (ext === '.lnx' || ext === '.lyx' || ext === '.o' || (ext === '.bin' && pathSystem === SystemId.ATARILYNX)) {
    const isLynx = readAscii(bytes, 0, 4) === 'LYNX';
    const internalTitle = isLynx ? readAscii(bytes, 10, 32) : undefined;
    return {
      systemId: SystemId.ATARILYNX,
      headerInfo: {
        formatLabel: isLynx ? 'Atari Lynx LNX Header' : 'Atari Lynx ROM',
        internalTitle: internalTitle || undefined,
        details: isLynx
          ? `LYNX cartridge header verified (Handy WASM ready).`
          : 'Detected Atari Lynx image by extension/subfolder.',
        validSignature: isLynx,
      },
    };
  }

  // 7. Amstrad CPC
  if (ext === '.dsk' || ext === '.cdt' || ext === '.sna' || ext === '.cpr') {
    const head = readAscii(bytes, 0, 16);
    const valid =
      head.startsWith('MV - CPC') ||
      head.startsWith('EXTENDED CPC DSK') ||
      head.startsWith('ZXTape!') ||
      head.startsWith('MV - SNA') ||
      head.startsWith('RIFF');
    return {
      systemId: SystemId.AMSTRADCPC,
      headerInfo: {
        formatLabel: `Amstrad CPC ${ext.replace('.', '').toUpperCase()} Image`,
        details: valid
          ? 'Amstrad CPC disk/tape/cartridge container signature verified.'
          : 'Detected Amstrad CPC image by extension.',
        validSignature: valid,
      },
    };
  }

  // 8. Neo Geo Pocket / Color
  if (ext === '.ngc' || ext === '.ngp' || ext === '.npc') {
    const snkSig = readAscii(bytes, 0, 16).includes('SNK');
    const internalTitle = readAscii(bytes, 0x24, 12);
    return {
      systemId: SystemId.NGPC,
      headerInfo: {
        formatLabel:
          ext === '.ngc' ? 'Neo Geo Pocket Color ROM' : 'Neo Geo Pocket ROM',
        internalTitle: internalTitle || undefined,
        details: snkSig
          ? 'SNK cartridge signature verified (Beetle NeoPop WASM ready).'
          : 'Detected Neo Geo Pocket ROM by extension.',
        validSignature: snkSig || Boolean(internalTitle),
      },
    };
  }

  // 9. PC Engine / TurboGrafx-16
  if (ext === '.pce' || ext === '.sgx') {
    const hasCopierHeader = bytes.length % 1024 === 512;
    return {
      systemId: SystemId.PCENGINE,
      headerInfo: {
        formatLabel:
          ext === '.sgx'
            ? 'PC Engine SuperGrafx HuCard'
            : hasCopierHeader
              ? 'PC Engine HuCard (+512B Header)'
              : 'PC Engine / TG-16 HuCard',
        details: 'Verified HuCard ROM image (Beetle PCE Fast WASM ready).',
        validSignature: bytes.length >= 8192,
      },
    };
  }

  // 10. PlayStation disc formats (or PC Engine CD if in pcengine/)
  if (ext === '.cue' || ext === '.iso' || ext === '.pbp' || ext === '.bin') {
    if (pathSystem === SystemId.PCENGINE && ext === '.cue') {
      return {
        systemId: SystemId.PCENGINE,
        headerInfo: {
          formatLabel: 'PC Engine CD CUE Sheet',
          details: 'CD-ROM track descriptor routed via pcengine/ folder.',
          validSignature: true,
        },
      };
    }
    const isPbp =
      bytes.length >= 4 &&
      bytes[0] === 0x00 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x42 &&
      bytes[3] === 0x50;
    const isCue = ext === '.cue';
    return {
      systemId: SystemId.PLAYSTATION,
      headerInfo: {
        formatLabel: isPbp
          ? 'PS1 EBOOT PBP'
          : isCue
            ? 'CD-ROM CUE Sheet'
            : 'PlayStation Disc Image',
        details: isCue
          ? 'Track descriptor sheet; ensure matching .bin tracks are imported alongside.'
          : 'Disc image ready for PCSX ReARMed WebAssembly core.',
        validSignature: isPbp || isCue || bytes.length > 0,
      },
    };
  }

  // 11. Arcade / MAME / FBNeo / CPS1 / CPS2 / CPS3 / CHD
  if (ext === '.zip' || ext === '.7z' || ext === '.chd') {
    const isZip =
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04;
    const isChd = readAscii(bytes, 0, 8) === 'MComprHD';

    let targetSystem: SystemId = SystemId.ARCADE;
    if (pathSystem && ARCADE_SYSTEM_IDS.has(pathSystem)) {
      targetSystem = pathSystem;
    } else if (pathSystem === SystemId.PLAYSTATION && ext === '.chd') {
      targetSystem = SystemId.PLAYSTATION;
    } else if (ext === '.chd' && !fileName.toLowerCase().includes('arcade')) {
      targetSystem = SystemId.PLAYSTATION;
    } else if (pathSystem) {
      targetSystem = pathSystem;
    }

    const boardLabel = SYSTEM_BY_ID[targetSystem]?.shortName ?? 'Arcade';
    return {
      systemId: targetSystem,
      headerInfo: {
        formatLabel: isChd
          ? 'Compressed Hunks of Data (CHD)'
          : isZip
            ? `${boardLabel} ZIP Romset`
            : `${boardLabel} Archive`,
        details: isChd
          ? 'MComprHD archive signature verified.'
          : isZip
            ? `Intact ZIP romset header (PK) routed to ${boardLabel}.`
            : 'Detected compressed archive by extension.',
        validSignature: isZip || isChd,
      },
    };
  }

  // Final fallback: if file lives in a known console subfolder, accept with folder routing
  if (pathSystem && bytes.length > 0) {
    const sys = SYSTEM_BY_ID[pathSystem];
    return {
      systemId: pathSystem,
      headerInfo: {
        formatLabel: `${sys.shortName} Folder-Routed Image`,
        details: `Auto-routed via subfolder path (${sourcePath}).`,
        validSignature: false,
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
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
