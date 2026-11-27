import { expect, test } from "vitest"
import { effectiveBinding, effectiveField, mergeSettings, setBinding, setField, type Settings } from "../lib/settings"
import { shortcutFor } from "../lib/controls"

test("fields inherit independently and empty bindings suppress inherited actions", () => {
  const initial: Settings = {
    global: { pressKeys: true, pressureGamma: 1.6, bindings: { "express.1": "Control+Z" } },
    apps: { Krita: { extra: [1, 2], bindings: { "future.1": "VendorAction" } } },
    future: "keep",
  }
  const disabled = setField(initial, "krita", "pressKeys", false)
  const cleared = setBinding(disabled, "KRITA", "express.1", "")
  expect(effectiveField(cleared, "krita", "pressKeys")).toBe(false)
  expect(effectiveField(cleared, "krita", "pressureGamma")).toBe(1.6)
  expect(effectiveBinding(cleared, "krita", "express.1")).toBe("")
  expect(Object.keys(cleared.apps ?? {})).toEqual(["Krita"])
  const reset = setBinding(cleared, "krita", "express.1", undefined)
  expect(effectiveBinding(reset, "KRITA", "express.1")).toBe("Control+Z")
  expect(reset.apps?.Krita).toEqual({ extra: [1, 2], pressKeys: false, bindings: { "future.1": "VendorAction" } })
  expect(reset.future).toBe("keep")
})

test("ring modes use factory defaults and only Page Scroll falls back to legacy bindings", () => {
  const defaults = {
    "ring.zoom.cw": "Plus", "ring.zoom.ccw": "Minus",
    "ring.brush.cw": "RightBracket", "ring.brush.ccw": "LeftBracket",
    "ring.scroll.cw": "ScrollUp", "ring.scroll.ccw": "ScrollDown",
  }
  for (const [key, value] of Object.entries(defaults)) {
    expect(effectiveBinding({}, "Krita", key)).toBe(value)
  }

  const legacy: Settings = {
    global: { bindings: { "ring.cw": "A", "ring.ccw": "Left", "ring.center": "Space" } },
    apps: { Krita: { bindings: { "RING.CW": "B", "ring.ccw": "" } } },
  }
  expect(effectiveBinding(legacy, "krita", "ring.zoom.cw")).toBe("Plus")
  expect(effectiveBinding(legacy, null, "ring.scroll.cw")).toBe("A")
  expect(effectiveBinding(legacy, "krita", "ring.scroll.cw")).toBe("B")
  expect(effectiveBinding(legacy, "krita", "ring.scroll.ccw")).toBe("")

  const global = setBinding(legacy, null, "ring.scroll.cw", "")
  expect(effectiveBinding(global, "krita", "ring.scroll.cw")).toBe("")
  const app = setBinding(global, "krita", "ring.scroll.cw", "Down")
  expect(effectiveBinding(app, "krita", "RING.SCROLL.CW")).toBe("Down")
  expect(app.global?.bindings?.["ring.center"]).toBe("Space")
  expect(app.apps?.Krita.bindings?.["RING.CW"]).toBe("B")
})

test("stale saves reconcile casing variants of a mode binding as one conflict", () => {
  const base = { global: { bindings: { "ring.center": "Space" } } }
  const draft = setBinding(base, null, "ring.zoom.cw", "")
  const latest = setBinding(base, null, "RING.ZOOM.CW", "F1")
  const { conflicts, settings } = mergeSettings(base, draft, latest)
  expect(conflicts).toEqual([{ path: ["global", "bindings", "RING.ZOOM.CW"], draft: "", latest: "F1" }])
  expect(settings.global?.bindings).toEqual({ "ring.center": "Space", "RING.ZOOM.CW": "" })
})

test("stale reconciliation retains non-overlapping and unknown changes and resolves conflicts explicitly", () => {
  const base: Settings = { enabled: false, apps: { Krita: { bindings: { "ring.center": "Space" } } } }
  const draft = setBinding({ ...base, enabled: true }, "krita", "ring.center", "")
  const latest = { apps: { krita: { bindings: { "ring.center": "Shift" }, note: 7 } }, enabled: false, future: true }
  const merged = mergeSettings(base, draft, latest)
  expect(merged.conflicts).toEqual([{ path: ["apps", "krita", "bindings", "ring.center"], draft: "", latest: "Shift" }])
  const choices = new Map([[JSON.stringify(merged.conflicts[0].path), "latest"]] as const)
  const resolved = mergeSettings(base, draft, latest, choices)
  expect(resolved.conflicts).toEqual([])
  expect(resolved.settings).toEqual({ ...latest, enabled: true })
})

test("capture uses OTD names for chords, numbers, modifier keys, and arrows", () => {
  const event = { ctrlKey: true, shiftKey: true, altKey: false, metaKey: false }
  expect(shortcutFor({ ...event, key: "Z", code: "KeyZ" })).toBe("Control+Shift+Z")
  expect(shortcutFor({ ...event, key: "!", code: "Digit1" })).toBe("Control+Shift+D1")
  expect(shortcutFor({ ...event, ctrlKey: false, shiftKey: false, metaKey: true, key: "Meta", code: "MetaLeft" })).toBe("Application")
  expect(shortcutFor({ ...event, key: "ArrowLeft", code: "ArrowLeft" })).toBe("Control+Shift+Left")
  expect(shortcutFor({ ...event, key: "Unidentified", code: "" })).toBeNull()
})
