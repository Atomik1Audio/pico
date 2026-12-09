import { useDeviceStore } from "../store/deviceStore";
import logo from "../assets/ui/logo.png";
import saveIcon from "../assets/ui/save.png";
import gearIcon from "../assets/ui/gear.png";
import "./TopNav.css";

export function TopNav() {
  const mode = useDeviceStore((s) => s.mode);
  const devices = useDeviceStore((s) => s.devices);
  const settingsOpen = useDeviceStore((s) => s.settingsOpen);
  const setSettingsOpen = useDeviceStore((s) => s.setSettingsOpen);
  const savePreset = useDeviceStore((s) => s.savePreset);

  const online = devices.filter((d) => d.state === undefined || d.state === "online").length;
  const status: { ok: boolean; text: string; hint?: string } =
    mode === "online"
      ? { ok: true, text: `(${online}) DEVICE${online === 1 ? "" : "S"} CONNECTED` }
      : mode === "mock"
        ? { ok: false, text: "DEMO — NO DEVICE", hint: "Showing demo values. Click to connect your DSPi." }
        : mode === "connecting"
          ? { ok: false, text: "CONNECTING…" }
          : mode === "offline"
            ? { ok: false, text: "DEVICE OFFLINE", hint: "The DSPi was unplugged from the hub" }
            : { ok: false, text: "NO DEVICE CONNECTED" };

  return (
    <header className="top">
      <img className="top-logo" src={logo} alt="ATOMIK" draggable={false} />

      <button type="button" className="top-btn save" title="Save to the active preset" onClick={() => void savePreset()}>
        <img src={saveIcon} alt="" draggable={false} />
      </button>
      <button
        type="button"
        className={`top-btn gear ${settingsOpen ? "active" : ""}`}
        title="Settings"
        onClick={() => setSettingsOpen(!settingsOpen)}
      >
        <img src={gearIcon} alt="" draggable={false} />
      </button>

      <button
        type="button"
        className={`top-status ${status.ok ? "ok" : "bad"} ${mode === "mock" ? "mock" : ""}`}
        title={status.hint ?? "Connection settings"}
        onClick={() => setSettingsOpen(true)}
      >
        <span className="top-dot" />
        <span className="top-status-text">{status.text}</span>
      </button>
    </header>
  );
}
