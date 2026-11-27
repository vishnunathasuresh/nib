import { hs610FilterId, type DriverPluginsSnapshot } from "./driver-plugins"
import type { SettingsApi, SettingsVersion } from "./settings"

export function makePreviewApi(): SettingsApi {
  let revision = 1
  let plugins: DriverPluginsSnapshot = {
    packages: ["Hs610Controls"],
    filters: [{ id: hs610FilterId, name: "HS610 Controls", enabled: true }],
    tools: [],
    tabletProfileAvailable: true,
  }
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
      const filterLoaded = plugins.filters.some(filter => filter.id === hs610FilterId && filter.enabled)
      return { connected: true, filterLoaded, runningApps: ["krita", "blender", "org.gimp.GIMP", "inkscape"] }
    },
    async listDriverPlugins() { return structuredClone(plugins) },
    async setDriverPlugins(changes) {
      const next = structuredClone(plugins)
      for (const change of changes) {
        const types = change.kind === "filter" ? next.filters : next.tools
        const type = types.find(type => type.id === change.id)
        if (!type) throw new Error(`Plugin type unavailable: ${change.id}`)
        type.enabled = change.enabled
      }
      plugins = next
      return structuredClone(plugins)
    },
    async installDriverPlugin() {
      if (!plugins.packages.includes("ExamplePlugin")) {
        plugins.packages.push("ExamplePlugin")
        plugins.tools.push({ id: "ExamplePlugin.ExampleTool", name: "Example tool", enabled: false })
      }
      return structuredClone(plugins)
    },
  }
}
