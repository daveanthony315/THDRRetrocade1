import { zipSync } from 'fflate';
import {
  DirectWriteBlockedError,
  isCrossOriginSubframe,
  supportsDirectSdCardWrite,
} from './sdCardExporter';

export interface CubegmCoreRule {
  name: string;
  file: string;
  extensions: string[];
}

export const CUBEGM_BROWSER_CORES: CubegmCoreRule[] = [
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

const DEFAULT_TEST_SYSTEMS = ['NES', 'SNES', 'GBA', 'GENESIS', 'ARCADE'];

function buildConfigXml(availableCores: Set<string>): string {
  const lines: string[] = ['<?xml version="1.0" encoding="utf-8" ?>'];
  for (const core of CUBEGM_BROWSER_CORES) {
    if (availableCores.size > 0 && !availableCores.has(core.file.toLowerCase())) {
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

function buildThdrBootLogoBmpBytes(width = 1280, height = 720): Uint8Array {
  const safeW = Math.max(160, Math.min(1920, Math.floor(width)));
  const safeH = Math.max(120, Math.min(1080, Math.floor(height)));
  const rowStride = Math.ceil((safeW * 3) / 4) * 4;
  const pixelDataSize = rowStride * safeH;
  const fileSize = 54 + pixelDataSize;
  const bytes = new Uint8Array(fileSize);
  const view = new DataView(bytes.buffer);

  bytes[0] = 0x42; // B
  bytes[1] = 0x4d; // M
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);

  view.setUint32(14, 40, true);
  view.setInt32(18, safeW, true);
  view.setInt32(22, safeH, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelDataSize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);

  const setPixel = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || x >= safeW || y < 0 || y >= safeH) return;
    const bmpY = safeH - 1 - y;
    const offset = 54 + bmpY * rowStride + x * 3;
    bytes[offset] = b;
    bytes[offset + 1] = g;
    bytes[offset + 2] = r;
  };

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

  return bytes;
}

export interface StagedCubegmBackup {
  folderLabel: string;
  hasCubegm: boolean;
  hasRoms: boolean;
  coreCount: number;
  firmwareFiles: Array<{ relPath: string; file: File }>;
  romFiles: Array<{ relPath: string; sysFolder: string; file: File }>;
  rootDatFile?: File;
  origLogoFile?: File;
  origConfigFile?: File;
}

/**
 * Indexes a user-picked extracted retrobak folder in the browser without copying bytes into RAM.
 */
export function indexStagedCubegmBackup(files: FileList): StagedCubegmBackup {
  const arr = Array.from(files);
  const firstRel =
    ((arr[0] as File & { webkitRelativePath?: string })?.webkitRelativePath ||
      '')
      .replace(/\\/g, '/');
  const folderLabel = firstRel.split('/')[0] || 'retrobak';

  let hasCubegm = false;
  let hasRoms = false;
  let coreCount = 0;
  let rootDatFile: File | undefined;
  let origLogoFile: File | undefined;
  let origConfigFile: File | undefined;
  const firmwareFiles: Array<{ relPath: string; file: File }> = [];
  const romFiles: Array<{ relPath: string; sysFolder: string; file: File }> = [];

  for (const file of arr) {
    const rawRel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name;
    const parts = rawRel.replace(/\\/g, '/').split('/').filter(Boolean);
    const cubegmIdx = parts.findIndex((p) => p.toUpperCase() === 'CUBEGM');
    const romsIdx = parts.findIndex((p) => p.toUpperCase() === 'ROMS');

    if (cubegmIdx >= 0) {
      hasCubegm = true;
      const subParts = parts.slice(cubegmIdx + 1);
      if (subParts.length === 0) continue;
      const firstSub = subParts[0].toUpperCase();
      if (firstSub === 'SAVES' || firstSub === 'STATES') continue;
      const relPath = `CUBEGM/${subParts.join('/')}`;
      if (subParts.length === 1 && subParts[0].toLowerCase() === 'xgame-logo.bmp') {
        origLogoFile = file;
      }
      if (
        subParts.length === 2 &&
        subParts[0].toUpperCase() === 'CORES' &&
        subParts[1].toUpperCase() === 'CONFIG.XML'
      ) {
        origConfigFile = file;
      }
      if (
        subParts.length === 2 &&
        subParts[0].toUpperCase() === 'CORES' &&
        subParts[1].toLowerCase().endsWith('.so')
      ) {
        coreCount++;
      }
      firmwareFiles.push({ relPath, file });
    } else if (romsIdx >= 0) {
      hasRoms = true;
      const subParts = parts.slice(romsIdx + 1);
      if (subParts.length === 1 && subParts[0].toUpperCase() === 'ROOT.DAT') {
        rootDatFile = file;
      } else if (subParts.length >= 2) {
        romFiles.push({
          relPath: `ROMS/${subParts.join('/')}`,
          sysFolder: subParts[0],
          file,
        });
      }
    }
  }

  return {
    folderLabel,
    hasCubegm,
    hasRoms,
    coreCount,
    firmwareFiles,
    romFiles,
    rootDatFile,
    origLogoFile,
    origConfigFile,
  };
}

interface DirHandleLike {
  name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandleLike>;
  getFileHandle(
    name: string,
    opts?: { create?: boolean },
  ): Promise<{
    createWritable(): Promise<{
      write(data: Uint8Array): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

async function writeToDir(
  root: DirHandleLike,
  relPath: string,
  bytes: Uint8Array,
): Promise<void> {
  const parts = relPath.split('/').filter(Boolean);
  const name = parts.pop();
  if (!name) return;
  let dir = root;
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  const fh = await dir.getFileHandle(name, { create: true });
  const writable = await fh.createWritable();
  try {
    await writable.write(bytes);
  } finally {
    await writable.close();
  }
}

export async function buildCubegmTestFromStaged(
  staged: StagedCubegmBackup,
  mode: 'dir' | 'zip',
  romsPerSystem = 5,
): Promise<{
  outputDir: string;
  copiedFirmwareFiles: number;
  copiedSampleRoms: number;
  logoDimensions: string;
}> {
  if (!staged.hasCubegm || !staged.hasRoms) {
    throw new Error(
      'Selected folder must contain both CUBEGM and ROMS subfolders (extract retrobak.zip first).',
    );
  }

  let rootHandle: DirHandleLike | null = null;
  if (mode === 'dir') {
    if (!supportsDirectSdCardWrite()) {
      throw new DirectWriteBlockedError(
        isCrossOriginSubframe()
          ? 'Direct SD card folder access is blocked inside the embedded preview frame. Open this app in its own browser tab, or click Download Test SD ZIP.'
          : 'Direct SD card writing requires Chrome, Edge, or Brave on desktop. Use Download Test SD ZIP on this browser.',
      );
    }
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: {
          mode?: 'read' | 'readwrite';
        }) => Promise<DirHandleLike>;
      }
    ).showDirectoryPicker;
    try {
      rootHandle = await picker({ mode: 'readwrite' });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'SecurityError') {
        throw new DirectWriteBlockedError(
          'Browser frame policy blocked File Explorer folder access. Open this app in its own browser tab or download the Test SD ZIP.',
        );
      }
      throw err;
    }
  }

  const zipMap: Record<string, Uint8Array> = {};
  const emit = async (relPath: string, bytes: Uint8Array) => {
    if (rootHandle) {
      await writeToDir(rootHandle, relPath, bytes);
    } else {
      zipMap[relPath] = bytes;
    }
  };

  let copiedFirmwareFiles = 0;
  const coreFiles = new Set<string>();
  for (const item of staged.firmwareFiles) {
    const lower = item.relPath.toLowerCase();
    if (lower.startsWith('cubegm/cores/') && lower.endsWith('.so')) {
      coreFiles.add(item.file.name.toLowerCase());
    }
    await emit(item.relPath, new Uint8Array(await item.file.arrayBuffer()));
    copiedFirmwareFiles++;
  }

  if (staged.origConfigFile) {
    await emit(
      'CUBEGM/CORES/CONFIG.XML.orig',
      new Uint8Array(await staged.origConfigFile.arrayBuffer()),
    );
  }
  await emit(
    'CUBEGM/CORES/CONFIG.XML',
    new TextEncoder().encode(buildConfigXml(coreFiles)),
  );

  let logoW = 1280;
  let logoH = 720;
  if (staged.origLogoFile) {
    const origBytes = new Uint8Array(await staged.origLogoFile.arrayBuffer());
    if (origBytes.byteLength >= 26 && origBytes[0] === 0x42 && origBytes[1] === 0x4d) {
      const view = new DataView(
        origBytes.buffer,
        origBytes.byteOffset,
        origBytes.byteLength,
      );
      const w = view.getInt32(18, true);
      const h = Math.abs(view.getInt32(22, true));
      if (w >= 160 && w <= 1920 && h >= 120 && h <= 1080) {
        logoW = w;
        logoH = h;
      }
    }
    await emit('CUBEGM/xgame-logo.bmp.orig', origBytes);
  }
  await emit('CUBEGM/xgame-logo.bmp', buildThdrBootLogoBmpBytes(logoW, logoH));

  if (staged.rootDatFile) {
    await emit(
      'ROMS/ROOT.DAT',
      new Uint8Array(await staged.rootDatFile.arrayBuffer()),
    );
  }

  const perSysCount = new Map<string, number>();
  const targetLower = new Set(DEFAULT_TEST_SYSTEMS.map((s) => s.toLowerCase()));
  let copiedSampleRoms = 0;

  for (const rom of staged.romFiles) {
    const sysKey = rom.sysFolder.toLowerCase();
    if (!targetLower.has(sysKey)) continue;
    const lowerName = rom.file.name.toLowerCase();
    if (
      lowerName.endsWith('.xml') ||
      lowerName.endsWith('.txt') ||
      lowerName.endsWith('.dat')
    ) {
      await emit(rom.relPath, new Uint8Array(await rom.file.arrayBuffer()));
      continue;
    }
    const used = perSysCount.get(sysKey) ?? 0;
    if (used >= romsPerSystem) continue;
    await emit(rom.relPath, new Uint8Array(await rom.file.arrayBuffer()));
    perSysCount.set(sysKey, used + 1);
    copiedSampleRoms++;
  }

  if (rootHandle) {
    await rootHandle.getDirectoryHandle('CUBEGM', { create: true }).then((d) =>
      Promise.all([
        d.getDirectoryHandle('SAVES', { create: true }),
        d.getDirectoryHandle('STATES', { create: true }),
      ]),
    );
    return {
      outputDir: rootHandle.name || 'Selected SD Card',
      copiedFirmwareFiles,
      copiedSampleRoms,
      logoDimensions: `${logoW}x${logoH} 24-bit BMP`,
    };
  }

  const archiveBytes = zipSync(zipMap, { level: 0 });
  const blob = new Blob([archiveBytes.buffer as ArrayBuffer], {
    type: 'application/zip',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'THDR-RetroCade-CUBEGM-Test-SD.zip';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);

  return {
    outputDir: 'THDR-RetroCade-CUBEGM-Test-SD.zip',
    copiedFirmwareFiles,
    copiedSampleRoms,
    logoDimensions: `${logoW}x${logoH} 24-bit BMP`,
  };
}
