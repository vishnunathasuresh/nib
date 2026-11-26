import type { CSSProperties } from "react"
import { Button } from "@ui-sdk/react/button"
import { CornerDownRight, RotateCcw, RotateCw } from "lucide-react"
import { actionLabel, express, pen, ring, soft, type Control, type View } from "@/lib/controls"
import { effectiveBinding, type Settings } from "@/lib/settings"

type MapProps = {
  view: View
  selected: Control
  settings: Settings
  profile: string | null
  onSelect: (control: Control) => void
}

export function DeviceMap(props: MapProps) {
  const stage = props.view === "pen" ? <PenStage {...props} /> : <TabletStage {...props} />
  return <section className="device-stage" aria-label="Interactive device photograph">
    {stage}
  </section>
}

const tablet = { x: 153, y: 43, w: 800, h: 480 }
const tabletScene = { w: 986, h: 566 }
const softBounds = { x: 159, y: 61, w: 581, h: 363 }

function point(x: number, y: number, scene: { w: number; h: number }): CSSProperties {
  return { left: `${x / scene.w * 100}%`, top: `${y / scene.h * 100}%` }
}

function BindingCard({ control, selected, settings, profile, onSelect, style, className = "" }:
  Omit<MapProps, "view"> & { control: Control; style?: CSSProperties; className?: string }) {
  const value = effectiveBinding(settings, profile, control.id)
  return <Button className={`binding-card ${className}`} style={style}
    aria-label={`Select ${control.label}: ${actionLabel(value)}`} title={`${control.label} · ${actionLabel(value)}`}
    aria-pressed={control.id === selected.id} onClick={() => onSelect(control)}>
    <span className="marker-label" aria-hidden="true">{control.mark}</span>
    <span className="binding-card-value">{actionLabel(value)}</span>
  </Button>
}

function TabletStage(props: MapProps) {
  const { view, selected, onSelect, settings, profile } = props
  const isSoft = view === "soft"
  const keys = isSoft ? soft : [...express, ...ring]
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
  const ringCallouts = ring.map((key, i) => ({ key, y: 246 + i * 35 }))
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
          <polyline className="express-leader" key={key.id} data-selected={selected.id === key.id || undefined}
            points={`132,${y} ${bend},${y} ${tablet.x + key.x - 9},${tablet.y + key.y} ${tablet.x + key.x},${tablet.y + key.y}`} />
        ))}
        {!isSoft && ringCallouts.map(({ key, y }) => (
          <polyline className="ring-leader" key={key.id} data-selected={selected.id === key.id || undefined}
            points={`${tablet.x + key.x},${tablet.y + key.y} 278,${y} 312,${y}`} />
        ))}
        {isSoft && <polyline data-selected="true"
          points={`${tablet.x + selected.x},${tablet.y + selected.y} ${tablet.x + selected.x},72 ${tablet.x + selected.x},43`} />}
      </svg>
      {!isSoft && callouts.map(({ key, y }) => (
        <BindingCard {...props} key={key.id} control={key} className="express-card" style={point(8, y, tabletScene)} />
      ))}
      {!isSoft && ringCallouts.map(({ key, y }) => (
        <BindingCard {...props} key={key.id} control={key} className="ring-card" style={point(312, y, tabletScene)} />
      ))}
      {keys.map(key => <Button key={key.id} className="hotspot" data-kind={key.group}
        style={pointOnTablet(key)} aria-label={`Edit ${key.label}`} title={key.label}
        aria-pressed={selected.id === key.id} onClick={() => onSelect(key)}>
        {key.id === "ring.ccw" ? <RotateCcw /> : key.id === "ring.cw" ? <RotateCw /> : isSoft ? key.mark : <i />}
      </Button>)}
    </div>
    {isSoft ? <div className="soft-ledger" aria-label="Soft-key bindings">
      {soft.map(control => <Button key={control.id} className="soft-chip"
        aria-label={`Select ${control.label}: ${actionLabel(effectiveBinding(settings, profile, control.id))}`}
        aria-pressed={selected.id === control.id} onClick={() => onSelect(control)}>{control.mark}</Button>)}
    </div> : <div className="compact-ledger" aria-label="Tablet bindings">
      {keys.map(control => <BindingCard {...props} key={control.id} control={control} />)}
    </div>}
  </>
}

function PenStage(props: MapProps) {
  const scene = { w: 590, h: 500 }
  const penPhoto = { x: 220, y: 43 }
  return <div className="stage-scene pen-scene">
    <img className="pen-photo" src="/devices/pw100.webp" alt="Huion PW100 pen in its stand" draggable={false} />
    <svg className="leaders" viewBox={`0 0 ${scene.w} ${scene.h}`} aria-hidden="true">
      {pen.map((key, i) => <polyline key={key.id} data-selected={props.selected.id === key.id || undefined}
        points={`${penPhoto.x + key.x},${penPhoto.y + key.y} 335,${345 - i * 65} 363,${345 - i * 65}`} />)}
    </svg>
    {pen.map((key, i) => <BindingCard {...props} key={key.id} control={key} className="pen-card"
      style={point(363, 345 - i * 65, scene)} />)}
    {pen.map(key => <Button key={key.id} className="hotspot" style={point(penPhoto.x + key.x, penPhoto.y + key.y, scene)}
      aria-label={`Edit ${key.label}`} title={key.label} aria-pressed={props.selected.id === key.id}
      onClick={() => props.onSelect(key)}><i /></Button>)}
    <span className="pen-annotation"><CornerDownRight size={14} aria-hidden="true" /> PW100</span>
  </div>
}
