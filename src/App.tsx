import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Download,
  FolderPlus,
  Gamepad2,
  LayoutGrid,
  Settings,
  SlidersHorizontal,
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
  UNIQUE_WASM_CORE_SLUGS,
} from './emulation/emulatorCore';
import { precacheAllCoresOffline } from './emulation/libretroWasmRunner';
import {
  downloadEmuDeckItemForImport,
  fetchEmuDeckArtworkDataUrl,
  fetchEmuDeckCatalog,
} from './data/emudeckHomebrew';
import {
  APP_VERSION,
  ClassicArcadeStorage,
  initAndroidChrome,
  isNativeAndroid,
  isNativePlatform,
} from './platform/androidBridge';
import {
  extractFilesFromDataTransfer,
  ScanSourceItem,
} from './data/romInstaller';
import { ControllerMapper } from './components/ControllerMapper';
import { CoresAndBiosView } from './components/CoresAndBiosView';
import { DiagnosticCoreSurface } from './components/DiagnosticCoreSurface';
import { DownloadsHubView } from './components/DownloadsHubView';
import { GameDetailDrawer } from './components/GameDetailDrawer';
import { PocketCabinetShelf } from './components/PocketCabinetShelf';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';
import { RomInstallerModal } from './components/RomInstallerModal';
import { SystemCatalogView } from './components/SystemCatalogView';
import {
  GitHubRepoConfig,
  loadGitHubRepoConfig,
  saveGitHubRepoConfig,
} from './data/githubRepo';

type NavTab = 'library' | 'systems' | 'downloads' | 'controllers' | 'cores';

interface ToastBanner {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('library');
  const [downloadsSubTab, setDownloadsSubTab] = useState<
    'emudeck' | 'pdroms' | 'direct_url' | 'github'
  >('emudeck');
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

  const [inspectedGameId, setInspectedGameId] = useState<string | null>(null);
  const [activeLaunch, setActiveLaunch] = useState<{
    open: boolean;
    game: GameEntry | null;
  }>({ open: false, game: null });
  const [installerOpen, setInstallerOpen] = useState(false);
  const [droppedInstallerItems, setDroppedInstallerItems] = useState<
    ScanSourceItem[] | null
  >(null);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [toast, setToast] = useState<ToastBanner | null>(null);
  const [vaultLockProgress, setVaultLockProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const artworkSyncAttemptedRef = useRef(false);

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
        'Offline IndexedDB storage could not be accessed in this browser context.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void initAndroidChrome();
    void (async () => {
      await gameRepository.seedPreinstalledBundledGames().catch(() => 0);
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
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const newId = `profile_${Date.now()}`;
      setControllerState((prev) => {
        const current =
          prev.profiles.find((p) => p.id === prev.activeProfileId) ??
          prev.profiles[0];
        const nextProfile: ControllerProfile = {
          id: newId,
          name: trimmed,
          bindings: current
            ? current.bindings.map((b) => ({ ...b }))
            : DEFAULT_CONTROL_BINDINGS.map((b) => ({ ...b })),
        };
        const updatedProfiles = [...prev.profiles, nextProfile];
        saveControllerProfiles(updatedProfiles, newId);
        return { profiles: updatedProfiles, activeProfileId: newId };
      });
      notify(`Saved new controller profile "${trimmed}".`, 'success');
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
            `Shelved ${report.imported.length} ${
              report.imported.length === 1 ? 'title' : 'titles'
            } in offline storage.`,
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
        notify('Failed to import files into offline storage.', 'warning');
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
        // If already installed offline (duplicate), resolve and return the existing GameEntry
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
        notify('Unable to connect and prepare game for playback.', 'warning');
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
      await gameRepository.updateGame(id, patch);
      await refreshLibrary();
    },
    [refreshLibrary],
  );

  const handleLockAllOfflineVault = useCallback(async () => {
    if (vaultLockProgress) return;
    try {
      const restoredCount = await gameRepository
        .seedPreinstalledBundledGames({ includePreviouslyDeleted: true })
        .catch(() => 0);
      const catalog = await fetchEmuDeckCatalog(false);
      const items = catalog.items;
      const existing = await gameRepository.listGames();
      const existingBySha = new Map(existing.map((g) => [g.sha256, g]));
      const existingByKey = new Map(
        existing.map((g) => [
          `${g.systemId}::${g.fileName.trim().toLowerCase()}`,
          g,
        ]),
      );

      const totalSteps = items.length + UNIQUE_WASM_CORE_SLUGS.length;
      let completed = 0;
      let newlyInstalled = restoredCount;
      let lockedCount = 0;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setVaultLockProgress({
          done: completed,
          total: totalSteps,
          label: item.title,
        });

        const match =
          (item.sha256 ? existingBySha.get(item.sha256) : undefined) ??
          existingByKey.get(
            `${item.systemId}::${item.fileName.trim().toLowerCase()}`,
          );

        if (match) {
          const needsCover = !match.customCoverDataUrl && Boolean(item.artworkPath || item.screenshotPath);
          const needsMeta = !match.lockedOffline || !match.licenseLabel || !match.sourceAttribution;
          if (needsMeta || needsCover) {
            const coverDataUrl = needsCover
              ? await fetchEmuDeckArtworkDataUrl(
                  (item.artworkPath || item.screenshotPath)!,
                )
              : null;
            await gameRepository.updateGame(match.id, {
              lockedOffline: true,
              licenseLabel: item.license || match.licenseLabel,
              sourceAttribution: item.sourceAttribution || match.sourceAttribution,
              folderOrigin: item.folder || match.folderOrigin,
              ...(coverDataUrl ? { customCoverDataUrl: coverDataUrl } : {}),
            });
          }
          // On browser PWAs, hydrate bundled ROM blobs into IndexedDB for airplane mode;
          // on Capacitor APKs the ROM already lives inside the on-device APK assets.
          if (match.bundledAssetPath && !isNativePlatform()) {
            await gameRepository.ensureBundledRomCachedInIdb(match).catch(() => false);
          }
          lockedCount += 1;
        } else {
          try {
            const { file, options } = await downloadEmuDeckItemForImport(item);
            const report = await gameRepository.importFiles([file], options);
            if (report.imported.length > 0) {
              newlyInstalled += 1;
              lockedCount += 1;
            }
          } catch {
            // Continue remaining offline vault items
          }
        }

        completed += 1;
        if (completed % 18 === 0) {
          await refreshLibrary();
        }
      }

      try {
        await precacheAllCoresOffline((coreDone, _coreTotal, slug) => {
          setVaultLockProgress({
            done: items.length + coreDone,
            total: totalSteps,
            label: `Core: ${slug}`,
          });
        });
      } catch {
        // Cache Storage may be restricted in private browsing; ROMs remain saved in IndexedDB
      }

      if (typeof window !== 'undefined') {
        window.localStorage.setItem('classic_arcade_vault_autolocked_v1', '1');
      }
      await refreshLibrary();
      notify(
        newlyInstalled > 0
          ? `Installed & locked ${newlyInstalled} offline ROMs (${lockedCount} total locked) and pre-cached all ${UNIQUE_WASM_CORE_SLUGS.length} WASM cores.`
          : `All ${lockedCount} offline vault ROMs and ${UNIQUE_WASM_CORE_SLUGS.length} WASM cores are locked for offline play.`,
        'success',
      );
    } catch {
      notify(
        'Could not complete offline vault lock while disconnected from the local server.',
        'warning',
      );
    } finally {
      setVaultLockProgress(null);
    }
  }, [notify, refreshLibrary, vaultLockProgress]);

  // Preinstalled bundled homebrew ROMs are automatically seeded on startup via seedPreinstalledBundledGames().

  // Silently backfill genuine original artwork onto any already-installed offline ROMs missing covers
  useEffect(() => {
    if (loading || artworkSyncAttemptedRef.current || games.length === 0) return;
    const missingCoverGames = games.filter((g) => !g.customCoverDataUrl);
    if (missingCoverGames.length === 0) {
      artworkSyncAttemptedRef.current = true;
      return;
    }
    artworkSyncAttemptedRef.current = true;

    let cancelled = false;
    void (async () => {
      try {
        const catalog = await fetchEmuDeckCatalog(false);
        const bySha = new Map(
          catalog.items
            .filter((i) => i.sha256)
            .map((i) => [i.sha256!, i]),
        );
        const byKey = new Map(
          catalog.items.map((i) => [
            `${i.systemId}::${i.fileName.trim().toLowerCase()}`,
            i,
          ]),
        );

        let updatedAny = false;
        for (const game of missingCoverGames) {
          if (cancelled) return;
          const item =
            bySha.get(game.sha256) ??
            byKey.get(`${game.systemId}::${game.fileName.trim().toLowerCase()}`);
          const artPath = item?.artworkPath || item?.screenshotPath;
          if (!artPath) continue;
          const dataUrl = await fetchEmuDeckArtworkDataUrl(artPath);
          if (dataUrl && !cancelled) {
            await gameRepository.updateGame(game.id, {
              customCoverDataUrl: dataUrl,
            });
            updatedAny = true;
          }
        }
        if (updatedAny && !cancelled) {
          await refreshLibrary();
        }
      } catch {
        // Offline — skip silent backfill gracefully
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loading, games, refreshLibrary]);

  const handleDeleteGame = useCallback(
    async (id: string) => {
      await gameRepository.deleteGame(id);
      await refreshLibrary();
      notify('Removed title from private offline storage.', 'info');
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
      void gameRepository
        .updateGame(game.id, { lastPlayedAt: Date.now() })
        .then(refreshLibrary);
      setInspectedGameId(null);
      setActiveLaunch({ open: true, game });
    },
    [refreshLibrary],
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
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('classic_arcade_vault_autolocked_v1', '1');
    }
    setInspectedGameId(null);
    await refreshLibrary();
    notify(
      'Cleared all private offline ROMs, BIOS files, and save states.',
      'info',
    );
  }, [notify, refreshLibrary]);

  const inspectedGame = useMemo(
    () => games.find((g) => g.id === inspectedGameId) ?? null,
    [games, inspectedGameId],
  );

  const triggerFilePicker = () => {
    setInstallerOpen(true);
  };

  return (
    <div
      className="relative min-h-screen flex flex-col bg-transparent text-[#F8F7FF] overflow-x-clip"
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
        <div className="max-w-[1320px] mx-auto px-3 h-12 grid grid-cols-[84px_1fr_84px] items-center gap-2">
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

          <div className="flex items-center justify-end">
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

      {/* Mobile-Scaled Centered Content Viewport (scales smoothly up to 760px on tablets/desktops) */}
      <main className="relative z-10 flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-28">
        {storageError && (
          <div className="mb-3 p-3 rounded-xl bg-rose-950/85 backdrop-blur-md border-2 border-[#FACC15] text-xs text-center text-rose-100">
            {storageError}
          </div>
        )}

        {activeTab === 'library' && (
          <PocketCabinetShelf
            games={games}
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
              setActiveTab('cores');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onLockAllOfflineVault={handleLockAllOfflineVault}
            vaultLockProgress={vaultLockProgress}
          />
        )}

        {activeTab === 'systems' && (
          <SystemCatalogView
            selectedSystemId={activeSystemId}
            onSelectSystem={setActiveSystemId}
            onBackToSystems={() => setActiveTab('library')}
            games={games}
            biosList={biosList}
            onLaunchGame={handleLaunchGame}
            onInspectGame={(id) => setInspectedGameId(id)}
            onToggleFavorite={(game) =>
              handleUpdateGame(game.id, { favorite: !game.favorite })
            }
            onImportForSystem={triggerFilePicker}
            onImportBios={handleImportBios}
            onDeleteBios={handleDeleteBios}
            onImportRemoteFile={handleImportRemoteFile}
            onLaunchDiagnosticCore={() =>
              setActiveLaunch({ open: true, game: null })
            }
          />
        )}

        {activeTab === 'controllers' && (
          <ControllerMapper
            bindings={bindings}
            profiles={controllerState.profiles}
            activeProfileId={controllerState.activeProfileId}
            onSelectProfile={handleSelectProfile}
            onCreateProfile={handleCreateProfile}
            onChangeBindings={handleChangeBindings}
          />
        )}

        {activeTab === 'cores' && (
          <CoresAndBiosView
            biosList={biosList}
            games={games}
            displayPrefs={displayPrefs}
            activeControllerProfileName={
              activeProfile?.name ?? 'Standard Gamepad / Arrows'
            }
            onChangeDisplayPrefs={handleChangeDisplayPrefs}
            onImportBios={handleImportBios}
            onDeleteBios={handleDeleteBios}
            onLaunchDiagnosticCore={() =>
              setActiveLaunch({ open: true, game: null })
            }
            onOpenControllers={() => setActiveTab('controllers')}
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
            onChangeGithubConfig={handleChangeGithubConfig}
            onImportRemoteFile={handleImportRemoteFile}
            onLaunchGame={handleLaunchGame}
            onExportManifest={handleExportManifest}
            onLockAllOfflineVault={handleLockAllOfflineVault}
            vaultLockProgress={vaultLockProgress}
            onOpenSettings={() => setActiveTab('cores')}
          />
        )}
      </main>

      {/* Fixed Mobile Bottom 6-Slot Showcase Dock */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-30 backdrop-blur-md border-t"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="max-w-[1320px] mx-auto px-1.5 sm:px-3 py-1.5 grid grid-cols-6 gap-1 sm:gap-1.5">
          {(
            [
              ['library', 'Systems', LayoutGrid],
              ['systems', 'Titles', Gamepad2],
              ['downloads', 'Downloads', Download],
              ['vault', 'Vault', Archive],
              ['controllers', 'Controls', SlidersHorizontal],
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

      {/* Offline Connectivity Banner */}
      <OfflineIndicator />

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

      {/* Core Launch Preflight & Playable Diagnostic Surface */}
      {activeLaunch.open && (
        <DiagnosticCoreSurface
          key={activeLaunch.game?.id ?? 'diagnostic'}
          game={activeLaunch.game}
          biosList={biosList}
          bindings={bindings}
          displayPrefs={displayPrefs}
          onChangeDisplayPrefs={handleChangeDisplayPrefs}
          onSyncGameProgress={handleUpdateGame}
          onOpenCoresAndBios={() => setActiveTab('cores')}
          onClose={() => setActiveLaunch({ open: false, game: null })}
        />
      )}
    </div>
  );
}
