<p align="center">
  <img src="assets/brand/banner.png" alt="nib. — Don't adapt. Remap. Built with Blood. Powered by OpenTabletDriver." width="100%" />
</p>

<p align="center">
  <a href="https://github.com/vishnunathasuresh/nib/actions/workflows/validate.yml"><img src="https://img.shields.io/github/actions/workflow/status/vishnunathasuresh/nib/validate.yml?branch=main&style=flat-square&label=ci&color=D83B38&labelColor=131313" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/platform-Linux%20%7C%20macOS%20%7C%20Windows-EDE9DF?style=flat-square&labelColor=131313" alt="Platform: Linux | macOS | Windows" />
  <img src="https://img.shields.io/badge/OpenTabletDriver-0.6.8-EDE9DF?style=flat-square&labelColor=131313" alt="OpenTabletDriver 0.6.8" />
  <img src="https://img.shields.io/badge/built%20with-Blood%20%2B%20wgpu-D83B38?style=flat-square&labelColor=131313" alt="Built with Blood + wgpu" />
</p>

<p align="center">
  <strong>Your drawing tablet shouldn't force your workflow to bend around vendor bloat.</strong><br />
  <strong>nib.</strong> is a fast, native GPU overlay controller for <a href="https://opentabletdriver.net/">OpenTabletDriver</a> tablets — remap express keys, dials, pen pressure, soft keys, and live screen-to-tablet working area per app, across Linux, macOS, and Windows.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#why-nib">Why nib</a> ·
  <a href="#supported-devices">Devices</a> ·
  <a href="#add-your-tablet">Add Your Tablet</a> ·
  <a href="#cli">CLI</a>
</p>

---

## Why nib

Most tablet utilities either ship heavy Electron/vendor daemons tied to one OS or leave you editing raw JSON by hand. **nib.** gives every OpenTabletDriver tablet a crisp, instant hardware studio that stays out of your way until you press a key.

| | What you get |
| --- | --- |
| **Instant floating overlay** | Opens centered above your windows with a native shadow (`Esc` or click outside to dismiss). Use `--window` whenever you want a regular window. |
| **Zero-GPU-idle daemon** | `--daemon` holds ~7 MB RSS and **0 MB GPU memory** while idle. Hit your shortcut (`nib toggle`) to summon or dismiss instantly. |
| **Per-app profiles** | Automatic active-window focus tracking swaps express keys, ring modes, and pen bindings as you move between Krita, Blender, Inkscape, or anything else. |
| **Visual working area** | Projects a live capture of your actual desktop straight onto your tablet photo with `0° / 90° / 180° / 270°` rotation, presets, aspect lock, and mouse mode. |
| **Pressure & soft keys** | Tune a live gamma curve with midpoint readout, swap barrel buttons, and configure touch/pen soft-key zones. |
| **Real OTD plugins** | Inspect packages, toggle per-tablet filters and driver-wide tools, install `.zip` plugins, and save defaults with readback verification. |
| **Agent-native registry** | Every tablet lives in `devices/<brand>-<model>/`. Parallel coding agents can add new tablets via zero-conflict, data-only Pull Requests. |

---

## Install

### Linux / macOS

```sh
./install.sh
```

### Windows (PowerShell)

```powershell
.\install.ps1
```

What the installer handles automatically:

1. **Detects your connected USB tablet** (or pass `--device <slug>` / `-Device <slug>`).
2. **If supported:** verifies [Blood](https://github.com/anomalyco/blood) & `wgpu-native` v29 (Linux), runs tests, builds and installs the binary, copies the `devices/` registry, initializes `settings.json`, and installs the universal OpenTabletDriver filter plugin when `otd` + `dotnet` are available.
3. **If not yet integrated:** prints your exact USB VID/PID/product and gives you a ready-to-paste prompt for [`skills/add-tablet-device/SKILL.md`](skills/add-tablet-device/SKILL.md).

After installing, bind a free shortcut and enable the background daemon in one command:

```sh
tablet-controls --setup           # Inspect OS, free keybind, daemon service, and OTD plugins
tablet-controls --setup --apply   # Install user service (systemd / LaunchAgent / Startup) & keybind
```

---

## Supported Devices

Any OpenTabletDriver-compatible tablet you connect is discovered live automatically for working area, rotation, pen, plugins, and bindings. Devices below also ship with full interactive hardware maps and official product photography:

| Slug | Tablet | Brand | Express Keys | Touch Ring / Dial | Soft Keys | OTD Profile |
| --- | --- | --- | --- | --- | --- | --- |
| `huion-hs610` | Huion HS610 | Huion | 12 | Yes (3 modes) | 16 (pen zones) | `Huion HS610` |

See [`devices/README.md`](devices/README.md) for the full registry guide.

---

## Add Your Tablet

**nib.** is built so multiple users — and their coding agents — can add devices in parallel without merge conflicts.

Point your agent at [`skills/add-tablet-device/SKILL.md`](skills/add-tablet-device/SKILL.md) (or [`AGENTS.md`](AGENTS.md)). It will:

1. Search for your tablet's **official manufacturer manual PDF & spec sheet** to verify key order, ring/dial modes, soft keys, active area (`mm`), and pen specs.
2. Capture exact USB `vendorId`, `productIds`, `productNames`, and `otd.tabletName`.
3. Source clean **official product photos** into `devices/<brand>-<model>/assets/`.
4. Author `devices/<brand>-<model>/device.json`, validate it, inspect 2× headless renders, and open a PR touching **only** `devices/<brand>-<model>/` and one row in [`devices/README.md`](devices/README.md).

> **Zero-conflict rule:** Device PRs never touch `app/`, `plugin/`, or `devices/device.schema.json`. See [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

## CLI

```sh
export PATH="$HOME/.blood/bin:$PATH"
./scripts/install-wgpu-native.sh --system   # once on Linux
blood test
./scripts/build-app.sh
./tablet-controls
```

| Flag | Description |
| --- | --- |
| `--device <slug>` | Select a device from `devices/` (auto-selects first connected USB tablet by default) |
| `--list-devices` | Print integrated devices (`id`, `name`, `vid`, `otd.tabletName`) |
| `--validate-devices` | Validate every `devices/*/device.json` manifest and exit |
| `--tab <tablet\|area\|pen\|soft\|plugins>` | Open directly on a specific tab |
| `--daemon` | Run the zero-GPU-idle background daemon |
| `toggle` (`--toggle`) | Toggle the floating overlay panel open/closed |
| `--setup` / `--setup --apply` | Inspect (and optionally configure) keybind, daemon service, and OTD plugins |
| `--window` / `--panel` | Standard OS window or floating overlay panel (default) |
| `--demo` | Preview mode with sample profiles and mock plugin state |
| `--headless-render out.png --frames 2` | Render a 2× GPU PNG screenshot offscreen |

---

## Repository Layout

```text
app/                          # Native Blood GPU app (device-agnostic; floating overlay + daemon + setup)
plugin/                       # Universal OpenTabletDriver 0.6.8 C# filter plugin & regression tests (net10.0)
devices/                      # Declarative multi-device registry & JSON Schema (draft 2020-12)
  device.schema.json
  <brand>-<model>/
    device.json               # USB IDs, OTD profile, control coordinates, ring modes
    assets/{tablet,pen}.png
skills/
  tablet-setup/SKILL.md       # Install prerequisites, OTD filter, daemon, keybind & device setup
  add-tablet-device/SKILL.md  # Add a new tablet via a data-only Pull Request
assets/brand/                 # Banner, app icon, and geometric vector mark
examples/settings.json        # Starter settings file
scripts/                      # Build & wgpu-native helpers
omarchy/                      # Optional Omarchy status-bar widget
.github/                      # Device PR template & CI validation workflow
```

---

## Verification

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
./tablet-controls --validate-devices
dotnet build plugin/Hs610Controls.csproj -c Release
dotnet run --project plugin/tests/Hs610Controls.RegressionTests.csproj
```

---

<p align="center">
  <sub><strong>nib.</strong> — #131313 · #EDE9DF · #D83B38 · #77746F — Space Grotesk &amp; IBM Plex Mono</sub>
</p>
