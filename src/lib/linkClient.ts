/**
 * DSPi Link client (protocol 1.1).
 * Spec: DSPi-Console/Documentation/dspi_link_protocol_spec.md
 */

export type LinkRole = "viewer" | "control" | "admin";

export type DeviceInfo = {
  handle: number;
  serial: string;
  name?: string;
  platform?: number;
  fw?: string;
  inputs?: number;
  outputs?: number;
  state?: "online" | "offline" | "updating";
  locked_by?: number | null;
};

type Json = Record<string, unknown>;

export type LinkEvents = {
  onClose?: (ev: CloseEvent) => void;
  onHello?: (msg: Json) => void;
  onNotify?: (handle: number, packet: Uint8Array, origin: number) => void;
  onPoll?: (handle: number, slot: number, payload: Uint8Array) => void;
  onResync?: (handle: number, reason: number) => void;
  /** Events: device.added / removed / changed, poll.error, … */
  onEvent?: (msg: Json) => void;
};

const FRAME_CMD_REQ = 0x01;
const FRAME_CMD_RES = 0x81;
const FRAME_NOTIFY = 0x02;
const FRAME_POLL = 0x03;
const FRAME_RESYNC = 0x05;

/** Section 8.1 status codes. */
const STATUS_TEXT: Record<number, string> = {
  0x01: "device busy",
  0x02: "the device rejected the command",
  0x03: "command blocked on this transport",
  0x04: "device bulk buffer busy",
  0x05: "CRC error between hub and device",
  0x06: "payload too large for the device",
  0x07: "frame error between hub and device",
  0x80: "the DSPi is offline",
  0x81: "this client has view-only access (change its role in DSPi Console)",
  0x82: "the device did not answer in time",
  0x83: "payload too large for the hub",
  0x84: "too many commands in flight",
  0x85: "another console is applying changes",
  0x86: "not supported by this hub",
  0x87: "malformed frame",
};
/** Statuses worth an automatic retry. */
const RETRY = new Set([0x01, 0x04, 0x05, 0x84]);

export class LinkCmdError extends Error {
  status: number;
  constructor(status: number) {
    super(STATUS_TEXT[status] ?? `status 0x${status.toString(16)}`);
    this.status = status;
  }
}

type CmdOpts = {
  dir: "set" | "get";
  bRequest: number;
  wValue?: number;
  wIndex?: number;
  wLength?: number;
  payload?: Uint8Array;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class LinkClient {
  private ws: WebSocket | null = null;
  private closedByUs = false;
  private nextJsonId = 1;
  private nextCmdTag = 1;
  private pendingJson = new Map<number, { resolve: (m: Json) => void; reject: (e: Error) => void }>();
  private pendingCmd = new Map<number, { resolve: (p: Uint8Array) => void; reject: (e: Error) => void }>();
  /** Commands waiting for an in-flight slot (spec 8.2: max_inflight per session). */
  private waiters: Array<() => void> = [];
  private inflight = 0;
  private events: LinkEvents;

  maxInflight = 8;
  caps: string[] = [];
  /** Our session id: NOTIFY frames carrying it are our own echoes. */
  session: number | null = null;
  role: LinkRole | null = null;

  constructor(events: LinkEvents = {}) {
    this.events = events;
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** Opens the socket and resolves with the hub's hello. */
  async connect(host: string, port = 11915): Promise<Json> {
    let wsPath = "/dspi/v1";
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const info = await fetch(`http://${host}:${port}/dspi/v1/info`, { signal: ctl.signal }).then((r) => r.json());
      clearTimeout(t);
      if (typeof info?.ws === "string") wsPath = info.ws;
    } catch {
      // The info endpoint is optional for us; fall back to the default path.
    }

    return new Promise<Json>((resolve, reject) => {
      let settled = false;
      const done = (err: Error | null, hello?: Json) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(hello!);
      };
      const timer = setTimeout(() => {
        done(new Error(`No answer from ${host}:${port}. Is DSPi Console running with Link sharing on?`));
        this.close();
      }, 8000);

      const ws = new WebSocket(`ws://${host}:${port}${wsPath}`, ["dspi-link-1"]);
      ws.binaryType = "arraybuffer";
      this.ws = ws;
      this.closedByUs = false;

      ws.onopen = () => {
        this.sendJson({ t: "hello", proto: { major: 1, minor: 1 }, client: { name: "ATOMIK", app: "ATOMIK", version: "1.0.0" } });
      };
      ws.onerror = () => done(new Error(`Cannot reach a DSPi hub at ${host}:${port}`));
      ws.onclose = (ev) => {
        done(new Error(`Hub closed the connection (${ev.code})`));
        this.failPending(new Error("connection closed"));
        if (!this.closedByUs) this.events.onClose?.(ev);
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data === "string") {
          let msg: Json;
          try {
            msg = JSON.parse(ev.data) as Json;
          } catch {
            return;
          }
          if (msg.t === "hello" && msg.id === undefined) {
            const limits = msg.limits as { max_inflight?: number } | undefined;
            if (typeof limits?.max_inflight === "number" && limits.max_inflight > 0) this.maxInflight = limits.max_inflight;
            this.caps = Array.isArray(msg.caps) ? (msg.caps as string[]) : [];
            this.events.onHello?.(msg);
            done(null, msg);
            return;
          }
          this.handleJson(msg);
        } else {
          this.handleBinary(new Uint8Array(ev.data as ArrayBuffer));
        }
      };
    });
  }

  close(): void {
    this.closedByUs = true;
    this.ws?.close(1000);
    this.ws = null;
    this.failPending(new Error("closed"));
  }

  private failPending(err: Error) {
    for (const p of this.pendingJson.values()) p.reject(err);
    for (const p of this.pendingCmd.values()) p.reject(err);
    this.pendingJson.clear();
    this.pendingCmd.clear();
    const w = this.waiters;
    this.waiters = [];
    this.inflight = 0;
    w.forEach((f) => f());
  }

  // ---- control plane -------------------------------------------------------

  private noteAuth(res: Json) {
    if (typeof res.session === "number") this.session = res.session;
    if (typeof res.role === "string") this.role = res.role as LinkRole;
    return res;
  }

  async pair(pin: string, role: LinkRole = "control", name = "ATOMIK"): Promise<Json> {
    return this.noteAuth(await this.requestJson({ t: "auth.pair", pin, name, role }));
  }

  async authToken(token: string): Promise<Json> {
    return this.noteAuth(await this.requestJson({ t: "auth.token", token }));
  }

  async listDevices(): Promise<DeviceInfo[]> {
    const res = await this.requestJson({ t: "device.list" });
    return (res.devices as DeviceInfo[]) ?? [];
  }

  /** Spec 7.6: each poll is {slot, req, val, idx, len, hz}. */
  async subscribePoll(
    handle: number,
    polls: Array<{ slot: number; bRequest: number; wValue: number; wIndex?: number; wLength: number; hz?: number }>,
  ): Promise<Json> {
    return this.requestJson({
      t: "poll.subscribe",
      handle,
      polls: polls.map((p) => ({ slot: p.slot, req: p.bRequest, val: p.wValue, idx: p.wIndex ?? 2, len: p.wLength, hz: p.hz ?? 10 })),
    });
  }

  /** Spec 7.7. Resolves false when the hub has no lock capability (commands are serialised anyway). */
  async lock(handle: number, reason: string, timeoutMs: number): Promise<boolean> {
    if (!this.caps.includes("lock")) return false;
    await this.requestJson({ t: "lock.acquire", handle, reason, timeout_ms: timeoutMs });
    return true;
  }

  async unlock(handle: number): Promise<void> {
    await this.requestJson({ t: "lock.release", handle }).catch(() => undefined);
  }

  private requestJson(msg: Json): Promise<Json> {
    const id = this.nextJsonId++;
    return new Promise((resolve, reject) => {
      if (!this.connected) return reject(new Error("not connected"));
      const timer = setTimeout(() => {
        this.pendingJson.delete(id);
        reject(new Error(`hub did not answer ${String(msg.t)}`));
      }, 8000);
      this.pendingJson.set(id, {
        resolve: (m) => (clearTimeout(timer), resolve(m)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.sendJson({ ...msg, id });
    });
  }

  private sendJson(msg: Json): void {
    if (this.connected) this.ws!.send(JSON.stringify(msg));
  }

  private handleJson(msg: Json) {
    const id = typeof msg.id === "number" ? msg.id : undefined;
    if (id !== undefined && (msg.t === "ok" || msg.t === "err")) {
      const p = this.pendingJson.get(id);
      if (!p) return;
      this.pendingJson.delete(id);
      if (msg.t === "err") {
        const code = typeof msg.code === "string" ? msg.code : "error";
        const err = new Error(typeof msg.msg === "string" && msg.msg ? `${code}: ${msg.msg}` : code);
        (err as Error & { code?: string }).code = code;
        p.reject(err);
      } else p.resolve(msg);
      return;
    }
    this.events.onEvent?.(msg);
  }

  // ---- command tunnel --------------------------------------------------------

  private async slot(): Promise<void> {
    while (this.inflight >= this.maxInflight) await new Promise<void>((r) => this.waiters.push(r));
    this.inflight++;
  }

  private release() {
    this.inflight = Math.max(0, this.inflight - 1);
    this.waiters.shift()?.();
  }

  /** Vendor command with in-flight limiting and retry on transient statuses. */
  async cmd(handle: number, opts: CmdOpts): Promise<Uint8Array> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.cmdOnce(handle, opts);
      } catch (e) {
        if (!(e instanceof LinkCmdError) || !RETRY.has(e.status) || attempt >= 3) throw e;
        await sleep(150 * (attempt + 1));
      }
    }
  }

  private async cmdOnce(handle: number, opts: CmdOpts): Promise<Uint8Array> {
    await this.slot();
    if (!this.connected) {
      this.release();
      throw new Error("not connected");
    }
    const tag = this.nextCmdTag++ & 0xffff;
    this.nextCmdTag &= 0xffff;
    const payload = opts.dir === "set" ? opts.payload ?? new Uint8Array(0) : new Uint8Array(0);
    const body = new Uint8Array(14 + payload.length);
    const dv = new DataView(body.buffer);
    body[0] = FRAME_CMD_REQ;
    dv.setUint16(2, tag, true);
    body[4] = handle & 0xff;
    body[5] = opts.dir === "get" ? 1 : 0;
    body[6] = opts.bRequest & 0xff;
    dv.setUint16(8, opts.wValue ?? 0, true);
    dv.setUint16(10, opts.wIndex ?? 2, true);
    dv.setUint16(12, opts.dir === "set" ? payload.length : opts.wLength ?? 0, true);
    body.set(payload, 14);

    return new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingCmd.delete(tag)) this.release();
        reject(new LinkCmdError(0x82));
      }, 6000);
      this.pendingCmd.set(tag, {
        resolve: (p) => (clearTimeout(timer), resolve(p)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.ws!.send(body);
    });
  }

  private handleBinary(buf: Uint8Array) {
    if (buf.length < 4) return;
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const type = buf[0];
    const tag = dv.getUint16(2, true);

    if (type === FRAME_CMD_RES && buf.length >= 8) {
      const status = buf[4];
      const length = dv.getUint16(6, true);
      const p = this.pendingCmd.get(tag);
      if (!p) return;
      this.pendingCmd.delete(tag);
      this.release();
      if (status === 0) p.resolve(buf.slice(8, 8 + length));
      else p.reject(new LinkCmdError(status));
    } else if (type === FRAME_NOTIFY && buf.length >= 8) {
      this.events.onNotify?.(buf[4], buf.slice(8), dv.getUint16(6, true));
    } else if (type === FRAME_POLL && buf.length >= 8) {
      this.events.onPoll?.(buf[4], buf[5], buf.slice(8, 8 + dv.getUint16(6, true)));
    } else if (type === FRAME_RESYNC && buf.length >= 6) {
      this.events.onResync?.(buf[4], buf[5]);
    }
  }
}
