import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Download,
  FilePlus2,
  FolderOpen,
  HardDrive,
  Loader2,
  Play,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_SUPPORTED_EXTENSIONS,
  formatBytes,
  GameEntry,
  SYSTEM_BY_ID,
  SYSTEM_CATALOG,
  SystemId,
} from '../domain/game';
import { gameRepository } from '../data/gameRepository';
import {
  extractFilesFromDataTransfer,
  getEffectiveSystemId,
  isCandidatePlayable,
  scanFilesForInstall,
  ScanSourceItem,
  stageAndroidSafResult,
  StagedRomCandidate,
} from '../data/romInstaller';
import {
  ClassicArcadeStorage,
  isNativeAndroid,
  loadBackendSettings,
} from '../platform/androidBridge';

type InstallerStep = 'pick' | 'scanning' | 'review' | 'importing' | 'complete';
type QueueFilter = 'all' | 'ready' | 'issues';

interface RomInstallerModalProps {
  open: boolean;
  existingGames: GameEntry[];
  initialDroppedItems: ScanSourceItem[] | null;
  onConsumeInitialDroppedItems: () => void;
  onClose: () => void;
  onImportComplete: () => Promise<void>;
  onOpenLibrary: () => void;
  onOpenDownloads: () => void;
  onImportBiosFile: (file: File) => Promise<void>;
  onLaunchGame: (game: GameEntry) => void;
}

export function RomInstallerModal({
  open,
  existingGames,
  initialDroppedItems,
  onConsumeInitialDroppedItems,
  onClose,
  onImportComplete,
  onOpenLibrary,
  onOpenDownloads,
  onImportBiosFile,
  onLaunchGame,
}: RomInstallerModalProps) {
  const [step, setStep] = useState<InstallerStep>('pick');
  const [candidates, setCandidates] = useState<StagedRomCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanLabel, setScanLabel] = useState('Scanning selected files...');
  const [scanProgress, setScanProgress] = useState({ done: 0, total: 0 });
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [isDragOver, setIsDragOver] = useState(false);

  const [importProgress, setImportProgress] = useState({
    done: 0,
    total: 0,
    currentName: '',
  });
  const [installedGames, setInstalledGames] = useState<GameEntry[]>([]);
  const [importSkipped, setImportSkipped] = useState<
    Array<{ fileName: string; reason: string }>
  >([]);
  const [biosBusy, setBiosBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const biosInputRef = useRef<HTMLInputElement>(null);

  const nativeAndroid = isNativeAndroid();

  // Cleanup any native Android private files that were staged via SAF but never committed
  const cleanupUncommittedAndroidFiles = useCallback(
    async (items: StagedRomCandidate[], committedPaths: Set<string>) => {
      if (!isNativeAndroid()) return;
      for (const item of items) {
        if (
          item.nativeStoragePath &&
          !committedPaths.has(item.nativeStoragePath)
        ) {
          await ClassicArcadeStorage.deletePrivateFile({
            relativePath: item.nativeStoragePath,
          }).catch(() => {});
        }
      }
    },
    [],
  );

  const resetModal = useCallback(() => {
    setStep('pick');
    setCandidates([]);
    setWarnings([]);
    setErrorMsg(null);
    setQueueFilter('all');
    setInstalledGames([]);
    setImportSkipped([]);
    setScanProgress({ done: 0, total: 0 });
    setImportProgress({ done: 0, total: 0, currentName: '' });
  }, []);

  const handleClose = useCallback(() => {
    if (step === 'importing') return;
    if (step === 'review' && candidates.length > 0) {
      void cleanupUncommittedAndroidFiles(candidates, new Set());
    }
    resetModal();
    onClose();
  }, [
    candidates,
    cleanupUncommittedAndroidFiles,
    onClose,
    resetModal,
    step,
  ]);

  // Escape key closes modal safely
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleClose]);

  const runFileScan = useCallback(
    async (items: ScanSourceItem[], label: string) => {
      if (items.length === 0) {
        setErrorMsg('No files were found in that selection.');
        return;
      }
      setErrorMsg(null);
      setScanLabel(label);
      setScanProgress({ done: 0, total: items.length });
      setStep('scanning');

      try {
        const alreadyStaged = new Set(candidates.map((c) => c.sha256));
        const res = await scanFilesForInstall(
          items,
          existingGames,
          alreadyStaged,
          (done, total) => setScanProgress({ done, total }),
        );
        if (res.candidates.length === 0) {
          setErrorMsg(
            'No ROM files were found. Make sure the files or folder contain supported console ROMs or .zip archives.',
          );
          setStep(candidates.length > 0 ? 'review' : 'pick');
          return;
        }
        setCandidates((prev) => [...prev, ...res.candidates]);
        if (res.warnings.length > 0) {
          setWarnings((prev) => [...prev, ...res.warnings]);
        }
        if (res.unpackedZipCount > 0) {
          setWarnings((prev) => [
            ...prev,
            `Unpacked ${res.unpackedZipCount} multi-ROM ZIP pack${res.unpackedZipCount === 1 ? '' : 's'} into individual selectable titles.`,
          ]);
        }
        setStep('review');
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to scan the selected files.',
        );
        setStep(candidates.length > 0 ? 'review' : 'pick');
      }
    },
    [candidates, existingGames],
  );

  // If user dropped files or folders onto the main window, immediately scan them
  useEffect(() => {
    if (!open || !initialDroppedItems || initialDroppedItems.length === 0) {
      return;
    }
    const items = initialDroppedItems;
    onConsumeInitialDroppedItems();
    void runFileScan(items, `Scanning ${items.length} dropped item(s)...`);
  }, [open, initialDroppedItems, onConsumeInitialDroppedItems, runFileScan]);

  const handleSelectFilesAction = async () => {
    setErrorMsg(null);
    const settings = loadBackendSettings();
    if (nativeAndroid && settings.preferSafImportOnAndroid) {
      try {
        setScanLabel('Opening Android file picker...');
        setStep('scanning');
        const saf = await ClassicArcadeStorage.pickAndImportFiles({
          category: 'roms',
          allowMultiple: true,
        });
        if (saf.cancelled) {
          setStep(candidates.length > 0 ? 'review' : 'pick');
          return;
        }
        setScanLabel('Inspecting ROM headers & checking duplicates...');
        const alreadyStaged = new Set(candidates.map((c) => c.sha256));
        const res = await stageAndroidSafResult(
          saf,
          existingGames,
          alreadyStaged,
          (done, total) => setScanProgress({ done, total }),
        );
        if (res.candidates.length === 0) {
          setErrorMsg('No supported ROM files were found in your selection.');
          setStep(candidates.length > 0 ? 'review' : 'pick');
          return;
        }
        setCandidates((prev) => [...prev, ...res.candidates]);
        if (res.warnings.length > 0) {
          setWarnings((prev) => [...prev, ...res.warnings]);
        }
        setStep('review');
      } catch {
        setStep(candidates.length > 0 ? 'review' : 'pick');
        fileInputRef.current?.click();
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleSelectFolderAction = async () => {
    setErrorMsg(null);
    if (nativeAndroid) {
      try {
        setScanLabel('Opening Android folder picker...');
        setStep('scanning');
        const safFolder = await ClassicArcadeStorage.pickAndImportFolder({
          category: 'roms',
        });
        if (safFolder.cancelled) {
          setStep(candidates.length > 0 ? 'review' : 'pick');
          return;
        }
        setScanLabel(
          `Scanning "${safFolder.folderName}" (${safFolder.scannedCount} files checked)...`,
        );
        const alreadyStaged = new Set(candidates.map((c) => c.sha256));
        const res = await stageAndroidSafResult(
          safFolder,
          existingGames,
          alreadyStaged,
          (done, total) => setScanProgress({ done, total }),
        );
        if (res.candidates.length === 0) {
          setErrorMsg(
            `Scanned "${safFolder.folderName}" (${safFolder.scannedCount} files) and found no supported ROM files.`,
          );
          setStep(candidates.length > 0 ? 'review' : 'pick');
          return;
        }
        if (safFolder.skippedNonRomCount > 0) {
          setWarnings((prev) => [
            ...prev,
            `Ignored ${safFolder.skippedNonRomCount} non-ROM file(s) inside "${safFolder.folderName}".`,
          ]);
        }
        setCandidates((prev) => [...prev, ...res.candidates]);
        if (res.warnings.length > 0) {
          setWarnings((prev) => [...prev, ...res.warnings]);
        }
        setStep('review');
      } catch {
        setErrorMsg(
          'Unable to open the Android folder picker. You can still select files or a ZIP pack.',
        );
        setStep(candidates.length > 0 ? 'review' : 'pick');
      }
      return;
    }
    folderInputRef.current?.click();
  };

  const handleSelectZipAction = () => {
    setErrorMsg(null);
    zipInputRef.current?.click();
  };

  const handleWebInputPicked = (
    files: FileList | null,
    label: string,
    inputRef: React.RefObject<HTMLInputElement | null>,
  ) => {
    if (!files || files.length === 0) return;
    const list: ScanSourceItem[] = Array.from(files).map((file) => ({
      file,
      sourcePath: file.webkitRelativePath || file.name,
    }));
    if (inputRef.current) inputRef.current.value = '';
    void runFileScan(list, label);
  };

  const handleBiosPicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBiosBusy(true);
    setErrorMsg(null);
    try {
      await onImportBiosFile(files[0]);
    } catch {
      setErrorMsg('Failed to validate PlayStation BIOS file.');
    } finally {
      setBiosBusy(false);
      if (biosInputRef.current) biosInputRef.current.value = '';
    }
  };

  const handleDropInsideModal = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const extracted = await extractFilesFromDataTransfer(e.dataTransfer);
    if (extracted.length > 0) {
      void runFileScan(
        extracted,
        `Scanning ${extracted.length} dropped item(s)...`,
      );
    }
  };

  const toggleSelect = (id: string) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        if (c.status === 'duplicate') return c;
        if (!getEffectiveSystemId(c)) return c;
        return { ...c, selected: !c.selected };
      }),
    );
  };

  const handleSystemOverride = (id: string, systemId: SystemId) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const wasUnsupported = c.status === 'unsupported';
        return {
          ...c,
          overrideSystemId: systemId,
          status: wasUnsupported ? 'ready' : c.status,
          selected: c.status === 'duplicate' ? false : true,
        };
      }),
    );
  };

  const selectAllReady = () => {
    setCandidates((prev) =>
      prev.map((c) => ({
        ...c,
        selected: c.status === 'ready' && getEffectiveSystemId(c) !== null,
      })),
    );
  };

  const clearSelection = () => {
    setCandidates((prev) => prev.map((c) => ({ ...c, selected: false })));
  };

  const selectedCandidates = useMemo(
    () =>
      candidates.filter(
        (c) =>
          c.selected &&
          c.file &&
          c.status !== 'duplicate' &&
          getEffectiveSystemId(c) !== null,
      ),
    [candidates],
  );

  const readyCount = useMemo(
    () => candidates.filter((c) => c.status === 'ready').length,
    [candidates],
  );
  const issueCount = useMemo(
    () => candidates.filter((c) => c.status !== 'ready').length,
    [candidates],
  );
  const selectedTotalBytes = useMemo(
    () => selectedCandidates.reduce((sum, c) => sum + c.sizeBytes, 0),
    [selectedCandidates],
  );

  const visibleCandidates = useMemo(() => {
    if (queueFilter === 'ready') {
      return candidates.filter((c) => c.status === 'ready');
    }
    if (queueFilter === 'issues') {
      return candidates.filter((c) => c.status !== 'ready');
    }
    return candidates;
  }, [candidates, queueFilter]);

  const handleCommitInstall = async () => {
    if (selectedCandidates.length === 0) return;
    setStep('importing');
    setErrorMsg(null);
    setImportProgress({
      done: 0,
      total: selectedCandidates.length,
      currentName: selectedCandidates[0].title,
    });

    const added: GameEntry[] = [];
    const skipped: Array<{ fileName: string; reason: string }> = [];
    const committedNativePaths = new Set<string>();

    for (let i = 0; i < selectedCandidates.length; i++) {
      const item = selectedCandidates[i];
      setImportProgress({
        done: i,
        total: selectedCandidates.length,
        currentName: item.title,
      });

      const sysId = getEffectiveSystemId(item);
      if (!item.file || !sysId) {
        skipped.push({
          fileName: item.fileName,
          reason: 'No target console selected.',
        });
        continue;
      }

      try {
        const noteParts: string[] = [];
        if (item.extractedFromZip) {
          noteParts.push(`Unpacked from ${item.extractedFromZip}`);
        } else if (item.sourcePath.includes('/')) {
          noteParts.push(`Imported from folder path ${item.sourcePath}`);
        }

        const report = await gameRepository.importFiles([item.file], {
          systemOverride: sysId,
          customTitle: item.title,
          customNotes: noteParts.join(' · ') || undefined,
          nativeStoragePath: item.nativeStoragePath,
        });

        if (report.imported.length > 0) {
          added.push(...report.imported);
          if (item.nativeStoragePath) {
            committedNativePaths.add(item.nativeStoragePath);
          }
        }
        if (report.skipped.length > 0) {
          skipped.push(...report.skipped);
        }
      } catch {
        skipped.push({
          fileName: item.fileName,
          reason: 'Failed to store file in offline library.',
        });
      }
    }

    setImportProgress({
      done: selectedCandidates.length,
      total: selectedCandidates.length,
      currentName: 'Finalizing library...',
    });

    await cleanupUncommittedAndroidFiles(candidates, committedNativePaths);
    await onImportComplete();

    setInstalledGames(added);
    setImportSkipped(skipped);
    setCandidates([]);
    setStep('complete');
  };

  const firstPlayableInstalled = useMemo(
    () => installedGames.find((g) => g.systemId === SystemId.NES) ?? null,
    [installedGames],
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rom-installer-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#06091A]/80 backdrop-blur-sm md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      {/* Hidden Web Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ALL_SUPPORTED_EXTENSIONS.join(',')}
        onChange={(e) =>
          handleWebInputPicked(
            e.target.files,
            'Scanning selected ROM files...',
            fileInputRef,
          )
        }
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        onChange={(e) =>
          handleWebInputPicked(
            e.target.files,
            'Scanning folder for ROM files...',
            folderInputRef,
          )
        }
        className="hidden"
      />
      <input
        ref={zipInputRef}
        type="file"
        multiple
        accept=".zip,application/zip"
        onChange={(e) =>
          handleWebInputPicked(
            e.target.files,
            'Inspecting & unpacking ZIP archive...',
            zipInputRef,
          )
        }
        className="hidden"
      />
      <input
        ref={biosInputRef}
        type="file"
        accept=".bin,.rom"
        onChange={(e) => void handleBiosPicked(e.target.files)}
        className="hidden"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragOver(false);
        }}
        onDrop={(e) => void handleDropInsideModal(e)}
        className={`relative w-full md:max-w-3xl max-h-[92vh] md:max-h-[88vh] flex flex-col rounded-t-2xl md:rounded-xl retro-panel border shadow-2xl overflow-hidden transition-colors ${
          isDragOver ? 'border-amber-400' : 'border-sky-400/35'
        }`}
      >
        {/* Mobile Sheet Drag Handle */}
        <div className="md:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-white/25" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.12] bg-[#080C1F]/70 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="rom-installer-title"
              className="text-lg font-bold text-white tracking-tight truncate"
            >
              Guided ROM Installer
            </h2>
            <div className="mt-0.5 text-xs text-slate-300 flex flex-wrap items-center gap-1.5">
              <span
                className={
                  step === 'pick' ? 'text-amber-300 font-semibold' : ''
                }
              >
                1. Choose Source
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  step === 'scanning' || step === 'review'
                    ? 'text-amber-300 font-semibold'
                    : ''
                }
              >
                2. Review ROMs
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  step === 'importing' || step === 'complete'
                    ? 'text-amber-300 font-semibold'
                    : ''
                }
              >
                3. Install Offline
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={step === 'importing'}
            onClick={handleClose}
            aria-label="Close ROM Installer"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-40 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-amber-950/75 border border-amber-400/45 text-xs text-amber-100 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* === STEP 1: CHOOSE IMPORT SOURCE === */}
          {step === 'pick' && (
            <div className="space-y-5">
              {/* 3 Tactile Source Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => void handleSelectFilesAction()}
                  className="min-h-[112px] p-4 rounded-xl retro-panel-deep border border-white/[0.12] hover:border-amber-400/75 text-left flex flex-col justify-between gap-3 transition-colors group"
                >
                  <FilePlus2 className="w-6 h-6 text-amber-300" />
                  <div>
                    <div className="text-sm font-bold text-white group-hover:text-amber-200">
                      Select ROM Files
                    </div>
                    <p className="mt-1 text-xs text-slate-300 leading-snug">
                      {nativeAndroid
                        ? 'Pick one or more ROMs using Android Storage Access.'
                        : 'Pick individual .nes, .sfc, .md, .gb, .gba, or .zip files.'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleSelectFolderAction()}
                  className="min-h-[112px] p-4 rounded-xl retro-panel-deep border border-white/[0.12] hover:border-amber-400/75 text-left flex flex-col justify-between gap-3 transition-colors group"
                >
                  <FolderOpen className="w-6 h-6 text-sky-300" />
                  <div>
                    <div className="text-sm font-bold text-white group-hover:text-amber-200">
                      Import a Folder
                    </div>
                    <p className="mt-1 text-xs text-slate-300 leading-snug">
                      {nativeAndroid
                        ? 'Scan a ROMs folder on internal storage or SD card.'
                        : 'Scan an entire folder and subfolders automatically.'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleSelectZipAction}
                  className="min-h-[112px] p-4 rounded-xl retro-panel-deep border border-white/[0.12] hover:border-amber-400/75 text-left flex flex-col justify-between gap-3 transition-colors group"
                >
                  <Archive className="w-6 h-6 text-emerald-300" />
                  <div>
                    <div className="text-sm font-bold text-white group-hover:text-amber-200">
                      Unpack a ZIP Pack
                    </div>
                    <p className="mt-1 text-xs text-slate-300 leading-snug">
                      Extract multi-game console .zip packs into individual titles.
                    </p>
                  </div>
                </button>
              </div>

              {/* Desktop Drag & Drop Helper */}
              {!nativeAndroid && (
                <div
                  className={`p-4 rounded-xl border border-dashed text-center transition-colors ${
                    isDragOver
                      ? 'border-amber-400 bg-amber-400/10'
                      : 'border-white/20 bg-[#080C1F]/40'
                  }`}
                >
                  <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-200">
                    <Upload className="w-4 h-4 text-amber-300" />
                    Drag &amp; drop ROM files, folders, or .zip packs directly here
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Files stay 100% private on your device. Duplicates are skipped automatically via SHA-256.
                  </p>
                </div>
              )}

              {/* Concise Supported Formats & Playability Reference */}
              <div className="pt-3 border-t border-white/[0.1] space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-xs font-bold text-amber-200">
                    Supported Systems &amp; Playability
                  </h3>
                  <span className="text-[11px] text-slate-300">
                    NES + Vector Pulse ready to play · Other systems cataloged offline
                  </span>
                </div>

                <div className="divide-y divide-white/[0.06] rounded-lg retro-panel-deep text-xs">
                  {SYSTEM_CATALOG.map((sys) => {
                    const playable = sys.id === SystemId.NES;
                    return (
                      <div
                        key={sys.id}
                        className="px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-white">
                            {sys.shortName}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 truncate">
                            {sys.extensions.join(', ')}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                            playable ? 'text-emerald-300' : 'text-slate-300'
                          }`}
                        >
                          {playable ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Ready to Play (Phase 1 Core)
                            </>
                          ) : (
                            <>
                              <Cpu className="w-3.5 h-3.5 text-amber-300" />
                              Catalog Only (Core Planned)
                            </>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Quick Secondary Actions: Free Homebrew & PS1 BIOS */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onOpenDownloads();
                    }}
                    className="min-h-[44px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-200 rounded-md whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Need Free Legal ROMs? Open EmuDeck Pack
                  </button>

                  <button
                    type="button"
                    disabled={biosBusy}
                    onClick={() => biosInputRef.current?.click()}
                    className="min-h-[44px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-100 rounded-md whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-sky-300" />
                    {biosBusy ? 'Validating BIOS...' : 'Import PlayStation BIOS'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* === SCANNING INTERMEDIATE STATE === */}
          {step === 'scanning' && (
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-3">
              <Loader2 className="w-8 h-8 text-amber-300 animate-spin" />
              <div className="text-sm font-bold text-white">{scanLabel}</div>
              {scanProgress.total > 0 && (
                <div className="text-xs font-mono text-slate-300 tabular-nums">
                  Inspecting {scanProgress.done} of {scanProgress.total} files
                </div>
              )}
            </div>
          )}

          {/* === STEP 2: REVIEW STAGED QUEUE === */}
          {step === 'review' && (
            <div className="space-y-4">
              {warnings.length > 0 && (
                <div className="p-3 rounded-lg bg-sky-950/60 border border-sky-400/35 text-xs text-sky-100 space-y-1">
                  {warnings.map((w, idx) => (
                    <div key={idx}>{w}</div>
                  ))}
                </div>
              )}

              {/* Filter & Bulk Selection Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="inline-flex items-center gap-1 p-1 retro-panel-deep rounded-lg self-start">
                  {(
                    [
                      ['all', `All (${candidates.length})`],
                      ['ready', `Ready (${readyCount})`],
                      ['issues', `Duplicates & Skipped (${issueCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setQueueFilter(key)}
                      className={`min-h-[36px] px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap tabular-nums ${
                        queueFilter === key
                          ? 'bg-amber-400 text-[#090D22]'
                          : 'text-slate-200 hover:text-amber-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectAllReady}
                    className="px-2.5 py-1.5 text-amber-200 hover:text-amber-100 font-semibold whitespace-nowrap"
                  >
                    Select Ready
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="px-2.5 py-1.5 text-slate-300 hover:text-white font-medium whitespace-nowrap"
                  >
                    Deselect All
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('pick')}
                    className="retro-btn-cobalt px-3 py-1.5 text-xs font-semibold text-white rounded-md whitespace-nowrap"
                  >
                    + Add More
                  </button>
                </div>
              </div>

              {/* Staged ROM List */}
              {visibleCandidates.length === 0 ? (
                <div className="p-6 rounded-xl retro-panel-deep text-center text-xs text-slate-300">
                  No files match this filter.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.08] rounded-xl retro-panel-deep overflow-hidden">
                  {visibleCandidates.map((item) => {
                    const effectiveSys = getEffectiveSystemId(item);
                    const playable = isCandidatePlayable(item);
                    const isDup = item.status === 'duplicate';

                    return (
                      <div
                        key={item.id}
                        className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          item.selected ? 'bg-white/[0.03]' : 'opacity-80'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <label className="min-h-[44px] min-w-[44px] -m-2 flex items-center justify-center cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              disabled={isDup || !effectiveSys}
                              onChange={() => toggleSelect(item.id)}
                              aria-label={`Select ${item.title}`}
                              className="w-4 h-4 accent-amber-400 rounded cursor-pointer disabled:opacity-40"
                            />
                          </label>

                          <div className="min-w-0 space-y-0.5 flex-1">
                            <div className="text-sm font-semibold text-white truncate">
                              {item.title}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 truncate tabular-nums">
                              {item.sourcePath} · {formatBytes(item.sizeBytes)}
                            </div>

                            {item.status === 'duplicate' ? (
                              <div className="text-[11px] text-amber-300 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>{item.reason}</span>
                              </div>
                            ) : item.status === 'unsupported' ? (
                              <div className="text-[11px] text-rose-300 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>{item.reason}</span>
                              </div>
                            ) : (
                              <div
                                className={`text-[11px] flex items-center gap-1.5 ${
                                  playable
                                    ? 'text-emerald-300'
                                    : 'text-slate-300'
                                }`}
                              >
                                {playable ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      Ready to Play · {item.headerSummary}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Cpu className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                                    <span>
                                      Catalog Only · {item.headerSummary}
                                    </span>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Console Selector */}
                        {!isDup && (
                          <div className="shrink-0 pl-9 sm:pl-0">
                            <select
                              aria-label={`Console for ${item.title}`}
                              value={effectiveSys ?? ''}
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleSystemOverride(
                                    item.id,
                                    e.target.value as SystemId,
                                  );
                                }
                              }}
                              className="min-h-[40px] px-2.5 py-1.5 text-xs font-medium text-white bg-[#0A0F28] border border-sky-400/30 rounded-lg focus:border-amber-400"
                            >
                              {!effectiveSys && (
                                <option value="">Choose console...</option>
                              )}
                              {SYSTEM_CATALOG.map((sys) => (
                                <option key={sys.id} value={sys.id}>
                                  {sys.shortName}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* === STEP 3A: IMPORTING PROGRESS === */}
          {step === 'importing' && (
            <div className="py-10 space-y-4 text-center max-w-md mx-auto">
              <HardDrive className="w-8 h-8 text-amber-300 mx-auto" />
              <div>
                <div className="text-base font-bold text-white">
                  Installing to Offline Storage
                </div>
                <div className="mt-1 text-xs text-slate-300 truncate">
                  {importProgress.currentName}
                </div>
              </div>
              <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-150"
                  style={{
                    width: `${
                      importProgress.total > 0
                        ? Math.round(
                            (importProgress.done / importProgress.total) * 100,
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
              <div className="text-xs font-mono text-amber-200 tabular-nums">
                {importProgress.done} / {importProgress.total} ROMs saved
              </div>
            </div>
          )}

          {/* === STEP 3B: COMPLETION SUMMARY === */}
          {step === 'complete' && (
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-400/40 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-base font-bold text-white">
                    Installed {installedGames.length}{' '}
                    {installedGames.length === 1 ? 'game' : 'games'} to offline
                    storage
                  </div>
                  <p className="text-xs text-slate-200">
                    {installedGames.length > 0
                      ? 'Your ROMs are verified with SHA-256 checksums and ready on your CLASSIC ARCADE shelf — even without internet access.'
                      : 'No new ROMs were added.'}
                  </p>
                </div>
              </div>

              {installedGames.length > 0 && (
                <div className="divide-y divide-white/[0.08] rounded-xl retro-panel-deep">
                  {installedGames.slice(0, 8).map((game) => (
                    <div
                      key={game.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {game.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {SYSTEM_BY_ID[game.systemId].shortName} ·{' '}
                          {formatBytes(game.sizeBytes)}
                        </div>
                      </div>
                      {game.systemId === SystemId.NES ? (
                        <button
                          type="button"
                          onClick={() => {
                            handleClose();
                            onLaunchGame(game);
                          }}
                          className="min-h-[36px] retro-btn-gold inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Play Now
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-300 whitespace-nowrap">
                          Shelved
                        </span>
                      )}
                    </div>
                  ))}
                  {installedGames.length > 8 && (
                    <div className="px-3.5 py-2 text-[11px] text-slate-400 tabular-nums">
                      + {installedGames.length - 8} more titles on your shelf
                    </div>
                  )}
                </div>
              )}

              {importSkipped.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-950/60 border border-amber-400/35 text-xs text-amber-100 space-y-1">
                  <div className="font-semibold">
                    Skipped {importSkipped.length} file
                    {importSkipped.length === 1 ? '' : 's'}:
                  </div>
                  {importSkipped.slice(0, 4).map((s, idx) => (
                    <div key={idx} className="text-[11px] text-amber-200/90">
                      {s.fileName} — {s.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Thumb-Zone Footer Action Bar */}
        {step === 'review' && (
          <div className="px-5 py-3.5 border-t border-white/[0.12] bg-[#080C1F]/85 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center justify-between sm:justify-start gap-3 text-xs">
              <button
                type="button"
                onClick={() => setStep('pick')}
                className="min-h-[44px] inline-flex items-center gap-1 text-slate-300 hover:text-white font-medium whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              <span className="text-slate-300 font-mono tabular-nums">
                {selectedCandidates.length} selected ·{' '}
                {formatBytes(selectedTotalBytes)}
              </span>
            </div>

            <button
              type="button"
              disabled={selectedCandidates.length === 0}
              onClick={() => void handleCommitInstall()}
              className="min-h-[48px] sm:min-h-[44px] w-full sm:w-auto retro-btn-gold inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Install {selectedCandidates.length}{' '}
              {selectedCandidates.length === 1 ? 'ROM' : 'ROMs'}
            </button>
          </div>
        )}

        {step === 'complete' && (
          <div className="px-5 py-3.5 border-t border-white/[0.12] bg-[#080C1F]/85 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => resetModal()}
              className="min-h-[44px] retro-btn-cobalt px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap"
            >
              Install More ROMs
            </button>

            {firstPlayableInstalled ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onOpenLibrary();
                  }}
                  className="min-h-[44px] retro-btn-cobalt px-4 py-2 text-xs font-semibold text-amber-200 rounded-lg whitespace-nowrap"
                >
                  Open Library
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onLaunchGame(firstPlayableInstalled);
                  }}
                  className="min-h-[48px] sm:min-h-[44px] retro-btn-gold inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-bold rounded-lg whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Play {firstPlayableInstalled.title}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenLibrary();
                }}
                className="min-h-[48px] sm:min-h-[44px] retro-btn-gold px-5 py-2 text-xs font-bold rounded-lg whitespace-nowrap"
              >
                Go to Library
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
