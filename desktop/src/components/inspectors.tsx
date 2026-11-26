import { useRef, useState } from "react"
import { CircleHelp, Keyboard, Pin, RotateCcw, Unlink2 } from "lucide-react"
import { Input as BehaviorInput } from "@ui-sdk/react/input"
import { Input } from "@/components/ui/input"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Action, Choice, Scale, Toggle } from "./primitives"
import { actionLabel, modifierKeys, pointerActions, shortcutFor, type Control } from "@/lib/controls"
import { effectiveBinding, effectiveField, groupLabels, ownBinding, profileFor, type Group, type Settings, type SoftZones } from "@/lib/settings"

export type EditSettings = (update: (settings: Settings) => Settings) => void

export function GroupControl({ group, settings, profile, onChange }: {
  group: Group
  settings: Settings
  profile: string | null
  onChange: (value: boolean | undefined) => void
}) {
  const setting = profileFor(settings, profile)[group]
  const value = effectiveField(settings, profile, group)
  const label = groupLabels[group]
  return <div className="group-control">
    <span>{label}</span>
    {profile === null
      ? <Toggle label={label} checked={value} onChange={onChange} />
      : <Choice label={label} value={setting === undefined ? "inherit" : String(setting)}
        onChange={next => onChange(next === "inherit" ? undefined : next === "true")}
        options={[
          { label: `Inherit (${effectiveField(settings, null, group) ? "on" : "off"})`, value: "inherit" },
          { label: "On", value: "true" }, { label: "Off", value: "false" },
        ]} />}
  </div>
}

export function BindingEditor({ control, settings, profile, onChange }: {
  control: Control
  settings: Settings
  profile: string | null
  onChange: (action: string | undefined) => void
}) {
  const [listening, setListening] = useState(false)
  const [hint, setHint] = useState("")
  const [manual, setManual] = useState("")
  const [manualError, setManualError] = useState("")
  const pendingModifier = useRef<string | null>(null)
  const inherited = profile !== null && ownBinding(profileFor(settings, profile), control.id) === undefined
  const action = effectiveBinding(settings, profile, control.id)
  const pointer = pointerActions.find(option => option.value.toLowerCase() === action.trim().toLowerCase())
  const groupOn = effectiveField(settings, profile, control.group)
  const softOn = control.group !== "softKeys" || settings.global?.softZones?.enabled === true
  function capture(value: string) {
    onChange(value)
    setListening(false)
    setHint("")
    pendingModifier.current = null
  }
  return <section className="inspector-block">
    <div className="inspector-heading">
      <div className="selected-symbol" aria-hidden="true">{control.mark}</div>
      <div>
        <p className="overline">{control.id.startsWith("pen") ? "Pen binding" : groupLabels[control.group]}</p>
        <h2>{control.label}</h2>
      </div>
    </div>
    <div className="current-binding">
      <span className="small-label">Assigned action</span>
      <div className="current-value">
        {action && !pointer
          ? <span className="key-chord">{action.split("+").map((key, i) => <kbd key={`${i}-${key}`}>{actionLabel(key)}</kbd>)}</span>
          : <strong>{actionLabel(action)}</strong>}
        {profile !== null && <Badge variant="secondary">{inherited ? "Inherited" : "Override"}</Badge>}
      </div>
    </div>
    <div className="assign-actions">
      <Action variant="outline" size="lg" className="capture-button" data-listening={listening || undefined}
        onClick={() => { setListening(true); setHint(""); pendingModifier.current = null }}
        onBlur={() => { setListening(false); setHint(""); pendingModifier.current = null }}
        onKeyDown={event => {
          if (!listening || event.repeat) return
          if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey) return
          event.preventDefault()
          event.stopPropagation()
          if (event.key === "Escape") { setListening(false); setHint(""); return }
          const value = shortcutFor(event)
          if (!value) { pendingModifier.current = null; setHint("That key cannot be captured."); return }
          if (Object.hasOwn(modifierKeys, event.key)) { pendingModifier.current = value; return }
          capture(value)
        }}
        onKeyUp={event => {
          if (listening && pendingModifier.current && Object.hasOwn(modifierKeys, event.key)) {
            capture(pendingModifier.current)
          }
        }}>
        <Keyboard data-icon="inline-start" /> {listening ? "Press a shortcut…" : "Record shortcut"}
      </Action>
      {listening && <p className="input-hint" role="status">{hint || "Esc cancels recording."}</p>}
      <Choice label="Mouse or scroll action" value={pointer?.value ?? null} options={pointerActions}
        placeholder="Mouse or scroll…" onChange={onChange} />
      <details className="manual-action">
        <summary>Enter OTD keys</summary>
        <form onSubmit={event => {
          event.preventDefault()
          const parts = manual.split("+").map(part => part.trim())
          if (manual.length > 200 || parts.some(part => !/^[a-z\d_]+$/i.test(part))) {
            setManualError("Use OTD key names joined by +.")
            return
          }
          capture(parts.join("+"))
          setManual("")
          setManualError("")
        }}>
          <BehaviorInput aria-label="OTD key names" placeholder="Control+Shift+Z" value={manual}
            aria-invalid={Boolean(manualError) || undefined} aria-describedby={manualError ? "otd-action-error" : undefined}
            onValueChange={value => { setManual(value); setManualError("") }} required render={<Input />} />
          <Action type="submit" variant="outline" disabled={!manual.trim()}>Set</Action>
        </form>
        {manualError && <p id="otd-action-error" className="input-hint" role="alert">{manualError}</p>}
      </details>
    </div>
    <div className="binding-tools">
      <Action variant="ghost" size="sm" disabled={profile === null ? !action : !action && !inherited}
        onClick={() => onChange(profile === null ? undefined : "")}>
        <Unlink2 data-icon="inline-start" /> Clear
      </Action>
      {profile !== null && (inherited
        ? action && <Action variant="ghost" size="sm" onClick={() => onChange(action)}>
          <Pin data-icon="inline-start" /> Keep this action
        </Action>
        : <Action variant="ghost" size="sm" onClick={() => onChange(undefined)}>
          <RotateCcw data-icon="inline-start" /> Use All apps
        </Action>)}
    </div>
    {(!groupOn || !softOn) && <p className="input-hint">
      {!softOn ? "Enable pen zones to use this binding." : profile === null ? "This control group is off." : "This control group is off for this profile."}
    </p>}
  </section>
}

export function PressureEditor({ value, inherited, profile, onChange }: {
  value: number
  inherited: boolean
  profile: string | null
  onChange: (value: number | undefined) => void
}) {
  const curve = Array.from({ length: 51 }, (_, i) => {
    const x = i / 50
    return `${Math.round(8 + 236 * x)},${Math.round(102 - 94 * x ** value)}`
  }).join(" ")
  return <section className="inspector-block additional-inspector">
    <div className="section-title"><h3>Pressure curve</h3><output>{value.toFixed(2)} γ</output></div>
    <svg className="pressure-curve" viewBox="0 0 252 110" role="img" aria-label={`Pressure response at gamma ${value}`}>
      <path className="curve-grid" d="M8 8V102H244 M8 55H244 M126 8V102" />
      <path className="curve-linear" d="M8 102L244 8" />
      <polyline className="curve-active" points={curve} />
    </svg>
    <Scale label="Pressure gamma" value={value} min={Math.min(value, .25)} max={Math.max(value, 4)} step={.05} onChange={onChange} />
    <div className="scale-labels"><span>Softer</span><span>Firmer</span></div>
    {inherited ? <Action variant="ghost" size="sm" onClick={() => onChange(value)}>
      <Pin data-icon="inline-start" /> Override inherited pressure
    </Action> : <Action variant="ghost" size="sm" disabled={profile === null && value === 1}
      onClick={() => onChange(profile === null ? 1 : undefined)}>
      <RotateCcw data-icon="inline-start" /> {profile === null ? "Reset to linear" : "Use All apps pressure"}
    </Action>}
  </section>
}

export function SoftZoneEditor({ zones, onChange }: {
  zones: SoftZones | undefined
  onChange: (patch: SoftZones) => void
}) {
  const enabled = zones?.enabled === true
  const height = Math.max(1, Math.min(20, zones?.heightPercent ?? 6))
  return <section className="inspector-block additional-inspector">
    <div className="section-title"><h3>Pen zones</h3><Toggle label="Enable pen zones" checked={enabled} onChange={checked => onChange({ enabled: checked })} /></div>
    <Alert className="soft-note">
      <CircleHelp />
      <AlertDescription>Emulates the printed keys. Hover over the top strip and hold the selected pen button. The nib must stay off the tablet.</AlertDescription>
    </Alert>
    {enabled && <>
      <div className="section-title"><span className="small-label">Strip height</span><output>{height}%</output></div>
      <Scale label="Strip height" value={height} min={1} max={20} step={.5} onChange={heightPercent => onChange({ heightPercent })} />
      <p className="small-label">Arm with</p>
      <Choice label="Pen zone arming button" value={String(zones?.armPenButton ?? 1)}
        options={[{ value: "1", label: "Pen button 1" }, { value: "2", label: "Pen button 2" }]}
        onChange={value => onChange({ armPenButton: Number(value) })} />
    </>}
  </section>
}
