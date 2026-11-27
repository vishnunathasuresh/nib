import { useRef, useState } from "react"
import { Keyboard, Pin, RotateCcw, Unlink2, X } from "lucide-react"
import { Input as BehaviorInput } from "@ui-sdk/react/input"
import { Input } from "@/components/ui/input"
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover"
import type { ComponentProps, ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Action, Choice, Scale, Toggle } from "./primitives"
import { actionLabel, modifierKeys, pointerActions, shortcutFor, type Control } from "@/lib/controls"
import { effectiveBinding, effectiveField, groupLabels, isRingModeBinding, ownBinding, profileFor, type Group, type Settings, type SoftZones } from "@/lib/settings"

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

type BindingProps = {
  control: Control
  settings: Settings
  profile: string | null
  disabled: boolean
  onChange: (control: Control, action: string | undefined) => void
}

export function BindingTrigger({ control, settings, profile, disabled, onChange, children, ...trigger }:
  BindingProps & Omit<ComponentProps<typeof PopoverTrigger>, "onChange" | "children"> & { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <Popover open={open && !disabled} onOpenChange={setOpen}>
    <PopoverTrigger {...trigger} title={open ? undefined : trigger.title} disabled={disabled}>{children}</PopoverTrigger>
    <PopoverContent className="binding-popover" side="right" align="start" sideOffset={8}
      collisionPadding={12} initialFocus=".capture-button">
      {open && !disabled && <BindingEditor control={control} settings={settings} profile={profile}
        onChange={action => { onChange(control, action); setOpen(false) }} onClose={() => setOpen(false)} />}
    </PopoverContent>
  </Popover>
}

function BindingEditor({ control, settings, profile, onChange, onClose }:
  Pick<BindingProps, "control" | "settings" | "profile"> & {
    onChange: (action: string | undefined) => void
    onClose: () => void
  }) {
  const [listening, setListening] = useState(true)
  const [hint, setHint] = useState("")
  const [manual, setManual] = useState("")
  const [manualError, setManualError] = useState("")
  const pendingModifier = useRef<string | null>(null)
  const ownAction = ownBinding(profileFor(settings, profile), control.id)
  const inherited = profile !== null && ownAction === undefined
  const ringMode = isRingModeBinding(control.id)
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
  return <div className="binding-editor">
    <div className="section-title">
      <PopoverTitle className="binding-title">{control.label}</PopoverTitle>
      <PopoverClose render={<Action variant="ghost" size="icon-sm" aria-label="Close binding editor" />}><X /></PopoverClose>
    </div>
    <div className="current-value" aria-label="Current action">
      {action && !pointer
        ? <span className="key-chord">{action.split("+").map((key, i) => <kbd key={`${i}-${key}`}>{actionLabel(key)}</kbd>)}</span>
        : <strong>{actionLabel(action)}</strong>}
      {profile !== null && <Badge variant="secondary">{inherited ? "Inherited" : "Override"}</Badge>}
    </div>
    <div className="assign-actions">
      <Action variant="outline" size="lg" className="capture-button" data-listening={listening || undefined}
        aria-describedby={listening ? "capture-hint" : undefined}
        onClick={() => { setListening(true); setHint(""); pendingModifier.current = null }}
        onBlur={() => { setListening(false); setHint(""); pendingModifier.current = null }}
        onKeyDown={event => {
          if (!listening || event.nativeEvent.isComposing) return
          if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey) return
          event.preventDefault()
          event.stopPropagation()
          if (event.repeat) return
          if (event.key === "Escape") { pendingModifier.current = null; onClose(); return }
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
      {listening && <p id="capture-hint" className="input-hint" role="status">{hint || "Esc to cancel · Tab for more actions"}</p>}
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
        onClick={() => onChange(profile === null && !ringMode ? undefined : "")}>
        <Unlink2 data-icon="inline-start" /> Clear
      </Action>
      {profile !== null && (inherited
        ? action && <Action variant="ghost" size="sm" onClick={() => onChange(action)}>
          <Pin data-icon="inline-start" /> Keep this action
        </Action>
        : <Action variant="ghost" size="sm" onClick={() => onChange(undefined)}>
          <RotateCcw data-icon="inline-start" /> {ringMode ? "Remove override" : "Use All apps"}
        </Action>)}
      {ringMode && profile === null && ownAction !== undefined && <Action variant="ghost" size="sm" onClick={() => onChange(undefined)}>
        <RotateCcw data-icon="inline-start" /> Reset binding
      </Action>}
    </div>
    {(!groupOn || !softOn) && <p className="input-hint">
      {!softOn ? "Enable pen zones to use this binding." : profile === null ? "This control group is off." : "This control group is off for this profile."}
    </p>}
  </div>
}

export function PressureEditor({ value, inherited, profile, onChange }: {
  value: number
  inherited: boolean
  profile: string | null
  onChange: (value: number | undefined) => void
}) {
  const curve = Array.from({ length: 81 }, (_, i) => {
    const x = i / 80
    return `${x * 100},${100 - 100 * x ** value}`
  }).join(" ")
  return <section className="pressure-editor" aria-label="Pressure curve">
    <div className="section-title">
      <div className="curve-key"><span>Response</span><span>Linear</span></div>
      <output aria-label="Gamma">{value.toFixed(2)} γ</output>
    </div>
    <figure className="curve-figure">
      <span className="curve-y">Output pressure</span>
      <div className="plot">
        <span className="axis-max">100%</span><span className="axis-min">0%</span>
        <svg className="pressure-curve" viewBox="0 0 100 100" preserveAspectRatio="none"
          role="img" aria-label={`Pressure response at gamma ${value}`}>
          <path className="curve-grid" d="M0 0H100V100 M0 25H100 M0 50H100 M0 75H100 M25 0V100 M50 0V100 M75 0V100" />
          <path className="curve-axis" d="M0 0V100H100" />
          <path className="curve-linear" d="M0 100L100 0" />
          <polyline className="curve-active" points={curve} />
        </svg>
        <span className="axis-end">100%</span>
      </div>
      <figcaption>Pen pressure</figcaption>
    </figure>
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
  return <section className="zone-editor">
    <div className="section-title"><h2>Pen zones</h2><Toggle label="Enable pen zones" checked={enabled} onChange={checked => onChange({ enabled: checked })} /></div>
    <p className="input-hint">To trigger a printed key, hover over the strip and hold the selected pen button. Keep the nib off the tablet.</p>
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
