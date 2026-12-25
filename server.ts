import express from 'express';
import { unzipSync } from 'fflate';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HOMEBREW_VAULT_ROOT = path.resolve(__dirname, 'homebrew-vault');
const CORES_VAULT_ROOT = path.resolve(__dirname, 'cores-vault');
const BUNDLED_BIOS_FILES: Record<string, string> = {
  'neogeo.zip': 'NEOGEO.ZIP',
  'pgm.zip': 'PGM.ZIP',
};

const ALLOWED_WASM_CORES = new Set<string>([
  'fceumm',
  'snes9x',
  'genesis_plus_gx',
  'gambatte',
  'mgba',
  'handy',
  'mednafen_ngp',
  'mednafen_pce_fast',
  'fbalpha2012_cps1',
  'fbalpha2012_cps2',
  'fbneo',
  'mame2003_plus',
  'pcsx_rearmed',
]);

// Deduplicate parallel .js + .wasm requests for the same core so atomic writes never collide
const inFlightCoreDownloads = new Map<string, Promise<void>>();

const PORT = Number(process.env.PORT || 3000);
const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024; // 25 MB cap

// Explicit allowlist of public-domain homebrew RSS feeds on pdroms.de
const PDROMS_FEEDS: Record<
  string,
  { slug: string; label: string; systemId: string }
> = {
  SNES: {
    slug: 'super-nintendo-snes-super-famicom',
    label: 'Super Nintendo (SNES)',
    systemId: 'SNES',
  },
  NES: {
    slug: 'nintendo-nintendo-entertainment-system-nes',
    label: 'NES / Famicom',
    systemId: 'NES',
  },
  GENESIS: {
    slug: 'sega-genesis-megadrive',
    label: 'Sega Genesis / Mega Drive',
    systemId: 'GENESIS',
  },
  GB: {
    slug: 'nintendo-gameboy-gb',
    label: 'Game Boy',
    systemId: 'GB',
  },
  GBC: {
    slug: 'nintendo-gameboy-gb',
    label: 'Game Boy Color',
    systemId: 'GBC',
  },
  GAMEBOY: {
    slug: 'nintendo-gameboy-gb',
    label: 'Game Boy / Color',
    systemId: 'GB',
  },
  GBA: {
    slug: 'nintendo-gameboy-advance-gba',
    label: 'Game Boy Advance',
    systemId: 'GBA',
  },
  GAMEGEAR: {
    slug: 'sega-game-gear',
    label: 'Sega Game Gear',
    systemId: 'GAMEGEAR',
  },
  PLAYSTATION: {
    slug: 'sony-playstation-psx',
    label: 'Sony PlayStation',
    systemId: 'PLAYSTATION',
  },
};

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#039;|&#39;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&#8211;|&#8212;/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(regex);
  return match ? decodeXmlEntities(match[1]) : '';
}

function isAllowedPdromsItemUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'pdroms.de') return null;
    if (parsed.username || parsed.password || parsed.port) return null;
    if (!parsed.pathname.startsWith('/files/')) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isAllowedPdromsDownloadUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'pdroms.de') return null;
    if (parsed.username || parsed.password || parsed.port) return null;
    if (!parsed.searchParams.has('__df')) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeFilename(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/^["']|["']$/g, '')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\.\.+/g, '.')
    .trim();
  if (!cleaned || cleaned.length > 180) return fallback;
  return cleaned;
}

function parseRssItems(xml: string) {
  const items: Array<{
    title: string;
    link: string;
    description: string;
    pubDate: string;
  }> = [];

  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const description = extractTag(block, 'description');
    const pubDate = extractTag(block, 'pubDate');

    const safeLink = isAllowedPdromsItemUrl(link);
    if (!title || !safeLink) continue;

    items.push({
      title,
      link: safeLink.toString(),
      description,
      pubDate,
    });
  }

  return items;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // Strict CORS allowlist so the Android Capacitor WebView (https://localhost)
  // can reach the hosted Classic Arcade backend without opening wildcard CORS.
  const ALLOWED_ORIGINS = new Set<string>([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  if (process.env.APP_URL) {
    try {
      ALLOWED_ORIGINS.add(new URL(process.env.APP_URL).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader(
        'Access-Control-Expose-Headers',
        'X-PDRoms-Filename, X-Homebrew-Filename',
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // 0. Health & version check for Web + Android online/offline verification
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'CLASSIC ARCADE',
      version: '0.1.0-beta.1',
      endpoints: [
        '/api/health',
        '/api/pdroms/feed',
        '/api/pdroms/download',
        '/api/homebrew/fetch-url',
        '/api/emudeck/catalog',
        '/api/emudeck/file',
        '/api/cores/:fileName',
      ],
    });
  });

  // 0b. Local Libretro WebAssembly Core Server (strictly allowlisted, offline-cacheable)
  app.get('/api/cores/:fileName', async (req, res) => {
    const fileName = String(req.params.fileName || '').trim();
    const match = fileName.match(/^([a-z0-9_]+)_libretro\.(js|wasm)$/);
    if (!match || !ALLOWED_WASM_CORES.has(match[1])) {
      res.status(404).json({ error: 'Unknown or unsupported WebAssembly core binary.' });
      return;
    }

    const slug = match[1];
    const ext = match[2];
    const absPath = path.resolve(CORES_VAULT_ROOT, fileName);
    if (!absPath.startsWith(CORES_VAULT_ROOT + path.sep)) {
      res.status(400).json({ error: 'Invalid core path.' });
      return;
    }

    // If core file is missing on disk, fetch & unpack the verified v1.22.2 Emscripten archive on demand
    // Deduplicate concurrent .js + .wasm requests per slug and write atomically via temp file + rename
    if (!fs.existsSync(absPath)) {
      let downloadPromise = inFlightCoreDownloads.get(slug);
      if (!downloadPromise) {
        downloadPromise = (async () => {
          try {
            fs.mkdirSync(CORES_VAULT_ROOT, { recursive: true });
            const zipUrl = `https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch/${slug}_libretro.zip`;
            const upstream = await fetch(zipUrl, {
              headers: { 'User-Agent': BROWSER_UA },
              signal: AbortSignal.timeout(25000),
            });
            if (upstream.ok) {
              const zipBytes = new Uint8Array(await upstream.arrayBuffer());
              const unpacked = unzipSync(zipBytes);
              for (const [entryName, data] of Object.entries(unpacked)) {
                const base = entryName.split('/').pop() || '';
                if (base === `${slug}_libretro.js` || base === `${slug}_libretro.wasm`) {
                  const target = path.resolve(CORES_VAULT_ROOT, base);
                  if (target.startsWith(CORES_VAULT_ROOT + path.sep)) {
                    const tmpPath = `${target}.tmp.${process.pid}.${Date.now()}`;
                    fs.writeFileSync(tmpPath, Buffer.from(data));
                    fs.renameSync(tmpPath, target);
                  }
                }
              }
            }
          } catch {
            // Fall through to 404 check below
          } finally {
            inFlightCoreDownloads.delete(slug);
          }
        })();
        inFlightCoreDownloads.set(slug, downloadPromise);
      }
      await downloadPromise;
    }

    if (!fs.existsSync(absPath)) {
      res.status(404).json({
        error: `Core binary ${fileName} is not currently available offline.`,
      });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Type',
      ext === 'wasm' ? 'application/wasm' : 'application/javascript; charset=utf-8',
    );
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(absPath);
  });

  // 1. Live PDRoms public-domain homebrew RSS feed proxy (strictly allowlisted)
  app.get('/api/pdroms/feed', async (req, res) => {
    const key = String(req.query.system || 'SNES').toUpperCase();
    const feedDef = PDROMS_FEEDS[key];
    if (!feedDef) {
      res.status(400).json({ error: 'Unsupported system feed key.' });
      return;
    }

    const feedUrl = `https://pdroms.de/rss/files/${feedDef.slug}/`;
    try {
      const upstream = await fetch(feedUrl, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/rss+xml, application/xml, text/xml;q=0.9',
        },
        signal: AbortSignal.timeout(10000),
      });

      if (!upstream.ok) {
        res
          .status(502)
          .json({ error: `PDRoms feed returned status ${upstream.status}.` });
        return;
      }

      const xml = await upstream.text();
      const rawItems = parseRssItems(xml);

      // Filter out unrelated-platform fallback items and deduplicate by normalized title
      const systemPlatformPatterns: Record<string, RegExp> = {
        SNES: /\b(super nintendo|snes|super famicom)\b/i,
        NES: /\b(nintendo entertainment system|nes|famicom)\b/i,
        GENESIS: /\b(mega drive|genesis|megadrive)\b/i,
        GB: /\b(game ?boy|gb)\b/i,
        GBC: /\b(game ?boy|gbc)\b/i,
        GBA: /\b(game ?boy advance|gba)\b/i,
        GAMEGEAR: /\b(game ?gear|gg)\b/i,
        PLAYSTATION: /\b(playstation|psx|ps1)\b/i,
      };
      const expectedPattern = systemPlatformPatterns[feedDef.systemId];
      const seenTitles = new Set<string>();
      const items = rawItems.filter((item) => {
        const parenMatch = item.title.match(/\(([^()]+)\)\s*$/);
        if (parenMatch && expectedPattern && !expectedPattern.test(parenMatch[1])) {
          return false;
        }
        const normKey = item.title
          .replace(/\s*\([^)]*\)\s*$/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '');
        if (!normKey || seenTitles.has(normKey)) return false;
        seenTitles.add(normKey);
        return true;
      });

      res.json({
        feedKey: key,
        systemId: feedDef.systemId,
        label: feedDef.label,
        feedUrl,
        items,
      });
    } catch {
      res
        .status(502)
        .json({ error: 'Unable to reach pdroms.de RSS feed right now.' });
    }
  });

  // 2. Secure PDRoms homebrew archive resolver & download proxy
  app.get('/api/pdroms/download', async (req, res) => {
    const rawItemUrl = String(req.query.itemUrl || '');
    const verifiedItemUrl = isAllowedPdromsItemUrl(rawItemUrl);
    if (!verifiedItemUrl) {
      res.status(400).json({ error: 'Invalid PDRoms item URL.' });
      return;
    }

    try {
      const pageRes = await fetch(verifiedItemUrl.toString(), {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });

      if (!pageRes.ok) {
        res
          .status(502)
          .json({ error: `Could not load PDRoms item page (${pageRes.status}).` });
        return;
      }

      const html = await pageRes.text();

      // Extract download URL from JSON-LD or download-btn anchor strictly on pdroms.de
      const jsonLdMatch = html.match(
        /"downloadUrl"\s*:\s*"(https:\/\/pdroms\.de\/\?__df=[A-Za-z0-9_-]+)"/,
      );
      const anchorMatch = html.match(
        /href="(https:\/\/pdroms\.de\/\?__df=[A-Za-z0-9_-]+)"/,
      );
      const rawDownloadUrl = jsonLdMatch?.[1] || anchorMatch?.[1] || '';
      const verifiedDownloadUrl = isAllowedPdromsDownloadUrl(rawDownloadUrl);

      if (!verifiedDownloadUrl) {
        res.status(404).json({
          error:
            'No direct homebrew archive download link was found on this PDRoms page.',
        });
        return;
      }

      const fileRes = await fetch(verifiedDownloadUrl.toString(), {
        headers: {
          'User-Agent': BROWSER_UA,
          Referer: verifiedItemUrl.toString(),
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });

      if (!fileRes.ok) {
        res.status(502).json({
          error: `PDRoms file download returned status ${fileRes.status}.`,
        });
        return;
      }

      const declaredLength = Number(fileRes.headers.get('content-length') || 0);
      if (declaredLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'Archive exceeds the 25 MB browser offline import limit.',
        });
        return;
      }

      const arrayBuffer = await fileRes.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'Archive exceeds the 25 MB browser offline import limit.',
        });
        return;
      }

      const disposition = fileRes.headers.get('content-disposition') || '';
      const fileMatch = disposition.match(/filename\*?=(?:UTF-8'')?([^;]+)/i);
      const slugFallback =
        verifiedItemUrl.pathname.split('/').filter(Boolean).pop() || 'homebrew';
      const safeName = sanitizeFilename(
        fileMatch ? decodeURIComponent(fileMatch[1].trim()) : `${slugFallback}.zip`,
        `${slugFallback}.zip`,
      );

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-PDRoms-Filename', safeName);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(arrayBuffer));
    } catch {
      res
        .status(502)
        .json({ error: 'Failed to retrieve homebrew archive from pdroms.de.' });
    }
  });

  // 3. Direct-URL public homebrew ROM importer (strict HTTPS host allowlist + redirect check)
  const ALLOWED_DIRECT_HOSTS = new Set([
    'pdroms.de',
    'raw.githubusercontent.com',
    'github.com',
    'codeload.github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
    'hh.gbdev.io',
    'mamedev.org',
    'www.mamedev.org',
  ]);

  const parseAllowedDirectUrl = (raw: string): URL | null => {
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== 'https:') return null;
      if (u.username || u.password || u.port) return null;
      const host = u.hostname.toLowerCase();
      if (!ALLOWED_DIRECT_HOSTS.has(host)) return null;
      return u;
    } catch {
      return null;
    }
  };

  app.get('/api/homebrew/fetch-url', async (req, res) => {
    const rawUrl = String(req.query.url || '');
    let currentUrl = parseAllowedDirectUrl(rawUrl);
    if (!currentUrl) {
      res.status(400).json({
        error:
          'Only HTTPS URLs from supported homebrew hosts (pdroms.de, github.com, raw.githubusercontent.com, codeload.github.com, hh.gbdev.io, mamedev.org) are permitted.',
      });
      return;
    }

    try {
      let fileRes: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const candidate = await fetch(currentUrl.toString(), {
          headers: { 'User-Agent': BROWSER_UA },
          redirect: 'manual',
          signal: AbortSignal.timeout(20000),
        });

        if (
          candidate.status >= 300 &&
          candidate.status < 400 &&
          candidate.headers.get('location')
        ) {
          const nextRaw = new URL(
            candidate.headers.get('location')!,
            currentUrl,
          ).toString();
          const nextAllowed = parseAllowedDirectUrl(nextRaw);
          if (!nextAllowed) {
            res.status(400).json({
              error: 'Redirect pointed to a host outside the homebrew allowlist.',
            });
            return;
          }
          currentUrl = nextAllowed;
          continue;
        }

        fileRes = candidate;
        break;
      }

      if (!fileRes || !fileRes.ok) {
        res.status(502).json({
          error: `Remote server returned status ${fileRes?.status ?? 'redirect error'}.`,
        });
        return;
      }

      const declaredLength = Number(fileRes.headers.get('content-length') || 0);
      if (declaredLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'File exceeds the 25 MB browser offline import limit.',
        });
        return;
      }

      const arrayBuffer = await fileRes.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'File exceeds the 25 MB browser offline import limit.',
        });
        return;
      }

      const disposition = fileRes.headers.get('content-disposition') || '';
      const dispMatch = disposition.match(/filename\*?=(?:UTF-8'')?([^;]+)/i);
      const pathTail =
        currentUrl.pathname.split('/').filter(Boolean).pop() || 'homebrew.zip';
      const safeName = sanitizeFilename(
        dispMatch ? decodeURIComponent(dispMatch[1].trim()) : pathTail,
        'homebrew.zip',
      );

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-PDRoms-Filename', safeName);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(arrayBuffer));
    } catch {
      res.status(502).json({
        error: 'Unable to fetch the requested homebrew file.',
      });
    }
  });

  // 4. EmuDeck Public-Domain Homebrew Pack (EmuDeck/emudeck-homebrew)
  const EMUDECK_FOLDERS: Record<
    string,
    { label: string; systemId: string }
  > = {
    snes: { label: 'SNES', systemId: 'SNES' },
    nes: { label: 'NES', systemId: 'NES' },
    genesis: { label: 'Genesis', systemId: 'GENESIS' },
    gb: { label: 'Game Boy', systemId: 'GB' },
    gbc: { label: 'GBC', systemId: 'GBC' },
    gba: { label: 'GBA', systemId: 'GBA' },
    mastersystem: { label: 'Master System', systemId: 'GENESIS' },
    gamegear: { label: 'Game Gear', systemId: 'GAMEGEAR' },
    mame: { label: 'MAME Arcade', systemId: 'MAME' },
  };

  interface EmuDeckItem {
    id: string;
    title: string;
    fileName: string;
    folder: string;
    folderLabel: string;
    systemId: string;
    sizeBytes: number;
    romPath: string;
    artworkPath: string | null;
    screenshotPath: string | null;
    sha256?: string;
    license?: string;
    sourceAttribution?: string;
  }

  interface LocalVaultManifest {
    sourceRepo: string;
    sourceBranch: string;
    count: number;
    items: EmuDeckItem[];
  }

  function readLocalHomebrewVault(): {
    items: EmuDeckItem[];
    localPaths: Set<string>;
    sourceRepo: string;
    sourceBranch: string;
  } {
    const manifestPath = path.join(HOMEBREW_VAULT_ROOT, 'manifest.json');
    const localPaths = new Set<string>();
    if (!fs.existsSync(manifestPath)) {
      return {
        items: [],
        localPaths,
        sourceRepo: 'daveanthony315/THDRRetrocade1',
        sourceBranch: 'daveanthony315-patch-1',
      };
    }

    try {
      const parsed = JSON.parse(
        fs.readFileSync(manifestPath, 'utf8'),
      ) as LocalVaultManifest;
      const verifiedItems: EmuDeckItem[] = [];
      const seenVaultKeys = new Set<string>();
      const seenVaultHashes = new Set<string>();
      for (const item of parsed.items || []) {
        const romAbs = path.resolve(HOMEBREW_VAULT_ROOT, item.romPath);
        if (
          !romAbs.startsWith(HOMEBREW_VAULT_ROOT + path.sep) ||
          !fs.existsSync(romAbs)
        ) {
          continue;
        }
        const dedupTitleKey = `${item.systemId}::${item.title
          .toLowerCase()
          .replace(/\s*\([^)]*\)/g, ' ')
          .replace(/[^a-z0-9]+/g, '')}`;
        if (
          (item.sha256 && seenVaultHashes.has(item.sha256)) ||
          seenVaultKeys.has(dedupTitleKey)
        ) {
          continue;
        }
        if (item.sha256) seenVaultHashes.add(item.sha256);
        seenVaultKeys.add(dedupTitleKey);

        localPaths.add(item.romPath);
        let artPath: string | null = null;
        if (item.artworkPath) {
          const artAbs = path.resolve(HOMEBREW_VAULT_ROOT, item.artworkPath);
          if (
            artAbs.startsWith(HOMEBREW_VAULT_ROOT + path.sep) &&
            fs.existsSync(artAbs)
          ) {
            artPath = item.artworkPath;
            localPaths.add(item.artworkPath);
          }
        }
        verifiedItems.push({
          ...item,
          artworkPath: artPath,
          screenshotPath: artPath,
        });
      }
      return {
        items: verifiedItems,
        localPaths,
        sourceRepo: parsed.sourceRepo || 'daveanthony315/THDRRetrocade1',
        sourceBranch: parsed.sourceBranch || 'daveanthony315-patch-1',
      };
    } catch {
      return {
        items: [],
        localPaths,
        sourceRepo: 'daveanthony315/THDRRetrocade1',
        sourceBranch: 'daveanthony315-patch-1',
      };
    }
  }

  const EMUDECK_CACHE_TTL_MS = 10 * 60 * 1000;
  let emuDeckCache: {
    fetchedAt: number;
    items: EmuDeckItem[];
    allowedPaths: Set<string>;
    localPaths: Set<string>;
    sourceRepo: string;
  } | null = null;

  const normalizeMediaKey = (raw: string): string =>
    raw
      .replace(/\.(zip|png|jpg|jpeg|nes|sfc|smc|sms|gg|md|gb|gbc|gba)$/i, '')
      .replace(/\.(nes|sfc|smc|sms|gg|md|gb|gbc|gba)$/i, '')
      .replace(/\([^)]*\)/g, ' ')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');

  const cleanEmuDeckTitle = (fileName: string): string =>
    fileName
      .replace(/\.zip$/i, '')
      .replace(/\.(nes|sms|gg|sfc|smc|md|gb|gbc|gba)$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  async function loadEmuDeckCatalog(forceRefresh = false) {
    if (
      !forceRefresh &&
      emuDeckCache &&
      Date.now() - emuDeckCache.fetchedAt < EMUDECK_CACHE_TTL_MS
    ) {
      return emuDeckCache;
    }

    // 1. Always load pulled local repository homebrew ROMs first (offline-safe & instant)
    const localVault = readLocalHomebrewVault();
    const allowedPaths = new Set<string>(localVault.localPaths);
    const localItems = localVault.items.map((item) => ({ ...item }));
    const itemsByKey = new Map<string, EmuDeckItem>();
    for (const item of localItems) {
      itemsByKey.set(`${item.folder}:${normalizeMediaKey(item.fileName)}`, item);
    }

    // 2. Best-effort enrich with upstream EmuDeck cover artwork (graceful offline fallback)
    try {
      const upstream = await fetch(
        'https://api.github.com/repos/EmuDeck/emudeck-homebrew/git/trees/main?recursive=1',
        {
          headers: {
            'User-Agent': BROWSER_UA,
            Accept: 'application/vnd.github+json',
          },
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        },
      );

      if (upstream.ok) {
        const json = (await upstream.json()) as {
          tree?: Array<{ path: string; type: string; size?: number }>;
        };
        const blobs = (json.tree || []).filter((t) => t.type === 'blob');

        const mediaByFolder = new Map<
          string,
          {
            miximages: Array<{ path: string; key: string }>;
            titlescreens: Array<{ path: string; key: string }>;
            screenshots: Array<{ path: string; key: string }>;
            folderFallback: string | null;
          }
        >();

        const ensureBucket = (folder: string) => {
          let b = mediaByFolder.get(folder);
          if (!b) {
            b = {
              miximages: [],
              titlescreens: [],
              screenshots: [],
              folderFallback: null,
            };
            mediaByFolder.set(folder, b);
          }
          return b;
        };

        for (const blob of blobs) {
          if (
            blob.path.startsWith('downloaded_media/') &&
            /\.(png|jpg|jpeg)$/i.test(blob.path)
          ) {
            const parts = blob.path.split('/');
            const folder = parts[1];
            const kind = parts[2];
            if (!EMUDECK_FOLDERS[folder]) continue;
            allowedPaths.add(blob.path);
            const bucket = ensureBucket(folder);
            const base = parts[parts.length - 1];
            if (
              parts.length === 4 &&
              kind === 'miximages' &&
              /^homebrew\.png$/i.test(base)
            ) {
              bucket.folderFallback = blob.path;
            } else if (parts.length >= 5) {
              const entry = { path: blob.path, key: normalizeMediaKey(base) };
              if (kind === 'miximages') bucket.miximages.push(entry);
              else if (kind === 'titlescreens') bucket.titlescreens.push(entry);
              else if (kind === 'screenshots') bucket.screenshots.push(entry);
            }
          }
        }

        const matchMedia = (
          list: Array<{ path: string; key: string }>,
          romKey: string,
        ): string | null => {
          if (!romKey || list.length === 0) return null;
          const exact = list.find((m) => m.key === romKey);
          if (exact) return exact.path;
          const prefix = list.find(
            (m) =>
              (m.key.length >= 4 && romKey.startsWith(m.key)) ||
              (romKey.length >= 4 && m.key.startsWith(romKey)),
          );
          return prefix ? prefix.path : null;
        };

        // Enrich pulled local items with matching miximage/boxart when no local PNG exists
        for (const item of localItems) {
          const romKey = normalizeMediaKey(item.fileName);
          const bucket = mediaByFolder.get(item.folder);
          if (!bucket) continue;
          const mix = matchMedia(bucket.miximages, romKey);
          const titleImg = matchMedia(bucket.titlescreens, romKey);
          const screenImg = matchMedia(bucket.screenshots, romKey);
          if (!item.artworkPath) {
            item.artworkPath =
              mix || titleImg || screenImg || bucket.folderFallback || null;
          }
          if (!item.screenshotPath) {
            item.screenshotPath = screenImg || titleImg || item.artworkPath;
          }
        }

        // If local vault is empty, fall back to upstream ROM entries
        if (localItems.length === 0) {
          for (const blob of blobs) {
            const slashIdx = blob.path.indexOf('/');
            if (slashIdx <= 0) continue;
            const folder = blob.path.slice(0, slashIdx);
            const rest = blob.path.slice(slashIdx + 1);
            const folderDef = EMUDECK_FOLDERS[folder];
            if (
              !folderDef ||
              rest.includes('/') ||
              !rest.toLowerCase().endsWith('.zip')
            ) {
              continue;
            }
            const key = `${folder}:${normalizeMediaKey(rest)}`;
            if (itemsByKey.has(key)) continue;
            allowedPaths.add(blob.path);
            const romKey = normalizeMediaKey(rest);
            const bucket = mediaByFolder.get(folder);
            const mix = bucket ? matchMedia(bucket.miximages, romKey) : null;
            const titleImg = bucket
              ? matchMedia(bucket.titlescreens, romKey)
              : null;
            const screenImg = bucket
              ? matchMedia(bucket.screenshots, romKey)
              : null;

            const item: EmuDeckItem = {
              id: blob.path,
              title: cleanEmuDeckTitle(rest),
              fileName: rest,
              folder,
              folderLabel: folderDef.label,
              systemId: folderDef.systemId,
              sizeBytes: blob.size ?? 0,
              romPath: blob.path,
              artworkPath:
                mix || titleImg || screenImg || bucket?.folderFallback || null,
              screenshotPath: screenImg || titleImg || null,
            };
            localItems.push(item);
            itemsByKey.set(key, item);
          }
        }
      }
    } catch {
      // Offline or GitHub rate-limited — serve local pulled repository ROMs seamlessly
    }

    if (localItems.length === 0) {
      throw new Error('No homebrew ROMs available locally or upstream.');
    }

    localItems.sort((a, b) => a.title.localeCompare(b.title));
    emuDeckCache = {
      fetchedAt: Date.now(),
      items: localItems,
      allowedPaths,
      localPaths: localVault.localPaths,
      sourceRepo:
        localVault.items.length > 0
          ? `${localVault.sourceRepo} (${localVault.sourceBranch})`
          : 'EmuDeck/emudeck-homebrew',
    };
    return emuDeckCache;
  }

  app.get('/api/emudeck/catalog', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const data = await loadEmuDeckCatalog(refresh);
      res.json({
        repo: data.sourceRepo,
        archiveUrl:
          'https://github.com/daveanthony315/THDRRetrocade1/tree/daveanthony315-patch-1',
        count: data.items.length,
        items: data.items,
      });
    } catch {
      res.status(502).json({
        error: 'Unable to load the Homebrew ROM catalog right now.',
      });
    }
  });

  app.get('/api/emudeck/file', async (req, res) => {
    const rawPath = String(req.query.path || '').trim();
    if (
      !rawPath ||
      rawPath.length > 260 ||
      rawPath.startsWith('/') ||
      rawPath.includes('..') ||
      rawPath.includes('\\')
    ) {
      res.status(400).json({ error: 'Invalid Homebrew file path.' });
      return;
    }

    try {
      const catalog = await loadEmuDeckCatalog(false);

      // 1. Serve directly from pulled local homebrew-vault if allowlisted
      if (catalog.localPaths.has(rawPath)) {
        const absPath = path.resolve(HOMEBREW_VAULT_ROOT, rawPath);
        if (
          !absPath.startsWith(HOMEBREW_VAULT_ROOT + path.sep) ||
          !fs.existsSync(absPath)
        ) {
          res.status(404).json({ error: 'Local homebrew file not found.' });
          return;
        }
        const buf = fs.readFileSync(absPath);
        const lower = rawPath.toLowerCase();
        const baseName = rawPath.split('/').pop() || 'homebrew.zip';
        const safeName = sanitizeFilename(baseName, 'homebrew.zip');

        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (lower.endsWith('.png')) {
          res.setHeader('Content-Type', 'image/png');
          res.setHeader('Cache-Control', 'public, max-age=3600');
        } else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
          res.setHeader('Content-Type', 'image/jpeg');
          res.setHeader('Cache-Control', 'public, max-age=3600');
        } else {
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('X-Homebrew-Filename', safeName);
          res.setHeader('Cache-Control', 'no-store');
        }
        res.send(buf);
        return;
      }

      if (!catalog.allowedPaths.has(rawPath)) {
        res.status(404).json({ error: 'File is not in the Homebrew pack.' });
        return;
      }

      const encodedPath = rawPath
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const rawUrl = `https://raw.githubusercontent.com/EmuDeck/emudeck-homebrew/main/${encodedPath}`;

      const fileRes = await fetch(rawUrl, {
        headers: { 'User-Agent': BROWSER_UA },
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });

      if (!fileRes.ok) {
        res
          .status(502)
          .json({ error: `GitHub raw download returned status ${fileRes.status}.` });
        return;
      }

      const declaredLength = Number(fileRes.headers.get('content-length') || 0);
      if (declaredLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'File exceeds the 25 MB offline import limit.',
        });
        return;
      }

      const arrayBuffer = await fileRes.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'File exceeds the 25 MB offline import limit.',
        });
        return;
      }

      const lower = rawPath.toLowerCase();
      const baseName = rawPath.split('/').pop() || 'homebrew.zip';
      const safeName = sanitizeFilename(baseName, 'homebrew.zip');

      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (lower.endsWith('.png')) {
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=3600');
      } else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=3600');
      } else {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('X-Homebrew-Filename', safeName);
        res.setHeader('Cache-Control', 'no-store');
      }

      res.send(Buffer.from(arrayBuffer));
    } catch {
      res.status(502).json({
        error: 'Unable to retrieve file from Homebrew repository.',
      });
    }
  });

  // Serve the local read-only legal homebrew-vault in dev & production so
  // preinstalled bundled ROMs and cover artwork resolve uniformly across Web and APK.
  if (fs.existsSync(HOMEBREW_VAULT_ROOT)) {
    app.use('/homebrew-vault', express.static(HOMEBREW_VAULT_ROOT, { maxAge: '1h' }));
    app.use('/homebrew-vault', (_req, res) => {
      res.status(404).json({ error: 'Bundled homebrew asset not found.' });
    });
  }

  // Serve bundled arcade system BIOS archives (normalized lowercase URL -> repo root file)
  app.get('/bios/:fileName', (req, res) => {
    const requested = String(req.params.fileName || '').trim().toLowerCase();
    const mappedName = BUNDLED_BIOS_FILES[requested];
    if (!mappedName) {
      res.status(404).json({ error: 'Bundled BIOS archive not found.' });
      return;
    }
    const candidateLower = path.resolve(__dirname, requested);
    const candidateUpper = path.resolve(__dirname, mappedName);
    const absPath = fs.existsSync(candidateLower)
      ? candidateLower
      : fs.existsSync(candidateUpper)
        ? candidateUpper
        : null;
    if (!absPath) {
      res.status(404).json({ error: 'Bundled BIOS archive not present on disk.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(absPath);
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
      },
      plugins: disableHmr
        ? [
            {
              name: 'silence-disabled-hmr-client',
              enforce: 'post',
              transform(code, id) {
                if (id.includes('vite/dist/client/client.mjs')) {
                  return code
                    .replace(
                      'transport.connect(createHMRHandler(handleMessage));',
                      '/* HMR disabled via DISABLE_HMR=true */',
                    )
                    .replace(
                      'else throw new SendBeforeConnectError("send was called before connect");',
                      'else return;',
                    )
                    .replace(
                      'else throw new SendBeforeConnectError("invoke was called before connect");',
                      'else return undefined;',
                    );
                }
                if (id.includes('pwa-entry-point-loaded')) {
                  return code.replace(
                    "import.meta.hot.send('vite-pwa-plugin:dev-ready');",
                    '/* PWA dev HMR send skipped while DISABLE_HMR=true */',
                  );
                }
                return null;
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Classic Arcade server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
