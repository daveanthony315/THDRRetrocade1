import express from 'express';
import { unzipSync } from 'fflate';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  isPathInsideAllowedRoots,
  listMountedDrives,
  scanDriveForRoms,
} from './src/server/usbDriveScanner.ts';
import { buildCubegmTestFolderFromExtracted } from './src/server/cubegmExporter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Keep on-demand WASM core cache in persistent AppData on Windows 11 desktop, or OS temp on web
const CORES_CACHE_ROOT = process.env.THDR_CORES_DIR
  ? path.resolve(process.env.THDR_CORES_DIR)
  : path.join(os.tmpdir(), 'thdr-retrocade-cores');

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

// Verified freeware public-domain arcade titles hosted on mamedev.org (streamed online on demand)
const MAMEDEV_FREEWARE_ROMS: ReadonlyArray<{
  slug: string;
  title: string;
  url: string;
  sizeBytes: number;
}> = [
  { slug: 'robby', title: 'Robby Roto', url: 'https://www.mamedev.org/roms/robby/robby.zip', sizeBytes: 24576 },
  { slug: 'gridlee', title: 'Gridlee', url: 'https://www.mamedev.org/roms/gridlee/gridlee.zip', sizeBytes: 32768 },
  { slug: 'polyplay', title: 'Poly-Play', url: 'https://www.mamedev.org/roms/polyplay/polyplay.zip', sizeBytes: 24576 },
  { slug: 'carpolo', title: 'Car Polo', url: 'https://www.mamedev.org/roms/carpolo/carpolo.zip', sizeBytes: 8192 },
  { slug: 'crash', title: 'Crash', url: 'https://www.mamedev.org/roms/crash/crash.zip', sizeBytes: 8192 },
  { slug: 'ripcord', title: 'Rip Cord', url: 'https://www.mamedev.org/roms/ripcord/ripcord.zip', sizeBytes: 8192 },
  { slug: 'fireone', title: 'Fire One', url: 'https://www.mamedev.org/roms/fireone/fireone.zip', sizeBytes: 12288 },
  { slug: 'starfire', title: 'Star Fire', url: 'https://www.mamedev.org/roms/starfire/starfire.zip', sizeBytes: 16384 },
  { slug: 'sidetrac', title: 'Side Trak', url: 'https://www.mamedev.org/roms/sidetrac/sidetrac.zip', sizeBytes: 8192 },
  { slug: 'spectar', title: 'Spectar', url: 'https://www.mamedev.org/roms/spectar/spectar.zip', sizeBytes: 12288 },
  { slug: 'targ', title: 'Targ', url: 'https://www.mamedev.org/roms/targ/targ.zip', sizeBytes: 8192 },
  { slug: 'teetert', title: 'Teeter Torture', url: 'https://www.mamedev.org/roms/teetert/teetert.zip', sizeBytes: 8192 },
  { slug: 'fax', title: 'FAX', url: 'https://www.mamedev.org/roms/fax/fax.zip', sizeBytes: 32768 },
];

const MAMEDEV_URL_BY_PATH = new Map<string, { url: string; fileName: string }>(
  MAMEDEV_FREEWARE_ROMS.map((r) => [
    `mame/${r.slug}.zip`,
    { url: r.url, fileName: `${r.slug}.zip` },
  ]),
);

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
  app.use(express.json({ limit: '2mb' }));

  const allowedDriveRoots = new Set<string>();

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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader(
        'Access-Control-Expose-Headers',
        'X-PDRoms-Filename, X-Homebrew-Filename, X-Drive-Filename',
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // 0. Health & version check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'CLASSIC ARCADE',
      mode: process.env.THDR_DESKTOP === '1' ? 'desktop' : 'online',
      platform: process.platform,
      usbDriveSupport: true,
      version: '0.1.0-beta.1',
      endpoints: [
        '/api/health',
        '/api/drives',
        '/api/drives/scan',
        '/api/drives/file',
        '/api/pdroms/feed',
        '/api/pdroms/download',
        '/api/homebrew/fetch-url',
        '/api/emudeck/catalog',
        '/api/emudeck/file',
        '/api/cores/:fileName',
      ],
    });
  });

  // 0a. Windows 11 / PC External USB Gaming Hard Drive enumeration, scanning, and direct streaming
  app.get('/api/drives', async (_req, res) => {
    try {
      const drives = await listMountedDrives();
      for (const d of drives) {
        allowedDriveRoots.add(path.resolve(d.rootPath));
      }
      res.json({
        platform: process.platform,
        drives,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to enumerate storage drives.',
      });
    }
  });

  app.post('/api/drives/scan', (req, res) => {
    const rawRoot = String(req.body?.rootPath || '').trim();
    const driveLabel = typeof req.body?.driveLabel === 'string' ? req.body.driveLabel.trim() : undefined;
    const maxFiles = Math.min(Math.max(Number(req.body?.maxFiles) || 4000, 100), 10000);

    if (!rawRoot) {
      res.status(400).json({ error: 'Provide a drive root or ROM folder path to scan (e.g. E:\\ROMs).' });
      return;
    }

    try {
      const result = scanDriveForRoms(rawRoot, { driveLabel, maxFiles });
      allowedDriveRoots.add(path.resolve(result.rootPath));
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to scan the requested drive folder.',
      });
    }
  });

  app.get('/api/drives/file', (req, res) => {
    const rawPath = String(req.query.path || '').trim();
    if (!rawPath) {
      res.status(400).json({ error: 'Missing path parameter.' });
      return;
    }

    const safePath = isPathInsideAllowedRoots(rawPath, allowedDriveRoots);
    if (!safePath) {
      res.status(403).json({
        error: 'Path is outside scanned USB drive folders. Rescan your USB drive to authorize access.',
      });
      return;
    }

    try {
      const stat = fs.statSync(safePath);
      if (!stat.isFile()) {
        res.status(404).json({ error: 'ROM file not found on USB drive.' });
        return;
      }
      const fileName = sanitizeFilename(path.basename(safePath), 'rom.bin');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Drive-Filename', fileName);
      res.setHeader('Cache-Control', 'no-store');
      fs.createReadStream(safePath).pipe(res);
    } catch {
      res.status(404).json({ error: 'Unable to read ROM file from USB drive.' });
    }
  });

  app.post('/api/cubegm/export-test', (req, res) => {
    const sourceBackupDir = String(req.body?.sourceBackupDir || '').trim();
    const outputDir = String(req.body?.outputDir || '').trim();
    const romsPerSystem = Math.min(Math.max(Number(req.body?.romsPerSystem) || 5, 1), 25);
    const systems = Array.isArray(req.body?.systems)
      ? req.body.systems.map((s: unknown) => String(s)).filter(Boolean)
      : undefined;

    if (!sourceBackupDir || !outputDir) {
      res.status(400).json({
        error: 'Provide both sourceBackupDir (extracted retrobak folder) and outputDir (test SD destination).',
      });
      return;
    }

    try {
      const result = buildCubegmTestFolderFromExtracted(sourceBackupDir, outputDir, {
        romsPerSystem,
        systems,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to export CUBEGM TV test SD build.',
      });
    }
  });

  // 0b. On-demand Libretro WebAssembly Core Streamer (strictly allowlisted, cached only in OS /tmp)
  app.get('/api/cores/:fileName', async (req, res) => {
    const fileName = String(req.params.fileName || '').trim();
    const match = fileName.match(/^([a-z0-9_]+)_libretro\.(js|wasm)$/);
    if (!match || !ALLOWED_WASM_CORES.has(match[1])) {
      res.status(404).json({ error: 'Unknown or unsupported WebAssembly core binary.' });
      return;
    }

    const slug = match[1];
    const ext = match[2];
    const absPath = path.resolve(CORES_CACHE_ROOT, fileName);
    if (!absPath.startsWith(CORES_CACHE_ROOT + path.sep)) {
      res.status(400).json({ error: 'Invalid core path.' });
      return;
    }

    if (!fs.existsSync(absPath)) {
      let downloadPromise = inFlightCoreDownloads.get(slug);
      if (!downloadPromise) {
        downloadPromise = (async () => {
          try {
            fs.mkdirSync(CORES_CACHE_ROOT, { recursive: true });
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
                  const target = path.resolve(CORES_CACHE_ROOT, base);
                  if (target.startsWith(CORES_CACHE_ROOT + path.sep)) {
                    const tmpPath = `${target}.tmp.${process.pid}.${Date.now()}`;
                    fs.writeFileSync(tmpPath, Buffer.from(data));
                    fs.renameSync(tmpPath, target);
                  }
                }
              }
            }
          } catch {
            // Fall through to 502 check below
          } finally {
            inFlightCoreDownloads.delete(slug);
          }
        })();
        inFlightCoreDownloads.set(slug, downloadPromise);
      }
      await downloadPromise;
    }

    if (!fs.existsSync(absPath)) {
      res.status(502).json({
        error: `Unable to stream core binary ${fileName} from CDN right now.`,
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

  // 2. Secure PDRoms homebrew archive resolver & online stream proxy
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
          error: 'Archive exceeds the 25 MB online streaming limit.',
        });
        return;
      }

      const arrayBuffer = await fileRes.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'Archive exceeds the 25 MB online streaming limit.',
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

  // 3. Direct-URL public homebrew ROM streamer (strict HTTPS host allowlist + redirect check)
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
          error: 'File exceeds the 25 MB online streaming limit.',
        });
        return;
      }

      const arrayBuffer = await fileRes.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'File exceeds the 25 MB online streaming limit.',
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

  // 4. Online Public-Domain Homebrew Catalog (EmuDeck/emudeck-homebrew + MAMEdev freeware)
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
    license?: string;
    sourceAttribution?: string;
  }

  const EMUDECK_CACHE_TTL_MS = 30 * 60 * 1000;
  let emuDeckCache: {
    fetchedAt: number;
    items: EmuDeckItem[];
    allowedPaths: Set<string>;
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

    const items: EmuDeckItem[] = [];
    const allowedPaths = new Set<string>();
    const itemsByKey = new Map<string, EmuDeckItem>();

    // 1. Live EmuDeck public-domain homebrew tree from GitHub (streamed online, zero local disk bloat)
    try {
      const upstream = await fetch(
        'https://api.github.com/repos/EmuDeck/emudeck-homebrew/git/trees/main?recursive=1',
        {
          headers: {
            'User-Agent': BROWSER_UA,
            Accept: 'application/vnd.github+json',
          },
          redirect: 'manual',
          signal: AbortSignal.timeout(10000),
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
          const key = `${folderDef.systemId}:${normalizeMediaKey(rest)}`;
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
            license: 'Public Domain / Open-Source Homebrew',
            sourceAttribution: 'EmuDeck/emudeck-homebrew (Online)',
          };
          items.push(item);
          itemsByKey.set(key, item);
        }
      }
    } catch {
      // If GitHub API is momentarily unreachable, return cached catalog if available
      if (emuDeckCache) {
        return emuDeckCache;
      }
    }

    // 2. Append verified MAMEdev freeware arcade titles (streamed on demand from mamedev.org)
    for (const mame of MAMEDEV_FREEWARE_ROMS) {
      const romPath = `mame/${mame.slug}.zip`;
      const key = `MAME:${normalizeMediaKey(mame.title)}`;
      if (itemsByKey.has(key)) continue;
      allowedPaths.add(romPath);
      const item: EmuDeckItem = {
        id: romPath,
        title: mame.title,
        fileName: `${mame.slug}.zip`,
        folder: 'mame',
        folderLabel: 'MAME Arcade',
        systemId: 'MAME',
        sizeBytes: mame.sizeBytes,
        romPath,
        artworkPath: null,
        screenshotPath: null,
        license: 'MAMEdev Freeware (Non-Commercial)',
        sourceAttribution: 'mamedev.org/roms (Online)',
      };
      items.push(item);
      itemsByKey.set(key, item);
    }

    if (items.length === 0) {
      throw new Error('No online homebrew ROMs available right now.');
    }

    items.sort((a, b) => a.title.localeCompare(b.title));
    emuDeckCache = {
      fetchedAt: Date.now(),
      items,
      allowedPaths,
      sourceRepo: 'EmuDeck/emudeck-homebrew + mamedev.org',
    };
    return emuDeckCache;
  }

  app.get('/api/emudeck/catalog', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const data = await loadEmuDeckCatalog(refresh);
      res.json({
        repo: data.sourceRepo,
        archiveUrl: 'https://github.com/EmuDeck/emudeck-homebrew',
        count: data.items.length,
        items: data.items,
      });
    } catch {
      res.status(502).json({
        error: 'Unable to load the online Homebrew ROM catalog right now.',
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
      const mameEntry = MAMEDEV_URL_BY_PATH.get(rawPath);
      let rawUrl: string;
      let fallbackName: string;

      if (mameEntry) {
        rawUrl = mameEntry.url;
        fallbackName = mameEntry.fileName;
      } else {
        const catalog = await loadEmuDeckCatalog(false);
        if (!catalog.allowedPaths.has(rawPath)) {
          res.status(404).json({ error: 'File is not in the online catalog.' });
          return;
        }
        const encodedPath = rawPath
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        rawUrl = `https://raw.githubusercontent.com/EmuDeck/emudeck-homebrew/main/${encodedPath}`;
        fallbackName = rawPath.split('/').pop() || 'homebrew.zip';
      }

      const fileRes = await fetch(rawUrl, {
        headers: { 'User-Agent': BROWSER_UA },
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });

      if (!fileRes.ok) {
        res
          .status(502)
          .json({ error: `Upstream ROM host returned status ${fileRes.status}.` });
        return;
      }

      const declaredLength = Number(fileRes.headers.get('content-length') || 0);
      if (declaredLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'File exceeds the 25 MB online streaming limit.',
        });
        return;
      }

      const arrayBuffer = await fileRes.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_DOWNLOAD_BYTES) {
        res.status(413).json({
          error: 'File exceeds the 25 MB online streaming limit.',
        });
        return;
      }

      const lower = rawPath.toLowerCase();
      const safeName = sanitizeFilename(fallbackName, 'homebrew.zip');

      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (lower.endsWith('.png')) {
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      } else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      } else {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('X-Homebrew-Filename', safeName);
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }

      res.send(Buffer.from(arrayBuffer));
    } catch {
      res.status(502).json({
        error: 'Unable to stream file from online ROM host.',
      });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distPath = process.env.THDR_DIST_DIR
      ? path.resolve(process.env.THDR_DIST_DIR)
      : path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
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
                return null;
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const listenHost =
    process.env.HOST || (process.env.THDR_DESKTOP === '1' ? '127.0.0.1' : '0.0.0.0');
  httpServer.listen(PORT, listenHost, () => {
    console.log(`Classic Arcade server running on http://${listenHost}:${PORT}`);
  });
}

void startServer();
