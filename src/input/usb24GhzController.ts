import { ArcadeControl, ControlBinding } from './controllerInput';

// Minimal WebHID type declarations (keeps TypeScript clean across lib targets)
interface HidCollectionInfoLike {
  usagePage: number;
  usage: number;
}

interface HidInputReportEventLike extends Event {
  device: HidDeviceLike;
  reportId: number;
  data: DataView;
}

export interface HidDeviceLike {
  opened: boolean;
  vendorId: number;
  productId: number;
  productName: string;
  collections?: HidCollectionInfoLike[];
  open(): Promise<void>;
  close(): Promise<void>;
  forget?: () => Promise<void>;
  addEventListener(
    type: 'inputreport',
    listener: (ev: HidInputReportEventLike) => void,
  ): void;
  removeEventListener(
    type: 'inputreport',
    listener: (ev: HidInputReportEventLike) => void,
  ): void;
}

interface NavigatorHidLike {
  getDevices(): Promise<HidDeviceLike[]>;
  requestDevice(options: {
    filters: Array<{
      usagePage?: number;
      usage?: number;
      vendorId?: number;
      productId?: number;
    }>;
  }): Promise<HidDeviceLike[]>;
  addEventListener(
    type: 'connect' | 'disconnect',
    listener: (ev: Event & { device?: HidDeviceLike }) => void,
  ): void;
}

export interface Usb24GhzDeviceSummary {
  id: string;
  productName: string;
  vendorId: number;
  productId: number;
  vidPid: string;
  opened: boolean;
}

const KNOWN_24GHZ_USB_VENDORS = new Set<number>([
  0x0079, // DragonRise / Generic 2.4GHz USB retro dongles
  0x045e, // Microsoft Xbox 2.4GHz wireless receivers
  0x046d, // Logitech F710 / RumblePad 2.4GHz wireless
  0x0810, // Twin USB / 2.4GHz wireless pad
  0x11ff, // Generic 2.4GHz USB gamepads
  0x20d6, // PowerA / Retro 2.4GHz
  0x2563, // ShanWan 2.4GHz wireless USB dongles
  0x2dc8, // 8BitDo 2.4g wireless receivers
  0x0f0d, // HORI / Retro-Bit USB receivers
  0x1949, // Wireless USB gamepads
]);

const USB_24GHZ_NAME_PATTERN =
  /2\.4\s*g(?:hz)?|wireless\s*(?:receiver|dongle|gamepad|controller)|dongle|f710|8bitdo|retro-?bit|shanwan|dragonrise|twin\s*usb|usb\s*(?:gamepad|joystick)|pc\/ps3\/android|0079|2563|2dc8|046d:c21f/i;

export function formatVidPid(vendorId: number, productId: number): string {
  const v = vendorId.toString(16).padStart(4, '0').toUpperCase();
  const p = productId.toString(16).padStart(4, '0').toUpperCase();
  return `${v}:${p}`;
}

export function extractVidPidFromId(id: string): string | undefined {
  // Chrome/Edge: "... (Vendor: 2dc8 Product: 3106)"
  const chromeMatch = id.match(
    /Vendor:\s*([0-9a-f]{4})\s+Product:\s*([0-9a-f]{4})/i,
  );
  if (chromeMatch) {
    return `${chromeMatch[1].toUpperCase()}:${chromeMatch[2].toUpperCase()}`;
  }
  // Firefox: "2dc8-3106-..."
  const ffMatch = id.match(/^([0-9a-f]{4})-([0-9a-f]{4})-/i);
  if (ffMatch) {
    return `${ffMatch[1].toUpperCase()}:${ffMatch[2].toUpperCase()}`;
  }
  return undefined;
}

export function isLikely24GhzUsbController(
  id: string,
  vendorId?: number,
): boolean {
  if (typeof vendorId === 'number' && KNOWN_24GHZ_USB_VENDORS.has(vendorId)) {
    return true;
  }
  const vidPid = extractVidPidFromId(id);
  if (vidPid) {
    const parsedVendor = Number.parseInt(vidPid.split(':')[0], 16);
    if (KNOWN_24GHZ_USB_VENDORS.has(parsedVendor)) return true;
  }
  return USB_24GHZ_NAME_PATTERN.test(id);
}

export function isWebHidSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'hid' in navigator &&
    Boolean((navigator as unknown as { hid?: NavigatorHidLike }).hid)
  );
}

function getNavigatorHid(): NavigatorHidLike | null {
  if (!isWebHidSupported()) return null;
  return (navigator as unknown as { hid: NavigatorHidLike }).hid;
}

interface ParsedHidState {
  buttons: Set<number>;
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

/**
 * Decodes standard 7-to-64 byte USB HID gamepad reports used by common 2.4 GHz USB
 * wireless receivers (DragonRise, ShanWan, 8BitDo 2.4g D-Input, Retro-Bit 2.4GHz, F710).
 */
function parseGenericHidGamepadReport(data: DataView): ParsedHidState {
  const buttons = new Set<number>();
  let up = false;
  let down = false;
  let left = false;
  let right = false;

  const len = data.byteLength;
  if (len < 3) {
    return { buttons, up, down, left, right };
  }

  // Standard 8-byte retro USB / 2.4GHz D-Input report layout:
  // Common variants:
  // A) DragonRise / Generic 2.4G: [0]=X (0..255), [1]=Y (0..255), [5]=hat(low4)+btns(high4), [6]=btns
  // B) Compact 2.4G / ShanWan:    [0]=btnsLow, [1]=btnsHigh, [2]=hat(0..7, 8=center), [3]=X, [4]=Y
  const b0 = data.getUint8(0);
  const b1 = data.getUint8(1);
  const b2 = data.getUint8(2);

  if (len >= 7 && (b0 === 0x7f || b0 === 0x80 || b1 === 0x7f || b1 === 0x80 || (b0 === 0x00 || b0 === 0xff))) {
    // Variant A: Axis bytes first (0x00 left/up, 0x7f/0x80 center, 0xff right/down)
    if (b0 < 0x38) left = true;
    else if (b0 > 0xc8) right = true;
    if (b1 < 0x38) up = true;
    else if (b1 > 0xc8) down = true;

    const hatAndBtn = data.getUint8(5);
    const hat = hatAndBtn & 0x0f;
    applyHatNibble(hat, (dir) => {
      if (dir === 'up') up = true;
      if (dir === 'down') down = true;
      if (dir === 'left') left = true;
      if (dir === 'right') right = true;
    });

    // High 4 bits of byte 5 = buttons 0..3 (Y, B, A, X on many D-Input pads)
    for (let bit = 0; bit < 4; bit++) {
      if ((hatAndBtn & (1 << (bit + 4))) !== 0) {
        buttons.add(bit);
      }
    }

    // Byte 6 = buttons 4..11 (L1, R1, L2, R2, Select, Start, L3, R3)
    const btnByte6 = data.getUint8(6);
    for (let bit = 0; bit < 8; bit++) {
      if ((btnByte6 & (1 << bit)) !== 0) {
        buttons.add(4 + bit);
      }
    }
  } else {
    // Variant B: Button bytes first + hat byte + X/Y stick bytes
    for (let bit = 0; bit < 8; bit++) {
      if ((b0 & (1 << bit)) !== 0) buttons.add(bit);
      if ((b1 & (1 << bit)) !== 0) buttons.add(8 + bit);
    }

    applyHatNibble(b2 & 0x0f, (dir) => {
      if (dir === 'up') up = true;
      if (dir === 'down') down = true;
      if (dir === 'left') left = true;
      if (dir === 'right') right = true;
    });

    if (len >= 5) {
      const lx = data.getUint8(3);
      const ly = data.getUint8(4);
      if (lx < 0x38) left = true;
      else if (lx > 0xc8) right = true;
      if (ly < 0x38) up = true;
      else if (ly > 0xc8) down = true;
    }
  }

  return { buttons, up, down, left, right };
}

function applyHatNibble(
  hat: number,
  setDir: (dir: 'up' | 'down' | 'left' | 'right') => void,
): void {
  // Standard USB HID Hat Switch encoding: 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW, >=8 centered
  switch (hat) {
    case 0:
      setDir('up');
      break;
    case 1:
      setDir('up');
      setDir('right');
      break;
    case 2:
      setDir('right');
      break;
    case 3:
      setDir('down');
      setDir('right');
      break;
    case 4:
      setDir('down');
      break;
    case 5:
      setDir('down');
      setDir('left');
      break;
    case 6:
      setDir('left');
      break;
    case 7:
      setDir('up');
      setDir('left');
      break;
    default:
      break;
  }
}

interface AttachedHidEntry {
  id: string;
  device: HidDeviceLike;
  vidPid: string;
  state: ParsedHidState;
  listener: (ev: HidInputReportEventLike) => void;
}

class Usb24GhzControllerManager {
  private entries = new Map<string, AttachedHidEntry>();
  private subscribers = new Set<() => void>();
  private initialized = false;

  private makeId(device: HidDeviceLike): string {
    return `webhid_${formatVidPid(device.vendorId, device.productId)}_${device.productName || 'usb'}`;
  }

  private notify(): void {
    for (const cb of this.subscribers) {
      cb();
    }
  }

  public subscribe(listener: () => void): () => void {
    this.subscribers.add(listener);
    if (!this.initialized) {
      this.initHotplug();
    }
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private initHotplug(): void {
    this.initialized = true;
    const hid = getNavigatorHid();
    if (!hid) return;

    hid.addEventListener('connect', (ev) => {
      if (ev.device) {
        void this.attachDevice(ev.device);
      }
    });

    hid.addEventListener('disconnect', (ev) => {
      if (!ev.device) return;
      for (const [key, entry] of this.entries.entries()) {
        if (entry.device === ev.device) {
          entry.device.removeEventListener('inputreport', entry.listener);
          this.entries.delete(key);
        }
      }
      this.notify();
    });

    void this.restoreAuthorizedDevices();
  }

  public async restoreAuthorizedDevices(): Promise<Usb24GhzDeviceSummary[]> {
    const hid = getNavigatorHid();
    if (!hid) return [];
    try {
      const devices = await hid.getDevices();
      for (const dev of devices) {
        await this.attachDevice(dev);
      }
    } catch {
      // Ignore permission or iframe policy restrictions
    }
    return this.getConnectedDevices();
  }

  private async attachDevice(device: HidDeviceLike): Promise<void> {
    const id = this.makeId(device);
    if (this.entries.has(id)) {
      if (!device.opened) {
        try {
          await device.open();
        } catch {
          // Device may already be claimed by OS
        }
      }
      this.notify();
      return;
    }

    const entry: AttachedHidEntry = {
      id,
      device,
      vidPid: formatVidPid(device.vendorId, device.productId),
      state: {
        buttons: new Set<number>(),
        up: false,
        down: false,
        left: false,
        right: false,
      },
      listener: (ev: HidInputReportEventLike) => {
        entry.state = parseGenericHidGamepadReport(ev.data);
      },
    };

    try {
      if (!device.opened) {
        await device.open();
      }
      device.addEventListener('inputreport', entry.listener);
    } catch {
      // Some OS drivers lock direct HID open while still allowing Gamepad API
    }

    this.entries.set(id, entry);
    this.notify();
  }

  /**
   * Opens the browser's USB HID device picker filtered for 2.4 GHz USB gamepads/joysticks.
   */
  public async request24GhzUsbReceiver(): Promise<{
    connected: Usb24GhzDeviceSummary[];
    error?: string;
  }> {
    const hid = getNavigatorHid();
    if (!hid) {
      return {
        connected: this.getConnectedDevices(),
        error:
          'Direct USB HID picker requires Chrome, Edge, or Opera on desktop. Plug in your 2.4 GHz USB receiver and press any button on the controller to wake standard Gamepad detection.',
      };
    }

    try {
      const selected = await hid.requestDevice({
        filters: [
          { usagePage: 0x01, usage: 0x05 }, // Generic Desktop: Gamepad
          { usagePage: 0x01, usage: 0x04 }, // Generic Desktop: Joystick
          { usagePage: 0x01, usage: 0x08 }, // Generic Desktop: Multi-axis Controller
        ],
      });

      if (!selected || selected.length === 0) {
        return { connected: this.getConnectedDevices() };
      }

      for (const dev of selected) {
        await this.attachDevice(dev);
      }

      return { connected: this.getConnectedDevices() };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to open 2.4 GHz USB receiver.';
      return {
        connected: this.getConnectedDevices(),
        error: /disallowed|policy|permission/i.test(msg)
          ? 'Browser iframe policy blocked direct WebHID pairing. Plug in your 2.4 GHz USB dongle and press any controller button — standard Gamepad API still connects automatically.'
          : msg,
      };
    }
  }

  public async disconnectDevice(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.device.removeEventListener('inputreport', entry.listener);
    try {
      if (entry.device.opened) {
        await entry.device.close();
      }
      if (entry.device.forget) {
        await entry.device.forget();
      }
    } catch {
      // Ignore close errors
    }
    this.entries.delete(id);
    this.notify();
  }

  public getConnectedDevices(): Usb24GhzDeviceSummary[] {
    return Array.from(this.entries.values()).map((e) => ({
      id: e.id,
      productName: e.device.productName || '2.4 GHz USB Wireless Controller',
      vendorId: e.device.vendorId,
      productId: e.device.productId,
      vidPid: e.vidPid,
      opened: e.device.opened,
    }));
  }

  /**
   * Collects pressed controls from WebHID-paired 2.4 GHz USB receivers whose VID:PID
   * isn't already actively handled by navigator.getGamepads().
   */
  public collectPressedControls(
    bindings: ControlBinding[],
    activeGamepadVidPids: Set<string>,
    onRawButton?: (buttonIndex: number, deviceKey: string) => void,
    prevButtons?: Map<string, boolean>,
  ): Set<ArcadeControl> {
    const out = new Set<ArcadeControl>();

    for (const entry of this.entries.values()) {
      if (!entry.device.opened) continue;
      // Avoid double-triggering if the OS Gamepad API already exposed this same dongle
      if (activeGamepadVidPids.has(entry.vidPid)) continue;

      const st = entry.state;
      if (st.up) out.add(ArcadeControl.DPAD_UP);
      if (st.down) out.add(ArcadeControl.DPAD_DOWN);
      if (st.left) out.add(ArcadeControl.DPAD_LEFT);
      if (st.right) out.add(ArcadeControl.DPAD_RIGHT);

      if (onRawButton && prevButtons) {
        for (let idx = 0; idx < 16; idx++) {
          const isDown = st.buttons.has(idx);
          const key = `${entry.id}:${idx}`;
          const wasDown = prevButtons.get(key) ?? false;
          if (isDown && !wasDown) {
            onRawButton(idx, entry.id);
          }
          prevButtons.set(key, isDown);
        }
      }

      for (const b of bindings) {
        if (st.buttons.has(b.gamepadButtonIndex)) {
          out.add(b.control);
        }
      }
    }

    return out;
  }
}

export const usb24GhzControllerManager = new Usb24GhzControllerManager();
