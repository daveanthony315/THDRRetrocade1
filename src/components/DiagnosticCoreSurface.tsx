import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Pause,
  Play,
  RotateCcw,
  Save,
  ShieldAlert,
  Tv,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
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
  ArcadeControl,
  ControlBinding,
  formatKeyboardCode,
  useLiveControllerInput,
} from '../input/controllerInput';

interface DiagnosticCoreSurfaceProps {
  game: GameEntry | null; // null = standalone Built-in Diagnostic Core launch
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
  const palette = ['#22D3EE', '#38BDF8', '#10B981', '#F59E0B', '#F97316', '#F43F5E', '#A3E635'];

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
    tctx.drawImage(source, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}

export function DiagnosticCoreSurface({
  game,
  biosList,
  bindings,
  displayPrefs,
  onChangeDisplayPrefs,
  onSyncGameProgress,
  onOpenCoresAndBios,
  onClose,
}: DiagnosticCoreSurfaceProps) {
  const isPlayableDiagnostic = !game || Boolean(game.isDiagnosticHomebrew);
  const [forceDiagnosticMode, setForceDiagnosticMode] = useState(isPlayableDiagnostic);

  const sessionGameId = game ? game.id : 'builtin_diagnostic_vector_pulse';
  const [saveSlots, setSaveSlots] = useState<SaveStateSlot[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [hudSnapshot, setHudSnapshot] = useState({
    phase: 'TITLE_MENU' as CoreMachineState['phase'],
    score: 0,
    lives: 3,
    level: 1,
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const machineRef = useRef<CoreMachineState>(createInitialMachineState());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const touchDirRef = useRef<-1 | 0 | 1>(0);
  const prevStartPressedRef = useRef(false);
  const prevAPressedRef = useRef(false);
  const sessionPlaySecondsRef = useRef(0);
  const initialPlaySecondsRef = useRef(game?.playTimeSeconds ?? 0);

  const { pressedControls } = useLiveControllerInput(bindings, forceDiagnosticMode);
  const pressedRef = useRef<Set<ArcadeControl>>(pressedControls);
  pressedRef.current = pressedControls;

  const displayPrefsRef = useRef(displayPrefs);
  displayPrefsRef.current = displayPrefs;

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
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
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

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  // Load persisted visual save states from IndexedDB
  useEffect(() => {
    if (!forceDiagnosticMode) return;
    gameRepository.listSaveStates(sessionGameId).then(setSaveSlots).catch(() => {});
  }, [forceDiagnosticMode, sessionGameId]);

  // Track active play time while playing & persist back on close
  useEffect(() => {
    if (!forceDiagnosticMode) return;
    const timer = window.setInterval(() => {
      if (machineRef.current.phase === 'PLAYING') {
        sessionPlaySecondsRef.current += 1;
      }
    }, 1000);
    return () => {
      window.clearInterval(timer);
      if (game && onSyncGameProgress && sessionPlaySecondsRef.current > 0) {
        void onSyncGameProgress(game.id, {
          playTimeSeconds:
            initialPlaySecondsRef.current + sessionPlaySecondsRef.current,
        });
      }
    };
  }, [forceDiagnosticMode, game, onSyncGameProgress]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
  }, [playTone, syncHud]);

  const resetMachine = useCallback(() => {
    machineRef.current = createInitialMachineState(1, 0, 3, 'PLAYING');
    machineRef.current.ballAttached = false;
    playTone(480, 90, 'triangle');
    syncHud();
    flashStatus('Core reset to Level 1');
  }, [playTone, syncHud, flashStatus]);

  const handleSaveSlot = async (slotIndex: number) => {
    const m = machineRef.current;
    const thumbnailDataUrl = captureCanvasThumbnail(canvasRef.current);
    const previewMeta = `Level ${m.level} · Score ${m.score} · ${m.lives} Lives`;

    const slot: SaveStateSlot = {
      id: `${sessionGameId}_slot_${slotIndex}`,
      gameId: sessionGameId,
      slotIndex,
      label: `Slot ${slotIndex}`,
      savedAt: Date.now(),
      payloadJson: JSON.stringify({ ...m, phase: 'PLAYING' }),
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

    playTone(740, 80, 'triangle');
    flashStatus(`Saved visual state to Slot ${slotIndex}`);
  };

  const handleLoadSlot = (slot: SaveStateSlot) => {
    try {
      const parsed = JSON.parse(slot.payloadJson) as CoreMachineState;
      machineRef.current = { ...parsed, phase: 'PLAYING' };
      syncHud();
      playTone(620, 100, 'triangle');
      flashStatus(`Resumed Slot ${slot.slotIndex}`);
    } catch {
      flashStatus('Unable to parse save state data');
    }
  };

  // Main 60Hz EmulatorCore render & step loop
  useEffect(() => {
    if (!forceDiagnosticMode) return;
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

      const startDown = pressed.has(ArcadeControl.START);
      if (startDown && !prevStartPressedRef.current) {
        if (m.phase === 'PLAYING' || m.phase === 'PAUSED') {
          togglePause();
        } else {
          startOrServe();
        }
      }
      prevStartPressedRef.current = startDown;

      const aDown = pressed.has(ArcadeControl.BUTTON_A);
      if (aDown && !prevAPressedRef.current) {
        startOrServe();
      }
      prevAPressedRef.current = aDown;

      if (m.phase === 'PLAYING') {
        const moveLeft =
          pressed.has(ArcadeControl.DPAD_LEFT) || touchDirRef.current === -1;
        const moveRight =
          pressed.has(ArcadeControl.DPAD_RIGHT) || touchDirRef.current === 1;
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

      // Draw video frame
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
        ctx.fillText('Press START, A, or click Start Game below', CANVAS_W / 2, 294);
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
  }, [forceDiagnosticMode, playTone, startOrServe, syncHud, togglePause]);

  const leftBinding = bindings.find((b) => b.control === ArcadeControl.DPAD_LEFT);
  const rightBinding = bindings.find((b) => b.control === ArcadeControl.DPAD_RIGHT);
  const startBinding = bindings.find((b) => b.control === ArcadeControl.START);

  // Commercial ROM Preflight View
  if (game && !forceDiagnosticMode) {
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
                Cartridge Inserted · {system.fullName}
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
                    Emulation Core Adapter ({core.targetLibretroCore})
                  </div>
                  <div className="mt-1 text-xs text-slate-400 leading-relaxed">
                    Core not installed. Classic Arcade does not bundle third-party emulation binaries or copyrighted game assets. Integrate a legally distributable Libretro adapter ({core.license}) through the EmulatorCore boundary to enable native playback for {system.shortName} ROMs.
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
                  <Cpu className="w-4 h-4" />
                  Not Installed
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
                Open Cores & BIOS
              </button>
              <button
                type="button"
                onClick={() => setForceDiagnosticMode(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#090C12] bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                Test Diagnostic Core
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Playable Built-in Diagnostic Core Surface with 8-Slot Visual Pause Menu
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/88 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="core-surface-title"
    >
      <div className="w-full max-w-6xl bg-[#111621] border border-white/[0.1] rounded-2xl overflow-hidden shadow-2xl my-auto">
        {/* Top Emulator Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/[0.08] bg-[#0D1119]">
          <div className="min-w-0">
            <h2
              id="core-surface-title"
              className="text-base font-semibold text-white truncate"
            >
              {game
                ? `${game.title} — Diagnostic Core`
                : 'Vector Pulse — Diagnostic Core'}
            </h2>
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              60Hz CRT Surface · Score {hudSnapshot.score} · Level {hudSnapshot.level}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {hudSnapshot.phase === 'TITLE_MENU' ||
            hudSnapshot.phase === 'GAME_OVER' ? (
              <button
                type="button"
                onClick={startOrServe}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#090C12] bg-cyan-400 hover:bg-cyan-300 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {hudSnapshot.phase === 'GAME_OVER' ? 'Play Again' : 'Start Game'}
              </button>
            ) : (
              <button
                type="button"
                onClick={togglePause}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1B2434] border border-white/[0.1] hover:bg-[#243045] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {hudSnapshot.phase === 'PAUSED' ? (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Pause Menu
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={resetMachine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#171E2C] border border-white/[0.08] hover:bg-[#202A3C] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                displayPrefs.crtScanlines
                  ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
                  : 'bg-[#171E2C] text-slate-400 border-white/[0.08] hover:text-slate-200'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              CRT
            </button>

            <button
              type="button"
              onClick={() =>
                onChangeDisplayPrefs({
                  ...displayPrefs,
                  audioEnabled: !displayPrefs.audioEnabled,
                })
              }
              aria-label="Toggle sound"
              className="p-1.5 text-slate-300 bg-[#171E2C] border border-white/[0.08] hover:bg-[#202A3C] rounded-md transition-colors"
            >
              {displayPrefs.audioEnabled ? (
                <Volume2 className="w-4 h-4 text-cyan-300" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-500" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Pack back onto shelf"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-[#171E2C] border border-white/[0.08] hover:bg-[#202A3C] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Back to Shelf
            </button>
          </div>
        </div>

        {/* Video Surface + 8 Visual Save Slots */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 bg-[#05070B] p-4 sm:p-6 flex flex-col items-center justify-center">
            <div
              className={`relative w-full overflow-hidden rounded-xl border-[5px] border-[#1A2232] bg-black ${
                displayPrefs.aspectRatio === '16:9'
                  ? 'aspect-video'
                  : 'aspect-[4/3] max-w-[640px]'
              }`}
            >
              <canvas
                ref={canvasRef}
                width={CANVAS_W}
                height={CANVAS_H}
                onClick={startOrServe}
                className="w-full h-full block cursor-pointer"
              />
              {displayPrefs.crtScanlines && (
                <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-75" />
              )}

              {/* Calm Unified Pause Overlay */}
              {hudSnapshot.phase === 'PAUSED' && (
                <div className="absolute inset-0 bg-[#090C12]/88 backdrop-blur-xs p-6 flex flex-col items-center justify-center text-center space-y-5">
                  <div>
                    <div className="text-xs font-mono text-cyan-400">
                      Unified Pause Menu
                    </div>
                    <h3 className="mt-1 text-2xl font-semibold text-white">
                      Paused
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Save or restore any of the 8 visual slots on the right, or resume immediately.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={togglePause}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#090C12] bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Resume Game
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveSlot(1)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-200 bg-[#171E2C] border border-white/[0.1] hover:bg-[#212B3F] rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Save className="w-4 h-4 text-cyan-400" />
                      Quick Save Slot 1
                    </button>
                  </div>
                </div>
              )}

              {statusMessage && (
                <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md bg-[#090C12]/90 border border-cyan-400/35 text-xs font-mono text-cyan-200 whitespace-nowrap">
                  {statusMessage}
                </div>
              )}
            </div>

            {/* Touch / Pointer Controls */}
            <div className="mt-4 w-full max-w-[640px] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onPointerDown={() => {
                    touchDirRef.current = -1;
                  }}
                  onPointerUp={() => {
                    touchDirRef.current = 0;
                  }}
                  onPointerLeave={() => {
                    touchDirRef.current = 0;
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-200 bg-[#141A26] border border-white/[0.08] active:bg-cyan-400 active:text-[#090C12] rounded-lg select-none whitespace-nowrap"
                >
                  Move Left
                </button>
                <button
                  type="button"
                  onPointerDown={() => {
                    touchDirRef.current = 1;
                  }}
                  onPointerUp={() => {
                    touchDirRef.current = 0;
                  }}
                  onPointerLeave={() => {
                    touchDirRef.current = 0;
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-200 bg-[#141A26] border border-white/[0.08] active:bg-cyan-400 active:text-[#090C12] rounded-lg select-none whitespace-nowrap"
                >
                  Move Right
                </button>
              </div>
              <button
                type="button"
                onClick={startOrServe}
                className="px-4 py-2 text-xs font-medium text-cyan-200 bg-cyan-500/15 border border-cyan-400/30 hover:bg-cyan-500/25 rounded-lg whitespace-nowrap"
              >
                Action / Launch
              </button>
            </div>
          </div>

          {/* Right Panel: 8 Visual Save-State Slots (pocket-ui style) */}
          <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#111621] p-5 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  8 Visual Save Slots
                </h3>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {saveSlots.length}/8 Used
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Snapshots capture the current CRT frame and sync progress directly to the back of the game&apos;s box on your shelf.
              </p>

              <div className="grid grid-cols-2 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
                {SAVE_SLOT_INDICES.map((slotIdx) => {
                  const existing = saveSlots.find((s) => s.slotIndex === slotIdx);
                  return (
                    <div
                      key={slotIdx}
                      className="rounded-lg bg-[#0D1119] border border-white/[0.08] overflow-hidden flex flex-col justify-between"
                    >
                      <div className="relative aspect-[4/3] bg-[#070A10] border-b border-white/[0.06] flex items-center justify-center overflow-hidden">
                        {existing?.thumbnailDataUrl ? (
                          <img
                            src={existing.thumbnailDataUrl}
                            alt={`Save slot ${slotIdx} snapshot`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-[10px] font-mono text-slate-600">
                            EMPTY SLOT {slotIdx}
                          </span>
                        )}
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-slate-200 tabular-nums">
                          #{slotIdx}
                        </span>
                      </div>

                      <div className="p-2 space-y-2">
                        <div className="text-[10px] font-mono text-slate-400 truncate tabular-nums">
                          {existing ? existing.previewMeta : 'Ready to save'}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSaveSlot(slotIdx)}
                            className="inline-flex items-center justify-center gap-1 py-1 text-[11px] font-medium text-slate-200 bg-[#171E2C] hover:bg-[#222C40] rounded transition-colors whitespace-nowrap"
                          >
                            <Save className="w-3 h-3 text-cyan-400" />
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={!existing}
                            onClick={() => existing && handleLoadSlot(existing)}
                            className="inline-flex items-center justify-center gap-1 py-1 text-[11px] font-medium text-slate-200 bg-[#171E2C] hover:bg-[#222C40] disabled:opacity-35 disabled:cursor-not-allowed rounded transition-colors whitespace-nowrap"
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

            <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
              <span>
                Move: {formatKeyboardCode(leftBinding?.keyboardCode ?? 'ArrowLeft')}/
                {formatKeyboardCode(rightBinding?.keyboardCode ?? 'ArrowRight')}
              </span>
              <span>
                Pause: {formatKeyboardCode(startBinding?.keyboardCode ?? 'Enter')} · Start
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
