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
