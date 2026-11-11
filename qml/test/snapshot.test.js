const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const N = loadEngine("snapshot.js")

test("an_unreported_toplevel_is_skipped", () => {
  assert.equal(N.clientFromIpc({}), null)
  assert.equal(N.clientFromIpc(null), null)
  assert.equal(N.clientFromIpc(undefined), null)
})

test("a_client_takes_hyprctls_fields", () => {
  const c = N.clientFromIpc({
    address: "0xABC123", class: "kitty", title: "t", initialClass: "kitty", initialTitle: "t",
    workspace: { id: 3, name: "3" }, monitor: 0, pid: 42, floating: true, hidden: false, mapped: true,
    fullscreen: 2, at: [10, 20], size: [300, 200], focusHistoryID: 1, tags: ["a"], grouped: ["0xabc123", "0xdef"],
    xwayland: false,
  })
  assert.deepEqual(c, {
    address: "abc123", class: "kitty", title: "t", initial_class: "kitty",
    workspace: { id: 3, name: "3" }, monitor: 0, pid: 42, floating: true, hidden: false, mapped: true,
    fullscreen: 2, at: [10, 20], size: [300, 200], focus_history_id: 1, tags: ["a"], grouped: ["0xabc123", "0xdef"],
  })
})

test("a_client_without_its_optional_fields_gets_their_defaults", () => {
  const c = N.clientFromIpc({ address: "0x1", class: "x", title: "", initialClass: "",
    workspace: { id: 1, name: "1" }, monitor: 0, pid: 1, floating: false, hidden: false, mapped: true,
    fullscreen: 0, at: [0, 0], size: [1, 1] })
  assert.equal(c.focus_history_id, 0)
  assert.deepEqual(c.tags, [])
  assert.deepEqual(c.grouped, [])
})

test("a_monitor_and_a_workspace_take_hyprctls_fields", () => {
  const m = N.monitorFromIpc({ id: 0, name: "eDP-1", width: 2160, height: 1440, x: 0, y: 0, scale: 1.25,
    focused: true, activeWorkspace: { id: 3, name: "3" }, specialWorkspace: { id: 0, name: "" },
    reserved: [0, 26, 0, 0] })
  assert.deepEqual(m, { id: 0, name: "eDP-1", width: 2160, height: 1440, x: 0, y: 0, scale: 1.25,
    focused: true, active_workspace: { id: 3, name: "3" }, special_workspace: { id: 0, name: "" },
    reserved: [0, 26, 0, 0] })
  assert.equal(N.monitorFromIpc({ id: 0 }), null)
  const w = N.workspaceFromIpc({ id: 3, name: "3", monitor: "eDP-1", monitorID: 0, windows: 2 })
  assert.deepEqual(w, { id: 3, name: "3", monitor: "eDP-1", monitor_id: 0, windows: 2 })
  assert.equal(N.workspaceFromIpc({ name: "x" }), null)
})
