import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  ExternalLink,
  Globe,
  Layers,
  Link2,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import { formatBytes, GameEntry, SYSTEM_CATALOG, SystemId } from '../domain/game';
import { ImportOptions } from '../data/gameRepository';
import { GitHubRepoConfig } from '../data/githubRepo';
import {
  downloadEmuDeckItemForImport,
  EmuDeckCatalogResponse,
  EmuDeckHomebrewItem,
  fetchEmuDeckCatalog,
  getEmuDeckFileUrl,
} from '../data/emudeckHomebrew';
import { isCoreRunnable } from '../emulation/emulatorCore';
import { resolveApiUrl } from '../platform/androidBridge';
import { GitHubRepoView } from './GitHubRepoView';

export type DownloadsSubTab = 'emudeck' | 'pdroms' | 'direct_url' | 'github';
type PdromsFeedKey = 'SNES' | 'NES' | 'GENESIS' | 'GAMEBOY' | 'GBA' | 'PLAYSTATION';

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
  { key: 'GAMEBOY', label: 'Game Boy', systemId: SystemId.GAMEBOY },
  { key: 'GBA', label: 'GBA', systemId: SystemId.GAMEBOY },
  { key: 'PLAYSTATION', label: 'PlayStation', systemId: SystemId.PLAYSTATION },
];

const EMUDECK_FOLDER_ORDER: Array<{ key: string; label: string; stripe: string }> = [
  { key: 'snes', label: 'SNES', stripe: '#38BDF8' },
  { key: 'nes', label: 'NES', stripe: '#EF4444' },
  { key: 'genesis', label: 'Genesis', stripe: '#FACC15' },
  { key: 'gba', label: 'GBA', stripe: '#22C55E' },
  { key: 'gbc', label: 'GBC', stripe: '#34D399' },
  { key: 'gb', label: 'Game Boy', stripe: '#4ADE80' },
  { key: 'mastersystem', label: 'Master System', stripe: '#F59E0B' },
  { key: 'gamegear', label: 'Game Gear', stripe: '#FB923C' },
];

const ARCADE_MURAL_FALLBACK =
  '/assets/aistudio/Gemini_Generated_Image_kbbz5ekbbz5ekbbz_3226272a.jpeg';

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
  stripeColor: string;
  items: EmuDeckHomebrewItem[];
  expandedId: string | null;
  busyId: string | null;
  importedIds: Set<string>;
  findInstalledGame: (item: EmuDeckHomebrewItem) => GameEntry | null;
  onSelectExpand: (id: string) => void;
  onImportItem: (item: EmuDeckHomebrewItem) => void;
  onPlayItem: (item: EmuDeckHomebrewItem) => void;
}

function EmuDeckSwimlane({
  title,
  stripeColor,
  items,
  expandedId,
  busyId,
  importedIds,
  findInstalledGame,
  onSelectExpand,
  onImportItem,
  onPlayItem,
}: EmuDeckSwimlaneProps) {
  const [sectionOpen, setSectionOpen] = useState(true);
  const [showAll, setShowAll] = useState(false);

  if (items.length === 0) return null;

  const hasMore = items.length > 4;
  const visibleItems = showAll ? items : items.slice(0, 4);

  return (
    <section className="space-y-3 bg-transparent">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setSectionOpen((v) => !v)}
          aria-expanded={sectionOpen}
          className="group inline-flex items-center gap-2 text-left min-h-[40px]"
        >
          <span className="retro-btn-cobalt w-7 h-7 rounded-md inline-flex items-center justify-center text-amber-300 shrink-0">
            {sectionOpen ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </span>
          <h2 className="text-base sm:text-lg font-bold text-white group-hover:text-amber-200 transition-colors drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
            {title}
          </h2>
          <span className="text-xs font-mono text-amber-300/90 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            {items.length} titles
          </span>
        </button>

        {sectionOpen && hasMore && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-200 rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
          >
            {showAll ? (
              <>
                Show Less
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                Expand All ({items.length})
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        )}
      </div>

      {sectionOpen && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 bg-transparent">
          {visibleItems.map((item, idx) => {
            const isExpanded = expandedId === item.id;
            const isBusy = busyId === item.id;
            const runnable = isCoreRunnable(item.systemId);
            const installedGame = findInstalledGame(item);
            const isImported = Boolean(installedGame) || importedIds.has(item.id);
            const artSrc = item.artworkPath
              ? getEmuDeckFileUrl(item.artworkPath)
              : ARCADE_MURAL_FALLBACK;
            const nextItem = visibleItems[(idx + 1) % visibleItems.length];

            if (isExpanded) {
              return (
                <article
                  key={item.id}
                  style={{ borderColor: stripeColor }}
                  className="expand-card sm:col-span-2 relative w-full min-h-[210px] rounded-xl overflow-hidden border-2 bg-[#090D22] flex flex-col justify-between shadow-2xl"
                >
                  <img
                    src={artSrc}
                    alt={`${item.title} cover artwork`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="pointer-events-none absolute inset-0 w-full h-full object-contain bg-[#070B1E] p-3 opacity-55"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06091A] via-[#090D22]/82 to-[#090D22]/45" />

                  <div className="relative z-10 flex-1 p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className="text-xs font-mono font-bold tabular-nums"
                          style={{ color: stripeColor }}
                        >
                          {item.folderLabel} · {formatBytes(item.sizeBytes)}
                          {isImported ? ' · Offline' : ''}
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectExpand(item.id)}
                          className="min-h-[34px] retro-btn-cobalt px-2.5 py-1 text-xs font-semibold text-slate-200 rounded-md whitespace-nowrap"
                        >
                          Collapse
                        </button>
                      </div>
                      <h3 className="text-lg font-bold text-white leading-snug truncate">
                        {item.title}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/20">
                      <div className="flex flex-wrap items-center gap-2">
                        {runnable ? (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onPlayItem(item)}
                              className="min-h-[38px] retro-btn-gold inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-md disabled:opacity-60 whitespace-nowrap shrink-0"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              {isBusy ? 'Starting...' : 'Play'}
                            </button>
                            {isImported ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Offline
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onImportItem(item)}
                                className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 rounded-md whitespace-nowrap shrink-0 disabled:opacity-60"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Save Offline
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onImportItem(item)}
                            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                              isImported
                                ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400'
                                : 'retro-btn-gold disabled:opacity-60'
                            }`}
                          >
                            {isImported ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                On Shelf
                              </>
                            ) : (
                              <>
                                <Download className="w-3.5 h-3.5" />
                                {isBusy ? 'Importing...' : 'Add to Shelf'}
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {visibleItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onSelectExpand(nextItem.id)}
                          className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-amber-300 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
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
                className="expand-card group relative w-full h-[210px] rounded-xl overflow-hidden retro-card-glass text-left flex flex-col justify-between transition-all"
              >
                <button
                  type="button"
                  onClick={() => onSelectExpand(item.id)}
                  aria-label={`Expand ${item.title} (${item.folderLabel})`}
                  className="relative flex-1 w-full bg-[#070B1E] overflow-hidden flex items-center justify-center p-2 cursor-pointer"
                >
                  <img
                    src={artSrc}
                    alt={`${item.title} box art`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain group-hover:scale-[1.03] transition-transform duration-200"
                  />
                </button>

                <div className="px-3 py-2 bg-[#0A102B] border-t border-white/20 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectExpand(item.id)}
                    className="min-w-0 flex-1 text-left cursor-pointer space-y-0.5"
                  >
                    <div className="text-sm font-bold text-white group-hover:text-amber-200 leading-tight truncate">
                      {item.title}
                    </div>
                    <div className="text-[11px] font-mono font-semibold tabular-nums truncate">
                      <span style={{ color: stripeColor }}>
                        {item.folderLabel}
                      </span>
                      {isImported && (
                        <span className="text-emerald-300"> · Offline</span>
                      )}
                    </div>
                  </button>

                  {runnable ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onPlayItem(item)}
                      className="min-h-[38px] retro-btn-gold inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {isBusy ? '...' : 'Play'}
                    </button>
                  ) : isImported ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Offline
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onImportItem(item)}
                      className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-amber-200 rounded-md whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {isBusy ? '...' : 'Save'}
                    </button>
                  )}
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
  const [importedEmuIds, setImportedEmuIds] = useState<Set<string>>(new Set());
  const [bulkProgress, setBulkProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);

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
    return emuCatalog.items.filter((item) => {
      if (emuFolder !== 'ALL' && item.folder !== emuFolder) return false;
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
      const targetTitle = item.title.trim().toLowerCase();
      const targetFile = item.fileName.trim().toLowerCase();
      return (
        games.find(
          (g) =>
            g.systemId === item.systemId &&
            (g.title.trim().toLowerCase() === targetTitle ||
              g.fileName.trim().toLowerCase() === targetFile),
        ) ?? null
      );
    },
    [games],
  );

  const handleImportEmuItem = async (item: EmuDeckHomebrewItem) => {
    setBusyEmuId(item.id);
    setEmuError(null);
    try {
      const { file, options } = await downloadEmuDeckItemForImport(item);
      await onImportRemoteFile(file, options);
      setImportedEmuIds((prev) => new Set(prev).add(item.id));
    } catch (err) {
      setEmuError(
        err instanceof Error
          ? err.message
          : 'Failed to import homebrew game from EmuDeck pack.',
      );
    } finally {
      setBusyEmuId(null);
    }
  };

  const handlePlayEmuItem = async (item: EmuDeckHomebrewItem) => {
    const existing = findInstalledGame(item);
    if (existing) {
      onLaunchGame(existing);
      return;
    }
    setBusyEmuId(item.id);
    setEmuError(null);
    try {
      const { file, options } = await downloadEmuDeckItemForImport(item);
      const entry = await onImportRemoteFile(file, options);
      setImportedEmuIds((prev) => new Set(prev).add(item.id));
      if (entry && isCoreRunnable(item.systemId)) {
        onLaunchGame(entry);
      }
    } catch (err) {
      setEmuError(
        err instanceof Error
          ? err.message
          : 'Failed to launch homebrew game.',
      );
    } finally {
      setBusyEmuId(null);
    }
  };

  const handleBulkImportVisible = async () => {
    if (bulkProgress || filteredEmuItems.length === 0) return;
    const batch = filteredEmuItems
      .filter((item) => !importedEmuIds.has(item.id))
      .slice(0, 8);
    if (batch.length === 0) return;

    setEmuError(null);
    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      setBulkProgress({
        current: i + 1,
        total: batch.length,
        label: item.title,
      });
      try {
        const { file, options } = await downloadEmuDeckItemForImport(item);
        await onImportRemoteFile(file, options);
        setImportedEmuIds((prev) => new Set(prev).add(item.id));
      } catch {
        // Continue remaining pack items
      }
    }
    setBulkProgress(null);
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

  const handleImportPdromsItem = async (item: PdromsFeedItem) => {
    if (!feedData) return;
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
        `${cleanPdromsTitle(item.title).replace(/\s+/g, '_')}.zip`;
      const blob = await res.blob();
      const file = new File([blob], fileName, {
        type: 'application/octet-stream',
      });

      const activeTabMeta = PDROMS_TABS.find((t) => t.key === feedKey);
      await onImportRemoteFile(file, {
        systemOverride: activeTabMeta?.systemId ?? SystemId.SNES,
        customTitle: cleanPdromsTitle(item.title),
        customNotes: `${item.description}\n\nSource: PDRoms Public-Domain Archive (${item.link})`.trim(),
      });

      setImportedLinks((prev) => new Set(prev).add(item.link));
    } catch (err) {
      setFeedError(
        err instanceof Error
          ? err.message
          : 'Failed to download homebrew archive from PDRoms.',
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
          errJson.error || `Import failed with status ${res.status}.`,
        );
      }

      const fileName = res.headers.get('x-pdroms-filename') || 'homebrew.zip';
      const blob = await res.blob();
      const file = new File([blob], fileName, {
        type: 'application/octet-stream',
      });

      await onImportRemoteFile(file, {
        systemOverride: directSystem === 'AUTO' ? undefined : directSystem,
        customTitle: directTitle.trim() || undefined,
        customNotes: `Imported directly from ${trimmed}`,
      });

      setDirectUrl('');
      setDirectTitle('');
    } catch (err) {
      setDirectError(
        err instanceof Error ? err.message : 'Unable to fetch remote file.',
      );
    } finally {
      setDirectBusy(false);
    }
  };

  const showEmuDeckSwimlanes = emuFolder === 'ALL' && emuSearch.trim() === '';

  return (
    <div className="space-y-5">
      {/* Condensed Top Sub-Navigation Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Homebrew download sources"
          className="inline-flex flex-wrap items-center gap-1 p-1 retro-panel-deep rounded-lg self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'emudeck'}
            onClick={() => setSubTab('emudeck')}
            className={`px-3 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'emudeck'
                ? 'bg-amber-400 text-[#090D22]'
                : 'text-slate-200 hover:text-amber-200'
            }`}
          >
            EmuDeck Pack
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'pdroms'}
            onClick={() => setSubTab('pdroms')}
            className={`px-3 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'pdroms'
                ? 'bg-amber-400 text-[#090D22]'
                : 'text-slate-200 hover:text-amber-200'
            }`}
          >
            PDRoms RSS
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'direct_url'}
            onClick={() => setSubTab('direct_url')}
            className={`px-3 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'direct_url'
                ? 'bg-amber-400 text-[#090D22]'
                : 'text-slate-200 hover:text-amber-200'
            }`}
          >
            Direct URL Import
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'github'}
            onClick={() => setSubTab('github')}
            className={`px-3 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'github'
                ? 'bg-amber-400 text-[#090D22]'
                : 'text-slate-200 hover:text-amber-200'
            }`}
          >
            GitHub ({githubConfig.repo})
          </button>
        </div>

        <span className="text-xs text-slate-200 retro-panel-deep px-3 py-1.5 rounded-lg">
          Legal public-domain &amp; freeware homebrew sources only
        </span>
      </div>

      {/* === SUBTAB 1: EMUDECK HOMEBREW PACK (NETFLIX SWIMLANES + BOX ART IMPORT) === */}
      {subTab === 'emudeck' && (
        <div className="space-y-5">
          <div className="retro-panel rounded-xl px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">
                EmuDeck Public-Domain Homebrew Pack
              </h1>
              <p className="mt-1 text-xs text-slate-200 max-w-2xl leading-relaxed">
                Live catalog from{' '}
                <span className="font-mono text-amber-200">
                  EmuDeck/emudeck-homebrew
                </span>
                . Click any full-artwork card to expand and add individual ROMs with automatic box art, or stock a console pack directly to your offline shelf.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start xl:self-auto">
              <button
                type="button"
                disabled={emuLoading || Boolean(bulkProgress) || filteredEmuItems.length === 0}
                onClick={() => void handleBulkImportVisible()}
                className="retro-btn-gold inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5" />
                {bulkProgress
                  ? `Importing ${bulkProgress.current}/${bulkProgress.total}: ${bulkProgress.label}`
                  : `Import ${
                      emuFolder === 'ALL'
                        ? 'Starter Pack (8)'
                        : `${
                            EMUDECK_FOLDER_ORDER.find((f) => f.key === emuFolder)
                              ?.label ?? 'Console'
                          } Pack`
                    }`}
              </button>

              <button
                type="button"
                disabled={emuLoading}
                onClick={() => void loadEmuCatalog(true)}
                className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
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
                className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                GitHub Repo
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
                    title={`${folder.label} Homebrew`}
                    stripeColor={folder.stripe}
                    items={folderItems}
                    expandedId={expandedEmuId}
                    busyId={busyEmuId}
                    importedIds={importedEmuIds}
                    findInstalledGame={findInstalledGame}
                    onSelectExpand={(id) =>
                      setExpandedEmuId((prev) => (prev === id ? null : id))
                    }
                    onImportItem={(item) => void handleImportEmuItem(item)}
                    onPlayItem={(item) => void handlePlayEmuItem(item)}
                  />
                );
              })}
            </div>
          ) : (
            /* Filtered Console / Search Full-Artwork Grid */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 bg-transparent">
              {filteredEmuItems.map((item) => {
                const isBusy = busyEmuId === item.id;
                const runnable = isCoreRunnable(item.systemId);
                const installedGame = findInstalledGame(item);
                const isImported =
                  Boolean(installedGame) || importedEmuIds.has(item.id);
                const folderMeta = EMUDECK_FOLDER_ORDER.find(
                  (f) => f.key === item.folder,
                );
                const artSrc = item.artworkPath
                  ? getEmuDeckFileUrl(item.artworkPath)
                  : ARCADE_MURAL_FALLBACK;

                return (
                  <article
                    key={item.id}
                    className="retro-card-glass rounded-xl overflow-hidden flex flex-col justify-between transition-colors"
                  >
                    <div className="relative h-40 bg-[#070B1E] flex items-center justify-center p-2.5 overflow-hidden">
                      <img
                        src={artSrc}
                        alt={`${item.title} cover art`}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div className="p-3.5 space-y-2.5 bg-[#0A102B] border-t border-white/20">
                      <div className="space-y-0.5">
                        <h3 className="text-sm font-bold text-white truncate">
                          {item.title}
                        </h3>
                        <div className="text-[11px] font-mono font-semibold flex items-center justify-between gap-2">
                          <span
                            style={{ color: folderMeta?.stripe ?? '#FACC15' }}
                          >
                            {item.folderLabel}
                          </span>
                          {isImported && (
                            <span className="text-emerald-300">Offline</span>
                          )}
                        </div>
                      </div>

                      {runnable ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handlePlayEmuItem(item)}
                          className="min-h-[38px] w-full retro-btn-gold inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-colors disabled:opacity-60"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {isBusy ? 'Starting...' : 'Play'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleImportEmuItem(item)}
                          className={`min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                            isImported
                              ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400'
                              : 'retro-btn-gold disabled:opacity-60'
                          }`}
                        >
                          {isImported ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              On Shelf
                            </>
                          ) : (
                            <>
                              <Download className="w-3.5 h-3.5" />
                              {isBusy ? 'Importing...' : 'Add to Shelf'}
                            </>
                          )}
                        </button>
                      )}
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
          <div className="retro-panel rounded-xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">
                PDRoms Public-Domain Homebrew
              </h1>
              <p className="mt-0.5 text-xs text-slate-200 max-w-2xl">
                Live RSS catalog from{' '}
                <span className="font-mono text-amber-200">pdroms.de</span>.
                Download freeware and public-domain homebrew releases straight to your offline shelf.
              </p>
            </div>
            <div className="flex items-center gap-2 self-start lg:self-auto">
              <button
                type="button"
                disabled={feedLoading}
                onClick={() => void loadPdromsFeed(feedKey)}
                className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${feedLoading ? 'animate-spin' : ''}`}
                />
                Refresh Feed
              </button>
              {feedData && (
                <a
                  href={feedData.feedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  RSS XML
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 bg-transparent">
              {filteredPdromsItems.map((item) => {
                const displayTitle = cleanPdromsTitle(item.title);
                const isBusy = busyItemLink === item.link;
                const alreadyImported = importedLinks.has(item.link);

                return (
                  <div
                    key={item.link}
                    className="retro-card-glass rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h2 className="text-sm font-bold text-white truncate">
                          {displayTitle}
                        </h2>
                        <span className="text-[11px] font-mono text-amber-200/80 tabular-nums shrink-0">
                          {formatPubDate(item.pubDate)}
                        </span>
                      </div>
                      {item.description && (
                        <p className="text-xs text-slate-200/90 leading-snug line-clamp-2">
                          {item.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.1]">
                      <a
                        href={item.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-100 rounded-md transition-colors whitespace-nowrap"
                      >
                        Details
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleImportPdromsItem(item)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
                          alreadyImported
                            ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                            : 'retro-btn-gold disabled:opacity-60'
                        }`}
                      >
                        {alreadyImported ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            On Shelf
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            {isBusy ? 'Downloading...' : 'Add to Shelf'}
                          </>
                        )}
                      </button>
                    </div>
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
                  {SYSTEM_CATALOG.map((sys) => (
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
                <Download className="w-3.5 h-3.5" />
                {directBusy ? 'Downloading...' : 'Import to Shelf'}
              </button>
            </div>
          </form>

          <aside className="lg:col-span-5 retro-panel rounded-xl p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
              <Globe className="w-4 h-4 text-sky-300" />
              Supported Public Homebrew Hosts
            </div>
            <p className="text-xs text-slate-200 leading-relaxed">
              For security, the direct-URL importer fetches over HTTPS only from verified public homebrew and open-source repository hosts:
            </p>
            <ul className="space-y-1.5 text-xs font-mono text-amber-100">
              <li>pdroms.de</li>
              <li>github.com / raw.githubusercontent.com / codeload.github.com</li>
              <li>hh.gbdev.io (Homebrew Hub)</li>
              <li>mamedev.org (MAMEdev Free ROMs)</li>
            </ul>
            <div className="pt-3 border-t border-white/[0.12] text-xs text-slate-200 leading-relaxed">
              Files downloaded from itch.io or other websites can be dropped directly onto Classic Arcade or added via <span className="text-amber-300 font-semibold">Import ROMs</span>.
            </div>
          </aside>
        </div>
      )}

      {/* === SUBTAB 4: CONNECTED GITHUB REPO === */}
      {subTab === 'github' && (
        <GitHubRepoView
          config={githubConfig}
          onChangeConfig={onChangeGithubConfig}
          onImportRemoteFile={async (file) => {
            await onImportRemoteFile(file);
          }}
          onExportManifest={onExportManifest}
        />
      )}
    </div>
  );
}
