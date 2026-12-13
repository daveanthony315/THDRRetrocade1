import { SystemId } from '../domain/game';

export type CoreInstallStatus =
  | 'built_in_diagnostic'
  | 'installed_active'
  | 'not_installed';

export type CoreEngineType =
  | 'diagnostic'
  | 'jsnes'
  | 'libretro_wasm'
  | 'not_installed';

export interface EmulatorCoreDescriptor {
  id: string;
  systemId: SystemId | 'DIAGNOSTIC';
  phase: 'Reference' | 'Built-in' | 'WebAssembly' | 'Catalog Only';
  engineType: CoreEngineType;
  libretroCoreSlug?: string;
  displayName: string;
  engineName: string;
  targetLibretroCore: string;
  license: string;
  status: CoreInstallStatus;
  supportedExtensions: string[];
  biosRequirement: 'None' | 'Required (User-Supplied)' | 'Optional per Board';
  runtimeTarget: string;
  saveStateSupport: boolean;
  notes: string;
}

export interface DisplayPreferences {
  crtScanlines: boolean;
  integerScaling: boolean;
  aspectRatio: '4:3' | '16:9' | 'original';
  audioEnabled: boolean;
  audioVolume: number; // 0..1
}

export const DEFAULT_DISPLAY_PREFERENCES: DisplayPreferences = {
  crtScanlines: true,
  integerScaling: true,
  aspectRatio: '4:3',
  audioEnabled: true,
  audioVolume: 0.65,
};

const PREFS_KEY = 'classic_arcade_display_prefs_v1';

export function loadDisplayPreferences(): DisplayPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_DISPLAY_PREFERENCES;
    return { ...DEFAULT_DISPLAY_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_DISPLAY_PREFERENCES;
  }
}

export function saveDisplayPreferences(prefs: DisplayPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Modular Core Registry for CLASSIC ARCADE (21 Dedicated Systems + Diagnostic Reference).
 * Only empirically verified, locally cached/bundled cores report `installed_active`.
 * Systems without verified Emscripten WASM bundles remain honestly marked `not_installed`.
 */
export const CORE_REGISTRY: EmulatorCoreDescriptor[] = [
  {
    id: 'core_diagnostic_builtin',
    systemId: 'DIAGNOSTIC',
    phase: 'Reference',
    engineType: 'diagnostic',
    displayName: 'Vector Pulse Diagnostic Core',
    engineName: 'Classic Arcade Reference Core',
    targetLibretroCore: 'Built-in Canvas + Web Audio Reference Core',
    license: 'MIT (Original Built-in)',
    status: 'built_in_diagnostic',
    supportedExtensions: ['Diagnostic Bench'],
    biosRequirement: 'None',
    runtimeTarget: 'HTML5 Canvas 2D + Web Audio API',
    saveStateSupport: true,
    notes:
      'Built-in 60Hz reference bench verifying video frames, scanlines, audio, 8-slot save states, touch controls, and controller routing.',
  },
  // === NINTENDO ===
  {
    id: 'core_nes_jsnes',
    systemId: SystemId.NES,
    phase: 'Built-in',
    engineType: 'jsnes',
    displayName: 'NES Emulator Core (Built-in Offline)',
    engineName: 'JSNES 3.1.0 + fflate ZIP',
    targetLibretroCore: 'JSNES (Zero-Network Offline) · FCEUmm',
    license: 'Apache-2.0 / MIT',
    status: 'installed_active',
    supportedExtensions: ['.nes', '.unf', '.fds', '.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Bundled 60Hz Canvas + Web Audio + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Bundled zero-network NES core running iNES and NES Hacks (nesh) offline with keyboard, USB/Bluetooth gamepad, and touch controls.',
  },
  {
    id: 'core_snes_snes9x',
    systemId: SystemId.SNES,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'snes9x',
    displayName: 'Snes9x (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (snes9x)',
    targetLibretroCore: 'snes9x_libretro',
    license: 'Non-Commercial Open Source',
    status: 'installed_active',
    supportedExtensions: ['.sfc', '.smc', '.fig', '.swc', '.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active Snes9x WebAssembly core running LoROM/HiROM SNES titles with local offline core caching and save states.',
  },
  {
    id: 'core_gb_gambatte',
    systemId: SystemId.GB,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'gambatte',
    displayName: 'Gambatte GB (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (gambatte)',
    targetLibretroCore: 'gambatte_libretro',
    license: 'GPLv2',
    status: 'installed_active',
    supportedExtensions: ['.gb', '.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Cycle-accurate Game Boy (DMG) WebAssembly core running .gb cartridges offline.',
  },
  {
    id: 'core_gbc_gambatte',
    systemId: SystemId.GBC,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'gambatte',
    displayName: 'Gambatte GBC (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (gambatte)',
    targetLibretroCore: 'gambatte_libretro',
    license: 'GPLv2',
    status: 'installed_active',
    supportedExtensions: ['.gbc', '.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Cycle-accurate Game Boy Color WebAssembly core running .gbc cartridges offline.',
  },
  {
    id: 'core_gba_mgba',
    systemId: SystemId.GBA,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'mgba',
    displayName: 'mGBA (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (mgba)',
    targetLibretroCore: 'mgba_libretro',
    license: 'MPL-2.0',
    status: 'installed_active',
    supportedExtensions: ['.gba', '.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'High-accuracy 32-bit Game Boy Advance WebAssembly core with built-in open HLE BIOS.',
  },

  // === SEGA ===
  {
    id: 'core_genesis_gpgx',
    systemId: SystemId.GENESIS,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'genesis_plus_gx',
    displayName: 'Genesis Plus GX (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (genesis_plus_gx)',
    targetLibretroCore: 'genesis_plus_gx_libretro',
    license: 'Custom Open Source (Non-Commercial)',
    status: 'installed_active',
    supportedExtensions: ['.md', '.gen', '.smd', '.sms', '.bin', '.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active Genesis Plus GX WebAssembly core supporting Sega Genesis, Mega Drive, and Master System cartridges.',
  },
  {
    id: 'core_gamegear_gpgx',
    systemId: SystemId.GAMEGEAR,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'genesis_plus_gx',
    displayName: 'Genesis Plus GX — Game Gear (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (genesis_plus_gx)',
    targetLibretroCore: 'genesis_plus_gx_libretro',
    license: 'Custom Open Source (Non-Commercial)',
    status: 'installed_active',
    supportedExtensions: ['.gg', '.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Dedicated Sega Game Gear WebAssembly runtime powered by Genesis Plus GX.',
  },

  // === ARCADE & CAPCOM ===
  {
    id: 'core_arcade_fbneo',
    systemId: SystemId.ARCADE,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'fbneo',
    displayName: 'FinalBurn Neo (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (fbneo)',
    targetLibretroCore: 'fbneo_libretro',
    license: 'FBNeo Non-Commercial License',
    status: 'installed_active',
    supportedExtensions: ['.zip', '.7z'],
    biosRequirement: 'Optional per Board',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active multi-board Arcade WebAssembly core. Keep .zip romsets zipped and matched to FBNeo revisions.',
  },
  {
    id: 'core_mame_2003_plus',
    systemId: SystemId.MAME,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'mame2003_plus',
    displayName: 'MAME 2003-Plus (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (mame2003_plus)',
    targetLibretroCore: 'mame2003_plus_libretro',
    license: 'MAME / GPLv2',
    status: 'installed_active',
    supportedExtensions: ['.zip'],
    biosRequirement: 'Optional per Board',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active MAME 2003-Plus WebAssembly core ready to play the included legal MAMEdev free arcade ROMs offline.',
  },
  {
    id: 'core_fbneo_dedicated',
    systemId: SystemId.FBNEO,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'fbneo',
    displayName: 'FinalBurn Neo Dedicated (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (fbneo)',
    targetLibretroCore: 'fbneo_libretro',
    license: 'FBNeo Non-Commercial License',
    status: 'installed_active',
    supportedExtensions: ['.zip', '.7z'],
    biosRequirement: 'Optional per Board',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active FinalBurn Neo WebAssembly core for FBNeo arcade sets and Neo Geo boards.',
  },
  {
    id: 'core_cps1_fba',
    systemId: SystemId.CPS1,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'fbalpha2012_cps1',
    displayName: 'FBAlpha 2012 CPS-1 (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (fbalpha2012_cps1)',
    targetLibretroCore: 'fbalpha2012_cps1_libretro',
    license: 'FBAlpha Non-Commercial License',
    status: 'installed_active',
    supportedExtensions: ['.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Lightweight dedicated Capcom CPS-1 WebAssembly core (~3 MB) for fast mobile and desktop launch.',
  },
  {
    id: 'core_cps2_fba',
    systemId: SystemId.CPS2,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'fbalpha2012_cps2',
    displayName: 'FBAlpha 2012 CPS-2 (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (fbalpha2012_cps2)',
    targetLibretroCore: 'fbalpha2012_cps2_libretro',
    license: 'FBAlpha Non-Commercial License',
    status: 'installed_active',
    supportedExtensions: ['.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Lightweight dedicated Capcom CPS-2 QSound WebAssembly core (~3 MB) for arcade .zip sets.',
  },
  {
    id: 'core_cps3_fbneo',
    systemId: SystemId.CPS3,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'fbneo',
    displayName: 'FinalBurn Neo CPS-3 (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (fbneo)',
    targetLibretroCore: 'fbneo_libretro',
    license: 'FBNeo Non-Commercial License',
    status: 'installed_active',
    supportedExtensions: ['.zip'],
    biosRequirement: 'Optional per Board',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active FinalBurn Neo WebAssembly driver supporting CPS-3 arcade .zip sets (requires sufficient device RAM).',
  },

  // === ATARI ===
  {
    id: 'core_atari2600_stella',
    systemId: SystemId.ATARI2600,
    phase: 'Catalog Only',
    engineType: 'not_installed',
    displayName: 'Stella 2014 (Not Bundled)',
    engineName: 'Pending Verified Emscripten Core',
    targetLibretroCore: 'stella2014_libretro',
    license: 'GPLv2',
    status: 'not_installed',
    supportedExtensions: ['.a26', '.2600'],
    biosRequirement: 'None',
    runtimeTarget: 'Catalog & Subfolder Auto-Routing Active',
    saveStateSupport: false,
    notes:
      'Atari 2600 ROM import, SHA-256 verification, and atari2600/ folder routing work today. No verified v1.22.2 Emscripten WASM binary is bundled yet.',
  },
  {
    id: 'core_atari5200_a5200',
    systemId: SystemId.ATARI5200,
    phase: 'Catalog Only',
    engineType: 'not_installed',
    displayName: 'a5200 (Not Bundled)',
    engineName: 'Pending Verified Emscripten Core',
    targetLibretroCore: 'a5200_libretro',
    license: 'GPLv2',
    status: 'not_installed',
    supportedExtensions: ['.a52', '.5200', '.car'],
    biosRequirement: 'Required (User-Supplied)',
    runtimeTarget: 'Catalog & Subfolder Auto-Routing Active',
    saveStateSupport: false,
    notes:
      'Atari 5200 ROM import and atari5200/ folder routing work today. Playback requires a verified a5200 core and user 5200.rom BIOS.',
  },
  {
    id: 'core_atari7800_prosystem',
    systemId: SystemId.ATARI7800,
    phase: 'Catalog Only',
    engineType: 'not_installed',
    displayName: 'ProSystem (Not Bundled)',
    engineName: 'Pending Verified Emscripten Core',
    targetLibretroCore: 'prosystem_libretro',
    license: 'GPLv2',
    status: 'not_installed',
    supportedExtensions: ['.a78', '.7800'],
    biosRequirement: 'None',
    runtimeTarget: 'Catalog & Subfolder Auto-Routing Active',
    saveStateSupport: false,
    notes:
      'Atari 7800 .a78 header verification and atari7800/arari7800 folder routing work today. No verified v1.22.2 Emscripten WASM binary is bundled yet.',
  },
  {
    id: 'core_atarilynx_handy',
    systemId: SystemId.ATARILYNX,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'handy',
    displayName: 'Handy (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (handy)',
    targetLibretroCore: 'handy_libretro',
    license: 'Zlib',
    status: 'installed_active',
    supportedExtensions: ['.lnx', '.lyx', '.o', '.zip'],
    biosRequirement: 'Optional per Board',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active Handy WebAssembly core running Atari Lynx .lnx cartridges with local offline core caching.',
  },

  // === CLASSIC & 32-BIT ===
  {
    id: 'core_amstradcpc_cap32',
    systemId: SystemId.AMSTRADCPC,
    phase: 'Catalog Only',
    engineType: 'not_installed',
    displayName: 'Caprice32 (Not Bundled)',
    engineName: 'Pending Verified Emscripten Core',
    targetLibretroCore: 'cap32_libretro',
    license: 'GPLv2',
    status: 'not_installed',
    supportedExtensions: ['.dsk', '.cdt', '.sna', '.cpr'],
    biosRequirement: 'None',
    runtimeTarget: 'Catalog & Subfolder Auto-Routing Active',
    saveStateSupport: false,
    notes:
      'Amstrad CPC .dsk/.cdt/.sna/.cpr validation and amstradcpc/ folder routing work today. No verified v1.22.2 Emscripten WASM binary is bundled yet.',
  },
  {
    id: 'core_ngpc_neopop',
    systemId: SystemId.NGPC,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'mednafen_ngp',
    displayName: 'Beetle NeoPop (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (mednafen_ngp)',
    targetLibretroCore: 'mednafen_ngp_libretro',
    license: 'GPLv2',
    status: 'installed_active',
    supportedExtensions: ['.ngc', '.ngp', '.npc', '.zip'],
    biosRequirement: 'None',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active Beetle NeoPop WebAssembly core running Neo Geo Pocket and Neo Geo Pocket Color ROMs offline.',
  },
  {
    id: 'core_pcengine_pcefast',
    systemId: SystemId.PCENGINE,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'mednafen_pce_fast',
    displayName: 'Beetle PCE Fast (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (mednafen_pce_fast)',
    targetLibretroCore: 'mednafen_pce_fast_libretro',
    license: 'GPLv2',
    status: 'installed_active',
    supportedExtensions: ['.pce', '.sgx', '.zip'],
    biosRequirement: 'Optional per Board',
    runtimeTarget: 'Locally Cached Libretro WASM + 8-Slot Save States',
    saveStateSupport: true,
    notes:
      'Active Beetle PCE Fast WebAssembly core running PC Engine / TurboGrafx-16 HuCard ROMs offline.',
  },
  {
    id: 'core_psx_pcsx_rearmed',
    systemId: SystemId.PLAYSTATION,
    phase: 'WebAssembly',
    engineType: 'libretro_wasm',
    libretroCoreSlug: 'pcsx_rearmed',
    displayName: 'PCSX ReARMed (WebAssembly)',
    engineName: 'RetroArch Libretro WASM (pcsx_rearmed)',
    targetLibretroCore: 'pcsx_rearmed_libretro',
    license: 'GPLv2',
    status: 'installed_active',
    supportedExtensions: ['.pbp', '.iso', '.chd', '.cue', '.bin'],
    biosRequirement: 'Required (User-Supplied)',
    runtimeTarget: 'Locally Cached Libretro WASM + User BIOS / HLE',
    saveStateSupport: true,
    notes:
      'Active PCSX ReARMed WebAssembly core. Automatically mounts your verified 512 KB PlayStation BIOS when present in the BIOS Vault.',
  },
];

export const UNIQUE_WASM_CORE_SLUGS: string[] = Array.from(
  new Set(
    CORE_REGISTRY.map((c) => c.libretroCoreSlug).filter(
      (s): s is string => Boolean(s),
    ),
  ),
);

export function getCoreForSystem(systemId: SystemId): EmulatorCoreDescriptor {
  return (
    CORE_REGISTRY.find((c) => c.systemId === systemId) ?? CORE_REGISTRY[0]
  );
}

export function isCoreRunnable(systemId: SystemId): boolean {
  const core = getCoreForSystem(systemId);
  return (
    core.status === 'installed_active' || core.status === 'built_in_diagnostic'
  );
}
