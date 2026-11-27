# Implementation notes and evidence

## OTD 0.6.8 API choice

The filter is a pre-transform `IPositionedPipelineElement<IDeviceReport>`. OTD
constructs filters as plugin types and injects `IVirtualKeyboard`,
`IMouseButtonHandler`, and `IMouseScrollHandler`; the filter also receives the
`TabletReference`. It does not replace Artist Mode or the tablet parser. Being
pre-transform means the filter reads raw digitizer coordinates for the optional
soft-zone fallback and leaves OTD's position transformation, output area,
pressure handler, tilt handler, and virtual tablet path in place.

The checked local OTD 0.6.8 source/API is the build reference. In particular:

- `OpenTabletDriver.Plugin` 0.6.8 is the project package reference.
- `IAuxReport.AuxButtons` is used for express keys.
- `IWheelButtonReport.WheelButtons` is used for the ring center button.
- `IAbsoluteWheelReport.AnalogPositions` is used for the touch ring.
- OTD's Linux virtual keyboard exposes names such as `Control`, `Shift`, `Alt`,
  `Application`, `Escape`, and `Z`; the plugin validates every configured key
  against the injected `SupportedKeys` set.
- The installed OTD 0.6.8 daemon also exposes the default ring key names
  `Plus`, `Minus`, `RightBracket`, and `LeftBracket`; the filter uses those
  exact names for Canvas Zoom and Brush Size defaults. The desktop companion
  keeps the same defaults for effective-profile resolution.

## HS610 report evidence

The official 0.6.8 HS610 configuration in the OTD source defines:

- VID `0x256C`, PID `0x0064` (the current host logs identify the connected
  device as `256C:0064`).
- Digitizer maximums `50800 x 31750`, pen maximum pressure `8191`, and two pen
  buttons.
- 12 auxiliary buttons.
- One absolute wheel with `AbsoluteWheelMax: 11` and one wheel button.
- `HuionTiltReportParser`, which routes `0xE0` reports through
  `InspiroyAuxReport` and `0xF0` reports through `HuionWheelReport`.
- `HuionWheelReport` decodes byte 5 as `null` for zero (touch lift/idle) or
  `byte5 - 1`, yielding ring positions `0..11`.

The upstream HS610 wheel evidence is in
[OpenTabletDriver issue #1367](https://github.com/OpenTabletDriver/OpenTabletDriver/issues/1367),
where the recorded `08 E0 ... 00 10 ...` transition is the ring button and the
`08 F0 ...` sequence shows ring values advancing through `03`–`09` and back to
`00`. The implementation treats an increasing decoded ring position as
counter-clockwise and decreasing as clockwise. This is a documented direction
assumption from that recording and still needs physical confirmation on this
specific unit/firmware.

The upstream tablet table lists HS610 as supported but does not list soft-key
support. The official 0.6.8 JSON also has no soft-key specification. Therefore
the filter does **not** reinterpret undocumented auxiliary bits or invent a
packet layout for `soft.1`–`soft.16`.

## Explicit soft-zone fallback

For testing a known physical workflow without pretending it is hardware packet
support, an optional object may be added under `global`:

```json
"softZones": {
  "enabled": true,
  "heightPercent": 6,
  "armPenButton": 1
}
```

This fallback is disabled unless both `softKeys` and `softZones.enabled` are
true. It divides the top `heightPercent` of the raw digitizer area into 16
columns and pulses `soft.1`–`soft.16` only when the selected pen switch is held
and pressure is exactly zero. The original tablet report is never suppressed or
changed by this path. Pressure-bearing drawing cannot trigger it, and leaving
the strip disarms it. The calibration assumptions are deliberately narrow:
physical top edge, raw unrotated coordinates, a hover-only pen switch gesture,
and `heightPercent` between 1 and 20. If those assumptions are not acceptable,
leave `softZones` absent; soft bindings then remain inert.

## Safety and known limits

- Config changes and focus changes release held key/mouse actions under the
  engine lock. The next report uses the new app mapping. Scroll actions are
  pulses and never held.
- Ring center mode changes are rising-edge-only. A mode transition clears the
  touch position so a center press or touch lift cannot create a stale delta;
  the mode itself survives normal focus/profile reloads. Notifications are
  queued through a bounded worker so `notify-send` is never run on the report
  thread and is best-effort when the user session is unavailable.
- Out-of-range reports release custom pen and express states so a pen
  removal cannot leave a virtual input held.
- A custom press group suppresses only the two official pen switch slots. The
  HS610 parser can carry an extra pen-button bit; it is intentionally left
  untouched because the official HS610 specification exposes two switches.
- The implementation uses OTD's virtual input interfaces exactly as provided by
  the host. It has not installed the DLL, changed the OTD profile, changed the
  shared config, or physically verified the ring direction/soft-zone calibration
  on the connected tablet.
