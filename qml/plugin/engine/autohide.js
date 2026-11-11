.pragma library

// Auto-hide policy (src/autohide.rs): whether to hide, kept apart from the
// slide that performs it, because the decision is rectangle arithmetic and
// is the part worth testing.
//
// Rect {x, y, w, h} in Hyprland's layout (logical) coordinates.

// Whether two rectangles overlap. Touching edges do not count: a maximised
// window whose edge meets the dock is not covered by it.
function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

// Where the dock's panel sits on `monitor`, from the panel's size (not the
// surface's: its headroom and edge offset are transparent).
function dockRect(cfg, monitor, panelW, panelH) {
  var mx = monitor.x, my = monitor.y
  // Hyprland reports pixels; layout coordinates are logical.
  var mw = monitor.width / monitor.scale
  var mh = monitor.height / monitor.scale
  var off = cfg.dock.edge_offset
  switch (cfg.dock.position) {
  case "top": return { x: mx + (mw - panelW) / 2, y: my + off, w: panelW, h: panelH }
  case "left": return { x: mx + off, y: my + (mh - panelH) / 2, w: panelW, h: panelH }
  case "right": return { x: mx + mw - off - panelW, y: my + (mh - panelH) / 2, w: panelW, h: panelH }
  default: return { x: mx + (mw - panelW) / 2, y: my + mh - off - panelH, w: panelW, h: panelH }
  }
}

// Whether the dock should be hidden. `intelligent` hides only when the
// focused window sits under the dock on this monitor; a background window
// is not something the user is looking at. `shownSpecial` is the special
// workspace shown over this monitor, or null.
function shouldHide(cfg, dock, monitorId, shownSpecial, clients, focused) {
  if (cfg.autohide.mode === "never") return false
  if (cfg.autohide.mode === "always") return true
  var c = focused
  if (!c) return false
  if (c.monitor !== monitorId || !c.mapped || c.hidden) return false
  // A scratchpad shown over the workspace covers the dock like any window;
  // one put away is not on screen, focused or not.
  if (c.workspace.name.indexOf("special") === 0 && shownSpecial !== c.workspace.name) return false
  return overlaps({ x: c.at[0], y: c.at[1], w: c.size[0], h: c.size[1] }, dock)
}
