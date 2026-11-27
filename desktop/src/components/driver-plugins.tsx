import { useCallback, useEffect, useRef, useState } from "react"
import { CircleAlert, Package, RefreshCw, Upload } from "lucide-react"
import { Action, Toggle } from "@/components/primitives"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Field, FieldContent, FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field"
import type { DriverPluginChange, DriverPluginsApi, DriverPluginsSnapshot, DriverPluginType } from "@/lib/driver-plugins"
import { errorMessage } from "@/lib/settings"

const activity = {
  refresh: { pending: "Reading driver plugins…", failed: "Could not read driver plugins" },
  apply: { pending: "Applying changes…", failed: "Could not apply plugin changes" },
  install: { pending: "Installing plugin…", failed: "Could not install plugin" },
}
type Operation = keyof typeof activity
type Kind = DriverPluginChange["kind"]

function matches(change: DriverPluginChange, kind: Kind, id: string) {
  return change.kind === kind && change.id === id
}

export function DriverPlugins({ api, active }: { api: DriverPluginsApi; active: boolean }) {
  const [snapshot, setSnapshot] = useState<DriverPluginsSnapshot | null>(null)
  const [changes, setChanges] = useState<DriverPluginChange[]>([])
  const [error, setError] = useState<{ operation: Operation; message: string } | null>(null)
  const [busy, setBusy] = useState<Operation | null>(null)
  const [notice, setNotice] = useState("")
  const started = useRef(false)
  const running = useRef(false)

  const run = useCallback(async (operation: Operation, request: () => Promise<DriverPluginsSnapshot | null>) => {
    if (running.current) return
    running.current = true
    setBusy(operation)
    setError(null)
    setNotice("")
    try {
      const next = await request()
      if (!next) return
      setSnapshot(next)
      if (operation === "apply") {
        setChanges([])
        setNotice("Plugin changes applied.")
      } else if (operation === "install") {
        setNotice("Plugin installed.")
      }
    } catch (cause) {
      setError({ operation, message: errorMessage(cause) })
    } finally {
      running.current = false
      setBusy(null)
    }
  }, [])

  useEffect(() => {
    if (!active || started.current) return
    started.current = true
    void run("refresh", () => api.listDriverPlugins())
  }, [active, api, run])

  const dirty = changes.length > 0
  const unavailable = changes.filter(({ kind, id }) => {
    const types = kind === "filter" ? snapshot?.tabletProfileAvailable && snapshot.filters : snapshot?.tools
    return !types || !types.some(type => type.id === id)
  })
  const canEdit = Boolean(snapshot) && !busy && error?.operation !== "refresh"

  function edit(kind: Kind, type: DriverPluginType, enabled: boolean) {
    if (running.current || !canEdit) return
    setNotice("")
    setChanges(current => {
      const others = current.filter(change => !matches(change, kind, type.id))
      return enabled === type.enabled ? others : [...others, { kind, id: type.id, enabled }]
    })
  }

  function rows(kind: Kind, types: DriverPluginType[]) {
    return <FieldGroup className="plugin-rows">
      {types.map(type => {
        const change = changes.find(change => matches(change, kind, type.id))
        return <Field className="plugin-row" orientation="horizontal" key={type.id} data-disabled={!canEdit}>
          <FieldContent className="min-w-0">
            <span className="plugin-name">{type.name}</span>
            <code className="plugin-id">{type.id}</code>
          </FieldContent>
          <Toggle label={`${type.name} (${kind === "filter" ? "Huion HS610 filter" : "driver-wide tool"})`}
            checked={change?.enabled ?? type.enabled}
            disabled={!canEdit} onChange={enabled => edit(kind, type, enabled)} />
        </Field>
      })}
    </FieldGroup>
  }

  return <div className="plugin-page">
    <header className="page-heading">
      <div><h1>Plugins</h1><p>Manage extensions for OpenTabletDriver.</p></div>
      <Action variant="outline" size="sm" disabled={Boolean(busy)}
        onClick={() => void run("refresh", () => api.listDriverPlugins())}>
        <RefreshCw data-icon="inline-start" className={busy === "refresh" ? "saving-icon" : undefined} />Refresh
      </Action>
    </header>
    {error && <Alert variant="destructive" className="feedback">
      <CircleAlert aria-hidden="true" /><AlertTitle>{activity[error.operation].failed}</AlertTitle>
      <AlertDescription>{error.message}{error.operation === "refresh" && snapshot && " Showing the last available list."}</AlertDescription>
    </Alert>}
    {snapshot && <div className="plugin-sections">
      <section className="plugin-section" aria-labelledby="plugin-packages">
        <div className="plugin-section-head">
          <div>
            <h2 id="plugin-packages">Installed packages</h2>
            <p className="plugin-help" id="plugin-zip-help">Only install ZIPs from publishers you trust.</p>
          </div>
          <Action variant="outline" size="sm" disabled={!canEdit} aria-describedby="plugin-zip-help"
            data-agent-confirm="Installs an OpenTabletDriver plugin from a ZIP file."
            onClick={() => void run("install", () => api.installDriverPlugin())}>
            <Upload data-icon="inline-start" />Install ZIP
          </Action>
        </div>
        {snapshot.packages.length ? <ul className="package-list">
          {snapshot.packages.map(name => <li key={name}><Package aria-hidden="true" />{name}</li>)}
        </ul> : <p className="plugin-empty">No packages installed.</p>}
      </section>
      <FieldSet className="plugin-section">
        <FieldLegend>Huion HS610 filters</FieldLegend>
        <p className="plugin-help">Remapping requires the HS610 Controls filter to be enabled here.</p>
        {!snapshot.tabletProfileAvailable
          ? <p className="plugin-empty">OpenTabletDriver has no Huion HS610 profile. Filters are unavailable for this tablet.</p>
          : snapshot.filters.length ? rows("filter", snapshot.filters)
            : <p className="plugin-empty">No filter types available.</p>}
      </FieldSet>
      <FieldSet className="plugin-section">
        <FieldLegend>Driver-wide tools</FieldLegend>
        {snapshot.tools.length ? rows("tool", snapshot.tools) : <p className="plugin-empty">No tool types available.</p>}
      </FieldSet>
    </div>}
    {unavailable.length > 0 && <Alert className="feedback">
      <CircleAlert aria-hidden="true" /><AlertTitle>Some plugin edits are unavailable</AlertTitle>
      <AlertDescription>Refresh when the missing types or tablet profile are available, or discard your plugin edits.</AlertDescription>
    </Alert>}
    <div className="plugin-footer">
      <p className="plugin-help" role="status">
        {busy ? activity[busy].pending : <>{notice && <span>{notice} </span>}{dirty && <span>Unapplied plugin changes</span>}</>}
      </p>
      {snapshot && <div className="plugin-actions">
        {dirty && <Action variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => setChanges([])}>Discard plugin edits</Action>}
        <Action size="sm" disabled={!dirty || !canEdit || unavailable.length > 0} aria-describedby="plugin-apply-help"
          data-agent-confirm="Applies plugin changes and saves the driver’s current settings as defaults."
          onClick={() => void run("apply", () => api.setDriverPlugins(changes))}>Apply to OpenTabletDriver</Action>
      </div>}
      {snapshot && <p className="plugin-help plugin-apply-help" id="plugin-apply-help">
        Apply saves the driver’s current settings as defaults. Use Save for profile edits.
      </p>}
    </div>
  </div>
}
