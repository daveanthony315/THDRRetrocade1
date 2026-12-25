import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FolderPlus,
  Globe,
  HardDrive,
  Info,
  Lock,
  Play,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ARCADE_SYSTEM_IDS,
  BiosEntry,
  formatBytes,
  GameEntry,
  SYSTEM_BY_ID,
  SYSTEM_CATALOG,
  SystemId,
} from '../domain/game';
import { ImportOptions, normalizeGameTitleKey } from '../data/gameRepository';
import {
  downloadEmuDeckItemForImport,
  EmuDeckHomebrewItem,
  fetchEmuDeckCatalog,
  getEmuDeckFileUrl,
} from '../data/emudeckHomebrew';
import { getCoreForSystem, isCoreRunnable } from '../emulation/emulatorCore';
import {
  isCoreCachedOffline,
  precacheCoreOffline,
} from '../emulation/libretroWasmRunner';
import { resolveApiUrl } from '../platform/androidBridge';

interface SystemCatalogViewProps {
  selectedSystemId: SystemId;
  onSelectSystem: (systemId: SystemId) => void;
  onBackToSystems: () => void;
  games: GameEntry[];
  biosList: BiosEntry[];
  onLaunchGame: (game: GameEntry) => void;
  onInspectGame: (gameId: string) => void;
  onToggleFavorite: (game: GameEntry) => Promise<void>;
  onImportForSystem: () => void;
  onImportBios: (file: File) => Promise<void>;
  onDeleteBios: (id: string) => Promise<void>;
  onImportRemoteFile: (
    file: File,
    options?: ImportOptions,
  ) => Promise<GameEntry | null>;
  onLaunchDiagnosticCore: () => void;
}

type SystemPlayMode = 'offline' | 'online';

interface PdromsFeedItem {
  title: string;
  link: string;
  description: string;
  pubDate: string;
}

interface SystemTitleItem {
  key: string;
  title: string;
  extensionLabel: string;
  sizeBytes: number | null;
  originalArtUrl: string | null;
  installedGame: GameEntry | null;
  vaultItem: EmuDeckHomebrewItem | null;
  pdromsItem: PdromsFeedItem | null;
  isOffline: boolean;
  notes: string;
}

const PDROMS_SYSTEM_FEED_KEYS: Partial<Record<SystemId, string>> = {
  [SystemId.NES]: 'NES',
  [SystemId.SNES]: 'SNES',
  [SystemId.GENESIS]: 'GENESIS',
  [SystemId.GB]: 'GB',
  [SystemId.GBC]: 'GBC',
  [SystemId.GBA]: 'GBA',
  [SystemId.GAMEGEAR]: 'GAMEGEAR',
  [SystemId.PLAYSTATION]: 'PLAYSTATION',
};

function cleanOnlineFeedTitle(raw: string): string {
  return raw
    .replace(/\s*\([^)]+\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function SystemCatalogView({
  selectedSystemId,
  onSelectSystem,
  onBackToSystems,
  games,
  biosList,
  onLaunchGame,
  onInspectGame,
  onToggleFavorite,
  onImportForSystem,
  onImportBios,
  onDeleteBios,
  onImportRemoteFile,
  onLaunchDiagnosticCore,
}: SystemCatalogViewProps) {
  const [selectedMode, setSelectedMode] = useState<SystemPlayMode | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [emuItems, setEmuItems] = useState<EmuDeckHomebrewItem[]>([]);
  const [pdromsItems, setPdromsItems] = useState<PdromsFeedItem[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [biosBusy, setBiosBusy] = useState(false);
  const [emulatorDetailsOpen, setEmulatorDetailsOpen] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [coreCachedOffline, setCoreCachedOffline] = useState(false);
  const [cachingCoreBusy, setCachingCoreBusy] = useState(false);
  const biosInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void fetchEmuDeckCatalog(false)
      .then((res) => {
        if (active) setEmuItems(res.items);
      })
      .catch(() => {
        // Offline — installed titles remain available
      });
    return () => {
      active = false;
    };
  }, []);

  // Only cycle through active playable systems that actually have titles available
  const activeSystems = useMemo(() => {
    const withTitles = SYSTEM_CATALOG.filter((sys) => {
      if (!isCoreRunnable(sys.id)) return false;
      const hasOwned = games.some((g) => g.systemId === sys.id);
      const hasVault = emuItems.some((item) => item.systemId === sys.id);
      return hasOwned || hasVault;
    });
    return withTitles.length > 0
      ? withTitles
      : SYSTEM_CATALOG.filter((sys) => isCoreRunnable(sys.id));
  }, [games, emuItems]);

  const system = useMemo(() => {
    const found = activeSystems.find((s) => s.id === selectedSystemId);
    return found ?? activeSystems[0] ?? SYSTEM_BY_ID[selectedSystemId];
  }, [activeSystems, selectedSystemId]);

  const selectedIndex = useMemo(
    () =>
      Math.max(
        0,
        activeSystems.findIndex((s) => s.id === system.id),
      ),
    [activeSystems, system.id],
  );

  // Sync parent if current selected system was absent and fell back to an active system
  useEffect(() => {
    if (system && system.id !== selectedSystemId) {
      onSelectSystem(system.id);
    }
  }, [system, selectedSystemId, onSelectSystem]);

  const connectedCore = useMemo(
    () => getCoreForSystem(system.id),
    [system.id],
  );
  const isArcadeBoard = ARCADE_SYSTEM_IDS.has(system.id);

  // Reset to immediate Offline / Online selection whenever the user picks a system
  useEffect(() => {
    setSelectedMode(null);
    setSearchQuery('');
    setExpandedKey(null);
    setEmulatorDetailsOpen(false);
    setOnlineError(null);
  }, [system.id]);

  // Fetch live online catalog for this specific system so Online mode is always current & separated
  useEffect(() => {
    const feedKey = PDROMS_SYSTEM_FEED_KEYS[system.id];
    if (!feedKey) {
      setPdromsItems([]);
      setOnlineLoading(false);
      return;
    }

    let active = true;
    setOnlineLoading(true);
    setOnlineError(null);

    void fetch(
      resolveApiUrl(`/api/pdroms/feed?system=${encodeURIComponent(feedKey)}`),
    )
      .then(async (res) => {
        if (!res.ok) throw new Error('Online feed unavailable');
        const json = (await res.json()) as { items?: PdromsFeedItem[] };
        if (active) {
          setPdromsItems(Array.isArray(json.items) ? json.items : []);
        }
      })
      .catch(() => {
        if (active) {
          setPdromsItems([]);
        }
      })
      .finally(() => {
        if (active) setOnlineLoading(false);
      });

    return () => {
      active = false;
    };
  }, [system.id]);

  useEffect(() => {
    let active = true;
    const slug = connectedCore.libretroCoreSlug;
    if (!slug) {
      setCoreCachedOffline(connectedCore.engineType === 'jsnes');
      return;
    }
    void isCoreCachedOffline(slug).then((hit) => {
      if (active) setCoreCachedOffline(hit);
    });
    return () => {
      active = false;
    };
  }, [connectedCore]);

  // STRICT ISOLATION: only installed games & BIOS for this selected system
  const systemGames = useMemo(
    () => games.filter((g) => g.systemId === system.id),
    [games, system.id],
  );

  const systemBios = useMemo(
    () => biosList.filter((b) => b.systemId === system.id),
    [biosList, system.id],
  );
  const hasVerifiedBios = systemBios.some((b) => b.status === 'verified');

  // STRICT DEDUPLICATION + SEPARATION: build completely separate Offline and Online lists for this system
  const { offlineTitles, onlineTitles } = useMemo<{
    offlineTitles: SystemTitleItem[];
    onlineTitles: SystemTitleItem[];
  }>(() => {
    const vaultItems = emuItems.filter((item) => item.systemId === system.id);

    const vaultBySha = new Map<string, EmuDeckHomebrewItem>();
    const vaultByNorm = new Map<string, EmuDeckHomebrewItem>();
    for (const v of vaultItems) {
      if (v.sha256) vaultBySha.set(v.sha256, v);
      const nk = normalizeGameTitleKey(v.title || v.fileName);
      if (nk && !vaultByNorm.has(nk)) vaultByNorm.set(nk, v);
    }

    const offline: SystemTitleItem[] = [];
    const seenOfflineSha = new Set<string>();
    const seenOfflineNorm = new Set<string>();

    for (const game of systemGames) {
      const normKey = normalizeGameTitleKey(game.title || game.fileName);
      if (
        seenOfflineSha.has(game.sha256) ||
        (normKey !== '' && seenOfflineNorm.has(normKey))
      ) {
        continue;
      }
      seenOfflineSha.add(game.sha256);
      if (normKey) seenOfflineNorm.add(normKey);

      const matchedVault =
        vaultBySha.get(game.sha256) ??
        (normKey ? vaultByNorm.get(normKey) : undefined) ??
        null;

      // STRICT ORIGINAL ARTWORK ONLY: genuine game cover or genuine vault original artwork
      const originalArtUrl =
        game.customCoverDataUrl ||
        (matchedVault?.artworkPath
          ? getEmuDeckFileUrl(matchedVault.artworkPath)
          : null);

      offline.push({
        key: `offline_${game.id}`,
        title: game.title,
        extensionLabel: game.extension.replace('.', '').toUpperCase(),
        sizeBytes: game.sizeBytes,
        originalArtUrl,
        installedGame: game,
        vaultItem: matchedVault,
        pdromsItem: null,
        isOffline: true,
        notes: game.notes || game.headerInfo.details,
      });
    }

    const online: SystemTitleItem[] = [];
    const seenOnlineNorm = new Set<string>(seenOfflineNorm);

    // 1. Online Vault items not yet installed offline
    for (const item of vaultItems) {
      const normKey = normalizeGameTitleKey(item.title || item.fileName);
      if (
        (item.sha256 && seenOfflineSha.has(item.sha256)) ||
        (normKey !== '' && seenOnlineNorm.has(normKey))
      ) {
        continue;
      }
      if (normKey) seenOnlineNorm.add(normKey);

      const extMatch = item.fileName.match(/\.([a-z0-9]+)$/i);
      online.push({
        key: `online_vault_${item.id}`,
        title: item.title,
        extensionLabel: (extMatch?.[1] ?? 'ROM').toUpperCase(),
        sizeBytes: item.sizeBytes,
        originalArtUrl: item.artworkPath
          ? getEmuDeckFileUrl(item.artworkPath)
          : null,
        installedGame: null,
        vaultItem: item,
        pdromsItem: null,
        isOffline: false,
        notes: item.license
          ? `${item.license} · ${item.sourceAttribution ?? item.folderLabel}`
          : item.folderLabel,
      });
    }

    // 2. Live PDRoms Online Archive items for this system (deduplicated against offline & vault)
    for (const pItem of pdromsItems) {
      const cleanTitle = cleanOnlineFeedTitle(pItem.title);
      const normKey = normalizeGameTitleKey(cleanTitle);
      if (!normKey || seenOnlineNorm.has(normKey)) continue;
      seenOnlineNorm.add(normKey);

      online.push({
        key: `online_pdroms_${pItem.link}`,
        title: cleanTitle,
        extensionLabel: 'ONLINE',
        sizeBytes: null,
        originalArtUrl: null,
        installedGame: null,
        vaultItem: null,
        pdromsItem: pItem,
        isOffline: false,
        notes: pItem.description || `PDRoms Public-Domain Archive (${system.shortName})`,
      });
    }

    offline.sort((a, b) => a.title.localeCompare(b.title));
    online.sort((a, b) => a.title.localeCompare(b.title));

    return { offlineTitles: offline, onlineTitles: online };
  }, [emuItems, pdromsItems, system.id, system.shortName, systemGames]);

  const activeList = selectedMode === 'offline' ? offlineTitles : onlineTitles;

  const visibleTitles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeList;
    return activeList.filter((t) => t.title.toLowerCase().includes(q));
  }, [activeList, searchQuery]);

  const stepSystem = (delta: number) => {
    if (activeSystems.length === 0) return;
    const nextIdx =
      (selectedIndex + delta + activeSystems.length) % activeSystems.length;
    onSelectSystem(activeSystems[nextIdx].id);
  };

  const handlePrecacheSystemCore = async () => {
    const slug = connectedCore.libretroCoreSlug;
    if (!slug) return;
    setCachingCoreBusy(true);
    try {
      await precacheCoreOffline(slug);
      setCoreCachedOffline(true);
    } finally {
      setCachingCoreBusy(false);
    }
  };

  // Direct Play (Offline) OR Play Online (runs all backend fetches, core sync & storage silently in background, then opens emulator immediately)
  const handlePlayTitle = async (entry: SystemTitleItem) => {
    if (entry.installedGame) {
      onLaunchGame(entry.installedGame);
      return;
    }

    setBusyKey(entry.key);
    setOnlineError(null);
    const slug = connectedCore.libretroCoreSlug;

    try {
      if (entry.vaultItem) {
        const [downloadResult] = await Promise.all([
          downloadEmuDeckItemForImport(entry.vaultItem),
          slug && !coreCachedOffline
            ? precacheCoreOffline(slug).catch(() => undefined)
            : Promise.resolve(),
        ]);
        const imported = await onImportRemoteFile(
          downloadResult.file,
          downloadResult.options,
        );
        if (imported) {
          onLaunchGame(imported);
        }
        return;
      }

      if (entry.pdromsItem) {
        const [res] = await Promise.all([
          fetch(
            resolveApiUrl(
              `/api/pdroms/download?itemUrl=${encodeURIComponent(entry.pdromsItem.link)}`,
            ),
          ),
          slug && !coreCachedOffline
            ? precacheCoreOffline(slug).catch(() => undefined)
            : Promise.resolve(),
        ]);
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errJson.error || `Unable to connect to online ROM (${res.status}).`,
          );
        }
        const fileName =
          res.headers.get('x-pdroms-filename') ||
          `${entry.title.replace(/\s+/g, '_')}.zip`;
        const blob = await res.blob();
        const file = new File([blob], fileName, {
          type: 'application/octet-stream',
        });
        const imported = await onImportRemoteFile(file, {
          systemOverride: system.id,
          customTitle: entry.title,
          customNotes: entry.notes,
        });
        if (imported) {
          onLaunchGame(imported);
        }
      }
    } catch (err) {
      setOnlineError(
        err instanceof Error
          ? err.message
          : 'Could not connect to online title right now.',
      );
    } finally {
      setBusyKey(null);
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

  const systemImgFailed = failedImages.has(`sys_${system.id}`);

  return (
    <div className="space-y-3.5">
      {/* Symmetrical Top System Navigation Row (Tap Cards/Tabs Only) */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={onBackToSystems}
          className="min-h-[40px] retro-card-glass rounded-lg px-2 py-1.5 inline-flex items-center justify-center gap-1 text-xs font-bold text-amber-200 hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          Systems
        </button>
        <button
          type="button"
          onClick={() => stepSystem(-1)}
          aria-label="Previous system"
          className="min-h-[40px] retro-card-glass rounded-lg px-2 py-1.5 inline-flex items-center justify-center gap-1 text-xs font-bold text-slate-100 hover:text-amber-200"
        >
          <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
          Prev
        </button>
        <button
          type="button"
          onClick={() => stepSystem(1)}
          aria-label="Next system"
          className="min-h-[40px] retro-card-glass rounded-lg px-2 py-1.5 inline-flex items-center justify-center gap-1 text-xs font-bold text-slate-100 hover:text-amber-200"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>

      {/* Symmetrical Centered System & Connected Emulator Card */}
      <section className="retro-panel rounded-xl p-4 text-center space-y-3">
        <div className="flex flex-col items-center gap-2">
          {!systemImgFailed && (
            <div className="h-[78px] w-[144px] rounded-xl artwork-stage-3d border border-[#20E6D2]/50 flex items-center justify-center p-2.5">
              <img
                src={system.imagePath}
                alt={system.fullName}
                onError={() =>
                  setFailedImages((prev) =>
                    new Set(prev).add(`sys_${system.id}`),
                  )
                }
                className="max-h-full max-w-full object-contain artwork-sharp"
              />
            </div>
          )}

          <div className="space-y-0.5">
            <div className="text-[11px] font-mono font-bold text-amber-300 tabular-nums">
              {system.manufacturer} · {system.releaseYear} · System{' '}
              {selectedIndex + 1}/{activeSystems.length}
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white leading-snug">
              {system.fullName}
            </h1>
            <div className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold pt-0.5 text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{connectedCore.displayName} · Playable</span>
            </div>
          </div>
        </div>

        {/* Symmetrical 2-Column Utility Buttons */}
        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            onClick={onImportForSystem}
            className="min-h-[40px] retro-btn-gold inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-lg"
          >
            <FolderPlus className="w-3.5 h-3.5 shrink-0" />
            Import ROMs
          </button>

          <button
            type="button"
            onClick={() => setEmulatorDetailsOpen((v) => !v)}
            aria-expanded={emulatorDetailsOpen}
            className="min-h-[40px] retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-amber-200 rounded-lg"
          >
            <span>{emulatorDetailsOpen ? 'Hide Specs' : 'Core Specs'}</span>
            {emulatorDetailsOpen ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>
        </div>

        {/* Expandable Emulator & System-Specific Specs */}
        {emulatorDetailsOpen && (
          <div className="pt-3 border-t border-white/15 space-y-2.5 text-center">
            <p className="text-xs text-slate-200 leading-relaxed">
              {system.summary}
            </p>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="retro-panel-deep rounded-lg p-2 space-y-0.5">
                <div className="text-slate-400">Formats</div>
                <div className="font-mono font-bold text-amber-200 break-words">
                  {connectedCore.supportedExtensions.join(', ')}
                </div>
              </div>
              <div className="retro-panel-deep rounded-lg p-2 space-y-0.5">
                <div className="text-slate-400">Folders</div>
                <div className="font-mono font-bold text-amber-200 break-words">
                  /{system.folderAliases.slice(0, 3).join(', /')}
                </div>
              </div>
            </div>

            {connectedCore.libretroCoreSlug && !coreCachedOffline && (
              <button
                type="button"
                disabled={cachingCoreBusy}
                onClick={() => void handlePrecacheSystemCore()}
                className="min-h-[38px] w-full retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-200 rounded-lg disabled:opacity-60"
              >
                <Lock className="w-3.5 h-3.5" />
                {cachingCoreBusy
                  ? 'Caching Core Offline...'
                  : `Cache ${connectedCore.displayName} Offline`}
              </button>
            )}

            {system.id === SystemId.NES && (
              <button
                type="button"
                onClick={onLaunchDiagnosticCore}
                className="min-h-[38px] w-full retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-200 rounded-lg"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Test Controls (Vector Pulse)
              </button>
            )}

            {isArcadeBoard && (
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Keep {system.shortName} `.zip` romsets zipped so board chips remain intact.
              </p>
            )}

            {system.id === SystemId.PLAYSTATION && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="inline-flex items-center justify-center gap-1.5 text-xs font-bold">
                  {hasVerifiedBios ? (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                      <span className="text-emerald-300">
                        PlayStation BIOS Verified
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-300" />
                      <span className="text-amber-300">
                        PlayStation 512 KB BIOS Optional (HLE Ready)
                      </span>
                    </>
                  )}
                </div>

                <input
                  ref={biosInputRef}
                  type="file"
                  accept=".bin,.rom"
                  onChange={(e) => void handleBiosPick(e.target.files)}
                  className="hidden"
                />

                {systemBios.length > 0 && (
                  <div className="divide-y divide-white/10 rounded-lg bg-[#070B1E] border-2 border-[#FACC15]/50">
                    {systemBios.map((bios) => (
                      <div
                        key={bios.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 text-left">
                          <div className="font-mono font-semibold text-white truncate">
                            {bios.fileName}
                          </div>
                          <div className="text-[11px] text-slate-300 truncate">
                            {bios.detectedModel}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onDeleteBios(bios.id)}
                          aria-label={`Remove ${bios.fileName}`}
                          className="p-1.5 text-slate-300 hover:text-rose-300 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  disabled={biosBusy}
                  onClick={() => biosInputRef.current?.click()}
                  className="min-h-[38px] w-full retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg"
                >
                  <Upload className="w-3.5 h-3.5 text-amber-300" />
                  {biosBusy ? 'Validating...' : 'Import PlayStation BIOS'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* === IMMEDIATE SEPARATED SELECTION: OFFLINE vs ONLINE === */}
      {selectedMode === null ? (
        <section aria-label="Choose Offline or Online" className="space-y-3">
          <div className="text-center space-y-0.5">
            <h2 className="text-base font-bold text-white">
              Choose Mode
            </h2>
            <p className="text-xs text-[#72FFF0]">
              Select Offline or Online titles for {system.shortName}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Option 1: OFFLINE */}
            <button
              type="button"
              onClick={() => {
                setSelectedMode('offline');
                setSearchQuery('');
                setExpandedKey(null);
              }}
              className="group retro-card-glass rounded-xl overflow-hidden flex flex-col text-center cursor-pointer active:scale-[0.98] transition-transform"
            >
              <div className="h-[108px] w-full artwork-stage-3d flex flex-col items-center justify-center gap-2 p-3">
                <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-[#20E6D2] shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_6px_14px_rgba(0,0,0,0.5)] flex items-center justify-center text-emerald-300 group-hover:scale-105 transition-transform">
                  <HardDrive className="w-6 h-6" />
                </div>
                <span className="text-sm font-bold text-white">Offline</span>
              </div>
              <div className="flex-1 w-full p-2.5 bg-[#0B071E]/85 border-t border-fuchsia-400/25 flex flex-col items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-mono font-bold text-emerald-300 tabular-nums">
                    {offlineTitles.length}{' '}
                    {offlineTitles.length === 1 ? 'Title' : 'Titles'}
                  </div>
                  <div className="text-[10px] text-[#C2BED8]">
                    Saved on Device
                  </div>
                </div>
                <span className="min-h-[36px] w-full rc-cta-cyan inline-flex items-center justify-center gap-1 px-2 py-1 text-xs font-bold rounded-lg">
                  <Play className="w-3 h-3 fill-current" />
                  Offline
                </span>
              </div>
            </button>

            {/* Option 2: ONLINE */}
            <button
              type="button"
              onClick={() => {
                setSelectedMode('online');
                setSearchQuery('');
                setExpandedKey(null);
              }}
              className="group retro-card-glass rc-card-accent-purple rounded-xl overflow-hidden flex flex-col text-center cursor-pointer active:scale-[0.98] transition-transform"
            >
              <div className="h-[108px] w-full artwork-stage-3d flex flex-col items-center justify-center gap-2 p-3">
                <div className="w-12 h-12 rounded-xl bg-[#20E6D2]/15 border border-[#20E6D2] shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_6px_14px_rgba(0,0,0,0.5)] flex items-center justify-center text-[#72FFF0] group-hover:scale-105 transition-transform">
                  <Globe className="w-6 h-6" />
                </div>
                <span className="text-sm font-bold text-white">Online</span>
              </div>
              <div className="flex-1 w-full p-2.5 bg-[#0B071E]/85 border-t border-fuchsia-400/25 flex flex-col items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-mono font-bold text-[#72FFF0] tabular-nums">
                    {onlineLoading
                      ? 'Loading...'
                      : `${onlineTitles.length} ${onlineTitles.length === 1 ? 'Title' : 'Titles'}`}
                  </div>
                  <div className="text-[10px] text-[#C2BED8]">
                    Connect &amp; Play
                  </div>
                </div>
                <span className="min-h-[36px] w-full retro-btn-cobalt inline-flex items-center justify-center gap-1 px-2 py-1 text-xs font-bold text-[#72FFF0] rounded-lg">
                  <Globe className="w-3 h-3 text-[#72FFF0]" />
                  Online
                </span>
              </div>
            </button>
          </div>
        </section>
      ) : (
        /* === SEPARATED OFFLINE OR ONLINE TITLES VIEW === */
        <section className="space-y-3">
          {/* Symmetrical 2-Option Mode Switcher Bar (Strictly Separated Offline | Online) */}
          <div
            role="tablist"
            aria-label={`${system.shortName} Offline or Online titles`}
            className="grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedMode === 'offline'}
              onClick={() => {
                setSelectedMode('offline');
                setSearchQuery('');
                setExpandedKey(null);
                setOnlineError(null);
              }}
              className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all tabular-nums ${
                selectedMode === 'offline' ? 'tab-3d-active' : 'tab-3d-idle'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              Offline ({offlineTitles.length})
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={selectedMode === 'online'}
              onClick={() => {
                setSelectedMode('online');
                setSearchQuery('');
                setExpandedKey(null);
                setOnlineError(null);
              }}
              className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all tabular-nums ${
                selectedMode === 'online' ? 'tab-3d-active' : 'tab-3d-idle'
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              Online ({onlineLoading ? '...' : onlineTitles.length})
            </button>
          </div>

          <div className="text-center space-y-2">
            <h2 className="text-base font-bold text-white">
              {system.shortName}{' '}
              {selectedMode === 'offline' ? 'Offline Titles' : 'Online Titles'}
            </h2>

            {activeList.length > 6 && (
              <label className="relative block w-full">
                <Search className="w-3.5 h-3.5 text-[#72FFF0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${system.shortName} ${selectedMode} titles...`}
                  className="w-full min-h-[40px] pl-8 pr-3 py-1.5 text-xs text-center text-white retro-panel-deep rounded-xl focus:outline-none"
                />
              </label>
            )}
          </div>

          {onlineError && selectedMode === 'online' && (
            <div className="p-3 rounded-xl bg-amber-950/80 border-2 border-[#FACC15] text-xs text-center text-amber-100">
              {onlineError}
            </div>
          )}

          {/* Titles Grid — 2-Column Mobile, 3-4 Column Desktop Translucent ROM Cards */}
          {selectedMode === 'online' && onlineLoading && visibleTitles.length === 0 ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-[196px] rounded-xl retro-card-glass animate-pulse"
                />
              ))}
            </div>
          ) : visibleTitles.length === 0 ? (
            <div className="retro-panel rounded-xl p-5 text-center space-y-3">
              <p className="text-xs text-slate-200 leading-relaxed">
                {searchQuery
                  ? `No ${system.shortName} ${selectedMode} titles match "${searchQuery}".`
                  : selectedMode === 'offline'
                    ? `No ${system.shortName} titles saved offline yet.`
                    : `All available ${system.shortName} titles are already saved in Offline mode.`}
              </p>
              <button
                type="button"
                onClick={() =>
                  setSelectedMode(
                    selectedMode === 'offline' ? 'online' : 'offline',
                  )
                }
                className="min-h-[40px] rc-cta-cyan inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-full"
              >
                {selectedMode === 'offline' ? (
                  <>
                    <Globe className="w-3.5 h-3.5" />
                    Switch to Online
                  </>
                ) : (
                  <>
                    <HardDrive className="w-3.5 h-3.5" />
                    Switch to Offline ({offlineTitles.length})
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {visibleTitles.map((entry) => {
                const isExpanded = expandedKey === entry.key;
                const isBusy = busyKey === entry.key;
                const hasOriginalArt =
                  Boolean(entry.originalArtUrl) && !failedImages.has(entry.key);

                if (isExpanded) {
                  return (
                    <article
                      key={entry.key}
                      className="expand-card col-span-full retro-card-glass rc-card-accent-cyan rounded-2xl overflow-hidden text-center flex flex-col"
                    >
                      {/* Original Artwork Showcase */}
                      <div className="relative h-[172px] w-full artwork-stage-3d flex items-center justify-center p-3 overflow-hidden">
                        {hasOriginalArt ? (
                          <img
                            src={entry.originalArtUrl!}
                            alt={entry.title}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) =>
                                new Set(prev).add(entry.key),
                              )
                            }
                            className="max-h-full max-w-full object-contain artwork-sharp"
                          />
                        ) : (
                          <div className="px-4 text-center space-y-1">
                            <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
                              {system.shortName} · {entry.extensionLabel}
                            </div>
                            <div className="text-base font-bold text-white">
                              {entry.title}
                            </div>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedKey(null)}
                          className="absolute top-2.5 right-2.5 min-h-[32px] retro-btn-cobalt px-2.5 py-1 text-[11px] font-bold text-amber-200 rounded-md"
                        >
                          Close
                        </button>

                        {entry.installedGame && (
                          <button
                            type="button"
                            onClick={() =>
                              void onToggleFavorite(entry.installedGame!)
                            }
                            aria-label={
                              entry.installedGame.favorite
                                ? `Remove ${entry.title} from favorites`
                                : `Favorite ${entry.title}`
                            }
                            className="absolute top-2.5 left-2.5 min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md bg-[#090D22]/90 border-2 border-[#FACC15] text-amber-300"
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${
                                entry.installedGame.favorite
                                  ? 'fill-current'
                                  : ''
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      {/* Symmetrical Centered Expanded Details & Actions */}
                      <div className="p-3.5 bg-[#0B071E]/88 border-t border-fuchsia-400/25 space-y-2.5">
                        <div className="space-y-1">
                          <h3 className="text-base font-bold text-white leading-snug">
                            {entry.title}
                          </h3>
                          <div className="text-[11px] font-mono tabular-nums flex items-center justify-center gap-1.5">
                            <span className="text-amber-300">
                              {system.shortName}
                              {entry.sizeBytes !== null
                                ? ` · ${formatBytes(entry.sizeBytes)}`
                                : ''}
                            </span>
                            <span aria-hidden="true" className="text-slate-500">
                              ·
                            </span>
                            {entry.isOffline ? (
                              <span className="text-emerald-300 font-bold">
                                Offline
                              </span>
                            ) : (
                              <span className="text-sky-300 font-bold">
                                Online
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed line-clamp-2">
                            {entry.notes}
                          </p>
                        </div>

                        <div
                          className={`grid gap-2 pt-1 ${
                            entry.installedGame ? 'grid-cols-2' : 'grid-cols-1'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handlePlayTitle(entry)}
                            className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg disabled:opacity-60 ${
                              entry.isOffline
                                ? 'rc-cta-cyan'
                                : 'retro-btn-cobalt text-sky-200'
                            }`}
                          >
                            {entry.isOffline ? (
                              <Play className="w-3.5 h-3.5 fill-current" />
                            ) : (
                              <Globe className="w-3.5 h-3.5 text-sky-300" />
                            )}
                            {isBusy
                              ? 'Connecting...'
                              : entry.isOffline
                                ? 'Play'
                                : 'Play Online'}
                          </button>

                          {entry.installedGame && (
                            <button
                              type="button"
                              onClick={() =>
                                onInspectGame(entry.installedGame!.id)
                              }
                              className="min-h-[42px] retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white rounded-lg"
                            >
                              <Info className="w-3.5 h-3.5 text-amber-300" />
                              Details
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                }

                // Condensed Side-by-Side 2-Up ROM Card (Translucent 80% Surface + Golden Yellow Outline)
                return (
                  <article
                    key={entry.key}
                    className="expand-card group retro-card-glass rounded-xl overflow-hidden flex flex-col text-center"
                  >
                    {/* Original Title Artwork Frame */}
                    <button
                      type="button"
                      onClick={() => setExpandedKey(entry.key)}
                      aria-label={`Inspect ${entry.title}`}
                      className="relative h-[116px] w-full artwork-stage-3d flex items-center justify-center p-2.5 overflow-hidden cursor-pointer"
                    >
                      {hasOriginalArt ? (
                        <img
                          src={entry.originalArtUrl!}
                          alt={entry.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) =>
                              new Set(prev).add(entry.key),
                            )
                          }
                          className="max-h-full max-w-full object-contain artwork-sharp group-hover:scale-[1.05] transition-transform duration-200"
                        />
                      ) : (
                        <div className="px-2 text-center space-y-1">
                          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#72FFF0]">
                            {system.shortName} · {entry.extensionLabel}
                          </div>
                          <div className="text-xs font-bold text-white line-clamp-2 leading-snug">
                            {entry.title}
                          </div>
                        </div>
                      )}

                      {entry.installedGame?.favorite && (
                        <Star className="w-3.5 h-3.5 fill-[#72FFF0] text-[#72FFF0] absolute top-2 right-2" />
                      )}
                    </button>

                    {/* Symmetrical Centered Card Body */}
                    <div className="flex-1 p-2.5 bg-[#0B071E]/85 border-t border-fuchsia-400/25 flex flex-col items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedKey(entry.key)}
                        className="w-full text-center space-y-0.5 cursor-pointer"
                      >
                        <div className="text-xs font-bold text-white group-hover:text-[#8cfff5] leading-snug line-clamp-2 min-h-[32px] flex items-center justify-center">
                          {entry.title}
                        </div>
                        <div className="text-[10px] font-mono font-bold tabular-nums flex items-center justify-center gap-1">
                          {entry.isOffline ? (
                            <>
                              <CheckCircle2 className="w-3 h-3 text-emerald-300 shrink-0" />
                              <span className="text-emerald-300">Offline</span>
                            </>
                          ) : (
                            <>
                              <Globe className="w-3 h-3 text-sky-300 shrink-0" />
                              <span className="text-sky-300">Online</span>
                            </>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePlayTitle(entry)}
                        className={`min-h-[38px] w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg disabled:opacity-60 ${
                          entry.isOffline
                            ? 'rc-cta-cyan'
                            : 'retro-btn-cobalt text-sky-200'
                        }`}
                      >
                        {entry.isOffline ? (
                          <Play className="w-3 h-3 fill-current shrink-0" />
                        ) : (
                          <Globe className="w-3 h-3 text-sky-300 shrink-0" />
                        )}
                        <span>
                          {isBusy
                            ? 'Connecting...'
                            : entry.isOffline
                              ? 'Play'
                              : 'Play Online'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
