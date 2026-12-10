import { create } from "zustand";
import { LinkClient, type DeviceInfo } from "../lib/linkClient";
import { UsbLink, webUsb } from "../lib/usbLink";
import { encodeEqPacket, encodeMatrixRoute, f32le, readF32, readU16 } from "../lib/binary";
import { LIMITER_IDX, PIN_STATUS, REQ } from "../lib/opcodes";
import { defaultBands, type EqBand } from "../lib/peqMath";
import { FADER_MIN_DB } from "../lib/scales";
import { SOUND_MODES, SOUND_MODE_KEY, savedSoundMode, setWindowsOutput, type SoundMode } from "../lib/soundModes";

export type StripKind = "input" | "output";

export type Limiter = {
  enabled: boolean;
  thresholdDb: number;
  releaseMs: number;
  linkGroup: number;
  /** Shown for the Figma layout; the firmware limiter has no ratio/attack/makeup/knee. */
  ratio: number;
  attackMs: number;
  makeupDb: number;
  knee: "soft" | "hard";
};

export type ChannelStrip = {
  id: string;
  kind: StripKind;
  /** Device input index (inputs) or device output index (outputs). */
  index: number;
  label: string;
  number: number;
  gainDb: number;
  mute: boolean;
  delayMs: number;
  delayOn: boolean;
  polarityInvert: boolean;
  /** All 10 firmware PEQ bands; the UI shows the first 6. */
  bands: EqBand[];
  eqOn: boolean;
  limiter: Limiter;
  /** Peak level, dBFS. */
  meterDb: number;
  /** Limiter gain reduction, dB (<= 0). */
  grDb: number;
};

/** mock = demo data; nodevice = hub reached but no DSPi on it; offline = our DSPi was unplugged. */
export type ConnState = "mock" | "connecting" | "online" | "nodevice" | "offline" | "error";
export type Crosspoint = { enabled: boolean; gainDb: number; phase: boolean };
/** usb = straight to the board (WebUSB); hub = through DSPi Console's Link server. */
export type Transport = "usb" | "hub";
type Link = LinkClient | UsbLink;

/** The board's physical audio IO (DSPi Console: Hardware → Outputs, I2S, Master Clock).
 *  Optional fields are undefined when the firmware does not have that feature. */
export type IoConfig = {
  /** Per output pair (slot n drives outputs 2n, 2n+1): 0 = S/PDIF, 1 = I2S. */
  slotTypes: number[];
  /** Data GPIO per output pin index: the slots, then the PDM sub. */
  outPins: number[];
  /** Master / unified I2S bit clock; LRCLK is always BCK + 1. */
  bckPin: number;
  mckEnabled: boolean;
  mckPin: number;
  mckMult: 128 | 256;
  /** 0 master, 1 slave (external clock). */
  clockMode?: number;
  slave?: { state: number; lockCount: number; lossCount: number; detectedHz: number; measuredHz: number };
  /** 0 unified, 1 split (own BCK pair for slave mode). */
  clockPinMode?: number;
  slaveBckPin?: number;
  /** I2S input: channel count, stereo pairs this board has, data GPIO per pair. */
  i2sIn?: { channels: number; maxPairs: number; rxPins: number[] };
  /** Live pipeline rate and the stored I2S master rate, Hz. */
  rate?: { currentHz: number; selectedHz: number };
  /** 0 USB, 1 S/PDIF, 2 I2S, 3 ADAT, 4-6 S/PDIF 2-4. */
  inputSource?: number;
  /** Per device output: a disabled output sends silence even though its meter moves. */
  outEnabled?: boolean[];
};

/** Primitive writes the IO page composes; both throw with the board's reason. */
export type IoOps = {
  /** IN-style setter returning a PIN_CONFIG_* status byte. */
  setIn: (bRequest: number, wValue: number) => Promise<void>;
  /** OUT setter with a payload. */
  setOut: (bRequest: number, payload: Uint8Array, wValue?: number) => Promise<void>;
};

const IN_DESKTOP_APP = /Electron/i.test(navigator.userAgent);
const TRANSPORT_KEY = "atomik.transport";
function initialTransport(): Transport {
  const saved = localStorage.getItem(TRANSPORT_KEY);
  if (saved === "usb" && webUsb()) return "usb";
  if (saved === "hub") return "hub";
  // The desktop app has no DSPi Console next to it on Windows: talk USB by default.
  return IN_DESKTOP_APP && webUsb() ? "usb" : "hub";
}

type DeviceState = {
  mode: ConnState;
  transport: Transport;
  hubHost: string;
  hubPort: number;
  pin: string;
  error?: string;
  notice?: string;
  devices: DeviceInfo[];
  handle: number | null;
  serial: string | null;
  /** Device channel counts (compile-time, from the platform). */
  numIn: number;
  numOut: number;
  maxDelayMs: number;
  strips: ChannelStrip[];
  matrix: Record<string, Crosspoint>;
  linkInputs: boolean;
  linkOutputs: boolean;
  selectedStripId: string;
  settingsOpen: boolean;
  client: Link | null;
  /** null = not read yet, or firmware without output-type control. */
  io: IoConfig | null;
  ioBusy: boolean;

  /** Applies IO writes one batch at a time, then reads the board back. */
  /** `apply` is the change as it should look once the board has taken it: shown at once,
   *  then the board is re-read until it reports the same (some settings apply deferred). */
  runIo: (label: string, work: (ops: IoOps) => Promise<void>, apply?: (io: IoConfig) => IoConfig) => Promise<void>;
  refreshIo: () => Promise<void>;
  saveIoConfig: () => Promise<void>;
  /** Settings → Sound source: the last setup chosen (re-applied on every connect). */
  soundMode: SoundMode | null;
  /** Sets the DSPi (and the Windows output, unless `boardOnly`) up for one source. */
  applySoundMode: (mode: SoundMode, opts?: { boardOnly?: boolean }) => Promise<void>;
  setTransport: (t: Transport) => void;
  setSettingsOpen: (open: boolean) => void;
  selectStrip: (id: string) => void;
  setHub: (host: string, port?: number) => void;
  setPin: (pin: string) => void;
  useMock: () => void;
  connectLive: (opts?: { auto?: boolean }) => Promise<void>;
  toggleLink: (kind: StripKind) => void;

  setGain: (id: string, db: number) => void;
  setMute: (id: string, mute: boolean) => void;
  setDelay: (id: string, ms: number) => void;
  toggleDelay: (id: string) => void;
  togglePolarity: (id: string) => void;
  toggleRoute: (id: string, pad: number) => void;
  setBand: (id: string, band: number, patch: Partial<EqBand>) => void;
  setEqOn: (id: string, on: boolean) => void;
  resetEq: (id: string) => void;
  setLimiter: (id: string, patch: Partial<Limiter>) => void;
  resetLimiter: (id: string) => void;
  savePreset: () => Promise<void>;
};

/** Route buttons per strip (Figma: "1 2 3"). */
export const ROUTE_PADS = 3;
export const xpKey = (input: number, output: number) => `${input}:${output}`;

/** Which matrix crosspoint pad `pad` of a strip stands for. On an input strip the pads
 *  are the displayed outputs (1 Out L, 2 Out R, 3 Sub); on an output strip, inputs 1–3. */
export function padCrosspoint(strip: ChannelStrip, pad: number, numOut: number): [number, number] {
  return strip.kind === "output" ? [pad, strip.index] : [strip.index, [0, 1, numOut - 1][pad] ?? pad];
}

const DEFAULT_LIMITER: Limiter = {
  enabled: false,
  thresholdDb: -1,
  releaseMs: 100,
  linkGroup: 0,
  ratio: 3.1,
  attackMs: 5,
  makeupDb: 0,
  knee: "soft",
};

/** Fader bottom (-50) is silence; the firmware takes any finite dB, so send -120. */
const SILENT_DB = -120;
const MUTED_PREAMP_DB = -120;

function platformCounts(dev: Partial<DeviceInfo> | null) {
  // GET_PLATFORM byte 0: 0 = RP2040, 1 = RP2350 (commands.md section 3).
  const rp2350 = dev?.platform === 1;
  const numIn = dev?.inputs ?? (rp2350 ? 8 : 2);
  const numOut = dev?.outputs ?? (rp2350 ? 9 : 5);
  // Delay line: 2047 / 1023 samples at 48 kHz (commands.md section 6).
  return { numIn, numOut, maxDelayMs: rp2350 ? 42 : 21 };
}

function makeStrips(numOut: number): ChannelStrip[] {
  const base = (kind: StripKind, index: number, number: number, label: string): ChannelStrip => ({
    id: `${kind}-${index}`,
    kind,
    index,
    label,
    number,
    gainDb: 0,
    mute: false,
    delayMs: 0,
    delayOn: false,
    polarityInvert: false,
    bands: defaultBands(),
    eqOn: true,
    limiter: { ...DEFAULT_LIMITER },
    meterDb: -90,
    grDb: 0,
  });
  return [
    base("input", 0, 1, "Input L"),
    base("input", 1, 2, "Input R"),
    base("output", 0, 1, "Out L"),
    base("output", 1, 2, "Out R"),
    // The sub is the PDM output, always the last device output.
    base("output", numOut - 1, 3, "Sub"),
  ];
}

/** Mock data reproduces the Figma frame: Input L and Out L show the "off" styling. */
function makeMock(): Pick<DeviceState, "strips" | "matrix" | "numIn" | "numOut" | "maxDelayMs"> {
  const { numIn, numOut, maxDelayMs } = platformCounts({ platform: 1 });
  const strips = makeStrips(numOut).map((s) => {
    const off = s.id === "input-0" || s.id === "output-0";
    return {
      ...s,
      gainDb: -1,
      delayMs: 64,
      delayOn: !off,
      polarityInvert: !off,
      // Out L is the selected strip and its panels show EQ and compressor ON in Figma.
      eqOn: !off || s.id === "output-0",
      limiter: { ...DEFAULT_LIMITER, enabled: !off || s.id === "output-0", thresholdDb: 0, releaseMs: 200 },
      meterDb: -12, // a typical programme level, so the demo level markers sit mid-scale
      grDb: -3.7,
    };
  });
  const pol = (kind: StripKind, i: number) => strips.find((x) => x.kind === kind && x.index === i)?.polarityInvert ?? false;
  const matrix: Record<string, Crosspoint> = {};
  // Figma: Input L → 1 (Out L) and 3 (Sub); Input R → 2 (Out R) and 3 (Sub).
  for (const [i, o] of [[0, 0], [0, numOut - 1], [1, 1], [1, numOut - 1]])
    matrix[xpKey(i, o)] = { enabled: true, gainDb: 0, phase: pol("input", i) !== pol("output", o) };
  return { strips, matrix, numIn, numOut, maxDelayMs };
}

// ---------------------------------------------------------------------------
// Small per-device memory for things the firmware cannot hold
// (EQ on/off, input mute, delay on/off): keyed by device serial.

const memKey = (kind: string, ch: string) => `atomik.${kind}.${useDeviceStore.getState().serial ?? "demo"}.${ch}`;
const memGet = <T,>(kind: string, ch: string): T | null => {
  try {
    const v = localStorage.getItem(memKey(kind, ch));
    return v == null ? null : (JSON.parse(v) as T);
  } catch {
    return null;
  }
};
const memSet = (kind: string, ch: string, v: unknown) =>
  v == null ? localStorage.removeItem(memKey(kind, ch)) : localStorage.setItem(memKey(kind, ch), JSON.stringify(v));

// ---------------------------------------------------------------------------
// Sending: latest-wins per key so fader drags never flood the hub.

type Sender = () => Promise<unknown>;
const inflight = new Map<string, Promise<void>>();
const queued = new Map<string, Sender>();
let lastLocalWrite = 0;
let warnedOffline = 0;

function sendLatest(key: string, fn: Sender) {
  if (inflight.has(key)) {
    queued.set(key, fn);
    return;
  }
  const run = async (f: Sender) => {
    try {
      await f();
    } catch (e) {
      useDeviceStore.setState({ notice: `Not applied: ${e instanceof Error ? e.message : String(e)}` });
    }
    const next = queued.get(key);
    queued.delete(key);
    if (next) await run(next);
  };
  const p = run(fn).finally(() => inflight.delete(key));
  inflight.set(key, p);
}

function live() {
  const s = useDeviceStore.getState();
  return s.mode === "online" && s.client?.connected && s.handle != null ? { client: s.client, handle: s.handle } : null;
}

function cmdSet(key: string, bRequest: number, wValue: number, payload: Uint8Array) {
  const l = live();
  if (!l) {
    const { mode } = useDeviceStore.getState();
    if (mode !== "mock" && Date.now() - warnedOffline > 4000) {
      warnedOffline = Date.now();
      useDeviceStore.setState({ notice: "No DSPi connected — the change was not sent" });
    }
    return;
  }
  lastLocalWrite = Date.now();
  sendLatest(key, () => {
    lastLocalWrite = Date.now();
    return l.client.cmd(l.handle, { dir: "set", bRequest, wValue, wIndex: 2, payload });
  });
}

function pushGain(st: ChannelStrip) {
  const db = st.gainDb <= FADER_MIN_DB ? SILENT_DB : st.gainDb;
  if (st.kind === "output") {
    cmdSet(`gain:o${st.index}`, REQ.SET_OUTPUT_GAIN, st.index, f32le(db));
  } else {
    // The firmware has no input mute: a muted input sets its preamp to -120 dB.
    cmdSet(`pre:i${st.index}`, REQ.SET_PREAMP_CH, st.index, f32le(st.mute ? MUTED_PREAMP_DB : db));
  }
}

function pushMute(st: ChannelStrip) {
  if (st.kind === "output") cmdSet(`mute:o${st.index}`, REQ.SET_OUTPUT_MUTE, st.index, new Uint8Array([st.mute ? 1 : 0]));
  else pushGain(st);
}

function pushDelay(st: ChannelStrip) {
  if (st.kind !== "output") return; // the firmware delays outputs only
  const ms = st.delayOn ? Math.max(st.delayMs, 0) : 0;
  cmdSet(`delay:o${st.index}`, REQ.SET_OUTPUT_DELAY, st.index, f32le(ms));
}

function eqChannel(st: ChannelStrip, numIn: number) {
  // Channel layout: inputs 0..numIn-1, then outputs (commands.md 2.1).
  return st.kind === "input" ? st.index : numIn + st.index;
}

function pushBand(st: ChannelStrip, band: number) {
  const { numIn } = useDeviceStore.getState();
  const b = st.bands[band];
  cmdSet(
    `eq:${st.id}:${band}`,
    REQ.SET_EQ_PARAM,
    0,
    encodeEqPacket({
      channel: eqChannel(st, numIn),
      band,
      type: b.type,
      bypass: !st.eqOn || b.bypass ? 1 : 0,
      freq: b.freq,
      Q: b.Q,
      gainDb: b.gainDb,
    }),
  );
}

function pushCrosspoint(input: number, output: number) {
  const xp = useDeviceStore.getState().matrix[xpKey(input, output)];
  if (!xp) return;
  cmdSet(
    `xp:${input}:${output}`,
    REQ.SET_MATRIX_ROUTE,
    0,
    encodeMatrixRoute({ input, output, enabled: xp.enabled ? 1 : 0, phaseInvert: xp.phase ? 1 : 0, gainDb: xp.gainDb }),
  );
}

function pushLimiter(st: ChannelStrip, patch: Partial<Limiter>) {
  if (st.kind !== "output") return; // the firmware limiter is per output
  const writes: Array<[number, number]> = [];
  if (patch.enabled !== undefined) writes.push([LIMITER_IDX.enabled, patch.enabled ? 1 : 0]);
  if (patch.thresholdDb !== undefined) writes.push([LIMITER_IDX.threshold_db, Math.min(0, Math.max(-30, patch.thresholdDb))]);
  if (patch.releaseMs !== undefined) writes.push([LIMITER_IDX.release_ms, Math.min(1000, Math.max(10, patch.releaseMs))]);
  if (patch.linkGroup !== undefined) writes.push([LIMITER_IDX.link_group, patch.linkGroup]);
  for (const [idx, val] of writes) cmdSet(`lim:${st.index}:${idx}`, REQ.LIMITER, (st.index << 8) | idx, f32le(val));
}

/** Strips a change applies to: itself, plus its stereo partner when LINK is on. */
function targets(s: DeviceState, id: string): ChannelStrip[] {
  const st = s.strips.find((x) => x.id === id);
  if (!st) return [];
  const pairIds = st.kind === "input" ? ["input-0", "input-1"] : ["output-0", "output-1"];
  const linked = (st.kind === "input" ? s.linkInputs : s.linkOutputs) && pairIds.includes(st.id);
  return linked ? s.strips.filter((x) => pairIds.includes(x.id)) : [st];
}

function update(ids: string[], fn: (s: ChannelStrip) => ChannelStrip) {
  useDeviceStore.setState((s) => ({ strips: s.strips.map((x) => (ids.includes(x.id) ? fn(x) : x)) }));
  return useDeviceStore.getState().strips.filter((x) => ids.includes(x.id));
}

const TOKEN_KEY = (hubId: string) => `atomik.link.token.${hubId}`;
const AUTO_KEY = "atomik.autoconnect";
const SERIAL_KEY = "atomik.device.serial";

// ---------------------------------------------------------------------------
// Live session bookkeeping

let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let reconnectDelay = 1000;
let hydrateTimer: ReturnType<typeof setTimeout> | undefined;
let hydrating: Promise<void> | null = null;
let hydrateAgain = false;

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => void useDeviceStore.getState().connectLive({ auto: true }), reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, 30000);
}

function scheduleHydrate(ms = 350) {
  clearTimeout(hydrateTimer);
  hydrateTimer = setTimeout(() => void runHydrate(), ms);
}

async function runHydrate() {
  if (hydrating) {
    hydrateAgain = true;
    return hydrating;
  }
  const l = live();
  if (!l) return;
  hydrating = hydrate(l.client, l.handle)
    .catch((e) => useDeviceStore.setState({ notice: `Could not read the DSPi: ${e instanceof Error ? e.message : e}` }))
    .finally(() => {
      hydrating = null;
      if (hydrateAgain) {
        hydrateAgain = false;
        scheduleHydrate(50);
      }
    });
  return hydrating;
}

/** Take a device for this session: layout, full read-back, meters. */
async function attach(client: Link, dev: DeviceInfo) {
  const counts = platformCounts(dev);
  const set = useDeviceStore.setState;
  const prev = useDeviceStore.getState();
  const sameDevice = prev.serial === dev.serial && prev.numOut === counts.numOut && prev.mode !== "mock";
  set({
    handle: dev.handle,
    serial: dev.serial,
    ...counts,
    ...(sameDevice ? {} : { strips: makeStrips(counts.numOut), matrix: {}, selectedStripId: "output-0" }),
  });
  localStorage.setItem(SERIAL_KEY, dev.serial);
  set({ mode: "online", error: undefined });
  platformId = dev.platform ?? 0;
  // The DSPi forgets the sound-source setup at power-off: put the chosen one back.
  const chosen = savedSoundMode();
  if (chosen) await applySoundModeToBoard(chosen, `Sound source: ${SOUND_MODES[chosen].label} (re-applied)`);
  await runHydrate();
  const io = await readIo(client, dev.handle, counts.numOut, platformId);
  set({ io });
  // Out L / Out R switched off on the board is a silent failure: say so.
  if (io?.outEnabled && (!io.outEnabled[0] || !io.outEnabled[1]))
    set({ notice: "Out L / Out R are disabled on the DSPi — turn them on in Settings → Outputs" });

  const statusLen = (counts.numIn + counts.numOut) * 2 + 7;
  await client
    .subscribePoll(dev.handle, [
      { slot: 0, bRequest: REQ.GET_STATUS, wValue: 9, wLength: statusLen, hz: 15 },
      { slot: 1, bRequest: REQ.LIMITER, wValue: LIMITER_IDX.meter, wLength: counts.numOut * 2, hz: 15 },
    ])
    .catch((e) => set({ notice: `Meters unavailable: ${e instanceof Error ? e.message : e}` }));
}

/** Reads the whole audio-IO setup. Returns null when the firmware has no output-type
 *  control; each newer feature is probed separately and left undefined if absent. */
async function readIo(client: Link, handle: number, numOut: number, platform: number): Promise<IoConfig | null> {
  const raw = (bRequest: number, wValue: number, wLength: number) => client.cmd(handle, { dir: "get", bRequest, wValue, wLength });
  const byte = async (bRequest: number, wValue = 0) => (await raw(bRequest, wValue, 1))[0] ?? 0;
  const opt = async <T,>(f: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await f();
    } catch {
      return undefined;
    }
  };
  const slots = Math.max(1, Math.floor((numOut - 1) / 2)); // the last output is the PDM sub
  try {
    const slotTypes: number[] = [];
    for (let i = 0; i < slots; i++) slotTypes.push(await byte(REQ.GET_OUTPUT_TYPE, i));
    const outPins: number[] = [];
    for (let i = 0; i <= slots; i++) outPins.push(await byte(REQ.GET_OUTPUT_PIN, i));
    const io: IoConfig = {
      slotTypes,
      outPins,
      bckPin: await byte(REQ.GET_I2S_BCK_PIN, 0),
      mckEnabled: (await byte(REQ.GET_MCK_ENABLE)) !== 0,
      mckPin: await byte(REQ.GET_MCK_PIN),
      mckMult: (await byte(REQ.GET_MCK_MULT)) === 1 ? 256 : 128,
    };

    io.clockMode = await opt(() => byte(REQ.GET_I2S_CLOCK_MODE));
    if (io.clockMode !== undefined) io.slave = await opt(() => readSlave(client, handle));
    io.clockPinMode = await opt(() => byte(REQ.GET_I2S_CLOCK_PIN_MODE));
    if (io.clockPinMode !== undefined) io.slaveBckPin = await opt(() => byte(REQ.GET_I2S_BCK_PIN, 1));

    const channels = await opt(() => byte(REQ.GET_I2S_IN_CHANNELS));
    if (channels !== undefined) {
      const maxPairs = platform === 1 ? 4 : 1;
      const rxPins: number[] = [];
      for (let p = 0; p < maxPairs; p++) rxPins.push((await opt(() => byte(REQ.GET_I2S_RX_PIN, p))) ?? 0);
      io.i2sIn = { channels: Math.max(2, channels), maxPairs, rxPins };
    }
    io.rate = await opt(async () => {
      const r = await raw(REQ.GET_INPUT_RATE, 0, 8);
      if (r.length < 8) throw new Error("short");
      const dv = new DataView(r.buffer, r.byteOffset, r.byteLength);
      return { currentHz: dv.getUint32(0, true), selectedHz: dv.getUint32(4, true) };
    });
    io.inputSource = await opt(() => byte(REQ.GET_INPUT_SOURCE));
    io.outEnabled = await opt(async () => {
      const en: boolean[] = [];
      for (let o = 0; o < numOut; o++) en.push((await byte(REQ.GET_OUTPUT_ENABLE, o)) !== 0);
      return en;
    });
    return io;
  } catch {
    return null;
  }
}

async function readSlave(client: Link, handle: number): Promise<NonNullable<IoConfig["slave"]>> {
  const r = await client.cmd(handle, { dir: "get", bRequest: REQ.GET_I2S_SLAVE_STATUS, wLength: 16 });
  if (r.length < 12) throw new Error("short");
  const dv = new DataView(r.buffer, r.byteOffset, r.byteLength);
  return { state: r[0], lockCount: r[2], lossCount: r[3], detectedHz: dv.getUint32(4, true), measuredHz: dv.getUint32(8, true) };
}

/** Re-reads just the slave-clock lock status (polled while the I2S page shows slave mode). */
export async function refreshSlaveStatus() {
  const l = live();
  const io = useDeviceStore.getState().io;
  if (!l || !io || io.clockMode === undefined) return;
  const slave = await readSlave(l.client, l.handle).catch(() => undefined);
  const cur = useDeviceStore.getState().io;
  if (slave && cur) useDeviceStore.setState({ io: { ...cur, slave } });
}

let platformId = 0;

async function refreshIo() {
  const l = live();
  if (!l) return;
  const io = await readIo(l.client, l.handle, useDeviceStore.getState().numOut, platformId);
  useDeviceStore.setState({ io });
}

const ioOps: IoOps = {
  setIn: async (bRequest, wValue) => {
    const l = live();
    if (!l) throw new Error("no DSPi connected");
    const r = await l.client.cmd(l.handle, { dir: "get", bRequest, wValue, wLength: 1 });
    const status = r[0] ?? 0xff;
    if (status !== 0) throw new Error(PIN_STATUS[status] ?? `status ${status}`);
  },
  setOut: async (bRequest, payload, wValue = 0) => {
    const l = live();
    if (!l) throw new Error("no DSPi connected");
    await l.client.cmd(l.handle, { dir: "set", bRequest, wValue, wIndex: 2, payload });
  },
};

/** Fields compared when waiting for a change to land (slave status keeps moving). */
const ioKey = (io: IoConfig) => JSON.stringify({ ...io, slave: undefined, rate: io.rate?.selectedHz });

/** Runs IO changes one batch at a time, then reads the real state back from the board. */
async function ioChange(label: string, work: (ops: IoOps) => Promise<void>, apply?: (io: IoConfig) => IoConfig) {
  const set = useDeviceStore.setState;
  const get = useDeviceStore.getState;
  if (get().ioBusy) return;
  const before = get().io;
  // Show the choice straight away instead of waiting for the board.
  set({ ioBusy: true, ...(apply && before ? { io: apply(before) } : {}) });
  let ok = false;
  try {
    await work(ioOps);
    ok = true;
  } catch (e) {
    set({ notice: `Not applied: ${e instanceof Error ? e.message : e}` });
  }
  try {
    const l = live();
    if (l) {
      // Output type, clock mode and similar switch a moment after the board accepts
      // them: keep reading until the board reports the change (up to ~2 s).
      let io = await readIo(l.client, l.handle, get().numOut, platformId);
      for (let i = 0; ok && apply && io && ioKey(apply(io)) !== ioKey(io) && i < 12; i++) {
        await new Promise((r) => setTimeout(r, 150));
        io = await readIo(l.client, l.handle, get().numOut, platformId);
      }
      set({ io });
      if (ok) set({ notice: apply && io && ioKey(apply(io)) !== ioKey(io) ? `${label} — the board has not confirmed it yet` : label });
    }
  } finally {
    set({ ioBusy: false });
  }
}

/** Writes one sound-source recipe to the DSPi: input, I2S clocking, levels, routing. */
function applySoundModeToBoard(mode: SoundMode, label: string) {
  const r = SOUND_MODES[mode];
  return ioChange(label, async (ops) => {
    const l = live();
    if (!l) throw new Error("no DSPi connected");
    const byte = async (bRequest: number, wValue = 0) =>
      (await l.client.cmd(l.handle, { dir: "get", bRequest, wValue, wLength: 1 }))[0];
    if (r.i2s) {
      // Pico drives BCK / LRCK / MCK; the ADC's data comes in on one GPIO.
      if ((await byte(REQ.GET_I2S_RX_PIN, 0)) !== r.i2s.dataGpio) await ops.setIn(REQ.SET_I2S_RX_PIN, r.i2s.dataGpio);
      if ((await byte(REQ.GET_I2S_CLOCK_MODE)) !== 0) await ops.setOut(REQ.SET_I2S_CLOCK_MODE, new Uint8Array([0]));
      const rate = new Uint8Array(4);
      new DataView(rate.buffer).setUint32(0, r.i2s.rateHz, true);
      await ops.setOut(REQ.SET_INPUT_RATE, rate);
    }
    await ops.setOut(REQ.SET_INPUT_SOURCE, new Uint8Array([r.inputSource]));
    await ops.setOut(REQ.SET_MASTER_VOLUME, f32le(r.masterDb));
    for (const ch of [0, 1]) await ops.setOut(REQ.SET_PREAMP_CH, f32le(r.preampDb[ch]), ch);
    for (const o of [0, 1]) await ops.setOut(REQ.SET_OUTPUT_GAIN, f32le(r.outGainDb[o]), o);
    const { matrix } = useDeviceStore.getState();
    const route = (input: number, output: number, enabled: boolean) =>
      ops.setOut(
        REQ.SET_MATRIX_ROUTE,
        encodeMatrixRoute({ input, output, enabled: enabled ? 1 : 0, phaseInvert: matrix[xpKey(input, output)]?.phase ? 1 : 0, gainDb: 0 }),
      );
    await route(0, 0, true);
    await route(1, 1, true);
    await route(0, 1, r.leftToBoth);
    await route(1, 0, false);
  });
}

function silenceMeters() {
  useDeviceStore.setState((s) => ({ strips: s.strips.map((x) => ({ ...x, meterDb: -90, grDb: 0 })) }));
}

export const useDeviceStore = create<DeviceState>((set, get) => ({
  mode: "mock",
  transport: initialTransport(),
  hubHost: localStorage.getItem("atomik.hub.host") ?? "127.0.0.1",
  hubPort: Number(localStorage.getItem("atomik.hub.port")) || 11915,
  pin: "",
  devices: [],
  handle: null,
  serial: null,
  ...makeMock(),
  linkInputs: true,
  linkOutputs: true,
  selectedStripId: "output-0",
  settingsOpen: false,
  client: null,
  io: null,
  ioBusy: false,

  runIo: (label, work, apply) => ioChange(label, work, apply),
  refreshIo: () => refreshIo(),

  saveIoConfig: () =>
    ioChange("IO setup saved on the DSPi (kept after power-off)", async () => {
      const l = live();
      if (!l) throw new Error("no DSPi connected");
      // In "with preset" mode the board reloads the IO setup from the preset at power-up
      // and ignores this save (with no preset saved it falls back to S/PDIF). Keep the
      // IO setup on its own so what is saved here is what comes back.
      const mode = await l.client.cmd(l.handle, { dir: "get", bRequest: REQ.GET_OUTPUT_CONFIG_MODE, wLength: 1 }).catch(() => null);
      if (mode && mode[0] === 1)
        await l.client.cmd(l.handle, { dir: "set", bRequest: REQ.SET_OUTPUT_CONFIG_MODE, wIndex: 2, payload: new Uint8Array([0]) });
      const r = await l.client.cmd(l.handle, { dir: "get", bRequest: REQ.SAVE_OUTPUT_CONFIG, wLength: 1 });
      const code = r[0] ?? 0;
      if (code !== 0) throw new Error(["", "invalid slot", "slot empty", "CRC error", "flash write failed"][code] ?? `error ${code}`);
    }),

  soundMode: savedSoundMode(),
  applySoundMode: async (mode, opts) => {
    const r = SOUND_MODES[mode];
    localStorage.setItem(SOUND_MODE_KEY, mode);
    set({ soundMode: mode });
    let windowsNote = "";
    if (!opts?.boardOnly) {
      try {
        const name = await setWindowsOutput(r);
        if (name) windowsNote = ` · Windows plays to ${name}`;
      } catch (e) {
        windowsNote = ` · Windows output not changed: ${e instanceof Error ? e.message : e} — pick ${r.windowsOutputName} in the taskbar sound menu`;
      }
    }
    if (!live()) {
      set({ notice: `Sound source set to ${r.label}${windowsNote} — the DSPi will be set up when it connects` });
      return;
    }
    await applySoundModeToBoard(mode, `Sound source: ${r.label}`);
    await runHydrate(); // gains, preamps and routing changed: show them
    const n = get().notice;
    if (n?.startsWith("Sound source")) set({ notice: n + windowsNote });
  },

  setTransport: (transport) => {
    localStorage.setItem(TRANSPORT_KEY, transport);
    set({ transport, error: undefined });
  },
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  selectStrip: (id) => set({ selectedStripId: id }),
  setHub: (host, port) => {
    const hubPort = port ?? get().hubPort;
    localStorage.setItem("atomik.hub.host", host.trim());
    localStorage.setItem("atomik.hub.port", String(hubPort));
    set({ hubHost: host.trim(), hubPort });
  },
  setPin: (pin) => set({ pin: pin.replace(/\D/g, "").slice(0, 6) }),
  toggleLink: (kind) => set((s) => (kind === "input" ? { linkInputs: !s.linkInputs } : { linkOutputs: !s.linkOutputs })),

  useMock: () => {
    clearTimeout(reconnectTimer);
    localStorage.removeItem(AUTO_KEY);
    get().client?.close();
    set({ mode: "mock", client: null, handle: null, serial: null, devices: [], io: null, error: undefined, ...makeMock(), selectedStripId: "output-0" });
  },

  connectLive: async (opts) => {
    const auto = opts?.auto ?? false;
    clearTimeout(reconnectTimer);
    get().client?.close();
    const { hubHost, hubPort, pin, transport } = get();
    const usb = transport === "usb" && webUsb() != null;
    if (!usb && !hubHost) {
      set({ mode: "error", error: "Enter the hub address (the Mac running DSPi Console, e.g. 127.0.0.1)." });
      return;
    }
    // A background probe from demo mode stays quiet: no "CONNECTING…" flicker every few seconds.
    const quietProbe = auto && !usb && get().mode === "mock";
    set({ ...(quietProbe ? {} : { mode: "connecting" as const }), error: undefined, client: null });

    const events: ConstructorParameters<typeof LinkClient>[0] = {
      onPoll: (handle, slot, payload) => {
        const s = get();
        if (handle !== s.handle || s.mode !== "online") return;
        if (slot === 0) {
          const peakDb = (ch: number) =>
            ch * 2 + 1 < payload.length ? 20 * Math.log10(Math.max(readU16(payload, ch * 2), 1) / 32767) : -90;
          set({ strips: s.strips.map((st) => ({ ...st, meterDb: peakDb(eqChannel(st, s.numIn)) })) });
        } else if (slot === 1) {
          set({
            strips: s.strips.map((st) =>
              st.kind === "output" && st.index * 2 + 1 < payload.length ? { ...st, grDb: -readU16(payload, st.index * 2) / 100 } : st,
            ),
          });
        }
      },
      onNotify: (handle, packet, origin) => {
        const s = get();
        if (handle !== s.handle || s.mode !== "online" || packet[0] !== 0x02) return;
        const ev = packet[1];
        // PARAM_CHANGED, BULK_INVALIDATED, PRESET_LOADED (commands.md 18).
        if (ev !== 0x02 && ev !== 0x03 && ev !== 0x04) return;
        if (ev === 0x04) set({ notice: `Preset ${packet[4] + 1} loaded` });
        const recentLocal = Date.now() - lastLocalWrite < 1500;
        const own = client.session != null ? origin === client.session || (origin === 0 && recentLocal) : recentLocal;
        if (!own || ev !== 0x02) scheduleHydrate(ev === 0x02 ? 350 : 150);
      },
      onResync: (handle) => {
        if (handle === get().handle) scheduleHydrate(100);
      },
      onEvent: (msg) => {
        const s = get();
        if (get().client !== client) return;
        const dev = msg.device as DeviceInfo | undefined;
        if ((msg.t === "device.added" || msg.t === "device.changed") && dev) {
          const devices = [...s.devices.filter((d) => d.handle !== dev.handle), dev];
          set({ devices });
          // A device without a state field is online (same rule as device.list).
          const isOnline = dev.state === undefined || dev.state === "online";
          const ours = s.serial == null || dev.serial === s.serial || s.mode === "nodevice";
          if (isOnline && ours && (s.mode === "offline" || s.mode === "nodevice")) {
            void attach(client, dev).then(() => set({ notice: `${dev.name ?? "DSPi"} connected` }));
          } else if (!isOnline && dev.handle === s.handle && s.mode === "online") {
            set({ mode: "offline" });
            silenceMeters();
          }
        } else if (msg.t === "device.removed") {
          set({ devices: s.devices.filter((d) => d.handle !== msg.handle) });
          const handle = typeof msg.handle === "number" ? msg.handle : (msg.device as DeviceInfo | undefined)?.handle;
          if (handle === s.handle && s.mode === "online") {
            set({ mode: "offline", notice: "DSPi disconnected" });
            silenceMeters();
          }
        }
      },
      onClose: () => {
        if (get().client !== client) return;
        set({ mode: "error", client: null, error: "Connection to the hub was lost — reconnecting…" });
        silenceMeters();
        scheduleReconnect();
      },
    };
    const client: Link = usb ? new UsbLink(events) : new LinkClient(events);

    set({ client });
    try {
      const hello = await (client instanceof UsbLink ? client.connect() : client.connect(hubHost, hubPort));
      const hubId = ((hello.hub as { id?: string } | undefined)?.id ?? `${hubHost}:${hubPort}`) as string;
      if (hello.auth === "pin") {
        const saved = localStorage.getItem(TOKEN_KEY(hubId));
        let authed = false;
        if (saved) {
          try {
            await client.authToken(saved);
            authed = true;
          } catch (e) {
            const code = (e as { code?: string }).code;
            if (code === "rate_limited") throw new Error("Too many attempts — wait a minute and try again.");
            localStorage.removeItem(TOKEN_KEY(hubId));
          }
        }
        if (!authed) {
          if (!pin) throw Object.assign(new Error("Enter the PIN shown in DSPi Console (Networking → Allow new client)."), { needsPin: true });
          try {
            const res = await client.pair(pin, "control", "ATOMIK");
            if (typeof res.token === "string") localStorage.setItem(TOKEN_KEY(hubId), res.token);
          } catch (e) {
            const code = (e as { code?: string }).code;
            throw new Error(
              code === "denied"
                ? "Wrong or expired PIN. In DSPi Console click “Allow new client” and enter the new PIN."
                : code === "rate_limited"
                  ? "Too many attempts — wait a minute and try again."
                  : e instanceof Error ? e.message : String(e),
            );
          }
          set({ pin: "" });
        }
      } else {
        // Open hub: ask for a session id anyway so our own echoes can be told apart (spec 6.1).
        await client.pair("000000", "control", "ATOMIK").catch(() => undefined);
      }
      if (client.role === "viewer") set({ notice: "View-only access: change ATOMIK's role to Control in DSPi Console" });

      const devices = await client.listDevices();
      set({ devices });
      localStorage.setItem(AUTO_KEY, "1");
      reconnectDelay = 1000;
      const want = localStorage.getItem(SERIAL_KEY);
      const online = devices.filter((d) => d.state === undefined || d.state === "online");
      const dev = online.find((d) => d.serial === want) ?? online[0];
      if (!dev) {
        set({
          mode: "nodevice",
          handle: null,
          // Never show demo values as if they were the board's.
          ...(get().serial == null ? { strips: makeStrips(get().numOut), matrix: {} } : {}),
          error: usb
            ? "No DSPi found on USB. Plug it in: ATOMIK connects as soon as it appears."
            : "DSPi Console is running, but no DSPi is plugged in or shared.",
        });
        silenceMeters();
        return;
      }
      await attach(client, dev);
      set({ settingsOpen: false });
    } catch (e) {
      if (get().client !== client) return;
      client.close();
      const msg = e instanceof Error ? e.message : String(e);
      const keepTrying = auto && localStorage.getItem(AUTO_KEY) === "1" && !(e as { needsPin?: boolean }).needsPin;
      if (keepTrying) {
        // Waiting for the real DSPi: never show demo values as if they were the device's.
        const blank = get().serial == null ? { strips: makeStrips(get().numOut), matrix: {} } : {};
        set({ mode: "error", client: null, error: `${msg} — retrying…`, ...blank });
        silenceMeters();
        scheduleReconnect();
      } else if (auto && (e as { needsPin?: boolean }).needsPin) {
        // DSPi Console is there but wants pairing: open Settings with the instructions.
        set({ mode: "error", client: null, error: msg, settingsOpen: true });
      } else if (auto && !usb) {
        // Quiet probe failed (no hub yet): stay on the demo device and look again shortly,
        // so starting DSPi Console later still brings the app online.
        const wasMock = get().mode === "mock";
        set({ mode: "mock", client: null, ...(get().serial || wasMock ? {} : makeMock()) });
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          if (get().mode === "mock" && get().client == null) void get().connectLive({ auto: true });
        }, 5000);
      } else {
        set({ mode: "error", client: null, error: msg });
      }
    }
  },

  setGain: (id, db) => {
    const ids = targets(get(), id).map((s) => s.id);
    update(ids, (s) => ({ ...s, gainDb: db })).forEach((st) => {
      if (st.kind === "input" && st.mute) memSet("inmute", String(st.index), db);
      pushGain(st);
    });
  },

  setMute: (id, mute) => {
    update([id], (s) => ({ ...s, mute })).forEach((st) => {
      if (st.kind === "input") memSet("inmute", String(st.index), mute ? st.gainDb : null);
      pushMute(st);
    });
  },

  setDelay: (id, ms) => {
    const ids = targets(get(), id).map((s) => s.id);
    const max = get().mode === "mock" ? 100 : get().maxDelayMs;
    const v = Math.min(Math.max(ms, 0), max);
    update(ids, (s) => ({ ...s, delayMs: v, delayOn: true })).forEach((st) => {
      memSet("delayoff", st.id, null);
      pushDelay(st);
    });
  },

  toggleDelay: (id) => {
    update([id], (s) => ({ ...s, delayOn: !s.delayOn })).forEach((st) => {
      memSet("delayoff", st.id, st.delayOn ? null : st.delayMs);
      pushDelay(st);
    });
  },

  togglePolarity: (id) => {
    const [st] = update([id], (s) => ({ ...s, polarityInvert: !s.polarityInvert }));
    if (!st) return;
    // Flip the phase of every crosspoint through this channel (matrix phase = in ⊕ out).
    const s = get();
    const matrix = { ...s.matrix };
    const touched: Array<[number, number]> = [];
    for (const [key, xp] of Object.entries(s.matrix)) {
      const [i, o] = key.split(":").map(Number);
      if ((st.kind === "input" && i === st.index) || (st.kind === "output" && o === st.index)) {
        matrix[key] = { ...xp, phase: !xp.phase };
        touched.push([i, o]);
      }
    }
    set({ matrix });
    touched.forEach(([i, o]) => pushCrosspoint(i, o));
  },

  toggleRoute: (id, pad) => {
    const s = get();
    const st = s.strips.find((x) => x.id === id);
    if (!st) return;
    const [i, o] = padCrosspoint(st, pad, s.numOut);
    if (i >= s.numIn || o >= s.numOut) return;
    const cur = s.matrix[xpKey(i, o)];
    const pol = (kind: StripKind, n: number) => s.strips.find((x) => x.kind === kind && x.index === n)?.polarityInvert ?? false;
    const next: Crosspoint = cur?.enabled
      ? { ...cur, enabled: false }
      : { enabled: true, gainDb: cur?.gainDb ?? 0, phase: pol("input", i) !== pol("output", o) };
    set({ matrix: { ...s.matrix, [xpKey(i, o)]: next } });
    pushCrosspoint(i, o);
  },

  setBand: (id, band, patch) => {
    const s = get();
    const src = s.strips.find((x) => x.id === id);
    if (!src) return;
    // Editing a band brings it into play; linked partners get the identical band.
    const next: EqBand = { ...src.bands[band], ...patch, bypass: patch.bypass ?? false };
    const ids = targets(s, id).map((x) => x.id);
    update(ids, (x) => ({ ...x, bands: x.bands.map((b, i) => (i === band ? { ...next } : b)) })).forEach((st) => pushBand(st, band));
  },

  setEqOn: (id, on) => {
    const ids = targets(get(), id).map((s) => s.id);
    update(ids, (s) => ({ ...s, eqOn: on })).forEach((st) => {
      memSet("eqoff", st.id, on ? null : st.bands.map((b) => b.bypass));
      st.bands.forEach((_, i) => pushBand(st, i));
    });
  },

  resetEq: (id) => {
    const ids = targets(get(), id).map((s) => s.id);
    update(ids, (s) => ({ ...s, bands: defaultBands() })).forEach((st) => st.bands.forEach((_, i) => pushBand(st, i)));
  },

  setLimiter: (id, patch) => {
    const s = get();
    const ids = new Set(targets(s, id).map((x) => x.id));
    // Outputs in the same firmware link group follow each other (commands.md 8.3).
    for (const t of [...ids]) {
      const st = s.strips.find((x) => x.id === t);
      if (st?.kind === "output" && st.limiter.linkGroup > 0)
        s.strips.filter((x) => x.kind === "output" && x.limiter.linkGroup === st.limiter.linkGroup).forEach((x) => ids.add(x.id));
    }
    const changed = update([...ids], (x) => ({ ...x, limiter: { ...x.limiter, ...patch } }));
    // The hub writes group members itself, so send once per group.
    const sentGroups = new Set<number>();
    for (const st of changed) {
      const g = st.limiter.linkGroup;
      if (st.kind === "output" && g > 0) {
        if (sentGroups.has(g)) continue;
        sentGroups.add(g);
      }
      pushLimiter(st, patch);
    }
  },

  resetLimiter: (id) => {
    const { enabled: _e, linkGroup: _g, ...rest } = DEFAULT_LIMITER;
    get().setLimiter(id, rest);
  },

  savePreset: async () => {
    const l = live();
    if (!l) {
      set({ notice: get().mode === "mock" ? "Demo device — connect a DSPi in Settings to save" : "No DSPi connected — nothing saved" });
      return;
    }
    let locked = false;
    try {
      // Let pending edits land before the flash write.
      await Promise.all([...inflight.values()]);
      locked = await l.client.lock(l.handle, "Saving preset", 5000).catch((e) => {
        throw new Error(e?.code === "locked" ? "another console is applying changes" : e instanceof Error ? e.message : String(e));
      });
      const active = await l.client.cmd(l.handle, { dir: "get", bRequest: REQ.PRESET_GET_ACTIVE, wLength: 1 });
      const slot = active[0] ?? 0;
      // PRESET_SAVE is write-as-read: a GET with the slot in wValue; byte 0 = PRESET_* result.
      const r = await l.client.cmd(l.handle, { dir: "get", bRequest: REQ.PRESET_SAVE, wValue: slot, wLength: 1 });
      const code = r[0] ?? 0;
      if (code !== 0) {
        const why = ["", "invalid slot", "slot empty", "CRC error", "flash write failed"][code] ?? `error ${code}`;
        throw new Error(why);
      }
      set({ notice: `Saved to preset ${slot + 1}` });
    } catch (e) {
      set({ notice: `Save failed: ${e instanceof Error ? e.message : e}` });
    } finally {
      if (locked) await l.client.unlock(l.handle);
    }
  },
}));

/** Read everything the UI shows back from the device (all GETs, throttled by the client). */
async function hydrate(client: Link, handle: number) {
  const get = (bRequest: number, wValue: number, wLength: number) => client.cmd(handle, { dir: "get", bRequest, wValue, wLength });
  const f32 = async (bRequest: number, wValue: number) => readF32(await get(bRequest, wValue, 4));
  const { strips, numIn, numOut, serial } = useDeviceStore.getState();
  if (serial == null) return;

  const readStrip = async (src: ChannelStrip): Promise<ChannelStrip> => {
    const st: ChannelStrip = { ...src, bands: src.bands.map((b) => ({ ...b })), limiter: { ...src.limiter } };
    const ch = eqChannel(st, numIn);
    const bandReads = st.bands.map(async (_, band) => {
      const p = (param: number) => get(REQ.GET_EQ_PARAM, (ch << 8) | (band << 3) | param, 4);
      const [t, f, q, g, by] = await Promise.all([p(0), p(1), p(2), p(3), p(4)]);
      st.bands[band] = { type: t[0], freq: readF32(f), Q: readF32(q), gainDb: readF32(g), bypass: by[0] === 1 };
    });

    if (st.kind === "output") {
      const lim = (idx: number) => f32(REQ.LIMITER, (st.index << 8) | idx);
      const [gain, mute, delay, en, th, rel, grp] = await Promise.all([
        f32(REQ.GET_OUTPUT_GAIN, st.index),
        get(REQ.GET_OUTPUT_MUTE, st.index, 1),
        f32(REQ.GET_OUTPUT_DELAY, st.index),
        lim(LIMITER_IDX.enabled),
        lim(LIMITER_IDX.threshold_db),
        lim(LIMITER_IDX.release_ms),
        lim(LIMITER_IDX.link_group),
        ...bandReads,
      ]);
      st.gainDb = gain <= FADER_MIN_DB ? FADER_MIN_DB : gain;
      st.mute = mute[0] !== 0;
      const offMs = memGet<number>("delayoff", st.id);
      if (delay > 0) {
        st.delayMs = delay;
        st.delayOn = true;
        memSet("delayoff", st.id, null);
      } else {
        st.delayMs = offMs ?? 0;
        st.delayOn = false;
      }
      st.limiter.enabled = en !== 0;
      st.limiter.thresholdDb = th;
      st.limiter.releaseMs = rel;
      st.limiter.linkGroup = Math.round(grp);
    } else {
      const [pre] = await Promise.all([f32(REQ.GET_PREAMP_CH, st.index), ...bandReads]);
      const saved = memGet<number>("inmute", String(st.index));
      if (pre <= -100) {
        // Our input mute (preamp at -120): restore the gain it had.
        st.mute = true;
        st.gainDb = saved ?? 0;
      } else {
        st.mute = false;
        st.gainDb = pre <= FADER_MIN_DB ? FADER_MIN_DB : pre;
        memSet("inmute", String(st.index), null);
      }
    }

    // EQ off is "all bands bypassed" on the device; remember which were bypassed before.
    const offFlags = memGet<boolean[]>("eqoff", st.id);
    if (offFlags && st.bands.every((b) => b.bypass)) {
      st.eqOn = false;
      st.bands.forEach((b, i) => (b.bypass = offFlags[i] ?? false));
    } else {
      st.eqOn = true;
      if (offFlags) memSet("eqoff", st.id, null);
    }
    return st;
  };

  // Crosspoints behind every pad and every polarity button on screen.
  const outs = strips.filter((s) => s.kind === "output").map((s) => s.index);
  const pairs = new Set<string>();
  for (const o of outs) for (let i = 0; i < numIn; i++) pairs.add(xpKey(i, o));
  for (const i of [0, 1]) for (let o = 0; o < numOut; o++) pairs.add(xpKey(i, o));
  const matrix: Record<string, Crosspoint> = {};
  const matrixReads = [...pairs].map(async (key) => {
    const [i, o] = key.split(":").map(Number);
    const r = await get(REQ.GET_MATRIX_ROUTE, (i << 8) | o, 8);
    if (r.length >= 8) matrix[key] = { enabled: r[2] === 1, gainDb: readF32(r, 4), phase: r[3] === 1 };
  });

  const [next] = await Promise.all([Promise.all(strips.map(readStrip)), Promise.all(matrixReads)]);

  // Polarity buttons: an output is inverted when its first route is; an input when
  // every route it has is inverted relative to that output.
  const outPol = new Map<number, boolean>();
  for (const st of next) {
    if (st.kind !== "output") continue;
    const key = Array.from({ length: numIn }, (_, i) => xpKey(i, st.index)).find((k) => matrix[k]?.enabled);
    st.polarityInvert = key ? matrix[key].phase : false;
    outPol.set(st.index, st.polarityInvert);
  }
  for (const st of next) {
    if (st.kind !== "input") continue;
    const routes = Array.from({ length: numOut }, (_, o) => [o, matrix[xpKey(st.index, o)]] as const).filter(([, xp]) => xp?.enabled);
    st.polarityInvert = routes.length > 0 && routes.every(([o, xp]) => xp!.phase !== (outPol.get(o) ?? false));
  }

  // Keep live meters; replace everything else.
  const cur = useDeviceStore.getState();
  if (cur.serial !== serial) return; // device changed while reading
  useDeviceStore.setState({
    strips: next.map((st) => {
      const now = cur.strips.find((x) => x.id === st.id);
      return now ? { ...st, meterDb: now.meterDb, grDb: now.grDb } : st;
    }),
    matrix,
  });
}
