import type { DriverPluginsApi } from "./driver-plugins"
import { ringBindingKeys, ringModes, type RingDirection, type RingMode } from "./controls"

export type Group = "pressKeys" | "touchRing" | "softKeys"
export type ProfileField = Group | "pressureGamma"

export interface Profile {
  pressKeys?: boolean
  touchRing?: boolean
  softKeys?: boolean
  pressureGamma?: number
  bindings?: Record<string, string>
  [key: string]: unknown
}

export interface SoftZones {
  enabled?: boolean
  heightPercent?: number
  armPenButton?: number
  [key: string]: unknown
}

export interface Settings {
  enabled?: boolean
  global?: Profile & { softZones?: SoftZones }
  apps?: Record<string, Profile>
  [key: string]: unknown
}

export interface SettingsVersion {
  settings: Settings
  revision: string
}

export interface DeviceStatus {
  connected: boolean
  filterLoaded: boolean
  runningApps: string[]
}

export interface SettingsApi extends DriverPluginsApi {
  load(): Promise<SettingsVersion>
  save(settings: Settings, revision: string): Promise<SettingsVersion>
  status(): Promise<DeviceStatus>
}

export const groupLabels: Record<Group, string> = {
  pressKeys: "Press keys",
  touchRing: "Touch ring",
  softKeys: "Soft keys",
}

const defaults = { pressKeys: false, softKeys: false, touchRing: false, pressureGamma: 1 }
export const appIdentity = (id: string) => id.trim().toLowerCase()
export function appKey(settings: Settings, id: string) {
  return Object.keys(settings.apps ?? {}).find(key => appIdentity(key) === appIdentity(id))
}

export function profileFor(settings: Settings, id: string | null): Profile {
  if (id === null) return settings.global ?? {}
  const key = appKey(settings, id)
  return key === undefined ? {} : settings.apps?.[key] ?? {}
}

export function effectiveField<K extends ProfileField>(settings: Settings, id: string | null, field: K) {
  return profileFor(settings, id)[field] ?? settings.global?.[field] ?? defaults[field]
}

function bindingKeys(bindings: Profile["bindings"], key: string) {
  return Object.keys(bindings ?? {}).filter(candidate => candidate.toLowerCase() === key.toLowerCase())
}

export function ownBinding(profile: Profile, key: string) {
  const stored = bindingKeys(profile.bindings, key).at(-1)
  return stored === undefined ? undefined : profile.bindings?.[stored]
}

const ringDefaults = Object.fromEntries(ringModes.flatMap(mode =>
  ringBindingKeys(mode).map((key, index) => [key, mode.actions[index].value]),
))

const isRingModeBinding = (key: string) => Object.hasOwn(ringDefaults, key.toLowerCase())

export function effectiveBinding(settings: Settings, id: string | null, key: string) {
  const profile = profileFor(settings, id)
  const global = settings.global ?? {}
  const binding = ownBinding(profile, key) ?? ownBinding(global, key)
  if (binding !== undefined) return binding

  const modeKey = key.toLowerCase()
  if (!isRingModeBinding(modeKey)) return ""
  const legacyKey = modeKey.replace(/^ring\.scroll\./, "ring.")
  const legacy = legacyKey !== modeKey ? ownBinding(profile, legacyKey) ?? ownBinding(global, legacyKey) : undefined
  return legacy ?? ringDefaults[modeKey]
}

export function updateProfile(settings: Settings, id: string | null, update: (profile: Profile) => Profile): Settings {
  if (id === null) return { ...settings, global: update(settings.global ?? {}) }
  const key = appKey(settings, id) ?? id
  return { ...settings, apps: { ...settings.apps, [key]: update(profileFor(settings, id)) } }
}

export function setField<K extends ProfileField>(settings: Settings, id: string | null, field: K, value: Profile[K]) {
  return updateProfile(settings, id, profile => {
    const next = { ...profile }
    if (value === undefined) delete next[field]
    else next[field] = value
    return next
  })
}

export function setBinding(settings: Settings, id: string | null, key: string, value: string | undefined) {
  return updateProfile(settings, id, profile => {
    const keys = bindingKeys(profile.bindings, key)
    if (value === undefined && !keys.length) return profile
    const bindings = { ...profile.bindings }
    for (const stored of keys) delete bindings[stored]
    if (value !== undefined) bindings[keys.at(-1) ?? key] = value
    return { ...profile, bindings }
  })
}

export function setRingDirection(settings: Settings, id: string | null, mode: RingMode, direction: RingDirection | undefined) {
  const [clockwiseKey, counterclockwiseKey] = ringBindingKeys(mode)
  const [normal, reverse] = mode.actions
  const [clockwise, counterclockwise] = direction === "reverse" ? [reverse, normal] : [normal, reverse]
  return setBinding(setBinding(settings, id, clockwiseKey, direction && clockwise.value),
    id, counterclockwiseKey, direction && counterclockwise.value)
}

export function removeApp(settings: Settings, id: string) {
  const apps = Object.fromEntries(Object.entries(settings.apps ?? {}).filter(([key]) => appIdentity(key) !== appIdentity(id)))
  return { ...settings, apps }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function equalSettings(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, i) => equalSettings(value, b[i]))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && equalSettings(a[key], b[key]))
}

export interface Conflict {
  path: string[]
  draft: unknown
  latest: unknown
}

function read(record: Record<string, unknown>, key: string) {
  return Object.hasOwn(record, key) ? record[key] : undefined
}

export function mergeSettings(
  base: Settings,
  draft: Settings,
  latest: Settings,
  choices: ReadonlyMap<string, "draft" | "latest"> = new Map(),
) {
  const conflicts: Conflict[] = []
  function merge(before: unknown, edited: unknown, saved: unknown, path: string[]): unknown {
    if (equalSettings(edited, before)) return saved
    if (equalSettings(saved, before) || equalSettings(edited, saved)) return edited
    if ((before === undefined || isRecord(before)) && isRecord(edited) && isRecord(saved)) {
      const original = before ?? {}
      const isApps = path.length === 1 && path[0] === "apps"
      const isBindings = path.length === 2 && path[0] === "global" && path[1] === "bindings"
        || path.length === 3 && path[0] === "apps" && path[2] === "bindings"
      const identity = isApps ? appIdentity : (key: string) =>
        isBindings && (isRingModeBinding(key) || /^(?:(?:express|pen|soft)\.\d+|ring\.(?:cw|ccw|center))$/i.test(key))
          ? key.toLowerCase() : key
      const indexes = [original, edited, saved].map(record =>
        new Map(Object.keys(record).map(key => [identity(key), key])),
      )
      const keys = new Set(indexes.flatMap(index => [...index.keys()]))
      return Object.fromEntries([...keys].flatMap(key => {
        const [oldKey, editKey, savedKey] = indexes.map(index => index.get(key))
        const resultKey = savedKey ?? editKey ?? oldKey ?? key
        const value = merge(
          oldKey === undefined ? undefined : read(original, oldKey),
          editKey === undefined ? undefined : read(edited, editKey),
          savedKey === undefined ? undefined : read(saved, savedKey),
          [...path, resultKey],
        )
        return value === undefined ? [] : [[resultKey, value]]
      }))
    }
    const choice = choices.get(JSON.stringify(path))
    if (!choice) conflicts.push({ path, draft: edited, latest: saved })
    return choice === "latest" ? saved : edited
  }
  return { settings: merge(base, draft, latest, []) as Settings, conflicts }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  if (isRecord(error) && typeof error.message === "string") return error.message
  return "The desktop command did not complete."
}
