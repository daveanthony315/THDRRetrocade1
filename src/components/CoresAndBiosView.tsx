import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Gamepad2,
  Globe,
  HardDrive,
  Play,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  BiosEntry,
  formatBytes,
  formatDateShort,
  GameEntry,
  SYSTEM_BY_ID,
  SYSTEM_FAMILIES,
  SystemFamilyId,
  SystemId,
} from '../domain/game';
import {
  CORE_REGISTRY,
  DisplayPreferences,
  UNIQUE_WASM_CORE_SLUGS,
} from '../emulation/emulatorCore';
import {
  ANDROID_MIN_SDK,
  APP_VERSION,
  BackendHealthResult,
  BackendSettings,
  checkBackendHealth,
  ClassicArcadeStorage,
  getNetworkOnlineStatus,
  getPlatformLabel,
  isNativeAndroid,
  loadBackendSettings,
  NativeStorageSummary,
  normalizeBackendUrl,
  saveBackendSettings,
} from '../platform/androidBridge';
import { ControlBinding } from '../input/controllerInput';
import { GitHubRepoConfig, GitHubRomCatalogItem } from '../data/githubRepo';
import { PWAInstallButton } from './PWAInstallButton';
import { SdCardExportPanel } from './SdCardExportPanel';

interface CoresAndBiosViewProps {
  biosList: BiosEntry[];
  games: GameEntry[];
  githubConfig?: GitHubRepoConfig;
  githubToken?: string;
  githubRomItems?: GitHubRomCatalogItem[];
  bindings?: ControlBinding[];
  displayPrefs: DisplayPreferences;
  activeControllerProfileName: string;
  onChangeDisplayPrefs: (next: DisplayPreferences) => void;
  onImportBios: (file: File) => Promise<void>;
  onDeleteBios: (id: string) => Promise<void>;
  onLaunchDiagnosticCore: () => void;
  onOpenControllers: () => void;
  onOpenSystemPage?: (systemId: SystemId) => void;
  onExportManifest: () => void;
  onRestoreBackup: (file: File) => Promise<void>;
  onClearAllStorage: () => Promise<void>;
}

export function CoresAndBiosView({
  biosList,
  games,
  githubConfig,
  githubToken,
  githubRomItems = [],
  bindings,
  displayPrefs,
  activeControllerProfileName,
  onChangeDisplayPrefs,
  onImportBios,
  onDeleteBios,
  onLaunchDiagnosticCore,
  onOpenControllers,
  onOpenSystemPage,
  onExportManifest,
  onRestoreBackup,
  onClearAllStorage,
}: CoresAndBiosViewProps) {
  const biosInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [biosBusy, setBiosBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [expandedCoreId, setExpandedCoreId] = useState<string | null>(
    'core_nes_jsnes',
  );
  const [selectedFamily, setSelectedFamily] = useState<SystemFamilyId | 'ALL'>(
    'ALL',
  );

  // Android & Online backend settings state
  const [backendSettings, setBackendSettings] = useState<BackendSettings>(() =>
    loadBackendSettings(),
  );
  const [backendUrlDraft, setBackendUrlDraft] = useState<string>(
    () => loadBackendSettings().apiBaseUrl,
  );
  const [urlError, setUrlError] = useState<string | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);
  const [healthResult, setHealthResult] = useState<BackendHealthResult | null>(
    null,
  );
  const [networkState, setNetworkState] = useState<{
    connected: boolean;
    connectionType: string;
  }>({
    connected: typeof navigator !== 'undefined' ? navigator.onLine : true,
    connectionType: 'checking',
  });
  const [nativeStorage, setNativeStorage] =
    useState<NativeStorageSummary | null>(null);

  const totalRomBytes = games.reduce((sum, g) => sum + g.sizeBytes, 0);
  const totalBiosBytes = biosList.reduce((sum, b) => sum + b.sizeBytes, 0);
  const activeCores = CORE_REGISTRY.filter(
    (c) =>
      c.status === 'installed_active' || c.status === 'built_in_diagnostic',
  );
  const activeCoreCount = activeCores.length;

  const visibleCores = activeCores.filter((core) => {
    if (selectedFamily === 'ALL') return true;
    if (core.systemId === 'DIAGNOSTIC') return false;
    return SYSTEM_BY_ID[core.systemId]?.family === selectedFamily;
  });

  useEffect(() => {
    let active = true;
    const refreshStatus = async () => {
      const net = await getNetworkOnlineStatus();
      if (active) setNetworkState(net);
      if (isNativeAndroid()) {
        try {
          const summary = await ClassicArcadeStorage.getStorageSummary();
          if (active) setNativeStorage(summary);
        } catch {
          // Ignore when plugin unavailable
        }
      }
    };
    void refreshStatus();

    const onOnline = () => void refreshStatus();
    const onOffline = () => void refreshStatus();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [games.length, biosList.length]);

  const updateBackendSettings = (patch: Partial<BackendSettings>) => {
    const next: BackendSettings = { ...backendSettings, ...patch };
    setBackendSettings(next);
    saveBackendSettings(next);
  };

  const handleSaveBackendUrl = async () => {
    const trimmed = backendUrlDraft.trim();
    if (!trimmed) {
      setUrlError(null);
      updateBackendSettings({ apiBaseUrl: '' });
      setHealthResult({
        reachable: !isNativeAndroid(),
        message: isNativeAndroid()
          ? 'Cleared backend URL. Enter your hosted HTTPS server URL to stream online ROMs.'
          : 'Cleared custom URL. Web app will use same-origin backend.',
      });
      return;
    }

    const normalized = normalizeBackendUrl(trimmed);
    if (!normalized) {
      setUrlError(
        'Enter a valid HTTPS (or LAN HTTP) server URL, e.g. https://classic-arcade.example.com',
      );
      return;
    }

    setUrlError(null);
    setBackendUrlDraft(normalized);
    updateBackendSettings({ apiBaseUrl: normalized });
    setHealthBusy(true);
    try {
      const res = await checkBackendHealth(normalized);
      setHealthResult(res);
    } finally {
      setHealthBusy(false);
    }
  };

  const handleTestBackend = async () => {
    setHealthBusy(true);
    setUrlError(null);
    try {
      const target = backendUrlDraft.trim()
        ? normalizeBackendUrl(backendUrlDraft.trim())
        : '';
      if (backendUrlDraft.trim() && !target) {
        setUrlError('Invalid backend URL format.');
        return;
      }
      const res = await checkBackendHealth(target);
      setHealthResult(res);
    } finally {
      setHealthBusy(false);
    }
  };

  const handleBiosPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBiosBusy(true);
    try {
      await onImportBios(files[0]);
    } finally {
      setBiosBusy(false);
      if (biosInputRef.current) biosInputRef.current.value = '';
    }
  };

  const handleRestorePick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setRestoreBusy(true);
    try {
      await onRestoreBackup(files[0]);
    } finally {
      setRestoreBusy(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Condensed Symmetrical Mobile Header */}
      <div className="retro-panel rounded-xl px-4 py-3.5 text-center space-y-2.5">
        <div className="space-y-1">
          <h1 className="text-lg font-bold tracking-tight text-white">
            Cores, Settings &amp; BIOS
          </h1>
          <p className="text-xs text-slate-200 leading-relaxed">
            On-demand online emulator cores, display preferences, and optional BIOS validation.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onLaunchDiagnosticCore}
            className="min-h-[38px] retro-btn-gold inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Vector Pulse Test
          </button>
        </div>
      </div>

      {/* Full 32 GB SD Card Builder for Existing Handheld & Console Emulators */}
      <SdCardExportPanel
        games={games}
        biosList={biosList}
        githubConfig={githubConfig}
        githubToken={githubToken}
        githubItems={githubRomItems}
        displayPrefs={displayPrefs}
        bindings={bindings}
        activeControllerProfileName={activeControllerProfileName}
      />

      {/* Section 1: Runtime & Online Streaming Settings */}
      <section className="retro-panel rounded-xl p-4 space-y-3.5">
        <div className="flex flex-col items-center text-center gap-2 pb-3 border-b border-white/[0.12]">
          <div className="inline-flex items-center justify-center gap-2">
            <Smartphone className="w-4 h-4 text-amber-300 shrink-0" />
            <h2 className="text-sm font-bold text-amber-300">
              Runtime &amp; Online Settings
            </h2>
          </div>
          <p className="text-xs text-slate-300 leading-snug">
            ROMs and Libretro WASM cores stream online on demand to keep the app fast and lightweight.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-md retro-panel-deep text-amber-200">
              v{APP_VERSION}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border-2 border-[#FACC15] ${
                !networkState.connected
                  ? 'bg-amber-950/70 text-amber-200'
                  : 'bg-emerald-950/60 text-emerald-200'
              }`}
            >
              {!networkState.connected ? (
                <>
                  <WifiOff className="w-3.5 h-3.5" />
                  Disconnected
                </>
              ) : (
                <>
                  <Wifi className="w-3.5 h-3.5" />
                  Online ({networkState.connectionType})
                </>
              )}
            </span>
          </div>
        </div>

        {/* Symmetrical 2-Column Status Summary Grid */}
        <div className="grid grid-cols-2 gap-2.5 text-center">
          <div className="retro-panel-deep rounded-lg p-2.5 space-y-1">
            <div className="text-[10px] font-mono text-amber-300">
              Runtime
            </div>
            <div className="text-xs font-bold text-white truncate">
              {getPlatformLabel()}
            </div>
            <div className="text-[10px] font-mono text-slate-300 truncate">
              API {ANDROID_MIN_SDK}
            </div>
          </div>

          <div className="retro-panel-deep rounded-lg p-2.5 space-y-1">
            <div className="text-[10px] font-mono text-amber-300">
              Emulator Cores
            </div>
            <div className="text-xs font-bold text-emerald-300 tabular-nums">
              {activeCoreCount} Active Online
            </div>
            <div className="text-[10px] text-slate-300 tabular-nums">
              {UNIQUE_WASM_CORE_SLUGS.length} On-Demand WASM Cores
            </div>
          </div>

          <div className="retro-panel-deep rounded-lg p-3 space-y-1">
            <div className="text-[11px] font-mono text-slate-400">
              Storage Footprint
            </div>
            <div className="text-sm font-bold text-white tabular-nums">
              {nativeStorage
                ? formatBytes(nativeStorage.totalBytes)
                : formatBytes(totalRomBytes + totalBiosBytes)}
            </div>
            <div className="text-[11px] text-slate-300 tabular-nums">
              {nativeStorage
                ? `Android Vault: ${nativeStorage.romCount} ROMs · ${nativeStorage.biosCount} BIOS`
                : `IndexedDB: ${games.length} ROMs · ${biosList.length} BIOS`}
            </div>
          </div>

          <div className="retro-panel-deep rounded-lg p-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-slate-400">
                Controller Profile
              </span>
              <button
                type="button"
                onClick={onOpenControllers}
                className="text-[11px] font-semibold text-amber-300 hover:text-amber-200"
              >
                Configure
              </button>
            </div>
            <div className="text-sm font-bold text-white truncate flex items-center gap-1.5">
              <Gamepad2 className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span className="truncate">{activeControllerProfileName}</span>
            </div>
            <div className="text-[11px] text-slate-300">
              Bluetooth, USB HID, Keyboard &amp; Touch
            </div>
          </div>
        </div>

        {/* Configurable Backend URL + Import & Touch Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
              <Globe className="w-3.5 h-3.5 text-sky-300" />
              Configurable Online Services Backend URL
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={backendUrlDraft}
                onChange={(e) => setBackendUrlDraft(e.target.value)}
                placeholder={
                  isNativeAndroid()
                    ? 'https://your-classic-arcade-server.example.com'
                    : 'Leave blank for same-origin web server, or enter https://...'
                }
                aria-label="Classic Arcade backend server URL"
                className="flex-1 px-3 py-2 text-xs font-mono text-white placeholder:text-slate-400 retro-panel-deep rounded-lg focus:border-amber-400"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleSaveBackendUrl()}
                  disabled={healthBusy}
                  className="retro-btn-gold px-3.5 py-2 text-xs font-bold rounded-md whitespace-nowrap"
                >
                  Save URL
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestBackend()}
                  disabled={healthBusy}
                  className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white rounded-md whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${healthBusy ? 'animate-spin' : ''}`}
                  />
                  Test
                </button>
              </div>
            </div>

            {urlError && (
              <div className="text-xs text-rose-300">{urlError}</div>
            )}

            {healthResult && (
              <div
                className={`p-2.5 rounded-lg text-xs border ${
                  healthResult.reachable
                    ? 'bg-emerald-950/55 border-emerald-400/40 text-emerald-200'
                    : 'bg-amber-950/60 border-amber-400/40 text-amber-100'
                }`}
              >
                {healthResult.message}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-3 lg:border-l lg:border-white/[0.1] lg:pl-4">
            <div className="text-xs font-bold text-amber-200">
              Android Import &amp; On-Screen Controls
            </div>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-100">
                  Android Storage Access Framework (SAF)
                </div>
                <div className="text-xs text-slate-300">
                  Import ROMs via Android&apos;s native document picker into app-private storage with SHA-256 deduplication.
                </div>
              </div>
              <input
                type="checkbox"
                checked={backendSettings.preferSafImportOnAndroid}
                onChange={(e) =>
                  updateBackendSettings({
                    preferSafImportOnAndroid: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
              />
            </label>

            <div className="space-y-1.5">
              <div className="text-sm font-medium text-slate-100">
                On-Screen Touch Gamepad
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-1 retro-panel-deep rounded-lg">
                {(
                  [
                    ['auto', 'Auto'],
                    ['always', 'Always On'],
                    ['hidden', 'Hidden'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      updateBackendSettings({ showTouchControls: mode })
                    }
                    className={`py-1.5 px-2 text-xs font-bold rounded transition-colors whitespace-nowrap ${
                      backendSettings.showTouchControls === mode
                        ? 'bg-amber-400 text-[#090D22]'
                        : 'text-slate-200 hover:text-amber-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: CoreRegistry Table */}
      <section className="retro-panel rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.12] bg-[#080C1F]/65 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-amber-300">
              Active Online Emulator Cores
            </h2>
            <div className="text-xs text-slate-300 tabular-nums mt-0.5">
              {activeCoreCount} Active · {UNIQUE_WASM_CORE_SLUGS.length} Libretro WASM cores stream on demand
            </div>
          </div>
        </div>

        {/* Family Filter Bar */}
        <div className="px-4 py-2 border-b border-white/[0.08] bg-[#070B1E]/60 flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedFamily('ALL')}
            className={`min-h-[32px] px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 ${
              selectedFamily === 'ALL'
                ? 'bg-amber-400 text-[#090D22]'
                : 'text-slate-300 hover:text-amber-200'
            }`}
          >
            All ({activeCores.length})
          </button>
          {SYSTEM_FAMILIES.filter((family) =>
            activeCores.some(
              (c) =>
                c.systemId !== 'DIAGNOSTIC' &&
                SYSTEM_BY_ID[c.systemId]?.family === family.id,
            ),
          ).map((family) => (
            <button
              key={family.id}
              type="button"
              onClick={() => setSelectedFamily(family.id)}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 ${
                selectedFamily === family.id
                  ? 'bg-amber-400 text-[#090D22]'
                  : 'text-slate-300 hover:text-amber-200'
              }`}
            >
              {family.label}
            </button>
          ))}
        </div>

        <div className="divide-y divide-white/[0.1]">
          {visibleCores.map((core) => {
            const isBuiltIn = core.status === 'built_in_diagnostic';
            const isActiveEmulator = core.status === 'installed_active';
            const isExpanded = expandedCoreId === core.id;

            return (
              <div
                key={core.id}
                className="transition-colors hover:bg-white/[0.02]"
              >
                <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCoreId((prev) =>
                        prev === core.id ? null : core.id,
                      )
                    }
                    aria-expanded={isExpanded}
                    className="flex items-start sm:items-center gap-2.5 text-left min-w-0 flex-1 min-h-[40px]"
                  >
                    <span className="mt-0.5 sm:mt-0 text-amber-300 shrink-0">
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span className="text-xs font-mono text-amber-200">
                          {core.phase}
                        </span>
                        <span aria-hidden="true" className="text-slate-500">
                          ·
                        </span>
                        <span className="text-sm font-bold text-white">
                          {core.displayName}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-400 truncate">
                        {core.supportedExtensions.join(', ')}
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-2.5 pl-6 sm:pl-0 shrink-0">
                    {isBuiltIn ? (
                      <button
                        type="button"
                        onClick={onLaunchDiagnosticCore}
                        className="min-h-[36px] retro-btn-gold inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-md whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Launch Test
                      </button>
                    ) : isActiveEmulator ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 whitespace-nowrap">
                        <CheckCircle2 className="w-4 h-4" />
                        {core.engineType === 'jsnes'
                          ? 'Active (Built-In)'
                          : 'Online WASM'}
                      </span>
                    ) : null}

                    {onOpenSystemPage && core.systemId !== 'DIAGNOSTIC' && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSystemPage(core.systemId as SystemId)
                        }
                        className="min-h-[36px] retro-btn-cobalt inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-amber-200 rounded-md whitespace-nowrap shrink-0"
                      >
                        Open Page
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-4 pb-4 pt-2.5 pl-10 border-t border-white/[0.08] bg-[#070B1E]/65 space-y-2 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <div className="text-slate-400">Engine / Target</div>
                        <div className="font-semibold text-white mt-0.5">
                          {core.engineName}
                        </div>
                        <div className="text-[11px] text-slate-300">
                          {core.targetLibretroCore}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Verified License</div>
                        <div className="font-medium text-slate-100 mt-0.5">
                          {core.license}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">BIOS Requirement</div>
                        <div className="font-medium text-slate-100 mt-0.5">
                          {core.biosRequirement}
                        </div>
                      </div>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      {core.notes}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 3: PlayStation Local BIOS Validator + Display, Storage & Backup/Restore */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* PlayStation & Arcade Local BIOS Vault */}
        <section className="lg:col-span-7 retro-panel rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-amber-300">
                System BIOS Local Vault
              </h2>
              <p className="mt-0.5 text-xs text-slate-200">
                Add optional PlayStation (<span className="font-mono text-amber-200">SCPH-1001.bin</span>, 512 KB) or Arcade BIOS archives (<span className="font-mono text-amber-200">neogeo.zip</span>, <span className="font-mono text-amber-200">pgm.zip</span>) locally when needed.
              </p>
            </div>
            <div>
              <input
                ref={biosInputRef}
                type="file"
                accept=".bin,.rom,.zip"
                onChange={(e) => void handleBiosPick(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                disabled={biosBusy}
                onClick={() => biosInputRef.current?.click()}
                className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5 text-amber-300" />
                {biosBusy ? 'Validating...' : 'Select BIOS File'}
              </button>
            </div>
          </div>

          {biosList.length === 0 ? (
            <div className="p-4 rounded-lg retro-panel-deep text-xs text-slate-200">
              No BIOS files uploaded. Upload a PlayStation 512 KB BIOS or Arcade BIOS archive (<span className="font-mono text-amber-200">neogeo.zip</span>, <span className="font-mono text-amber-200">pgm.zip</span>) if your ROM requires one.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.08] rounded-lg retro-panel-deep">
              {biosList.map((bios) => (
                <div
                  key={bios.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      {bios.status === 'verified' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
                      )}
                      <span className="text-sm font-semibold text-white truncate">
                        {bios.fileName}
                      </span>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          bios.status === 'verified'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {bios.status === 'verified'
                          ? 'Verified'
                          : 'Invalid Size'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-300">
                      {bios.detectedModel} · {bios.region} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatBytes(bios.sizeBytes)}
                      </span>{' '}
                      · Added {formatDateShort(bios.importedAt)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      SHA-256: {bios.sha256}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteBios(bios.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-rose-200 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Video, Audio & Private Offline Storage / Backup & Restore */}
        <section className="lg:col-span-5 retro-panel rounded-xl p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-amber-300">
              Surface, Storage &amp; Backup
            </h2>
            <p className="mt-0.5 text-xs text-slate-200">
              Applied to JSNES, all 12 Libretro WASM cores, and Vector Pulse, plus safe JSON backup &amp; restore.
            </p>
          </div>

          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-200">
                  CRT Scanline Overlay
                </div>
                <div className="text-xs text-slate-400">
                  Subtle horizontal aperture-grille scanlines over the active canvas.
                </div>
              </div>
              <input
                type="checkbox"
                checked={displayPrefs.crtScanlines}
                onChange={(e) =>
                  onChangeDisplayPrefs({
                    ...displayPrefs,
                    crtScanlines: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-200">
                  Emulator &amp; Diagnostic Audio
                </div>
                <div className="text-xs text-slate-400">
                  Enable Web Audio output for the NES APU and Vector Pulse.
                </div>
              </div>
              <input
                type="checkbox"
                checked={displayPrefs.audioEnabled}
                onChange={(e) =>
                  onChangeDisplayPrefs({
                    ...displayPrefs,
                    audioEnabled: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
              />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-200">Master Volume</span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {Math.round(displayPrefs.audioVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(displayPrefs.audioVolume * 100)}
                onChange={(e) =>
                  onChangeDisplayPrefs({
                    ...displayPrefs,
                    audioVolume: Number(e.target.value) / 100,
                  })
                }
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div className="space-y-2">
              <div className="text-sm font-medium text-slate-200">
                Aspect Ratio
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0D1119] rounded-lg border border-white/[0.06]">
                {(['4:3', '16:9', 'original'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() =>
                      onChangeDisplayPrefs({
                        ...displayPrefs,
                        aspectRatio: ratio,
                      })
                    }
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      displayPrefs.aspectRatio === ratio
                        ? 'bg-[#1D2638] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {ratio === 'original' ? 'Pixel 1:1' : ratio}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="inline-flex items-center gap-2 font-medium text-slate-200">
                <HardDrive className="w-4 h-4 text-amber-300" />
                Local Saves &amp; Imports
              </span>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                {formatBytes(totalRomBytes + totalBiosBytes)}
              </span>
            </div>
            <div className="text-xs text-slate-400 tabular-nums">
              {games.length} imported ROM{games.length === 1 ? '' : 's'} ·{' '}
              {biosList.length} BIOS image{biosList.length === 1 ? '' : 's'}
              {nativeStorage
                ? ` · Android vault: ${formatBytes(nativeStorage.totalBytes)}`
                : ' stored locally'}
            </div>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleRestorePick(e.target.files)}
              className="hidden"
            />

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onExportManifest}
                className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-amber-300" />
                Backup JSON
              </button>

              <button
                type="button"
                disabled={restoreBusy}
                onClick={() => restoreInputRef.current?.click()}
                className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5 text-sky-300" />
                {restoreBusy ? 'Restoring...' : 'Restore Backup'}
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Storage
                </button>
              ) : (
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearAllStorage();
                      setConfirmClear(false);
                    }}
                    className="px-3 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Confirm Wipe
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-2.5 py-2 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
