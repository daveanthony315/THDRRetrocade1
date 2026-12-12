import { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Suppress button when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop native install prompt
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`retro-btn-cobalt inline-flex items-center gap-1.5 font-semibold text-amber-200 rounded-md transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 text-amber-300" />
        Install App
      </button>
    );
  }

  // iOS Safari guided Add-to-Home-Screen flow
  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className={`retro-btn-cobalt inline-flex items-center gap-1.5 font-semibold text-amber-200 rounded-md transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 text-amber-300" />
          Install on iOS
        </button>

        {showGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#070B1E]/75 backdrop-blur-sm p-4"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="w-full max-w-sm retro-panel rounded-xl p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-amber-300">
                    Install Classic Arcade
                  </h3>
                  <p className="mt-1 text-xs text-slate-200">
                    Add to your iPhone or iPad Home Screen for full-screen offline play.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close install instructions"
                  className="p-1 text-slate-300 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="space-y-2 text-xs text-slate-100 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono text-amber-300 font-bold">1.</span>
                  <span>
                    Tap the{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-white">
                      <Share className="w-3.5 h-3.5 text-sky-300" />
                      Share
                    </span>{' '}
                    button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono text-amber-300 font-bold">2.</span>
                  <span>
                    Scroll down and tap{' '}
                    <strong className="text-amber-200">
                      Add to Home Screen
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono text-amber-300 font-bold">3.</span>
                  <span>
                    Tap <strong className="text-white">Add</strong> to launch
                    Classic Arcade in standalone mode.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="retro-btn-gold w-full py-2 text-xs font-bold rounded-md"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-lg bg-[#2B1D0B]/92 backdrop-blur-md border border-amber-400/60 px-3.5 py-2 text-xs font-semibold text-amber-100 shadow-xl"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
      Offline Mode — Using cached shelf &amp; local IndexedDB storage.
    </div>
  );
}
