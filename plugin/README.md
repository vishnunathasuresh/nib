# HS610 Controls

This is a native OpenTabletDriver 0.6.8 Linux filter for the Huion HS610. It
implements the OTD `IPositionedPipelineElement<IDeviceReport>` API and is meant
to be added to the HS610 Artist Mode profile as the `HS610 Controls` filter.

Build the plugin and its local regression harness with:

```text
dotnet build Hs610Controls.csproj
dotnet run --project tests/Hs610Controls.RegressionTests.csproj
```

The parent task owns packaging, installation, OTD profile changes, and live
device testing. This directory intentionally contains no install script and the
implementation does not edit the shared settings file.

## Configuration

The filter reads:

```text
${XDG_CONFIG_HOME:-$HOME/.config}/hs610-controls/settings.json
```

The file is polled by a bounded background monitor, so an editor may replace it
atomically. Missing, temporarily unreadable, or invalid files keep the previous
valid snapshot; the initial snapshot is disabled. A minimal configuration is:

```json
{
  "enabled": false,
  "global": {
    "pressKeys": true,
    "softKeys": false,
    "touchRing": true,
    "pressureGamma": 1,
    "bindings": {
      "express.1": "Control+Z",
      "pen.1": "Escape",
      "ring.zoom.cw": "Plus",
      "ring.zoom.ccw": "Minus",
      "ring.brush.cw": "RightBracket",
      "ring.brush.ccw": "LeftBracket",
      "ring.scroll.cw": "ScrollUp",
      "ring.scroll.ccw": "ScrollDown",
      "ring.cw": "ScrollUp",
      "ring.ccw": "ScrollDown",
      "ring.center": "Space",
      "soft.1": ""
    }
  },
  "apps": {
    "krita": { "bindings": { "express.1": "E" } }
  }
}
```

App keys are exact Hyprland `class`/`initialClass` values compared
case-insensitively. The current class wins if both it and the initial class have
entries. App overrides inherit every missing group, gamma, and individual
binding from `global`; an empty action is deliberately unassigned. New ring
bindings inherit from an app, then global settings. The two scroll bindings
additionally fall back to the effective legacy `ring.cw`/`ring.ccw` binding
before using their factory defaults. `ring.center` remains accepted for
compatibility but is not invoked while custom touch-ring control is active.

With remapping enabled and the effective `touchRing` group enabled, the center
press cycles Canvas Zoom, Brush Size, and Page Scroll. It starts at Canvas Zoom,
changes only on a center rising edge, and reports the selected mode through the
user-session `notify-send` command. The mode is retained across focus and
configuration reloads. The filter tracks focus with Hyprland's Unix
event/command sockets and never runs a process per tablet report.

Actions are OTD keyboard names or `+` chords, `MouseLeft`, `MouseMiddle`,
`MouseRight`, `ScrollUp`, `ScrollDown`, or an empty string. Invalid non-empty
actions are logged and suppressed while custom control is active, rather than
falling through to a possibly unintended stock binding.

When `enabled` is false, the report and the stock OTD binding path pass through
untouched. When a group is enabled, the filter emits its configured actions and
suppresses the corresponding stock report fields: 12 express keys, two official
HS610 pen switches, wheel center, and the absolute ring. Pen position, pressure,
and tilt remain available for Artist Mode drawing; `pressureGamma` only changes
pressure while custom control is enabled. An out-of-range report and focus or
configuration changes release held custom actions.

Soft-key packets are not claimed. See
[`IMPLEMENTATION_NOTES.md`](IMPLEMENTATION_NOTES.md) for the evidence and the
explicitly opt-in, pressure-safe pen-zone fallback.
