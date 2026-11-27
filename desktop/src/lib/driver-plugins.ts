export interface DriverPluginType {
  id: string
  name: string
  enabled: boolean
}

export interface DriverPluginsSnapshot {
  packages: string[]
  filters: DriverPluginType[]
  tools: DriverPluginType[]
  tabletProfileAvailable: boolean
}

export interface DriverPluginChange {
  kind: "filter" | "tool"
  id: string
  enabled: boolean
}

export interface DriverPluginsApi {
  listDriverPlugins(): Promise<DriverPluginsSnapshot>
  setDriverPlugins(changes: DriverPluginChange[]): Promise<DriverPluginsSnapshot>
  installDriverPlugin(): Promise<DriverPluginsSnapshot | null>
}

export const hs610FilterId = "Hs610Controls.Hs610ControlsFilter"
