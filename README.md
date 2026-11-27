# HS610 Controls

Configure the Huion HS610 from a Tauri desktop app or the Omarchy status bar.
Both editors share `${XDG_CONFIG_HOME:-$HOME/.config}/hs610-controls/settings.json`
with the OpenTabletDriver 0.6.8 filter. Custom controls are off by default.
Turn them on and save to apply the selected app profile, or All apps when
the focused Hyprland window has no profile.

## Desktop app

Build on Linux with Node.js, Rust, and the
[Tauri v2 system dependencies](https://v2.tauri.app/start/prerequisites/).

```sh
cd desktop
npm ci
npm run tauri build -- --no-bundle
./src-tauri/target/release/hs610-controls
```

Select a control on the device map to assign an action. The **Pen** tab
includes the pressure curve. App profiles inherit individual settings from
**All apps**. The desktop app checks for concurrent settings edits before saving.

With **Remapping** and **Touch ring** on, pressing the ring's center cycles
through **Canvas Zoom**, **Brush Size**, and **Page Scroll**. A desktop
notification names the new mode. Use **Ring bindings** on the device map to
edit each mode's clockwise and counterclockwise actions for the selected profile.

The tablet and pen images come from
[Huion's HS610 product image](https://www.huion.com/statics/hw/site/img/hs610-head-pic.png).

### OpenTabletDriver plugins

The desktop app's **Plugins** tab lists installed packages, filters for the
Huion HS610, and tools that run across the driver. **Install ZIP** opens a
local archive using OpenTabletDriver's installer. Use a plugin release that
supports your OpenTabletDriver version.

Filter and tool switches are drafts until you click **Apply to OpenTabletDriver**.
Apply saves the driver's current settings as defaults. Profile edits use the
separate **Save** icon beside the tabs. For HS610 remapping, enable the
**HS610 Controls** filter and turn on **Remapping**.

## Install

Build with the .NET 10 SDK. Package only the filter DLL:

```sh
dotnet build plugin/Hs610Controls.csproj -c Release
zip -j /tmp/Hs610Controls.zip plugin/bin/Release/net10.0/Hs610Controls.dll
otd installplugin /tmp/Hs610Controls.zip
otd listfilters
otd enabletabletfilters 'Huion HS610' Hs610Controls.Hs610ControlsFilter
otd save-defaults
```

Create the settings file on first install and link the Omarchy widget:

```sh
config_dir="${XDG_CONFIG_HOME:-$HOME/.config}"
mkdir -p "$config_dir/hs610-controls" "$config_dir/omarchy/plugins"
test -e "$config_dir/hs610-controls/settings.json" ||
  install -m 600 examples/settings.json "$config_dir/hs610-controls/settings.json"
ln -s "$PWD/omarchy/viz.hs610-controls" "$config_dir/omarchy/plugins/viz.hs610-controls"
omarchy-shell shell rescanPlugins
omarchy plugin enable viz.hs610-controls
omarchy-shell shell reloadConfig
```

Open **HS610 Controls** from the bar. Add an app from the window-class selector
or type its class. A profile can inherit or override individual settings.
Select a tablet control, then use **Capture** for a keyboard shortcut or
**Actions** for mouse and scroll bindings. The field also accepts OpenTabletDriver
key names such as `Control+Z`, `Space` and
`Escape`, plus `MouseLeft`, `MouseMiddle`, `MouseRight`, `ScrollUp` and
`ScrollDown`. Use **Inherit** to remove a per-app override.

Soft keys are opt-in pen zones. See the [filter notes](plugin/IMPLEMENTATION_NOTES.md)
for arming and calibration details. With the example settings, enable **Soft zones**,
then hover over a numbered zone while holding pen button 1. The tablet's existing working area stays
in OpenTabletDriver.

## Check

```sh
omarchy plugin validate omarchy/viz.hs610-controls
dotnet run --project plugin/tests/Hs610Controls.RegressionTests.csproj
cd desktop
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```
