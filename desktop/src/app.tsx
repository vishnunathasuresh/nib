import { useCallback, useEffect, useRef, useState } from "react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Activity, Check, CircleAlert, Cpu, Grid2X2, Layers, PenTool, RotateCcw, Save, Tablet, Usb } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Action, Choice, Confirm, Toggle } from "@/components/primitives"
import { ProfileSidebar } from "@/components/profiles"
import { DeviceMap } from "@/components/device-map"
import { BindingEditor, GroupControl, PressureEditor, SoftZoneEditor } from "@/components/inspectors"
import { express, pen, soft, type Control, type View } from "@/lib/controls"
import {
  appKey, effectiveField, equalSettings, errorMessage, mergeSettings, profileFor, removeApp, setBinding, setField, updateProfile,
  type DeviceStatus, type Group, type Settings, type SettingsApi, type SettingsVersion,
} from "@/lib/settings"

const views = [
  { id: "tablet", label: "Device map", icon: Tablet, name: "Huion HS610", detail: "12 press keys · Touch ring", groups: ["pressKeys", "touchRing"] },
  { id: "pen", label: "Pen", icon: PenTool, name: "Huion PW100", detail: "2 pen buttons · Pressure curve", groups: ["pressKeys"] },
  { id: "soft", label: "Soft keys", icon: Grid2X2, name: "Soft-key strip", detail: "16 printed positions · Pen-zone fallback", groups: ["softKeys"] },
] as const

export function App({ api, preview = false }: { api: SettingsApi; preview?: boolean }) {
  const [saved, setSaved] = useState<SettingsVersion | null>(null)
  const [draft, setDraft] = useState<Settings | null>(null)
  const [status, setStatus] = useState<DeviceStatus | null>(null)
  const [statusError, setStatusError] = useState(false)
  const [view, setView] = useState<View>("tablet")
  const [selection, setSelection] = useState<Record<View, Control>>({ tablet: express[0], pen: pen[0], soft: soft[0] })
  const [profileId, setProfile] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const [latest, setLatest] = useState<SettingsVersion | null>(null)
  const [choices, setChoices] = useState<Map<string, "draft" | "latest">>(new Map())
  const running = useRef(false)
  const profile = profileId !== null && draft ? appKey(draft, profileId) ?? null : null
  const dirty = Boolean(saved && draft && !equalSettings(saved.settings, draft))

  function adopt(version: SettingsVersion) {
    setSaved(version)
    setDraft(version.settings)
  }

  const load = useCallback(async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError("")
    try { adopt(await api.load()) }
    catch (cause) { setError(errorMessage(cause)) }
    finally { running.current = false; setBusy(false) }
  }, [api])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    let active = true
    let polling = false
    async function refresh() {
      if (polling) return
      polling = true
      try {
        const next = await api.status()
        if (active) { setStatus(next); setStatusError(false) }
      } catch {
        if (active) { setStatus(null); setStatusError(true) }
      } finally { polling = false }
    }
    void refresh()
    const timer = window.setInterval(refresh, 3000)
    window.addEventListener("focus", refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [api])

  function edit(update: (value: Settings) => Settings) {
    if (running.current || latest) return
    setDraft(value => value && update(value))
    setNotice("")
  }

  async function reconcile(base: SettingsVersion, pending: Settings) {
    const current = await api.load()
    if (current.revision === base.revision) return false
    const merged = mergeSettings(base.settings, pending, current.settings)
    setError("")
    if (merged.conflicts.length) {
      setChoices(new Map())
      setLatest(current)
    } else {
      setSaved(current)
      setDraft(merged.settings)
      setNotice(equalSettings(current.settings, merged.settings)
        ? "Your changes are already present in the saved settings."
        : "Newer settings were merged into your draft. Review and save again.")
    }
    return true
  }

  async function save() {
    if (!saved || !draft || !dirty || running.current || latest) return
    running.current = true
    setBusy(true)
    setError("")
    setNotice("")
    try {
      adopt(await api.save(draft, saved.revision))
      setNotice("Changes saved")
    } catch (cause) {
      const message = errorMessage(cause)
      setError(message)
      try {
        await reconcile(saved, draft)
      } catch (recoveryError) {
        setError(`${message} Latest settings could not be read. ${errorMessage(recoveryError)}`)
      }
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  function discard() {
    if (!saved || running.current) return
    adopt(latest ?? saved)
    setLatest(null)
    setError("")
    setNotice("Draft discarded")
  }

  const merged = latest && draft && saved ? mergeSettings(saved.settings, draft, latest.settings, choices) : null
  const conflicts = latest && draft && saved ? mergeSettings(saved.settings, draft, latest.settings).conflicts : []
  const selected = selection[view]
  const connection = status ? status.connected ? "Tablet connected" : "Tablet disconnected"
    : statusError ? "Tablet status unavailable" : "Checking tablet"
  const filter = status ? status.filterLoaded ? "Filter loaded" : "Filter unloaded"
    : statusError ? "Filter status unavailable" : "Checking filter"

  return <div className="app-shell">
    <header className="top-bar">
      <div className="brand">
        <span className="brand-mark"><Layers size={21} strokeWidth={1.7} /></span>
        <span>HS610 <strong>Controls</strong></span>
        {preview && <Badge variant="outline">Preview</Badge>}
      </div>
      <div className="device-status" aria-label="Device and driver status" aria-live="polite">
        <span className="status-item" data-active={status?.connected || undefined}><Usb />{connection}</span>
        <span className="status-item" data-active={status?.filterLoaded || undefined}><Cpu />{filter}</span>
      </div>
      <div className="master-control">
        <span>Remapping</span>
        <Toggle label="Enable remapping" checked={draft?.enabled === true}
          disabled={!draft || busy || Boolean(latest)} onChange={enabled => edit(value => ({ ...value, enabled }))} />
      </div>
    </header>
    {!draft ? <main className="loading-shell">
      {error ? <Alert variant="destructive"><CircleAlert /><AlertTitle>Settings unavailable</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
        <Action variant="outline" onClick={load}>Try again</Action>
      </Alert> : <p role="status">Loading tablet settings…</p>}
    </main> : <>
      <div className="workspace">
        <ProfileSidebar settings={draft} profile={profile} onSelect={setProfile}
          disabled={busy || Boolean(latest)} runningApps={status?.runningApps ?? []}
          onAdd={id => {
            edit(value => appKey(value, id) === undefined ? updateProfile(value, id, () => ({})) : value)
            setProfile(id)
          }}
          onRemove={() => { if (profile !== null) { edit(value => removeApp(value, profile)); setProfile(null) } }} />
        <main className="main-content">
          <Tabs value={view} onValueChange={next => { if (next) setView(next as View) }}>
            <TabsList className="view-tabs" aria-label="Device controls">
              {views.map(({ id, label, icon: Icon }) => <TabsTab key={id} value={id}><Icon />{label}</TabsTab>)}
            </TabsList>
            {views.map(spec => <TabsPanel key={spec.id} value={spec.id}>
              {spec.id === view && <div className="view-content">
                <header className="page-heading">
                  <div><h1>{spec.name}</h1><p>{spec.detail}</p></div>
                  <Badge variant="outline" className="scope-badge"><Layers size={14} />{profile ?? "All apps"}</Badge>
                </header>
                {error && <Alert variant="destructive" className="feedback">
                  <CircleAlert /><AlertTitle>Settings could not be saved</AlertTitle>
                  <AlertDescription>{error} Your draft is still available.</AlertDescription>
                </Alert>}
                {latest && merged && <Alert className="feedback conflict-panel">
                  <CircleAlert /><AlertTitle>Settings changed on disk</AlertTitle>
                  <AlertDescription>Choose which value to keep for each conflict. Your other edits are preserved.</AlertDescription>
                  <div className="conflicts">
                    {conflicts.map(conflict => {
                      const key = JSON.stringify(conflict.path)
                      const format = (value: unknown) => value === undefined ? "Removed" : JSON.stringify(value)
                      return <div className="conflict-field" key={key}>
                        <span className="conflict-path">{conflict.path.join(" / ")}</span>
                        <Choice label={`Resolve ${conflict.path.join(" / ")}`} value={choices.get(key) ?? null}
                          placeholder="Choose which to keep" options={[
                            { value: "draft", label: `Draft · ${format(conflict.draft)}` },
                            { value: "latest", label: `On disk · ${format(conflict.latest)}` },
                          ]} onChange={next => setChoices(current => new Map(current).set(key, next as "draft" | "latest"))} />
                      </div>
                    })}
                    <Action disabled={merged.conflicts.length > 0} onClick={() => {
                      setDraft(merged.settings)
                      setSaved(latest)
                      setLatest(null)
                      setNotice(equalSettings(merged.settings, latest.settings) ? "Using the latest saved settings."
                        : "Conflicts resolved. Review and save your draft.")
                    }}>Apply choices to draft</Action>
                  </div>
                </Alert>}
                <div className="editor-layout" data-view={view}>
                  <div className="map-frame">
                    <DeviceMap view={view} settings={draft} profile={profile} selected={selected}
                      onSelect={control => setSelection(previous => ({ ...previous, [view]: control }))} />
                    <fieldset className="group-bar" disabled={busy || Boolean(latest)} aria-label="Control groups">
                      {spec.groups.map((group: Group) => <GroupControl key={group} group={group} settings={draft} profile={profile}
                        onChange={value => edit(settings => setField(settings, profile, group, value))} />)}
                    </fieldset>
                  </div>
                  <fieldset className="inspector" aria-label="Binding inspector" disabled={busy || Boolean(latest)}>
                    <BindingEditor key={`${profile ?? ""}/${selected.id}`} control={selected} settings={draft} profile={profile}
                      onChange={value => edit(settings => setBinding(settings, profile, selected.id, value))} />
                    {view === "pen" && <PressureEditor value={effectiveField(draft, profile, "pressureGamma")}
                      inherited={profile !== null && profileFor(draft, profile).pressureGamma === undefined}
                      profile={profile} onChange={value => edit(settings => setField(settings, profile, "pressureGamma", value))} />}
                    {view === "soft" && <SoftZoneEditor zones={draft.global?.softZones}
                      onChange={patch => edit(settings => ({
                        ...settings, global: { ...settings.global, softZones: { ...settings.global?.softZones, ...patch } },
                      }))} />}
                  </fieldset>
                </div>
              </div>}
            </TabsPanel>)}
          </Tabs>
        </main>
      </div>
      <footer className="save-bar">
        <div className="draft-status" aria-live="polite">
          {dirty ? <Activity /> : <Check />}
          <span>{busy ? "Saving…" : latest ? "Resolve conflicts before saving" : notice || (dirty ? "Unsaved changes" : "Settings saved")}</span>
        </div>
        <div className="save-actions">
          <Confirm trigger={<Action variant="ghost" size="lg" disabled={!dirty || busy}>
            <RotateCcw data-icon="inline-start" /> Discard
          </Action>} title="Discard this draft?" description="Restore the saved settings and remove the unsaved changes."
            confirm="Discard changes" onConfirm={discard} />
          <Action size="lg" disabled={!dirty || busy || Boolean(latest)} onClick={save}><Save data-icon="inline-start" /> Save changes</Action>
        </div>
      </footer>
    </>}
  </div>
}
