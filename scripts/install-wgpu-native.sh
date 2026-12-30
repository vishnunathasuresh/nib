#!/usr/bin/env bash
set -euo pipefail

VER="${WGPU_NATIVE_VERSION:-v29.0.1.1}"
SYSTEM_INSTALL=0
if [ "${1:-}" = "--system" ]; then
  SYSTEM_INSTALL=1
fi
PREFIX="${WGPU_NATIVE_PREFIX:-$HOME/.local/wgpu-native}"

case "$(uname -sm)" in
  "Linux x86_64") ASSET="wgpu-linux-x86_64-release.zip" ;;
  "Linux aarch64") ASSET="wgpu-linux-aarch64-release.zip" ;;
  *)
    echo "Unsupported host $(uname -sm) for this Linux wgpu-native helper." >&2
    exit 1
    ;;
esac

mkdir -p "$PREFIX"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

URL="https://github.com/gfx-rs/wgpu-native/releases/download/${VER}/${ASSET}"
echo "Downloading ${URL}..."
if command -v gh >/dev/null 2>&1; then
  gh release download "$VER" --repo gfx-rs/wgpu-native -p "$ASSET" -D "$tmp"
else
  curl -fsSL "$URL" -o "$tmp/$ASSET"
fi

unzip -q -o "$tmp/$ASSET" -d "$PREFIX"
echo "Installed wgpu-native ${VER} into ${PREFIX}"

if [ "$SYSTEM_INSTALL" -eq 1 ]; then
  echo "Installing headers and shared library into /usr/local (requires sudo)..."
  sudo cp -r "$PREFIX/include/webgpu" /usr/local/include/
  sudo cp "$PREFIX/lib/libwgpu_native.so" "$PREFIX/lib/libwgpu_native.a" /usr/local/lib/
  sudo ldconfig
  echo "Installed wgpu-native ${VER} into /usr/local"
fi
