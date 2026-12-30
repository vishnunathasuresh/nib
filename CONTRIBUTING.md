# Contributing a Drawing Tablet

**nib** is organized around a declarative device registry under [`devices/`](devices/).
Adding a new OpenTabletDriver-supported tablet is a data-only Pull Request — no changes to the native Blood UI (`app/`) or universal OTD filter (`plugin/`) are required.

## Zero-Conflict PR Scope

Multiple contributors and coding agents add tablets in parallel. Keep every device PR strictly scoped to:

- `devices/<brand>-<model>/` (`device.json` and `assets/*.png`)
- `devices/README.md` (one new row in the supported devices table)

Do **not** modify `app/`, `plugin/`, `devices/device.schema.json`, or another device's directory in a device PR.

## Fast Path (Coding Agent)

Point your coding agent at [`AGENTS.md`](AGENTS.md) or directly at [`skills/add-tablet-device/SKILL.md`](skills/add-tablet-device/SKILL.md).
It walks through official manual PDF review, official product image sourcing, USB & OpenTabletDriver inspection, coordinate measurement, validation, 2× headless renders, and opening a PR using [`.github/PULL_REQUEST_TEMPLATE/add_device.md`](.github/PULL_REQUEST_TEMPLATE/add_device.md).

## Manual Checklist

1. Review the official manufacturer manual PDF and spec sheet to verify express key count/order, ring/dial modes, soft keys, active area (`mm`), and pen model/buttons.
2. Source official product photos and save cleanly cropped PNGs in `devices/<brand>-<model>/assets/tablet.png` (and `pen.png` if applicable).
3. Verify exact USB `vendorId`, `productIds`, and `productNames` from real hardware (`/sys/bus/usb/devices` on Linux, PnP/USB IDs on Windows/macOS) and exact `otd.tabletName` from OpenTabletDriver.
4. Create `devices/<brand>-<model>/device.json` matching [`devices/device.schema.json`](devices/device.schema.json).
5. Run validation and tests:
   ```sh
   export PATH="$HOME/.blood/bin:$PATH"
   blood check
   blood test
   ./scripts/build-app.sh
   ./tablet-controls --validate-devices
   dotnet run --project plugin/tests/Hs610Controls.RegressionTests.csproj
   ```
6. Visually verify the 2× headless renders:
   ```sh
   ./tablet-controls --demo --device <brand>-<model> --tab tablet --headless-render /tmp/<brand>-<model>-tablet.png --frames 2
   ./tablet-controls --demo --device <brand>-<model> --tab pen --headless-render /tmp/<brand>-<model>-pen.png --frames 2
   ```
7. Add one row for your tablet in [`devices/README.md`](devices/README.md) and open a Pull Request with the 2× renders attached.
