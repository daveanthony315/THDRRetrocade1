import { Capacitor, registerPlugin } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { StatusBar, Style } from '@capacitor/status-bar';

export const APP_VERSION = '0.1.0-beta.1';
export const ANDROID_APP_ID = 'com.classicarcade.retrocade';
export const ANDROID_MIN_SDK = 24; // Android 7.0 Nougat

export interface NativeImportedFile {
  fileName: string;
  relativePath: string;
  sha256: string;
  sizeBytes: number;
  sourcePath?: string;
}

export interface NativeSafImportResult {
  cancelled: boolean;
  imported: NativeImportedFile[];
  duplicates: Array<{
    fileName: string;
    sha256: string;
    sizeBytes: number;
    sourcePath?: string;
  }>;
}

export interface NativeSafFolderImportResult extends NativeSafImportResult {
  folderName: string;
  scannedCount: number;
  skippedNonRomCount: number;
}

export interface NativeStorageSummary {
  rootPath: string;
  totalBytes: number;
  romCount: number;
  biosCount: number;
  saveCount: number;
}

export interface ClassicArcadeStoragePluginInterface {
  pickAndImportFiles(options: {
    category: 'roms' | 'bios';
    allowMultiple?: boolean;
  }): Promise<NativeSafImportResult>;
  pickAndImportFolder(options?: {
    category?: 'roms' | 'bios';
  }): Promise<NativeSafFolderImportResult>;
  writePrivateFile(options: {
    category: 'roms' | 'bios' | 'saves' | 'backups';
    fileName: string;
    base64Data: string;
  }): Promise<NativeImportedFile>;
  readPrivateFile(options: {
    relativePath: string;
  }): Promise<{ base64Data: string; sizeBytes: number }>;
  deletePrivateFile(options: {
    relativePath: string;
  }): Promise<{ deleted: boolean }>;
  getStorageSummary(): Promise<NativeStorageSummary>;
  exportBackupJson(options: {
    jsonContent: string;
    fileName?: string;
  }): Promise<{ exported: boolean; uri?: string }>;
}

export interface NativeAndroidController {
  deviceId: number;
  name: string;
  vendorId: number;
  productId: number;
  isExternal: boolean;
}

export interface ClassicArcadeGamepadPluginInterface {
  listConnectedControllers(): Promise<{
    controllers: NativeAndroidController[];
  }>;
  addListener(
    eventName: 'controllersChanged',
    listenerFunc: (data: { controllers: NativeAndroidController[] }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'gamepadKeyEvent',
    listenerFunc: (data: {
      deviceId: number;
      deviceName: string;
      keyCode: number;
      pressed: boolean;
    }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'gamepadAxisEvent',
    listenerFunc: (data: { deviceId: number; x: number; y: number }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

export const ClassicArcadeStorage =
  registerPlugin<ClassicArcadeStoragePluginInterface>('ClassicArcadeStorage');

export const ClassicArcadeGamepad =
  registerPlugin<ClassicArcadeGamepadPluginInterface>('ClassicArcadeGamepad');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export function getPlatformLabel(): string {
  if (isNativeAndroid()) return 'Android (Capacitor Native)';
  if (Capacitor.isNativePlatform()) return `Native (${Capacitor.getPlatform()})`;
  return 'Web / PWA';
}

// === Configurable Backend URL & Offline-First Network Handling ===

export interface BackendSettings {
  apiBaseUrl: string; // Empty string on web = same origin; on Android = user-configured HTTPS backend
  offlineOnlyMode: boolean;
  preferSafImportOnAndroid: boolean;
  showTouchControls: 'auto' | 'always' | 'hidden';
}

const BACKEND_SETTINGS_KEY = 'classic_arcade_android_settings_v1';

const ENV_API_BASE = (
  (import.meta.env?.VITE_API_BASE_URL as string | undefined) || ''
)
  .trim()
  .replace(/\/+$/, '');

export const DEFAULT_BACKEND_SETTINGS: BackendSettings = {
  apiBaseUrl: ENV_API_BASE,
  offlineOnlyMode: false,
  preferSafImportOnAndroid: true,
  showTouchControls: 'auto',
};

export function normalizeBackendUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    // Reject localhost on physical Android unless explicitly on local LAN IP
    return `${u.protocol}//${u.host}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return '';
  }
}

export function loadBackendSettings(): BackendSettings {
  try {
    const raw = localStorage.getItem(BACKEND_SETTINGS_KEY);
    if (!raw) return DEFAULT_BACKEND_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<BackendSettings>;
    return {
      ...DEFAULT_BACKEND_SETTINGS,
      ...parsed,
      apiBaseUrl:
        typeof parsed.apiBaseUrl === 'string'
          ? parsed.apiBaseUrl.trim().replace(/\/+$/, '')
          : DEFAULT_BACKEND_SETTINGS.apiBaseUrl,
    };
  } catch {
    return DEFAULT_BACKEND_SETTINGS;
  }
}

export function saveBackendSettings(next: BackendSettings): void {
  try {
    localStorage.setItem(BACKEND_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Resolves a backend API path (e.g. '/api/emudeck/catalog') safely for Web and Android.
 * Throws a clear user-facing error if Offline-Only Mode is active or if Android has no backend URL set.
 */
export function resolveApiUrl(apiPath: string): string {
  const settings = loadBackendSettings();
  if (settings.offlineOnlyMode) {
    throw new Error(
      'Offline-Only Mode is enabled. Disable it in Cores & Settings to access online catalogs.',
    );
  }
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;

  if (settings.apiBaseUrl) {
    return `${settings.apiBaseUrl}${normalizedPath}`;
  }

  if (isNativePlatform()) {
    throw new Error(
      'No Classic Arcade backend URL is configured for Android yet. Open Cores & Settings → Online Services to set your hosted HTTPS server URL, or continue using Classic Arcade offline.',
    );
  }

  return normalizedPath;
}

export interface BackendHealthResult {
  reachable: boolean;
  version?: string;
  message: string;
}

export async function checkBackendHealth(
  customBaseUrl?: string,
): Promise<BackendHealthResult> {
  try {
    const base =
      customBaseUrl !== undefined
        ? normalizeBackendUrl(customBaseUrl)
        : loadBackendSettings().apiBaseUrl;

    let url = '/api/health';
    if (base) {
      url = `${base}/api/health`;
    } else if (isNativePlatform()) {
      return {
        reachable: false,
        message: 'No backend URL configured. Running in Offline-First mode.',
      };
    }

    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        reachable: false,
        message: `Server responded with HTTP ${res.status}.`,
      };
    }
    const json = (await res.json()) as {
      ok?: boolean;
      version?: string;
    };
    return {
      reachable: Boolean(json.ok),
      version: json.version,
      message: json.ok
        ? `Connected to Classic Arcade backend (${json.version || 'online'}).`
        : 'Server returned unexpected health response.',
    };
  } catch {
    return {
      reachable: false,
      message: 'Backend server unreachable. Offline features remain fully active.',
    };
  }
}

export async function getNetworkOnlineStatus(): Promise<{
  connected: boolean;
  connectionType: string;
}> {
  if (isNativePlatform()) {
    try {
      const status = await Network.getStatus();
      return {
        connected: status.connected,
        connectionType: status.connectionType,
      };
    } catch {
      // Fallback to navigator.onLine
    }
  }
  return {
    connected: typeof navigator !== 'undefined' ? navigator.onLine : true,
    connectionType:
      typeof navigator !== 'undefined' && navigator.onLine ? 'web' : 'none',
  };
}

export async function initAndroidChrome(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#0B0518' });
  } catch {
    // Ignore on unsupported Android WebView configurations
  }
}

export async function setAndroidImmersiveFullscreen(enabled: boolean): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    if (enabled) {
      await StatusBar.hide();
    } else {
      await StatusBar.show();
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#0B0518' });
    }
  } catch {
    // Ignore on unsupported Android WebView configurations
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}
