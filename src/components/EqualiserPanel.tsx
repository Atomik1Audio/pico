import { useMemo, useRef, useState, type PointerEvent } from "react";
import { FILTER, FILTER_SHORT, panelName } from "../lib/opcodes";
import { isFlat, responseDb, UI_BAND_LABELS, UI_BANDS } from "../lib/peqMath";
import {
  EQ_H_LINES,
  EQ_V_DASHED,
  EQ_V_SOLID,
  EQ_X_LABELS,
  EQ_DB_RANGE,
  EQ_FRAME,
  EQ_ZERO_Y,
  EQ_Y_LABELS,
  eqDbToY,
  eqFreqToX,
  eqXToFreq,
  eqYToDb,
  clamp,
} from "../lib/scales";
import { capture } from "../lib/pointer";
import { useDeviceStore } from "../store/deviceStore";
import { useStage } from "../lib/stage";
import { SectionHeader } from "./SectionHeader";
import { ValueBox } from "./ValueBox";
import { FilterMenu } from "./FilterMenu";
import "./EqualiserPanel.css";

/** Graph frame and band grid geometry from Figma. */
const G = EQ_FRAME;
/** Six evenly spaced 100-px columns from x 663 to 1407 (Figma's spacing, evened out). */
const BAND_LEFT = Array.from({ length: 6 }, (_, i) => 663 + i * 128.8);
const BAND_TITLE_X = BAND_LEFT.map((x) => x + 50);
const ROW_TOP = [467, 540.5, 618.5];

/** Whole hertz from 100 Hz up; below that one decimal, but only when there is one. */
const fmtFreq = (f: number) => (f >= 100 || Number.isInteger(Math.round(f * 10) / 10) ? String(Math.round(f)) : f.toFixed(1));

export function EqualiserPanel() {
  const strip = useDeviceStore((s) => s.strips.find((x) => x.id === s.selectedStripId) ?? s.strips[0]);
  const setBand = useDeviceStore((s) => s.setBand);
  const setEqOn = useDeviceStore((s) => s.setEqOn);
  const resetEq = useDeviceStore((s) => s.resetEq);
  const { k, rx, rbox } = useStage();
  /** Figma graph x → x inside the (stretched) svg. */
  const gx = (x: number) => (x - G.left) * k;

  const curve = useMemo(() => {
    if (!strip.eqOn || isFlat(strip.bands)) return null;
    const xs: number[] = [];
    const step = 2 / k;
    for (let x = G.left + step / 2; x <= G.right - step / 2; x += step) xs.push(x);
    const db = responseDb(strip.bands, xs.map(eqXToFreq));
    return xs
      .map((x, i) => `${i ? "L" : "M"}${((x - G.left) * k).toFixed(1)} ${Math.min(Math.max(eqDbToY(db[i]) - G.top, 1), G.bottom - G.top - 1).toFixed(1)}`)
      .join(" ");
  }, [strip.bands, strip.eqOn, k]);

  const svgRef = useRef<SVGSVGElement>(null);
  const dragBand = useRef<number | null>(null);
  /** Band whose value readout is shown (hovered or being dragged). */
  const [active, setActive] = useState<number | null>(null);
  const hasGain = (t: number) => t === FILTER.Peaking || t === FILTER.LowShelf || t === FILTER.HighShelf;
  const onDotMove = (e: PointerEvent) => {
    const i = dragBand.current;
    const el = svgRef.current;
    if (i == null || !el) return;
    const r = el.getBoundingClientRect();
    const sx = r.width / ((G.right - G.left) * k); // screen px per svg unit
    const x = G.left + (e.clientX - r.left) / sx / k;
    const y = G.top + (e.clientY - r.top) / sx;
    const b = strip.bands[i];
    const patch: { freq: number; gainDb?: number } = { freq: Math.round(clamp(eqXToFreq(x), 20, 20000)) };
    if (hasGain(b.type)) patch.gainDb = Math.round(clamp(eqYToDb(y), -EQ_DB_RANGE, EQ_DB_RANGE) * 10) / 10;
    setBand(strip.id, i, patch);
  };

  const onDotWheel = (i: number, deltaY: number) => {
    const b = strip.bands[i];
    if (!hasGain(b.type)) return;
    setBand(strip.id, i, { gainDb: Math.round(clamp(b.gainDb - deltaY * 0.02, -EQ_DB_RANGE, EQ_DB_RANGE) * 10) / 10 });
  };
  const uiBands = strip.bands.slice(0, UI_BANDS);

  const w = (G.right - G.left) * k;
  const h = G.bottom - G.top;

  return (
    <>
      <SectionHeader
        top={78}
        title={`${panelName(strip.label)} / Equaliser`}
        on={strip.eqOn}
        onToggle={() => setEqOn(strip.id, !strip.eqOn)}
        onReset={() => resetEq(strip.id)}
        resetTitle="Reset all bands"
        toggleTitle="Bypass / enable this equaliser"
      />

      {EQ_Y_LABELS.map(([t, y]) => (
        <span key={t} className="eq-ylabel" style={{ top: y, left: rx(685) }}>
          {t}
        </span>
      ))}

      <svg ref={svgRef} className={`eq-graph ${curve ? "has-curve" : ""}`} onPointerMove={onDotMove} onPointerUp={() => (dragBand.current = null)} onLostPointerCapture={() => {
          dragBand.current = null;
          setActive(null);
        }} style={{ left: rx(G.left), top: G.top }} width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <defs>
          <clipPath id="eqClip">
            <rect x="0.75" y="0.75" width={w - 1.5} height={h - 1.5} rx="12" />
          </clipPath>
        </defs>
        <g clipPath="url(#eqClip)">
          {EQ_H_LINES.map((y) => (
            <line key={y} x1={0} x2={w} y1={y - G.top} y2={y - G.top} className={y === EQ_ZERO_Y ? "grid zero" : "grid"} />
          ))}
          {EQ_V_DASHED.map((x) => (
            <line key={x} y1={0} y2={h} x1={gx(x)} x2={gx(x)} className="grid dashed" />
          ))}
          {EQ_V_SOLID.map((x) => (
            <line key={x} y1={0} y2={h} x1={gx(x)} x2={gx(x)} className="grid" />
          ))}
          {curve ? (
            <>
              <path d={`${curve} L${w - 1} ${EQ_ZERO_Y - G.top} L1 ${EQ_ZERO_Y - G.top} Z`} className="eq-area" />
              <path d={curve} className="eq-curve" />
            </>
          ) : null}
        </g>
        <rect x="0.75" y="0.75" width={w - 1.5} height={h - 1.5} rx="12" className="frame" />
        {/* Handles sit outside the clip so they are never cut off at the edges. Gain bands
            sit at their own gain (what a vertical drag sets); cut / notch / all-pass bands,
            which have no gain, sit on the 0 dB line so they are always easy to find. */}
        {uiBands.map((b, i) => {
          if (!strip.eqOn || b.bypass || b.type === FILTER.Flat || b.freq < 20 || b.freq > 20000) return null;
          const cx = gx(eqFreqToX(b.freq));
          const cy = clamp((hasGain(b.type) ? eqDbToY(b.gainDb) : EQ_ZERO_Y) - G.top, 7, h - 7);
          return (
            <g key={i}>
              <circle className="eq-dot" cx={cx} cy={cy} r={5} />
              <circle
                className="eq-dot-hit"
                cx={cx}
                cy={cy}
                r={11}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => dragBand.current === null && setActive(null)}
                onPointerDown={(e) => {
                  if (e.currentTarget.ownerSVGElement) capture(e.currentTarget.ownerSVGElement, e.pointerId);
                  dragBand.current = i;
                  setActive(i);
                }}
                onWheel={(e) => onDotWheel(i, e.deltaY)}
              >
                <title>{`${UI_BAND_LABELS[i]} — drag to move${hasGain(b.type) ? ", scroll for gain" : ""}`}</title>
              </circle>
            </g>
          );
        })}
        {active !== null && uiBands[active] && strip.eqOn ? (() => {
          const b = uiBands[active];
          const cx = gx(eqFreqToX(b.freq));
          const cy = clamp((hasGain(b.type) ? eqDbToY(b.gainDb) : EQ_ZERO_Y) - G.top, 7, h - 7);
          const text = `${UI_BAND_LABELS[active]}  ${fmtFreq(b.freq)} Hz${hasGain(b.type) ? `  ${b.gainDb > 0 ? "+" : ""}${b.gainDb.toFixed(1)} dB` : ""}`;
          const above = cy > 24;
          const anchor = cx > w - 90 ? "end" : cx < 90 ? "start" : "middle";
          return (
            <text className="eq-readout" x={cx} y={above ? cy - 12 : cy + 20} textAnchor={anchor}>
              {text}
            </text>
          );
        })() : null}
      </svg>

      {EQ_X_LABELS.map(([t, x, anchor]) => (
        <span key={t} className={`eq-xlabel ${anchor}`} style={{ left: anchor === "start" ? rx(x) : x === G.right ? rx(G.left) + w : rx(x) }}>
          {t}
        </span>
      ))}

      {uiBands.map((band, i) => {
        const left = rbox(BAND_LEFT[i], 100);
        const isCut = band.type === FILTER.LowPass || band.type === FILTER.HighPass;
        const short = FILTER_SHORT[band.type] ?? "Off";
        return (
          <div key={UI_BAND_LABELS[i]} className={`eq-band ${band.bypass ? "is-bypassed" : ""}`}>
            <span className="eq-band-title" style={{ left: rx(BAND_TITLE_X[i]) }}>
              {UI_BAND_LABELS[i]}
            </span>
            <FilterMenu
              value={band.type}
              text={short}
              isCut={isCut}
              label={`${UI_BAND_LABELS[i]} filter type`}
              style={{ left, top: ROW_TOP[0] }}
              // A placeholder Q (Figma's 0.13) spans ~8 octaves; a new type starts at Q 0.707.
              onChange={(v) => setBand(strip.id, i, band.Q < 0.3 ? { type: v, Q: 0.707 } : { type: v })}
            />
            <ValueBox
              className="field"
              style={{ left, top: ROW_TOP[1] }}
              title="Drag or scroll to change · double-click to type"
              numeric={{ value: band.Q, min: 0.1, max: 20, log: true, step: 0.01, onChange: (v) => setBand(strip.id, i, { Q: v }) }}
            >
              <span>
                <span className="field-key">Q: </span>
                {band.Q.toFixed(2)}
              </span>
            </ValueBox>
            <ValueBox
              className="field"
              style={{ left, top: ROW_TOP[2] }}
              title={
                hasGain(band.type)
                  ? `Gain ${band.gainDb > 0 ? "+" : ""}${band.gainDb.toFixed(1)} dB — drag the band's dot on the graph (or scroll on it) to change gain`
                  : "Drag or scroll to change · double-click to type"
              }
              numeric={{
                value: band.freq,
                min: 20,
                max: 20000,
                log: true,
                travel: 300,
                onChange: (v) => setBand(strip.id, i, { freq: Math.round(v) }),
              }}
            >
              <span>
                <span className="field-key">f: </span>
                {fmtFreq(band.freq)}
              </span>
            </ValueBox>
          </div>
        );
      })}
    </>
  );
}
