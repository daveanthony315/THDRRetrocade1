import { useEffect, useState } from 'react';
import { Gamepad2, Keyboard, Plus, RotateCcw } from 'lucide-react';
import {
  ArcadeControl,
  ControlBinding,
  ControllerProfile,
  DEFAULT_CONTROL_BINDINGS,
  formatKeyboardCode,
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
    <div className="space-y-4">
      {/* Condensed Header Row */}
      <div className="retro-panel rounded-xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Controller Input, Profiles &amp; Key Mapping
          </h1>
          <p className="mt-0.5 text-xs text-slate-200 max-w-2xl">
            Press buttons on a connected Bluetooth/USB gamepad or keyboard to test live routing across Web and Android KeyEvent codes.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
          Reset Active Profile
        </button>
      </div>

      {/* Multiple Controller Profiles Switcher */}
      <div className="retro-panel rounded-xl px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {profiles.map((profile) => {
            const active = profile.id === activeProfileId;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => onSelectProfile(profile.id)}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-amber-400 text-[#090D22]'
                    : 'retro-panel-deep text-slate-200 hover:text-amber-200'
                }`}
              >
                {profile.name}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleAddProfile} className="flex items-center gap-2">
          <input
            type="text"
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            placeholder="New profile (e.g. Backbone One)..."
            aria-label="New controller profile name"
            className="w-52 px-3 py-1.5 text-xs text-white placeholder:text-slate-400 retro-panel-deep rounded-md focus:border-amber-400"
          />
          <button
            type="submit"
            disabled={!newProfileName.trim()}
            className="retro-btn-gold inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Save Profile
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
            <h2 className="text-sm font-bold text-amber-300">
              Detected Controllers
            </h2>
            <p className="mt-1 text-xs text-slate-200">
              Standard HID, Xbox, DualSense/DualShock, and 8BitDo controllers wake automatically when a button is pressed.
            </p>

            <div className="mt-3.5 space-y-2.5">
              {connectedGamepads.length === 0 ? (
                <div className="p-3.5 rounded-lg retro-panel-deep">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Gamepad2 className="w-4 h-4 text-amber-300 shrink-0" />
                    No physical gamepad detected yet
                  </div>
                  <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                    Connect a controller via USB or Bluetooth and press any button. Keyboard bindings remain active at all times.
                  </p>
                </div>
              ) : (
                connectedGamepads.map((pad) => (
                  <div
                    key={pad.index}
                    className="p-3.5 rounded-lg retro-panel-deep border-amber-400/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">
                        Port {pad.index + 1} — {pad.id}
                      </span>
                      <span className="text-xs font-semibold text-emerald-300 whitespace-nowrap shrink-0">
                        Connected
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-mono text-slate-300 tabular-nums">
                      {pad.buttonsCount} buttons · {pad.axesCount} axes · {pad.mapping}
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

      {/* Mapping Table */}
      <div className="retro-panel rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.1] text-xs font-semibold text-amber-200 bg-[#080C1F]/65">
                <th className="py-2.5 px-4">Control</th>
                <th className="py-2.5 px-4">Group</th>
                <th className="py-2.5 px-4">Keyboard Key</th>
                <th className="py-2.5 px-4">Gamepad Index</th>
                <th className="py-2.5 px-4">Android KeyEvent</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-sm">
              {bindings.map((b) => {
                const active = isPressed(b.control);
                const waitingKey =
                  remappingTarget?.control === b.control &&
                  remappingTarget.mode === 'keyboard';
                const waitingPad =
                  remappingTarget?.control === b.control &&
                  remappingTarget.mode === 'gamepad';

                return (
                  <tr
                    key={b.control}
                    className={`transition-colors ${
                      active ? 'bg-cyan-500/[0.09]' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <td className="py-3 px-5 font-medium text-white whitespace-nowrap">
                      {b.label}
                      {active && (
                        <span className="ml-2 text-xs font-mono text-cyan-300">
                          Pressed
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-slate-400 whitespace-nowrap">
                      {b.group}
                    </td>
                    <td className="py-3 px-5 font-mono text-slate-200 whitespace-nowrap">
                      {waitingKey ? (
                        <span className="text-cyan-300">Press any key...</span>
                      ) : (
                        formatKeyboardCode(b.keyboardCode)
                      )}
                    </td>
                    <td className="py-3 px-5 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      {waitingPad ? (
                        <span className="text-amber-300">Press pad button...</span>
                      ) : (
                        `Button ${b.gamepadButtonIndex}`
                      )}
                    </td>
                    <td className="py-3 px-5 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                      {b.androidKeyCodeName} ({b.androidKeyCode})
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setRemappingTarget(
                              waitingKey
                                ? null
                                : { control: b.control, mode: 'keyboard' },
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                            waitingKey
                              ? 'bg-cyan-400 text-[#090C12] border-cyan-300'
                              : 'bg-[#171E2C] text-slate-200 border-white/[0.08] hover:bg-[#1E2738]'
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
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                            waitingPad
                              ? 'bg-amber-400 text-[#090C12] border-amber-300'
                              : 'bg-[#171E2C] text-slate-200 border-white/[0.08] hover:bg-[#1E2738]'
                          }`}
                        >
                          <Gamepad2 className="w-3.5 h-3.5" />
                          {waitingPad ? 'Listening' : 'Map Pad'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
