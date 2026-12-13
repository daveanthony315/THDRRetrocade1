import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import { formatBytes, GameEntry, SYSTEM_CATALOG, SystemId } from '../domain/game';
import { ImportOptions, normalizeGameTitleKey } from '../data/gameRepository';
import { GitHubRepoConfig } from '../data/githubRepo';
import {
  downloadEmuDeckItemForImport,
  EmuDeckCatalogResponse,
  EmuDeckHomebrewItem,
  fetchEmuDeckCatalog,
  getEmuDeckFileUrl,
} from '../data/emudeckHomebrew';
import { getCoreForSystem, isCoreRunnable } from '../emulation/emulatorCore';
import { precacheCoreOffline } from '../emulation/libretroWasmRunner';
import { resolveApiUrl } from '../platform/androidBridge';
import { GitHubRepoView } from './GitHubRepoView';

export type DownloadsSubTab = 'emudeck' | 'pdroms' | 'direct_url' | 'github';
type PdromsFeedKey = 'SNES' | 'NES' | 'GENESIS' | 'GB' | 'GBA' | 'PLAYSTATION';

interface PdromsFeedItem {
  title: string;
  link: string;
  description: string;
  pubDate: string;
}

interface PdromsFeedResponse {
  feedKey: PdromsFeedKey;
  systemId: SystemId;
  label: string;
  feedUrl: string;
  items: PdromsFeedItem[];
}

interface DownloadsHubViewProps {
  initialSubTab?: DownloadsSubTab;
  games: GameEntry[];
  githubConfig: GitHubRepoConfig;
  onChangeGithubConfig: (next: GitHubRepoConfig) => void;
  onImportRemoteFile: (file: File, options?: ImportOptions) => Promise<GameEntry | null>;
  onLaunchGame: (game: GameEntry) => void;
  onExportManifest: () => void;
  onLockAllOfflineVault?: () => Promise<void>;
  vaultLockProgress?: { done: number; total: number; label: string } | null;
  onOpenSettings?: () => void;
}

const PDROMS_TABS: Array<{
  key: PdromsFeedKey;
  label: string;
  systemId: SystemId;
}> = [
  { key: 'SNES', label: 'SNES', systemId: SystemId.SNES },
  { key: 'NES', label: 'NES', systemId: SystemId.NES },
  { key: 'GENESIS', label: 'Genesis', systemId: SystemId.GENESIS },
  { key: 'GB', label: 'Game Boy', systemId: SystemId.GB },
  { key: 'GBA', label: 'GBA', systemId: SystemId.GBA },
  { key: 'PLAYSTATION', label: 'PlayStation', systemId: SystemId.PLAYSTATION },
];

const EMUDECK_FOLDER_ORDER: Array<{ key: string; label: string; stripe: string }> = [
  { key: 'snes', label: 'SNES', stripe: '#FACC15' },
  { key: 'nes', label: 'NES', stripe: '#FACC15' },
  { key: 'genesis', label: 'Genesis', stripe: '#FACC15' },
  { key: 'gba', label: 'GBA', stripe: '#FACC15' },
  { key: 'gbc', label: 'GBC', stripe: '#FACC15' },
  { key: 'gb', label: 'Game Boy', stripe: '#FACC15' },
  { key: 'gamegear', label: 'Game Gear', stripe: '#FACC15' },
  { key: 'mame', label: 'MAME Arcade', stripe: '#FACC15' },
];

function cleanPdromsTitle(raw: string): string {
  return raw
    .replace(
      /\s*\((Super Nintendo Entertainment System|Nintendo Entertainment System|Sega Genesis \/ Mega Drive|Gameboy|Gameboy Advance|Playstation|Miscellaneous)\)\s*$/i,
      '',
    )
    .trim();
}

function formatPubDate(raw: string): string {
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return raw;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(ts));
}

interface EmuDeckSwimlaneProps {
  title: string;
  items: EmuDeckHomebrewItem[];
  expandedId: string | null;
  busyId: string | null;
  findInstalledGame: (item: EmuDeckHomebrewItem) => GameEntry | null;
  onSelectExpand: (id: string) => void;
  onPlayItem: (item: EmuDeckHomebrewItem) => void;
}

function EmuDeckSwimlane({
  title,
  items,
  expandedId,
  busyId,
  findInstalledGame,
  onSelectExpand,
  onPlayItem,
}: EmuDeckSwimlaneProps) {
  const [sectionOpen, setSectionOpen] = useState(true);
  const [showAll, setShowAll] = useState(false);

  if (items.length === 0) return null;

  const hasMore = items.length > 4;
  const visibleItems = showAll ? items : items.slice(0, 4);

  return (
    <section className="space-y-2.5 bg-transparent">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setSectionOpen((v) => !v)}
          aria-expanded={sectionOpen}
          className="group inline-flex items-center gap-2 text-left min-h-[38px]"
        >
          <span className="retro-btn-cobalt w-7 h-7 rounded-md inline-flex items-center justify-center text-amber-300 shrink-0">
            {sectionOpen ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </span>
          <h2 className="text-sm font-bold text-white group-hover:text-amber-200 transition-colors drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
            {title}
          </h2>
          <span className="text-[11px] font-mono text-amber-300 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            ({items.length})
          </span>
        </button>

        {sectionOpen && hasMore && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="min-h-[34px] retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-amber-200 rounded-md whitespace-nowrap shrink-0 tabular-nums"
          >
            {showAll ? (
              <>
                Less
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                All ({items.length})
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        )}
      </div>

      {sectionOpen && (
        <div className="grid grid-cols-2 gap-3 bg-transparent">
          {visibleItems.map((item, idx) => {
            const isExpanded = expandedId === item.id;
            const isBusy = busyId === item.id;
            const installedGame = findInstalledGame(item);
            const isOffline = Boolean(installedGame);
            const artSrc = item.artworkPath
              ? getEmuDeckFileUrl(item.artworkPath)
              : null;
            const nextItem = visibleItems[(idx + 1) % visibleItems.length];

            if (isExpanded) {
              return (
                <article
                  key={item.id}
                  className="expand-card col-span-2 retro-card-glass rounded-xl overflow-hidden text-center flex flex-col"
                >
                  <div className="relative h-[160px] w-full bg-[#070B1E]/75 flex items-center justify-center p-3 overflow-hidden">
                    {artSrc ? (
                      <img
                        src={artSrc}
                        alt={`${item.title} cover artwork`}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <div className="px-4 text-center space-y-1">
                        <div className="text-[11px] font-mono uppercase text-amber-300">
                          {item.folderLabel}
                        </div>
                        <div className="text-sm font-bold text-white">
                          {item.title}
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectExpand(item.id)}
                      className="absolute top-2.5 right-2.5 min-h-[32px] retro-btn-cobalt px-2.5 py-1 text-[11px] font-bold text-amber-200 rounded-md"
                    >
                      Close
                    </button>
                  </div>

                  <div className="p-3 bg-[#0A102B]/80 border-t-2 border-[#FACC15]/45 space-y-2.5">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-bold text-white leading-snug">
                        {item.title}
                      </h3>
                      <div className="text-[11px] font-mono tabular-nums flex items-center justify-center gap-1.5">
                        <span className="text-amber-300">
                          {item.folderLabel} · {formatBytes(item.sizeBytes)}
                        </span>
                        <span aria-hidden="true" className="text-slate-500">
                          ·
                        </span>
                        {isOffline ? (
                          <span className="text-emerald-300 font-bold">
                            Offline
                          </span>
                        ) : (
                          <span className="text-sky-300 font-bold">Online</span>
                        )}
                      </div>
                    </div>

                    <div
                      className={`grid gap-2 ${
                        visibleItems.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onPlayItem(item)}
                        className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md disabled:opacity-60 ${
                          isOffline
                            ? 'retro-btn-gold'
                            : 'retro-btn-cobalt text-sky-200'
                        }`}
                      >
                        {isOffline ? (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Globe className="w-3.5 h-3.5 text-sky-300" />
                        )}
                        {isBusy
                          ? 'Connecting...'
                          : isOffline
                            ? 'Play'
                            : 'Play Online'}
                      </button>

                      {visibleItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onSelectExpand(nextItem.id)}
                          className="min-h-[38px] retro-btn-cobalt inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-bold text-amber-200 rounded-md"
                        >
                          Next
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            }

            return (
              <article
                key={item.id}
                className="expand-card group retro-card-glass rounded-xl overflow-hidden text-center flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => onSelectExpand(item.id)}
                  aria-label={`Expand ${item.title} (${item.folderLabel})`}
                  className="relative h-[112px] w-full bg-[#070B1E]/75 overflow-hidden flex items-center justify-center p-2 cursor-pointer"
                >
                  {artSrc ? (
                    <img
                      src={artSrc}
                      alt={`${item.title} box art`}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain group-hover:scale-[1.04] transition-transform duration-200"
                    />
                  ) : (
                    <div className="px-2 text-center space-y-1">
                      <div className="text-[10px] font-mono text-amber-300 uppercase">
                        {item.folderLabel}
                      </div>
                      <div className="text-xs font-bold text-white line-clamp-2">
                        {item.title}
                      </div>
                    </div>
                  )}
                </button>

                <div className="flex-1 p-2.5 bg-[#0A102B]/80 border-t-2 border-[#FACC15]/45 flex flex-col items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectExpand(item.id)}
                    className="w-full text-center cursor-pointer space-y-0.5"
                  >
                    <div className="text-xs font-bold text-white group-hover:text-amber-200 leading-snug line-clamp-2 min-h-[32px] flex items-center justify-center">
                      {item.title}
                    </div>
                    <div className="text-[10px] font-mono font-bold tabular-nums flex items-center justify-center gap-1">
                      {isOffline ? (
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
                    onClick={() => onPlayItem(item)}
                    className={`min-h-[36px] w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-bold rounded-md disabled:opacity-60 ${
                      isOffline
                        ? 'retro-btn-gold'
                        : 'retro-btn-cobalt text-sky-200'
                    }`}
                  >
                    {isOffline ? (
                      <Play className="w-3 h-3 fill-current" />
                    ) : (
                      <Globe className="w-3 h-3 text-sky-300" />
                    )}
                    {isBusy
                      ? 'Connecting...'
                      : isOffline
                        ? 'Play'
                        : 'Play Online'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function DownloadsHubView({
  initialSubTab = 'emudeck',
  games,
  githubConfig,
  onChangeGithubConfig,
  onImportRemoteFile,
  onLaunchGame,
  onExportManifest,
  onLockAllOfflineVault,
  vaultLockProgress,
  onOpenSettings,
}: DownloadsHubViewProps) {
  const [subTab, setSubTab] = useState<DownloadsSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // EmuDeck Homebrew Pack state
  const [emuCatalog, setEmuCatalog] = useState<EmuDeckCatalogResponse | null>(null);
  const [emuLoading, setEmuLoading] = useState(true);
  const [emuError, setEmuError] = useState<string | null>(null);
  const [emuFolder, setEmuFolder] = useState<string>('ALL');
  const [emuSearch, setEmuSearch] = useState('');
  const [expandedEmuId, setExpandedEmuId] = useState<string | null>(null);
  const [busyEmuId, setBusyEmuId] = useState<string | null>(null);

  // PDRoms Live RSS Browser state
  const [feedKey, setFeedKey] = useState<PdromsFeedKey>('SNES');
  const [feedData, setFeedData] = useState<PdromsFeedResponse | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feedSearch, setFeedSearch] = useState('');
  const [busyItemLink, setBusyItemLink] = useState<string | null>(null);
  const [importedLinks, setImportedLinks] = useState<Set<string>>(new Set());

  // Direct-URL ROM Importer state
  const [directUrl, setDirectUrl] = useState('');
  const [directSystem, setDirectSystem] = useState<SystemId | 'AUTO'>('AUTO');
  const [directTitle, setDirectTitle] = useState('');
  const [directBusy, setDirectBusy] = useState(false);
  const [directError, setDirectError] = useState<string | null>(null);

  const loadEmuCatalog = useCallback(async (forceRefresh = false) => {
    setEmuLoading(true);
    setEmuError(null);
    try {
      const data = await fetchEmuDeckCatalog(forceRefresh);
      setEmuCatalog(data);
    } catch (err) {
      setEmuError(
        err instanceof Error
          ? err.message
          : 'Unable to load EmuDeck Homebrew pack.',
      );
    } finally {
      setEmuLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'emudeck') {
      void loadEmuCatalog(false);
    }
  }, [subTab, loadEmuCatalog]);

  const loadPdromsFeed = useCallback(async (key: PdromsFeedKey) => {
    setFeedLoading(true);
    setFeedError(null);
    try {
      const res = await fetch(
        resolveApiUrl(`/api/pdroms/feed?system=${encodeURIComponent(key)}`),
      );
      const json = (await res.json()) as PdromsFeedResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Feed request failed (${res.status}).`);
      }
      setFeedData(json);
    } catch (err) {
      setFeedError(
        err instanceof Error ? err.message : 'Unable to load PDRoms RSS feed.',
      );
      setFeedData(null);
    } finally {
      setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'pdroms') {
      void loadPdromsFeed(feedKey);
    }
  }, [subTab, feedKey, loadPdromsFeed]);

  const filteredEmuItems = useMemo(() => {
    if (!emuCatalog) return [];
    const q = emuSearch.trim().toLowerCase();
    const seen = new Set<string>();
    return emuCatalog.items.filter((item) => {
      if (!isCoreRunnable(item.systemId)) return false;
      if (emuFolder !== 'ALL' && item.folder !== emuFolder) return false;
      const key = `${item.systemId}::${normalizeGameTitleKey(item.title || item.fileName)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.folderLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [emuCatalog, emuFolder, emuSearch]);

  const findInstalledGame = useCallback(
    (item: EmuDeckHomebrewItem): GameEntry | null => {
      const targetNorm = normalizeGameTitleKey(item.title || item.fileName);
      const targetFile = item.fileName.trim().toLowerCase();
      return (
        games.find(
          (g) =>
            g.systemId === item.systemId &&
            (g.fileName.trim().toLowerCase() === targetFile ||
              (targetNorm !== '' &&
                normalizeGameTitleKey(g.title || g.fileName) === targetNorm)),
        ) ?? null
      );
    },
    [games],
  );

  const handlePlayEmuItem = async (item: EmuDeckHomebrewItem) => {
    const existing = findInstalledGame(item);
    if (existing) {
      onLaunchGame(existing);
      return;
    }
    setBusyEmuId(item.id);
    setEmuError(null);
    try {
      const coreSlug = getCoreForSystem(item.systemId).libretroCoreSlug;
      const [{ file, options }] = await Promise.all([
        downloadEmuDeckItemForImport(item),
        coreSlug ? precacheCoreOffline(coreSlug).catch(() => undefined) : Promise.resolve(),
      ]);
      const entry = await onImportRemoteFile(file, options);
      if (entry && isCoreRunnable(item.systemId)) {
        onLaunchGame(entry);
      }
    } catch (err) {
      setEmuError(
        err instanceof Error
          ? err.message
          : 'Failed to connect and launch game.',
      );
    } finally {
      setBusyEmuId(null);
    }
  };

  const filteredPdromsItems = useMemo(() => {
    if (!feedData) return [];
    const q = feedSearch.trim().toLowerCase();
    if (!q) return feedData.items;
    return feedData.items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q),
    );
  }, [feedData, feedSearch]);

  const handlePlayPdromsItem = async (item: PdromsFeedItem) => {
    if (!feedData) return;
    const cleanTitle = cleanPdromsTitle(item.title);
    const activeTabMeta = PDROMS_TABS.find((t) => t.key === feedKey);
    const targetSystemId = activeTabMeta?.systemId ?? SystemId.SNES;
    const existing = games.find(
      (g) =>
        g.systemId === targetSystemId &&
        g.title.trim().toLowerCase() === cleanTitle.toLowerCase(),
    );
    if (existing) {
      onLaunchGame(existing);
      return;
    }

    setBusyItemLink(item.link);
    setFeedError(null);
    try {
      const res = await fetch(
        resolveApiUrl(`/api/pdroms/download?itemUrl=${encodeURIComponent(item.link)}`),
      );
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errJson.error || `Download failed with status ${res.status}.`,
        );
      }

      const fileName =
        res.headers.get('x-pdroms-filename') ||
        `${cleanTitle.replace(/\s+/g, '_')}.zip`;
      const blob = await res.blob();
      const file = new File([blob], fileName, {
        type: 'application/octet-stream',
      });

      const imported = await onImportRemoteFile(file, {
        systemOverride: targetSystemId,
        customTitle: cleanTitle,
        customNotes: `${item.description}\n\nSource: PDRoms Public-Domain Archive (${item.link})`.trim(),
      });

      setImportedLinks((prev) => new Set(prev).add(item.link));
      if (imported) {
        onLaunchGame(imported);
      }
    } catch (err) {
      setFeedError(
        err instanceof Error
          ? err.message
          : 'Failed to launch online homebrew from PDRoms.',
      );
    } finally {
      setBusyItemLink(null);
    }
  };

  const handleDirectUrlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = directUrl.trim();
    if (!trimmed) {
      setDirectError('Paste a direct HTTPS URL to a homebrew ROM or archive.');
      return;
    }

    setDirectBusy(true);
    setDirectError(null);
    try {
      const res = await fetch(
        resolveApiUrl(`/api/homebrew/fetch-url?url=${encodeURIComponent(trimmed)}`),
      );
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errJson.error || `Connection failed with status ${res.status}.`,
        );
      }

      const fileName = res.headers.get('x-pdroms-filename') || 'homebrew.zip';
      const blob = await res.blob();
      const file = new File([blob], fileName, {
        type: 'application/octet-stream',
      });

      const imported = await onImportRemoteFile(file, {
        systemOverride: directSystem === 'AUTO' ? undefined : directSystem,
        customTitle: directTitle.trim() || undefined,
        customNotes: `Played online from ${trimmed}`,
      });

      setDirectUrl('');
      setDirectTitle('');
      if (imported) {
        onLaunchGame(imported);
      }
    } catch (err) {
      setDirectError(
        err instanceof Error ? err.message : 'Unable to connect to remote file.',
      );
    } finally {
      setDirectBusy(false);
    }
  };

  const showEmuDeckSwimlanes = emuFolder === 'ALL' && emuSearch.trim() === '';

  return (
    <div className="space-y-3.5">
      {/* Symmetrical 2x2 Sub-Navigation Tab Grid */}
      <div
        role="tablist"
        aria-label="Homebrew download sources"
        className="grid grid-cols-2 gap-2"
      >
        {(
          [
            ['emudeck', 'Offline Vault'],
            ['pdroms', 'PDRoms RSS'],
            ['direct_url', 'Direct URL'],
            ['github', 'GitHub Repo'],
          ] as const
        ).map(([key, label]) => {
          const active = subTab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(key)}
              className={`min-h-[40px] px-2.5 py-1.5 text-xs font-bold rounded-lg text-center transition-colors border-2 border-[#FACC15] ${
                active
                  ? 'bg-[#FACC15] text-[#090D22]'
                  : 'bg-[#0A102B]/90 text-slate-100 hover:text-amber-200'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* === SUBTAB 1: EMUDECK HOMEBREW PACK === */}
      {subTab === 'emudeck' && (
        <div className="space-y-3.5">
          <div className="retro-panel rounded-xl px-4 py-3.5 text-center space-y-2.5">
            <div className="space-y-1">
              <h1 className="text-lg font-bold tracking-tight text-white">
                Offline Homebrew Vault
              </h1>
              <p className="text-xs text-slate-200 leading-relaxed">
                Verified public-domain &amp; MAMEdev freeware ROMs with original artwork and SHA-256 verification.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {onLockAllOfflineVault && (
                <button
                  type="button"
                  disabled={emuLoading || Boolean(vaultLockProgress)}
                  onClick={() => void onLockAllOfflineVault()}
                  className="min-h-[38px] w-full retro-btn-gold inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg disabled:opacity-60 transition-colors"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {vaultLockProgress
                      ? `Syncing ${vaultLockProgress.done}/${vaultLockProgress.total}...`
                      : `Sync All ${emuCatalog?.count ?? 107} Offline + 12 Cores`}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={emuLoading}
                onClick={() => void loadEmuCatalog(true)}
                className="min-h-[36px] flex-1 retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${emuLoading ? 'animate-spin' : ''}`}
                />
                Refresh
              </button>

              <a
                href="https://github.com/EmuDeck/emudeck-homebrew"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] flex-1 retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-200 rounded-lg transition-colors whitespace-nowrap"
              >
                Source Repo
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Console Filter Bar + Search */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 p-1 retro-panel-deep rounded-lg">
              <button
                type="button"
                onClick={() => setEmuFolder('ALL')}
                className={`px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  emuFolder === 'ALL'
                    ? 'bg-amber-400 text-[#090D22]'
                    : 'text-slate-200 hover:text-amber-200'
                }`}
              >
                All ({emuCatalog?.count ?? 0})
              </button>
              {EMUDECK_FOLDER_ORDER.map((folder) => {
                const count =
                  emuCatalog?.items.filter((i) => i.folder === folder.key)
                    .length ?? 0;
                if (emuCatalog && count === 0) return null;
                return (
                  <button
                    key={folder.key}
                    type="button"
                    onClick={() => setEmuFolder(folder.key)}
                    className={`px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      emuFolder === folder.key
                        ? 'bg-amber-400 text-[#090D22]'
                        : 'text-slate-200 hover:text-amber-200'
                    }`}
                  >
                    {folder.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="relative w-full xl:w-64">
              <Search className="w-3.5 h-3.5 text-amber-300/80 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={emuSearch}
                onChange={(e) => setEmuSearch(e.target.value)}
                placeholder="Search EmuDeck titles..."
                aria-label="Search EmuDeck homebrew titles"
                className="w-full pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-300/75 retro-panel-deep rounded-lg focus:border-amber-400"
              />
            </div>
          </div>

          {emuError && (
            <div className="p-3 rounded-lg bg-amber-950/75 backdrop-blur-md border border-amber-400/45 text-xs text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>{emuError}</span>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="retro-btn-cobalt px-3 py-1 text-xs font-semibold text-amber-200 rounded whitespace-nowrap shrink-0"
                >
                  Open Online Settings
                </button>
              )}
            </div>
          )}

          {emuLoading ? (
            <div className="space-y-4">
              {[1, 2].map((row) => (
                <div key={row} className="space-y-2">
                  <div className="h-5 w-44 rounded bg-[#0C1438]/60 animate-pulse" />
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {[1, 2, 3, 4].map((n) => (
                      <div
                        key={n}
                        className="h-[210px] w-full rounded-xl retro-panel animate-pulse"
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : filteredEmuItems.length === 0 ? (
            <div className="retro-panel rounded-xl p-8 text-center text-xs text-slate-200">
              No EmuDeck homebrew games matched your search.
            </div>
          ) : showEmuDeckSwimlanes ? (
            /* Netflix-Style Horizontal Swimlanes per Console (Transparent Gaps Over Mural) */
            <div className="space-y-6 bg-transparent">
              {EMUDECK_FOLDER_ORDER.map((folder) => {
                const folderItems = filteredEmuItems.filter(
                  (i) => i.folder === folder.key,
                );
                return (
                  <EmuDeckSwimlane
                    key={folder.key}
                    title={`${folder.label} Titles`}
                    items={folderItems}
                    expandedId={expandedEmuId}
                    busyId={busyEmuId}
                    findInstalledGame={findInstalledGame}
                    onSelectExpand={(id) =>
                      setExpandedEmuId((prev) => (prev === id ? null : id))
                    }
                    onPlayItem={(item) => void handlePlayEmuItem(item)}
                  />
                );
              })}
            </div>
          ) : (
            /* Filtered Console / Search 2-Column Side-by-Side Grid */
            <div className="grid grid-cols-2 gap-3 bg-transparent">
              {filteredEmuItems.map((item) => {
                const isBusy = busyEmuId === item.id;
                const installedGame = findInstalledGame(item);
                const isOffline = Boolean(installedGame);
                const artSrc = item.artworkPath
                  ? getEmuDeckFileUrl(item.artworkPath)
                  : null;

                return (
                  <article
                    key={item.id}
                    className="retro-card-glass rounded-xl overflow-hidden text-center flex flex-col"
                  >
                    <div className="relative h-[112px] bg-[#070B1E]/75 flex items-center justify-center p-2 overflow-hidden">
                      {artSrc ? (
                        <img
                          src={artSrc}
                          alt={`${item.title} cover art`}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <div className="px-2 text-center space-y-1">
                          <div className="text-[10px] font-mono text-amber-300 uppercase">
                            {item.folderLabel}
                          </div>
                          <div className="text-xs font-bold text-white line-clamp-2">
                            {item.title}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="flex-1 p-2.5 bg-[#0A102B]/80 border-t-2 border-[#FACC15]/45 flex flex-col items-center justify-between gap-2">
                      <div className="w-full space-y-0.5">
                        <h3 className="text-xs font-bold text-white leading-snug line-clamp-2 min-h-[32px] flex items-center justify-center">
                          {item.title}
                        </h3>
                        <div className="text-[10px] font-mono font-bold tabular-nums flex items-center justify-center gap-1">
                          {isOffline ? (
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
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePlayEmuItem(item)}
                        className={`min-h-[36px] w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-bold rounded-md disabled:opacity-60 ${
                          isOffline
                            ? 'retro-btn-gold'
                            : 'retro-btn-cobalt text-sky-200'
                        }`}
                      >
                        {isOffline ? (
                          <Play className="w-3 h-3 fill-current" />
                        ) : (
                          <Globe className="w-3 h-3 text-sky-300" />
                        )}
                        {isBusy
                          ? 'Connecting...'
                          : isOffline
                            ? 'Play'
                            : 'Play Online'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* === SUBTAB 2: LIVE PDROMS HOMEBREW RSS BROWSER === */}
      {subTab === 'pdroms' && (
        <div className="space-y-3.5">
          <div className="retro-panel rounded-xl px-4 py-3.5 text-center space-y-2.5">
            <div className="space-y-1">
              <h1 className="text-lg font-bold tracking-tight text-white">
                PDRoms Online Archive
              </h1>
              <p className="text-xs text-slate-200 leading-relaxed">
                Live RSS catalog from{' '}
                <span className="font-mono text-amber-200">pdroms.de</span>.
                Tap Play Online to connect and launch directly in the emulator.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={feedLoading}
                onClick={() => void loadPdromsFeed(feedKey)}
                className="min-h-[36px] retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${feedLoading ? 'animate-spin' : ''}`}
                />
                Refresh Feed
              </button>
              {feedData ? (
                <a
                  href={feedData.feedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  RSS XML
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <div />
              )}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 p-1 retro-panel-deep rounded-lg">
              {PDROMS_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFeedKey(tab.key)}
                  className={`px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 ${
                    feedKey === tab.key
                      ? 'bg-amber-400 text-[#090D22]'
                      : 'text-slate-200 hover:text-amber-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-64">
              <Search className="w-3.5 h-3.5 text-amber-300/80 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={feedSearch}
                onChange={(e) => setFeedSearch(e.target.value)}
                placeholder="Filter PDRoms releases..."
                aria-label="Filter PDRoms releases"
                className="w-full pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-300/75 retro-panel-deep rounded-lg focus:border-amber-400"
              />
            </div>
          </div>

          {feedError && (
            <div className="p-3 rounded-lg bg-amber-950/75 backdrop-blur-md border border-amber-400/45 text-xs text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>{feedError}</span>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="retro-btn-cobalt px-3 py-1 text-xs font-semibold text-amber-200 rounded whitespace-nowrap shrink-0"
                >
                  Open Online Settings
                </button>
              )}
            </div>
          )}

          {feedLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-16 rounded-xl retro-panel animate-pulse"
                />
              ))}
            </div>
          ) : filteredPdromsItems.length === 0 ? (
            <div className="retro-panel rounded-xl p-8 text-center text-xs text-slate-200">
              No homebrew releases matched your filter in this feed.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 bg-transparent">
              {filteredPdromsItems.map((item) => {
                const displayTitle = cleanPdromsTitle(item.title);
                const isBusy = busyItemLink === item.link;
                const activeTabMeta = PDROMS_TABS.find((t) => t.key === feedKey);
                const targetSysId = activeTabMeta?.systemId ?? SystemId.SNES;
                const isOffline =
                  importedLinks.has(item.link) ||
                  games.some(
                    (g) =>
                      g.systemId === targetSysId &&
                      g.title.trim().toLowerCase() === displayTitle.toLowerCase(),
                  );

                return (
                  <div
                    key={item.link}
                    className="retro-card-glass rounded-xl p-3 text-center flex flex-col justify-between gap-2.5 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <h2 className="text-xs font-bold text-white leading-snug line-clamp-2 min-h-[32px] flex items-center justify-center">
                        {displayTitle}
                      </h2>
                      <div className="text-[10px] font-mono text-amber-300 tabular-nums">
                        {formatPubDate(item.pubDate)}
                      </div>
                      <div className="text-[10px] font-mono font-bold flex items-center justify-center gap-1">
                        {isOffline ? (
                          <>
                            <CheckCircle2 className="w-3 h-3 text-emerald-300" />
                            <span className="text-emerald-300">Offline</span>
                          </>
                        ) : (
                          <>
                            <Globe className="w-3 h-3 text-sky-300" />
                            <span className="text-sky-300">Online</span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePlayPdromsItem(item)}
                      className={`min-h-[36px] w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-bold rounded-md transition-colors disabled:opacity-60 ${
                        isOffline
                          ? 'retro-btn-gold'
                          : 'retro-btn-cobalt text-sky-200'
                      }`}
                    >
                      {isOffline ? (
                        <Play className="w-3 h-3 fill-current" />
                      ) : (
                        <Globe className="w-3 h-3 text-sky-300" />
                      )}
                      {isBusy
                        ? 'Connecting...'
                        : isOffline
                          ? 'Play'
                          : 'Play Online'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* === SUBTAB 3: DIRECT-URL ROM IMPORTER === */}
      {subTab === 'direct_url' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleDirectUrlImport}
            className="lg:col-span-7 retro-panel rounded-xl p-5 space-y-4"
          >
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                Direct-URL Homebrew Importer
              </h1>
              <p className="mt-1 text-xs text-slate-200">
                Paste a direct HTTPS link to a public-domain ROM or GitHub archive to pull it straight into offline storage.
              </p>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="direct-rom-url"
                className="block text-xs font-semibold text-amber-200"
              >
                Direct HTTPS File URL
              </label>
              <div className="relative">
                <Link2 className="w-3.5 h-3.5 text-amber-300/80 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="direct-rom-url"
                  type="url"
                  required
                  value={directUrl}
                  onChange={(e) => setDirectUrl(e.target.value)}
                  placeholder="https://raw.githubusercontent.com/EmuDeck/emudeck-homebrew/main/snes/GunmanClive.zip"
                  className="w-full pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-400 retro-panel-deep rounded-lg focus:border-amber-400 font-mono"
                />
              </div>
            </div>

            {directUrl.toLowerCase().includes('emudeck-homebrew') && (
              <div className="p-3 rounded-lg bg-sky-950/60 border border-sky-400/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-sky-100">
                <span>
                  EmuDeck Homebrew Pack is already built in with individual ROMs and box art!
                </span>
                <button
                  type="button"
                  onClick={() => setSubTab('emudeck')}
                  className="retro-btn-gold px-3 py-1 text-xs font-bold rounded whitespace-nowrap shrink-0"
                >
                  Open EmuDeck Pack
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="direct-rom-system"
                  className="block text-xs font-semibold text-amber-200"
                >
                  Target Console Shelf
                </label>
                <select
                  id="direct-rom-system"
                  value={directSystem}
                  onChange={(e) =>
                    setDirectSystem(e.target.value as SystemId | 'AUTO')
                  }
                  className="w-full px-3 py-2 text-xs text-white bg-[#0A0F28] border border-sky-400/25 rounded-lg focus:border-amber-400"
                >
                  <option value="AUTO">Auto-detect from file header/extension</option>
                  {SYSTEM_CATALOG.filter((sys) => isCoreRunnable(sys.id)).map((sys) => (
                    <option key={sys.id} value={sys.id}>
                      {sys.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="direct-rom-title"
                  className="block text-xs font-semibold text-amber-200"
                >
                  Custom Box Title (Optional)
                </label>
                <input
                  id="direct-rom-title"
                  type="text"
                  value={directTitle}
                  onChange={(e) => setDirectTitle(e.target.value)}
                  placeholder="Defaults to filename"
                  className="w-full px-3 py-2 text-xs text-white placeholder:text-slate-400 retro-panel-deep rounded-lg focus:border-amber-400"
                />
              </div>
            </div>

            {directError && (
              <div className="p-3 rounded-lg bg-amber-950/75 border border-amber-400/45 text-xs text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>{directError}</span>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="retro-btn-cobalt px-3 py-1 text-xs font-semibold text-amber-200 rounded whitespace-nowrap shrink-0"
                  >
                    Open Online Settings
                  </button>
                )}
              </div>
            )}

            <div className="pt-1 flex items-center justify-between gap-4">
              <span className="text-xs font-mono text-slate-300">Max 25 MB</span>
              <button
                type="submit"
                disabled={directBusy}
                className="retro-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5" />
                {directBusy ? 'Connecting...' : 'Play Online'}
              </button>
            </div>
          </form>

          <aside className="lg:col-span-5 retro-panel rounded-xl p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
              <Globe className="w-4 h-4 text-sky-300" />
              Supported Public Homebrew Hosts
            </div>
            <p className="text-xs text-slate-200 leading-relaxed">
              For security, the direct-URL launcher connects over HTTPS only to verified public homebrew and open-source repository hosts:
            </p>
            <ul className="space-y-1.5 text-xs font-mono text-amber-100">
              <li>pdroms.de</li>
              <li>github.com / raw.githubusercontent.com / codeload.github.com</li>
              <li>hh.gbdev.io (Homebrew Hub)</li>
              <li>mamedev.org (MAMEdev Free ROMs)</li>
            </ul>
            <div className="pt-3 border-t border-white/[0.12] text-xs text-slate-200 leading-relaxed">
              Files downloaded from itch.io or other websites can be dropped directly onto Classic Arcade or added via <span className="text-amber-300 font-semibold">Import</span>.
            </div>
          </aside>
        </div>
      )}

      {/* === SUBTAB 4: CONNECTED GITHUB REPO === */}
      {subTab === 'github' && (
        <GitHubRepoView
          config={githubConfig}
          games={games}
          onChangeConfig={onChangeGithubConfig}
          onImportRemoteFile={onImportRemoteFile}
          onLaunchGame={onLaunchGame}
          onExportManifest={onExportManifest}
        />
      )}
    </div>
  );
}
