import { FILTER } from "./opcodes";

export type EqBand = {
  type: number;
  bypass: boolean;
  freq: number;
  Q: number;
  gainDb: number;
};

const FS = 48000;

type Coeffs = [number, number, number, number, number]; // b0 b1 b2 a1 a2 (a0 = 1)

/** RBJ cookbook biquads — the same designs the firmware uses for these types. */
function design(input: EqBand): Coeffs | null {
  if (input.bypass || input.type === FILTER.Flat) return null;
  // First-order shelves (9, 10) are drawn as gentle second-order shelves.
  const band =
    input.type === 9 ? { ...input, type: FILTER.LowShelf, Q: 0.5 } : input.type === 10 ? { ...input, type: FILTER.HighShelf, Q: 0.5 } : input;
  const f0 = Math.min(Math.max(band.freq, 1), FS * 0.499);
  const Q = Math.max(band.Q, 0.01);
  const w0 = (2 * Math.PI * f0) / FS;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const alpha = sw / (2 * Q);
  const A = Math.pow(10, band.gainDb / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  switch (band.type) {
    case FILTER.Peaking:
      b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A;
      a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A;
      break;
    case FILTER.LowShelf: {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cw + s); b1 = 2 * A * (A - 1 - (A + 1) * cw); b2 = A * (A + 1 - (A - 1) * cw - s);
      a0 = A + 1 + (A - 1) * cw + s; a1 = -2 * (A - 1 + (A + 1) * cw); a2 = A + 1 + (A - 1) * cw - s;
      break;
    }
    case FILTER.HighShelf: {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cw + s); b1 = -2 * A * (A - 1 + (A + 1) * cw); b2 = A * (A + 1 + (A - 1) * cw - s);
      a0 = A + 1 - (A - 1) * cw + s; a1 = 2 * (A - 1 - (A + 1) * cw); a2 = A + 1 - (A - 1) * cw - s;
      break;
    }
    case FILTER.LowPass:
      b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2;
      a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
      break;
    case FILTER.HighPass:
      b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2;
      a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
      break;
    case FILTER.Notch:
      b0 = 1; b1 = -2 * cw; b2 = 1;
      a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
      break;
    default:
      return null; // all-pass and others are flat in magnitude
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

function magDb(c: Coeffs, f: number): number {
  const w = (2 * Math.PI * f) / FS;
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = c[0] + c[1] * c1 + c[2] * c2, ni = -(c[1] * s1 + c[2] * s2);
  const dr = 1 + c[3] * c1 + c[4] * c2, di = -(c[3] * s1 + c[4] * s2);
  const m = (nr * nr + ni * ni) / Math.max(dr * dr + di * di, 1e-30);
  return 10 * Math.log10(Math.max(m, 1e-30));
}

/** Summed response of all bands, in dB, at each of `freqs`. */
export function responseDb(bands: EqBand[], freqs: number[]): number[] {
  const cs = bands.map(design).filter((c): c is Coeffs => c !== null);
  return freqs.map((f) => cs.reduce((acc, c) => acc + magDb(c, f), 0));
}

export function isFlat(bands: EqBand[]): boolean {
  const probe = [20, 50, 100, 300, 1000, 3000, 8000, 16000, 20000];
  return responseDb(bands, probe).every((v) => Math.abs(v) < 0.05);
}

/** Figma placeholders: LC/HC are cuts, the four middle bands are shelves, Q 0.13, 16 kHz.
 *  LC/HC start bypassed so the placeholder 16 kHz cut does not silence anything. */
export function defaultBands(): EqBand[] {
  return [
    { type: FILTER.HighPass, bypass: true, freq: 16000, Q: 0.13, gainDb: 0 },
    { type: FILTER.HighShelf, bypass: false, freq: 16000, Q: 0.13, gainDb: 0 },
    { type: FILTER.HighShelf, bypass: false, freq: 16000, Q: 0.13, gainDb: 0 },
    { type: FILTER.HighShelf, bypass: false, freq: 16000, Q: 0.13, gainDb: 0 },
    { type: FILTER.HighShelf, bypass: false, freq: 16000, Q: 0.13, gainDb: 0 },
    { type: FILTER.LowPass, bypass: true, freq: 16000, Q: 0.13, gainDb: 0 },
    // Firmware bands 6..9 have no place in the Figma layout; they stay flat
    // unless another app sets them, and they still count in the drawn curve.
    ...Array.from({ length: EQ_BANDS - UI_BANDS }, () => ({ type: FILTER.Flat, bypass: false, freq: 1000, Q: 0.707, gainDb: 0 })),
  ];
}

/** PEQ bands per channel in the firmware (commands.md 2.4) and bands shown in the UI. */
export const EQ_BANDS = 10;
export const UI_BANDS = 6;

export const UI_BAND_LABELS = ["LC", "Band 1", "Band 2", "Band 3", "Band 4", "HC"] as const;
