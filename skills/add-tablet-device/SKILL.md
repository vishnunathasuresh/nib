---
name: add-tablet-device
description: Add support for a new drawing tablet to nib by creating a validated devices/<slug>/device.json manifest and PNG assets, visually verifying the Blood native UI render, and opening a Pull Request. Use when a user's tablet is not yet in devices/.
---

# Add a New Drawing Tablet (PR Workflow)

Use this skill to integrate a new drawing tablet into this repository so both the user and future users can install and configure it automatically.

## 1. Check if the device already exists

List `devices/` and inspect existing manifests. If the tablet is already listed, use [`skills/tablet-setup/SKILL.md`](../tablet-setup/SKILL.md) instead.

## 2. Search for the official manufacturer manual & spec sheet

Before mapping controls or capabilities, **search the web for the official manufacturer user manual PDF and spec sheet** for the exact tablet model (e.g., `<Brand> <Model> user manual pdf`).

Read the manual to verify full feature parity:
- Exact number and physical order of press/express keys
- Touch ring, dial, or touch strip modes (and center/mode button behavior)
- Printed soft keys / top strip count and physical bounds (if any)
- Active drawing area dimensions in millimeters (`Width × Height mm`) and supported rotations (`0° / 90° / 180° / 270°`)
- Stylus model, barrel button count, pressure levels, and pen modes (Absolute / Mouse / Tilt)

## 3. Gather exact USB hardware identifiers

With the tablet plugged in, read exact values from sysfs (do **not** guess VID/PID or product strings — many Huion/XP-Pen/Wacom tablets share VID/PID pairs and must be disambiguated by exact `product` name):

```sh
for d in /sys/bus/usb/devices/*; do
  [ -f "$d/idVendor" ] && [ -f "$d/idProduct" ] || continue
  echo "$(basename "$d"): VID=$(cat "$d/idVendor") PID=$(cat "$d/idProduct") PRODUCT=$(cat "$d/product" 2>/dev/null || echo '<none>')"
done
```

Record:
- `usb.vendorId` (4 lowercase hex digits, e.g. `"256c"`)
- `usb.productIds` (array of 4-hex-digit PIDs, e.g. `["0064", "006d"]`)
- `usb.productNames` (exact USB `product` descriptor strings)

## 4. Gather OpenTabletDriver metadata

Query OpenTabletDriver while the tablet is connected:

```sh
otd save /tmp/otd-export.json
grep -i '"Tablet"' /tmp/otd-export.json
otd listfilters
rm -f /tmp/otd-export.json
```

Record:
- `otd.tabletName` — exact tablet profile name in OTD (e.g. `"Huion HS610"`, `"XP-Pen Deco 01 V2"`, `"Wacom Intuos S"`)
- `otd.filterId`, `otd.filterName`, `otd.pluginPackage` — the OTD filter that consumes `settings.json`
- Capabilities (`pressKeys`, `touchRing`, `softKeys`, `pressureCurve`, `penButtons`) from the hardware and OTD's official tablet JSON.

## 5. Search for & prepare official product images (`PNG`)

Choose a lowercase kebab-case slug: `<brand>-<model>` (e.g., `xp-pen-deco-01-v2`, `wacom-intuos-s`).
Search the web for **official, high-resolution, clean product photography of the exact tablet model and its exact stylus/pen** (manufacturer product page, press kit, or manual renders — avoid generic placeholders or AI-generated tablet art so every device looks authentic and original):

Create `devices/<slug>/assets/`:
- `tablet.png` — clean straight-on top-down PNG of the exact tablet (~800px wide, transparent background or cleanly cropped edges).
- `pen.png` — clean vertical PNG of the exact bundled stylus (~108px wide, transparent background).

Convert WebP/JPEG assets to PNG and trim/remove solid backgrounds if needed (`magick input.webp -fuzz 8% -transparent white -trim +repage devices/<slug>/assets/tablet.png`), then record their exact pixel dimensions (`file devices/<slug>/assets/*.png`).

### UI Icons & App Logos Convention (for any UI / asset work)

- **UI icons (`app/assets/icons/`):** Always source official **Coolicons** (`ci:*` from `krystonschwarze/coolicons` / `api.iconify.design/ci`) — rounded `2px` stroke (`stroke-linecap="round" stroke-linejoin="round"`) rendered as **dualtone** (`18–22%` inner body tint matching stroke color) in the **nib** brand palette (`#D83B38` Signal Red primary, `#77746F` Graphite muted, `#131313` Carbon Ink, `#FFFFFF` on red buttons) at `48×48` (`@2x`) RGBA PNG. **Do not generate custom random icons or mix other icon libraries**, and avoid vague blank shapes (e.g. use `ci:bar-left` for tablet map, `ci:devices` for connected tablet, `ci:filter` for OTD filter, `ci:command` for soft keys, `ci:edit-pencil-01` for pen, `ci:monitor` for working area, `ci:puzzle` for plugins, `ci:layers` for all apps, `ci:window` for app profiles).
- **App profile icons (`app/assets/apps/`):** Use crisp official app logos (transparent PNG) rather than generic placeholders.

## 6. Measure control coordinates & write `device.json`

Create `devices/<slug>/device.json` following [`devices/device.schema.json`](../../devices/device.schema.json) and using [`devices/huion-hs610/device.json`](../../devices/huion-hs610/device.json) as a reference:

- `assets.tabletOffsetX`, `assets.tabletOffsetY`, `assets.tabletSceneWidth`, `assets.tabletSceneHeight`: leave ~150px on the left of the tablet for express-key callout cards and leader lines.
- `controls.express`: each physical press key with `id` (`"express.1"`..`"express.N"`), `label`, `mark` (`"01"`..), and `(x, y)` **in `tablet.png` pixel coordinates** (relative to the tablet image top-left).
- `controls.pen`: each pen barrel button with `id` (`"pen.1"`, `"pen.2"`) and `(x, y)` **in `pen.png` pixel coordinates**.
- `controls.soft` + `softZoneBounds`: only if the tablet has printed soft keys / top strip (`capabilities.softKeys: true`).
- `ring`: only if the tablet has a touch ring or dial (`capabilities.touchRing: true`), with `centerX`/`centerY` in `tablet.png` coordinates and `modes[]`.

## 7. Validate & visually verify with headless Blood rendering

Build and validate:

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test
blood build tablet_controls.main -o ./tablet-controls
./tablet-controls --validate-devices
```

Render a 2x PNG preview of the new device map and inspect it visually to confirm every leader line and hotspot lands directly on its physical button:

```sh
./tablet-controls --demo --device <slug> --tab tablet --headless-render /tmp/<slug>-tablet.png --frames 2
./tablet-controls --demo --device <slug> --tab pen --headless-render /tmp/<slug>-pen.png --frames 2
```

Open `/tmp/<slug>-tablet.png` and `/tmp/<slug>-pen.png` to verify alignment. Adjust `(x, y)` in `device.json` until every hotspot is dead-center.

## 8. Update docs & open a Pull Request

1. Add a row for the new tablet in [`devices/README.md`](../../devices/README.md). No edits to `site/` are needed — the Astro website automatically loads `devices/*/device.json` and syncs `devices/*/assets/` at build time, publishing the tablet to the Supported Devices showcase once merged.
2. Create a clean feature branch and commit ONLY the new device files and docs:
   ```sh
   git checkout -b device/<slug>
   git add devices/<slug> devices/README.md
   git commit -m "Add <Brand Model> device manifest and assets"
   ```
3. Push and open a PR using `gh pr create`:
   - Include the detected USB VID/PID/product string, OTD tablet profile name, and `blood test` + `./tablet-controls --validate-devices` output in the PR body.
