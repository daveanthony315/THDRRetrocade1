import { Nostalgist } from 'nostalgist';
import { ArcadeControl, ControlBinding } from '../input/controllerInput';
import { resolveApiUrl } from '../platform/androidBridge';
import { UNIQUE_WASM_CORE_SLUGS } from './emulatorCore';

const CORE_CACHE_NAME = 'classic-arcade-libretro-wasm-v1';

export interface LibretroSessionHandle {
  coreSlug: string;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  saveState: () => Promise<{ stateBase64: string; thumbnailDataUrl: string | null }>;
  loadState: (stateBase64: string) => Promise<void>;
  pressDown: (control: ArcadeControl) => void;
  pressUp: (control: ArcadeControl) => void;
  exit: () => Promise<void>;
}

export function getLocalCoreUrls(coreSlug: string): {
  jsUrl: string;
  wasmUrl: string;
} {
  return {
    jsUrl: resolveApiUrl(`/api/cores/${encodeURIComponent(coreSlug)}_libretro.js`),
    wasmUrl: resolveApiUrl(`/api/cores/${encodeURIComponent(coreSlug)}_libretro.wasm`),
  };
}

/**
 * Fetches a Libretro core asset (.js or .wasm) through browser Cache Storage first
 * so previously cached cores boot 100% offline in airplane mode without network access.
 */
async function fetchCachedCoreBlob(url: string, mimeType: string): Promise<Blob> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CORE_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        const buf = await cached.arrayBuffer();
        return new Blob([buf], { type: mimeType });
      }
      const network = await fetch(url);
      if (!network.ok) {
        throw new Error(`Core download failed (${network.status}) for ${url}`);
      }
      const clone = network.clone();
      await cache.put(url, clone);
      const buf = await network.arrayBuffer();
      return new Blob([buf], { type: mimeType });
    } catch (err) {
      // Fall back to direct network fetch if Cache API is restricted
      const res = await fetch(url).catch(() => null);
      if (!res || !res.ok) {
        throw err instanceof Error
          ? err
          : new Error('Unable to load offline WebAssembly core.');
      }
      const buf = await res.arrayBuffer();
      return new Blob([buf], { type: mimeType });
    }
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Core asset request failed (${res.status}).`);
  }
  const buf = await res.arrayBuffer();
  return new Blob([buf], { type: mimeType });
}

export async function isCoreCachedOffline(coreSlug: string): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(CORE_CACHE_NAME);
    const { jsUrl, wasmUrl } = getLocalCoreUrls(coreSlug);
    const [jsHit, wasmHit] = await Promise.all([
      cache.match(jsUrl),
      cache.match(wasmUrl),
    ]);
    return Boolean(jsHit?.ok && wasmHit?.ok);
  } catch {
    return false;
  }
}

export async function listCachedOfflineCores(): Promise<Set<string>> {
  const cached = new Set<string>();
  await Promise.all(
    UNIQUE_WASM_CORE_SLUGS.map(async (slug) => {
      if (await isCoreCachedOffline(slug)) {
        cached.add(slug);
      }
    }),
  );
  return cached;
}

export async function precacheCoreOffline(coreSlug: string): Promise<void> {
  const { jsUrl, wasmUrl } = getLocalCoreUrls(coreSlug);
  await Promise.all([
    fetchCachedCoreBlob(jsUrl, 'application/javascript'),
    fetchCachedCoreBlob(wasmUrl, 'application/wasm'),
  ]);
}

export async function precacheAllCoresOffline(
  onProgress?: (done: number, total: number, coreSlug: string) => void,
): Promise<{ cached: number; failed: string[] }> {
  const failed: string[] = [];
  let cached = 0;
  for (let i = 0; i < UNIQUE_WASM_CORE_SLUGS.length; i++) {
    const slug = UNIQUE_WASM_CORE_SLUGS[i];
    onProgress?.(i, UNIQUE_WASM_CORE_SLUGS.length, slug);
    try {
      await precacheCoreOffline(slug);
      cached++;
    } catch {
      failed.push(slug);
    }
  }
  onProgress?.(UNIQUE_WASM_CORE_SLUGS.length, UNIQUE_WASM_CORE_SLUGS.length, 'done');
  return { cached, failed };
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
    menu_enable_widgets: false,
    notification_show_autoconfig: false,
    notification_show_remap_load: false,
    notification_show_config_override_load: false,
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

export async function launchLibretroWasmSession(options: {
  coreSlug: string;
  romFileName: string;
  romBytes: ArrayBuffer;
  canvas: HTMLCanvasElement;
  bindings: ControlBinding[];
  audioEnabled: boolean;
  audioVolume: number;
  biosFiles?: Array<{ fileName: string; bytes: ArrayBuffer }>;
}): Promise<LibretroSessionHandle> {
  const { jsUrl, wasmUrl } = getLocalCoreUrls(options.coreSlug);

  // Pull core .js and .wasm from local Cache Storage (or local Express server + store offline)
  const [jsBlob, wasmBlob] = await Promise.all([
    fetchCachedCoreBlob(jsUrl, 'application/javascript'),
    fetchCachedCoreBlob(wasmUrl, 'application/wasm'),
  ]);

  const romFile = new File([options.romBytes], options.romFileName, {
    type: 'application/octet-stream',
  });

  const biosList =
    options.biosFiles && options.biosFiles.length > 0
      ? options.biosFiles.map(
          (b) =>
            new File([b.bytes], b.fileName, {
              type: 'application/octet-stream',
            }),
        )
      : undefined;

  const nostalgist = await Nostalgist.launch({
    element: options.canvas,
    core: {
      name: options.coreSlug,
      js: jsBlob,
      wasm: wasmBlob,
    },
    rom: romFile,
    bios: biosList,
    size: { width: 640, height: 480 },
    retroarchConfig: buildRetroArchInputConfig(
      options.bindings,
      options.audioVolume,
      options.audioEnabled,
    ),
  });

  return {
    coreSlug: options.coreSlug,
    pause: () => nostalgist.pause(),
    resume: () => nostalgist.resume(),
    restart: () => nostalgist.restart(),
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
