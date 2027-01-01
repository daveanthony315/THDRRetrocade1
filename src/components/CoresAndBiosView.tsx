import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Download,
  Gamepad2,
  Globe,
  HardDrive,
  Monitor,
  Play,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload,
  Volume2,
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
import {
  ControlBinding,
  ControllerProfile,
} from '../input/controllerInput';
import { GitHubRepoConfig, GitHubRomCatalogItem } from '../data/githubRepo';
import { ControllerMapper } from './ControllerMapper';
import { PWAInstallButton } from './PWAInstallButton';
import { SdCardExportPanel } from './SdCardExportPanel';

export type SettingsHubSection =
  | 'controls'
  | 'display'
  | 'sdcard'
  | 'system';

interface CoresAndBiosViewProps {
  initialSection?: SettingsHubSection;
  biosList: BiosEntry[];
  games: GameEntry[];
  githubConfig?: GitHubRepoConfig;
  githubToken?: string;
  githubRomItems?: GitHubRomCatalogItem[];
  bindings: ControlBinding[];
  profiles: ControllerProfile[];
  activeProfileId: string;
  displayPrefs: DisplayPreferences;
  activeControllerProfileName: string;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (name: string, customBindings?: ControlBinding[]) => void;
  onRenameProfile: (profileId: string, newName: string) => void;
  onDeleteProfile: (profileId: string) => void;
  onChangeBindings: (next: ControlBinding[]) => void;
  onChangeDisplayPrefs: (next: DisplayPreferences) => void;
  onImportBios: (file: File) => Promise<void>;
  onDeleteBios: (id: string) => Promise<void>;
  onLaunchDiagnosticCore: () => void;
  onOpenSystemPage?: (systemId: SystemId) => void;
  onExportManifest: () => void;
  onRestoreBackup: (file: File) => Promise<void>;
  onClearAllStorage: () => Promise<void>;
}

const HUB_SECTIONS: ReadonlyArray<{
  id: SettingsHubSection;
  label: string;
  Icon: typeof Gamepad2;
}> = [
  { id: 'controls', label: 'Controls', Icon: Gamepad2 },
  { id: 'display', label: 'Display & Audio', Icon: Monitor },
  { id: 'sdcard', label: 'SD Card & Cores', Icon: HardDrive },
  { id: 'system', label: 'System & Storage', Icon: SlidersHorizontal },
];

export function CoresAndBiosView({
  initialSection = 'controls',
  biosList,
  games,
  githubConfig,
  githubToken,
  githubRomItems = [],
  bindings,
  profiles,
  activeProfileId,
  displayPrefs,
  activeControllerProfileName,
  onSelectProfile,
  onCreateProfile,
  onRenameProfile,
  onDeleteProfile,
  onChangeBindings,
  onChangeDisplayPrefs,
  onImportBios,
  onDeleteBios,
  onLaunchDiagnosticCore,
  onOpenSystemPage,
  onExportManifest,
  onRestoreBackup,
  onClearAllStorage,
}: CoresAndBiosViewProps) {
  const biosInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<SettingsHubSection>(initialSection);
  const [confirmClear, setConfirmClear] = useState(false);
  const [biosBusy, setBiosBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [selectedFamily, setSelectedFamily] = useState<SystemFamilyId | 'ALL'>(
    'ALL',
  );

  // Runtime & backend settings state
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

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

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
    <div className="space-y-4">
      {/* Unified Header + Quick Actions */}
      <div className="retro-panel rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
            Settings &amp; Controls
          </h1>
          <p className="text-xs text-slate-300">
            Active profile: <span className="text-amber-200 font-semibold">{activeControllerProfileName}</span> · {activeCoreCount} emulator cores · {formatBytes(totalRomBytes + totalBiosBytes)} local
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onLaunchDiagnosticCore}
            className="min-h-[38px] retro-btn-gold inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Test Core
          </button>
        </div>
      </div>

      {/* Streamlined 4-Section Card Switcher */}
      <div
        role="tablist"
        aria-label="Settings and controls sections"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2"
      >
        {HUB_SECTIONS.map(({ id, label, Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(id)}
              className={`min-h-[44px] px-3 py-2 rounded-xl inline-flex items-center justify-center gap-2 text-xs font-bold transition-all ${
                active ? 'tab-3d-active' : 'tab-3d-idle'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* === SECTION 1: CONTROLS & PROFILES (CARD-BASED) === */}
      {section === 'controls' && (
        <ControllerMapper
          bindings={bindings}
          profiles={profiles}
          activeProfileId={activeProfileId}
          onSelectProfile={onSelectProfile}
          onCreateProfile={onCreateProfile}
          onRenameProfile={onRenameProfile}
          onDeleteProfile={onDeleteProfile}
          onChangeBindings={onChangeBindings}
        />
      )}

      {/* === SECTION 2: DISPLAY, AUDIO & TOUCH CONTROLS (CARD GRID) === */}
      {section === 'display' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Card: Screen & CRT */}
          <section className="retro-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-amber-300">
                <Monitor className="w-4 h-4 shrink-0" />
                <h2 className="text-sm font-bold">Video &amp; Aspect Ratio</h2>
              </div>
              <label className="flex items-center justify-between gap-3 cursor-pointer retro-panel-deep rounded-lg p-3">
                <div>
                  <div className="text-xs font-bold text-white">
                    CRT Scanline Overlay
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Subtle aperture-grille lines over the game canvas.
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
                  className="w-4 h-4 accent-cyan-400 rounded cursor-pointer shrink-0"
                />
              </label>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-200">
                  Aspect Ratio
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 retro-panel-deep rounded-lg">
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
                      className={`min-h-[36px] py-1.5 px-2 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
                        displayPrefs.aspectRatio === ratio
                          ? 'bg-amber-400 text-[#090D22]'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {ratio === 'original' ? 'Pixel 1:1' : ratio}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              Applies instantly to JSNES, all 12 Libretro WASM cores, and Vector Pulse.
            </p>
          </section>

          {/* Card: Audio & Volume */}
          <section className="retro-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-amber-300">
                <Volume2 className="w-4 h-4 shrink-0" />
                <h2 className="text-sm font-bold">Audio &amp; Volume</h2>
              </div>
              <label className="flex items-center justify-between gap-3 cursor-pointer retro-panel-deep rounded-lg p-3">
                <div>
                  <div className="text-xs font-bold text-white">
                    Enable Game Audio
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Web Audio output for console cores and test tone.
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
                  className="w-4 h-4 accent-cyan-400 rounded cursor-pointer shrink-0"
                />
              </label>

              <div className="retro-panel-deep rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Master Volume</span>
                  <span className="font-mono font-bold text-cyan-300 tabular-nums">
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
            </div>
            <p className="text-[11px] text-slate-400">
              Volume changes save automatically for your next session.
            </p>
          </section>

          {/* Card: Touch Controls & Android Import */}
          <section className="retro-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-amber-300">
                <Smartphone className="w-4 h-4 shrink-0" />
                <h2 className="text-sm font-bold">Touch &amp; Mobile Input</h2>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-200">
                  On-Screen Touch Gamepad
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 retro-panel-deep rounded-lg">
                  {(
                    [
                      ['auto', 'Auto'],
                      ['always', 'Always'],
                      ['hidden', 'Hidden'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        updateBackendSettings({ showTouchControls: mode })
                      }
                      className={`min-h-[36px] py-1.5 px-2 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
                        backendSettings.showTouchControls === mode
                          ? 'bg-amber-400 text-[#090D22]'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 cursor-pointer retro-panel-deep rounded-lg p-3">
                <div>
                  <div className="text-xs font-bold text-white">
                    Android SAF Picker
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Import ROMs via native Android document picker with dedup.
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
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                />
              </label>
            </div>
            <p className="text-[11px] text-slate-400">
              Auto shows touch buttons when playing on phones or tablets.
            </p>
          </section>
        </div>
      )}

      {/* === SECTION 3: SD CARD BUILDER & EMULATOR CORES (CARD GRID) === */}
      {section === 'sdcard' && (
        <div className="space-y-4">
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

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-amber-300 shrink-0" />
                <div>
                  <h2 className="text-base font-bold text-amber-300">
                    Active Emulator Cores ({visibleCores.length})
                  </h2>
                  <p className="text-xs text-slate-300">
                    {UNIQUE_WASM_CORE_SLUGS.length} Libretro WASM cores stream online on demand.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 retro-panel-deep rounded-lg">
                <button
                  type="button"
                  onClick={() => setSelectedFamily('ALL')}
                  className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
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
                    className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      selectedFamily === family.id
                        ? 'bg-amber-400 text-[#090D22]'
                        : 'text-slate-300 hover:text-amber-200'
                    }`}
                  >
                    {family.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {visibleCores.map((core) => {
                const isBuiltIn = core.status === 'built_in_diagnostic';
                return (
                  <div
                    key={core.id}
                    className="retro-panel rounded-xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono text-amber-200">
                            {core.phase} ·{' '}
                            {isBuiltIn
                              ? 'Diagnostic'
                              : core.engineType === 'jsnes'
                                ? 'Built-In'
                                : 'Online WASM'}
                          </div>
                          <h3 className="text-sm font-bold text-white truncate">
                            {core.displayName}
                          </h3>
                        </div>
                        {!isBuiltIn && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        )}
                      </div>

                      <div className="text-[11px] font-mono text-cyan-200 truncate">
                        {core.supportedExtensions.join(', ')}
                      </div>

                      <p className="text-xs text-slate-300 line-clamp-2">
                        {core.engineName} · {core.license}
                      </p>
                      <div className="text-[11px] text-slate-400 truncate">
                        BIOS: {core.biosRequirement}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
                      {isBuiltIn ? (
                        <button
                          type="button"
                          onClick={onLaunchDiagnosticCore}
                          className="min-h-[34px] retro-btn-gold inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-md whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          Launch Test
                        </button>
                      ) : (
                        onOpenSystemPage &&
                        core.systemId !== 'DIAGNOSTIC' && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenSystemPage(core.systemId as SystemId)
                            }
                            className="min-h-[34px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-amber-200 rounded-md whitespace-nowrap"
                          >
                            Open System
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* === SECTION 4: SYSTEM, BIOS & STORAGE (CARD GRID) === */}
      {section === 'system' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Card: Runtime & Connectivity */}
            <section className="retro-panel rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-amber-300">
                  Runtime &amp; Network
                </h2>
                <span className="text-xs font-mono text-slate-300">
                  v{APP_VERSION}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="retro-panel-deep rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-400">Platform</div>
                  <div className="text-xs font-bold text-white truncate mt-0.5">
                    {getPlatformLabel()}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400">
                    API {ANDROID_MIN_SDK}
                  </div>
                </div>
                <div className="retro-panel-deep rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-400">Connection</div>
                  <div
                    className={`text-xs font-bold mt-0.5 inline-flex items-center gap-1 ${
                      networkState.connected
                        ? 'text-emerald-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {networkState.connected ? (
                      <Wifi className="w-3.5 h-3.5" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5" />
                    )}
                    {networkState.connected ? 'Online' : 'Offline'}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400">
                    {networkState.connectionType}
                  </div>
                </div>
              </div>
            </section>

            {/* Card: Backend Server URL */}
            <section className="retro-panel rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-amber-300">
                <Globe className="w-4 h-4 shrink-0" />
                <h2 className="text-sm font-bold">Online Services URL</h2>
              </div>
              <input
                type="url"
                value={backendUrlDraft}
                onChange={(e) => setBackendUrlDraft(e.target.value)}
                placeholder={
                  isNativeAndroid()
                    ? 'https://your-server.example.com'
                    : 'Blank = same-origin server'
                }
                aria-label="Classic Arcade backend server URL"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono text-white placeholder:text-slate-400 retro-panel-deep rounded-lg focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveBackendUrl()}
                  disabled={healthBusy}
                  className="flex-1 min-h-[36px] retro-btn-gold px-3 py-1.5 text-xs font-bold rounded-lg disabled:opacity-50"
                >
                  Save URL
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestBackend()}
                  disabled={healthBusy}
                  className="min-h-[36px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${healthBusy ? 'animate-spin' : ''}`}
                  />
                  Test
                </button>
              </div>
              {urlError && (
                <div className="text-xs text-rose-300">{urlError}</div>
              )}
              {healthResult && (
                <div
                  className={`p-2 rounded-lg text-[11px] border ${
                    healthResult.reachable
                      ? 'bg-emerald-950/55 border-emerald-400/40 text-emerald-200'
                      : 'bg-amber-950/60 border-amber-400/40 text-amber-100'
                  }`}
                >
                  {healthResult.message}
                </div>
              )}
            </section>

            {/* Card: Storage, Backup & Reset */}
            <section className="retro-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-300">
                    <HardDrive className="w-4 h-4 shrink-0" />
                    <h2 className="text-sm font-bold">Storage &amp; Backup</h2>
                  </div>
                  <span className="font-mono text-xs text-cyan-200 tabular-nums">
                    {nativeStorage
                      ? formatBytes(nativeStorage.totalBytes)
                      : formatBytes(totalRomBytes + totalBiosBytes)}
                  </span>
                </div>
                <p className="text-xs text-slate-300 tabular-nums">
                  {games.length} ROM{games.length === 1 ? '' : 's'} ·{' '}
                  {biosList.length} BIOS image{biosList.length === 1 ? '' : 's'}
                </p>
              </div>

              <input
                ref={restoreInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleRestorePick(e.target.files)}
                className="hidden"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onExportManifest}
                  className="min-h-[36px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-md"
                >
                  <Download className="w-3.5 h-3.5 text-amber-300" />
                  Backup JSON
                </button>
                <button
                  type="button"
                  disabled={restoreBusy}
                  onClick={() => restoreInputRef.current?.click()}
                  className="min-h-[36px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-md"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-300" />
                  {restoreBusy ? 'Restoring...' : 'Restore'}
                </button>
                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 rounded-md"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Data
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await onClearAllStorage();
                        setConfirmClear(false);
                      }}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 rounded-md"
                    >
                      Confirm Wipe
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="px-2 py-1.5 text-xs text-slate-300 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* System BIOS Local Vault Card Grid */}
          <section className="retro-panel rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-amber-300">
                  System BIOS Vault ({biosList.length})
                </h2>
                <p className="text-xs text-slate-300">
                  Add optional PlayStation (<span className="font-mono text-amber-200">SCPH-1001.bin</span>) or Arcade BIOS archives (<span className="font-mono text-amber-200">neogeo.zip</span>, <span className="font-mono text-amber-200">pgm.zip</span>).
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
                  className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-md whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 text-amber-300" />
                  {biosBusy ? 'Validating...' : 'Upload BIOS'}
                </button>
              </div>
            </div>

            {biosList.length === 0 ? (
              <div className="p-4 rounded-lg retro-panel-deep text-xs text-slate-300">
                No BIOS files uploaded yet. Most consoles run without a BIOS; add one here only if a PlayStation or Neo Geo game requires it.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {biosList.map((bios) => (
                  <div
                    key={bios.id}
                    className="retro-panel-deep rounded-xl p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        {bios.status === 'verified' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
                        )}
                        <span className="text-sm font-bold text-white truncate">
                          {bios.fileName}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300">
                        {bios.detectedModel} · {bios.region} ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatBytes(bios.sizeBytes)}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        Added {formatDateShort(bios.importedAt)}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                      <span
                        className={`text-xs font-semibold ${
                          bios.status === 'verified'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {bios.status === 'verified' ? 'Verified' : 'Invalid Size'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onDeleteBios(bios.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-200 bg-rose-500/20 hover:bg-rose-500/30 rounded-md"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
