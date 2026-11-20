.pragma library
.import "config.js" as Config

// Dock geometry, derived from config and item kinds (src/ui/geometry.rs).
//
// All four edge positions follow one set of rules: items run along the
// dock's long axis; magnified icons scale about the edge the dock is
// attached to, so they grow away from the screen edge; and the surface
// carries transparent headroom on the inward side for them to grow into.
//
// Geometry: {window_w, window_h, panel_x, panel_y, panel_w, panel_h,
//   slots: [[x, y]], extents: [n], anchor: [x, y], lift_dir: [x, y], pad}

// Thickness of a divider slot along the dock's long axis.
var SEPARATOR_EXTENT = 13
// A workspace tile is a number, not an icon: half an icon wide.
var WORKSPACE_EXTENT_RATIO = 0.5

function isVertical(position) { return position === "left" || position === "right" }

function computeGeometry(cfg, kinds) {
  var icon = cfg.dock.icon_size
  var spacing = Config.spacing(cfg)
  var px = cfg.dock.padding_x
  var py = cfg.dock.padding_y
  var head = Config.headroom(cfg)
  var extents = kinds.map(function(k) {
    if (k === "separator") return SEPARATOR_EXTENT
    if (k === "workspace") return Math.round(icon * WORKSPACE_EXTENT_RATIO)
    return icon
  })
  var count = Math.max(extents.length, 1)
  var run = extents.length === 0 ? icon
    : extents.reduce(function(a, b) { return a + b }, 0) + (count - 1) * spacing
  // The edge offset is transparent padding inside the surface, so the
  // surface always reaches the screen edge and the pointer at the very edge
  // still counts as over it.
  var edge = Math.max(cfg.dock.edge_offset, 0)
  var position = cfg.dock.position
  var slots = []
  var cursor
  if (isVertical(position)) {
    var panelW = icon + px * 2
    var panelH = run + py * 2
    var panelX = position === "left" ? edge : head
    cursor = py
    for (var i = 0; i < extents.length; i++) {
      slots.push([panelX + px, cursor])
      cursor += extents[i] + spacing
    }
    return {
      window_w: panelW + head + edge, window_h: panelH,
      panel_x: panelX, panel_y: 0, panel_w: panelW, panel_h: panelH,
      slots: slots, extents: extents,
      anchor: position === "left" ? [0, icon / 2] : [icon, icon / 2],
      lift_dir: position === "left" ? [1, 0] : [-1, 0],
      pad: 0,
    }
  }
  var pw = run + px * 2
  var ph = icon + py * 2
  var panelY = position === "bottom" ? head : edge
  cursor = px
  for (var j = 0; j < extents.length; j++) {
    slots.push([cursor, panelY + py])
    cursor += extents[j] + spacing
  }
  return {
    window_w: pw, window_h: ph + head + edge,
    panel_x: 0, panel_y: panelY, panel_w: pw, panel_h: ph,
    slots: slots, extents: extents,
    anchor: position === "bottom" ? [icon / 2, icon] : [icon / 2, 0],
    lift_dir: position === "bottom" ? [0, -1] : [0, 1],
    pad: 0,
  }
}

// True when the dock runs horizontally.
function horizontal(g) { return g.lift_dir[0] === 0 }

// Where slot i's running indicator sits: centred on the slot and tucked
// against the screen-edge side of the panel, so it stays put while the icon
// scales. null for a slot that does not exist.
function indicatorAt(g, i, icon, len, thick) {
  if (i < 0 || i >= g.slots.length) return null
  var sx = g.slots[i][0], sy = g.slots[i][1]
  var e = g.extents[i]
  var d = g.lift_dir
  if (d[0] === 0 && d[1] === -1) return [sx + (e - len) / 2, g.panel_y + g.panel_h - thick - 3]
  if (d[0] === 0) return [sx + (e - len) / 2, g.panel_y + 3]
  if (d[0] === -1) return [g.panel_x + g.panel_w - thick - 3, sy + (e - len) / 2]
  return [g.panel_x + 3, sy + (e - len) / 2]
}

// The same layout with `pad` of room at each end of the long axis.
function padded(g, pad) {
  var d = pad - g.pad
  var out = JSON.parse(JSON.stringify(g))
  out.pad = pad
  if (horizontal(g)) {
    out.window_w += 2 * d
    out.panel_x += d
    out.slots.forEach(function(s) { s[0] += d })
  } else {
    out.window_h += 2 * d
    out.panel_y += d
    out.slots.forEach(function(s) { s[1] += d })
  }
  return out
}

// How far out from the screen edge the panel reaches: the edge offset plus
// the panel's depth. The headroom beyond it is transparent.
function reach(g) {
  var d = g.lift_dir
  if (d[0] === 0 && d[1] === -1) return g.window_h - g.panel_y
  if (d[0] === 0) return g.panel_y + g.panel_h
  if (d[0] === -1) return g.window_w - g.panel_x
  return g.panel_x + g.panel_w
}

// Which slot holds a surface-local point, ignoring magnification, or null.
// Only the panel band counts: a growing icon that grew its own hit area too
// would capture the pointer and jitter.
function slotAt(g, x, y, icon) {
  if (x < g.panel_x || x > g.panel_x + g.panel_w || y < g.panel_y || y > g.panel_y + g.panel_h) return null
  for (var i = 0; i < g.slots.length; i++) {
    var sx = g.slots[i][0], sy = g.slots[i][1]
    var e = g.extents[i] !== undefined ? g.extents[i] : icon
    var w = horizontal(g) ? e : icon
    var h = horizontal(g) ? icon : e
    if (x >= sx && x <= sx + w && y >= sy && y <= sy + h) return i
  }
  return null
}
