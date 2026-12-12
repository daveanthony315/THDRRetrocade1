import { unzipSync } from 'fflate';
import { Controller, NES } from 'jsnes';
import { ArcadeControl } from '../input/controllerInput';

export const NES_WIDTH = 256;
export const NES_HEIGHT = 240;

export interface ExtractedNesRom {
  romBinaryString: string;
  innerFileName: string;
  prgBanks: number;
  chrBanks: number;
  mapperId: number;
  sizeBytes: number;
}

function bytesToBinaryString(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    chunks.push(String.fromCharCode(...slice));
  }
  return chunks.join('');
}

function isZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function isInesSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 16 &&
    bytes[0] === 0x4e &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x53 &&
    bytes[3] === 0x1a
  );
}

/**
 * Extracts a runnable iNES ROM from either a raw `.nes` file or a `.zip` archive
 * (such as EmuDeck/PDRoms public-domain homebrew archives).
 */
export function extractNesRom(
  rawBuffer: ArrayBuffer,
  fileName: string,
): ExtractedNesRom {
  const rawBytes = new Uint8Array(rawBuffer);
  let targetBytes: Uint8Array | null = null;
  let innerFileName = fileName;

  if (isInesSignature(rawBytes)) {
    targetBytes = rawBytes;
  } else if (isZipSignature(rawBytes)) {
    const unzipped = unzipSync(rawBytes);
    const entries = Object.entries(unzipped);
    const nesMatch =
      entries.find(([name]) => name.toLowerCase().endsWith('.nes')) ??
      entries.find(([, data]) => isInesSignature(data));

    if (!nesMatch) {
      throw new Error(
        `No valid .nes ROM file was found inside "${fileName}".`,
      );
    }
    innerFileName = nesMatch[0];
    targetBytes = nesMatch[1];
  }

  if (!targetBytes || !isInesSignature(targetBytes)) {
    throw new Error(
      `"${fileName}" does not contain a valid iNES header (NES\\x1A).`,
    );
  }

  const prgBanks = targetBytes[4];
  const chrBanks = targetBytes[5];
  const mapperId = ((targetBytes[6] & 0xf0) >> 4) | (targetBytes[7] & 0xf0);

  return {
    romBinaryString: bytesToBinaryString(targetBytes),
    innerFileName,
    prgBanks,
    chrBanks,
    mapperId,
    sizeBytes: targetBytes.byteLength,
  };
}

type NesButtonKey = Parameters<NES['buttonDown']>[1];
type NesEmulatorData = ReturnType<NES['toJSON']>;

export const ARCADE_TO_NES_BUTTON: Partial<Record<ArcadeControl, NesButtonKey>> = {
  [ArcadeControl.DPAD_UP]: Controller.BUTTON_UP,
  [ArcadeControl.DPAD_DOWN]: Controller.BUTTON_DOWN,
  [ArcadeControl.DPAD_LEFT]: Controller.BUTTON_LEFT,
  [ArcadeControl.DPAD_RIGHT]: Controller.BUTTON_RIGHT,
  [ArcadeControl.BUTTON_A]: Controller.BUTTON_A,
  [ArcadeControl.BUTTON_B]: Controller.BUTTON_B,
  [ArcadeControl.BUTTON_X]: Controller.BUTTON_A,
  [ArcadeControl.BUTTON_Y]: Controller.BUTTON_B,
  [ArcadeControl.SELECT]: Controller.BUTTON_SELECT,
  [ArcadeControl.START]: Controller.BUTTON_START,
};

export interface NesSessionCallbacks {
  onFrameRendered?: () => void;
  getAudioSettings: () => { enabled: boolean; volume: number };
}

/**
 * Self-contained 60Hz JSNES emulator session with Canvas 2D framebuffer,
 * Web Audio ring-buffered PCM output, controller state diffing, and JSON save states.
 */
export class NesCoreSession {
  private nes: NES;
  private imageData: ImageData;
  private buf32: Uint32Array;
  private pressedNesButtons = new Set<NesButtonKey>();

  // Lightweight Web Audio ring buffer
  private audioCtx: AudioContext | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private readonly audioCapacity = 16384;
  private audioLeft = new Float32Array(16384);
  private audioRight = new Float32Array(16384);
  private audioWriteIdx = 0;
  private audioReadIdx = 0;
  private audioCount = 0;

  private readonly callbacks: NesSessionCallbacks;
  public readonly romMeta: ExtractedNesRom;

  constructor(
    rom: ExtractedNesRom,
    ctx: CanvasRenderingContext2D,
    callbacks: NesSessionCallbacks,
  ) {
    this.romMeta = rom;
    this.callbacks = callbacks;
    this.imageData = ctx.createImageData(NES_WIDTH, NES_HEIGHT);
    this.buf32 = new Uint32Array(this.imageData.data.buffer);

    this.nes = new NES({
      sampleRate: 44100,
      onFrame: (framebuffer24: Uint32Array) => {
        for (let i = 0; i < NES_WIDTH * NES_HEIGHT; i++) {
          this.buf32[i] = 0xff000000 | framebuffer24[i];
        }
        ctx.putImageData(this.imageData, 0, 0);
        this.callbacks.onFrameRendered?.();
      },
      onAudioSample: (left: number, right: number) => {
        if (this.audioCount >= this.audioCapacity) {
          this.audioReadIdx = (this.audioReadIdx + 1) % this.audioCapacity;
          this.audioCount--;
        }
        this.audioLeft[this.audioWriteIdx] = left;
        this.audioRight[this.audioWriteIdx] = right;
        this.audioWriteIdx = (this.audioWriteIdx + 1) % this.audioCapacity;
        this.audioCount++;
      },
    });

    this.nes.loadROM(rom.romBinaryString);
  }

  public unlockAudio(): void {
    try {
      if (!this.audioCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        this.audioCtx = new AudioCtx({ sampleRate: 44100 });
        this.scriptNode = this.audioCtx.createScriptProcessor(1024, 0, 2);
        this.scriptNode.onaudioprocess = (ev) => {
          const outL = ev.outputBuffer.getChannelData(0);
          const outR = ev.outputBuffer.getChannelData(1);
          const { enabled, volume } = this.callbacks.getAudioSettings();
          const gain = enabled ? Math.max(0, Math.min(1, volume)) * 0.45 : 0;

          for (let i = 0; i < outL.length; i++) {
            if (this.audioCount > 0) {
              outL[i] = this.audioLeft[this.audioReadIdx] * gain;
              outR[i] = this.audioRight[this.audioReadIdx] * gain;
              this.audioReadIdx = (this.audioReadIdx + 1) % this.audioCapacity;
              this.audioCount--;
            } else {
              outL[i] = 0;
              outR[i] = 0;
            }
          }
        };
        this.scriptNode.connect(this.audioCtx.destination);
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
    } catch {
      // Audio playback remains muted until user gesture is granted
    }
  }

  public syncControls(activeArcadeControls: Set<ArcadeControl>): void {
    const desired = new Set<NesButtonKey>();
    for (const ctrl of activeArcadeControls) {
      const btn = ARCADE_TO_NES_BUTTON[ctrl];
      if (btn !== undefined) desired.add(btn);
    }

    for (const prevBtn of this.pressedNesButtons) {
      if (!desired.has(prevBtn)) {
        this.nes.buttonUp(1, prevBtn);
      }
    }
    for (const nextBtn of desired) {
      if (!this.pressedNesButtons.has(nextBtn)) {
        this.nes.buttonDown(1, nextBtn);
      }
    }
    this.pressedNesButtons = desired;
  }

  public stepFrame(): void {
    this.nes.frame();
  }

  public reset(): void {
    this.nes.reset();
  }

  public serializeState(): string {
    return JSON.stringify(this.nes.toJSON());
  }

  public loadState(jsonPayload: string): void {
    const parsed = JSON.parse(jsonPayload) as NesEmulatorData;
    this.nes.fromJSON(parsed);
  }

  public dispose(): void {
    try {
      if (this.scriptNode) {
        this.scriptNode.disconnect();
        this.scriptNode.onaudioprocess = null;
        this.scriptNode = null;
      }
      if (this.audioCtx) {
        void this.audioCtx.close();
        this.audioCtx = null;
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}
