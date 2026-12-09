import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from "react";
import { TopNav } from "./components/TopNav";
import { MixerView } from "./components/MixerView";
import { EqualiserPanel } from "./components/EqualiserPanel";
import { CompressorPanel } from "./components/CompressorPanel";
import { SettingsPage } from "./components/SettingsPage";
import { useDeviceStore } from "./store/deviceStore";
import { computeFit, makeStage, STAGE_H, STAGE_W, StageContext, type Fit } from "./lib/stage";

export default function App() {
  const settingsOpen = useDeviceStore((s) => s.settingsOpen);
  const notice = useDeviceStore((s) => s.notice);
  const [fit, setFit] = useState<Fit>({ scale: 1, dx: 0, x: 0, y: 0, scroll: false });
  const stage = useMemo(() => makeStage(fit.dx), [fit.dx]);

  // Scale the whole Figma frame to fit the window, centred; very small windows scroll.
  useLayoutEffect(() => {
    const resize = () => {
      const noFit = new URLSearchParams(window.location.search).get("fit") === "0";
      setFit(noFit ? { scale: 1, dx: 0, x: 0, y: 0, scroll: true } : computeFit(window.innerWidth, window.innerHeight));
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  // Reconnect to the hub used last time (or quietly look for DSPi Console on this Mac).
  useEffect(() => {
    void useDeviceStore.getState().connectLive({ auto: true });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => useDeviceStore.setState({ notice: undefined }), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        void useDeviceStore.getState().savePreset();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        useDeviceStore.getState().setSettingsOpen(true);
      }
      if (e.key === "Escape") useDeviceStore.getState().setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={`app-frame ${fit.scroll ? "scroll" : ""}`}>
      {fit.scroll ? <div style={{ width: (STAGE_W + fit.dx) * fit.scale, height: STAGE_H * fit.scale }} /> : null}
      <StageContext.Provider value={stage}>
      <div
        className="app-stage"
        style={{ width: STAGE_W + fit.dx, transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})`, "--dx": `${fit.dx}px` } as CSSProperties}
      >
        <div className="right-panel" />
        <div className="bg-glow-top" />
        <TopNav />
        <MixerView />
        <EqualiserPanel />
        <CompressorPanel />
        {settingsOpen ? <SettingsPage /> : null}
        {notice ? <div className="toast">{notice}</div> : null}
      </div>
      </StageContext.Provider>
    </div>
  );
}
