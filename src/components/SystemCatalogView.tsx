import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  ShieldAlert,
} from 'lucide-react';
import {
  BiosEntry,
  GameEntry,
  SYSTEM_CATALOG,
  SystemId,
} from '../domain/game';

interface SystemCatalogViewProps {
  games: GameEntry[];
  biosList: BiosEntry[];
  onSelectSystemLibrary: (systemId: SystemId) => void;
  onImportForSystem: () => void;
  onCreateHomebrewSample: (systemId: SystemId) => Promise<void>;
}

export function SystemCatalogView({
  games,
  biosList,
  onSelectSystemLibrary,
  onImportForSystem,
  onCreateHomebrewSample,
}: SystemCatalogViewProps) {
  const [expandedIndex, setExpandedIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Set<SystemId>>(new Set());
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const hasPsxBios = biosList.some(
    (b) => b.systemId === SystemId.PLAYSTATION && b.status === 'verified',
  );

  const stepSystem = (delta: number) => {
    setExpandedIndex(
      (idx) => (idx + delta + SYSTEM_CATALOG.length) % SYSTEM_CATALOG.length,
    );
  };

  useEffect(() => {
    const activeSys = SYSTEM_CATALOG[expandedIndex];
    if (!activeSys) return;
    const node = cardRefs.current[activeSys.id];
    if (node) {
      node.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [expandedIndex]);

  return (
    <div className="space-y-4">
      {/* Condensed Translucent Header Bar */}
      <div className="retro-panel rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Console Systems Deck
          </h1>
          <p className="mt-0.5 text-xs text-slate-200 max-w-2xl">
            Scroll or click any console card to expand its full artwork, supported ROM formats, and local BIOS status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => stepSystem(-1)}
            aria-label="Expand previous system"
            className="retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>
          <button
            type="button"
            onClick={() => stepSystem(1)}
            aria-label="Expand next system"
            className="retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onImportForSystem}
            className="retro-btn-gold inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Import ROMs
          </button>
        </div>
      </div>

      {/* Transparent Scrollable + Expanding Full-Artwork Console Deck (No Opaque Outer Box) */}
      <div className="flex items-stretch gap-3 overflow-x-auto retro-scrollbar pb-2 bg-transparent snap-x snap-proximity">
        {SYSTEM_CATALOG.map((system, idx) => {
          const count = games.filter((g) => g.systemId === system.id).length;
          const isExpanded = idx === expandedIndex;
          const imgFailed = failedImages.has(system.id);

          if (isExpanded) {
            return (
              <article
                key={system.id}
                ref={(node) => {
                  cardRefs.current[system.id] = node;
                }}
                style={{ borderColor: system.accentHex }}
                className="expand-card snap-center relative shrink-0 w-[340px] sm:w-[540px] lg:flex-[3.4] lg:w-auto min-w-[330px] h-[388px] rounded-xl overflow-hidden border-2 bg-[#090D22]/52 backdrop-blur-sm flex flex-col justify-between shadow-2xl"
              >
                {!imgFailed && (
                  <img
                    src={system.imagePath}
                    alt={`${system.fullName} hardware`}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => new Set(prev).add(system.id))
                    }
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-85"
                  />
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#070B1E]/96 via-[#090D22]/66 to-[#090D22]/28" />

                <div
                  className="relative z-10 h-1.5 w-full"
                  style={{ backgroundColor: system.accentHex }}
                />

                <div className="relative z-10 flex-1 p-5 flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono font-semibold text-amber-300 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                        {system.manufacturer} · {system.releaseYear} · {count}{' '}
                        {count === 1 ? 'title' : 'titles'} shelved
                      </div>
                      <h2 className="mt-0.5 text-2xl sm:text-3xl font-bold text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
                        {system.fullName}
                      </h2>
                    </div>
                    <span className="text-xs font-mono font-semibold text-amber-200 tabular-nums whitespace-nowrap">
                      {idx + 1} / {SYSTEM_CATALOG.length}
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    <p className="text-xs sm:text-sm text-slate-100 leading-relaxed max-w-xl drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                      {system.summary}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3 border-t border-white/[0.16] text-xs">
                      <div>
                        <div className="text-slate-300/80">Architecture</div>
                        <div className="mt-0.5 font-semibold text-white">
                          {system.architecture}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-300/80">Supported Formats</div>
                        <div className="mt-0.5 font-mono text-amber-200">
                          {system.extensions.join(' ')}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-300/80">Libretro Target</div>
                        <div className="mt-0.5 text-slate-100">
                          {system.recommendedCore} ({system.coreLicense})
                        </div>
                      </div>
                      {system.biosRequired && (
                        <div>
                          <div className="text-slate-300/80">Local BIOS Vault</div>
                          <div className="mt-0.5">
                            {hasPsxBios ? (
                              <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Verified 512 KB BIOS
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                User BIOS Required
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectSystemLibrary(system.id)}
                          className="retro-btn-gold inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          Open {system.shortName} Deck
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onCreateHomebrewSample(system.id)}
                          className="retro-btn-cobalt px-3 py-2 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          Add Sample Homebrew
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => stepSystem(1)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0"
                      >
                        Next System
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          }

          // Collapsed Full-Artwork Console Strip — Click to Expand
          return (
            <button
              key={system.id}
              ref={(node) => {
                cardRefs.current[system.id] = node;
              }}
              type="button"
              onClick={() => setExpandedIndex(idx)}
              className="expand-card snap-start group relative shrink-0 w-[132px] lg:flex-[0.65] lg:w-auto min-w-[116px] h-[388px] rounded-xl overflow-hidden retro-card-glass hover:border-amber-400/80 cursor-pointer flex flex-col items-center justify-between p-3 transition-colors"
            >
              {!imgFailed && (
                <img
                  src={system.imagePath}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-75 group-hover:opacity-95 group-hover:scale-[1.03] transition-all duration-200"
                />
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#070B1E]/94 via-[#090D22]/40 to-[#090D22]/60" />

              <div className="relative z-10 flex flex-col items-center gap-1.5 w-full">
                <div
                  className="w-full h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: system.accentHex }}
                />
                <span className="text-[10px] font-mono font-bold text-amber-300 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                  {system.releaseYear}
                </span>
              </div>

              <span className="relative z-10 flex-1 flex items-center justify-center my-2 overflow-hidden">
                <span className="text-sm font-bold text-white group-hover:text-amber-300 truncate [writing-mode:vertical-rl] rotate-180 tracking-wider drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                  {system.shortName}
                </span>
              </span>

              <span className="relative z-10 text-xs font-mono font-bold text-slate-100 tabular-nums whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                {count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
