import { useDeviceStore } from "../store/deviceStore";
import { clamp } from "../lib/scales";
import { SectionHeader } from "./SectionHeader";
import { ValueBox } from "./ValueBox";
import { useStage } from "../lib/stage";
import { panelName } from "../lib/opcodes";
import "./CompressorPanel.css";

/** Meter scales printed inside the IN / OUT / GR bars (Figma). */
const LEVEL_TICKS: Array<[string, number]> = [
  ["10", 798],
  ["5", 822.5],
  ["0", 847],
  ["5", 874.5],
  ["10", 899.5],
  ["20", 929],
  ["30", 950.5],
  ["40", 971.5],
  ["00", 992],
];
const GR_TICKS: Array<[string, number]> = [
  ["0", 798.5],
  ["5", 825.5],
  ["10", 851],
  ["20", 880.5],
  ["30", 901.5],
  ["40", 923],
];
const METER_TOP = 794;
const METER_H = 202;

/** dB (+10 … -60 on the printed scale) → px from the meter top. */
function levelPx(db: number) {
  const t = LEVEL_TICKS.map(([s, y], i) => [i === 8 ? -60 : (i < 3 ? 1 : -1) * Number(s), y] as [number, number]);
  if (db >= t[0][0]) return t[0][1] - METER_TOP - 4;
  for (let i = 1; i < t.length; i++) {
    if (db >= t[i][0]) {
      const [d0, y0] = t[i - 1];
      const [d1, y1] = t[i];
      return y0 + ((db - d0) / (d1 - d0)) * (y1 - y0) - METER_TOP;
    }
  }
  return METER_H;
}
function grPx(grDb: number) {
  const r = -grDb;
  if (r <= 0) return 0;
  const t: Array<[number, number]> = GR_TICKS.map(([s, y]) => [Number(s), y]);
  for (let i = 1; i < t.length; i++) {
    if (r <= t[i][0]) {
      const [d0, y0] = t[i - 1];
      const [d1, y1] = t[i];
      return y0 + ((r - d0) / (d1 - d0)) * (y1 - y0) - METER_TOP;
    }
  }
  return METER_H;
}

export function CompressorPanel() {
  const strip = useDeviceStore((s) => s.strips.find((x) => x.id === s.selectedStripId) ?? s.strips[0]);
  const setLimiter = useDeviceStore((s) => s.setLimiter);
  const resetLimiter = useDeviceStore((s) => s.resetLimiter);
  const { rbox } = useStage();
  // The value boxes sit exactly under the Equaliser's Band 3 / Band 4 / HC columns.
  const col = (i: 0 | 1 | 2) => rbox(663 + (3 + i) * 128.8, 100);
  const L = strip.limiter;
  const hw = strip.kind === "output";
  const uiOnly = "Display only — the DSPi firmware has a brickwall output limiter, not a full compressor";

  // Meters: the strip peak is post-limiter; IN adds the gain reduction back.
  const outDb = strip.meterDb + 10;
  const inDb = strip.meterDb - strip.grDb + 10;

  return (
    <>
      <SectionHeader
        top={716}
        title={`${panelName(strip.label)} / Compressor`}
        accent
        on={L.enabled}
        onToggle={() => setLimiter(strip.id, { enabled: !L.enabled })}
        onReset={() => resetLimiter(strip.id)}
        resetTitle="Reset compressor settings"
        toggleTitle={hw ? "Enable / bypass the output limiter" : "Inputs have no limiter in the firmware (display only)"}
      />

      <span className="cmp-meter-label" style={{ left: 663.5 }}>IN</span>
      <span className="cmp-meter-label" style={{ left: 956 }}>GR</span>
      <span className="cmp-meter-label" style={{ left: 988 }}>OUT</span>

      <LevelMeter left={664} fromTop={levelPx(inDb)} ticks={LEVEL_TICKS} />
      <LevelMeter left={959} fromTop={0} toBottom={METER_H - grPx(strip.grDb)} ticks={GR_TICKS} gr />
      <LevelMeter left={994} fromTop={levelPx(outDb)} ticks={LEVEL_TICKS} />

      <TransferCurve left={688} thresholdDb={L.thresholdDb} ratio={L.ratio} on={L.enabled} />

      <Field
        label="Threshold"
        left={col(0)}
        row={0}
        text={`${L.thresholdDb.toFixed(1)}dB`}
        title={hw ? "Limiter threshold (−30 … 0 dB)" : uiOnly}
        numeric={{ value: L.thresholdDb, min: -30, max: 0, step: 0.1, onChange: (v) => setLimiter(strip.id, { thresholdDb: v }) }}
      />
      <Field
        label="Attack"
        left={col(1)}
        row={0}
        text={`${Number(L.attackMs.toFixed(1))}ms`}
        title={uiOnly}
        numeric={{ value: L.attackMs, min: 0.1, max: 200, log: true, step: 0.1, onChange: (v) => setLimiter(strip.id, { attackMs: v }) }}
      />
      <Field
        label="Make up Gain"
        left={col(2)}
        row={0}
        text={`${L.makeupDb.toFixed(1)}dB`}
        title={uiOnly}
        numeric={{ value: L.makeupDb, min: 0, max: 24, step: 0.1, onChange: (v) => setLimiter(strip.id, { makeupDb: v }) }}
      />
      <Field
        label="Ratio"
        left={col(0)}
        row={1}
        text={`${Number(L.ratio.toFixed(1))}`}
        title={uiOnly}
        numeric={{ value: L.ratio, min: 1, max: 20, log: true, step: 0.1, onChange: (v) => setLimiter(strip.id, { ratio: v }) }}
      />
      <Field
        label="Release"
        left={col(1)}
        row={1}
        text={`${Math.round(L.releaseMs)}ms`}
        title={hw ? "Limiter release (10 … 1000 ms)" : uiOnly}
        numeric={{ value: L.releaseMs, min: 10, max: 1000, log: true, step: 1, onChange: (v) => setLimiter(strip.id, { releaseMs: v }) }}
      />
      <Field
        label="Knee"
        left={col(2)}
        row={1}
        text={L.knee}
        title={`Click to switch soft / hard · ${uiOnly}`}
        onClick={() => setLimiter(strip.id, { knee: L.knee === "soft" ? "hard" : "soft" })}
      />
    </>
  );
}

function Field(props: {
  label: string;
  left: number;
  row: 0 | 1;
  text: string;
  title: string;
  numeric?: Parameters<typeof ValueBox>[0]["numeric"];
  onClick?: () => void;
}) {
  const labelTop = props.row === 0 ? 790 : 902.5;
  const boxTop = props.row === 0 ? 816 : 928.5;
  return (
    <>
      <span className="cmp-label" style={{ left: props.left, top: labelTop }}>
        {props.label}
      </span>
      <ValueBox
        className="field cmp-field"
        style={{ left: props.left, top: boxTop }}
        title={props.title}
        numeric={props.numeric}
        onClick={props.onClick}
      >
        {props.text}
      </ValueBox>
    </>
  );
}

function LevelMeter(props: {
  left: number;
  fromTop: number;
  toBottom?: number;
  ticks: Array<[string, number]>;
  gr?: boolean;
}) {
  const top = clamp(props.fromTop, 0, METER_H);
  const bottom = clamp(props.toBottom ?? 0, 0, METER_H);
  return (
    <div className={`cmp-meter ${props.gr ? "gr" : ""}`} style={{ left: props.left }}>
      <div className="cmp-meter-fill ghost" />
      <div className="cmp-meter-fill" style={{ clipPath: `inset(${top}px 0 ${bottom}px 0 round 7px 7px 0 0)` }} />
      {props.ticks.map(([t, y], i) => (
        <span key={i} style={{ top: y - METER_TOP }}>
          {t}
        </span>
      ))}
    </div>
  );
}

/** Group 613 at 256×227, drawn from the actual threshold and ratio. */
function TransferCurve({ left, thresholdDb, ratio, on }: { left: number; thresholdDb: number; ratio: number; on: boolean }) {
  // Figma's knee sits at (160.7, 70.5) for 0 dB / 3.1:1; the input axis spans 60 dB.
  const W = 256, H = 227.541;
  const x0 = 35.5, y0 = 224.2; // curve start (bottom-left)
  const kneeX = clamp(160.7 + (thresholdDb / 60) * (160.7 - x0), x0 + 4, 250);
  const slope = (y0 - 70.5) / (160.7 - x0);
  const kneeY = y0 - (kneeX - x0) * slope;
  const endX = 252.3;
  // 1.2205 calibrates the drawn slope so 3.1:1 lands exactly on Figma's end point (252.3, 26.2).
  const endY = Math.max(2, kneeY - ((endX - kneeX) * slope * 1.2205) / Math.max(ratio, 1));
  return (
    <svg className={`cmp-curve ${on ? "on" : ""}`} style={{ left }} width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      <defs>
        <linearGradient id="cmpFill" x1="252.2" y1="224.4" x2="155.2" y2="5.1" gradientUnits="userSpaceOnUse">
          <stop offset="0.092" stopColor="#212529" stopOpacity="0.2" />
          <stop offset="1" stopColor="white" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <rect x="0.25" y="0.25" width="255.5" height="227.041" rx="3.75" className="frame" />
      <path
        d={`M${endX + 1.8} ${endY + 3.8} L${kneeX + 3.6} ${kneeY + 3.8} L38.2 224.4 L250.3 224.4 Z`}
        fill="url(#cmpFill)"
      />
      <path d={`M${x0} ${y0} L${kneeX} ${kneeY} L${endX} ${endY}`} className="line" />
    </svg>
  );
}
