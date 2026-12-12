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
                className="expand-card snap-center relative shrink-0 w-[340px] sm:w-[520px] lg:flex-[3.2] lg:w-auto min-w-[330px] h-[360px] rounded-xl overflow-hidden border-2 bg-[#090D22] flex flex-col justify-between shadow-2xl"
              >
                {!imgFailed && (
                  <img
                    src={system.imagePath}
                    alt={`${system.fullName} hardware`}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => new Set(prev).add(system.id))
                    }
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-50"
                  />
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06091A] via-[#090D22]/82 to-[#090D22]/45" />

                <div className="relative z-10 flex-1 p-5 flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div
                        className="text-xs font-mono font-bold tabular-nums"
                        style={{ color: system.accentHex }}
                      >
                        {system.manufacturer} · {system.releaseYear} · {count}{' '}
                        {count === 1 ? 'title' : 'titles'}
                      </div>
                      <h2 className="mt-1 text-2xl sm:text-3xl font-bold text-white">
                        {system.fullName}
                      </h2>
                    </div>
                    <span className="text-xs font-mono font-semibold text-amber-200 tabular-nums whitespace-nowrap">
                      {idx + 1} / {SYSTEM_CATALOG.length}
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-3 border-t border-white/20 text-xs">
                      <div>
                        <span className="text-slate-300">Formats: </span>
                        <span className="font-mono text-amber-200">
                          {system.extensions.join(' ')}
                        </span>
                      </div>
                      {system.biosRequired && (
                        <div>
                          {hasPsxBios ? (
                            <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Verified BIOS
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              BIOS Required
                            </span>
                          )}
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
                          Open {system.shortName}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onCreateHomebrewSample(system.id)}
                          className="retro-btn-cobalt px-3 py-2 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          Add Sample
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => stepSystem(1)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0"
                      >
                        Next
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          }

          // Collapsed Crisp-Outlined Console Card
          return (
            <button
              key={system.id}
              ref={(node) => {
                cardRefs.current[system.id] = node;
              }}
              type="button"
              onClick={() => setExpandedIndex(idx)}
              className="expand-card snap-start group relative shrink-0 w-[130px] lg:flex-[0.65] lg:w-auto min-w-[116px] h-[360px] rounded-xl overflow-hidden retro-card-glass cursor-pointer flex flex-col items-center justify-between p-3 transition-colors"
            >
              {!imgFailed && (
                <img
                  src={system.imagePath}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-55 group-hover:opacity-80 transition-opacity duration-200"
                />
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06091A]/95 via-[#090D22]/65 to-[#090D22]/75" />

              <span
                className="relative z-10 text-xs font-mono font-bold tabular-nums"
                style={{ color: system.accentHex }}
              >
                {system.releaseYear}
              </span>

              <span className="relative z-10 flex-1 flex items-center justify-center my-2 overflow-hidden">
                <span className="text-sm font-bold text-white group-hover:text-amber-300 truncate [writing-mode:vertical-rl] rotate-180 tracking-wider">
                  {system.shortName}
                </span>
              </span>

              <span className="relative z-10 text-xs font-mono font-bold text-white tabular-nums whitespace-nowrap">
                {count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
