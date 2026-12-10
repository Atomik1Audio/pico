/**
 * Direct USB transport (WebUSB) for the DSPi vendor interface.
 *
 * Used where no DSPi Console hub exists (the Windows app): it speaks to the
 * board's WinUSB vendor interface (interface 2) and exposes the same surface
 * the store uses on LinkClient, raising the same hub-style events
 * (device.added / device.removed) when the board is plugged or unplugged.
 */
import { LinkCmdError, type DeviceInfo, type LinkEvents, type LinkRole } from "./linkClient";
import { REQ } from "./opcodes";

// Minimal WebUSB typings (no @types/w3c-web-usb dependency).
type UsbSetup = { requestType: "vendor"; recipient: "device" | "interface"; request: number; value: number; index: number };
type UsbInResult = { status: "ok" | "stall" | "babble"; data?: DataView };
type UsbOutResult = { status: "ok" | "stall" };
type UsbDev = {
  vendorId: number;
  productId: number;
  serialNumber?: string;
  productName?: string;
  opened: boolean;
  configuration: { configurationValue: number } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(v: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  controlTransferIn(setup: UsbSetup, length: number): Promise<UsbInResult>;
  controlTransferOut(setup: UsbSetup, data?: BufferSource): Promise<UsbOutResult>;
};
type UsbConnEvent = Event & { device: UsbDev };
type Usb = EventTarget & {
  getDevices(): Promise<UsbDev[]>;
  requestDevice(o: { filters: Array<{ vendorId: number; productId?: number }> }): Promise<UsbDev>;
};

export const DSPI_USB = { vendorId: 0x2e8b, productId: 0xfeaa, iface: 2 } as const;

export function webUsb(): Usb | null {
  return (navigator as Navigator & { usb?: Usb }).usb ?? null;
}

const isDspi = (d: UsbDev) => d.vendorId === DSPI_USB.vendorId && d.productId === DSPI_USB.productId;

/** Asks the browser for a DSPi (needs a click outside the desktop app). */
export async function requestDspi(): Promise<boolean> {
  const usb = webUsb();
  if (!usb) return false;
  try {
    await usb.requestDevice({ filters: [{ vendorId: DSPI_USB.vendorId, productId: DSPI_USB.productId }] });
    return true;
  } catch {
    return false;
  }
}

/** True when a DSPi is plugged in and this page is allowed to open it. */
export async function hasGrantedDspi(): Promise<boolean> {
  const usb = webUsb();
  if (!usb) return false;
  return (await usb.getDevices()).some(isDspi);
}

type Opened = { dev: UsbDev; info: DeviceInfo };

export class UsbLink {
  readonly kind = "usb" as const;
  maxInflight = 1;
  caps: string[] = [];
  session: number | null = null;
  role: LinkRole | null = "control";

  private events: LinkEvents;
  private usb: Usb | null = webUsb();
  private closed = false;
  private nextHandle = 1;
  private cur: Opened | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private recipient: "interface" | "device" = "interface";
  private polls = new Map<number, ReturnType<typeof setInterval>>();
  private onConnect = (e: Event) => void this.plugged((e as UsbConnEvent).device);
  private onDisconnect = (e: Event) => this.unplugged((e as UsbConnEvent).device);

  constructor(events: LinkEvents = {}) {
    this.events = events;
  }

  /** "Connected" means the USB watcher is running; the board itself may come and go. */
  get connected(): boolean {
    return !this.closed && this.usb != null;
  }

  async connect(): Promise<Record<string, unknown>> {
    if (!this.usb) throw new Error("USB is not available in this window");
    this.closed = false;
    this.usb.addEventListener("connect", this.onConnect);
    this.usb.addEventListener("disconnect", this.onDisconnect);
    const hello = { t: "hello", auth: "none", hub: { id: "usb" }, caps: [] };
    this.events.onHello?.(hello);
    return hello;
  }

  close(): void {
    this.closed = true;
    this.usb?.removeEventListener("connect", this.onConnect);
    this.usb?.removeEventListener("disconnect", this.onDisconnect);
    this.stopPolls();
    const dev = this.cur?.dev;
    this.cur = null;
    if (dev?.opened) void dev.close().catch(() => undefined);
  }

  async pair(): Promise<Record<string, unknown>> {
    return { t: "ok", role: "control" };
  }

  async authToken(): Promise<Record<string, unknown>> {
    return { t: "ok", role: "control" };
  }

  async listDevices(): Promise<DeviceInfo[]> {
    if (this.cur) return [this.cur.info];
    const devs = (await this.usb!.getDevices()).filter(isDspi);
    for (const d of devs) {
      const opened = await this.open(d).catch(() => null);
      if (opened) return [opened.info];
    }
    return [];
  }

  async lock(): Promise<boolean> {
    return false;
  }

  async unlock(): Promise<void> {}

  async subscribePoll(
    handle: number,
    polls: Array<{ slot: number; bRequest: number; wValue: number; wIndex?: number; wLength: number; hz?: number }>,
  ): Promise<Record<string, unknown>> {
    this.stopPolls();
    for (const p of polls) {
      let busy = false;
      const t = setInterval(async () => {
        if (busy || !this.cur || this.cur.info.handle !== handle) return;
        busy = true;
        try {
          const data = await this.cmd(handle, { dir: "get", bRequest: p.bRequest, wValue: p.wValue, wIndex: p.wIndex, wLength: p.wLength });
          this.events.onPoll?.(handle, p.slot, data);
        } catch {
          // A missed meter frame is harmless; unplugging is reported by the disconnect event.
        } finally {
          busy = false;
        }
      }, Math.max(20, 1000 / (p.hz ?? 10)));
      this.polls.set(p.slot, t);
    }
    return { t: "ok" };
  }

  /** One vendor control transfer; all transfers are serialised on endpoint 0. */
  cmd(
    handle: number,
    opts: { dir: "set" | "get"; bRequest: number; wValue?: number; wIndex?: number; wLength?: number; payload?: Uint8Array },
  ): Promise<Uint8Array> {
    const run = async () => {
      const cur = this.cur;
      if (!cur || cur.info.handle !== handle) throw new LinkCmdError(0x80);
      return this.transfer(cur.dev, opts);
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  // ---- internals -------------------------------------------------------------

  private async transfer(
    dev: UsbDev,
    opts: { dir: "set" | "get"; bRequest: number; wValue?: number; wIndex?: number; wLength?: number; payload?: Uint8Array },
  ): Promise<Uint8Array> {
    const setup: UsbSetup = {
      requestType: "vendor",
      recipient: this.recipient,
      request: opts.bRequest,
      value: opts.wValue ?? 0,
      index: opts.wIndex ?? DSPI_USB.iface,
    };
    try {
      if (opts.dir === "get") {
        const r = await dev.controlTransferIn(setup, opts.wLength ?? 0);
        if (r.status !== "ok" || !r.data) throw new LinkCmdError(0x02);
        return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength).slice();
      }
      const r = await dev.controlTransferOut(setup, (opts.payload ?? new Uint8Array(0)) as BufferSource);
      if (r.status !== "ok") throw new LinkCmdError(0x02);
      return new Uint8Array(0);
    } catch (e) {
      if (e instanceof LinkCmdError) throw e;
      // NotFoundError / NetworkError: the board went away mid-transfer.
      throw new LinkCmdError(0x80);
    }
  }

  private async open(dev: UsbDev): Promise<Opened> {
    if (!dev.opened) await dev.open();
    if (dev.configuration == null) await dev.selectConfiguration(1);
    await dev.claimInterface(DSPI_USB.iface);

    // Find out how the firmware wants vendor requests addressed (interface first, as the hub does).
    let platform: number | undefined;
    for (const recipient of ["interface", "device"] as const) {
      this.recipient = recipient;
      try {
        const r = await this.transfer(dev, { dir: "get", bRequest: REQ.GET_PLATFORM, wLength: 1 });
        platform = r[0];
        break;
      } catch {
        // try the other addressing
      }
    }
    if (platform === undefined) {
      await dev.close().catch(() => undefined);
      throw new Error("The DSPi did not answer over USB");
    }

    const info: DeviceInfo = {
      handle: (this.nextHandle = (this.nextHandle % 255) + 1),
      serial: dev.serialNumber || `usb-${dev.productId.toString(16)}`,
      name: dev.productName || "DSPi",
      platform,
      state: "online",
    };
    this.cur = { dev, info };
    return this.cur;
  }

  private async plugged(dev: UsbDev) {
    if (this.closed || !isDspi(dev) || this.cur) return;
    // Give the board a moment to finish enumerating before the first request.
    await new Promise((r) => setTimeout(r, 300));
    if (this.closed || this.cur) return;
    try {
      const { info } = await this.open(dev);
      this.events.onEvent?.({ t: "device.added", device: info });
    } catch {
      // Not answering yet; the next plug event will try again.
    }
  }

  private unplugged(dev: UsbDev) {
    if (!this.cur || (this.cur.dev !== dev && (!dev.serialNumber || dev.serialNumber !== this.cur.dev.serialNumber))) return;
    const { handle } = this.cur.info;
    this.cur = null;
    this.stopPolls();
    this.events.onEvent?.({ t: "device.removed", handle });
  }

  private stopPolls() {
    for (const t of this.polls.values()) clearInterval(t);
    this.polls.clear();
  }
}
