import { unzipSync } from 'fflate';
import { Nostalgist } from 'nostalgist';
import { ArcadeControl, ControlBinding } from '../input/controllerInput';
import { resolveApiUrl } from '../platform/androidBridge';

const ARCADE_CORE_SLUGS = new Set<string>([
  'mame2003_plus',
  'fbneo',
  'fbalpha2012_cps1',
  'fbalpha2012_cps2',
]);

const ARCADE_BIOS_SYSTEM_CORE_SLUGS = new Set<string>([
  'fbneo',
  'mame2003_plus',
]);

const PREFERRED_ROM_EXTENSIONS_BY_CORE: Record<string, string[]> = {
  fceumm: ['.nes', '.unf', '.fds'],
  snes9x: ['.sfc', '.smc', '.fig', '.swc'],
  gambatte: ['.gbc', '.gb', '.sgb'],
  mgba: ['.gba', '.gbc', '.gb'],
  genesis_plus_gx: ['.md', '.gen', '.smd', '.bin', '.gg', '.sms', '.sg'],
  handy: ['.lnx', '.lyx', '.o'],
  mednafen_ngp: ['.ngc', '.ngp', '.npc'],
  mednafen_pce_fast: ['.pce', '.sgx'],
  pcsx_rearmed: ['.pbp', '.chd', '.cue', '.iso', '.bin'],
};

const IGNORED_ARCHIVE_EXTENSIONS = new Set<string>([
  '.txt',
  '.nfo',
  '.diz',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.pdf',
  '.html',
  '.htm',
  '.url',
  '.xml',
  '.json',
  '.srm',
  '.sav',
]);

export interface LibretroSessionHandle {
  coreSlug: string;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  unlockAudio: () => void;
  saveState: () => Promise<{ stateBase64: string; thumbnailDataUrl: string | null }>;
  loadState: (stateBase64: string) => Promise<void>;
  pressDown: (control: ArcadeControl) => void;
  pressUp: (control: ArcadeControl) => void;
  exit: () => Promise<void>;
}

export function getOnlineCoreUrls(coreSlug: string): {
  jsUrl: string;
  wasmUrl: string;
} {
  return {
    jsUrl: resolveApiUrl(`/api/cores/${encodeURIComponent(coreSlug)}_libretro.js`),
    wasmUrl: resolveApiUrl(`/api/cores/${encodeURIComponent(coreSlug)}_libretro.wasm`),
  };
}

async function fetchOnlineCoreBlob(
  url: string,
  mimeType: 'application/javascript' | 'application/wasm',
  signal?: AbortSignal,
): Promise<Blob> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Core asset request failed (${res.status}) for ${url}`);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error(`Core asset resolved to HTML fallback for ${url}`);
  }
  const buf = await res.arrayBuffer();
  if (mimeType === 'application/wasm') {
    const header = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    if (
      header.length < 4 ||
      header[0] !== 0x00 ||
      header[1] !== 0x61 ||
      header[2] !== 0x73 ||
      header[3] !== 0x6d
    ) {
      throw new Error(`WASM binary header invalid for ${url}`);
    }
  }
  return new Blob([buf], { type: mimeType });
}

function browserKeyCodeToRetroArchKey(code: string): string | null {
  const map: Record<string, string> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    Enter: 'enter',
    Space: 'space',
    ShiftLeft: 'rshift',
    ShiftRight: 'rshift',
    Backspace: 'backspace',
    Tab: 'tab',
  };
  if (map[code]) return map[code];
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3).toLowerCase();
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return `num${code.slice(5)}`;
  }
  return null;
}

function buildRetroArchInputConfig(
  bindings: ControlBinding[],
  audioVolume: number,
  audioEnabled: boolean,
): Record<string, string | number | boolean> {
  const cfg: Record<string, string | number | boolean> = {
    audio_mute_enable: !audioEnabled,
    audio_volume: audioVolume <= 0.01 ? -40 : Math.round((audioVolume - 1) * 18),
    video_smooth: false,
    suspend_screensaver_enable: false,
    menu_enable_widgets: false,
    notification_show_autoconfig: false,
    notification_show_remap_load: false,
    notification_show_config_override_load: false,
    input_autodetect_enable: true,
    input_player1_analog_dpad_mode: 1,
  };

  const controlToRa: Partial<Record<ArcadeControl, string>> = {
    [ArcadeControl.DPAD_UP]: 'input_player1_up',
    [ArcadeControl.DPAD_DOWN]: 'input_player1_down',
    [ArcadeControl.DPAD_LEFT]: 'input_player1_left',
    [ArcadeControl.DPAD_RIGHT]: 'input_player1_right',
    [ArcadeControl.BUTTON_A]: 'input_player1_a',
    [ArcadeControl.BUTTON_B]: 'input_player1_b',
    [ArcadeControl.BUTTON_X]: 'input_player1_x',
    [ArcadeControl.BUTTON_Y]: 'input_player1_y',
    [ArcadeControl.L1]: 'input_player1_l',
    [ArcadeControl.R1]: 'input_player1_r',
    [ArcadeControl.L2]: 'input_player1_l2',
    [ArcadeControl.R2]: 'input_player1_r2',
    [ArcadeControl.START]: 'input_player1_start',
    [ArcadeControl.SELECT]: 'input_player1_select',
  };

  for (const b of bindings) {
    const raKey = controlToRa[b.control];
    const mapped = browserKeyCodeToRetroArchKey(b.keyboardCode);
    if (raKey && mapped) {
      cfg[raKey] = mapped;
    }
    if (raKey && Number.isInteger(b.gamepadButtonIndex) && b.gamepadButtonIndex >= 0) {
      cfg[`${raKey}_btn`] = String(b.gamepadButtonIndex);
    }
  }
  return cfg;
}

function controlToNostalgistButton(control: ArcadeControl): string | null {
  switch (control) {
    case ArcadeControl.DPAD_UP:
      return 'up';
    case ArcadeControl.DPAD_DOWN:
      return 'down';
    case ArcadeControl.DPAD_LEFT:
      return 'left';
    case ArcadeControl.DPAD_RIGHT:
      return 'right';
    case ArcadeControl.BUTTON_A:
      return 'a';
    case ArcadeControl.BUTTON_B:
      return 'b';
    case ArcadeControl.BUTTON_X:
      return 'x';
    case ArcadeControl.BUTTON_Y:
      return 'y';
    case ArcadeControl.L1:
      return 'l';
    case ArcadeControl.R1:
      return 'r';
    case ArcadeControl.L2:
      return 'l2';
    case ArcadeControl.R2:
      return 'r2';
    case ArcadeControl.START:
      return 'start';
    case ArcadeControl.SELECT:
      return 'select';
    default:
      return null;
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes.buffer], { type: 'application/octet-stream' });
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Thumbnail encode failed'));
    reader.readAsDataURL(blob);
  });
}

function sanitizeVirtualFileName(rawName: string, fallbackExt = '.bin'): string {
  const base = rawName.split(/[/\\]/).pop() || '';
  const cleaned = base.replace(/["%*/:<>?\\|]/g, '_').trim();
  if (cleaned && /\.[a-z0-9]+$/i.test(cleaned)) {
    return cleaned;
  }
  const stem = cleaned || 'game';
  return `${stem}${fallbackExt}`;
}

function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

/**
 * Prepares a ROM payload for Nostalgist v0.23.0 using `{ fileName, fileContent }` so
 * ResolvableFile preserves the exact filename & extension instead of renaming to `data1.zip`/`data1.bin`.
 * Arcade cores keep `.zip` romsets intact; console/handheld cores unpack zipped ROMs and strip `__MACOSX` junk.
 */
export function prepareRomForCore(
  coreSlug: string,
  romFileName: string,
  romBytes: ArrayBuffer,
): { fileName: string; fileContent: Blob } {
  const rawBytes = new Uint8Array(romBytes);
  const keepZipIntact = ARCADE_CORE_SLUGS.has(coreSlug);

  if (!keepZipIntact && isZipBytes(rawBytes)) {
    try {
      const entries = unzipSync(rawBytes);
      const preferredExts = PREFERRED_ROM_EXTENSIONS_BY_CORE[coreSlug] ?? [];
      const candidates: Array<{ name: string; data: Uint8Array; ext: string }> = [];

      for (const [entryPath, data] of Object.entries(entries)) {
        if (!data || data.byteLength === 0) continue;
        if (entryPath.endsWith('/')) continue;
        const normalized = entryPath.replace(/\\/g, '/');
        if (
          normalized.startsWith('__MACOSX/') ||
          normalized.includes('/__MACOSX/')
        ) {
          continue;
        }
        const base = normalized.split('/').pop() || '';
        if (!base || base.startsWith('._')) continue;

        const extMatch = base.match(/\.[^.]+$/);
        const ext = extMatch ? extMatch[0].toLowerCase() : '';
        if (ext && IGNORED_ARCHIVE_EXTENSIONS.has(ext)) continue;

        candidates.push({ name: base, data, ext });
      }

      if (candidates.length > 0) {
        let chosen =
          candidates.find((c) => preferredExts.includes(c.ext)) ?? null;
        if (!chosen) {
          chosen = candidates.reduce((best, curr) =>
            curr.data.byteLength > best.data.byteLength ? curr : best,
          );
        }
        const cleanName = sanitizeVirtualFileName(
          chosen.name,
          preferredExts[0] ?? '.bin',
        );
        const copy = new Uint8Array(chosen.data.byteLength);
        copy.set(chosen.data);
        return {
          fileName: cleanName,
          fileContent: new Blob([copy.buffer], {
            type: 'application/octet-stream',
          }),
        };
      }
    } catch {
      // Fall through and hand the original bytes to RetroArch if ZIP parse fails
    }
  }

  const fallbackExt = keepZipIntact || isZipBytes(rawBytes) ? '.zip' : '.bin';
  return {
    fileName: sanitizeVirtualFileName(romFileName, fallbackExt),
    fileContent: new Blob([romBytes], { type: 'application/octet-stream' }),
  };
}

let wakeLockGuardInstalled = false;

/**
 * Prevents RetroArch Emscripten's `PlatformEmscriptenDoSetWakeLock` from emitting an
 * unhandled `NotAllowedError` when running inside an iframe whose Permissions-Policy
 * disallows `screen-wake-lock`. On top-level tabs / Android WebView where Wake Lock
 * is permitted, the native request runs untouched.
 */
function installSafeWakeLockGuard(): void {
  if (wakeLockGuardInstalled || typeof navigator === 'undefined') return;
  wakeLockGuardInstalled = true;

  try {
    const wakeLock = (
      navigator as Navigator & {
        wakeLock?: { request?: (type?: 'screen') => Promise<unknown> };
      }
    ).wakeLock;
    if (!wakeLock || typeof wakeLock.request !== 'function') return;

    const proto = Object.getPrototypeOf(wakeLock) as {
      request?: (type?: 'screen') => Promise<unknown>;
    } | null;
    const target =
      proto && typeof proto.request === 'function' ? proto : wakeLock;
    const originalRequest = target.request;
    if (!originalRequest) return;

    const makeNoopSentinel = () => ({
      released: true,
      type: 'screen' as const,
      onrelease: null,
      release: () => Promise.resolve(),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    });

    const guardedRequest = function (
      this: unknown,
      type: 'screen' = 'screen',
    ): Promise<unknown> {
      try {
        const result = originalRequest.call(this, type);
        return Promise.resolve(result).catch(() => makeNoopSentinel());
      } catch {
        return Promise.resolve(makeNoopSentinel());
      }
    };

    try {
      Object.defineProperty(target, 'request', {
        value: guardedRequest,
        configurable: true,
        writable: true,
      });
    } catch {
      target.request = guardedRequest;
    }
  } catch {
    // Ignore read-only WakeLock environments
  }
}

export async function launchLibretroWasmSession(options: {
  coreSlug: string;
  romFileName: string;
  romBytes: ArrayBuffer;
  canvas: HTMLCanvasElement;
  bindings: ControlBinding[];
  audioEnabled: boolean;
  audioVolume: number;
  biosFiles?: Array<{ fileName: string; bytes: ArrayBuffer }>;
  signal?: AbortSignal;
}): Promise<LibretroSessionHandle> {
  const { jsUrl, wasmUrl } = getOnlineCoreUrls(options.coreSlug);

  // Stream Libretro WASM core binaries on demand over HTTPS/API
  const [jsBlob, wasmBlob] = await Promise.all([
    fetchOnlineCoreBlob(jsUrl, 'application/javascript', options.signal),
    fetchOnlineCoreBlob(wasmUrl, 'application/wasm', options.signal),
  ]);

  if (options.signal?.aborted) {
    throw new DOMException('Launch aborted', 'AbortError');
  }

  const preparedRom = prepareRomForCore(
    options.coreSlug,
    options.romFileName,
    options.romBytes,
  );

  const biosEntries: Array<{ fileName: string; fileContent: Blob }> = [];
  const seenBiosNames = new Set<string>();
  const isArcadeBiosCore = ARCADE_BIOS_SYSTEM_CORE_SLUGS.has(options.coreSlug);

  if (options.biosFiles && options.biosFiles.length > 0) {
    for (const b of options.biosFiles) {
      const sanitized = sanitizeVirtualFileName(b.fileName, '.bin');
      const lower = sanitized.toLowerCase();
      const virtualName =
        lower === 'neogeo.zip' || lower === 'pgm.zip' ? lower : sanitized;
      if (seenBiosNames.has(virtualName.toLowerCase())) continue;
      seenBiosNames.add(virtualName.toLowerCase());
      biosEntries.push({
        fileName: virtualName,
        fileContent: new Blob([b.bytes], {
          type: 'application/octet-stream',
        }),
      });
    }
  }

  if (options.signal?.aborted) {
    throw new DOMException('Launch aborted', 'AbortError');
  }

  const companionArcadeBios = isArcadeBiosCore
    ? biosEntries.filter((entry) => {
        const lower = entry.fileName.toLowerCase();
        return (
          lower.endsWith('.zip') && lower !== preparedRom.fileName.toLowerCase()
        );
      })
    : [];

  installSafeWakeLockGuard();

  const nostalgist = await Nostalgist.launch({
    element: options.canvas,
    core: {
      name: options.coreSlug,
      js: jsBlob,
      wasm: wasmBlob,
    },
    rom:
      companionArcadeBios.length > 0
        ? [preparedRom, ...companionArcadeBios]
        : preparedRom,
    bios: biosEntries.length > 0 ? biosEntries : undefined,
    signal: options.signal,
    size: { width: 640, height: 480 },
    style: {
      width: '100%',
      height: '100%',
      display: 'block',
    },
    retroarchConfig: buildRetroArchInputConfig(
      options.bindings,
      options.audioVolume,
      options.audioEnabled,
    ),
  });

  const unlockAudio = () => {
    try {
      const al = nostalgist.getEmscriptenAL() as
        | { currentCtx?: { audioCtx?: AudioContext } }
        | null
        | undefined;
      const ctx = al?.currentCtx?.audioCtx;
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume();
      }
    } catch {
      // Ignore if core uses SDL/OpenAL without currentCtx
    }
  };

  unlockAudio();
  try {
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== options.canvas
    ) {
      document.activeElement.blur();
    }
    options.canvas.tabIndex = 0;
    options.canvas.focus();
  } catch {
    // Ignore focus restrictions
  }

  return {
    coreSlug: options.coreSlug,
    pause: () => nostalgist.pause(),
    resume: () => {
      unlockAudio();
      nostalgist.resume();
    },
    restart: () => {
      unlockAudio();
      nostalgist.restart();
    },
    unlockAudio,
    saveState: async () => {
      const result = await nostalgist.saveState();
      const stateBase64 = await blobToBase64(result.state);
      let thumbnailDataUrl: string | null = null;
      if (result.thumbnail) {
        try {
          thumbnailDataUrl = await blobToDataUrl(result.thumbnail);
        } catch {
          thumbnailDataUrl = null;
        }
      }
      return { stateBase64, thumbnailDataUrl };
    },
    loadState: async (stateBase64: string) => {
      const blob = base64ToBlob(stateBase64);
      await nostalgist.loadState(blob);
    },
    pressDown: (control: ArcadeControl) => {
      unlockAudio();
      const btn = controlToNostalgistButton(control);
      if (btn) nostalgist.pressDown(btn);
    },
    pressUp: (control: ArcadeControl) => {
      const btn = controlToNostalgistButton(control);
      if (btn) nostalgist.pressUp(btn);
    },
    exit: async () => {
      try {
        await nostalgist.exit({ removeCanvas: false });
      } catch {
        // Ignore teardown noise if already exited
      }
    },
  };
}
