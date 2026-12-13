import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  FilePlus2,
  Folder,
  FolderOpen,
  HardDrive,
  List,
  Loader2,
  Play,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_SUPPORTED_EXTENSIONS,
  BiosEntry,
  formatBytes,
  GameEntry,
  SYSTEM_BY_ID,
  SYSTEM_CATALOG,
  SystemId,
} from '../domain/game';
import { gameRepository } from '../data/gameRepository';
import { getCoreForSystem, isCoreRunnable } from '../emulation/emulatorCore';
import {
  extractFilesFromDataTransfer,
  getEffectiveSystemId,
  isCandidatePlayable,
  scanFilesForInstall,
  ScanProgressUpdate,
  ScanSourceItem,
  SkippedArchiveEntry,
  stageAndroidSafResult,
  StagedRomCandidate,
} from '../data/romInstaller';
import {
  ClassicArcadeStorage,
  isNativeAndroid,
  loadBackendSettings,
} from '../platform/androidBridge';

type InstallerStep = 'pick' | 'scanning' | 'review' | 'importing' | 'complete';
type QueueFilter = 'all' | 'roms' | 'bios' | 'issues';
type PreviewLayout = 'folders' | 'flat';

interface RomInstallerModalProps {
  open: boolean;
  existingGames: GameEntry[];
  existingBios?: BiosEntry[];
  initialDroppedItems: ScanSourceItem[] | null;
  onConsumeInitialDroppedItems: () => void;
  onClose: () => void;
  onImportComplete: () => Promise<void>;
  onOpenLibrary: () => void;
  onOpenDownloads: () => void;
  onOpenCoresAndBios?: () => void;
  onImportBiosFile: (file: File) => Promise<void>;
  onLaunchGame: (game: GameEntry) => void;
}

export function RomInstallerModal({
  open,
  existingGames,
  existingBios = [],
  initialDroppedItems,
  onConsumeInitialDroppedItems,
  onClose,
  onImportComplete,
  onOpenLibrary,
  onOpenDownloads,
  onOpenCoresAndBios,
  onImportBiosFile,
  onLaunchGame,
}: RomInstallerModalProps) {
  const [step, setStep] = useState<InstallerStep>('pick');
  const [candidates, setCandidates] = useState<StagedRomCandidate[]>([]);
  const [skippedEntries, setSkippedEntries] = useState<SkippedArchiveEntry[]>(
    [],
  );
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanLabel, setScanLabel] = useState('Scanning selected files...');
  const [scanProgress, setScanProgress] = useState<ScanProgressUpdate>({
    done: 0,
    total: 0,
    unpackedZips: 0,
    romCount: 0,
    biosCount: 0,
  });
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [previewLayout, setPreviewLayout] = useState<PreviewLayout>('folders');
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    () => new Set(),
  );
  const [showSkippedDrawer, setShowSkippedDrawer] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const [importProgress, setImportProgress] = useState({
    done: 0,
    total: 0,
    currentName: '',
  });
  const [installedGames, setInstalledGames] = useState<GameEntry[]>([]);
  const [installedBios, setInstalledBios] = useState<BiosEntry[]>([]);
  const [importSkipped, setImportSkipped] = useState<
    Array<{ fileName: string; reason: string }>
  >([]);
  const [biosBusy, setBiosBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const biosInputRef = useRef<HTMLInputElement>(null);

  const nativeAndroid = isNativeAndroid();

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
    setSkippedEntries([]);
    setWarnings([]);
    setErrorMsg(null);
    setQueueFilter('all');
    setPreviewLayout('folders');
    setCollapsedFolders(new Set());
    setShowSkippedDrawer(false);
    setInstalledGames([]);
    setInstalledBios([]);
    setImportSkipped([]);
    setScanProgress({
      done: 0,
      total: 0,
      unpackedZips: 0,
      romCount: 0,
      biosCount: 0,
    });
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
      setScanProgress({
        done: 0,
        total: items.length,
        unpackedZips: 0,
        romCount: 0,
        biosCount: 0,
      });
      setStep('scanning');

      try {
        const alreadyStaged = new Set(candidates.map((c) => c.sha256));
        const res = await scanFilesForInstall(
          items,
          existingGames,
          alreadyStaged,
          (update) => {
            setScanProgress(update);
            if (update.label) setScanLabel(update.label);
          },
          existingBios,
        );

        if (res.skippedEntries.length > 0) {
          setSkippedEntries((prev) => [...prev, ...res.skippedEntries]);
        }

        if (res.candidates.length === 0) {
          const skipNote =
            res.skippedEntries.length > 0
              ? ` Found ${res.skippedEntries.length} non-game file(s) inside the archive (such as ${res.skippedEntries
                  .slice(0, 3)
                  .map((s) => s.fileName)
                  .join(', ')}), but no supported console ROMs or BIOS images.`
              : ' Make sure the folder or .zip archive contains supported console ROMs or 512 KB PlayStation BIOS images.';
          setErrorMsg(`No installable ROM or BIOS files were found.${skipNote}`);
          if (res.warnings.length > 0) {
            setWarnings((prev) => [...prev, ...res.warnings]);
          }
          setStep(candidates.length > 0 ? 'review' : 'pick');
          return;
        }

        setCandidates((prev) => [...prev, ...res.candidates]);
        if (res.warnings.length > 0) {
          setWarnings((prev) => [...prev, ...res.warnings]);
        }
        if (res.unpackedZipCount > 0) {
          const parts: string[] = [];
          if (res.romCount > 0) {
            parts.push(`${res.romCount} ROM${res.romCount === 1 ? '' : 's'}`);
          }
          if (res.biosCount > 0) {
            parts.push(`${res.biosCount} BIOS`);
          }
          setWarnings((prev) => [
            ...prev,
            `Unzipped ${res.unpackedZipCount} archive${res.unpackedZipCount === 1 ? '' : 's'}${parts.length > 0 ? ` (${parts.join(' & ')} ready to preview)` : ''}.`,
          ]);
        }
        setStep('review');
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to unpack or scan the selected files.',
        );
        setStep(candidates.length > 0 ? 'review' : 'pick');
      }
    },
    [candidates, existingBios, existingGames],
  );

  useEffect(() => {
    if (!open || !initialDroppedItems || initialDroppedItems.length === 0) {
      return;
    }
    const items = initialDroppedItems;
    onConsumeInitialDroppedItems();
    void runFileScan(items, `Unpacking & scanning ${items.length} dropped item(s)...`);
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
        setScanLabel('Unpacking archives & checking ROM/BIOS headers...');
        const alreadyStaged = new Set(candidates.map((c) => c.sha256));
        const res = await stageAndroidSafResult(
          saf,
          existingGames,
          alreadyStaged,
          (update) => {
            setScanProgress(update);
            if (update.label) setScanLabel(update.label);
          },
          existingBios,
        );
        if (res.skippedEntries.length > 0) {
          setSkippedEntries((prev) => [...prev, ...res.skippedEntries]);
        }
        if (res.candidates.length === 0) {
          setErrorMsg('No supported ROM or BIOS files were found in your selection.');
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
          (update) => {
            setScanProgress(update);
            if (update.label) setScanLabel(update.label);
          },
          existingBios,
        );
        if (res.skippedEntries.length > 0) {
          setSkippedEntries((prev) => [...prev, ...res.skippedEntries]);
        }
        if (res.candidates.length === 0) {
          setErrorMsg(
            `Scanned "${safFolder.folderName}" (${safFolder.scannedCount} files) and found no supported ROM or BIOS files.`,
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
          'Unable to open the Android folder picker. You can still select files or a zipped folder.',
        );
        setStep(candidates.length > 0 ? 'review' : 'pick');
      }
      return;
    }
    folderInputRef.current?.click();
  };

  const handleSelectZipAction = async () => {
    setErrorMsg(null);
    const settings = loadBackendSettings();
    if (nativeAndroid && settings.preferSafImportOnAndroid) {
      await handleSelectFilesAction();
      return;
    }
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
        `Unpacking & scanning ${extracted.length} dropped item(s)...`,
      );
    }
  };

  const toggleSelect = (id: string) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        if (c.status === 'duplicate') return c;
        if (c.targetKind === 'bios' && c.biosStatus === 'invalid_size') return c;
        if (c.targetKind === 'rom' && !getEffectiveSystemId(c)) return c;
        return { ...c, selected: !c.selected };
      }),
    );
  };

  const toggleFolderSelection = (folderName: string) => {
    setCandidates((prev) => {
      const folderReady = prev.filter(
        (c) =>
          c.folderGroup === folderName &&
          c.status === 'ready' &&
          (c.targetKind === 'bios' || getEffectiveSystemId(c) !== null),
      );
      if (folderReady.length === 0) return prev;
      const allSelected = folderReady.every((c) => c.selected);
      const nextVal = !allSelected;
      return prev.map((c) => {
        if (
          c.folderGroup === folderName &&
          c.status === 'ready' &&
          (c.targetKind === 'bios' || getEffectiveSystemId(c) !== null)
        ) {
          return { ...c, selected: nextVal };
        }
        return c;
      });
    });
  };

  const toggleFolderCollapsed = (folderName: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderName)) {
        next.delete(folderName);
      } else {
        next.add(folderName);
      }
      return next;
    });
  };

  const handleSystemOverride = (id: string, systemId: SystemId) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const wasUnsupported = c.status === 'unsupported';
        return {
          ...c,
          targetKind: 'rom',
          overrideSystemId: systemId,
          status: wasUnsupported ? 'ready' : c.status,
          selected: c.status === 'duplicate' ? false : true,
        };
      }),
    );
  };

  const handleToggleBinTarget = (id: string) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id !== id || c.status === 'duplicate') return c;
        if (c.targetKind === 'bios') {
          return {
            ...c,
            targetKind: 'rom',
            overrideSystemId: SystemId.PLAYSTATION,
            status: 'ready',
            selected: true,
            headerSummary: 'PlayStation Disc / Raw Binary Track',
          };
        }
        const validSize = c.sizeBytes === 524288;
        return {
          ...c,
          targetKind: 'bios',
          overrideSystemId: SystemId.PLAYSTATION,
          biosStatus: validSize ? 'verified' : 'invalid_size',
          biosModel: validSize
            ? 'PlayStation 512 KB BIOS'
            : `Unexpected size (${c.sizeBytes.toLocaleString()} bytes, expected 524,288 bytes)`,
          biosRegion: validSize ? 'Size-Verified Local Image' : 'Invalid image length',
          status: validSize ? 'ready' : 'unsupported',
          reason: validSize
            ? undefined
            : 'PlayStation BIOS images must be exactly 524,288 bytes (512 KB).',
          selected: validSize,
          headerSummary: validSize
            ? 'PlayStation 512 KB BIOS · Size-Verified'
            : 'Invalid BIOS size (expected 512 KB)',
        };
      }),
    );
  };

  const selectAllReady = () => {
    setCandidates((prev) =>
      prev.map((c) => ({
        ...c,
        selected:
          c.status === 'ready' &&
          (c.targetKind === 'bios' || getEffectiveSystemId(c) !== null),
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
          (c.targetKind === 'bios'
            ? c.biosStatus !== 'invalid_size'
            : getEffectiveSystemId(c) !== null),
      ),
    [candidates],
  );

  const selectedRomCount = useMemo(
    () => selectedCandidates.filter((c) => c.targetKind === 'rom').length,
    [selectedCandidates],
  );
  const selectedBiosCount = useMemo(
    () => selectedCandidates.filter((c) => c.targetKind === 'bios').length,
    [selectedCandidates],
  );

  const totalRomCount = useMemo(
    () => candidates.filter((c) => c.targetKind === 'rom' && c.status === 'ready').length,
    [candidates],
  );
  const totalBiosCount = useMemo(
    () => candidates.filter((c) => c.targetKind === 'bios' && c.status === 'ready').length,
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
    if (queueFilter === 'roms') {
      return candidates.filter((c) => c.targetKind === 'rom');
    }
    if (queueFilter === 'bios') {
      return candidates.filter((c) => c.targetKind === 'bios');
    }
    if (queueFilter === 'issues') {
      return candidates.filter((c) => c.status !== 'ready');
    }
    return candidates;
  }, [candidates, queueFilter]);

  const groupedFolders = useMemo(() => {
    const map = new Map<string, StagedRomCandidate[]>();
    for (const item of visibleCandidates) {
      const key = item.folderGroup || 'Selected Files';
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return Array.from(map.entries());
  }, [visibleCandidates]);

  const commitButtonLabel = useMemo(() => {
    if (selectedRomCount > 0 && selectedBiosCount > 0) {
      return `Import ${selectedRomCount} ROM${selectedRomCount === 1 ? '' : 's'} & ${selectedBiosCount} BIOS`;
    }
    if (selectedBiosCount > 0) {
      return `Import ${selectedBiosCount} BIOS Image${selectedBiosCount === 1 ? '' : 's'}`;
    }
    return `Import ${selectedRomCount} ROM${selectedRomCount === 1 ? '' : 's'}`;
  }, [selectedBiosCount, selectedRomCount]);

  const handleCommitInstall = async () => {
    if (selectedCandidates.length === 0) return;
    setStep('importing');
    setErrorMsg(null);
    setImportProgress({
      done: 0,
      total: selectedCandidates.length,
      currentName: selectedCandidates[0].title,
    });

    const addedGames: GameEntry[] = [];
    const addedBios: BiosEntry[] = [];
    const skipped: Array<{ fileName: string; reason: string }> = [];
    const committedNativePaths = new Set<string>();

    for (let i = 0; i < selectedCandidates.length; i++) {
      const item = selectedCandidates[i];
      setImportProgress({
        done: i,
        total: selectedCandidates.length,
        currentName: item.title,
      });

      if (!item.file) {
        skipped.push({
          fileName: item.fileName,
          reason: 'File payload missing from staged queue.',
        });
        continue;
      }

      if (item.targetKind === 'bios') {
        try {
          const biosEntry = await gameRepository.importBiosFile(
            item.file,
            getEffectiveSystemId(item) ?? SystemId.PLAYSTATION,
          );
          addedBios.push(biosEntry);
          if (item.nativeStoragePath) {
            committedNativePaths.add(item.nativeStoragePath);
          }
        } catch {
          skipped.push({
            fileName: item.fileName,
            reason: 'Failed to store BIOS image in offline BIOS Vault.',
          });
        }
        continue;
      }

      const sysId = getEffectiveSystemId(item);
      if (!sysId) {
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
          sourcePath: item.sourcePath,
          folderOrigin: item.folderGroup,
        });

        if (report.imported.length > 0) {
          addedGames.push(...report.imported);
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
      currentName: 'Finalizing offline storage...',
    });

    await cleanupUncommittedAndroidFiles(candidates, committedNativePaths);
    await onImportComplete();

    setInstalledGames(addedGames);
    setInstalledBios(addedBios);
    setImportSkipped(skipped);
    setCandidates([]);
    setSkippedEntries([]);
    setStep('complete');
  };

  const firstPlayableInstalled = useMemo(
    () => installedGames.find((g) => isCoreRunnable(g.systemId)) ?? null,
    [installedGames],
  );

  const renderCandidateRow = (item: StagedRomCandidate) => {
    const effectiveSys = getEffectiveSystemId(item);
    const playable = isCandidatePlayable(item);
    const isDup = item.status === 'duplicate';
    const isBios = item.targetKind === 'bios';
    const disabledCheckbox =
      isDup ||
      (isBios ? item.biosStatus === 'invalid_size' : !effectiveSys);

    return (
      <div
        key={item.id}
        className={`px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
          item.selected ? 'bg-[#0E1638]' : 'bg-[#0A102B]/90 opacity-85'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <label className="min-h-[44px] min-w-[44px] -m-2 flex items-center justify-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={item.selected}
              disabled={disabledCheckbox}
              onChange={() => toggleSelect(item.id)}
              aria-label={`Select ${item.title}`}
              className="w-4 h-4 accent-amber-400 rounded cursor-pointer disabled:opacity-40"
            />
          </label>

          <div className="min-w-0 space-y-0.5 flex-1">
            <div className="text-sm font-semibold text-white truncate">
              {item.title}
            </div>
            <div className="text-[11px] font-mono text-slate-300 truncate tabular-nums">
              {item.sourcePath} · {formatBytes(item.sizeBytes)}
            </div>

            {item.status === 'duplicate' ? (
              <div className="text-[11px] text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{item.reason}</span>
              </div>
            ) : item.status === 'unsupported' ? (
              <div className="text-[11px] text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{item.reason}</span>
              </div>
            ) : isBios ? (
              <div className="text-[11px] text-sky-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>BIOS Vault · {item.headerSummary}</span>
              </div>
            ) : (
              <div
                className={`text-[11px] flex items-center gap-1.5 ${
                  playable ? 'text-emerald-300' : 'text-slate-200'
                }`}
              >
                {playable ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Ready to Play · {item.headerSummary}</span>
                  </>
                ) : (
                  <>
                    <Cpu className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                    <span>Catalog Only · {item.headerSummary}</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Controls: Target Console / BIOS Vault Route */}
        {!isDup && (
          <div className="flex items-center gap-2 shrink-0 pl-9 sm:pl-0">
            {item.canToggleBiosMode && (
              <button
                type="button"
                onClick={() => handleToggleBinTarget(item.id)}
                className="min-h-[40px] px-2.5 py-1.5 text-xs font-semibold text-sky-200 bg-[#080D24] border-2 border-sky-400/40 hover:border-amber-400 rounded-lg whitespace-nowrap shrink-0 transition-colors"
              >
                {isBios ? 'Use as PS1 Disc' : 'Use as BIOS'}
              </button>
            )}

            {isBios ? (
              <span className="text-xs font-mono font-semibold text-sky-300 whitespace-nowrap">
                PlayStation BIOS
              </span>
            ) : (
              <select
                aria-label={`Console for ${item.title}`}
                value={effectiveSys ?? ''}
                onChange={(e) => {
                  if (e.target.value) {
                    handleSystemOverride(item.id, e.target.value as SystemId);
                  }
                }}
                className="min-h-[40px] px-2.5 py-1.5 text-xs font-medium text-white bg-[#080D24] border-2 border-slate-300/35 rounded-lg focus:border-amber-400"
              >
                {!effectiveSys && <option value="">Choose console...</option>}
                {SYSTEM_CATALOG.map((sys) => (
                  <option key={sys.id} value={sys.id}>
                    {sys.shortName}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>
    );
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rom-installer-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#06091A]/85 backdrop-blur-sm md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      {/* Hidden Web Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={[...ALL_SUPPORTED_EXTENSIONS, '.rom'].join(',')}
        onChange={(e) =>
          handleWebInputPicked(
            e.target.files,
            'Scanning selected ROM & BIOS files...',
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
            'Scanning folder and nested ZIPs...',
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
            'Unzipping folder & nested archives...',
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
        className={`relative w-full md:max-w-4xl max-h-[92vh] md:max-h-[88vh] flex flex-col rounded-t-2xl md:rounded-xl bg-[#090D22] border-2 shadow-2xl overflow-hidden transition-colors ${
          isDragOver ? 'border-amber-400' : 'border-slate-300/45'
        }`}
      >
        {/* Mobile Sheet Drag Handle */}
        <div className="md:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-white/30" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/20 bg-[#070B1E] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="rom-installer-title"
              className="text-lg font-bold text-white tracking-tight truncate"
            >
              Unzip &amp; Install ROMs / BIOS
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
                2. Preview Contents
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  step === 'importing' || step === 'complete'
                    ? 'text-amber-300 font-semibold'
                    : ''
                }
              >
                3. Import Offline
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={step === 'importing'}
            onClick={handleClose}
            aria-label="Close ROM & Archive Installer"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white hover:bg-white/[0.1] disabled:opacity-40 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-amber-950/85 border-2 border-amber-400/55 text-xs text-amber-100 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* === STEP 1: CHOOSE SOURCE === */}
          {step === 'pick' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <button
                  type="button"
                  onClick={() => void handleSelectZipAction()}
                  className="min-h-[124px] p-4 rounded-xl bg-[#0A102B] border-2 border-amber-400/65 hover:border-amber-300 text-left flex flex-col justify-between gap-3 transition-colors group"
                >
                  <Archive className="w-6 h-6 text-amber-300" />
                  <div>
                    <div className="text-sm font-bold text-white group-hover:text-amber-200">
                      Unzip Folder (.zip)
                    </div>
                    <p className="mt-1 text-xs text-slate-200 leading-snug">
                      Unpacks subfolders, nested ZIPs, ROMs, and PlayStation BIOS images for preview.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleSelectFolderAction()}
                  className="min-h-[124px] p-4 rounded-xl bg-[#0A102B] border-2 border-slate-300/35 hover:border-amber-400 text-left flex flex-col justify-between gap-3 transition-colors group"
                >
                  <FolderOpen className="w-6 h-6 text-sky-300" />
                  <div>
                    <div className="text-sm font-bold text-white group-hover:text-amber-200">
                      Import a Folder
                    </div>
                    <p className="mt-1 text-xs text-slate-300 leading-snug">
                      {nativeAndroid
                        ? 'Scan a ROMs folder on internal storage or SD card.'
                        : 'Scan an unzipped folder, subfolders, and any ZIPs inside.'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleSelectFilesAction()}
                  className="min-h-[124px] p-4 rounded-xl bg-[#0A102B] border-2 border-slate-300/35 hover:border-amber-400 text-left flex flex-col justify-between gap-3 transition-colors group"
                >
                  <FilePlus2 className="w-6 h-6 text-emerald-300" />
                  <div>
                    <div className="text-sm font-bold text-white group-hover:text-amber-200">
                      Select Individual Files
                    </div>
                    <p className="mt-1 text-xs text-slate-300 leading-snug">
                      {nativeAndroid
                        ? 'Pick ROMs, BIOS .bin, or .zip packs via Android Storage Access.'
                        : 'Pick individual .nes, .sfc, .md, .gb, .gba, .bin, or .zip files.'}
                    </p>
                  </div>
                </button>
              </div>

              {!nativeAndroid && (
                <div
                  className={`p-4 rounded-xl border-2 border-dashed text-center transition-colors ${
                    isDragOver
                      ? 'border-amber-400 bg-amber-400/15'
                      : 'border-slate-300/35 bg-[#070B1E]'
                  }`}
                >
                  <div className="flex items-center justify-center gap-2 text-xs font-semibold text-white">
                    <Upload className="w-4 h-4 text-amber-300" />
                    Drag &amp; drop any zipped folder (.zip), ROM folder, or BIOS file here
                  </div>
                  <p className="mt-1 text-[11px] text-slate-300">
                    Unpacks nested ZIPs up to 3 levels offline · Arcade romsets stay intact · Duplicates blocked via SHA-256
                  </p>
                </div>
              )}

              {/* Supported Systems & Quick Actions */}
              <div className="pt-3 border-t border-white/15 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-xs font-bold text-amber-200">
                    Supported Systems &amp; Folder Auto-Routing (21 Systems)
                  </h3>
                  <span className="text-[11px] text-slate-300">
                    17 systems playable offline · Subfolder names route automatically
                  </span>
                </div>

                <div className="divide-y divide-white/10 rounded-lg bg-[#0A102B] border-2 border-slate-300/30 text-xs">
                  {SYSTEM_CATALOG.map((sys) => {
                    const playable = isCoreRunnable(sys.id);
                    const core = getCoreForSystem(sys.id);
                    return (
                      <div
                        key={sys.id}
                        className="px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-semibold text-white">
                            {sys.shortName}
                          </span>
                          <span className="font-mono text-[11px] text-amber-200/85">
                            /{sys.folderAliases.slice(0, 3).join(', /')}
                          </span>
                          <span className="font-mono text-[11px] text-slate-300 truncate">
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
                              Ready ({core.displayName})
                            </>
                          ) : (
                            <>
                              <Cpu className="w-3.5 h-3.5 text-amber-300" />
                              Catalog &amp; Routing Only
                            </>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>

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
                    {biosBusy ? 'Validating BIOS...' : 'Import Single PS1 BIOS'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* === SCANNING / UNPACKING STATE === */}
          {step === 'scanning' && (
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-3">
              <Loader2 className="w-8 h-8 text-amber-300 animate-spin" />
              <div className="text-sm font-bold text-white">{scanLabel}</div>
              <div className="text-xs font-mono text-slate-300 tabular-nums flex flex-wrap items-center justify-center gap-2">
                {scanProgress.total > 0 && (
                  <span>
                    Source {Math.min(scanProgress.done + 1, scanProgress.total)} of{' '}
                    {scanProgress.total}
                  </span>
                )}
                {scanProgress.unpackedZips > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{scanProgress.unpackedZips} ZIP unpacked</span>
                  </>
                )}
                {scanProgress.romCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-300">
                      {scanProgress.romCount} ROMs
                    </span>
                  </>
                )}
                {scanProgress.biosCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-300">
                      {scanProgress.biosCount} BIOS
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* === STEP 2: ARCHIVE PREVIEW & SELECTION === */}
          {step === 'review' && (
            <div className="space-y-4">
              {warnings.length > 0 && (
                <div className="p-3 rounded-lg bg-[#0C1838] border-2 border-sky-400/45 text-xs text-sky-100 space-y-1">
                  {warnings.map((w, idx) => (
                    <div key={idx}>{w}</div>
                  ))}
                </div>
              )}

              {/* Unboxed Summary Line */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  <span className="text-emerald-300 font-semibold">
                    {totalRomCount} ROM{totalRomCount === 1 ? '' : 's'} ready
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-sky-300 font-semibold">
                    {totalBiosCount} BIOS ready
                  </span>
                  {issueCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-300">
                        {issueCount} duplicate/issue
                      </span>
                    </>
                  )}
                  {skippedEntries.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-300">
                        {skippedEntries.length} non-game skipped
                      </span>
                    </>
                  )}
                </div>

                {/* Folder vs Flat View Switch */}
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#070B1E] border border-slate-300/30">
                  <button
                    type="button"
                    onClick={() => setPreviewLayout('folders')}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                      previewLayout === 'folders'
                        ? 'bg-amber-400 text-[#090D22]'
                        : 'text-slate-200 hover:text-amber-200'
                    }`}
                  >
                    <Folder className="w-3.5 h-3.5" />
                    By Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewLayout('flat')}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                      previewLayout === 'flat'
                        ? 'bg-amber-400 text-[#090D22]'
                        : 'text-slate-200 hover:text-amber-200'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    Flat List
                  </button>
                </div>
              </div>

              {/* Filter Tabs & Bulk Selection */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#070B1E] border border-slate-300/30 rounded-lg self-start">
                  {(
                    [
                      ['all', `All (${candidates.length})`],
                      [
                        'roms',
                        `ROMs (${candidates.filter((c) => c.targetKind === 'rom').length})`,
                      ],
                      [
                        'bios',
                        `BIOS (${candidates.filter((c) => c.targetKind === 'bios').length})`,
                      ],
                      ['issues', `Issues (${issueCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setQueueFilter(key)}
                      className={`min-h-[36px] px-2.5 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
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
                    className="min-h-[36px] px-2.5 py-1 text-amber-200 hover:text-amber-100 font-semibold whitespace-nowrap shrink-0"
                  >
                    Select Ready
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="min-h-[36px] px-2.5 py-1 text-slate-300 hover:text-white font-medium whitespace-nowrap shrink-0"
                  >
                    Deselect All
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('pick')}
                    className="min-h-[36px] retro-btn-cobalt px-3 py-1 text-xs font-semibold text-white rounded-md whitespace-nowrap shrink-0"
                  >
                    + Add More
                  </button>
                </div>
              </div>

              {/* Preview List (Grouped by Folder or Flat) */}
              {visibleCandidates.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#0A102B] border-2 border-slate-300/30 text-center text-xs text-slate-300">
                  No unpacked items match this filter.
                </div>
              ) : previewLayout === 'folders' ? (
                <div className="space-y-3">
                  {groupedFolders.map(([folderName, folderItems]) => {
                    const isCollapsed = collapsedFolders.has(folderName);
                    const folderReady = folderItems.filter(
                      (c) =>
                        c.status === 'ready' &&
                        (c.targetKind === 'bios' ||
                          getEffectiveSystemId(c) !== null),
                    );
                    const selectedInFolder = folderReady.filter(
                      (c) => c.selected,
                    ).length;
                    const allFolderSelected =
                      folderReady.length > 0 &&
                      selectedInFolder === folderReady.length;

                    return (
                      <div
                        key={folderName}
                        className="rounded-xl bg-[#0A102B] border-2 border-slate-300/35 overflow-hidden"
                      >
                        {/* Folder Header Row */}
                        <div className="px-3.5 py-2.5 bg-[#070B1E] border-b border-white/15 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <label className="min-h-[40px] min-w-[40px] -m-1.5 flex items-center justify-center cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={allFolderSelected}
                                disabled={folderReady.length === 0}
                                onChange={() =>
                                  toggleFolderSelection(folderName)
                                }
                                aria-label={`Select all in ${folderName}`}
                                className="w-4 h-4 accent-amber-400 rounded cursor-pointer disabled:opacity-35"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => toggleFolderCollapsed(folderName)}
                              className="min-h-[36px] flex items-center gap-2 min-w-0 text-left flex-1 group"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-amber-300 shrink-0" />
                              )}
                              <Folder className="w-4 h-4 text-sky-300 shrink-0" />
                              <span className="text-xs font-mono font-bold text-white group-hover:text-amber-200 truncate">
                                {folderName}
                              </span>
                            </button>
                          </div>

                          <span className="text-[11px] font-mono text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                            {selectedInFolder}/{folderItems.length} selected
                          </span>
                        </div>

                        {!isCollapsed && (
                          <div className="divide-y divide-white/10">
                            {folderItems.map(renderCandidateRow)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="divide-y divide-white/10 rounded-xl bg-[#0A102B] border-2 border-slate-300/35 overflow-hidden">
                  {visibleCandidates.map(renderCandidateRow)}
                </div>
              )}

              {/* Collapsible Skipped Archive Files Disclosure */}
              {skippedEntries.length > 0 && (
                <div className="rounded-xl bg-[#070B1E] border-2 border-slate-300/25 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowSkippedDrawer((v) => !v)}
                    className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-200 hover:text-white transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 font-semibold">
                      {showSkippedDrawer ? (
                        <ChevronDown className="w-4 h-4 text-amber-300" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      )}
                      Skipped archive files ({skippedEntries.length})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Non-ROM / non-BIOS files excluded from import
                    </span>
                  </button>
                  {showSkippedDrawer && (
                    <div className="divide-y divide-white/10 border-t border-white/10">
                      {skippedEntries.map((entry) => (
                        <div
                          key={entry.id}
                          className="px-4 py-2 flex items-center justify-between gap-3 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-slate-200 truncate">
                              {entry.sourcePath}
                            </div>
                            <div className="text-slate-400">{entry.reason}</div>
                          </div>
                          <span className="font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                            {formatBytes(entry.sizeBytes)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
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
                  Importing to Offline Storage
                </div>
                <div className="mt-1 text-xs text-slate-300 truncate">
                  {importProgress.currentName}
                </div>
              </div>
              <div className="w-full h-2.5 rounded-full bg-white/15 overflow-hidden">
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
                {importProgress.done} / {importProgress.total} items saved
              </div>
            </div>
          )}

          {/* === STEP 3B: COMPLETION SUMMARY === */}
          {step === 'complete' && (
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-xl bg-emerald-950/60 border-2 border-emerald-400/50 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-base font-bold text-white">
                    {installedGames.length > 0 && installedBios.length > 0
                      ? `Imported ${installedGames.length} ROM${installedGames.length === 1 ? '' : 's'} & ${installedBios.length} BIOS image${installedBios.length === 1 ? '' : 's'}`
                      : installedBios.length > 0
                        ? `Imported ${installedBios.length} BIOS image${installedBios.length === 1 ? '' : 's'} to BIOS Vault`
                        : `Imported ${installedGames.length} ${installedGames.length === 1 ? 'game' : 'games'} to offline storage`}
                  </div>
                  <p className="text-xs text-slate-200">
                    All imported files are SHA-256 verified and stored locally on this device for offline use.
                  </p>
                </div>
              </div>

              {installedBios.length > 0 && (
                <div className="divide-y divide-white/10 rounded-xl bg-[#0A102B] border-2 border-sky-400/40">
                  {installedBios.map((bios) => (
                    <div
                      key={bios.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                          <span className="truncate">{bios.fileName}</span>
                        </div>
                        <div className="text-[11px] font-mono text-sky-200 tabular-nums">
                          {bios.detectedModel} · {bios.region} ·{' '}
                          {formatBytes(bios.sizeBytes)}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-emerald-300 whitespace-nowrap">
                        BIOS Vault
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {installedGames.length > 0 && (
                <div className="divide-y divide-white/10 rounded-xl bg-[#0A102B] border-2 border-slate-300/35">
                  {installedGames.slice(0, 8).map((game) => (
                    <div
                      key={game.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {game.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-300 tabular-nums">
                          {SYSTEM_BY_ID[game.systemId].shortName} ·{' '}
                          {formatBytes(game.sizeBytes)}
                        </div>
                      </div>
                      {isCoreRunnable(game.systemId) ? (
                        <button
                          type="button"
                          onClick={() => {
                            handleClose();
                            onLaunchGame(game);
                          }}
                          className="min-h-[38px] retro-btn-gold inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap shrink-0"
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
                    <div className="px-3.5 py-2 text-[11px] text-slate-300 tabular-nums">
                      + {installedGames.length - 8} more titles on your shelf
                    </div>
                  )}
                </div>
              )}

              {importSkipped.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-950/75 border-2 border-amber-400/45 text-xs text-amber-100 space-y-1">
                  <div className="font-semibold">
                    Skipped {importSkipped.length} file
                    {importSkipped.length === 1 ? '' : 's'}:
                  </div>
                  {importSkipped.slice(0, 4).map((s, idx) => (
                    <div key={idx} className="text-[11px] text-amber-200">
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
          <div className="px-5 py-3.5 border-t border-white/20 bg-[#070B1E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center justify-between sm:justify-start gap-3 text-xs">
              <button
                type="button"
                onClick={() => setStep('pick')}
                className="min-h-[44px] inline-flex items-center gap-1 text-slate-200 hover:text-white font-medium whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              <span className="text-slate-200 font-mono tabular-nums">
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
              {commitButtonLabel}
            </button>
          </div>
        )}

        {step === 'complete' && (
          <div className="px-5 py-3.5 border-t border-white/20 bg-[#070B1E] flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => resetModal()}
              className="min-h-[44px] retro-btn-cobalt px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap"
            >
              Unzip Another Pack
            </button>

            {installedBios.length > 0 && onOpenCoresAndBios && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenCoresAndBios();
                }}
                className="min-h-[44px] retro-btn-cobalt px-4 py-2 text-xs font-semibold text-sky-200 rounded-lg whitespace-nowrap"
              >
                Open Cores &amp; BIOS
              </button>
            )}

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
