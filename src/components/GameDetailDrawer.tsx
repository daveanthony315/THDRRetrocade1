import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ImagePlus,
  Lock,
  Play,
  Star,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  formatBytes,
  formatDateShort,
  formatPlayTime,
  GameEntry,
  SYSTEM_BY_ID,
} from '../domain/game';

interface GameDetailDrawerProps {
  game: GameEntry | null;
  onClose: () => void;
  onUpdateGame: (
    id: string,
    patch: Partial<
      Pick<
        GameEntry,
        'title' | 'favorite' | 'notes' | 'customCoverDataUrl' | 'lockedOffline'
      >
    >,
  ) => Promise<void>;
  onDeleteGame: (id: string) => Promise<void>;
  onLaunchGame: (game: GameEntry) => void;
}

function resizeCoverImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 560;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Unable to read image file'));
    reader.readAsDataURL(file);
  });
}

export function GameDetailDrawer({
  game,
  onClose,
  onUpdateGame,
  onDeleteGame,
  onLaunchGame,
}: GameDetailDrawerProps) {
  const [titleDraft, setTitleDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [copiedHash, setCopiedHash] = useState(false);
  const [saving, setSaving] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (game) {
      setTitleDraft(game.title);
      setNotesDraft(game.notes);
      setCopiedHash(false);
    }
  }, [game]);

  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, onClose]);

  if (!game) return null;

  const system = SYSTEM_BY_ID[game.systemId];

  const handleSaveDetails = async () => {
    setSaving(true);
    try {
      await onUpdateGame(game.id, {
        title: titleDraft.trim() || game.title,
        notes: notesDraft,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCoverPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setCoverBusy(true);
    try {
      const dataUrl = await resizeCoverImageToDataUrl(files[0]);
      await onUpdateGame(game.id, { customCoverDataUrl: dataUrl });
    } catch {
      // Ignore invalid image file silently
    } finally {
      setCoverBusy(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const handleCopySha = async () => {
    try {
      await navigator.clipboard.writeText(game.sha256);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#070B1E]/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-[460px] bg-[#0A0F28]/96 backdrop-blur-xl border-l-2 border-[#FACC15] h-full flex flex-col justify-between overflow-y-auto retro-scrollbar"
        onClick={(e) => e.stopPropagation()}
        aria-label="Game details"
      >
        <div>
          <div className="relative h-48 w-full overflow-hidden bg-[#070B1E] border-b-2 border-[#FACC15]/40 flex items-center justify-center p-4">
            {game.customCoverDataUrl ? (
              <img
                src={game.customCoverDataUrl}
                alt={game.title}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <div className="text-center space-y-1 px-6">
                <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
                  {system.shortName} · {game.extension.replace('.', '').toUpperCase()}
                </div>
                <div className="text-base font-bold text-white leading-snug">
                  {game.title}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="absolute top-3 right-3 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-[#090D22]/85 border-2 border-[#FACC15] text-amber-300 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="px-5 pt-4 text-center space-y-1">
            <div className="text-[11px] font-mono text-amber-300">
              {system.fullName} · {game.extension} ·{' '}
              {formatPlayTime(game.playTimeSeconds ?? 0)}
            </div>
            <h2 className="text-xl font-bold text-white leading-snug">
              {game.title}
            </h2>
          </div>

          <div className="p-5 space-y-5">
            {/* Primary actions */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onLaunchGame(game)}
                className="retro-btn-gold flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold rounded-md transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() =>
                  void onUpdateGame(game.id, {
                    lockedOffline: !game.lockedOffline,
                  })
                }
                aria-label={
                  game.lockedOffline
                    ? 'Unlock offline ROM'
                    : 'Lock ROM offline'
                }
                title={
                  game.lockedOffline
                    ? 'Locked in offline vault (click to unlock)'
                    : 'Lock ROM in offline storage'
                }
                className={`p-2 rounded-md border transition-colors ${
                  game.lockedOffline
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'retro-btn-cobalt text-slate-200 hover:text-emerald-200'
                }`}
              >
                {game.lockedOffline ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Unlock className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateGame(game.id, { favorite: !game.favorite })
                }
                aria-label={
                  game.favorite ? 'Remove from favorites' : 'Add to favorites'
                }
                className={`p-2 rounded-md border transition-colors ${
                  game.favorite
                    ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                    : 'retro-btn-cobalt text-slate-200 hover:text-amber-200'
                }`}
              >
                <Star
                  className={`w-4 h-4 ${game.favorite ? 'fill-current' : ''}`}
                />
              </button>
            </div>

            {/* Custom Local Box Art Upload */}
            <div className="p-4 rounded-lg bg-[#0D1119] border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-white">
                    Custom Box Cover Artwork
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Stored offline in IndexedDB and applied to the 3D box and cartridge label.
                  </div>
                </div>
              </div>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleCoverPick(e.target.files)}
                className="hidden"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={coverBusy}
                  onClick={() => coverInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#171E2C] border border-white/[0.1] hover:bg-[#222C40] rounded-md transition-colors whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-cyan-400" />
                  {coverBusy
                    ? 'Processing...'
                    : game.customCoverDataUrl
                      ? 'Replace Cover Art'
                      : 'Attach Local Cover Art'}
                </button>
                {game.customCoverDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateGame(game.id, { customCoverDataUrl: null })
                    }
                    className="px-3 py-1.5 text-xs font-medium text-rose-300 hover:text-rose-200 whitespace-nowrap"
                  >
                    Reset Default
                  </button>
                )}
              </div>
            </div>

            {/* File & Binary Header Inspection */}
            <div className="space-y-3 pt-2 border-t border-white/[0.06] text-xs">
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Stored Filename</span>
                <span className="font-mono text-slate-200 truncate text-right">
                  {game.fileName}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">File Size</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {formatBytes(game.sizeBytes)}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Binary Format</span>
                <span className="text-slate-200 text-right">
                  {game.headerInfo.formatLabel}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Header Analysis</span>
                <span className="text-slate-300 text-right max-w-[240px]">
                  {game.headerInfo.details}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Offline Status</span>
                <span
                  className={`font-semibold text-right ${
                    game.lockedOffline ? 'text-emerald-300' : 'text-slate-200'
                  }`}
                >
                  {game.lockedOffline ? 'Locked Offline' : 'Stored Locally'}
                </span>
              </div>
              {game.licenseLabel && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-400">License</span>
                  <span className="text-slate-200 text-right max-w-[240px]">
                    {game.licenseLabel}
                  </span>
                </div>
              )}
              {game.sourceAttribution && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-400">Source</span>
                  <span className="text-slate-300 text-right max-w-[240px]">
                    {game.sourceAttribution}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Imported</span>
                <span className="text-slate-200 tabular-nums">
                  {formatDateShort(game.importedAt)}
                </span>
              </div>
              <div className="pt-2">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span>SHA-256 Checksum</span>
                  <button
                    type="button"
                    onClick={handleCopySha}
                    className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                  >
                    {copiedHash ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <div className="p-2.5 rounded-md bg-[#0D1119] border border-white/[0.06] font-mono text-[11px] text-slate-400 break-all">
                  {game.sha256}
                </div>
              </div>
            </div>

            {/* Editable Metadata */}
            <div className="space-y-4 pt-4 border-t border-white/[0.06]">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-game-title"
                  className="block text-xs font-medium text-slate-300"
                >
                  Display Title
                </label>
                <input
                  id="edit-game-title"
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-white bg-[#0D1119] border border-white/[0.1] rounded-lg focus:border-cyan-400"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-game-notes"
                  className="block text-xs font-medium text-slate-300"
                >
                  Back-of-Box Notes
                </label>
                <textarea
                  id="edit-game-notes"
                  rows={3}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Controller profile, region notes, or ROM verification details..."
                  className="w-full px-3 py-2 text-sm text-white bg-[#0D1119] border border-white/[0.1] rounded-lg focus:border-cyan-400 resize-none"
                />
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDetails}
                className="w-full py-2 px-4 text-sm font-medium text-white bg-[#1A2233] border border-white/[0.1] hover:bg-[#232D42] rounded-lg transition-colors"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>

        <div className="p-6 border-t border-white/[0.08] bg-[#0D1119]">
          {game.lockedOffline ? (
            <button
              type="button"
              onClick={() =>
                void onUpdateGame(game.id, { lockedOffline: false })
              }
              className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 text-sm font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 rounded-lg transition-colors"
            >
              <Unlock className="w-4 h-4" />
              Locked Offline — Click to Unlock
            </button>
          ) : (
            <button
              type="button"
              onClick={async () => {
                await onDeleteGame(game.id);
                onClose();
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 text-sm font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 rounded-lg transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Remove from Offline Storage
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
