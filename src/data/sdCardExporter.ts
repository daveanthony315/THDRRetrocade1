import { zipSync } from 'fflate';
import {
  ARCADE_SYSTEM_IDS,
  BiosEntry,
  deriveGameTitle,
  detectSystemAndHeader,
  formatBytes,
  GameEntry,
  SYSTEM_BY_ID,
  SYSTEM_CATALOG,
  SystemId,
} from '../domain/game';
import { DisplayPreferences } from '../emulation/emulatorCore';
import { ArcadeControl, ControlBinding } from '../input/controllerInput';
import { base64ToArrayBuffer } from '../platform/androidBridge';
import { getDesktopBridge } from '../platform/desktopBridge';
import {
  EmuDeckHomebrewItem,
  getEmuDeckFileUrl,
} from './emudeckHomebrew';
import { gameRepository } from './gameRepository';
import {
  getGitHubRawFileUrl,
  GitHubRepoConfig,
  GitHubRomCatalogItem,
  streamGitHubFileBytes,
} from './githubRepo';
import retroMuralBgUrl from '../assets/retro-mural-bg.jpeg';

/** Usable capacity of a standard 32 GB microSD card (~29.8 GiB formatted FAT32/exFAT) */
export const SD_CARD_32GB_USABLE_BYTES = 31_997_509_632;
/** FAT32 single-file size ceiling (4 GiB - 1 byte) */
export const FAT32_MAX_FILE_BYTES = 4_294_967_295;
/** Safe in-memory browser ZIP ceiling before recommending Direct SD Card Write */
export const SAFE_BROWSER_ZIP_BYTES = 1_500_000_000;

export type SdCardPresetId =
  | 'retroarch_batocera'
  | 'onion_garlic'
  | 'arkos_emuelec';

export interface SdCardPreset {
  id: SdCardPresetId;
  label: string;
  shortLabel: string;
  compatibleDevices: string;
  romsRoot: string; // '' when system folders sit directly on SD root
  biosDir: string;
  savesDir: string;
  themesRoot: string;
  retroarchConfigPath: string;
  artworkSubfolder: string; // 'Imgs' for Onion/Garlic, 'images' for ES/Batocera/ArkOS
  systemFolders: Record<SystemId, string>;
}

export const SD_CARD_PRESETS: Record<SdCardPresetId, SdCardPreset> = {
  retroarch_batocera: {
    id: 'retroarch_batocera',
    label: 'RetroArch / Batocera / EmuDeck / ES-DE',
    shortLabel: 'RetroArch / Batocera',
    compatibleDevices:
      'RetroArch, EmuDeck (Steam Deck), Batocera, RetroPie, ES-DE, Daijisho, Android',
    romsRoot: 'roms',
    biosDir: 'bios',
    savesDir: 'saves',
    themesRoot: 'themes/THDR-RetroCade',
    retroarchConfigPath: 'retroarch/retroarch-thdr-retrocade.cfg',
    artworkSubfolder: 'images',
    systemFolders: {
      [SystemId.NES]: 'nes',
      [SystemId.SNES]: 'snes',
      [SystemId.GB]: 'gb',
      [SystemId.GBC]: 'gbc',
      [SystemId.GBA]: 'gba',
      [SystemId.GENESIS]: 'megadrive',
      [SystemId.GAMEGEAR]: 'gamegear',
      [SystemId.ARCADE]: 'arcade',
      [SystemId.MAME]: 'mame',
      [SystemId.FBNEO]: 'fbneo',
      [SystemId.CPS1]: 'cps1',
      [SystemId.CPS2]: 'cps2',
      [SystemId.CPS3]: 'cps3',
      [SystemId.ATARI2600]: 'atari2600',
      [SystemId.ATARI5200]: 'atari5200',
      [SystemId.ATARI7800]: 'atari7800',
      [SystemId.ATARILYNX]: 'lynx',
      [SystemId.AMSTRADCPC]: 'amstradcpc',
      [SystemId.NGPC]: 'ngpc',
      [SystemId.PCENGINE]: 'pcengine',
      [SystemId.PLAYSTATION]: 'psx',
    },
  },
  onion_garlic: {
    id: 'onion_garlic',
    label: 'OnionOS / GarlicOS (Miyoo Mini & RG35XX)',
    shortLabel: 'OnionOS / GarlicOS',
    compatibleDevices:
      'Miyoo Mini / Mini+, Anbernic RG35XX (GarlicOS / Koriki), MiniUI / MinUI',
    romsRoot: 'Roms',
    biosDir: 'BIOS',
    savesDir: 'Saves',
    themesRoot: 'Themes/THDR-RetroCade',
    retroarchConfigPath: 'RetroArch/.retroarch/retroarch-thdr-retrocade.cfg',
    artworkSubfolder: 'Imgs',
    systemFolders: {
      [SystemId.NES]: 'FC',
      [SystemId.SNES]: 'SFC',
      [SystemId.GB]: 'GB',
      [SystemId.GBC]: 'GBC',
      [SystemId.GBA]: 'GBA',
      [SystemId.GENESIS]: 'MD',
      [SystemId.GAMEGEAR]: 'GG',
      [SystemId.ARCADE]: 'ARCADE',
      [SystemId.MAME]: 'MAME',
      [SystemId.FBNEO]: 'FBNEO',
      [SystemId.CPS1]: 'CPS1',
      [SystemId.CPS2]: 'CPS2',
      [SystemId.CPS3]: 'CPS3',
      [SystemId.ATARI2600]: 'ATARI',
      [SystemId.ATARI5200]: 'FIFTYTWO',
      [SystemId.ATARI7800]: 'SEVENTYEIGHT',
      [SystemId.ATARILYNX]: 'LYNX',
      [SystemId.AMSTRADCPC]: 'CPC',
      [SystemId.NGPC]: 'NGP',
      [SystemId.PCENGINE]: 'PCE',
      [SystemId.PLAYSTATION]: 'PS',
    },
  },
  arkos_emuelec: {
    id: 'arkos_emuelec',
    label: 'ArkOS / EmuELEC / JELOS / ROCKNIX',
    shortLabel: 'ArkOS / EmuELEC',
    compatibleDevices:
      'Anbernic RG351/353/405/505, Powkiddy RGB30/X55, R36S, TrimUI, EmuELEC TV boxes',
    romsRoot: '',
    biosDir: 'bios',
    savesDir: 'saves',
    themesRoot: 'themes/THDR-RetroCade',
    retroarchConfigPath: 'retroarch/retroarch-thdr-retrocade.cfg',
    artworkSubfolder: 'images',
    systemFolders: {
      [SystemId.NES]: 'nes',
      [SystemId.SNES]: 'snes',
      [SystemId.GB]: 'gb',
      [SystemId.GBC]: 'gbc',
      [SystemId.GBA]: 'gba',
      [SystemId.GENESIS]: 'megadrive',
      [SystemId.GAMEGEAR]: 'gamegear',
      [SystemId.ARCADE]: 'arcade',
      [SystemId.MAME]: 'mame',
      [SystemId.FBNEO]: 'fbneo',
      [SystemId.CPS1]: 'cps1',
      [SystemId.CPS2]: 'cps2',
      [SystemId.CPS3]: 'cps3',
      [SystemId.ATARI2600]: 'atari2600',
      [SystemId.ATARI5200]: 'atari5200',
      [SystemId.ATARI7800]: 'atari7800',
      [SystemId.ATARILYNX]: 'lynx',
      [SystemId.AMSTRADCPC]: 'amstradcpc',
      [SystemId.NGPC]: 'ngpc',
      [SystemId.PCENGINE]: 'pcengine',
      [SystemId.PLAYSTATION]: 'psx',
    },
  },
};

export interface ExtraDiskRomFile {
  id: string;
  file: File;
  fileName: string;
  title: string;
  systemId: SystemId;
  sizeBytes: number;
  sourcePath: string;
}

export interface SdCardExportOptions {
  presetId: SdCardPresetId;
  games: GameEntry[];
  biosList: BiosEntry[];
  githubItems: GitHubRomCatalogItem[];
  githubConfig?: GitHubRepoConfig;
  githubToken?: string;
  emudeckItems?: EmuDeckHomebrewItem[];
  extraDiskFiles?: ExtraDiskRomFile[];
  displayPrefs?: DisplayPreferences;
  bindings?: ControlBinding[];
  activeControllerProfileName?: string;
  includeLocalRoms: boolean;
  includeGithubRoms: boolean;
  includeEmudeckRoms: boolean;
  includeBios: boolean;
  includeThemeAndFrontend: boolean;
  includeBoxArtAndGamelists: boolean;
  includeSavesAndConfig: boolean;
  selectedSystems: SystemId[] | null; // null = all systems
}

export interface SdCardExportProgress {
  completed: number;
  total: number;
  writtenBytes: number;
  currentFile: string;
}

export interface SdCardExportSummary {
  exportedRoms: number;
  exportedBios: number;
  exportedThemeFiles: number;
  exportedArtwork: number;
  exportedSaves: number;
  skippedCount: number;
  totalBytes: number;
  targetLabel: string;
  targetPath?: string;
}

interface PlannedSdFile {
  relativePath: string;
  fileName: string;
  systemId?: SystemId;
  kind: 'rom' | 'bios' | 'theme' | 'art' | 'config' | 'save';
  estimatedBytes: number;
  meta?: {
    title: string;
    description: string;
    favorite: boolean;
    artRelativePath?: string;
    gameId?: string;
  };
  loadBytes: () => Promise<Uint8Array | null>;
}

interface DirectoryHandleLike {
  name: string;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<DirectoryHandleLike>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<{
    createWritable(): Promise<{
      write(data: Uint8Array | ArrayBuffer | Blob | string): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

export function isCrossOriginSubframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.self === window.top) return false;
    return window.top?.location.origin !== window.location.origin;
  } catch {
    return true;
  }
}

export function hasDirectoryPickerApi(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === 'function'
  );
}

export function hasNativeDesktopSdWrite(): boolean {
  const bridge = getDesktopBridge();
  return Boolean(
    bridge?.pickSdCardOutputFolder &&
      bridge?.writeSdCardFileBase64 &&
      bridge?.ensureSdCardDir,
  );
}

export function supportsDirectSdCardWrite(): boolean {
  return (
    hasNativeDesktopSdWrite() ||
    (hasDirectoryPickerApi() && !isCrossOriginSubframe())
  );
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export class DirectWriteBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DirectWriteBlockedError';
  }
}

/**
 * Strips characters disallowed by FAT32 / exFAT SD card filesystems so files
 * copy cleanly onto any handheld microSD card without OS write errors.
 */
export function sanitizeSdFileName(rawName: string): string {
  const cleaned = rawName
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
  return cleaned || 'rom_file.bin';
}

function getFileStem(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function getSdSystemPath(
  preset: SdCardPreset,
  systemId: SystemId,
): string {
  const folder = preset.systemFolders[systemId] || systemId.toLowerCase();
  return preset.romsRoot ? `${preset.romsRoot}/${folder}` : folder;
}

/**
 * Classifies additional user-picked local ROM files/folders (for large up-to-32GB SD card builds)
 * without copying them into browser IndexedDB first.
 */
export async function classifyExtraDiskFiles(
  fileList: FileList | File[],
): Promise<ExtraDiskRomFile[]> {
  const files = Array.from(fileList);
  const results: ExtraDiskRomFile[] = [];

  for (const file of files) {
    if (!file || file.size <= 0) continue;
    const relPath =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name;
    if (relPath.includes('__MACOSX') || file.name.startsWith('._')) continue;

    // Read only first 64 KB for header detection so multi-hundred-MB PS1/CHD files classify instantly
    const headerSlice = await file.slice(0, 65536).arrayBuffer();
    const detected = detectSystemAndHeader(
      file.name,
      new Uint8Array(headerSlice),
      relPath,
    );
    if (!detected) continue;

    results.push({
      id: `disk_${relPath}_${file.size}_${file.lastModified}`,
      file,
      fileName: file.name,
      title: deriveGameTitle(file.name),
      systemId: detected.systemId,
      sizeBytes: file.size,
      sourcePath: relPath,
    });
  }

  return results;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const meta = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    if (meta.includes(';base64')) {
      return new Uint8Array(base64ToArrayBuffer(body));
    }
    return new TextEncoder().encode(decodeURIComponent(body));
  } catch {
    return null;
  }
}

async function fetchAssetBytes(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength > 0 ? new Uint8Array(buf) : null;
  } catch {
    return null;
  }
}

function buildEmulationStationRootThemeXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- THDR RetroCade Native EmulationStation Theme (Batocera / ArkOS / EmuELEC / RetroPie / ES-DE) -->
<theme>
  <formatVersion>4</formatVersion>

  <view name="system">
    <image name="background" extra="true">
      <origin>0 0</origin>
      <pos>0 0</pos>
      <size>1 1</size>
      <path>./art/retro-mural-bg.jpg</path>
    </image>
    <image name="scrim" extra="true">
      <origin>0 0</origin>
      <pos>0 0</pos>
      <size>1 1</size>
      <color>080412B8</color>
    </image>
    <carousel name="systemcarousel">
      <type>horizontal</type>
      <pos>0 0.32</pos>
      <size>1 0.36</size>
      <color>100920D8</color>
      <logoScale>1.25</logoScale>
      <logoSize>0.26 0.22</logoSize>
      <maxLogoCount>3</maxLogoCount>
    </carousel>
    <text name="systemInfo">
      <pos>0 0.72</pos>
      <size>1 0.08</size>
      <alignment>center</alignment>
      <color>00F0FFFF</color>
      <backgroundColor>080412CC</backgroundColor>
      <fontSize>0.032</fontSize>
    </text>
    <helpsystem name="help">
      <pos>0.03 0.94</pos>
      <textColor>C4BDD8FF</textColor>
      <iconColor>00F0FFFF</iconColor>
    </helpsystem>
  </view>

  <view name="basic, detailed, video, grid">
    <image name="background" extra="true">
      <origin>0 0</origin>
      <pos>0 0</pos>
      <size>1 1</size>
      <path>./art/retro-mural-bg.jpg</path>
    </image>
    <image name="scrim" extra="true">
      <origin>0 0</origin>
      <pos>0 0</pos>
      <size>1 1</size>
      <color>080412D8</color>
    </image>
    <textlist name="gamelist">
      <pos>0.03 0.14</pos>
      <size>0.46 0.75</size>
      <selectorColor>00F0FF44</selectorColor>
      <selectedColor>00F0FFFF</selectedColor>
      <primaryColor>F8F6FFFF</primaryColor>
      <secondaryColor>A84BFFFF</secondaryColor>
      <alignment>left</alignment>
      <fontSize>0.03</fontSize>
    </textlist>
    <image name="md_image">
      <origin>0.5 0.5</origin>
      <pos>0.74 0.42</pos>
      <maxSize>0.40 0.48</maxSize>
    </image>
    <text name="md_description">
      <pos>0.53 0.70</pos>
      <size>0.44 0.20</size>
      <color>C4BDD8FF</color>
      <fontSize>0.024</fontSize>
    </text>
    <helpsystem name="help">
      <pos>0.03 0.94</pos>
      <textColor>C4BDD8FF</textColor>
      <iconColor>00F0FFFF</iconColor>
    </helpsystem>
  </view>
</theme>
`;
}

function buildEmulationStationSystemThemeXml(
  systemTitle: string,
  iconFileName: string,
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<theme>
  <formatVersion>4</formatVersion>
  <include>./../theme.xml</include>

  <view name="system">
    <image name="logo">
      <path>./../art/systems/${iconFileName}</path>
    </image>
    <text name="logoText">
      <text>${escapeXml(systemTitle)}</text>
      <color>00F0FFFF</color>
    </text>
  </view>

  <view name="basic, detailed, video, grid">
    <image name="logo">
      <path>./../art/systems/${iconFileName}</path>
      <pos>0.26 0.07</pos>
      <maxSize>0.38 0.09</maxSize>
      <origin>0.5 0.5</origin>
    </image>
  </view>
</theme>
`;
}

function buildOnionGarlicThemeConfigJson(): string {
  return JSON.stringify(
    {
      name: 'THDR RetroCade',
      author: 'THDR RetroCade',
      description:
        'Neon purple & electric cyan retro arcade wallpaper theme exported from THDR RetroCade.',
      hideLabels: { icons: false, hints: false },
      batteryPercentage: {
        visible: true,
        color: '#00F0FF',
        size: 24,
      },
      title: {
        color: '#00F0FF',
        size: 30,
      },
      hint: {
        color: '#C4BDD8',
        size: 22,
      },
      currentpage: {
        color: '#FF5722',
        size: 24,
      },
      total: {
        color: '#C4BDD8',
        size: 24,
      },
      grid: {
        selectedcolor: '#00F0FF',
        color: '#F8F6FF',
        grid1x4: 26,
        grid3x4: 20,
      },
      list: {
        color: '#F8F6FF',
        selectedcolor: '#00F0FF',
        size: 24,
      },
    },
    null,
    2,
  );
}

function buildRetroArchConfigText(
  preset: SdCardPreset,
  displayPrefs?: DisplayPreferences,
  bindings?: ControlBinding[],
  profileName?: string,
): string {
  const aspectIdx = displayPrefs?.aspectRatio === '16:9' ? '1' : '0';
  const audioEnable = displayPrefs?.audioEnabled === false ? 'false' : 'true';
  const volDb =
    displayPrefs && displayPrefs.audioVolume > 0
      ? (20 * Math.log10(Math.max(0.05, displayPrefs.audioVolume))).toFixed(1)
      : '0.0';

  const padBtn = (ctrl: ArcadeControl, fallback: number): number => {
    const found = bindings?.find((b) => b.control === ctrl);
    return found ? found.gamepadButtonIndex : fallback;
  };

  return [
    '# THDR RetroCade — RetroArch Override Config',
    `# Controller Profile: ${profileName || 'Standard Gamepad / 2.4 GHz USB'}`,
    `# Preset: ${preset.label}`,
    '',
    `system_directory = ":/${preset.biosDir}"`,
    `savefile_directory = ":/${preset.savesDir}"`,
    `savestate_directory = ":/${preset.savesDir}"`,
    '',
    '# Display & CRT Preferences',
    `aspect_ratio_index = "${aspectIdx}"`,
    `video_smooth = "false"`,
    `video_scale_integer = "false"`,
    `video_shader_enable = "${displayPrefs?.crtScanlines ? 'true' : 'false'}"`,
    '',
    '# Audio Preferences',
    `audio_enable = "${audioEnable}"`,
    `audio_volume = "${volDb}"`,
    '',
    '# Controller & 2.4 GHz USB Wireless Gamepad Mapping',
    'input_autodetect_enable = "true"',
    'input_player1_analog_dpad_mode = "1"',
    `input_player1_a_btn = "${padBtn(ArcadeControl.BUTTON_A, 1)}"`,
    `input_player1_b_btn = "${padBtn(ArcadeControl.BUTTON_B, 0)}"`,
    `input_player1_x_btn = "${padBtn(ArcadeControl.BUTTON_X, 3)}"`,
    `input_player1_y_btn = "${padBtn(ArcadeControl.BUTTON_Y, 2)}"`,
    `input_player1_l_btn = "${padBtn(ArcadeControl.L1, 4)}"`,
    `input_player1_r_btn = "${padBtn(ArcadeControl.R1, 5)}"`,
    `input_player1_l2_btn = "${padBtn(ArcadeControl.L2, 6)}"`,
    `input_player1_r2_btn = "${padBtn(ArcadeControl.R2, 7)}"`,
    `input_player1_select_btn = "${padBtn(ArcadeControl.SELECT, 8)}"`,
    `input_player1_start_btn = "${padBtn(ArcadeControl.START, 9)}"`,
    'input_enable_hotkey_btn = "8"',
    'input_menu_toggle_btn = "9"',
    '',
  ].join('\n');
}

function buildGamelistXml(
  entries: Array<{
    fileName: string;
    title: string;
    description: string;
    favorite: boolean;
    artRelativePath?: string;
  }>,
): string {
  const rows = entries.map((e) => {
    const lines = [
      '  <game>',
      `    <path>./${escapeXml(e.fileName)}</path>`,
      `    <name>${escapeXml(e.title)}</name>`,
    ];
    if (e.description) {
      lines.push(`    <desc>${escapeXml(e.description)}</desc>`);
    }
    if (e.artRelativePath) {
      lines.push(`    <image>./${escapeXml(e.artRelativePath)}</image>`);
    }
    if (e.favorite) {
      lines.push('    <favorite>true</favorite>');
    }
    lines.push('  </game>');
    return lines.join('\n');
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n<gameList>\n${rows.join('\n')}\n</gameList>\n`;
}

function buildExportPlan(options: SdCardExportOptions): {
  plan: PlannedSdFile[];
  oversizedFat32Files: string[];
} {
  const preset = SD_CARD_PRESETS[options.presetId];
  const systemFilter =
    options.selectedSystems && options.selectedSystems.length > 0
      ? new Set(options.selectedSystems)
      : null;

  const seenPaths = new Set<string>();
  const plan: PlannedSdFile[] = [];
  const oversizedFat32Files: string[] = [];

  const registerRom = (params: {
    systemId: SystemId;
    fileName: string;
    title: string;
    description: string;
    favorite: boolean;
    sizeBytes: number;
    gameId?: string;
    coverUrl?: string | null;
    loadBytes: () => Promise<Uint8Array | null>;
  }) => {
    if (systemFilter && !systemFilter.has(params.systemId)) return;
    const safeName = sanitizeSdFileName(params.fileName);
    const sysPath = getSdSystemPath(preset, params.systemId);
    const relPath = `${sysPath}/${safeName}`;
    const key = relPath.toLowerCase();
    if (seenPaths.has(key)) return;
    seenPaths.add(key);

    if (params.sizeBytes > FAT32_MAX_FILE_BYTES) {
      oversizedFat32Files.push(safeName);
    }

    const artFileName = `${getFileStem(safeName)}.png`;
    const artSubPath = `${preset.artworkSubfolder}/${artFileName}`;
    const fullArtPath = `${sysPath}/${artSubPath}`;

    plan.push({
      relativePath: relPath,
      fileName: safeName,
      systemId: params.systemId,
      kind: 'rom',
      estimatedBytes: params.sizeBytes,
      meta: {
        title: params.title,
        description: params.description,
        favorite: params.favorite,
        artRelativePath:
          options.includeBoxArtAndGamelists && params.coverUrl
            ? artSubPath
            : undefined,
        gameId: params.gameId,
      },
      loadBytes: params.loadBytes,
    });

    if (
      options.includeBoxArtAndGamelists &&
      params.coverUrl &&
      !seenPaths.has(fullArtPath.toLowerCase())
    ) {
      seenPaths.add(fullArtPath.toLowerCase());
      const coverSrc = params.coverUrl;
      plan.push({
        relativePath: fullArtPath,
        fileName: artFileName,
        systemId: params.systemId,
        kind: 'art',
        estimatedBytes: 45_000,
        loadBytes: async () => {
          if (coverSrc.startsWith('data:')) {
            return dataUrlToUint8Array(coverSrc);
          }
          return fetchAssetBytes(coverSrc);
        },
      });
    }
  };

  // 1. Local Library ROMs
  if (options.includeLocalRoms) {
    for (const game of options.games) {
      if (game.isDiagnosticHomebrew) continue;
      registerRom({
        systemId: game.systemId,
        fileName: game.fileName,
        title: game.title,
        description: game.notes || game.headerInfo.details,
        favorite: game.favorite,
        sizeBytes: game.sizeBytes,
        gameId: game.id,
        coverUrl: game.customCoverDataUrl ?? null,
        loadBytes: async () => {
          const buf = await gameRepository.getRomBuffer(game);
          return buf ? new Uint8Array(buf) : null;
        },
      });
    }
  }

  // 2. Extra Local Disk / Folder ROMs (for large up-to-32GB SD Card packs)
  if (options.extraDiskFiles && options.extraDiskFiles.length > 0) {
    for (const diskFile of options.extraDiskFiles) {
      registerRom({
        systemId: diskFile.systemId,
        fileName: diskFile.fileName,
        title: diskFile.title,
        description: `Imported from ${diskFile.sourcePath}`,
        favorite: false,
        sizeBytes: diskFile.sizeBytes,
        loadBytes: async () => {
          const buf = await diskFile.file.arrayBuffer();
          return buf.byteLength > 0 ? new Uint8Array(buf) : null;
        },
      });
    }
  }

  // 3. Connected GitHub Repo ROMs
  if (options.includeGithubRoms && options.githubConfig) {
    const ghConfig = options.githubConfig;
    const ghToken = options.githubToken;
    for (const item of options.githubItems) {
      const coverUrl =
        !ghToken?.trim() && item.artworkPath
          ? getGitHubRawFileUrl(ghConfig, item.artworkPath)
          : null;
      registerRom({
        systemId: item.systemId,
        fileName: item.fileName,
        title: item.title,
        description: `GitHub Repo (${ghConfig.owner}/${ghConfig.repo})`,
        favorite: false,
        sizeBytes: item.sizeBytes,
        coverUrl,
        loadBytes: async () => {
          const rawUrl = !ghToken?.trim()
            ? getGitHubRawFileUrl(ghConfig, item.path)
            : null;
          const buf = await streamGitHubFileBytes(
            ghConfig,
            item.path,
            rawUrl,
            ghToken,
          );
          return buf.byteLength > 0 ? new Uint8Array(buf) : null;
        },
      });
    }
  }

  // 4. Online Homebrew Vault (108 public-domain / open-source games)
  if (options.includeEmudeckRoms && options.emudeckItems) {
    for (const item of options.emudeckItems) {
      const artPath = item.artworkPath || item.screenshotPath;
      registerRom({
        systemId: item.systemId,
        fileName: item.fileName,
        title: item.title,
        description: item.license || 'Open-Source Homebrew',
        favorite: false,
        sizeBytes: item.sizeBytes,
        coverUrl: artPath ? getEmuDeckFileUrl(artPath) : null,
        loadBytes: async () => fetchAssetBytes(getEmuDeckFileUrl(item.romPath)),
      });
    }
  }

  // 5. Verified BIOS files (+ arcade sidecars)
  if (options.includeBios) {
    const exportedArcadeDirs = new Set<string>();
    for (const f of plan) {
      if (f.kind === 'rom' && f.systemId && ARCADE_SYSTEM_IDS.has(f.systemId)) {
        exportedArcadeDirs.add(getSdSystemPath(preset, f.systemId));
      }
    }

    for (const bios of options.biosList) {
      const safeName = sanitizeSdFileName(bios.fileName);
      const biosPath = `${preset.biosDir}/${safeName}`;
      if (!seenPaths.has(biosPath.toLowerCase())) {
        seenPaths.add(biosPath.toLowerCase());
        plan.push({
          relativePath: biosPath,
          fileName: safeName,
          systemId: bios.systemId,
          kind: 'bios',
          estimatedBytes: bios.sizeBytes,
          loadBytes: async () => {
            const buf = await gameRepository.getBiosBuffer(bios);
            return buf ? new Uint8Array(buf) : null;
          },
        });
      }

      const lowerBios = safeName.toLowerCase();
      if (lowerBios === 'neogeo.zip' || lowerBios === 'pgm.zip') {
        for (const arcadeDir of exportedArcadeDirs) {
          const sidePath = `${arcadeDir}/${safeName}`;
          if (seenPaths.has(sidePath.toLowerCase())) continue;
          seenPaths.add(sidePath.toLowerCase());
          plan.push({
            relativePath: sidePath,
            fileName: safeName,
            systemId: bios.systemId,
            kind: 'bios',
            estimatedBytes: bios.sizeBytes,
            loadBytes: async () => {
              const buf = await gameRepository.getBiosBuffer(bios);
              return buf ? new Uint8Array(buf) : null;
            },
          });
        }
      }
    }
  }

  // 6. Native THDR RetroCade Frontend Theme (Wallpaper + All 21 Console Icons + Theme Config)
  if (options.includeThemeAndFrontend) {
    const themeRoot = preset.themesRoot;

    if (options.presetId === 'onion_garlic') {
      plan.push({
        relativePath: `${themeRoot}/config.json`,
        fileName: 'config.json',
        kind: 'theme',
        estimatedBytes: 1200,
        loadBytes: async () =>
          new TextEncoder().encode(buildOnionGarlicThemeConfigJson()),
      });
      plan.push({
        relativePath: `${themeRoot}/skin/background.jpg`,
        fileName: 'background.jpg',
        kind: 'theme',
        estimatedBytes: 650_000,
        loadBytes: async () => fetchAssetBytes(retroMuralBgUrl),
      });
      for (const sys of SYSTEM_CATALOG) {
        const folderName = preset.systemFolders[sys.id];
        plan.push({
          relativePath: `${themeRoot}/icons/${folderName}.png`,
          fileName: `${folderName}.png`,
          kind: 'theme',
          estimatedBytes: 60_000,
          loadBytes: async () => fetchAssetBytes(sys.imagePath),
        });
      }
    } else {
      // EmulationStation / Batocera / ArkOS / EmuELEC / ES-DE Native Theme
      plan.push({
        relativePath: `${themeRoot}/theme.xml`,
        fileName: 'theme.xml',
        kind: 'theme',
        estimatedBytes: 2400,
        loadBytes: async () =>
          new TextEncoder().encode(buildEmulationStationRootThemeXml()),
      });
      plan.push({
        relativePath: `${themeRoot}/art/retro-mural-bg.jpg`,
        fileName: 'retro-mural-bg.jpg',
        kind: 'theme',
        estimatedBytes: 650_000,
        loadBytes: async () => fetchAssetBytes(retroMuralBgUrl),
      });
      for (const sys of SYSTEM_CATALOG) {
        const iconName = sys.imagePath.split('/').pop() || `${sys.id.toLowerCase()}.png`;
        const sysFolder = preset.systemFolders[sys.id];
        plan.push({
          relativePath: `${themeRoot}/art/systems/${iconName}`,
          fileName: iconName,
          kind: 'theme',
          estimatedBytes: 60_000,
          loadBytes: async () => fetchAssetBytes(sys.imagePath),
        });
        plan.push({
          relativePath: `${themeRoot}/${sysFolder}/theme.xml`,
          fileName: 'theme.xml',
          kind: 'theme',
          estimatedBytes: 600,
          loadBytes: async () =>
            new TextEncoder().encode(
              buildEmulationStationSystemThemeXml(sys.fullName, iconName),
            ),
        });
      }
    }
  }

  // 7. RetroArch Config Override (Display + CRT + 2.4 GHz USB Controller Profile)
  if (options.includeSavesAndConfig) {
    plan.push({
      relativePath: preset.retroarchConfigPath,
      fileName: 'retroarch-thdr-retrocade.cfg',
      kind: 'config',
      estimatedBytes: 1400,
      loadBytes: async () =>
        new TextEncoder().encode(
          buildRetroArchConfigText(
            preset,
            options.displayPrefs,
            options.bindings,
            options.activeControllerProfileName,
          ),
        ),
    });
  }

  return { plan, oversizedFat32Files };
}

export function previewSdCardExport(options: SdCardExportOptions): {
  romCount: number;
  biosCount: number;
  themeFileCount: number;
  artCount: number;
  estimatedBytes: number;
  percentOf32Gb: number;
  exceeds32Gb: boolean;
  exceedsSafeZip: boolean;
  oversizedFat32Files: string[];
  systemsIncluded: SystemId[];
  samplePaths: string[];
} {
  const { plan, oversizedFat32Files } = buildExportPlan(options);
  const systemsSet = new Set<SystemId>();
  let romCount = 0;
  let biosCount = 0;
  let themeFileCount = 0;
  let artCount = 0;
  let estimatedBytes = 0;

  for (const item of plan) {
    estimatedBytes += item.estimatedBytes;
    if (item.kind === 'rom') {
      romCount++;
      if (item.systemId) systemsSet.add(item.systemId);
    } else if (item.kind === 'bios') {
      biosCount++;
    } else if (item.kind === 'theme') {
      themeFileCount++;
    } else if (item.kind === 'art') {
      artCount++;
    }
  }

  return {
    romCount,
    biosCount,
    themeFileCount,
    artCount,
    estimatedBytes,
    percentOf32Gb: Math.min(
      100,
      (estimatedBytes / SD_CARD_32GB_USABLE_BYTES) * 100,
    ),
    exceeds32Gb: estimatedBytes > SD_CARD_32GB_USABLE_BYTES,
    exceedsSafeZip: estimatedBytes > SAFE_BROWSER_ZIP_BYTES,
    oversizedFat32Files,
    systemsIncluded: Array.from(systemsSet),
    samplePaths: plan.slice(0, 4).map((p) => p.relativePath),
  };
}

function buildInstallGuideText(
  preset: SdCardPreset,
  summary: Omit<SdCardExportSummary, 'targetLabel'>,
  systems: SystemId[],
): string {
  const lines = [
    'THDR RetroCade — Complete 32 GB Emulator SD Card Pack',
    '=====================================================',
    `Target Layout: ${preset.label}`,
    `Compatible Emulators: ${preset.compatibleDevices}`,
    `Included: ${summary.exportedRoms} ROMs, ${summary.exportedBios} BIOS, ${summary.exportedThemeFiles} Theme assets, ${summary.exportedArtwork} Box Art, ${summary.exportedSaves} Save States`,
    `Total Size: ${formatBytes(summary.totalBytes)} (32 GB microSD usable limit: 29.8 GB)`,
    '',
    'SETUP STEPS ON YOUR EXISTING EMULATOR:',
    '1. Format your 32 GB microSD card as FAT32 (recommended for OnionOS/GarlicOS/ArkOS) or exFAT.',
    '2. If you downloaded a ZIP, extract all folders directly to the ROOT of your microSD card (merge existing folders).',
    '   If you used "Write Directly to SD Card", your card is already ready!',
    '3. Safely eject the SD card and insert it into your handheld / console.',
    `4. To activate the THDR RetroCade look & wallpaper:`,
    preset.id === 'onion_garlic'
      ? `   Open Apps -> Theme Switcher on your handheld and select "THDR-RetroCade" (/${preset.themesRoot}/).`
      : `   Open Main Menu -> UI Settings -> Theme Set and select "THDR-RetroCade" (/${preset.themesRoot}/).`,
    `5. Optional RetroArch config (CRT + 2.4 GHz USB controller bindings):`,
    `   Load /${preset.retroarchConfigPath} from RetroArch -> Configuration File -> Load Configuration.`,
    '',
    'INCLUDED SYSTEM FOLDERS:',
    `  BIOS  -> /${preset.biosDir}/`,
    `  Saves -> /${preset.savesDir}/`,
    `  Theme -> /${preset.themesRoot}/`,
    ...systems.map(
      (sysId) =>
        `  ${SYSTEM_BY_ID[sysId]?.shortName || sysId} -> /${getSdSystemPath(preset, sysId)}/`,
    ),
    '',
  ];
  return lines.join('\n');
}

async function collectSaveStateFiles(
  preset: SdCardPreset,
  romItems: PlannedSdFile[],
): Promise<Array<{ relativePath: string; bytes: Uint8Array }>> {
  const out: Array<{ relativePath: string; bytes: Uint8Array }> = [];
  for (const rom of romItems) {
    const gameId = rom.meta?.gameId;
    if (!gameId || !rom.systemId) continue;
    try {
      const slots = await gameRepository.listSaveStates(gameId);
      const sysFolder = preset.systemFolders[rom.systemId] || rom.systemId.toLowerCase();
      const stem = getFileStem(rom.fileName);
      for (const slot of slots) {
        try {
          const parsed = JSON.parse(slot.payloadJson) as {
            format?: string;
            stateBase64?: string;
          };
          if (parsed.format === 'libretro_wasm_v1' && parsed.stateBase64) {
            const stateBytes = new Uint8Array(
              base64ToArrayBuffer(parsed.stateBase64),
            );
            out.push({
              relativePath: `${preset.savesDir}/${sysFolder}/${stem}.state${slot.slotIndex}`,
              bytes: stateBytes,
            });
          }
        } catch {
          // Skip non-libretro JSON states
        }
      }
    } catch {
      // Ignore save read errors
    }
  }
  return out;
}

async function writeFileToDirectoryTree(
  rootHandle: DirectoryHandleLike,
  relativePath: string,
  bytes: Uint8Array,
): Promise<void> {
  const parts = relativePath.split('/').filter(Boolean);
  const fileName = parts.pop();
  if (!fileName) return;

  let currentDir = rootHandle;
  for (const folder of parts) {
    currentDir = await currentDir.getDirectoryHandle(folder, { create: true });
  }
  const fileHandle = await currentDir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(bytes);
  } finally {
    await writable.close();
  }
}

/**
 * Streams the entire THDR RetroCade emulator build (Theme + Wallpaper + ROMs + Box Art + gamelist.xml + BIOS + Saves + RetroArch config)
 * file-by-file directly onto a mounted SD card (supports up to full 32 GB without browser RAM limits).
 */
export async function exportToSdCardDirectory(
  options: SdCardExportOptions,
  onProgress?: (progress: SdCardExportProgress) => void,
): Promise<SdCardExportSummary> {
  if (!supportsDirectSdCardWrite()) {
    throw new DirectWriteBlockedError(
      isCrossOriginSubframe()
        ? 'Direct SD card folder writing is blocked inside an embedded preview frame. Open this app in its own browser tab to write up to 32 GB directly, or use Download Full SD Card ZIP here.'
        : 'Direct 32 GB SD card writing requires Chrome, Edge, or Brave on desktop/Chromebook. On this browser, use Download Full SD Card ZIP.',
    );
  }

  const { plan } = buildExportPlan(options);
  if (plan.length === 0) {
    throw new Error('Nothing selected to write onto the SD card.');
  }

  const preset = SD_CARD_PRESETS[options.presetId];
  const desktopBridge = getDesktopBridge();
  let targetLabel = '32 GB SD Card';
  let targetPath: string | undefined;
  let writeFileFn: (relativePath: string, bytes: Uint8Array) => Promise<void>;
  let ensureDirFn: (relativeDir: string) => Promise<void>;

  if (
    desktopBridge?.pickSdCardOutputFolder &&
    desktopBridge.writeSdCardFileBase64 &&
    desktopBridge.ensureSdCardDir
  ) {
    const chosenDir = await desktopBridge.pickSdCardOutputFolder();
    if (!chosenDir) {
      throw new DOMException('Folder selection canceled.', 'AbortError');
    }
    targetLabel = chosenDir;
    targetPath = chosenDir;
    const writeIpc = desktopBridge.writeSdCardFileBase64;
    const ensureIpc = desktopBridge.ensureSdCardDir;
    writeFileFn = async (rel, bytes) => {
      const ok = await writeIpc(chosenDir, rel, uint8ToBase64(bytes));
      if (!ok) {
        throw new Error(`Unable to write ${rel} to ${chosenDir}`);
      }
    };
    ensureDirFn = async (relDir) => {
      await ensureIpc(chosenDir, relDir);
    };
  } else {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: {
          mode?: 'read' | 'readwrite';
        }) => Promise<DirectoryHandleLike>;
      }
    ).showDirectoryPicker;

    let rootHandle: DirectoryHandleLike;
    try {
      // Omit `id` so Chrome/Edge always opens cleanly instead of pinning a removed SD drive letter
      rootHandle = await picker({ mode: 'readwrite' });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'SecurityError') {
        throw new DirectWriteBlockedError(
          'Direct SD card folder writing was blocked by your browser frame policy. Open this app in its own browser tab to stream up to 32 GB directly, or use Download Full SD Card ZIP.',
        );
      }
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        throw new Error(
          'Write permission was denied for that SD card folder. Make sure the SD card lock switch is unlocked and grant Edit/Write access when prompted.',
        );
      }
      throw err;
    }

    targetLabel = rootHandle.name || '32 GB SD Card';
    writeFileFn = async (rel, bytes) => {
      await writeFileToDirectoryTree(rootHandle, rel, bytes);
    };
    ensureDirFn = async (relDir) => {
      await rootHandle.getDirectoryHandle(relDir, { create: true });
    };
  }

  let exportedRoms = 0;
  let exportedBios = 0;
  let exportedThemeFiles = 0;
  let exportedArtwork = 0;
  let exportedSaves = 0;
  let skippedCount = 0;
  let totalBytes = 0;
  const systemsExported = new Set<SystemId>();
  const exportedRomItems: PlannedSdFile[] = [];

  for (let i = 0; i < plan.length; i++) {
    const item = plan[i];
    onProgress?.({
      completed: i,
      total: plan.length,
      writtenBytes: totalBytes,
      currentFile: item.relativePath,
    });

    try {
      const bytes = await item.loadBytes();
      if (!bytes || bytes.byteLength === 0) {
        skippedCount++;
        continue;
      }
      await writeFileFn(item.relativePath, bytes);
      totalBytes += bytes.byteLength;
      if (item.kind === 'rom') {
        exportedRoms++;
        exportedRomItems.push(item);
        if (item.systemId) systemsExported.add(item.systemId);
      } else if (item.kind === 'bios') {
        exportedBios++;
      } else if (item.kind === 'theme') {
        exportedThemeFiles++;
      } else if (item.kind === 'art') {
        exportedArtwork++;
      }
    } catch {
      skippedCount++;
    }
  }

  // Generate EmulationStation gamelist.xml per system folder
  if (options.includeBoxArtAndGamelists && exportedRomItems.length > 0) {
    const bySystem = new Map<SystemId, PlannedSdFile[]>();
    for (const rom of exportedRomItems) {
      if (!rom.systemId) continue;
      const list = bySystem.get(rom.systemId) || [];
      list.push(rom);
      bySystem.set(rom.systemId, list);
    }
    for (const [sysId, roms] of bySystem.entries()) {
      const xml = buildGamelistXml(
        roms.map((r) => ({
          fileName: r.fileName,
          title: r.meta?.title || deriveGameTitle(r.fileName),
          description: r.meta?.description || '',
          favorite: Boolean(r.meta?.favorite),
          artRelativePath: r.meta?.artRelativePath,
        })),
      );
      const xmlBytes = new TextEncoder().encode(xml);
      await writeFileFn(
        `${getSdSystemPath(preset, sysId)}/gamelist.xml`,
        xmlBytes,
      );
      totalBytes += xmlBytes.byteLength;
    }
  }

  // Export compatible Libretro save states
  if (options.includeSavesAndConfig && exportedRomItems.length > 0) {
    const saveFiles = await collectSaveStateFiles(preset, exportedRomItems);
    for (const sf of saveFiles) {
      try {
        await writeFileFn(sf.relativePath, sf.bytes);
        exportedSaves++;
        totalBytes += sf.bytes.byteLength;
      } catch {
        skippedCount++;
      }
    }
  }

  // Ensure Saves directory exists and write setup guide
  try {
    await ensureDirFn(preset.savesDir);
    const guideBytes = new TextEncoder().encode(
      buildInstallGuideText(
        preset,
        {
          exportedRoms,
          exportedBios,
          exportedThemeFiles,
          exportedArtwork,
          exportedSaves,
          skippedCount,
          totalBytes,
        },
        Array.from(systemsExported),
      ),
    );
    await writeFileFn('INSTALL_ON_EMULATOR.txt', guideBytes);
  } catch {
    // Non-fatal
  }

  onProgress?.({
    completed: plan.length,
    total: plan.length,
    writtenBytes: totalBytes,
    currentFile: 'SD Card Ready!',
  });

  return {
    exportedRoms,
    exportedBios,
    exportedThemeFiles,
    exportedArtwork,
    exportedSaves,
    skippedCount,
    totalBytes,
    targetLabel,
    targetPath,
  };
}

/**
 * Packages the THDR RetroCade emulator build into an uncompressed (level 0) ZIP
 * ready to extract onto the root of a microSD card.
 */
export async function exportToSdCardZip(
  options: SdCardExportOptions,
  onProgress?: (progress: SdCardExportProgress) => void,
): Promise<SdCardExportSummary> {
  const { plan } = buildExportPlan(options);
  if (plan.length === 0) {
    throw new Error('Nothing selected to package into the SD card ZIP.');
  }

  const estBytes = plan.reduce((sum, item) => sum + item.estimatedBytes, 0);
  if (estBytes > SAFE_BROWSER_ZIP_BYTES) {
    throw new Error(
      `This selection is ${formatBytes(estBytes)}, which is too large for a single in-browser ZIP file. Use "Write Directly to 32 GB SD Card" on Chrome/Edge (streams directly up to 32 GB), or filter by system to download smaller ZIP packs.`,
    );
  }

  const preset = SD_CARD_PRESETS[options.presetId];
  const zipEntries: Record<string, Uint8Array> = {};
  let exportedRoms = 0;
  let exportedBios = 0;
  let exportedThemeFiles = 0;
  let exportedArtwork = 0;
  let exportedSaves = 0;
  let skippedCount = 0;
  let totalBytes = 0;
  const systemsExported = new Set<SystemId>();
  const exportedRomItems: PlannedSdFile[] = [];

  for (let i = 0; i < plan.length; i++) {
    const item = plan[i];
    onProgress?.({
      completed: i,
      total: plan.length,
      writtenBytes: totalBytes,
      currentFile: item.relativePath,
    });

    try {
      const bytes = await item.loadBytes();
      if (!bytes || bytes.byteLength === 0) {
        skippedCount++;
        continue;
      }
      zipEntries[item.relativePath] = bytes;
      totalBytes += bytes.byteLength;
      if (item.kind === 'rom') {
        exportedRoms++;
        exportedRomItems.push(item);
        if (item.systemId) systemsExported.add(item.systemId);
      } else if (item.kind === 'bios') {
        exportedBios++;
      } else if (item.kind === 'theme') {
        exportedThemeFiles++;
      } else if (item.kind === 'art') {
        exportedArtwork++;
      }
    } catch {
      skippedCount++;
    }
  }

  if (options.includeBoxArtAndGamelists && exportedRomItems.length > 0) {
    const bySystem = new Map<SystemId, PlannedSdFile[]>();
    for (const rom of exportedRomItems) {
      if (!rom.systemId) continue;
      const list = bySystem.get(rom.systemId) || [];
      list.push(rom);
      bySystem.set(rom.systemId, list);
    }
    for (const [sysId, roms] of bySystem.entries()) {
      const xmlBytes = new TextEncoder().encode(
        buildGamelistXml(
          roms.map((r) => ({
            fileName: r.fileName,
            title: r.meta?.title || deriveGameTitle(r.fileName),
            description: r.meta?.description || '',
            favorite: Boolean(r.meta?.favorite),
            artRelativePath: r.meta?.artRelativePath,
          })),
        ),
      );
      zipEntries[`${getSdSystemPath(preset, sysId)}/gamelist.xml`] = xmlBytes;
      totalBytes += xmlBytes.byteLength;
    }
  }

  if (options.includeSavesAndConfig && exportedRomItems.length > 0) {
    const saveFiles = await collectSaveStateFiles(preset, exportedRomItems);
    for (const sf of saveFiles) {
      zipEntries[sf.relativePath] = sf.bytes;
      exportedSaves++;
      totalBytes += sf.bytes.byteLength;
    }
  }

  zipEntries['INSTALL_ON_EMULATOR.txt'] = new TextEncoder().encode(
    buildInstallGuideText(
      preset,
      {
        exportedRoms,
        exportedBios,
        exportedThemeFiles,
        exportedArtwork,
        exportedSaves,
        skippedCount,
        totalBytes,
      },
      Array.from(systemsExported),
    ),
  );

  onProgress?.({
    completed: plan.length,
    total: plan.length,
    writtenBytes: totalBytes,
    currentFile: 'Packaging SD Card ZIP...',
  });

  const archiveBytes = zipSync(zipEntries, { level: 0 });
  const blob = new Blob([archiveBytes.buffer as ArrayBuffer], {
    type: 'application/zip',
  });
  const slug =
    options.presetId === 'onion_garlic'
      ? 'OnionOS-GarlicOS'
      : options.presetId === 'arkos_emuelec'
        ? 'ArkOS-EmuELEC'
        : 'RetroArch-Batocera';
  const fileName = `THDR-RetroCade-Full-SDCard-${slug}.zip`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);

  return {
    exportedRoms,
    exportedBios,
    exportedThemeFiles,
    exportedArtwork,
    exportedSaves,
    skippedCount,
    totalBytes,
    targetLabel: fileName,
  };
}
