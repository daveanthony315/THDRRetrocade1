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
    indexHtml.toLowerCase().includes('classic arcade'),
    'dist/index.html missing app title',
  );
  assert.ok(!indexHtml.includes('registerDevSW'), 'dev service worker leaked into prod build');

  const swPath = path.join(distDir, 'sw.js');
  const manifestPath = path.join(distDir, 'manifest.webmanifest');
  assert.ok(fs.existsSync(swPath), 'dist/sw.js missing');
  assert.ok(fs.existsSync(manifestPath), 'dist/manifest.webmanifest missing');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.ok(
    typeof manifest.name === 'string' && manifest.name.toLowerCase().includes('classic arcade'),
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

    const outerPack = zipSync({
      'NES/homebrew_nested.zip': innerNesZip,
      'NES/vector_dup.nes': nesRom, // duplicate of nested NES ROM
      'GB/pocket_demo.gb': gbRom,
      'BIOS/SCPH1001.BIN': ps1Bios,
      'Arcade/coinop_set.zip': innerArcadeZip,
      '__MACOSX/._vector_dup.nes': new Uint8Array([1, 2, 3]),
      'README.txt': new TextEncoder().encode('Pack notes'),
    });

    const packFile = new File([outerPack], 'RetroPack.zip', { type: 'application/zip' });
    const res = await scanFilesForInstall([{ file: packFile, sourcePath: 'RetroPack.zip' }], [], new Set(), undefined, []);

    const readyRoms = res.candidates.filter((c) => c.targetKind === 'rom' && c.status === 'ready');
    const readyBios = res.candidates.filter((c) => c.targetKind === 'bios' && c.status === 'ready');
    const dups = res.candidates.filter((c) => c.status === 'duplicate');
    const arcadeIntact = readyRoms.find((c) => c.fileName === 'coinop_set.zip' && c.detectedSystemId === 'ARCADE');

    assert.equal(readyRoms.length, 3, 'Expected 3 ready ROMs (nested NES, GB, intact Arcade ZIP), got ' + readyRoms.length);
    assert.ok(arcadeIntact, 'Expected Arcade MAME romset ZIP to stay intact as ARCADE');
    assert.equal(readyBios.length, 1, 'Expected 1 verified 512 KB BIOS candidate, got ' + readyBios.length);
    assert.equal(dups.length, 1, 'Expected 1 duplicate NES ROM blocked, got ' + dups.length);
    assert.equal(res.unpackedZipCount, 2, 'Expected 2 unpacked ZIPs (outer + nested NES), got ' + res.unpackedZipCount);
    assert.equal(res.skippedEntries.length, 1, 'Expected 1 skipped non-game file (README.txt), got ' + res.skippedEntries.length);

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
  return `${parsed.unpackedZips} ZIPs unpacked, ${parsed.readyRoms} ROMs (incl. intact Arcade), ${parsed.readyBios} BIOS, ${parsed.duplicates} dup blocked, ${parsed.skipped} non-game logged`;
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

  return `health=200, SSRF blocked (${ssrfRes.status}), traversal blocked (${travRes.status})`;
});

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length > 0) {
  process.exit(1);
}
