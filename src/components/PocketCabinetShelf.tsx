import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Globe, Lock } from 'lucide-react';
import {
  GameEntry,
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

interface PocketCabinetShelfProps {
  games: GameEntry[];
  loading: boolean;
  onOpenSystemPage: (systemId: SystemId) => void;
  onLockAllOfflineVault?: () => Promise<void>;
  vaultLockProgress?: { done: number; total: number; label: string } | null;
}

export function PocketCabinetShelf({
  games,
  loading,
  onOpenSystemPage,
  onLockAllOfflineVault,
  vaultLockProgress,
}: PocketCabinetShelfProps) {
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

  const allVaultLocked =
    emuItems.length > 0 && totalOfflineInstalled >= totalUniqueTitles;

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="h-24 rounded-xl retro-panel animate-pulse" />
        <div className="grid grid-cols-2 gap-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-[192px] rounded-xl retro-panel animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* THDR RetroCade brand hero — live library totals, no fabricated catalog data */}
      <section className="rc-hero text-left space-y-3">
        <div className="relative z-10 space-y-2">
          <div className="rc-eyebrow">Classic gaming · modern experience</div>
          <h1 className="rc-wordmark">THDR <span>RETROCADE</span></h1>
          <p className="max-w-[290px] text-xs sm:text-sm text-slate-100/90 leading-relaxed">
            Your classic game collection, organized in one offline-ready arcade.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="rounded-full border border-cyan-300/40 bg-black/25 px-3 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-100">
              {availableSystems.length} systems
            </span>
            <span className="rounded-full border border-violet-300/40 bg-black/25 px-3 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-violet-100">
              {totalUniqueTitles} titles
            </span>
            <span className="rounded-full border border-orange-300/35 bg-black/25 px-3 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-orange-200">
              {totalOfflineInstalled} offline
            </span>
          </div>
        </div>

        {onLockAllOfflineVault && !allVaultLocked && emuItems.length > 0 && (
          <div className="relative z-10 pt-1 flex justify-start">
            <button
              type="button"
              disabled={Boolean(vaultLockProgress)}
              onClick={() => void onLockAllOfflineVault()}
              className="min-h-[40px] retro-btn-gold inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg disabled:opacity-70 tabular-nums"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {vaultLockProgress
                  ? `Syncing ${vaultLockProgress.done}/${vaultLockProgress.total}...`
                  : `Sync ${emuItems.length} Titles Offline`}
              </span>
            </button>
          </div>
        )}
      </section>

      {/* Symmetrical Category Filter Tabs — Only Active Categories, Zero Scrollbars */}
      {availableFamilies.length > 1 && (
        <div
          role="tablist"
          aria-label="Filter gaming systems by category"
          className={`grid gap-2 ${
            availableFamilies.length + 1 <= 2
              ? 'grid-cols-2'
              : availableFamilies.length + 1 === 3
                ? 'grid-cols-3'
                : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedFamily === 'ALL'}
            onClick={() => setSelectedFamily('ALL')}
            className={`rc-tab min-h-[40px] px-2 py-1.5 rounded-lg text-xs font-bold text-center transition-colors ${
              selectedFamily === 'ALL'
                ? 'bg-[#FACC15] text-[#090D22]'
                : 'bg-[#0A102B]/90 text-slate-100 hover:text-amber-200'
            }`}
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
                className={`rc-tab min-h-[40px] px-2 py-1.5 rounded-lg text-xs font-bold text-center transition-colors truncate ${
                  active
                    ? 'bg-[#FACC15] text-[#090D22]'
                    : 'bg-[#0A102B]/90 text-slate-100 hover:text-amber-200'
                }`}
              >
                {family.label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Condensed 2-Column Side-by-Side Gaming System Cards ONLY */}
      <section aria-label="Gaming systems grid">
        <div className="grid grid-cols-2 gap-3">
          {visibleSystems.map((sys) => {
            const counts = titleCountBySystem[sys.id] ?? {
              total: 0,
              installed: 0,
            };
            const allOffline =
              counts.total > 0 && counts.installed >= counts.total;
            const imgFailed = failedSystemImages.has(sys.id);

            return (
              <button
                key={sys.id}
                type="button"
                onClick={() => onOpenSystemPage(sys.id)}
                aria-label={`Open ${sys.fullName} (${counts.total} titles)`}
                className="group retro-card-glass rounded-xl overflow-hidden flex flex-col text-center cursor-pointer active:scale-[0.98] transition-transform"
              >
                {/* Uniform Original Hardware Artwork Stage */}
                <div className="rc-system-card-stage relative h-[108px] w-full flex items-center justify-center p-3 overflow-hidden">
                  {!imgFailed ? (
                    <img
                      src={sys.imagePath}
                      alt={sys.fullName}
                      loading="lazy"
                      onError={() =>
                        setFailedSystemImages((prev) =>
                          new Set(prev).add(sys.id),
                        )
                      }
                      className="max-h-full max-w-full object-contain group-hover:scale-[1.06] transition-transform duration-200"
                    />
                  ) : (
                    <span className="text-sm font-bold text-amber-300 px-2">
                      {sys.shortName}
                    </span>
                  )}
                </div>

                {/* Symmetrical Centered Metadata Footer */}
                <div className="rc-system-card-footer w-full px-2.5 py-2.5 border-t flex flex-col items-center justify-between gap-1 flex-1">
                  <div className="text-sm font-bold text-white group-hover:text-amber-200 leading-tight line-clamp-1 w-full">
                    {sys.shortName}
                  </div>
                  <div className="text-[11px] font-mono text-amber-300 font-semibold tabular-nums">
                    {counts.total} {counts.total === 1 ? 'Title' : 'Titles'}
                  </div>
                  <div className="inline-flex items-center justify-center gap-1 text-[10px] font-bold">
                    {allOffline ? (
                      <>
                        <CheckCircle2 className="w-3 h-3 text-emerald-300 shrink-0" />
                        <span className="text-emerald-300">Play Offline</span>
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
          })}
        </div>
      </section>
    </div>
  );
}
