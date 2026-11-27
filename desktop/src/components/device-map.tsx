import { useState, type CSSProperties } from "react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { BindingTrigger } from "./inspectors"
import { RotateCcw, RotateCw } from "lucide-react"
import { actionLabel, express, pen, ringDirections, ringModes, soft, softTargetLift, type Control, type View } from "@/lib/controls"
import { effectiveBinding, effectiveField, type Settings } from "@/lib/settings"

type MapProps = {
  view: View
  settings: Settings
  profile: string | null
  disabled: boolean
  onChange: (control: Control, action: string | undefined) => void
}

export function DeviceMap(props: MapProps) {
  const stage = props.view === "pen" ? <PenStage {...props} /> : <TabletStage {...props} />
  return <section className="device-stage" aria-label={props.view === "tablet" ? "Tablet bindings and photograph" : "Interactive device photograph"}>
    {stage}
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
    <span className="marker-label" aria-hidden="true">{control.group === "touchRing" ? control.label : control.mark}</span>
    <span className="binding-card-value">{control.group === "softKeys" && !value ? "None" : actionLabel(value)}</span>
  </BindingTrigger>
}

export function SoftKeys(props: Omit<MapProps, "view">) {
  return <div className="soft-ledger" aria-label="Soft-key bindings">
    {soft.map(control => <BindingCard {...props} key={control.id} control={control} />)}
  </div>
}

function TabletStage(props: MapProps) {
  const { view, settings, profile } = props
  const isSoft = view === "soft"
  const [mode, setMode] = useState<string>(ringModes[0].id)
  const selectedMode = ringModes.find(candidate => candidate.id === mode) ?? ringModes[0]
  const keys = isSoft ? soft : [...express, ...ringDirections(selectedMode.id)]
  const customRing = settings.enabled === true && effectiveField(settings, profile, "touchRing")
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
    {!isSoft && <section className="ring-editor" aria-labelledby="ring-editor-title">
      <Tabs value={mode} onValueChange={next => { if (next) setMode(next) }}>
        <div className="ring-editor-header">
          <h2 id="ring-editor-title">Ring bindings</h2>
          <TabsList className="ring-mode-tabs" aria-label="Ring mode to edit" aria-describedby="ring-mode-help">
            {ringModes.map(candidate => <TabsTab key={candidate.id} value={candidate.id}>{candidate.label}</TabsTab>)}
          </TabsList>
        </div>
        {ringModes.map(candidate => <TabsPanel key={candidate.id} value={candidate.id}>
          <div className="ring-binding-row">
            {ringDirections(candidate.id).map(key => <BindingCard {...props} key={key.id} control={key} />)}
          </div>
        </TabsPanel>)}
        <p id="ring-mode-help" className="input-hint">
          These tabs select bindings to edit. Press the tablet’s center to cycle modes.
          {!customRing && " Stock ring behavior applies with Remapping or Touch ring off."}
        </p>
      </Tabs>
    </section>}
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
        style={pointOnTablet(key)} aria-label={`Edit ${key.group === "touchRing" ? `${selectedMode.label} ` : ""}${key.label}`} title={key.label}
        tabIndex={-1}>
        {key.group === "touchRing" ? (key.id.endsWith(".ccw") ? <RotateCcw /> : <RotateCw />)
          : isSoft ? <span style={softLabelStyle}>{key.mark}</span> : <i />}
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
