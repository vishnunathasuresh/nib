import { useCallback, useEffect, useRef, useState } from "react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Check, CircleAlert, Cpu, Grid2X2, LoaderCircle, PenTool, Puzzle, RotateCcw, Save, Tablet, Usb } from "lucide-react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip"
import { Toast, ToastRegion, ToastTitle, createToaster } from "@ui-sdk/react/toast"
import { useShortcut } from "@ui-sdk/react/shortcuts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Action, Choice, Confirm, Toggle } from "@/components/primitives"
import { ProfileSidebar } from "@/components/profiles"
import { DeviceMap, SoftKeys } from "@/components/device-map"
import { DriverPlugins } from "@/components/driver-plugins"
import { GroupControl, PressureEditor, SoftZoneEditor } from "@/components/inspectors"
import { type Control, type View } from "@/lib/controls"
import {
  appKey, effectiveField, equalSettings, errorMessage, mergeSettings, profileFor, removeApp, setBinding, setField, setRingDirection, updateProfile,
  type DeviceStatus, type Group, type Settings, type SettingsApi, type SettingsVersion,
} from "@/lib/settings"

const views = [
  { id: "tablet", label: "Device map", icon: Tablet, heading: "Huion HS610", description: "Choose a control to edit. Tab to it, then press Enter." },
  { id: "pen", label: "Pen", icon: PenTool, heading: "Pressure curve", description: "Adjust how much output the pen gives at light and heavy pressure." },
  { id: "soft", label: "Soft keys", icon: Grid2X2, heading: "Printed keys", description: "Choose a number to assign an action to that spot on the strip." },
] as const
type WorkspaceView = View | "plugins"

export function App({ api, preview = false }: { api: SettingsApi; preview?: boolean }) {
  const [saved, setSaved] = useState<SettingsVersion | null>(null)
  const [draft, setDraft] = useState<Settings | null>(null)
  const [status, setStatus] = useState<DeviceStatus | null>(null)
  const [statusError, setStatusError] = useState(false)
  const [view, setView] = useState<WorkspaceView>("tablet")
  const [profileId, setProfile] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const [toast] = useState(() => createToaster({ duration: 2800 }))
  const [latest, setLatest] = useState<SettingsVersion | null>(null)
  const [choices, setChoices] = useState<Map<string, "draft" | "latest">>(new Map())
  const running = useRef(false)
  const profile = profileId !== null && draft ? appKey(draft, profileId) ?? null : null
  const dirty = Boolean(saved && draft && !equalSettings(saved.settings, draft))
  const locked = busy || Boolean(latest)
  const canSave = dirty && !locked
  useShortcut("ctrl+s", () => { void save() }, {
    description: "Save changes",
    when: () => !document.activeElement?.matches("[data-listening]"),
  })
  useEffect(() => () => { toast.dismiss() }, [toast])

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
    toast.dismiss()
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
      toast.dismiss()
      toast("Changes saved")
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
    setNotice("")
  }

  const merged = latest && draft && saved ? mergeSettings(saved.settings, draft, latest.settings, choices) : null
  const conflicts = latest && draft && saved ? mergeSettings(saved.settings, draft, latest.settings).conflicts : []
  const connection = status ? status.connected ? "Tablet connected" : "Tablet disconnected"
    : statusError ? "Tablet status unavailable" : "Checking tablet"
  const filter = status ? status.filterLoaded ? "OTD filter loaded" : "OTD filter unloaded"
    : statusError ? "OTD filter status unavailable" : "Checking OTD filter"

  function changeBinding(control: Control, value: string | undefined) {
    edit(settings => setBinding(settings, profile, control.id, value))
  }

  function groupControl(group: Group, settings: Settings) {
    return <GroupControl group={group} settings={settings} profile={profile}
      onChange={value => edit(current => setField(current, profile, group, value))} />
  }

  const profileFeedback = <>
    {error && <Alert variant="destructive" className="feedback">
      <CircleAlert /><AlertTitle>Settings could not be saved</AlertTitle>
      <AlertDescription>{error} Your draft is still available.</AlertDescription>
    </Alert>}
    {notice && <Alert className="feedback" role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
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
  </>

  return <div className="app-shell">
    <header className="top-bar">
      <div className="brand">
        <Tablet className="brand-mark" size={20} strokeWidth={1.8} aria-hidden="true" />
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
    <>
      <div className="workspace">
        {draft && <ProfileSidebar settings={draft} profile={profile} onSelect={setProfile}
          disabled={busy || Boolean(latest)} runningApps={status?.runningApps ?? []}
          onAdd={id => {
            edit(value => appKey(value, id) === undefined ? updateProfile(value, id, () => ({})) : value)
            setProfile(id)
          }}
          onRemove={() => { if (profile !== null) { edit(value => removeApp(value, profile)); setProfile(null) } }} />}
        <main className="main-content">
          <Tabs value={view} onValueChange={next => { if (next) setView(next as WorkspaceView) }}>
            <div className="view-toolbar">
              <TabsList className="view-tabs" aria-label="Device controls">
                {views.map(({ id, label, icon: Icon }) => <TabsTab key={id} value={id}><Icon aria-hidden="true" />{label}</TabsTab>)}
                <TabsTab value="plugins"><Puzzle aria-hidden="true" />Plugins</TabsTab>
              </TabsList>
              {draft && <div className="save-actions">
                <span className="draft-status" role="status">{busy ? "Saving…" : dirty ? "Unsaved profile edits" : ""}</span>
                <Tooltip>
                  <Confirm disabled={!dirty || busy} trigger={<TooltipTrigger
                    render={<Action variant="ghost" size="icon" aria-label="Discard" aria-disabled={!dirty || busy || undefined} />}>
                    <RotateCcw />
                  </TooltipTrigger>} title="Discard this draft?" description="Restore the saved settings and remove the unsaved changes."
                    confirm="Discard changes" onConfirm={discard} />
                  <TooltipContent className="toolbar-tooltip" side="bottom">Discard profile edits</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger render={<Action variant={canSave || busy ? "default" : "outline"} size="icon"
                    aria-label={busy ? "Saving changes" : "Save changes"} aria-busy={busy || undefined} aria-disabled={!canSave || undefined} aria-keyshortcuts="Control+S"
                    onClick={save} />}>
                    {busy ? <LoaderCircle className="saving-icon" /> : <Save />}
                  </TooltipTrigger>
                  <TooltipContent className="toolbar-tooltip" side="bottom">Save profile changes <kbd>Ctrl+S</kbd></TooltipContent>
                </Tooltip>
              </div>}
            </div>
            {views.map(spec => <TabsPanel key={spec.id} value={spec.id}>
              {spec.id === view && (!draft ? <div className="loading-shell">
                {error ? <Alert variant="destructive"><CircleAlert /><AlertTitle>Settings unavailable</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                  <Action variant="outline" onClick={load}>Try again</Action>
                </Alert> : <p role="status">Loading tablet settings…</p>}
              </div> : <div className="view-content">
                <header className="page-heading">
                  <div><h1>{spec.heading}</h1><p>{spec.description}</p></div>
                  {view !== "pen" && <fieldset className="group-bar" disabled={locked} aria-label="Control groups">
                    {view === "tablet" ? <>{groupControl("pressKeys", draft)}{groupControl("touchRing", draft)}</> : groupControl("softKeys", draft)}
                  </fieldset>}
                </header>
                {profileFeedback}
                {view === "tablet" && <DeviceMap view={view} settings={draft} profile={profile} disabled={locked} onChange={changeBinding}
                  onRingChange={(mode, direction) => edit(settings => setRingDirection(settings, profile, mode, direction))} />}
                {view === "pen" && <div className="pen-workspace">
                  <fieldset disabled={locked} aria-label="Pressure controls">
                    <PressureEditor value={effectiveField(draft, profile, "pressureGamma")}
                      inherited={profile !== null && profileFor(draft, profile).pressureGamma === undefined}
                      profile={profile} onChange={value => edit(settings => setField(settings, profile, "pressureGamma", value))} />
                  </fieldset>
                  <section className="pen-buttons">
                    <h2>Pen buttons</h2>
                    <DeviceMap view={view} settings={draft} profile={profile} disabled={locked} onChange={changeBinding} />
                    <fieldset className="group-bar" disabled={locked} aria-label="Control groups">
                      {groupControl("pressKeys", draft)}
                    </fieldset>
                  </section>
                </div>}
                {view === "soft" && <>
                  <SoftKeys settings={draft} profile={profile} disabled={locked} onChange={changeBinding} />
                  <div className="soft-workspace">
                    <DeviceMap view={view} settings={draft} profile={profile} disabled={locked} onChange={changeBinding} />
                    <fieldset disabled={locked} aria-label="Pen zone calibration">
                      <SoftZoneEditor zones={draft.global?.softZones} onChange={patch => edit(settings => ({
                        ...settings, global: { ...settings.global, softZones: { ...settings.global?.softZones, ...patch } },
                      }))} />
                    </fieldset>
                  </div>
                </>}
              </div>)}
            </TabsPanel>)}
            <TabsPanel value="plugins" keepMounted>
              <div className="view-content">
                {view === "plugins" && draft && profileFeedback}
                <DriverPlugins api={api} active={view === "plugins"} />
              </div>
            </TabsPanel>
          </Tabs>
        </main>
      </div>
      <ToastRegion toaster={toast} className="toast-region">
        {() => <Toast className="save-toast"><Check size={16} aria-hidden="true" /><ToastTitle /></Toast>}
      </ToastRegion>
    </>
  </div>
}
