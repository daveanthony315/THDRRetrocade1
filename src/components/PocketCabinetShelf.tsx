import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cpu,
  Download,
  FolderPlus,
  Info,
  Play,
  RotateCw,
  Search,
  Star,
} from 'lucide-react';
import {
  formatBytes,
  formatPlayTime,
  GameEntry,
  SYSTEM_BY_ID,
  SYSTEM_CATALOG,
  SystemId,
} from '../domain/game';
import { ImportOptions } from '../data/gameRepository';
import {
  downloadEmuDeckItemForImport,
  EmuDeckHomebrewItem,
  fetchEmuDeckCatalog,
  getEmuDeckFileUrl,
} from '../data/emudeckHomebrew';
import {
  ArcadeControl,
  ControlBinding,
  useLiveControllerInput,
} from '../input/controllerInput';
import { BoxInspectMode, PhysicalGameBox } from './PhysicalGameBox';
import { PWAInstallButton } from './PWAInstallButton';
import { isCoreRunnable } from '../emulation/emulatorCore';

interface PocketCabinetShelfProps {
  games: GameEntry[];
  loading: boolean;
  bindings: ControlBinding[];
  selectedSystemFilter: SystemId | 'ALL';
  onChangeSystemFilter: (filter: SystemId | 'ALL') => void;
  favoritesOnly: boolean;
  onToggleFavoritesOnly: () => void;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  totalStorageBytes: number;
  githubRepoLabel: string;
  onOpenGithubTab: () => void;
  onOpenEmuDeckTab: () => void;
  onOpenSystemPage?: (systemId: SystemId) => void;
  onImportFilesClick: () => void;
  onImportRemoteFile: (file: File, options?: ImportOptions) => Promise<GameEntry | null>;
  onStockSampleShelf: () => Promise<void>;
  onLaunchDiagnosticStandalone: () => void;
  onLaunchGame: (game: GameEntry) => void;
  onInspectGame: (gameId: string) => void;
  onToggleFavorite: (game: GameEntry) => Promise<void>;
  modalActive: boolean;
}

const ARCADE_MURAL_PATH =
  '/assets/aistudio/Gemini_Generated_Image_kbbz5ekbbz5ekbbz_3226272a.jpeg';

interface SystemRetroTheme {
  stripeColor: string;
  glowRgba: string;
  muralPosition: string;
}

function getSystemRetroTheme(systemId: SystemId): SystemRetroTheme {
  switch (systemId) {
    case SystemId.NES:
      return {
        stripeColor: '#EF4444',
        glowRgba: 'rgba(239, 68, 68, 0.34)',
        muralPosition: '48% 82%',
      };
    case SystemId.SNES:
      return {
        stripeColor: '#38BDF8',
        glowRgba: 'rgba(56, 189, 248, 0.34)',
        muralPosition: '82% 84%',
      };
    case SystemId.GENESIS:
      return {
        stripeColor: '#FACC15',
        glowRgba: 'rgba(250, 204, 21, 0.36)',
        muralPosition: '82% 16%',
      };
    case SystemId.GAMEBOY:
      return {
        stripeColor: '#22C55E',
        glowRgba: 'rgba(34, 197, 94, 0.34)',
        muralPosition: '44% 16%',
      };
    case SystemId.PLAYSTATION:
      return {
        stripeColor: '#38BDF8',
        glowRgba: 'rgba(56, 189, 248, 0.34)',
        muralPosition: '15% 54%',
      };
    case SystemId.ARCADE:
    default:
      return {
        stripeColor: '#F97316',
        glowRgba: 'rgba(249, 115, 22, 0.36)',
        muralPosition: '88% 46%',
      };
  }
}

interface ExpandableShelfProps<T> {
  title: string;
  countLabel: string;
  items: T[];
  previewCount?: number;
  defaultOpen?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  renderItem: (item: T, visibleItems: T[], idx: number) => React.ReactNode;
}

function ExpandableShelfSection<T>({
  title,
  countLabel,
  items,
  previewCount = 4,
  defaultOpen = true,
  actionLabel,
  onAction,
  renderItem,
}: ExpandableShelfProps<T>) {
  const [sectionOpen, setSectionOpen] = useState(defaultOpen);
  const [expandedAll, setExpandedAll] = useState(false);

  const hasMore = items.length > previewCount;
  const visibleItems = expandedAll ? items : items.slice(0, previewCount);

  return (
    <section className="space-y-3 bg-transparent">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setSectionOpen((prev) => !prev)}
          aria-expanded={sectionOpen}
          className="group inline-flex items-center gap-2 text-left min-h-[40px] pr-2"
        >
          <span className="retro-btn-cobalt w-7 h-7 rounded-md inline-flex items-center justify-center text-amber-300 shrink-0">
            {sectionOpen ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </span>
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-white group-hover:text-amber-200 transition-colors drop-shadow-[0_2px_4px_rgba(0,0,0,0.92)]">
            {title}
          </h2>
          <span className="text-xs font-mono text-amber-300/90 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.92)]">
            {countLabel}
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {sectionOpen && hasMore && (
            <button
              type="button"
              onClick={() => setExpandedAll((prev) => !prev)}
              className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-200 rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
            >
              {expandedAll ? (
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
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="min-h-[38px] text-xs font-semibold text-sky-300 hover:text-amber-200 transition-colors inline-flex items-center gap-1 px-2 whitespace-nowrap shrink-0"
            >
              {actionLabel}
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {sectionOpen && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 bg-transparent">
          {visibleItems.map((item, idx) => renderItem(item, visibleItems, idx))}
        </div>
      )}
    </section>
  );
}

export function PocketCabinetShelf({
  games,
  loading,
  bindings,
  selectedSystemFilter,
  onChangeSystemFilter,
  favoritesOnly,
  onToggleFavoritesOnly,
  searchQuery,
  onChangeSearchQuery,
  totalStorageBytes,
  githubRepoLabel,
  onOpenGithubTab,
  onOpenEmuDeckTab,
  onOpenSystemPage,
  onImportFilesClick,
  onImportRemoteFile,
  onStockSampleShelf,
  onLaunchDiagnosticStandalone,
  onLaunchGame,
  onInspectGame,
  onToggleFavorite,
  modalActive,
}: PocketCabinetShelfProps) {
  // EmuDeck Homebrew Pack live swimlanes
  const [emuItems, setEmuItems] = useState<EmuDeckHomebrewItem[]>([]);
  const [emuLoading, setEmuLoading] = useState(true);
  const [busyEmuId, setBusyEmuId] = useState<string | null>(null);
  const [importedEmuIds, setImportedEmuIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    void fetchEmuDeckCatalog(false)
      .then((res) => {
        if (active) setEmuItems(res.items);
      })
      .catch(() => {
        // Offline or unreachable — gracefully rely on local offline shelf
      })
      .finally(() => {
        if (active) setEmuLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return games.filter((g) => {
      if (selectedSystemFilter !== 'ALL' && g.systemId !== selectedSystemFilter) {
        return false;
      }
      if (favoritesOnly && !g.favorite) return false;
      if (q) {
        const sysName = SYSTEM_BY_ID[g.systemId].fullName.toLowerCase();
        return (
          g.title.toLowerCase().includes(q) ||
          g.fileName.toLowerCase().includes(q) ||
          sysName.includes(q)
        );
      }
      return true;
    });
  }, [games, selectedSystemFilter, favoritesOnly, searchQuery]);

  const filteredEmuItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return emuItems.filter((item) => {
      if (
        selectedSystemFilter !== 'ALL' &&
        item.systemId !== selectedSystemFilter
      ) {
        return false;
      }
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.folderLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [emuItems, selectedSystemFilter, searchQuery]);

  const continueGames = useMemo(() => {
    return games
      .filter(
        (g) =>
          g.lastPlayedAt !== null &&
          (selectedSystemFilter === 'ALL' ||
            g.systemId === selectedSystemFilter),
      )
      .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
      .slice(0, 8);
  }, [games, selectedSystemFilter]);

  const recentIds = useMemo(
    () => new Set(continueGames.slice(0, 3).map((g) => g.id)),
    [continueGames],
  );

  // Featured Billboard target: either an owned shelved game OR a live EmuDeck spotlight title
  const [selectedShelfId, setSelectedShelfId] = useState<string | null>(null);
  const [selectedEmuId, setSelectedEmuId] = useState<string | null>(null);
  const [heroSource, setHeroSource] = useState<'shelf' | 'emudeck'>('shelf');
  const [show3DStage, setShow3DStage] = useState(false);
  const [boxMode, setBoxMode] = useState<BoxInspectMode>('front');
  const [clickingIn, setClickingIn] = useState(false);
  const [stockingShelf, setStockingShelf] = useState(false);

  const clickInTimerRef = useRef<number | null>(null);

  const selectedShelfIndex = useMemo(() => {
    if (filteredGames.length === 0) return -1;
    const idx = filteredGames.findIndex((g) => g.id === selectedShelfId);
    return idx >= 0 ? idx : 0;
  }, [filteredGames, selectedShelfId]);

  const selectedShelfGame =
    selectedShelfIndex >= 0 ? filteredGames[selectedShelfIndex] : null;

  const selectedEmuItem = useMemo(() => {
    if (filteredEmuItems.length === 0) return null;
    if (selectedEmuId) {
      const found = filteredEmuItems.find((i) => i.id === selectedEmuId);
      if (found) return found;
    }
    return (
      filteredEmuItems.find((i) => i.artworkPath && i.folder === 'snes') ||
      filteredEmuItems.find((i) => i.artworkPath) ||
      filteredEmuItems[0]
    );
  }, [filteredEmuItems, selectedEmuId]);

  useEffect(() => {
    if (selectedShelfGame && selectedShelfGame.id !== selectedShelfId) {
      setSelectedShelfId(selectedShelfGame.id);
    }
  }, [selectedShelfGame, selectedShelfId]);

  // If shelf becomes non-empty after importing, spotlight the newly shelved game
  const prevGameCountRef = useRef(games.length);
  useEffect(() => {
    if (games.length > prevGameCountRef.current && games[0]) {
      setSelectedShelfId(games[0].id);
      setHeroSource('shelf');
    }
    prevGameCountRef.current = games.length;
  }, [games]);

  useEffect(() => {
    return () => {
      if (clickInTimerRef.current) window.clearTimeout(clickInTimerRef.current);
    };
  }, []);

  const selectShelfByOffset = useCallback(
    (delta: number) => {
      if (filteredGames.length === 0 || clickingIn) return;
      const base = selectedShelfIndex >= 0 ? selectedShelfIndex : 0;
      const nextIdx =
        (base + delta + filteredGames.length) % filteredGames.length;
      setSelectedShelfId(filteredGames[nextIdx].id);
      setHeroSource('shelf');
      setBoxMode('front');
    },
    [filteredGames, selectedShelfIndex, clickingIn],
  );

  const triggerClickInLaunch = useCallback(
    (game: GameEntry) => {
      if (clickingIn) return;
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (reducedMotion) {
        onLaunchGame(game);
        return;
      }

      setShow3DStage(true);
      setBoxMode('open');
      setClickingIn(true);
      clickInTimerRef.current = window.setTimeout(() => {
        setClickingIn(false);
        setBoxMode('front');
        onLaunchGame(game);
      }, 480);
    },
    [clickingIn, onLaunchGame],
  );

  const findInstalledGameForEmu = useCallback(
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

  const handleImportEmuItem = useCallback(
    async (item: EmuDeckHomebrewItem) => {
      setBusyEmuId(item.id);
      try {
        const { file, options } = await downloadEmuDeckItemForImport(item);
        await onImportRemoteFile(file, options);
        setImportedEmuIds((prev) => new Set(prev).add(item.id));
      } finally {
        setBusyEmuId(null);
      }
    },
    [onImportRemoteFile],
  );

  const handlePlayEmuItem = useCallback(
    async (item: EmuDeckHomebrewItem) => {
      const existing = findInstalledGameForEmu(item);
      if (existing) {
        triggerClickInLaunch(existing);
        return;
      }
      setBusyEmuId(item.id);
      try {
        const { file, options } = await downloadEmuDeckItemForImport(item);
        const entry = await onImportRemoteFile(file, options);
        setImportedEmuIds((prev) => new Set(prev).add(item.id));
        if (entry && isCoreRunnable(item.systemId)) {
          triggerClickInLaunch(entry);
        }
      } finally {
        setBusyEmuId(null);
      }
    },
    [findInstalledGameForEmu, onImportRemoteFile, triggerClickInLaunch],
  );

  // Live Keyboard & Gamepad Shelf Shortcuts
  const { pressedControls } = useLiveControllerInput(bindings, !modalActive);
  const prevPadRef = useRef<Set<ArcadeControl>>(new Set());

  useEffect(() => {
    if (modalActive || !selectedShelfGame) return;

    const prev = prevPadRef.current;
    const justPressed = (ctrl: ArcadeControl) =>
      pressedControls.has(ctrl) && !prev.has(ctrl);

    if (justPressed(ArcadeControl.DPAD_LEFT)) {
      selectShelfByOffset(-1);
    } else if (justPressed(ArcadeControl.DPAD_RIGHT)) {
      selectShelfByOffset(1);
    } else if (justPressed(ArcadeControl.BUTTON_Y)) {
      setShow3DStage(true);
      setBoxMode((m) => (m === 'back' ? 'front' : 'back'));
    } else if (justPressed(ArcadeControl.BUTTON_X)) {
      setShow3DStage(true);
      setBoxMode((m) => (m === 'open' ? 'front' : 'open'));
    } else if (
      justPressed(ArcadeControl.BUTTON_A) ||
      justPressed(ArcadeControl.START)
    ) {
      triggerClickInLaunch(selectedShelfGame);
    }

    prevPadRef.current = new Set(pressedControls);
  }, [
    pressedControls,
    modalActive,
    selectedShelfGame,
    selectShelfByOffset,
    triggerClickInLaunch,
  ]);

  useEffect(() => {
    if (modalActive || !selectedShelfGame) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        setShow3DStage(true);
        setBoxMode((m) => (m === 'back' ? 'front' : 'back'));
      } else if (e.key === 'o' || e.key === 'O') {
        setShow3DStage(true);
        setBoxMode((m) => (m === 'open' ? 'front' : 'open'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalActive, selectedShelfGame]);

  const handleStockShelf = async () => {
    setStockingShelf(true);
    try {
      await onStockSampleShelf();
    } finally {
      setStockingShelf(false);
    }
  };

  // Curated Netflix Swimlane slices from EmuDeck Homebrew Pack
  const emuNintendoRow = useMemo(
    () =>
      filteredEmuItems.filter(
        (i) => i.folder === 'snes' || i.folder === 'nes',
      ),
    [filteredEmuItems],
  );
  const emuSegaRow = useMemo(
    () =>
      filteredEmuItems.filter(
        (i) =>
          i.folder === 'genesis' ||
          i.folder === 'mastersystem' ||
          i.folder === 'gamegear',
      ),
    [filteredEmuItems],
  );
  const emuHandheldRow = useMemo(
    () =>
      filteredEmuItems.filter(
        (i) => i.folder === 'gba' || i.folder === 'gbc' || i.folder === 'gb',
      ),
    [filteredEmuItems],
  );

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-[340px] rounded-2xl retro-panel animate-pulse" />
        <div className="flex gap-3 overflow-hidden">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="h-[180px] w-[260px] shrink-0 rounded-xl retro-panel animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  // Decide what the Cinematic Billboard spotlights
  const spotlightShelfGame =
    heroSource === 'shelf' && selectedShelfGame
      ? selectedShelfGame
      : !selectedEmuItem
        ? selectedShelfGame
        : null;
  const spotlightEmuItem = !spotlightShelfGame ? selectedEmuItem : null;

  const activeShelfSystem = spotlightShelfGame
    ? SYSTEM_BY_ID[spotlightShelfGame.systemId]
    : null;
  const activeShelfTheme = spotlightShelfGame
    ? getSystemRetroTheme(spotlightShelfGame.systemId)
    : null;
  const isInstantContinue = spotlightShelfGame
    ? recentIds.has(spotlightShelfGame.id)
    : false;

  const renderShelfCard = (game: GameEntry, rowGames: GameEntry[], idx: number) => {
    const sys = SYSTEM_BY_ID[game.systemId];
    const theme = getSystemRetroTheme(game.systemId);
    const runnable = isCoreRunnable(game.systemId);
    const isExpanded =
      heroSource === 'shelf' && selectedShelfGame?.id === game.id;
    const isRecent = recentIds.has(game.id);
    const cardArtwork =
      game.lastSaveThumbnail || game.customCoverDataUrl || ARCADE_MURAL_PATH;
    const isPixelFallback = !game.customCoverDataUrl && !game.lastSaveThumbnail;
    const nextGame = rowGames[(idx + 1) % rowGames.length];

    if (isExpanded) {
      return (
        <article
          key={game.id}
          style={{
            borderColor: theme.stripeColor,
            boxShadow: `0 0 0 1px rgba(5,8,22,0.95), 0 14px 32px ${theme.glowRgba}`,
          }}
          className="expand-card sm:col-span-2 relative w-full min-h-[212px] rounded-xl overflow-hidden border-2 bg-[#090D22] flex flex-col justify-between"
        >
          <img
            src={cardArtwork}
            alt={`${game.title} artwork`}
            referrerPolicy="no-referrer"
            style={
              isPixelFallback
                ? { objectPosition: theme.muralPosition }
                : undefined
            }
            className={`pointer-events-none absolute inset-0 w-full h-full ${
              game.customCoverDataUrl ? 'object-contain bg-[#070B1E] p-3' : 'object-cover'
            } opacity-55 ${isPixelFallback ? 'pixel-art' : ''}`}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06091A] via-[#090D22]/82 to-[#090D22]/45" />

          <div className="relative z-10 flex-1 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-xs font-mono font-bold tabular-nums"
                  style={{ color: theme.stripeColor }}
                >
                  {sys.shortName}
                  {isRecent ? ' · Continue' : ''} · {formatBytes(game.sizeBytes)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void onToggleFavorite(game)}
                    aria-label={
                      game.favorite ? 'Remove from favorites' : 'Add to favorites'
                    }
                    className={`p-1.5 rounded-md border transition-colors ${
                      game.favorite
                        ? 'bg-amber-400/25 border-amber-400 text-amber-200'
                        : 'bg-[#090D22]/85 border-white/30 text-slate-200 hover:border-amber-300'
                    }`}
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${game.favorite ? 'fill-current' : ''}`}
                    />
                  </button>
                </div>
              </div>
              <h3 className="text-lg font-bold text-white leading-snug truncate">
                {game.title}
              </h3>
              <p className="text-xs text-slate-200 line-clamp-1">
                {game.notes || game.headerInfo.details}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/20">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={clickingIn}
                  onClick={() => triggerClickInLaunch(game)}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-md disabled:opacity-60 whitespace-nowrap shrink-0 ${
                    runnable ? 'retro-btn-gold' : 'retro-btn-cobalt text-white'
                  }`}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {clickingIn
                    ? 'Loading...'
                    : runnable
                      ? isRecent
                        ? 'Continue'
                        : 'Play'
                      : 'Core Info'}
                </button>
                <button
                  type="button"
                  onClick={() => onInspectGame(game.id)}
                  className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white rounded-md whitespace-nowrap shrink-0"
                >
                  <Info className="w-3.5 h-3.5" />
                  Details
                </button>
              </div>

              {rowGames.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedShelfId(nextGame.id);
                    setHeroSource('shelf');
                    setBoxMode('front');
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0"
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

    // Simple, High-Contrast Outlined Game Card with Direct 1-Click Play
    return (
      <article
        key={game.id}
        className="expand-card group relative w-full h-[212px] rounded-xl overflow-hidden retro-card-glass text-left flex flex-col justify-between transition-all"
      >
        <button
          type="button"
          onClick={() => {
            setSelectedShelfId(game.id);
            setHeroSource('shelf');
            setBoxMode('front');
          }}
          aria-label={`Expand ${game.title} (${sys.shortName})`}
          className="relative flex-1 w-full bg-[#070B1E] overflow-hidden block cursor-pointer"
        >
          <img
            src={cardArtwork}
            alt={`${game.title} box artwork`}
            referrerPolicy="no-referrer"
            style={
              isPixelFallback
                ? { objectPosition: theme.muralPosition }
                : undefined
            }
            className={`w-full h-full ${
              game.customCoverDataUrl ? 'object-contain p-2' : 'object-cover'
            } group-hover:scale-[1.03] transition-transform duration-200 ${
              isPixelFallback ? 'pixel-art' : ''
            }`}
          />
          {game.favorite && (
            <Star className="w-4 h-4 text-amber-300 fill-current absolute top-2 right-2 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" />
          )}
        </button>

        <div className="px-3 py-2 bg-[#0A102B] border-t border-white/20 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedShelfId(game.id);
              setHeroSource('shelf');
              setBoxMode('front');
            }}
            className="min-w-0 flex-1 text-left cursor-pointer space-y-0.5"
          >
            <div className="text-sm font-bold text-white group-hover:text-amber-200 leading-tight truncate">
              {game.title}
            </div>
            <div
              className="text-[11px] font-mono font-semibold truncate"
              style={{ color: theme.stripeColor }}
            >
              {sys.shortName}
            </div>
          </button>

          <button
            type="button"
            disabled={clickingIn}
            onClick={() => triggerClickInLaunch(game)}
            className={`min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0 disabled:opacity-60 ${
              runnable ? 'retro-btn-gold' : 'retro-btn-cobalt text-slate-100'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {runnable ? (isRecent ? 'Continue' : 'Play') : 'Info'}
          </button>
        </div>
      </article>
    );
  };

  const renderEmuCard = (
    item: EmuDeckHomebrewItem,
    rowItems: EmuDeckHomebrewItem[],
    idx: number,
  ) => {
    const theme = getSystemRetroTheme(item.systemId);
    const runnable = isCoreRunnable(item.systemId);
    const installedGame = findInstalledGameForEmu(item);
    const isExpanded =
      heroSource === 'emudeck' && selectedEmuItem?.id === item.id;
    const isBusy = busyEmuId === item.id;
    const isImported = Boolean(installedGame) || importedEmuIds.has(item.id);
    const artSrc = item.artworkPath
      ? getEmuDeckFileUrl(item.artworkPath)
      : ARCADE_MURAL_PATH;
    const nextItem = rowItems[(idx + 1) % rowItems.length];

    if (isExpanded) {
      return (
        <article
          key={item.id}
          style={{
            borderColor: theme.stripeColor,
            boxShadow: `0 0 0 1px rgba(5,8,22,0.95), 0 14px 32px ${theme.glowRgba}`,
          }}
          className="expand-card sm:col-span-2 relative w-full min-h-[212px] rounded-xl overflow-hidden border-2 bg-[#090D22] flex flex-col justify-between"
        >
          <img
            src={artSrc}
            alt={`${item.title} artwork`}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 w-full h-full object-contain bg-[#070B1E] p-3 opacity-55"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06091A] via-[#090D22]/82 to-[#090D22]/45" />

          <div className="relative z-10 flex-1 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div
                className="text-xs font-mono font-bold tabular-nums"
                style={{ color: theme.stripeColor }}
              >
                {item.folderLabel} · {formatBytes(item.sizeBytes)}
                {isImported ? ' · Offline' : ''}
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
                      disabled={isBusy || clickingIn}
                      onClick={() => void handlePlayEmuItem(item)}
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
                        onClick={() => void handleImportEmuItem(item)}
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
                    onClick={() => void handleImportEmuItem(item)}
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
                        {isBusy ? 'Adding...' : 'Add to Shelf'}
                      </>
                    )}
                  </button>
                )}
              </div>

              {rowItems.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEmuId(nextItem.id);
                    setHeroSource('emudeck');
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0"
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
        className="expand-card group relative w-full h-[212px] rounded-xl overflow-hidden retro-card-glass text-left flex flex-col justify-between transition-all"
      >
        <button
          type="button"
          onClick={() => {
            setSelectedEmuId(item.id);
            setHeroSource('emudeck');
          }}
          aria-label={`Expand ${item.title} (${item.folderLabel})`}
          className="relative flex-1 w-full bg-[#070B1E] overflow-hidden flex items-center justify-center p-2 cursor-pointer"
        >
          <img
            src={artSrc}
            alt={`${item.title} cover art`}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="max-h-full max-w-full object-contain group-hover:scale-[1.03] transition-transform duration-200"
          />
        </button>

        <div className="px-3 py-2 bg-[#0A102B] border-t border-white/20 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedEmuId(item.id);
              setHeroSource('emudeck');
            }}
            className="min-w-0 flex-1 text-left cursor-pointer space-y-0.5"
          >
            <div className="text-sm font-bold text-white group-hover:text-amber-200 leading-tight truncate">
              {item.title}
            </div>
            <div className="text-[11px] font-mono font-semibold tabular-nums truncate">
              <span style={{ color: theme.stripeColor }}>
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
              disabled={isBusy || clickingIn}
              onClick={() => void handlePlayEmuItem(item)}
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
              onClick={() => void handleImportEmuItem(item)}
              className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-amber-200 rounded-md whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              {isBusy ? '...' : 'Save'}
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* === 1. NETFLIX-STYLE CINEMATIC BILLBOARD HERO === */}
      <section className="relative rounded-2xl overflow-hidden border-2 border-amber-400/55 bg-[#090D22]/85 backdrop-blur-md shadow-[0_18px_48px_rgba(4,6,18,0.8)] min-h-[340px] lg:min-h-[395px] flex items-stretch">
        {/* Full-bleed Billboard Artwork Backdrop */}
        {spotlightShelfGame ? (
          <img
            src={
              spotlightShelfGame.lastSaveThumbnail ||
              spotlightShelfGame.customCoverDataUrl ||
              ARCADE_MURAL_PATH
            }
            alt={`${spotlightShelfGame.title} featured banner`}
            referrerPolicy="no-referrer"
            style={
              !spotlightShelfGame.customCoverDataUrl &&
              !spotlightShelfGame.lastSaveThumbnail &&
              activeShelfTheme
                ? { objectPosition: activeShelfTheme.muralPosition }
                : undefined
            }
            className={`pointer-events-none absolute inset-0 w-full h-full ${
              spotlightShelfGame.customCoverDataUrl
                ? 'object-contain object-right pr-6 sm:pr-12 py-6 opacity-90'
                : 'object-cover opacity-80 pixel-art'
            }`}
          />
        ) : spotlightEmuItem ? (
          <img
            src={
              spotlightEmuItem.artworkPath
                ? getEmuDeckFileUrl(spotlightEmuItem.artworkPath)
                : ARCADE_MURAL_PATH
            }
            alt={`${spotlightEmuItem.title} featured artwork`}
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 w-full h-full object-contain object-right pr-6 sm:pr-14 py-6 opacity-90"
          />
        ) : (
          <img
            src={ARCADE_MURAL_PATH}
            alt="Classic Arcade 16-bit retro pixel mural"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-80 pixel-art"
          />
        )}

        {/* Measured Netflix Left-to-Right & Bottom Contrast Scrim */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(6, 9, 26, 0.96) 0%, rgba(9, 13, 34, 0.84) 44%, rgba(9, 13, 34, 0.25) 78%, rgba(9, 13, 34, 0.45) 100%)',
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06091A]/90 via-transparent to-[#090D22]/35" />

        {/* Billboard Content Grid */}
        <div className="relative z-10 w-full p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Billboard Info & Primary Actions */}
          <div className="lg:col-span-7 space-y-4">
            {spotlightShelfGame && activeShelfSystem ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-semibold text-amber-300 tabular-nums">
                  <span>{activeShelfSystem.fullName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(spotlightShelfGame.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Play time {formatPlayTime(spotlightShelfGame.playTimeSeconds ?? 0)}
                  </span>
                </div>

                <h1 className="text-[clamp(1.85rem,3.4vw,3.1rem)] font-bold leading-[1.06] tracking-tight text-white [text-wrap:balance] drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)]">
                  {spotlightShelfGame.title}
                </h1>

                <p className="text-sm text-slate-200 max-w-xl leading-relaxed line-clamp-2 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                  {spotlightShelfGame.notes || spotlightShelfGame.headerInfo.details}
                </p>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={clickingIn}
                    onClick={() => triggerClickInLaunch(spotlightShelfGame)}
                    className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 ${
                      isCoreRunnable(spotlightShelfGame.systemId)
                        ? 'retro-btn-gold'
                        : 'retro-btn-cobalt text-white'
                    }`}
                  >
                    <Play className="w-4 h-4 fill-current" />
                    {clickingIn
                      ? 'Clicking In...'
                      : isCoreRunnable(spotlightShelfGame.systemId)
                        ? isInstantContinue
                          ? 'Continue'
                          : 'Play'
                        : 'Core Info'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onInspectGame(spotlightShelfGame.id)}
                    className="retro-btn-cobalt inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Info className="w-4 h-4 text-sky-300" />
                    More Info
                  </button>

                  <button
                    type="button"
                    onClick={() => setShow3DStage((prev) => !prev)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      show3DStage
                        ? 'bg-sky-400/25 border-sky-300/70 text-sky-100'
                        : 'retro-btn-cobalt text-slate-100'
                    }`}
                  >
                    <Box className="w-4 h-4 text-amber-300" />
                    {show3DStage ? 'Hide 3D Case' : 'Inspect 3D Case'}
                  </button>
                </div>
              </>
            ) : spotlightEmuItem ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-semibold text-amber-300 tabular-nums">
                  <span>Pulled Homebrew Spotlight</span>
                  <span aria-hidden="true">·</span>
                  <span>{spotlightEmuItem.folderLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(spotlightEmuItem.sizeBytes)}</span>
                </div>

                <h1 className="text-[clamp(1.85rem,3.4vw,3.1rem)] font-bold leading-[1.06] tracking-tight text-white [text-wrap:balance] drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)]">
                  {spotlightEmuItem.title}
                </h1>

                <p className="text-sm text-slate-200 max-w-xl leading-relaxed drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                  Pulled legal homebrew ROM ready offline with original cover art. Launch runnable NES titles directly or save any console pack to your private offline shelf.
                </p>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {isCoreRunnable(spotlightEmuItem.systemId) ? (
                    <button
                      type="button"
                      disabled={busyEmuId === spotlightEmuItem.id || clickingIn}
                      onClick={() => void handlePlayEmuItem(spotlightEmuItem)}
                      className="retro-btn-gold inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      {busyEmuId === spotlightEmuItem.id
                        ? 'Starting...'
                        : 'Play Now'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyEmuId === spotlightEmuItem.id}
                      onClick={() => void handleImportEmuItem(spotlightEmuItem)}
                      className="retro-btn-gold inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="w-4 h-4" />
                      {busyEmuId === spotlightEmuItem.id
                        ? 'Adding to Shelf...'
                        : Boolean(findInstalledGameForEmu(spotlightEmuItem)) ||
                            importedEmuIds.has(spotlightEmuItem.id)
                          ? 'On Shelf'
                          : 'Add to Shelf'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onOpenEmuDeckTab}
                    className="retro-btn-cobalt inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Browse Full Pack
                    <ArrowRight className="w-4 h-4 text-amber-300" />
                  </button>

                  {games.length === 0 && (
                    <button
                      type="button"
                      disabled={stockingShelf}
                      onClick={() => void handleStockShelf()}
                      className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-amber-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Cpu className="w-4 h-4 text-sky-300" />
                      {stockingShelf ? 'Stocking...' : 'Stock 6 Sample Boxes'}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="text-xs font-mono font-semibold text-amber-300">
                  Classic Arcade · Offline Retro Shelf
                </div>
                <h1 className="text-[clamp(1.85rem,3.4vw,3.1rem)] font-bold leading-[1.06] tracking-tight text-white [text-wrap:balance]">
                  Your personal offline retro arcade, styled for instant play.
                </h1>
                <p className="text-sm text-slate-200 max-w-xl leading-relaxed">
                  Import your own ROM backups, browse curated public-domain homebrew packs with real box art, and play offline anytime.
                </p>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onImportFilesClick}
                    className="retro-btn-gold inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-md whitespace-nowrap shrink-0"
                  >
                    <FolderPlus className="w-4 h-4" />
                    Import ROMs
                  </button>
                  <button
                    type="button"
                    disabled={stockingShelf}
                    onClick={() => void handleStockShelf()}
                    className="retro-btn-cobalt inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white rounded-md whitespace-nowrap shrink-0"
                  >
                    <Cpu className="w-4 h-4 text-sky-300" />
                    {stockingShelf ? 'Stocking...' : 'Stock Sample Shelf'}
                  </button>
                  <button
                    type="button"
                    onClick={onLaunchDiagnosticStandalone}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Diagnostic Core
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Right Billboard Slot: Interactive 3D Physical Game Box + Flip/Open Controls */}
          {spotlightShelfGame && show3DStage && (
            <div className="lg:col-span-5 retro-panel-deep rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-amber-300">
                  3D Physical Case
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setBoxMode((m) => (m === 'back' ? 'front' : 'back'))
                    }
                    className="retro-btn-cobalt inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-100 rounded"
                  >
                    <RotateCw className="w-3 h-3" />
                    {boxMode === 'back' ? 'Front' : 'Flip'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBoxMode((m) => (m === 'open' ? 'front' : 'open'))
                    }
                    className="retro-btn-cobalt inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-100 rounded"
                  >
                    <BookOpen className="w-3 h-3" />
                    {boxMode === 'open' ? 'Close' : 'Open'}
                  </button>
                </div>
              </div>

              <PhysicalGameBox
                game={spotlightShelfGame}
                mode={boxMode}
                clickingIn={clickingIn}
                onToggleFlip={() =>
                  setBoxMode((m) => (m === 'back' ? 'front' : 'back'))
                }
                onToggleOpen={() =>
                  setBoxMode((m) => (m === 'open' ? 'front' : 'open'))
                }
              />
            </div>
          )}
        </div>
      </section>

      {/* === 2. COMPACT FLOATING FILTER & SEARCH BAR === */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Filter rows by console"
          className="flex flex-wrap items-center gap-1 p-1 retro-panel-deep rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedSystemFilter === 'ALL'}
            onClick={() => onChangeSystemFilter('ALL')}
            className={`px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              selectedSystemFilter === 'ALL'
                ? 'bg-amber-400 text-[#090D22]'
                : 'text-slate-200 hover:text-amber-200'
            }`}
          >
            All Consoles
          </button>
          {SYSTEM_CATALOG.map((sys) => {
            const count = games.filter((g) => g.systemId === sys.id).length;
            const active = selectedSystemFilter === sys.id;
            return (
              <button
                key={sys.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeSystemFilter(sys.id)}
                className={`px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? 'bg-amber-400 text-[#090D22]'
                    : 'text-slate-200 hover:text-amber-200'
                }`}
              >
                {sys.shortName}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-amber-300/80 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder="Search games & homebrew..."
              aria-label="Search library and homebrew"
              className="w-full pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-slate-300/75 retro-panel-deep rounded-lg focus:border-amber-400"
            />
          </div>

          <button
            type="button"
            onClick={onToggleFavoritesOnly}
            aria-pressed={favoritesOnly}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              favoritesOnly
                ? 'bg-amber-400/25 border-amber-400/70 text-amber-200 backdrop-blur-md'
                : 'retro-panel-deep text-slate-200 hover:text-amber-200'
            }`}
          >
            <Star
              className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`}
            />
            My List
          </button>

          {selectedSystemFilter !== 'ALL' && onOpenSystemPage && (
            <button
              type="button"
              onClick={() => onOpenSystemPage(selectedSystemFilter)}
              className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-200 rounded-lg whitespace-nowrap shrink-0"
            >
              <Cpu className="w-3.5 h-3.5 text-amber-300" />
              Open {SYSTEM_BY_ID[selectedSystemFilter].shortName} Page
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          <PWAInstallButton compact />

          <div className="hidden 2xl:flex items-center gap-2 text-xs font-mono text-slate-200 retro-panel-deep px-2.5 py-1.5 rounded-lg tabular-nums">
            <span>{games.length} shelved</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(totalStorageBytes)}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onOpenGithubTab}
              className="text-sky-300 hover:text-sky-200"
            >
              {githubRepoLabel}
            </button>
          </div>
        </div>
      </div>

      {/* === 3. CLICKABLE EXPANDABLE SHELVES (ZERO HORIZONTAL SCROLLBARS) === */}
      <div className="space-y-7 bg-transparent">
        {/* ROW A: Continue Playing */}
        {continueGames.length > 0 && !favoritesOnly && searchQuery.trim() === '' && (
          <ExpandableShelfSection
            title="Continue Playing"
            countLabel={`${continueGames.length} recent`}
            items={continueGames}
            previewCount={4}
            renderItem={(game, visible, idx) =>
              renderShelfCard(game, visible, idx)
            }
          />
        )}

        {/* ROW B: My Offline Shelf */}
        {filteredGames.length > 0 && (
          <ExpandableShelfSection
            title={favoritesOnly ? 'My Favorites List' : 'My Offline Shelf'}
            countLabel={`${filteredGames.length} ${
              filteredGames.length === 1 ? 'title' : 'titles'
            }`}
            items={filteredGames}
            previewCount={4}
            actionLabel="Import ROMs"
            onAction={onImportFilesClick}
            renderItem={(game, visible, idx) =>
              renderShelfCard(game, visible, idx)
            }
          />
        )}

        {/* ROW C: EmuDeck SNES & NES Homebrew Spotlight */}
        {!favoritesOnly && emuNintendoRow.length > 0 && (
          <ExpandableShelfSection
            title={
              selectedSystemFilter !== 'ALL'
                ? `${SYSTEM_BY_ID[selectedSystemFilter].shortName} Free Homebrew`
                : 'SNES & NES Homebrew Spotlight'
            }
            countLabel={`${emuNintendoRow.length} free titles`}
            items={emuNintendoRow}
            previewCount={4}
            actionLabel="Explore All"
            onAction={onOpenEmuDeckTab}
            renderItem={(item, visible, idx) =>
              renderEmuCard(item, visible, idx)
            }
          />
        )}

        {/* ROW D: EmuDeck Sega Genesis, Master System & Game Gear */}
        {!favoritesOnly && emuSegaRow.length > 0 && (
          <ExpandableShelfSection
            title={
              selectedSystemFilter !== 'ALL'
                ? `${SYSTEM_BY_ID[selectedSystemFilter].shortName} Free Homebrew`
                : 'Sega Genesis, Master System & Game Gear Pack'
            }
            countLabel={`${emuSegaRow.length} free titles`}
            items={emuSegaRow}
            previewCount={4}
            actionLabel="Explore All"
            onAction={onOpenEmuDeckTab}
            renderItem={(item, visible, idx) =>
              renderEmuCard(item, visible, idx)
            }
          />
        )}

        {/* ROW E: EmuDeck Game Boy, GBC & GBA Handhelds */}
        {!favoritesOnly && emuHandheldRow.length > 0 && (
          <ExpandableShelfSection
            title={
              selectedSystemFilter !== 'ALL'
                ? `${SYSTEM_BY_ID[selectedSystemFilter].shortName} Free Homebrew`
                : 'Game Boy, GBC & GBA Handheld Collection'
            }
            countLabel={`${emuHandheldRow.length} free titles`}
            items={emuHandheldRow}
            previewCount={4}
            actionLabel="Explore All"
            onAction={onOpenEmuDeckTab}
            renderItem={(item, visible, idx) =>
              renderEmuCard(item, visible, idx)
            }
          />
        )}

        {/* Loading skeleton for EmuDeck rows on cold start */}
        {emuLoading && filteredGames.length === 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-[212px] w-full rounded-xl retro-panel animate-pulse"
              />
            ))}
          </div>
        )}

        {/* Empty filter fallback */}
        {!emuLoading &&
          filteredGames.length === 0 &&
          filteredEmuItems.length === 0 && (
            <div className="retro-panel rounded-xl p-8 text-center space-y-2.5">
              <p className="text-sm text-slate-200">
                No games matched your current filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  onChangeSystemFilter('ALL');
                  if (favoritesOnly) onToggleFavoritesOnly();
                  onChangeSearchQuery('');
                }}
                className="px-3.5 py-1.5 text-xs font-bold text-amber-300 hover:text-amber-200"
              >
                Reset Filters
              </button>
            </div>
          )}
      </div>
    </div>
  );
}
