## Device Summary

- **Slug:** `<brand>-<model>`
- **Tablet:** `<Brand Model>` (Pen: `<Pen Model or N/A>`)
- **USB:** `VID=<xxxx>` `PID=<xxxx>` `Product="<exact descriptor>"`
- **OTD Profile (`otd.tabletName`):** `<exact name from OpenTabletDriver>`
- **Official manual source:** `<URL to manufacturer manual PDF / spec sheet>`
- **Official product image source(s):** `<URL(s) for tablet.png and pen.png>`

## PR Checklist

- [ ] Official manufacturer manual PDF / spec sheet checked (express keys, ring/dial modes, soft keys, active area, pen buttons)
- [ ] Official product PNGs added at `devices/<slug>/assets/tablet.png` (and `pen.png` if applicable) with clean edges/transparency
- [ ] Exact USB `vendorId`, `productIds`, and `productNames` verified on real hardware
- [ ] `otd.tabletName` matches OpenTabletDriver exactly
- [ ] PR scope is limited to `devices/<slug>/` and `devices/README.md` (no changes to `app/`, `plugin/`, or other devices)
- [ ] `blood test` passed
- [ ] `./tablet-controls --validate-devices` passed
- [ ] 2× headless renders attached below showing hotspot alignment

## Verification Output

```text
# Paste output of `blood test` and `./tablet-controls --validate-devices`
```

## Headless Renders (2×)

<!-- Attach `/tmp/<slug>-tablet.png` and `/tmp/<slug>-pen.png` -->
