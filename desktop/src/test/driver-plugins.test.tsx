import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test, vi } from "vitest"
import { App } from "../app"
import { hs610FilterId } from "../lib/driver-plugins"
import { makePreviewApi } from "../lib/preview-fixture"

const agent = createAgent()
const filterName = "HS610 Controls (Huion HS610 filter)"
const applyName = "Apply to OpenTabletDriver"

test("plugin and profile drafts survive tab switches and only their own save action persists them", async () => {
  const user = userEvent.setup()
  const api = makePreviewApi()
  const list = vi.spyOn(api, "listDriverPlugins")
  let failApply!: (message: string) => void
  const pendingApply = new Promise<never>((_, reject) => { failApply = reject })
  const apply = vi.spyOn(api, "setDriverPlugins").mockImplementationOnce(() => pendingApply)
  const install = vi.spyOn(api, "installDriverPlugin").mockResolvedValueOnce(null)
  const save = vi.spyOn(api, "save")
  render(<App api={api} />)
  await screen.findByRole("heading", { name: "Huion HS610" })
  expect(list).not.toHaveBeenCalled()
  await user.click(screen.getByRole("switch", { name: "Enable remapping" }))
  await user.click(screen.getByRole("tab", { name: "Plugins" }))
  const panel = within(screen.getByRole("tabpanel", { name: "Plugins" }))
  const filter = await panel.findByRole("switch", { name: filterName })
  expect(filter.getAttribute("aria-checked")).toBe("true")
  expect(panel.getByText("No tool types available.")).toBeTruthy()
  filter.focus()
  await user.keyboard(" ")
  expect(filter.getAttribute("aria-checked")).toBe("false")

  await user.click(screen.getByRole("tab", { name: "Pen" }))
  await user.click(screen.getByRole("tab", { name: "Plugins" }))
  expect(panel.getByRole("switch", { name: filterName }).getAttribute("aria-checked")).toBe("false")
  expect(screen.getByText("Unsaved profile edits")).toBeTruthy()
  await user.click(panel.getByRole("button", { name: "Refresh" }))
  await user.click(panel.getByRole("button", { name: "Install ZIP" }))
  expect(list).toHaveBeenCalledTimes(2)
  expect(install).toHaveBeenCalledTimes(1)
  expect(panel.queryByText("Plugin installed.")).toBeNull()
  expect(panel.getByText("Unapplied plugin changes")).toBeTruthy()
  expect(apply).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()

  await user.click(panel.getByRole("button", { name: applyName }))
  expect(panel.getByText("Applying changes…")).toBeTruthy()
  expect((panel.getByRole("button", { name: "Refresh" }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByRole("button", { name: "Save changes" }).getAttribute("aria-disabled")).toBeNull()
  await act(async () => failApply("OpenTabletDriver could not save its defaults."))
  await panel.findByText("OpenTabletDriver could not save its defaults.")
  expect(panel.getByText("Unapplied plugin changes")).toBeTruthy()
  await user.click(panel.getByRole("button", { name: applyName }))
  await panel.findByText("Plugin changes applied.")
  expect(apply).toHaveBeenLastCalledWith([{ kind: "filter", id: hs610FilterId, enabled: false }])
  expect(save).not.toHaveBeenCalled()
  expect((await api.load()).settings.enabled).toBe(true)

  await user.click(screen.getByRole("button", { name: "Save changes" }))
  await screen.findByText("Changes saved")
  expect(apply).toHaveBeenCalledTimes(2)
  expect((await api.load()).settings.enabled).toBe(false)
})

test("driver reads can recover independently of the profile file and a missing HS610 profile leaves tools available", async () => {
  const user = userEvent.setup()
  const api = makePreviewApi()
  vi.spyOn(api, "load").mockRejectedValueOnce("Invalid profile JSON.")
  vi.spyOn(api, "listDriverPlugins").mockRejectedValueOnce("OpenTabletDriver is not running.").mockResolvedValue({
    packages: [], tabletProfileAvailable: false,
    filters: [{ id: hs610FilterId, name: "HS610 Controls", enabled: false }],
    tools: [{ id: "Example.Tool", name: "Example", enabled: false }],
  })
  const apply = vi.spyOn(api, "setDriverPlugins")
  render(<App api={api} />)
  await screen.findByText("Invalid profile JSON.")
  await user.click(screen.getByRole("tab", { name: "Plugins" }))
  await screen.findByText("OpenTabletDriver is not running.")
  expect(screen.queryByText("No packages installed.")).toBeNull()
  await user.click(screen.getByRole("button", { name: "Refresh" }))
  const tool = await screen.findByRole("switch", { name: "Example (driver-wide tool)" })
  expect(screen.getByText("No packages installed.")).toBeTruthy()
  expect(screen.getByText(/has no Huion HS610 profile/)).toBeTruthy()
  expect(screen.queryByRole("switch", { name: filterName })).toBeNull()
  tool.focus()
  await user.keyboard(" ")
  expect(tool.getAttribute("aria-checked")).toBe("true")
  await user.click(screen.getByRole("button", { name: "Discard plugin edits" }))
  expect(tool.getAttribute("aria-checked")).toBe("false")
  expect(apply).not.toHaveBeenCalled()
})

test("the plugin controls are named for the ui-sdk agent and a preview install refreshes the list", async () => {
  const user = userEvent.setup()
  const api = makePreviewApi()
  render(<App api={api} />)
  await screen.findByRole("heading", { name: "Huion HS610" })
  await user.click(screen.getByRole("tab", { name: "Plugins" }))
  await user.click(await screen.findByRole("button", { name: "Install ZIP" }))
  const toolName = "Example tool (driver-wide tool)"
  const tool = await screen.findByRole("switch", { name: toolName })
  expect(screen.getByText("ExamplePlugin")).toBeTruthy()
  const entries = agent.snapshot().filter(entry => !entry.offPage && entry.component !== "more")
  expect(entries.every(entry => entry.label)).toBe(true)
  expect(entries.map(entry => entry.label)).toEqual(expect.arrayContaining([
    "Refresh", "Install ZIP", filterName, toolName, applyName,
  ]))
  const entry = entries.find(entry => entry.label === toolName)!
  const action = entry.actions.find(action => action === "setChecked" || action === "toggle")!
  const result = await agent.act({ steps: [{ ref: entry.ref, action, args: action === "setChecked" ? [true] : [] }] })
  expect(result.ok, result.error?.message).toBe(true)
  await waitFor(() => expect(tool.getAttribute("aria-checked")).toBe("true"))
  expect((await api.listDriverPlugins()).tools[0].enabled).toBe(false)
})
