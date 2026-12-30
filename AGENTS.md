# AGENTS.md

Guidelines for coding agents working in **nib** — a universal, cross-OS native GPU desktop controller for OpenTabletDriver drawing tablets written in [Blood](https://github.com/anomalyco/blood) (`pkg/ui` + `wgpu-native`), paired with a universal OpenTabletDriver 0.6.8 C# filter plugin.

## Repository Layout

```text
app/                          # Native Blood GPU app (device-agnostic; floating overlay + daemon + setup)
plugin/                       # Universal OpenTabletDriver 0.6.8 C# filter plugin & regression tests (net10.0)
devices/                      # Declarative multi-device registry (zero-conflict PR target)
  device.schema.json          # JSON Schema (draft 2020-12) for device manifests
  README.md                   # Supported device table & PR scope rules
  <brand>-<model>/
    device.json               # USB IDs, OTD profile, capabilities, control coordinates, ring modes
    assets/
      tablet.png              # Clean top-down official tablet product PNG
      pen.png                 # Clean vertical official pen product PNG (optional)
skills/
  tablet-setup/SKILL.md       # Install prerequisites, OTD filter, daemon, keybind & device setup
  add-tablet-device/SKILL.md  # Add a new tablet via a data-only Pull Request
assets/brand/                 # App icon and vector brand mark
examples/settings.json        # Starter settings file
scripts/                      # Build & wgpu-native helpers
omarchy/                      # Optional Omarchy status-bar widget
install.sh                    # Linux/macOS installer (auto-detects USB tablet or routes to PR skill)
install.ps1                   # Windows installer
workspace.blood               # Blood workspace root (toolchain 0.0.27)
```

## Choose the Right Workflow

1. **Install or configure an already-supported tablet:**
   Follow [`skills/tablet-setup/SKILL.md`](skills/tablet-setup/SKILL.md).
   Once built/installed, run:
   ```sh
   tablet-controls --setup           # Inspect OS, free keybind, background daemon, and OTD plugins
   tablet-controls --setup --apply   # Configure user service (systemd / LaunchAgent / Startup) & keybind
   ```
   Runtime modes:
   - `tablet-controls` — floating overlay panel above windows (`Esc` or outside click dismisses)
   - `tablet-controls --daemon` — zero-GPU-idle background daemon (~3 MB RSS, 0% CPU)
   - `tablet-controls toggle` — instant show/hide toggle for keybindings
   - `tablet-controls --window` — standard OS-decorated window

2. **Add a new drawing tablet (data-only PR):**
   Follow [`skills/add-tablet-device/SKILL.md`](skills/add-tablet-device/SKILL.md):
   1. Search the web for the **official manufacturer user manual PDF & spec sheet** to verify exact key order, ring/dial modes, soft keys, active area (`mm`), and pen model/buttons/pressure.
   2. Gather exact USB `vendorId`, `productIds`, and `productNames` from the connected device and the exact `otd.tabletName` from OpenTabletDriver.
   3. Search for **official, clean product photos** and save cropped PNGs to `devices/<brand>-<model>/assets/tablet.png` (and `pen.png` if applicable).
   4. Create `devices/<brand>-<model>/device.json` matching [`devices/device.schema.json`](devices/device.schema.json).
   5. Validate with `./tablet-controls --validate-devices` and visually inspect 2× headless renders for alignment.
   6. Append a single row for the tablet to [`devices/README.md`](devices/README.md) and open a PR using [`.github/PULL_REQUEST_TEMPLATE/add_device.md`](.github/PULL_REQUEST_TEMPLATE/add_device.md).

## Merge-Conflict-Free PR Rule

Multiple users' coding agents add devices in parallel. To keep device PRs conflict-free:

- **Only touch:**
  - `devices/<brand>-<model>/` (new directory with `device.json` and `assets/*.png`)
  - `devices/README.md` (add one row to the supported devices table)
- **Do NOT touch** when adding a device:
  - `app/` (device-agnostic Blood UI code)
  - `plugin/` (universal OpenTabletDriver C# filter)
  - `devices/device.schema.json`
  - any other `devices/<other-slug>/` directory

## Icon & Visual Asset Standard

- **UI icons (`app/assets/icons/`):** Use official **Coolicons** (`ci:*`, rounded `2px` stroke) styled as **rounded dualtone** (`18–22%` inner fill matching stroke) in the **nib** palette (`#D83B38` primary, `#77746F` muted, `#131313` ink, `#FFFFFF` on red accents) at `48×48` RGBA PNG. Never invent random icons or mix unrelated icon packs; pick semantically accurate Coolicons glyphs (avoid empty rectangles or spindly non-Coolicons glyphs).
- **Hardware & app assets:** Use official manufacturer product photos (`devices/<slug>/assets/{tablet,pen}.png`) and official app logos (`app/assets/apps/*.png`).

## Verification Commands

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
./scripts/build-app.sh
./tablet-controls --validate-devices
dotnet build plugin/Hs610Controls.csproj -c Release
dotnet run --project plugin/tests/Hs610Controls.RegressionTests.csproj
```

2× headless UI renders for device PRs:

```sh
./tablet-controls --demo --device <slug> --tab tablet --headless-render /tmp/<slug>-tablet.png --frames 2
./tablet-controls --demo --device <slug> --tab pen --headless-render /tmp/<slug>-pen.png --frames 2
```
