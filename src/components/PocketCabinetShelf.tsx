import { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Globe,
  Heart,
  Home,
  Layers,
  Play,
  Settings,
  Star,
} from 'lucide-react';
import {
  GameEntry,
  SYSTEM_BY_ID,
  SYSTEM_CATALOG,
  SYSTEM_FAMILIES,
  SystemFamilyId,
  SystemId,
} from '../domain/game';
import {
  EmuDeckHomebrewItem,
  fetchEmuDeckCatalog,
} from '../data/emudeckHomebrew';
import { normalizeGameTitleKey } from '../data/gameRepository';
import { GitHubRomCatalogItem } from '../data/githubRepo';
import { isCoreRunnable } from '../emulation/emulatorCore';

type ShelfMode = 'arcade' | 'favorites' | 'recent' | 'collections';

interface PocketCabinetShelfProps {
  games: GameEntry[];
  githubItems?: GitHubRomCatalogItem[];
  loading: boolean;
  onOpenSystemPage: (systemId: SystemId) => void;
  onLaunchGame?: (game: GameEntry) => void;
  onToggleFavorite?: (game: GameEntry) => Promise<void>;
  onOpenSettings?: () => void;
}

const SYSTEM_ACCENT_CLASSES = [
  'rc-card-accent-blue',
  'rc-card-accent-orange',
] as const;

export function PocketCabinetShelf({
  games,
  githubItems = [],
  loading,
  onOpenSystemPage,
  onLaunchGame,
  onToggleFavorite,
  onOpenSettings,
}: PocketCabinetShelfProps) {
  const [shelfMode, setShelfMode] = useState<ShelfMode>('arcade');
  const [selectedFamily, setSelectedFamily] = useState<SystemFamilyId | 'ALL'>(
    'ALL',
  );
  const [emuItems, setEmuItems] = useState<EmuDeckHomebrewItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [failedSystemImages, setFailedSystemImages] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    void fetchEmuDeckCatalog(false)
      .then((res) => {
        if (active) setEmuItems(res.items);
      })
      .catch(() => {
        // Network error — keep any user-imported titles visible
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Deduplicated count of unique playable titles per system (online catalog + user imports)
  const titleCountBySystem = useMemo(() => {
    const counts: Record<SystemId, number> = {} as Record<SystemId, number>;

    for (const sys of SYSTEM_CATALOG) {
      const seenKeys = new Set<string>();
      const seenHashes = new Set<string>();
      let total = 0;

      for (const g of games) {
        if (g.systemId !== sys.id) continue;
        const tKey = normalizeGameTitleKey(g.title || g.fileName);
        if (seenHashes.has(g.sha256) || (tKey && seenKeys.has(tKey))) continue;
        seenHashes.add(g.sha256);
        if (tKey) seenKeys.add(tKey);
        total += 1;
      }

      for (const item of emuItems) {
        if (item.systemId !== sys.id) continue;
        const tKey = normalizeGameTitleKey(item.title || item.fileName);
        if (tKey && seenKeys.has(tKey)) continue;
        if (tKey) seenKeys.add(tKey);
        total += 1;
      }

      for (const ghItem of githubItems) {
        if (ghItem.systemId !== sys.id) continue;
        const tKey = normalizeGameTitleKey(ghItem.title || ghItem.fileName);
        if (tKey && seenKeys.has(tKey)) continue;
        if (tKey) seenKeys.add(tKey);
        total += 1;
      }

      counts[sys.id] = total;
    }
    return counts;
  }, [games, emuItems, githubItems]);

  const availableSystems = useMemo(
    () =>
      SYSTEM_CATALOG.filter(
        (sys) =>
          isCoreRunnable(sys.id) && (titleCountBySystem[sys.id] ?? 0) > 0,
      ),
    [titleCountBySystem],
  );

  const availableFamilies = useMemo(
    () =>
      SYSTEM_FAMILIES.filter((family) =>
        availableSystems.some((sys) => sys.family === family.id),
      ),
    [availableSystems],
  );

  useEffect(() => {
    if (
      selectedFamily !== 'ALL' &&
      !availableFamilies.some((f) => f.id === selectedFamily)
    ) {
      setSelectedFamily('ALL');
    }
  }, [availableFamilies, selectedFamily]);

  const totalUniqueTitles = useMemo(
    () =>
      availableSystems.reduce(
        (sum, sys) => sum + (titleCountBySystem[sys.id] ?? 0),
        0,
      ),
    [availableSystems, titleCountBySystem],
  );

  const visibleSystems = useMemo(() => {
    if (selectedFamily === 'ALL') return availableSystems;
    return availableSystems.filter((sys) => sys.family === selectedFamily);
  }, [availableSystems, selectedFamily]);

  const favoriteGames = useMemo(
    () =>
      games
        .filter((g) => g.favorite && isCoreRunnable(g.systemId))
        .sort((a, b) => a.title.localeCompare(b.title)),
    [games],
  );

  const recentGames = useMemo(
    () =>
      games
        .filter(
          (g) =>
            typeof g.lastPlayedAt === 'number' &&
            g.lastPlayedAt > 0 &&
            isCoreRunnable(g.systemId),
        )
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
        .slice(0, 20),
    [games],
  );

  if (loading && catalogLoading) {
    return (
      <div className="space-y-4">
        <div className="h-56 rounded-2xl retro-panel animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div
              key={n}
              className="h-[232px] rounded-2xl retro-panel animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const renderSystemCard = (
    sys: (typeof SYSTEM_CATALOG)[number],
    index: number,
  ) => {
    const count = titleCountBySystem[sys.id] ?? 0;
    const imgFailed = failedSystemImages.has(sys.id);
    const isOrange = index % 2 === 1;
    const accentClass =
      SYSTEM_ACCENT_CLASSES[index % SYSTEM_ACCENT_CLASSES.length];

    return (
      <button
        key={sys.id}
        type="button"
        onClick={() => onOpenSystemPage(sys.id)}
        aria-label={`Open ${sys.fullName} (${count} titles)`}
        className={`group h-full ${isOrange ? 'rc-card-orange' : 'retro-card-glass'} ${accentClass} rounded-2xl overflow-hidden flex flex-col text-center cursor-pointer active:scale-[0.98] transition-transform`}
      >
        {/* Recessed Neon Hardware Artwork Stage */}
        <div className="rc-system-card-stage relative h-[136px] w-full flex items-center justify-center p-3.5 overflow-hidden">
          {!imgFailed ? (
            <img
              src={sys.imagePath}
              alt={sys.fullName}
              loading="lazy"
              onError={() =>
                setFailedSystemImages((prev) => new Set(prev).add(sys.id))
              }
              className="max-h-full max-w-full object-contain artwork-sharp group-hover:scale-[1.06] transition-transform duration-200"
            />
          ) : (
            <span
              className={`text-base font-bold px-2 ${
                isOrange ? 'text-[#ffb466]' : 'text-[#9ce8ff]'
              }`}
            >
              {sys.shortName}
            </span>
          )}
        </div>

        {/* Centered Metadata Footer */}
        <div
          className={`w-full px-3 py-3 border-t flex flex-col items-center justify-between gap-1.5 flex-1 ${
            isOrange
              ? 'rc-system-card-footer-orange'
              : 'rc-system-card-footer'
          }`}
        >
          <div
            className={`text-base sm:text-lg font-bold text-white leading-tight line-clamp-1 w-full transition-colors ${
              isOrange
                ? 'group-hover:text-[#ffab5e]'
                : 'group-hover:text-[#8be4ff]'
            }`}
          >
            {sys.shortName}
          </div>
          <div
            className={`text-xs font-mono font-semibold tabular-nums ${
              isOrange ? 'text-[#ffaa52]' : 'text-[#7be0ff]'
            }`}
          >
            {count} {count === 1 ? 'Title' : 'Titles'}
          </div>
          <div className="inline-flex items-center justify-center gap-1.5 text-[11px] font-bold">
            <Globe
              className={`w-3.5 h-3.5 shrink-0 ${
                isOrange ? 'text-[#7be0ff]' : 'text-[#ff9c3d]'
              }`}
            />
            <span
              className={isOrange ? 'text-[#7be0ff]' : 'text-[#ff9c3d]'}
            >
              Play Online
            </span>
          </div>
        </div>
      </button>
    );
  };

  const renderShowcaseGameList = (
    items: GameEntry[],
    emptyTitle: string,
    emptyBody: string,
  ) => {
    if (items.length === 0) {
      return (
        <section className="retro-panel rounded-2xl p-6 text-center space-y-3">
          <h2 className="text-base font-bold text-white">{emptyTitle}</h2>
          <p className="text-xs sm:text-sm text-[#b3c7e6] max-w-md mx-auto">
            {emptyBody}
          </p>
          <button
            type="button"
            onClick={() => setShelfMode('arcade')}
            className="rc-cta-cyan min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-full text-xs font-bold whitespace-nowrap"
          >
            <Home className="w-3.5 h-3.5 shrink-0" />
            Browse Classic Arcade
          </button>
        </section>
      );
    }

    return (
      <section aria-label={emptyTitle} className="space-y-2.5">
        {items.map((game, idx) => {
          const sys = SYSTEM_BY_ID[game.systemId];
          const isOrange = idx % 2 === 1;
          return (
            <div
              key={game.id}
              className={`${
                isOrange
                  ? 'rc-card-orange rc-card-accent-orange'
                  : 'retro-card-glass rc-card-accent-blue'
              } rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3.5`}
            >
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <div className="w-20 h-[58px] sm:w-24 sm:h-[68px] rounded-xl artwork-stage-3d border border-sky-400/40 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                  {game.customCoverDataUrl ? (
                    <img
                      src={game.customCoverDataUrl}
                      alt={game.title}
                      className="max-h-full max-w-full object-contain artwork-sharp"
                    />
                  ) : (
                    <span className="text-xs font-mono font-bold text-[#75f7ef]">
                      {sys.shortName}
                    </span>
                  )}
                </div>

                <div className="min-w-0 text-left space-y-0.5">
                  <div className="text-base sm:text-lg font-bold text-white truncate">
                    {game.title}
                  </div>
                  <div className="text-xs font-mono text-[#75f7ef] truncate">
                    {sys.fullName}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={() => void onToggleFavorite(game)}
                    aria-label={
                      game.favorite
                        ? `Remove ${game.title} from favorites`
                        : `Add ${game.title} to favorites`
                    }
                    className="min-w-[48px] min-h-[48px] rounded-xl bg-white/5 border border-sky-400/45 inline-flex items-center justify-center text-sky-200 hover:border-[#ff8c24] hover:text-[#ff9c3d] transition-colors"
                  >
                    <Heart
                      className={`w-5 h-5 ${
                        game.favorite
                          ? 'fill-[#ff5722] text-[#ff5722]'
                          : ''
                      }`}
                    />
                  </button>
                )}

                {onLaunchGame && (
                  <button
                    type="button"
                    onClick={() => onLaunchGame(game)}
                    aria-label={`Play ${game.title}`}
                    className={`${
                      idx % 2 === 1 ? 'rc-btn-orange' : 'rc-cta-cyan'
                    } min-w-[52px] min-h-[48px] px-4 rounded-xl inline-flex items-center justify-center gap-1.5 text-sm font-bold whitespace-nowrap`}
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span className="hidden sm:inline">Play</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>
    );
  };

  return (
    <div className="space-y-4">
      {/* THDR RetroCade Neon Showcase Hero */}
      <section className="rc-hero text-center space-y-4">
        {/* Neon Roofline + Gamepad Brand Lockup */}
        <div className="relative z-10 flex flex-col items-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 260 44"
            className="w-52 sm:w-64 h-8 sm:h-10 -mb-2 drop-shadow-[0_0_12px_rgba(0,180,255,0.75)]"
            fill="none"
          >
            <path
              d="M12 36 L108 8 L156 20"
              stroke="#ff7a18"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M148 22 C156 10 172 8 184 12 L212 12 C226 8 240 16 244 29 C246 36 239 40 232 37 L220 31 L176 31 L164 37 C157 40 146 34 148 22 Z"
              fill="rgba(5, 20, 50, 0.92)"
              stroke="#24c4ff"
              strokeWidth="2.8"
            />
            <path
              d="M172 19 V27 M168 23 H176"
              stroke="#ff922b"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <circle cx="218" cy="20" r="2.2" fill="#24d2ff" />
            <circle cx="225" cy="25" r="2.2" fill="#ff6a00" />
            <circle cx="211" cy="25" r="2.2" fill="#ffa94d" />
          </svg>
          <h1 className="rc-wordmark tracking-tight">
            THDR <span>RETROCADE</span>
          </h1>
        </div>

        {/* Showcase Segmented Sub-Navigation Strip */}
        <div className="relative z-10 flex items-center justify-center gap-2 max-w-3xl mx-auto">
          <div
            role="tablist"
            aria-label="Showcase sections"
            className="rc-subnav-bar rounded-2xl p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5 flex-1"
          >
            {(
              [
                ['arcade', 'Classic Arcade', Home],
                ['favorites', 'Favorites', Star],
                ['recent', 'Recently Played', Clock],
                ['collections', 'Collections', Layers],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = shelfMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setShelfMode(id)}
                  className={`min-h-[42px] px-2.5 sm:px-3 py-1.5 rounded-xl inline-flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all ${
                    active
                      ? 'tab-3d-active'
                      : 'text-[#dcecff] hover:text-[#ffab5e] hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Settings"
              className="rc-subnav-bar min-h-[48px] min-w-[48px] px-2.5 rounded-2xl inline-flex items-center justify-center text-[#dcecff] hover:text-[#ff922b] transition-colors shrink-0"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Centered Headline & Clean Live Totals */}
        <div className="relative z-10 space-y-2.5 pt-1 max-w-2xl mx-auto">
          <div className="rc-divider-dual max-w-sm mx-auto" />
          <div className="rc-classic-title text-2xl sm:text-4xl uppercase leading-none">
            CLASSIC <span className="text-[#ff9c3d]">ARCADE</span>
          </div>

          <div className="text-xs sm:text-sm font-mono font-bold tracking-[0.14em] uppercase tabular-nums flex flex-wrap items-center justify-center gap-2">
            <span className="text-[#85e4ff]">
              {availableSystems.length}{' '}
              {availableSystems.length === 1 ? 'SYSTEM' : 'SYSTEMS'}
            </span>
            <span aria-hidden="true" className="text-white/40">
              ·
            </span>
            <span className="text-[#ffaa52]">
              {totalUniqueTitles}{' '}
              {totalUniqueTitles === 1 ? 'TITLE' : 'TITLES'}
            </span>
            <span aria-hidden="true" className="text-white/40">
              ·
            </span>
            <span className="text-[#85e4ff]">ONLINE</span>
          </div>

          <p className="text-xs sm:text-sm text-[#d2e0f5] max-w-md mx-auto">
            Stream and play classic retro console and arcade games online.
          </p>
        </div>
      </section>

      {/* Active Sub-View Content */}
      {shelfMode === 'favorites' ? (
        renderShowcaseGameList(
          favoriteGames,
          'No Favorite Titles Yet',
          'Import a ROM and tap the heart to pin it here for instant launch.',
        )
      ) : shelfMode === 'recent' ? (
        renderShowcaseGameList(
          recentGames,
          'No Recently Played Titles',
          'Launch any imported title and your recent sessions will appear right here.',
        )
      ) : shelfMode === 'collections' ? (
        <div className="space-y-5">
          {availableFamilies.map((family) => {
            const familySystems = availableSystems.filter(
              (sys) => sys.family === family.id,
            );
            const familyTitles = familySystems.reduce(
              (sum, sys) => sum + (titleCountBySystem[sys.id] ?? 0),
              0,
            );
            return (
              <section key={family.id} className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-2 px-1">
                  <h2 className="text-base sm:text-lg font-bold text-white tracking-wide">
                    {family.label}
                  </h2>
                  <span className="text-xs font-mono font-semibold text-[#75f7ef] tabular-nums">
                    {familySystems.length} Systems · {familyTitles} Titles
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
                  {familySystems.map((sys, idx) => renderSystemCard(sys, idx))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          {/* Family Filter Tabs — Electric Cyan Active, Neon Purple Bordered Idle */}
          {availableFamilies.length > 1 && (
            <div
              role="tablist"
              aria-label="Filter gaming systems by category"
              className={`grid gap-2 ${
                availableFamilies.length + 1 <= 2
                  ? 'grid-cols-2'
                  : availableFamilies.length + 1 === 3
                    ? 'grid-cols-3'
                    : 'grid-cols-2 sm:grid-cols-4'
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedFamily === 'ALL'}
                onClick={() => setSelectedFamily('ALL')}
                className="rc-tab min-h-[42px] px-3 py-1.5 rounded-full text-xs font-bold text-center transition-all whitespace-nowrap"
              >
                All ({availableSystems.length})
              </button>

              {availableFamilies.map((family) => {
                const active = selectedFamily === family.id;
                const count = availableSystems.filter(
                  (s) => s.family === family.id,
                ).length;
                return (
                  <button
                    key={family.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedFamily(family.id)}
                    className="rc-tab min-h-[42px] px-3 py-1.5 rounded-full text-xs font-bold text-center transition-all truncate whitespace-nowrap"
                  >
                    {family.label} ({count})
                  </button>
                );
              })}
            </div>
          )}

          {/* System Hardware Cards — 2-Column Mobile, 4-Column Desktop */}
          <section aria-label="Gaming systems grid">
            {visibleSystems.length === 0 && catalogLoading ? (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <div
                    key={n}
                    className="h-[232px] rounded-2xl retro-panel animate-pulse"
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
                {visibleSystems.map((sys, idx) => renderSystemCard(sys, idx))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
