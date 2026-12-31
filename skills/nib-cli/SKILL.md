---
name: nib-cli
description: Drive every nib drawing tablet feature headlessly via the `nib` CLI (devices, status, bindings, ring modes, pressure gamma, app profiles, soft keys, working area/rotation/tracking, OpenTabletDriver plugins, and Integrate-with-Agent prompts). Use whenever an agent wants to inspect, configure, or automate a user's drawing tablet without opening the GUI.
---

# nib CLI — Agent Control Reference

Use the `nib` CLI (`~/.local/bin/nib`, symlinked to `tablet-controls`) to control every aspect of **nib** and OpenTabletDriver **headlessly** with zero GPU initialization.

## Quick discovery

```sh
nib help        # Full command reference
nib status      # Connected state, OTD tablet name/version, filter status, settings path
nib devices     # Integrated devices/*/device.json + live OpenTabletDriver tablets
```

Pass `--device <slug-or-otd-name>` to target a specific tablet when multiple are connected.

## Bindings, control groups, pressure & profiles

```sh
# Master switch & control groups
nib settings get
nib settings set-enabled on
nib group pressKeys on
nib group touchRing on --profile org.kde.krita
nib group softKeys off

# Express keys, pen buttons, soft keys & ring modes
nib bind list
nib bind list --profile org.kde.krita
nib bind set express.1 "Control+Z"
nib bind set express.2 "Control+Shift+Z" --profile org.kde.krita
nib bind clear express.2 --profile org.kde.krita   # Reverts to All apps on profile

# Pressure curve (0.25 = softer, 1.0 = linear, 4.0 = firmer)
nib gamma get
nib gamma set 1.35
nib gamma set 0.85 --profile org.kde.krita

# Per-app profiles
nib profile list
nib profile add org.kde.krita
nib profile remove org.kde.krita

# Top-strip soft-key pen zones
nib softzone set --enabled on --height 6 --arm 1
```

## Working area, rotation & tracking mode (OpenTabletDriver)

```sh
nib area get
nib area set --mode "Full Area" --rotation 0 --tracking absolute
nib area set --mode "Screen Ratio" --aspect-lock on --clipping on --limit off
nib area set --rotation 180 --display 1
```

## OpenTabletDriver plugin ecosystem

```sh
nib plugin list
nib plugin catalog                            # Instant local cache / curated catalog
nib plugin catalog --refresh --category Smoothing
nib plugin enable filter Hs610Controls.Hs610ControlsFilter
nib plugin disable tool SomeToolPath
nib plugin install /abs/path/to/Plugin.zip
nib plugin uninstall PackageFolder
nib plugin prompt AbstractQbit/RadialFollow   # Prints full Integrate-with-Agent prompt
```

## UI, daemon & setup

```sh
nib toggle                    # Show/hide floating overlay panel
nib --daemon                  # Run zero-GPU-idle background daemon
nib --window                  # Open in standard OS-decorated window
nib setup [--apply]           # Inspect / install daemon, free keybind & plugins
nib --validate-devices        # Validate all devices/*/device.json manifests
```

## Notes for agents
- Settings edits are validated and saved atomically via `settings.json` with revision checks.
- Working area and plugin actions apply directly through `otd` and persist via `otd save-defaults`.
- Always check `nib status` before modifying a live tablet and report exact errors back to the user if `otd` is not running.
