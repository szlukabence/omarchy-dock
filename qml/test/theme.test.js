const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const T = loadEngine("theme.js")
const C = loadEngine("config.js")

function setup() {
  const cfg = C.defaults()
  cfg.theme.radius = 6
  return cfg
}
function tokens(over) {
  return Object.assign({
    corner_radius: 0, window_border_width: null,
    popups_border_width: 1, popups_border_alpha: 1,
    hover_border_width: 1, hover_border_alpha: 0.25,
    hover_fill: "#14c8ccd4", selected_fill: "#2ec8ccd4",
    font_caption: 10, font_body: 12, space_xs: 3,
    space_sm: 4, space_dropdown_width: 240, space_control_height: 28,
    space_popup_padding: 6, space_row_padding_x: 12, space_control_padding_y: 6,
  }, over || {})
}

test("the_panel_border_is_as_thick_as_the_windows_border", () => {
  const cfg = setup()
  assert.equal(T.dockStyle(cfg, tokens({ popups_border_width: 1, window_border_width: 3 })).panel_border_width, 3)
  // A theme with no window borders gets a dock with none.
  assert.equal(T.dockStyle(cfg, tokens({ window_border_width: 0 })).panel_border_width, null)
  // Without Hyprland to ask, the shell's width stands.
  assert.equal(T.dockStyle(cfg, tokens({ window_border_width: null })).panel_border_width, 1)
})

test("a_zero_width_or_transparent_border_is_omitted_entirely", () => {
  assert.equal(T.borderWidth(1, 0), null)
  assert.equal(T.borderWidth(0, 1), null)
})

test("a_sub_pixel_border_is_still_drawn", () => {
  assert.equal(T.borderWidth(1, 0.4), 1)
})

test("the_omarchy_style_takes_its_opacity_from_the_theme_not_the_config", () => {
  const cfg = setup()
  cfg.theme.opacity = 0.5
  // null: draw the theme's popup background as the shell composes it.
  assert.equal(T.dockStyle(cfg, tokens()).background_alpha, null)
})

test("the_omarchy_style_has_no_drop_shadow", () => {
  assert.equal(T.dockStyle(setup(), tokens()).shadow, false)
})

test("hover_and_selected_fills_come_from_the_control_tokens", () => {
  const s = T.dockStyle(setup(), tokens({ hover_fill: "#14c8ccd4", selected_fill: "#2ec8ccd4" }))
  assert.equal(s.hover_fill, "#14c8ccd4")
  assert.equal(s.selected_fill, "#2ec8ccd4")
})

test("the_shell_scale_drives_the_type_and_spacing_of_dock_surfaces", () => {
  // The shell computes its font sizes from base-size; the dock takes them as
  // they are, so `omarchy display text size` resizes it with the bar.
  const small = T.dockStyle(setup(), tokens({ font_body: 12, font_caption: 10 }))
  const large = T.dockStyle(setup(), tokens({ font_body: 24, font_caption: 20 }))
  assert.deepEqual([small.body, small.caption], [12, 10])
  assert.deepEqual([large.body, large.caption], [24, 20])
})

test("an_explicit_radius_overrides_both_styles", () => {
  const cfg = C.defaults()
  cfg.theme.radius = 17
  assert.equal(T.radius(cfg, true, tokens()), 17)
  assert.equal(T.radius(cfg, false, tokens()), 17)
})

test("the_omarchy_radius_mirrors_hyprlands_rounding", () => {
  const cfg = C.defaults()
  assert.equal(T.radius(cfg, true, tokens({ corner_radius: 8 })), 8)
  assert.equal(T.radius(cfg, true, tokens({ corner_radius: null })), 6)
  assert.equal(T.radius(cfg, false, tokens()), cfg.dock.radius)
})

test("plates_and_badges_round_less_than_the_panel_but_never_square", () => {
  const cfg = C.defaults()
  cfg.theme.radius = 10
  const s = T.dockStyle(cfg, tokens())
  assert.deepEqual([s.radius, s.plate_radius, s.badge_radius], [10, 6, 4])
  cfg.theme.radius = 0
  const z = T.dockStyle(cfg, tokens())
  assert.deepEqual([z.plate_radius, z.badge_radius], [2, 2])
  assert.equal(z.badge_pad, 3)
})

test("the_preview_strip_is_drawn_as_a_popup_not_a_menu", () => {
  const cfg = setup()
  assert.equal(T.previewStyle(cfg, tokens()).surface, "popups")
  assert.equal(T.menuStyle(cfg, tokens()).surface, "menu")
})

test("the_menu_takes_the_shells_spacing_with_floors", () => {
  const cfg = setup()
  const m = T.menuStyle(cfg, tokens())
  assert.deepEqual(
    { radius: m.radius, pad: m.pad, row_x: m.row_x, row_y: m.row_y, menu_w: m.menu_w, move_w: m.move_w, gap: m.gap },
    { radius: 6, pad: 6, row_x: 12, row_y: 6, menu_w: 240, move_w: 28, gap: 4 })
  assert.ok(Math.abs(m.row_radius - 3.6) < 1e-9)
  const tight = T.menuStyle(cfg, tokens({ space_dropdown_width: 100, space_control_height: 10,
    space_popup_padding: 1, space_row_padding_x: 2, space_control_padding_y: 1 }))
  assert.deepEqual([tight.menu_w, tight.move_w, tight.pad, tight.row_x, tight.row_y], [190, 24, 4, 8, 4])
})

test("glyphs_scale_with_the_icon", () => {
  assert.equal(T.glyphPx(48), 40)
  assert.equal(T.glyphPx(0), 0)
})

test("workspace_tiles_round_their_corners_less_than_the_dock", () => {
  assert.deepEqual(T.workspaceStyle({ radius: 10 }),
    { radius: 6, idle_opacity: 0.35, occupied_opacity: 0.75, current_opacity: 1 })
  assert.equal(T.workspaceStyle({ radius: 2 }).radius, 2)
})
