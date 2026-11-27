import type { Group } from "./settings"

export type View = "tablet" | "pen" | "soft"
export interface Control {
  id: string
  label: string
  mark: string
  group: Group
  x: number
  y: number
}

export const express: Control[] = [83, 118, 153, 330, 365, 400].flatMap((y, row) =>
  [55, 91].map((x, column) => {
    const number = row * 2 + column + 1
    return { id: `express.${number}`, label: `Press key ${number}`, mark: String(number).padStart(2, "0"), group: "pressKeys", x, y }
  }),
)

export const ringModes = [
  { id: "zoom", label: "Canvas Zoom", actions: [{ value: "Plus", label: "Zoom in" }, { value: "Minus", label: "Zoom out" }] },
  { id: "brush", label: "Brush Size", actions: [{ value: "RightBracket", label: "Increase size" }, { value: "LeftBracket", label: "Decrease size" }] },
  { id: "scroll", label: "Page Scroll", actions: [{ value: "ScrollUp", label: "Scroll up" }, { value: "ScrollDown", label: "Scroll down" }] },
] as const

export type RingMode = typeof ringModes[number]
export type RingDirection = "normal" | "reverse"

export function ringBindingKeys(mode: RingMode) {
  return [`ring.${mode.id}.cw`, `ring.${mode.id}.ccw`] as const
}

export const softTargetLift = 5

export const pen: Control[] = [
  { id: "pen.1", label: "Pen button 1", mark: "01", group: "pressKeys", x: 56, y: 286 },
  { id: "pen.2", label: "Pen button 2", mark: "02", group: "pressKeys", x: 56, y: 253 },
]

export const soft: Control[] = Array.from({ length: 16 }, (_, index) => ({
  id: `soft.${index + 1}`, label: `Soft key ${index + 1}`, mark: String(index + 1),
  group: "softKeys", x: 177 + index * (545 / 15), y: 67 - softTargetLift,
}))

export const pointerActions = [
  { value: "MouseLeft", label: "Left click" },
  { value: "MouseMiddle", label: "Middle click" },
  { value: "MouseRight", label: "Right click" },
  { value: "ScrollUp", label: "Scroll up" },
  { value: "ScrollDown", label: "Scroll down" },
]

export const actionLabel = (value: string) =>
  pointerActions.find(action => action.value.toLowerCase() === value.trim().toLowerCase())?.label || value.replaceAll("Control", "Ctrl").replaceAll("Application", "Super") || "Unassigned"

const keyCodes: Record<string, string> = {
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  Space: "Space", Backquote: "Grave", BracketLeft: "LeftBracket", BracketRight: "RightBracket",
  Slash: "Slash", Period: "Period", Comma: "Comma", Minus: "Minus", Equal: "Equal",
  Semicolon: "Semicolon", Quote: "Quote", Backslash: "Backslash", NumLock: "NumberLock",
  NumpadDivide: "Divide", NumpadMultiply: "Multiply", NumpadAdd: "Plus",
  NumpadSubtract: "Subtract", NumpadDecimal: "Decimal", NumpadEnter: "Enter", NumpadEqual: "KeypadEqual",
}

const simpleKeys = new Set([
  "Escape", "Tab", "Enter", "Backspace", "Delete", "Insert", "Home", "End",
  "PageUp", "PageDown", "CapsLock", "ScrollLock", "PrintScreen", "ContextMenu", "Pause",
])
export const modifierKeys: Record<string, string> = { Control: "Control", Shift: "Shift", Alt: "Alt", Meta: "Application" }

export function shortcutFor(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">) {
  const { code, key } = event
  const name = keyCodes[code]
    ?? (/^Key[A-Z]$/.test(code) ? code.slice(-1) : undefined)
    ?? (/^Digit[0-9]$/.test(code) ? `D${code.slice(-1)}` : undefined)
    ?? (/^Numpad[0-9]$/.test(code) ? `Keypad${code.slice(-1)}` : undefined)
    ?? (simpleKeys.has(key) || /^F([1-9]|1[0-9]|2[0-4])$/.test(key) ? key : undefined)
    ?? modifierKeys[key]
  if (!name) return null
  const modifiers = [
    event.ctrlKey && "Control", event.altKey && "Alt",
    event.shiftKey && "Shift", event.metaKey && "Application",
  ].filter(Boolean)
  return [...new Set([...modifiers, name])].join("+")
}
