import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;
const authorizedUsbRoots = new Set<string>();
const authorizedSdWriteRoots = new Set<string>();

function isPathWithinRoots(candidate: string, roots: Set<string>): boolean {
  const resolved = path.resolve(candidate);
  const normCandidate =
    process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  for (const root of roots) {
    const normRoot = process.platform === 'win32' ? root.toLowerCase() : root;
    const prefix = normRoot.endsWith(path.sep)
      ? normRoot
      : `${normRoot}${path.sep}`;
    if (normCandidate === normRoot || normCandidate.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

function getCoresDir(): string {
  return path.join(app.getPath('userData'), 'cores');
}

function findAvailablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3000;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for local THDR RetroCade backend at ${baseUrl}`);
}

async function ensureBackendServer(): Promise<string> {
  // In dev mode (win:dev), server.ts is already started on http://127.0.0.1:3000
  if (!app.isPackaged && process.env.THDR_DEV_URL) {
    return process.env.THDR_DEV_URL;
  }
  if (!app.isPackaged) {
    try {
      const res = await fetch('http://127.0.0.1:3000/api/health');
      if (res.ok) return 'http://127.0.0.1:3000';
    } catch {
      // Fall through to launch bundled server
    }
  }

  const port = await findAvailablePort();
  const coresDir = getCoresDir();
  await fs.mkdir(coresDir, { recursive: true });

  const serverEntry = path.join(__dirname, 'server.mjs');
  const distDir = path.join(__dirname, '../dist');

  serverProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      THDR_DESKTOP: '1',
      HOST: '127.0.0.1',
      PORT: String(port),
      THDR_CORES_DIR: coresDir,
      THDR_DIST_DIR: distDir,
    },
    stdio: 'inherit',
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForHealth(baseUrl);
  return baseUrl;
}

async function createMainWindow(baseUrl: string): Promise<void> {
  const isWin = process.platform === 'win32';

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'THDR RetroCade — Windows 11 PC Edition',
    autoHideMenuBar: true,
    backgroundColor: '#090D22',
    ...(isWin ? { backgroundMaterial: 'mica' as const } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  await mainWindow.loadURL(baseUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('desktop:pick-usb-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select USB Gaming Hard Drive or ROM Folder',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const picked = path.resolve(result.filePaths[0]);
  authorizedUsbRoots.add(picked);
  return picked;
});

ipcMain.handle('desktop:pick-sd-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select SD Card Drive or Output Folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const picked = path.resolve(result.filePaths[0]);
  authorizedSdWriteRoots.add(picked);
  return picked;
});

ipcMain.handle(
  'desktop:ensure-sd-dir',
  async (_event, rootDir: string, relativeDir: string) => {
    if (!rootDir || !relativeDir) return false;
    if (!authorizedSdWriteRoots.has(path.resolve(rootDir))) return false;
    const cleanRel = relativeDir.replace(/\\/g, '/').replace(/^\/+/, '');
    if (cleanRel.includes('..')) return false;
    const target = path.resolve(rootDir, cleanRel);
    if (!isPathWithinRoots(target, authorizedSdWriteRoots)) return false;
    await fs.mkdir(target, { recursive: true });
    return true;
  },
);

ipcMain.handle(
  'desktop:write-sd-file',
  async (
    _event,
    rootDir: string,
    relativePath: string,
    dataBase64: string,
  ) => {
    if (!rootDir || !relativePath || typeof dataBase64 !== 'string') return false;
    const resolvedRoot = path.resolve(rootDir);
    if (!authorizedSdWriteRoots.has(resolvedRoot)) return false;
    const cleanRel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanRel || cleanRel.includes('..')) return false;
    const target = path.resolve(resolvedRoot, cleanRel);
    if (!isPathWithinRoots(target, new Set([resolvedRoot]))) return false;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, Buffer.from(dataBase64, 'base64'));
    return true;
  },
);

ipcMain.handle('desktop:open-path', async (_event, targetPath: string) => {
  if (!targetPath) return false;
  const err = await shell.openPath(targetPath);
  return err === '';
});

ipcMain.handle('desktop:read-usb-file', async (_event, filePath: string) => {
  if (!filePath) return null;
  const resolved = path.resolve(filePath);
  const normCandidate = process.platform === 'win32' ? resolved.toLowerCase() : resolved;

  let allowed = false;
  for (const root of authorizedUsbRoots) {
    const normRoot = process.platform === 'win32' ? root.toLowerCase() : root;
    const prefix = normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`;
    if (normCandidate === normRoot || normCandidate.startsWith(prefix)) {
      allowed = true;
      break;
    }
  }
  if (!allowed) return null;

  try {
    const buf = await fs.readFile(resolved);
    return {
      base64: buf.toString('base64'),
      sizeBytes: buf.byteLength,
    };
  } catch {
    return null;
  }
});

app.whenReady().then(async () => {
  const baseUrl = await ensureBackendServer();
  await createMainWindow(baseUrl);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow(baseUrl);
    }
  });
});

app.on('before-quit', () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
    serverProcess = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
