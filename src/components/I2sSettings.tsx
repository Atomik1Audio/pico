import { useEffect } from "react";
import { refreshSlaveStatus, useDeviceStore, type IoConfig } from "../store/deviceStore";
import { AUDIO_GPIOS, REQ } from "../lib/opcodes";

/**
 * Hardware IO pages, after DSPi Console (Windows) Settings → Hardware:
 * I2S (clock mode, BCK, clock pins, slave BCK, I2S input), Master Clock
 * (sample rate, MCK on / pin / multiplier) and Outputs (type and GPIO per output).
 */
export type HwTab = "i2s" | "mck" | "outputs";

const SOURCES = ["USB", "S/PDIF", "I2S"] as const;
const RATES = [44100, 48000, 96000] as const;
const SLAVE_STATE = ["Inactive", "Acquiring", "Relocking", "Locked"];

const slotName = (slot: number) => (slot === 0 ? "Out L / Out R" : `Out ${slot * 2 + 1} / Out ${slot * 2 + 2}`);
const pinName = (io: IoConfig, i: number) => (i < io.slotTypes.length ? slotName(i) : "Sub (PDM)");
const anyI2sOut = (io: IoConfig) => io.slotTypes.some((t) => t === 1);
const i2sInActive = (io: IoConfig) => io.inputSource === 2;
const activePairs = (io: IoConfig) => (io.i2sIn ? Math.max(1, Math.floor(io.i2sIn.channels / 2)) : 0);

/** Who holds each GPIO, so a picker can show "GPIO 6 (Out L / Out R)" and refuse it. */
function owners(io: IoConfig): Map<number, string> {
  const m = new Map<number, string>();
  io.outPins.forEach((p, i) => m.set(p, pinName(io, i)));
  if (anyI2sOut(io) || i2sInActive(io)) {
    m.set(io.bckPin, "BCK");
    m.set(io.bckPin + 1, "LRCK");
  }
  if (io.clockPinMode === 1 && io.slaveBckPin !== undefined) {
    m.set(io.slaveBckPin, "Slave BCK");
    m.set(io.slaveBckPin + 1, "Slave LRCK");
  }
  if (io.mckEnabled) m.set(io.mckPin, "MCK");
  if (io.i2sIn) for (let p = 0; p < activePairs(io); p++) m.set(io.i2sIn.rxPins[p], p === 0 ? "I2S data in" : `I2S data in ${p + 1}`);
  return m;
}

function Seg<T extends string | number>(props: {
  value: T | undefined;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  onPick: (v: T) => void;
}) {
  return (
    <div className="settings-seg">
      {props.options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          className={props.value === o.value ? "on" : ""}
          disabled={props.disabled}
          onClick={() => props.value !== o.value && props.onPick(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** GPIO picker. `self` names the role being edited, so its own pins stay pickable. */
function PinSelect(props: {
  io: IoConfig;
  value: number;
  self: string[];
  pair?: boolean;
  disabled?: boolean;
  onPick: (pin: number) => void;
}) {
  const own = owners(props.io);
  const taken = (p: number) => {
    const o = own.get(p);
    return o !== undefined && !props.self.includes(o) ? o : null;
  };
  const pins = props.pair ? AUDIO_GPIOS.filter((p) => AUDIO_GPIOS.includes(p + 1)) : AUDIO_GPIOS;
  return (
    <select value={props.value} disabled={props.disabled} onChange={(e) => props.onPick(Number(e.target.value))}>
      {pins.map((p) => {
        const why = taken(p) ?? (props.pair ? taken(p + 1) && "LRCK conflict" : null);
        return (
          <option key={p} value={p} disabled={why != null && p !== props.value}>
            GPIO {p}
            {why && p !== props.value ? ` (${why})` : ""}
          </option>
        );
      })}
    </select>
  );
}

function Row(props: { title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="settings-io-row">
      <span className="settings-io-name">
        {props.title}
        {props.hint ? <small>{props.hint}</small> : null}
      </span>
      {props.children}
    </div>
  );
}

const u32 = (v: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
};

export function HardwareSettings({ tab }: { tab: HwTab }) {
  const mode = useDeviceStore((s) => s.mode);
  const io = useDeviceStore((s) => s.io);
  const busy = useDeviceStore((s) => s.ioBusy);
  const runIo = useDeviceStore((s) => s.runIo);
  const saveIoConfig = useDeviceStore((s) => s.saveIoConfig);

  const slave = io?.clockMode === 1;
  // Slave mode: show the external clock's lock state live.
  useEffect(() => {
    if (mode !== "online" || !slave) return;
    const t = setInterval(() => void refreshSlaveStatus(), 1000);
    return () => clearInterval(t);
  }, [mode, slave]);

  if (mode !== "online") {
    return (
      <section className="settings-io busy">
        <p className="settings-hint">
          Connect the DSPi over USB (Connection tab) to set up I2S, the master clock and the output pins. The options
          appear here as soon as it is connected.
        </p>
      </section>
    );
  }
  if (!io) {
    return (
      <section className="settings-io">
        <p className="settings-hint">This DSPi's firmware has no I2S / output configuration. Update it with DSPi Console.</p>
      </section>
    );
  }

  const off = busy;
  const outI2s = anyI2sOut(io);

  const i2sPage = (
    <>
      <div className="settings-io-head">Clock</div>
      {io.clockMode !== undefined ? (
        <Row
          title="Clock mode"
          hint={slave ? "DSPi follows an external master's BCK / LRCK; the rate is detected" : "DSPi generates BCK and LRCK at the master clock rate"}
        >
          <Seg
            value={io.clockMode}
            options={[
              { value: 0, label: "Master" },
              { value: 1, label: "Slave" },
            ]}
            disabled={off}
            onPick={(v) =>
              runIo(`I2S clock: ${v ? "slave" : "master"}`, async (ops) => {
                await ops.setOut(REQ.SET_I2S_CLOCK_MODE, new Uint8Array([v]));
              }, (x) => ({ ...x, clockMode: v }))
            }
          />
        </Row>
      ) : null}
      {slave && io.slave ? (
        <div className={`settings-lock ${io.slave.state === 3 ? "ok" : ""}`}>
          {SLAVE_STATE[io.slave.state] ?? "Unknown"}
          {io.slave.detectedHz ? ` · ${(io.slave.detectedHz / 1000).toFixed(1)} kHz` : ""}
          {` · locks ${io.slave.lockCount} · losses ${io.slave.lossCount}`}
        </div>
      ) : null}
      <Row
        title="BCK pin"
        hint={
          slave
            ? "Set by the external master in slave mode"
            : outI2s
              ? `LRCK is GPIO ${io.bckPin + 1}. Switch I2S outputs to S/PDIF to move it.`
              : `LRCK auto-assigned to GPIO ${io.bckPin + 1} (BCK + 1)`
        }
      >
        <PinSelect
          io={io}
          value={io.bckPin}
          self={["BCK", "LRCK"]}
          pair
          disabled={off || outI2s || slave}
          onPick={(p) => runIo(`BCK on GPIO ${p}, LRCK on GPIO ${p + 1}`, (ops) => ops.setIn(REQ.SET_I2S_BCK_PIN, p), (x) => ({ ...x, bckPin: p }))}
        />
      </Row>
      {io.clockPinMode !== undefined ? (
        <Row title="Clock pins" hint="Unified: master and slave share one BCK / LRCK pair. Split: own pair for slave mode.">
          <Seg
            value={io.clockPinMode}
            options={[
              { value: 0, label: "Unified" },
              { value: 1, label: "Split" },
            ]}
            disabled={off}
            onPick={(v) => runIo(`Clock pins: ${v ? "split" : "unified"}`, (ops) => ops.setIn(REQ.SET_I2S_CLOCK_PIN_MODE, v), (x) => ({ ...x, clockPinMode: v }))}
          />
        </Row>
      ) : null}
      {io.clockPinMode === 1 && io.slaveBckPin !== undefined ? (
        <Row title="Slave BCK pin" hint={`LRCLK = GPIO ${io.slaveBckPin + 1} (BCK + 1)`}>
          <PinSelect
            io={io}
            value={io.slaveBckPin}
            self={["Slave BCK", "Slave LRCK"]}
            pair
            disabled={off}
            onPick={(p) => runIo(`Slave BCK on GPIO ${p}`, (ops) => ops.setIn(REQ.SET_I2S_BCK_PIN, (1 << 8) | p), (x) => ({ ...x, slaveBckPin: p }))}
          />
        </Row>
      ) : null}

      <div className="settings-io-head">Output</div>
      {io.slotTypes.map((t, slot) => (
        <Row key={slot} title={slotName(slot)} hint={`data on GPIO ${io.outPins[slot]}`}>
          <Seg
            value={t}
            options={[
              { value: 0, label: "S/PDIF" },
              { value: 1, label: "I2S" },
            ]}
            disabled={off}
            onPick={(v) =>
              runIo(`${slotName(slot)} now send ${v ? "I2S" : "S/PDIF"}`, (ops) => ops.setIn(REQ.SET_OUTPUT_TYPE, (v << 8) | slot), (x) => ({
                ...x,
                slotTypes: x.slotTypes.map((t, i) => (i === slot ? v : t)),
              }))
            }
          />
        </Row>
      ))}

      {io.i2sIn || io.inputSource !== undefined ? <div className="settings-io-head">Input</div> : null}
      {io.inputSource !== undefined ? (
        <Row title="Play from" hint="The source the DSPi processes">
          <Seg
            value={io.inputSource}
            options={SOURCES.map((label, value) => ({ value, label })).filter((o) => o.value !== 2 || io.i2sIn)}
            disabled={off}
            onPick={(v) => runIo(`Input: ${SOURCES[v]}`, (ops) => ops.setOut(REQ.SET_INPUT_SOURCE, new Uint8Array([v])), (x) => ({ ...x, inputSource: v }))}
          />
        </Row>
      ) : null}
      {io.i2sIn && io.i2sIn.maxPairs > 1 ? (
        <Row title="Channels" hint="Each stereo pair has its own data pin and shares one bit clock">
          <Seg
            value={io.i2sIn.channels}
            options={[2, 4, 6, 8].slice(0, io.i2sIn.maxPairs).map((n) => ({ value: n, label: String(n) }))}
            disabled={off}
            onPick={(n) => runIo(`I2S input: ${n} channels`, (ops) => ops.setIn(REQ.SET_I2S_IN_CHANNELS, n), (x) => (x.i2sIn ? { ...x, i2sIn: { ...x.i2sIn, channels: n } } : x))}
          />
        </Row>
      ) : null}
      {io.i2sIn
        ? io.i2sIn.rxPins.map((pin, pair) => {
            const active = pair < activePairs(io);
            const label = io.i2sIn!.maxPairs > 1 ? `Serial data ${pair + 1}` : "Serial data";
            return (
              <Row
                key={pair}
                title={active ? label : `${label} (unused)`}
                hint={`Input channels ${pair * 2 + 1}–${pair * 2 + 2}`}
              >
                <PinSelect
                  io={io}
                  value={pin}
                  self={[pair === 0 ? "I2S data in" : `I2S data in ${pair + 1}`]}
                  disabled={off}
                  onPick={(p) => runIo(`I2S data ${pair + 1} on GPIO ${p}`, (ops) => ops.setIn(REQ.SET_I2S_RX_PIN, (pair << 8) | p), (x) =>
                      x.i2sIn ? { ...x, i2sIn: { ...x.i2sIn, rxPins: x.i2sIn.rxPins.map((q, i) => (i === pair ? p : q)) } } : x,
                    )}
                />
              </Row>
            );
          })
        : null}

      {outI2s || i2sInActive(io) ? (
        <div className="settings-wiring">
          <b>Wiring</b>
          {io.slotTypes.map((t, slot) =>
            t === 1 ? <span key={slot}>DAC DIN / DATA ← GPIO {io.outPins[slot]} ({slotName(slot)})</span> : null,
          )}
          {i2sInActive(io) && io.i2sIn
            ? io.i2sIn.rxPins.slice(0, activePairs(io)).map((p, i) => <span key={`rx${i}`}>Source DOUT → GPIO {p} (input {i * 2 + 1}–{i * 2 + 2})</span>)
            : null}
          <span>
            BCK / BCLK ↔ GPIO {slave && io.clockPinMode === 1 ? io.slaveBckPin : io.bckPin}
            {slave ? " (from the external master)" : ""}
          </span>
          <span>LRCK / WS ↔ GPIO {(slave && io.clockPinMode === 1 ? io.slaveBckPin! : io.bckPin) + 1}</span>
          {io.mckEnabled && !slave ? <span>MCLK / SCK ← GPIO {io.mckPin}</span> : null}
          <span>GND ↔ GND</span>
        </div>
      ) : null}
    </>
  );

  const highRate = (io.rate?.currentHz ?? 0) >= 96000;
  const mckPage = (
    <>
      {io.rate && io.i2sIn ? (
        <Row title="Default sample rate" hint={slave ? "Detected from the external master in slave mode" : "Used when the DSPi is the I2S clock master"}>
          <Seg
            value={io.rate.selectedHz}
            options={RATES.map((hz) => ({ value: hz, label: hz === 44100 ? "44.1 kHz" : `${hz / 1000} kHz` }))}
            disabled={off || slave}
            onPick={(hz) => runIo(`Sample rate ${hz / 1000} kHz`, (ops) => ops.setOut(REQ.SET_INPUT_RATE, u32(hz)), (x) => (x.rate ? { ...x, rate: { ...x.rate, selectedHz: hz } } : x))}
          />
        </Row>
      ) : null}
      {io.rate?.currentHz ? <p className="settings-hint">Running at {(io.rate.currentHz / 1000).toFixed(1)} kHz now.</p> : null}
      <Row title="Master clock (MCK)" hint="Clock reference for external DACs: sample rate × multiplier">
        <Seg
          value={io.mckEnabled ? 1 : 0}
          options={[
            { value: 0, label: "Off" },
            { value: 1, label: "On" },
          ]}
          disabled={off || slave}
          onPick={(v) => runIo(`MCK ${v ? "on" : "off"}`, (ops) => ops.setIn(REQ.SET_MCK_ENABLE, v), (x) => ({ ...x, mckEnabled: v === 1 }))}
        />
      </Row>
      <Row title="MCK pin" hint={io.mckEnabled ? "Turn MCK off to change its pin" : "Pin on which MCK is generated"}>
        <PinSelect
          io={io}
          value={io.mckPin}
          self={["MCK"]}
          disabled={off || io.mckEnabled || slave}
          onPick={(p) => runIo(`MCK on GPIO ${p}`, (ops) => ops.setIn(REQ.SET_MCK_PIN, p), (x) => ({ ...x, mckPin: p }))}
        />
      </Row>
      <Row
        title="MCK multiplier"
        hint={highRate ? `Locked to 128× at ${((io.rate?.currentHz ?? 0) / 1000).toFixed(1)} kHz` : "Use 256× for DACs that need a higher MCK"}
      >
        <Seg
          value={io.mckMult}
          options={[
            { value: 128, label: "128×" },
            { value: 256, label: "256×" },
          ]}
          disabled={off || highRate || slave}
          onPick={(m) => runIo(`MCK ${m}×`, (ops) => ops.setIn(REQ.SET_MCK_MULT, m === 256 ? 1 : 0), (x) => ({ ...x, mckMult: m }))}
        />
      </Row>
    </>
  );

  const outName = (o: number, n: number) => (o === n - 1 ? "Sub" : (["Out L", "Out R"][o] ?? `Out ${o + 1}`));
  const outputsPage = (
    <>
      {io.outEnabled ? (
        <>
          <div className="settings-io-head">Enabled</div>
          {io.outEnabled.map((en, o) => (
            <Row key={`en${o}`} title={outName(o, io.outEnabled!.length)} hint={en ? undefined : "Disabled: this output sends silence"}>
              <Seg
                value={en ? 1 : 0}
                options={[
                  { value: 0, label: "Off" },
                  { value: 1, label: "On" },
                ]}
                disabled={off}
                onPick={(v) =>
                  runIo(`${outName(o, io.outEnabled!.length)} ${v ? "enabled" : "disabled"}`, (ops) =>
                    ops.setOut(REQ.SET_OUTPUT_ENABLE, new Uint8Array([v]), o),
                    (x) => (x.outEnabled ? { ...x, outEnabled: x.outEnabled.map((e, i) => (i === o ? v === 1 : e)) } : x),
                  )
                }
              />
            </Row>
          ))}
          <div className="settings-io-head">Pins</div>
        </>
      ) : null}
      <p className="settings-hint">The GPIO each output sends on. Out pairs carry S/PDIF or I2S data (set on the I2S tab); the Sub is PDM.</p>
      {io.outPins.map((pin, i) => (
        <Row
          key={i}
          title={pinName(io, i)}
          hint={i < io.slotTypes.length ? (io.slotTypes[i] === 1 ? "I2S data" : "S/PDIF") : "PDM"}
        >
          <PinSelect
            io={io}
            value={pin}
            self={[pinName(io, i)]}
            disabled={off}
            onPick={(p) => runIo(`${pinName(io, i)} on GPIO ${p}`, (ops) => ops.setIn(REQ.SET_OUTPUT_PIN, (p << 8) | i), (x) => ({
              ...x,
              outPins: x.outPins.map((q, j) => (j === i ? p : q)),
            }))}
          />
        </Row>
      ))}
    </>
  );

  return (
    <section className={`settings-io ${busy ? "busy" : ""}`}>
      {tab === "i2s" ? i2sPage : tab === "mck" ? mckPage : outputsPage}
      <button type="button" className="settings-io-save" disabled={busy} onClick={() => void saveIoConfig()}>
        Keep this setup after power-off
      </button>
      <p className="settings-hint small">Changes apply at once; this button stores them on the DSPi so they survive a reboot.</p>
    </section>
  );
}
