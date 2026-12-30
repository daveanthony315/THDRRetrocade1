import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanDriveRomTitle,
  inferSystemForDriveFile,
  isPathInsideAllowedRoots,
  scanDriveForRoms,
} from '../src/server/usbDriveScanner.ts';
import {
  ArcadeControl,
  extractGamepadDirections,
} from '../src/input/controllerInput.ts';

test('USB gaming hard drive scanner classifies console ROMs, PS1 BIOS, and arcade sets without copying', () => {
  const tmpDrive = fs.mkdtempSync(path.join(os.tmpdir(), 'thdr-usb-test-'));
  try {
    fs.mkdirSync(path.join(tmpDrive, 'nes'), { recursive: true });
    fs.mkdirSync(path.join(tmpDrive, 'snes'), { recursive: true });
    fs.mkdirSync(path.join(tmpDrive, 'mame'), { recursive: true });
    fs.mkdirSync(path.join(tmpDrive, 'bios'), { recursive: true });

    fs.writeFileSync(path.join(tmpDrive, 'nes', 'Super_Test_(USA).nes'), Buffer.alloc(4096, 1));
    fs.writeFileSync(path.join(tmpDrive, 'snes', 'Chrono_Demo_[!].sfc'), Buffer.alloc(8192, 2));
    fs.writeFileSync(path.join(tmpDrive, 'mame', 'robby.zip'), Buffer.alloc(2048, 3));
    fs.writeFileSync(path.join(tmpDrive, 'bios', 'scph1001.bin'), Buffer.alloc(524288, 4));
    fs.writeFileSync(path.join(tmpDrive, 'bios', 'neogeo.zip'), Buffer.alloc(1024, 5));
    fs.writeFileSync(path.join(tmpDrive, 'README.md'), 'small doc ignored');

    const result = scanDriveForRoms(tmpDrive, { driveLabel: 'USB Gaming HDD (E:)' });
    assert.equal(result.roms.length, 3);
    assert.equal(result.biosFiles.length, 2);
    assert.equal(result.systemCounts.NES, 1);
    assert.equal(result.systemCounts.SNES, 1);
    assert.equal(result.systemCounts.MAME, 1);
    assert.equal(cleanDriveRomTitle('Super_Test_(USA).nes'), 'Super Test');

    // Path traversal guardrail verification
    const validFile = path.join(tmpDrive, 'nes', 'Super_Test_(USA).nes');
    assert.equal(isPathInsideAllowedRoots(validFile, [tmpDrive]), path.resolve(validFile));
    assert.equal(
      isPathInsideAllowedRoots(path.join(tmpDrive, '..', 'etc', 'passwd'), [tmpDrive]),
      null,
    );
  } finally {
    fs.rmSync(tmpDrive, { recursive: true, force: true });
  }
});

test('inferSystemForDriveFile handles Genesis vs PlayStation .bin sizes accurately', () => {
  const gen = inferSystemForDriveFile('genesis/sonic.bin', 'sonic.bin', 524288 * 2);
  assert.equal(gen?.systemId, 'GENESIS');
  assert.equal(gen?.isBios, false);

  const psxDisc = inferSystemForDriveFile('disc1.bin', 'disc1.bin', 32 * 1024 * 1024);
  assert.equal(psxDisc?.systemId, 'PLAYSTATION');
  assert.equal(psxDisc?.isBios, false);
});

test('Windows 11 game controller direction extractor supports XInput sticks, DirectInput axes 6/7, and HID HAT axis 9', () => {
  // Left analog stick up-left
  const stick = extractGamepadDirections([-0.8, -0.9]);
  assert.ok(stick.includes(ArcadeControl.DPAD_LEFT));
  assert.ok(stick.includes(ArcadeControl.DPAD_UP));

  // DirectInput secondary D-pad axes 6/7 right-down
  const dpadAxes = extractGamepadDirections([0, 0, 0, 0, 0, 0, 1, 1]);
  assert.ok(dpadAxes.includes(ArcadeControl.DPAD_RIGHT));
  assert.ok(dpadAxes.includes(ArcadeControl.DPAD_DOWN));

  // Windows HID POV HAT-switch on axis 9 (-1.0 = Up, 0.143 = Down, 3.2857 = Neutral)
  const hatUp = extractGamepadDirections([0, 0, 0, 0, 0, 0, 0, 0, 0, -1.0]);
  assert.deepEqual(hatUp, [ArcadeControl.DPAD_UP]);

  const hatNeutral = extractGamepadDirections([0, 0, 0, 0, 0, 0, 0, 0, 0, 3.2857]);
  assert.deepEqual(hatNeutral, []);
});

import {
  buildCubegmTestFolderFromExtracted,
  buildThdrBootLogoBmp,
  buildUpgradedCubegmConfigXml,
} from '../src/server/cubegmExporter.ts';

test('CUBEGM TV Stick exporter builds valid CONFIG.XML, 24-bit BMP splash, and compact Test SD layout', () => {
  const xml = buildUpgradedCubegmConfigXml(
    new Set(['libemu_nes.so', 'libemu_snes9x.so', 'libemu_md.so', 'libemu_handy.so']),
  );
  assert.ok(xml.includes('libemu_nes.so'));
  assert.ok(xml.includes('libemu_handy.so'));
  assert.ok(xml.includes('<supported_extensions>GG</supported_extensions>'));
  assert.ok(!xml.includes('libemu_wswan.so'));

  const bmp = buildThdrBootLogoBmp(320, 240);
  assert.equal(bmp.toString('ascii', 0, 2), 'BM');
  assert.equal(bmp.readInt32LE(18), 320);
  assert.equal(bmp.readInt32LE(22), 240);
  assert.equal(bmp.readUInt16LE(28), 24);

  const tmpSrc = fs.mkdtempSync(path.join(os.tmpdir(), 'thdr-cubegm-src-'));
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'thdr-cubegm-out-'));
  try {
    fs.mkdirSync(path.join(tmpSrc, 'CUBEGM', 'CORES'), { recursive: true });
    fs.mkdirSync(path.join(tmpSrc, 'CUBEGM', 'SAVES'), { recursive: true });
    fs.mkdirSync(path.join(tmpSrc, 'ROMS', 'NES'), { recursive: true });
    fs.writeFileSync(path.join(tmpSrc, 'CUBEGM', 'vmlinux.uImage'), Buffer.alloc(64, 9));
    fs.writeFileSync(path.join(tmpSrc, 'CUBEGM', 'xgame-logo.bmp'), buildThdrBootLogoBmp(640, 360));
    fs.writeFileSync(path.join(tmpSrc, 'CUBEGM', 'CORES', 'libemu_nes.so'), Buffer.alloc(32, 1));
    fs.writeFileSync(path.join(tmpSrc, 'CUBEGM', 'SAVES', 'huge.sav'), Buffer.alloc(128, 7));
    fs.writeFileSync(path.join(tmpSrc, 'ROMS', 'ROOT.DAT'), 'root');
    for (let i = 1; i <= 8; i++) {
      fs.writeFileSync(path.join(tmpSrc, 'ROMS', 'NES', `game${i}.nes`), Buffer.alloc(128, i));
    }

    const res = buildCubegmTestFolderFromExtracted(tmpSrc, tmpOut, {
      romsPerSystem: 3,
      systems: ['NES'],
    });
    assert.equal(res.copiedSampleRoms, 3);
    assert.equal(res.logoDimensions, '640x360 24-bit BMP');
    assert.ok(fs.existsSync(path.join(tmpOut, 'CUBEGM', 'vmlinux.uImage')));
    assert.ok(fs.existsSync(path.join(tmpOut, 'CUBEGM', 'CORES', 'CONFIG.XML')));
    assert.ok(!fs.existsSync(path.join(tmpOut, 'CUBEGM', 'SAVES', 'huge.sav')));
  } finally {
    fs.rmSync(tmpSrc, { recursive: true, force: true });
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
