import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('thdrDesktop', {
  isElectron: true,
  platform: process.platform,
  coresDir: '%APPDATA%\\THDRRetrocade1\\cores',
  pickUsbDriveFolder: (): Promise<string | null> =>
    ipcRenderer.invoke('desktop:pick-usb-folder'),
  openPathInExplorer: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('desktop:open-path', targetPath),
  readUsbFileBase64: (
    filePath: string,
  ): Promise<{ base64: string; sizeBytes: number } | null> =>
    ipcRenderer.invoke('desktop:read-usb-file', filePath),
});
