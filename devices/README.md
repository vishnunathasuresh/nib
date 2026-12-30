# Integrated Devices

Each subdirectory under `devices/` describes a drawing tablet supported by **nib**.

## Currently Integrated

| Slug | Tablet | Brand | Express Keys | Touch Ring | Soft Keys | OTD Profile Name |
| --- | --- | --- | --- | --- | --- | --- |
| `huion-hs610` | Huion HS610 | Huion | 12 | Yes (3 modes) | 16 (pen zones) | `Huion HS610` |

## Directory Structure

```text
devices/
  device.schema.json          # JSON Schema for device.json
  <brand>-<model>/
    device.json               # Hardware IDs, OTD mapping, control coordinates, ring modes
    assets/
      tablet.png              # Top-down official tablet product image (PNG, transparent or clean edges)
      pen.png                 # Optional official pen product image (PNG)
```

## Adding a New Tablet (Zero-Conflict PRs)

Use the included agent skill at [`skills/add-tablet-device/SKILL.md`](../skills/add-tablet-device/SKILL.md) (see also [`AGENTS.md`](../AGENTS.md)) to inspect your tablet, build `devices/<slug>/device.json`, verify it with `blood test` + `./tablet-controls --validate-devices`, and open a Pull Request.

To keep parallel agent PRs free of merge conflicts, **only modify**:
1. `devices/<brand>-<model>/` (new manifest + PNG assets)
2. `devices/README.md` (append a single row to the table above)

CI (`.github/workflows/validate.yml`) automatically validates every `devices/*/device.json` manifest, verifies referenced PNG assets exist inside the device directory with no path traversal, and runs the plugin regression tests.
The Astro website (`site/`) also reads `devices/*/device.json` and syncs `devices/*/assets/*.png` automatically at build time — so merging a data-only device PR publishes the tablet to the website's Supported Devices showcase with zero edits to `site/`.

### PR Checklist

1. Official manufacturer manual PDF / spec sheet checked (key count/order, ring/dial modes, soft keys, active area, pen buttons).
2. `devices/<slug>/device.json` matches [`devices/device.schema.json`](device.schema.json) and passes `./tablet-controls --validate-devices`.
3. `usb.vendorId`, `usb.productIds`, and `usb.productNames` are verified from real hardware (exact USB product descriptor to avoid collisions on shared VID/PIDs).
4. `otd.tabletName` matches the exact name reported by OpenTabletDriver (`otd listfilters` / OTD export).
5. `assets/tablet.png` (and `assets/pen.png` if applicable) are official, crisp, cleanly cropped PNGs with coordinates matching `controls.express`, `controls.pen`, and `controls.soft`.
6. `blood test` passes and 2× headless renders are attached to the PR.
