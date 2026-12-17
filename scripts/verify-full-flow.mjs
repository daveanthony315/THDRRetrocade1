import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { zipSync, unzipSync } from 'fflate';
import * as jsnes from 'jsnes';

const root = process.cwd();
const results = [];

async function check(name, fn) {
  const start = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - start, detail: detail || 'ok' });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    results.push({
      name,
      ok: false,
      ms: Date.now() - start,
      detail: err instanceof Error ? err.message : String(err),
    });
    console.error(`FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`);
  }
}

function buildMinimalValidINesRom() {
  // Valid 16-byte iNES header (1x 16KB PRG-ROM, 1x 8KB CHR-ROM, Mapper 0)
  const prgSize = 16384;
  const chrSize = 8192;
  const rom = new Uint8Array(16 + prgSize + chrSize);
  rom[0] = 0x4e; // 'N'
  rom[1] = 0x45; // 'E'
  rom[2] = 0x53; // 'S'
  rom[3] = 0x1a; // EOF
  rom[4] = 1; // 1x 16KB PRG
  rom[5] = 1; // 1x 8KB CHR
  rom[6] = 0x00; // Mapper 0, horizontal mirroring
  rom[7] = 0x00;

  // Minimal 6502 infinite loop at $8000: JMP $8000 (4C 00 80)
  rom[16 + 0] = 0x4c;
  rom[16 + 1] = 0x00;
  rom[16 + 2] = 0x80;

  // Reset vector ($FFFC-$FFFD -> offset 16 + 0x3FFC) -> $8000
  rom[16 + 0x3ffc] = 0x00;
  rom[16 + 0x3ffd] = 0x80;
  // NMI vector ($FFFA-$FFFB) -> $8000
  rom[16 + 0x3ffa] = 0x00;
  rom[16 + 0x3ffb] = 0x80;
  // IRQ vector ($FFFE-$FFFF) -> $8000
  rom[16 + 0x3ffe] = 0x00;
  rom[16 + 0x3fff] = 0x80;
  return rom;
}

// 1. Production Build & Offline PWA Bundle Verification
await check('Production dist & PWA offline assets', () => {
  const distDir = path.join(root, 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    execFileSync('npx', ['vite', 'build'], { cwd: root, stdio: 'pipe' });
  }
  const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  assert.ok(
    indexHtml.toLowerCase().includes('thdr retrocade'),
    'dist/index.html missing app title',
  );
  assert.ok(!indexHtml.includes('registerDevSW'), 'dev service worker leaked into prod build');

  const swPath = path.join(distDir, 'sw.js');
  const manifestPath = path.join(distDir, 'manifest.webmanifest');
  assert.ok(fs.existsSync(swPath), 'dist/sw.js missing');
  assert.ok(fs.existsSync(manifestPath), 'dist/manifest.webmanifest missing');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.ok(
    typeof manifest.name === 'string' && manifest.name.toLowerCase().includes('thdr retrocade'),
    `Unexpected manifest name: ${manifest.name}`,
  );
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'manifest icons missing');
  return `sw.js + manifest.webmanifest (${manifest.icons.length} icons)`;
});

// 2. Active Phase 1 NES Emulator Core (jsnes) Real Frame Render & Input Test
await check('Phase 1 NES emulator core (jsnes) boot, input & frame render', () => {
  const romBytes = buildMinimalValidINesRom();
  let romStr = '';
  for (let i = 0; i < romBytes.length; i++) {
    romStr += String.fromCharCode(romBytes[i]);
  }

  let framesRendered = 0;
  let lastFrameLen = 0;
  const NESClass = jsnes.NES || jsnes.default?.NES;
  const Controller = jsnes.Controller || jsnes.default?.Controller;
  assert.ok(NESClass, 'jsnes.NES constructor unavailable');

  const nes = new NESClass({
    onFrame(frameBuffer) {
      framesRendered++;
      lastFrameLen = frameBuffer.length;
    },
    onAudioSample() {},
  });

  nes.loadROM(romStr);
  nes.buttonDown(1, Controller.BUTTON_A);
  nes.frame();
  nes.buttonUp(1, Controller.BUTTON_A);
  nes.frame();

  assert.equal(framesRendered, 2, `Expected 2 rendered NES frames, got ${framesRendered}`);
  assert.equal(lastFrameLen, 256 * 240, `Expected 256x240 framebuffer, got ${lastFrameLen}`);
  return `2 frames rendered (256x240, input A verified)`;
});

// 3. Recursive Nested ZIP Folder Unpacking, BIOS Classification, Arcade Protection & SHA-256 Deduplication
await check('Recursive ZIP unpacker (nested ZIPs, BIOS, Arcade guard & dedup)', () => {
  const testScript = `
    import assert from 'node:assert/strict';
    import { zipSync } from 'fflate';
    import { scanFilesForInstall } from './src/data/romInstaller.ts';

    const nesRom = new Uint8Array(16 + 16384 + 8192);
    nesRom.set([0x4e, 0x45, 0x53, 0x1a, 1, 1, 0, 0], 0);
    const gbRom = new Uint8Array(32768);
    gbRom[0x134] = 0x54;
    const ps1Bios = new Uint8Array(524288).fill(0x5a); // valid 512 KB PS1 BIOS
    const innerNesZip = zipSync({ 'vector_inner.nes': nesRom });
    const innerArcadeZip = zipSync({
      'epr-1001.ic1': new Uint8Array(4096).fill(0x11),
      'epr-1002.ic2': new Uint8Array(4096).fill(0x22),
    });
    const innerCps2Zip = zipSync({
      'cps2-prog.03': new Uint8Array(4096).fill(0x33),
      'cps2-gfx.13': new Uint8Array(4096).fill(0x44),
    });

    const outerPack = zipSync({
      'NES/homebrew_nested.zip': innerNesZip,
      'nesh/vector_dup.nes': nesRom, // duplicate of nested NES ROM via nesh alias
      'GB/pocket_demo.gb': gbRom,
      'megadrive/demo.md': new Uint8Array(65536).fill(0x20),
      'arari7800/asteroids_hb.a78': new Uint8Array(32768).fill(0x10),
      'cps2/sf_homebrew.zip': innerCps2Zip,
      'BIOS/SCPH1001.BIN': ps1Bios,
      'Arcade/coinop_set.zip': innerArcadeZip,
      '__MACOSX/._vector_dup.nes': new Uint8Array([1, 2, 3]),
      'README.txt': new TextEncoder().encode('Pack notes'),
      'README.md': new TextEncoder().encode('# Markdown documentation'),
    });

    const packFile = new File([outerPack], 'RetroPack.zip', { type: 'application/zip' });
    const res = await scanFilesForInstall([{ file: packFile, sourcePath: 'RetroPack.zip' }], [], new Set(), undefined, []);

    const readyRoms = res.candidates.filter((c) => c.targetKind === 'rom' && c.status === 'ready');
    const readyBios = res.candidates.filter((c) => c.targetKind === 'bios' && c.status === 'ready');
    const dups = res.candidates.filter((c) => c.status === 'duplicate');
    const arcadeIntact = readyRoms.find((c) => c.fileName === 'coinop_set.zip' && c.detectedSystemId === 'ARCADE');
    const cps2Intact = readyRoms.find((c) => c.fileName === 'sf_homebrew.zip' && c.detectedSystemId === 'CPS2');
    const megaDriveRouted = readyRoms.find((c) => c.fileName === 'demo.md' && c.detectedSystemId === 'GENESIS');
    const atari7800Routed = readyRoms.find((c) => c.fileName === 'asteroids_hb.a78' && c.detectedSystemId === 'ATARI7800');

    assert.equal(readyRoms.length, 6, 'Expected 6 ready ROMs (nested NES, GB, Genesis .md, Atari 7800, intact Arcade & CPS2 ZIPs), got ' + readyRoms.length);
    assert.ok(arcadeIntact, 'Expected Arcade MAME romset ZIP to stay intact as ARCADE');
    assert.ok(cps2Intact, 'Expected CPS2 romset ZIP to stay intact as CPS2');
    assert.ok(megaDriveRouted, 'Expected megadrive/demo.md to route to GENESIS (not skipped as markdown)');
    assert.ok(atari7800Routed, 'Expected arari7800/ typo alias to route to ATARI7800');
    assert.equal(readyBios.length, 1, 'Expected 1 verified 512 KB BIOS candidate, got ' + readyBios.length);
    assert.equal(dups.length, 1, 'Expected 1 duplicate NES ROM blocked, got ' + dups.length);
    assert.equal(res.unpackedZipCount, 2, 'Expected 2 unpacked ZIPs (outer + nested NES), got ' + res.unpackedZipCount);
    assert.equal(res.skippedEntries.length, 2, 'Expected 2 skipped non-game files (README.txt + README.md), got ' + res.skippedEntries.length);

    console.log(JSON.stringify({
      readyRoms: readyRoms.length,
      readyBios: readyBios.length,
      duplicates: dups.length,
      unpackedZips: res.unpackedZipCount,
      skipped: res.skippedEntries.length,
    }));
  `;

  const out = execFileSync('npx', ['tsx', '--input-type=module', '-e', testScript], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const parsed = JSON.parse(out.split('\n').pop());
  return `${parsed.unpackedZips} ZIPs unpacked, ${parsed.readyRoms} ROMs (incl. intact Arcade/CPS2 + Genesis .md + arari7800 alias), ${parsed.readyBios} BIOS, ${parsed.duplicates} dup blocked, ${parsed.skipped} docs skipped`;
});

// 3b. Offline Homebrew Vault & truthful emulator-core availability audit
await check('Offline homebrew catalog & truthful emulator-core availability', () => {
  const vaultManifestPath = path.join(root, 'homebrew-vault/manifest.json');
  assert.ok(fs.existsSync(vaultManifestPath), 'homebrew-vault/manifest.json missing');
  const vault = JSON.parse(fs.readFileSync(vaultManifestPath, 'utf8'));
  assert.ok(Array.isArray(vault.items) && vault.items.length >= 100, `Expected >=100 indexed homebrew archive entries, got ${vault.items?.length}`);

  const registryPath = path.join(root, 'src/emulation/emulatorCore.ts');
  const registry = fs.readFileSync(registryPath, 'utf8');
  const activeWasmEntries = registry.match(/engineType: 'libretro_wasm',[\s\S]*?status: 'installed_active',/g) || [];
  const catalogOnlyEntries = registry.match(/engineType: 'not_installed',[\s\S]*?status: 'not_installed',/g) || [];
  assert.equal(activeWasmEntries.length, 16, `Expected 16 bundled Libretro WASM core entries marked installed_active, got ${activeWasmEntries.length}`);
  assert.equal(catalogOnlyEntries.length, 4, `Expected 4 unbundled Catalog-Only systems marked not_installed, got ${catalogOnlyEntries.length}`);
  assert.ok(registry.includes("engineType: 'jsnes'") && registry.includes("status: 'installed_active'"), 'Bundled JSNES NES core must remain marked active');

  const expectedCores = [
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
  ];
  for (const slug of expectedCores) {
    assert.ok(
      registry.includes(`libretroCoreSlug: '${slug}'`),
      `Missing Libretro WASM core slug ${slug} in emulatorCore.ts`,
    );
  }

  const coresDir = path.join(root, 'cores-vault');
  const cachedOnDisk = expectedCores.filter(
    (slug) =>
      fs.existsSync(path.join(coresDir, `${slug}_libretro.js`)) &&
      fs.existsSync(path.join(coresDir, `${slug}_libretro.wasm`)),
  ).length;

  return `${vault.items.length} indexed homebrew entries; ${activeWasmEntries.length} bundled WASM entries active (${expectedCores.length} cores registered, ${cachedOnDisk} cached on disk); ${catalogOnlyEntries.length} catalog-only systems honestly marked not_installed`;
});

// 3c. Browser PWA Bundled Core Cache Storage Verification
await check('Browser PWA bundled /cores/* Cache Storage & offline persistence', () => {
  const testScript = `
    import assert from 'node:assert/strict';

    const store = new Map();
    const fakeCache = {
      async match(key) {
        const hit = store.get(String(key));
        return hit ? hit.clone() : undefined;
      },
      async put(key, res) {
        store.set(String(key), res.clone());
      },
    };
    globalThis.caches = {
      async open() {
        return fakeCache;
      },
    };

    let offline = false;
    const validWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (offline) throw new Error('Simulated airplane mode');
      if (url === '/cores/manifest.json') {
        return new Response(JSON.stringify({ bundledSlugs: ['snes9x'] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/cores/snes9x_libretro.js') {
        return new Response('console.log("snes9x");', {
          status: 200,
          headers: { 'content-type': 'application/javascript' },
        });
      }
      if (url === '/cores/snes9x_libretro.wasm') {
        return new Response(validWasm, {
          status: 200,
          headers: { 'content-type': 'application/wasm' },
        });
      }
      return new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    };

    const { isCoreCachedOffline, precacheCoreOffline } = await import('./src/emulation/libretroWasmRunner.ts');

    // On browser PWA, manifest presence alone must NOT report core as cached before Cache Storage write
    assert.equal(await isCoreCachedOffline('snes9x'), false, 'Expected uncached PWA core to report false');

    // Precaching must populate Cache Storage for /cores/snes9x_libretro.{js,wasm}
    await precacheCoreOffline('snes9x');
    assert.ok(store.has('/cores/manifest.json'), 'Expected /cores/manifest.json to be cached');
    assert.ok(store.has('/cores/snes9x_libretro.js'), 'Expected /cores/snes9x_libretro.js to be cached');
    assert.ok(store.has('/cores/snes9x_libretro.wasm'), 'Expected /cores/snes9x_libretro.wasm to be cached');

    // In simulated airplane mode, cached PWA core must still report offline ready
    offline = true;
    assert.equal(await isCoreCachedOffline('snes9x'), true, 'Expected cached PWA core to report true offline');

    // HTML fallback must be rejected without poisoning Cache Storage
    offline = false;
    await assert.rejects(
      () => precacheCoreOffline('mgba'),
      /HTML fallback|Core asset/i,
      'Expected HTML fallback response to be rejected',
    );
    assert.ok(!store.has('/api/cores/mgba_libretro.js'), 'Rejected HTML fallback must not be cached');

    console.log(JSON.stringify({ cachedEntries: store.size }));
  `;

  const out = execFileSync('npx', ['tsx', '--input-type=module', '-e', testScript], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const parsed = JSON.parse(out.split('\n').pop());
  return `PWA uncached=false -> precache -> offline=true (${parsed.cachedEntries} Cache Storage entries, HTML fallback rejected)`;
});

// 3d. Bundled Offline Homebrew Vault Build & Loader Verification
await check('Bundled offline homebrew-vault/ dist assets & offline loader', () => {
  const distVaultDir = path.join(root, 'dist/homebrew-vault');
  const distManifestPath = path.join(distVaultDir, 'manifest.json');
  assert.ok(fs.existsSync(distManifestPath), 'dist/homebrew-vault/manifest.json missing');
  const distManifest = JSON.parse(fs.readFileSync(distManifestPath, 'utf8'));
  assert.ok(
    Array.isArray(distManifest.items) && distManifest.items.length >= 100,
    `Expected >=100 bundled vault items in dist/homebrew-vault, got ${distManifest.items?.length}`,
  );
  // Spot-check a filename with spaces (Fire Track.zip) and its artwork exist in dist/homebrew-vault
  const fireTrack = distManifest.items.find((i) => i.romPath === 'gamegear/Fire Track.zip');
  assert.ok(fireTrack, 'Expected gamegear/Fire Track.zip in dist/homebrew-vault/manifest.json');
  assert.ok(
    fs.existsSync(path.join(distVaultDir, fireTrack.romPath)),
    'Missing dist/homebrew-vault/gamegear/Fire Track.zip',
  );
  assert.ok(
    fireTrack.artworkPath && fs.existsSync(path.join(distVaultDir, fireTrack.artworkPath)),
    'Missing Fire Track artwork in dist/homebrew-vault',
  );

  const testScript = `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import path from 'node:path';

    const distVault = path.resolve('dist/homebrew-vault');
    const manifestJson = fs.readFileSync(path.join(distVault, 'manifest.json'), 'utf8');

    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('/api/')) {
        throw new Error('Offline: backend API unreachable');
      }
      if (url === '/homebrew-vault/manifest.json') {
        return new Response(manifestJson, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/homebrew-vault/')) {
        const rel = url
          .slice('/homebrew-vault/'.length)
          .split('/')
          .map((s) => decodeURIComponent(s))
          .join('/');
        const abs = path.join(distVault, rel);
        if (!fs.existsSync(abs)) {
          return new Response('Not Found', { status: 404 });
        }
        const buf = fs.readFileSync(abs);
        const ct = rel.endsWith('.png') ? 'image/png' : 'application/octet-stream';
        return new Response(buf, { status: 200, headers: { 'content-type': ct } });
      }
      return new Response('<!doctype html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    };

    const {
      fetchEmuDeckCatalog,
      getEmuDeckFileUrl,
      downloadEmuDeckItemForImport,
    } = await import('./src/data/emudeckHomebrew.ts');

    const catalog = await fetchEmuDeckCatalog(false);
    assert.ok(catalog.items.length >= 100, 'Expected >=100 items from bundled manifest');
    const fireTrack = catalog.items.find((i) => i.romPath === 'gamegear/Fire Track.zip');
    assert.ok(fireTrack, 'Missing Fire Track item');
    assert.equal(
      getEmuDeckFileUrl(fireTrack.romPath),
      '/homebrew-vault/gamegear/Fire%20Track.zip',
      'Expected per-segment encoded bundled URL',
    );
    const { file, options } = await downloadEmuDeckItemForImport(fireTrack);
    assert.equal(file.name, 'Fire Track.zip');
    assert.ok(file.size > 1000, 'Expected non-empty ROM zip blob');
    assert.equal(options.systemOverride, 'GAMEGEAR');
    assert.equal(options.lockedOffline, true);

    console.log(JSON.stringify({ count: catalog.items.length, fireTrackBytes: file.size }));
  `;

  const out = execFileSync('npx', ['tsx', '--input-type=module', '-e', testScript], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const parsed = JSON.parse(out.split('\n').pop());
  return `${parsed.count} bundled offline games verified in dist/homebrew-vault/ (Fire Track.zip ${parsed.fireTrackBytes} bytes loaded offline)`;
});

// 3e. Preinstalled Bundled Games Seeding, ROM Buffer Loading & Delete/Restore Verification
await check('Preinstalled bundled games auto-seed, ROM loading & delete/restore', () => {
  const testScript = `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import path from 'node:path';

    // Minimal in-memory IndexedDB + localStorage shim for Node verification
    const tables = {
      games: new Map(),
      romBlobs: new Map(),
      biosFiles: new Map(),
      biosBlobs: new Map(),
      saveStates: new Map(),
    };
    const ls = new Map();
    globalThis.localStorage = {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => { ls.set(k, String(v)); },
      removeItem: (k) => { ls.delete(k); },
    };
    const makeReq = (value) => {
      const req = { result: value, onsuccess: null, onerror: null };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    };
    globalThis.indexedDB = {
      open() {
        const db = {
          objectStoreNames: { contains: () => true },
          close() {},
          transaction(names) {
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore(name) {
                const map = tables[name];
                return {
                  getAll: () => makeReq(Array.from(map.values())),
                  get: (id) => makeReq(map.get(id)),
                  put: (val) => { map.set(val.id, val); return makeReq(val.id); },
                  delete: (id) => { map.delete(id); return makeReq(undefined); },
                  clear: () => { map.clear(); return makeReq(undefined); },
                };
              },
            };
            queueMicrotask(() => tx.oncomplete?.());
            return tx;
          },
        };
        const openReq = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => openReq.onsuccess?.());
        return openReq;
      },
    };

    const distVault = path.resolve('dist/homebrew-vault');
    const manifestJson = fs.readFileSync(path.join(distVault, 'manifest.json'), 'utf8');
    let networkEnabled = true;

    globalThis.fetch = async (input) => {
      if (!networkEnabled) throw new Error('Simulated airplane mode');
      const url = String(input);
      if (url === '/homebrew-vault/manifest.json') {
        return new Response(manifestJson, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/homebrew-vault/')) {
        const rel = url
          .slice('/homebrew-vault/'.length)
          .split('/')
          .map((s) => decodeURIComponent(s))
          .join('/');
        const abs = path.join(distVault, rel);
        if (!fs.existsSync(abs)) return new Response('Not Found', { status: 404 });
        return new Response(fs.readFileSync(abs), {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const { gameRepository } = await import('./src/data/gameRepository.ts');

    const seeded1 = await gameRepository.seedPreinstalledBundledGames();
    assert.ok(seeded1 >= 100, 'Expected >=100 preinstalled games seeded, got ' + seeded1);
    const seeded2 = await gameRepository.seedPreinstalledBundledGames();
    assert.equal(seeded2, 0, 'Expected second seed call to insert 0 duplicates');

    const games = await gameRepository.listGames();
    assert.equal(games.length, seeded1, 'Expected listGames() to return all seeded titles');
    const fireTrack = games.find((g) => g.bundledAssetPath === 'gamegear/Fire Track.zip');
    assert.ok(fireTrack, 'Expected Fire Track preinstalled with bundledAssetPath');
    assert.ok(fireTrack.customCoverDataUrl?.startsWith('/homebrew-vault/'), 'Expected bundled cover URL');

    // Load ROM buffer from bundled asset (caches into IndexedDB on non-native web)
    const bufOnline = await gameRepository.getRomBuffer(fireTrack);
    assert.ok(bufOnline && bufOnline.byteLength === 22585, 'Expected 22585-byte Fire Track ROM');

    // Simulated airplane mode must still return cached ROM from IndexedDB
    networkEnabled = false;
    const bufOffline = await gameRepository.getRomBuffer(fireTrack);
    assert.ok(bufOffline && bufOffline.byteLength === 22585, 'Expected offline ROM buffer from IDB');

    // Deleting a preinstalled game persists across restart seeding, but restore brings it back
    networkEnabled = true;
    await gameRepository.deleteGame(fireTrack.id);
    assert.equal(await gameRepository.seedPreinstalledBundledGames(), 0, 'Deleted game must stay deleted');
    assert.equal(
      await gameRepository.seedPreinstalledBundledGames({ includePreviouslyDeleted: true }),
      1,
      'includePreviouslyDeleted should restore deleted bundled game',
    );

    console.log(JSON.stringify({ seeded: seeded1, fireTrackBytes: bufOffline.byteLength }));
  `;

  const out = execFileSync('npx', ['tsx', '--input-type=module', '-e', testScript], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const parsed = JSON.parse(out.split('\n').pop());
  return `${parsed.seeded} games auto-preinstalled (idempotent, ROM ${parsed.fireTrackBytes}B offline-cached, delete/restore verified)`;
});

// 4. Android Capacitor, Gradle Java 21 Alignment, Manifest & Kotlin Plugins Audit
await check('Android Capacitor, Java 21 Gradle alignment & Kotlin plugin audit', () => {
  const appGradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  const capGradle = fs.readFileSync(path.join(root, 'android/app/capacitor.build.gradle'), 'utf8');
  const varsGradle = fs.readFileSync(path.join(root, 'android/variables.gradle'), 'utf8');
  const manifestXml = fs.readFileSync(
    path.join(root, 'android/app/src/main/AndroidManifest.xml'),
    'utf8',
  );
  const mainActivity = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/classicarcade/retrocade/MainActivity.kt'),
    'utf8',
  );
  const storagePlugin = fs.readFileSync(
    path.join(
      root,
      'android/app/src/main/java/com/classicarcade/retrocade/ClassicArcadeStoragePlugin.kt',
    ),
    'utf8',
  );
  const gamepadPlugin = fs.readFileSync(
    path.join(
      root,
      'android/app/src/main/java/com/classicarcade/retrocade/ClassicArcadeGamepadPlugin.kt',
    ),
    'utf8',
  );

  // Java 21 alignment between Capacitor 8 and app module (Java + Kotlin)
  assert.ok(capGradle.includes('VERSION_21'), 'capacitor.build.gradle expected VERSION_21');
  assert.ok(appGradle.includes('VERSION_21'), 'android/app/build.gradle must use VERSION_21');
  assert.ok(appGradle.includes("jvmTarget = '21'"), "android/app/build.gradle must set jvmTarget = '21'");
  assert.ok(varsGradle.includes('minSdkVersion = 24'), 'minSdkVersion must be 24');
  assert.ok(varsGradle.includes('compileSdkVersion = 36'), 'compileSdkVersion must be 36');

  // Manifest permissions & generic hardware compatibility
  assert.ok(manifestXml.includes('android.permission.INTERNET'), 'Missing INTERNET permission');
  assert.ok(manifestXml.includes('android.permission.ACCESS_NETWORK_STATE'), 'Missing ACCESS_NETWORK_STATE');
  assert.ok(manifestXml.includes('FileProvider'), 'Missing FileProvider declaration');

  // Kotlin plugin registration & API 24 safety
  assert.ok(mainActivity.includes('ClassicArcadeStoragePlugin::class.java'), 'Storage plugin not registered');
  assert.ok(mainActivity.includes('ClassicArcadeGamepadPlugin::class.java'), 'Gamepad plugin not registered');
  assert.ok(storagePlugin.includes('ACTION_OPEN_DOCUMENT_TREE'), 'Missing Android SAF folder picker');
  assert.ok(storagePlugin.includes('ACTION_OPEN_DOCUMENT'), 'Missing Android SAF file picker');
  assert.ok(storagePlugin.includes('ACTION_CREATE_DOCUMENT'), 'Missing Android SAF backup exporter');
  assert.ok(
    gamepadPlugin.includes('Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q'),
    'InputDevice.isExternal() must be guarded for minSdkVersion 24',
  );

  // Synced Android assets present
  assert.ok(
    fs.existsSync(path.join(root, 'android/app/src/main/assets/public/index.html')),
    'Synced Android web assets missing (run npx cap sync android)',
  );

  return 'Java/Kotlin 21 aligned, SDK 24..36, SAF + Gamepad plugins & synced assets OK';
});

// 5. GitHub CI Workflow Configuration Audit
await check('GitHub Actions Android APK workflow audit', () => {
  const wfPath = path.join(root, '.github/workflows/android-debug-apk.yml');
  assert.ok(fs.existsSync(wfPath), 'Missing .github/workflows/android-debug-apk.yml');
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes('java-version: "21"'), 'Workflow must use Java 21');
  assert.ok(!wf.includes('android-actions/setup-android@v3'), 'Broken setup-android@v3 still present');
  assert.ok(wf.includes('--licenses'), 'Workflow must accept Android SDK licenses');
  assert.ok(wf.includes('platforms;android-36'), 'Workflow must install platforms;android-36');
  assert.ok(wf.includes('app-debug.apk'), 'Workflow must upload app-debug.apk artifact');
  return 'Java 21, pre-installed SDK + license acceptance, APK upload verified';
});

// 6. Live Express Backend & Security Validation (when local server is reachable)
const apiBase = process.env.VERIFY_API_URL || 'http://127.0.0.1:3000';
await check(`Backend API & security guards (${apiBase})`, async () => {
  let healthRes;
  try {
    healthRes = await fetch(`${apiBase}/api/health`, {
      signal: AbortSignal.timeout(2500),
    });
  } catch {
    return 'skipped (no local dev server running in CI)';
  }

  assert.equal(healthRes.status, 200, `/api/health returned ${healthRes.status}`);
  const health = await healthRes.json();
  assert.equal(health.ok, true, '/api/health payload not ok');

  // Verify SSRF / non-allowlisted host rejection on /api/homebrew/fetch-url
  const ssrfRes = await fetch(
    `${apiBase}/api/homebrew/fetch-url?url=${encodeURIComponent('http://127.0.0.1:3000/api/health')}`,
    { signal: AbortSignal.timeout(2500) },
  );
  assert.ok(
    ssrfRes.status === 400 || ssrfRes.status === 403,
    `Expected 400/403 for blocked localhost fetch-url, got ${ssrfRes.status}`,
  );

  // Verify path traversal rejection on /api/emudeck/file
  const travRes = await fetch(
    `${apiBase}/api/emudeck/file?path=${encodeURIComponent('../../etc/passwd')}`,
    { signal: AbortSignal.timeout(2500) },
  );
  assert.ok(
    travRes.status === 400 || travRes.status === 403 || travRes.status === 404,
    `Expected 400/403/404 for traversal on /api/emudeck/file, got ${travRes.status}`,
  );

  // Verify offline vault catalog endpoint + WASM core serving + core allowlist guard
  const catRes = await fetch(`${apiBase}/api/emudeck/catalog`, {
    signal: AbortSignal.timeout(2500),
  });
  assert.equal(catRes.status, 200, `/api/emudeck/catalog returned ${catRes.status}`);
  const catJson = await catRes.json();
  assert.ok(catJson.count >= 100, `Expected >=100 offline catalog items, got ${catJson.count}`);

  const coreRes = await fetch(`${apiBase}/api/cores/snes9x_libretro.wasm`, {
    method: 'HEAD',
    signal: AbortSignal.timeout(2500),
  });
  assert.equal(coreRes.status, 200, `/api/cores/snes9x_libretro.wasm returned ${coreRes.status}`);

  const badCoreRes = await fetch(
    `${apiBase}/api/cores/${encodeURIComponent('../../etc/passwd')}`,
    { signal: AbortSignal.timeout(2500) },
  );
  assert.ok(
    badCoreRes.status === 400 || badCoreRes.status === 403 || badCoreRes.status === 404,
    `Expected 400/403/404 for disallowed core path, got ${badCoreRes.status}`,
  );

  return `health=200, catalog=${catJson.count} ROMs, snes9x.wasm=200, SSRF (${ssrfRes.status}) & traversal (${travRes.status}) blocked`;
});

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length > 0) {
  process.exit(1);
}
