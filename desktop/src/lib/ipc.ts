import { invoke, isTauri } from "@tauri-apps/api/core"
import type { DeviceStatus, SettingsApi, SettingsVersion } from "./settings"

export const nativeApi: SettingsApi = {
  load: () => invoke<SettingsVersion>("load_settings"),
  save: (settings, revision) => invoke<SettingsVersion>("save_settings", { settings, revision }),
  status: () => invoke<DeviceStatus>("get_device_status"),
  listDriverPlugins: () => invoke("list_driver_plugins"),
  setDriverPlugins: changes => invoke("set_driver_plugins", { changes }),
  installDriverPlugin: () => invoke("install_driver_plugin"),
}

export async function loadApi(): Promise<{ api: SettingsApi; preview: boolean }> {
  if (import.meta.env.DEV) {
    if (!isTauri() && new URLSearchParams(location.search).get("preview") === "1") {
      const { makePreviewApi } = await import("./preview-fixture")
      return { api: makePreviewApi(), preview: true }
    }
  }
  return { api: nativeApi, preview: false }
}
