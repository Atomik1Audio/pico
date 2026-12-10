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
  SET_MASTER_VOLUME: 0xd2, // OUT f32 dB, -127..0
  GET_MASTER_VOLUME: 0xd3,

  // Physical outputs / I2S (DSPi-Console-Windows DspDevice.cs). The SETs are
  // IN transfers that answer one PIN_CONFIG_* status byte.
  // 0 = IO setup kept on its own (applied at boot), 1 = IO travels with each preset.
  SET_OUTPUT_CONFIG_MODE: 0x98, // OUT 1 byte
  GET_OUTPUT_CONFIG_MODE: 0x99,
  SAVE_OUTPUT_CONFIG: 0x52, // IN 1 byte: persist pins / types / I2S clocks across reboot
  GET_OUTPUT_PIN: 0x7d, // wValue = output pin index
  SET_OUTPUT_TYPE: 0xc0, // wValue = (type << 8) | slot; type 0 = S/PDIF, 1 = I2S
  GET_OUTPUT_TYPE: 0xc1, // wValue = slot
  SET_I2S_BCK_PIN: 0xc2, // wValue = GPIO (LRCLK = BCK + 1)
  GET_I2S_BCK_PIN: 0xc3,
  SET_MCK_ENABLE: 0xc4, // wValue = 0 / 1
  GET_MCK_ENABLE: 0xc5,
  SET_MCK_PIN: 0xc6, // wValue = GPIO (MCK must be off)
  GET_MCK_PIN: 0xc7,
  SET_MCK_MULT: 0xc8, // wValue = 0 (128 x fs) / 1 (256 x fs)
  GET_MCK_MULT: 0xc9,
  SET_OUTPUT_ENABLE: 0x72, // OUT 1 byte (0 / 1), wValue = output index
  GET_OUTPUT_ENABLE: 0x73, // IN 1 byte, wValue = output index
  SET_OUTPUT_PIN: 0x7c, // IN, wValue = (gpio << 8) | output pin index, status byte
  SET_I2S_CLOCK_MODE: 0x88, // OUT 1 byte: 0 master, 1 slave (applied deferred)
  GET_I2S_CLOCK_MODE: 0x89,
  GET_I2S_SLAVE_STATUS: 0x8a, // IN 16 bytes: state, mode, locks, losses, rate u32, measured u32
  SET_I2S_CLOCK_PIN_MODE: 0xfe, // IN, wValue = 0 unified / 1 split, status byte
  GET_I2S_CLOCK_PIN_MODE: 0xff,
  SET_INPUT_SOURCE: 0xe0, // OUT 1 byte: 0 USB, 1 S/PDIF, 2 I2S, 3 ADAT, 4-6 S/PDIF 2-4
  GET_INPUT_SOURCE: 0xe1,
  SET_INPUT_RATE: 0xed, // OUT u32 Hz: 44100 / 48000 / 96000 (I2S master rate)
  GET_INPUT_RATE: 0xee, // IN 8 bytes: live pipeline Hz, selected I2S Hz
  SET_I2S_RX_PIN: 0xf1, // IN, wValue = (pair << 8) | gpio, status byte
  GET_I2S_RX_PIN: 0xf2, // wValue = pair
  SET_I2S_IN_CHANNELS: 0xf3, // IN, wValue = 2/4/6/8, status byte
  GET_I2S_IN_CHANNELS: 0xf4,
} as const;

/** PIN_CONFIG_* status bytes returned by the IO setters. */
export const PIN_STATUS: Record<number, string> = {
  0x01: "that GPIO cannot be used for this",
  0x02: "that GPIO is already used by something else",
  0x03: "no such output",
  0x04: "the output is busy — stop playback and try again",
  0x05: "invalid setting",
};

/** GPIOs the DSPi exposes for audio (HardwarePins.ValidPins in DSPi Console). */
export const AUDIO_GPIOS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 26, 27, 28];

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
