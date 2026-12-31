<p align="center"><img src="assets/readme/hero.svg" alt="nib. — Don't adapt. Remap. Built with Blood. Powered by OpenTabletDriver." width="1000"></p>

<p align="center">
  <img alt="Built with Blood" src="https://img.shields.io/badge/built_with-Blood_%2B_wgpu-D83B38?style=flat&amp;labelColor=131313">
  <img alt="Powered by OpenTabletDriver 0.6.8" src="https://img.shields.io/badge/OpenTabletDriver-0.6.8-EDE9DF?style=flat&amp;labelColor=131313">
  <img alt="Runs on Linux, macOS and Windows" src="https://img.shields.io/badge/runs_on-Linux%2C_macOS_and_Windows-D83B38?style=flat&amp;labelColor=131313">
  <a href="https://github.com/vishnunathasuresh/nib/actions/workflows/validate.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/vishnunathasuresh/nib/validate.yml?branch=main&amp;style=flat&amp;label=ci&amp;color=EDE9DF&amp;labelColor=131313"></a>
</p>

**A native GPU controller for every [OpenTabletDriver](https://opentabletdriver.net/) drawing tablet**, in pure [Blood](https://github.com/anomalyco/blood), for Linux, macOS and Windows, in one 3.4 MB program. Press a shortcut, remap a key or active area, dismiss — **0 MB GPU** and **3.2 MB RAM** while it waits.

Paste this to your coding agent, or [install it yourself](#install):

```text
Set up nib from https://github.com/vishnunathasuresh/nib and read its skill.
```

<p align="center"><img src="assets/readme/numbers.svg" alt="3.2 MB memory while hidden, 3.4 MB on disk, 0 MB GPU when dismissed, 0% CPU while waiting" width="900"></p>

<p align="center"><img src="assets/readme/device-map.webp" alt="nib floating overlay showing the Huion HS610 hardware map, borderless shortcut callouts, per-app profiles, and multi-device switcher" width="900"></p>

## The numbers

<p align="center"><img src="assets/readme/memory.svg" alt="Memory while waiting: nib daemon 3.2 MB, nib plus OTD daemon 4.7 MB, Wacom Center ~45 MB, Huion Tablet ~65 MB, XPPen PenTablet ~85 MB" width="900"></p>

<p align="center"><img src="assets/readme/disk.svg" alt="Size on disk: nib 3.4 MB, OpenTabletDriver GTK UX 16 MB, XPPen PenTablet ~200 MB, Wacom Center 6.4 350 MB" width="900"></p>

| | nib | OTD GTK UX | Huion Tablet | XPPen PenTablet | Wacom Center 6.4 |
| --- | --- | --- | --- | --- | --- |
| Memory while hidden | **3.2 MB** (`4.7 MB` w/ OTD) | stays open / .NET + GTK | ~50–100 MB | ~30–150 MB | ~30–60 MB |
| GPU while hidden | **0 MB** | keeps surface while open | keeps tray/Qt UI | keeps tray/Qt UI | keeps helper UI |
| Size on disk | **3.4 MB** (`3.8 MB` w/ assets) | 16 MB (`32 MB` full OTD) | ~33 MB Linux / ~150 MB win | ~150–250 MB | 305–356 MB installer (`500+ MB` installed) |
| Cold wake / frame | **3.1 ms** / **2.5 ms** GPU | .NET runtime startup | Qt startup | Qt startup | Electron / web services |
| Multi-brand tablets | **Any OTD tablet** | Any OTD tablet | Huion only | XPPen only | Wacom only |
| Per-app focus profiles | **Yes** | No | Windows / macOS | Windows / macOS | Windows / macOS |
| Made with | Blood + wgpu-native | C# + GTK | C++ + Qt | C++ + Qt | Native + Web UI |

<details>
<summary>How this was measured, and vendor driver notes</summary>

Measured on 30 December 2026 on Arch Linux (Hyprland / Wayland):

- **`nib --daemon`** idle footprint read directly from `/proc/<pid>/smaps_rollup`: **3,236 kB PSS** (3.2 MB), **724 kB Private_Dirty**, **7,144 kB RSS**, **0 kB Swap**, **0% CPU**, **0 MB GPU** (no Vulkan/Metal/D3D12 context exists while dismissed).
- **`OpenTabletDriver.Daemon` 0.6.8** running on the same session: **1,501 kB PSS** (1.5 MB) — giving **4.7 MB PSS** combined for both background daemons.
- **Disk sizes on this machine:** `tablet-controls` release binary is **3.4 MB** (`3,532,552` bytes), universal OTD filter DLL is **64 KB**, icons & device registry assets are **316 KB**. Installed `opentabletdriver` 0.6.8 package is **31.54 MiB** total, with `OpenTabletDriver.UX.Gtk` alone at **16 MB**.
- **Latency:** `./tablet-controls --list-devices` cold execution measured at **3.1 ms**; headless 2× Vulkan GPU frame submit measured at **2,454 µs (2.5 ms)**.
- **Vendor suites:** Wacom 6.4 official installers are 305–356 MB on Windows and 180–188 MB on macOS (500 MB–1 GB installed), with ~30–60 MB typical background RAM. Huion's official Linux `.deb` installs to ~33 MB while Windows/macOS bundles run ~100–200 MB with ~50–100 MB typical idle RAM. XPPen PenTablet v3/v4 installs to ~150–250 MB with ~30–150 MB typical idle RAM. All three vendor drivers also have widely reported multi-GB background memory leaks across sleep/wake cycles.

</details>

## What it does

| Working area | Pen & pressure |
| --- | --- |
| <img src="assets/readme/working-area.webp" alt="Live screen-to-tablet vertical working area projection with rotation and presets"> | <img src="assets/readme/pen.webp" alt="Stylus barrel button bindings, live gamma pressure curve with midpoint readout, and mouse mode"> |
| Projects a live capture of your actual desktop straight onto your tablet. Presets (`Full`, `Screen Ratio`, `75%`, `50%`), `0° / 90° / 180° / 270°` rotation, aspect lock, clipping, and mouse mode. | Tune a live gamma curve with a `50%` midpoint readout and feel presets (`Soft`, `Linear`, `Firm`, `Heavy`), remap barrel buttons, and toggle pen mouse mode. |

| Soft keys | OpenTabletDriver plugins |
| --- | --- |
| <img src="assets/readme/soft-keys.webp" alt="16 pen-zone soft keys mapped across the top strip of the tablet"> | <img src="assets/readme/plugins.webp" alt="Live OpenTabletDriver package, filter pipeline, and tool manager"> |
| Configure touch and pen-zone soft keys with live arm-button preview and per-app overrides. | Inspect installed OTD packages, toggle per-tablet filters and driver-wide tools, install `.zip` plugins, remove packages, and verify state before saving defaults. |

`nib` opens as a floating overlay centered above your windows (`Esc` or click outside to dismiss; `--window` for a regular window), automatically discovers every tablet connected to OpenTabletDriver, and swaps express keys, ring modes, and pen bindings automatically as focus moves between apps like Krita, Blender, and Inkscape.

## Install

Run the universal installer — it detects your connected USB tablet automatically:

```sh
# Linux / macOS
./install.sh
```

```powershell
# Windows (PowerShell)
.\install.ps1
```

Then configure a free global shortcut, background daemon service, and OS-relevant OpenTabletDriver plugins in one step:

```sh
tablet-controls --setup           # Inspect OS, scan for a free keybind, check daemon & OTD plugins
tablet-controls --setup --apply   # Install user service (systemd / LaunchAgent / Startup) & keybind
```

| Runs on | Daemon & shortcut | Per-app focus tracking |
| --- | --- | --- |
| **Linux (Wayland / Hyprland)** | `systemd --user` + live `hyprctl` free-keybind scan; `wlr-layer-shell` overlay | Hyprland IPC socket |
| **Linux (Sway / GNOME / KDE / X11)** | `systemd --user` + desktop shortcut guidance | Active window fallback |
| **macOS** | `launchd` LaunchAgent + `NSPanel` floating overlay | Frontmost app via AppleScript |
| **Windows** | Startup entry + borderless topmost panel | Win32 foreground process |

To build from source, you need [Blood](https://github.com/anomalyco/blood) (`0.0.28`), Clang, and `wgpu-native` v29 (Linux):

```sh
export PATH="$HOME/.blood/bin:$PATH"
./scripts/install-wgpu-native.sh --system   # once on Linux
blood test
./scripts/build-app.sh
```

## Supported devices & adding yours

Every OpenTabletDriver-compatible tablet works live out of the box for working area, rotation, pen, plugins, and bindings. Devices in [`devices/`](devices/README.md) also ship with exact interactive hardware maps and official product photography:

| Slug | Tablet | Brand | Express Keys | Touch Ring / Dial | Soft Keys | OTD Profile |
| --- | --- | --- | --- | --- | --- | --- |
| `huion-hs610` | Huion HS610 | Huion | 12 | Yes (3 modes) | 16 (pen zones) | `Huion HS610` |

**Not in the table yet?** `nib` is structured so multiple users' coding agents can add tablets in parallel without merge conflicts. Paste this to your coding agent:

```text
Add my drawing tablet to https://github.com/vishnunathasuresh/nib using skills/add-tablet-device/SKILL.md.
```

Your agent will follow [`AGENTS.md`](AGENTS.md) and [`skills/add-tablet-device/SKILL.md`](skills/add-tablet-device/SKILL.md):
1. Look up the official manufacturer manual PDF & spec sheet for exact key order, ring modes, soft keys, active area, and pen specs.
2. Read exact USB `vendorId`, `productIds`, `productNames`, and `otd.tabletName`.
3. Source clean official product PNGs into `devices/<brand>-<model>/assets/`.
4. Author `devices/<brand>-<model>/device.json`, validate with `--validate-devices`, verify 2× headless renders, and open a **data-only Pull Request** touching only `devices/<brand>-<model>/` and one row in [`devices/README.md`](devices/README.md) — never `app/` or `plugin/`.

## CLI & checks

<details>
<summary>CLI flags, repository layout, and verification commands</summary>

| Flag | Description |
| --- | --- |
| `--device <slug>` | Select a device from `devices/` (auto-selects first connected USB tablet by default) |
| `--list-devices` | Print integrated devices (`id`, `name`, `vid`, `otd.tabletName`) |
| `--validate-devices` | Validate every `devices/*/device.json` manifest and exit |
| `--tab <tablet\|area\|pen\|soft\|plugins>` | Open directly on a specific tab |
| `--daemon` | Run the zero-GPU-idle background daemon |
| `toggle` (`--toggle`) | Toggle the floating overlay panel open/closed |
| `--setup` / `--setup --apply` | Inspect (and optionally install) free keybind, daemon service, and OTD plugin guidance |
| `--window` / `--panel` | Standard OS window or floating overlay panel (default) |
| `--demo` | Preview mode with sample profiles and mock plugin state |
| `--headless-render out.png --frames 2` | Render a 2× GPU PNG screenshot offscreen |

```text
AGENTS.md                     # Coding-agent entry point & zero-conflict device PR rules
app/                          # Device-agnostic native Blood GPU app (overlay + daemon + setup)
plugin/                       # Universal OpenTabletDriver 0.6.8 C# filter plugin & regression tests
devices/                      # Declarative multi-device registry & JSON Schema (draft 2020-12)
skills/                       # Ready-to-run coding agent skills (tablet-setup & add-tablet-device)
assets/                       # Brand mark, icon, and README visuals
scripts/                      # Build & wgpu-native helpers
```

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check && blood test
./tablet-controls --validate-devices
dotnet build plugin/Hs610Controls.csproj -c Release
dotnet run --project plugin/tests/Hs610Controls.RegressionTests.csproj
```

</details>

---

[Contributing](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [GPL-3.0 License](LICENSE) · [Supported Devices](devices/README.md) · [Agent Guide](AGENTS.md) · [Setup Skill](skills/tablet-setup/SKILL.md) · [Add Device Skill](skills/add-tablet-device/SKILL.md)
