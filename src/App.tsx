import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Download,
  FolderPlus,
  Gamepad2,
  HardDrive,
  LayoutGrid,
  Settings,
  Upload,
} from 'lucide-react';
import {
  ALL_SUPPORTED_EXTENSIONS,
  BiosEntry,
  GameEntry,
  SystemId,
} from './domain/game';
import {
  gameRepository,
  ImportOptions,
  normalizeGameTitleKey,
} from './data/gameRepository';
import {
  ControlBinding,
  ControllerProfile,
  DEFAULT_CONTROL_BINDINGS,
  loadControllerProfiles,
  saveControllerProfiles,
} from './input/controllerInput';
import {
  DisplayPreferences,
  loadDisplayPreferences,
  saveDisplayPreferences,
} from './emulation/emulatorCore';
import {
  APP_VERSION,
  ClassicArcadeStorage,
  initAndroidChrome,
  isNativeAndroid,
  resolveApiUrl,
} from './platform/androidBridge';
import {
  extractFilesFromDataTransfer,
  ScanSourceItem,
} from './data/romInstaller';
import {
  CoresAndBiosView,
  SettingsHubSection,
} from './components/CoresAndBiosView';
import { DiagnosticCoreSurface } from './components/DiagnosticCoreSurface';
import { DownloadsHubView, DownloadsSubTab } from './components/DownloadsHubView';
import { GameDetailDrawer } from './components/GameDetailDrawer';
import { PocketCabinetShelf } from './components/PocketCabinetShelf';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RomInstallerModal } from './components/RomInstallerModal';
import { SystemCatalogView } from './components/SystemCatalogView';
import { ScannedDriveRomItem } from './components/UsbDrivePanel';
import {
  fetchGitHubRepoRomCatalog,
  GitHubRepoConfig,
  GitHubRomCatalogItem,
  loadGitHubRepoConfig,
  loadGitHubSessionToken,
  saveGitHubRepoConfig,
  saveGitHubSessionToken,
} from './data/githubRepo';
import retroMuralBg from './assets/retro-mural-bg.jpeg';

type NavTab = 'library' | 'systems' | 'downloads' | 'cores';

interface ToastBanner {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('library');
  const [settingsSection, setSettingsSection] =
    useState<SettingsHubSection>('controls');
  const [downloadsSubTab, setDownloadsSubTab] =
    useState<DownloadsSubTab>('usb_drive');
  const [games, setGames] = useState<GameEntry[]>([]);
  const [biosList, setBiosList] = useState<BiosEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);

  const [activeSystemId, setActiveSystemId] = useState<SystemId>(SystemId.NES);

  const [controllerState, setControllerState] = useState<{
    profiles: ControllerProfile[];
    activeProfileId: string;
  }>(() => loadControllerProfiles());

  const activeProfile = useMemo(
    () =>
      controllerState.profiles.find(
        (p) => p.id === controllerState.activeProfileId,
      ) ?? controllerState.profiles[0],
    [controllerState],
  );

  const bindings = activeProfile?.bindings ?? DEFAULT_CONTROL_BINDINGS;

  const [displayPrefs, setDisplayPrefs] = useState<DisplayPreferences>(() =>
    loadDisplayPreferences(),
  );
  const [githubConfig, setGithubConfig] = useState<GitHubRepoConfig>(() =>
    loadGitHubRepoConfig(),
  );
  const [githubToken, setGithubToken] = useState<string>(() =>
    loadGitHubSessionToken(),
  );
  const [githubRomItems, setGithubRomItems] = useState<GitHubRomCatalogItem[]>(
    [],
  );

  const [inspectedGameId, setInspectedGameId] = useState<string | null>(null);
  const [activeLaunch, setActiveLaunch] = useState<{
    open: boolean;
    game: GameEntry | null;
    onlineRomBytes?: ArrayBuffer | null;
  }>({ open: false, game: null, onlineRomBytes: null });
  const [installerOpen, setInstallerOpen] = useState(false);
  const [droppedInstallerItems, setDroppedInstallerItems] = useState<
    ScanSourceItem[] | null
  >(null);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [toast, setToast] = useState<ToastBanner | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const notify = useCallback(
    (message: string, tone: ToastBanner['tone'] = 'info') => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((curr) => (curr?.id === id ? null : curr));
      }, 4000);
    },
    [],
  );

  const refreshLibrary = useCallback(async () => {
    try {
      const [loadedGames, loadedBios] = await Promise.all([
        gameRepository.listGames(),
        gameRepository.listBios(),
      ]);
      setGames(loadedGames);
      setBiosList(loadedBios);
      setStorageError(null);
    } catch {
      setStorageError(
        'Browser local storage could not be accessed in this context.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void initAndroidChrome();
    void (async () => {
      await gameRepository.purgeLegacyBundledGames().catch(() => 0);
      await gameRepository.deduplicateGames().catch(() => 0);
      await refreshLibrary();
    })();
  }, [refreshLibrary]);

  const handleChangeBindings = useCallback((next: ControlBinding[]) => {
    setControllerState((prev) => {
      const updatedProfiles = prev.profiles.map((p) =>
        p.id === prev.activeProfileId ? { ...p, bindings: next } : p,
      );
      saveControllerProfiles(updatedProfiles, prev.activeProfileId);
      return { ...prev, profiles: updatedProfiles };
    });
  }, []);

  const handleSelectProfile = useCallback(
    (profileId: string) => {
      setControllerState((prev) => {
        if (!prev.profiles.some((p) => p.id === profileId)) return prev;
        saveControllerProfiles(prev.profiles, profileId);
        return { ...prev, activeProfileId: profileId };
      });
      const chosen = controllerState.profiles.find((p) => p.id === profileId);
      if (chosen) {
        notify(`Switched controller profile to "${chosen.name}".`, 'info');
      }
    },
    [controllerState.profiles, notify],
  );

  const handleCreateProfile = useCallback(
    (name: string, customBindings?: ControlBinding[]) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const newId = `profile_${Date.now()}`;
      setControllerState((prev) => {
        const current =
          prev.profiles.find((p) => p.id === prev.activeProfileId) ??
          prev.profiles[0];
        const sourceBindings = customBindings ?? current?.bindings ?? DEFAULT_CONTROL_BINDINGS;
        const nextProfile: ControllerProfile = {
          id: newId,
          name: trimmed,
          bindings: sourceBindings.map((b) => ({ ...b })),
        };
        const updatedProfiles = [...prev.profiles, nextProfile];
        saveControllerProfiles(updatedProfiles, newId);
        return { profiles: updatedProfiles, activeProfileId: newId };
      });
      notify(`Saved new controller profile "${trimmed}".`, 'success');
    },
    [notify],
  );

  const handleRenameProfile = useCallback(
    (profileId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      setControllerState((prev) => {
        const updatedProfiles = prev.profiles.map((p) =>
          p.id === profileId ? { ...p, name: trimmed } : p,
        );
        saveControllerProfiles(updatedProfiles, prev.activeProfileId);
        return { ...prev, profiles: updatedProfiles };
      });
      notify(`Renamed controller profile to "${trimmed}".`, 'info');
    },
    [notify],
  );

  const handleDeleteProfile = useCallback(
    (profileId: string) => {
      setControllerState((prev) => {
        if (prev.profiles.length <= 1) return prev;
        const remaining = prev.profiles.filter((p) => p.id !== profileId);
        const nextActive =
          prev.activeProfileId === profileId
            ? remaining[0].id
            : prev.activeProfileId;
        saveControllerProfiles(remaining, nextActive);
        return { profiles: remaining, activeProfileId: nextActive };
      });
      notify('Deleted controller profile.', 'info');
    },
    [notify],
  );

  const handleChangeDisplayPrefs = useCallback((next: DisplayPreferences) => {
    setDisplayPrefs(next);
    saveDisplayPreferences(next);
  }, []);

  const handleChangeGithubConfig = useCallback(
    (next: GitHubRepoConfig) => {
      setGithubConfig(next);
      saveGitHubRepoConfig(next);
      notify(
        `Connected to github.com/${next.owner}/${next.repo} (${next.branch}).`,
        'success',
      );
    },
    [notify],
  );

  const handleChangeGithubToken = useCallback((nextToken: string) => {
    const cleaned = nextToken.trim();
    setGithubToken(cleaned);
    saveGitHubSessionToken(cleaned);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchGitHubRepoRomCatalog(githubConfig, githubToken)
      .then((items) => {
        if (active) setGithubRomItems(items);
      })
      .catch(() => {
        if (active) setGithubRomItems([]);
      });
    return () => {
      active = false;
    };
  }, [githubConfig, githubToken]);

  const handleImportFiles = useCallback(
    async (
      files: FileList | File[] | null,
      options?: ImportOptions,
    ): Promise<GameEntry[]> => {
      if (!files || files.length === 0) return [];
      try {
        const report = await gameRepository.importFiles(files, options);
        await refreshLibrary();

        if (report.imported.length > 0 && report.skipped.length === 0) {
          notify(
            `Added ${report.imported.length} ${
              report.imported.length === 1 ? 'title' : 'titles'
            } to your library.`,
            'success',
          );
          if (!options?.systemOverride) {
            setActiveTab('library');
          }
        } else if (report.imported.length > 0 && report.skipped.length > 0) {
          notify(
            `Imported ${report.imported.length} title(s); skipped ${report.skipped.length} (${report.skipped[0].reason})`,
            'warning',
          );
          if (!options?.systemOverride) {
            setActiveTab('library');
          }
        } else if (report.skipped.length > 0) {
          notify(
            `No files imported: ${report.skipped[0].fileName} — ${report.skipped[0].reason}`,
            'warning',
          );
        }
        return report.imported;
      } catch {
        notify('Failed to import files.', 'warning');
        return [];
      } finally {
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    },
    [notify, refreshLibrary],
  );

  const handleImportRemoteFile = useCallback(
    async (
      file: File,
      options?: ImportOptions,
    ): Promise<GameEntry | null> => {
      try {
        const report = await gameRepository.importFiles([file], options);
        await refreshLibrary();
        if (report.imported.length > 0) {
          return report.imported[0];
        }
        const latest = await gameRepository.listGames();
        const targetTitleKey = normalizeGameTitleKey(
          options?.customTitle?.trim() || file.name,
        );
        const targetName = file.name.trim().toLowerCase();
        return (
          latest.find(
            (g) =>
              (options?.systemOverride ? g.systemId === options.systemOverride : true) &&
              (g.fileName.trim().toLowerCase() === targetName ||
                (targetTitleKey !== '' &&
                  normalizeGameTitleKey(g.title || g.fileName) === targetTitleKey)),
          ) ?? null
        );
      } catch {
        notify('Unable to prepare game for playback.', 'warning');
        return null;
      }
    },
    [notify, refreshLibrary],
  );

  const handleUpdateGame = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<
          GameEntry,
          | 'title'
          | 'favorite'
          | 'notes'
          | 'lastPlayedAt'
          | 'playTimeSeconds'
          | 'customCoverDataUrl'
          | 'lastSaveThumbnail'
          | 'lastSaveMeta'
          | 'lockedOffline'
          | 'sourceAttribution'
          | 'licenseLabel'
          | 'folderOrigin'
        >
      >,
    ) => {
      if (id.startsWith('online_')) return;
      await gameRepository.updateGame(id, patch);
      await refreshLibrary();
    },
    [refreshLibrary],
  );

  const handleDeleteGame = useCallback(
    async (id: string) => {
      await gameRepository.deleteGame(id);
      await refreshLibrary();
      notify('Removed title from local library.', 'info');
    },
    [notify, refreshLibrary],
  );

  const handleImportBios = useCallback(
    async (file: File) => {
      const entry = await gameRepository.importBiosFile(file);
      await refreshLibrary();
      if (entry.status === 'verified') {
        notify(`Validated BIOS: ${entry.detectedModel}.`, 'success');
      } else {
        notify(`Stored BIOS with warning: ${entry.detectedModel}.`, 'warning');
      }
    },
    [notify, refreshLibrary],
  );

  const handleDeleteBios = useCallback(
    async (id: string) => {
      await gameRepository.deleteBios(id);
      await refreshLibrary();
      notify('Removed BIOS file from local vault.', 'info');
    },
    [notify, refreshLibrary],
  );

  const handleLaunchGame = useCallback(
    (game: GameEntry) => {
      if (!game.id.startsWith('online_')) {
        void gameRepository
          .updateGame(game.id, { lastPlayedAt: Date.now() })
          .then(refreshLibrary);
      }
      setInspectedGameId(null);
      setActiveLaunch({ open: true, game, onlineRomBytes: null });
    },
    [refreshLibrary],
  );

  const handleLaunchOnlineGame = useCallback(
    (game: GameEntry, romBytes: ArrayBuffer) => {
      setInspectedGameId(null);
      setActiveLaunch({ open: true, game, onlineRomBytes: romBytes });
    },
    [],
  );

  const handleExportManifest = useCallback(() => {
    const manifest = {
      app: 'CLASSIC ARCADE',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      displayPreferences: displayPrefs,
      controllerProfiles: controllerState.profiles,
      activeControllerProfileId: controllerState.activeProfileId,
      games: games.map(
        ({
          id,
          title,
          fileName,
          systemId,
          extension,
          sizeBytes,
          sha256,
          favorite,
          notes,
          playTimeSeconds,
        }) => ({
          id,
          title,
          fileName,
          systemId,
          extension,
          sizeBytes,
          sha256,
          favorite,
          notes,
          playTimeSeconds: playTimeSeconds ?? 0,
        }),
      ),
      bios: biosList.map(
        ({
          fileName,
          systemId,
          sizeBytes,
          sha256,
          detectedModel,
          status,
        }) => ({
          fileName,
          systemId,
          sizeBytes,
          sha256,
          detectedModel,
          status,
        }),
      ),
    };
    const jsonContent = JSON.stringify(manifest, null, 2);

    if (isNativeAndroid()) {
      void ClassicArcadeStorage.exportBackupJson({
        jsonContent,
        fileName: 'classic-arcade-backup.json',
      })
        .then((res) => {
          if (res.exported) {
            notify('Exported CLASSIC ARCADE backup via Android Storage.', 'success');
          }
        })
        .catch(() => {
          notify('Could not export backup via Android Storage.', 'warning');
        });
      return;
    }

    const blob = new Blob([jsonContent], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'classic-arcade-backup.json';
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported CLASSIC ARCADE backup JSON.', 'success');
  }, [biosList, controllerState, displayPrefs, games, notify]);

  const handleRestoreBackup = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as {
          games?: Array<{
            sha256?: string;
            title?: string;
            favorite?: boolean;
            notes?: string;
          }>;
          displayPreferences?: Partial<DisplayPreferences>;
          controllerProfiles?: ControllerProfile[];
          activeControllerProfileId?: string;
        };

        let restoredGames = 0;
        if (Array.isArray(parsed.games)) {
          const validEntries = parsed.games.filter(
            (g): g is { sha256: string; title?: string; favorite?: boolean; notes?: string } =>
              typeof g?.sha256 === 'string' && g.sha256.length >= 16,
          );
          restoredGames = await gameRepository.restoreMetadataBackup(validEntries);
        }

        if (parsed.displayPreferences && typeof parsed.displayPreferences === 'object') {
          const mergedPrefs: DisplayPreferences = {
            ...displayPrefs,
            ...parsed.displayPreferences,
          };
          setDisplayPrefs(mergedPrefs);
          saveDisplayPreferences(mergedPrefs);
        }

        if (
          Array.isArray(parsed.controllerProfiles) &&
          parsed.controllerProfiles.length > 0 &&
          parsed.controllerProfiles.every(
            (p) =>
              typeof p?.id === 'string' &&
              typeof p?.name === 'string' &&
              Array.isArray(p?.bindings),
          )
        ) {
          const nextActiveId =
            typeof parsed.activeControllerProfileId === 'string' &&
            parsed.controllerProfiles.some(
              (p) => p.id === parsed.activeControllerProfileId,
            )
              ? parsed.activeControllerProfileId
              : parsed.controllerProfiles[0].id;
          setControllerState({
            profiles: parsed.controllerProfiles,
            activeProfileId: nextActiveId,
          });
          saveControllerProfiles(parsed.controllerProfiles, nextActiveId);
        }

        await refreshLibrary();
        notify(
          `Restored settings & metadata for ${restoredGames} matching title${restoredGames === 1 ? '' : 's'}.`,
          'success',
        );
      } catch {
        notify('Invalid CLASSIC ARCADE backup JSON file.', 'warning');
      }
    },
    [displayPrefs, notify, refreshLibrary],
  );

  const handleClearAllStorage = useCallback(async () => {
    await gameRepository.clearAllStorage();
    setInspectedGameId(null);
    await refreshLibrary();
    notify('Cleared local imported ROMs, BIOS files, and save states.', 'info');
  }, [notify, refreshLibrary]);

  const handleMountUsbRoms = useCallback(
    async (
      roms: ScannedDriveRomItem[],
      driveLabel: string,
      _rootPath: string,
    ): Promise<number> => {
      const mounted = await gameRepository.mountUsbDriveRoms(roms, driveLabel);
      await refreshLibrary();
      notify(
        mounted > 0
          ? `Mounted ${mounted} title${mounted === 1 ? '' : 's'} directly from ${driveLabel}.`
          : `All scanned titles from ${driveLabel} are already mounted.`,
        'success',
      );
      return mounted;
    },
    [notify, refreshLibrary],
  );

  const handleImportUsbBios = useCallback(
    async (biosItems: ScannedDriveRomItem[]): Promise<number> => {
      let importedCount = 0;
      for (const item of biosItems) {
        try {
          const res = await fetch(
            resolveApiUrl(`/api/drives/file?path=${encodeURIComponent(item.fullPath)}`),
          );
          if (!res.ok) continue;
          const buf = await res.arrayBuffer();
          const file = new File([buf], item.fileName, {
            type: 'application/octet-stream',
          });
          await gameRepository.importBiosFile(file);
          importedCount++;
        } catch {
          // Skip unreadable BIOS candidate
        }
      }
      if (importedCount > 0) {
        await refreshLibrary();
      }
      return importedCount;
    },
    [refreshLibrary],
  );

  const handleUnmountUsbRoms = useCallback(
    async (driveLabel?: string): Promise<number> => {
      const removed = await gameRepository.unmountUsbDriveRoms(driveLabel);
      await refreshLibrary();
      notify(
        `Unmounted ${removed} USB drive title${removed === 1 ? '' : 's'}.`,
        'info',
      );
      return removed;
    },
    [notify, refreshLibrary],
  );

  const inspectedGame = useMemo(
    () => games.find((g) => g.id === inspectedGameId) ?? null,
    [games, inspectedGameId],
  );

  const triggerFilePicker = () => {
    setInstallerOpen(true);
  };

  return (
    <>
      {/* Full-bleed crisp retro pixel-art mural backdrop (bundled via Vite + public fallback) */}
      <div className="rc-backdrop-root" aria-hidden="true">
        <img
          src={retroMuralBg}
          alt=""
          onError={(e) => {
            const img = e.currentTarget;
            if (!img.dataset.fallbackApplied) {
              img.dataset.fallbackApplied = '1';
              img.src = '/assets/aistudio/Gemini_Generated_Image__1__3226272a.jpeg';
            }
          }}
          className="rc-backdrop-img"
        />
        <div className="rc-backdrop-scrim" />
      </div>

      <div
        className="relative z-10 min-h-screen flex flex-col bg-transparent text-[#F8F7FF] overflow-x-clip"
        onDragOver={(e) => {
          e.preventDefault();
          if (!installerOpen && !isDraggingOver) setIsDraggingOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDraggingOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          if (installerOpen) return;
          void extractFilesFromDataTransfer(e.dataTransfer).then((items) => {
            if (items.length > 0) {
              setDroppedInstallerItems(items);
              setInstallerOpen(true);
            }
          });
        }}
      >
      {/* Hidden Multi-File ROM Picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ALL_SUPPORTED_EXTENSIONS.join(',')}
        onChange={(e) => void handleImportFiles(e.target.files)}
        className="hidden"
      />

      {/* Compact Mobile-Scaled Sticky 3D Header (3-Column Symmetrical Bar) */}
      <header className="sticky top-0 z-30 backdrop-blur-md border-b">
        <div className="max-w-[1320px] mx-auto px-3 h-12 grid grid-cols-[90px_1fr_auto] sm:grid-cols-[180px_1fr_180px] items-center gap-2">
          <div className="flex items-center justify-start">
            {activeTab !== 'library' ? (
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className="min-h-[36px] retro-btn-cobalt inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#72FFF0] rounded-lg whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Home
              </button>
            ) : (
              <PWAInstallButton compact />
            )}
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="text-center text-sm sm:text-base font-bold italic tracking-[0.12em] text-[#f6f0ff] whitespace-nowrap hover:text-[#8cfff5] transition-colors"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            THDR <span className="text-[#00F0FF]">RETROCADE</span>
          </button>

          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setInstallerOpen(false);
                setDownloadsSubTab('usb_drive');
                setActiveTab('downloads');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              title="Connect USB External Gaming Hard Drive"
              className="min-h-[36px] retro-btn-cobalt inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#72FFF0] rounded-lg whitespace-nowrap"
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">USB Drive</span>
            </button>
            <button
              type="button"
              onClick={triggerFilePicker}
              className="min-h-[36px] retro-btn-gold inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Import
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="relative z-10 flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-28">
        {storageError && (
          <div className="mb-3 p-3 rounded-xl bg-rose-950/85 backdrop-blur-md border-2 border-[#FACC15] text-xs text-center text-rose-100">
            {storageError}
          </div>
        )}

        {activeTab === 'library' && (
          <PocketCabinetShelf
            games={games}
            githubItems={githubRomItems}
            loading={loading}
            onOpenSystemPage={(systemId) => {
              setActiveSystemId(systemId);
              setActiveTab('systems');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onLaunchGame={handleLaunchGame}
            onToggleFavorite={(game) =>
              handleUpdateGame(game.id, { favorite: !game.favorite })
            }
            onOpenSettings={() => {
              setSettingsSection('sdcard');
              setActiveTab('cores');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeTab === 'systems' && (
          <SystemCatalogView
            selectedSystemId={activeSystemId}
            onSelectSystem={setActiveSystemId}
            onBackToSystems={() => setActiveTab('library')}
            games={games}
            biosList={biosList}
            githubConfig={githubConfig}
            githubToken={githubToken}
            githubItems={githubRomItems}
            onLaunchGame={handleLaunchGame}
            onLaunchOnlineGame={handleLaunchOnlineGame}
            onInspectGame={(id) => setInspectedGameId(id)}
            onToggleFavorite={(game) =>
              handleUpdateGame(game.id, { favorite: !game.favorite })
            }
            onImportForSystem={triggerFilePicker}
            onImportBios={handleImportBios}
            onDeleteBios={handleDeleteBios}
            onLaunchDiagnosticCore={() =>
              setActiveLaunch({ open: true, game: null, onlineRomBytes: null })
            }
          />
        )}

        {activeTab === 'cores' && (
          <CoresAndBiosView
            initialSection={settingsSection}
            biosList={biosList}
            games={games}
            githubConfig={githubConfig}
            githubToken={githubToken}
            githubRomItems={githubRomItems}
            bindings={bindings}
            profiles={controllerState.profiles}
            activeProfileId={controllerState.activeProfileId}
            displayPrefs={displayPrefs}
            activeControllerProfileName={
              activeProfile?.name ?? 'Standard Gamepad / Arrows'
            }
            onSelectProfile={handleSelectProfile}
            onCreateProfile={handleCreateProfile}
            onRenameProfile={handleRenameProfile}
            onDeleteProfile={handleDeleteProfile}
            onChangeBindings={handleChangeBindings}
            onChangeDisplayPrefs={handleChangeDisplayPrefs}
            onImportBios={handleImportBios}
            onDeleteBios={handleDeleteBios}
            onLaunchDiagnosticCore={() =>
              setActiveLaunch({ open: true, game: null, onlineRomBytes: null })
            }
            onOpenSystemPage={(systemId) => {
              setActiveSystemId(systemId);
              setActiveTab('systems');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onExportManifest={handleExportManifest}
            onRestoreBackup={handleRestoreBackup}
            onClearAllStorage={handleClearAllStorage}
          />
        )}

        {activeTab === 'downloads' && (
          <DownloadsHubView
            initialSubTab={downloadsSubTab}
            games={games}
            githubConfig={githubConfig}
            githubToken={githubToken}
            githubRomItems={githubRomItems}
            onChangeGithubConfig={handleChangeGithubConfig}
            onChangeGithubToken={handleChangeGithubToken}
            onGithubRomsLoaded={setGithubRomItems}
            onImportRemoteFile={handleImportRemoteFile}
            onMountUsbRoms={handleMountUsbRoms}
            onImportUsbBios={handleImportUsbBios}
            onUnmountUsbRoms={handleUnmountUsbRoms}
            onOpenLibrary={() => setActiveTab('library')}
            onLaunchGame={handleLaunchGame}
            onLaunchOnlineGame={handleLaunchOnlineGame}
            onExportManifest={handleExportManifest}
            onOpenSettings={() => setActiveTab('cores')}
          />
        )}
      </main>

      {/* Fixed Mobile Bottom 5-Slot Showcase Dock (Combined Settings & Controls) */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-30 backdrop-blur-md border-t"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="max-w-[1320px] mx-auto px-1.5 sm:px-3 py-1.5 grid grid-cols-5 gap-1 sm:gap-2">
          {(
            [
              ['library', 'Systems', LayoutGrid],
              ['systems', 'Titles', Gamepad2],
              ['downloads', 'Catalog', Download],
              ['vault', 'Vault', Archive],
              ['cores', 'Settings', Settings],
            ] as const
          ).map(([key, label, Icon]) => {
            const active =
              key === 'vault'
                ? installerOpen
                : !installerOpen && activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (key === 'vault') {
                    setInstallerOpen(true);
                    return;
                  }
                  setInstallerOpen(false);
                  if (key === 'downloads') setDownloadsSubTab('emudeck');
                  if (key === 'cores') setSettingsSection('controls');
                  setActiveTab(key);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[48px] px-1 py-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] sm:text-[11px] font-bold transition-all ${
                  active
                    ? 'tab-3d-active'
                    : 'text-[#C2BED8] hover:text-[#72FFF0]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="leading-none truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Drag & Drop Full-Viewport Import Overlay */}
      {isDraggingOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090D22]/75 backdrop-blur-sm p-6 pointer-events-none">
          <div className="max-w-md w-full p-7 rounded-xl border-2 border-dashed border-amber-400 retro-panel text-center space-y-2">
            <Upload className="w-8 h-8 text-amber-300 mx-auto" />
            <div className="text-lg font-bold text-white">
              Drop ROM files, folders, or ZIP packs
            </div>
            <p className="text-xs text-slate-200">
              Opens the Guided ROM Installer to review consoles, unpack multi-ROM ZIP packs, and skip duplicates.
            </p>
          </div>
        </div>
      )}

      {/* Toast Notification — Centered Mobile Position Above Bottom Bar */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-24px)] max-w-[436px] px-4 py-2.5 rounded-xl border-2 border-[#FACC15] backdrop-blur-md text-xs font-medium text-center shadow-xl ${
            toast.tone === 'success'
              ? 'bg-[#0C261D]/95 text-emerald-100'
              : toast.tone === 'warning'
                ? 'bg-[#2B1D0B]/95 text-amber-100'
                : 'bg-[#10193B]/95 text-slate-100'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Per-Game Inspector Drawer */}
      <GameDetailDrawer
        game={inspectedGame}
        onClose={() => setInspectedGameId(null)}
        onUpdateGame={handleUpdateGame}
        onDeleteGame={handleDeleteGame}
        onLaunchGame={handleLaunchGame}
      />

      {/* Guided In-App ROM Installer, Folder Scanner & Recursive ZIP Unpacker */}
      <RomInstallerModal
        open={installerOpen}
        existingGames={games}
        existingBios={biosList}
        initialDroppedItems={droppedInstallerItems}
        onConsumeInitialDroppedItems={() => setDroppedInstallerItems(null)}
        onClose={() => setInstallerOpen(false)}
        onImportComplete={refreshLibrary}
        onOpenLibrary={() => setActiveTab('library')}
        onOpenDownloads={() => {
          setDownloadsSubTab('emudeck');
          setActiveTab('downloads');
        }}
        onOpenCoresAndBios={() => setActiveTab('cores')}
        onImportBiosFile={handleImportBios}
        onLaunchGame={handleLaunchGame}
      />

      {/* Core Launch Preflight & Playable Emulator Surface */}
      {activeLaunch.open && (
        <DiagnosticCoreSurface
          key={activeLaunch.game?.id ?? 'diagnostic'}
          game={activeLaunch.game}
          onlineRomBytes={activeLaunch.onlineRomBytes}
          biosList={biosList}
          bindings={bindings}
          displayPrefs={displayPrefs}
          onChangeDisplayPrefs={handleChangeDisplayPrefs}
          onSyncGameProgress={handleUpdateGame}
          onOpenCoresAndBios={() => setActiveTab('cores')}
          onClose={() =>
            setActiveLaunch({ open: false, game: null, onlineRomBytes: null })
          }
        />
      )}
      </div>
    </>
  );
}
