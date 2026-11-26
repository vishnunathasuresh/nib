import type { SettingsApi, SettingsVersion } from "./settings"

export function makePreviewApi(): SettingsApi {
  let revision = 1
  let saved: SettingsVersion = {
    revision: String(revision),
    settings: {
      enabled: true,
      global: {
        pressKeys: true, touchRing: true, softKeys: false, pressureGamma: 1,
        softZones: { enabled: false, heightPercent: 6, armPenButton: 1 },
        bindings: {
          "express.1": "Control+Z", "express.2": "Control+Shift+Z", "express.3": "B",
          "express.4": "E", "express.5": "Space", "express.6": "Tab",
          "express.7": "Control+S", "express.8": "Control+O", "express.9": "Control+Minus",
          "express.10": "Control+Equal", "ring.cw": "ScrollUp", "ring.ccw": "ScrollDown",
          "ring.center": "Space", "pen.1": "MouseRight", "pen.2": "MouseMiddle",
        },
      },
      apps: { krita: { bindings: { "express.3": "E" } }, blender: {} },
    },
  }
  return {
    async load() { return structuredClone(saved) },
    async save(settings, expected) {
      if (expected !== saved.revision) throw new Error("Stale revision")
      saved = { revision: String(++revision), settings: structuredClone(settings) }
      return structuredClone(saved)
    },
    async status() {
      return { connected: true, filterLoaded: true, runningApps: ["krita", "blender", "org.gimp.GIMP", "inkscape"] }
    },
  }
}
