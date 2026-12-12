import { SystemId } from '../domain/game';

export type CoreInstallStatus =
  | 'built_in_diagnostic'
  | 'installed_active'
  | 'not_installed';

export interface EmulatorCoreDescriptor {
  id: string;
  systemId: SystemId | 'DIAGNOSTIC';
  phase: 'Reference' | 'Phase 1' | 'Phase 2' | 'Phase 3';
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
 * Modular Core Registry for CLASSIC ARCADE Beta 0.1.
 * Only truly integrated, runnable cores report `installed_active` or `built_in_diagnostic`.
 * Uninstalled cores remain explicitly marked `not_installed` until verified binaries/WASM modules are wired.
 */
export const CORE_REGISTRY: EmulatorCoreDescriptor[] = [
  {
    id: 'core_diagnostic_builtin',
    systemId: 'DIAGNOSTIC',
    phase: 'Reference',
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
      'Built-in 60Hz reference game verifying video frames, scanlines, synthesized audio, pause/resume lifecycle, 8-slot visual save states, touch controls, and controller routing.',
  },
  {
    id: 'core_nes_jsnes',
    systemId: SystemId.NES,
    phase: 'Phase 1',
    displayName: 'NES Emulator Core (Active)',
    engineName: 'JSNES 3.1.0 + fflate ZIP',
    targetLibretroCore: 'JSNES (Web/Android WebView) · FCEUmm (Future Native)',
    license: 'Apache-2.0 (JSNES) / MIT (fflate)',
    status: 'installed_active',
    supportedExtensions: ['.nes', '.zip (containing .nes)'],
    biosRequirement: 'None',
    runtimeTarget: 'Active 60Hz Canvas + Web Audio + 8-Slot JSON Save States',
    saveStateSupport: true,
    notes:
      'Active Phase 1 NES emulator running real iNES (.nes and .zip) homebrew ROMs (NROM, MMC1, UxROM, CNROM, MMC3) with keyboard, gamepad, and Android touch controls.',
  },
  {
    id: 'core_gb_planned',
    systemId: SystemId.GAMEBOY,
    phase: 'Phase 1',
    displayName: 'Game Boy / GBC / GBA Core',
    engineName: 'Pending Native/WASM Integration',
    targetLibretroCore: 'Gambatte / SameBoy / mGBA (Libretro)',
    license: 'GPLv2 / MIT / MPL-2.0',
    status: 'not_installed',
    supportedExtensions: ['.gb', '.gbc', '.gba'],
    biosRequirement: 'None',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter (Planned)',
    saveStateSupport: false,
    notes:
      'Phase 1B/2 target. ROM import, header inspection, and library cataloging work today; emulator playback awaits a verified DMG/GBC/GBA core module.',
  },
  {
    id: 'core_snes_snes9x',
    systemId: SystemId.SNES,
    phase: 'Phase 2',
    displayName: 'SNES Core Adapter',
    engineName: 'Pending Native/WASM Integration',
    targetLibretroCore: 'Snes9x / bsnes (Libretro)',
    license: 'Non-Commercial / GPLv3',
    status: 'not_installed',
    supportedExtensions: ['.sfc', '.smc', '.fig', '.swc'],
    biosRequirement: 'None',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter (Planned)',
    saveStateSupport: false,
    notes:
      'Phase 2 target. Requires integrating an ABI-matched SNES core with license verification before SNES playback is enabled.',
  },
  {
    id: 'core_genesis_gpgx',
    systemId: SystemId.GENESIS,
    phase: 'Phase 2',
    displayName: 'Sega Genesis Core Adapter',
    engineName: 'Pending Native/WASM Integration',
    targetLibretroCore: 'Genesis Plus GX (Libretro)',
    license: 'Custom Open Source (Non-Commercial)',
    status: 'not_installed',
    supportedExtensions: ['.md', '.gen', '.smd', '.sms', '.gg'],
    biosRequirement: 'None',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter (Planned)',
    saveStateSupport: false,
    notes:
      'Phase 2 target. Supports 3-button and 6-button controller layouts once the core module is integrated.',
  },
  {
    id: 'core_psx_beetle',
    systemId: SystemId.PLAYSTATION,
    phase: 'Phase 3',
    displayName: 'PlayStation Core Adapter',
    engineName: 'Pending Native Integration',
    targetLibretroCore: 'Beetle PSX / DuckStation (Libretro)',
    license: 'GPLv2 / GPLv3',
    status: 'not_installed',
    supportedExtensions: ['.cue', '.chd', '.iso', '.pbp', '.bin'],
    biosRequirement: 'Required (User-Supplied)',
    runtimeTarget: 'Native Android ARM64 Libretro Core (Planned)',
    saveStateSupport: false,
    notes:
      'Phase 3 target. Requires both a native PlayStation core binary and a locally validated 512 KB user-supplied BIOS file.',
  },
  {
    id: 'core_arcade_fbneo',
    systemId: SystemId.ARCADE,
    phase: 'Phase 3',
    displayName: 'Arcade / MAME Core Adapter',
    engineName: 'Pending Native Integration',
    targetLibretroCore: 'FinalBurn Neo / MAME 2003-Plus',
    license: 'GPLv2 / MAME License',
    status: 'not_installed',
    supportedExtensions: ['.zip', '.7z', '.chd'],
    biosRequirement: 'Optional per Board',
    runtimeTarget: 'Native Android ARM64 Libretro Core (Planned)',
    saveStateSupport: false,
    notes:
      'Phase 3 target. Arcade ROM archives must match the exact romset revision expected by the integrated core.',
  },
];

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
