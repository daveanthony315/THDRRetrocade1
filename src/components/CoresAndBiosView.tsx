import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  Play,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BiosEntry,
  formatBytes,
  formatDateShort,
  GameEntry,
  SystemId,
} from '../domain/game';
import {
  CORE_REGISTRY,
  DisplayPreferences,
} from '../emulation/emulatorCore';
import { PWAInstallButton } from './PWAInstallButton';

interface CoresAndBiosViewProps {
  biosList: BiosEntry[];
  games: GameEntry[];
  displayPrefs: DisplayPreferences;
  onChangeDisplayPrefs: (next: DisplayPreferences) => void;
  onImportBios: (file: File) => Promise<void>;
  onDeleteBios: (id: string) => Promise<void>;
  onLaunchDiagnosticCore: () => void;
  onExportManifest: () => void;
  onClearAllStorage: () => Promise<void>;
}

export function CoresAndBiosView({
  biosList,
  games,
  displayPrefs,
  onChangeDisplayPrefs,
  onImportBios,
  onDeleteBios,
  onLaunchDiagnosticCore,
  onExportManifest,
  onClearAllStorage,
}: CoresAndBiosViewProps) {
  const biosInputRef = useRef<HTMLInputElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [biosBusy, setBiosBusy] = useState(false);

  const totalRomBytes = games.reduce((sum, g) => sum + g.sizeBytes, 0);
  const totalBiosBytes = biosList.reduce((sum, b) => sum + b.sizeBytes, 0);

  const handleBiosPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBiosBusy(true);
    try {
      await onImportBios(files[0]);
    } finally {
      setBiosBusy(false);
      if (biosInputRef.current) biosInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-4">
      {/* Condensed Page Header */}
      <div className="retro-panel rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Core Registry, PlayStation BIOS &amp; Settings
          </h1>
          <p className="mt-0.5 text-xs text-slate-200 max-w-2xl">
            Emulation engines remain cleanly isolated behind EmulatorCore. No copyrighted ROMs, BIOS dumps, or third-party core binaries are bundled.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onLaunchDiagnosticCore}
            className="retro-btn-gold inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Launch Diagnostic Core
          </button>
        </div>
      </div>

      {/* Section 1: CoreRegistry Table */}
      <section className="retro-panel rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-white/[0.12] bg-[#080C1F]/65 flex items-baseline justify-between gap-4">
          <h2 className="text-sm font-bold text-amber-300">
            Registered Core Adapters
          </h2>
          <span className="text-xs text-slate-300 tabular-nums">
            1 Built-in Core · 6 Libretro Targets
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.1] bg-[#080C1F]/45 text-xs font-semibold text-slate-300">
                <th className="py-2.5 px-4">System Adapter</th>
                <th className="py-2.5 px-4">Target Engine</th>
                <th className="py-2.5 px-4">License</th>
                <th className="py-2.5 px-4">BIOS Requirement</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
              <tbody className="divide-y divide-white/[0.06] text-sm">
                {CORE_REGISTRY.map((core) => {
                  const isBuiltIn = core.status === 'built_in_diagnostic';
                  return (
                    <tr key={core.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-white">{core.displayName}</div>
                        <div className="mt-0.5 text-xs font-mono text-slate-400">
                          {core.supportedExtensions.join(', ')}
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-slate-300">
                        <div>{core.targetLibretroCore}</div>
                        <div className="mt-0.5 text-xs text-slate-500">{core.runtimeTarget}</div>
                      </td>
                      <td className="py-3.5 px-5 text-slate-300 whitespace-nowrap">
                        {core.license}
                      </td>
                      <td className="py-3.5 px-5 text-slate-300 whitespace-nowrap">
                        {core.biosRequirement}
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        {isBuiltIn ? (
                          <button
                            type="button"
                            onClick={onLaunchDiagnosticCore}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            Active — Launch Test
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
                            <Cpu className="w-3.5 h-3.5" />
                            Not Installed
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: PlayStation Local BIOS Validator + Display & Storage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* PlayStation BIOS Vault */}
        <section className="lg:col-span-7 retro-panel rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-amber-300">
                PlayStation BIOS Local Vault
              </h2>
              <p className="mt-0.5 text-xs text-slate-200">
                Select your own dumped PlayStation BIOS file (such as <span className="font-mono text-amber-200">SCPH-1001.bin</span>). Validated locally for 512 KB exact length and SHA-256 fingerprint.
              </p>
            </div>
            <div>
              <input
                ref={biosInputRef}
                type="file"
                accept=".bin,.rom"
                onChange={(e) => handleBiosPick(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                disabled={biosBusy}
                onClick={() => biosInputRef.current?.click()}
                className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5 text-amber-300" />
                {biosBusy ? 'Validating...' : 'Select BIOS File'}
              </button>
            </div>
          </div>

          {biosList.length === 0 ? (
            <div className="p-4 rounded-lg retro-panel-deep text-xs text-slate-200">
              No PlayStation BIOS image configured. PlayStation titles can still be cataloged in your library and check this local vault before core launch.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.08] rounded-lg retro-panel-deep">
              {biosList.map((bios) => (
                <div
                  key={bios.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      {bios.status === 'verified' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
                      )}
                      <span className="text-sm font-semibold text-white truncate">
                        {bios.fileName}
                      </span>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          bios.status === 'verified'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {bios.status === 'verified' ? 'Verified' : 'Invalid Size'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-300">
                      {bios.detectedModel} · {bios.region} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatBytes(bios.sizeBytes)}
                      </span>{' '}
                      · Added {formatDateShort(bios.importedAt)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      SHA-256: {bios.sha256}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteBios(bios.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-rose-200 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Video, Audio & Private Offline Storage Settings */}
        <section className="lg:col-span-5 retro-panel rounded-xl p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-amber-300">
              Surface &amp; Storage Preferences
            </h2>
            <p className="mt-0.5 text-xs text-slate-200">
              Applied to the Diagnostic Core surface and saved for Libretro adapters.
            </p>
          </div>

          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-200">
                  CRT Scanline Overlay
                </div>
                <div className="text-xs text-slate-400">
                  Subtle horizontal aperture-grille scanlines over the active canvas.
                </div>
              </div>
              <input
                type="checkbox"
                checked={displayPrefs.crtScanlines}
                onChange={(e) =>
                  onChangeDisplayPrefs({
                    ...displayPrefs,
                    crtScanlines: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-200">
                  Synthesized Core Audio
                </div>
                <div className="text-xs text-slate-400">
                  Enable Web Audio sound effects inside the Diagnostic Core.
                </div>
              </div>
              <input
                type="checkbox"
                checked={displayPrefs.audioEnabled}
                onChange={(e) =>
                  onChangeDisplayPrefs({
                    ...displayPrefs,
                    audioEnabled: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
              />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-200">Master Volume</span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {Math.round(displayPrefs.audioVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(displayPrefs.audioVolume * 100)}
                onChange={(e) =>
                  onChangeDisplayPrefs({
                    ...displayPrefs,
                    audioVolume: Number(e.target.value) / 100,
                  })
                }
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div className="space-y-2">
              <div className="text-sm font-medium text-slate-200">Aspect Ratio</div>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0D1119] rounded-lg border border-white/[0.06]">
                {(['4:3', '16:9', 'original'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() =>
                      onChangeDisplayPrefs({ ...displayPrefs, aspectRatio: ratio })
                    }
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      displayPrefs.aspectRatio === ratio
                        ? 'bg-[#1D2638] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {ratio === 'original' ? 'Pixel 1:1' : ratio}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-5 border-t border-white/[0.06] space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="inline-flex items-center gap-2 font-medium text-slate-200">
                <HardDrive className="w-4 h-4 text-slate-400" />
                Private Offline Storage
              </span>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                {formatBytes(totalRomBytes + totalBiosBytes)}
              </span>
            </div>
            <div className="text-xs text-slate-400 tabular-nums">
              {games.length} imported ROM{games.length === 1 ? '' : 's'} · {biosList.length} BIOS image{biosList.length === 1 ? '' : 's'} stored in IndexedDB
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onExportManifest}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#171E2C] border border-white/[0.08] hover:bg-[#1F293B] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export Library JSON
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Local Storage
                </button>
              ) : (
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearAllStorage();
                      setConfirmClear(false);
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Confirm Wipe
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-3 py-2 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
