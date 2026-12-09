import { useDeviceStore, type StripKind } from "../store/deviceStore";
import { ChannelStrip } from "./ChannelStrip";
import "./MixerView.css";

/** x of each strip's 100-px box column, from Figma. */
const BOX_LEFT = [27, 147, 276, 396, 515];
/** Column dividers and header underlines, from Figma. */
const DIVIDERS = [136, 255, 385, 505, 624];
const UNDERLINES: Array<[number, number]> = [
  [17, 135],
  [137, 255],
  [266, 384],
  [386, 504],
  [505, 623],
];

export function MixerView() {
  const strips = useDeviceStore((s) => s.strips);
  const linkInputs = useDeviceStore((s) => s.linkInputs);
  const linkOutputs = useDeviceStore((s) => s.linkOutputs);
  const toggleLink = useDeviceStore((s) => s.toggleLink);
  const ordered = [...strips.filter((s) => s.kind === "input"), ...strips.filter((s) => s.kind === "output")];
  // LINK pairs Input L/R and Out L/R (device channels 0 and 1); the sub is never linked.
  const isLinked = (s: (typeof strips)[number]) => s.index < 2 && s.label !== "Sub" && (s.kind === "input" ? linkInputs : linkOutputs);

  return (
    <section className="mixer">
      <GroupPill left={17} width={239} title="INPUTS" kind="input" linked={linkInputs} onLink={toggleLink} />
      <GroupPill left={266} width={358} title="OUTPUTS" kind="output" linked={linkOutputs} onLink={toggleLink} />

      {DIVIDERS.map((x) => (
        <div key={x} className="col-divider" style={{ left: x }} />
      ))}
      {UNDERLINES.map(([a, b]) => (
        <div key={a} className="col-underline" style={{ left: a, width: b - a }} />
      ))}

      {ordered.slice(0, BOX_LEFT.length).map((s, i) => (
        <ChannelStrip key={s.id} strip={s} left={BOX_LEFT[i]} linked={isLinked(s)} />
      ))}
    </section>
  );
}

function GroupPill(props: {
  left: number;
  width: number;
  title: string;
  kind: StripKind;
  linked: boolean;
  onLink: (k: StripKind) => void;
}) {
  const pair = props.kind === "input" ? "Input L and Input R" : "Out L and Out R";
  return (
    <div className="group-pill" style={{ left: props.left, width: props.width }}>
      <span className="group-title">{props.title}</span>
      <button
        type="button"
        className={`group-link ${props.linked ? "on" : ""}`}
        title={`${props.linked ? "Unlink" : "Link"} ${pair}: linked strips share gain, delay, EQ and compressor edits`}
        onClick={() => props.onLink(props.kind)}
      >
        LINK
      </button>
    </div>
  );
}
