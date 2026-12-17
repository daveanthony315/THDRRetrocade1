import { Nostalgist } from 'nostalgist';
import { ArcadeControl, ControlBinding } from '../input/controllerInput';
import { isNativePlatform, resolveApiUrl } from '../platform/androidBridge';
import { UNIQUE_WASM_CORE_SLUGS } from './emulatorCore';

const CORE_CACHE_NAME = 'classic-arcade-libretro-wasm-v1';
const BUNDLED_CORES_MANIFEST_URL = '/cores/manifest.json';

let bundledCoreSlugsPromise: Promise<Set<string>> | null = null;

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

export function getBundledCoreUrls(coreSlug: string): {
  jsUrl: string;
  wasmUrl: string;
} {
  const safe = encodeURIComponent(coreSlug);
  return {
    jsUrl: `/cores/${safe}_libretro.js`,
    wasmUrl: `/cores/${safe}_libretro.wasm`,
  };
}

async function parseManifestResponse(res: Response): Promise<Set<string> | null> {
  if (!res.ok) return null;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) return null;
  const data = (await res.json()) as { bundledSlugs?: unknown };
  if (!Array.isArray(data.bundledSlugs)) return null;
  return new Set<string>(
    data.bundledSlugs.filter((s): s is string => typeof s === 'string'),
  );
}

export async function getBundledCoreSlugs(): Promise<Set<string>> {
  if (!bundledCoreSlugsPromise) {
    bundledCoreSlugsPromise = (async () => {
      try {
        const res = await fetch(BUNDLED_CORES_MANIFEST_URL, {
          cache: 'no-cache',
        });
        const clone = !isNativePlatform() ? res.clone() : null;
        const slugs = await parseManifestResponse(res);
        if (slugs) {
          if (clone && typeof caches !== 'undefined') {
            try {
              const cache = await caches.open(CORE_CACHE_NAME);
              await cache.put(BUNDLED_CORES_MANIFEST_URL, clone);
            } catch {
              // Ignore Cache Storage write errors
            }
          }
          return slugs;
        }
      } catch {
        // Offline or network error: try cached manifest for browser PWA below
      }

      if (!isNativePlatform() && typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(CORE_CACHE_NAME);
          const cached = await cache.match(BUNDLED_CORES_MANIFEST_URL);
          if (cached) {
            const slugs = await parseManifestResponse(cached);
            if (slugs) return slugs;
          }
        } catch {
          // Ignore Cache Storage read errors
        }
      }

      return new Set<string>();
    })();
  }
  return bundledCoreSlugsPromise;
}

async function validateCoreResponseToBlob(
  res: Response,
  url: string,
  mimeType: 'application/javascript' | 'application/wasm',
): Promise<Blob> {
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

async function fetchBundledCoreBlob(
  url: string,
  mimeType: 'application/javascript' | 'application/wasm',
): Promise<Blob> {
  const res = await fetch(url);
  return validateCoreResponseToBlob(res, url, mimeType);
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
async function fetchCachedCoreBlob(
  url: string,
  mimeType: 'application/javascript' | 'application/wasm',
): Promise<Blob> {
  let cache: Cache | null = null;
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(CORE_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        try {
          return await validateCoreResponseToBlob(cached, url, mimeType);
        } catch {
          // Ignore corrupt cached entry and re-fetch from network
        }
      }
    } catch {
      cache = null;
    }
  }

  const network = await fetch(url);
  const clone = cache ? network.clone() : null;
  const blob = await validateCoreResponseToBlob(network, url, mimeType);
  if (cache && clone) {
    try {
      await cache.put(url, clone);
    } catch {
      // Ignore storage quota errors after validating the downloaded core
    }
  }
  return blob;
}

export async function isCoreCachedOffline(coreSlug: string): Promise<boolean> {
  try {
    const bundled = await getBundledCoreSlugs();
    // On Capacitor native builds, /cores/* is packaged inside the on-device APK assets.
    // On browser PWAs, /cores/* is excluded from Workbox precache and must be in Cache Storage.
    if (bundled.has(coreSlug) && isNativePlatform()) return true;
  } catch {
    // Ignore bundled manifest errors and fall back to Cache Storage check
  }

  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(CORE_CACHE_NAME);

    const bundledUrls = getBundledCoreUrls(coreSlug);
    const [bundledJsHit, bundledWasmHit] = await Promise.all([
      cache.match(bundledUrls.jsUrl),
      cache.match(bundledUrls.wasmUrl),
    ]);
    if (bundledJsHit?.ok && bundledWasmHit?.ok) {
      return true;
    }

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
  const bundled = await getBundledCoreSlugs();
  if (bundled.has(coreSlug)) {
    if (isNativePlatform()) return;

    const bundledUrls = getBundledCoreUrls(coreSlug);
    try {
      await Promise.all([
        fetchCachedCoreBlob(bundledUrls.jsUrl, 'application/javascript'),
        fetchCachedCoreBlob(bundledUrls.wasmUrl, 'application/wasm'),
      ]);
      return;
    } catch {
      // Fall through to backend API /api/cores/* cache path
    }
  }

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
  let jsBlob: Blob;
  let wasmBlob: Blob;

  const bundledSlugs = await getBundledCoreSlugs();
  if (bundledSlugs.has(options.coreSlug)) {
    const bundledUrls = getBundledCoreUrls(options.coreSlug);
    const loadBundled = isNativePlatform()
      ? fetchBundledCoreBlob
      : fetchCachedCoreBlob;
    try {
      [jsBlob, wasmBlob] = await Promise.all([
        loadBundled(bundledUrls.jsUrl, 'application/javascript'),
        loadBundled(bundledUrls.wasmUrl, 'application/wasm'),
      ]);
    } catch {
      const { jsUrl, wasmUrl } = getLocalCoreUrls(options.coreSlug);
      [jsBlob, wasmBlob] = await Promise.all([
        fetchCachedCoreBlob(jsUrl, 'application/javascript'),
        fetchCachedCoreBlob(wasmUrl, 'application/wasm'),
      ]);
    }
  } else {
    const { jsUrl, wasmUrl } = getLocalCoreUrls(options.coreSlug);

    // Pull core .js and .wasm from local Cache Storage (or local Express server + store offline)
    [jsBlob, wasmBlob] = await Promise.all([
      fetchCachedCoreBlob(jsUrl, 'application/javascript'),
      fetchCachedCoreBlob(wasmUrl, 'application/wasm'),
    ]);
  }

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
