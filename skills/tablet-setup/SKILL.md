---
name: tablet-setup
description: Set up all prerequisites (OpenTabletDriver, udev/kernel drivers, .NET filter plugin, Blood toolchain, wgpu-native GPU UI deps) and install nib for an integrated drawing tablet. Use when a user wants to install, configure, or troubleshoot nib on Linux, macOS, or Windows.
---

# nib — Prerequisite & Device Setup

Use this skill to install every prerequisite and configure **nib** (the native Blood GPU desktop app + universal OpenTabletDriver filter) for a user's drawing tablet.

## 0. Clone & keep the repository on disk (for future updates)

Always keep the **nib** git repository cloned permanently (do **not** clone into `/tmp` or delete the checkout after installing) so users can pick up new device profiles, plugin ecosystem features, and release fixes by pulling and rebuilding:

```sh
git clone https://github.com/vishnunathasuresh/nib.git "${XDG_DATA_HOME:-$HOME/.local/share}/nib/repo"
cd "${XDG_DATA_HOME:-$HOME/.local/share}/nib/repo"
```

(If the user already has a clone, use that checkout instead.)

To update later when a new release or device profile lands:

```sh
cd "${XDG_DATA_HOME:-$HOME/.local/share}/nib/repo"
git pull --ff-only
./scripts/build-app.sh
./tablet-controls --validate-devices
```

(Rebuild and reinstall the `.NET` filter plugin too if `plugin/` changed.)

## 1. Detect the user's connected tablet

Run the built-in detector first:

```sh
./install.sh --check-only
```

Or inspect `/sys/bus/usb/devices` directly and compare `VID`, `PID`, and `Product` against `devices/*/device.json`:

- **If a matching device exists** (`./install.sh --check-only` exits `0`): you can run `./install.sh` directly after verifying prerequisites (Steps 2–4), or follow Steps 2–6 below manually.
- **If no matching device exists yet** (`./install.sh --check-only` exits `3` and prints the detected USB IDs): stop and switch to [`skills/add-tablet-device/SKILL.md`](../add-tablet-device/SKILL.md) to integrate their tablet and open a PR, then return here to finish installation.

## 2. Install & verify OpenTabletDriver

OpenTabletDriver (OTD) is the underlying driver — do not replace or rewrite it.

1. Check if `otd` and `otd-daemon` are installed:
   ```sh
   which otd otd-daemon
   systemctl --user status opentabletdriver --no-pager || true
   ```
2. If missing, install OpenTabletDriver for the user's distro:
   - **Arch / Omarchy**: install `opentabletdriver` (AUR / distro repo) and reload udev rules.
   - **Debian / Ubuntu / Fedora**: install the official `.deb` / `.rpm` release from `OpenTabletDriver/OpenTabletDriver`.
3. Ensure the kernel HID tablet module (such as `hid_uclogic` or `wacom`) does not fight OTD if OTD's udev/modprobe blacklist is not yet active (`lsmod | grep -E 'uclogic|wacom'`).
4. Enable and start the user daemon:
   ```sh
   systemctl --user daemon-reload
   systemctl --user enable --now opentabletdriver
   otd listfilters
   ```
   Confirm `otd` responds without connection errors and detects the tablet profile (`otd save /tmp/otd-check.json && grep -i '"Tablet"' /tmp/otd-check.json && rm -f /tmp/otd-check.json`).

## 3. Build & install the OpenTabletDriver filter plugin

Requires the .NET 10 SDK (`dotnet --version`). Package **only** the filter DLL in the ZIP:

```sh
dotnet build plugin/Hs610Controls.csproj -c Release
zip -j /tmp/Hs610Controls.zip plugin/bin/Release/net10.0/Hs610Controls.dll
otd installplugin /tmp/Hs610Controls.zip
otd listfilters
otd enabletabletfilters '<otd.tabletName>' '<otd.filterId>'
otd save-defaults
```

(For Huion HS610: `otd.tabletName` is `'Huion HS610'` and `otd.filterId` is `Hs610Controls.Hs610ControlsFilter`.)

## 4. Install Blood toolchain & Linux GPU UI prerequisites

1. **Blood compiler** (v0.0.27+):
   ```sh
   curl -fsSL https://blood-lang.org/install.sh | sh
   export PATH="$HOME/.blood/bin:$PATH"
   blood --version
   ```
2. **System packages** (Clang 19+, Vulkan driver, Wayland, XCB, xkbcommon, FreeType, HarfBuzz, Fontconfig):
   - **Arch / Omarchy**: `sudo pacman -S --needed clang vulkan-icd-loader wayland libxcb libxkbcommon freetype2 harfbuzz fontconfig`
   - **Debian / Ubuntu**: `sudo apt install clang libvulkan-dev libwayland-dev libxcb1-dev libxkbcommon-dev libfreetype-dev libharfbuzz-dev libfontconfig-dev`
   - **Fedora**: `sudo dnf install clang vulkan-loader-devel wayland-devel libxcb-devel libxkbcommon-devel freetype-devel harfbuzz-devel fontconfig-devel`
3. **`wgpu-native` v29 in `/usr/local`**:
   ```sh
   ./scripts/install-wgpu-native.sh --system
   ```
   Verify `/usr/local/include/webgpu/webgpu.h` and `/usr/local/lib/libwgpu_native.so` exist and `sudo ldconfig` ran.

## 5. Build, test, and initialize settings

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test
blood build tablet_controls.main -o ./tablet-controls
./tablet-controls --validate-devices
```

Initialize the shared settings file on first install (do not overwrite an existing one):

```sh
config_dir="${XDG_CONFIG_HOME:-$HOME/.config}/<configDirName>"
mkdir -p "$config_dir"
test -e "$config_dir/settings.json" || install -m 600 examples/settings.json "$config_dir/settings.json"
```

Launch the native Blood floating overlay panel:

```sh
./tablet-controls            # Floating overlay above windows (Esc or outside click dismisses)
./tablet-controls toggle     # Instant toggle (closes if open, opens if hidden)
./tablet-controls --window   # Optional standard OS-decorated window
```

## 6. Free keybinding, low-memory background daemon & OS plugins (Linux / macOS / Windows)

Run the built-in Blood setup helper to automatically scan for a free keyboard binding (e.g. via `hyprctl binds -j` on Hyprland, Sway config, or OS defaults), configure the zero-GPU-idle background daemon (`tablet-controls --daemon`), and inspect/offer OS-appropriate OpenTabletDriver plugins:

```sh
./tablet-controls --setup           # Inspect system, free keybind, daemon, and OTD plugins
./tablet-controls --setup --apply   # Also install user service (systemd / LaunchAgent / Startup) & live keybind
```

- **Minimal memory footprint:** `tablet-controls --daemon` holds **0 MB of GPU/Vulkan/Metal/D3D12 memory** while idle (~3 MB RSS, 0% CPU) and spawns/dismisses the floating overlay panel on demand when `tablet-controls toggle` is invoked.
- **Keep the repo checkout:** Leave the cloned `nib` repo on disk (e.g. `~/.local/share/nib/repo`) so future `git pull && ./scripts/build-app.sh` updates pick up new releases, device manifests, and skills automatically.
- **Offer OS plugins:** After `--setup` reports installed OTD packages/filters/tools, offer to enable `Hs610Controls` (universal per-app filter) and any OS-relevant OpenTabletDriver filters or integrations (e.g., Hyprland IPC focus tracking + `notify-send` OSD on Linux, Accessibility focus tracking on macOS, Windows Ink / VMulti on Windows).
- **Icons & assets:** When installing or extending UI assets, keep the official **Coolicons (`ci:*`) rounded dualtone** icon set in `app/assets/icons/` (installed to `~/.local/share/tablet-controls/icons`) and official app logos in `app/assets/apps/` — do not substitute random or generated icons.
