/** Vendor command IDs from DSPi/Documentation/commands.md */

export const REQ = {
  SET_EQ_PARAM: 0x42,
  GET_EQ_PARAM: 0x43,
  GET_STATUS: 0x50,
  SET_MATRIX_ROUTE: 0x70,
  GET_MATRIX_ROUTE: 0x71,
  SET_OUTPUT_GAIN: 0x74,
  GET_OUTPUT_GAIN: 0x75,
  SET_OUTPUT_MUTE: 0x76,
  GET_OUTPUT_MUTE: 0x77,
  SET_OUTPUT_DELAY: 0x78,
  GET_OUTPUT_DELAY: 0x79,
  GET_PLATFORM: 0x7f,
  LIMITER: 0x81,
  PRESET_SAVE: 0x90,
  PRESET_GET_ACTIVE: 0x9a,
  SET_PREAMP_CH: 0xd0,
  GET_PREAMP_CH: 0xd1,
} as const;

export const FILTER = {
  Flat: 0,
  Peaking: 1,
  LowShelf: 2,
  HighShelf: 3,
  LowPass: 4,
  HighPass: 5,
  Notch: 6,
  AllPass: 7,
} as const;

export const LIMITER_IDX = {
  enabled: 0,
  threshold_db: 1,
  release_ms: 2,
  link_group: 3,
  meter: 0x80,
  status: 0x81,
} as const;

/** Short label shown inside the band box (Figma wording). */
export const FILTER_SHORT: Record<number, string> = {
  [FILTER.Flat]: "Off",
  [FILTER.Peaking]: "Peak",
  [FILTER.LowShelf]: "Shelf",
  [FILTER.HighShelf]: "Shelf",
  [FILTER.LowPass]: "Cut",
  [FILTER.HighPass]: "Cut",
  [FILTER.Notch]: "Notch",
  [FILTER.AllPass]: "AllPass",
  8: "AllPass",
  9: "Shelf",
  10: "Shelf",
  11: "LT",
};

/** Menu entries: the popup menu says exactly which filter each one is. */
export const FILTER_OPTIONS: Array<{ value: number; label: string }> = [
  { value: FILTER.HighPass, label: "Cut — high-pass (low cut)" },
  { value: FILTER.LowPass, label: "Cut — low-pass (high cut)" },
  { value: FILTER.LowShelf, label: "Shelf — low" },
  { value: FILTER.HighShelf, label: "Shelf — high" },
  { value: FILTER.Peaking, label: "Peak" },
  { value: FILTER.Notch, label: "Notch" },
  { value: FILTER.AllPass, label: "All-pass" },
  { value: FILTER.Flat, label: "Off" },
];

/** Types another app may have set; listed only when a band holds one. */
export const FILTER_EXTRA: Record<number, string> = {
  8: "All-pass (first order)",
  9: "Shelf — low (first order)",
  10: "Shelf — high (first order)",
  11: "Linkwitz transform",
};

/** Strip label → section-header name (Figma: "Out L" strip, "Output L / Equaliser"). */
export const panelName = (label: string) => label.replace(/^Out /, "Output ");
