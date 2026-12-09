import { useDeviceStore } from "../store/deviceStore";
import { requestDspi, webUsb } from "../lib/usbLink";
import "./SettingsPage.css";

export function SettingsPage() {
  const mode = useDeviceStore((s) => s.mode);
  const transport = useDeviceStore((s) => s.transport);
  const setTransport = useDeviceStore((s) => s.setTransport);
  const usbAvailable = webUsb() != null;
  const hubHost = useDeviceStore((s) => s.hubHost);
  const hubPort = useDeviceStore((s) => s.hubPort);
  const pin = useDeviceStore((s) => s.pin);
  const setHub = useDeviceStore((s) => s.setHub);
  const setPin = useDeviceStore((s) => s.setPin);
  const connectLive = useDeviceStore((s) => s.connectLive);
  const useMock = useDeviceStore((s) => s.useMock);
  const setSettingsOpen = useDeviceStore((s) => s.setSettingsOpen);
  const error = useDeviceStore((s) => s.error);
  const devices = useDeviceStore((s) => s.devices);
  const numIn = useDeviceStore((s) => s.numIn);
  const numOut = useDeviceStore((s) => s.numOut);

  const modeText =
    mode === "online"
      ? "Connected"
      : mode === "connecting"
        ? "Connecting…"
        : mode === "mock"
          ? "Demo device (not connected)"
          : mode === "nodevice"
            ? transport === "usb"
              ? "Waiting for a DSPi on USB"
              : "Hub connected · no DSPi"
            : mode === "offline"
              ? "DSPi offline"
              : "Not connected";

  return (
    <div className="settings-overlay" onPointerDown={() => setSettingsOpen(false)}>
      <form
        className="settings-card"
        onPointerDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void (async () => {
            // In a browser the page must be granted the board once (needs this click).
            if (transport === "usb" && !/Electron/i.test(navigator.userAgent)) await requestDspi();
            await connectLive();
          })();
        }}
      >
        <div className="settings-head">
          <span>Settings / Device Link</span>
          <button type="button" className="settings-close" onClick={() => setSettingsOpen(false)} aria-label="Close">
            ×
          </button>
        </div>

        {usbAvailable ? (
          <div className="settings-transport" role="radiogroup" aria-label="Connection">
            <button type="button" className={transport === "usb" ? "on" : ""} onClick={() => setTransport("usb")}>
              USB (direct)
            </button>
            <button type="button" className={transport === "hub" ? "on" : ""} onClick={() => setTransport("hub")}>
              DSPi Console hub
            </button>
          </div>
        ) : null}

        {transport === "usb" && usbAvailable ? (
          <p className="settings-hint">
            ATOMIK talks to the DSPi over its USB cable, no other software needed. Plugging it in or out is picked up
            automatically. Close DSPi Console first if it is holding the board.
          </p>
        ) : (
          <>
        <p className="settings-hint">
          ATOMIK talks to your DSPi through DSPi Console. In Console, turn on Link sharing (Networking) and click
          “Allow new client” to get a PIN. After the first pairing ATOMIK remembers this hub.
        </p>

        <div className="settings-row">
          <label>
            <span>Hub host</span>
            <input value={hubHost} onChange={(e) => setHub(e.target.value)} spellCheck={false} />
          </label>
          <label className="narrow">
            <span>Port</span>
            <input
              value={hubPort}
              inputMode="numeric"
              onChange={(e) => setHub(hubHost, Number(e.target.value) || 11915)}
            />
          </label>
        </div>
        <label>
          <span>PIN</span>
          <input
            value={pin}
            inputMode="numeric"
            placeholder="6 digits — only needed the first time"
            onChange={(e) => setPin(e.target.value.trim())}
          />
        </label>
          </>
        )}

        <div className="settings-actions">
          <button type="submit" className="primary" disabled={mode === "connecting"}>
            {mode === "online" ? "Reconnect" : "Connect"}
          </button>
          <button type="button" className="ghost" onClick={useMock}>
            Use demo device
          </button>
        </div>

        <div className="settings-status">
          <span className={`dot ${mode === "online" ? "ok" : mode === "mock" ? "mock" : "bad"}`} />
          {modeText}
          {mode === "online" && devices[0]
            ? ` · ${devices[0].name ?? devices[0].serial} · ${numIn} in / ${numOut} out`
            : null}
        </div>
        {error ? <p className="settings-err">{error}</p> : null}
      </form>
    </div>
  );
}
