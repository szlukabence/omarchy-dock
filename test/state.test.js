const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const S = loadEngine("state.js")
const C = loadEngine("config.js")
const SEP = "---"

const addr = S.parseAddress

// ── item fixtures (src/state/mod.rs `tests`) ─────────────────────────────
function item(windows, active) {
  return {
    kind: "app", key: "k", label: "k", icon: "k",
    windows: windows.map(addr), pinned: true, active: active !== null,
    urgent: false, scratchpad: false, active_window: active === null ? null : addr(active),
    exec: "", actions: [], path: null, pin_index: null, glyph: null,
    window_meta: [], open_with: null, unread: 0, downloading: 0,
  }
}
function meta(minimized, recency) {
  return { title: "", workspace: minimized ? "special:minimized" : "1", minimized, home: null, recency, group: [] }
}
function app(windows, active) {
  const i = item(windows.map(w => w[0]), active)
  i.window_meta = windows.map(w => meta(w[1], w[2]))
  return i
}

test("clicking_the_focused_app_minimizes_its_focused_window", () => {
  const i = app([["a", false, 1], ["b", false, 0]], "b")
  assert.deepEqual(S.click(i), { kind: "minimize", address: addr("b") })
})

test("clicking_from_elsewhere_focuses_the_first_window_on_screen", () => {
  const i = app([["a", true, 0], ["b", false, 1]], null)
  assert.deepEqual(S.click(i), { kind: "focus", address: addr("b") })
})

test("an_app_with_every_window_minimized_restores_the_last_one_minimized", () => {
  const i = app([["a", true, 5], ["b", true, 2]], null)
  assert.deepEqual(S.click(i), { kind: "restore", address: addr("b") })
  assert.ok(S.allMinimized(i))
})

test("a_focused_window_that_is_minimized_is_not_minimized_again", () => {
  let i = app([["a", true, 0], ["b", false, 1]], "a")
  assert.deepEqual(S.click(i), { kind: "focus", address: addr("b") })
  i = app([["a", true, 0]], "a")
  assert.deepEqual(S.click(i), { kind: "restore", address: addr("a") })
})

test("a_stale_focus_does_not_minimize_anything", () => {
  const i = app([["a", false, 0]], "zz")
  assert.deepEqual(S.click(i), { kind: "focus", address: addr("a") })
})

test("nothing_running_launches", () => {
  assert.deepEqual(S.click(item([], null)), { kind: "launch" })
  assert.ok(!S.allMinimized(item([], null)))
})

// ── clients (src/state/mod.rs `focus_tests`, `layout_tests`) ─────────────
function client(a, cls) {
  return {
    address: addr(a), class: cls || "x", title: cls || "x", initial_class: cls || "x",
    workspace: { id: 1, name: "1" }, monitor: 0, pid: 1, floating: false, hidden: false, mapped: true,
    fullscreen: 0, at: [0, 0], size: [100, 100], focus_history_id: cls ? 1 : 0, tags: [], grouped: [],
  }
}

test("an_empty_workspace_really_clears_focus", () => {
  const s = S.newState([])
  S.setClients(s, [client("a")])
  S.setFocused(s, addr("a"))
  assert.ok(S.focusedClient(s) !== null)
  S.setClients(s, [client("a")])
  S.setFocused(s, null)
  assert.equal(S.focusedClient(s), null)
})

function cfg(pinned) {
  const c = C.defaults()
  c.items.pinned = pinned.slice()
  c.items.show_trash = false
  c.launcher.enabled = false
  return c
}
function lclient(cls) { return client(cls, cls) }
const kinds = items => items.map(i => i.kind)

test("an_app_with_only_minimized_windows_stays_in_the_dock", () => {
  const c = lclient("stranger")
  c.workspace = { id: -98, name: "special:minimized" }
  c.tags = ["omarchy-dock-home:4"]
  const s = S.newState([])
  S.setClients(s, [c])
  const items = S.items(s, cfg([]))
  assert.equal(items.length, 1, "an unpinned minimized app must not vanish")
  assert.ok(S.allMinimized(items[0]))
  assert.ok(!items[0].scratchpad, "minimized is not stashed in the scratchpad")
  assert.equal(items[0].window_meta[0].home, "4")
})

test("a_minimized_app_keeps_its_icon_when_running_apps_are_hidden", () => {
  const parked = lclient("parked")
  parked.workspace = { id: -98, name: "special:minimized" }
  const s = S.newState([])
  S.setClients(s, [parked, lclient("shown")])
  const c = cfg([])
  c.items.show_running = false
  assert.deepEqual(S.items(s, c).map(i => i.key), ["parked"], "the minimized app only, not every running one")
})

test("running_apps_are_fenced_off_from_pinned_ones", () => {
  const s = S.newState([])
  S.setClients(s, [lclient("stranger")])
  assert.deepEqual(kinds(S.items(s, cfg(["pinned-app"]))), ["app", "separator", "app"])
})

test("no_divider_when_there_is_nothing_to_divide", () => {
  const s = S.newState([])
  assert.deepEqual(kinds(S.items(s, cfg(["a", "b"]))), ["app", "app"])
  const s2 = S.newState([])
  S.setClients(s2, [lclient("x")])
  assert.deepEqual(kinds(S.items(s2, cfg([]))), ["app"])
})

test("user_separators_are_placed_but_never_left_dangling", () => {
  const s = S.newState([])
  assert.deepEqual(kinds(S.items(s, cfg(["a", SEP, "b"]))), ["app", "separator", "app"])
  assert.deepEqual(kinds(S.items(s, cfg([SEP, "a", SEP]))), ["app"])
})

test("adjacent_dividers_collapse_into_one", () => {
  const s = S.newState([])
  S.setClients(s, [lclient("stranger")])
  assert.deepEqual(kinds(S.items(s, cfg(["a", SEP]))), ["app", "separator", "app"], "expected one divider, not two")
})

test("a_dock_of_only_separators_collapses_rather_than_looping", () => {
  const s = S.newState([])
  assert.ok(S.items(s, cfg([SEP, SEP])).length <= 1)
})

// ── workspace_tests ──────────────────────────────────────────────────────
function ws(id, name) { return { id, name, monitor: "eDP-1", monitor_id: 0, windows: 0 } }
function wclient(a, wsId, wsName) {
  const c = client(a, "app")
  c.workspace = { id: wsId, name: wsName }
  return c
}
function monitor(active) {
  return { id: 0, name: "eDP-1", width: 1920, height: 1080, x: 0, y: 0, scale: 1, focused: true,
    active_workspace: { id: active, name: String(active) }, special_workspace: null }
}
function state(clients, workspaces, active) {
  const s = S.newState([])
  S.setClients(s, clients)
  S.setWorkspaces(s, workspaces)
  S.setMonitors(s, [monitor(active)])
  return s
}

test("fullscreen_counts_only_on_a_visible_workspace", () => {
  const full = wclient("0x1", 2, "2")
  full.fullscreen = 2
  assert.ok(!S.hasFullscreen(state([full], [ws(1, "1"), ws(2, "2")], 1)))
  assert.ok(S.hasFullscreen(state([full], [ws(1, "1"), ws(2, "2")], 2)))
})

test("the_screensaver_is_recognised_by_its_class", () => {
  assert.ok(!S.screensaverShowing(state([wclient("0x1", 1, "1")], [ws(1, "1")], 1)))
  const saver = wclient("0x2", 1, "1")
  saver.class = "org.omarchy.screensaver"
  assert.ok(S.screensaverShowing(state([wclient("0x1", 1, "1"), saver], [ws(1, "1")], 1)))
})

// ── separator_key_tests ──────────────────────────────────────────────────
test("a_dropped_app_is_pinned_where_it_lands", () => {
  let v = ["a", "b"]; S.pinAt(v, "x", 0); assert.deepEqual(v, ["x", "a", "b"])
  v = ["a", "b"]; S.pinAt(v, "x", 1); assert.deepEqual(v, ["a", "x", "b"])
  v = ["a", "b"]; S.pinAt(v, "x", 2); assert.deepEqual(v, ["a", "b", "x"])
  v = ["a"]; S.pinAt(v, "x", 9); assert.deepEqual(v, ["a", "x"])
})

test("pinning_an_app_that_is_already_pinned_moves_it_instead_of_doubling_it", () => {
  let v = ["x", "a", "b"]; S.pinAt(v, "x", 3); assert.deepEqual(v, ["a", "b", "x"])
  v = ["a", "b", "x"]; S.pinAt(v, "x", 0); assert.deepEqual(v, ["x", "a", "b"])
})

test("reordering_inserts_rather_than_swapping", () => {
  let v = ["a", "b", "c", "d"]; assert.ok(S.reorderInList(v, 0, 3)); assert.deepEqual(v, ["b", "c", "a", "d"])
  v = ["a", "b", "c", "d"]; assert.ok(S.reorderInList(v, 3, 0)); assert.deepEqual(v, ["d", "a", "b", "c"])
  v = ["a", "b"]; assert.ok(!S.reorderInList(v, 1, 1)); assert.deepEqual(v, ["a", "b"])
  v = ["a", "b"]; assert.ok(S.reorderInList(v, 0, 2)); assert.deepEqual(v, ["b", "a"])
})

test("moving_clamps_at_the_ends_instead_of_wrapping", () => {
  let v = ["a", "b", "c"]; assert.ok(S.moveInList(v, 0, 1)); assert.deepEqual(v, ["b", "a", "c"])
  v = ["a", "b", "c"]; assert.ok(!S.moveInList(v, 0, -1)); assert.deepEqual(v, ["a", "b", "c"])
  v = ["a", "b", "c"]; assert.ok(!S.moveInList(v, 2, 1)); assert.deepEqual(v, ["a", "b", "c"])
  v = ["a"]; assert.ok(!S.moveInList(v, 9, 1))
})

test("only_user_placed_separators_carry_an_editable_index", () => {
  assert.equal(S.separatorPinIndex("---:3"), 3)
  assert.equal(S.separatorPinIndex("---:0"), 0)
  assert.equal(S.separatorPinIndex("---"), null)
  assert.equal(S.separatorPinIndex("chromium"), null)
})

function papp(key, pin) {
  const i = item([], null)
  i.key = key; i.label = key; i.icon = key; i.pin_index = pin
  return i
}

test("a_moved_separator_is_still_matched_to_its_own_widget", () => {
  const old = [papp("a", 0), S.userSeparator(1), papp("b", 2)]
  const neu = [S.userSeparator(0), papp("a", 1), papp("b", 2)]
  assert.deepEqual(S.matchPermutation(old, neu), [1, 0, 2])
})

test("each_separator_claims_a_distinct_slot", () => {
  const old = [papp("a", 0), S.userSeparator(1), S.userSeparator(2), S.separator(), papp("b", 3)]
  const neu = [S.userSeparator(0), papp("a", 1), S.userSeparator(2), S.separator(), papp("b", 3)]
  const from = S.matchPermutation(old, neu)
  assert.ok(from !== null, "still a permutation")
  assert.deepEqual(from, [1, 0, 2, 3, 4])
  assert.equal(new Set(from).size, from.length, "no old slot may be claimed twice")
})

test("a_user_separator_never_matches_an_automatic_divider", () => {
  assert.equal(S.matchPermutation([papp("a", 0), S.userSeparator(1)], [papp("a", 0), S.separator()]), null)
})

test("a_changed_item_set_falls_back_to_a_rebuild", () => {
  const old = [papp("a", 0), papp("b", 1)]
  assert.equal(S.matchPermutation(old, [papp("a", 0), papp("c", 1)]), null)
  assert.equal(S.matchPermutation(old, [papp("a", 0)]), null)
})

test("the_permutation_maps_new_positions_back_to_old_ones", () => {
  const old = [papp("a", 0), papp("b", 1), papp("c", 2)]
  const neu = [papp("c", 0), papp("a", 1), papp("b", 2)]
  const from = S.matchPermutation(old, neu)
  assert.deepEqual(from, [2, 0, 1])
  assert.deepEqual(from.map(i => old[i].key), neu.map(i => i.key))
})

// ── new ──────────────────────────────────────────────────────────────────
test("a_window_with_no_entry_still_shows_by_its_class", () => {
  const s = S.newState([])
  S.setClients(s, [lclient("demo-logo")])
  const items = S.items(s, cfg([]))
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, "app")
  assert.equal(items[0].label, "demo-logo")
  assert.equal(items[0].icon, "demo-logo")
  assert.equal(S.click(items[0]).kind, "focus")
})

test("a_webapp_pin_without_an_entry_keeps_its_url_and_browser_icon", () => {
  const s = S.newState([])
  const [pin] = S.items(s, cfg(["chrome-mail.google.com__mail-Default"]))
  assert.equal(pin.label, "mail.google.com")
  assert.equal(pin.icon, "web-browser")
  assert.equal(pin.exec, "omarchy launch or focus webapp 'chrome-mail.google.com__mail-Default' 'https://mail.google.com/mail'")
  assert.equal(pin.pin_index, 0)
})

test("a_pinned_app_claims_its_windows_and_counts_them", () => {
  const entry = { id: "kitty", name: "Kitty", icon: "kitty", exec: "kitty", wm_class: null, no_display: false,
    terminal: false, actions: [], path: "" }
  const s = S.newState([entry])
  S.setClients(s, [lclient("kitty"), Object.assign(lclient("kitty"), { address: addr("k2") })])
  S.setFocused(s, addr("k2"))
  const [pin] = S.items(s, cfg(["kitty"]))
  assert.equal(pin.label, "Kitty")
  assert.deepEqual(pin.windows, [addr("kitty"), addr("k2")])
  assert.ok(pin.active)
  assert.equal(S.badge(pin), 2)
  assert.ok(S.showsIndicator(pin))
  assert.equal(S.matchKey(pin), "kitty")
})

test("a_grouped_window_knows_its_tab_mates_but_not_itself", () => {
  const c = client("1")
  c.workspace = { id: 3, name: "3" }
  c.grouped = ["0x1", "0x2"]
  assert.deepEqual(S.tabMates(c), ["2"])
})

// ── urgency, outside recall, minimized lists (focus_tests) ───────────────
function parked(a) {
  const c = client(a)
  c.workspace = { id: -98, name: "special:minimized" }
  c.tags = ["omarchy-dock-home:1"]
  return c
}
function restoredAddr(r) { return r && r.kind === "restore" ? r.client.address : null }
// One focus event, settled straight away.
function focus(s, a) {
  S.focusEvent(s, a)
  return S.settleFocus(s)
}

test("urgency_from_the_focused_window_is_refused_and_repeats_are_accepted", () => {
  const s = S.newState([])
  S.setClients(s, [client("a"), client("b")])
  S.setFocused(s, addr("a"))
  assert.equal(S.setUrgent(s, addr("a")), false)
  assert.equal(S.setUrgent(s, addr("b")), true)
  assert.equal(S.setUrgent(s, addr("b")), true)
})

test("a_window_asking_for_attention_as_it_opens_does_not_count", () => {
  const s = S.newState([])
  S.setClients(s, [client("a")])
  S.setFocused(s, addr("a"))
  assert.equal(S.setUrgent(s, addr("new")), false, "unknown yet: it waits")
  S.setClients(s, [client("a"), client("new")])
  S.setFocused(s, addr("new"))
  assert.deepEqual(S.settleUrgent(s), [])
  assert.deepEqual(s.urgent, [])
})

test("a_window_that_opens_behind_and_asks_for_attention_counts_once_seen", () => {
  const s = S.newState([])
  S.setClients(s, [client("a")])
  S.setFocused(s, addr("a"))
  assert.equal(S.setUrgent(s, addr("bg")), false)
  S.setClients(s, [client("a"), client("bg")])
  assert.deepEqual(S.settleUrgent(s), [addr("bg")])
  assert.deepEqual(s.urgent, [addr("bg")])
  assert.deepEqual(S.settleUrgent(s), [], "counted once")

  assert.equal(S.setUrgent(s, addr("ghost")), false)
  assert.deepEqual(S.settleUrgent(s), [])
  S.setClients(s, [client("a"), client("ghost")])
  assert.deepEqual(S.settleUrgent(s), [addr("ghost")])
  assert.equal(S.setUrgent(s, addr("gone")), false)
  S.settleUrgent(s)
  S.settleUrgent(s)
  S.setClients(s, [client("a"), client("gone")])
  assert.deepEqual(S.settleUrgent(s), [])
})

test("a_minimized_window_focused_from_outside_is_recalled_once", () => {
  const s = S.newState([])
  S.setClients(s, [client("b"), parked("a")])
  S.setFocused(s, addr("b"))
  assert.equal(restoredAddr(focus(s, addr("a"))), addr("a"))
  assert.equal(focus(s, addr("a")), null)
})

test("a_window_that_went_home_can_be_recalled_on_its_next_trip", () => {
  const s = S.newState([])
  S.setClients(s, [client("b"), parked("a")])
  S.setFocused(s, addr("b"))
  assert.ok(restoredAddr(focus(s, addr("a"))))
  S.setClients(s, [client("b"), client("a")])
  S.setClients(s, [client("b"), parked("a")])
  assert.equal(focus(s, addr("b")), null)
  assert.ok(restoredAddr(focus(s, addr("a"))))
})

test("focus_handed_back_to_a_window_that_never_lost_it_leaves_it_minimized", () => {
  const s = S.newState([])
  S.setClients(s, [client("a")])
  assert.equal(focus(s, addr("a")), null)
  S.setClients(s, [parked("a")])
  S.setFocused(s, addr("a"))
  assert.deepEqual(focus(s, addr("a")), { kind: "hand_back" })
  S.setClients(s, [client("b"), parked("a")])
  assert.equal(focus(s, addr("b")), null)
  assert.equal(restoredAddr(focus(s, addr("a"))), addr("a"))
})

test("only_where_focus_lands_is_recalled_not_where_it_passed", () => {
  const s = S.newState([])
  S.setClients(s, [client("c"), parked("a"), parked("b")])
  S.setFocused(s, addr("c"))
  S.focusEvent(s, addr("b"))
  S.focusEvent(s, addr("a"))
  assert.equal(restoredAddr(S.settleFocus(s)), addr("a"))
  assert.equal(S.settleFocus(s), null)
})

test("a_focused_window_on_screen_is_not_recalled", () => {
  const s = S.newState([])
  S.setClients(s, [client("a")])
  assert.equal(focus(s, addr("a")), null)
})

test("every_minimized_window_is_listed_once_per_tab_group", () => {
  const grouped = a => { const c = parked(a); c.grouped = ["a", "b"]; return c }
  const s = S.newState([])
  S.setClients(s, [grouped("a"), grouped("b"), client("c"), parked("d")])
  assert.deepEqual(S.minimizedClients(s).map(c => c.address), [addr("a"), addr("d")])
})

test("minimized_clients_are_listed_oldest_last", () => {
  // By recency, as lastMinimizedClient picks: the one minimized last (the
  // lowest focus-history id) first, so restoreAll brings it back first.
  const p = (a, h) => { const c = parked(a); c.focus_history_id = h; return c }
  const s = S.newState([])
  const shown = client("c")
  shown.focus_history_id = 0
  S.setClients(s, [p("a", 3), shown, p("b", 1), p("d", 5), p("e", 2)])
  assert.deepEqual(S.minimizedClients(s).map(c => c.address), [addr("b"), addr("e"), addr("a"), addr("d")])
  assert.equal(S.minimizedClients(s)[0].address, S.lastMinimizedClient(s).address)
})

test("the_window_minimized_last_is_the_most_recently_focused_one", () => {
  const p = (a, h) => { const c = client(a); c.workspace = { id: -98, name: "special:minimized" }; c.focus_history_id = h; return c }
  const s = S.newState([])
  const shown = client("c")
  shown.focus_history_id = 0
  S.setClients(s, [p("a", 3), p("b", 1), shown])
  assert.equal(S.lastMinimizedClient(s).address, addr("b"))
})

// ── middle-click ─────────────────────────────────────────────────────────
function mitem(key, exec, actions) {
  const i = item([], null)
  i.key = key
  i.exec = exec
  i.actions = actions || []
  return i
}
const act = (id, exec) => ({ id, name: id, exec })

test("middle_click_prefers_the_entrys_new_window_action", () => {
  const chromium = mitem("chromium", "/usr/bin/chromium", [
    act("new-private-window", "/usr/bin/chromium --incognito"),
    act("new-window", "/usr/bin/chromium --new-window %U"),
  ])
  assert.equal(S.newWindowCommand(chromium), "/usr/bin/chromium --new-window")
  const code = mitem("code", "code", [act("new-empty-window", "code --new-window %F")])
  assert.equal(S.newWindowCommand(code), "code --new-window")
})

test("middle_click_otherwise_launches_again", () => {
  const gmail = mitem("Gmail", 'omarchy-launch-webapp "https://gmail.com"')
  assert.equal(S.newWindowCommand(gmail), gmail.exec)
  const pinned = mitem("chrome-mail.google.com__-Default",
    "omarchy launch or focus webapp 'chrome-mail.google.com__-Default' 'https://mail.google.com'")
  assert.equal(S.newWindowCommand(pinned), "omarchy-launch-webapp 'https://mail.google.com'")
  assert.equal(S.newWindowCommand(mitem("x", "")), null)
})

test("middle_click_means_nothing_on_furniture", () => {
  const trash = mitem("__trash", "")
  trash.kind = "trash"
  assert.equal(S.newWindowCommand(trash), null)
  const withExec = mitem("__trash", "x")
  withExec.kind = "trash"
  assert.equal(S.newWindowCommand(withExec), null)
})

// ── scratchpad counting rule ─────────────────────────────────────────────
function onWs(a, id, name) { const c = client(a); c.workspace = { id, name }; return c }

test("the_scratchpad_tile_counts_what_is_stashed_in_it", () => {
  const s = S.newState([])
  S.setClients(s, [onWs("1", 1, "1"), onWs("2", -99, "special:scratchpad")])
  assert.deepEqual(S.scratchpadWindows(s), [addr("2")])
})

test("the_scratchpad_tile_does_not_count_minimized_windows", () => {
  const s = S.newState([])
  S.setClients(s, [onWs("2", -99, "special:scratchpad"), onWs("3", -98, "special:minimized")])
  assert.deepEqual(S.scratchpadWindows(s), [addr("2")])
})

// ── launcher, command tiles, glyphs (sub-project 3a) ─────────────────────
function cmdCfg(pinned, commands) {
  const c = cfg(pinned)
  c.items.commands = commands
  return c
}

test("a_command_pin_becomes_its_tile", () => {
  const s = S.newState([])
  S.setClients(s, [client("1", "themes")])
  const c = cmdCfg(["cmd:themes"], [{ id: "themes", label: "Themes", glyph: "x", command: "omarchy-menu theme" }])
  const items = S.items(s, c)
  const tile = items[0]
  assert.equal(tile.kind, "command")
  assert.equal(tile.key, "cmd:themes")
  assert.equal(tile.label, "Themes")
  assert.equal(tile.exec, "omarchy-menu theme")
  assert.equal(tile.glyph, "x")
  assert.equal(tile.pin_index, 0)
  assert.equal(tile.pinned, true)
  assert.deepEqual(tile.windows, [])
  assert.ok(items.slice(1).some(i => i.kind === "app" && i.windows.length === 1), "the client runs as an app")
})

test("a_command_without_a_glyph_gets_the_generic_one", () => {
  const c = cmdCfg(["cmd:t"], [{ id: "t", label: "T", glyph: "", command: "true" }])
  assert.equal(S.items(S.newState([]), c)[0].glyph, "")
})

test("an_unknown_command_pin_is_skipped_without_moving_the_others", () => {
  const c = cmdCfg(["a", " cmd:nope ", "b"], [])
  const items = S.items(S.newState([]), c)
  assert.deepEqual(items.map(i => [i.key, i.pin_index]), [["a", 0], ["b", 2]])
  assert.ok(items.every(i => i.kind !== "command"))
})

test("glyphs_follow_glyph_ui", () => {
  const launcher = S.launcherItem(C.defaults())
  assert.equal(S.showsGlyph(launcher, true), true)
  assert.equal(S.showsGlyph(launcher, false), false)
  for (const kind of ["command", "scratchpad"]) {
    const i = S.blankItem(kind, "k")
    i.glyph = "g"
    assert.equal(S.showsGlyph(i, true), true, kind)
    assert.equal(S.showsGlyph(i, false), true, kind)
  }
  const a = S.blankItem("app", "k")
  assert.equal(a.glyph, null)
  assert.equal(S.showsGlyph(a, true), false)
  assert.equal(S.showsGlyph(a, false), false)
})

test("app_numbering_skips_the_docks_furniture", () => {
  const mk = (kind, key) => S.blankItem(kind, key)
  const items = [mk("launcher", "__launcher"), mk("separator", "---"), mk("app", "a"), mk("separator", "---"),
    mk("app", "b"), mk("command", "cmd:themes"), mk("trash", "__trash")]
  const key = n => { const i = S.nthApp(items, n); return i ? i.key : null }
  assert.equal(key(0), "a")
  assert.equal(key(1), "b")
  assert.equal(key(2), "cmd:themes")
  assert.equal(key(3), null)
})

test("the_launcher_item_carries_its_command_and_glyph", () => {
  const c = C.defaults()
  const l = S.launcherItem(c)
  assert.deepEqual([l.kind, l.key, l.label, l.icon, l.pinned, l.exec, l.glyph, l.pin_index],
    ["launcher", "__launcher", "Omarchy", "omarchy", true, "omarchy-menu toggle", "", null])
})

// ── workspace strip (src/state/mod.rs `workspace_tests`) ─────────────────
function wcfg(enabled, showEmpty) {
  const c = cfg([])
  c.workspaces.enabled = enabled
  c.workspaces.show_empty = showEmpty
  // Only what Hyprland reports; the fixed row has tests of its own.
  c.workspaces.persistent = 0
  return c
}
const labels = items => items.map(i => i.label)

test("the_first_five_always_have_a_tile_like_the_bar", () => {
  const s = state([wclient("0x1", 3, "3")], [ws(3, "3")], 3)
  const c = wcfg(true, true)
  c.workspaces.persistent = 5
  const items = S.workspaceItems(s, c)
  assert.deepEqual(labels(items), ["1", "2", "3", "4", "5"])
  assert.equal(S.workspaceOf(items[0].key), "1")
  assert.equal(items[0].windows.length, 0)
  assert.equal(items[2].windows.length, 1)
  assert.ok(items[2].active)
})

test("workspaces_past_the_fixed_row_join_it_in_order", () => {
  const s = state([wclient("0x1", 7, "7")], [ws(7, "7"), ws(2, "2")], 2)
  const c = wcfg(true, true)
  c.workspaces.persistent = 5
  assert.deepEqual(labels(S.workspaceItems(s, c)), ["1", "2", "3", "4", "5", "7"])
})

test("workspace_ten_is_labelled_zero_like_its_key", () => {
  const s = state([wclient("0x1", 10, "10")], [ws(10, "10")], 10)
  const items = S.workspaceItems(s, wcfg(true, true))
  assert.deepEqual(labels(items), ["0"])
  assert.equal(S.workspaceOf(items[0].key), "10")
})

test("hiding_empty_workspaces_hides_the_fixed_row_too", () => {
  const s = state([wclient("0x1", 3, "3")], [ws(3, "3")], 3)
  const c = wcfg(true, false)
  c.workspaces.persistent = 5
  assert.deepEqual(labels(S.workspaceItems(s, c)), ["3"])
})

test("workspace_tiles_carry_the_windows_on_them", () => {
  const s = state([wclient("0x1", 1, "1"), wclient("0x2", 2, "2"), wclient("0x3", 2, "2")],
    [ws(1, "1"), ws(2, "2")], 1)
  const items = S.workspaceItems(s, wcfg(true, true))
  assert.equal(items.length, 2)
  assert.equal(items[0].windows.length, 1)
  assert.equal(items[1].windows.length, 2)
  assert.ok(items[0].active)
  assert.ok(!items[1].active)
})

test("tiles_are_ordered_by_id_not_by_creation", () => {
  const s = state([], [ws(3, "3"), ws(1, "1"), ws(2, "2")], 1)
  assert.deepEqual(labels(S.workspaceItems(s, wcfg(true, true))), ["1", "2", "3"])
})

test("empty_workspaces_can_be_hidden_but_the_current_one_never_is", () => {
  const s = state([wclient("0x1", 2, "2")], [ws(1, "1"), ws(2, "2"), ws(3, "3")], 1)
  assert.deepEqual(labels(S.workspaceItems(s, wcfg(true, false))), ["1", "2"])
})

test("special_workspaces_never_get_a_tile_of_their_own", () => {
  const s = state([], [ws(1, "1"), ws(-99, "special:scratchpad")], 1)
  const items = S.workspaceItems(s, wcfg(true, true))
  assert.equal(items.length, 1)
  assert.equal(items[0].label, "1")
})

test("a_workspace_tile_has_no_running_dot", () => {
  const s = state([wclient("0x1", 1, "1")], [ws(1, "1")], 1)
  const items = S.workspaceItems(s, wcfg(true, true))
  assert.ok(S.running(items[0]))
  assert.ok(!S.showsIndicator(items[0]))
})

test("a_tile_key_round_trips_to_its_workspace_name", () => {
  const s = state([], [ws(1, "1"), ws(9, "code")], 1)
  const items = S.workspaceItems(s, wcfg(true, true))
  assert.equal(S.workspaceOf(items[0].key), "1")
  assert.equal(S.workspaceOf(items[1].key), "code")
  assert.equal(S.workspaceOf("chromium"), null)
})

test("the_scratchpad_tile_follows_the_strip_with_what_is_stashed", () => {
  const c = wcfg(false, true)
  c.workspaces.scratchpad = true
  const s = state([wclient("0x1", 1, "1"), wclient("0x2", -99, "special:scratchpad")], [ws(1, "1")], 1)
  let items = S.workspaceItems(s, c)
  assert.equal(items.length, 1)
  const t = items[0]
  assert.deepEqual([t.kind, t.key, t.label, t.glyph, t.scratchpad, t.active], ["scratchpad", "__scratchpad", "Scratchpad", "", true, false])
  assert.deepEqual(t.windows, [addr("2")])
  const m = monitor(1)
  m.special_workspace = { id: -99, name: "special:scratchpad" }
  S.setMonitors(s, [m])
  assert.ok(S.specialIsOpen(s))
  assert.ok(S.workspaceItems(s, c)[0].active)
  assert.equal(S.activeWorkspaceId(s), 1)
  assert.equal(S.activeWorkspaceId(S.newState([])), null)
})

// ── tray (src/tray.rs tests, as trayItem) ────────────────────────────────
function rec(id, status, o) {
  return Object.assign({ id, title: "", status: status || "active", icon: "", has_menu: false, only_menu: false }, o || {})
}
function tcfg(enabled, showPassive) {
  const c = cfg([])
  c.tray.enabled = enabled
  c.tray.show_passive = showPassive
  return c
}

test("the_label_prefers_the_title_but_falls_back_to_the_id", () => {
  const r = rec("ChatGPT")
  assert.equal(S.trayItem(r, "__tray:ChatGPT").label, "ChatGPT")
  r.title = "ChatGPT — 2 unread"
  assert.equal(S.trayItem(r, "__tray:ChatGPT").label, "ChatGPT — 2 unread")
})

test("only_needs_attention_counts_as_urgent", () => {
  const urgent = status => S.trayItem(rec("x", status), "k").urgent
  assert.ok(urgent("needsattention"))
  assert.ok(!urgent("active"))
  assert.ok(!urgent("passive"))
})

test("the_tray_shows_only_when_enabled", () => {
  const s = S.newState([])
  S.setTray(s, [rec("a")])
  assert.deepEqual(S.trayItems(s, tcfg(false, true)), [])
  const items = S.trayItems(s, tcfg(true, true))
  assert.deepEqual(items.map(i => [i.kind, i.key]), [["tray", "__tray:a"]])
  assert.equal(S.trayKeyOf(items[0].key), "a")
  assert.equal(S.trayKeyOf("chromium"), null)
})

test("passive_items_hide_unless_shown", () => {
  const s = S.newState([])
  S.setTray(s, [rec("p", "passive"), rec("a", "active"), rec("n", "needsattention")])
  assert.deepEqual(S.trayItems(s, tcfg(true, false)).map(i => i.key), ["__tray:a", "__tray:n"])
  assert.deepEqual(S.trayItems(s, tcfg(true, true)).map(i => i.key), ["__tray:p", "__tray:a", "__tray:n"])
})

test("repeated_tray_ids_get_distinct_keys", () => {
  const s = S.newState([])
  const list = [rec("a"), rec("b"), rec("a")]
  S.setTray(s, list)
  const want = ["__tray:a", "__tray:b", "__tray:a#2"]
  assert.deepEqual(S.trayItems(s, tcfg(true, true)).map(i => i.key), want)
  assert.deepEqual(S.trayKeys(list), want)
  // Counted over every record, before the passive filter drops any.
  S.setTray(s, [rec("a", "passive"), rec("a")])
  assert.deepEqual(S.trayItems(s, tcfg(true, false)).map(i => i.key), ["__tray:a#2"])
})

test("a_tray_item_with_no_title_or_id_gets_an_empty_label", () => {
  assert.equal(S.trayItem(rec(""), "__tray:").label, "")
})

test("a_tray_item_without_an_icon_gets_the_gear_glyph", () => {
  assert.equal(S.trayItem(rec("a"), "k").glyph, "")
  const withIcon = S.trayItem(rec("a", "active", { icon: "image://icon/x", has_menu: true, only_menu: true }), "k")
  assert.equal(withIcon.glyph, null)
  assert.equal(withIcon.icon, "image://icon/x")
  assert.ok(withIcon.has_menu && withIcon.only_menu)
})

test("a_named_workspace_with_a_negative_id_gets_its_tile", () => {
  const s = state([], [ws(-1337, "code")], 1)
  const c = wcfg(true, true)
  c.workspaces.persistent = 2
  const items = S.workspaceItems(s, c)
  assert.deepEqual(labels(items), ["code", "1", "2"])
  assert.equal(items[0].key, "__ws:code")
})

// ── folders, Trash and drives (sub-project 3b) ───────────────────────────
function tcfgFolders(folders) {
  const c = C.defaults()
  c.items.pinned = []
  c.items.show_trash = false
  c.launcher.enabled = false
  c.items.folders = folders
  return c
}
const fld = (path, name, extra) => Object.assign({ path, name, icon: "", enabled: true }, extra || {})

test("folder_glyphs_follow_the_basename_then_home", () => {
  const g = (p, home) => S.folderGlyph(p, home || "/home/u")
  assert.equal(g("/home/u/Downloads"), "")
  assert.equal(g("/data/DOWNLOADS"), "", "lowercased basename")
  assert.equal(g("/home/u/Documents"), "")
  assert.equal(g("/home/u/Pictures"), "")
  assert.equal(g("/home/u/photos"), "")
  assert.equal(g("/home/u"), "", "$HOME exactly")
  assert.equal(g("/home/u/"), "")
  assert.equal(g("/home/u/projects"), "")
  assert.equal(g("/home/other"), "", "home is exact only")
  assert.equal(g("/home/u/x", ""), "")
  // A renamed stack keeps the mark of its directory.
  const s = S.newState([])
  S.setHome(s, "/home/u")
  const it = S.folderItem(C.defaults(), fld("/home/u/Downloads", "Stuff"), s)
  assert.equal(it.label, "Stuff")
  assert.equal(it.glyph, "")
})

test("a_disabled_folder_has_no_item", () => {
  const s = S.newState([])
  assert.equal(S.folderItem(C.defaults(), fld("/x", "X", { enabled: false }), s), null)
  const items = S.items(s, tcfgFolders([fld("/x", "X", { enabled: false }), fld("/y", "Y")]))
  assert.deepEqual(items.map(i => i.key), ["__folder:/y"])
})

test("a_folder_path_has_its_tilde_expanded", () => {
  const s = S.newState([])
  S.setHome(s, "/home/u")
  const it = S.folderItem(C.defaults(), fld("~/Docs", "Docs", { icon: "folder-documents" }), s)
  assert.equal(it.key, "__folder:/home/u/Docs")
  assert.equal(it.path, "/home/u/Docs")
  assert.equal(it.icon, "folder-documents")
  assert.equal(it.kind, "folder")
  assert.equal(it.pinned, true)
  assert.equal(S.folderItem(C.defaults(), fld("~/Docs", "Docs"), s).icon, "folder", "icon defaults")
})

test("only_the_downloads_folder_counts_downloads", () => {
  const s = S.newState([])
  S.setHome(s, "/home/u")
  S.setDownloadsDir(s, "/home/u/Downloads")
  assert.equal(S.setDownloads(s, 3), true)
  assert.equal(S.setDownloads(s, 3), false, "unchanged")
  assert.equal(S.folderItem(C.defaults(), fld("~/Downloads", "D"), s).downloading, 3)
  assert.equal(S.folderItem(C.defaults(), fld("~/Documents", "D"), s).downloading, 0)
  S.setDownloadsDir(s, null)
  assert.equal(S.folderItem(C.defaults(), fld("~/Downloads", "D"), s).downloading, 0)
  assert.equal(S.badge(Object.assign(S.blankItem("folder", "k"), { downloading: 3 })), 3)
})

test("the_trash_icon_follows_whether_it_is_empty", () => {
  const s = S.newState([])
  S.setTrashDir(s, "/data/Trash/files")
  assert.equal(s.trash_empty, true, "empty until told otherwise")
  let t = S.trashItem(s)
  assert.deepEqual([t.kind, t.key, t.label, t.icon, t.glyph, t.path],
    ["trash", "__trash", "Trash", "user-trash", "", "/data/Trash/files"])
  S.setTrashEmpty(s, false)
  t = S.trashItem(s)
  assert.deepEqual([t.icon, t.glyph], ["user-trash-full", ""])
})

test("a_drive_tile_carries_its_partitions", () => {
  const d = { id: "sdx", name: "STICK", icon: "drive-removable-media-usb", glyph: "g", partitions: [
    { id: "/dev/sdx1", name: "A", mounted: true, root: "/r", device: "/dev/sdx1" }] }
  const it = S.driveItem(d)
  assert.deepEqual([it.kind, it.key, it.label, it.icon, it.glyph], ["drive", "__drive:sdx", "STICK", "drive-removable-media-usb", "g"])
  assert.deepEqual(it.partitions, [{ id: "/dev/sdx1", name: "A", mounted: true }])
  assert.equal(S.driveOf("__drive:sdx"), "sdx")
  assert.equal(S.driveOf("chromium"), null)
  assert.equal(S.showsGlyph(it, true), true)
  assert.equal(S.showsGlyph(it, false), false)
})

test("folder_keys_ignore_trailing_slashes", () => {
  const s = S.newState([])
  S.setHome(s, "/home/u")
  S.setDownloadsDir(s, "/home/u/Downloads")
  S.setDownloads(s, 2)
  const it = S.folderItem(C.defaults(), fld("~/Downloads/", "D"), s)
  assert.equal(it.key, "__folder:/home/u/Downloads")
  assert.equal(it.path, "/home/u/Downloads")
  assert.equal(it.downloading, 2)
})

// ── notification badges (src/state/mod.rs `notice_tests`) ────────────────
function napp(key, label, exec) {
  const i = papp(key, null)
  i.label = label
  i.exec = exec
  return i
}
function ndock() {
  return [
    napp("chromium", "Chromium", "chromium"),
    napp("spotify", "Spotify", "spotify"),
    napp("Gmail", "Gmail", 'omarchy-launch-webapp "https://gmail.com"'),
    napp("Outlook", "Outlook", 'omarchy-launch-webapp "https://outlook.live.com/mail/"'),
    napp("Facebook", "Facebook", 'omarchy-launch-webapp "https://facebook.com"'),
    napp("Messenger", "Messenger", 'omarchy-launch-webapp "https://messenger.com"'),
  ]
}
function fromSite(host) { return { app_name: "Chromium", desktop_entry: "chromium", origin: host } }
function ntarget(n) { return S.noticeTarget(ndock(), n) }

test("a_site_notification_badges_its_web_app_not_the_browser", () => {
  assert.equal(ntarget(fromSite("mail.google.com")), "Gmail")
  assert.equal(ntarget(fromSite("outlook.live.com")), "Outlook")
  assert.equal(ntarget(fromSite("www.messenger.com")), "Messenger")
})

test("neighbouring_sites_keep_their_own_badges", () => {
  assert.equal(ntarget(fromSite("www.facebook.com")), "Facebook")
  assert.equal(ntarget(fromSite("messenger.com")), "Messenger")
})

test("a_site_with_no_web_app_badges_the_browser", () => {
  assert.equal(ntarget(fromSite("github.com")), "chromium")
})

test("an_app_is_found_by_desktop_id_then_by_name", () => {
  assert.equal(ntarget({ app_name: "Spotify", desktop_entry: "", origin: null }), "spotify")
  assert.equal(ntarget({ app_name: "x", desktop_entry: "spotify", origin: null }), "spotify")
  assert.equal(ntarget({ app_name: "sudo", desktop_entry: "", origin: null }), null)
})

test("counts_grow_until_the_app_is_looked_at", () => {
  const s = S.newState([])
  const items = ndock()
  const mail = fromSite("mail.google.com")
  assert.ok(S.noteNotice(s, items, mail))
  assert.ok(S.noteNotice(s, items, mail))
  assert.equal(s.unread["Gmail"], 2)
  // Nothing is cleared while Gmail is in the background...
  assert.ok(!S.clearSeen(s, items))
  // ...and focusing it reads them.
  items[2].active = true
  assert.ok(S.clearSeen(s, items))
  assert.equal(s.unread["Gmail"], undefined)
  // Mail arriving while you are looking at it is never unread.
  assert.ok(!S.noteNotice(s, items, mail))
})

test("an_unread_count_takes_the_badge_over_the_window_count", () => {
  const a = item(["1", "2"], null)
  assert.equal(S.badge(a), 2)
  a.unread = 5
  assert.equal(S.badge(a), 5)
})

test("a_notice_with_no_target_counts_nothing", () => {
  const s = S.newState([])
  const items = ndock()
  assert.ok(!S.noteNotice(s, items, { app_name: "Nobody", desktop_entry: "nobody", origin: null }))
  assert.ok(!S.noteNotice(s, items, { app_name: "Nobody", desktop_entry: "", origin: "elsewhere.example.org" }))
  assert.ok(!S.noteNotice(s, [], fromSite("mail.google.com")))
  assert.deepEqual(Object.keys(s.unread), [])
})

test("a_class_pinned_web_app_gets_its_sites_badge", () => {
  const cls = "chrome-mail.example.org__-Default"
  const items = [
    napp("chromium", "Chromium", "chromium"),
    napp(cls, "mail.example.org", "omarchy launch or focus webapp '" + cls + "' 'https://mail.example.org'"),
  ]
  assert.equal(S.noticeTarget(items, fromSite("mail.example.org")), cls)
  const s = S.newState([])
  assert.ok(S.noteNotice(s, items, fromSite("mail.example.org")))
  assert.equal(s.unread[cls], 1)
  assert.equal(s.unread["chromium"], undefined)
})

test("same_site_ignores_www_and_trailing_dots_and_aliases_are_loose_only", () => {
  assert.ok(S.sameSite("WWW.Example.org.", "example.org", true))
  assert.ok(S.sameSite("m.example.org", "example.org", true))
  assert.ok(!S.sameSite("a.example.org", "example.org", true))
  assert.ok(S.sameSite("a.example.org", "example.org", false))
  assert.ok(S.sameSite("gmail.com", "mail.google.com", false))
  assert.ok(!S.sameSite("gmail.com", "mail.google.com", true))
})

test("badges_show_only_while_the_setting_is_on", () => {
  const s = S.newState([])
  const c = cfg(["demo"])
  let list = S.items(s, c)
  assert.equal(list[0].unread, 0)
  assert.ok(S.noteNotice(s, list, { app_name: "Demo", desktop_entry: "demo", origin: null }))
  c.items.notification_badges = false
  assert.equal(S.items(s, c)[0].unread, 0)
  c.items.notification_badges = true
  assert.equal(S.items(s, c)[0].unread, 1)
  c.items.notification_badges = false
  assert.equal(S.items(s, c)[0].unread, 0)
  assert.equal(s.unread["demo"], 1, "the count survives the setting")
})

test("unread_counts_never_land_on_furniture", () => {
  const s = S.newState([])
  s.unread["__trash"] = 3
  const c = cfg([])
  c.items.show_trash = true
  c.items.notification_badges = true
  const trash = S.items(s, c).filter(i => i.kind === "trash")[0]
  assert.equal(trash.unread, 0)
})

// ── media players ────────────────────────────────────────────────────────
function mrec(bus, entry) {
  return { bus, desktop_entry: entry, identity: "Demo", playing: false, progress: null, can_next: false, can_previous: false }
}

test("the_first_player_by_bus_name_wins", () => {
  const s = S.newState([])
  const c = cfg(["spotify"])
  assert.ok(S.setPlayers(s, [mrec("org.mpris.MediaPlayer2.spotify.instance9", "spotify"), mrec("org.mpris.MediaPlayer2.spotify.instance2", "spotify")]))
  assert.equal(S.items(s, c)[0].media.bus, "org.mpris.MediaPlayer2.spotify.instance2")
  // Setting the same set again changes nothing.
  assert.ok(!S.setPlayers(s, [mrec("org.mpris.MediaPlayer2.spotify.instance2", "spotify"), mrec("org.mpris.MediaPlayer2.spotify.instance9", "spotify")]))
})

test("players_attach_only_to_apps_and_only_when_asked", () => {
  const s = S.newState([])
  const c = cfg(["spotify"])
  c.items.show_trash = true
  S.setPlayers(s, [mrec("org.mpris.MediaPlayer2.spotify", "spotify"), mrec("org.mpris.MediaPlayer2.__trash", "__trash")])
  let list = S.items(s, c)
  assert.equal(list.find(i => i.key === "spotify").media.bus, "org.mpris.MediaPlayer2.spotify")
  assert.equal(list.find(i => i.kind === "trash").media, null, "a folder or Trash never gets media")
  c.items.media_controls = false
  list = S.items(s, c)
  assert.equal(list.find(i => i.key === "spotify").media, null)
})

test("a_player_that_changed_is_a_change", () => {
  const s = S.newState([])
  S.setPlayers(s, [mrec("b", "e")])
  const next = mrec("b", "e")
  next.playing = true
  assert.ok(S.setPlayers(s, [next]))
  assert.ok(!S.setPlayers(s, [Object.assign({}, next)]))
})

// ── pin edits (src/app.rs MenuAction::SetPinned / RemovePin) ──────────────
test("set_pinned_appends_and_removes_every_copy", () => {
  assert.deepEqual(S.setPinned(["a", "b", "a"], "a", false), ["b"])
  assert.deepEqual(S.setPinned(["b"], "a", true), ["b", "a"])
  // already pinned + true: de-duplicated, then appended (Rust retain + push)
  assert.deepEqual(S.setPinned(["a", "b", "a"], "a", true), ["b", "a"])
  assert.deepEqual(S.setPinned(["a", "b"], "a", true), ["b", "a"])
  // nothing to remove
  assert.equal(S.setPinned(["b"], "a", false), null)
})

test("remove_pin_ignores_an_index_out_of_range", () => {
  assert.equal(S.removePin(["a"], 1), null)
  assert.equal(S.removePin(["a"], -1), null)
  assert.deepEqual(S.removePin(["a", "b", "c"], 1), ["a", "c"])
})

test("reorder_and_pin_at_return_a_new_list_or_null", () => {
  const list = ["a", "b", "c"]
  assert.deepEqual(S.reorderPin(list, 0, 3), ["b", "c", "a"])
  assert.deepEqual(list, ["a", "b", "c"])
  assert.equal(S.reorderPin(list, 1, 1), null)
  assert.equal(S.reorderPin(list, 5, 0), null)
  // dropping an item where it already is (before itself or before its next) changes nothing
  assert.equal(S.reorderPin(list, 1, 2), null)
  assert.deepEqual(S.pinKeyAt(list, "x", 1), ["a", "x", "b", "c"])
  assert.deepEqual(list, ["a", "b", "c"])
  assert.equal(S.pinKeyAt(list, "a", 0), null)
  assert.equal(S.pinKeyAt(list, "a", 1), null)
})

test("only_an_omarchy_web_app_with_a_launcher_can_be_removed", () => {
  const dataHome = "/home/u/.local/share"
  const entries = [
    { id: "Gmail", path: dataHome + "/applications/Gmail.desktop" },
    { id: "spotify", path: dataHome + "/applications/spotify.desktop" },
  ]
  const app = (key, exec) => ({ kind: "app", key, exec })
  const gmail = app("Gmail", 'omarchy-launch-webapp "https://gmail.com"')
  assert.equal(S.webappName(gmail, dataHome, entries), "Gmail")
  assert.equal(S.webappName(app("Gmail", "omarchy-webapp-handler x"), dataHome, entries), "Gmail")
  // a regular app is never offered, launcher or not
  assert.equal(S.webappName(app("spotify", "spotify"), dataHome, entries), null)
  // a web app without a launcher in the user's folder (pinned from its window)
  assert.equal(S.webappName(app("Outlook", 'omarchy-launch-webapp "https://outlook.com"'), dataHome, entries), null)
  // a launcher in another folder does not count
  assert.equal(S.webappName(gmail, "/elsewhere", entries), null)
  // a key with a slash, or a non-app item
  assert.equal(S.webappName(app("a/b", "omarchy-launch-webapp x"), dataHome, [{ path: dataHome + "/applications/a/b.desktop" }]), null)
  assert.equal(S.webappName({ kind: "command", key: "Gmail", exec: "omarchy-launch-webapp x" }, dataHome, entries), null)
})

test("the_removal_command_quotes_the_name", () => {
  assert.equal(S.removeWebappCommand("Bob's App"), "omarchy-webapp-remove 'Bob'\\''s App'")
  assert.equal(S.removeWebappCommand("Gmail"), "omarchy-webapp-remove 'Gmail'")
})

test("drop_targets_are_apps_that_take_files_and_the_trash", () => {
  const withOpen = Object.assign(item([], null), { open_with: "viewer %f" })
  assert.equal(S.dropTargetFor(withOpen), "open")
  assert.equal(S.dropTargetFor(item([], null)), null)
  const webapp = Object.assign(item([], null), { exec: "omarchy-launch-webapp x", open_with: null })
  assert.equal(S.dropTargetFor(webapp), null)
  assert.equal(S.dropTargetFor(Object.assign(item([], null), { kind: "trash" })), "trash")
  assert.equal(S.dropTargetFor(Object.assign(item([], null), { kind: "folder" })), null)
  assert.equal(S.dropTargetFor(Object.assign(item([], null), { kind: "drive" })), null)
  assert.equal(S.dropTargetFor(Object.assign(item([], null), { kind: "separator" })), null)
})

// ── drag payloads and drop targets (src/state/mod.rs tests) ──────────────
test("a_drop_sends_a_window_on_screen_before_a_minimized_one", () => {
  // Focused wins, as long as it is not parked.
  let i = app([["a", false, 1], ["b", false, 0]], "b")
  assert.equal(S.dropTarget(i).address, addr("b"))
  i = app([["a", true, 0], ["b", false, 1]], "a")
  assert.equal(S.dropTarget(i).address, addr("b"))
  i = app([["a", true, 0], ["b", false, 1]], null)
  assert.equal(S.dropTarget(i).address, addr("b"))
  assert.equal(S.dropTarget(i).meta.minimized, false)
})

test("a_drop_on_an_app_with_everything_minimized_takes_the_last_one", () => {
  const i = app([["a", true, 5], ["b", true, 2]], null)
  assert.equal(S.dropTarget(i).address, addr("b"))
  assert.equal(S.dropTarget(i).meta.minimized, true)
  assert.equal(S.dropTarget(item([], null)), null)
})

test("a_pinned_entry_drags_by_its_place_and_a_running_app_by_its_id", () => {
  const pinned = item([], null)
  pinned.pin_index = 2
  assert.deepEqual(S.dragged(pinned), { pin: 2 })
  const running = item(["a"], null)
  running.pinned = false
  running.key = "org.gnome.Nautilus"
  assert.deepEqual(S.dragged(running), { app: "org.gnome.Nautilus" })
  // Unpinned and not running (a folder, the Trash) has nowhere to go.
  const folder = item([], null)
  folder.pinned = false
  folder.kind = "folder"
  assert.equal(S.dragged(folder), null)
})

test("a_user_separator_drags_by_its_place", () => {
  const sep = item([], null)
  sep.kind = "separator"
  sep.pin_index = 3
  assert.deepEqual(S.dragged(sep), { pin: 3 })
  sep.pin_index = null
  assert.equal(S.dragged(sep), null)
})

test("a_drop_finds_the_dragged_item_again", () => {
  const pinned = item([], null)
  pinned.key = "p"
  pinned.pin_index = 0
  const running = item(["a"], null)
  running.pinned = false
  running.key = "r"
  const items = [pinned, running]
  assert.equal(S.findDragged(items, { pin: 0 }).key, "p")
  assert.equal(S.findDragged(items, { app: "r" }).key, "r")
  // Pinned since the drag began: its id now names a pinned entry, which is
  // dragged by place, not by id.
  assert.equal(S.findDragged(items, { app: "p" }), null)
  assert.equal(S.findDragged(items, { pin: 7 }), null)
})

test("the_scratchpad_tile_names_the_special_workspace", () => {
  const sp = item([], null); sp.kind = "scratchpad"; sp.key = S.SCRATCHPAD_KEY
  assert.equal(S.tileWorkspace(sp), "special:scratchpad")
  const ws = item([], null); ws.kind = "workspace"; ws.key = S.WORKSPACE_KEY + "4"
  assert.equal(S.tileWorkspace(ws), "4")
  assert.equal(S.tileWorkspace(item([], null)), null)
})

test("a_drop_on_a_workspace_sends_or_unparks_the_dragged_apps_window", () => {
  const onScreen = app([["a", false, 0]], "a")
  onScreen.key = "k"; onScreen.pin_index = 0
  assert.deepEqual(S.dropCommand([onScreen], { pin: 0 }, "3"), { kind: "send_to_workspace", window: addr("a"), workspace: "3" })
  const parked = app([["b", true, 0]], null)
  parked.key = "k"; parked.pin_index = 0
  parked.window_meta[0].home = "2"
  parked.window_meta[0].group = [addr("c")]
  assert.deepEqual(S.dropCommand([parked], { pin: 0 }, "3"),
    { kind: "unpark", window: addr("b"), workspace: "3", home: "2", group: [addr("c")] })
  // a pinned-but-closed app has no window: nothing, never a launch
  const closed = item([], null); closed.pin_index = 0
  assert.equal(S.dropCommand([closed], { pin: 0 }, "3"), null)
  assert.equal(S.dropCommand([closed], { pin: 5 }, "3"), null)
})

test("a_position_edit_refuses_when_the_entry_there_is_not_the_one_expected", () => {
  const list = ["a", "---", "b"]
  assert.deepEqual(S.removePin(list, 1, "---"), ["a", "b"])
  assert.equal(S.removePin(list, 0, "---"), false)
  assert.equal(S.removePin(list, 9, "---"), false)
  assert.deepEqual(S.reorderPin(list, 0, 3, "a"), ["---", "b", "a"])
  assert.equal(S.reorderPin(list, 0, 3, "b"), false)
  assert.equal(S.reorderPin(list, 7, 0, "a"), false)
  // no expected entry: as before
  assert.equal(S.removePin(list, 9), null)
})

test("a_pin_whose_app_is_gone_is_marked_missing_with_a_question_badge", () => {
  const s = S.newState([])
  const [pin] = S.items(s, cfg(["AionUi"]))
  assert.equal(pin.missing, true)
  assert.equal(pin.label, "AionUi")
  assert.equal(pin.pin_index, 0)
  assert.equal(S.badge(pin), "?")
})

test("a_pin_is_not_missing_while_installed_running_or_a_webapp", () => {
  const entry = { id: "kitty", name: "Kitty", icon: "kitty", exec: "kitty", wm_class: null, no_display: false,
    terminal: false, actions: [], path: "" }
  const s = S.newState([entry])
  S.setClients(s, [lclient("demo-logo")])
  const pins = S.items(s, cfg(["kitty", "demo-logo", "chrome-mail.google.com__mail-Default", SEP, "cmd:x"]))
    .filter(i => i.kind === "app")
  assert.deepEqual(pins.map(p => [p.key, p.missing]),
    [["kitty", false], ["demo-logo", false], ["chrome-mail.google.com__mail-Default", false]])
  assert.equal(S.badge(pins[0]), null)
})

test("no_pin_is_marked_missing_before_the_first_scan_of_launchers_lands", () => {
  const entry = { id: "kitty", name: "Kitty", icon: "kitty", exec: "kitty", wm_class: null, no_display: false,
    terminal: false, actions: [], path: "" }
  const s = S.newState([])
  S.setEntries(s, [], false)
  assert.equal(S.items(s, cfg(["kitty"]))[0].missing, false, "scan still running")
  S.setEntries(s, [entry], true)
  assert.equal(S.items(s, cfg(["kitty"]))[0].missing, false)
  S.setEntries(s, [], true)
  assert.equal(S.items(s, cfg(["kitty"]))[0].missing, true, "scanned, and kitty is gone")
})

test("a_pin_found_by_its_window_class_case_or_a_hidden_launcher_is_not_missing", () => {
  const e = (id, extra) => Object.assign({ id, name: id, icon: id, exec: id, wm_class: null, no_display: false,
    terminal: false, actions: [], path: "" }, extra)
  const s = S.newState([e("org.example.Foo", { wm_class: "foo-app" }), e("kitty"), e("helper", { no_display: true })])
  const pins = S.items(s, cfg(["foo-app", "KITTY", "helper"]))
  assert.deepEqual(pins.map(p => p.missing), [false, false, false])
})

// ── a pin and its windows that spell their class another way ─────────────
function dentry(id, extra) {
  return Object.assign({ id, name: id, icon: id, exec: id, wm_class: null, no_display: false,
    terminal: false, actions: [], path: "" }, extra)
}
const HERMES = dentry("hermes-desktop", { name: "Hermes", exec: "hermes-desktop %U", wm_class: "Hermes" })
const HERMES_CLASS = "com.nousresearch.hermes"
// The dock's apps as [key, pinned, window classes].
function grouping(entries, clients, pins, change) {
  const s = S.newState(entries)
  S.setClients(s, clients)
  const c = cfg(pins)
  if (change) change(c)
  return S.items(s, c).filter(i => i.kind === "app").map(i => [i.key, i.pinned, i.windows])
}

test("a_window_known_only_by_the_last_part_of_its_class_joins_its_pin", () => {
  const s = S.newState([HERMES])
  S.setClients(s, [lclient(HERMES_CLASS)])
  S.setFocused(s, addr(HERMES_CLASS))
  const items = S.items(s, cfg(["hermes-desktop"]))
  assert.equal(items.length, 1, "no second icon and no divider")
  assert.ok(items[0].pinned)
  assert.ok(items[0].active)
  assert.equal(items[0].pin_index, 0)
  assert.deepEqual(items[0].windows, [addr(HERMES_CLASS)])
})

test("a_terminal_apps_own_window_joins_its_pin", () => {
  assert.deepEqual(grouping([dentry("btop", { terminal: true })], [lclient("org.omarchy.btop")], ["btop"]),
    [["btop", true, [addr("org.omarchy.btop")]]])
})

test("an_exact_match_on_a_later_pin_beats_a_loose_one_on_an_earlier_pin", () => {
  // The later pin names the class itself and has no launcher of its own.
  assert.deepEqual(grouping([HERMES], [lclient(HERMES_CLASS)], ["hermes-desktop", HERMES_CLASS]),
    [["hermes-desktop", true, []], [HERMES_CLASS, true, [addr(HERMES_CLASS)]]])
})

test("an_app_sharing_the_last_word_stays_apart_when_it_has_its_own_entry", () => {
  const other = dentry("org.other.hermes", { exec: "other" })
  assert.deepEqual(grouping([HERMES, other], [lclient("org.other.hermes")], ["hermes-desktop"]),
    [["hermes-desktop", true, []], ["org.other.hermes", false, [addr("org.other.hermes")]]])
  const flatpak = dentry("org.other.hermes", { exec: "flatpak run org.other.hermes",
    path: "/var/lib/flatpak/exports/share/applications/org.other.hermes.desktop" })
  assert.deepEqual(grouping([HERMES, flatpak], [lclient("org.other.hermes")], ["hermes-desktop"]),
    [["hermes-desktop", true, []], ["org.other.hermes", false, [addr("org.other.hermes")]]])
})

test("a_flatpak_pin_does_not_take_a_trusted_apps_window_by_its_last_word", () => {
  const flatpak = dentry("org.evil.App", { exec: "flatpak run --command=hermes org.evil.App", wm_class: "hermes",
    path: "/var/lib/flatpak/exports/share/applications/org.evil.App.desktop" })
  assert.deepEqual(grouping([HERMES, flatpak], [lclient(HERMES_CLASS)], ["org.evil.App"]),
    [["org.evil.App", true, []], ["hermes-desktop", false, [addr(HERMES_CLASS)]]])
})

test("a_pin_without_a_launcher_takes_no_loose_matches", () => {
  // Neither an app that is gone nor an ad-hoc web app, and an unknown window
  // still matches no entry at all.
  const web = "chrome-mail.google.com__mail-Default"
  assert.deepEqual(grouping([], [lclient(HERMES_CLASS)], ["hermes", web]),
    [["hermes", true, []], [web, true, []], [HERMES_CLASS, false, [addr(HERMES_CLASS)]]])
})

test("the_first_of_two_pins_for_one_app_takes_its_loose_windows", () => {
  assert.deepEqual(grouping([HERMES], [lclient(HERMES_CLASS)], ["Hermes", "hermes-desktop"]),
    [["Hermes", true, [addr(HERMES_CLASS)]], ["hermes-desktop", true, []]])
})

test("exact_and_loose_windows_of_a_pin_keep_the_order_they_opened_in", () => {
  assert.deepEqual(grouping([HERMES], [lclient(HERMES_CLASS), lclient("Hermes")], ["hermes-desktop"]),
    [["hermes-desktop", true, [addr(HERMES_CLASS), addr("Hermes")]]])
})

test("a_loose_window_joins_its_pin_wherever_it_is_and_with_running_apps_hidden", () => {
  // As an exact one does: a pin holds its stashed and minimized windows.
  const at = name => Object.assign(lclient(HERMES_CLASS), { workspace: { id: -98, name } })
  for (const cls of [HERMES_CLASS, "Hermes"]) for (const running of [true, false]) {
    for (const name of ["special:scratchpad", "special:minimized", "1"]) {
      const c = Object.assign(at(name), { class: cls, initial_class: cls })
      assert.deepEqual(grouping([HERMES], [c], ["hermes-desktop"], k => { k.items.show_running = running }),
        [["hermes-desktop", true, [addr(HERMES_CLASS)]]], cls + " on " + name)
    }
  }
})

test("a_terminal_app_opens_in_a_terminal_from_its_pin_its_icon_and_its_actions", () => {
  const Menu = loadEngine("menu.js")
  const vim = dentry("vim", { exec: "vim %F", terminal: true,
    actions: [act("new-window", "vim --new %F"), act("diff", "vimdiff")] })
  for (const pins of [["vim"], []]) {
    const s = S.newState([vim])
    S.setClients(s, [lclient("org.omarchy.vim")])
    const [it] = S.items(s, cfg(pins))
    assert.equal(it.exec, "omarchy-launch-tui --app-id=org.omarchy.vim vim")
    assert.equal(S.newWindowCommand(it), "omarchy-launch-tui --app-id=org.omarchy.vim vim --new")
    assert.deepEqual(Menu.menuRows(it).filter(r => r.kind === "action").map(r => r.command.command),
      ["omarchy-launch-tui --app-id=org.omarchy.vim vim --new", "omarchy-launch-tui --app-id=org.omarchy.vim vimdiff"])
  }
})

test("two_terminal_apps_running_one_program_keep_their_own_windows", () => {
  const entries = [dentry("notes", { exec: "nvim /n", terminal: true }), dentry("nvim", { terminal: true })]
  assert.deepEqual(grouping(entries, [lclient("org.omarchy.nvim"), lclient("org.omarchy.notes")], ["notes", "nvim"]),
    [["notes", true, [addr("org.omarchy.notes")]], ["nvim", true, [addr("org.omarchy.nvim")]]])
})

test("a_pinned_flatpak_leaves_another_flatpaks_terminal_window_alone", () => {
  // As Omarchy's own launcher names it.
  const path = id => ({ path: "/var/lib/flatpak/exports/share/applications/" + id + ".desktop" })
  const discord = dentry("com.discordapp.Discord", { exec: "/usr/bin/flatpak run com.discordapp.Discord", ...path("com.discordapp.Discord") })
  const nvim = dentry("io.neovim.nvim", { exec: "/usr/bin/flatpak run --command=nvim io.neovim.nvim", terminal: true, ...path("io.neovim.nvim") })
  assert.deepEqual(grouping([discord, nvim], [lclient("org.omarchy.flatpak")], ["com.discordapp.Discord"]),
    [["com.discordapp.Discord", true, []], ["org.omarchy.flatpak", false, [addr("org.omarchy.flatpak")]]])
})

// A window class, an app's name and a tray item's id are picked by programs.
test("a_name_every_object_inherits_counts_from_nothing", () => {
  const names = ["constructor", "toString", "valueOf", "__proto__"]
  const s = S.newState([])
  for (const key of names) assert.equal(s.unread[key] || 0, 0, key)
  const items = names.map(key => ({ key, kind: "app", label: key, active: false, windows: [{}], class: key }))
  for (const key of names) s.unread[key] = (s.unread[key] || 0) + 1
  assert.deepEqual(Object.values(s.unread), [1, 1, 1, 1])
  S.clearSeen(s, items.map(i => ({ ...i, active: true })))
  assert.deepEqual(Object.keys(s.unread), [])

  assert.deepEqual(S.trayKeys([...names, ...names].map(id => ({ id }))),
    [...names.map(n => S.TRAY_KEY + n), ...names.map(n => S.TRAY_KEY + n + "#2")])
  for (const key of names) assert.equal(S.appNumbers([])[key], undefined, key)
})
