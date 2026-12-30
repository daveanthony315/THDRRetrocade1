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
