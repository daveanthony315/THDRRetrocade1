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
  Info,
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
import { normalizeGameTitleKey } from '../data/gameRepository';
import {
  buildOnlineGameEntry,
  EmuDeckHomebrewItem,
  fetchEmuDeckCatalog,
  getEmuDeckFileUrl,
  streamEmuDeckItem,
} from '../data/emudeckHomebrew';
import {
  DEFAULT_GITHUB_REPO,
  getGitHubRawFileUrl,
  GitHubRepoConfig,
  GitHubRomCatalogItem,
  streamGitHubRepoRom,
} from '../data/githubRepo';
import { getCoreForSystem, isCoreRunnable } from '../emulation/emulatorCore';
import { resolveApiUrl } from '../platform/androidBridge';

interface SystemCatalogViewProps {
  selectedSystemId: SystemId;
  onSelectSystem: (systemId: SystemId) => void;
  onBackToSystems: () => void;
  games: GameEntry[];
  biosList: BiosEntry[];
  githubConfig?: GitHubRepoConfig;
  githubToken?: string;
  githubItems?: GitHubRomCatalogItem[];
  onLaunchGame: (game: GameEntry) => void;
  onLaunchOnlineGame: (game: GameEntry, romBytes: ArrayBuffer) => void;
  onInspectGame: (gameId: string) => void;
  onToggleFavorite: (game: GameEntry) => Promise<void>;
  onImportForSystem: () => void;
  onImportBios: (file: File) => Promise<void>;
  onDeleteBios: (id: string) => Promise<void>;
  onLaunchDiagnosticCore: () => void;
}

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
  githubItem: GitHubRomCatalogItem | null;
  pdromsItem: PdromsFeedItem | null;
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
  githubConfig = DEFAULT_GITHUB_REPO,
  githubToken,
  githubItems = [],
  onLaunchGame,
  onLaunchOnlineGame,
  onInspectGame,
  onToggleFavorite,
  onImportForSystem,
  onImportBios,
  onDeleteBios,
  onLaunchDiagnosticCore,
}: SystemCatalogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [emuItems, setEmuItems] = useState<EmuDeckHomebrewItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [pdromsItems, setPdromsItems] = useState<PdromsFeedItem[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [biosBusy, setBiosBusy] = useState(false);
  const [emulatorDetailsOpen, setEmulatorDetailsOpen] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const biosInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    void fetchEmuDeckCatalog(false)
      .then((res) => {
        if (active) setEmuItems(res.items);
      })
      .catch(() => {
        if (active) setOnlineError('Unable to reach the online ROM catalog right now.');
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeSystems = useMemo(() => {
    const withTitles = SYSTEM_CATALOG.filter((sys) => {
      if (!isCoreRunnable(sys.id)) return false;
      const hasOwned = games.some((g) => g.systemId === sys.id);
      const hasVault = emuItems.some((item) => item.systemId === sys.id);
      const hasGithub = githubItems.some((item) => item.systemId === sys.id);
      return hasOwned || hasVault || hasGithub;
    });
    return withTitles.length > 0
      ? withTitles
      : SYSTEM_CATALOG.filter((sys) => isCoreRunnable(sys.id));
  }, [games, emuItems, githubItems]);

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

  useEffect(() => {
    setSearchQuery('');
    setExpandedKey(null);
    setEmulatorDetailsOpen(false);
    setOnlineError(null);
  }, [system.id]);

  // Fetch live online PDRoms feed for this system
  useEffect(() => {
    const feedKey = PDROMS_SYSTEM_FEED_KEYS[system.id];
    if (!feedKey) {
      setPdromsItems([]);
      setOnlineLoading(false);
      return;
    }

    let active = true;
    setOnlineLoading(true);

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
        if (active) setPdromsItems([]);
      })
      .finally(() => {
        if (active) setOnlineLoading(false);
      });

    return () => {
      active = false;
    };
  }, [system.id]);

  const systemGames = useMemo(
    () => games.filter((g) => g.systemId === system.id),
    [games, system.id],
  );

  const systemBios = useMemo(
    () => biosList.filter((b) => b.systemId === system.id),
    [biosList, system.id],
  );
  const hasVerifiedBios = systemBios.some((b) => b.status === 'verified');

  // Unified deduplicated list of online catalog titles + GitHub repo ROMs + user-imported local files
  const allTitles = useMemo<SystemTitleItem[]>(() => {
    const vaultItems = emuItems.filter((item) => item.systemId === system.id);
    const repoItems = githubItems.filter((item) => item.systemId === system.id);
    const list: SystemTitleItem[] = [];
    const seenNorm = new Set<string>();
    const hasPrivateToken = Boolean(githubToken?.trim());

    // 1. User-imported local files first (if any)
    for (const game of systemGames) {
      const normKey = normalizeGameTitleKey(game.title || game.fileName);
      if (normKey && seenNorm.has(normKey)) continue;
      if (normKey) seenNorm.add(normKey);

      const matchedVault =
        vaultItems.find(
          (v) => normalizeGameTitleKey(v.title || v.fileName) === normKey,
        ) ?? null;

      const matchedGithub =
        repoItems.find(
          (r) => normalizeGameTitleKey(r.title || r.fileName) === normKey,
        ) ?? null;

      const originalArtUrl =
        game.customCoverDataUrl ||
        (matchedVault?.artworkPath
          ? getEmuDeckFileUrl(matchedVault.artworkPath)
          : !hasPrivateToken && matchedGithub?.artworkPath
            ? getGitHubRawFileUrl(githubConfig, matchedGithub.artworkPath)
            : null);

      list.push({
        key: `local_${game.id}`,
        title: game.title,
        extensionLabel: game.extension.replace('.', '').toUpperCase(),
        sizeBytes: game.sizeBytes,
        originalArtUrl,
        installedGame: game,
        vaultItem: matchedVault,
        githubItem: matchedGithub,
        pdromsItem: null,
        notes: game.notes || game.headerInfo.details,
      });
    }

    // 2. Online EmuDeck + MAMEdev catalog titles
    for (const item of vaultItems) {
      const normKey = normalizeGameTitleKey(item.title || item.fileName);
      if (normKey && seenNorm.has(normKey)) continue;
      if (normKey) seenNorm.add(normKey);

      const extMatch = item.fileName.match(/\.([a-z0-9]+)$/i);
      list.push({
        key: `online_vault_${item.id}`,
        title: item.title,
        extensionLabel: (extMatch?.[1] ?? 'ROM').toUpperCase(),
        sizeBytes: item.sizeBytes,
        originalArtUrl: item.artworkPath
          ? getEmuDeckFileUrl(item.artworkPath)
          : null,
        installedGame: null,
        vaultItem: item,
        githubItem: null,
        pdromsItem: null,
        notes: item.license
          ? `${item.license} · ${item.sourceAttribution ?? item.folderLabel}`
          : item.folderLabel,
      });
    }

    // 3. Connected GitHub Repository ROMs
    for (const ghItem of repoItems) {
      const normKey = normalizeGameTitleKey(ghItem.title || ghItem.fileName);
      if (normKey && seenNorm.has(normKey)) continue;
      if (normKey) seenNorm.add(normKey);

      const extMatch = ghItem.fileName.match(/\.([a-z0-9]+)$/i);
      list.push({
        key: `online_gh_${ghItem.id}`,
        title: ghItem.title,
        extensionLabel: (extMatch?.[1] ?? 'ROM').toUpperCase(),
        sizeBytes: ghItem.sizeBytes,
        originalArtUrl:
          !hasPrivateToken && ghItem.artworkPath
            ? getGitHubRawFileUrl(githubConfig, ghItem.artworkPath)
            : null,
        installedGame: null,
        vaultItem: null,
        githubItem: ghItem,
        pdromsItem: null,
        notes: `GitHub · ${githubConfig.owner}/${githubConfig.repo} (${ghItem.path})`,
      });
    }

    // 4. Live PDRoms online archive items
    for (const pItem of pdromsItems) {
      const cleanTitle = cleanOnlineFeedTitle(pItem.title);
      const normKey = normalizeGameTitleKey(cleanTitle);
      if (!normKey || seenNorm.has(normKey)) continue;
      seenNorm.add(normKey);

      list.push({
        key: `online_pdroms_${pItem.link}`,
        title: cleanTitle,
        extensionLabel: 'ONLINE',
        sizeBytes: null,
        originalArtUrl: null,
        installedGame: null,
        vaultItem: null,
        githubItem: null,
        pdromsItem: pItem,
        notes: pItem.description || `PDRoms Public-Domain Archive (${system.shortName})`,
      });
    }

    list.sort((a, b) => a.title.localeCompare(b.title));
    return list;
  }, [
    emuItems,
    githubConfig,
    githubItems,
    githubToken,
    pdromsItems,
    system.id,
    system.shortName,
    systemGames,
  ]);

  const visibleTitles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allTitles;
    return allTitles.filter((t) => t.title.toLowerCase().includes(q));
  }, [allTitles, searchQuery]);

  const stepSystem = (delta: number) => {
    if (activeSystems.length === 0) return;
    const nextIdx =
      (selectedIndex + delta + activeSystems.length) % activeSystems.length;
    onSelectSystem(activeSystems[nextIdx].id);
  };

  // Stream online ROM directly into memory and launch the emulator immediately (zero offline ROM bloat)
  const handlePlayTitle = async (entry: SystemTitleItem) => {
    if (entry.installedGame) {
      onLaunchGame(entry.installedGame);
      return;
    }

    setBusyKey(entry.key);
    setOnlineError(null);

    try {
      if (entry.vaultItem) {
        const { game, romBytes } = await streamEmuDeckItem(entry.vaultItem);
        onLaunchOnlineGame(game, romBytes);
        return;
      }

      if (entry.githubItem) {
        const { game, romBytes } = await streamGitHubRepoRom(
          githubConfig,
          entry.githubItem,
          githubToken,
        );
        onLaunchOnlineGame(game, romBytes);
        return;
      }

      if (entry.pdromsItem) {
        const res = await fetch(
          resolveApiUrl(
            `/api/pdroms/download?itemUrl=${encodeURIComponent(entry.pdromsItem.link)}`,
          ),
        );
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errJson.error || `Unable to stream online ROM (${res.status}).`,
          );
        }
        const fileName =
          res.headers.get('x-pdroms-filename') ||
          `${entry.title.replace(/\s+/g, '_')}.zip`;
        const romBytes = await res.arrayBuffer();
        const onlineGame = buildOnlineGameEntry({
          id: `online_pdroms_${entry.pdromsItem.link.replace(/[^a-zA-Z0-9_-]+/g, '_')}`,
          title: entry.title,
          fileName,
          systemId: system.id,
          sizeBytes: romBytes.byteLength,
          notes: entry.notes,
        });
        onLaunchOnlineGame(onlineGame, romBytes);
      }
    } catch (err) {
      setOnlineError(
        err instanceof Error
          ? err.message
          : 'Could not stream online title right now.',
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
      {/* Symmetrical Top System Navigation Row */}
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

      {/* Centered System & Connected Emulator Card */}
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
              <span>{connectedCore.displayName} · Online Play</span>
            </div>
          </div>
        </div>

        {/* 2-Column Utility Buttons */}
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

      {/* === ONLINE TITLES GRID === */}
      <section className="space-y-3">
        <div className="text-center space-y-2">
          <h2 className="text-base font-bold text-white">
            {system.shortName} Online Titles ({allTitles.length})
          </h2>

          {allTitles.length > 6 && (
            <label className="relative block w-full">
              <Search className="w-3.5 h-3.5 text-[#72FFF0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${system.shortName} titles...`}
                className="w-full min-h-[40px] pl-8 pr-3 py-1.5 text-xs text-center text-white retro-panel-deep rounded-xl focus:outline-none"
              />
            </label>
          )}
        </div>

        {onlineError && (
          <div className="p-3 rounded-xl bg-amber-950/80 border-2 border-[#FACC15] text-xs text-center text-amber-100">
            {onlineError}
          </div>
        )}

        {(catalogLoading || onlineLoading) && visibleTitles.length === 0 ? (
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
                ? `No ${system.shortName} titles match "${searchQuery}".`
                : `No online titles found for ${system.shortName} yet. You can import your own ROM files using the Import button above.`}
            </p>
            <button
              type="button"
              onClick={onImportForSystem}
              className="min-h-[40px] rc-cta-cyan inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-full"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Import ROMs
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
                          <span className="text-[#72FFF0] font-bold">
                            {entry.installedGame ? 'Imported' : 'Online Stream'}
                          </span>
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
                          className="rc-cta-cyan min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg disabled:opacity-60"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {isBusy
                            ? 'Streaming...'
                            : entry.installedGame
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

              return (
                <article
                  key={entry.key}
                  className="expand-card group retro-card-glass rounded-xl overflow-hidden flex flex-col text-center"
                >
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
                        <Globe className="w-3 h-3 text-[#72FFF0] shrink-0" />
                        <span className="text-[#72FFF0]">
                          {entry.installedGame ? 'Imported' : 'Online'}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePlayTitle(entry)}
                      className="rc-cta-cyan min-h-[38px] w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg disabled:opacity-60"
                    >
                      <Play className="w-3 h-3 fill-current shrink-0" />
                      <span>
                        {isBusy
                          ? 'Streaming...'
                          : entry.installedGame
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
    </div>
  );
}
