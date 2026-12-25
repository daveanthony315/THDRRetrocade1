import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gamepad2,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Save,
  ShieldAlert,
  Tv,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ARCADE_SYSTEM_IDS,
  BiosEntry,
  formatBytes,
  GameEntry,
  SaveStateSlot,
  SYSTEM_BY_ID,
  SystemId,
} from '../domain/game';
import { gameRepository } from '../data/gameRepository';
import {
  DisplayPreferences,
  getCoreForSystem,
} from '../emulation/emulatorCore';
import {
  launchLibretroWasmSession,
  LibretroSessionHandle,
} from '../emulation/libretroWasmRunner';
import {
  extractNesRom,
  NES_HEIGHT,
  NES_WIDTH,
  NesCoreSession,
} from '../emulation/nesCoreEngine';
import {
  ArcadeControl,
  ControlBinding,
  formatKeyboardCode,
  useLiveControllerInput,
} from '../input/controllerInput';
import {
  isNativeAndroid,
  loadBackendSettings,
  setAndroidImmersiveFullscreen,
} from '../platform/androidBridge';

interface DiagnosticCoreSurfaceProps {
  game: GameEntry | null; // null = standalone Built-in Vector Pulse Diagnostic Core
  onlineRomBytes?: ArrayBuffer | null; // In-memory streamed ROM bytes for online catalog playback
  biosList: BiosEntry[];
  bindings: ControlBinding[];
  displayPrefs: DisplayPreferences;
  onChangeDisplayPrefs: (next: DisplayPreferences) => void;
  onSyncGameProgress?: (
    gameId: string,
    patch: {
      playTimeSeconds?: number;
      lastSaveThumbnail?: string | null;
      lastSaveMeta?: string | null;
    },
  ) => Promise<void>;
  onOpenCoresAndBios: () => void;
  onClose: () => void;
}

interface Brick {
  x: number;
  y: number;
  w: number;
  h: number;
  alive: boolean;
  color: string;
  points: number;
}

interface CoreMachineState {
  phase: 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';
  paddleX: number;
  ballX: number;
  ballY: number;
  ballVx: number;
  ballVy: number;
  ballAttached: boolean;
  score: number;
  lives: number;
  level: number;
  bricks: Brick[];
}

const CANVAS_W = 640;
const CANVAS_H = 480;
const PADDLE_W = 104;
const PADDLE_H = 12;
const PADDLE_Y = CANVAS_H - 36;
const BALL_R = 7;
const SAVE_SLOT_INDICES = [1, 2, 3, 4, 5, 6, 7, 8] as const;

function createBricksForLevel(level: number): Brick[] {
  const rows = Math.min(5 + Math.floor((level - 1) / 2), 7);
  const cols = 10;
  const padX = 28;
  const gap = 8;
  const brickW = (CANVAS_W - padX * 2 - gap * (cols - 1)) / cols;
  const brickH = 18;
  const palette = [
    '#22D3EE',
    '#38BDF8',
    '#10B981',
    '#F59E0B',
    '#F97316',
    '#F43F5E',
    '#A3E635',
  ];

  const bricks: Brick[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      bricks.push({
        x: padX + c * (brickW + gap),
        y: 62 + r * (brickH + gap),
        w: brickW,
        h: brickH,
        alive: true,
        color: palette[r % palette.length],
        points: (rows - r) * 50,
      });
    }
  }
  return bricks;
}

function createInitialMachineState(
  level = 1,
  score = 0,
  lives = 3,
  phase: CoreMachineState['phase'] = 'TITLE_MENU',
): CoreMachineState {
  return {
    phase,
    paddleX: (CANVAS_W - PADDLE_W) / 2,
    ballX: CANVAS_W / 2,
    ballY: PADDLE_Y - BALL_R - 1,
    ballVx: 3.4 + (level - 1) * 0.35,
    ballVy: -(3.8 + (level - 1) * 0.35),
    ballAttached: true,
    score,
    lives,
    level,
    bricks: createBricksForLevel(level),
  };
}

function captureCanvasThumbnail(source: HTMLCanvasElement | null): string | null {
  if (!source) return null;
  try {
    const thumb = document.createElement('canvas');
    thumb.width = 240;
    thumb.height = 180;
    const tctx = thumb.getContext('2d');
    if (!tctx) return null;
    tctx.imageSmoothingEnabled = false;
    tctx.drawImage(source, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}

export function DiagnosticCoreSurface({
  game,
  onlineRomBytes,
  biosList,
  bindings,
  displayPrefs,
  onChangeDisplayPrefs,
  onSyncGameProgress,
  onOpenCoresAndBios,
  onClose,
}: DiagnosticCoreSurfaceProps) {
  // Determine execution mode: JSNES (NES) vs Libretro WASM (16 consoles/arcade) vs Vector Pulse Diagnostic vs Honest Preflight
  const activeCore = game ? getCoreForSystem(game.systemId) : null;
  const isRealNesGame = Boolean(
    game &&
      activeCore?.engineType === 'jsnes' &&
      !game.isDiagnosticHomebrew,
  );
  const isRealLibretroGame = Boolean(
    game &&
      activeCore?.engineType === 'libretro_wasm' &&
      activeCore?.libretroCoreSlug &&
      !game.isDiagnosticHomebrew,
  );
  const isPlayableDiagnostic = !game || Boolean(game.isDiagnosticHomebrew);
  const [surfaceMode, setSurfaceMode] = useState<
    'nes_core' | 'libretro_wasm' | 'diagnostic' | 'preflight'
  >(
    isRealNesGame
      ? 'nes_core'
      : isRealLibretroGame
        ? 'libretro_wasm'
        : isPlayableDiagnostic
          ? 'diagnostic'
          : 'preflight',
  );
  // Automatic FCEUmm WebAssembly fallback when an NES ROM uses a mapper unsupported by JSNES (e.g. Mapper 30)
  const [wasmCoreOverride, setWasmCoreOverride] = useState<string | null>(null);

  const sessionGameId = game ? game.id : 'builtin_diagnostic_vector_pulse';
  const [saveSlots, setSaveSlots] = useState<SaveStateSlot[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [nesPaused, setNesPaused] = useState(false);
  const [nesLoading, setNesLoading] = useState(
    isRealNesGame || isRealLibretroGame,
  );
  const [nesError, setNesError] = useState<string | null>(null);
  const [nesMetaLabel, setNesMetaLabel] = useState<string>(
    activeCore
      ? `${activeCore.displayName} · Online Core`
      : 'Vector Pulse Diagnostic Core',
  );
  const [showTouchPad, setShowTouchPad] = useState<boolean>(() => {
    const cfg = loadBackendSettings();
    if (cfg.showTouchControls === 'always') return true;
    if (cfg.showTouchControls === 'hidden') return false;
    return (
      isNativeAndroid() ||
      (typeof window !== 'undefined' &&
        ('ontouchstart' in window || navigator.maxTouchPoints > 0))
    );
  });

  const [isFullScreen, setIsFullScreen] = useState(false);
  const [landscapeMode, setLandscapeMode] = useState(false);
  const [showSaveDrawer, setShowSaveDrawer] = useState(false);
  const [viewportMetrics, setViewportMetrics] = useState(() => ({
    wide:
      typeof window !== 'undefined'
        ? window.innerWidth >= window.innerHeight
        : true,
    shortLandscape:
      typeof window !== 'undefined'
        ? window.innerWidth > window.innerHeight && window.innerHeight <= 620
        : false,
  }));

  const [hudSnapshot, setHudSnapshot] = useState({
    phase: 'TITLE_MENU' as CoreMachineState['phase'],
    score: 0,
    lives: 3,
    level: 1,
  });

  const surfaceContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nesCanvasRef = useRef<HTMLCanvasElement>(null);
  const wasmCanvasRef = useRef<HTMLCanvasElement>(null);
  const nesSessionRef = useRef<NesCoreSession | null>(null);
  const wasmSessionRef = useRef<LibretroSessionHandle | null>(null);
  const nesPausedRef = useRef(false);
  nesPausedRef.current = nesPaused;

  // Keep latest props in refs so background library refreshes (e.g., lastPlayedAt or save thumbnails)
  // NEVER tear down or reboot an active emulator session mid-flight.
  const gameRef = useRef(game);
  gameRef.current = game;
  const onlineRomBytesRef = useRef(onlineRomBytes ?? null);
  onlineRomBytesRef.current = onlineRomBytes ?? null;
  const biosListRef = useRef(biosList);
  biosListRef.current = biosList;
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;
  const onSyncGameProgressRef = useRef(onSyncGameProgress);
  onSyncGameProgressRef.current = onSyncGameProgress;

  const machineRef = useRef<CoreMachineState>(createInitialMachineState());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const touchControlsRef = useRef<Set<ArcadeControl>>(new Set());
  const prevStartPressedRef = useRef(false);
  const prevAPressedRef = useRef(false);
  const sessionPlaySecondsRef = useRef(0);
  const initialPlaySecondsRef = useRef(game?.playTimeSeconds ?? 0);

  const isRunningCore =
    surfaceMode === 'nes_core' ||
    surfaceMode === 'libretro_wasm' ||
    surfaceMode === 'diagnostic';
  // RetroArch/Emscripten captures keyboard & gamepad natively; run JS listener with scroll prevention for NES & Diagnostic
  const { pressedControls } = useLiveControllerInput(
    bindings,
    surfaceMode === 'nes_core' || surfaceMode === 'diagnostic',
    undefined,
    true,
  );
  const pressedRef = useRef<Set<ArcadeControl>>(pressedControls);
  pressedRef.current = pressedControls;

  const displayPrefsRef = useRef(displayPrefs);
  displayPrefsRef.current = displayPrefs;

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  const setTouchControl = useCallback(
    (ctrl: ArcadeControl, down: boolean) => {
      if (surfaceMode === 'libretro_wasm') {
        if (down) {
          wasmSessionRef.current?.pressDown(ctrl);
        } else {
          wasmSessionRef.current?.pressUp(ctrl);
        }
        return;
      }
      if (down) {
        touchControlsRef.current.add(ctrl);
        nesSessionRef.current?.unlockAudio();
      } else {
        touchControlsRef.current.delete(ctrl);
      }
    },
    [surfaceMode],
  );

  // Load persisted visual save states
  useEffect(() => {
    if (!isRunningCore) return;
    gameRepository
      .listSaveStates(sessionGameId)
      .then(setSaveSlots)
      .catch(() => {});
  }, [isRunningCore, sessionGameId]);

  const focusActiveCanvas = useCallback(() => {
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }
    const target =
      surfaceMode === 'libretro_wasm'
        ? wasmCanvasRef.current
        : surfaceMode === 'nes_core'
          ? nesCanvasRef.current
          : canvasRef.current;
    try {
      target?.focus();
    } catch {
      // Ignore focus errors
    }
  }, [surfaceMode]);

  // Transfer keyboard focus off the Play button onto the game canvas as soon as core is ready
  useEffect(() => {
    if (isRunningCore && !nesLoading && !nesError) {
      focusActiveCanvas();
    }
  }, [isRunningCore, nesLoading, nesError, focusActiveCanvas]);

  // Track viewport orientation & aspect dynamically for seamless phone rotation
  useEffect(() => {
    const updateViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setViewportMetrics({
        wide: w >= h,
        shortLandscape: w > h && h <= 620,
      });
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  // Sync native browser Fullscreen exit (e.g. Esc or OS gesture) back into state
  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const fsActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (!fsActive) {
        setIsFullScreen(false);
        void setAndroidImmersiveFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Ensure Android status bar and screen orientation unlock cleanly when closing emulator
  useEffect(() => {
    return () => {
      const doc = document as Document & {
        webkitExitFullscreen?: () => Promise<void> | void;
        webkitFullscreenElement?: Element | null;
      };
      try {
        if (doc.fullscreenElement && doc.exitFullscreen) {
          void doc.exitFullscreen().catch(() => {});
        } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
          void doc.webkitExitFullscreen();
        }
      } catch {
        // Ignore fullscreen cleanup errors
      }
      try {
        (
          screen.orientation as ScreenOrientation & { unlock?: () => void }
        )?.unlock?.();
      } catch {
        // Ignore orientation unlock errors
      }
      void setAndroidImmersiveFullscreen(false);
    };
  }, []);

  const enterFullScreen = useCallback(async () => {
    setIsFullScreen(true);
    void setAndroidImmersiveFullscreen(true);
    const el = surfaceContainerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    try {
      if (el?.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el?.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // Fallback gracefully to edge-to-edge viewport fullscreen in iframes / iOS Safari
    }
  }, []);

  const exitFullScreen = useCallback(async () => {
    setIsFullScreen(false);
    setLandscapeMode(false);
    setShowSaveDrawer(false);
    void setAndroidImmersiveFullscreen(false);
    const doc = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
      webkitFullscreenElement?: Element | null;
    };
    try {
      if (doc.fullscreenElement && doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore fullscreen exit errors
    }
    try {
      (
        screen.orientation as ScreenOrientation & { unlock?: () => void }
      )?.unlock?.();
    } catch {
      // Ignore orientation unlock errors
    }
  }, []);

  const toggleFullScreen = useCallback(() => {
    if (isFullScreen) {
      void exitFullScreen();
    } else {
      void enterFullScreen();
    }
  }, [enterFullScreen, exitFullScreen, isFullScreen]);

  const toggleLandscapeMode = useCallback(async () => {
    if (landscapeMode) {
      setLandscapeMode(false);
      try {
        (
          screen.orientation as ScreenOrientation & { unlock?: () => void }
        )?.unlock?.();
      } catch {
        // Ignore orientation unlock errors
      }
      return;
    }

    setLandscapeMode(true);
    if (!isFullScreen) {
      await enterFullScreen();
    }
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      if (orientation?.lock) {
        await orientation.lock('landscape');
      }
    } catch {
      // Desktop / iframe / iOS Safari fallback: immersive landscape cockpit layout activates immediately
    }
  }, [enterFullScreen, isFullScreen, landscapeMode]);

  // Escape exits Save Drawer -> exits Fullscreen/Landscape -> closes Emulator; 'F' toggles Fullscreen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSaveDrawer) {
          setShowSaveDrawer(false);
          return;
        }
        if (isFullScreen || landscapeMode) {
          void exitFullScreen();
          return;
        }
        onClose();
        return;
      }

      if (
        (e.key === 'f' || e.key === 'F') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        )
      ) {
        e.preventDefault();
        toggleFullScreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    exitFullScreen,
    isFullScreen,
    landscapeMode,
    onClose,
    showSaveDrawer,
    toggleFullScreen,
  ]);

  // Track play time and sync back on close
  useEffect(() => {
    if (!isRunningCore) return;
    const timer = window.setInterval(() => {
      const active =
        surfaceMode === 'nes_core'
          ? !nesPausedRef.current && Boolean(nesSessionRef.current)
          : surfaceMode === 'libretro_wasm'
            ? !nesPausedRef.current && Boolean(wasmSessionRef.current)
            : machineRef.current.phase === 'PLAYING';
      if (active) {
        sessionPlaySecondsRef.current += 1;
      }
    }, 1000);
    return () => {
      window.clearInterval(timer);
      const currentGame = gameRef.current;
      const syncFn = onSyncGameProgressRef.current;
      if (currentGame && syncFn && sessionPlaySecondsRef.current > 0) {
        void syncFn(currentGame.id, {
          playTimeSeconds:
            initialPlaySecondsRef.current + sessionPlaySecondsRef.current,
        });
      }
    };
  }, [isRunningCore, surfaceMode, game?.id]);

  // === REAL PHASE 1 NES EMULATOR CORE LOOP (JSNES Apache-2.0 with automatic FCEUmm WASM fallback) ===
  useEffect(() => {
    const activeGame = gameRef.current;
    if (surfaceMode !== 'nes_core' || !activeGame) return;
    let cancelled = false;
    let rafId = 0;

    setNesLoading(true);
    setNesError(null);

    const bootNes = async () => {
      try {
        const buffer =
          onlineRomBytesRef.current ??
          (await gameRepository.getRomBuffer(activeGame));
        if (!buffer) {
          throw new Error(
            'ROM binary could not be loaded. Please try launching the title again.',
          );
        }

        const extracted = extractNesRom(buffer, activeGame.fileName);
        if (cancelled) return;

        const canvas = nesCanvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) {
          throw new Error('2D video canvas surface could not be initialized.');
        }

        const session = new NesCoreSession(extracted, ctx, {
          getAudioSettings: () => ({
            enabled: displayPrefsRef.current.audioEnabled,
            volume: displayPrefsRef.current.audioVolume,
          }),
        });

        nesSessionRef.current = session;
        setNesMetaLabel(
          `JSNES · Mapper ${extracted.mapperId} · PRG ${extracted.prgBanks * 16}KB · CHR ${extracted.chrBanks * 8}KB`,
        );
        setNesLoading(false);

        const FRAME_MS = 1000 / 60;
        let lastTime = performance.now();
        let accumulator = 0;

        const tick = (now: number) => {
          if (cancelled) return;
          const dt = Math.min(50, now - lastTime);
          lastTime = now;

          if (!nesPausedRef.current) {
            // Merge hardware keyboard/gamepad + on-screen Android touch inputs
            const merged = new Set<ArcadeControl>(pressedRef.current);
            for (const t of touchControlsRef.current) merged.add(t);
            session.syncControls(merged);

            accumulator += dt;
            let steps = 0;
            while (accumulator >= FRAME_MS && steps < 2) {
              session.stepFrame();
              accumulator -= FRAME_MS;
              steps++;
            }
          }

          rafId = requestAnimationFrame(tick);
        };

        // Render first frame immediately so screen is live right away
        session.stepFrame();
        rafId = requestAnimationFrame(tick);
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to launch NES ROM inside JSNES core.';
          // Seamlessly hand off unsupported NES mappers (e.g. Mapper 30 UNROM-512) to FCEUmm WASM
          if (/unsupported mapper/i.test(message)) {
            setWasmCoreOverride('fceumm');
            setSurfaceMode('libretro_wasm');
            return;
          }
          setNesLoading(false);
          setNesError(message);
        }
      }
    };

    void bootNes();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      nesSessionRef.current?.dispose();
      nesSessionRef.current = null;
    };
  }, [surfaceMode, game?.id]);

  // === REAL LIBRETRO WEBASSEMBLY MULTI-CORE LAUNCHER (SNES, GB, GBC, GBA, Genesis, Game Gear, MAME, FBNeo, CPS1/2/3, Lynx, NGPC, PC Engine, PSX, + FCEUmm NES fallback) ===
  useEffect(() => {
    const activeGame = gameRef.current;
    if (surfaceMode !== 'libretro_wasm' || !activeGame) return;
    const coreDef = getCoreForSystem(activeGame.systemId);
    const coreSlug = wasmCoreOverride || coreDef.libretroCoreSlug;
    if (!coreSlug) return;

    const controller = new AbortController();
    let cancelled = false;
    let activeSession: LibretroSessionHandle | null = null;
    const coreLabel =
      wasmCoreOverride === 'fceumm'
        ? 'FCEUmm NES (WebAssembly)'
        : coreDef.displayName;

    setNesLoading(true);
    setNesError(null);
    setNesPaused(false);
    setNesMetaLabel(
      `${coreLabel} (${coreSlug}) · Streaming WASM Core...`,
    );

    const bootWasmCore = async () => {
      try {
        const buffer =
          onlineRomBytesRef.current ??
          (await gameRepository.getRomBuffer(activeGame));
        if (!buffer) {
          throw new Error(
            'ROM binary could not be loaded. Please try launching the title again.',
          );
        }
        if (cancelled) return;

        const canvas = wasmCanvasRef.current;
        if (!canvas) {
          throw new Error('Emulator WebAssembly video surface was not mounted.');
        }

        // Attach verified local BIOS archives (PlayStation SCPH-* & Arcade neogeo.zip / pgm.zip)
        const biosFiles: Array<{ fileName: string; bytes: ArrayBuffer }> = [];
        const isPsxGame = activeGame.systemId === SystemId.PLAYSTATION;
        const isArcadeGame = ARCADE_SYSTEM_IDS.has(activeGame.systemId);
        if (isPsxGame || isArcadeGame) {
          const verifiedBios = biosListRef.current.filter(
            (b) =>
              b.status === 'verified' &&
              (isPsxGame
                ? b.systemId === SystemId.PLAYSTATION
                : ARCADE_SYSTEM_IDS.has(b.systemId)),
          );
          for (const b of verifiedBios) {
            const biosBuf = await gameRepository.getBiosBuffer(b);
            if (biosBuf) {
              biosFiles.push({ fileName: b.fileName, bytes: biosBuf });
            }
          }
        }
        if (cancelled) return;

        const session = await launchLibretroWasmSession({
          coreSlug,
          romFileName: activeGame.fileName,
          romBytes: buffer,
          canvas,
          bindings: bindingsRef.current,
          audioEnabled: displayPrefsRef.current.audioEnabled,
          audioVolume: displayPrefsRef.current.audioVolume,
          biosFiles: biosFiles.length > 0 ? biosFiles : undefined,
          signal: controller.signal,
        });

        if (cancelled) {
          await session.exit();
          return;
        }

        activeSession = session;
        wasmSessionRef.current = session;
        const biosNote = isPsxGame
          ? biosFiles.length > 0
            ? ' · Verified BIOS Attached'
            : ' · HLE BIOS Fallback'
          : biosFiles.length > 0
            ? ' · BIOS Attached'
            : '';
        setNesMetaLabel(
          `${coreLabel} (${coreSlug}) · Online WASM Ready${biosNote}`,
        );
        setNesLoading(false);
      } catch (err) {
        if (!cancelled) {
          setNesLoading(false);
          setNesError(
            err instanceof Error
              ? err.message
              : `Failed to boot ${activeGame.title} in ${coreLabel}.`,
          );
        }
      }
    };

    void bootWasmCore();

    return () => {
      cancelled = true;
      controller.abort();
      if (activeSession) {
        void activeSession.exit();
      }
      if (wasmSessionRef.current === activeSession) {
        wasmSessionRef.current = null;
      }
    };
  }, [surfaceMode, game?.id, wasmCoreOverride]);

  // === BUILT-IN VECTOR PULSE DIAGNOSTIC CORE ===
  const playTone = useCallback(
    (freq: number, durationMs: number, type: OscillatorType = 'square') => {
      const prefs = displayPrefsRef.current;
      if (!prefs.audioEnabled || prefs.audioVolume <= 0) return;
      try {
        if (!audioCtxRef.current) {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          if (!AudioCtx) return;
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') void ctx.resume();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        gain.gain.setValueAtTime(prefs.audioVolume * 0.14, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(
          0.001,
          ctx.currentTime + durationMs / 1000,
        );
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + durationMs / 1000);
      } catch {
        // Ignore audio policy errors before first gesture
      }
    },
    [],
  );

  const syncHud = useCallback(() => {
    const m = machineRef.current;
    setHudSnapshot({
      phase: m.phase,
      score: m.score,
      lives: m.lives,
      level: m.level,
    });
  }, []);

  const startOrServe = useCallback(() => {
    const m = machineRef.current;
    if (m.phase === 'TITLE_MENU' || m.phase === 'GAME_OVER') {
      machineRef.current = createInitialMachineState(1, 0, 3, 'PLAYING');
      machineRef.current.ballAttached = false;
      playTone(520, 90, 'triangle');
      syncHud();
    } else if (m.phase === 'PAUSED') {
      m.phase = 'PLAYING';
      playTone(440, 70, 'triangle');
      syncHud();
    } else if (m.phase === 'PLAYING' && m.ballAttached) {
      m.ballAttached = false;
      playTone(560, 80, 'triangle');
    }
  }, [playTone, syncHud]);

  const togglePause = useCallback(() => {
    if (surfaceMode === 'nes_core') {
      setNesPaused((p) => !p);
      return;
    }
    if (surfaceMode === 'libretro_wasm') {
      setNesPaused((prev) => {
        const next = !prev;
        if (next) {
          wasmSessionRef.current?.pause();
        } else {
          wasmSessionRef.current?.resume();
        }
        return next;
      });
      return;
    }
    const m = machineRef.current;
    if (m.phase === 'PLAYING') {
      m.phase = 'PAUSED';
      playTone(300, 80, 'sine');
      syncHud();
    } else if (m.phase === 'PAUSED') {
      m.phase = 'PLAYING';
      playTone(460, 80, 'sine');
      syncHud();
    }
  }, [surfaceMode, playTone, syncHud]);

  const resetCore = useCallback(() => {
    if (surfaceMode === 'nes_core') {
      nesSessionRef.current?.reset();
      setNesPaused(false);
      flashStatus('NES console reset');
      return;
    }
    if (surfaceMode === 'libretro_wasm') {
      wasmSessionRef.current?.restart();
      setNesPaused(false);
      flashStatus('Core reset');
      return;
    }
    machineRef.current = createInitialMachineState(1, 0, 3, 'PLAYING');
    machineRef.current.ballAttached = false;
    playTone(480, 90, 'triangle');
    syncHud();
    flashStatus('Diagnostic core reset to Level 1');
  }, [surfaceMode, playTone, syncHud, flashStatus]);

  const handleSaveSlot = async (slotIndex: number) => {
    let thumbnailDataUrl: string | null = null;
    let payloadJson: string;
    let previewMeta: string;

    if (surfaceMode === 'nes_core') {
      if (!nesSessionRef.current) return;
      thumbnailDataUrl = captureCanvasThumbnail(nesCanvasRef.current);
      payloadJson = nesSessionRef.current.serializeState();
      previewMeta = `NES State · ${new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    } else if (surfaceMode === 'libretro_wasm') {
      if (!wasmSessionRef.current) return;
      try {
        const res = await wasmSessionRef.current.saveState();
        thumbnailDataUrl =
          res.thumbnailDataUrl || captureCanvasThumbnail(wasmCanvasRef.current);
        payloadJson = JSON.stringify({
          format: 'libretro_wasm_v1',
          coreSlug: wasmSessionRef.current.coreSlug,
          stateBase64: res.stateBase64,
        });
        const sysShort = game ? SYSTEM_BY_ID[game.systemId].shortName : 'WASM';
        previewMeta = `${sysShort} State · ${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}`;
      } catch {
        flashStatus('This core does not support save states for this ROM');
        return;
      }
    } else {
      thumbnailDataUrl = captureCanvasThumbnail(canvasRef.current);
      const m = machineRef.current;
      payloadJson = JSON.stringify({ ...m, phase: 'PLAYING' });
      previewMeta = `Level ${m.level} · Score ${m.score} · ${m.lives} Lives`;
    }

    const slot: SaveStateSlot = {
      id: `${sessionGameId}_slot_${slotIndex}`,
      gameId: sessionGameId,
      slotIndex,
      label: `Slot ${slotIndex}`,
      savedAt: Date.now(),
      payloadJson,
      previewMeta,
      thumbnailDataUrl,
    };

    await gameRepository.putSaveState(slot);
    const updated = await gameRepository.listSaveStates(sessionGameId);
    setSaveSlots(updated);

    if (game && onSyncGameProgress) {
      await onSyncGameProgress(game.id, {
        playTimeSeconds:
          initialPlaySecondsRef.current + sessionPlaySecondsRef.current,
        lastSaveThumbnail: thumbnailDataUrl,
        lastSaveMeta: previewMeta,
      });
    }

    if (surfaceMode === 'diagnostic') playTone(740, 80, 'triangle');
    flashStatus(`Saved state to Slot ${slotIndex}`);
  };

  const handleLoadSlot = async (slot: SaveStateSlot) => {
    try {
      if (surfaceMode === 'nes_core') {
        if (!nesSessionRef.current) return;
        nesSessionRef.current.loadState(slot.payloadJson);
        setNesPaused(false);
        flashStatus(`Loaded NES Slot ${slot.slotIndex}`);
        return;
      }
      if (surfaceMode === 'libretro_wasm') {
        if (!wasmSessionRef.current) return;
        const parsed = JSON.parse(slot.payloadJson) as {
          format?: string;
          stateBase64?: string;
        };
        if (parsed.format !== 'libretro_wasm_v1' || !parsed.stateBase64) {
          throw new Error('Incompatible save slot');
        }
        await wasmSessionRef.current.loadState(parsed.stateBase64);
        wasmSessionRef.current.resume();
        setNesPaused(false);
        flashStatus(`Loaded Slot ${slot.slotIndex}`);
        return;
      }
      const parsed = JSON.parse(slot.payloadJson) as CoreMachineState;
      machineRef.current = { ...parsed, phase: 'PLAYING' };
      syncHud();
      playTone(620, 100, 'triangle');
      flashStatus(`Resumed Slot ${slot.slotIndex}`);
    } catch {
      flashStatus('Save state incompatible with active core');
    }
  };

  // Vector Pulse 60Hz loop
  useEffect(() => {
    if (surfaceMode !== 'diagnostic') return;
    let rafId = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) {
        rafId = requestAnimationFrame(render);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const m = machineRef.current;
      const pressed = pressedRef.current;
      const touch = touchControlsRef.current;

      const startDown =
        pressed.has(ArcadeControl.START) || touch.has(ArcadeControl.START);
      if (startDown && !prevStartPressedRef.current) {
        if (m.phase === 'PLAYING' || m.phase === 'PAUSED') {
          togglePause();
        } else {
          startOrServe();
        }
      }
      prevStartPressedRef.current = startDown;

      const aDown =
        pressed.has(ArcadeControl.BUTTON_A) || touch.has(ArcadeControl.BUTTON_A);
      if (aDown && !prevAPressedRef.current) {
        startOrServe();
      }
      prevAPressedRef.current = aDown;

      if (m.phase === 'PLAYING') {
        const moveLeft =
          pressed.has(ArcadeControl.DPAD_LEFT) ||
          touch.has(ArcadeControl.DPAD_LEFT);
        const moveRight =
          pressed.has(ArcadeControl.DPAD_RIGHT) ||
          touch.has(ArcadeControl.DPAD_RIGHT);
        const speed = 7.2;

        if (moveLeft) m.paddleX = Math.max(12, m.paddleX - speed);
        if (moveRight)
          m.paddleX = Math.min(CANVAS_W - PADDLE_W - 12, m.paddleX + speed);

        if (m.ballAttached) {
          m.ballX = m.paddleX + PADDLE_W / 2;
          m.ballY = PADDLE_Y - BALL_R - 1;
        } else {
          m.ballX += m.ballVx;
          m.ballY += m.ballVy;

          if (m.ballX - BALL_R <= 8) {
            m.ballX = 8 + BALL_R;
            m.ballVx = Math.abs(m.ballVx);
            playTone(320, 45, 'square');
          } else if (m.ballX + BALL_R >= CANVAS_W - 8) {
            m.ballX = CANVAS_W - 8 - BALL_R;
            m.ballVx = -Math.abs(m.ballVx);
            playTone(320, 45, 'square');
          }

          if (m.ballY - BALL_R <= 40) {
            m.ballY = 40 + BALL_R;
            m.ballVy = Math.abs(m.ballVy);
            playTone(360, 45, 'square');
          }

          if (
            m.ballVy > 0 &&
            m.ballY + BALL_R >= PADDLE_Y &&
            m.ballY - BALL_R <= PADDLE_Y + PADDLE_H &&
            m.ballX >= m.paddleX - 4 &&
            m.ballX <= m.paddleX + PADDLE_W + 4
          ) {
            const hitOffset =
              (m.ballX - (m.paddleX + PADDLE_W / 2)) / (PADDLE_W / 2);
            const speedMag = Math.hypot(m.ballVx, m.ballVy);
            const maxAngle = Math.PI / 3;
            const angle = hitOffset * maxAngle;
            m.ballVx = Math.sin(angle) * speedMag;
            m.ballVy = -Math.cos(angle) * speedMag;
            m.ballY = PADDLE_Y - BALL_R - 1;
            playTone(480, 60, 'triangle');
          }

          for (const b of m.bricks) {
            if (!b.alive) continue;
            if (
              m.ballX + BALL_R > b.x &&
              m.ballX - BALL_R < b.x + b.w &&
              m.ballY + BALL_R > b.y &&
              m.ballY - BALL_R < b.y + b.h
            ) {
              b.alive = false;
              m.score += b.points;
              const overlapLeft = m.ballX + BALL_R - b.x;
              const overlapRight = b.x + b.w - (m.ballX - BALL_R);
              const overlapTop = m.ballY + BALL_R - b.y;
              const overlapBottom = b.y + b.h - (m.ballY - BALL_R);
              const minOverlap = Math.min(
                overlapLeft,
                overlapRight,
                overlapTop,
                overlapBottom,
              );
              if (minOverlap === overlapLeft || minOverlap === overlapRight) {
                m.ballVx = -m.ballVx;
              } else {
                m.ballVy = -m.ballVy;
              }
              playTone(600 + (b.points % 300), 65, 'square');
              syncHud();
              break;
            }
          }

          if (m.bricks.every((b) => !b.alive)) {
            const nextLevel = m.level + 1;
            machineRef.current = createInitialMachineState(
              nextLevel,
              m.score + 250,
              m.lives,
              'PLAYING',
            );
            playTone(880, 180, 'triangle');
            syncHud();
          }

          if (m.ballY - BALL_R > CANVAS_H) {
            m.lives -= 1;
            playTone(170, 220, 'sawtooth');
            if (m.lives <= 0) {
              m.phase = 'GAME_OVER';
            } else {
              m.ballAttached = true;
              m.paddleX = (CANVAS_W - PADDLE_W) / 2;
              m.ballX = CANVAS_W / 2;
              m.ballY = PADDLE_Y - BALL_R - 1;
              m.ballVy = -Math.abs(m.ballVy);
            }
            syncHud();
          }
        }
      }

      ctx.fillStyle = '#070A10';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      ctx.strokeStyle = 'rgba(34, 211, 238, 0.05)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= CANVAS_W; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 40);
        ctx.lineTo(x, CANVAS_H);
        ctx.stroke();
      }
      for (let y = 40; y <= CANVAS_H; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(CANVAS_W, y);
        ctx.stroke();
      }

      ctx.fillStyle = '#0D131F';
      ctx.fillRect(0, 0, CANVAS_W, 38);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(0, 38.5);
      ctx.lineTo(CANVAS_W, 38.5);
      ctx.stroke();

      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(`SCORE ${String(m.score).padStart(6, '0')}`, 20, 24);
      ctx.fillStyle = '#22D3EE';
      ctx.fillText(`LEVEL ${m.level}`, CANVAS_W / 2 - 30, 24);
      ctx.fillStyle = '#F59E0B';
      ctx.fillText(`LIVES ${m.lives}`, CANVAS_W - 88, 24);

      for (const b of m.bricks) {
        if (!b.alive) continue;
        ctx.fillStyle = b.color;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(b.x, b.y, b.w, 3);
      }

      ctx.fillStyle = '#22D3EE';
      ctx.fillRect(m.paddleX, PADDLE_Y, PADDLE_W, PADDLE_H);
      ctx.fillStyle = '#E0F2FE';
      ctx.fillRect(m.paddleX + 4, PADDLE_Y + 2, PADDLE_W - 8, 3);

      ctx.beginPath();
      ctx.arc(m.ballX, m.ballY, BALL_R, 0, Math.PI * 2);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();

      if (m.phase === 'TITLE_MENU') {
        ctx.fillStyle = 'rgba(7, 10, 16, 0.78)';
        ctx.fillRect(0, 39, CANVAS_W, CANVAS_H - 39);
        ctx.textAlign = 'center';
        ctx.font = '700 32px "Outfit", sans-serif';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText('VECTOR PULSE', CANVAS_W / 2, 210);
        ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(
          'Built-in EmulatorCore Video, Audio, 8-Slot Visual Saves & Gamepad Bench',
          CANVAS_W / 2,
          244,
        );
        ctx.font = '600 14px "JetBrains Mono", monospace';
        ctx.fillStyle = '#22D3EE';
        ctx.fillText(
          'Press START, A, or click Start Game below',
          CANVAS_W / 2,
          294,
        );
        ctx.textAlign = 'left';
      } else if (m.phase === 'GAME_OVER') {
        ctx.fillStyle = 'rgba(7, 10, 16, 0.8)';
        ctx.fillRect(0, 39, CANVAS_W, CANVAS_H - 39);
        ctx.textAlign = 'center';
        ctx.font = '700 30px "Outfit", sans-serif';
        ctx.fillStyle = '#F43F5E';
        ctx.fillText('GAME OVER', CANVAS_W / 2, 218);
        ctx.font = '600 16px "JetBrains Mono", monospace';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(`FINAL SCORE ${m.score}`, CANVAS_W / 2, 254);
        ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = '#22D3EE';
        ctx.fillText('Press START or Play Again to restart', CANVAS_W / 2, 292);
        ctx.textAlign = 'left';
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [surfaceMode, playTone, startOrServe, syncHud, togglePause]);

  const leftBinding = bindings.find((b) => b.control === ArcadeControl.DPAD_LEFT);
  const rightBinding = bindings.find(
    (b) => b.control === ArcadeControl.DPAD_RIGHT,
  );
  const aBinding = bindings.find((b) => b.control === ArcadeControl.BUTTON_A);
  const bBinding = bindings.find((b) => b.control === ArcadeControl.BUTTON_B);
  const startBinding = bindings.find((b) => b.control === ArcadeControl.START);

  // Honest Preflight Screen for Uninstalled Cores (Game Boy, SNES, Genesis, PlayStation, Arcade)
  if (game && surfaceMode === 'preflight') {
    const system = SYSTEM_BY_ID[game.systemId];
    const core = getCoreForSystem(game.systemId);
    const hasVerifiedPsxBios = biosList.some(
      (b) => b.systemId === SystemId.PLAYSTATION && b.status === 'verified',
    );

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preflight-title"
      >
        <div className="w-full max-w-2xl bg-[#111621] border border-white/[0.1] rounded-xl overflow-hidden shadow-2xl">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08] bg-[#0D1119]">
            <div className="min-w-0">
              <div className="text-xs text-slate-400">
                Launch Preflight · {system.fullName} ({core.phase})
              </div>
              <h2
                id="preflight-title"
                className="text-lg font-semibold text-white truncate"
              >
                {game.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Return to shelf"
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 space-y-6">
            <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-lg bg-[#0D1119]">
              <div className="p-4 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-white">
                    Offline ROM Storage Verified
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    {game.fileName} · {formatBytes(game.sizeBytes)} ·{' '}
                    {game.headerInfo.formatLabel}
                  </div>
                  <div className="mt-1 text-[11px] font-mono text-slate-500 break-all">
                    SHA-256: {game.sha256}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                  Ready
                </span>
              </div>

              {system.biosRequired && (
                <div className="p-4 flex items-start justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-white">
                      PlayStation BIOS Validation
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      {hasVerifiedPsxBios
                        ? 'A locally validated 512 KB PlayStation BIOS image is configured in your private vault.'
                        : 'PlayStation titles require a user-supplied 512 KB BIOS file validated locally.'}
                    </div>
                  </div>
                  {hasVerifiedPsxBios ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                      Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
                      <ShieldAlert className="w-4 h-4" />
                      BIOS Missing
                    </span>
                  )}
                </div>
              )}

              <div className="p-4 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-white">
                    Emulation Core ({core.targetLibretroCore})
                  </div>
                  <div className="mt-1 text-xs text-slate-400 leading-relaxed">
                    {core.notes} Your {system.shortName} ROM is verified and stored offline with full folder auto-routing and SHA-256 cataloging.
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
                  <Cpu className="w-4 h-4" />
                  Catalog Only
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCoresAndBios();
                }}
                className="px-4 py-2 text-sm font-medium text-slate-200 bg-[#171E2C] border border-white/[0.1] hover:bg-[#1F293B] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Open Cores &amp; Settings
              </button>
              <button
                type="button"
                onClick={() => setSurfaceMode('diagnostic')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#090C12] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                Test Vector Pulse Core
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isPaused =
    surfaceMode === 'nes_core' || surfaceMode === 'libretro_wasm'
      ? nesPaused
      : hudSnapshot.phase === 'PAUSED';

  const isImmersiveLayout =
    isFullScreen || landscapeMode || viewportMetrics.shortLandscape;
  const isLandscapeControls =
    landscapeMode ||
    viewportMetrics.shortLandscape ||
    (isFullScreen && viewportMetrics.wide);

  const renderSaveSlotsGrid = () => (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-[#75f7ef]">
          8 Visual Save Slots
        </h3>
        <span className="text-[11px] font-mono text-slate-300 tabular-nums">
          {saveSlots.length}/8 Used
        </span>
      </div>
      <p className="text-xs text-[#c4bdd8]">
        Snapshots save the live emulator state and capture the current CRT frame directly onto the back of the game&apos;s box.
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
        {SAVE_SLOT_INDICES.map((slotIdx) => {
          const existing = saveSlots.find((s) => s.slotIndex === slotIdx);
          const disableSaveLoad =
            (surfaceMode === 'nes_core' || surfaceMode === 'libretro_wasm') &&
            (Boolean(nesError) || nesLoading);
          return (
            <div
              key={slotIdx}
              className="rounded-xl bg-[#0a061b] border border-fuchsia-400/35 overflow-hidden flex flex-col justify-between"
            >
              <div className="relative aspect-[16/10] bg-[#04030c] border-b border-fuchsia-400/20 flex items-center justify-center overflow-hidden">
                {existing?.thumbnailDataUrl ? (
                  <img
                    src={existing.thumbnailDataUrl}
                    alt={`Save slot ${slotIdx} snapshot`}
                    className="w-full h-full object-cover pixel-art"
                  />
                ) : (
                  <span className="text-[10px] font-mono text-slate-500">
                    SLOT {slotIdx}
                  </span>
                )}
                <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-[#75f7ef] tabular-nums">
                  #{slotIdx}
                </span>
              </div>

              <div className="p-1.5 space-y-1.5">
                <div className="text-[10px] font-mono text-slate-300 truncate tabular-nums">
                  {existing ? existing.previewMeta : 'Empty'}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    disabled={disableSaveLoad}
                    onClick={() => void handleSaveSlot(slotIdx)}
                    className="inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-semibold text-slate-100 bg-[#231445] hover:bg-[#321d61] disabled:opacity-35 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Save className="w-3 h-3 text-[#00f0ff]" />
                    Save
                  </button>
                  <button
                    type="button"
                    disabled={!existing || disableSaveLoad}
                    onClick={() => existing && void handleLoadSlot(existing)}
                    className="inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-semibold text-slate-100 bg-[#231445] hover:bg-[#321d61] disabled:opacity-35 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3 h-3 text-emerald-400" />
                    Load
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderDpad = (sizeClass: string) => (
    <div className={`grid grid-cols-3 gap-1 shrink-0 ${sizeClass}`}>
      <div />
      <button
        type="button"
        onPointerDown={() => setTouchControl(ArcadeControl.DPAD_UP, true)}
        onPointerUp={() => setTouchControl(ArcadeControl.DPAD_UP, false)}
        onPointerCancel={() => setTouchControl(ArcadeControl.DPAD_UP, false)}
        onPointerLeave={() => setTouchControl(ArcadeControl.DPAD_UP, false)}
        aria-label="D-Pad Up"
        className="rc-pad-dpad rounded-lg text-xs font-bold flex items-center justify-center"
      >
        ▲
      </button>
      <div />
      <button
        type="button"
        onPointerDown={() => setTouchControl(ArcadeControl.DPAD_LEFT, true)}
        onPointerUp={() => setTouchControl(ArcadeControl.DPAD_LEFT, false)}
        onPointerCancel={() => setTouchControl(ArcadeControl.DPAD_LEFT, false)}
        onPointerLeave={() => setTouchControl(ArcadeControl.DPAD_LEFT, false)}
        aria-label="D-Pad Left"
        className="rc-pad-dpad rounded-lg text-xs font-bold flex items-center justify-center"
      >
        ◀
      </button>
      <div className="rounded-md bg-[#120a26]/90 border border-fuchsia-400/25" />
      <button
        type="button"
        onPointerDown={() => setTouchControl(ArcadeControl.DPAD_RIGHT, true)}
        onPointerUp={() => setTouchControl(ArcadeControl.DPAD_RIGHT, false)}
        onPointerCancel={() => setTouchControl(ArcadeControl.DPAD_RIGHT, false)}
        onPointerLeave={() => setTouchControl(ArcadeControl.DPAD_RIGHT, false)}
        aria-label="D-Pad Right"
        className="rc-pad-dpad rounded-lg text-xs font-bold flex items-center justify-center"
      >
        ▶
      </button>
      <div />
      <button
        type="button"
        onPointerDown={() => setTouchControl(ArcadeControl.DPAD_DOWN, true)}
        onPointerUp={() => setTouchControl(ArcadeControl.DPAD_DOWN, false)}
        onPointerCancel={() => setTouchControl(ArcadeControl.DPAD_DOWN, false)}
        onPointerLeave={() => setTouchControl(ArcadeControl.DPAD_DOWN, false)}
        aria-label="D-Pad Down"
        className="rc-pad-dpad rounded-lg text-xs font-bold flex items-center justify-center"
      >
        ▼
      </button>
      <div />
    </div>
  );

  const renderActionButtons = (compact = false) => {
    const abSize = compact ? 'w-12 h-12 text-sm' : 'w-13 h-13 text-sm';
    const xySize = compact ? 'w-10 h-10 text-xs' : 'w-11 h-11 text-xs';
    return (
      <div className="flex flex-col items-end gap-2 shrink-0">
        {surfaceMode === 'libretro_wasm' && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onPointerDown={() => setTouchControl(ArcadeControl.BUTTON_Y, true)}
              onPointerUp={() => setTouchControl(ArcadeControl.BUTTON_Y, false)}
              onPointerCancel={() =>
                setTouchControl(ArcadeControl.BUTTON_Y, false)
              }
              onPointerLeave={() =>
                setTouchControl(ArcadeControl.BUTTON_Y, false)
              }
              className={`${xySize} rounded-full rc-pad-btn-y font-bold flex items-center justify-center`}
            >
              Y
            </button>
            <button
              type="button"
              onPointerDown={() => setTouchControl(ArcadeControl.BUTTON_X, true)}
              onPointerUp={() => setTouchControl(ArcadeControl.BUTTON_X, false)}
              onPointerCancel={() =>
                setTouchControl(ArcadeControl.BUTTON_X, false)
              }
              onPointerLeave={() =>
                setTouchControl(ArcadeControl.BUTTON_X, false)
              }
              className={`${xySize} rounded-full rc-pad-btn-x font-bold flex items-center justify-center -mt-3`}
            >
              X
            </button>
          </div>
        )}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onPointerDown={() => setTouchControl(ArcadeControl.BUTTON_B, true)}
            onPointerUp={() => setTouchControl(ArcadeControl.BUTTON_B, false)}
            onPointerCancel={() =>
              setTouchControl(ArcadeControl.BUTTON_B, false)
            }
            onPointerLeave={() =>
              setTouchControl(ArcadeControl.BUTTON_B, false)
            }
            className={`${abSize} rounded-full rc-pad-btn-b font-extrabold flex items-center justify-center`}
          >
            B
          </button>
          <button
            type="button"
            onPointerDown={() => setTouchControl(ArcadeControl.BUTTON_A, true)}
            onPointerUp={() => setTouchControl(ArcadeControl.BUTTON_A, false)}
            onPointerCancel={() =>
              setTouchControl(ArcadeControl.BUTTON_A, false)
            }
            onPointerLeave={() =>
              setTouchControl(ArcadeControl.BUTTON_A, false)
            }
            className={`${abSize} rounded-full rc-pad-btn-a font-extrabold flex items-center justify-center -mt-3`}
          >
            A
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={surfaceContainerRef}
      className={
        isImmersiveLayout
          ? 'fixed inset-0 z-50 w-screen h-dvh bg-[#05030D] flex flex-col overflow-hidden select-none'
          : 'fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-5 bg-[#060312]/90 backdrop-blur-md overflow-y-auto'
      }
      style={
        isImmersiveLayout
          ? {
              paddingLeft: 'env(safe-area-inset-left, 0px)',
              paddingRight: 'env(safe-area-inset-right, 0px)',
              paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }
          : undefined
      }
      role="dialog"
      aria-modal="true"
      aria-labelledby="core-surface-title"
      onPointerDown={() => {
        nesSessionRef.current?.unlockAudio();
        wasmSessionRef.current?.unlockAudio();
      }}
    >
      <div
        className={
          isImmersiveLayout
            ? 'w-full h-full flex flex-col bg-[#05030D] overflow-hidden'
            : 'w-full max-w-6xl bg-[#0D0822]/95 border border-fuchsia-400/55 rounded-2xl overflow-hidden shadow-[0_0_40px_rgba(176,66,255,0.28)] my-auto'
        }
      >
        {/* Top Emulator Controls Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b border-fuchsia-400/30 bg-[#09051A]/95 ${
            isImmersiveLayout ? 'px-3 py-1.5 shrink-0' : 'px-4 sm:px-5 py-3'
          }`}
        >
          <div className="min-w-0 flex-1">
            <h2
              id="core-surface-title"
              className={`font-bold text-white truncate ${
                isImmersiveLayout ? 'text-xs sm:text-sm' : 'text-base'
              }`}
            >
              {surfaceMode === 'nes_core' && game
                ? `${game.title} — NES Core`
                : surfaceMode === 'libretro_wasm' && game
                  ? `${game.title} — ${SYSTEM_BY_ID[game.systemId].shortName}`
                  : game
                    ? `${game.title} — Diagnostic Core`
                    : 'Vector Pulse — Diagnostic Core'}
            </h2>
            {!isImmersiveLayout && (
              <div className="text-xs text-[#75f7ef] font-mono tabular-nums truncate">
                {surfaceMode === 'nes_core' || surfaceMode === 'libretro_wasm'
                  ? nesMetaLabel
                  : `60Hz CRT Surface · Score ${hudSnapshot.score} · Level ${hudSnapshot.level}`}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {surfaceMode === 'diagnostic' &&
            (hudSnapshot.phase === 'TITLE_MENU' ||
              hudSnapshot.phase === 'GAME_OVER') ? (
              <button
                type="button"
                onClick={startOrServe}
                className="rc-cta-cyan inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {hudSnapshot.phase === 'GAME_OVER' ? 'Play Again' : 'Start Game'}
              </button>
            ) : (
              <button
                type="button"
                onClick={togglePause}
                className="retro-btn-cobalt inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0"
              >
                {isPaused ? (
                  <>
                    <Play className="w-3.5 h-3.5 text-[#00f0ff]" />
                    <span className="hidden sm:inline">Resume</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5 text-[#00f0ff]" />
                    <span className="hidden sm:inline">Pause</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={resetCore}
              aria-label="Reset game"
              className="retro-btn-cobalt inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-100 rounded-lg whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>

            {isImmersiveLayout && (
              <button
                type="button"
                onClick={() => setShowSaveDrawer((v) => !v)}
                aria-pressed={showSaveDrawer}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                  showSaveDrawer
                    ? 'tab-3d-active'
                    : 'retro-btn-cobalt text-slate-100'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Saves ({saveSlots.length}/8)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowTouchPad((v) => !v)}
              aria-pressed={showTouchPad}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                showTouchPad
                  ? 'tab-3d-active'
                  : 'retro-btn-cobalt text-slate-200'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Touch Pad</span>
            </button>

            <button
              type="button"
              onClick={() => void toggleLandscapeMode()}
              aria-pressed={landscapeMode || viewportMetrics.shortLandscape}
              aria-label="Toggle landscape mode"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                landscapeMode || viewportMetrics.shortLandscape
                  ? 'tab-3d-active'
                  : 'retro-btn-cobalt text-slate-200'
              }`}
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Landscape</span>
            </button>

            <button
              type="button"
              onClick={toggleFullScreen}
              aria-pressed={isFullScreen}
              aria-label={isFullScreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                isFullScreen
                  ? 'tab-3d-active'
                  : 'retro-btn-cobalt text-slate-200'
              }`}
            >
              {isFullScreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {isFullScreen ? 'Exit Full' : 'Fullscreen'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                onChangeDisplayPrefs({
                  ...displayPrefs,
                  crtScanlines: !displayPrefs.crtScanlines,
                })
              }
              aria-label="Toggle CRT scanlines"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                displayPrefs.crtScanlines
                  ? 'bg-[#00f0ff]/20 text-[#8cfff7] border-[#00f0ff]/60'
                  : 'retro-btn-cobalt text-slate-300'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span className="hidden md:inline">CRT</span>
            </button>

            <button
              type="button"
              onClick={() => {
                nesSessionRef.current?.unlockAudio();
                onChangeDisplayPrefs({
                  ...displayPrefs,
                  audioEnabled: !displayPrefs.audioEnabled,
                });
              }}
              aria-label="Toggle sound"
              className="retro-btn-cobalt p-1.5 text-slate-200 rounded-lg"
            >
              {displayPrefs.audioEnabled ? (
                <Volume2 className="w-4 h-4 text-[#00f0ff]" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Back to shelf"
              className="retro-btn-cobalt inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-100 rounded-lg whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Close</span>
            </button>
          </div>
        </div>

        {/* Video Surface + Showcase Touch Controls + 8 Visual Save Slots (SINGLE MOUNTED CANVAS TREE) */}
        <div
          className={
            isImmersiveLayout
              ? 'flex-1 min-h-0 flex flex-col relative overflow-hidden'
              : 'grid grid-cols-1 lg:grid-cols-12'
          }
        >
          <div
            className={
              isImmersiveLayout
                ? 'flex-1 min-h-0 w-full bg-black relative flex flex-col items-center justify-center overflow-hidden p-1.5 sm:p-3 gap-2'
                : 'lg:col-span-7 bg-[#060312] p-3 sm:p-5 flex flex-col items-center justify-center gap-4'
            }
          >
            {/* Video Canvas Bezel — Never Unmounted Across Fullscreen / Landscape Transitions */}
            <div
              style={{
                aspectRatio:
                  displayPrefs.aspectRatio === '16:9' ? '16 / 9' : '4 / 3',
              }}
              className={
                isImmersiveLayout
                  ? `relative overflow-hidden rounded-xl border-2 border-fuchsia-500/45 bg-black shadow-[0_0_32px_rgba(0,240,255,0.16)] max-w-full max-h-full ${
                      viewportMetrics.wide ? 'h-full w-auto' : 'w-full h-auto'
                    }`
                  : `relative w-full overflow-hidden rounded-xl border-[4px] border-fuchsia-500/55 bg-black shadow-[0_0_28px_rgba(176,66,255,0.22)] ${
                      displayPrefs.aspectRatio === '16:9'
                        ? ''
                        : 'max-w-[640px]'
                    }`
              }
            >
              {surfaceMode === 'nes_core' ? (
                <>
                  <canvas
                    ref={nesCanvasRef}
                    width={NES_WIDTH}
                    height={NES_HEIGHT}
                    tabIndex={0}
                    onClick={() => {
                      nesCanvasRef.current?.focus();
                      nesSessionRef.current?.unlockAudio();
                    }}
                    className="w-full h-full block pixel-art cursor-pointer focus:outline-none"
                  />
                  {nesLoading && (
                    <div className="absolute inset-0 bg-[#05030D]/90 flex flex-col items-center justify-center text-center p-6 space-y-2">
                      <Cpu className="w-7 h-7 text-[#00f0ff] animate-spin" />
                      <div className="text-sm font-bold text-white">
                        Loading NES ROM into JSNES Core...
                      </div>
                    </div>
                  )}
                  {nesError && (
                    <div className="absolute inset-0 bg-[#09051A]/95 flex flex-col items-center justify-center text-center p-6 space-y-3">
                      <AlertTriangle className="w-8 h-8 text-[#00f0ff]" />
                      <div className="text-base font-bold text-white">
                        NES Core Launch Error
                      </div>
                      <p className="text-xs text-slate-200 max-w-md leading-relaxed">
                        {nesError}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSurfaceMode('diagnostic')}
                        className="rc-cta-cyan px-4 py-2 text-xs font-bold rounded-full"
                      >
                        Run Vector Pulse Diagnostic Instead
                      </button>
                    </div>
                  )}
                </>
              ) : surfaceMode === 'libretro_wasm' ? (
                <>
                  <canvas
                    ref={wasmCanvasRef}
                    width={CANVAS_W}
                    height={CANVAS_H}
                    tabIndex={0}
                    onClick={() => {
                      wasmCanvasRef.current?.focus();
                      wasmSessionRef.current?.unlockAudio();
                    }}
                    className="!w-full !h-full block pixel-art cursor-pointer focus:outline-none"
                  />
                  {nesLoading && (
                    <div className="absolute inset-0 bg-[#05030D]/92 flex flex-col items-center justify-center text-center p-6 space-y-2">
                      <Cpu className="w-7 h-7 text-[#00f0ff] animate-spin" />
                      <div className="text-sm font-bold text-white">
                        Booting {activeCore?.displayName || 'Libretro WASM Core'}...
                      </div>
                      <div className="text-xs text-slate-300 max-w-sm">
                        Caching WebAssembly engine locally so future launches run 100% offline.
                      </div>
                    </div>
                  )}
                  {nesError && (
                    <div className="absolute inset-0 bg-[#09051A]/95 flex flex-col items-center justify-center text-center p-6 space-y-3">
                      <AlertTriangle className="w-8 h-8 text-[#00f0ff]" />
                      <div className="text-base font-bold text-white">
                        WebAssembly Core Launch Error
                      </div>
                      <p className="text-xs text-slate-200 max-w-md leading-relaxed">
                        {nesError}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSurfaceMode('diagnostic')}
                        className="rc-cta-cyan px-4 py-2 text-xs font-bold rounded-full"
                      >
                        Run Vector Pulse Diagnostic Instead
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <canvas
                  ref={canvasRef}
                  width={CANVAS_W}
                  height={CANVAS_H}
                  onClick={startOrServe}
                  className="w-full h-full block cursor-pointer"
                />
              )}

              {displayPrefs.crtScanlines && (
                <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-75" />
              )}

              {/* Unified Pause Overlay */}
              {isPaused && !nesError && (
                <div className="absolute inset-0 bg-[#09051A]/88 backdrop-blur-xs p-6 flex flex-col items-center justify-center text-center space-y-4">
                  <div>
                    <div className="text-xs font-mono text-[#00f0ff] uppercase tracking-wider">
                      Paused
                    </div>
                    <h3 className="mt-1 text-2xl font-bold text-white">
                      {game ? game.title : 'Vector Pulse'}
                    </h3>
                    <p className="mt-1 text-xs text-slate-300">
                      Save or load any of your 8 visual slots, or resume playing.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={togglePause}
                      className="rc-cta-cyan inline-flex items-center gap-2 px-5 py-2 text-sm font-bold rounded-full whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Resume
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveSlot(1)}
                      className="retro-btn-cobalt inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-full whitespace-nowrap"
                    >
                      <Save className="w-4 h-4 text-[#00f0ff]" />
                      Quick Save #1
                    </button>
                  </div>
                </div>
              )}

              {statusMessage && (
                <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-[#09051A]/92 border border-[#00f0ff]/60 text-xs font-mono text-[#8cfff7] whitespace-nowrap">
                  {statusMessage}
                </div>
              )}
            </div>

            {/* Landscape Side-Flanked Handheld Cockpit Controls (Immersive Landscape / Fullscreen) */}
            {showTouchPad && isLandscapeControls && (
              <>
                <div className="pointer-events-none absolute left-2 sm:left-4 inset-y-2 z-20 flex flex-col justify-between items-start touch-none select-none">
                  <div className="pointer-events-auto">
                    {surfaceMode === 'libretro_wasm' && (
                      <button
                        type="button"
                        onPointerDown={() =>
                          setTouchControl(ArcadeControl.L1, true)
                        }
                        onPointerUp={() =>
                          setTouchControl(ArcadeControl.L1, false)
                        }
                        onPointerCancel={() =>
                          setTouchControl(ArcadeControl.L1, false)
                        }
                        onPointerLeave={() =>
                          setTouchControl(ArcadeControl.L1, false)
                        }
                        className="px-5 py-2 rounded-xl rc-pad-dpad text-xs font-mono font-bold opacity-85 active:opacity-100"
                      >
                        L
                      </button>
                    )}
                  </div>

                  <div className="pointer-events-auto opacity-85 active:opacity-100">
                    {renderDpad('w-28 h-28 sm:w-32 sm:h-32')}
                  </div>

                  <div className="pointer-events-auto">
                    <button
                      type="button"
                      onPointerDown={() =>
                        setTouchControl(ArcadeControl.SELECT, true)
                      }
                      onPointerUp={() =>
                        setTouchControl(ArcadeControl.SELECT, false)
                      }
                      onPointerCancel={() =>
                        setTouchControl(ArcadeControl.SELECT, false)
                      }
                      onPointerLeave={() =>
                        setTouchControl(ArcadeControl.SELECT, false)
                      }
                      className="px-3.5 py-2 rounded-full rc-pad-dpad text-[11px] font-mono font-bold opacity-85 active:opacity-100 whitespace-nowrap"
                    >
                      SELECT
                    </button>
                  </div>
                </div>

                <div className="pointer-events-none absolute right-2 sm:right-4 inset-y-2 z-20 flex flex-col justify-between items-end touch-none select-none">
                  <div className="pointer-events-auto">
                    {surfaceMode === 'libretro_wasm' && (
                      <button
                        type="button"
                        onPointerDown={() =>
                          setTouchControl(ArcadeControl.R1, true)
                        }
                        onPointerUp={() =>
                          setTouchControl(ArcadeControl.R1, false)
                        }
                        onPointerCancel={() =>
                          setTouchControl(ArcadeControl.R1, false)
                        }
                        onPointerLeave={() =>
                          setTouchControl(ArcadeControl.R1, false)
                        }
                        className="px-5 py-2 rounded-xl rc-pad-dpad text-xs font-mono font-bold opacity-85 active:opacity-100"
                      >
                        R
                      </button>
                    )}
                  </div>

                  <div className="pointer-events-auto opacity-90 active:opacity-100">
                    {renderActionButtons(true)}
                  </div>

                  <div className="pointer-events-auto">
                    <button
                      type="button"
                      onPointerDown={() =>
                        setTouchControl(ArcadeControl.START, true)
                      }
                      onPointerUp={() =>
                        setTouchControl(ArcadeControl.START, false)
                      }
                      onPointerCancel={() =>
                        setTouchControl(ArcadeControl.START, false)
                      }
                      onPointerLeave={() =>
                        setTouchControl(ArcadeControl.START, false)
                      }
                      className="px-3.5 py-2 rounded-full rc-pad-dpad text-[11px] font-mono font-bold opacity-85 active:opacity-100 whitespace-nowrap"
                    >
                      START
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Portrait / Standard Handheld Neon Touch Gamepad (Matches Showcase PNG) */}
            {showTouchPad && !isLandscapeControls && (
              <div className="w-full max-w-[640px] flex flex-col gap-2.5 px-3 py-3 rounded-2xl bg-[#100926]/90 border border-fuchsia-400/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] select-none touch-none">
                {/* Shoulder L / R Row */}
                {surfaceMode === 'libretro_wasm' && (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onPointerDown={() =>
                        setTouchControl(ArcadeControl.L1, true)
                      }
                      onPointerUp={() =>
                        setTouchControl(ArcadeControl.L1, false)
                      }
                      onPointerCancel={() =>
                        setTouchControl(ArcadeControl.L1, false)
                      }
                      onPointerLeave={() =>
                        setTouchControl(ArcadeControl.L1, false)
                      }
                      className="px-5 py-1.5 rounded-lg rc-pad-dpad text-[11px] font-mono font-bold"
                    >
                      L
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        setTouchControl(ArcadeControl.R1, true)
                      }
                      onPointerUp={() =>
                        setTouchControl(ArcadeControl.R1, false)
                      }
                      onPointerCancel={() =>
                        setTouchControl(ArcadeControl.R1, false)
                      }
                      onPointerLeave={() =>
                        setTouchControl(ArcadeControl.R1, false)
                      }
                      className="px-5 py-1.5 rounded-lg rc-pad-dpad text-[11px] font-mono font-bold"
                    >
                      R
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  {/* Neon Purple D-Pad */}
                  {renderDpad('w-32 h-32')}

                  {/* Center Select / Start & Showcase Quick Utility Cluster */}
                  <div className="flex flex-col items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowSaveDrawer((v) => !v)}
                        aria-label="Open Save Slots"
                        className="w-9 h-9 rounded-lg rc-pad-dpad inline-flex items-center justify-center"
                      >
                        <Layers className="w-4 h-4 text-[#00f0ff]" />
                      </button>
                      <button
                        type="button"
                        onClick={togglePause}
                        aria-label={isPaused ? 'Resume game' : 'Pause game'}
                        className="w-9 h-9 rounded-lg rc-pad-dpad inline-flex items-center justify-center"
                      >
                        {isPaused ? (
                          <Play className="w-4 h-4 text-[#00f0ff]" />
                        ) : (
                          <Pause className="w-4 h-4 text-[#00f0ff]" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveSlot(1)}
                        aria-label="Quick Save Slot 1"
                        className="w-9 h-9 rounded-lg rc-pad-dpad inline-flex items-center justify-center"
                      >
                        <Save className="w-4 h-4 text-[#ff5722]" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onPointerDown={() =>
                          setTouchControl(ArcadeControl.SELECT, true)
                        }
                        onPointerUp={() =>
                          setTouchControl(ArcadeControl.SELECT, false)
                        }
                        onPointerCancel={() =>
                          setTouchControl(ArcadeControl.SELECT, false)
                        }
                        onPointerLeave={() =>
                          setTouchControl(ArcadeControl.SELECT, false)
                        }
                        className="px-3 py-1.5 rounded-full rc-pad-dpad text-[10px] font-mono font-bold whitespace-nowrap"
                      >
                        SELECT
                      </button>
                      <button
                        type="button"
                        onPointerDown={() =>
                          setTouchControl(ArcadeControl.START, true)
                        }
                        onPointerUp={() =>
                          setTouchControl(ArcadeControl.START, false)
                        }
                        onPointerCancel={() =>
                          setTouchControl(ArcadeControl.START, false)
                        }
                        onPointerLeave={() =>
                          setTouchControl(ArcadeControl.START, false)
                        }
                        className="px-3 py-1.5 rounded-full rc-pad-dpad text-[10px] font-mono font-bold whitespace-nowrap"
                      >
                        START
                      </button>
                    </div>
                  </div>

                  {/* Cyan B & Cayenne Orange A Face Buttons (+ Y/X for Libretro) */}
                  <div className="pr-1">{renderActionButtons(false)}</div>
                </div>
              </div>
            )}
          </div>

          {/* Standard Mode: Right Panel with 8 Visual Save-State Slots */}
          {!isImmersiveLayout && (
            <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-fuchsia-400/25 bg-[#0D0822] p-4 sm:p-5 flex flex-col justify-between gap-4">
              {renderSaveSlotsGrid()}

              <div className="pt-3 border-t border-fuchsia-400/20 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#c4bdd8] font-mono">
                <span>
                  Move:{' '}
                  {formatKeyboardCode(leftBinding?.keyboardCode ?? 'ArrowLeft')}/
                  {formatKeyboardCode(
                    rightBinding?.keyboardCode ?? 'ArrowRight',
                  )}{' '}
                  · A: {formatKeyboardCode(aBinding?.keyboardCode ?? 'KeyZ')} ·
                  B: {formatKeyboardCode(bBinding?.keyboardCode ?? 'KeyX')}
                </span>
                <span>
                  Start:{' '}
                  {formatKeyboardCode(startBinding?.keyboardCode ?? 'Enter')} ·
                  Full: F
                </span>
              </div>
            </div>
          )}

          {/* Slide-Over 8 Visual Save Slots Drawer (Fullscreen, Landscape & Portrait Pad Quick Button) */}
          {showSaveDrawer && (
            <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs">
              <div className="w-full max-w-sm h-full bg-[#0D0822]/96 border-l border-fuchsia-400/50 p-4 overflow-y-auto flex flex-col justify-between gap-4 shadow-2xl">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-fuchsia-400/25">
                    <span className="text-xs font-mono uppercase tracking-wider text-[#00f0ff]">
                      Visual Save States
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSaveDrawer(false)}
                      className="retro-btn-cobalt px-2.5 py-1 text-xs font-semibold rounded-lg inline-flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      Close
                    </button>
                  </div>
                  {renderSaveSlotsGrid()}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
