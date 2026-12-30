#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.blood/bin:$PATH"

if ! command -v blood >/dev/null 2>&1; then
  echo "error: blood not found in PATH. Install from https://blood-lang.org/install.sh" >&2
  exit 1
fi

if [ ! -f "/usr/local/include/webgpu/webgpu.h" ]; then
  echo "error: wgpu-native v29 headers not found in /usr/local/include/webgpu" >&2
  echo "hint: run ./scripts/install-wgpu-native.sh --system" >&2
  exit 1
fi

cd "$ROOT"
blood build tablet_controls.main -o "$ROOT/tablet-controls" "$@"
echo "Built $ROOT/tablet-controls"
