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
  assert.deepEqual(kinds(rows), ["heading", "window", "window", "separator", "action", "separator", "quit"])
  assert.equal(rows[0].text, "Windows")
  assert.equal(rows[1].title, "one")
  assert.equal(rows[2].title, "Terminal", "an untitled window shows the app label")
  assert.equal(rows[4].label, "New Window")
  assert.deepEqual(rows[4].command, { kind: "exec", command: "term --new" })
  assert.equal(rows[6].label, "Quit All")
  assert.deepEqual(rows[6].commands, [{ kind: "close", window: "1" }, { kind: "close", window: "2" }])
})

test("one_window_says_window_and_quit", () => {
  const rows = M.menuRows(item(["1"], [meta("one", "3")]))
  assert.equal(rows[0].text, "Window")
  assert.deepEqual(kinds(rows), ["heading", "window", "separator", "quit"])
  assert.equal(rows[3].label, "Quit")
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
  assert.deepEqual(kinds(rows), ["action"])
  assert.equal(rows[0].label, "Real")
})

test("an_item_with_nothing_to_offer_has_no_menu", () => {
  assert.deepEqual(M.menuRows(item([], [])), [])
  assert.deepEqual(M.menuRows(item([], [], [{ id: "a", name: "Empty", exec: "" }])), [])
  assert.deepEqual(M.menuRows(item([], [], [], { kind: "separator", pin_index: 2 })), [])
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
  assert.deepEqual(kinds(rows), ["now_playing", "media_controls", "separator", "heading", "window", "separator", "quit"])
  assert.equal(rows[0].text, "Song — Band")
  // Without a live player the menu is as before.
  assert.deepEqual(kinds(M.menuRows(item(["1"], [meta("one", "3")]))), ["heading", "window", "separator", "quit"])
})

test("now_playing_alone_leaves_no_trailing_separator", () => {
  const live = { title: "", artist: "", identity: "Demo", playing: false, can_next: false, can_previous: false, bus: "b" }
  assert.deepEqual(kinds(M.menuRows(item([], []), live)), ["now_playing", "media_controls"])
})
