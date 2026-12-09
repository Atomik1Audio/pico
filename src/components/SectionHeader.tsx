import resetIcon from "../assets/ui/reset.png";

type Props = {
  top: number;
  title: string;
  on: boolean;
  onToggle: () => void;
  onReset: () => void;
  resetTitle: string;
  toggleTitle?: string;
  disabled?: boolean;
  /** Red "ON" pill (Figma: Compressor). */
  accent?: boolean;
};

/** The rounded header bar of the Equaliser / Compressor sections. */
export function SectionHeader({ top, title, on, onToggle, onReset, resetTitle, toggleTitle, disabled, accent }: Props) {
  return (
    <div className="section-head" style={{ top }}>
      <span className="section-title">{title}</span>
      <button
        type="button"
        className={`on-pill ${on ? "on" : ""} ${accent ? "accent" : ""}`}
        onClick={onToggle}
        disabled={disabled}
        title={toggleTitle}
        aria-pressed={on}
      >
        {on ? "ON" : "OFF"}
      </button>
      <button type="button" className="reset-btn" onClick={onReset} title={resetTitle} disabled={disabled}>
        <img src={resetIcon} alt="Reset" draggable={false} />
      </button>
    </div>
  );
}
