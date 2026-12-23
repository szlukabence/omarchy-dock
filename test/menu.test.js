const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const M = loadEngine("menu.js")

const meta = (title, workspace, home) => ({ title, workspace, minimized: workspace === "special:minimized",
  home: home || null, recency: 0, group: [] })
function item(windows, metas, actions, extra) {
  return Object.assign({ kind: "app", key: "term", label: "Terminal", icon: "t", windows, window_meta: metas,
    actions: actions || [], exec: "term", pinned: false, active_window: null }, extra || {})
}
const kinds = rows => rows.map(r => r.kind)

test("a_running_app_lists_its_windows_actions_and_quit", () => {
  const rows = M.menuRows(item(["1", "2"], [meta("one", "3"), meta("", "5")],
    [{ id: "new-window", name: "New Window", exec: "term --new %U" }]))
  assert.deepEqual(kinds(rows), ["heading", "window", "window", "separator", "action", "separator", "pin", "quit"])
  assert.equal(rows[0].text, "Windows")
  assert.equal(rows[1].title, "one")
  assert.equal(rows[2].title, "Terminal", "an untitled window shows the app label")
  assert.equal(rows[4].label, "New Window")
  assert.deepEqual(rows[4].command, { kind: "launch", command: "term --new" })
  assert.equal(rows[7].label, "Quit All")
  assert.deepEqual(rows[7].commands, [{ kind: "close", window: "1" }, { kind: "close", window: "2" }])
})

test("one_window_says_window_and_quit", () => {
  const rows = M.menuRows(item(["1"], [meta("one", "3")]))
  assert.equal(rows[0].text, "Window")
  assert.deepEqual(kinds(rows), ["heading", "window", "separator", "pin", "quit"])
  assert.equal(rows[4].label, "Quit")
  assert.equal(rows[1].toggle.tip, "Minimize")
  assert.equal(rows[1].toggle.command.kind, "minimize")
  assert.equal(rows[1].can_move, true)
})

test("a_minimized_window_offers_restore_and_cannot_move", () => {
  const rows = M.menuRows(item(["1"], [meta("one", "special:minimized", "2")]))
  const w = rows[1]
  assert.equal(w.workspace, "minimized")
  assert.equal(w.raw_workspace, "special:minimized")
  assert.equal(w.toggle.tip, "Restore")
  assert.equal(w.toggle.command.kind, "restore")
  assert.equal(w.toggle.command.home, "2")
  assert.equal(w.can_move, false)
  assert.equal(w.open.kind, "restore")
})

test("actions_without_a_command_are_skipped", () => {
  const rows = M.menuRows(item([], [], [
    { id: "a", name: "Empty", exec: "%U" }, { id: "b", name: "Real", exec: "go" }]))
  assert.deepEqual(kinds(rows), ["action", "separator", "pin"])
  assert.equal(rows[0].label, "Real")
})

test("an_item_with_nothing_to_offer_has_no_menu", () => {
  // Only the tiles that cannot be pinned have nothing; an app always has its pin row.
  for (const kind of ["workspace", "scratchpad", "folder", "drive", "trash", "launcher", "recording"])
    assert.deepEqual(M.menuRows(item([], [], [], { kind })), [], kind)
  assert.deepEqual(M.menuRows(item([], [], [], { kind: "separator", pin_index: 2 })), [])
  assert.deepEqual(kinds(M.menuRows(item([], []))), ["pin"])
})

test("separators_never_lead_trail_or_double", () => {
  const sep = r => r.kind === "separator"
  for (const it of [
    item(["1"], [meta("a", "1")]),
    item([], [], [{ id: "a", name: "A", exec: "a" }]),
    item([], [], [{ id: "a", name: "A", exec: "a" }], { windows: [] }),
    item(["1"], [meta("a", "1")], [{ id: "a", name: "Empty", exec: "" }]),
  ]) {
    const rows = M.menuRows(it)
    assert.ok(rows.length > 0)
    assert.ok(!sep(rows[0]) && !sep(rows[rows.length - 1]))
    rows.forEach((r, i) => { if (i > 0) assert.ok(!(sep(r) && sep(rows[i - 1]))) })
  }
})

test("the_current_workspace_is_not_a_move_target", () => {
  const t = M.moveTargets(meta("a", "4"))
  assert.equal(t.workspaces.length, 9)
  assert.deepEqual(t.workspaces.filter(w => w.disabled).map(w => w.name), ["4"])
  assert.equal(t.scratchpad.disabled, false)
  assert.deepEqual(M.sendToWorkspaceCommand("1", "3"), { kind: "send_to_workspace", window: "1", workspace: "3" })
})

test("the_scratchpad_row_is_off_on_the_scratchpad", () => {
  const t = M.moveTargets(meta("a", "special:scratchpad"))
  assert.equal(t.scratchpad.disabled, true)
  assert.deepEqual(t.workspaces.filter(w => w.disabled), [])
})

test("menus_open_away_from_the_edge", () => {
  assert.equal(M.menuSide("bottom"), "up")
  assert.equal(M.menuSide("top"), "down")
  assert.equal(M.menuSide("left"), "right")
  assert.equal(M.menuSide("right"), "left")
})

function spot(over) {
  return Object.assign({ position: "bottom", side: "right", menuX: 100, menuY: 300, menuW: 240, menuH: 200,
    panelW: 300, panelH: 120, surfaceW: 1000, surfaceH: 500, gap: 8, rowY: 150 }, over || {})
}

test("the_move_panel_opens_beside_the_menu_on_the_side_with_room", () => {
  assert.deepEqual(M.movePanelSpot(spot()), { x: 248, y: 80 })
  // No room to the right: it flips left.
  const r = M.movePanelSpot(spot({ menuX: 700 }))
  assert.equal(r.x, -308)
})

test("the_move_panel_never_covers_the_dock", () => {
  // Bottom dock: the menu's bottom edge faces the dock.
  let r = M.movePanelSpot(spot({ menuX: 700, rowY: 190 }))
  assert.ok(r.y + 120 <= 200, "panel bottom within the menu's bottom")
  // Top dock: the menu's top edge faces the dock.
  r = M.movePanelSpot(spot({ position: "top", rowY: -40 }))
  assert.ok(r.y >= 0)
  // Left dock: the panel stays on the far side of the menu.
  r = M.movePanelSpot(spot({ position: "left", menuX: 700 }))
  assert.ok(r.x >= 0)
  assert.ok(700 + r.x + 300 <= 1000, "and on the surface")
  // Right dock: never to the right of the menu's right edge.
  r = M.movePanelSpot(spot({ position: "right", side: "left", menuX: 20 }))
  assert.ok(r.x + 300 <= 240)
  // Always on the surface.
  r = M.movePanelSpot(spot({ rowY: -900 }))
  assert.ok(300 + r.y >= 0)
})

test("the_menu_leads_with_now_playing", () => {
  const live = { title: "Song", artist: "Band", identity: "Demo", playing: true, can_next: true, can_previous: true, bus: "org.mpris.MediaPlayer2.demo" }
  const rows = M.menuRows(item(["1"], [meta("one", "3")]), live)
  assert.deepEqual(kinds(rows), ["now_playing", "media_controls", "separator", "heading", "window", "separator", "pin", "quit"])
  assert.equal(rows[0].text, "Song — Band")
  // Without a live player the menu is as before.
  assert.deepEqual(kinds(M.menuRows(item(["1"], [meta("one", "3")]))), ["heading", "window", "separator", "pin", "quit"])
})

test("now_playing_alone_leaves_no_trailing_separator", () => {
  const live = { title: "", artist: "", identity: "Demo", playing: false, can_next: false, can_previous: false, bus: "b" }
  assert.deepEqual(kinds(M.menuRows(item([], []), live)), ["now_playing", "media_controls", "separator", "pin"])
})

// ── pin rows, the separator menu and Remove Web App (sub-project 4b) ──────
test("pin_row_says_keep_or_remove", () => {
  const pin = rows => rows.find(r => r.kind === "pin")
  const pinned = pin(M.menuRows(item([], [], [], { pinned: true })))
  assert.equal(pinned.label, "Remove from Dock")
  assert.deepEqual(pinned.command, { kind: "set_pinned", key: "term", pinned: false })
  const running = pin(M.menuRows(item(["1"], [meta("a", "1")], [], { pinned: false })))
  assert.equal(running.label, "Keep in Dock")
  assert.deepEqual(running.command, { kind: "set_pinned", key: "term", pinned: true })
  const cmd = pin(M.menuRows(item([], [], [], { kind: "command", key: "cmd:x", pinned: true })))
  assert.equal(cmd.label, "Remove from Dock")
  assert.equal(cmd.key, "cmd:x")
  assert.equal(cmd.pinned, true)
})

test("no_pin_row_on_tiles_that_cannot_be_pinned", () => {
  for (const kind of ["workspace", "scratchpad", "folder", "drive", "trash", "launcher", "recording"])
    assert.ok(!M.menuRows(item(["1"], [meta("a", "1")], [], { kind })).some(r => r.kind === "pin"), kind)
})

test("webapp_row_follows_the_pin_row", () => {
  const rows = M.menuRows(item(["1"], [meta("a", "1")]), null, "Gmail")
  assert.deepEqual(kinds(rows), ["heading", "window", "separator", "pin", "webapp", "quit"])
  const w = rows[4]
  assert.equal(w.name, "Gmail")
  assert.equal(w.label, "Remove Web App…")
  assert.equal(w.armed_label, "Click again to remove Terminal")
  assert.deepEqual(w.commands, [{ kind: "exec", command: "omarchy-webapp-remove 'Gmail'" }])
  // a pinned web app is unpinned first
  const pinnedRows = M.menuRows(item([], [], [], { pinned: true }), null, "Gmail")
  assert.deepEqual(pinnedRows.find(r => r.kind === "webapp").commands, [
    { kind: "set_pinned", key: "term", pinned: false },
    { kind: "exec", command: "omarchy-webapp-remove 'Gmail'" }])
  assert.ok(!kinds(M.menuRows(item(["1"], [meta("a", "1")]), null, null)).includes("webapp"))
})

test("separator_menu_has_one_row", () => {
  const rows = M.separatorRows({ kind: "separator", pin_index: 3 })
  assert.deepEqual(rows.map(r => r.kind), ["heading", "remove_pin"])
  assert.equal(rows[0].text, "Separator")
  assert.equal(rows[1].label, "Remove separator")
  assert.equal(rows[1].index, 3)
  assert.deepEqual(rows[1].command, { kind: "remove_pin", index: 3, key: "---" })
})

test("the_launcher_menu_has_the_rust_rows_in_order", () => {
  const label = r => r.kind === "heading" ? r.text : r.kind === "separator" ? "---" : r.label
  const rows = M.launcherRows(false)
  assert.deepEqual(rows.map(label), ["Omarchy", "Omarchy menu", "Apps…", "Themes…", "Backgrounds…",
    "Clipboard…", "Emojis…", "Do Not Disturb", "---", "Dock", "Settings...", "Add separator",
    "Edit config file..."])
  assert.deepEqual(kinds(rows), ["heading", "action", "action", "action", "action", "action", "action", "state",
    "separator", "heading", "action", "action", "action"])
  const dnd = rows.find(r => r.kind === "state")
  assert.equal(dnd.value, "Off")
  assert.equal(dnd.checked, false)
  assert.deepEqual(dnd.command, { kind: "run", argv: ["omarchy-shell", "-q", "notifications", "toggleDnd"] })
  const on = M.launcherRows(true).find(r => r.kind === "state")
  assert.equal(on.value, "On")
  assert.equal(on.checked, true)
  assert.equal(rows[1].command.kind, "run")
  assert.equal(rows[1].command.argv[4], "omarchy.menu")
  assert.deepEqual(rows[2].command, { kind: "open_apps" })
  assert.deepEqual(rows[10].command, { kind: "open_settings" })
  assert.deepEqual(rows[11].command, { kind: "add_separator" })
  assert.deepEqual(rows[12].command, { kind: "open_config" })
  // the shell not answering: no DND row
  const none = M.launcherRows(null)
  assert.ok(!kinds(none).includes("state"))
  assert.equal(none.map(label).includes("Do Not Disturb"), false)
  assert.equal(none.length, rows.length - 1)
})

test("a_pin_without_a_launcher_says_so_above_remove_from_dock", () => {
  const rows = M.menuRows(item([], [], [], { key: "AionUi", label: "AionUi", exec: "", pinned: true, missing: true }))
  assert.deepEqual(kinds(rows), ["heading", "pin"])
  assert.equal(rows[0].text, "No launcher found")
  assert.equal(rows[1].label, "Remove from Dock")
  assert.deepEqual(rows[1].command, { kind: "set_pinned", key: "AionUi", pinned: false })
})
