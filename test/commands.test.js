const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const K = loadEngine("commands.js")
const S = loadEngine("state.js")

function meta(workspace, home) {
  return { title: "", workspace, minimized: workspace === "special:minimized", home: home || null, recency: 0, group: [] }
}

test("minimizing_remembers_where_the_window_was", () => {
  const c = K.minimizeCommand("1", meta("3", "7"))
  assert.equal(c.kind, "minimize")
  assert.equal(c.window, "1")
  assert.equal(c.workspace, "3")
  assert.equal(c.stale_home, "7")
})

test("a_group_goes_and_comes_back_tagged_as_one", () => {
  const m = meta("3")
  m.group = ["2"]
  assert.deepEqual(K.minimizeCommand("1", m).group, ["2"])
  assert.deepEqual(K.restoreCommand("1", m).group, ["2"])
})

test("opening_a_minimized_window_restores_it_and_any_other_is_focused", () => {
  const r = K.openWindowCommand("1", meta("special:minimized", "2"))
  assert.equal(r.kind, "restore")
  assert.equal(r.home, "2")
  assert.equal(K.openWindowCommand("1", meta("2")).kind, "focus")
  assert.equal(K.openWindowCommand("1", null).kind, "focus")
})

test("sending_a_window_home_puts_it_back_where_it_came_from", () => {
  const m = meta("special:minimized", "mail")
  m.group = ["2"]
  const c = K.sendHomeCommand("1", m, "1")
  assert.equal(c.kind, "unpark")
  assert.equal(c.window, "1")
  assert.equal(c.workspace, "name:mail")
  assert.equal(c.home, "mail")
  assert.deepEqual(c.group, ["2"])
  const d = K.sendHomeCommand("1", meta("special:minimized"), "4")
  assert.equal(d.workspace, "4")
  assert.equal(d.home, null)
})

test("a_minimize_chunk_tags_the_whole_group_then_moves_only_the_window", () => {
  const m = meta("3", "7")
  m.group = ["b2"]
  const lua = K.minimizeChunk(K.minimizeCommand("a1", m))
  assert.equal(lua,
    "hl.dispatch(hl.dsp.window.tag({ window = 'address:0xa1', tag = '-omarchy-dock-home:7' })); " +
    "hl.dispatch(hl.dsp.window.tag({ window = 'address:0xb2', tag = '-omarchy-dock-home:7' })); " +
    "hl.dispatch(hl.dsp.window.tag({ window = 'address:0xa1', tag = '+omarchy-dock-home:3' })); " +
    "hl.dispatch(hl.dsp.window.tag({ window = 'address:0xb2', tag = '+omarchy-dock-home:3' })); " +
    "hl.dispatch(hl.dsp.window.move({ window = 'address:0xa1', workspace = 'special:minimized', follow = false }))")
})

test("a_restore_chunk_never_untags", () => {
  const cmd = K.restoreCommand("a1", meta("special:minimized", "3"))
  const lua = K.restoreChunk(cmd, "1", false)
  assert.ok(lua.includes("hl.dsp.window.move({ window = 'address:0xa1', workspace = '3', follow = true })"))
  assert.ok(lua.includes("hl.dsp.focus({ window = 'address:0xa1' })"))
  assert.ok(!lua.includes("tag ="))
  assert.ok(!lua.includes("toggle_special"))
  const closing = K.restoreChunk(cmd, "1", true)
  assert.ok(closing.indexOf("hl.dispatch(hl.dsp.workspace.toggle_special('minimized'))") === 0)
})

test("a_chunk_escapes_every_string", () => {
  const D = loadEngine("dispatch.js")
  const odd = "it's\\a\"b\nc"
  const lua = K.stepsToLua([{ kind: "move", workspace: odd, follow: false }], "a1", [])
  assert.ok(lua.includes("workspace = " + D.luaStr(odd)))
  assert.ok(!lua.includes("\n"))
})

test("a_failed_restore_keeps_the_home_tag", () => {
  const cmd = K.restoreCommand("a1", Object.assign(meta("special:minimized", "3"), { group: ["b2"] }))
  const p = K.pendingUntag(cmd)
  assert.deepEqual(p, { window: "a1", group: ["b2"], tag: "-omarchy-dock-home:3" })
  const on = ws => ({ address: "a1", workspace: { id: 1, name: ws } })
  let r = K.untagsDue([p], [on("special:minimized")])
  assert.deepEqual(r.due, [])
  assert.deepEqual(r.keep, [p])
  r = K.untagsDue([p], [on("3")])
  assert.deepEqual(r.due, [p])
  assert.deepEqual(r.keep, [])
  r = K.untagsDue([p], [])
  assert.deepEqual(r.due, [])
  assert.deepEqual(r.keep, [])
})

test("a_restore_without_a_home_has_nothing_to_untag", () => {
  assert.equal(K.pendingUntag(K.restoreCommand("a1", meta("special:minimized"))), null)
})

test("an_open_minimized_workspace_must_be_closed_before_a_restore", () => {
  assert.equal(K.needsCloseMinimized([{ special_workspace: { id: 0, name: "" } }]), false)
  assert.equal(K.needsCloseMinimized([{ special_workspace: null }, { special_workspace: { id: -98, name: "special:minimized" } }]), true)
})

test("a_click_becomes_the_command_it_means", () => {
  const item = (windows, active, metas) => ({ kind: "app", key: "k", exec: "run it", windows, active_window: active, window_meta: metas })
  assert.deepEqual(K.forClick(item([], null, [])), { kind: "launch", command: "run it" })
  assert.equal(K.forClick({ kind: "app", key: "k", exec: "", windows: [], active_window: null, window_meta: [] }), null)
  assert.deepEqual(K.forClick(item(["1"], null, [meta("3")])), { kind: "focus", window: "1" })
  assert.equal(K.forClick(item(["1"], "1", [meta("3")])).kind, "minimize")
  assert.equal(K.forClick(item(["1"], null, [meta("special:minimized", "2")])).kind, "restore")
})

test("minimized_is_closed_only_where_a_monitor_shows_it", () => {
  const shown = { special_workspace: { id: -98, name: "special:minimized" } }
  const none = { special_workspace: { id: 0, name: "" } }
  assert.equal(K.closeMinimizedExpr([none, { special_workspace: null }]), null)
  assert.equal(K.closeMinimizedExpr([none, shown]), "hl.dsp.workspace.toggle_special('minimized')")
  assert.equal(K.closeMinimizedExpr([]), null)
})

// ── clicks on the dock's own tiles (sub-project 3a) ──────────────────────
function tile(kind, key, o) {
  const i = S.blankItem(kind, key)
  return Object.assign(i, o || {})
}

test("each_tile_kind_clicks_as_rust_does", () => {
  assert.deepEqual(K.forClick(tile("launcher", "__launcher", { exec: "omarchy-menu toggle" })),
    { kind: "exec", command: "omarchy-menu toggle" })
  assert.deepEqual(K.forClick(tile("command", "cmd:t", { exec: "true" })),
    { kind: "launch_shell", command: "true", pulse: true })
  // A workspace tile with windows still goes to the workspace, not a window.
  const w = tile("workspace", "__ws:3", { windows: ["a1"], window_meta: [{ minimized: false }] })
  assert.deepEqual(K.forClick(w), { kind: "focus_workspace", name: "3" })
  assert.deepEqual(K.forClick(tile("workspace", "__ws:code")), { kind: "focus_workspace", name: "code" })
  assert.deepEqual(K.forClick(tile("scratchpad", "__scratchpad", { windows: ["a1"] })),
    { kind: "toggle_special", name: "scratchpad" })
  assert.deepEqual(K.forClick(tile("tray", "__tray:x")), { kind: "tray_activate", key: "__tray:x" })
  assert.equal(K.forClick(tile("launcher", "__launcher", { exec: "" })), null)
  assert.equal(K.forClick(tile("command", "cmd:t", { exec: "" })), null)
  // Apps are unchanged.
  assert.deepEqual(K.forClick(tile("app", "k", { exec: "kitty" })), { kind: "launch", command: "kitty" })
})

test("a_menu_only_tray_item_opens_its_menu_on_click", () => {
  assert.deepEqual(K.forClick(tile("tray", "__tray:x", { only_menu: true, has_menu: true })),
    { kind: "tray_menu", key: "__tray:x" })
})

test("middle_and_right_clicks_by_kind", () => {
  assert.deepEqual(K.forMiddleClick(tile("tray", "__tray:x")), { kind: "tray_secondary", key: "__tray:x" })
  assert.deepEqual(K.forMiddleClick(tile("app", "k", { exec: "kitty" })), { kind: "launch", command: "kitty", pulse: true })
  assert.equal(K.forMiddleClick(tile("app", "k")), null)
  for (const kind of ["launcher", "command", "workspace", "scratchpad"])
    assert.equal(K.forMiddleClick(tile(kind, "k", { exec: "x" })), null, kind)
  assert.equal(K.rightClickAction(tile("app", "k")), "window_menu")
  assert.equal(K.rightClickAction(tile("tray", "k", { has_menu: true })), "tray_menu")
  assert.equal(K.rightClickAction(tile("tray", "k")), null)
  for (const kind of ["workspace", "scratchpad", "separator"])
    assert.equal(K.rightClickAction(tile(kind, "k")), null, kind)
})

test("a_right_click_on_the_launcher_opens_its_menu", () => {
  assert.equal(K.rightClickAction(tile("launcher", "k")), "launcher_menu")
})

test("right_click_on_a_command_or_user_separator_opens_its_menu", () => {
  assert.equal(K.rightClickAction(tile("command", "cmd:x", { exec: "x" })), "window_menu")
  assert.equal(K.rightClickAction(tile("separator", "s", { pin_index: 2 })), "separator_menu")
  assert.equal(K.rightClickAction(tile("separator", "s", { pin_index: 0 })), "separator_menu")
  // an automatic divider has no menu
  assert.equal(K.rightClickAction(tile("separator", "s", { pin_index: null })), null)
})

// ── folders, Trash and drives (sub-project 3b) ───────────────────────────
test("stacks_and_drives_click_as_rust_does", () => {
  for (const kind of ["folder", "trash"]) {
    const t = tile(kind, "k1")
    assert.deepEqual(K.forClick(t), { kind: "stack_menu", key: "k1" })
    assert.equal(K.rightClickAction(t), "stack_menu")
    assert.equal(K.forMiddleClick(t), null)
  }
  const one = tile("drive", "__drive:d", { partitions: [{ id: "/dev/sdx1", name: "A", mounted: false }] })
  assert.deepEqual(K.forClick(one), { kind: "drive_open", id: "/dev/sdx1", pulse: true })
  const many = tile("drive", "__drive:d", { partitions: [
    { id: "/dev/sdx1", name: "A", mounted: false }, { id: "/dev/sdx2", name: "B", mounted: true }] })
  assert.deepEqual(K.forClick(many), { kind: "drive_menu", key: "__drive:d", eject: false })
  for (const d of [one, many]) {
    assert.equal(K.rightClickAction(d), "drive_menu_eject")
    assert.equal(K.forMiddleClick(d), null)
  }
})

test("a_stop_click_runs_the_stop_command", () => {
  const s = S.newState([])
  S.setRecording(s, true)
  const items = S.items(s, require("./harness").loadEngine("config.js").defaults())
  const stop = items.find(i => i.kind === "recording")
  assert.deepEqual(K.forClick(stop), { kind: "exec", command: "omarchy-capture-screenrecording --stop-recording" })
  assert.equal(K.rightClickAction(stop), null)
  assert.equal(K.forMiddleClick(stop), null)
})

test("clicking_a_pin_without_a_launcher_opens_its_menu_instead_of_launching", () => {
  assert.deepEqual(K.forClick({ kind: "app", key: "AionUi", exec: "", windows: [], active_window: null,
    window_meta: [], missing: true }), { kind: "window_menu" })
})

test("a_launcher_command_of_your_own_is_an_app", () => {
  assert.deepEqual(K.forClick(tile("launcher", "__launcher", { exec: "walker | tee" })),
    { kind: "launch_shell", command: "walker | tee" })
})

test("launches_pulse_and_direct_commands_do_not", () => {
  const app = { kind: "app" }, cmd = { kind: "command" }
  assert.equal(K.pulses({ kind: "launch", command: "x" }, app), true)
  assert.equal(K.pulses({ kind: "launch_shell", command: "x", pulse: true }, cmd), true)
  assert.equal(K.pulses({ kind: "launch_shell", command: "x" }, { kind: "launcher" }), false)
  assert.equal(K.pulses({ kind: "exec", command: "x" }, { kind: "recording" }), false)
  assert.equal(K.pulses({ kind: "focus", window: "1" }, app), false)
})
