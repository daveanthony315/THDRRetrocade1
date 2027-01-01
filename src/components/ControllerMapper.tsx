import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Gamepad2,
  Keyboard,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  Usb,
  X,
} from 'lucide-react';
import {
  ArcadeControl,
  ControlBinding,
  ControllerProfile,
  DEFAULT_CONTROL_BINDINGS,
  formatKeyboardCode,
  GAMEPAD_BUTTON_OPTIONS,
  loadControllerAutoSave,
  loadPreferredGamepadIndex,
  NINTENDO_SWAP_BINDINGS,
  saveControllerAutoSave,
  savePreferredGamepadIndex,
  useLiveControllerInput,
  WASD_BINDINGS,
} from '../input/controllerInput';
import { usb24GhzControllerManager } from '../input/usb24GhzController';

interface ControllerMapperProps {
  bindings: ControlBinding[];
  profiles: ControllerProfile[];
  activeProfileId: string;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (name: string, customBindings?: ControlBinding[]) => void;
  onRenameProfile?: (profileId: string, newName: string) => void;
  onDeleteProfile?: (profileId: string) => void;
  onChangeBindings: (next: ControlBinding[]) => void;
}

type BindingGroupFilter = 'ALL' | ControlBinding['group'];

const GROUP_FILTERS: ReadonlyArray<{ id: BindingGroupFilter; label: string }> = [
  { id: 'ALL', label: 'All Buttons' },
  { id: 'D-Pad', label: 'D-Pad' },
  { id: 'Face Buttons', label: 'Face' },
  { id: 'Shoulders', label: 'Shoulders' },
  { id: 'System', label: 'System' },
];

export function ControllerMapper({
  bindings,
  profiles,
  activeProfileId,
  onSelectProfile,
  onCreateProfile,
  onRenameProfile,
  onDeleteProfile,
  onChangeBindings,
}: ControllerMapperProps) {
  const [remappingTarget, setRemappingTarget] = useState<{
    control: ArcadeControl;
    mode: 'keyboard' | 'gamepad';
  } | null>(null);
  const [groupFilter, setGroupFilter] = useState<BindingGroupFilter>('ALL');
  const [newProfileName, setNewProfileName] = useState('');
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [autoSave, setAutoSave] = useState<boolean>(() =>
    loadControllerAutoSave(),
  );
  const [draftBindings, setDraftBindings] = useState<ControlBinding[] | null>(
    null,
  );
  const [lastSavedLabel, setLastSavedLabel] = useState<string>('All changes saved');
  const [usbStatus, setUsbStatus] = useState<string | null>(null);
  const [preferredPad, setPreferredPad] = useState<number | 'auto'>(() =>
    loadPreferredGamepadIndex(),
  );

  // Active bindings displayed & edited (draft when auto-save is off and dirty)
  const effectiveBindings = draftBindings ?? bindings;
  const hasUnsavedChanges = draftBindings !== null;

  // Discard stale draft whenever switching active profile
  useEffect(() => {
    setDraftBindings(null);
    setConfirmDeleteId(null);
    setEditingProfileId(null);
  }, [activeProfileId]);

  const stampSaved = useCallback((label?: string) => {
    const time = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    setLastSavedLabel(label ?? `Saved ${time}`);
  }, []);

  const applyBindingsChange = useCallback(
    (next: ControlBinding[]) => {
      if (autoSave) {
        setDraftBindings(null);
        onChangeBindings(next);
        stampSaved();
      } else {
        setDraftBindings(next);
        setLastSavedLabel('Unsaved changes');
      }
    },
    [autoSave, onChangeBindings, stampSaved],
  );

  const handleSaveDraft = () => {
    if (!draftBindings) return;
    onChangeBindings(draftBindings);
    setDraftBindings(null);
    stampSaved();
  };

  const handleRevertDraft = () => {
    setDraftBindings(null);
    setRemappingTarget(null);
    setLastSavedLabel('Reverted to saved');
  };

  const handleToggleAutoSave = (checked: boolean) => {
    setAutoSave(checked);
    saveControllerAutoSave(checked);
    if (checked && draftBindings) {
      onChangeBindings(draftBindings);
      setDraftBindings(null);
      stampSaved('Auto-saved');
    } else if (checked) {
      setLastSavedLabel('Auto-save on');
    }
  };

  const { pressedControls, connectedGamepads, rescanControllers } =
    useLiveControllerInput(
      effectiveBindings,
      true,
      (gamepadButtonIndex) => {
        if (remappingTarget && remappingTarget.mode === 'gamepad') {
          const updated = effectiveBindings.map((b) =>
            b.control === remappingTarget.control
              ? { ...b, gamepadButtonIndex }
              : b,
          );
          applyBindingsChange(updated);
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
      const updated = effectiveBindings.map((b) =>
        b.control === remappingTarget.control
          ? { ...b, keyboardCode: e.code }
          : b,
      );
      applyBindingsChange(updated);
      setRemappingTarget(null);
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [applyBindingsChange, effectiveBindings, remappingTarget]);

  const handlePair24GhzUsb = async () => {
    const result = await usb24GhzControllerManager.request24GhzUsbReceiver();
    rescanControllers();
    if (result.error) {
      setUsbStatus(result.error);
      return;
    }
    if (result.connected.length > 0) {
      const latest = result.connected[result.connected.length - 1];
      setUsbStatus(`Connected 2.4 GHz USB receiver: ${latest.productName}`);
    } else {
      setUsbStatus('Press any button on your wireless controller to wake it.');
    }
  };

  const visibleBindings = useMemo(
    () =>
      groupFilter === 'ALL'
        ? effectiveBindings
        : effectiveBindings.filter((b) => b.group === groupFilter),
    [effectiveBindings, groupFilter],
  );

  const defaultByControl = useMemo(
    () => new Map(DEFAULT_CONTROL_BINDINGS.map((b) => [b.control, b])),
    [],
  );

  const isPressed = (control: ArcadeControl) => pressedControls.has(control);
  const isListening = (control: ArcadeControl) =>
    remappingTarget?.control === control;

  const activeFill = (control: ArcadeControl, accent = '#24D2FF') =>
    isListening(control)
      ? '#FF922B'
      : isPressed(control)
        ? accent
        : '#091B3D';

  const activeStroke = (control: ArcadeControl, accent = '#24D2FF') =>
    isListening(control)
      ? '#FFFFFF'
      : isPressed(control)
        ? accent
        : '#009DFF';

  const activeText = (control: ArcadeControl) =>
    isListening(control) || isPressed(control) ? '#040C1E' : '#DCEEFF';

  const handleSvgButtonClick = (control: ArcadeControl) => {
    setRemappingTarget((curr) =>
      curr?.control === control && curr.mode === 'gamepad'
        ? null
        : { control, mode: 'gamepad' },
    );
  };

  const handleAddProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newProfileName.trim();
    if (!trimmed) return;
    onCreateProfile(trimmed, effectiveBindings.map((b) => ({ ...b })));
    setDraftBindings(null);
    setNewProfileName('');
    stampSaved(`Created "${trimmed}"`);
  };

  const handleDuplicateActive = () => {
    const active = profiles.find((p) => p.id === activeProfileId);
    const baseName = active?.name ?? 'Profile';
    onCreateProfile(`${baseName} Copy`, effectiveBindings.map((b) => ({ ...b })));
    setDraftBindings(null);
    stampSaved('Duplicated profile');
  };

  const handleCommitRename = (profileId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed && onRenameProfile) {
      onRenameProfile(profileId, trimmed);
      stampSaved(`Renamed to "${trimmed}"`);
    }
    setEditingProfileId(null);
  };

  const handleResetSingle = (control: ArcadeControl) => {
    const def = defaultByControl.get(control);
    if (!def) return;
    applyBindingsChange(
      effectiveBindings.map((b) => (b.control === control ? { ...def } : b)),
    );
  };

  const activeProfile = profiles.find((p) => p.id === activeProfileId);

  return (
    <div className="space-y-4">
      {/* Top 2-Card Command Area: Profile Manager + Live Hardware Visualizer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Card 1: Profiles, Save/Delete & Auto-Save */}
        <section className="lg:col-span-5 retro-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-amber-300">
                  Controller Profiles
                </h2>
                <p className="text-xs text-slate-300">
                  {activeProfile?.name ?? 'Standard'} ·{' '}
                  <span
                    className={
                      hasUnsavedChanges
                        ? 'text-amber-300 font-semibold'
                        : 'text-emerald-300'
                    }
                  >
                    {lastSavedLabel}
                  </span>
                </p>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-100 cursor-pointer select-none">
                <span>Auto-Save</span>
                <input
                  type="checkbox"
                  checked={autoSave}
                  onChange={(e) => handleToggleAutoSave(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
                />
              </label>
            </div>

            {/* Unsaved Draft Bar (only shown when Auto-Save is OFF and user made changes) */}
            {hasUnsavedChanges && (
              <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-400/50 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-200">
                  Unsaved mapping edits
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    className="min-h-[32px] rc-cta-cyan inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-md"
                  >
                    <Save className="w-3 h-3" />
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={handleRevertDraft}
                    className="min-h-[32px] retro-btn-cobalt inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-slate-200 rounded-md"
                  >
                    <Undo2 className="w-3 h-3" />
                    Revert
                  </button>
                </div>
              </div>
            )}

            {/* Profile Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {profiles.map((profile) => {
                const isActive = profile.id === activeProfileId;
                const isEditing = editingProfileId === profile.id;
                const isConfirmingDel = confirmDeleteId === profile.id;

                return (
                  <div
                    key={profile.id}
                    className={`rounded-lg p-2.5 border transition-colors ${
                      isActive
                        ? 'bg-cyan-500/15 border-cyan-300'
                        : 'retro-panel-deep border-white/[0.1] hover:border-amber-300/60'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameDraft}
                          autoFocus
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCommitRename(profile.id);
                            if (e.key === 'Escape') setEditingProfileId(null);
                          }}
                          aria-label="Rename controller profile"
                          className="flex-1 min-w-0 px-2 py-1 text-xs rounded bg-[#090D22] border border-cyan-400 text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCommitRename(profile.id)}
                          aria-label="Confirm rename"
                          className="p-1.5 rounded bg-emerald-500/25 text-emerald-200 hover:bg-emerald-500/40"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingProfileId(null)}
                          aria-label="Cancel rename"
                          className="p-1.5 rounded bg-slate-700/60 text-slate-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectProfile(profile.id)}
                          className="text-left w-full min-h-[28px]"
                        >
                          <div
                            className={`text-xs font-bold truncate ${
                              isActive ? 'text-cyan-200' : 'text-white'
                            }`}
                          >
                            {profile.name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {isActive ? 'Active profile' : 'Tap to load'}
                          </div>
                        </button>

                        {isActive && (
                          <div className="flex items-center justify-end gap-1 pt-1 border-t border-white/[0.08]">
                            {onRenameProfile && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProfileId(profile.id);
                                  setRenameDraft(profile.name);
                                }}
                                title="Rename profile"
                                className="px-2 py-1 rounded text-[11px] text-slate-200 hover:bg-white/10 inline-flex items-center gap-1"
                              >
                                <Pencil className="w-3 h-3" />
                                Rename
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleDuplicateActive}
                              title="Duplicate profile"
                              className="px-2 py-1 rounded text-[11px] text-slate-200 hover:bg-white/10 inline-flex items-center gap-1"
                            >
                              <Copy className="w-3 h-3" />
                              Copy
                            </button>
                            {onDeleteProfile && profiles.length > 1 && (
                              isConfirmingDel ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteProfile(profile.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-1 rounded text-[11px] font-bold bg-rose-600 text-white hover:bg-rose-500"
                                >
                                  Delete?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(profile.id)}
                                  title="Delete profile"
                                  className="px-2 py-1 rounded text-[11px] text-rose-300 hover:bg-rose-500/20 inline-flex items-center gap-1"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Delete
                                </button>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Create New Profile + Quick Presets */}
          <div className="space-y-3 pt-3 border-t border-white/[0.1]">
            <form
              onSubmit={handleAddProfile}
              className="grid grid-cols-[1fr_auto] gap-2"
            >
              <input
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="New profile name (e.g. Arcade Stick)"
                aria-label="New controller profile name"
                className="w-full min-h-[38px] px-3 py-1.5 text-xs text-white placeholder:text-slate-400 retro-panel-deep rounded-lg focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newProfileName.trim()}
                className="min-h-[38px] retro-btn-gold inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Save Profile
              </button>
            </form>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">
                Quick Layout Presets
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    applyBindingsChange(
                      DEFAULT_CONTROL_BINDINGS.map((b) => ({ ...b })),
                    )
                  }
                  className="min-h-[34px] retro-btn-cobalt px-2 py-1 text-[11px] font-semibold text-slate-100 rounded-md"
                >
                  Standard
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyBindingsChange(
                      NINTENDO_SWAP_BINDINGS.map((b) => ({ ...b })),
                    )
                  }
                  className="min-h-[34px] retro-btn-cobalt px-2 py-1 text-[11px] font-semibold text-slate-100 rounded-md"
                >
                  Nintendo A/B
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyBindingsChange(WASD_BINDINGS.map((b) => ({ ...b })))
                  }
                  className="min-h-[34px] retro-btn-cobalt px-2 py-1 text-[11px] font-semibold text-slate-100 rounded-md"
                >
                  WASD Keys
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemappingTarget(null);
                    applyBindingsChange(
                      DEFAULT_CONTROL_BINDINGS.map((b) => ({ ...b })),
                    );
                  }}
                  className="min-h-[34px] retro-btn-cobalt inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-200 rounded-md"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Card 2: Interactive Controller Visualizer + Connected Hardware */}
        <section className="lg:col-span-7 retro-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-amber-300">
                Interactive Controller &amp; Hardware
              </h2>
              <p className="text-xs text-slate-300">
                Tap any button on the gamepad diagram to remap it, or press real buttons to test.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={String(preferredPad)}
                onChange={(e) => {
                  const val =
                    e.target.value === 'auto' ? 'auto' : Number(e.target.value);
                  setPreferredPad(val);
                  savePreferredGamepadIndex(val);
                }}
                aria-label="Player 1 active controller port"
                className="min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg retro-panel-deep text-cyan-200 border border-cyan-400/40 focus:outline-none"
              >
                <option value="auto">P1: Auto (All Pads)</option>
                {connectedGamepads.map((pad) => (
                  <option key={`${pad.source}-${pad.index}`} value={String(pad.index)}>
                    P1: Port {pad.index + 1}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handlePair24GhzUsb()}
                className="min-h-[36px] retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-cyan-200 rounded-lg whitespace-nowrap"
              >
                <Usb className="w-3.5 h-3.5" />
                Pair 2.4 GHz
              </button>
            </div>
          </div>

          {remappingTarget && (
            <div className="p-2.5 rounded-lg bg-amber-400/20 border border-amber-400/60 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-amber-100">
                Listening for{' '}
                {remappingTarget.mode === 'keyboard'
                  ? 'keyboard key'
                  : 'gamepad button'}{' '}
                for{' '}
                {effectiveBindings.find(
                  (b) => b.control === remappingTarget.control,
                )?.label ?? remappingTarget.control}{' '}
                (Esc to cancel)
              </span>
              <button
                type="button"
                onClick={() => setRemappingTarget(null)}
                className="text-xs font-bold text-white hover:text-amber-200 whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          )}

          {usbStatus && (
            <div className="p-2.5 rounded-lg retro-panel-deep text-xs text-cyan-200">
              {usbStatus}
            </div>
          )}

          {/* Clickable SVG Controller Diagram */}
          <div className="w-full flex items-center justify-center py-1">
            <svg
              viewBox="0 0 640 310"
              className="w-full max-w-[520px] h-auto select-none"
              role="img"
              aria-label="Interactive controller diagram. Click any button to remap it."
            >
              {/* Shoulders L2 / R2 */}
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.L2)}
              >
                <rect
                  x="110"
                  y="20"
                  width="86"
                  height="24"
                  rx="8"
                  fill={activeFill(ArcadeControl.L2, '#F59E0B')}
                  stroke={activeStroke(ArcadeControl.L2, '#F59E0B')}
                  strokeWidth="1.5"
                />
                <text
                  x="153"
                  y="36"
                  textAnchor="middle"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                  fill={activeText(ArcadeControl.L2)}
                >
                  L2
                </text>
              </g>
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.R2)}
              >
                <rect
                  x="444"
                  y="20"
                  width="86"
                  height="24"
                  rx="8"
                  fill={activeFill(ArcadeControl.R2, '#F59E0B')}
                  stroke={activeStroke(ArcadeControl.R2, '#F59E0B')}
                  strokeWidth="1.5"
                />
                <text
                  x="487"
                  y="36"
                  textAnchor="middle"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                  fill={activeText(ArcadeControl.R2)}
                >
                  R2
                </text>
              </g>

              {/* Shoulders L1 / R1 */}
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.L1)}
              >
                <rect
                  x="96"
                  y="52"
                  width="114"
                  height="26"
                  rx="10"
                  fill={activeFill(ArcadeControl.L1)}
                  stroke={activeStroke(ArcadeControl.L1)}
                  strokeWidth="1.5"
                />
                <text
                  x="153"
                  y="69"
                  textAnchor="middle"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                  fill={activeText(ArcadeControl.L1)}
                >
                  L1
                </text>
              </g>
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.R1)}
              >
                <rect
                  x="430"
                  y="52"
                  width="114"
                  height="26"
                  rx="10"
                  fill={activeFill(ArcadeControl.R1)}
                  stroke={activeStroke(ArcadeControl.R1)}
                  strokeWidth="1.5"
                />
                <text
                  x="487"
                  y="69"
                  textAnchor="middle"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                  fill={activeText(ArcadeControl.R1)}
                >
                  R1
                </text>
              </g>

              {/* Chassis */}
              <path
                d="M142 82 H498 C554 82 592 128 586 186 C581 240 544 288 496 288 C458 288 434 252 410 232 H230 C206 252 182 288 144 288 C96 288 59 240 54 186 C48 128 86 82 142 82 Z"
                fill="#071636"
                stroke="#00B4FF"
                strokeWidth="2.2"
              />

              {/* D-Pad Well & Clickable Directions */}
              <circle
                cx="164"
                cy="182"
                r="60"
                fill="#040D22"
                stroke="#009DFF"
                strokeWidth="1.5"
              />
              <rect x="146" y="164" width="36" height="36" fill="#091D42" />
              <rect
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.DPAD_UP)}
                x="146"
                y="128"
                width="36"
                height="36"
                rx="6"
                fill={activeFill(ArcadeControl.DPAD_UP)}
                stroke={activeStroke(ArcadeControl.DPAD_UP)}
                strokeWidth="1.5"
              />
              <rect
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.DPAD_DOWN)}
                x="146"
                y="200"
                width="36"
                height="36"
                rx="6"
                fill={activeFill(ArcadeControl.DPAD_DOWN)}
                stroke={activeStroke(ArcadeControl.DPAD_DOWN)}
                strokeWidth="1.5"
              />
              <rect
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.DPAD_LEFT)}
                x="110"
                y="164"
                width="36"
                height="36"
                rx="6"
                fill={activeFill(ArcadeControl.DPAD_LEFT)}
                stroke={activeStroke(ArcadeControl.DPAD_LEFT)}
                strokeWidth="1.5"
              />
              <rect
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.DPAD_RIGHT)}
                x="182"
                y="164"
                width="36"
                height="36"
                rx="6"
                fill={activeFill(ArcadeControl.DPAD_RIGHT)}
                stroke={activeStroke(ArcadeControl.DPAD_RIGHT)}
                strokeWidth="1.5"
              />

              {/* Select (Upper-Left) / Start (Upper-Right) — Removed from center */}
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.SELECT)}
              >
                <rect
                  x="130"
                  y="94"
                  width="68"
                  height="22"
                  rx="11"
                  fill={activeFill(ArcadeControl.SELECT, '#FF7A18')}
                  stroke={activeStroke(ArcadeControl.SELECT, '#FF7A18')}
                  strokeWidth="1.5"
                />
                <text
                  x="164"
                  y="109"
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                  fill={activeText(ArcadeControl.SELECT)}
                >
                  SELECT
                </text>
              </g>
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.START)}
              >
                <rect
                  x="442"
                  y="94"
                  width="68"
                  height="22"
                  rx="11"
                  fill={activeFill(ArcadeControl.START, '#FF7A18')}
                  stroke={activeStroke(ArcadeControl.START, '#FF7A18')}
                  strokeWidth="1.5"
                />
                <text
                  x="476"
                  y="109"
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                  fill={activeText(ArcadeControl.START)}
                >
                  START
                </text>
              </g>

              {/* Face Buttons — Authentic Diamond (X top, Y left, A right, B bottom) */}
              <circle
                cx="476"
                cy="182"
                r="60"
                fill="#040D22"
                stroke="#FF7A18"
                strokeWidth="1.5"
              />
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.BUTTON_X)}
              >
                <circle
                  cx="476"
                  cy="141"
                  r="18"
                  fill={activeFill(ArcadeControl.BUTTON_X, '#167EFF')}
                  stroke={activeStroke(ArcadeControl.BUTTON_X, '#5EB8FF')}
                  strokeWidth="1.8"
                />
                <text
                  x="476"
                  y="145"
                  textAnchor="middle"
                  fontSize="12"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                  fill={activeText(ArcadeControl.BUTTON_X)}
                >
                  X
                </text>
              </g>
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.BUTTON_Y)}
              >
                <circle
                  cx="435"
                  cy="182"
                  r="18"
                  fill={activeFill(ArcadeControl.BUTTON_Y, '#FF9500')}
                  stroke={activeStroke(ArcadeControl.BUTTON_Y, '#FFD066')}
                  strokeWidth="1.8"
                />
                <text
                  x="435"
                  y="186"
                  textAnchor="middle"
                  fontSize="12"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                  fill={activeText(ArcadeControl.BUTTON_Y)}
                >
                  Y
                </text>
              </g>
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.BUTTON_A)}
              >
                <circle
                  cx="517"
                  cy="182"
                  r="18"
                  fill={activeFill(ArcadeControl.BUTTON_A, '#FF6A00')}
                  stroke={activeStroke(ArcadeControl.BUTTON_A, '#FFB454')}
                  strokeWidth="1.8"
                />
                <text
                  x="517"
                  y="186"
                  textAnchor="middle"
                  fontSize="12"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                  fill={activeText(ArcadeControl.BUTTON_A)}
                >
                  A
                </text>
              </g>
              <g
                className="cursor-pointer"
                onClick={() => handleSvgButtonClick(ArcadeControl.BUTTON_B)}
              >
                <circle
                  cx="476"
                  cy="223"
                  r="18"
                  fill={activeFill(ArcadeControl.BUTTON_B, '#0FB8FF')}
                  stroke={activeStroke(ArcadeControl.BUTTON_B, '#66E4FF')}
                  strokeWidth="1.8"
                />
                <text
                  x="476"
                  y="227"
                  textAnchor="middle"
                  fontSize="12"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                  fill={activeText(ArcadeControl.BUTTON_B)}
                >
                  B
                </text>
              </g>
            </svg>
          </div>

          {/* Detected Controllers Mini-Cards */}
          <div className="pt-3 border-t border-white/[0.1]">
            {connectedGamepads.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span className="inline-flex items-center gap-2">
                  <Gamepad2 className="w-4 h-4 text-amber-300 shrink-0" />
                  No controller detected yet — plug in USB/2.4 GHz or pair Bluetooth and press any button.
                </span>
                <span className="font-mono text-slate-400">
                  {pressedControls.size > 0
                    ? `${pressedControls.size} pressed`
                    : 'Idle'}
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {connectedGamepads.map((pad) => (
                  <div
                    key={`${pad.source}-${pad.index}`}
                    className="retro-panel-deep rounded-lg px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        Port {pad.index + 1} · {pad.id}
                      </div>
                      <div className="text-[11px] font-mono text-slate-300 tabular-nums">
                        {pad.buttonsCount} btns · {pad.axesCount} axes ·{' '}
                        <span className="text-cyan-300">
                          {pad.protocolLabel ?? pad.mapping}
                        </span>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-300 whitespace-nowrap">
                      {preferredPad === pad.index ? 'P1' : 'Ready'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Button Mapping Card Grid (Replaces Long List Format) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-amber-300">
              Button Mapping Cards
            </h2>
            <p className="text-xs text-slate-300">
              Click Key or Pad to listen live, or pick any gamepad button index directly from the dropdown.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 retro-panel-deep rounded-lg">
            {GROUP_FILTERS.map((gf) => (
              <button
                key={gf.id}
                type="button"
                onClick={() => setGroupFilter(gf.id)}
                className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  groupFilter === gf.id
                    ? 'bg-amber-400 text-[#090D22]'
                    : 'text-slate-300 hover:text-amber-200'
                }`}
              >
                {gf.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {visibleBindings.map((b) => {
            const active = isPressed(b.control);
            const waitingKey =
              remappingTarget?.control === b.control &&
              remappingTarget.mode === 'keyboard';
            const waitingPad =
              remappingTarget?.control === b.control &&
              remappingTarget.mode === 'gamepad';
            const def = defaultByControl.get(b.control);
            const isModified =
              def &&
              (def.keyboardCode !== b.keyboardCode ||
                def.gamepadButtonIndex !== b.gamepadButtonIndex);

            return (
              <div
                key={b.control}
                className={`retro-panel rounded-xl p-3.5 flex flex-col justify-between gap-3 border transition-colors ${
                  active
                    ? 'border-cyan-300 bg-cyan-500/15'
                    : waitingKey || waitingPad
                      ? 'border-amber-300 bg-amber-500/10'
                      : 'border-white/[0.12]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">
                      {b.label}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {b.group}
                      {active ? ' · Pressed' : ''}
                    </div>
                  </div>
                  {isModified && (
                    <button
                      type="button"
                      onClick={() => handleResetSingle(b.control)}
                      title={`Reset ${b.label} to default`}
                      className="p-1.5 rounded-md text-amber-300 hover:bg-white/10 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Live Key & Pad Mapping Buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setRemappingTarget(
                        waitingKey
                          ? null
                          : { control: b.control, mode: 'keyboard' },
                      )
                    }
                    className={`min-h-[42px] px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                      waitingKey
                        ? 'bg-cyan-400 text-[#090C12] border-cyan-300'
                        : 'retro-panel-deep border-white/[0.12] hover:border-cyan-400/70 text-white'
                    }`}
                  >
                    <div
                      className={`text-[10px] inline-flex items-center gap-1 ${
                        waitingKey ? 'text-[#090C12]/80 font-bold' : 'text-slate-400'
                      }`}
                    >
                      <Keyboard className="w-3 h-3" />
                      Keyboard
                    </div>
                    <div className="text-xs font-mono font-bold truncate">
                      {waitingKey ? 'Press key...' : formatKeyboardCode(b.keyboardCode)}
                    </div>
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
                    className={`min-h-[42px] px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                      waitingPad
                        ? 'bg-amber-400 text-[#090C12] border-amber-300'
                        : 'retro-panel-deep border-white/[0.12] hover:border-amber-400/70 text-white'
                    }`}
                  >
                    <div
                      className={`text-[10px] inline-flex items-center gap-1 ${
                        waitingPad ? 'text-[#090C12]/80 font-bold' : 'text-slate-400'
                      }`}
                    >
                      <Gamepad2 className="w-3 h-3" />
                      Gamepad
                    </div>
                    <div className="text-xs font-mono font-bold truncate">
                      {waitingPad ? 'Press btn...' : `Button ${b.gamepadButtonIndex}`}
                    </div>
                  </button>
                </div>

                {/* Manual Button Index Customization Dropdown */}
                <label className="space-y-1">
                  <span className="sr-only">
                    Manual gamepad button for {b.label}
                  </span>
                  <select
                    value={String(b.gamepadButtonIndex)}
                    onChange={(e) => {
                      const nextIdx = Number(e.target.value);
                      applyBindingsChange(
                        effectiveBindings.map((item) =>
                          item.control === b.control
                            ? { ...item, gamepadButtonIndex: nextIdx }
                            : item,
                        ),
                      );
                    }}
                    className="w-full min-h-[34px] px-2.5 py-1 text-[11px] font-mono rounded-lg bg-[#090D22] border border-white/[0.12] text-slate-200 focus:border-cyan-400 focus:outline-none"
                  >
                    {GAMEPAD_BUTTON_OPTIONS.map((opt) => (
                      <option key={opt.index} value={String(opt.index)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
