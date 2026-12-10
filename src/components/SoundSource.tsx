import { useDeviceStore } from "../store/deviceStore";
import { SOUND_MODES, type SoundMode } from "../lib/soundModes";

const ORDER: SoundMode[] = ["usb", "i2s"];
const SOURCE_NAME = ["USB", "S/PDIF", "I2S"];
const db = (v: number) => (v > 0 ? `+${v}` : `${v}`) + " dB";

/** Settings → Sound source: one click sets the DSPi and Windows up for USB or I2S. */
export function SoundSource() {
  const mode = useDeviceStore((s) => s.mode);
  const io = useDeviceStore((s) => s.io);
  const busy = useDeviceStore((s) => s.ioBusy);
  const chosen = useDeviceStore((s) => s.soundMode);
  const apply = useDeviceStore((s) => s.applySoundMode);
  const online = mode === "online";

  return (
    <section className="settings-io">
      <p className="settings-hint">
        Pick how music reaches the DSPi. ATOMIK sets up the board (input, I2S clock, levels, routing) and makes the
        matching device the Windows output. Your choice is remembered and put back every time the board connects, as
        the DSPi forgets it at power-off.
      </p>

      <div className="sound-modes">
        {ORDER.map((m) => {
          const r = SOUND_MODES[m];
          return (
            <button
              key={m}
              type="button"
              className={`sound-mode${chosen === m ? " on" : ""}`}
              disabled={busy}
              onClick={() => void apply(m)}
            >
              <span className="sound-mode-title">{r.label}</span>
              <span className="sound-mode-chain">{r.chain}</span>
              <span className="sound-mode-list">
                Windows output: {r.windowsOutputName}
                <br />
                DSPi plays from {SOURCE_NAME[r.inputSource]}
                {r.i2s ? ` · Pico is clock master, ADC data on GPIO ${r.i2s.dataGpio}, ${r.i2s.rateHz / 1000} kHz` : ""}
                <br />
                Preamp {db(r.preampDb[0])} · Out L / R {db(r.outGainDb[0])} · Master {db(r.masterDb)}
                {r.leftToBoth ? " · Input L on both speakers (one XLR)" : " · Stereo"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="settings-wiring">
        <span>
          Board now:{" "}
          {online
            ? io?.inputSource !== undefined
              ? `playing from ${SOURCE_NAME[io.inputSource] ?? `source ${io.inputSource}`}`
              : "connected"
            : "not connected — the choice is applied when it connects"}
        </span>
        {chosen ? <span>Remembered: {SOUND_MODES[chosen].label}</span> : <span>Nothing chosen yet</span>}
      </div>
      <p className="settings-hint small">
        Turn the amp down before switching: the I2S setup adds +20 dB on the Pico to make up for the ADC, and USB
        plays at full level.
      </p>
    </section>
  );
}
