.pragma library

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
// The glass style comes with sub-project 5.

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

function dockStyle(cfg, tokens) {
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
  var r = radius(cfg, true, tokens)
  return {
    surface: surface,
    radius: r,
    pad: Math.max(tokens.space_popup_padding, 4),
    row_x: Math.max(tokens.space_row_padding_x, 8),
    row_y: Math.max(tokens.space_control_padding_y, 4),
    row_radius: Math.max(r * 0.6, 2),
    menu_w: Math.max(tokens.space_dropdown_width, 190),
    move_w: Math.max(tokens.space_control_height, 24),
    gap: tokens.space_sm,
  }
}

function menuStyle(cfg, tokens) { return popupStyle(cfg, tokens, "menu") }
function previewStyle(cfg, tokens) { return popupStyle(cfg, tokens, "popups") }

// Pixels of glyph per icon pixel. Rust sets 0.62 x the icon as a Pango point
// size, 4/3 px to the point. Tuned against the Rust dock by eye.
var GLYPH_FACTOR = 0.62 * 4 / 3

function glyphPx(icon) { return Math.round(icon * GLYPH_FACTOR) }

// The workspace tile (src/theme/css.rs .dock-workspace): its corner radius
// and its opacity idle, with windows, and current.
function workspaceStyle(dockStyle) {
  return {
    radius: Math.max(dockStyle.radius * 0.6, 2),
    idle_opacity: 0.35,
    occupied_opacity: 0.75,
    current_opacity: 1,
  }
}
