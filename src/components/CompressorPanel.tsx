import { useDeviceStore } from "../store/deviceStore";
import { clamp } from "../lib/scales";
import { SectionHeader } from "./SectionHeader";
import { ValueBox } from "./ValueBox";
import { useStage } from "../lib/stage";
import { panelName } from "../lib/opcodes";
import "./CompressorPanel.css";

/** Meter scales printed inside the IN / OUT / GR bars, evenly spaced from the top of
 *  each bar to its bottom (stage y). The live level is placed on the same scale. */
const LEVEL_TICKS: Array<[string, number]> = [
  ["10", 802.0],
  ["5", 825.25],
  ["0", 848.5],
  ["5", 871.75],
  ["10", 895.0],
  ["20", 918.25],
  ["30", 941.5],
  ["40", 964.75],
  ["50", 988.0],
];
const GR_TICKS: Array<[string, number]> = [
  ["0", 802.0],
  ["5", 825.25],
  ["10", 848.5],
  ["15", 871.75],
  ["20", 895.0],
  ["25", 918.25],
  ["30", 941.5],
  ["35", 964.75],
  ["40", 988.0],
];
const METER_TOP = 794;
const METER_H = 202;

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

      <LevelMeter left={664} ticks={LEVEL_TICKS} />
      <LevelMeter left={959} ticks={GR_TICKS} />
      <LevelMeter left={994} ticks={LEVEL_TICKS} />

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

/** A fully coloured scale bar with its numbers (Figma). */
function LevelMeter(props: { left: number; ticks: Array<[string, number]> }) {
  return (
    <div className="cmp-meter" style={{ left: props.left, height: METER_H }}>
      <div className="cmp-meter-fill" />
      {props.ticks.map(([t, ty], i) => (
        <span key={i} style={{ top: ty - METER_TOP }}>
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
