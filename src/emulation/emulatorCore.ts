import { SystemId } from '../domain/game';

export type CoreInstallStatus = 'built_in_diagnostic' | 'not_installed';

export interface EmulatorCoreDescriptor {
  id: string;
  systemId: SystemId | 'DIAGNOSTIC';
  displayName: string;
  targetLibretroCore: string;
  license: string;
  status: CoreInstallStatus;
  supportedExtensions: string[];
  biosRequirement: 'None' | 'Required (User-Supplied)' | 'Optional per Board';
  runtimeTarget: string;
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
 * Mirrors `emulation/EmulatorCore.kt` and `CoreRegistry`.
 * Commercial system cores remain cleanly decoupled until legally distributable
 * Libretro native (.so) or WebAssembly core adapters are supplied.
 */
export const CORE_REGISTRY: EmulatorCoreDescriptor[] = [
  {
    id: 'core_diagnostic_builtin',
    systemId: 'DIAGNOSTIC',
    displayName: 'Classic Arcade Diagnostic Core',
    targetLibretroCore: 'Built-in Canvas + Web Audio Reference Core',
    license: 'MIT (Original Built-in)',
    status: 'built_in_diagnostic',
    supportedExtensions: ['Homebrew Bench'],
    biosRequirement: 'None',
    runtimeTarget: 'HTML5 Canvas 2D + Web Audio API',
    notes:
      'Active reference implementation of the EmulatorCore contract verifying 60Hz video output, scanlines, synthesized audio, pause/resume lifecycle, save states, and live gamepad routing.',
  },
  {
    id: 'core_nes_fceumm',
    systemId: SystemId.NES,
    displayName: 'NES Core Adapter',
    targetLibretroCore: 'FCEUmm / Mesen (Libretro)',
    license: 'GPLv2 / GPLv3',
    status: 'not_installed',
    supportedExtensions: ['.nes', '.unf', '.fds'],
    biosRequirement: 'None',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter',
    notes: 'Requires compiling and attaching a signed Libretro NES core binary.',
  },
  {
    id: 'core_snes_snes9x',
    systemId: SystemId.SNES,
    displayName: 'SNES Core Adapter',
    targetLibretroCore: 'Snes9x / bsnes (Libretro)',
    license: 'Non-Commercial / GPLv3',
    status: 'not_installed',
    supportedExtensions: ['.sfc', '.smc', '.fig', '.swc'],
    biosRequirement: 'None',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter',
    notes: 'Requires integrating an ABI-matched SNES core adapter with explicit license notice.',
  },
  {
    id: 'core_genesis_gpgx',
    systemId: SystemId.GENESIS,
    displayName: 'Sega Genesis Core Adapter',
    targetLibretroCore: 'Genesis Plus GX (Libretro)',
    license: 'Custom Open Source (Non-Commercial)',
    status: 'not_installed',
    supportedExtensions: ['.md', '.gen', '.smd'],
    biosRequirement: 'None',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter',
    notes: 'Supports 3-button and 6-button controller layouts once core binary is attached.',
  },
  {
    id: 'core_gb_mgba',
    systemId: SystemId.GAMEBOY,
    displayName: 'Game Boy Core Adapter',
    targetLibretroCore: 'Gambatte / mGBA (Libretro)',
    license: 'GPLv2 / MPL-2.0',
    status: 'not_installed',
    supportedExtensions: ['.gb', '.gbc', '.gba'],
    biosRequirement: 'None',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter',
    notes: 'Handles DMG, GBC, and GBA cartridge SRAM persistence through the repository boundary.',
  },
  {
    id: 'core_psx_beetle',
    systemId: SystemId.PLAYSTATION,
    displayName: 'PlayStation Core Adapter',
    targetLibretroCore: 'Beetle PSX / DuckStation (Libretro)',
    license: 'GPLv2 / GPLv3',
    status: 'not_installed',
    supportedExtensions: ['.cue', '.chd', '.iso', '.pbp', '.bin'],
    biosRequirement: 'Required (User-Supplied)',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter',
    notes: 'Requires both a PlayStation core binary and a locally validated 512 KB user BIOS image.',
  },
  {
    id: 'core_arcade_fbneo',
    systemId: SystemId.ARCADE,
    displayName: 'Arcade / MAME Core Adapter',
    targetLibretroCore: 'FinalBurn Neo / MAME 2003-Plus',
    license: 'GPLv2 / MAME License',
    status: 'not_installed',
    supportedExtensions: ['.zip', '.7z', '.chd'],
    biosRequirement: 'Optional per Board',
    runtimeTarget: 'Libretro Native (.so) / WASM Adapter',
    notes: 'ROM archives must match the exact romset revision expected by the integrated core.',
  },
];

export function getCoreForSystem(systemId: SystemId): EmulatorCoreDescriptor {
  return (
    CORE_REGISTRY.find((c) => c.systemId === systemId) ?? CORE_REGISTRY[0]
  );
}
