# ATOMIK

ATOMIK is a native macOS control app for the ATOMIK DSP 2×4. It shows inputs, outputs, routing, a 6‑band equaliser and an output compressor/limiter, laid out exactly like the Figma frame **DSP‑2X4** (1440×1024) and scaled as one piece to fit any screen.

The app talks to the DSP board through **DSPi Link 1.1**, using a running [DSPi Console](https://github.com/WeebLabs/DSPi-Console) as the hub.

## Run the Mac app

```bash
npm install
npm run app:open   # builds release/ATOMIK.app and opens it
```

`npm run app` only builds. `release/ATOMIK.app` is a normal Dock app (Swift + WKWebView): the UI is bundled inside it, so no browser or local server is needed. Copy it to `/Applications` if you like.

## Run the Windows app

```bash
npm install
npm run app:win    # builds the UI and opens the Electron desktop window
```

The Windows app talks to the DSPi **directly over USB** (WebUSB on the board's WinUSB vendor interface 2), so DSPi Console is not needed: plugging the board in or out shows up in the status pill at once. Settings → **DSPi Console hub** switches back to the Link hub if you prefer. Close DSPi Console if it is holding the board.

Uses `desktop/electron-main.cjs` (same 1440×1024 stage as the Mac shell). No browser tab; Ctrl+S / Ctrl+, / Ctrl+0 match the Mac shortcuts.

## Develop in a browser

```bash
npm run dev        # http://localhost:5173
npm run build      # type check + production build
npm run lint
```

## Connecting to the device

1. Start **DSPi Console** and turn on Link sharing (Networking). The default port is **11915**.
2. In Console, click **Allow new client** to get a 6‑digit PIN.
3. In ATOMIK, open **Settings** (gear icon or ⌘,), enter the host (`127.0.0.1` on the same Mac) and the PIN, then **Connect**.

After the first pairing ATOMIK keeps a token and reconnects on its own at every launch, including after the hub restarts or the board is unplugged and plugged back in. Without a hub it opens in **demo mode** (amber “DEMO — NO DEVICE”).

## What each control does

| Control | Firmware command |
|---|---|
| Output fader / mute / delay | `0x74` gain, `0x76` mute, `0x78` delay (max 42 ms on RP2350, 21 ms on RP2040) |
| Input fader / mute | `0xD0` preamp (mute = −120 dB) |
| Route buttons 1 2 3 (inputs) | `0x70` matrix route to Out L / Out R / Sub |
| Polarity | phase of the strip’s matrix crosspoints (`0x70`) |
| Equaliser (10 firmware bands, 6 shown) | `0x42` band, `0x43` parameter |
| Compressor ON, threshold, release | `0x81` output limiter |
| Meters | `poll.subscribe` on `0x50` (levels) and `0x80` (gain reduction) |
| Save | `0x90` preset save inside a `lock.acquire` |

Ratio, attack, make‑up gain and knee follow the Figma layout but are display only: the firmware has a brickwall output limiter, not a full compressor.

Changes made in DSPi Console or by another client show up in ATOMIK straight away.

## Shortcuts

| Keys | Action |
|---|---|
| ⌘S | Save to the active preset |
| ⌘, | Settings |
| ⌘0 | Window back to the Figma size (1440×1024) |

## Project layout

- `src/` — React 19 + Zustand UI (`components/`, `store/deviceStore.ts`, `lib/linkClient.ts` for DSPi Link)
- `desktop/` — Swift shell (`main.swift`), app icon and the build script
