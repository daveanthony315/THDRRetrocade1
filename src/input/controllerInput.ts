import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClassicArcadeGamepad,
  isNativeAndroid,
  NativeAndroidController,
} from '../platform/androidBridge';
import {
  extractVidPidFromId,
  isLikely24GhzUsbController,
  usb24GhzControllerManager,
} from './usb24GhzController';

export enum ArcadeControl {
  DPAD_UP = 'DPAD_UP',
  DPAD_DOWN = 'DPAD_DOWN',
  DPAD_LEFT = 'DPAD_LEFT',
  DPAD_RIGHT = 'DPAD_RIGHT',
  BUTTON_A = 'BUTTON_A',
  BUTTON_B = 'BUTTON_B',
  BUTTON_X = 'BUTTON_X',
  BUTTON_Y = 'BUTTON_Y',
  L1 = 'L1',
  R1 = 'R1',
  L2 = 'L2',
  R2 = 'R2',
  START = 'START',
  SELECT = 'SELECT',
}

export interface ControlBinding {
  control: ArcadeControl;
  label: string;
  group: 'D-Pad' | 'Face Buttons' | 'Shoulders' | 'System';
  keyboardCode: string;
  gamepadButtonIndex: number;
  androidKeyCodeName: string;
  androidKeyCode: number;
}

export interface ControllerProfile {
  id: string;
  name: string;
  bindings: ControlBinding[];
}

export const DEFAULT_CONTROL_BINDINGS: ControlBinding[] = [
  {
    control: ArcadeControl.DPAD_UP,
    label: 'D-Pad Up',
    group: 'D-Pad',
    keyboardCode: 'ArrowUp',
    gamepadButtonIndex: 12,
    androidKeyCodeName: 'KEYCODE_DPAD_UP',
    androidKeyCode: 19,
  },
  {
    control: ArcadeControl.DPAD_DOWN,
    label: 'D-Pad Down',
    group: 'D-Pad',
    keyboardCode: 'ArrowDown',
    gamepadButtonIndex: 13,
    androidKeyCodeName: 'KEYCODE_DPAD_DOWN',
    androidKeyCode: 20,
  },
  {
    control: ArcadeControl.DPAD_LEFT,
    label: 'D-Pad Left',
    group: 'D-Pad',
    keyboardCode: 'ArrowLeft',
    gamepadButtonIndex: 14,
    androidKeyCodeName: 'KEYCODE_DPAD_LEFT',
    androidKeyCode: 21,
  },
  {
    control: ArcadeControl.DPAD_RIGHT,
    label: 'D-Pad Right',
    group: 'D-Pad',
    keyboardCode: 'ArrowRight',
    gamepadButtonIndex: 15,
    androidKeyCodeName: 'KEYCODE_DPAD_RIGHT',
    androidKeyCode: 22,
  },
  {
    control: ArcadeControl.BUTTON_A,
    label: 'A / Confirm',
    group: 'Face Buttons',
    keyboardCode: 'KeyZ',
    gamepadButtonIndex: 0,
    androidKeyCodeName: 'KEYCODE_BUTTON_A',
    androidKeyCode: 96,
  },
  {
    control: ArcadeControl.BUTTON_B,
    label: 'B / Back',
    group: 'Face Buttons',
    keyboardCode: 'KeyX',
    gamepadButtonIndex: 1,
    androidKeyCodeName: 'KEYCODE_BUTTON_B',
    androidKeyCode: 97,
  },
  {
    control: ArcadeControl.BUTTON_X,
    label: 'X / Action',
    group: 'Face Buttons',
    keyboardCode: 'KeyA',
    gamepadButtonIndex: 2,
    androidKeyCodeName: 'KEYCODE_BUTTON_X',
    androidKeyCode: 99,
  },
  {
    control: ArcadeControl.BUTTON_Y,
    label: 'Y / Secondary',
    group: 'Face Buttons',
    keyboardCode: 'KeyS',
    gamepadButtonIndex: 3,
    androidKeyCodeName: 'KEYCODE_BUTTON_Y',
    androidKeyCode: 100,
  },
  {
    control: ArcadeControl.L1,
    label: 'Left Shoulder (L1)',
    group: 'Shoulders',
    keyboardCode: 'KeyQ',
    gamepadButtonIndex: 4,
    androidKeyCodeName: 'KEYCODE_BUTTON_L1',
    androidKeyCode: 102,
  },
  {
    control: ArcadeControl.R1,
    label: 'Right Shoulder (R1)',
    group: 'Shoulders',
    keyboardCode: 'KeyW',
    gamepadButtonIndex: 5,
    androidKeyCodeName: 'KEYCODE_BUTTON_R1',
    androidKeyCode: 103,
  },
  {
    control: ArcadeControl.L2,
    label: 'Left Trigger (L2)',
    group: 'Shoulders',
    keyboardCode: 'Digit1',
    gamepadButtonIndex: 6,
    androidKeyCodeName: 'KEYCODE_BUTTON_L2',
    androidKeyCode: 104,
  },
  {
    control: ArcadeControl.R2,
    label: 'Right Trigger (R2)',
    group: 'Shoulders',
    keyboardCode: 'Digit2',
    gamepadButtonIndex: 7,
    androidKeyCodeName: 'KEYCODE_BUTTON_R2',
    androidKeyCode: 105,
  },
  {
    control: ArcadeControl.SELECT,
    label: 'Select / Coin',
    group: 'System',
    keyboardCode: 'ShiftRight',
    gamepadButtonIndex: 8,
    androidKeyCodeName: 'KEYCODE_BUTTON_SELECT',
    androidKeyCode: 109,
  },
  {
    control: ArcadeControl.START,
    label: 'Start / Pause',
    group: 'System',
    keyboardCode: 'Enter',
    gamepadButtonIndex: 9,
    androidKeyCodeName: 'KEYCODE_BUTTON_START',
    androidKeyCode: 108,
  },
];

export const WASD_BINDINGS: ControlBinding[] = DEFAULT_CONTROL_BINDINGS.map((b) => {
  if (b.control === ArcadeControl.DPAD_UP) return { ...b, keyboardCode: 'KeyW' };
  if (b.control === ArcadeControl.DPAD_DOWN) return { ...b, keyboardCode: 'KeyS' };
  if (b.control === ArcadeControl.DPAD_LEFT) return { ...b, keyboardCode: 'KeyA' };
  if (b.control === ArcadeControl.DPAD_RIGHT) return { ...b, keyboardCode: 'KeyD' };
  if (b.control === ArcadeControl.BUTTON_A) return { ...b, keyboardCode: 'KeyK' };
  if (b.control === ArcadeControl.BUTTON_B) return { ...b, keyboardCode: 'KeyJ' };
  if (b.control === ArcadeControl.BUTTON_X) return { ...b, keyboardCode: 'KeyI' };
  if (b.control === ArcadeControl.BUTTON_Y) return { ...b, keyboardCode: 'KeyU' };
  if (b.control === ArcadeControl.L1) return { ...b, keyboardCode: 'KeyQ' };
  if (b.control === ArcadeControl.R1) return { ...b, keyboardCode: 'KeyE' };
  return b;
});

export const NINTENDO_SWAP_BINDINGS: ControlBinding[] = DEFAULT_CONTROL_BINDINGS.map((b) => {
  if (b.control === ArcadeControl.BUTTON_A) {
    return {
      ...b,
      gamepadButtonIndex: 1,
      androidKeyCodeName: 'KEYCODE_BUTTON_B',
      androidKeyCode: 97,
    };
  }
  if (b.control === ArcadeControl.BUTTON_B) {
    return {
      ...b,
      gamepadButtonIndex: 0,
      androidKeyCodeName: 'KEYCODE_BUTTON_A',
      androidKeyCode: 96,
    };
  }
  return b;
});

export const DEFAULT_CONTROLLER_PROFILES: ControllerProfile[] = [
  {
    id: 'profile_standard',
    name: 'Standard Gamepad / Arrows',
    bindings: DEFAULT_CONTROL_BINDINGS,
  },
  {
    id: 'profile_nintendo_bt',
    name: '8BitDo / Nintendo Layout',
    bindings: NINTENDO_SWAP_BINDINGS,
  },
  {
    id: 'profile_wasd',
    name: 'Keyboard WASD + J/K',
    bindings: WASD_BINDINGS,
  },
];

const STORAGE_KEY = 'classic_arcade_controller_bindings_v1';
const PROFILES_KEY = 'classic_arcade_controller_profiles_v1';
const ACTIVE_PROFILE_KEY = 'classic_arcade_active_controller_profile_v1';
const AUTO_SAVE_KEY = 'classic_arcade_controller_autosave_v1';

export const GAMEPAD_BUTTON_OPTIONS: ReadonlyArray<{
  index: number;
  label: string;
}> = [
  { index: 0, label: 'Btn 0 · Bottom (A / Cross)' },
  { index: 1, label: 'Btn 1 · Right (B / Circle)' },
  { index: 2, label: 'Btn 2 · Left (X / Square)' },
  { index: 3, label: 'Btn 3 · Top (Y / Triangle)' },
  { index: 4, label: 'Btn 4 · L1 / LB' },
  { index: 5, label: 'Btn 5 · R1 / RB' },
  { index: 6, label: 'Btn 6 · L2 / LT' },
  { index: 7, label: 'Btn 7 · R2 / RT' },
  { index: 8, label: 'Btn 8 · Select / Back' },
  { index: 9, label: 'Btn 9 · Start / Menu' },
  { index: 10, label: 'Btn 10 · L3 (Stick)' },
  { index: 11, label: 'Btn 11 · R3 (Stick)' },
  { index: 12, label: 'Btn 12 · D-Pad Up' },
  { index: 13, label: 'Btn 13 · D-Pad Down' },
  { index: 14, label: 'Btn 14 · D-Pad Left' },
  { index: 15, label: 'Btn 15 · D-Pad Right' },
];

export function loadControllerAutoSave(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_SAVE_KEY);
    if (raw === null) return true;
    return raw !== '0';
  } catch {
    return true;
  }
}

export function saveControllerAutoSave(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_SAVE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota errors
  }
}

export function loadControllerProfiles(): {
  profiles: ControllerProfile[];
  activeProfileId: string;
} {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    const activeId =
      localStorage.getItem(ACTIVE_PROFILE_KEY) || DEFAULT_CONTROLLER_PROFILES[0].id;
    if (!raw) {
      // Preserve any legacy custom binding saved under v1
      const legacy = loadControlBindings();
      const seeded = DEFAULT_CONTROLLER_PROFILES.map((p, idx) =>
        idx === 0 ? { ...p, bindings: legacy } : p,
      );
      return { profiles: seeded, activeProfileId: seeded[0].id };
    }
    const parsed = JSON.parse(raw) as ControllerProfile[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return {
        profiles: DEFAULT_CONTROLLER_PROFILES,
        activeProfileId: DEFAULT_CONTROLLER_PROFILES[0].id,
      };
    }
    const validActive = parsed.some((p) => p.id === activeId)
      ? activeId
      : parsed[0].id;
    return { profiles: parsed, activeProfileId: validActive };
  } catch {
    return {
      profiles: DEFAULT_CONTROLLER_PROFILES,
      activeProfileId: DEFAULT_CONTROLLER_PROFILES[0].id,
    };
  }
}

export function saveControllerProfiles(
  profiles: ControllerProfile[],
  activeProfileId: string,
): void {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    localStorage.setItem(ACTIVE_PROFILE_KEY, activeProfileId);
    const active = profiles.find((p) => p.id === activeProfileId);
    if (active) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(active.bindings));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadControlBindings(): ControlBinding[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONTROL_BINDINGS;
    const parsed = JSON.parse(raw) as ControlBinding[];
    if (
      !Array.isArray(parsed) ||
      parsed.length !== DEFAULT_CONTROL_BINDINGS.length
    ) {
      return DEFAULT_CONTROL_BINDINGS;
    }
    return parsed;
  } catch {
    return DEFAULT_CONTROL_BINDINGS;
  }
}

export function saveControlBindings(bindings: ControlBinding[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    // Ignore quota errors on private browsing
  }
}

export function formatKeyboardCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ArrowUp') return 'Up Arrow';
  if (code === 'ArrowDown') return 'Down Arrow';
  if (code === 'ArrowLeft') return 'Left Arrow';
  if (code === 'ArrowRight') return 'Right Arrow';
  if (code === 'ShiftRight') return 'Right Shift';
  if (code === 'ShiftLeft') return 'Left Shift';
  if (code === 'Space') return 'Spacebar';
  return code;
}

export interface ConnectedGamepadInfo {
  index: number;
  id: string;
  buttonsCount: number;
  axesCount: number;
  mapping: string;
  source: 'web' | 'android_native' | 'webhid_24ghz';
  protocolLabel?: string;
  is24GhzUsb?: boolean;
  vidPid?: string;
}

const PREFERRED_GAMEPAD_KEY = 'classic_arcade_preferred_gamepad_v1';

export function loadPreferredGamepadIndex(): number | 'auto' {
  try {
    const raw = localStorage.getItem(PREFERRED_GAMEPAD_KEY);
    if (!raw || raw === 'auto') return 'auto';
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : 'auto';
  } catch {
    return 'auto';
  }
}

export function savePreferredGamepadIndex(next: number | 'auto'): void {
  try {
    localStorage.setItem(PREFERRED_GAMEPAD_KEY, String(next));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Normalizes analog stick, DirectInput secondary D-pad axes (6/7), and Windows
 * USB HID POV hat-switch (axis 9) into canonical ArcadeControl directions.
 */
export function extractGamepadDirections(axes: readonly number[]): ArcadeControl[] {
  const dirs = new Set<ArcadeControl>();

  // 1. Primary left stick (XInput / DirectInput axes 0 & 1)
  if (axes.length >= 2) {
    if (axes[0] < -0.45) dirs.add(ArcadeControl.DPAD_LEFT);
    if (axes[0] > 0.45) dirs.add(ArcadeControl.DPAD_RIGHT);
    if (axes[1] < -0.45) dirs.add(ArcadeControl.DPAD_UP);
    if (axes[1] > 0.45) dirs.add(ArcadeControl.DPAD_DOWN);
  }

  // 2. DirectInput / USB arcade stick D-pad axes (axes 6 & 7)
  if (axes.length >= 8) {
    if (axes[6] < -0.5) dirs.add(ArcadeControl.DPAD_LEFT);
    if (axes[6] > 0.5) dirs.add(ArcadeControl.DPAD_RIGHT);
    if (axes[7] < -0.5) dirs.add(ArcadeControl.DPAD_UP);
    if (axes[7] > 0.5) dirs.add(ArcadeControl.DPAD_DOWN);
  }

  // 3. Windows Chromium DirectInput POV HAT-switch on axis 9
  // Standard values: -1.0 (N), -0.714 (NE), -0.429 (E), -0.143 (SE),
  // 0.143 (S), 0.429 (SW), 0.714 (W), 1.0 (NW); neutral is ~3.2857 (> 1.05)
  if (axes.length >= 10) {
    const hat = axes[9];
    if (Number.isFinite(hat) && hat >= -1.05 && hat <= 1.05) {
      if (hat <= -0.6 || hat >= 0.85) dirs.add(ArcadeControl.DPAD_UP);
      if (hat >= -0.85 && hat <= -0.05) dirs.add(ArcadeControl.DPAD_RIGHT);
      if (hat >= -0.25 && hat <= 0.55) dirs.add(ArcadeControl.DPAD_DOWN);
      if (hat >= 0.3 && hat <= 1.05) dirs.add(ArcadeControl.DPAD_LEFT);
    }
  }

  return Array.from(dirs);
}

export function useLiveControllerInput(
  bindings: ControlBinding[],
  enabled = true,
  onRawGamepadButtonPress?: (buttonIndex: number) => void,
  preventDefaultKeys = false,
  preferredGamepadIndex: number | 'auto' = loadPreferredGamepadIndex(),
  enableKeyboard = true,
) {
  const [pressedControls, setPressedControls] = useState<Set<ArcadeControl>>(
    new Set(),
  );
  const [connectedGamepads, setConnectedGamepads] = useState<
    ConnectedGamepadInfo[]
  >([]);
  const [rescanTick, setRescanTick] = useState(0);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const nativePressedKeyCodesRef = useRef<Set<number>>(new Set());
  const nativeAxisRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const prevGamepadButtonsRef = useRef<Map<string, boolean>>(new Map());
  const onRawPressRef = useRef(onRawGamepadButtonPress);
  onRawPressRef.current = onRawGamepadButtonPress;
  const rescanControllers = useCallback(() => {
    setRescanTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const boundCodes = new Set(bindings.map((b) => b.keyboardCode));

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!enableKeyboard) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (preventDefaultKeys && boundCodes.has(e.code)) {
        e.preventDefault();
      }
      pressedKeysRef.current.add(e.code);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (!enableKeyboard) return;
      if (preventDefaultKeys && boundCodes.has(e.code)) {
        e.preventDefault();
      }
      pressedKeysRef.current.delete(e.code);
    };

    const handleBlur = () => {
      pressedKeysRef.current.clear();
      nativePressedKeyCodesRef.current.clear();
      nativeAxisRef.current = { x: 0, y: 0 };
    };

    let nativeControllers: NativeAndroidController[] = [];

    const mergeConnectedGamepads = () => {
      const webPads: ConnectedGamepadInfo[] = [];
      if (typeof navigator !== 'undefined' && navigator.getGamepads) {
        const pads = Array.from(navigator.getGamepads()).filter(
          (p): p is Gamepad => p !== null && p.connected,
        );
        for (const p of pads) {
          const isStandard = p.mapping === 'standard';
          const isXInput = /xinput|xbox/i.test(p.id);
          const vidPid = extractVidPidFromId(p.id);
          webPads.push({
            index: p.index,
            id: p.id,
            buttonsCount: p.buttons.length,
            axesCount: p.axes.length,
            mapping: p.mapping || 'non-standard',
            source: 'web',
            protocolLabel: isXInput
              ? 'Windows XInput'
              : isStandard
                ? 'USB Standard HID'
                : 'USB DirectInput / HAT',
            is24GhzUsb: isLikely24GhzUsbController(p.id),
            vidPid,
          });
        }
      }

      const combined: ConnectedGamepadInfo[] = [...webPads];
      for (const dev of nativeControllers) {
        const alreadyListed = combined.some((c) =>
          c.id.toLowerCase().includes(dev.name.toLowerCase()),
        );
        if (!alreadyListed) {
          combined.push({
            index: combined.length,
            id: `${dev.name} (Android HID)`,
            buttonsCount: 14,
            axesCount: 4,
            mapping: dev.isExternal ? 'android-external' : 'android-integrated',
            source: 'android_native',
            protocolLabel: 'Android HID',
          });
        }
      }
      for (const hidDev of usb24GhzControllerManager.getConnectedDevices()) {
        const dup = combined.some(
          (c) => c.vidPid && c.vidPid === hidDev.vidPid,
        );
        if (!dup) {
          combined.push({
            index: combined.length,
            id: hidDev.productName,
            buttonsCount: 16,
            axesCount: 4,
            mapping: 'webhid-24ghz',
            source: 'webhid_24ghz',
            protocolLabel: '2.4 GHz USB HID',
            is24GhzUsb: true,
            vidPid: hidDev.vidPid,
          });
        }
      }
      setConnectedGamepads(combined);
    };

    const unsubscribeHid =
      usb24GhzControllerManager.subscribe(mergeConnectedGamepads);
    void usb24GhzControllerManager.restoreAuthorizedDevices();

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('gamepadconnected', mergeConnectedGamepads);
    window.addEventListener('gamepaddisconnected', mergeConnectedGamepads);
    mergeConnectedGamepads();

    // Native Android Bluetooth/USB controller listeners via ClassicArcadeGamepadPlugin
    const nativeRemovers: Array<() => Promise<void>> = [];
    if (isNativeAndroid()) {
      void ClassicArcadeGamepad.listConnectedControllers()
        .then((res) => {
          nativeControllers = res.controllers || [];
          mergeConnectedGamepads();
        })
        .catch(() => {});

      void ClassicArcadeGamepad.addListener('controllersChanged', (data) => {
        nativeControllers = data.controllers || [];
        mergeConnectedGamepads();
      })
        .then((h) => nativeRemovers.push(h.remove))
        .catch(() => {});

      void ClassicArcadeGamepad.addListener('gamepadKeyEvent', (ev) => {
        if (ev.pressed) {
          nativePressedKeyCodesRef.current.add(ev.keyCode);
        } else {
          nativePressedKeyCodesRef.current.delete(ev.keyCode);
        }
      })
        .then((h) => nativeRemovers.push(h.remove))
        .catch(() => {});

      void ClassicArcadeGamepad.addListener('gamepadAxisEvent', (ev) => {
        nativeAxisRef.current = { x: ev.x, y: ev.y };
      })
        .then((h) => nativeRemovers.push(h.remove))
        .catch(() => {});
    }

    let rafId = 0;
    let lastSignature = '';

    const poll = () => {
      const next = new Set<ArcadeControl>();

      // 1. Keyboard bindings
      if (enableKeyboard) {
        for (const b of bindings) {
          if (pressedKeysRef.current.has(b.keyboardCode)) {
            next.add(b.control);
          }
        }
      }

      // 2. Native Android hardware KeyEvent & MotionEvent bindings
      if (nativePressedKeyCodesRef.current.size > 0) {
        for (const b of bindings) {
          if (nativePressedKeyCodesRef.current.has(b.androidKeyCode)) {
            next.add(b.control);
          }
        }
      }
      if (nativeAxisRef.current.x < -0.45) next.add(ArcadeControl.DPAD_LEFT);
      if (nativeAxisRef.current.x > 0.45) next.add(ArcadeControl.DPAD_RIGHT);
      if (nativeAxisRef.current.y < -0.45) next.add(ArcadeControl.DPAD_UP);
      if (nativeAxisRef.current.y > 0.45) next.add(ArcadeControl.DPAD_DOWN);

      // 3. HTML5 Gamepad API polling (Windows 11 XInput, USB Standard HID & DirectInput HAT)
      const activeGamepadVidPids = new Set<string>();
      if (typeof navigator !== 'undefined' && navigator.getGamepads) {
        const pads = navigator.getGamepads();
        for (const pad of pads) {
          if (!pad || !pad.connected) continue;
          const padVidPid = extractVidPidFromId(pad.id);
          if (padVidPid) activeGamepadVidPids.add(padVidPid);
          if (
            preferredGamepadIndex !== 'auto' &&
            pad.index !== preferredGamepadIndex
          ) {
            continue;
          }

          pad.buttons.forEach((btn, idx) => {
            const isDown = btn.pressed || btn.value > 0.5;
            const edgeKey = `${pad.index}:${idx}`;
            const wasDown = prevGamepadButtonsRef.current.get(edgeKey) ?? false;
            if (isDown && !wasDown && onRawPressRef.current) {
              onRawPressRef.current(idx);
            }
            prevGamepadButtonsRef.current.set(edgeKey, isDown);
          });

          for (const b of bindings) {
            const btn = pad.buttons[b.gamepadButtonIndex];
            if (btn && (btn.pressed || btn.value > 0.5)) {
              next.add(b.control);
            }
          }

          for (const dir of extractGamepadDirections(pad.axes)) {
            next.add(dir);
          }
        }
      }

      // 4. WebHID 2.4 GHz USB receivers not already exposed by navigator.getGamepads()
      const hidPressed = usb24GhzControllerManager.collectPressedControls(
        bindings,
        activeGamepadVidPids,
        onRawPressRef.current ? (idx) => onRawPressRef.current?.(idx) : undefined,
        prevGamepadButtonsRef.current,
      );
      for (const ctrl of hidPressed) {
        next.add(ctrl);
      }

      const sig = Array.from(next).sort().join(',');
      if (sig !== lastSignature) {
        lastSignature = sig;
        setPressedControls(next);
      }

      rafId = requestAnimationFrame(poll);
    };

    rafId = requestAnimationFrame(poll);

    return () => {
      cancelAnimationFrame(rafId);
      unsubscribeHid();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('gamepadconnected', mergeConnectedGamepads);
      window.removeEventListener('gamepaddisconnected', mergeConnectedGamepads);
      for (const remove of nativeRemovers) {
        void remove().catch(() => {});
      }
    };
  }, [bindings, enableKeyboard, enabled, preferredGamepadIndex, preventDefaultKeys, rescanTick]);

  return { pressedControls, connectedGamepads, rescanControllers };
}
