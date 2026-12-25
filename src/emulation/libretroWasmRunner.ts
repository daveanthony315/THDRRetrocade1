import { unzipSync } from 'fflate';
import { Nostalgist } from 'nostalgist';
import { ArcadeControl, ControlBinding } from '../input/controllerInput';
import { isNativePlatform, resolveApiUrl } from '../platform/androidBridge';
import { UNIQUE_WASM_CORE_SLUGS } from './emulatorCore';

const CORE_CACHE_NAME = 'classic-arcade-libretro-wasm-v1';
const BUNDLED_CORES_MANIFEST_URL = '/cores/manifest.json';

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

const BUNDLED_ARCADE_BIOS_FILES: ReadonlyArray<{
  fileName: string;
  url: string;
}> = [
  { fileName: 'neogeo.zip', url: '/bios/neogeo.zip' },
  { fileName: 'pgm.zip', url: '/bios/pgm.zip' },
];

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

let bundledCoreSlugsPromise: Promise<Set<string>> | null = null;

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

export async function fetchBundledArcadeBiosFiles(
  signal?: AbortSignal,
): Promise<Array<{ fileName: string; fileContent: Blob }>> {
  const results: Array<{ fileName: string; fileContent: Blob }> = [];
  let cache: Cache | null = null;
  if (!isNativePlatform() && typeof caches !== 'undefined') {
    try {
      cache = await caches.open(CORE_CACHE_NAME);
    } catch {
      cache = null;
    }
  }

  for (const item of BUNDLED_ARCADE_BIOS_FILES) {
    if (signal?.aborted) {
      throw new DOMException('Launch aborted', 'AbortError');
    }
    try {
      if (cache) {
        const cached = await cache.match(item.url);
        if (cached && cached.ok) {
          const contentType = (cached.headers.get('content-type') || '').toLowerCase();
          if (!contentType.includes('text/html')) {
            const buf = await cached.arrayBuffer();
            if (isZipBytes(new Uint8Array(buf))) {
              results.push({
                fileName: item.fileName,
                fileContent: new Blob([buf], { type: 'application/zip' }),
              });
              continue;
            }
          }
        }
      }

      const res = await fetch(item.url, { signal });
      if (!res.ok) continue;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) continue;
      const clone = cache ? res.clone() : null;
      const buf = await res.arrayBuffer();
      if (!isZipBytes(new Uint8Array(buf))) continue;

      if (cache && clone) {
        try {
          await cache.put(item.url, clone);
        } catch {
          // Ignore Cache Storage quota errors
        }
      }
      results.push({
        fileName: item.fileName,
        fileContent: new Blob([buf], { type: 'application/zip' }),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Gracefully skip if BIOS archive is unreachable while offline without cache
    }
  }
  return results;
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
  await fetchBundledArcadeBiosFiles().catch(() => []);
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
          // Pick largest non-documentation file in the archive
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
  let jsBlob: Blob;
  let wasmBlob: Blob;

  const bundledSlugs = await getBundledCoreSlugs();
  if (options.signal?.aborted) {
    throw new DOMException('Launch aborted', 'AbortError');
  }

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

  if (options.signal?.aborted) {
    throw new DOMException('Launch aborted', 'AbortError');
  }

  // Pass `{ fileName, fileContent }` so Nostalgist v0.23.0 preserves exact filenames & extensions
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

  if (isArcadeBiosCore) {
    const bundledArcadeBios = await fetchBundledArcadeBiosFiles(options.signal);
    for (const item of bundledArcadeBios) {
      const key = item.fileName.toLowerCase();
      if (seenBiosNames.has(key)) continue;
      seenBiosNames.add(key);
      biosEntries.push(item);
    }
  }

  if (options.signal?.aborted) {
    throw new DOMException('Launch aborted', 'AbortError');
  }

  // Mount arcade BIOS zips (neogeo.zip, pgm.zip) in BOTH system/ (bios) and content/ (alongside game zip)
  // so fbneo and mame2003_plus find parent system ROMs cleanly.
  const companionArcadeBios = isArcadeBiosCore
    ? biosEntries.filter((entry) => {
        const lower = entry.fileName.toLowerCase();
        return (
          lower.endsWith('.zip') && lower !== preparedRom.fileName.toLowerCase()
        );
      })
    : [];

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

  // Attempt immediate WebAudio unlock & transfer keyboard focus off Play/toolbar buttons onto canvas
  // (Nostalgist drops keyboard events when document.activeElement is an HTMLButtonElement)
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
