import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Usb,
} from 'lucide-react';
import { formatBytes, GameEntry, SYSTEM_BY_ID, SystemId } from '../domain/game';
import { resolveApiUrl } from '../platform/androidBridge';
import { getDesktopBridge } from '../platform/desktopBridge';

export interface MountedDriveInfo {
  id: string;
  label: string;
  rootPath: string;
  driveType: 'usb' | 'removable' | 'fixed' | 'network';
  isExternal: boolean;
  totalBytes: number;
  freeBytes: number;
  fileSystem?: string;
}

export interface ScannedDriveRomItem {
  fullPath: string;
  relativePath: string;
  fileName: string;
  title: string;
  extension: string;
  sizeBytes: number;
  systemId: string;
  folderHint: string;
  isBios: boolean;
}

export interface DriveScanResponse {
  rootPath: string;
  driveLabel: string;
  scannedFiles: number;
  roms: ScannedDriveRomItem[];
  biosFiles: ScannedDriveRomItem[];
  systemCounts: Record<string, number>;
  truncated: boolean;
}

interface UsbDrivePanelProps {
  games: GameEntry[];
  onMountUsbRoms: (
    roms: ScannedDriveRomItem[],
    driveLabel: string,
    rootPath: string,
  ) => Promise<number>;
  onImportUsbBios: (biosItems: ScannedDriveRomItem[]) => Promise<number>;
  onUnmountUsbRoms: (driveLabel?: string) => Promise<number>;
  onOpenLibrary: () => void;
}

export function UsbDrivePanel({
  games,
  onMountUsbRoms,
  onImportUsbBios,
  onUnmountUsbRoms,
  onOpenLibrary,
}: UsbDrivePanelProps) {
  const [drives, setDrives] = useState<MountedDriveInfo[]>([]);
  const [loadingDrives, setLoadingDrives] = useState(false);
  const [customPath, setCustomPath] = useState('');
  const [scanningPath, setScanningPath] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<DriveScanResponse | null>(null);
  const [mounting, setMounting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const desktopBridge = getDesktopBridge();
  const usbMountedGames = games.filter((g) => Boolean(g.usbDrivePath));

  const refreshDrives = useCallback(async () => {
    setLoadingDrives(true);
    setErrorMsg(null);
    try {
      const res = await fetch(resolveApiUrl('/api/drives'));
      if (!res.ok) {
        throw new Error(`Drive listing failed (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { drives?: MountedDriveInfo[] };
      setDrives(Array.isArray(data.drives) ? data.drives : []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to query Windows / local storage drives. Ensure the local PC server is running.',
      );
    } finally {
      setLoadingDrives(false);
    }
  }, []);

  useEffect(() => {
    void refreshDrives();
  }, [refreshDrives]);

  const handleScanPath = useCallback(async (targetPath: string, label?: string) => {
    const cleaned = targetPath.trim();
    if (!cleaned) return;
    setScanningPath(cleaned);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(resolveApiUrl('/api/drives/scan'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rootPath: cleaned, driveLabel: label }),
      });
      const data = (await res.json()) as DriveScanResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Failed to scan ${cleaned}`);
      }
      setScanResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to scan drive folder.');
    } finally {
      setScanningPath(null);
    }
  }, []);

  const handlePickNativeFolder = useCallback(async () => {
    if (!desktopBridge) return;
    const picked = await desktopBridge.pickUsbDriveFolder();
    if (picked) {
      setCustomPath(picked);
      await handleScanPath(picked);
    }
  }, [desktopBridge, handleScanPath]);

  const handleMountAll = useCallback(async () => {
    if (!scanResult) return;
    setMounting(true);
    setErrorMsg(null);
    try {
      const mountedCount = await onMountUsbRoms(
        scanResult.roms,
        scanResult.driveLabel,
        scanResult.rootPath,
      );
      let biosCount = 0;
      if (scanResult.biosFiles.length > 0) {
        biosCount = await onImportUsbBios(scanResult.biosFiles);
      }
      setSuccessMsg(
        `Mounted ${mountedCount} USB title${mountedCount === 1 ? '' : 's'}${
          biosCount > 0 ? ` and ${biosCount} BIOS file(s)` : ''
        } directly from ${scanResult.driveLabel} (streamed on demand — zero disk duplication).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to mount USB drive ROMs.');
    } finally {
      setMounting(false);
    }
  }, [onImportUsbBios, onMountUsbRoms, scanResult]);

  const handleUnmountAll = useCallback(async () => {
    const removed = await onUnmountUsbRoms();
    setSuccessMsg(`Unmounted ${removed} USB drive title${removed === 1 ? '' : 's'} from library.`);
  }, [onUnmountUsbRoms]);

  return (
    <div className="space-y-4">
      <div className="retro-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
              <Usb className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                USB External Gaming Hard Drive (Windows 11 PC)
              </h2>
              <p className="text-xs text-slate-300">
                Plug in a USB gaming HDD/SSD, scan its ROM folders, and stream games directly from disk without copying gigabytes.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {desktopBridge && (
              <button
                type="button"
                onClick={() => void handlePickNativeFolder()}
                className="min-h-[36px] retro-btn-gold inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Pick USB Folder
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshDrives()}
              disabled={loadingDrives}
              className="min-h-[36px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-cyan-200 rounded-lg disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingDrives ? 'animate-spin' : ''}`} />
              Refresh Drives
            </button>
          </div>
        </div>

        {/* Manual Windows Path Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleScanPath(customPath);
          }}
          className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2"
        >
          <input
            type="text"
            value={customPath}
            onChange={(e) => setCustomPath(e.target.value)}
            placeholder="Enter USB drive or ROM folder path (e.g. E:\ROMs or F:\Games)"
            aria-label="USB drive or ROM folder path"
            className="w-full min-h-[38px] px-3 py-1.5 text-xs text-white placeholder:text-slate-400 retro-panel-deep rounded-lg focus:outline-none font-mono"
          />
          <button
            type="submit"
            disabled={!customPath.trim() || Boolean(scanningPath)}
            className="min-h-[38px] retro-btn-gold px-4 py-1.5 text-xs font-bold rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            {scanningPath ? 'Scanning...' : 'Scan Path'}
          </button>
        </form>

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-950/75 border border-rose-400/50 text-xs text-rose-100">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="p-2.5 rounded-lg bg-emerald-950/75 border border-emerald-400/50 text-xs text-emerald-100 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              {successMsg}
            </span>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-300/40 text-emerald-100 font-bold hover:bg-emerald-500/30"
            >
              Open Systems Library →
            </button>
          </div>
        )}
      </div>

      {/* Detected Storage Drives Grid */}
      <div className="retro-panel rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
            Detected PC &amp; External USB Drives ({drives.length})
          </h3>
          {usbMountedGames.length > 0 && (
            <button
              type="button"
              onClick={() => void handleUnmountAll()}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-300 hover:text-rose-200"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Unmount {usbMountedGames.length} USB Title{usbMountedGames.length === 1 ? '' : 's'}
            </button>
          )}
        </div>

        {drives.length === 0 ? (
          <p className="text-xs text-slate-300 py-3 text-center">
            No external drives detected yet. Plug in your USB gaming hard drive and click Refresh Drives, or enter a drive letter above (e.g. <code>E:\ROMs</code>).
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {drives.map((drive) => {
              const usedBytes = Math.max(0, drive.totalBytes - drive.freeBytes);
              const usedPct =
                drive.totalBytes > 0 ? Math.min(100, Math.round((usedBytes / drive.totalBytes) * 100)) : 0;
              const isBusy = scanningPath === drive.rootPath;

              return (
                <div
                  key={drive.id}
                  className="retro-panel-deep rounded-xl p-3 border border-slate-700/70 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <HardDrive
                        className={`w-4 h-4 shrink-0 ${
                          drive.isExternal ? 'text-cyan-300' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {drive.label}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {drive.rootPath}
                          {drive.fileSystem ? ` · ${drive.fileSystem}` : ''}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                        drive.isExternal
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                          : 'bg-slate-700/60 text-slate-300'
                      }`}
                    >
                      {drive.driveType === 'usb'
                        ? 'USB HDD/SSD'
                        : drive.isExternal
                          ? 'External'
                          : 'Internal'}
                    </span>
                  </div>

                  {drive.totalBytes > 0 && (
                    <div className="space-y-1">
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-400 to-amber-300"
                          style={{ width: `${usedPct}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] font-mono text-slate-400">
                        <span>{formatBytes(drive.freeBytes)} free</span>
                        <span>{formatBytes(drive.totalBytes)} total</span>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(scanningPath)}
                      onClick={() => void handleScanPath(drive.rootPath, drive.label)}
                      className="flex-1 min-h-[34px] retro-btn-cobalt text-xs font-bold text-cyan-100 rounded-lg disabled:opacity-50"
                    >
                      {isBusy ? 'Scanning ROMs...' : 'Scan Drive for ROMs'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Scan Results Preview & Mount Action */}
      {scanResult && (
        <div className="retro-panel rounded-xl p-4 space-y-3 border-2 border-cyan-400/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">
                Scan Ready: {scanResult.driveLabel}
              </h3>
              <p className="text-xs text-slate-300 font-mono">
                {scanResult.rootPath} · {scanResult.roms.length} ROM(s), {scanResult.biosFiles.length} BIOS file(s) found
                {scanResult.truncated ? ' (capped at scan limit)' : ''}
              </p>
            </div>
            <button
              type="button"
              disabled={mounting || (scanResult.roms.length === 0 && scanResult.biosFiles.length === 0)}
              onClick={() => void handleMountAll()}
              className="min-h-[38px] retro-btn-gold px-4 py-1.5 text-xs font-bold rounded-lg disabled:opacity-50"
            >
              {mounting
                ? 'Mounting to Library...'
                : `Mount ${scanResult.roms.length} Title${scanResult.roms.length === 1 ? '' : 's'} Directly from USB`}
            </button>
          </div>

          {Object.keys(scanResult.systemCounts).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(scanResult.systemCounts).map(([sysId, count]) => {
                const sys = SYSTEM_BY_ID[sysId as SystemId];
                return (
                  <span
                    key={sysId}
                    className="px-2.5 py-1 rounded-lg bg-[#0A102B] border border-amber-400/40 text-[11px] font-bold text-amber-200"
                  >
                    {sys ? sys.shortName : sysId}: {count}
                  </span>
                );
              })}
            </div>
          )}

          {scanResult.biosFiles.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-emerald-200">
              <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
              Detected BIOS files: {scanResult.biosFiles.map((b) => b.fileName).join(', ')}
            </div>
          )}
        </div>
      )}

      {/* Offline TV Stick (CUBEGM) Minimal Test SD Card Builder */}
      <CubegmTestSdBuilderCard />
    </div>
  );
}

function CubegmTestSdBuilderCard() {
  const [sourceDir, setSourceDir] = useState('C:\\Users\\David\\Desktop\\retrobak');
  const [outputDir, setOutputDir] = useState('C:\\Users\\David\\Desktop\\THDR_TV_Test_SD');
  const [romsPerSystem, setRomsPerSystem] = useState(5);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleBuildTestSd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    setErr(null);
    try {
      const res = await fetch(resolveApiUrl('/api/cubegm/export-test'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceBackupDir: sourceDir,
          outputDir,
          romsPerSystem,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        outputDir?: string;
        copiedFirmwareFiles?: number;
        copiedSampleRoms?: number;
        logoDimensions?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Export failed.');
      setStatus(
        `Built offline TV test SD folder at ${data.outputDir} (${data.copiedFirmwareFiles} firmware/core files, ${data.copiedSampleRoms} sample ROMs, ${data.logoDimensions}). Copy CUBEGM & ROMS to your FAT32 second SD card!`,
      );
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Unable to build CUBEGM test SD folder.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleBuildTestSd(e)}
      className="retro-panel rounded-xl p-4 space-y-3 border border-amber-400/35"
    >
      <div>
        <h3 className="text-sm font-bold text-amber-300">
          Offline TV Stick (CUBEGM) — Minimal Test SD Card Builder
        </h3>
        <p className="text-xs text-slate-300">
          Packages your TV stick&apos;s CUBEGM boot firmware, upgraded CONFIG.XML, custom THDR RetroCade boot logo, and a small batch of sample ROMs so you can safely test on a second FAT32 SD card.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        <label className="space-y-1 text-[11px] text-slate-300">
          <span>Extracted Backup Folder (contains CUBEGM &amp; ROMS)</span>
          <input
            type="text"
            value={sourceDir}
            onChange={(e) => setSourceDir(e.target.value)}
            className="w-full min-h-[36px] px-3 py-1.5 text-xs text-white retro-panel-deep rounded-lg font-mono focus:outline-none"
          />
        </label>
        <label className="space-y-1 text-[11px] text-slate-300">
          <span>Test SD Output Folder (or FAT32 Drive e.g. F:\)</span>
          <input
            type="text"
            value={outputDir}
            onChange={(e) => setOutputDir(e.target.value)}
            className="w-full min-h-[36px] px-3 py-1.5 text-xs text-white retro-panel-deep rounded-lg font-mono focus:outline-none"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-xs text-slate-300">
          <span>Sample ROMs per console:</span>
          <input
            type="number"
            min={1}
            max={25}
            value={romsPerSystem}
            onChange={(e) => setRomsPerSystem(Number(e.target.value) || 5)}
            className="w-16 px-2 py-1 text-xs text-white retro-panel-deep rounded font-mono text-center"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-[36px] retro-btn-gold px-4 py-1.5 text-xs font-bold rounded-lg disabled:opacity-50"
        >
          {busy ? 'Building Test SD...' : 'Build CUBEGM Test SD Folder'}
        </button>
      </div>

      {err && (
        <div className="p-2.5 rounded-lg bg-rose-950/75 border border-rose-400/50 text-xs text-rose-100">
          {err}
        </div>
      )}
      {status && (
        <div className="p-2.5 rounded-lg bg-emerald-950/75 border border-emerald-400/50 text-xs text-emerald-100">
          {status}
        </div>
      )}
    </form>
  );
}
