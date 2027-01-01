import fs from 'node:fs';
import path from 'node:path';

export interface CubegmCoreRule {
  name: string;
  file: string;
  extensions: string[];
}

export const CUBEGM_COMPLETE_CORES: CubegmCoreRule[] = [
  { name: 'libemu_fbafast.so', file: 'libemu_fbafast.so', extensions: ['ZIP'] },
  { name: 'libemu_fba.so', file: 'libemu_fba.so', extensions: ['ZIP'] },
  { name: 'libemu_pgm.so', file: 'libemu_pgm.so', extensions: ['ZIP', '7Z'] },
  { name: 'fbalpha2012', file: 'libemu_fbalpha2012.so', extensions: ['ZIP'] },
  { name: 'mame2000', file: 'libemu_mame2000.so', extensions: ['ZIP'] },
  { name: 'libemu_cps2.so', file: 'libemu_cps2.so', extensions: ['ZIP'] },
  { name: 'libemu_capcom.so', file: 'libemu_capcom.so', extensions: ['ZIP'] },
  { name: 'libemu_extend.so', file: 'libemu_extend.so', extensions: ['ZIP'] },
  { name: 'libemu_fba3100.so', file: 'libemu_fba3100.so', extensions: ['ZIP'] },
  { name: 'Snes9x', file: 'libemu_snes9x.so', extensions: ['SMC', 'SFC', 'SWC', 'FIG'] },
  {
    name: 'Snes9x 2005',
    file: 'libemu_sfc.so',
    extensions: ['SMC', 'FIG', 'SFC', 'GD3', 'GD7', 'DX2', 'BSX', 'SWC'],
  },
  {
    name: 'Snes9x 2010',
    file: 'libemu_snes9x2010.so',
    extensions: ['SMC', 'FIG', 'SFC', 'GD3', 'GD7', 'DX2', 'BSX', 'SWC'],
  },
  { name: 'mgba', file: 'libemu_mgba.so', extensions: ['GBA', 'GB', 'GBC'] },
  { name: 'gpSP', file: 'libemu_gpsp.so', extensions: ['GBA'] },
  { name: 'VBA-M', file: 'libemu_vbam.so', extensions: ['GBA'] },
  { name: 'picodrive', file: 'libemu_md.so', extensions: ['BIN', 'GEN', 'SMD', 'MD', 'SMS', 'GG'] },
  { name: 'FCEUmm', file: 'libemu_nes.so', extensions: ['NES', 'FDS', 'UNIF', 'UNF'] },
  { name: 'NEStopia', file: 'libemu_nestopia.so', extensions: ['NES'] },
  { name: 'Stella', file: 'libemu_stella.so', extensions: ['A26'] },
  { name: 'Atari5200', file: 'libemu_a5200.so', extensions: ['A52', 'BIN', 'CAR'] },
  { name: 'ProSystem', file: 'libemu_prosystem.so', extensions: ['A78'] },
  { name: 'Handy', file: 'libemu_handy.so', extensions: ['LNX', 'LYX'] },
  { name: 'NeoPop', file: 'libemu_ngp.so', extensions: ['NGP', 'NGC', 'NPC'] },
  { name: 'Mednafen PCE', file: 'libemu_pce.so', extensions: ['PCE', 'SGX'] },
  { name: 'WonderSwan', file: 'libemu_wswan.so', extensions: ['WS', 'WSC'] },
  { name: 'TGB Dual', file: 'libemu_tgbdual.so', extensions: ['GB', 'GBC', 'SGB'] },
];

/**
 * Generates an upgraded CUBEGM/CORES/CONFIG.XML matching the ICUBE/RKGAME firmware schema,
 * filtered to only the .so cores that actually exist in the backup when availableCoreFiles is supplied.
 */
export function buildUpgradedCubegmConfigXml(availableCoreFiles?: Set<string>): string {
  const lines: string[] = ['<?xml version="1.0" encoding="utf-8" ?>'];
  for (const core of CUBEGM_COMPLETE_CORES) {
    if (
      availableCoreFiles &&
      availableCoreFiles.size > 0 &&
      !availableCoreFiles.has(core.file.toLowerCase())
    ) {
      continue;
    }
    lines.push('<core>');
    lines.push(`<emucore name="${core.name}" file="${core.file}" />`);
    for (const ext of core.extensions) {
      lines.push(`<supported_extensions>${ext}</supported_extensions>`);
    }
    lines.push('</core>');
    lines.push('');
  }
  return lines.join('\r\n');
}

const FONT_5X7: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

/**
 * Generates an uncompressed 24-bit Windows BMP boot splash ("THDR RETROCADE / OFFLINE TV TEST")
 * sized exactly to match the CUBEGM stick's xgame-logo.bmp framebuffer dimensions.
 */
export function buildThdrBootLogoBmp(width = 1280, height = 720): Buffer {
  const safeW = Math.max(160, Math.min(1920, Math.floor(width)));
  const safeH = Math.max(120, Math.min(1080, Math.floor(height)));
  const rowStride = Math.ceil((safeW * 3) / 4) * 4;
  const pixelDataSize = rowStride * safeH;
  const fileSize = 54 + pixelDataSize;
  const buf = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER (14 bytes)
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);

  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(safeW, 18);
  buf.writeInt32LE(safeH, 22); // bottom-up DIB
  buf.writeUInt16LE(1, 26); // planes
  buf.writeUInt16LE(24, 28); // 24-bit BGR
  buf.writeUInt32LE(0, 30); // BI_RGB
  buf.writeUInt32LE(pixelDataSize, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);

  const setPixel = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || x >= safeW || y < 0 || y >= safeH) return;
    const bmpY = safeH - 1 - y;
    const offset = 54 + bmpY * rowStride + x * 3;
    buf[offset] = b;
    buf[offset + 1] = g;
    buf[offset + 2] = r;
  };

  // Deep retro cobalt gradient background with subtle scanlines
  for (let y = 0; y < safeH; y++) {
    const t = y / Math.max(1, safeH - 1);
    const scan = y % 4 === 0 ? 0.88 : 1.0;
    const r = Math.round((9 + t * 14) * scan);
    const g = Math.round((13 + t * 20) * scan);
    const b = Math.round((34 + t * 38) * scan);
    for (let x = 0; x < safeW; x++) {
      setPixel(x, y, r, g, b);
    }
  }

  // Gold frame border
  const pad = Math.max(12, Math.floor(Math.min(safeW, safeH) * 0.05));
  const thickness = Math.max(3, Math.floor(Math.min(safeW, safeH) * 0.008));
  for (let y = pad; y < safeH - pad; y++) {
    for (let t = 0; t < thickness; t++) {
      setPixel(pad + t, y, 250, 204, 21);
      setPixel(safeW - pad - 1 - t, y, 250, 204, 21);
    }
  }
  for (let x = pad; x < safeW - pad; x++) {
    for (let t = 0; t < thickness; t++) {
      setPixel(x, pad + t, 250, 204, 21);
      setPixel(x, safeH - pad - 1 - t, 250, 204, 21);
    }
  }

  const drawText = (
    text: string,
    centerY: number,
    scale: number,
    r: number,
    g: number,
    b: number,
  ) => {
    const charW = 6 * scale;
    const totalW = text.length * charW - scale;
    const startX = Math.floor((safeW - totalW) / 2);
    const startY = Math.floor(centerY - (7 * scale) / 2);
    for (let ci = 0; ci < text.length; ci++) {
      const glyph = FONT_5X7[text[ci].toUpperCase()] ?? FONT_5X7[' '];
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy][gx] !== '1') continue;
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              setPixel(
                startX + ci * charW + gx * scale + sx,
                startY + gy * scale + sy,
                r,
                g,
                b,
              );
            }
          }
        }
      }
    }
  };

  const titleScale = Math.max(2, Math.floor(safeW / 100));
  const subScale = Math.max(1, Math.floor(titleScale * 0.5));
  drawText('THDR RETROCADE', Math.floor(safeH * 0.44), titleScale, 0, 240, 255);
  drawText('OFFLINE TV TEST', Math.floor(safeH * 0.62), subScale, 250, 204, 21);

  return buf;
}

export interface CubegmTestExportResult {
  outputDir: string;
  copiedFirmwareFiles: number;
  copiedSampleRoms: number;
  systemsIncluded: Record<string, number>;
  logoDimensions: string;
}

const DEFAULT_TEST_SYSTEMS = ['NES', 'SNES', 'GBA', 'GENESIS', 'ARCADE'];

/**
 * Builds a compact, bootable CUBEGM test SD folder from an extracted retrobak folder
 * (containing CUBEGM/ and ROMS/), upgrading CONFIG.XML and writing a matching-size THDR logo.
 */
export function buildCubegmTestFolderFromExtracted(
  sourceBackupDir: string,
  outputDir: string,
  options?: { romsPerSystem?: number; systems?: string[] },
): CubegmTestExportResult {
  if (
    process.platform !== 'win32' &&
    (/^[A-Za-z]:[\\/]/.test(sourceBackupDir.trim()) ||
      /^[A-Za-z]:[\\/]/.test(outputDir.trim()))
  ) {
    throw new Error(
      'This web server runs in the cloud and cannot read Windows paths like C:\\ or F:\\ directly. Refresh/republish to use the browser File Explorer picker ("Browse Backup Folder" & "Select SD Card & Build"), or run the Windows 11 desktop app.',
    );
  }

  const srcRoot = path.resolve(sourceBackupDir);
  const srcCubegm = path.join(srcRoot, 'CUBEGM');
  const srcRoms = path.join(srcRoot, 'ROMS');

  if (!fs.existsSync(srcCubegm) || !fs.existsSync(srcRoms)) {
    throw new Error(
      `Expected CUBEGM and ROMS folders inside ${srcRoot}. Extract retrobak.zip or pass its extracted retrobak folder.`,
    );
  }

  const outRoot = path.resolve(outputDir);
  const outCubegm = path.join(outRoot, 'CUBEGM');
  const outRoms = path.join(outRoot, 'ROMS');
  fs.mkdirSync(outCubegm, { recursive: true });
  fs.mkdirSync(outRoms, { recursive: true });
  fs.mkdirSync(path.join(outCubegm, 'SAVES'), { recursive: true });
  fs.mkdirSync(path.join(outCubegm, 'STATES'), { recursive: true });

  let copiedFirmwareFiles = 0;
  const copyRecursiveSkipSaves = (src: string, dst: string) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const upper = entry.name.toUpperCase();
      if (src === srcCubegm && (upper === 'SAVES' || upper === 'STATES')) {
        continue;
      }
      const srcPath = path.join(src, entry.name);
      const dstPath = path.join(dst, entry.name);
      if (entry.isDirectory()) {
        copyRecursiveSkipSaves(srcPath, dstPath);
      } else if (entry.isFile()) {
        fs.copyFileSync(srcPath, dstPath);
        copiedFirmwareFiles++;
      }
    }
  };

  copyRecursiveSkipSaves(srcCubegm, outCubegm);

  // Upgrade CONFIG.XML based on actual .so cores present in CUBEGM/CORES
  const outCoresDir = path.join(outCubegm, 'CORES');
  const coreFiles = new Set<string>();
  if (fs.existsSync(outCoresDir)) {
    for (const name of fs.readdirSync(outCoresDir)) {
      if (name.toLowerCase().endsWith('.so')) {
        coreFiles.add(name.toLowerCase());
      }
    }
    const origConfig = path.join(outCoresDir, 'CONFIG.XML');
    if (fs.existsSync(origConfig)) {
      fs.copyFileSync(origConfig, path.join(outCoresDir, 'CONFIG.XML.orig'));
    }
    fs.writeFileSync(origConfig, buildUpgradedCubegmConfigXml(coreFiles), 'utf8');
  }

  // Generate custom THDR RETROCADE boot splash matching original xgame-logo.bmp size
  let logoW = 1280;
  let logoH = 720;
  const logoPath = path.join(outCubegm, 'xgame-logo.bmp');
  if (fs.existsSync(logoPath)) {
    const origBuf = fs.readFileSync(logoPath);
    if (origBuf.length >= 26 && origBuf.toString('ascii', 0, 2) === 'BM') {
      const w = origBuf.readInt32LE(18);
      const h = Math.abs(origBuf.readInt32LE(22));
      if (w >= 160 && w <= 1920 && h >= 120 && h <= 1080) {
        logoW = w;
        logoH = h;
      }
    }
    fs.copyFileSync(logoPath, path.join(outCubegm, 'xgame-logo.bmp.orig'));
  }
  fs.writeFileSync(logoPath, buildThdrBootLogoBmp(logoW, logoH));

  // Copy ROMS/ROOT.DAT if present
  const rootDat = path.join(srcRoms, 'ROOT.DAT');
  if (fs.existsSync(rootDat)) {
    fs.copyFileSync(rootDat, path.join(outRoms, 'ROOT.DAT'));
  }

  // Copy a small sample of ROMs per console so the test SD card builds fast
  const romsPerSystem = Math.max(1, Math.min(25, options?.romsPerSystem ?? 5));
  const targetSystems = options?.systems ?? DEFAULT_TEST_SYSTEMS;
  const systemsIncluded: Record<string, number> = {};
  let copiedSampleRoms = 0;

  for (const sysName of targetSystems) {
    const srcSysDir = fs
      .readdirSync(srcRoms, { withFileTypes: true })
      .find((d) => d.isDirectory() && d.name.toLowerCase() === sysName.toLowerCase());
    if (!srcSysDir) continue;

    const fullSrcDir = path.join(srcRoms, srcSysDir.name);
    const fullDstDir = path.join(outRoms, srcSysDir.name);
    fs.mkdirSync(fullDstDir, { recursive: true });

    let count = 0;
    for (const file of fs.readdirSync(fullSrcDir, { withFileTypes: true })) {
      if (!file.isFile()) continue;
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xml') || lower.endsWith('.txt') || lower.endsWith('.dat')) {
        fs.copyFileSync(path.join(fullSrcDir, file.name), path.join(fullDstDir, file.name));
        continue;
      }
      if (count >= romsPerSystem) continue;
      fs.copyFileSync(path.join(fullSrcDir, file.name), path.join(fullDstDir, file.name));
      count++;
      copiedSampleRoms++;
    }
    systemsIncluded[srcSysDir.name] = count;
  }

  return {
    outputDir: outRoot,
    copiedFirmwareFiles,
    copiedSampleRoms,
    systemsIncluded,
    logoDimensions: `${logoW}x${logoH} 24-bit BMP`,
  };
}
