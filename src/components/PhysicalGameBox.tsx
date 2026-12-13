import {
  formatBytes,
  formatDateShort,
  formatPlayTime,
  GameEntry,
  SYSTEM_BY_ID,
  SystemId,
} from '../domain/game';

export type BoxInspectMode = 'front' | 'back' | 'open';

interface PhysicalGameBoxProps {
  game: GameEntry;
  mode: BoxInspectMode;
  clickingIn: boolean;
  onToggleFlip: () => void;
  onToggleOpen: () => void;
}

const GOLDEN_STRIPE = '#FACC15';

interface PackagingGeometry {
  boxClass: string;
  caseLabel: string;
  stripeColor: string;
  serialPrefix: string;
  mediaKind: 'disc' | 'cartridge';
  muralPosition: string;
}

function getPackagingGeometry(systemId: SystemId): PackagingGeometry {
  switch (systemId) {
    case SystemId.NES:
      return {
        boxClass: 'w-[186px] h-[252px] sm:w-[200px] sm:h-[270px] rounded-[6px]',
        caseLabel: '8-Bit Cartridge Box',
        stripeColor: '#EF4444',
        serialPrefix: 'NES-USA',
        mediaKind: 'cartridge',
        muralPosition: '48% 82%',
      };
    case SystemId.SNES:
      return {
        boxClass: 'w-[264px] h-[192px] sm:w-[292px] sm:h-[212px] rounded-[6px]',
        caseLabel: '16-Bit Landscape Box',
        stripeColor: '#38BDF8',
        serialPrefix: 'SNS-USA',
        mediaKind: 'cartridge',
        muralPosition: '82% 84%',
      };
    case SystemId.GENESIS:
      return {
        boxClass: 'w-[184px] h-[254px] sm:w-[198px] sm:h-[272px] rounded-[8px]',
        caseLabel: '16-Bit Clamshell Case',
        stripeColor: '#FACC15',
        serialPrefix: 'MK-1600',
        mediaKind: 'cartridge',
        muralPosition: '82% 16%',
      };
    case SystemId.GAMEGEAR:
      return {
        boxClass: 'w-[204px] h-[228px] sm:w-[222px] sm:h-[246px] rounded-[6px]',
        caseLabel: 'Color Portable Box',
        stripeColor: '#FB923C',
        serialPrefix: 'GG-USA',
        mediaKind: 'cartridge',
        muralPosition: '82% 16%',
      };
    case SystemId.GB:
    case SystemId.GBC:
    case SystemId.GBA:
    case SystemId.ATARILYNX:
    case SystemId.NGPC:
      return {
        boxClass: 'w-[214px] h-[214px] sm:w-[232px] sm:h-[232px] rounded-[6px]',
        caseLabel: 'Handheld Cartridge Box',
        stripeColor: SYSTEM_BY_ID[systemId]?.accentHex || '#22C55E',
        serialPrefix:
          systemId === SystemId.GBA
            ? 'AGB-USA'
            : systemId === SystemId.GBC
              ? 'CGB-USA'
              : systemId === SystemId.ATARILYNX
                ? 'LNX-USA'
                : systemId === SystemId.NGPC
                  ? 'NGP-USA'
                  : 'DMG-USA',
        mediaKind: 'cartridge',
        muralPosition: '44% 16%',
      };
    case SystemId.ATARI2600:
    case SystemId.ATARI5200:
    case SystemId.ATARI7800:
      return {
        boxClass: 'w-[188px] h-[250px] sm:w-[202px] sm:h-[268px] rounded-[6px]',
        caseLabel: 'Classic Atari Box',
        stripeColor: SYSTEM_BY_ID[systemId]?.accentHex || '#F59E0B',
        serialPrefix:
          systemId === SystemId.ATARI2600
            ? 'CX-2600'
            : systemId === SystemId.ATARI5200
              ? 'CX-5200'
              : 'CX-7800',
        mediaKind: 'cartridge',
        muralPosition: '48% 82%',
      };
    case SystemId.AMSTRADCPC:
      return {
        boxClass: 'w-[210px] h-[224px] sm:w-[228px] sm:h-[242px] rounded-[6px]',
        caseLabel: '3" Diskette / Tape Box',
        stripeColor: '#34D399',
        serialPrefix: 'CPC-464',
        mediaKind: 'cartridge',
        muralPosition: '15% 54%',
      };
    case SystemId.PCENGINE:
      return {
        boxClass: 'w-[218px] h-[218px] sm:w-[236px] sm:h-[236px] rounded-[5px]',
        caseLabel: 'HuCard Jewel Case',
        stripeColor: '#EC4899',
        serialPrefix: 'TGX-16',
        mediaKind: 'cartridge',
        muralPosition: '82% 84%',
      };
    case SystemId.PLAYSTATION:
      return {
        boxClass: 'w-[218px] h-[218px] sm:w-[236px] sm:h-[236px] rounded-[5px]',
        caseLabel: 'CD-ROM Jewel Case',
        stripeColor: '#38BDF8',
        serialPrefix: 'SLUS-00',
        mediaKind: 'disc',
        muralPosition: '15% 54%',
      };
    case SystemId.ARCADE:
    case SystemId.MAME:
    case SystemId.FBNEO:
    case SystemId.CPS1:
    case SystemId.CPS2:
    case SystemId.CPS3:
    default:
      return {
        boxClass: 'w-[254px] h-[196px] sm:w-[280px] sm:h-[214px] rounded-[6px]',
        caseLabel: 'Coin-Op Board Sleeve',
        stripeColor: SYSTEM_BY_ID[systemId]?.accentHex || '#F97316',
        serialPrefix:
          systemId === SystemId.MAME
            ? 'MAME-03'
            : systemId === SystemId.CPS1
              ? 'CPS1-JP'
              : systemId === SystemId.CPS2
                ? 'CPS2-JP'
                : systemId === SystemId.CPS3
                  ? 'CPS3-JP'
                  : 'ARC-PCB',
        mediaKind: 'cartridge',
        muralPosition: '88% 46%',
      };
  }
}

function TactileMediaInside({
  game,
  clickingIn,
}: {
  game: GameEntry;
  clickingIn: boolean;
}) {
  const sys = SYSTEM_BY_ID[game.systemId];
  const glideClass = clickingIn
    ? 'translate-x-28 -translate-y-4 scale-90 opacity-0'
    : 'translate-x-0 translate-y-0 scale-100 opacity-100';

  if (game.systemId === SystemId.PLAYSTATION) {
    return (
      <div
        className={`cart-glide-in relative flex items-center justify-center w-36 h-36 sm:w-40 sm:h-40 ${glideClass}`}
      >
        {/* Optical Silver/Cobalt CD-ROM Disc */}
        <div
          className="relative w-full h-full rounded-full border border-white/30 shadow-2xl overflow-hidden flex items-center justify-center"
          style={{
            background:
              'conic-gradient(from 40deg, #1b2448, #38bdf8, #1e295b, #facc15, #1f2947, #60a5fa, #1b2448)',
          }}
        >
          {game.customCoverDataUrl && (
            <img
              src={game.customCoverDataUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-50 mix-blend-luminosity"
            />
          )}
          <div className="absolute inset-2 rounded-full border border-white/20" />
          <div className="relative z-10 flex flex-col items-center justify-between h-full py-4 px-5 text-center">
            <span className="text-[9px] font-mono tracking-wider text-amber-200 uppercase">
              {sys.shortName} · CD-ROM
            </span>
            <span className="text-[11px] font-bold text-white line-clamp-2 max-w-[108px] mt-8">
              {game.title}
            </span>
          </div>
          <div className="absolute w-12 h-12 rounded-full bg-[#090D22] border-4 border-slate-400/60 flex items-center justify-center shadow-inner">
            <div className="w-5 h-5 rounded-full bg-[#182246] border border-white/25" />
          </div>
        </div>
      </div>
    );
  }

  const isGenesis = game.systemId === SystemId.GENESIS;
  const isHandheld =
    game.systemId === SystemId.GB ||
    game.systemId === SystemId.GBC ||
    game.systemId === SystemId.GBA ||
    game.systemId === SystemId.GAMEGEAR ||
    game.systemId === SystemId.ATARILYNX ||
    game.systemId === SystemId.NGPC;
  const isSnes = game.systemId === SystemId.SNES;

  const shellSize = isSnes
    ? 'w-44 h-32 rounded-t-xl rounded-b-md'
    : isHandheld
      ? 'w-32 h-36 rounded-t-md rounded-b-md'
      : isGenesis
        ? 'w-36 h-36 rounded-t-2xl rounded-b-md'
        : 'w-34 h-38 rounded-md';

  const shellBg = isGenesis
    ? 'bg-gradient-to-b from-[#1A203A] to-[#0E1326] border-white/20'
    : 'bg-gradient-to-b from-[#334066] to-[#202945] border-white/20';

  return (
    <div
      className={`cart-glide-in relative ${shellSize} ${shellBg} border shadow-2xl p-2.5 flex flex-col justify-between ${glideClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 space-y-1">
          <div className="h-[2px] w-full bg-black/45 rounded-full" />
          <div className="h-[2px] w-full bg-black/45 rounded-full" />
        </div>
        <span className="text-[9px] font-mono text-amber-200 tracking-wider uppercase px-1">
          {sys.shortName}
        </span>
        <div className="flex-1 space-y-1">
          <div className="h-[2px] w-full bg-black/45 rounded-full" />
          <div className="h-[2px] w-full bg-black/45 rounded-full" />
        </div>
      </div>

      {/* Printed Cartridge Sticker Label */}
      <div className="relative flex-1 my-1.5 rounded-sm overflow-hidden bg-[#0D132B] border border-white/20 flex flex-col justify-end p-2">
        {game.customCoverDataUrl && (
          <img
            src={game.customCoverDataUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-contain bg-[#070B1E] p-1"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090D22]/95 via-[#090D22]/35 to-transparent" />
        <div
          className="absolute top-0 left-0 right-0 h-1"
          style={{ backgroundColor: GOLDEN_STRIPE }}
        />
        <div className="relative z-10">
          <div className="text-[10px] font-bold text-white leading-tight line-clamp-2">
            {game.title}
          </div>
          <div className="mt-0.5 text-[9px] font-mono text-amber-200">
            {game.extension} · {formatBytes(game.sizeBytes)}
          </div>
        </div>
      </div>

      <div className="h-2 rounded-xs bg-[#090D22] border border-white/15 flex items-center justify-center">
        <div className="w-14 h-[2px] bg-amber-300/45 rounded-full" />
      </div>
    </div>
  );
}

export function PhysicalGameBox({
  game,
  mode,
  clickingIn,
  onToggleFlip,
  onToggleOpen,
}: PhysicalGameBoxProps) {
  const sys = SYSTEM_BY_ID[game.systemId];
  const geo = getPackagingGeometry(game.systemId);
  const isBack = mode === 'back';
  const isOpen = mode === 'open' || clickingIn;
  const serialCode = `${geo.serialPrefix}-${game.sha256.slice(0, 4).toUpperCase()}`;

  return (
    <div className="box-scene relative flex items-center justify-center min-h-[246px] sm:min-h-[278px] py-1.5 select-none">
      <div className="pointer-events-none absolute bottom-1 w-56 h-5 rounded-full bg-[#040612]/80 blur-xl" />

      <div
        className={`box-stage-3d relative ${geo.boxClass}`}
        style={{
          transform: isBack
            ? 'rotateY(180deg)'
            : isOpen
              ? 'translateX(22px)'
              : 'rotateY(-6deg)',
        }}
      >
        {/* === OPEN INTERIOR TRAY === */}
        <div
          className={`box-face absolute inset-0 ${geo.boxClass} bg-[#0B1028]/90 border border-amber-400/30 shadow-2xl overflow-hidden flex items-center justify-center p-3`}
        >
          <div className="pointer-events-none absolute inset-2 rounded-[4px] border border-white/[0.08] bg-gradient-to-br from-[#131C42] to-[#080C1F]" />
          <TactileMediaInside
            game={game}
            clickingIn={clickingIn}
          />
        </div>

        {/* === HINGED FRONT COVER === */}
        <div
          onClick={() => {
            if (isBack) {
              onToggleFlip();
            } else {
              onToggleOpen();
            }
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (isBack) onToggleFlip();
              else onToggleOpen();
            }
          }}
          aria-label={
            isOpen
              ? `Close ${game.title} case`
              : `Open ${game.title} case to inspect ${geo.mediaKind}`
          }
          className={`box-face box-hinge-cover absolute inset-0 ${geo.boxClass} cursor-pointer shadow-[0_18px_40px_rgba(4,6,18,0.75)] ${
            isOpen ? 'box-hinge-cover-open' : ''
          }`}
        >
          {/* Front Cover Full Artwork Face */}
          <div
            className={`box-face absolute inset-0 ${geo.boxClass} overflow-hidden bg-[#0E1430] border-2 border-[#FACC15] flex flex-col justify-between`}
          >
            {game.customCoverDataUrl && (
              <img
                src={game.customCoverDataUrl}
                alt={`${game.title} box cover`}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-contain bg-[#070B1E] p-3"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#080C20]/96 via-[#090D22]/25 to-[#090D22]/45" />

            {/* Left Spine Binding Strip */}
            <div
              className="absolute inset-y-0 left-0 w-4 bg-[#090D22]/90 border-r border-[#FACC15]/40 flex flex-col items-center justify-between py-2.5"
              aria-hidden="true"
            >
              <div
                className="w-1.5 h-7 rounded-full"
                style={{ backgroundColor: GOLDEN_STRIPE }}
              />
              <span className="text-[8px] font-mono text-amber-200 [writing-mode:vertical-rl] rotate-180 tracking-widest">
                {sys.shortName}
              </span>
            </div>

            {/* Top System Header */}
            <div className="relative z-10 pl-7 pr-3 pt-2.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold tracking-wide text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                {sys.shortName}
              </span>
              <span className="text-[10px] font-mono text-white/90 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                {serialCode}
              </span>
            </div>

            {/* Bottom Title Plate */}
            <div className="relative z-10 pl-7 pr-3 pb-3 space-y-1">
              <div
                className="w-7 h-[2px] rounded-full"
                style={{ backgroundColor: geo.stripeColor }}
              />
              <h2 className="text-base sm:text-lg font-bold text-white leading-tight line-clamp-2 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                {game.title}
              </h2>
              <div className="text-[10px] text-slate-200 flex items-center gap-1.5 tabular-nums">
                <span>{geo.caseLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-amber-200">
                  {formatBytes(game.sizeBytes)}
                </span>
              </div>
            </div>
          </div>

          {/* Inside of Front Cover (visible when swung open) */}
          <div
            className={`box-face box-face-back absolute inset-0 ${geo.boxClass} bg-[#0E131E] border border-white/[0.12] p-5 flex flex-col justify-between`}
          >
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono text-cyan-400">
                Manual & Sleeve Notes
              </div>
              <div className="text-sm font-semibold text-white line-clamp-2">
                {game.title}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed line-clamp-5">
                {game.notes ||
                  `${sys.fullName} image verified locally in offline storage. Click Play to insert this ${geo.mediaKind} into the console.`}
              </p>
            </div>
            <div className="pt-3 border-t border-white/[0.08] text-[10px] font-mono text-slate-500">
              {game.headerInfo.formatLabel}
            </div>
          </div>
        </div>

        {/* === BACK COVER FACE (visible on Y / Flip Box) === */}
        <div
          onClick={onToggleFlip}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggleFlip();
            }
          }}
          aria-label={`Flip ${game.title} box back to front`}
          className={`box-face box-face-back absolute inset-0 ${geo.boxClass} bg-[#0F1522] border border-white/[0.16] shadow-2xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer overflow-hidden`}
        >
          <div
            className="absolute top-0 left-0 right-0 h-1"
            style={{ backgroundColor: geo.stripeColor }}
          />

          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-mono text-slate-400">
                  Back Cover · {serialCode}
                </div>
                <div className="text-sm font-semibold text-white truncate">
                  {game.title}
                </div>
              </div>
              <span className="text-[10px] font-mono text-cyan-300 whitespace-nowrap">
                {sys.shortName}
              </span>
            </div>

            {/* Save Progress Readout (pocket-ui signature feature) */}
            <div className="p-2.5 rounded-md bg-[#090D16] border border-white/[0.08] flex items-center gap-3">
              {game.lastSaveThumbnail ? (
                <img
                  src={game.lastSaveThumbnail}
                  alt="Latest saved frame"
                  className="w-14 h-11 rounded-xs object-cover border border-white/10 shrink-0"
                />
              ) : (
                <div className="w-14 h-11 rounded-xs bg-[#131A29] border border-white/[0.06] flex items-center justify-center text-[9px] font-mono text-slate-500 shrink-0">
                  NO SAVE
                </div>
              )}
              <div className="min-w-0 text-[11px] leading-snug">
                <div className="font-medium text-slate-200 truncate">
                  {game.lastSaveMeta || 'Fresh Cartridge State'}
                </div>
                <div className="text-slate-400 font-mono tabular-nums mt-0.5">
                  Play time {formatPlayTime(game.playTimeSeconds ?? 0)}
                </div>
              </div>
            </div>

            {/* Notes & Header Verification */}
            <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-3">
              {game.notes || game.headerInfo.details}
            </p>
          </div>

          <div className="pt-2.5 border-t border-white/[0.08] space-y-1 text-[10px] font-mono text-slate-400 tabular-nums">
            <div className="flex justify-between gap-2">
              <span>Imported</span>
              <span className="text-slate-300">{formatDateShort(game.importedAt)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>SHA-256</span>
              <span className="text-slate-300">{game.sha256.slice(0, 12)}...</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
