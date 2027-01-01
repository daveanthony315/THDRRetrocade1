import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  HardDrive,
  Loader2,
  Trash2,
} from 'lucide-react';
import {
  BiosEntry,
  formatBytes,
  GameEntry,
  SYSTEM_BY_ID,
  SystemId,
} from '../domain/game';
import { DisplayPreferences } from '../emulation/emulatorCore';
import { ControlBinding } from '../input/controllerInput';
import {
  EmuDeckHomebrewItem,
  fetchEmuDeckCatalog,
} from '../data/emudeckHomebrew';
import { GitHubRepoConfig, GitHubRomCatalogItem } from '../data/githubRepo';
import {
  classifyExtraDiskFiles,
  DirectWriteBlockedError,
  exportToSdCardDirectory,
  exportToSdCardZip,
  ExtraDiskRomFile,
  hasDirectoryPickerApi,
  hasNativeDesktopSdWrite,
  isCrossOriginSubframe,
  previewSdCardExport,
  SD_CARD_32GB_USABLE_BYTES,
  SD_CARD_PRESETS,
  SdCardExportProgress,
  SdCardExportSummary,
  SdCardPresetId,
  supportsDirectSdCardWrite,
} from '../data/sdCardExporter';
import { getDesktopBridge } from '../platform/desktopBridge';

interface SdCardExportPanelProps {
  games: GameEntry[];
  biosList: BiosEntry[];
  githubConfig?: GitHubRepoConfig;
  githubToken?: string;
  githubItems?: GitHubRomCatalogItem[];
  displayPrefs?: DisplayPreferences;
  bindings?: ControlBinding[];
  activeControllerProfileName?: string;
}

const PRESET_ORDER: SdCardPresetId[] = [
  'retroarch_batocera',
  'onion_garlic',
  'arkos_emuelec',
];

export function SdCardExportPanel({
  games,
  biosList,
  githubConfig,
  githubToken,
  githubItems = [],
  displayPrefs,
  bindings,
  activeControllerProfileName,
}: SdCardExportPanelProps) {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const localRomCount = useMemo(
    () => games.filter((g) => !g.isDiagnosticHomebrew).length,
    [games],
  );
  const [presetId, setPresetId] = useState<SdCardPresetId>(
    'retroarch_batocera',
  );
  const [includeThemeAndFrontend, setIncludeThemeAndFrontend] = useState(true);
  const [includeBoxArtAndGamelists, setIncludeBoxArtAndGamelists] =
    useState(true);
  const [includeSavesAndConfig, setIncludeSavesAndConfig] = useState(true);
  const [includeLocalRoms, setIncludeLocalRoms] = useState(true);
  const [includeGithubRoms, setIncludeGithubRoms] = useState(
    () => githubItems.length > 0,
  );
  const [includeEmudeckRoms, setIncludeEmudeckRoms] = useState(false);
  const [includeBios, setIncludeBios] = useState(true);
  const [emudeckItems, setEmudeckItems] = useState<EmuDeckHomebrewItem[]>([]);
  const [loadingEmudeck, setLoadingEmudeck] = useState(false);
  const [extraDiskFiles, setExtraDiskFiles] = useState<ExtraDiskRomFile[]>([]);
  const [scanningDisk, setScanningDisk] = useState(false);
  const [selectedSystem, setSelectedSystem] = useState<SystemId | 'ALL'>('ALL');
  const [busyMode, setBusyMode] = useState<'dir' | 'zip' | null>(null);
  const [progress, setProgress] = useState<SdCardExportProgress | null>(null);
  const [summary, setSummary] = useState<SdCardExportSummary | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const desktopBridge = useMemo(() => getDesktopBridge(), []);
  const isNativeDesktopWrite = useMemo(() => hasNativeDesktopSdWrite(), []);
  const [directWriteBlocked, setDirectWriteBlocked] = useState(
    () => !hasNativeDesktopSdWrite() && isCrossOriginSubframe(),
  );
  const hasPickerApi = useMemo(() => hasDirectoryPickerApi(), []);
  const canDirectWrite = useMemo(
    () =>
      isNativeDesktopWrite ||
      (supportsDirectSdCardWrite() && !directWriteBlocked),
    [directWriteBlocked, isNativeDesktopWrite],
  );
  const currentPageUrl =
    typeof window !== 'undefined' ? window.location.href : '';

  // Load online EmuDeck catalog only when toggled on
  useEffect(() => {
    if (!includeEmudeckRoms || emudeckItems.length > 0) return;
    let active = true;
    setLoadingEmudeck(true);
    void fetchEmuDeckCatalog(false)
      .then((res) => {
        if (active) setEmudeckItems(res.items);
      })
      .catch(() => {
        if (active) setErrorMsg('Could not load Online Homebrew Vault list.');
      })
      .finally(() => {
        if (active) setLoadingEmudeck(false);
      });
    return () => {
      active = false;
    };
  }, [emudeckItems.length, includeEmudeckRoms]);

  const availableSystems = useMemo(() => {
    const set = new Set<SystemId>();
    if (includeLocalRoms) {
      for (const g of games) {
        if (!g.isDiagnosticHomebrew) set.add(g.systemId);
      }
    }
    for (const f of extraDiskFiles) {
      set.add(f.systemId);
    }
    if (includeGithubRoms) {
      for (const item of githubItems) {
        set.add(item.systemId);
      }
    }
    if (includeEmudeckRoms) {
      for (const item of emudeckItems) {
        set.add(item.systemId);
      }
    }
    return Array.from(set).sort((a, b) =>
      (SYSTEM_BY_ID[a]?.shortName || a).localeCompare(
        SYSTEM_BY_ID[b]?.shortName || b,
      ),
    );
  }, [
    emudeckItems,
    extraDiskFiles,
    games,
    githubItems,
    includeEmudeckRoms,
    includeGithubRoms,
    includeLocalRoms,
  ]);

  const effectiveSelectedSystems =
    selectedSystem === 'ALL' || !availableSystems.includes(selectedSystem)
      ? null
      : [selectedSystem];

  const exportOptions = useMemo(
    () => ({
      presetId,
      games,
      biosList,
      githubItems,
      githubConfig,
      githubToken,
      emudeckItems,
      extraDiskFiles,
      displayPrefs,
      bindings,
      activeControllerProfileName,
      includeLocalRoms,
      includeGithubRoms,
      includeEmudeckRoms,
      includeBios,
      includeThemeAndFrontend,
      includeBoxArtAndGamelists,
      includeSavesAndConfig,
      selectedSystems: effectiveSelectedSystems,
    }),
    [
      activeControllerProfileName,
      bindings,
      biosList,
      displayPrefs,
      effectiveSelectedSystems,
      emudeckItems,
      extraDiskFiles,
      games,
      githubConfig,
      githubItems,
      githubToken,
      includeBios,
      includeBoxArtAndGamelists,
      includeEmudeckRoms,
      includeGithubRoms,
      includeLocalRoms,
      includeSavesAndConfig,
      includeThemeAndFrontend,
      presetId,
    ],
  );

  const preview = useMemo(
    () => previewSdCardExport(exportOptions),
    [exportOptions],
  );

  const preset = SD_CARD_PRESETS[presetId];
  const totalSelectedFiles =
    preview.romCount +
    preview.biosCount +
    preview.themeFileCount +
    preview.artCount;

  const handleStageDiskFolder = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setScanningDisk(true);
    setErrorMsg(null);
    try {
      const staged = await classifyExtraDiskFiles(files);
      if (staged.length === 0) {
        setErrorMsg('No supported ROM files were found in the selected folder.');
        return;
      }
      setExtraDiskFiles((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const merged = [...prev];
        for (const item of staged) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
    } finally {
      setScanningDisk(false);
      if (folderInputRef.current) folderInputRef.current.value = '';
    }
  };

  const runExport = async (mode: 'dir' | 'zip') => {
    setBusyMode(mode);
    setErrorMsg(null);
    setSummary(null);
    setProgress({
      completed: 0,
      total: totalSelectedFiles,
      writtenBytes: 0,
      currentFile: 'Preparing 32 GB SD Card build...',
    });
    try {
      const result =
        mode === 'dir'
          ? await exportToSdCardDirectory(exportOptions, setProgress)
          : await exportToSdCardZip(exportOptions, setProgress);
      setSummary(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg(null);
      } else if (err instanceof DirectWriteBlockedError) {
        setDirectWriteBlocked(true);
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'SD card build failed.',
        );
      }
    } finally {
      setBusyMode(null);
      setProgress(null);
    }
  };

  const remaining32Gb = Math.max(
    0,
    SD_CARD_32GB_USABLE_BYTES - preview.estimatedBytes,
  );

  return (
    <section className="retro-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3 border-b border-white/[0.12]">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#24d2ff] shrink-0" />
            <h2 className="text-base font-bold text-amber-300">
              Full 32 GB SD Card Builder (Existing Emulators)
            </h2>
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">
            Builds the entire THDR RetroCade experience—native emulator theme, retro wallpaper, 21 system icons, game lists, box art, RetroArch CRT &amp; 2.4 GHz USB config, saves, BIOS, and up to 32 GB of ROMs—directly onto a microSD card for your existing handheld or console.
          </p>
        </div>
        <div className="text-xs font-mono text-[#75f7ef] tabular-nums whitespace-nowrap shrink-0">
          {preview.romCount} ROMs · {preview.biosCount} BIOS ·{' '}
          {preview.themeFileCount} Theme
        </div>
      </div>

      {/* Live 32 GB SD Card Capacity Budget Bar */}
      <div className="retro-panel-deep rounded-lg p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-white">
            32 GB microSD Card Budget (29.8 GB usable FAT32/exFAT)
          </span>
          <span
            className={`font-mono font-bold tabular-nums ${
              preview.exceeds32Gb ? 'text-rose-300' : 'text-[#75f7ef]'
            }`}
          >
            {formatBytes(preview.estimatedBytes)} / 29.8 GB (
            {preview.exceeds32Gb
              ? 'Over limit'
              : `${formatBytes(remaining32Gb)} free`}
            )
          </span>
        </div>
        <div className="w-full h-2 rounded-full bg-black/60 overflow-hidden">
          <div
            className={`h-full transition-all duration-200 ${
              preview.exceeds32Gb
                ? 'bg-rose-500'
                : preview.percentOf32Gb > 85
                  ? 'bg-amber-400'
                  : 'bg-[#00b4ff]'
            }`}
            style={{ width: `${Math.max(2, preview.percentOf32Gb)}%` }}
          />
        </div>
        {preview.exceeds32Gb && (
          <div className="flex items-center gap-1.5 text-[11px] text-rose-200">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Selection exceeds a 32 GB microSD card (29.8 GB usable). Filter by system or remove some extra ROMs.
          </div>
        )}
        {preview.oversizedFat32Files.length > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {preview.oversizedFat32Files.length} file(s) exceed the 4 GB FAT32 single-file limit; format your 32 GB card as exFAT if your emulator supports it.
          </div>
        )}
      </div>

      {/* Emulator Layout Preset Selector */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-200">
          Target Emulator / Handheld OS
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {PRESET_ORDER.map((id) => {
            const p = SD_CARD_PRESETS[id];
            const active = presetId === id;
            return (
              <button
                key={id}
                type="button"
                disabled={busyMode !== null}
                onClick={() => setPresetId(id)}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-left transition-colors border ${
                  active
                    ? 'tab-3d-active'
                    : 'retro-panel-deep text-slate-100 hover:border-cyan-400/60'
                }`}
              >
                <div className="text-xs font-bold leading-tight truncate">
                  {p.shortLabel}
                </div>
                <div
                  className={`mt-0.5 text-[10px] font-mono truncate ${
                    active ? 'text-[#05131c]/80' : 'text-slate-400'
                  }`}
                >
                  /{p.themesRoot} · /{p.romsRoot || p.systemFolders[SystemId.NES]}
                </div>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-slate-300 leading-relaxed">
          Works with: {preset.compatibleDevices}
        </p>
      </div>

      {/* Full App Experience + ROM Sources Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="retro-panel-deep rounded-lg p-3 space-y-2">
          <div className="text-[11px] font-semibold text-amber-200">
            THDR RetroCade Emulator Package
          </div>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
            <span>Native Theme, Wallpaper &amp; 21 Console Icons</span>
            <input
              type="checkbox"
              checked={includeThemeAndFrontend}
              disabled={busyMode !== null}
              onChange={(e) => setIncludeThemeAndFrontend(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
            <span>Game Lists (gamelist.xml) &amp; Box Art</span>
            <input
              type="checkbox"
              checked={includeBoxArtAndGamelists}
              disabled={busyMode !== null}
              onChange={(e) => setIncludeBoxArtAndGamelists(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
            <span>RetroArch CRT, 2.4 GHz USB Map &amp; Saves</span>
            <input
              type="checkbox"
              checked={includeSavesAndConfig}
              disabled={busyMode !== null}
              onChange={(e) => setIncludeSavesAndConfig(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
            <span>BIOS Files ({biosList.length})</span>
            <input
              type="checkbox"
              checked={includeBios}
              disabled={busyMode !== null || biosList.length === 0}
              onChange={(e) => setIncludeBios(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer disabled:opacity-40"
            />
          </label>
        </div>

        <div className="retro-panel-deep rounded-lg p-3 space-y-2">
          <div className="text-[11px] font-semibold text-amber-200">
            ROM Sources (Up to 32 GB)
          </div>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
            <span>Local Library ROMs ({localRomCount})</span>
            <input
              type="checkbox"
              checked={includeLocalRoms}
              disabled={busyMode !== null}
              onChange={(e) => setIncludeLocalRoms(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
            <span>Connected GitHub Repo ROMs ({githubItems.length})</span>
            <input
              type="checkbox"
              checked={includeGithubRoms}
              disabled={busyMode !== null || githubItems.length === 0}
              onChange={(e) => setIncludeGithubRoms(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer disabled:opacity-40"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
            <span>
              Online Homebrew Vault{' '}
              {loadingEmudeck
                ? '(Loading...)'
                : emudeckItems.length > 0
                  ? `(${emudeckItems.length})`
                  : '(108 games)'}
            </span>
            <input
              type="checkbox"
              checked={includeEmudeckRoms}
              disabled={busyMode !== null}
              onChange={(e) => setIncludeEmudeckRoms(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
            />
          </label>

          {/* Add Extra Multi-GB Local ROM Folders Straight From Drive */}
          <div className="pt-1 flex flex-wrap items-center gap-2">
            <input
              ref={folderInputRef}
              type="file"
              multiple
              // eslint-disable-next-line @typescript-eslint/ban-ts-comment
              // @ts-ignore webkitdirectory is supported across desktop/Android Chrome
              webkitdirectory=""
              onChange={(e) => void handleStageDiskFolder(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={busyMode !== null || scanningDisk}
              onClick={() => folderInputRef.current?.click()}
              className="min-h-[34px] retro-btn-cobalt inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-amber-200 rounded-md whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              {scanningDisk
                ? 'Scanning...'
                : extraDiskFiles.length > 0
                  ? `+ Add Folder (${extraDiskFiles.length} staged)`
                  : '+ Add Disk ROM Folder'}
            </button>
            {extraDiskFiles.length > 0 && (
              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => setExtraDiskFiles([])}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 hover:text-rose-200"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* System Filter Row */}
      {availableSystems.length > 1 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 retro-panel-deep rounded-lg px-3 py-2.5">
          <label
            htmlFor="sd-system-filter"
            className="text-xs font-semibold text-slate-200 whitespace-nowrap"
          >
            System Filter
          </label>
          <select
            id="sd-system-filter"
            value={
              selectedSystem !== 'ALL' &&
              availableSystems.includes(selectedSystem)
                ? selectedSystem
                : 'ALL'
            }
            disabled={busyMode !== null}
            onChange={(e) =>
              setSelectedSystem(e.target.value as SystemId | 'ALL')
            }
            className="sm:max-w-xs w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#040d24] border border-sky-400/50 text-xs text-white focus:border-[#ff8c24] focus:outline-none"
          >
            <option value="ALL">
              All Systems ({availableSystems.length})
            </option>
            {availableSystems.map((sysId) => (
              <option key={sysId} value={sysId}>
                {SYSTEM_BY_ID[sysId]?.fullName || sysId}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Live Progress */}
      {progress && (
        <div className="p-3 rounded-lg bg-cyan-950/50 border border-cyan-400/40 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs text-cyan-100">
            <span className="inline-flex items-center gap-1.5 font-semibold truncate">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              {progress.currentFile}
            </span>
            <span className="font-mono tabular-nums shrink-0">
              {progress.completed}/{progress.total} ·{' '}
              {formatBytes(progress.writtenBytes)}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-black/50 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#00b4ff] to-[#ff7a18] transition-all duration-150"
              style={{
                width: `${
                  progress.total > 0
                    ? Math.min(
                        100,
                        Math.round((progress.completed / progress.total) * 100),
                      )
                    : 100
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-400/50 text-xs text-rose-100 leading-relaxed">
          {errorMsg}
        </div>
      )}

      {summary && (
        <div className="p-3 rounded-lg bg-emerald-950/55 border border-emerald-400/50 text-xs text-emerald-100 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
          <div className="leading-relaxed space-y-2">
            <div>
              Built in{' '}
              <span className="font-mono font-bold">{summary.targetLabel}</span>:{' '}
              {summary.exportedRoms} ROMs, {summary.exportedBios} BIOS,{' '}
              {summary.exportedThemeFiles} theme files, {summary.exportedArtwork}{' '}
              covers, {summary.exportedSaves} saves (
              {formatBytes(summary.totalBytes)}). Insert the SD card into your
              emulator and select the{' '}
              <span className="font-mono font-bold">THDR-RetroCade</span> theme.
            </div>
            {summary.targetPath && desktopBridge && (
              <button
                type="button"
                onClick={() =>
                  void desktopBridge.openPathInExplorer(summary.targetPath!)
                }
                className="min-h-[32px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-bold text-cyan-200 rounded-md"
              >
                <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                Open SD Card in File Explorer
              </button>
            )}
          </div>
        </div>
      )}

      {directWriteBlocked && hasPickerApi && (
        <div className="p-3 rounded-lg bg-amber-950/50 border border-amber-400/40 text-xs text-amber-100 leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            This preview runs inside an embedded frame, which blocks direct SD
            card folder access. Use{' '}
            <span className="font-semibold">Download Full SD Card ZIP</span>{' '}
            here (up to 1.5 GB), or open this app in its own browser tab to
            write directly up to 32 GB.
          </span>
          {currentPageUrl && (
            <a
              href={currentPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[34px] shrink-0 retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-amber-200 rounded-md whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              Open Full Tab
            </a>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {canDirectWrite ? (
          <button
            type="button"
            disabled={
              busyMode !== null || totalSelectedFiles === 0 || preview.exceeds32Gb
            }
            onClick={() => void runExport('dir')}
            className="min-h-[42px] rc-cta-cyan inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            <FolderOutput className="w-4 h-4 shrink-0" />
            {busyMode === 'dir'
              ? 'Writing to 32 GB SD Card...'
              : isNativeDesktopWrite
                ? 'Choose SD Card in File Explorer'
                : 'Write Directly to 32 GB SD Card'}
          </button>
        ) : (
          directWriteBlocked &&
          hasPickerApi &&
          currentPageUrl && (
            <a
              href={currentPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] rc-cta-cyan inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold rounded-lg whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              Open Full Tab to Pick SD Card
            </a>
          )
        )}

        <button
          type="button"
          disabled={
            busyMode !== null ||
            totalSelectedFiles === 0 ||
            preview.exceeds32Gb ||
            preview.exceedsSafeZip
          }
          onClick={() => void runExport('zip')}
          className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold rounded-lg disabled:opacity-50 whitespace-nowrap ${
            canDirectWrite || (directWriteBlocked && hasPickerApi && preview.exceedsSafeZip)
              ? 'retro-btn-gold'
              : 'rc-cta-cyan'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          {busyMode === 'zip'
            ? 'Building SD Pack...'
            : preview.exceedsSafeZip
              ? 'Over 1.5 GB — Use Full Tab'
              : 'Download Full SD Card ZIP'}
        </button>
      </div>
    </section>
  );
}
