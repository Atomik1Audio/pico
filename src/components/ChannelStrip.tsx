import { useRef } from "react";
import type { ChannelStrip as Strip } from "../store/deviceStore";
import { padCrosspoint, ROUTE_PADS, useDeviceStore, xpKey } from "../store/deviceStore";
import { isFlat } from "../lib/peqMath";
import {
  clamp,
  FADER_LABELS,
  FADER_MAX_DB,
  FADER_MIN_DB,
  FADER_TICKS,
  faderDbToY,
  faderYToDb,
  meterDbfsToY,
} from "../lib/scales";
import { capture } from "../lib/pointer";
import { ValueBox } from "./ValueBox";
import "./ChannelStrip.css";

type Props = { strip: Strip; left: number; linked?: boolean };

/** One channel column. `left` is the x of its 100-px boxes; children use stage y. */
export function ChannelStrip({ strip, left, linked }: Props) {
  const selectStrip = useDeviceStore((s) => s.selectStrip);
  const setGain = useDeviceStore((s) => s.setGain);
  const setMute = useDeviceStore((s) => s.setMute);
  const setDelay = useDeviceStore((s) => s.setDelay);
  const toggleDelay = useDeviceStore((s) => s.toggleDelay);
  const togglePolarity = useDeviceStore((s) => s.togglePolarity);
  const toggleRoute = useDeviceStore((s) => s.toggleRoute);
  const matrix = useDeviceStore((s) => s.matrix);
  const numIn = useDeviceStore((s) => s.numIn);
  const numOut = useDeviceStore((s) => s.numOut);
  const maxDelayMs = useDeviceStore((s) => s.maxDelayMs);
  const mode = useDeviceStore((s) => s.mode);

  const eqActive = strip.eqOn && !isFlat(strip.bands);
  const peqOn = mode === "mock" ? strip.eqOn : eqActive;
  const limOn = strip.limiter.enabled;

  return (
    <article className="strip" style={{ left }} onPointerDown={() => selectStrip(strip.id)}>
      <div className="strip-num">{strip.number}</div>
      <div className="strip-name">{strip.label}</div>
      {linked ? <span className="link-dot" title="Linked" /> : null}

      {Array.from({ length: ROUTE_PADS }, (_, pad) => {
        if (strip.kind === "output")
          return (
            <span key={pad} className="route" style={{ left: -10.5 + (119 / 3) * pad }}>
              {pad + 1}
            </span>
          );
        const [i, o] = padCrosspoint(strip, pad, numOut);
        const exists = i < numIn && o < numOut;
        const on = exists && !!matrix[xpKey(i, o)]?.enabled;
        const who = `to ${["Out L", "Out R", "Sub"][pad]}`;
        return (
          <button
            key={pad}
            type="button"
            className={`route ${on ? "on" : ""}`}
            style={{ left: -10.5 + (119 / 3) * pad }}
            disabled={!exists}
            title={exists ? `${on ? "Routed" : "Route"} ${who}` : "Not available on this device"}
            onClick={() => toggleRoute(strip.id, pad)}
          >
            {pad + 1}
          </button>
        );
      })}

      <span className="mod-label" style={{ top: 243 }}>PEQ</span>
      <PeqThumb on={peqOn} />

      <span className="mod-label" style={{ top: 365.5 }}>Comp/ Lim</span>
      <CompThumb on={limOn} grDb={strip.grDb} />

      <span className="mod-label" style={{ top: 487 }}>Delay</span>
      <ValueBox
        className={`ctl-box delay ${strip.delayOn ? "on" : ""}`}
        title={
          strip.kind === "output"
            ? `Click: on/off · drag, scroll or double-click: time${mode === "mock" ? "" : ` (up to ${maxDelayMs} ms)`}`
            : "Inputs have no delay in the DSPi firmware (display only)"
        }
        onClick={() => toggleDelay(strip.id)}
        numeric={{
          value: strip.delayMs,
          min: 0,
          max: mode === "mock" ? 100 : maxDelayMs,
          step: 0.1,
          onChange: (v) => setDelay(strip.id, v),
        }}
      >
        +{fmtMs(strip.delayMs)}ms
      </ValueBox>

      <span className="mod-label" style={{ top: 591 }}>Polarity</span>
      <ValueBox
        className={`ctl-box polarity ${strip.polarityInvert ? "on" : ""}`}
        onClick={() => togglePolarity(strip.id)}
      >
        {strip.polarityInvert ? "Inverted" : "Normal"}
      </ValueBox>

      <div className="fader-scale">
        {FADER_LABELS.map((t, i) => (
          <span key={i} style={{ top: FADER_TICKS[i][1] }}>
            {t}
          </span>
        ))}
      </div>
      <ChannelMeter dbfs={strip.meterDb} />
      <Fader value={strip.gainDb} onChange={(db) => setGain(strip.id, db)} label={strip.label} />

      <button
        type="button"
        className={`mute-btn ${strip.mute ? "on" : ""}`}
        onClick={() => setMute(strip.id, !strip.mute)}
      >
        MUTE
      </button>
    </article>
  );
}

/** Module icon from the Figma export (Group 690). Bright = in use, dim = bypassed. */
function PeqThumb({ on }: { on: boolean }) {
  return (
    <svg className={`peq-thumb ${on ? "on" : ""}`} width="100" height="76" viewBox="0 0 99.9997 75.9155">
      <defs>
        <linearGradient id="peqFill" x1="49" y1="75" x2="49" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0.064" stopColor="#212529" stopOpacity="0.38" />
          <stop offset="0.8" stopColor="white" stopOpacity="0.26" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="98.9997" height="74.9155" rx="3.5" className="frame" />
      <path
        className="curve"
        d="M1 41.5507C1 41.5507 9.74326 29.0062 18 26.923C29.9946 23.8968 34.5 41.5546 46.5 41.5507C58.5 41.5468 66.4667 46.9495 77.5 41.5507C80.6133 40.0273 82.0447 37.9139 85 36.673C91.4809 33.9517 99 35.0477 99 35.0477V72.4316L96.5 75.1404H3.5L1 72.4316V41.5507Z"
      />
    </svg>
  );
}

/** Group 613 (compressor curve) + the small gain-reduction bar and its scale. */
function CompThumb({ on, grDb }: { on: boolean; grDb: number }) {
  // The bar spans 0 … -12 dB over 77.5 px.
  const grPx = clamp((-grDb / 12) * 77.5, 0, 77.5);
  return (
    <>
      <svg className={`comp-thumb ${on ? "on" : ""}`} width="67" height="78" viewBox="0 0 67 78.0141">
        <defs>
          <linearGradient id="compFillOn" x1="66" y1="76.93" x2="27" y2="9.65" gradientUnits="userSpaceOnUse">
            <stop offset="0.092" stopColor="#212529" stopOpacity="0.2" />
            <stop offset="1" stopColor="white" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        <rect x="0.25" y="0.25" width="66.5" height="77.5141" rx="3.75" className="frame" />
        <path className="line" d="M65.73 9.73 L41.99 25.17 M42.21 24.92 L10 76.74" />
        {on ? <path d="M66.5 10.2933L43 25.4627L10 76.9304H65.5L66.5 10.2933Z" fill="url(#compFillOn)" /> : null}
      </svg>
      <div className={`gr-mini ${on ? "on" : ""}`}>
        <div className="gr-mini-fill" style={{ height: grPx }} />
      </div>
      <div className="gr-mini-scale">
        {[
          ["0", 393],
          ["-3", 408],
          ["-6", 422],
          ["-10", 441.5],
          ["-12", 463],
        ].map(([t, y]) => (
          <span key={t} style={{ top: Number(y) }}>
            {t}
          </span>
        ))}
      </div>
    </>
  );
}

function ChannelMeter({ dbfs }: { dbfs: number }) {
  const top = meterDbfsToY(dbfs);
  return (
    <div className="ch-meter">
      <div className="ch-meter-fill ghost" />
      <div className="ch-meter-fill" style={{ clipPath: `inset(${Math.max(0, top - 715)}px 0 0 0 round 6px 6px 0 0)` }} />
    </div>
  );
}

const fmtMs = (ms: number) => (ms < 10 && Math.abs(ms - Math.round(ms)) >= 0.05 ? ms.toFixed(1) : String(Math.round(ms)));

function Fader({ value, onChange, label }: { value: number; onChange: (db: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const grab = useRef<{ offset: number } | null>(null);
  const y = faderDbToY(clamp(value, FADER_MIN_DB, FADER_MAX_DB));

  /** Pointer y in stage coordinates (the stage is CSS-scaled). */
  const stageY = (clientY: number) => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    const scale = r.height / el.offsetHeight;
    return 701 + (clientY - r.top) / scale;
  };
  const setFromY = (sy: number) => {
    const db = faderYToDb(clamp(sy, 711.5, 910.5));
    onChange(Math.round(db * 10) / 10);
  };

  return (
    <div
      ref={ref}
      className="fader"
      role="slider"
      aria-label={`${label} gain`}
      aria-valuemin={FADER_MIN_DB}
      aria-valuemax={FADER_MAX_DB}
      aria-valuenow={value}
      aria-valuetext={value <= FADER_MIN_DB ? "off" : `${value.toFixed(1)} dB`}
      tabIndex={0}
      title={`${value <= FADER_MIN_DB ? "−∞" : `${value > 0 ? "+" : ""}${value.toFixed(1)}`} dB · double-click for 0 dB`}
      onPointerDown={(e) => {
        capture(e.currentTarget, e.pointerId);
        const sy = stageY(e.clientY);
        // Grabbing the knob keeps its offset; clicking the track jumps there.
        grab.current = { offset: Math.abs(sy - y) <= 14 ? sy - y : 0 };
        if (!grab.current.offset && Math.abs(sy - y) > 14) setFromY(sy);
      }}
      onPointerMove={(e) => grab.current && setFromY(stageY(e.clientY) - grab.current.offset)}
      onPointerUp={() => (grab.current = null)}
      onPointerCancel={() => (grab.current = null)}
      onLostPointerCapture={() => (grab.current = null)}
      onDoubleClick={() => onChange(0)}
      onWheel={(e) => onChange(clamp(Math.round((value - e.deltaY * 0.02) * 10) / 10, FADER_MIN_DB, FADER_MAX_DB))}
      onKeyDown={(e) => {
        const d = e.key === "ArrowUp" ? 0.5 : e.key === "ArrowDown" ? -0.5 : 0;
        if (d) onChange(clamp(value + (e.shiftKey ? d / 5 : d), FADER_MIN_DB, FADER_MAX_DB));
      }}
    >
      <div className="fader-line" />
      <div className="fader-thumb" style={{ top: y - 701 - 13.5 }} />
    </div>
  );
}
