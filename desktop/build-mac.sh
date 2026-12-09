#!/bin/zsh
# Builds release/ATOMIK.app — a native macOS app (Dock icon, own window) wrapping the web UI.
# Usage:  npm run app          (or: zsh desktop/build-mac.sh)
set -euo pipefail

ROOT="${0:A:h:h}"
OUT="$ROOT/release/ATOMIK.app"
VERSION=$(node -p "require('$ROOT/package.json').version")
[[ "$VERSION" == "0.0.0" ]] && VERSION="1.0.0"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

echo "› Building web UI"
(cd "$ROOT" && npx vite build --logLevel warn)

echo "› Compiling native shell (arm64 + x86_64)"
for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos12.0" \
    -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers \
    -o "$TMP/ATOMIK-$arch" "$ROOT/desktop/main.swift" 2>&1 | grep -v "^$" || true
  [[ -f "$TMP/ATOMIK-$arch" ]] || { echo "Swift compile failed ($arch)"; exit 1; }
done

echo "› Assembling bundle"
rm -rf "$OUT"
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
lipo -create "$TMP/ATOMIK-arm64" "$TMP/ATOMIK-x86_64" -output "$OUT/Contents/MacOS/ATOMIK"
cp -R "$ROOT/dist" "$OUT/Contents/Resources/web"

echo "› Icon"
ICONSET="$TMP/AppIcon.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$ROOT/desktop/AppIcon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$ROOT/desktop/AppIcon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$OUT/Contents/Resources/AppIcon.icns"

cat > "$OUT/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>ATOMIK</string>
  <key>CFBundleDisplayName</key><string>ATOMIK</string>
  <key>CFBundleIdentifier</key><string>com.atomik.dsp</string>
  <key>CFBundleExecutable</key><string>ATOMIK</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.music</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>
  <key>NSHumanReadableCopyright</key><string>ATOMIK DSP</string>
  <key>NSLocalNetworkUsageDescription</key>
  <string>ATOMIK connects to DSPi Console on this Mac or your network to control your DSPi.</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key><true/>
    <key>NSAllowsArbitraryLoadsInWebContent</key><true/>
  </dict>
</dict>
</plist>
PLIST

echo "› Signing (ad-hoc)"
codesign --force --deep --sign - "$OUT" >/dev/null
touch "$OUT"

echo "✓ $OUT"
