import { useEffect, useRef, useState, type CSSProperties } from "react";
import { FILTER_EXTRA, FILTER_OPTIONS } from "../lib/opcodes";

type Props = {
  value: number;
  text: string;
  isCut: boolean;
  label: string;
  style: CSSProperties;
  onChange: (v: number) => void;
};

/** The band "type" box: an in-app list styled like the design (no system popup menu). */
export function FilterMenu({ value, text, isCut, label, style, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const options = FILTER_EXTRA[value]
    ? [...FILTER_OPTIONS, { value, label: FILTER_EXTRA[value] }]
    : FILTER_OPTIONS;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);

  const show = () => {
    setHi(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (v: number) => {
    setOpen(false);
    onChange(v); // also when unchanged: choosing a type switches a bypassed band on
  };

  return (
    <div ref={root} className="eq-menu-root" style={style}>
      <button
        type="button"
        className={`field eq-select ${isCut ? "is-cut" : ""} ${open ? "is-open" : ""}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (!open) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === " " || e.key === "Enter") {
              e.preventDefault();
              show();
            }
            return;
          }
          if (e.key === "ArrowDown") setHi((i) => Math.min(options.length - 1, i + 1));
          else if (e.key === "ArrowUp") setHi((i) => Math.max(0, i - 1));
          else if (e.key === "Enter" || e.key === " ") pick(options[hi].value);
          else if (e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
          } else return;
          e.preventDefault();
        }}
      >
        <span className="eq-select-text">{text}</span>
        <svg className="eq-tri" viewBox="0 0 10 11" aria-hidden>
          <path d="M0 0H10L5 11Z" fill="currentColor" />
        </svg>
      </button>
      {open ? (
        <ul className="eq-menu" role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <li
              key={`${o.value}-${i}`}
              role="option"
              aria-selected={o.value === value}
              className={`${o.value === value ? "sel" : ""} ${i === hi ? "hi" : ""}`}
              onPointerEnter={() => setHi(i)}
              onClick={() => pick(o.value)}
            >
              {o.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
