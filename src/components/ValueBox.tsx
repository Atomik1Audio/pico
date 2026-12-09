import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { clamp } from "../lib/scales";
import { capture } from "../lib/pointer";

export type NumericSpec = {
  value: number;
  min: number;
  max: number;
  /** Logarithmic drag (frequency, Q, time). */
  log?: boolean;
  /** Pixels of vertical drag that sweep the whole range. */
  travel?: number;
  /** Rounding applied to dragged values. */
  step?: number;
  onChange: (v: number) => void;
};

type Props = {
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  title?: string;
  /** Single click (no drag). */
  onClick?: () => void;
  /** Drag vertically / scroll to change; double-click to type. */
  numeric?: NumericSpec;
};

const toUnit = (n: NumericSpec, v: number) =>
  n.log ? Math.log(v / n.min) / Math.log(n.max / n.min) : (v - n.min) / (n.max - n.min);
const fromUnit = (n: NumericSpec, u: number) => {
  const raw = n.log ? n.min * Math.pow(n.max / n.min, u) : n.min + u * (n.max - n.min);
  const stepped = n.step ? Math.round(raw / n.step) * n.step : raw;
  return clamp(stepped, n.min, n.max);
};

/**
 * The bordered value boxes of the Figma layout. Pro-audio behaviour:
 * drag up/down or scroll to change, double-click to type, Esc to cancel.
 */
export function ValueBox({ className = "", style, children, title, onClick, numeric }: Props) {
  const [editing, setEditing] = useState(false);
  const drag = useRef<{ y: number; u: number; moved: boolean } | null>(null);

  const commit = (text: string) => {
    setEditing(false);
    if (!numeric) return;
    const v = Number.parseFloat(text.replace(/[^0-9.eE+-]/g, ""));
    if (Number.isFinite(v)) numeric.onChange(clamp(v, numeric.min, numeric.max));
  };

  if (editing && numeric) {
    return (
      <div className={`vbox ${className} is-editing`} style={style}>
        <input
          className="vbox-input"
          autoFocus
          defaultValue={String(Number(numeric.value.toFixed(2)))}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => commit(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(e.currentTarget.value);
            if (e.key === "Escape") setEditing(false);
          }}
        />
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      title={title}
      className={`vbox ${className} ${numeric ? "is-numeric" : ""}`}
      style={style}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        capture(e.currentTarget, e.pointerId);
        drag.current = { y: e.clientY, u: numeric ? toUnit(numeric, numeric.value) : 0, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !numeric) return;
        const dy = d.y - e.clientY;
        if (!d.moved && Math.abs(dy) < 3) return;
        d.moved = true;
        const fine = e.shiftKey ? 0.2 : 1;
        numeric.onChange(fromUnit(numeric, clamp(d.u + (dy * fine) / (numeric.travel ?? 220), 0, 1)));
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) onClick?.();
      }}
      onPointerCancel={() => (drag.current = null)}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={() => numeric && setEditing(true)}
      onWheel={(e) => {
        if (!numeric) return;
        const u = toUnit(numeric, numeric.value) - e.deltaY / (numeric.travel ?? 220) / 2;
        numeric.onChange(fromUnit(numeric, clamp(u, 0, 1)));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          if (numeric) setEditing(true);
          else onClick?.();
        }
        if (e.key === " ") onClick?.();
      }}
    >
      {children}
    </div>
  );
}
