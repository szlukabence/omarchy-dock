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

function glass(over) { const c = setup(); c.theme.style = "glass"; return Object.assign(c, over || {}) }
const DARK = { palette_background: "#101315", palette_foreground: "#cacccc", palette_accent: "#7aa2f7" }
const LIGHT = { palette_background: "#f2f2f2", palette_foreground: "#202020", palette_accent: "#3366cc" }

test("a_glass_panel_keeps_its_hairline", () => {         // port of css.rs:667
  const s = T.dockStyle(glass(), tokens(Object.assign({ window_border_width: 3 }, DARK)))
  assert.equal(s.panel_border_width, 1)
  assert.equal(s.panel_border_color, "#ffffffff")
})
test("glass_panel_alpha_follows_theme_opacity", () => {
  const c = glass(); c.theme.opacity = 0.55
  assert.equal(T.dockStyle(c, tokens(DARK)).panel_background, "#8c101315")
  c.theme.opacity = 0.3
  assert.equal(T.dockStyle(c, tokens(DARK)).panel_background, "#4d101315")
})
test("glass_opacity_is_clamped_and_defaults_on_nan", () => {
  const c = glass()
  c.theme.opacity = 1.7; assert.equal(T.glassOpacity(c), 1)
  c.theme.opacity = -1;  assert.equal(T.glassOpacity(c), 0)
  c.theme.opacity = NaN; assert.equal(T.glassOpacity(c), 0.55)
  c.theme.opacity = "x"; assert.equal(T.glassOpacity(c), 0.55)
})
test("glass_hairline_and_shadow_follow_dark_or_light", () => {
  assert.equal(T.isDark("#101315"), true); assert.equal(T.isDark("#f2f2f2"), false)
  assert.equal(T.hairlineColor(true, "#101315"), "#ffffff")
  assert.equal(T.hairlineColor(false, "#f2f2f2"), "#9d9d9d")     // 242*0.65 = 157.3
  assert.deepEqual(T.dockStyle(glass(), tokens(DARK)).shadow, { y: 8, blur: 28, color: "#73000000" })
  assert.deepEqual(T.dockStyle(glass(), tokens(LIGHT)).shadow, { y: 8, blur: 28, color: "#33000000" })
  assert.equal(T.dockStyle(glass(), tokens(LIGHT)).panel_border_color, "#ff9d9d9d")
})
test("argb_accepts_rgb_and_argb_input", () => {
  assert.equal(T.argb("#ABCDEF", 1), "#ffabcdef")
  assert.equal(T.argb("#80abcdef", 0.5), "#80abcdef")
  assert.equal(T.argb("#000000", 0), "#00000000")
})
test("glass_panel_takes_the_palette_text_and_dock_radius", () => {
  const c = glass(); c.theme.radius = null
  const s = T.dockStyle(c, tokens(DARK))
  assert.equal(s.panel_text, "#ffcacccc"); assert.equal(s.radius, c.dock.radius)
  assert.equal(s.glass, true)
})
test("the_omarchy_style_passes_the_shells_colours_through", () => {
  const t = tokens({ popups_background: "PB", popups_text: "PT", popups_border: "PBo",
    tooltip_background: "TB", tooltip_text: "TT", tooltip_border: "TBo", tooltip_border_width: 1 })
  const s = T.dockStyle(setup(), t)
  assert.deepEqual([s.glass, s.panel_background, s.panel_text, s.panel_border_color, s.blur],
    [false, "PB", "PT", "PBo", false])
  assert.deepEqual([s.tip_background, s.tip_text, s.tip_border_color], ["TB", "TT", "TBo"])
})
test("glass_panel_radius_is_theme_radius_when_set", () => {
  const c = glass(); c.theme.radius = 17
  assert.equal(T.dockStyle(c, tokens(DARK)).radius, 17)
})

test("glass_tooltip_is_more_opaque_than_the_panel_but_capped", () => {
  const c = glass(); c.theme.opacity = 0.55
  assert.equal(T.dockStyle(c, tokens(DARK)).tip_background, "#de101315")
  c.theme.opacity = 0.8
  assert.equal(T.dockStyle(c, tokens(DARK)).tip_background, "#f5101315")
  c.theme.opacity = 1.7
  assert.equal(T.dockStyle(c, tokens(DARK)).tip_background, "#f5101315")
})
test("glass_radii_are_the_rust_ones", () => {
  const c = glass(), t = tokens(DARK), d = T.dockStyle(c, t)
  assert.deepEqual([d.plate_radius, d.badge_radius, d.tip_radius], [10, 9, 7])
  assert.equal(T.workspaceStyle(d).radius, 8)
  assert.equal(T.menuStyle(c, t).row_radius, 7)
  assert.equal(T.previewStyle(c, t).row_radius, 7)
  assert.equal(T.stackStyle(c, t).row_radius, 6)
})
test("glass_selected_row_is_accent_with_no_border", () => {
  const c = glass(), t = tokens(DARK)
  for (const s of [T.menuStyle(c, t), T.stackStyle(c, t), T.previewStyle(c, t)]) {
    assert.equal(s.selected_fill, "#477aa2f7")
    assert.equal(s.selected_border_width, null)
  }
})
test("the_glass_preview_strip_uses_the_menu_surface", () => {
  const c = glass(), t = tokens(DARK)
  const p = T.previewStyle(c, t)
  assert.equal(p.surface, "menu")
  assert.equal(p.surface_background, T.dockStyle(c, t).panel_background)
  assert.equal(p.surface_border_color, "#ffffffff")
  assert.equal(p.surface_border_width, 1)
})
test("a_popup_gets_a_blur_target_only_while_shown", () => {
  const s = T.dockStyle(glass(), tokens(DARK))
  assert.deepEqual(T.blurTargets(s, {}), ["panel"])
  assert.deepEqual(T.blurTargets(s, { list: true, move: true }), ["panel", "list", "move"])
  assert.deepEqual(T.blurTargets(s, { tip: true, strip: true }), ["panel", "strip", "tip"])
})
test("omarchy_asks_for_no_blur_targets", () => {
  const s = T.dockStyle(setup(), tokens())
  assert.deepEqual(T.blurTargets(s, { list: true, move: true, stack: true, strip: true, tip: true }), [])
})
test("the_omarchy_popups_pass_the_shells_menu_colours_through", () => {
  const t = tokens({ menu_background: "MB", menu_text: "MT", menu_border: "MBo",
    menu_selected_background: "MS", menu_selected_border: "MSB", menu_selected_border_alpha: 1,
    popups_background: "PB", popups_text: "PT", popups_border: "PBo" })
  const m = T.menuStyle(setup(), t)
  assert.deepEqual([m.glass, m.surface_background, m.surface_text, m.surface_border_color],
    [false, "MB", "MT", "MBo"])
  assert.deepEqual([m.selected_fill, m.selected_border_color, m.selected_border_width], ["MS", "MSB", 1])
  const p = T.previewStyle(setup(), t)
  assert.deepEqual([p.surface_background, p.surface_text, p.surface_border_color], ["PB", "PT", "PBo"])
  assert.equal(T.stackStyle(setup(), t).row_radius, m.row_radius)
})

test("a_popups_own_button_tooltips_take_the_dock_tooltip_style", () => {
  const c = glass(), t = tokens(DARK)
  const d = T.dockStyle(c, t)
  for (const s of [T.menuStyle(c, t), T.stackStyle(c, t)]) {
    assert.equal(s.tip.glass, true)
    assert.equal(s.tip.tip_background, d.tip_background)
    assert.equal(s.tip.tip_radius, 7)
  }
  assert.equal(T.menuStyle(setup(), tokens()).tip.glass, false)
})
