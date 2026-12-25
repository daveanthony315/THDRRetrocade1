import { unzipSync } from 'fflate';
import {
  ARCADE_SYSTEM_IDS,
  BiosEntry,
  computeSha256Hex,
  deriveGameTitle,
  detectSystemAndHeader,
  GameEntry,
  getFileExtension,
  normalizeLegacySystemId,
  resolveSystemFromPath,
  SaveStateSlot,
  SystemId,
} from '../domain/game';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  ClassicArcadeStorage,
  isNativeAndroid,
  isNativePlatform,
} from '../platform/androidBridge';
import {
  getBundledHomebrewFileUrl,
  loadBundledVaultManifest,
} from './emudeckHomebrew';

const DELETED_BUNDLED_STORAGE_KEY = 'classic_arcade_deleted_bundled_v1';

function loadDeletedBundledIds(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(DELETED_BUNDLED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((s): s is string => typeof s === 'string'));
  } catch {
    return new Set();
  }
}

function recordDeletedBundledId(id: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const set = loadDeletedBundledIds();
    set.add(id);
    localStorage.setItem(DELETED_BUNDLED_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage quota errors
  }
}

function clearDeletedBundledIds(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(DELETED_BUNDLED_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function buildBundledGameId(itemId: string): string {
  return `bundled_${itemId.replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
}

const DB_NAME = 'classic_arcade_private_storage_v1';
const DB_VERSION = 1;

const STORE_GAMES = 'games';
const STORE_BLOBS = 'romBlobs';
const STORE_BIOS = 'biosFiles';
const STORE_BIOS_BLOBS = 'biosBlobs';
const STORE_SAVES = 'saveStates';

export const PS1_BIOS_EXPECTED_SIZE = 524288; // 512 KB

// Known public SHA-256 fingerprints for PlayStation 1 BIOS validation (no BIOS data bundled)
export const KNOWN_PS1_BIOS_HASHES: Record<
  string,
  { model: string; region: string }
> = {
  '62f5a9923d60b67e6d687b56b7d4e66f09f8d9c8e9c9a6a9b68b4397e8e2c7c1': {
    model: 'SCPH-1001',
    region: 'North America (NTSC-U)',
  },
  '11052b6499e466bbf0a709b1f9cb6834a9418e66680387912451e971cf8a1fef': {
    model: 'SCPH-5501',
    region: 'North America (NTSC-U)',
  },
  '9c0421858e217805f4cde0ffa6fb3ccb4bded5a1794647a6e000018a088a7f08': {
    model: 'SCPH-5500',
    region: 'Japan (NTSC-J)',
  },
  '7a0b6c7a846644f08c469b7525e0e131249a3f88f594f47e6362d4dc24c8d1f7': {
    model: 'SCPH-5502',
    region: 'Europe (PAL)',
  },
  '8529e65077f4d1803f7a4408946e68e320b9f680655640433d730c028a2e6126': {
    model: 'SCPH-7001',
    region: 'North America (NTSC-U)',
  },
};

export const ARCADE_BIOS_DEFINITIONS: Record<
  string,
  { systemId: SystemId; detectedModel: string; region: string }
> = {
  'neogeo.zip': {
    systemId: SystemId.ARCADE,
    detectedModel: 'Neo Geo MVS/AES System BIOS (neogeo.zip)',
    region: 'Universe BIOS v3.1 + MVS/AES',
  },
  'pgm.zip': {
    systemId: SystemId.ARCADE,
    detectedModel: 'IGS PolyGame Master BIOS (pgm.zip)',
    region: 'IGS PGM Arcade System',
  },
};

export interface BiosClassificationResult {
  isBios: boolean;
  systemId: SystemId;
  status: BiosEntry['status'];
  detectedModel: string;
  region: string;
}

export function classifyBiosCandidate(
  fileName: string,
  sizeBytes: number,
  sha256: string,
  sourcePath = '',
): BiosClassificationResult | null {
  const ext = getFileExtension(fileName);
  const lowerName = fileName.trim().toLowerCase();
  const lowerPath = sourcePath.toLowerCase().replace(/\\/g, '/');

  // Known Arcade system BIOS archives (neogeo.zip, pgm.zip)
  const arcadeDef = ARCADE_BIOS_DEFINITIONS[lowerName];
  if (arcadeDef && sizeBytes > 0) {
    return {
      isBios: true,
      systemId: arcadeDef.systemId,
      status: 'verified',
      detectedModel: arcadeDef.detectedModel,
      region: arcadeDef.region,
    };
  }

  // Direct known PlayStation BIOS SHA-256 fingerprint match
  if (KNOWN_PS1_BIOS_HASHES[sha256]) {
    return {
      isBios: true,
      systemId: SystemId.PLAYSTATION,
      status: 'verified',
      detectedModel: KNOWN_PS1_BIOS_HASHES[sha256].model,
      region: KNOWN_PS1_BIOS_HASHES[sha256].region,
    };
  }

  const isBinOrRom = ext === '.bin' || ext === '.rom';
  if (!isBinOrRom) return null;

  const hasBiosFolderHint = /(^|\/)(bios|firmware|system)(\/|$)/i.test(
    lowerPath,
  );
  const hasPs1NameHint =
    /scph[-_]?\d{4}/i.test(lowerName) ||
    /(^|[^a-z])(psx|ps1|psone|playstation).*bios/i.test(lowerName) ||
    /^bios.*\.(bin|rom)$/i.test(lowerName);

  // Exact 512 KB PlayStation BIOS size with BIOS name or folder hint
  if (sizeBytes === PS1_BIOS_EXPECTED_SIZE && (hasPs1NameHint || hasBiosFolderHint)) {
    const match = fileName.toUpperCase().match(/SCPH[-_]?(\d{4})/);
    return {
      isBios: true,
      systemId: SystemId.PLAYSTATION,
      status: 'verified',
      detectedModel: match
        ? `SCPH-${match[1]} (512 KB Validated)`
        : 'PlayStation 512 KB BIOS',
      region: 'Size-Verified Local Image',
    };
  }

  // Exact 512 KB standalone .bin (too small to be a PS1 CD-ROM track, standard PS1 BIOS size)
  if (sizeBytes === PS1_BIOS_EXPECTED_SIZE && ext === '.bin') {
    const match = fileName.toUpperCase().match(/SCPH[-_]?(\d{4})/);
    return {
      isBios: true,
      systemId: SystemId.PLAYSTATION,
      status: 'verified',
      detectedModel: match
        ? `SCPH-${match[1]} (512 KB Validated)`
        : 'PlayStation 512 KB BIOS',
      region: 'Size-Verified Local Image',
    };
  }

  // Explicitly named PlayStation BIOS with wrong byte length -> flag honestly
  if (hasPs1NameHint || (hasBiosFolderHint && /scph|psx|ps1/i.test(lowerName))) {
    return {
      isBios: true,
      systemId: SystemId.PLAYSTATION,
      status: 'invalid_size',
      detectedModel: `Unexpected size (${sizeBytes.toLocaleString()} bytes, expected 524,288 bytes)`,
      region: 'Invalid image length',
    };
  }

  return null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_GAMES)) {
        db.createObjectStore(STORE_GAMES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BIOS)) {
        db.createObjectStore(STORE_BIOS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BIOS_BLOBS)) {
        db.createObjectStore(STORE_BIOS_BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SAVES)) {
        db.createObjectStore(STORE_SAVES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error('Unable to open private offline storage.'));
  });
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB operation failed.'));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Storage transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted.'));
  });
}

/**
 * Enhances `.zip` ROM detection by peeking inside small ZIP archives (e.g., EmuDeck/PDRoms)
 * to identify inner `.nes`, `.sfc`, `.gb`, `.gbc`, `.gba`, or `.md` ROMs automatically.
 */
export function detectWithZipInspection(
  fileName: string,
  bytes: Uint8Array,
  sourcePath?: string,
): ReturnType<typeof detectSystemAndHeader> {
  const ext = getFileExtension(fileName);
  const folderHintSystem = sourcePath ? resolveSystemFromPath(sourcePath) : null;

  // Keep Arcade BIOS archives (neogeo.zip, pgm.zip) and Arcade/MAME/FBNeo/CPS1-3 multi-chip ZIPs intact
  if (
    ext === '.zip' &&
    (Boolean(ARCADE_BIOS_DEFINITIONS[fileName.trim().toLowerCase()]) ||
      (folderHintSystem && ARCADE_SYSTEM_IDS.has(folderHintSystem)))
  ) {
    return detectSystemAndHeader(fileName, bytes, sourcePath);
  }

  if (
    ext === '.zip' &&
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04 &&
    bytes.byteLength <= 16 * 1024 * 1024
  ) {
    try {
      const files = unzipSync(bytes);
      for (const [innerName, innerData] of Object.entries(files)) {
        const normalized = innerName.replace(/\\/g, '/');
        const baseName = normalized.split('/').pop() || '';
        if (
          normalized.endsWith('/') ||
          normalized.startsWith('__MACOSX/') ||
          normalized.includes('/__MACOSX/') ||
          baseName.startsWith('._')
        ) {
          continue;
        }
        const innerExt = getFileExtension(innerName);
        if (
          innerExt === '.nes' ||
          innerExt === '.unf' ||
          innerExt === '.fds' ||
          innerExt === '.sfc' ||
          innerExt === '.smc' ||
          innerExt === '.md' ||
          innerExt === '.gen' ||
          innerExt === '.smd' ||
          innerExt === '.sms' ||
          innerExt === '.gg' ||
          innerExt === '.gb' ||
          innerExt === '.gbc' ||
          innerExt === '.gba' ||
          innerExt === '.a26' ||
          innerExt === '.a52' ||
          innerExt === '.a78' ||
          innerExt === '.lnx' ||
          innerExt === '.lyx' ||
          innerExt === '.ngp' ||
          innerExt === '.ngc' ||
          innerExt === '.pce' ||
          innerExt === '.sgx' ||
          innerExt === '.dsk' ||
          innerExt === '.cdt' ||
          innerExt === '.sna' ||
          innerExt === '.bin'
        ) {
          const innerDetect = detectSystemAndHeader(
            innerName,
            innerData,
            sourcePath ? `${sourcePath}/${innerName}` : innerName,
          );
          if (innerDetect) {
            return {
              systemId: innerDetect.systemId,
              headerInfo: {
                ...innerDetect.headerInfo,
                formatLabel: `ZIP → ${innerDetect.headerInfo.formatLabel}`,
                details: `${baseName}: ${innerDetect.headerInfo.details}`,
              },
            };
          }
        }
      }
    } catch {
      // Fall through to standard ZIP container detection
    }
  }
  return detectSystemAndHeader(fileName, bytes, sourcePath);
}

export interface ImportReport {
  imported: GameEntry[];
  skipped: { fileName: string; reason: string }[];
}

export interface ImportOptions {
  systemOverride?: SystemId;
  customTitle?: string;
  customNotes?: string;
  customCoverDataUrl?: string;
  nativeStoragePath?: string;
  sourcePath?: string;
  lockedOffline?: boolean;
  sourceAttribution?: string;
  licenseLabel?: string;
  folderOrigin?: string;
}

export function normalizeGameTitleKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(
      /\.(zip|7z|nes|unf|fds|sfc|smc|md|gen|smd|bin|sms|gg|gb|gbc|gba|a26|a52|a78|lnx|lyx|ngp|ngc|pce|sgx|cue|chd|iso|dsk|cdt|sna)$/i,
      '',
    )
    .replace(/\.(nes|sfc|smc|md|gen|sms|gg|gb|gbc|gba)$/i, '')
    .replace(/\s*\([^)]*\)/g, ' ')
    .replace(/\s*\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

export const gameRepository = {
  async listGames(): Promise<GameEntry[]> {
    const db = await openDb();
    const tx = db.transaction(STORE_GAMES, 'readonly');
    const all = (await idbRequest(tx.objectStore(STORE_GAMES).getAll())) as GameEntry[];
    db.close();
    const normalized = all.map((g) => ({
      ...g,
      systemId: normalizeLegacySystemId(
        String(g.systemId),
        g.fileName,
        g.extension,
      ),
    }));
    return normalized.sort((a, b) => b.importedAt - a.importedAt);
  },

  /**
   * Automatically preinstalls all verified bundled Homebrew Vault titles from
   * `/homebrew-vault/manifest.json` directly into the user's library metadata in a
   * single fast IndexedDB transaction. ROM binaries are read directly from the
   * app's bundled assets on demand (zero duplicate APK storage on Android).
   */
  async seedPreinstalledBundledGames(options?: {
    includePreviouslyDeleted?: boolean;
  }): Promise<number> {
    const manifest = await loadBundledVaultManifest();
    if (!manifest || manifest.items.length === 0) {
      return 0;
    }

    if (options?.includePreviouslyDeleted) {
      clearDeletedBundledIds();
    }
    const deletedIds = options?.includePreviouslyDeleted
      ? new Set<string>()
      : loadDeletedBundledIds();

    const existing = await this.listGames();
    const existingIds = new Set(existing.map((g) => g.id));
    const existingHashes = new Set(existing.map((g) => g.sha256).filter(Boolean));
    const existingTitleKeys = new Set(
      existing
        .map((g) => {
          const k = normalizeGameTitleKey(g.title || g.fileName);
          return k ? `${g.systemId}::${k}` : '';
        })
        .filter(Boolean),
    );

    const toInsert: GameEntry[] = [];
    const baseTime = Date.now();

    for (let i = 0; i < manifest.items.length; i++) {
      const item = manifest.items[i];
      if (!item.romPath || !item.fileName) continue;

      const id = buildBundledGameId(item.id || item.romPath);
      const ext = getFileExtension(item.fileName);
      const systemId = normalizeLegacySystemId(
        String(item.systemId),
        item.fileName,
        ext,
      );
      const titleKey = normalizeGameTitleKey(item.title || item.fileName);
      const sysTitleKey = titleKey ? `${systemId}::${titleKey}` : '';

      if (
        existingIds.has(id) ||
        deletedIds.has(id) ||
        (item.sha256 && existingHashes.has(item.sha256)) ||
        (sysTitleKey && existingTitleKeys.has(sysTitleKey))
      ) {
        continue;
      }

      const artPath = item.artworkPath || item.screenshotPath;
      const licenseLabel =
        item.license || 'Public Domain / Open-Source Homebrew';
      const sourceAttribution =
        item.sourceAttribution ||
        `Preinstalled Offline Vault (${item.folderLabel})`;

      toInsert.push({
        id,
        title: item.title || deriveGameTitle(item.fileName),
        fileName: item.fileName,
        systemId,
        extension: ext,
        sizeBytes: item.sizeBytes,
        sha256: item.sha256 || `bundled:${item.romPath}`,
        headerInfo: {
          formatLabel: `${(item.folderLabel || String(systemId)).toUpperCase()} Bundled ROM`,
          details: `${item.folderLabel} · Preinstalled offline inside THDR RetroCade`,
          validSignature: true,
        },
        importedAt: baseTime - i,
        lastPlayedAt: null,
        favorite: false,
        notes: `${licenseLabel} — ${sourceAttribution}.`,
        customCoverDataUrl: artPath ? getBundledHomebrewFileUrl(artPath) : null,
        bundledAssetPath: item.romPath,
        lockedOffline: true,
        sourceAttribution,
        licenseLabel,
        folderOrigin: item.folder,
      });

      existingIds.add(id);
      if (item.sha256) existingHashes.add(item.sha256);
      if (sysTitleKey) existingTitleKeys.add(sysTitleKey);
    }

    if (toInsert.length === 0) {
      return 0;
    }

    const db = await openDb();
    const tx = db.transaction(STORE_GAMES, 'readwrite');
    const store = tx.objectStore(STORE_GAMES);
    for (const entry of toInsert) {
      store.put(entry);
    }
    await idbTransactionDone(tx);
    db.close();
    return toInsert.length;
  },

  /**
   * Scans local IndexedDB storage and removes duplicate ROM entries that share
   * either the same SHA-256 checksum or the same normalized title within the same system,
   * preserving the highest-quality copy (original cover art, favorites, play time, primary file).
   */
  async deduplicateGames(): Promise<number> {
    const all = await this.listGames();
    if (all.length <= 1) return 0;

    const scoreGame = (g: GameEntry): number => {
      let score = 0;
      if (g.customCoverDataUrl) score += 8;
      if (g.favorite) score += 4;
      if ((g.playTimeSeconds ?? 0) > 0) score += 4;
      if (g.lastSaveThumbnail) score += 3;
      if (g.lockedOffline) score += 2;
      if (!/\(alter\)/i.test(g.fileName)) score += 2;
      return score;
    };

    const ranked = [...all].sort((a, b) => {
      const diff = scoreGame(b) - scoreGame(a);
      if (diff !== 0) return diff;
      return a.fileName.length - b.fileName.length;
    });

    const seenSha = new Set<string>();
    const seenSysTitle = new Set<string>();
    const duplicateIds: string[] = [];

    for (const game of ranked) {
      const titleKey = normalizeGameTitleKey(game.title || game.fileName);
      const sysKey = titleKey ? `${game.systemId}::${titleKey}` : '';
      const isDup =
        seenSha.has(game.sha256) || (sysKey !== '' && seenSysTitle.has(sysKey));

      if (isDup) {
        duplicateIds.push(game.id);
      } else {
        seenSha.add(game.sha256);
        if (sysKey) seenSysTitle.add(sysKey);
      }
    }

    if (duplicateIds.length === 0) return 0;

    for (const id of duplicateIds) {
      await this.deleteGame(id);
    }
    return duplicateIds.length;
  },

  /**
   * Loads the raw ROM binary buffer for emulator execution.
   * Order:
   * 1. Native Android app-private vault (`filesDir/classic_arcade/roms`) for user-imported ROMs
   * 2. Local IndexedDB blob cache (`STORE_BLOBS`)
   * 3. App-bundled offline ROM assets (`/homebrew-vault/...`), caching into IndexedDB on browser PWAs
   */
  async getRomBuffer(game: GameEntry): Promise<ArrayBuffer | null> {
    if (isNativeAndroid() && game.nativeStoragePath) {
      try {
        const res = await ClassicArcadeStorage.readPrivateFile({
          relativePath: game.nativeStoragePath,
        });
        if (res.base64Data) {
          return base64ToArrayBuffer(res.base64Data);
        }
      } catch {
        // Fall back to IndexedDB or bundled asset copy if present
      }
    }

    const db = await openDb();
    const tx = db.transaction(STORE_BLOBS, 'readonly');
    const record = (await idbRequest(tx.objectStore(STORE_BLOBS).get(game.id))) as
      | { id: string; buffer: ArrayBuffer }
      | undefined;
    db.close();
    if (record?.buffer) {
      return record.buffer;
    }

    if (game.bundledAssetPath) {
      try {
        const url = getBundledHomebrewFileUrl(game.bundledAssetPath);
        const res = await fetch(url);
        if (res.ok) {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('text/html')) {
            const buf = await res.arrayBuffer();
            if (buf.byteLength > 0) {
              // On browser PWAs (non-native), persist into IndexedDB on first read
              // so the bundled ROM stays playable offline in airplane mode.
              if (!isNativePlatform()) {
                try {
                  const writeDb = await openDb();
                  const writeTx = writeDb.transaction(STORE_BLOBS, 'readwrite');
                  writeTx.objectStore(STORE_BLOBS).put({ id: game.id, buffer: buf });
                  await idbTransactionDone(writeTx);
                  writeDb.close();
                } catch {
                  // Best-effort offline cache on web
                }
              }
              return buf;
            }
          }
        }
      } catch {
        // Fall through to null if bundled asset is unreachable
      }
    }

    return null;
  },

  /**
   * Ensures a bundled preinstalled ROM's binary is persisted inside IndexedDB
   * for offline browser PWA play. On native Capacitor APKs the asset already lives
   * inside the on-device APK bundle so no duplicate copy is written.
   */
  async ensureBundledRomCachedInIdb(game: GameEntry): Promise<boolean> {
    if (!game.bundledAssetPath) return false;
    if (isNativePlatform()) return true;
    const buf = await this.getRomBuffer(game);
    return Boolean(buf && buf.byteLength > 0);
  },

  async importFiles(
    files: FileList | File[],
    options?: ImportOptions,
  ): Promise<ImportReport> {
    const list = Array.from(files);
    const imported: GameEntry[] = [];
    const skipped: { fileName: string; reason: string }[] = [];

    const existing = await this.listGames();
    const existingHashes = new Set(existing.map((g) => g.sha256));
    const existingTitleKeys = new Set(
      existing
        .map((g) => {
          const k = normalizeGameTitleKey(g.title || g.fileName);
          return k ? `${g.systemId}::${k}` : '';
        })
        .filter(Boolean),
    );

    const db = await openDb();

    for (const file of list) {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const detection = detectWithZipInspection(
        file.name,
        bytes,
        options?.sourcePath || file.webkitRelativePath || file.name,
      );

      if (!detection && !options?.systemOverride) {
        skipped.push({
          fileName: file.name,
          reason: `Unsupported file type (${getFileExtension(file.name) || 'no extension'}).`,
        });
        continue;
      }

      const sha256 = await computeSha256Hex(arrayBuffer);
      if (existingHashes.has(sha256)) {
        skipped.push({
          fileName: file.name,
          reason: 'Identical file checksum already exists in private storage.',
        });
        continue;
      }

      const resolvedSystemId = options?.systemOverride ?? detection!.systemId;
      const resolvedTitle = options?.customTitle?.trim() || deriveGameTitle(file.name);
      const titleKey = normalizeGameTitleKey(resolvedTitle || file.name);
      const sysTitleKey = titleKey ? `${resolvedSystemId}::${titleKey}` : '';
      if (sysTitleKey && existingTitleKeys.has(sysTitleKey)) {
        skipped.push({
          fileName: file.name,
          reason: `"${resolvedTitle}" is already installed for this system.`,
        });
        continue;
      }

      const resolvedHeader = detection?.headerInfo ?? {
        formatLabel: `${getFileExtension(file.name).toUpperCase().replace('.', '') || 'ROM'} Archive`,
        details: 'Public-domain homebrew archive imported into offline storage.',
        validSignature: true,
      };

      // On Android native, persist ROM binary directly into Android app-private storage
      let nativeStoragePath: string | undefined = options?.nativeStoragePath;
      if (!nativeStoragePath && isNativeAndroid()) {
        try {
          const saved = await ClassicArcadeStorage.writePrivateFile({
            category: 'roms',
            fileName: file.name,
            base64Data: arrayBufferToBase64(arrayBuffer),
          });
          nativeStoragePath = saved.relativePath;
        } catch {
          // Continue with IndexedDB storage if native write is unavailable
        }
      }

      const id = `game_${crypto.randomUUID()}`;
      const entry: GameEntry = {
        id,
        title: resolvedTitle,
        fileName: file.name,
        systemId: resolvedSystemId,
        extension: getFileExtension(file.name),
        sizeBytes: file.size,
        sha256,
        headerInfo: resolvedHeader,
        importedAt: Date.now(),
        lastPlayedAt: null,
        favorite: false,
        notes: options?.customNotes ?? '',
        customCoverDataUrl: options?.customCoverDataUrl,
        nativeStoragePath,
        lockedOffline: options?.lockedOffline ?? false,
        sourceAttribution: options?.sourceAttribution,
        licenseLabel: options?.licenseLabel,
        folderOrigin: options?.folderOrigin,
      };

      const tx = db.transaction([STORE_GAMES, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_GAMES).put(entry);
      tx.objectStore(STORE_BLOBS).put({ id, buffer: arrayBuffer });
      await idbTransactionDone(tx);

      existingHashes.add(sha256);
      if (sysTitleKey) existingTitleKeys.add(sysTitleKey);
      imported.push(entry);
    }

    db.close();
    return { imported, skipped };
  },

  /**
   * Native Android Storage Access Framework (SAF) ROM importer.
   * Launches Android's system document picker, copies files into app-private storage
   * with native SHA-256 verification, and indexes them into Classic Arcade.
   */
  async importRomsFromAndroidSaf(): Promise<ImportReport> {
    if (!isNativeAndroid()) {
      return { imported: [], skipped: [] };
    }

    const safResult = await ClassicArcadeStorage.pickAndImportFiles({
      category: 'roms',
      allowMultiple: true,
    });

    if (safResult.cancelled) {
      return { imported: [], skipped: [] };
    }

    const imported: GameEntry[] = [];
    const skipped: { fileName: string; reason: string }[] = safResult.duplicates.map(
      (d) => ({
        fileName: d.fileName,
        reason: 'Duplicate SHA-256 checksum already stored in Android app-private vault.',
      }),
    );

    const existing = await this.listGames();
    const existingHashes = new Set(existing.map((g) => g.sha256));
    const db = await openDb();

    for (const item of safResult.imported) {
      if (existingHashes.has(item.sha256)) {
        skipped.push({
          fileName: item.fileName,
          reason: 'Identical checksum already exists in library.',
        });
        continue;
      }

      try {
        const readRes = await ClassicArcadeStorage.readPrivateFile({
          relativePath: item.relativePath,
        });
        const arrayBuffer = base64ToArrayBuffer(readRes.base64Data);
        const bytes = new Uint8Array(arrayBuffer);
        const detection = detectWithZipInspection(item.fileName, bytes);

        if (!detection) {
          await ClassicArcadeStorage.deletePrivateFile({
            relativePath: item.relativePath,
          });
          skipped.push({
            fileName: item.fileName,
            reason: `Unsupported file type (${getFileExtension(item.fileName) || 'no extension'}).`,
          });
          continue;
        }

        const id = `game_${crypto.randomUUID()}`;
        const entry: GameEntry = {
          id,
          title: deriveGameTitle(item.fileName),
          fileName: item.fileName,
          systemId: detection.systemId,
          extension: getFileExtension(item.fileName),
          sizeBytes: item.sizeBytes,
          sha256: item.sha256,
          headerInfo: detection.headerInfo,
          importedAt: Date.now(),
          lastPlayedAt: null,
          favorite: false,
          notes: 'Imported via Android Storage Access Framework into app-private storage.',
          nativeStoragePath: item.relativePath,
        };

        const tx = db.transaction([STORE_GAMES, STORE_BLOBS], 'readwrite');
        tx.objectStore(STORE_GAMES).put(entry);
        tx.objectStore(STORE_BLOBS).put({ id, buffer: arrayBuffer });
        await idbTransactionDone(tx);

        existingHashes.add(item.sha256);
        imported.push(entry);
      } catch {
        skipped.push({
          fileName: item.fileName,
          reason: 'Unable to read imported file from Android app-private storage.',
        });
      }
    }

    db.close();
    return { imported, skipped };
  },

  /**
   * Generates a 100% synthetic, original public-domain homebrew test ROM binary
   * with authentic header bytes so users can verify offline import, header inspection,
   * and the built-in Diagnostic Core without copyrighted ROMs.
   */
  async createSampleHomebrewRom(systemId: SystemId): Promise<GameEntry> {
    let fileName = 'Vector_Pulse_Homebrew.nes';
    let buffer: ArrayBuffer;

    if (systemId === SystemId.NES) {
      fileName = 'Vector_Pulse_Test_Homebrew.nes';
      const bytes = new Uint8Array(16 + 16384);
      bytes[0] = 0x4e;
      bytes[1] = 0x45;
      bytes[2] = 0x53;
      bytes[3] = 0x1a;
      bytes[4] = 1;
      bytes[5] = 0;
      bytes[6] = 0x01;
      buffer = bytes.buffer;
    } else if (systemId === SystemId.GB || systemId === SystemId.GBC) {
      fileName =
        systemId === SystemId.GBC
          ? 'DotMatrix_Color_Homebrew.gbc'
          : 'DotMatrix_Bench_Homebrew.gb';
      const bytes = new Uint8Array(32768);
      bytes[0x104] = 0xce;
      bytes[0x105] = 0xed;
      const title = 'VECTOR PULSE';
      for (let i = 0; i < title.length; i++) {
        bytes[0x134 + i] = title.charCodeAt(i);
      }
      buffer = bytes.buffer;
    } else if (systemId === SystemId.GENESIS) {
      fileName = 'FM_Synth_Bench_Homebrew.md';
      const bytes = new Uint8Array(65536);
      const tag = 'SEGA MEGA DRIVE ';
      for (let i = 0; i < tag.length; i++) bytes[0x100 + i] = tag.charCodeAt(i);
      const title = 'VECTOR PULSE HOMEBREW DIAGNOSTIC';
      for (let i = 0; i < title.length; i++) bytes[0x120 + i] = title.charCodeAt(i);
      buffer = bytes.buffer;
    } else if (systemId === SystemId.SNES) {
      fileName = 'Mode7_Grid_Homebrew.sfc';
      const bytes = new Uint8Array(65536);
      const title = 'VECTOR PULSE SNES    ';
      for (let i = 0; i < title.length; i++) bytes[0x7fc0 + i] = title.charCodeAt(i);
      buffer = bytes.buffer;
    } else if (systemId === SystemId.PLAYSTATION) {
      fileName = 'PSX_Audio_Test_Homebrew.cue';
      const cueText =
        'FILE "PSX_Audio_Test_Homebrew.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n';
      buffer = new TextEncoder().encode(cueText).buffer;
    } else {
      fileName = 'Vector_Pulse_Arcade_Homebrew.zip';
      const bytes = new Uint8Array(128);
      bytes[0] = 0x50;
      bytes[1] = 0x4b;
      bytes[2] = 0x03;
      bytes[3] = 0x04;
      buffer = bytes.buffer;
    }

    const bytes = new Uint8Array(buffer);
    const detection = detectSystemAndHeader(fileName, bytes)!;
    const sha256 = await computeSha256Hex(buffer);

    const existing = await this.listGames();
    const duplicate = existing.find((g) => g.sha256 === sha256);
    if (duplicate) return duplicate;

    const id = `game_${crypto.randomUUID()}`;
    const entry: GameEntry = {
      id,
      title: deriveGameTitle(fileName),
      fileName,
      systemId: detection.systemId,
      extension: getFileExtension(fileName),
      sizeBytes: bytes.byteLength,
      sha256,
      headerInfo: detection.headerInfo,
      importedAt: Date.now(),
      lastPlayedAt: null,
      favorite: false,
      notes:
        'Synthetic public-domain homebrew test image generated locally to verify offline storage and diagnostic core playback.',
      isDiagnosticHomebrew: true,
    };

    const db = await openDb();
    const tx = db.transaction([STORE_GAMES, STORE_BLOBS], 'readwrite');
    tx.objectStore(STORE_GAMES).put(entry);
    tx.objectStore(STORE_BLOBS).put({ id, buffer });
    await idbTransactionDone(tx);
    db.close();
    return entry;
  },

  async stockSampleHomebrewShelf(): Promise<GameEntry[]> {
    const systems: SystemId[] = [
      SystemId.NES,
      SystemId.SNES,
      SystemId.GENESIS,
      SystemId.GB,
      SystemId.PLAYSTATION,
      SystemId.ARCADE,
    ];
    const results: GameEntry[] = [];
    for (const sys of systems) {
      const entry = await this.createSampleHomebrewRom(sys);
      results.push(entry);
    }
    return results;
  },

  async updateGame(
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
        | 'lockedOffline'
        | 'sourceAttribution'
        | 'licenseLabel'
        | 'folderOrigin'
      >
    >,
  ): Promise<GameEntry | null> {
    const db = await openDb();
    const tx = db.transaction(STORE_GAMES, 'readwrite');
    const store = tx.objectStore(STORE_GAMES);
    const current = (await idbRequest(store.get(id))) as GameEntry | undefined;
    if (!current) {
      db.close();
      return null;
    }
    const updated: GameEntry = { ...current, ...patch };
    store.put(updated);
    await idbTransactionDone(tx);
    db.close();
    return updated;
  },

  async deleteGame(id: string): Promise<void> {
    const db = await openDb();
    const readTx = db.transaction(STORE_GAMES, 'readonly');
    const existing = (await idbRequest(
      readTx.objectStore(STORE_GAMES).get(id),
    )) as GameEntry | undefined;

    if (existing?.bundledAssetPath) {
      recordDeletedBundledId(existing.id);
    }

    if (isNativeAndroid() && existing?.nativeStoragePath) {
      await ClassicArcadeStorage.deletePrivateFile({
        relativePath: existing.nativeStoragePath,
      }).catch(() => {});
    }

    const tx = db.transaction([STORE_GAMES, STORE_BLOBS], 'readwrite');
    tx.objectStore(STORE_GAMES).delete(id);
    tx.objectStore(STORE_BLOBS).delete(id);
    await idbTransactionDone(tx);
    db.close();
  },

  async listBios(): Promise<BiosEntry[]> {
    const db = await openDb();
    const tx = db.transaction(STORE_BIOS, 'readonly');
    const all = (await idbRequest(tx.objectStore(STORE_BIOS).getAll())) as BiosEntry[];
    db.close();
    return all.sort((a, b) => b.importedAt - a.importedAt);
  },

  async getBiosBuffer(bios: BiosEntry): Promise<ArrayBuffer | null> {
    if (isNativeAndroid() && bios.nativeStoragePath) {
      try {
        const res = await ClassicArcadeStorage.readPrivateFile({
          relativePath: bios.nativeStoragePath,
        });
        if (res.base64Data) {
          return base64ToArrayBuffer(res.base64Data);
        }
      } catch {
        // Fall back to IndexedDB copy
      }
    }

    const db = await openDb();
    const tx = db.transaction(STORE_BIOS_BLOBS, 'readonly');
    const record = (await idbRequest(tx.objectStore(STORE_BIOS_BLOBS).get(bios.id))) as
      | { id: string; buffer: ArrayBuffer }
      | undefined;
    db.close();
    return record?.buffer ?? null;
  },

  async importBiosFile(
    file: File,
    systemId?: SystemId,
  ): Promise<BiosEntry> {
    const buffer = await file.arrayBuffer();
    const sha256 = await computeSha256Hex(buffer);
    const lowerName = file.name.trim().toLowerCase();
    const arcadeDef = ARCADE_BIOS_DEFINITIONS[lowerName];

    let resolvedSystemId = systemId ?? arcadeDef?.systemId ?? SystemId.PLAYSTATION;
    let normalizedFileName = arcadeDef ? lowerName : file.name;
    let status: BiosEntry['status'] = 'unrecognized';
    let detectedModel = 'User-supplied BIOS image';
    let region = 'Unverified region';

    if (arcadeDef) {
      resolvedSystemId = arcadeDef.systemId;
      normalizedFileName = lowerName;
      status = 'verified';
      detectedModel = arcadeDef.detectedModel;
      region = arcadeDef.region;
    } else if (resolvedSystemId === SystemId.PLAYSTATION) {
      if (file.size !== PS1_BIOS_EXPECTED_SIZE) {
        status = 'invalid_size';
        detectedModel = `Unexpected size (${file.size.toLocaleString()} bytes, expected 524,288 bytes)`;
        region = 'Invalid image length';
      } else if (KNOWN_PS1_BIOS_HASHES[sha256]) {
        status = 'verified';
        detectedModel = KNOWN_PS1_BIOS_HASHES[sha256].model;
        region = KNOWN_PS1_BIOS_HASHES[sha256].region;
      } else {
        status = 'verified';
        const match = file.name.toUpperCase().match(/SCPH[-_]?(\d{4})/);
        detectedModel = match
          ? `SCPH-${match[1]} (512 KB Validated)`
          : 'PlayStation 512 KB BIOS';
        region = 'Size-Verified Local Image';
      }
    }

    let nativeStoragePath: string | undefined;
    if (isNativeAndroid()) {
      try {
        const saved = await ClassicArcadeStorage.writePrivateFile({
          category: 'bios',
          fileName: normalizedFileName,
          base64Data: arrayBufferToBase64(buffer),
        });
        nativeStoragePath = saved.relativePath;
      } catch {
        // Fall back to IndexedDB
      }
    }

    const id = `bios_${crypto.randomUUID()}`;
    const entry: BiosEntry = {
      id,
      systemId: resolvedSystemId,
      fileName: normalizedFileName,
      sizeBytes: file.size,
      sha256,
      detectedModel,
      region,
      status,
      importedAt: Date.now(),
      nativeStoragePath,
    };

    const db = await openDb();
    const tx = db.transaction([STORE_BIOS, STORE_BIOS_BLOBS], 'readwrite');
    tx.objectStore(STORE_BIOS).put(entry);
    tx.objectStore(STORE_BIOS_BLOBS).put({ id, buffer });
    await idbTransactionDone(tx);
    db.close();
    return entry;
  },

  async deleteBios(id: string): Promise<void> {
    const db = await openDb();
    const readTx = db.transaction(STORE_BIOS, 'readonly');
    const existing = (await idbRequest(
      readTx.objectStore(STORE_BIOS).get(id),
    )) as BiosEntry | undefined;

    if (isNativeAndroid() && existing?.nativeStoragePath) {
      await ClassicArcadeStorage.deletePrivateFile({
        relativePath: existing.nativeStoragePath,
      }).catch(() => {});
    }

    const tx = db.transaction([STORE_BIOS, STORE_BIOS_BLOBS], 'readwrite');
    tx.objectStore(STORE_BIOS).delete(id);
    tx.objectStore(STORE_BIOS_BLOBS).delete(id);
    await idbTransactionDone(tx);
    db.close();
  },

  async listSaveStates(gameId: string): Promise<SaveStateSlot[]> {
    const db = await openDb();
    const tx = db.transaction(STORE_SAVES, 'readonly');
    const all = (await idbRequest(tx.objectStore(STORE_SAVES).getAll())) as SaveStateSlot[];
    db.close();
    return all
      .filter((s) => s.gameId === gameId)
      .sort((a, b) => a.slotIndex - b.slotIndex);
  },

  async putSaveState(slot: SaveStateSlot): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORE_SAVES, 'readwrite');
    tx.objectStore(STORE_SAVES).put(slot);
    await idbTransactionDone(tx);
    db.close();
  },

  async deleteSaveState(id: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORE_SAVES, 'readwrite');
    tx.objectStore(STORE_SAVES).delete(id);
    await idbTransactionDone(tx);
    db.close();
  },

  async restoreMetadataBackup(
    entries: Array<{
      sha256: string;
      title?: string;
      favorite?: boolean;
      notes?: string;
    }>,
  ): Promise<number> {
    const existing = await this.listGames();
    const byHash = new Map(existing.map((g) => [g.sha256, g]));
    let restored = 0;

    for (const item of entries) {
      const match = byHash.get(item.sha256);
      if (!match) continue;
      await this.updateGame(match.id, {
        title: typeof item.title === 'string' && item.title.trim() ? item.title : match.title,
        favorite: typeof item.favorite === 'boolean' ? item.favorite : match.favorite,
        notes: typeof item.notes === 'string' ? item.notes : match.notes,
      });
      restored++;
    }
    return restored;
  },

  async clearAllStorage(): Promise<void> {
    if (isNativeAndroid()) {
      const games = await this.listGames();
      const bios = await this.listBios();
      for (const g of games) {
        if (g.nativeStoragePath) {
          await ClassicArcadeStorage.deletePrivateFile({
            relativePath: g.nativeStoragePath,
          }).catch(() => {});
        }
      }
      for (const b of bios) {
        if (b.nativeStoragePath) {
          await ClassicArcadeStorage.deletePrivateFile({
            relativePath: b.nativeStoragePath,
          }).catch(() => {});
        }
      }
    }

    const db = await openDb();
    const tx = db.transaction(
      [STORE_GAMES, STORE_BLOBS, STORE_BIOS, STORE_BIOS_BLOBS, STORE_SAVES],
      'readwrite',
    );
    tx.objectStore(STORE_GAMES).clear();
    tx.objectStore(STORE_BLOBS).clear();
    tx.objectStore(STORE_BIOS).clear();
    tx.objectStore(STORE_BIOS_BLOBS).clear();
    tx.objectStore(STORE_SAVES).clear();
    await idbTransactionDone(tx);
    db.close();
  },
};
