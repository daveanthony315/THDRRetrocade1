import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cpu,
  Download,
  FolderPlus,
  Info,
  Layers,
  Play,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BiosEntry,
  formatBytes,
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
import { getCoreForSystem, isCoreRunnable } from '../emulation/emulatorCore';

interface SystemCatalogViewProps {
  selectedSystemId: SystemId;
  onSelectSystem: (systemId: SystemId) => void;
  games: GameEntry[];
  biosList: BiosEntry[];
  onLaunchGame: (game: GameEntry) => void;
  onInspectGame: (gameId: string) => void;
  onToggleFavorite: (game: GameEntry) => Promise<void>;
  onImportForSystem: () => void;
  onImportBios: (file: File) => Promise<void>;
  onDeleteBios: (id: string) => Promise<void>;
  onImportRemoteFile: (file: File, options?: ImportOptions) => Promise<GameEntry | null>;
  onCreateHomebrewSample: (systemId: SystemId) => Promise<void>;
  onLaunchDiagnosticCore: () => void;
}

export function SystemCatalogView({
  selectedSystemId,
  onSelectSystem,
  games,
  biosList,
  onLaunchGame,
  onInspectGame,
  onToggleFavorite,
  onImportForSystem,
  onImportBios,
  onDeleteBios,
  onImportRemoteFile,
  onCreateHomebrewSample,
  onLaunchDiagnosticCore,
}: SystemCatalogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [emuItems, setEmuItems] = useState<EmuDeckHomebrewItem[]>([]);
  const [busyEmuId, setBusyEmuId] = useState<string | null>(null);
  const [bulkInstalling, setBulkInstalling] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [importedEmuIds, setImportedEmuIds] = useState<Set<string>>(new Set());
  const [sampleBusy, setSampleBusy] = useState(false);
  const [biosBusy, setBiosBusy] = useState(false);
  const [emulatorDetailsOpen, setEmulatorDetailsOpen] = useState(false);
  const [expandedGameId, setExpandedGameId] = useState<string | null>(null);
  const [showAllGames, setShowAllGames] = useState(false);
  const [homebrewOpen, setHomebrewOpen] = useState(true);
  const [showAllHomebrew, setShowAllHomebrew] = useState(false);
  const [expandedHomebrewId, setExpandedHomebrewId] = useState<string | null>(
    null,
  );
  const biosInputRef = useRef<HTMLInputElement>(null);

  const selectedIndex = useMemo(
    () =>
      Math.max(
        0,
        SYSTEM_CATALOG.findIndex((s) => s.id === selectedSystemId),
      ),
    [selectedSystemId],
  );

  const system = SYSTEM_BY_ID[selectedSystemId] ?? SYSTEM_CATALOG[0];
  const connectedCore = useMemo(
    () => getCoreForSystem(system.id),
    [system.id],
  );
  const coreRunnable = isCoreRunnable(system.id);

  // Reset per-system UI expansion & search when switching gaming system pages
  useEffect(() => {
    setSearchQuery('');
    setExpandedGameId(null);
    setShowAllGames(false);
    setShowAllHomebrew(false);
    setExpandedHomebrewId(null);
    setEmulatorDetailsOpen(false);
  }, [selectedSystemId]);

  // Fetch cached free legal homebrew catalog silently (gracefully ignored offline)
  useEffect(() => {
    let active = true;
    void fetchEmuDeckCatalog(false)
      .then((res) => {
        if (active) setEmuItems(res.items);
      })
      .catch(() => {
        // Offline or backend unavailable — local system games work standalone
      });
    return () => {
      active = false;
    };
  }, []);

  // STRICT ISOLATION: only games belonging to the selected gaming system
  const systemGames = useMemo(
    () => games.filter((g) => g.systemId === system.id),
    [games, system.id],
  );

  const visibleGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return systemGames;
    return systemGames.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.fileName.toLowerCase().includes(q),
    );
  }, [searchQuery, systemGames]);

  // STRICT ISOLATION: only BIOS files belonging to the selected gaming system
  const systemBios = useMemo(
    () => biosList.filter((b) => b.systemId === system.id),
    [biosList, system.id],
  );
  const hasVerifiedBios = systemBios.some((b) => b.status === 'verified');

  // STRICT ISOLATION: only free EmuDeck homebrew matching the selected gaming system
  const systemHomebrew = useMemo(() => {
    const ownedByTitle = new Map<string, GameEntry>();
    const ownedByFileName = new Map<string, GameEntry>();
    for (const g of systemGames) {
      ownedByTitle.set(g.title.trim().toLowerCase(), g);
      ownedByFileName.set(g.fileName.trim().toLowerCase(), g);
    }
    return emuItems
      .filter((item) => item.systemId === system.id)
      .map((item) => {
        const installedGame =
          ownedByTitle.get(item.title.trim().toLowerCase()) ??
          ownedByFileName.get(item.fileName.trim().toLowerCase()) ??
          null;
        return {
          ...item,
          installedGame,
          alreadyInstalled:
            Boolean(installedGame) || importedEmuIds.has(item.id),
        };
      });
  }, [emuItems, importedEmuIds, system.id, systemGames]);

  const stepSystem = (delta: number) => {
    const nextIdx =
      (selectedIndex + delta + SYSTEM_CATALOG.length) % SYSTEM_CATALOG.length;
    onSelectSystem(SYSTEM_CATALOG[nextIdx].id);
  };

  const handleAddSample = async () => {
    setSampleBusy(true);
    try {
      await onCreateHomebrewSample(system.id);
    } finally {
      setSampleBusy(false);
    }
  };

  const handleInstallHomebrew = async (item: EmuDeckHomebrewItem) => {
    setBusyEmuId(item.id);
    try {
      const { file, options } = await downloadEmuDeckItemForImport(item);
      await onImportRemoteFile(file, options);
      setImportedEmuIds((prev) => new Set(prev).add(item.id));
    } finally {
      setBusyEmuId(null);
    }
  };

  const handlePlayHomebrew = async (
    item: EmuDeckHomebrewItem & { installedGame: GameEntry | null },
  ) => {
    if (item.installedGame) {
      onLaunchGame(item.installedGame);
      return;
    }
    setBusyEmuId(item.id);
    try {
      const { file, options } = await downloadEmuDeckItemForImport(item);
      const entry = await onImportRemoteFile(file, options);
      setImportedEmuIds((prev) => new Set(prev).add(item.id));
      if (entry) {
        onLaunchGame(entry);
      }
    } finally {
      setBusyEmuId(null);
    }
  };

  const handleInstallAllHomebrew = async () => {
    const pending = systemHomebrew.filter((i) => !i.alreadyInstalled);
    if (pending.length === 0) return;
    setBulkInstalling({ done: 0, total: pending.length });
    try {
      for (let i = 0; i < pending.length; i++) {
        const item = pending[i];
        setBulkInstalling({ done: i + 1, total: pending.length });
        try {
          const { file, options } = await downloadEmuDeckItemForImport(item);
          await onImportRemoteFile(file, options);
          setImportedEmuIds((prev) => new Set(prev).add(item.id));
        } catch {
          // Continue importing remaining titles if one fails
        }
      }
    } finally {
      setBulkInstalling(null);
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

  const heroImageFailed = failedImages.has(`sys_${system.id}`);
  const displayedGames = showAllGames ? visibleGames : visibleGames.slice(0, 8);
  const displayedHomebrew = showAllHomebrew
    ? systemHomebrew
    : systemHomebrew.slice(0, 4);
  const uninstalledHomebrewCount = systemHomebrew.filter(
    (i) => !i.alreadyInstalled,
  ).length;

  return (
    <div className="space-y-5">
      {/* Wrapping System Switcher — Zero Horizontal Scrollbars */}
      <div className="retro-panel rounded-xl px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Select gaming system"
          className="flex flex-wrap items-center gap-1.5"
        >
          {SYSTEM_CATALOG.map((entry) => {
            const active = entry.id === system.id;
            const entryCount = games.filter(
              (g) => g.systemId === entry.id,
            ).length;
            return (
              <button
                key={entry.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onSelectSystem(entry.id)}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 tabular-nums border-2 ${
                  active
                    ? 'bg-amber-400 text-[#090D22] border-amber-300'
                    : 'bg-[#0A102B] text-slate-200 border-slate-300/25 hover:border-amber-400/70 hover:text-amber-200'
                }`}
              >
                {entry.shortName}
                {entryCount > 0 ? ` (${entryCount})` : ''}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
          <span className="text-xs font-mono text-slate-300 tabular-nums">
            System {selectedIndex + 1} / {SYSTEM_CATALOG.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepSystem(-1)}
              aria-label="Previous system"
              className="min-h-[40px] retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-100 rounded-md whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => stepSystem(1)}
              aria-label="Next system"
              className="min-h-[40px] retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-100 rounded-md whitespace-nowrap shrink-0"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Focused Single-System Header + Connected Emulator Panel */}
      <section
        style={{ borderColor: system.accentHex }}
        className="relative rounded-xl overflow-hidden border-2 bg-[#090D22] shadow-2xl"
      >
        {!heroImageFailed && (
          <img
            src={system.imagePath}
            alt={`${system.fullName} console`}
            referrerPolicy="no-referrer"
            onError={() =>
              setFailedImages((prev) => new Set(prev).add(`sys_${system.id}`))
            }
            className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-35"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#070B1E]/96 via-[#090D22]/90 to-[#090D22]/82" />

        <div className="relative z-10 p-5 sm:p-6 space-y-5">
          {/* Selected System Identity + Primary Actions */}
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div
                className="text-xs font-mono font-bold tabular-nums"
                style={{ color: system.accentHex }}
              >
                {system.manufacturer} · {system.releaseYear} ·{' '}
                {system.architecture}
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {system.fullName}
              </h1>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {system.summary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {coreRunnable && systemGames.length > 0 && (
                <button
                  type="button"
                  onClick={() => onLaunchGame(systemGames[0])}
                  className="min-h-[44px] retro-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Play {systemGames[0].title}
                </button>
              )}
              <button
                type="button"
                onClick={onImportForSystem}
                className={`min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg whitespace-nowrap shrink-0 ${
                  coreRunnable && systemGames.length > 0
                    ? 'retro-btn-cobalt text-white'
                    : 'retro-btn-gold'
                }`}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Import {system.shortName} ROMs
              </button>
              <button
                type="button"
                disabled={sampleBusy}
                onClick={() => void handleAddSample()}
                className="min-h-[44px] retro-btn-cobalt px-3.5 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {sampleBusy ? 'Adding...' : `Add ${system.shortName} Sample`}
              </button>
            </div>
          </div>

          {/* Connected Emulator Info (Strictly for Selected System Only — Expandable Technical Specs) */}
          <div className="pt-4 border-t border-white/15 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-8 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-xs font-bold text-amber-300">
                    Connected Emulator
                  </span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-sm font-bold text-white">
                    {connectedCore.displayName}
                  </span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  {coreRunnable ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Active &amp; Ready to Play
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
                      <Cpu className="w-3.5 h-3.5" />
                      Core Not Installed (Catalog Only)
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setEmulatorDetailsOpen((v) => !v)}
                  aria-expanded={emulatorDetailsOpen}
                  className="min-h-[36px] retro-btn-cobalt inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-amber-200 rounded-md whitespace-nowrap shrink-0"
                >
                  {emulatorDetailsOpen ? 'Hide Core Specs' : 'Core Specs'}
                  {emulatorDetailsOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  <span className="text-slate-400">Formats: </span>
                  <span className="font-mono text-amber-200">
                    {connectedCore.supportedExtensions.join(', ')}
                  </span>
                </span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span>
                  <span className="text-slate-400">Save States: </span>
                  <span className="text-slate-100">
                    {connectedCore.saveStateSupport
                      ? '8-Slot Local'
                      : 'Available once core is installed'}
                  </span>
                </span>
              </div>

              {emulatorDetailsOpen && (
                <div className="pt-2.5 border-t border-white/10 space-y-1.5">
                  <div className="text-xs text-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      <span className="text-slate-400">Engine: </span>
                      <span className="font-mono text-white">
                        {connectedCore.engineName}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-slate-500">
                      ·
                    </span>
                    <span>
                      <span className="text-slate-400">Target: </span>
                      <span className="text-slate-100">
                        {connectedCore.targetLibretroCore}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-slate-500">
                      ·
                    </span>
                    <span>
                      <span className="text-slate-400">License: </span>
                      <span className="text-slate-100">
                        {connectedCore.license}
                      </span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                    {connectedCore.notes}
                  </p>
                </div>
              )}
            </div>

            {/* Right Column: System-Specific Extras ONLY (BIOS for PS1, Board Note for Arcade, Diagnostic for NES) */}
            <div className="lg:col-span-4 space-y-2.5 lg:border-l lg:border-white/15 lg:pl-4">
              {system.id === SystemId.NES && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-emerald-300">
                    NES Runtime Ready
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Runs `.nes` and zipped NES homebrew offline with keyboard, USB/Bluetooth controllers, and touch controls.
                  </p>
                  <button
                    type="button"
                    onClick={onLaunchDiagnosticCore}
                    className="min-h-[40px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-200 rounded-md whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Test Controls (Vector Pulse)
                  </button>
                </div>
              )}

              {system.id === SystemId.PLAYSTATION && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-sky-300">
                      PlayStation BIOS
                    </span>
                    {hasVerifiedBios ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        512 KB Required
                      </span>
                    )}
                  </div>

                  <input
                    ref={biosInputRef}
                    type="file"
                    accept=".bin,.rom"
                    onChange={(e) => void handleBiosPick(e.target.files)}
                    className="hidden"
                  />

                  {systemBios.length > 0 ? (
                    <div className="divide-y divide-white/10 rounded-lg bg-[#070B1E] border border-slate-300/30">
                      {systemBios.map((bios) => (
                        <div
                          key={bios.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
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
                  ) : (
                    <p className="text-xs text-slate-300 leading-snug">
                      Add your own 512 KB PlayStation BIOS dump (e.g. SCPH-1001.bin) for local validation.
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={biosBusy}
                    onClick={() => biosInputRef.current?.click()}
                    className="min-h-[40px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-md whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5 text-sky-300" />
                    {biosBusy ? 'Validating...' : 'Import PlayStation BIOS'}
                  </button>
                </div>
              )}

              {system.id === SystemId.ARCADE && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-amber-300">
                    Romset &amp; Board BIOS
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Keep Arcade `.zip` archives zipped—do not extract chip files. Certain coin-op boards require matching parent or board BIOS archives.
                  </p>
                </div>
              )}

              {system.id !== SystemId.NES &&
                system.id !== SystemId.PLAYSTATION &&
                system.id !== SystemId.ARCADE && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-200">
                      Offline Library Ready
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      No BIOS file is required for {system.shortName}. Imported{' '}
                      <span className="font-mono text-amber-200">
                        {system.extensions.join(', ')}
                      </span>{' '}
                      titles are verified and stored offline for when the{' '}
                      {connectedCore.phase} core is installed.
                    </p>
                  </div>
                )}
            </div>
          </div>
        </div>
      </section>

      {/* Installed Games — Strictly Filtered to Selected Gaming System */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-lg font-bold text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.92)]">
              Installed {system.shortName} Games
            </h2>
            <span className="text-xs font-mono text-amber-300 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.92)]">
              {systemGames.length}{' '}
              {systemGames.length === 1 ? 'game' : 'games'}
            </span>
          </div>

          {systemGames.length > 4 && (
            <label className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Filter ${system.shortName} games...`}
                className="w-full min-h-[40px] pl-8 pr-3 py-1.5 text-xs text-white bg-[#090D22] border-2 border-slate-300/35 rounded-lg focus:border-amber-400 focus:outline-none"
              />
            </label>
          )}
        </div>

        {systemGames.length === 0 ? (
          <div className="retro-panel rounded-xl p-6 text-center space-y-3">
            <div className="text-base font-bold text-white">
              No {system.shortName} games installed yet
            </div>
            <p className="text-xs text-slate-300 max-w-lg mx-auto">
              Import your own{' '}
              <span className="font-mono text-amber-200">
                {system.extensions.join(', ')}
              </span>{' '}
              files or a zipped folder, or add a free public-domain{' '}
              {system.shortName} sample below.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onImportForSystem}
                className="min-h-[44px] retro-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Import {system.shortName} ROMs
              </button>
              <button
                type="button"
                disabled={sampleBusy}
                onClick={() => void handleAddSample()}
                className="min-h-[44px] retro-btn-cobalt px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap disabled:opacity-50"
              >
                Add {system.shortName} Sample
              </button>
            </div>
          </div>
        ) : visibleGames.length === 0 ? (
          <div className="retro-panel rounded-xl p-5 text-center text-xs text-slate-300">
            No {system.shortName} games match &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {displayedGames.map((game) => {
                const coverSrc = game.customCoverDataUrl || system.imagePath;
                const imgFailed = failedImages.has(game.id);
                const isExpanded = expandedGameId === game.id;

                if (isExpanded) {
                  return (
                    <article
                      key={game.id}
                      style={{ borderColor: system.accentHex }}
                      className="expand-card sm:col-span-2 relative rounded-xl overflow-hidden border-2 bg-[#090D22] flex flex-col justify-between shadow-2xl"
                    >
                      {!imgFailed && (
                        <img
                          src={coverSrc}
                          alt={game.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) =>
                              new Set(prev).add(game.id),
                            )
                          }
                          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-40"
                        />
                      )}
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06091A] via-[#090D22]/85 to-[#090D22]/55" />

                      <div className="relative z-10 p-4 flex-1 flex flex-col justify-between gap-3">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="text-xs font-mono font-bold tabular-nums"
                              style={{ color: system.accentHex }}
                            >
                              {system.shortName} ·{' '}
                              {game.extension.replace('.', '').toUpperCase()} ·{' '}
                              {formatBytes(game.sizeBytes)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void onToggleFavorite(game)}
                                aria-label={
                                  game.favorite
                                    ? `Remove ${game.title} from favorites`
                                    : `Favorite ${game.title}`
                                }
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-[#090D22]/85 border border-white/25 text-slate-200 hover:text-amber-300 transition-colors"
                              >
                                <Star
                                  className={`w-4 h-4 ${
                                    game.favorite
                                      ? 'fill-amber-400 text-amber-400'
                                      : ''
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => setExpandedGameId(null)}
                                className="min-h-[36px] retro-btn-cobalt px-2.5 py-1 text-xs font-semibold text-slate-200 rounded-md whitespace-nowrap"
                              >
                                Collapse
                              </button>
                            </div>
                          </div>
                          <h3 className="text-lg font-bold text-white leading-snug">
                            {game.title}
                          </h3>
                          <p className="text-xs text-slate-200 leading-relaxed line-clamp-2">
                            {game.notes || game.headerInfo.details}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/20">
                          <button
                            type="button"
                            onClick={() => onLaunchGame(game)}
                            className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-lg whitespace-nowrap ${
                              coreRunnable
                                ? 'retro-btn-gold'
                                : 'retro-btn-cobalt text-white'
                            }`}
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            {coreRunnable ? 'Play Now' : 'Core Info'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onInspectGame(game.id)}
                            className="min-h-[40px] retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-100 rounded-lg whitespace-nowrap"
                          >
                            <Info className="w-3.5 h-3.5" />
                            Full Details
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                }

                return (
                  <article
                    key={game.id}
                    className="expand-card group retro-card-glass rounded-xl overflow-hidden text-left flex flex-col justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedGameId(game.id)}
                      aria-label={`Expand ${game.title}`}
                      className="relative h-36 w-full bg-[#070B1E] overflow-hidden block text-left cursor-pointer"
                    >
                      {!imgFailed && (
                        <img
                          src={coverSrc}
                          alt={game.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) =>
                              new Set(prev).add(game.id),
                            )
                          }
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                        />
                      )}
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A102B] via-transparent to-[#070B1E]/35" />
                      {game.favorite && (
                        <Star className="w-4 h-4 fill-amber-400 text-amber-400 absolute top-2.5 right-2.5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" />
                      )}
                    </button>

                    <div className="w-full p-3 bg-[#0A102B] border-t border-white/20 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedGameId(game.id)}
                        className="min-w-0 flex-1 text-left cursor-pointer space-y-0.5"
                      >
                        <div className="text-sm font-bold text-white group-hover:text-amber-200 truncate">
                          {game.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-300 truncate tabular-nums">
                          {game.extension.replace('.', '').toUpperCase()} ·{' '}
                          {formatBytes(game.sizeBytes)}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onLaunchGame(game)}
                        className={`min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0 ${
                          coreRunnable
                            ? 'retro-btn-gold'
                            : 'retro-btn-cobalt text-slate-100'
                        }`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {coreRunnable ? 'Play' : 'Core Info'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {visibleGames.length > 8 && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setShowAllGames((v) => !v)}
                  className="min-h-[40px] retro-btn-cobalt inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-amber-200 rounded-lg whitespace-nowrap tabular-nums"
                >
                  {showAllGames ? (
                    <>
                      Show Less
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      Expand All {visibleGames.length} {system.shortName} Games
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Free Legal Homebrew Pulled from Repository for ONLY This Selected System */}
      {systemHomebrew.length > 0 && (
        <section className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setHomebrewOpen((v) => !v)}
              aria-expanded={homebrewOpen}
              className="group inline-flex items-center gap-2 text-left min-h-[40px]"
            >
              <span className="retro-btn-cobalt w-7 h-7 rounded-md inline-flex items-center justify-center text-amber-300 shrink-0">
                {homebrewOpen ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronRight className="w-4 h-4" />
                )}
              </span>
              <h2 className="text-base font-bold text-white group-hover:text-amber-200 transition-colors drop-shadow-[0_2px_4px_rgba(0,0,0,0.92)]">
                Pulled {system.shortName} Homebrew Pack
              </h2>
              <span className="text-xs font-mono text-amber-300 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.92)]">
                {systemHomebrew.length} ready
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {uninstalledHomebrewCount > 0 && (
                <button
                  type="button"
                  disabled={Boolean(bulkInstalling)}
                  onClick={() => void handleInstallAllHomebrew()}
                  className="min-h-[38px] retro-btn-gold inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0 disabled:opacity-60 tabular-nums"
                >
                  <Layers className="w-3.5 h-3.5" />
                  {bulkInstalling
                    ? `Installing ${bulkInstalling.done}/${bulkInstalling.total}...`
                    : `Install All ${system.shortName} (${uninstalledHomebrewCount})`}
                </button>
              )}
              {homebrewOpen && systemHomebrew.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllHomebrew((v) => !v)}
                  className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-200 rounded-md whitespace-nowrap shrink-0 tabular-nums"
                >
                  {showAllHomebrew ? (
                    <>
                      Show Less
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      Expand All ({systemHomebrew.length})
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {homebrewOpen && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {displayedHomebrew.map((item) => {
                const artSrc = item.artworkPath
                  ? getEmuDeckFileUrl(item.artworkPath)
                  : system.imagePath;
                const isBusy = busyEmuId === item.id;
                const isExpanded = expandedHomebrewId === item.id;

                if (isExpanded) {
                  return (
                    <article
                      key={item.id}
                      style={{ borderColor: system.accentHex }}
                      className="expand-card sm:col-span-2 relative rounded-xl overflow-hidden border-2 bg-[#090D22] flex flex-col justify-between shadow-2xl min-h-[196px]"
                    >
                      <img
                        src={artSrc}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="pointer-events-none absolute inset-0 w-full h-full object-contain bg-[#070B1E] p-3 opacity-45"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06091A] via-[#090D22]/84 to-[#090D22]/55" />

                      <div className="relative z-10 p-4 flex-1 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="text-xs font-mono font-bold tabular-nums"
                              style={{ color: system.accentHex }}
                            >
                              {item.folderLabel} · {formatBytes(item.sizeBytes)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setExpandedHomebrewId(null)}
                              className="min-h-[34px] retro-btn-cobalt px-2.5 py-1 text-xs font-semibold text-slate-200 rounded-md whitespace-nowrap"
                            >
                              Collapse
                            </button>
                          </div>
                          <h3 className="text-base font-bold text-white leading-snug">
                            {item.title}
                          </h3>
                          <p className="text-xs text-slate-300 font-mono truncate">
                            {item.fileName}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/20">
                          {coreRunnable ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handlePlayHomebrew(item)}
                                className="min-h-[40px] retro-btn-gold inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-md whitespace-nowrap disabled:opacity-50"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                {isBusy ? 'Starting...' : 'Play Now'}
                              </button>
                              {item.alreadyInstalled ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Saved Offline
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleInstallHomebrew(item)
                                  }
                                  className="min-h-[40px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 rounded-md whitespace-nowrap disabled:opacity-50"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Save Offline
                                </button>
                              )}
                            </div>
                          ) : item.alreadyInstalled ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                                <CheckCircle2 className="w-4 h-4" />
                                Installed Offline
                              </span>
                              {item.installedGame && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onLaunchGame(item.installedGame!)
                                  }
                                  className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 rounded-md whitespace-nowrap"
                                >
                                  <Info className="w-3.5 h-3.5" />
                                  Core Info
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleInstallHomebrew(item)}
                              className="min-h-[40px] retro-btn-gold inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-md whitespace-nowrap disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              {isBusy
                                ? 'Saving Offline...'
                                : `Save to ${system.shortName}`}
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
                    className="expand-card group retro-card-glass rounded-xl overflow-hidden text-left flex flex-col justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedHomebrewId(item.id)}
                      aria-label={`Expand ${item.title}`}
                      className="relative h-32 w-full bg-[#070B1E] overflow-hidden flex items-center justify-center p-2 cursor-pointer"
                    >
                      <img
                        src={artSrc}
                        alt={item.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    </button>

                    <div className="w-full p-3 bg-[#0A102B] border-t border-white/20 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedHomebrewId(item.id)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="text-xs font-bold text-white group-hover:text-amber-200 truncate">
                          {item.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-300 tabular-nums truncate">
                          {item.folderLabel} · {formatBytes(item.sizeBytes)}
                          {item.alreadyInstalled ? ' · Offline' : ''}
                        </div>
                      </button>

                      {coreRunnable ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handlePlayHomebrew(item)}
                          className="min-h-[38px] retro-btn-gold inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {isBusy ? '...' : 'Play'}
                        </button>
                      ) : item.alreadyInstalled ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Offline
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleInstallHomebrew(item)}
                          className="min-h-[38px] retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-amber-200 rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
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
      )}
    </div>
  );
}
