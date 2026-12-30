export interface DesktopBridgeApi {
  isElectron: true;
  platform: string;
  coresDir: string;
  pickUsbDriveFolder: () => Promise<string | null>;
  openPathInExplorer: (targetPath: string) => Promise<boolean>;
  readUsbFileBase64: (filePath: string) => Promise<{ base64: string; sizeBytes: number } | null>;
}

declare global {
  interface Window {
    thdrDesktop?: DesktopBridgeApi;
  }
}

export function getDesktopBridge(): DesktopBridgeApi | null {
  if (typeof window === 'undefined') return null;
  return window.thdrDesktop ?? null;
}

export function isDesktopApp(): boolean {
  return Boolean(getDesktopBridge()?.isElectron);
}

export function getDesktopPlatformLabel(): string | null {
  const bridge = getDesktopBridge();
  if (!bridge) return null;
  if (bridge.platform === 'win32') return 'Windows 11 Desktop (Electron)';
  if (bridge.platform === 'darwin') return 'macOS Desktop (Electron)';
  return `Desktop (${bridge.platform})`;
}
