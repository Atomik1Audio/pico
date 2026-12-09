/**
 * Geometry measured from the Figma frame DSP-2X4 (924:7828), 1440×1024.
 * All y values are stage coordinates.
 */

/** Fader / channel-meter scale: [dB, y]. The bottom stop is -50 dB and silences the channel. */
export const FADER_TICKS: Array<[number, number]> = [
  [10, 711.5],
  [5, 736.5],
  [0, 761],
  [-5, 789.5],
  [-10, 816.5],
  [-20, 846.5],
  [-30, 869.5],
  [-40, 890],
  [-50, 910.5],
];
export const FADER_LABELS = ["10", "5", "0", "5", "10", "20", "30", "40", "50"];
export const FADER_MIN_DB = -50;
export const FADER_MAX_DB = 10;

function interp(table: Array<[number, number]>, x: number, from: 0 | 1, to: 0 | 1): number {
  // table sorted by column `from`, either direction
  const asc = table[0][from] < table[table.length - 1][from];
  const t = asc ? table : [...table].reverse();
  if (x <= t[0][from]) return t[0][to];
  if (x >= t[t.length - 1][from]) return t[t.length - 1][to];
  for (let i = 1; i < t.length; i++) {
    if (x <= t[i][from]) {
      const a = t[i - 1], b = t[i];
      const k = (x - a[from]) / (b[from] - a[from]);
      return a[to] + k * (b[to] - a[to]);
    }
  }
  return t[t.length - 1][to];
}

export const faderDbToY = (db: number) => interp(FADER_TICKS, db, 0, 1);
export const faderYToDb = (y: number) => interp(FADER_TICKS, y, 1, 0);

/** Meters use the fader's printed scale with 0 dBFS at the top "10" mark. */
export const meterDbfsToY = (dbfs: number) => faderDbToY(dbfs + 10);

/** EQ graph frame (stage coordinates, from Figma). */
export const EQ_FRAME = { left: 692.5, top: 140.5, right: 1404, bottom: 397 };

/** Vertical scale: 0 dB in the centre, ±EQ_DB_RANGE at the frame edges. */
export const EQ_DB_RANGE = 24;
const EQ_MID = (EQ_FRAME.top + EQ_FRAME.bottom) / 2;
const EQ_PX_PER_DB = (EQ_FRAME.bottom - EQ_FRAME.top) / (2 * EQ_DB_RANGE);
export const eqDbToY = (db: number) => EQ_MID - db * EQ_PX_PER_DB;
export const eqYToDb = (y: number) => (EQ_MID - y) / EQ_PX_PER_DB;

/** Horizontal scale: exactly 20 Hz … 20 kHz (log) across the frame. */
const EQ_F_MIN = 20;
const EQ_DECADES = 3;
const EQ_PX_PER_DECADE = (EQ_FRAME.right - EQ_FRAME.left) / EQ_DECADES;
export const eqFreqToX = (f: number) => EQ_FRAME.left + EQ_PX_PER_DECADE * Math.log10(f / EQ_F_MIN);
export const eqXToFreq = (x: number) => EQ_F_MIN * Math.pow(10, (x - EQ_FRAME.left) / EQ_PX_PER_DECADE);

/** Grid: solid decade lines, dashed 2…9 lines, a line every 6 dB. */
export const EQ_V_SOLID = [100, 1000, 10000].map(eqFreqToX);
export const EQ_V_DASHED = [30, 40, 50, 60, 70, 80, 90, 200, 300, 400, 500, 600, 700, 800, 900,
  2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000].map(eqFreqToX);
const EQ_DB_LINES = [18, 12, 6, 0, -6, -12, -18];
export const EQ_H_LINES = EQ_DB_LINES.map(eqDbToY);
export const EQ_ZERO_Y = eqDbToY(0);
export const EQ_Y_LABELS: Array<[string, number]> = EQ_DB_LINES.map((d) => [`${d > 0 ? "+" : ""}${d} db`, eqDbToY(d)]);
/** [label, x, anchor]: the end labels sit inside the frame edges. */
export const EQ_X_LABELS: Array<[string, number, "start" | "middle" | "end"]> = [
  ["20", EQ_FRAME.left, "start"],
  ["50", eqFreqToX(50), "middle"],
  ["100", eqFreqToX(100), "middle"],
  ["200", eqFreqToX(200), "middle"],
  ["500", eqFreqToX(500), "middle"],
  ["1K", eqFreqToX(1000), "middle"],
  ["2K", eqFreqToX(2000), "middle"],
  ["5K", eqFreqToX(5000), "middle"],
  ["10K", eqFreqToX(10000), "middle"],
  ["20K", EQ_FRAME.right, "end"],
];

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
