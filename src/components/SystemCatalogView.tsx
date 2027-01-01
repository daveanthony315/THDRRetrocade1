import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FolderPlus,
  Gamepad2,
  Globe,
  Info,
  Play,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  X,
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
  systemId: SystemId;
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

type CatalogMode = 'system' | 'all_az';
type AzSortOrder = 'az' | 'za' | 'system';

const ALPHABET_KEYS = [
  '#',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
] as const;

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

function getTitleBucketLetter(title: string): string {
  const first = title.trim().charAt(0).toUpperCase();
  if (first >= 'A' && first <= 'Z') return first;
  return '#';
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
  const [catalogMode, setCatalogMode] = useState<CatalogMode>('system');
  const [searchQuery, setSearchQuery] = useState('');
  const [azSearchQuery, setAzSearchQuery] = useState('');
  const [azLetterFilter, setAzLetterFilter] = useState<string>('ALL');
  const [azSystemFilter, setAzSystemFilter] = useState<SystemId | 'ALL'>('ALL');
  const [azSortOrder, setAzSortOrder] = useState<AzSortOrder>('az');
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
        if (active) {
          setOnlineError('Unable to reach the online ROM catalog right now.');
        }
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

  // Fetch live online PDRoms feed for the active system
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

  // Unified deduplicated list of ALL playable games across ALL systems for the Full A–Z List
  const allLibraryTitles = useMemo<SystemTitleItem[]>(() => {
    const list: SystemTitleItem[] = [];
    const seenBySystem = new Set<string>();
    const hasPrivateToken = Boolean(githubToken?.trim());

    const pushUnique = (item: SystemTitleItem, normTitle: string) => {
      const compositeKey = `${item.systemId}::${normTitle}`;
      if (normTitle && seenBySystem.has(compositeKey)) return;
      if (normTitle) seenBySystem.add(compositeKey);
      list.push(item);
    };

    // 1. User-imported local ROMs
    for (const game of games) {
      if (!isCoreRunnable(game.systemId)) continue;
      const normKey = normalizeGameTitleKey(game.title || game.fileName);

      const matchedVault =
        emuItems.find(
          (v) =>
            v.systemId === game.systemId &&
            normalizeGameTitleKey(v.title || v.fileName) === normKey,
        ) ?? null;

      const matchedGithub =
        githubItems.find(
          (r) =>
            r.systemId === game.systemId &&
            normalizeGameTitleKey(r.title || r.fileName) === normKey,
        ) ?? null;

      const originalArtUrl =
        game.customCoverDataUrl ||
        (matchedVault?.artworkPath
          ? getEmuDeckFileUrl(matchedVault.artworkPath)
          : !hasPrivateToken && matchedGithub?.artworkPath
            ? getGitHubRawFileUrl(githubConfig, matchedGithub.artworkPath)
            : null);

      pushUnique(
        {
          key: `all_local_${game.id}`,
          systemId: game.systemId,
          title: game.title,
          extensionLabel: game.extension.replace('.', '').toUpperCase(),
          sizeBytes: game.sizeBytes,
          originalArtUrl,
          installedGame: game,
          vaultItem: matchedVault,
          githubItem: matchedGithub,
          pdromsItem: null,
          notes: game.notes || game.headerInfo.details,
        },
        normKey,
      );
    }

    // 2. Online EmuDeck + MAMEdev catalog titles
    for (const item of emuItems) {
      if (!isCoreRunnable(item.systemId)) continue;
      const normKey = normalizeGameTitleKey(item.title || item.fileName);
      const extMatch = item.fileName.match(/\.([a-z0-9]+)$/i);

      pushUnique(
        {
          key: `all_vault_${item.id}`,
          systemId: item.systemId,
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
        },
        normKey,
      );
    }

    // 3. Connected GitHub Repository ROMs
    for (const ghItem of githubItems) {
      if (!isCoreRunnable(ghItem.systemId)) continue;
      const normKey = normalizeGameTitleKey(ghItem.title || ghItem.fileName);
      const extMatch = ghItem.fileName.match(/\.([a-z0-9]+)$/i);

      pushUnique(
        {
          key: `all_gh_${ghItem.id}`,
          systemId: ghItem.systemId,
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
        },
        normKey,
      );
    }

    // 4. Include live PDRoms items for the currently fetched system
    for (const pItem of pdromsItems) {
      const cleanTitle = cleanOnlineFeedTitle(pItem.title);
      const normKey = normalizeGameTitleKey(cleanTitle);
      if (!normKey) continue;

      pushUnique(
        {
          key: `all_pdroms_${system.id}_${pItem.link}`,
          systemId: system.id,
          title: cleanTitle,
          extensionLabel: 'ONLINE',
          sizeBytes: null,
          originalArtUrl: null,
          installedGame: null,
          vaultItem: null,
          githubItem: null,
          pdromsItem: pItem,
          notes:
            pItem.description ||
            `PDRoms Public-Domain Archive (${system.shortName})`,
        },
        normKey,
      );
    }

    list.sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
    );
    return list;
  }, [
    emuItems,
    games,
    githubConfig,
    githubItems,
    githubToken,
    pdromsItems,
    system.id,
    system.shortName,
  ]);

  // Unified list for the single active system view
  const allTitles = useMemo<SystemTitleItem[]>(() => {
    const vaultItems = emuItems.filter((item) => item.systemId === system.id);
    const repoItems = githubItems.filter((item) => item.systemId === system.id);
    const list: SystemTitleItem[] = [];
    const seenNorm = new Set<string>();
    const hasPrivateToken = Boolean(githubToken?.trim());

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
        systemId: system.id,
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

    for (const item of vaultItems) {
      const normKey = normalizeGameTitleKey(item.title || item.fileName);
      if (normKey && seenNorm.has(normKey)) continue;
      if (normKey) seenNorm.add(normKey);

      const extMatch = item.fileName.match(/\.([a-z0-9]+)$/i);
      list.push({
        key: `online_vault_${item.id}`,
        systemId: system.id,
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

    for (const ghItem of repoItems) {
      const normKey = normalizeGameTitleKey(ghItem.title || ghItem.fileName);
      if (normKey && seenNorm.has(normKey)) continue;
      if (normKey) seenNorm.add(normKey);

      const extMatch = ghItem.fileName.match(/\.([a-z0-9]+)$/i);
      list.push({
        key: `online_gh_${ghItem.id}`,
        systemId: system.id,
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

    for (const pItem of pdromsItems) {
      const cleanTitle = cleanOnlineFeedTitle(pItem.title);
      const normKey = normalizeGameTitleKey(cleanTitle);
      if (!normKey || seenNorm.has(normKey)) continue;
      seenNorm.add(normKey);

      list.push({
        key: `online_pdroms_${pItem.link}`,
        systemId: system.id,
        title: cleanTitle,
        extensionLabel: 'ONLINE',
        sizeBytes: null,
        originalArtUrl: null,
        installedGame: null,
        vaultItem: null,
        githubItem: null,
        pdromsItem: pItem,
        notes:
          pItem.description ||
          `PDRoms Public-Domain Archive (${system.shortName})`,
      });
    }

    list.sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
    );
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

  // Systems present in full A–Z library
  const azAvailableSystems = useMemo(() => {
    const ids = new Set<SystemId>();
    for (const entry of allLibraryTitles) ids.add(entry.systemId);
    return SYSTEM_CATALOG.filter((s) => ids.has(s.id));
  }, [allLibraryTitles]);

  // Base filtered A–Z list (before letter filter so letter counts reflect current search & system)
  const azBaseFiltered = useMemo(() => {
    const q = azSearchQuery.trim().toLowerCase();
    return allLibraryTitles.filter((entry) => {
      if (azSystemFilter !== 'ALL' && entry.systemId !== azSystemFilter) {
        return false;
      }
      if (!q) return true;
      const sysMeta = SYSTEM_BY_ID[entry.systemId];
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.extensionLabel.toLowerCase().includes(q) ||
        entry.notes.toLowerCase().includes(q) ||
        (sysMeta?.fullName.toLowerCase().includes(q) ?? false) ||
        (sysMeta?.shortName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [allLibraryTitles, azSearchQuery, azSystemFilter]);

  // Count per starting letter
  const azLetterCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const entry of azBaseFiltered) {
      const letter = getTitleBucketLetter(entry.title);
      counts[letter] = (counts[letter] ?? 0) + 1;
    }
    return counts;
  }, [azBaseFiltered]);

  // Final filtered & sorted A–Z entries
  const azFilteredTitles = useMemo(() => {
    const list =
      azLetterFilter === 'ALL'
        ? [...azBaseFiltered]
        : azBaseFiltered.filter(
            (e) => getTitleBucketLetter(e.title) === azLetterFilter,
          );

    if (azSortOrder === 'za') {
      list.sort((a, b) =>
        b.title.localeCompare(a.title, undefined, { sensitivity: 'base' }),
      );
    } else if (azSortOrder === 'system') {
      list.sort((a, b) => {
        const sA = SYSTEM_BY_ID[a.systemId]?.shortName ?? a.systemId;
        const sB = SYSTEM_BY_ID[b.systemId]?.shortName ?? b.systemId;
        const cmp = sA.localeCompare(sB);
        return cmp !== 0
          ? cmp
          : a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
      });
    } else {
      list.sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
      );
    }
    return list;
  }, [azBaseFiltered, azLetterFilter, azSortOrder]);

  // Group alphabetically (or by system when sorted by system)
  const azGroupedSections = useMemo(() => {
    const map = new Map<string, SystemTitleItem[]>();
    for (const entry of azFilteredTitles) {
      const groupKey =
        azSortOrder === 'system'
          ? SYSTEM_BY_ID[entry.systemId]?.fullName ?? entry.systemId
          : getTitleBucketLetter(entry.title);
      const bucket = map.get(groupKey);
      if (bucket) {
        bucket.push(entry);
      } else {
        map.set(groupKey, [entry]);
      }
    }
    return Array.from(map.entries());
  }, [azFilteredTitles, azSortOrder]);

  const stepSystem = (delta: number) => {
    if (activeSystems.length === 0) return;
    const nextIdx =
      (selectedIndex + delta + activeSystems.length) % activeSystems.length;
    onSelectSystem(activeSystems[nextIdx].id);
  };

  // Stream online ROM directly into memory and launch the emulator immediately
  const handlePlayTitle = async (entry: SystemTitleItem) => {
    if (entry.installedGame) {
      onLaunchGame(entry.installedGame);
      return;
    }

    setBusyKey(entry.key);
    setOnlineError(null);
    const targetSysMeta = SYSTEM_BY_ID[entry.systemId] ?? system;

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
          systemId: targetSysMeta.id,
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

  const renderTitleCard = (
    entry: SystemTitleItem,
    index: number,
    showSystemLabel: boolean,
  ) => {
    const entrySystem = SYSTEM_BY_ID[entry.systemId] ?? system;
    const isExpanded = expandedKey === entry.key;
    const isBusy = busyKey === entry.key;
    const isOrange = index % 2 === 1;
    const hasOriginalArt =
      Boolean(entry.originalArtUrl) && !failedImages.has(entry.key);

    if (isExpanded) {
      return (
        <article
          key={entry.key}
          className={`expand-card col-span-full ${
            isOrange
              ? 'rc-card-orange rc-card-accent-orange'
              : 'retro-card-glass rc-card-accent-blue'
          } rounded-2xl overflow-hidden text-center flex flex-col`}
        >
          <div className="relative h-[208px] w-full artwork-stage-3d flex items-center justify-center p-4 overflow-hidden">
            {hasOriginalArt ? (
              <img
                src={entry.originalArtUrl!}
                alt={entry.title}
                referrerPolicy="no-referrer"
                onError={() =>
                  setFailedImages((prev) => new Set(prev).add(entry.key))
                }
                className="max-h-full max-w-full object-contain artwork-sharp"
              />
            ) : (
              <div className="px-4 text-center space-y-1">
                <div className="text-xs font-mono uppercase tracking-wider text-[#ffaa52]">
                  {entrySystem.shortName} · {entry.extensionLabel}
                </div>
                <div className="text-lg font-bold text-white">
                  {entry.title}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setExpandedKey(null)}
              className="absolute top-3 right-3 min-h-[34px] retro-btn-cobalt px-3 py-1 text-xs font-bold text-[#ffbe78] rounded-md"
            >
              Close
            </button>

            {entry.installedGame && (
              <button
                type="button"
                onClick={() => void onToggleFavorite(entry.installedGame!)}
                aria-label={
                  entry.installedGame.favorite
                    ? `Remove ${entry.title} from favorites`
                    : `Favorite ${entry.title}`
                }
                className="absolute top-3 left-3 min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md bg-[#040e26]/90 border-2 border-[#ff8c24] text-[#ffaa52]"
              >
                <Star
                  className={`w-4 h-4 ${
                    entry.installedGame.favorite ? 'fill-current' : ''
                  }`}
                />
              </button>
            )}
          </div>

          <div
            className={`p-4 sm:p-5 border-t space-y-3 ${
              isOrange
                ? 'rc-system-card-footer-orange'
                : 'rc-system-card-footer'
            }`}
          >
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-white leading-snug">
                {entry.title}
              </h3>
              <div className="text-xs font-mono tabular-nums flex flex-wrap items-center justify-center gap-1.5">
                <span className="text-[#ffaa52] font-semibold">
                  {entrySystem.shortName}
                  {entry.sizeBytes !== null
                    ? ` · ${formatBytes(entry.sizeBytes)}`
                    : ''}
                </span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span className="text-[#7be0ff] font-bold">
                  {entry.installedGame ? 'Imported' : 'Online Stream'}
                </span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed line-clamp-2 max-w-2xl mx-auto">
                {entry.notes}
              </p>
            </div>

            <div
              className={`grid gap-2.5 pt-1 max-w-md mx-auto ${
                entry.installedGame ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handlePlayTitle(entry)}
                className={`${
                  isOrange ? 'rc-btn-orange' : 'rc-cta-cyan'
                } min-h-[50px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold rounded-lg disabled:opacity-60`}
              >
                <Play className="w-4 h-4 fill-current" />
                {isBusy
                  ? 'Streaming...'
                  : entry.installedGame
                    ? 'Play'
                    : 'Play Online'}
              </button>

              {entry.installedGame && (
                <button
                  type="button"
                  onClick={() => onInspectGame(entry.installedGame!.id)}
                  className="min-h-[50px] retro-btn-cobalt inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white rounded-lg"
                >
                  <Info className="w-4 h-4 text-[#ffaa52]" />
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
        className={`expand-card group h-full ${
          isOrange
            ? 'rc-card-orange rc-card-accent-orange'
            : 'retro-card-glass rc-card-accent-blue'
        } rounded-2xl overflow-hidden flex flex-col text-center`}
      >
        <button
          type="button"
          onClick={() => setExpandedKey(entry.key)}
          aria-label={`Inspect ${entry.title}`}
          className="relative h-[140px] w-full artwork-stage-3d flex items-center justify-center p-3 overflow-hidden cursor-pointer"
        >
          {hasOriginalArt ? (
            <img
              src={entry.originalArtUrl!}
              alt={entry.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedImages((prev) => new Set(prev).add(entry.key))
              }
              className="max-h-full max-w-full object-contain artwork-sharp group-hover:scale-[1.06] transition-transform duration-200"
            />
          ) : (
            <div className="px-2 text-center space-y-1">
              <div
                className={`text-[11px] font-mono font-bold uppercase tracking-wider ${
                  isOrange ? 'text-[#ffaa52]' : 'text-[#85e4ff]'
                }`}
              >
                {entrySystem.shortName} · {entry.extensionLabel}
              </div>
              <div className="text-xs font-bold text-white line-clamp-2 leading-snug">
                {entry.title}
              </div>
            </div>
          )}

          {entry.installedGame?.favorite && (
            <Star className="w-4 h-4 fill-[#ff922b] text-[#ff922b] absolute top-2.5 right-2.5" />
          )}
        </button>

        <div
          className={`flex-1 p-3.5 border-t flex flex-col items-center justify-between gap-2.5 ${
            isOrange
              ? 'rc-system-card-footer-orange'
              : 'rc-system-card-footer'
          }`}
        >
          <button
            type="button"
            onClick={() => setExpandedKey(entry.key)}
            className="w-full text-center space-y-1 cursor-pointer"
          >
            <div
              className={`text-sm font-bold text-white leading-snug line-clamp-2 min-h-[38px] flex items-center justify-center transition-colors ${
                isOrange
                  ? 'group-hover:text-[#ffab5e]'
                  : 'group-hover:text-[#8be4ff]'
              }`}
            >
              {entry.title}
            </div>
            <div className="text-xs font-mono font-semibold tabular-nums flex flex-wrap items-center justify-center gap-1.5">
              {showSystemLabel && (
                <>
                  <span
                    className={isOrange ? 'text-[#85e4ff]' : 'text-[#ffaa52]'}
                  >
                    {entrySystem.shortName}
                  </span>
                  <span aria-hidden="true" className="text-white/35">
                    ·
                  </span>
                </>
              )}
              <span className="inline-flex items-center gap-1">
                <Globe
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isOrange ? 'text-[#ffaa52]' : 'text-[#7be0ff]'
                  }`}
                />
                <span
                  className={isOrange ? 'text-[#ffaa52]' : 'text-[#7be0ff]'}
                >
                  {entry.installedGame ? 'Imported' : 'Online'}
                </span>
              </span>
            </div>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handlePlayTitle(entry)}
            className={`${
              isOrange ? 'rc-btn-orange' : 'rc-cta-cyan'
            } mt-auto min-h-[46px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-bold rounded-lg disabled:opacity-60`}
          >
            <Play className="w-3.5 h-3.5 fill-current shrink-0" />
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
  };

  const systemImgFailed = failedImages.has(`sys_${system.id}`);

  return (
    <div className="space-y-4">
      {/* Symmetric 2-Tab Mode Toggle: By System vs Full A–Z Game List */}
      <div
        role="tablist"
        aria-label="Titles view mode"
        className="rc-subnav-bar rounded-2xl p-1.5 grid grid-cols-2 gap-1.5 max-w-2xl mx-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={catalogMode === 'system'}
          onClick={() => {
            setCatalogMode('system');
            setExpandedKey(null);
          }}
          className={`min-h-[44px] px-3 py-2 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
            catalogMode === 'system'
              ? 'tab-3d-blue-active'
              : 'text-[#dcecff] hover:text-[#ffab5e] hover:bg-white/5'
          }`}
        >
          <Gamepad2 className="w-4 h-4 shrink-0" />
          <span>By System</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={catalogMode === 'all_az'}
          onClick={() => {
            setCatalogMode('all_az');
            setExpandedKey(null);
          }}
          className={`min-h-[44px] px-3 py-2 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
            catalogMode === 'all_az'
              ? 'tab-3d-active'
              : 'text-[#dcecff] hover:text-[#85e4ff] hover:bg-white/5'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span>Full A–Z List ({allLibraryTitles.length})</span>
        </button>
      </div>

      {catalogMode === 'all_az' ? (
        /* === FULL ALPHABETICAL SEARCHABLE GAME LIST === */
        <div className="space-y-4">
          <section className="retro-panel-orange rounded-2xl p-5 text-center space-y-3.5">
            <div className="space-y-1">
              <div className="text-xs font-mono font-bold tracking-[0.16em] uppercase tabular-nums flex flex-wrap items-center justify-center gap-2">
                <span className="text-[#85e4ff]">
                  {azAvailableSystems.length} SYSTEMS
                </span>
                <span aria-hidden="true" className="text-white/40">
                  ·
                </span>
                <span className="text-[#ffaa52]">
                  {allLibraryTitles.length} TOTAL TITLES
                </span>
              </div>
              <h1 className="rc-classic-title text-2xl sm:text-3xl uppercase">
                Full <span className="text-[#ff9c3d]">A–Z</span> Game List
              </h1>
              <p className="text-xs sm:text-sm text-[#d2e0f5] max-w-xl mx-auto">
                Search every playable game across all systems alphabetically, jump to any letter, and launch instantly.
              </p>
            </div>

            <div className="rc-divider-dual max-w-md mx-auto" />

            {/* Centered Search Bar */}
            <div className="max-w-2xl mx-auto relative">
              <Search className="w-4 h-4 text-[#ffaa52] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search full alphabetical game list"
                value={azSearchQuery}
                onChange={(e) => setAzSearchQuery(e.target.value)}
                placeholder="Search any game title, system, or format..."
                className="w-full min-h-[46px] pl-10 pr-10 py-2 text-sm text-white retro-panel-deep rounded-xl placeholder:text-[#9cb4d6] focus:outline-none focus:border-[#38d6ff]"
              />
              {azSearchQuery && (
                <button
                  type="button"
                  onClick={() => setAzSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#ffaa52] hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Symmetric System Filter + Sort Order Row */}
            <div className="max-w-2xl mx-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center gap-2 retro-panel-deep rounded-xl px-3 min-h-[44px]">
                <Gamepad2 className="w-4 h-4 text-[#7be0ff] shrink-0" />
                <select
                  aria-label="Filter by system"
                  value={azSystemFilter}
                  onChange={(e) =>
                    setAzSystemFilter(e.target.value as SystemId | 'ALL')
                  }
                  className="w-full bg-transparent text-xs sm:text-sm font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option value="ALL" className="bg-[#050d20] text-white">
                    All Systems ({azAvailableSystems.length})
                  </option>
                  {azAvailableSystems.map((s) => (
                    <option
                      key={s.id}
                      value={s.id}
                      className="bg-[#050d20] text-white"
                    >
                      {s.fullName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 retro-panel-deep rounded-xl px-3 min-h-[44px]">
                <ArrowUpDown className="w-4 h-4 text-[#ffaa52] shrink-0" />
                <select
                  aria-label="Sort game list"
                  value={azSortOrder}
                  onChange={(e) =>
                    setAzSortOrder(e.target.value as AzSortOrder)
                  }
                  className="w-full bg-transparent text-xs sm:text-sm font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option value="az" className="bg-[#050d20] text-white">
                    Sort: A → Z
                  </option>
                  <option value="za" className="bg-[#050d20] text-white">
                    Sort: Z → A
                  </option>
                  <option value="system" className="bg-[#050d20] text-white">
                    Sort: System (A–Z)
                  </option>
                </select>
              </label>
            </div>

            {/* Symmetric A–Z Alphabet Filter Grid */}
            <div className="max-w-3xl mx-auto pt-1">
              <div
                role="tablist"
                aria-label="Filter titles by starting letter"
                className="flex flex-wrap items-center justify-center gap-1.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={azLetterFilter === 'ALL'}
                  onClick={() => setAzLetterFilter('ALL')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-mono font-bold transition-all ${
                    azLetterFilter === 'ALL'
                      ? 'rc-letter-btn-active'
                      : 'rc-letter-btn'
                  }`}
                >
                  All
                </button>
                {ALPHABET_KEYS.map((letter) => {
                  const count = azLetterCounts[letter] ?? 0;
                  const active = azLetterFilter === letter;
                  return (
                    <button
                      key={letter}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      disabled={count === 0 && !active}
                      title={
                        count > 0
                          ? `${count} ${count === 1 ? 'title' : 'titles'} starting with ${letter}`
                          : `No titles starting with ${letter}`
                      }
                      onClick={() => setAzLetterFilter(letter)}
                      className={`min-w-[34px] min-h-[34px] px-1.5 rounded-lg text-xs font-mono font-bold tabular-nums transition-all ${
                        active
                          ? 'rc-letter-btn-active'
                          : count > 0
                            ? 'rc-letter-btn'
                            : 'bg-white/[0.03] border border-white/[0.08] text-slate-500/60 cursor-not-allowed'
                      }`}
                    >
                      {letter}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="text-xs font-mono font-semibold text-[#c2d1e8] tabular-nums">
              Showing {azFilteredTitles.length} of {allLibraryTitles.length}{' '}
              {allLibraryTitles.length === 1 ? 'title' : 'titles'}
              {azLetterFilter !== 'ALL' ? ` · Letter "${azLetterFilter}"` : ''}
            </div>
          </section>

          {onlineError && (
            <div className="p-3 rounded-xl bg-amber-950/80 border-2 border-[#ff8c24] text-xs text-center text-orange-100">
              {onlineError}
            </div>
          )}

          {catalogLoading && azFilteredTitles.length === 0 ? (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-[236px] rounded-2xl retro-card-glass animate-pulse"
                />
              ))}
            </div>
          ) : azFilteredTitles.length === 0 ? (
            <section className="retro-panel rounded-2xl p-8 text-center space-y-3">
              <h2 className="text-lg font-bold text-white">
                No Matching Games Found
              </h2>
              <p className="text-xs sm:text-sm text-[#c2d1e8] max-w-md mx-auto">
                Try clearing your search query, choosing another letter, or switching back to All Systems.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAzSearchQuery('');
                    setAzLetterFilter('ALL');
                    setAzSystemFilter('ALL');
                  }}
                  className="rc-btn-orange min-h-[44px] px-5 rounded-xl text-xs sm:text-sm font-bold"
                >
                  Reset Filters
                </button>
                <button
                  type="button"
                  onClick={onImportForSystem}
                  className="rc-cta-cyan min-h-[44px] px-5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
                >
                  <FolderPlus className="w-4 h-4" />
                  Import ROMs
                </button>
              </div>
            </section>
          ) : (
            <div className="space-y-6">
              {azGroupedSections.map(([groupLabel, entries], groupIdx) => {
                const isOrangeGroup = groupIdx % 2 === 0;
                return (
                  <section key={groupLabel} className="space-y-3.5">
                    <div className="flex items-center gap-3">
                      <div
                        className={`min-w-[44px] h-[38px] px-3 rounded-xl flex items-center justify-center text-base font-bold font-mono shrink-0 ${
                          isOrangeGroup
                            ? 'rc-btn-orange'
                            : 'rc-cta-cyan'
                        }`}
                      >
                        {groupLabel}
                      </div>
                      <div className="rc-divider-dual flex-1" />
                      <span
                        className={`text-xs font-mono font-bold tabular-nums whitespace-nowrap shrink-0 ${
                          isOrangeGroup ? 'text-[#ffaa52]' : 'text-[#85e4ff]'
                        }`}
                      >
                        {entries.length}{' '}
                        {entries.length === 1 ? 'Title' : 'Titles'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
                      {entries.map((entry, idx) =>
                        renderTitleCard(entry, idx + groupIdx, true),
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* === PER-SYSTEM VIEW === */
        <div className="space-y-4">
          {/* Symmetrical Top System Navigation Row */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={onBackToSystems}
              className="min-h-[44px] retro-card-glass rounded-xl px-2.5 py-1.5 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-[#ffbe78] hover:text-white"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              Systems
            </button>
            <button
              type="button"
              onClick={() => stepSystem(-1)}
              aria-label="Previous system"
              className="min-h-[44px] retro-card-glass rounded-xl px-2.5 py-1.5 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-slate-100 hover:text-[#ffbe78]"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => stepSystem(1)}
              aria-label="Next system"
              className="min-h-[44px] rc-card-orange rounded-xl px-2.5 py-1.5 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-slate-100 hover:text-[#85e4ff]"
            >
              Next
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </div>

          {/* Symmetric Full A–Z Game List Launcher Card */}
          <button
            type="button"
            onClick={() => {
              setCatalogMode('all_az');
              setExpandedKey(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="w-full retro-panel-orange rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left group cursor-pointer hover:brightness-105 transition-all"
          >
            <div className="space-y-1">
              <div className="text-xs font-mono font-bold tracking-[0.14em] uppercase text-[#85e4ff] tabular-nums">
                {azAvailableSystems.length} Systems · {allLibraryTitles.length}{' '}
                Playable Games
              </div>
              <div className="text-lg sm:text-xl font-bold text-white group-hover:text-[#ffbe78] transition-colors">
                Browse Full A–Z Game List
              </div>
              <p className="text-xs text-[#d2e0f5]">
                Search every game across all consoles in alphabetical order with A–Z letter jump filters.
              </p>
            </div>
            <span className="rc-btn-orange min-h-[44px] px-5 py-2 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0">
              <BookOpen className="w-4 h-4" />
              Open A–Z List
            </span>
          </button>

          {/* Centered System & Connected Emulator Card */}
          <section className="retro-panel rounded-2xl p-5 text-center space-y-3.5">
            <div className="flex flex-col items-center gap-2.5">
              {!systemImgFailed && (
                <div className="h-[88px] w-[160px] rounded-xl artwork-stage-3d border border-[#24d2ff]/60 flex items-center justify-center p-2.5">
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

              <div className="space-y-1">
                <div className="text-xs font-mono font-bold text-[#ffaa52] tabular-nums">
                  {system.manufacturer} · {system.releaseYear} · System{' '}
                  {selectedIndex + 1}/{activeSystems.length}
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-snug">
                  {system.fullName}
                </h1>
                <div className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold pt-0.5 text-[#85e4ff]">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{connectedCore.displayName} · Online Play</span>
                </div>
              </div>
            </div>

            <div className="rc-divider-dual max-w-xs mx-auto" />

            {/* Symmetric 2-Column Utility Buttons */}
            <div className="grid grid-cols-2 gap-2.5 max-w-md mx-auto">
              <button
                type="button"
                onClick={onImportForSystem}
                className="min-h-[44px] retro-btn-gold inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-bold rounded-xl"
              >
                <FolderPlus className="w-4 h-4 shrink-0" />
                Import ROMs
              </button>

              <button
                type="button"
                onClick={() => setEmulatorDetailsOpen((v) => !v)}
                aria-expanded={emulatorDetailsOpen}
                className="min-h-[44px] retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-bold text-[#ffbe78] rounded-xl"
              >
                <span>{emulatorDetailsOpen ? 'Hide Specs' : 'Core Specs'}</span>
                {emulatorDetailsOpen ? (
                  <ChevronUp className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" />
                )}
              </button>
            </div>

            {/* Expandable Emulator & System-Specific Specs */}
            {emulatorDetailsOpen && (
              <div className="pt-3 border-t border-white/15 space-y-2.5 text-center max-w-xl mx-auto">
                <p className="text-xs text-slate-200 leading-relaxed">
                  {system.summary}
                </p>
                <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                  <div className="retro-panel-deep rounded-xl p-2.5 space-y-0.5">
                    <div className="text-slate-400">Formats</div>
                    <div className="font-mono font-bold text-[#ffbe78] break-words">
                      {connectedCore.supportedExtensions.join(', ')}
                    </div>
                  </div>
                  <div className="retro-panel-deep rounded-xl p-2.5 space-y-0.5">
                    <div className="text-slate-400">Folders</div>
                    <div className="font-mono font-bold text-[#85e4ff] break-words">
                      /{system.folderAliases.slice(0, 3).join(', /')}
                    </div>
                  </div>
                </div>

                {system.id === SystemId.NES && (
                  <button
                    type="button"
                    onClick={onLaunchDiagnosticCore}
                    className="min-h-[40px] w-full retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#ffbe78] rounded-lg"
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
                          <ShieldAlert className="w-3.5 h-3.5 text-[#ffaa52]" />
                          <span className="text-[#ffaa52]">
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
                      <div className="divide-y divide-white/10 rounded-lg bg-[#040e26] border-2 border-[#ff8c24]/60">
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
                      className="min-h-[40px] w-full retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#ffaa52]" />
                      {biosBusy ? 'Validating...' : 'Import PlayStation BIOS'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* === ONLINE TITLES GRID === */}
          <section className="space-y-3.5">
            <div className="text-center space-y-2.5">
              <h2 className="text-lg sm:text-xl font-bold text-white">
                {system.shortName}{' '}
                <span className="text-[#ffaa52]">Online Titles</span> (
                {allTitles.length})
              </h2>

              {allTitles.length > 4 && (
                <label className="relative block max-w-xl mx-auto">
                  <Search className="w-4 h-4 text-[#ffaa52] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search ${system.shortName} titles...`}
                    className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm text-center text-white retro-panel-deep rounded-xl focus:outline-none focus:border-[#38d6ff]"
                  />
                </label>
              )}
            </div>

            {onlineError && (
              <div className="p-3 rounded-xl bg-amber-950/80 border-2 border-[#ff8c24] text-xs text-center text-orange-100">
                {onlineError}
              </div>
            )}

            {(catalogLoading || onlineLoading) &&
            visibleTitles.length === 0 ? (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-[236px] rounded-2xl retro-card-glass animate-pulse"
                  />
                ))}
              </div>
            ) : visibleTitles.length === 0 ? (
              <div className="retro-panel rounded-2xl p-6 text-center space-y-3">
                <p className="text-sm text-slate-200 leading-relaxed">
                  {searchQuery
                    ? `No ${system.shortName} titles match "${searchQuery}".`
                    : `No online titles found for ${system.shortName} yet. You can import your own ROM files using the Import button above.`}
                </p>
                <button
                  type="button"
                  onClick={onImportForSystem}
                  className="min-h-[44px] rc-btn-orange inline-flex items-center justify-center gap-2 px-5 py-2 text-sm font-bold rounded-full"
                >
                  <FolderPlus className="w-4 h-4" />
                  Import ROMs
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
                {visibleTitles.map((entry, idx) =>
                  renderTitleCard(entry, idx, false),
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
