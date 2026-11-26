import { useState } from "react"
import { Plus, Layers2, AppWindow, Trash2 } from "lucide-react"
import { Input as BehaviorInput } from "@ui-sdk/react/input"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Action, Choice, Confirm } from "./primitives"
import { appIdentity, appKey, type Settings } from "@/lib/settings"

export function ProfileSidebar({ settings, profile, onSelect, runningApps, onAdd, onRemove, disabled }: {
  settings: Settings
  profile: string | null
  onSelect: (profile: string | null) => void
  runningApps: string[]
  onAdd: (profile: string) => void
  onRemove: () => void
  disabled: boolean
}) {
  const apps = Object.keys(settings.apps ?? {}).sort((a, b) => a.localeCompare(b))
  return <aside className="sidebar" aria-label="Application profiles">
    <div className="side-title">
      <h2>Profiles</h2>
      <AddProfileDialog settings={settings} runningApps={runningApps} onAdd={onAdd} disabled={disabled} />
    </div>
    <div className="profile-list">
      <Action variant="ghost" className="profile-item" aria-pressed={profile === null}
        aria-label="Select All apps profile" onClick={() => onSelect(null)}>
        <span className="profile-icon"><Layers2 /></span><span>All apps</span>
      </Action>
      {apps.map(id => <Action variant="ghost" key={id} className="profile-item" aria-pressed={profile === id}
        aria-label={`Select ${id} profile`} title={id} onClick={() => onSelect(id)}>
        <span className="profile-icon"><AppWindow /></span><span>{id}</span>
      </Action>)}
    </div>
    {profile !== null && <div className="profile-delete">
      <Confirm trigger={<Action variant="ghost" size="sm" disabled={disabled}><Trash2 data-icon="inline-start" /> Remove profile</Action>}
        title={`Remove ${profile}?`} description="This will remove the app’s overrides from the draft. Save to apply the change."
        confirm="Remove overrides" onConfirm={onRemove} />
    </div>}
  </aside>
}

function AddProfileDialog({ settings, runningApps, onAdd, disabled }: {
  settings: Settings
  runningApps: string[]
  onAdd: (id: string) => void
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [running, setRunning] = useState<string | null>(null)
  const [manual, setManual] = useState("")
  const [error, setError] = useState("")
  const known = new Map<string, string>()
  for (const app of runningApps) {
    if (app.trim() && appKey(settings, app) === undefined) known.set(appIdentity(app), app)
  }
  const options = [...known.values()].sort((a, b) => a.localeCompare(b)).map(id => ({ value: id, label: id }))
  return <Dialog open={open} onOpenChange={next => {
    setOpen(next)
    if (next) { setManual(""); setRunning(null); setError("") }
  }}>
    <DialogTrigger render={<Action variant="outline" size="icon-sm" aria-label="Add application profile" disabled={disabled} />}>
      <Plus />
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Add application profile</DialogTitle>
        <DialogDescription>Choose a running app or enter its window class.</DialogDescription>
      </DialogHeader>
      <form className="profile-form" noValidate onSubmit={event => {
        event.preventDefault()
        const id = manual.trim() || running
        if (!id) { setError("Choose an app or enter a window class."); return }
        if (new TextEncoder().encode(id).length > 200 || /\p{Cc}/u.test(id)) {
          setError("Enter a window class of up to 200 bytes without control characters.")
          return
        }
        if (appKey(settings, id) !== undefined) { setError("This app already has a profile."); return }
        onAdd(id)
        setOpen(false)
      }}>
        <FieldGroup>
          <Field>
            <FieldLabel>Running applications</FieldLabel>
            <Choice label="Running applications" value={running} disabled={!options.length} options={options}
              placeholder={options.length ? "Select an app…" : "No new apps detected"}
              onChange={value => { setRunning(value); setManual(""); setError("") }} />
          </Field>
          <Field data-invalid={Boolean(error) || undefined}>
            <FieldLabel htmlFor="app-id">Window class</FieldLabel>
            <BehaviorInput id="app-id" placeholder="e.g. org.kde.krita" value={manual}
              aria-invalid={Boolean(error) || undefined} aria-describedby={error ? "app-id-error" : undefined}
              render={<Input />} onValueChange={value => { setManual(value); setRunning(null); setError("") }} />
            {error && <FieldError id="app-id-error">{error}</FieldError>}
          </Field>
        </FieldGroup>
        <DialogFooter>
          <DialogClose render={<Action variant="outline" />}>Cancel</DialogClose>
          <Action type="submit">Add profile</Action>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
