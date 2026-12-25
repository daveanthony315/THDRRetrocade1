import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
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
import { isCoreRunnable } from '../emulation/emulatorCore';

type ShelfMode = 'arcade' | 'favorites' | 'recent' | 'collections';

interface PocketCabinetShelfProps {
  games: GameEntry[];
  loading: boolean;
  onOpenSystemPage: (systemId: SystemId) => void;
  onLaunchGame?: (game: GameEntry) => void;
  onToggleFavorite?: (game: GameEntry) => Promise<void>;
  onOpenSettings?: () => void;
  onLockAllOfflineVault?: () => Promise<void>;
  vaultLockProgress?: { done: number; total: number; label: string } | null;
}

const SYSTEM_ACCENT_CLASSES = [
  'rc-card-accent-cayenne',
  'rc-card-accent-cyan',
  'rc-card-accent-purple',
  'rc-card-accent-cyan',
] as const;

export function PocketCabinetShelf({
  games,
  loading,
  onOpenSystemPage,
  onLaunchGame,
  onToggleFavorite,
  onOpenSettings,
  onLockAllOfflineVault,
  vaultLockProgress,
}: PocketCabinetShelfProps) {
  const [shelfMode, setShelfMode] = useState<ShelfMode>('arcade');
  const [selectedFamily, setSelectedFamily] = useState<SystemFamilyId | 'ALL'>(
    'ALL',
  );
  const [emuItems, setEmuItems] = useState<EmuDeckHomebrewItem[]>([]);
  const [failedSystemImages, setFailedSystemImages] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    let active = true;
    void fetchEmuDeckCatalog(false)
      .then((res) => {
        if (active) setEmuItems(res.items);
      })
      .catch(() => {
        // Offline — continue cleanly with local IndexedDB titles
      });
    return () => {
      active = false;
    };
  }, []);

  // Deduplicated count of unique playable titles (installed offline + online vault) per system
  const titleCountBySystem = useMemo(() => {
    const counts: Record<SystemId, { total: number; installed: number }> =
      {} as Record<SystemId, { total: number; installed: number }>;

    for (const sys of SYSTEM_CATALOG) {
      const owned = games.filter((g) => g.systemId === sys.id);
      const seenKeys = new Set<string>();
      const seenHashes = new Set<string>();
      let uniqueOwned = 0;
      for (const g of owned) {
        const tKey = normalizeGameTitleKey(g.title || g.fileName);
        if (seenHashes.has(g.sha256) || (tKey && seenKeys.has(tKey))) {
          continue;
        }
        seenHashes.add(g.sha256);
        if (tKey) seenKeys.add(tKey);
        uniqueOwned += 1;
      }
      let extraVault = 0;
      for (const item of emuItems) {
        if (item.systemId !== sys.id) continue;
        const tKey = normalizeGameTitleKey(item.title || item.fileName);
        if (
          (item.sha256 && seenHashes.has(item.sha256)) ||
          (tKey && seenKeys.has(tKey))
        ) {
          continue;
        }
        if (item.sha256) seenHashes.add(item.sha256);
        if (tKey) seenKeys.add(tKey);
        extraVault += 1;
      }
      counts[sys.id] = {
        installed: uniqueOwned,
        total: uniqueOwned + extraVault,
      };
    }
    return counts;
  }, [games, emuItems]);

  // Remove absent systems: only show systems with an active playable core AND at least 1 available title
  const availableSystems = useMemo(
    () =>
      SYSTEM_CATALOG.filter(
        (sys) =>
          isCoreRunnable(sys.id) &&
          (titleCountBySystem[sys.id]?.total ?? 0) > 0,
      ),
    [titleCountBySystem],
  );

  // Only show family tabs that actually contain available systems
  const availableFamilies = useMemo(
    () =>
      SYSTEM_FAMILIES.filter((family) =>
        availableSystems.some((sys) => sys.family === family.id),
      ),
    [availableSystems],
  );

  // Reset selected family if it no longer has available systems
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
        (sum, sys) => sum + (titleCountBySystem[sys.id]?.total ?? 0),
        0,
      ),
    [availableSystems, titleCountBySystem],
  );

  const totalOfflineInstalled = useMemo(
    () =>
      availableSystems.reduce(
        (sum, sys) => sum + (titleCountBySystem[sys.id]?.installed ?? 0),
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

  const allVaultLocked =
    emuItems.length > 0 && totalOfflineInstalled >= totalUniqueTitles;

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-56 rounded-2xl retro-panel animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div
              key={n}
              className="h-[192px] rounded-2xl retro-panel animate-pulse"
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
    const counts = titleCountBySystem[sys.id] ?? {
      total: 0,
      installed: 0,
    };
    const allOffline = counts.total > 0 && counts.installed >= counts.total;
    const imgFailed = failedSystemImages.has(sys.id);
    const accentClass =
      SYSTEM_ACCENT_CLASSES[index % SYSTEM_ACCENT_CLASSES.length];

    return (
      <button
        key={sys.id}
        type="button"
        onClick={() => onOpenSystemPage(sys.id)}
        aria-label={`Open ${sys.fullName} (${counts.total} titles)`}
        className={`group retro-card-glass ${accentClass} rounded-2xl overflow-hidden flex flex-col text-center cursor-pointer active:scale-[0.98] transition-transform`}
      >
        {/* Recessed Neon Hardware Artwork Stage */}
        <div className="rc-system-card-stage relative h-[112px] w-full flex items-center justify-center p-3 overflow-hidden">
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
            <span className="text-sm font-bold text-[#8cfff5] px-2">
              {sys.shortName}
            </span>
          )}
        </div>

        {/* Centered Metadata Footer */}
        <div className="rc-system-card-footer w-full px-2.5 py-2.5 border-t flex flex-col items-center justify-between gap-1 flex-1">
          <div className="text-sm sm:text-base font-bold text-white group-hover:text-[#8cfff5] leading-tight line-clamp-1 w-full">
            {sys.shortName}
          </div>
          <div className="text-[11px] font-mono text-[#75f7ef] font-semibold tabular-nums">
            {counts.total} {counts.total === 1 ? 'Title' : 'Titles'}
          </div>
          <div className="inline-flex items-center justify-center gap-1 text-[10px] font-bold">
            {allOffline ? (
              <>
                <CheckCircle2 className="w-3 h-3 text-emerald-300 shrink-0" />
                <span className="text-emerald-300">Offline Ready</span>
              </>
            ) : counts.installed > 0 ? (
              <>
                <CheckCircle2 className="w-3 h-3 text-emerald-300 shrink-0" />
                <span className="text-emerald-300">
                  {counts.installed} Offline · Online
                </span>
              </>
            ) : (
              <>
                <Globe className="w-3 h-3 text-sky-300 shrink-0" />
                <span className="text-sky-300">Play Online</span>
              </>
            )}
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
          <p className="text-xs sm:text-sm text-[#c4bdd8] max-w-md mx-auto">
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
        {items.map((game) => {
          const sys = SYSTEM_BY_ID[game.systemId];
          return (
            <div
              key={game.id}
              className="retro-card-glass rc-card-accent-cyan rounded-2xl p-2.5 sm:p-3 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-16 h-12 sm:w-20 sm:h-14 rounded-xl artwork-stage-3d border border-fuchsia-400/35 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                  {game.customCoverDataUrl ? (
                    <img
                      src={game.customCoverDataUrl}
                      alt={game.title}
                      className="max-h-full max-w-full object-contain artwork-sharp"
                    />
                  ) : (
                    <span className="text-[10px] font-mono font-bold text-[#75f7ef]">
                      {sys.shortName}
                    </span>
                  )}
                </div>

                <div className="min-w-0 text-left">
                  <div className="text-sm sm:text-base font-bold text-white truncate">
                    {game.title}
                  </div>
                  <div className="text-[11px] font-mono text-[#75f7ef] truncate">
                    {sys.fullName}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={() => void onToggleFavorite(game)}
                    aria-label={
                      game.favorite
                        ? `Remove ${game.title} from favorites`
                        : `Add ${game.title} to favorites`
                    }
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 border border-fuchsia-400/40 inline-flex items-center justify-center text-fuchsia-200 hover:border-[#00f0ff] hover:text-[#00f0ff] transition-colors"
                  >
                    <Heart
                      className={`w-4 h-4 ${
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
                    className="rc-cta-cyan min-w-[44px] min-h-[40px] px-3.5 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-bold whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current shrink-0" />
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
            className="w-52 sm:w-64 h-8 sm:h-10 -mb-2 drop-shadow-[0_0_12px_rgba(196,74,255,0.75)]"
            fill="none"
          >
            <path
              d="M12 36 L108 8 L156 20"
              stroke="#d946ef"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M148 22 C156 10 172 8 184 12 L212 12 C226 8 240 16 244 29 C246 36 239 40 232 37 L220 31 L176 31 L164 37 C157 40 146 34 148 22 Z"
              fill="rgba(26, 11, 52, 0.9)"
              stroke="#c058ff"
              strokeWidth="2.8"
            />
            <path
              d="M172 19 V27 M168 23 H176"
              stroke="#00f0ff"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <circle cx="218" cy="20" r="2.2" fill="#00f0ff" />
            <circle cx="225" cy="25" r="2.2" fill="#ff5722" />
            <circle cx="211" cy="25" r="2.2" fill="#c058ff" />
          </svg>
          <h1 className="rc-wordmark tracking-tight">
            THDR <span>RETROCADE</span>
          </h1>
        </div>

        {/* Showcase Segmented Sub-Navigation Strip */}
        <div
          role="tablist"
          aria-label="Showcase sections"
          className="relative z-10 rc-subnav-bar rounded-2xl p-1 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1 max-w-3xl mx-auto"
        >
          {(
            [
              ['arcade', 'Classic Arcade', Home],
              ['favorites', `Favorites`, Star],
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
                className={`min-h-[40px] flex-1 px-2.5 sm:px-3 py-1.5 rounded-xl inline-flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all ${
                  active
                    ? 'tab-3d-active'
                    : 'text-[#e9e3ff] hover:text-[#75f7ef] hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}

          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Settings"
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl inline-flex items-center justify-center text-[#e9e3ff] hover:text-[#00f0ff] hover:bg-white/5 transition-colors shrink-0"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Centered Headline, Clean Unboxed Live Totals & Glowing Cyan Primary CTA */}
        <div className="relative z-10 space-y-2 pt-1">
          <div className="rc-classic-title text-2xl sm:text-4xl uppercase leading-none">
            CLASSIC ARCADE
          </div>

          <div className="text-xs sm:text-sm font-mono font-bold tracking-[0.14em] uppercase text-[#e9e3ff] tabular-nums">
            {availableSystems.length}{' '}
            {availableSystems.length === 1 ? 'SYSTEM' : 'SYSTEMS'} ·{' '}
            {totalUniqueTitles}{' '}
            {totalUniqueTitles === 1 ? 'TITLE' : 'TITLES'}
            {totalOfflineInstalled > 0
              ? ` · ${totalOfflineInstalled} OFFLINE`
              : ''}
          </div>

          <p className="text-xs sm:text-sm text-[#d6cff0] max-w-md mx-auto">
            Play your favorite retro games offline or online.
          </p>

          {onLockAllOfflineVault && !allVaultLocked && emuItems.length > 0 ? (
            <div className="pt-1.5 flex justify-center">
              <button
                type="button"
                disabled={Boolean(vaultLockProgress)}
                onClick={() => void onLockAllOfflineVault()}
                className="rc-cta-cyan min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 text-xs sm:text-sm font-bold rounded-full disabled:opacity-70 tabular-nums whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span>
                  {vaultLockProgress
                    ? `Syncing ${vaultLockProgress.done}/${vaultLockProgress.total}...`
                    : `Sync All ${emuItems.length} Titles Offline`}
                </span>
              </button>
            </div>
          ) : allVaultLocked ? (
            <div className="pt-1 inline-flex items-center justify-center gap-1.5 text-xs font-mono font-bold text-[#75f7ef]">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>All {totalOfflineInstalled} Titles Ready Offline</span>
            </div>
          ) : null}
        </div>
      </section>

      {/* Active Sub-View Content */}
      {shelfMode === 'favorites' ? (
        renderShowcaseGameList(
          favoriteGames,
          'No Favorite Titles Yet',
          'Tap the star on any game in your systems library to pin it here for instant one-tap launch.',
        )
      ) : shelfMode === 'recent' ? (
        renderShowcaseGameList(
          recentGames,
          'No Recently Played Titles',
          'Launch any classic console or arcade title and your recent sessions will appear right here.',
        )
      ) : shelfMode === 'collections' ? (
        <div className="space-y-5">
          {availableFamilies.map((family) => {
            const familySystems = availableSystems.filter(
              (sys) => sys.family === family.id,
            );
            const familyTitles = familySystems.reduce(
              (sum, sys) => sum + (titleCountBySystem[sys.id]?.total ?? 0),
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
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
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
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
              {visibleSystems.map((sys, idx) => renderSystemCard(sys, idx))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
