const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const L = loadEngine("layout.js")
const G = loadEngine("geometry.js")
const C = loadEngine("config.js")

const outputs = () => ["eDP-1", "DP-2", "HDMI-A-1"]

test("focused_mode_goes_where_focus_is", () => {
  assert.equal(L.chooseMonitor("focused", "", "DP-2", outputs()), 1)
  assert.equal(L.chooseMonitor("focused", "eDP-1", "HDMI-A-1", outputs()), 2)
})

test("focused_mode_falls_back_to_the_primary_then_the_first", () => {
  assert.equal(L.chooseMonitor("focused", "DP-2", "DP-9", outputs()), 1)
  assert.equal(L.chooseMonitor("focused", "DP-2", null, outputs()), 1)
  assert.equal(L.chooseMonitor("focused", "", null, outputs()), 0)
})

test("primary_mode_ignores_focus", () => {
  assert.equal(L.chooseMonitor("primary", "HDMI-A-1", "DP-2", outputs()), 2)
  assert.equal(L.chooseMonitor("primary", "missing", "DP-2", outputs()), 0)
})

const width = (cfg, kinds) => G.computeGeometry(cfg, kinds).window_w
const apps = n => Array.from({ length: n }, (_, i) => i % 6 === 5 ? "separator" : "app")

test("a_dock_that_fits_is_left_alone", () => {
  const cfg = C.defaults()
  const kinds = apps(8)
  assert.equal(L.fitTo(cfg, kinds, width(cfg, kinds) + 50).dock.icon_size, cfg.dock.icon_size)
})

test("a_crowded_dock_shrinks_just_enough_to_fit", () => {
  const cfg = C.defaults()
  const kinds = apps(30)
  const room = width(cfg, kinds) * 0.9
  const fitted = L.fitTo(cfg, kinds, room)
  const w = width(fitted, kinds)
  assert.ok(w <= room + 0.5, `${w} > ${room}`)
  assert.ok(w >= room * 0.97, `${w} is well under ${room}`)
  assert.ok(fitted.dock.icon_size < cfg.dock.icon_size)
})

test("it_never_shrinks_past_the_floor", () => {
  const cfg = C.defaults()
  const fitted = L.fitTo(cfg, apps(30), 100)
  assert.ok(Math.abs(fitted.dock.icon_size - cfg.dock.icon_size * L.MIN_FIT) < 1e-9, String(fitted.dock.icon_size))
})

test("spacing_and_padding_shrink_with_the_icons", () => {
  const cfg = C.defaults()
  cfg.dock.spacing = 16
  const kinds = apps(30)
  const fitted = L.fitTo(cfg, kinds, width(cfg, kinds) * 0.85)
  const f = fitted.dock.icon_size / cfg.dock.icon_size
  assert.ok(Math.abs(fitted.dock.spacing - 16 * f) < 1e-9)
  assert.ok(Math.abs(fitted.dock.padding_x - cfg.dock.padding_x * f) < 1e-9)
})

test("fitting_leaves_the_given_config_untouched", () => {
  const cfg = C.defaults()
  L.fitTo(cfg, apps(30), 100)
  assert.deepEqual(cfg, C.defaults())
})

test("fitted_keeps_the_edge_offset_free_at_both_ends", () => {
  const cfg = C.defaults()
  const kinds = apps(30)
  const span = width(cfg, kinds)
  // The room is the span less twice max(edge_offset, 8).
  assert.deepEqual(L.fitted(cfg, kinds, span), L.fitTo(cfg, kinds, span - 24))
  assert.deepEqual(L.fitted(cfg, kinds, null), cfg)
})

test("usable_span_leaves_out_what_hyprland_reserves", () => {
  // reserved is left, top, right, bottom.
  assert.equal(L.usableSpan(1728, 1152, [0, 26, 0, 0], false), 1728)
  assert.equal(L.usableSpan(1728, 1152, [0, 26, 0, 0], true), 1126)
  assert.equal(L.usableSpan(100, 100, [80, 0, 80, 0], false), 0)
})

test("the_shell_scale_scales_the_configured_sizes", () => {
  const cfg = C.defaults()
  const e = L.effective(cfg, 1.25)
  assert.equal(e.dock.icon_size, 60)
  assert.equal(e.dock.padding_x, 20)
  assert.equal(e.dock.edge_offset, 15)
  assert.equal(e.magnify.lift, 7.5)
  // Off, out of range, or 1: unchanged.
  const off = C.defaults(); off.theme.follow_shell_scale = false
  assert.deepEqual(L.effective(off, 1.25), off)
  assert.deepEqual(L.effective(cfg, 9), cfg)
  assert.deepEqual(L.effective(cfg, 1.002), cfg)
})

test("a_dock_keeps_out_of_other_panels_zones_and_reserves_only_when_asked", () => {
  // Rust sets an exclusive zone of 0 (not -1): it reserves nothing, but is
  // still placed beside the bar and other reserving panels.
  const cfg = C.defaults()
  const g = G.computeGeometry(cfg, ["app"])
  assert.deepEqual(L.exclusionFor(cfg, g), { mode: "normal", zone: 0 })
  cfg.dock.reserve_space = true
  assert.deepEqual(L.exclusionFor(cfg, g), { mode: "normal", zone: Math.ceil(G.reach(g)) })
})

// ── the head of the dock (sub-project 3a) ────────────────────────────────
const S = loadEngine("state.js")
function dockCfg(pinned, launcher) {
  const c = C.defaults()
  c.items.pinned = pinned.slice()
  c.items.show_trash = false
  c.launcher.enabled = launcher
  return c
}

test("the_launcher_leads_the_dock", () => {
  assert.deepEqual(S.items(S.newState([]), dockCfg(["a"], true)).map(i => i.kind), ["launcher", "app"])
  assert.deepEqual(S.items(S.newState([]), dockCfg(["a"], false)).map(i => i.kind), ["app"])
})

function stripCfg(pinned, launcher, enabled, scratchpad) {
  const c = dockCfg(pinned, launcher)
  c.workspaces.enabled = enabled
  c.workspaces.scratchpad = scratchpad
  c.workspaces.persistent = 5
  return c
}
function onlyWorkspaces(ids) {
  const s = S.newState([])
  S.setWorkspaces(s, ids.map(id => ({ id, name: String(id), monitor: "eDP-1", monitor_id: 0, windows: 0 })))
  S.setMonitors(s, [{ id: 0, name: "eDP-1", width: 1, height: 1, x: 0, y: 0, scale: 1, focused: true,
    active_workspace: { id: 1, name: "1" }, special_workspace: null }])
  return s
}
const sepk = "separator"

test("the_strip_sits_between_the_launcher_and_the_apps", () => {
  const s = onlyWorkspaces([1])
  assert.deepEqual(S.items(s, stripCfg(["a"], true, true, false)).map(i => i.kind),
    ["launcher", sepk, "workspace", "workspace", "workspace", "workspace", "workspace", sepk, "app"])
})

test("the_scratchpad_tile_stands_alone_behind_its_divider", () => {
  const s = onlyWorkspaces([1])
  assert.deepEqual(S.items(s, stripCfg(["a"], true, false, true)).map(i => i.kind),
    ["launcher", sepk, "scratchpad", sepk, "app"])
  assert.deepEqual(S.items(s, stripCfg(["a"], false, false, true)).map(i => i.kind),
    ["scratchpad", sepk, "app"])
  assert.deepEqual(S.items(s, stripCfg([], false, false, true)).map(i => i.kind), ["scratchpad"])
})

test("an_empty_strip_adds_no_divider", () => {
  const s = onlyWorkspaces([1])
  assert.deepEqual(S.items(s, stripCfg(["a"], true, false, false)).map(i => i.kind), ["launcher", "app"])
  assert.deepEqual(S.items(s, stripCfg(["a"], false, false, false)).map(i => i.kind), ["app"])
})

test("the_tray_opens_the_tail_behind_a_divider", () => {
  const c = dockCfg(["a"], false)
  c.tray.enabled = true
  const s = S.newState([])
  S.setTray(s, [{ id: "t", title: "", status: "active", icon: "", has_menu: false, only_menu: false }])
  assert.deepEqual(S.items(s, c).map(i => i.kind), ["app", sepk, "tray"])
  assert.deepEqual(S.items(s, dockCfg([], false)).map(i => i.kind), [])
  const c2 = dockCfg([], false)
  c2.tray.enabled = true
  assert.deepEqual(S.items(s, c2).map(i => i.kind), ["tray"])
})

// ── folders, drives and Trash in the tail (sub-project 3b) ───────────────
const gdrive = id => ({
  id, name: id.toUpperCase(), icon: "drive-removable-media-usb", kind: "usb_stick", glyph: "g",
  can_eject: true, can_unmount: false, device: "/dev/" + id,
  partitions: [{ id: "/dev/" + id + "1", name: id, mounted: false, root: null, device: "/dev/" + id + "1" }],
})
const demoFolder = () => ({ path: "/nonexistent/stack", name: "Stack", icon: "", enabled: true })
const kindsOf = (s, c) => S.items(s, c).map(i => i.kind)

test("launcher_leads_and_trash_trails_behind_a_divider", () => {
  const c = dockCfg(["a"], true)
  c.items.show_trash = true
  assert.deepEqual(kindsOf(S.newState([]), c), ["launcher", "app", sepk, "trash"])
})

test("drives_sit_between_the_folders_and_trash", () => {
  const c = dockCfg(["a"], false)
  c.items.show_trash = true
  c.items.folders = [demoFolder()]
  const s = S.newState([])
  S.setDrives(s, [gdrive("sdb1"), gdrive("sdc1")])
  const items = S.items(s, c)
  assert.deepEqual(items.map(i => i.kind), ["app", sepk, "folder", "drive", "drive", "trash"])
  assert.equal(S.driveOf(items[3].key), "sdb1")
  assert.equal(items[3].label, "SDB1")
})

test("a_drives_only_tail_gets_its_divider", () => {
  const s = S.newState([])
  S.setDrives(s, [gdrive("sdb1")])
  assert.deepEqual(kindsOf(s, dockCfg(["a"], false)), ["app", sepk, "drive"])
})

test("drives_are_hidden_when_turned_off", () => {
  const c = dockCfg(["a"], false)
  c.items.show_drives = false
  const s = S.newState([])
  S.setDrives(s, [gdrive("sdb1")])
  assert.deepEqual(kindsOf(s, c), ["app"])
})

test("drives_take_no_hotkey_number", () => {
  const s = S.newState([])
  S.setDrives(s, [gdrive("sdb1")])
  const items = S.items(s, dockCfg(["a"], false))
  assert.equal(S.nthApp(items, 0).key, "a")
  assert.equal(S.nthApp(items, 1), null)
})

test("the_tray_comes_before_the_folders", () => {
  const c = dockCfg(["a"], false)
  c.tray.enabled = true
  c.items.show_trash = true
  c.items.folders = [demoFolder()]
  const s = S.newState([])
  S.setTray(s, [{ id: "t", title: "", status: "active", icon: "", has_menu: false, only_menu: false }])
  S.setDrives(s, [gdrive("sdb1")])
  assert.deepEqual(kindsOf(s, c), ["app", sepk, "tray", "folder", "drive", "trash"])
})

test("a_stop_button_sits_beside_the_launcher_only_while_recording", () => {
  const c = dockCfg(["a"], true)
  const s = S.newState([])
  assert.ok(!S.items(s, c).some(i => i.kind === "recording"))

  assert.ok(S.setRecording(s, true))
  assert.ok(!S.setRecording(s, true), "no change, no recompute")
  const items = S.items(s, c)
  const at = items.findIndex(i => i.kind === "recording")
  assert.equal(items[at - 1].kind, "launcher")
  assert.equal(items[at].key, S.RECORDING_KEY)
  assert.equal(items[at].label, "Stop recording")
  assert.equal(items[at].exec, "omarchy-capture-screenrecording --stop-recording")
  assert.equal(items[at].glyph, String.fromCodePoint(0xf0ec2))
  // Not a pin: it cannot be dragged, and a restart does not remember it.
  assert.equal(items[at].pin_index, null)

  assert.ok(S.setRecording(s, false))
  assert.ok(!S.items(s, c).some(i => i.kind === "recording"))
})

test("the_stop_button_leads_when_the_launcher_is_off", () => {
  const s = S.newState([])
  S.setRecording(s, true)
  assert.deepEqual(S.items(s, dockCfg(["a"], false)).map(i => i.kind), ["recording", "app"])
})

test("app_numbers_follow_the_hotkey_order_up_to_nine", () => {
  const items = [{ kind: "launcher", key: "l" }, { kind: "app", key: "a" }, { kind: "separator", key: "-" },
    { kind: "command", key: "cmd:x" }, { kind: "folder", key: "f" }]
  for (let i = 0; i < 9; i++) items.push({ kind: "app", key: "z" + i })
  const n = S.appNumbers(items)
  assert.equal(n.a, 1)
  assert.equal(n["cmd:x"], 2)
  assert.equal(n.z0, 3)
  assert.equal(n.z6, 9)
  assert.equal(n.z7, undefined)
  assert.equal(n.l, undefined)
  assert.equal(n.f, undefined)
  // the same numbers activate presses
  for (const k of Object.keys(n)) assert.equal(S.nthApp(items, n[k] - 1).key, k)
})
