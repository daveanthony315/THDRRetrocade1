import { useEffect, useState } from 'react';
import { Gamepad2, Keyboard, Plus, RotateCcw } from 'lucide-react';
import {
  ArcadeControl,
  ControlBinding,
  ControllerProfile,
  DEFAULT_CONTROL_BINDINGS,
  formatKeyboardCode,
  loadPreferredGamepadIndex,
  savePreferredGamepadIndex,
  useLiveControllerInput,
} from '../input/controllerInput';

interface ControllerMapperProps {
  bindings: ControlBinding[];
  profiles: ControllerProfile[];
  activeProfileId: string;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (name: string) => void;
  onChangeBindings: (next: ControlBinding[]) => void;
}

export function ControllerMapper({
  bindings,
  profiles,
  activeProfileId,
  onSelectProfile,
  onCreateProfile,
  onChangeBindings,
}: ControllerMapperProps) {
  const [remappingTarget, setRemappingTarget] = useState<{
    control: ArcadeControl;
    mode: 'keyboard' | 'gamepad';
  } | null>(null);
  const [newProfileName, setNewProfileName] = useState('');
  const [preferredPad, setPreferredPad] = useState<number | 'auto'>(() =>
    loadPreferredGamepadIndex(),
  );

  const { pressedControls, connectedGamepads } = useLiveControllerInput(
    bindings,
    true,
    (gamepadButtonIndex) => {
      if (remappingTarget && remappingTarget.mode === 'gamepad') {
        const updated = bindings.map((b) =>
          b.control === remappingTarget.control
            ? { ...b, gamepadButtonIndex }
            : b,
        );
        onChangeBindings(updated);
        setRemappingTarget(null);
      }
    },
    false,
    preferredPad,
  );

  useEffect(() => {
    if (!remappingTarget || remappingTarget.mode !== 'keyboard') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRemappingTarget(null);
        return;
      }
      const updated = bindings.map((b) =>
        b.control === remappingTarget.control
          ? { ...b, keyboardCode: e.code }
          : b,
      );
      onChangeBindings(updated);
      setRemappingTarget(null);
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [remappingTarget, bindings, onChangeBindings]);

  const isPressed = (control: ArcadeControl) => pressedControls.has(control);

  const activeFill = (control: ArcadeControl, accent = '#22D3EE') =>
    isPressed(control) ? accent : '#1E2636';

  const activeStroke = (control: ArcadeControl, accent = '#22D3EE') =>
    isPressed(control) ? accent : '#334155';

  const activeText = (control: ArcadeControl) =>
    isPressed(control) ? '#090C12' : '#94A3B8';

  const handleReset = () => {
    setRemappingTarget(null);
    onChangeBindings(DEFAULT_CONTROL_BINDINGS);
  };

  const handleAddProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newProfileName.trim();
    if (!trimmed) return;
    onCreateProfile(trimmed);
    setNewProfileName('');
  };

  return (
    <div className="space-y-3.5">
      {/* Condensed Symmetrical Header */}
      <div className="retro-panel rounded-xl px-4 py-3.5 text-center space-y-2.5">
        <div className="space-y-1">
          <h1 className="text-lg font-bold tracking-tight text-white">
            Controller &amp; Key Mapping
          </h1>
          <p className="text-xs text-slate-200 leading-relaxed">
            Press any gamepad button or key to test live input routing.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="min-h-[38px] retro-btn-cobalt inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-amber-200 rounded-lg transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
          Reset Active Profile
        </button>
      </div>

      {/* Symmetrical Controller Profiles Switcher */}
      <div className="retro-panel rounded-xl px-3.5 py-3 space-y-2.5 text-center">
        <div className="grid grid-cols-2 gap-2">
          {profiles.map((profile) => {
            const active = profile.id === activeProfileId;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => onSelectProfile(profile.id)}
                className={`min-h-[38px] px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors truncate border-2 border-[#FACC15] ${
                  active
                    ? 'bg-[#FACC15] text-[#090D22]'
                    : 'bg-[#0A102B] text-slate-100 hover:text-amber-200'
                }`}
              >
                {profile.name}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleAddProfile} className="grid grid-cols-[1fr_auto] gap-2">
          <input
            type="text"
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            placeholder="New profile name..."
            aria-label="New controller profile name"
            className="w-full min-h-[38px] px-3 py-1.5 text-xs text-center text-white placeholder:text-slate-400 retro-panel-deep rounded-lg focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newProfileName.trim()}
            className="min-h-[38px] retro-btn-gold inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Save
          </button>
        </form>
      </div>

      {/* Interactive Live Controller Visualizer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 retro-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-4 mb-2">
            <h2 className="text-sm font-bold text-amber-300">
              Live Hardware Input Monitor
            </h2>
            <span className="text-xs font-mono text-slate-200 tabular-nums">
              {pressedControls.size > 0
                ? `${pressedControls.size} active`
                : 'Idle — press any mapped input'}
            </span>
          </div>

          <div className="w-full flex items-center justify-center py-4">
            <svg
              viewBox="0 0 640 320"
              className="w-full max-w-[560px] h-auto select-none"
              role="img"
              aria-label="Interactive arcade gamepad visualizer showing real-time button presses"
            >
              {/* Shoulders L2 / R2 */}
              <rect
                x="110"
                y="24"
                width="86"
                height="24"
                rx="8"
                fill={activeFill(ArcadeControl.L2, '#F59E0B')}
                stroke={activeStroke(ArcadeControl.L2, '#F59E0B')}
                strokeWidth="1.5"
              />
              <text
                x="153"
                y="40"
                textAnchor="middle"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fill={activeText(ArcadeControl.L2)}
              >
                L2
              </text>

              <rect
                x="444"
                y="24"
                width="86"
                height="24"
                rx="8"
                fill={activeFill(ArcadeControl.R2, '#F59E0B')}
                stroke={activeStroke(ArcadeControl.R2, '#F59E0B')}
                strokeWidth="1.5"
              />
              <text
                x="487"
                y="40"
                textAnchor="middle"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fill={activeText(ArcadeControl.R2)}
              >
                R2
              </text>

              {/* Shoulders L1 / R1 */}
              <rect
                x="96"
                y="56"
                width="114"
                height="26"
                rx="10"
                fill={activeFill(ArcadeControl.L1)}
                stroke={activeStroke(ArcadeControl.L1)}
                strokeWidth="1.5"
              />
              <text
                x="153"
                y="73"
                textAnchor="middle"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fill={activeText(ArcadeControl.L1)}
              >
                L1
              </text>

              <rect
                x="430"
                y="56"
                width="114"
                height="26"
                rx="10"
                fill={activeFill(ArcadeControl.R1)}
                stroke={activeStroke(ArcadeControl.R1)}
                strokeWidth="1.5"
              />
              <text
                x="487"
                y="73"
                textAnchor="middle"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fill={activeText(ArcadeControl.R1)}
              >
                R1
              </text>

              {/* Controller Chassis */}
              <path
                d="M142 86 H498 C554 86 592 132 586 190 C581 244 544 292 496 292 C458 292 434 256 410 236 H230 C206 256 182 292 144 292 C96 292 59 244 54 190 C48 132 86 86 142 86 Z"
                fill="#141A26"
                stroke="#293448"
                strokeWidth="2"
              />

              {/* D-Pad Well */}
              <circle cx="164" cy="176" r="56" fill="#0E131D" stroke="#222C3E" strokeWidth="1.5" />
              {/* D-Pad Center */}
              <rect x="148" y="160" width="32" height="32" fill="#1B2333" />
              {/* Up */}
              <rect
                x="148"
                y="128"
                width="32"
                height="32"
                rx="5"
                fill={activeFill(ArcadeControl.DPAD_UP)}
                stroke={activeStroke(ArcadeControl.DPAD_UP)}
                strokeWidth="1.5"
              />
              {/* Down */}
              <rect
                x="148"
                y="192"
                width="32"
                height="32"
                rx="5"
                fill={activeFill(ArcadeControl.DPAD_DOWN)}
                stroke={activeStroke(ArcadeControl.DPAD_DOWN)}
                strokeWidth="1.5"
              />
              {/* Left */}
              <rect
                x="116"
                y="160"
                width="32"
                height="32"
                rx="5"
                fill={activeFill(ArcadeControl.DPAD_LEFT)}
                stroke={activeStroke(ArcadeControl.DPAD_LEFT)}
                strokeWidth="1.5"
              />
              {/* Right */}
              <rect
                x="180"
                y="160"
                width="32"
                height="32"
                rx="5"
                fill={activeFill(ArcadeControl.DPAD_RIGHT)}
                stroke={activeStroke(ArcadeControl.DPAD_RIGHT)}
                strokeWidth="1.5"
              />

              {/* Select / Start */}
              <rect
                x="266"
                y="174"
                width="46"
                height="18"
                rx="9"
                fill={activeFill(ArcadeControl.SELECT, '#F59E0B')}
                stroke={activeStroke(ArcadeControl.SELECT, '#F59E0B')}
                strokeWidth="1.5"
              />
              <text
                x="289"
                y="207"
                textAnchor="middle"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
                fill="#94A3B8"
              >
                SELECT
              </text>

              <rect
                x="328"
                y="174"
                width="46"
                height="18"
                rx="9"
                fill={activeFill(ArcadeControl.START, '#10B981')}
                stroke={activeStroke(ArcadeControl.START, '#10B981')}
                strokeWidth="1.5"
              />
              <text
                x="351"
                y="207"
                textAnchor="middle"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
                fill="#94A3B8"
              >
                START
              </text>

              {/* Face Buttons Well */}
              <circle cx="476" cy="176" r="56" fill="#0E131D" stroke="#222C3E" strokeWidth="1.5" />

              {/* Y (Top) */}
              <circle
                cx="476"
                cy="140"
                r="17"
                fill={activeFill(ArcadeControl.BUTTON_Y, '#F59E0B')}
                stroke={activeStroke(ArcadeControl.BUTTON_Y, '#F59E0B')}
                strokeWidth="1.5"
              />
              <text
                x="476"
                y="144"
                textAnchor="middle"
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fill={activeText(ArcadeControl.BUTTON_Y)}
              >
                Y
              </text>

              {/* X (Left) */}
              <circle
                cx="440"
                cy="176"
                r="17"
                fill={activeFill(ArcadeControl.BUTTON_X, '#38BDF8')}
                stroke={activeStroke(ArcadeControl.BUTTON_X, '#38BDF8')}
                strokeWidth="1.5"
              />
              <text
                x="440"
                y="180"
                textAnchor="middle"
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fill={activeText(ArcadeControl.BUTTON_X)}
              >
                X
              </text>

              {/* B (Right) */}
              <circle
                cx="512"
                cy="176"
                r="17"
                fill={activeFill(ArcadeControl.BUTTON_B, '#F43F5E')}
                stroke={activeStroke(ArcadeControl.BUTTON_B, '#F43F5E')}
                strokeWidth="1.5"
              />
              <text
                x="512"
                y="180"
                textAnchor="middle"
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fill={activeText(ArcadeControl.BUTTON_B)}
              >
                B
              </text>

              {/* A (Bottom) */}
              <circle
                cx="476"
                cy="212"
                r="17"
                fill={activeFill(ArcadeControl.BUTTON_A, '#10B981')}
                stroke={activeStroke(ArcadeControl.BUTTON_A, '#10B981')}
                strokeWidth="1.5"
              />
              <text
                x="476"
                y="216"
                textAnchor="middle"
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fill={activeText(ArcadeControl.BUTTON_A)}
              >
                A
              </text>
            </svg>
          </div>

          <div className="pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <span>Left analog stick automatically routes to D-Pad directions.</span>
            <span className="font-mono text-slate-500">60Hz Gamepad Polling</span>
          </div>
        </div>

        {/* Connected Hardware Summary */}
        <div className="lg:col-span-5 retro-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-amber-300">
                Detected USB &amp; Bluetooth Controllers
              </h2>
              <select
                value={String(preferredPad)}
                onChange={(e) => {
                  const val = e.target.value === 'auto' ? 'auto' : Number(e.target.value);
                  setPreferredPad(val);
                  savePreferredGamepadIndex(val);
                }}
                aria-label="Player 1 active controller port"
                className="px-2 py-1 text-[11px] font-bold rounded-lg retro-panel-deep text-cyan-200 border border-cyan-400/40 focus:outline-none"
              >
                <option value="auto">P1: Auto (All Pads)</option>
                {connectedGamepads.map((pad) => (
                  <option key={pad.index} value={String(pad.index)}>
                    P1: Port {pad.index + 1}
                  </option>
                ))}
              </select>
            </div>
            <p className="mt-1 text-xs text-slate-200">
              Supports Windows 11 XInput (Xbox), DualSense/DualShock, 8BitDo, and generic USB DirectInput / arcade stick HAT pads. Press any button to wake.
            </p>

            <div className="mt-3.5 space-y-2.5">
              {connectedGamepads.length === 0 ? (
                <div className="p-3.5 rounded-lg retro-panel-deep">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Gamepad2 className="w-4 h-4 text-amber-300 shrink-0" />
                    No physical gamepad detected yet
                  </div>
                  <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                    Plug in a USB game controller (or pair via Bluetooth) and press any button. Keyboard bindings remain active at all times.
                  </p>
                </div>
              ) : (
                connectedGamepads.map((pad) => (
                  <div
                    key={pad.index}
                    className={`p-3.5 rounded-lg retro-panel-deep ${
                      preferredPad === pad.index
                        ? 'border-cyan-400/70'
                        : 'border-amber-400/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">
                        Port {pad.index + 1} — {pad.id}
                      </span>
                      <span className="text-xs font-semibold text-emerald-300 whitespace-nowrap shrink-0">
                        {preferredPad === pad.index ? 'Active P1' : 'Connected'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-300 tabular-nums">
                      <span>{pad.buttonsCount} buttons · {pad.axesCount} axes</span>
                      <span className="text-[11px] text-cyan-300">
                        {pad.protocolLabel ?? pad.mapping}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="pt-3.5 border-t border-white/[0.12]">
            <h3 className="text-xs font-bold text-amber-200">
              Remapping Instructions
            </h3>
            <p className="mt-1 text-xs text-slate-200 leading-relaxed">
              Click <span className="text-white font-semibold">Map Key</span> or{' '}
              <span className="text-white font-semibold">Map Pad</span> on any row below, then press the desired input. Press{' '}
              <span className="font-mono text-amber-200">Esc</span> to cancel.
            </p>
            {remappingTarget && (
              <div className="mt-3 p-2.5 rounded-lg bg-amber-400/20 border border-amber-400/50 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-amber-100">
                  Listening for {remappingTarget.mode === 'keyboard' ? 'keyboard key' : 'gamepad button'} for{' '}
                  {bindings.find((b) => b.control === remappingTarget.control)?.label}...
                </span>
                <button
                  type="button"
                  onClick={() => setRemappingTarget(null)}
                  className="text-xs font-semibold text-white hover:text-amber-200 whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Responsive Clickable Control Mapping List — Zero Horizontal Scrollbars */}
      <div className="retro-panel rounded-xl overflow-hidden divide-y divide-white/[0.08]">
        {bindings.map((b) => {
          const active = isPressed(b.control);
          const waitingKey =
            remappingTarget?.control === b.control &&
            remappingTarget.mode === 'keyboard';
          const waitingPad =
            remappingTarget?.control === b.control &&
            remappingTarget.mode === 'gamepad';

          return (
            <div
              key={b.control}
              className={`px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5 transition-colors ${
                active ? 'bg-cyan-500/[0.12]' : 'hover:bg-white/[0.02]'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-bold text-white">{b.label}</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-xs text-slate-300">{b.group}</span>
                  {active && (
                    <span className="text-xs font-mono font-bold text-cyan-300">
                      Pressed
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-slate-300 tabular-nums">
                  <span>
                    Key:{' '}
                    {waitingKey ? (
                      <span className="text-cyan-300 font-bold">
                        Press any key...
                      </span>
                    ) : (
                      <span className="text-white">
                        {formatKeyboardCode(b.keyboardCode)}
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span>
                    Pad:{' '}
                    {waitingPad ? (
                      <span className="text-amber-300 font-bold">
                        Press pad button...
                      </span>
                    ) : (
                      <span className="text-slate-100">
                        Button {b.gamepadButtonIndex}
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-slate-400">
                    {b.androidKeyCodeName} ({b.androidKeyCode})
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setRemappingTarget(
                      waitingKey
                        ? null
                        : { control: b.control, mode: 'keyboard' },
                    )
                  }
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    waitingKey
                      ? 'bg-cyan-400 text-[#090C12] border-cyan-300'
                      : 'retro-btn-cobalt text-slate-100'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  {waitingKey ? 'Listening' : 'Map Key'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRemappingTarget(
                      waitingPad
                        ? null
                        : { control: b.control, mode: 'gamepad' },
                    )
                  }
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    waitingPad
                      ? 'bg-amber-400 text-[#090C12] border-amber-300'
                      : 'retro-btn-cobalt text-slate-100'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  {waitingPad ? 'Listening' : 'Map Pad'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
