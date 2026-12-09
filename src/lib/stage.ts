import { createContext, useContext } from "react";

/**
 * The stage is the Figma frame (1440×1024), scaled uniformly to the window.
 * `dx` (extra stage width) is always 0 here, so every panel keeps its Figma geometry.
 */
export const STAGE_W = 1440;
export const STAGE_H = 1024;
/** Below this the UI stops shrinking and the window scrolls instead. */
export const MIN_SCALE = 0.5;

/** Right panel span in Figma: section headers run from x 661, 764 wide. */
const RX0 = 661;
const RW = 764;

export type Stage = {
  dx: number;
  /** Horizontal stretch of the right panel (1 at Figma width). */
  k: number;
  /** Maps a Figma x inside the right panel to the stretched stage. */
  rx: (x: number) => number;
  /** Maps the left edge of a `w`-wide box so that its centre follows rx. */
  rbox: (left: number, w: number) => number;
};

export function makeStage(dx: number): Stage {
  const k = (RW + dx) / RW;
  const rx = (x: number) => RX0 + (x - RX0) * k;
  return { dx, k, rx, rbox: (left, w) => rx(left + w / 2) - w / 2 };
}

export const StageContext = createContext<Stage>(makeStage(0));
export const useStage = () => useContext(StageContext);

export type Fit = { scale: number; dx: number; x: number; y: number; scroll: boolean };

/** The Figma frame scaled as one piece to fit the window (up or down), centred.
 *  Nothing is stretched or moved, so every screen shows the same design. */
export function computeFit(w: number, h: number): Fit {
  let scale = Math.min(w / STAGE_W, h / STAGE_H);
  let scroll = false;
  if (scale < MIN_SCALE) {
    scale = MIN_SCALE;
    scroll = true;
  }
  const x = Math.max(0, (w - STAGE_W * scale) / 2);
  const y = Math.max(0, (h - STAGE_H * scale) / 2);
  return { scale, dx: 0, x, y, scroll };
}
