import { ImportOptions } from './gameRepository';
import { SystemId } from '../domain/game';
import { resolveApiUrl } from '../platform/androidBridge';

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

let memoryCatalogCache: EmuDeckCatalogResponse | null = null;

export function getEmuDeckFileUrl(repoPath: string): string {
  try {
    return resolveApiUrl(`/api/emudeck/file?path=${encodeURIComponent(repoPath)}`);
  } catch {
    return `/api/emudeck/file?path=${encodeURIComponent(repoPath)}`;
  }
}

export async function fetchEmuDeckCatalog(
  forceRefresh = false,
): Promise<EmuDeckCatalogResponse> {
  if (!forceRefresh && memoryCatalogCache) {
    return memoryCatalogCache;
  }

  const url = resolveApiUrl(
    `/api/emudeck/catalog${forceRefresh ? '?refresh=1' : ''}`,
  );
  const res = await fetch(url);
  const json = (await res.json()) as EmuDeckCatalogResponse & { error?: string };
  if (!res.ok) {
    throw new Error(
      json.error || `EmuDeck catalog request failed (${res.status}).`,
    );
  }
  memoryCatalogCache = json;
  return json;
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
    const artUrl = resolveApiUrl(
      `/api/emudeck/file?path=${encodeURIComponent(repoPath)}`,
    );
    const artRes = await fetch(artUrl);
    if (!artRes.ok) return null;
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
  const romUrl = resolveApiUrl(
    `/api/emudeck/file?path=${encodeURIComponent(item.romPath)}`,
  );
  const romRes = await fetch(romUrl);
  if (!romRes.ok) {
    const errJson = (await romRes.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(
      errJson.error || `Homebrew ROM download failed (${romRes.status}).`,
    );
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
    try {
      const artUrl = resolveApiUrl(
        `/api/emudeck/file?path=${encodeURIComponent(artPath)}`,
      );
      const artRes = await fetch(artUrl);
      if (artRes.ok) {
        const artBlob = await artRes.blob();
        if (artBlob.size > 0 && artBlob.size <= 3 * 1024 * 1024) {
          customCoverDataUrl = await blobToDataUrl(artBlob);
        }
      }
    } catch {
      // Artwork attachment is best-effort; still import the ROM cleanly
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
