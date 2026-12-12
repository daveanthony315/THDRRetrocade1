import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderPlus, Upload } from 'lucide-react';
import {
  ALL_SUPPORTED_EXTENSIONS,
  BiosEntry,
  GameEntry,
  SYSTEM_BY_ID,
  SystemId,
} from './domain/game';
import { gameRepository, ImportOptions } from './data/gameRepository';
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
  const [selectedSystemFilter, setSelectedSystemFilter] = useState<
    SystemId | 'ALL'
  >('ALL');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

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
        'Offline IndexedDB storage could not be accessed in this browser context.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void initAndroidChrome();
    void refreshLibrary();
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
      const imported = await handleImportFiles([file], options);
      if (imported.length > 0) {
        return imported[0];
      }
      // If already installed offline (duplicate), resolve and return the existing GameEntry
      const latest = await gameRepository.listGames();
      const targetTitle = options?.customTitle?.trim().toLowerCase();
      const targetName = file.name.trim().toLowerCase();
      return (
        latest.find(
          (g) =>
            (options?.systemOverride ? g.systemId === options.systemOverride : true) &&
            (g.fileName.trim().toLowerCase() === targetName ||
              (targetTitle && g.title.trim().toLowerCase() === targetTitle)),
        ) ?? null
      );
    },
    [handleImportFiles],
  );

  const handleCreateHomebrewSample = useCallback(
    async (systemId: SystemId) => {
      try {
        const created = await gameRepository.createSampleHomebrewRom(systemId);
        await refreshLibrary();
        setActiveSystemId(systemId);
        if (activeTab !== 'systems') {
          setSelectedSystemFilter(systemId);
          setActiveTab('library');
        }
        notify(
          `Placed "${created.title}" (${SYSTEM_BY_ID[systemId].shortName}) on the shelf.`,
          'success',
        );
      } catch {
        notify(
          'Could not write sample homebrew file to local storage.',
          'warning',
        );
      }
    },
    [activeTab, notify, refreshLibrary],
  );

  const handleStockSampleShelf = useCallback(async () => {
    try {
      await gameRepository.stockSampleHomebrewShelf();
      await refreshLibrary();
      setSelectedSystemFilter('ALL');
      setActiveTab('library');
      notify(
        'Stocked 6 public-domain homebrew boxes across NES, SNES, Genesis, Game Boy, PlayStation, and Arcade.',
        'success',
      );
    } catch {
      notify('Could not stock sample shelf in local storage.', 'warning');
    }
  }, [notify, refreshLibrary]);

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
        >
      >,
    ) => {
      await gameRepository.updateGame(id, patch);
      await refreshLibrary();
    },
    [refreshLibrary],
  );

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
      const entry = await gameRepository.importBiosFile(
        file,
        SystemId.PLAYSTATION,
      );
      await refreshLibrary();
      if (entry.status === 'verified') {
        notify(`Validated PlayStation BIOS: ${entry.detectedModel}.`, 'success');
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

  const totalStorageBytes = useMemo(
    () =>
      games.reduce((acc, g) => acc + g.sizeBytes, 0) +
      biosList.reduce((acc, b) => acc + b.sizeBytes, 0),
    [games, biosList],
  );

  const triggerFilePicker = () => {
    setInstallerOpen(true);
  };

  return (
    <div
      className="relative min-h-screen flex flex-col bg-[#090D22] text-[#F8FAFC] overflow-x-clip"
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
      {/* Full-Artwork 16-Bit Pixel-Art Arcade Mural Backdrop — Vivid Through Transparent Card Gaps */}
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        aria-hidden="true"
      >
        <img
          src="/assets/aistudio/Gemini_Generated_Image_kbbz5ekbbz5ekbbz_3226272a.jpeg"
          alt=""
          className="w-full h-full object-cover opacity-80 pixel-art"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 42%, rgba(9, 13, 34, 0.24) 0%, rgba(9, 13, 34, 0.56) 72%, rgba(7, 10, 26, 0.8) 100%)',
          }}
        />
        <div className="absolute inset-0 crt-scanlines opacity-20" />
      </div>

      {/* Hidden Multi-File ROM Picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ALL_SUPPORTED_EXTENSIONS.join(',')}
        onChange={(e) => void handleImportFiles(e.target.files)}
        className="hidden"
      />

      {/* Condensed Top Navigation Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-[#0A0F28]/74 backdrop-blur-md border-b border-amber-400/35 shadow-[0_4px_20px_rgba(4,6,18,0.55)]">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-8 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="text-lg sm:text-xl font-bold tracking-wider text-amber-300 whitespace-nowrap shrink-0 hover:text-amber-200 transition-colors drop-shadow-[0_2px_0_rgba(9,13,34,0.95)]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Classic Arcade
          </button>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-semibold"
          >
            {(
              [
                ['library', 'Library'],
                ['systems', 'Systems'],
                ['downloads', 'Downloads'],
                ['controllers', 'Controllers'],
                ['cores', 'Cores & BIOS'],
              ] as const
            ).map(([key, label]) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    if (key === 'downloads') setDownloadsSubTab('emudeck');
                    setActiveTab(key);
                  }}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'text-amber-300 border-amber-400'
                      : 'text-slate-100/85 border-transparent hover:text-amber-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={triggerFilePicker}
              className="retro-btn-gold inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Import ROMs
            </button>
          </div>
        </div>

        {/* Mobile navigation row — 5-column zero-scroll tap grid */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-white/[0.12] px-2 py-1.5 grid grid-cols-5 gap-1"
        >
          {(
            [
              ['library', 'Library'],
              ['systems', 'Systems'],
              ['downloads', 'Downloads'],
              ['controllers', 'Controls'],
              ['cores', 'Cores'],
            ] as const
          ).map(([key, label]) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (key === 'downloads') setDownloadsSubTab('emudeck');
                  setActiveTab(key);
                }}
                className={`min-h-[38px] px-1.5 py-1 text-[11px] font-semibold rounded text-center truncate transition-colors ${
                  active
                    ? 'text-[#090D22] bg-amber-400 font-bold'
                    : 'text-slate-200 hover:text-amber-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Free-Format Wide Netflix-Style Canvas — Transparent Between Swimlanes & Cards */}
      <main className="relative z-10 flex-1 max-w-[1680px] w-full mx-auto px-4 sm:px-8 py-4 sm:py-5">
        {storageError && (
          <div className="mb-4 p-3 rounded-lg bg-rose-950/75 backdrop-blur-md border border-rose-500/40 text-xs text-rose-100">
            {storageError}
          </div>
        )}

        {activeTab === 'library' && (
          <PocketCabinetShelf
            games={games}
            loading={loading}
            bindings={bindings}
            selectedSystemFilter={selectedSystemFilter}
            onChangeSystemFilter={setSelectedSystemFilter}
            favoritesOnly={favoritesOnly}
            onToggleFavoritesOnly={() => setFavoritesOnly((prev) => !prev)}
            searchQuery={searchQuery}
            onChangeSearchQuery={setSearchQuery}
            totalStorageBytes={totalStorageBytes}
            githubRepoLabel={`${githubConfig.owner}/${githubConfig.repo}`}
            onOpenGithubTab={() => {
              setDownloadsSubTab('github');
              setActiveTab('downloads');
            }}
            onOpenEmuDeckTab={() => {
              setDownloadsSubTab('emudeck');
              setActiveTab('downloads');
            }}
            onImportFilesClick={triggerFilePicker}
            onImportRemoteFile={handleImportRemoteFile}
            onStockSampleShelf={handleStockSampleShelf}
            onLaunchDiagnosticStandalone={() =>
              setActiveLaunch({ open: true, game: null })
            }
            onLaunchGame={handleLaunchGame}
            onInspectGame={(id) => setInspectedGameId(id)}
            onToggleFavorite={(game) =>
              handleUpdateGame(game.id, { favorite: !game.favorite })
            }
            onOpenSystemPage={(systemId) => {
              setActiveSystemId(systemId);
              setActiveTab('systems');
            }}
            modalActive={
              Boolean(inspectedGame) || activeLaunch.open || installerOpen
            }
          />
        )}

        {activeTab === 'systems' && (
          <SystemCatalogView
            selectedSystemId={activeSystemId}
            onSelectSystem={setActiveSystemId}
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
            onCreateHomebrewSample={handleCreateHomebrewSample}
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
            onOpenSettings={() => setActiveTab('cores')}
          />
        )}
      </main>

      {/* Compact Translucent Footer */}
      <footer className="relative z-10 border-t border-amber-400/20 bg-[#090D22]/62 backdrop-blur-md mt-4">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-8 py-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-300">
          <div className="flex items-center gap-3">
            <span className="font-medium text-amber-200/90">
              Classic Arcade · Offline Retro Shelf
            </span>
            <PWAInstallButton compact />
          </div>
          <span className="text-slate-300/85">
            No copyrighted ROMs, BIOS dumps, or third-party cores bundled.
          </span>
        </div>
      </footer>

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

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 z-50 max-w-md px-4 py-2.5 rounded-lg border backdrop-blur-md text-xs font-medium shadow-xl ${
            toast.tone === 'success'
              ? 'bg-[#0C261D]/88 border-emerald-400/50 text-emerald-100'
              : toast.tone === 'warning'
                ? 'bg-[#2B1D0B]/88 border-amber-400/55 text-amber-100'
                : 'bg-[#10193B]/88 border-sky-400/50 text-slate-100'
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
