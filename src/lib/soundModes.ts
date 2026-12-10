/** One-click sound-source setups: everything the DSPi and Windows need for each way
 *  of feeding it. Chosen in Settings → Sound source and re-applied whenever the board
 *  connects, because the DSPi forgets these at power-off. */

export type SoundMode = "usb" | "i2s";

export type ModeRecipe = {
  label: string;
  /** What feeds the DSPi, for the settings card. */
  chain: string;
  /** Windows playback device to make the default (matched against its name). */
  windowsOutput: RegExp;
  windowsOutputName: string;
  /** REQ.SET_INPUT_SOURCE value: 0 USB, 2 I2S. */
  inputSource: number;
  /** I2S input only: data GPIO and the Pico as clock master at this rate. */
  i2s?: { dataGpio: number; rateHz: number };
  masterDb: number;
  /** Per input (L, R) preamp and per output (Out L, Out R) gain, dB. */
  preampDb: [number, number];
  outGainDb: [number, number];
  /** Input L also feeds Out R (one XLR = one channel, played on both speakers). */
  leftToBoth: boolean;
};

export const SOUND_MODES: Record<SoundMode, ModeRecipe> = {
  usb: {
    label: "USB",
    chain: "PC → USB → Pico → DAC → amp",
    windowsOutput: /weeb\s*labs|dspi/i,
    windowsOutputName: "Speakers (Weeb Labs DSPi)",
    inputSource: 0,
    masterDb: 0,
    preampDb: [0, 0],
    outGainDb: [0, 0],
    leftToBoth: false,
  },
  i2s: {
    label: "I2S (Scarlett)",
    chain: "PC → Scarlett 2i2 → XLR → ADC → I2S → Pico → DAC → amp",
    windowsOutput: /scarlett/i,
    windowsOutputName: "Speakers (Scarlett 2i2)",
    inputSource: 2,
    i2s: { dataGpio: 4, rateHz: 48000 },
    masterDb: 0,
    // The ADC has no gain control and arrives ~20 dB low: make it up on the Pico.
    preampDb: [10, 10],
    outGainDb: [10, 10],
    leftToBoth: true,
  },
};

export const SOUND_MODE_KEY = "atomik.soundMode";

export function savedSoundMode(): SoundMode | null {
  const v = localStorage.getItem(SOUND_MODE_KEY);
  return v === "usb" || v === "i2s" ? v : null;
}

type DesktopBridge = { setWindowsOutput?: (pattern: string) => Promise<{ ok: boolean; name?: string; error?: string }> };

/** Makes the matching Windows playback device the default (desktop app only). */
export async function setWindowsOutput(r: ModeRecipe): Promise<string | null> {
  const bridge = (window as unknown as { atomikDesktop?: DesktopBridge }).atomikDesktop;
  if (!bridge?.setWindowsOutput) return null;
  const res = await bridge.setWindowsOutput(r.windowsOutput.source);
  if (!res.ok) throw new Error(res.error ?? `could not select ${r.windowsOutputName}`);
  return res.name ?? r.windowsOutputName;
}
