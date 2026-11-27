import { useState } from "react"
import type { ComponentProps } from "react"
import { Button as BehaviorButton } from "@ui-sdk/react/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui-sdk/react/select"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider"
import { Check, ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"

export function Action({ variant, size, ...props }: ComponentProps<typeof BehaviorButton> &
  Pick<ComponentProps<typeof Button>, "variant" | "size">) {
  return <BehaviorButton {...props} render={<Button variant={variant} size={size} />} />
}

export function Choice({ label, value, options, onChange, placeholder, disabled }: {
  label: string
  value: string | null
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
}) {
  return (
    <Select<string> value={value} items={options} disabled={disabled} placeholder={placeholder}
      onValueChange={next => { if (next !== null) onChange(next) }}>
      <SelectTrigger className="choice" aria-label={label}>
        <SelectValue />
        <ChevronDown size={15} aria-hidden="true" />
      </SelectTrigger>
      <SelectContent className="choice-menu">
        {options.map(option => (
          <SelectItem className="choice-item" key={option.value} value={option.value}>
            {option.label}<Check size={14} aria-hidden="true" />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function Toggle({ label, checked, onChange, disabled }: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return <Switch className="switch" aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange}>
    <SwitchThumb className="switch-thumb" />
  </Switch>
}

export function Scale({ label, value, min, max, step, onChange }: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}) {
  return <Slider className="scale" aria-label={label} value={value} min={min} max={max} step={step}
    onValueChange={next => { if (typeof next === "number") onChange(next) }}>
    <SliderControl className="scale-control">
      <SliderTrack className="scale-track">
        <SliderIndicator className="scale-indicator" />
        <SliderThumb className="scale-thumb" aria-label={label} />
      </SliderTrack>
    </SliderControl>
  </Slider>
}

export function Confirm({ trigger, title, description, confirm, onConfirm, disabled = false }: {
  trigger: React.ReactElement
  title: string
  description: string
  confirm: string
  disabled?: boolean
  onConfirm: () => void
}) {
  const [open, setOpen] = useState(false)
  return <AlertDialog open={open} onOpenChange={next => { if (!next || !disabled) setOpen(next) }}>
    <AlertDialogTrigger render={trigger} />
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel render={<Action variant="outline" />}>Cancel</AlertDialogCancel>
        <Action variant="destructive" data-agent-confirm={description}
          onClick={() => { setOpen(false); onConfirm() }}>{confirm}</Action>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}

