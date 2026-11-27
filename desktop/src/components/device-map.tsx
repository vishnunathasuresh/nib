import { useState, type CSSProperties } from "react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { BindingTrigger } from "./inspectors"
import { CircleDot, RotateCcw, RotateCw } from "lucide-react"
import { Choice } from "./primitives"
import { actionLabel, express, pen, ringBindingKeys, ringModes, soft, softTargetLift, type Control, type RingDirection, type RingMode, type View } from "@/lib/controls"
import { effectiveBinding, ownBinding, profileFor, type Settings } from "@/lib/settings"

type MapProps = {
  view: View
  settings: Settings
  profile: string | null
  disabled: boolean
  onChange: (control: Control, action: string | undefined) => void
}

type EditRing = (mode: RingMode, direction: RingDirection | undefined) => void

export function DeviceMap(props: MapProps & ({ view: "tablet"; onRingChange: EditRing } | { view: "pen" | "soft" })) {
  const stage = props.view === "pen" ? <PenStage {...props} /> : <TabletStage {...props} />
  return <section className="device-stage" aria-label={props.view === "tablet" ? "Tablet bindings and photograph" : "Interactive device photograph"}>
    {props.view === "tablet" && <RingEditor {...props} />}
    {stage}
  </section>
}

function RingEditor({ settings, profile, disabled, onRingChange }: Pick<MapProps, "settings" | "profile" | "disabled"> & { onRingChange: EditRing }) {
  const [mode, setMode] = useState<string>(ringModes[0].id)
  const selected = ringModes.find(candidate => candidate.id === mode) ?? ringModes[0]
  const [cwKey, ccwKey] = ringBindingKeys(selected)
  const clockwise = effectiveBinding(settings, profile, cwKey)
  const counterclockwise = effectiveBinding(settings, profile, ccwKey)
  const [normal, reverse] = selected.actions
  const direction = clockwise === normal.value && counterclockwise === reverse.value ? "normal"
    : clockwise === reverse.value && counterclockwise === normal.value ? "reverse" : null
  const currentProfile = profileFor(settings, profile)
  const hasOverride = ownBinding(currentProfile, cwKey) !== undefined || ownBinding(currentProfile, ccwKey) !== undefined
  const options = [
    { value: "normal", label: normal.label },
    { value: "reverse", label: reverse.label },
    ...(hasOverride ? [{ value: "reset", label: profile === null ? "Reset direction" : "Use All apps" }] : []),
  ]
  const clockwiseLabel = selected.actions.find(action => action.value === clockwise)?.label ?? actionLabel(clockwise)
  const reverseLabel = selected.actions.find(action => action.value === counterclockwise)?.label ?? actionLabel(counterclockwise)

  return <section className="ring-editor" aria-labelledby="ring-editor-title">
    <Tabs value={mode} onValueChange={next => { if (next) setMode(next) }}>
      <div className="ring-editor-header">
        <h2 id="ring-editor-title">Ring modes</h2>
        <TabsList className="ring-mode-tabs" aria-label="Ring mode to edit">
          {ringModes.map(candidate => <TabsTab key={candidate.id} value={candidate.id}>{candidate.label}</TabsTab>)}
        </TabsList>
      </div>
      {ringModes.map(candidate => <TabsPanel key={candidate.id} value={candidate.id}>
        {candidate.id === selected.id && <div className="ring-direction">
          <div className="ring-direction-choice">
            <span><RotateCw aria-hidden="true" />Clockwise</span>
            <Choice label="Clockwise action" value={direction} options={options} disabled={disabled}
              placeholder={clockwiseLabel}
              onChange={next => onRingChange(selected, next === "reverse" ? "reverse" : next === "normal" ? "normal" : undefined)} />
          </div>
          <p className="ring-direction-result" role="status" aria-label="Counterclockwise action" title={reverseLabel}>
            <RotateCcw aria-hidden="true" />
            <span>Counterclockwise</span>
            <strong>{reverseLabel}</strong>
          </p>
        </div>}
      </TabsPanel>)}
    </Tabs>
    <p className="ring-center-hint"><CircleDot aria-hidden="true" /> Press the tablet’s center button to switch modes.</p>
  </section>
}

const tablet = { x: 153, y: 43 }
const tabletScene = { w: 986, h: 566 }
const softBounds = { x: 159, y: 61 - softTargetLift, w: 581, h: 363 }

const softLabelStyle = { translate: `0 ${softTargetLift / tabletScene.w * 100}cqw` }

function point(x: number, y: number, scene: { w: number; h: number }): CSSProperties {
  return { left: `${x / scene.w * 100}%`, top: `${y / scene.h * 100}%` }
}

function BindingCard({ control, settings, profile, style, className = "", ...props }:
  Omit<MapProps, "view"> & { control: Control; style?: CSSProperties; className?: string }) {
  const value = effectiveBinding(settings, profile, control.id)
  return <BindingTrigger {...props} control={control} settings={settings} profile={profile}
    className={`binding-card ${className}`} style={style}
    aria-label={`Edit ${control.label} · ${actionLabel(value)}`} title={`${control.label} · ${actionLabel(value)}`}>
    <span className="marker-label" aria-hidden="true">{control.mark}</span>
    <span className="binding-card-value">{control.group === "softKeys" && !value ? "None" : actionLabel(value)}</span>
  </BindingTrigger>
}

export function SoftKeys(props: Omit<MapProps, "view">) {
  return <div className="soft-ledger" aria-label="Soft-key bindings">
    {soft.map(control => <BindingCard {...props} key={control.id} control={control} />)}
  </div>
}

function TabletStage(props: MapProps) {
  const { view, settings } = props
  const isSoft = view === "soft"
  const keys = isSoft ? soft : express
  const height = Math.max(1, Math.min(20, settings.global?.softZones?.heightPercent ?? 6))
  const mapOn = settings.global?.softZones?.enabled === true
  function pointOnTablet(control: Control) {
    return point(tablet.x + control.x, tablet.y + control.y, tabletScene)
  }
  const callouts = express.map((key, i) => ({
    key,
    y: i < 6 ? 58 + i * 31 : 336 + (i - 6) * 31,
    bend: 144 + (i % 2) * 43,
  }))
  return <>
    <div className="stage-scene tablet-scene" data-soft={isSoft || undefined}>
      <img className="tablet-photo" src="/devices/hs610.webp" alt="Top view of the Huion HS610 tablet" draggable={false} />
      {isSoft && mapOn && <div aria-hidden="true" className="soft-band" style={{
        ...point(tablet.x + softBounds.x, tablet.y + softBounds.y, tabletScene),
        width: `${softBounds.w / tabletScene.w * 100}%`,
        height: `${softBounds.h * height / tabletScene.h}%`,
      }} />}
      <svg className="leaders" viewBox={`0 0 ${tabletScene.w} ${tabletScene.h}`} aria-hidden="true">
        {!isSoft && callouts.map(({ key, y, bend }) => (
          <polyline className="express-leader" key={key.id}
            points={`132,${y} ${bend},${y} ${tablet.x + key.x - 9},${tablet.y + key.y} ${tablet.x + key.x},${tablet.y + key.y}`} />
        ))}
      </svg>
      {!isSoft && callouts.map(({ key, y }) => (
        <BindingCard {...props} key={key.id} control={key} className="express-card" style={point(8, y, tabletScene)} />
      ))}
      {!isSoft && <span className="hotspot ring-center" style={point(tablet.x + 74, tablet.y + 242, tabletScene)}
        role="img" aria-label="Center press cycles ring modes" title="Center press cycles ring modes"><i /></span>}
      {keys.map(key => <BindingTrigger {...props} key={key.id} control={key} className="hotspot" data-kind={key.group}
        style={pointOnTablet(key)} aria-label={`Edit ${key.label}`} title={key.label}
        tabIndex={-1}>
        {isSoft ? <span style={softLabelStyle}>{key.mark}</span> : <i />}
      </BindingTrigger>)}
    </div>
    {!isSoft && <div className="compact-ledger" aria-label="Tablet bindings">
      {express.map(control => <BindingCard {...props} key={control.id} control={control} />)}
    </div>}
  </>
}

function PenStage(props: MapProps) {
  const scene = { w: 355, h: 445 }
  const penPhoto = { x: 20, y: 13 }
  return <div className="stage-scene pen-scene">
    <img className="pen-photo" src="/devices/pw100.webp" alt="Huion PW100 pen in its stand" draggable={false} />
    <svg className="leaders" viewBox={`0 0 ${scene.w} ${scene.h}`} aria-hidden="true">
      {pen.map((key, i) => <polyline key={key.id}
        points={`${penPhoto.x + key.x},${penPhoto.y + key.y} 113,${315 - i * 65} 135,${315 - i * 65}`} />)}
    </svg>
    {pen.map((key, i) => <BindingCard {...props} key={key.id} control={key} className="pen-card"
      style={point(135, 315 - i * 65, scene)} />)}
    {pen.map(key => <BindingTrigger {...props} key={key.id} control={key} className="hotspot" style={point(penPhoto.x + key.x, penPhoto.y + key.y, scene)}
      aria-label={`Edit ${key.label}`} title={key.label} tabIndex={-1}><i /></BindingTrigger>)}
  </div>
}
