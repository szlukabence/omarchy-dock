.pragma library
.import "rings.js" as Rings

// How the dock draws itself in Omarchy's style (src/theme/css.rs, style =
// "omarchy"): like the shell draws its own popups, bordered like the windows
// beside it.
//
// Most of what the Rust dock computes by hand, the shell's own Style and
// Color singletons already give: popup colours with the theme's alpha
// composed in, the control fills, the font sizes derived from base-size.
// What is left here are the dock's own decisions, over plain tokens the QML
// side reads from qs.Commons:
//   corner_radius        Style.cornerRadius (Hyprland's rounding), or null
//   window_border_width  Hyprland's general:border_size, or null if unknown
//   popups_border_width, popups_border_alpha
//   hover_border_width, hover_border_alpha
//   hover_fill, selected_fill        Style.hoverFill / selectedFill
//   font_caption, font_body          Style.font.caption / body
//   space_xs                         Style.spacing.xs
//   palette_background, palette_foreground, palette_accent   "#rrggbb" (glass)
//   popups_background, popups_text, popups_border             Omarchy colours
//   tooltip_background, tooltip_text, tooltip_border          as passed
//   tooltip_border_width             Style.normalBorderWidth
// The glass style (theme.style = "glass", src/theme/css.rs) draws the panel
// from the palette at theme.opacity with a hairline and a drop shadow, and
// asks for blur behind it. A colour composed here is a Qt "#aarrggbb" string.

// The radius for the style: an explicit theme.radius wins; Omarchy's style
// mirrors Hyprland's rounding (6 when unknown) as every shell surface does;
// glass uses dock.radius.
function radius(cfg, omarchy, tokens) {
  if (cfg.theme.radius !== null) return cfg.theme.radius
  if (omarchy) return tokens.corner_radius !== null && tokens.corner_radius !== undefined ? tokens.corner_radius : 6
  return cfg.dock.radius
}

// A border's drawn width, or null for none. Only an explicit zero width or
// a fully transparent colour means none: a theme asking for a hairline
// thinner than a pixel gets one pixel.
function borderWidth(alpha, width) {
  if (alpha <= 0 || width <= 0) return null
  return Math.round(Math.max(width, 1))
}

function hex6(hex) {
  var s = String(hex).replace("#", "")
  return s.slice(-6).toLowerCase()
}

// "#aarrggbb" from "#rrggbb" or "#aarrggbb" (any case) and an alpha 0..1.
function argb(hex, alpha) {
  var a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
  return "#" + (a < 16 ? "0" : "") + a.toString(16) + hex6(hex)
}

function isDark(background) { return Rings.luminance("#" + hex6(background)) < 0.5 }

// css.rs hairline_color: white on dark, else the background 35% toward black.
function hairlineColor(dark, background) {
  if (dark) return "#ffffff"
  var s = hex6(background), out = "#"
  for (var i = 0; i < 6; i += 2) {
    var v = Math.round(parseInt(s.slice(i, i + 2), 16) * 0.65)
    out += (v < 16 ? "0" : "") + v.toString(16)
  }
  return out
}

function glassOpacity(cfg) {
  var o = cfg.theme.opacity
  if (typeof o !== "number" || isNaN(o)) return 0.55
  return Math.max(0, Math.min(1, o))
}

function dockStyle(cfg, tokens) {
  if (cfg.theme.style === "glass") return glassDockStyle(cfg, tokens)
  var r = radius(cfg, true, tokens)
  var panelWidth = tokens.window_border_width !== null && tokens.window_border_width !== undefined
    ? tokens.window_border_width : tokens.popups_border_width
  return {
    radius: r,
    plate_radius: Math.max(r * 0.6, 2),
    row_radius: Math.max(r * 0.6, 2),
    tip_radius: Math.max(r * 0.6, 2),
    badge_radius: Math.max(r * 0.4, 2),
    badge_pad: Math.max(tokens.space_xs, 3),
    panel_border_width: borderWidth(tokens.popups_border_alpha, panelWidth),
    plate_border_width: borderWidth(tokens.hover_border_alpha, tokens.hover_border_width),
    // null: the panel uses the theme's popup background as the shell
    // composes it, alpha included; theme.opacity is for glass.
    background_alpha: null,
    // An Omarchy surface has no drop shadow anywhere else, so none here.
    shadow: false,
    hover_fill: tokens.hover_fill,
    selected_fill: tokens.selected_fill,
    caption: tokens.font_caption,
    body: tokens.font_body,
    glass: false,
    blur: false,
    panel_background: tokens.popups_background,
    panel_text: tokens.popups_text,
    panel_border_color: tokens.popups_border,
    tip_background: tokens.tooltip_background,
    tip_text: tokens.tooltip_text,
    tip_border_color: tokens.tooltip_border,
    tip_border_width: tokens.tooltip_border_width,
  }
}

function glassDockStyle(cfg, tokens) {
  var bg = tokens.palette_background || "#101315"
  var fg = tokens.palette_foreground || "#cacccc"
  var dark = isDark(bg)
  var op = glassOpacity(cfg)
  var hair = argb(hairlineColor(dark, bg), 1)
  return {
    radius: radius(cfg, false, tokens),
    plate_radius: 10,
    row_radius: 7,
    tip_radius: 7,
    badge_radius: 9,
    badge_pad: Math.max(tokens.space_xs, 3),
    panel_border_width: 1,
    plate_border_width: null,
    background_alpha: op,
    shadow: { y: 8, blur: 28, color: argb("#000000", dark ? 0.45 : 0.20) },
    hover_fill: tokens.hover_fill,
    selected_fill: tokens.selected_fill,
    caption: tokens.font_caption,
    body: tokens.font_body,
    glass: true,
    blur: true,
    panel_background: argb(bg, op),
    panel_text: argb(fg, 1),
    panel_border_color: hair,
    tip_background: argb(bg, Math.min(op + 0.32, 0.96)),
    tip_text: argb(fg, 1),
    tip_border_color: hair,
    tip_border_width: 1,
  }
}

// The sizes of the window menu and the preview strip (src/theme/css.rs
// menu rules), from the shell's spacing tokens with the Rust floors:
//   space_sm, space_dropdown_width, space_control_height, space_popup_padding,
//   space_row_padding_x, space_control_padding_y
// `surface` names the colour set: the menu is drawn from the shell's menu
// colours, the strip from its popup colours (as Omarchy draws a dock's
// popups).
function popupStyle(cfg, tokens, surface) {
  var glass = cfg.theme.style === "glass"
  var r = radius(cfg, !glass, tokens)
  var out = {
    surface: glass ? "menu" : surface,
    glass: glass,
    // The dock's tooltip style, for the tooltips a popup shows itself.
    tip: dockStyle(cfg, tokens),
    radius: r,
    pad: Math.max(tokens.space_popup_padding, 4),
    row_x: Math.max(tokens.space_row_padding_x, 8),
    row_y: Math.max(tokens.space_control_padding_y, 4),
    row_radius: glass ? 7 : Math.max(r * 0.6, 2),
    menu_w: Math.max(tokens.space_dropdown_width, 190),
    move_w: Math.max(tokens.space_control_height, 24),
    gap: tokens.space_sm,
  }
  if (glass) {
    var d = glassDockStyle(cfg, tokens)
    out.surface_background = d.panel_background
    out.surface_text = d.panel_text
    out.surface_border_color = d.panel_border_color
    out.surface_border_width = 1
    out.selected_fill = argb(tokens.palette_accent || "#cacccc", 0.28)
    out.selected_border_color = null
    out.selected_border_width = null
  } else {
    var menu = surface === "menu"
    out.surface_background = menu ? tokens.menu_background : tokens.popups_background
    out.surface_text = menu ? tokens.menu_text : tokens.popups_text
    out.surface_border_color = menu ? tokens.menu_border : tokens.popups_border
    out.surface_border_width = tokens.popups_border_width
    out.selected_fill = tokens.menu_selected_background
    out.selected_border_color = tokens.menu_selected_border
    out.selected_border_width = borderWidth(tokens.menu_selected_border_alpha, tokens.popups_border_width)
  }
  return out
}

function menuStyle(cfg, tokens) { return popupStyle(cfg, tokens, "menu") }
function previewStyle(cfg, tokens) { return popupStyle(cfg, tokens, "popups") }

// The folder stack's rows are a notch tighter than the menu's in glass.
function stackStyle(cfg, tokens) {
  var s = popupStyle(cfg, tokens, "menu")
  if (s.glass) s.row_radius = 6
  return s
}

// Which of the dock's own surfaces to ask the compositor to blur behind:
// the panel always, then each popup that is shown. `open` is
// { list, move, stack, strip, tip } booleans. Nothing unless the style blurs.
function blurTargets(style, open) {
  if (!style.blur) return []
  var out = ["panel"], names = ["list", "move", "stack", "strip", "tip"]
  for (var i = 0; i < names.length; i++) if (open && open[names[i]]) out.push(names[i])
  return out
}

// Pixels of glyph per icon pixel. Rust sets 0.62 x the icon as a Pango point
// size, 4/3 px to the point. Tuned against the Rust dock by eye.
var GLYPH_FACTOR = 0.62 * 4 / 3

function glyphPx(icon) { return Math.round(icon * GLYPH_FACTOR) }

// The workspace tile (src/theme/css.rs .dock-workspace): its corner radius
// and its opacity idle, with windows, and current.
function workspaceStyle(dockStyle) {
  return {
    radius: dockStyle.glass ? 8 : Math.max(dockStyle.radius * 0.6, 2),
    idle_opacity: 0.35,
    occupied_opacity: 0.75,
    current_opacity: 1,
  }
}
