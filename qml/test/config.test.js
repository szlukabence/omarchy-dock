const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const C = loadEngine("config.js")

function parsed(text) {
  const r = C.parseConfig(text)
  assert.equal(r.ok, true, r.error)
  return r.cfg
}

test("expands_bare_tilde_as_well_as_tilde_slash", () => {
  const home = "/home/someone"
  assert.equal(C.expandTilde("~", home), home)
  assert.equal(C.expandTilde("~/Downloads", home), home + "/Downloads")
  // Only a leading ~ is special; a path containing one is left alone.
  assert.equal(C.expandTilde("/tmp/~x", home), "/tmp/~x")
})

test("drives_are_shown_unless_turned_off", () => {
  assert.ok(C.defaults().items.show_drives)
  // A config written before the setting existed keeps them on.
  assert.ok(parsed("[items]\nshow_trash = false\n").items.show_drives)
  assert.ok(!parsed("[items]\nshow_drives = false\n").items.show_drives)
})

test("a_hidden_dock_stays_hidden_for_attention_unless_asked", () => {
  assert.ok(!C.defaults().autohide.reveal_on_attention)
  assert.ok(parsed("[autohide]\nreveal_on_attention = true\n").autohide.reveal_on_attention)
})

test("urgent_apps_pulse_unless_turned_off", () => {
  assert.ok(C.defaults().items.urgent_pulse)
  assert.ok(parsed("[items]\nshow_trash = false\n").items.urgent_pulse)
  assert.ok(!parsed("[items]\nurgent_pulse = false\n").items.urgent_pulse)
})

test("the_defaults_match_the_rust_dock", () => {
  assert.deepEqual(C.defaults(), {
    dock: { position: "bottom", edge_offset: 12, icon_size: 48, padding_x: 16, padding_y: 10,
      spacing: null, radius: 22, reserve_space: false, replace_omarchy_dock: true, tooltip_delay_ms: 400 },
    magnify: { enabled: true, hover: "fill", zoom: 1.45, lift: 6, stiffness: 460, damping_ratio: 0.82 },
    autohide: { mode: "intelligent", reveal_delay_ms: 160, hide_delay_ms: 500, trigger_px: 2, slide_ms: 220,
      hide_on_fullscreen: true, hide_while_recording: true, reveal_on_attention: false },
    theme: { follow_omarchy: true, style: "omarchy", follow_shell_scale: true, radius: null, opacity: 0.55,
      user_css: "~/.config/omarchy-dock/style.css", icon_theme: "", icon_paths: [] },
    launcher: { enabled: true, icon: "omarchy", command: "" },
    monitors: { mode: "all", primary: "" },
    items: { pinned: [], folders: [], show_trash: true, show_drives: true, urgent_pulse: true, commands: [],
      show_running: true, glyph_ui: true, media_controls: true, notification_badges: false },
    workspaces: { enabled: false, show_empty: true, persistent: 5, hide_bar_workspaces: false, scratchpad: false },
    tray: { enabled: false, show_passive: true },
    preview: { enabled: true, delay_ms: 600, width: 220 },
  })
})

test("unknown_keys_are_ignored", () => {
  const cfg = parsed("future = 1\n[dock]\nicon_size = 40\nnew_thing = \"x\"\n[someday]\na = 1\n")
  assert.equal(cfg.dock.icon_size, 40)
  assert.equal(cfg.dock.new_thing, undefined)
  assert.equal(cfg.someday, undefined)
})

test("a_wrong_type_fails_the_whole_parse", () => {
  assert.equal(C.parseConfig("[dock]\nicon_size = \"big\"\n").ok, false)
  assert.equal(C.parseConfig("[autohide]\nhide_delay_ms = -1\n").ok, false)
  assert.equal(C.parseConfig("dock = 5\n").ok, false)
  assert.equal(C.parseConfig("[items]\npinned = [\"a\", 2]\n").ok, false)
  // A command tile needs its id, label and command; a folder its path and name.
  assert.equal(C.parseConfig("[[items.commands]]\nid = \"x\"\nlabel = \"X\"\n").ok, false)
  assert.equal(C.parseConfig("[[items.folders]]\npath = \"~\"\n").ok, false)
})

test("a_float_setting_takes_a_whole_number", () => {
  assert.equal(parsed("[dock]\nicon_size = 40\n").dock.icon_size, 40)
})

test("items_take_their_element_defaults", () => {
  const cfg = parsed("[[items.folders]]\npath = \"~\"\nname = \"Home\"\n[[items.commands]]\nid = \"t\"\nlabel = \"T\"\ncommand = \"true\"\n")
  assert.deepEqual(cfg.items.folders, [{ path: "~", name: "Home", icon: "", enabled: true }])
  assert.deepEqual(cfg.items.commands, [{ id: "t", label: "T", glyph: "", command: "true" }])
})

test("a_bad_config_reports_its_line", () => {
  const r = C.parseConfig("[dock]\nicon_size = 40\nposition = \"\"\"x\"\"\"\n")
  assert.equal(r.ok, false)
  assert.equal(r.line, 3)
  assert.match(r.error, /line 3/)
})

test("a_missing_file_gives_the_defaults_and_writes_nothing", () => {
  assert.deepEqual(C.parseConfig(null), { ok: true, cfg: C.defaults() })
})

test("enum_values_are_lowercase_like_the_file", () => {
  assert.equal(parsed("[dock]\nposition = \"left\"\n").dock.position, "left")
  assert.equal(C.parseConfig("[dock]\nposition = \"sideways\"\n").ok, false)
  assert.equal(C.parseConfig("[dock]\nposition = \"Left\"\n").ok, false)
})

test("the_automatic_spacing_follows_the_zoom", () => {
  const cfg = C.defaults()
  assert.ok(Math.abs(C.spacing(cfg) - 23.6) < 1e-9)
  cfg.magnify.enabled = false
  assert.equal(C.spacing(cfg), 12)
  cfg.dock.spacing = 5
  assert.equal(C.spacing(cfg), 5)
})

test("headroom_leaves_room_for_the_zoom_and_the_label", () => {
  const cfg = C.defaults()
  assert.ok(Math.abs(C.headroom(cfg) - (0.45 * 48 + 6 + 4 + 26)) < 1e-9)
  cfg.magnify.enabled = false
  assert.equal(C.headroom(cfg), 26)
})

test("scaling_the_geometry_scales_every_size_and_the_lift", () => {
  const cfg = C.defaults()
  cfg.dock.spacing = 10
  C.scaleGeometry(cfg, 2)
  assert.deepEqual([cfg.dock.icon_size, cfg.dock.padding_x, cfg.dock.padding_y, cfg.dock.spacing, cfg.dock.radius, cfg.magnify.lift],
    [96, 32, 20, 20, 44, 12])
})

test("the_launcher_runs_the_omarchy_menu_by_default", () => {
  const c = C.defaults()
  assert.equal(C.launcherCommand(c), "omarchy-menu toggle")
  c.launcher.command = "   "
  assert.equal(C.launcherCommand(c), "omarchy-menu toggle")
  c.launcher.command = " walker "
  assert.equal(C.launcherCommand(c), "walker")
})

test("trailing_slashes_are_stripped_but_the_root_stays", () => {
  assert.equal(C.stripSlashes("/home/u/Downloads/"), "/home/u/Downloads")
  assert.equal(C.stripSlashes("/home/u//"), "/home/u")
  assert.equal(C.stripSlashes("/"), "/")
  assert.equal(C.stripSlashes("///"), "/")
  assert.equal(C.stripSlashes("/a/b"), "/a/b")
  assert.equal(C.stripSlashes(""), "")
})

test("badges_are_off_unless_asked_for", () => {
  assert.equal(C.defaults().items.notification_badges, false)
})
