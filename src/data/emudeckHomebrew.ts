import { ImportOptions } from './gameRepository';
import { SystemId } from '../domain/game';
import {
  isNativePlatform,
  loadBackendSettings,
  resolveApiUrl,
} from '../platform/androidBridge';

export interface EmuDeckHomebrewItem {
  id: string;
  title: string;
  fileName: string;
  folder: string;
  folderLabel: string;
  systemId: SystemId;
  sizeBytes: number;
  romPath: string;
  artworkPath: string | null;
  screenshotPath: string | null;
  sha256?: string;
  license?: string;
  sourceAttribution?: string;
}

export interface EmuDeckCatalogResponse {
  repo: string;
  archiveUrl: string;
  count: number;
  items: EmuDeckHomebrewItem[];
}

interface BundledVaultManifest extends EmuDeckCatalogResponse {
  localPaths?: string[];
}

const BUNDLED_VAULT_MANIFEST_URL = '/homebrew-vault/manifest.json';
const VAULT_CACHE_NAME = 'classic-arcade-homebrew-vault-v1';

let memoryCatalogCache: EmuDeckCatalogResponse | null = null;
let bundledCatalogPromise: Promise<EmuDeckCatalogResponse | null> | null = null;
const bundledLocalPaths = new Set<string>();

export function getBundledHomebrewFileUrl(repoPath: string): string {
  const encoded = repoPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/homebrew-vault/${encoded}`;
}

function registerBundledPaths(manifest: BundledVaultManifest): void {
  if (Array.isArray(manifest.localPaths)) {
    for (const rel of manifest.localPaths) {
      if (typeof rel === 'string' && rel) bundledLocalPaths.add(rel);
    }
  }
  for (const item of manifest.items) {
    if (item.romPath) bundledLocalPaths.add(item.romPath);
    if (item.artworkPath) bundledLocalPaths.add(item.artworkPath);
    if (item.screenshotPath) bundledLocalPaths.add(item.screenshotPath);
  }
}

async function parseCatalogJson(res: Response): Promise<BundledVaultManifest | null> {
  if (!res.ok) return null;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) return null;
  const json = (await res.json()) as Partial<BundledVaultManifest>;
  if (!Array.isArray(json.items)) return null;
  return {
    repo:
      typeof json.repo === 'string' && json.repo
        ? json.repo
        : 'daveanthony315/THDRRetrocade1 (Bundled Offline Vault)',
    archiveUrl:
      typeof json.archiveUrl === 'string' && json.archiveUrl
        ? json.archiveUrl
        : 'https://github.com/daveanthony315/THDRRetrocade1/tree/main/homebrew-vault',
    count: typeof json.count === 'number' ? json.count : json.items.length,
    items: json.items,
    localPaths: Array.isArray(json.localPaths) ? json.localPaths : undefined,
  };
}

export async function loadBundledVaultManifest(): Promise<EmuDeckCatalogResponse | null> {
  if (!bundledCatalogPromise) {
    bundledCatalogPromise = (async () => {
      try {
        const res = await fetch(BUNDLED_VAULT_MANIFEST_URL, {
          cache: 'no-cache',
        });
        const clone = !isNativePlatform() ? res.clone() : null;
        const manifest = await parseCatalogJson(res);
        if (manifest && manifest.items.length > 0) {
          registerBundledPaths(manifest);
          if (clone && typeof caches !== 'undefined') {
            try {
              const cache = await caches.open(VAULT_CACHE_NAME);
              await cache.put(BUNDLED_VAULT_MANIFEST_URL, clone);
            } catch {
              // Ignore Cache Storage write errors
            }
          }
          return {
            repo: manifest.repo,
            archiveUrl: manifest.archiveUrl,
            count: manifest.count,
            items: manifest.items,
          };
        }
      } catch {
        // Offline or missing bundled manifest: try cached manifest for browser PWA below
      }

      if (!isNativePlatform() && typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(VAULT_CACHE_NAME);
          const cached = await cache.match(BUNDLED_VAULT_MANIFEST_URL);
          if (cached) {
            const manifest = await parseCatalogJson(cached);
            if (manifest && manifest.items.length > 0) {
              registerBundledPaths(manifest);
              return {
                repo: manifest.repo,
                archiveUrl: manifest.archiveUrl,
                count: manifest.count,
                items: manifest.items,
              };
            }
          }
        } catch {
          // Ignore Cache Storage read errors
        }
      }

      bundledCatalogPromise = null;
      return null;
    })();
  }
  return bundledCatalogPromise;
}

async function fetchValidBinaryResponse(url: string): Promise<Response | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return null;
    return res;
  } catch {
    return null;
  }
}

export function getEmuDeckFileUrl(repoPath: string): string {
  if (bundledLocalPaths.has(repoPath)) {
    return getBundledHomebrewFileUrl(repoPath);
  }
  try {
    return resolveApiUrl(`/api/emudeck/file?path=${encodeURIComponent(repoPath)}`);
  } catch {
    return getBundledHomebrewFileUrl(repoPath);
  }
}

async function fetchCatalogFromBackend(
  forceRefresh: boolean,
): Promise<EmuDeckCatalogResponse> {
  const url = resolveApiUrl(
    `/api/emudeck/catalog${forceRefresh ? '?refresh=1' : ''}`,
  );
  const res = await fetch(url);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    throw new Error('Homebrew catalog API returned an HTML fallback.');
  }
  const json = (await res.json()) as EmuDeckCatalogResponse & { error?: string };
  if (!res.ok || !Array.isArray(json.items)) {
    throw new Error(
      json.error || `EmuDeck catalog request failed (${res.status}).`,
    );
  }
  return json;
}

export async function fetchEmuDeckCatalog(
  forceRefresh = false,
): Promise<EmuDeckCatalogResponse> {
  if (!forceRefresh && memoryCatalogCache) {
    return memoryCatalogCache;
  }

  const settings = loadBackendSettings();
  const hasRemoteBackend =
    !settings.offlineOnlyMode &&
    (!isNativePlatform() || Boolean(settings.apiBaseUrl));

  // On native Capacitor APK, serve the bundled offline vault immediately unless
  // the user explicitly requested a refresh against a configured HTTPS backend.
  if (isNativePlatform() && (!forceRefresh || !hasRemoteBackend)) {
    const bundled = await loadBundledVaultManifest();
    if (bundled) {
      memoryCatalogCache = bundled;
      return bundled;
    }
  }

  if (hasRemoteBackend) {
    try {
      const remote = await fetchCatalogFromBackend(forceRefresh);
      memoryCatalogCache = remote;
      return remote;
    } catch (remoteErr) {
      const bundled = await loadBundledVaultManifest();
      if (bundled) {
        memoryCatalogCache = bundled;
        return bundled;
      }
      throw remoteErr;
    }
  }

  const bundled = await loadBundledVaultManifest();
  if (bundled) {
    memoryCatalogCache = bundled;
    return bundled;
  }

  throw new Error(
    'Homebrew vault catalog is unavailable offline. Configure a backend URL or rebuild with bundled vault assets.',
  );
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode artwork image.'));
    reader.readAsDataURL(blob);
  });
}

export async function fetchEmuDeckArtworkDataUrl(
  repoPath: string,
): Promise<string | null> {
  try {
    if (bundledLocalPaths.size === 0 && isNativePlatform()) {
      await loadBundledVaultManifest();
    }

    let artRes: Response | null = null;
    if (bundledLocalPaths.has(repoPath)) {
      artRes = await fetchValidBinaryResponse(
        getBundledHomebrewFileUrl(repoPath),
      );
    }
    if (!artRes) {
      const artUrl = resolveApiUrl(
        `/api/emudeck/file?path=${encodeURIComponent(repoPath)}`,
      );
      artRes = await fetchValidBinaryResponse(artUrl);
    }
    if (!artRes) return null;
    const artBlob = await artRes.blob();
    if (artBlob.size === 0 || artBlob.size > 3 * 1024 * 1024) return null;
    return await blobToDataUrl(artBlob);
  } catch {
    return null;
  }
}

export async function downloadEmuDeckItemForImport(
  item: EmuDeckHomebrewItem,
): Promise<{ file: File; options: ImportOptions }> {
  if (bundledLocalPaths.size === 0 && isNativePlatform()) {
    await loadBundledVaultManifest();
  }

  let romRes: Response | null = null;
  if (bundledLocalPaths.has(item.romPath)) {
    romRes = await fetchValidBinaryResponse(
      getBundledHomebrewFileUrl(item.romPath),
    );
  }

  if (!romRes) {
    const romUrl = resolveApiUrl(
      `/api/emudeck/file?path=${encodeURIComponent(item.romPath)}`,
    );
    const apiRes = await fetch(romUrl);
    if (!apiRes.ok) {
      const errJson = (await apiRes.json().catch(() => ({}))) as {
        error?: string;
      };
      throw new Error(
        errJson.error || `Homebrew ROM download failed (${apiRes.status}).`,
      );
    }
    const ct = (apiRes.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      throw new Error('Homebrew ROM endpoint returned an HTML fallback.');
    }
    romRes = apiRes;
  }

  const fileName =
    romRes.headers.get('x-homebrew-filename') || item.fileName || 'homebrew.zip';
  const romBlob = await romRes.blob();
  const file = new File([romBlob], fileName, {
    type: 'application/octet-stream',
  });

  let customCoverDataUrl: string | undefined;
  const artPath = item.artworkPath || item.screenshotPath;
  if (artPath) {
    const dataUrl = await fetchEmuDeckArtworkDataUrl(artPath);
    if (dataUrl) {
      customCoverDataUrl = dataUrl;
    }
  }

  const licenseLabel =
    item.license || 'Public Domain / Open-Source Homebrew';
  const sourceAttribution =
    item.sourceAttribution ||
    `Offline Vault (${item.folderLabel} pack · github.com/EmuDeck/emudeck-homebrew)`;

  return {
    file,
    options: {
      systemOverride: item.systemId,
      customTitle: item.title,
      customNotes: `${licenseLabel} — ${sourceAttribution}.`,
      customCoverDataUrl,
      sourcePath: item.romPath,
      lockedOffline: true,
      licenseLabel,
      sourceAttribution,
      folderOrigin: item.folder,
    },
  };
}
