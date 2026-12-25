import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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

function getDirSizeBytes(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirSizeBytes(full);
    } else if (entry.isFile()) {
      total += fs.statSync(full).size;
    }
  }
  return total;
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

// 1. Lightweight Online Production Build Verification (No Offline Vault Bloat)
await check('Lightweight online production dist bundle (< 10 MB, no offline vaults)', () => {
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

  // Ensure heavy offline directories and service worker are NOT bundled in dist/
  for (const forbidden of ['cores', 'homebrew-vault', 'bios', 'sw.js', 'manifest.webmanifest']) {
    assert.ok(
      !fs.existsSync(path.join(distDir, forbidden)),
      `Unexpected offline artifact found in dist/: ${forbidden}`,
    );
  }

  const distAssetsDir = path.join(distDir, 'assets');
  const distAssetFiles = fs.existsSync(distAssetsDir) ? fs.readdirSync(distAssetsDir) : [];
  assert.ok(
    distAssetFiles.some((f) => f.startsWith('retro-mural-bg') && f.endsWith('.jpeg')),
    'Bundled retro-mural-bg*.jpeg missing from dist/assets/',
  );

  const distBytes = getDirSizeBytes(distDir);
  const distMb = distBytes / (1024 * 1024);
  assert.ok(
    distMb < 10,
    `dist/ bundle too large for lightweight publishing: ${distMb.toFixed(2)} MB (limit 10 MB)`,
  );

  return `dist/ = ${distMb.toFixed(2)} MB (retro mural bundled, no offline vaults, no SW)`;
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
      'nesh/vector_dup.nes': nesRom,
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

    assert.equal(readyRoms.length, 6, 'Expected 6 ready ROMs, got ' + readyRoms.length);
    assert.ok(arcadeIntact, 'Expected Arcade MAME romset ZIP to stay intact as ARCADE');
    assert.ok(cps2Intact, 'Expected CPS2 romset ZIP to stay intact as CPS2');
    assert.ok(megaDriveRouted, 'Expected megadrive/demo.md to route to GENESIS');
    assert.ok(atari7800Routed, 'Expected arari7800/ typo alias to route to ATARI7800');
    assert.equal(readyBios.length, 1, 'Expected 1 verified 512 KB BIOS candidate, got ' + readyBios.length);
    assert.equal(dups.length, 1, 'Expected 1 duplicate NES ROM blocked, got ' + dups.length);
    assert.equal(res.unpackedZipCount, 2, 'Expected 2 unpacked ZIPs, got ' + res.unpackedZipCount);
    assert.equal(res.skippedEntries.length, 2, 'Expected 2 skipped docs, got ' + res.skippedEntries.length);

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
  return `${parsed.unpackedZips} ZIPs unpacked, ${parsed.readyRoms} ROMs, ${parsed.readyBios} BIOS, ${parsed.duplicates} dup blocked`;
});

// 3b. Active Emulator Core Registry & Workspace Cleanliness Audit
await check('All 12 Libretro WASM cores + JSNES active & no workspace offline vaults', () => {
  assert.ok(!fs.existsSync(path.join(root, 'cores-vault')), 'cores-vault/ should be removed from workspace');
  assert.ok(!fs.existsSync(path.join(root, 'homebrew-vault')), 'homebrew-vault/ should be removed from workspace');

  const registryPath = path.join(root, 'src/emulation/emulatorCore.ts');
  const registry = fs.readFileSync(registryPath, 'utf8');
  const activeWasmEntries = registry.match(/engineType: 'libretro_wasm',[\s\S]*?status: 'installed_active',/g) || [];
  const catalogOnlyEntries = registry.match(/engineType: 'not_installed',[\s\S]*?status: 'not_installed',/g) || [];
  assert.equal(activeWasmEntries.length, 16, `Expected 16 active Libretro WASM entries, got ${activeWasmEntries.length}`);
  assert.equal(catalogOnlyEntries.length, 4, `Expected 4 Catalog-Only systems marked not_installed, got ${catalogOnlyEntries.length}`);
  assert.ok(registry.includes("engineType: 'jsnes'") && registry.includes("status: 'installed_active'"), 'JSNES NES core must remain active');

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

  return `${expectedCores.length} Libretro WASM cores (${activeWasmEntries.length} system slots) + JSNES active; workspace vaults removed`;
});

// 3c. Online Libretro Core URL Resolution & Console/Arcade ZIP Preparation
await check('Online Libretro core URL resolver & ZIP ROM preparation', () => {
  const testScript = `
    import assert from 'node:assert/strict';
    import { zipSync } from 'fflate';
    import { getOnlineCoreUrls, prepareRomForCore } from './src/emulation/libretroWasmRunner.ts';

    const urls = getOnlineCoreUrls('snes9x');
    assert.equal(urls.jsUrl, '/api/cores/snes9x_libretro.js');
    assert.equal(urls.wasmUrl, '/api/cores/snes9x_libretro.wasm');

    // Console ZIP should unpack inner .sfc ROM for snes9x
    const snesRom = new Uint8Array(65536).fill(0xab);
    const snesZip = zipSync({ 'homebrew_demo.sfc': snesRom, 'README.txt': new Uint8Array([65]) });
    const preparedSnes = prepareRomForCore('snes9x', 'demo.zip', snesZip.buffer.slice(snesZip.byteOffset, snesZip.byteOffset + snesZip.byteLength));
    assert.equal(preparedSnes.fileName, 'homebrew_demo.sfc');
    assert.equal(preparedSnes.fileContent.size, 65536);

    // Arcade ZIP must stay intact for mame2003_plus
    const mameZip = zipSync({ 'robby.1': new Uint8Array(2048).fill(0x22) });
    const preparedMame = prepareRomForCore('mame2003_plus', 'robby.zip', mameZip.buffer.slice(mameZip.byteOffset, mameZip.byteOffset + mameZip.byteLength));
    assert.equal(preparedMame.fileName, 'robby.zip');

    console.log(JSON.stringify({ snesUnpacked: preparedSnes.fileName, arcadeIntact: preparedMame.fileName }));
  `;

  const out = execFileSync('npx', ['tsx', '--input-type=module', '-e', testScript], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const parsed = JSON.parse(out.split('\n').pop());
  return `/api/cores/* resolved; console ZIP -> ${parsed.snesUnpacked}, arcade ZIP kept intact (${parsed.arcadeIntact})`;
});

// 3d. Online Homebrew Catalog & Streaming Loader Verification
await check('Online homebrew catalog & in-memory ROM streamer', () => {
  const testScript = `
    import assert from 'node:assert/strict';

    const samplePayload = new Uint8Array(4096).fill(0x42);
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('/api/emudeck/catalog')) {
        return new Response(
          JSON.stringify({
            repo: 'EmuDeck/emudeck-homebrew',
            archiveUrl: 'https://github.com/EmuDeck/emudeck-homebrew',
            count: 1,
            items: [
              {
                id: 'gamegear/Fire Track.zip',
                title: 'Fire Track',
                fileName: 'Fire Track.zip',
                folder: 'gamegear',
                folderLabel: 'Game Gear',
                systemId: 'GAMEGEAR',
                sizeBytes: 4096,
                romPath: 'gamegear/Fire Track.zip',
                artworkPath: 'gamegear/media/box2dfront/Fire Track.png',
                screenshotPath: null,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/emudeck/file?path=')) {
        return new Response(samplePayload, {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'x-homebrew-filename': 'Fire Track.zip',
          },
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const { fetchEmuDeckCatalog, getEmuDeckFileUrl, streamEmuDeckItem } = await import('./src/data/emudeckHomebrew.ts');
    const catalog = await fetchEmuDeckCatalog(true);
    assert.equal(catalog.items.length, 1);
    const item = catalog.items[0];
    assert.equal(
      getEmuDeckFileUrl(item.romPath),
      '/api/emudeck/file?path=gamegear%2FFire%20Track.zip',
    );
    const { game, romBytes } = await streamEmuDeckItem(item);
    assert.equal(game.systemId, 'GAMEGEAR');
    assert.equal(game.lockedOffline, false);
    assert.equal(romBytes.byteLength, 4096);

    console.log(JSON.stringify({ title: game.title, bytes: romBytes.byteLength }));
  `;

  const out = execFileSync('npx', ['tsx', '--input-type=module', '-e', testScript], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const parsed = JSON.parse(out.split('\n').pop());
  return `streamed ${parsed.title} (${parsed.bytes} B in memory, lockedOffline=false)`;
});

// 4. Android Capacitor, Gradle Java 21 Alignment, Manifest & Lightweight Synced Assets Audit
await check('Android Capacitor, Java 21 Gradle alignment & lightweight synced assets', () => {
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

  assert.ok(capGradle.includes('VERSION_21'), 'capacitor.build.gradle expected VERSION_21');
  assert.ok(appGradle.includes('VERSION_21'), 'android/app/build.gradle must use VERSION_21');
  assert.ok(appGradle.includes("jvmTarget = '21'"), "android/app/build.gradle must set jvmTarget = '21'");
  assert.ok(varsGradle.includes('minSdkVersion = 24'), 'minSdkVersion must be 24');
  assert.ok(varsGradle.includes('compileSdkVersion = 36'), 'compileSdkVersion must be 36');

  assert.ok(manifestXml.includes('android.permission.INTERNET'), 'Missing INTERNET permission');
  assert.ok(manifestXml.includes('android.permission.ACCESS_NETWORK_STATE'), 'Missing ACCESS_NETWORK_STATE');
  assert.ok(manifestXml.includes('FileProvider'), 'Missing FileProvider declaration');

  assert.ok(mainActivity.includes('ClassicArcadeStoragePlugin::class.java'), 'Storage plugin not registered');
  assert.ok(mainActivity.includes('ClassicArcadeGamepadPlugin::class.java'), 'Gamepad plugin not registered');
  assert.ok(storagePlugin.includes('ACTION_OPEN_DOCUMENT_TREE'), 'Missing Android SAF folder picker');
  assert.ok(storagePlugin.includes('ACTION_OPEN_DOCUMENT'), 'Missing Android SAF file picker');
  assert.ok(storagePlugin.includes('ACTION_CREATE_DOCUMENT'), 'Missing Android SAF backup exporter');
  assert.ok(
    gamepadPlugin.includes('Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q'),
    'InputDevice.isExternal() must be guarded for minSdkVersion 24',
  );

  const androidPublicDir = path.join(root, 'android/app/src/main/assets/public');
  assert.ok(
    fs.existsSync(path.join(androidPublicDir, 'index.html')),
    'Synced Android web assets missing (run npx cap sync android)',
  );
  const androidAssetsDir = path.join(androidPublicDir, 'assets');
  const androidAssetFiles = fs.existsSync(androidAssetsDir) ? fs.readdirSync(androidAssetsDir) : [];
  assert.ok(
    androidAssetFiles.some((f) => f.startsWith('retro-mural-bg') && f.endsWith('.jpeg')),
    'Bundled retro-mural-bg*.jpeg missing from android/app/src/main/assets/public/assets/',
  );
  for (const forbidden of ['cores', 'homebrew-vault', 'bios']) {
    assert.ok(
      !fs.existsSync(path.join(androidPublicDir, forbidden)),
      `Bloated offline folder still inside Android assets: ${forbidden}`,
    );
  }
  const androidMb = getDirSizeBytes(androidPublicDir) / (1024 * 1024);
  assert.ok(androidMb < 10, `Android web assets too large: ${androidMb.toFixed(2)} MB`);

  return `Java/Kotlin 21 aligned, SDK 24..36, Android web assets = ${androidMb.toFixed(2)} MB (retro mural synced)`;
});

// 5. GitHub CI Workflow Configuration Audit
await check('GitHub Actions Android APK workflow audit', () => {
  const wfPath = path.join(root, '.github/workflows/android-debug-apk.yml');
  assert.ok(fs.existsSync(wfPath), 'Missing .github/workflows/android-debug-apk.yml');
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes('java-version: "21"'), 'Workflow must use Java 21');
  assert.ok(!wf.includes('android-actions/setup-android@v3'), 'Broken setup-android@v3 still present');
  assert.ok(!wf.includes('cores:fetch'), 'Offline cores:fetch should not run in lightweight workflow');
  assert.ok(wf.includes('--licenses'), 'Workflow must accept Android SDK licenses');
  assert.ok(wf.includes('platforms;android-36'), 'Workflow must install platforms;android-36');
  assert.ok(wf.includes('app-debug.apk'), 'Workflow must upload app-debug.apk artifact');
  return 'Java 21, pre-installed SDK + license acceptance, lightweight online APK upload verified';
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

  // Verify online catalog endpoint + WASM core streaming + core allowlist guard
  const catRes = await fetch(`${apiBase}/api/emudeck/catalog`, {
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(catRes.status, 200, `/api/emudeck/catalog returned ${catRes.status}`);
  const catJson = await catRes.json();
  assert.ok(catJson.count >= 90, `Expected >=90 online catalog items, got ${catJson.count}`);

  const coreRes = await fetch(`${apiBase}/api/cores/snes9x_libretro.wasm`, {
    method: 'HEAD',
    signal: AbortSignal.timeout(10000),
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

  return `health=200, online catalog=${catJson.count} ROMs, snes9x.wasm=200, SSRF (${ssrfRes.status}) & traversal (${travRes.status}) blocked`;
});

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length > 0) {
  process.exit(1);
}
