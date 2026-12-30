#!/usr/bin/env bash
set -euo pipefail

# Universal installer for nib (Blood Native + OpenTabletDriver).
# - Detects connected USB drawing tablets (or accepts --device <slug>)
# - If the device is integrated in devices/, builds & installs the native app,
#   desktop entry, shared device registry, OTD filter plugin, and starter config.
# - If the device is NOT integrated yet, prints the exact detected USB/OTD info
#   and hands off to skills/add-tablet-device/SKILL.md so your agent can open a PR.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PATH="$HOME/.blood/bin:$PATH"

WANT_DEVICE=""
SKIP_PLUGIN=0
SKIP_BUILD=0
CHECK_ONLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --device) WANT_DEVICE="${2:-}"; shift 2 ;;
    --skip-plugin) SKIP_PLUGIN=1; shift ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --check-only) CHECK_ONLY=1; shift ;;
    -h|--help)
      cat <<'EOF'
Usage: ./install.sh [OPTIONS]

Options:
  --device <slug>   Install for a specific integrated device in devices/<slug>
  --skip-plugin     Skip building/installing the OpenTabletDriver C# filter plugin
  --skip-build      Skip rebuilding ./tablet-controls if it already exists
  --check-only      Only detect connected hardware and check integration status
  -h, --help        Show this help message
EOF
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

echo "==> nib Installer"

# 1. Discover integrated devices from devices/*/device.json
list_integrated_devices() {
  python3 - "$ROOT/devices" <<'PY'
import glob, json, os, sys
root = sys.argv[1]
for path in sorted(glob.glob(os.path.join(root, "*", "device.json"))):
    with open(path) as f:
        d = json.load(f)
    usb = d.get("usb", {})
    otd = d.get("otd", {})
    print("\t".join([
        d["id"],
        d["name"],
        d["configDirName"],
        usb.get("vendorId", "").lower(),
        ",".join(p.lower() for p in usb.get("productIds", [])),
        "|".join(usb.get("productNames", [])),
        otd.get("tabletName", ""),
        otd.get("filterId", ""),
        otd.get("pluginPackage", ""),
    ]))
PY
}

# 2. Probe connected USB tablets from /sys/bus/usb/devices
detect_usb_tablets() {
  for d in /sys/bus/usb/devices/*; do
    [ -f "$d/idVendor" ] && [ -f "$d/idProduct" ] || continue
    vid="$(tr '[:upper:]' '[:lower:]' < "$d/idVendor" | tr -d '[:space:]')"
    pid="$(tr '[:upper:]' '[:lower:]' < "$d/idProduct" | tr -d '[:space:]')"
    prod="$(cat "$d/product" 2>/dev/null | tr -d '\r\n' || true)"
    case "$vid" in
      256c|28bd|056a|5543|0b57|256f|2feb)
        printf '%s\t%s\t%s\n' "$vid" "$pid" "$prod"
        ;;
    esac
  done
}

MATCHED_LINE=""
DETECTED_UNSUPPORTED=""

if [ -n "$WANT_DEVICE" ]; then
  MATCHED_LINE="$(list_integrated_devices | awk -F'\t' -v id="$WANT_DEVICE" '$1 == id { print; exit }')"
  if [ -z "$MATCHED_LINE" ]; then
    echo "error: device '$WANT_DEVICE' is not integrated in devices/." >&2
    echo "Integrated devices:" >&2
    list_integrated_devices | awk -F'\t' '{ printf "  - %s (%s)\n", $1, $2 }' >&2
    exit 1
  fi
else
  while IFS=$'\t' read -r vid pid prod; do
    [ -n "$vid" ] || continue
    found="$(python3 - "$ROOT/devices" "$vid" "$pid" "$prod" <<'PY'
import glob, json, os, sys
root, vid, pid, prod = sys.argv[1:]
for path in sorted(glob.glob(os.path.join(root, "*", "device.json"))):
    with open(path) as f:
        d = json.load(f)
    usb = d.get("usb", {})
    if usb.get("vendorId", "").lower() != vid:
        continue
    pids = [p.lower() for p in usb.get("productIds", [])]
    if pid not in pids:
        continue
    pnames = [n.lower() for n in usb.get("productNames", [])]
    if pnames and prod.lower() not in pnames:
        continue
    otd = d.get("otd", {})
    print("\t".join([
        d["id"], d["name"], d["configDirName"], vid, pid, prod,
        otd.get("tabletName", ""), otd.get("filterId", ""), otd.get("pluginPackage", "")
    ]))
    break
PY
)"
    if [ -n "$found" ]; then
      MATCHED_LINE="$found"
      break
    else
      DETECTED_UNSUPPORTED="${DETECTED_UNSUPPORTED}  VID=${vid} PID=${pid} Product='${prod}'\n"
    fi
  done < <(detect_usb_tablets)
fi

if [ -z "$MATCHED_LINE" ]; then
  if [ -n "$DETECTED_UNSUPPORTED" ]; then
    echo ""
    echo "Detected drawing tablet(s) NOT YET integrated in devices/:"
    printf "%b" "$DETECTED_UNSUPPORTED"
    echo ""
    echo "Good news: adding your tablet is a data-only PR under devices/<slug>/!"
    echo "Point your coding agent at skills/add-tablet-device/SKILL.md with:"
    echo ""
    echo "  Read skills/add-tablet-device/SKILL.md and add support for my connected tablet, then open a PR."
    echo ""
    exit 3
  fi
  echo "No drawing tablet detected over USB."
  echo "Integrated devices you can install explicitly with --device <slug>:"
  list_integrated_devices | awk -F'\t' '{ printf "  - %s (%s)\n", $1, $2 }'
  exit 1
fi

IFS=$'\t' read -r DEV_ID DEV_NAME CONFIG_DIR_NAME _VID _PID _PROD OTD_TABLET OTD_FILTER OTD_PKG <<< "$MATCHED_LINE"
echo "==> Matched integrated device: ${DEV_NAME} (${DEV_ID})"

if [ "$CHECK_ONLY" -eq 1 ]; then
  echo "Status: integrated and ready to install."
  exit 0
fi

# 3. Check & guide prerequisites
OS_NAME="$(uname -s)"
if ! command -v blood >/dev/null 2>&1; then
  echo "error: Blood compiler not found in PATH." >&2
  echo "Install with: curl -fsSL https://blood-lang.org/install.sh | sh && export PATH=\"\$HOME/.blood/bin:\$PATH\"" >&2
  exit 1
fi

if [ "$OS_NAME" = "Linux" ] && [ ! -f "/usr/local/include/webgpu/webgpu.h" ]; then
  echo "==> Installing wgpu-native v29 into /usr/local..."
  "$ROOT/scripts/install-wgpu-native.sh" --system
fi

# 4. Build & test the native Blood app
cd "$ROOT"
if [ "$SKIP_BUILD" -eq 0 ] || [ ! -x "$ROOT/tablet-controls" ]; then
  echo "==> Running Blood tests..."
  blood test
  echo "==> Building native Blood app..."
  if [ "$OS_NAME" = "Linux" ]; then
    "$ROOT/scripts/build-app.sh"
  else
    blood build tablet_controls.main -o "$ROOT/tablet-controls"
  fi
fi

"$ROOT/tablet-controls" --validate-devices

# 5. Install binary, device registry, icons, and desktop entry
BIN_DIR="$HOME/.local/bin"
if [ "$OS_NAME" = "Darwin" ]; then
  DATA_DIR="$HOME/Library/Application Support/tablet-controls"
  CFG_DIR="$HOME/Library/Application Support/${CONFIG_DIR_NAME}"
else
  DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/tablet-controls"
  CFG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/${CONFIG_DIR_NAME}"
fi
mkdir -p "$BIN_DIR" "$DATA_DIR" "$CFG_DIR"

install -m 755 "$ROOT/tablet-controls" "$BIN_DIR/tablet-controls"
ln -sf "$BIN_DIR/tablet-controls" "$BIN_DIR/nib"
rm -rf "$DATA_DIR/devices" "$DATA_DIR/icons" "$DATA_DIR/apps"
cp -r "$ROOT/devices" "$DATA_DIR/devices"
if [ -d "$ROOT/app/assets/icons" ]; then
  cp -r "$ROOT/app/assets/icons" "$DATA_DIR/icons"
fi
if [ -d "$ROOT/app/assets/apps" ]; then
  cp -r "$ROOT/app/assets/apps" "$DATA_DIR/apps"
fi

if [ "$OS_NAME" = "Linux" ]; then
  APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"
  mkdir -p "$APP_DIR" "$ICON_DIR"
  if [ -f "$ROOT/assets/brand/icon-256.png" ]; then
    install -m 644 "$ROOT/assets/brand/icon-256.png" "$ICON_DIR/nib.png"
  fi
  rm -f "$APP_DIR/tablet-controls.desktop"
  cat > "$APP_DIR/nib.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=nib
GenericName=Drawing Tablet Controller
Comment=Your tablet. Your terms.
Exec=$BIN_DIR/nib
Icon=nib
Terminal=false
StartupWMClass=nib
Categories=Settings;HardwareSettings;Graphics;
EOF
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APP_DIR" || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor" || true
fi

# 6. Initialize settings.json if absent
if [ ! -e "$CFG_DIR/settings.json" ]; then
  install -m 600 "$ROOT/examples/settings.json" "$CFG_DIR/settings.json"
  echo "==> Created initial settings at $CFG_DIR/settings.json"
else
  echo "==> Preserved existing settings at $CFG_DIR/settings.json"
fi

# 7. Optional OpenTabletDriver filter plugin install
if [ "$SKIP_PLUGIN" -eq 0 ] && command -v otd >/dev/null 2>&1 && command -v dotnet >/dev/null 2>&1; then
  if [ -f "$ROOT/plugin/Hs610Controls.csproj" ] && [ "$OTD_PKG" = "Hs610Controls" ]; then
    echo "==> Building & installing OpenTabletDriver filter plugin (${OTD_PKG})..."
    dotnet build "$ROOT/plugin/Hs610Controls.csproj" -c Release -v quiet
    tmp_dir="$(mktemp -d)"
    trap 'rm -rf "$tmp_dir"' EXIT
    tmp_zip="$tmp_dir/${OTD_PKG}.zip"
    zip -j -q "$tmp_zip" "$ROOT/plugin/bin/Release/net10.0/Hs610Controls.dll"
    otd installplugin "$tmp_zip" || true
    otd enabletabletfilters "$OTD_TABLET" "$OTD_FILTER" || true
    otd save-defaults || true
  fi
elif [ "$SKIP_PLUGIN" -eq 0 ]; then
  echo "note: skipping OTD filter install (otd or dotnet not found). See skills/tablet-setup/SKILL.md."
fi

echo ""
echo "Installed nib for ${DEV_NAME}!"
echo "  Binary:   $BIN_DIR/tablet-controls"
echo "  Devices:  $DATA_DIR/devices"
echo "  Settings: $CFG_DIR/settings.json"
echo ""
echo "Run: tablet-controls"
