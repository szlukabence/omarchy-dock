.pragma library
.import "config.js" as Config
.import "geometry.js" as Geometry

// Fitting the dock to its monitor, choosing the monitor, and following the
// shell's scale (src/app.rs: effective, fitted, fit_to, choose_monitor, and
// src/ui/dock.rs: usable_span).

// Smallest the dock shrinks to, as a fraction of its configured size.
var MIN_FIT = 0.75

function copyConfig(cfg) { return JSON.parse(JSON.stringify(cfg)) }

// cfg with the shell's scale applied to the sizes the user configured, as
// the bar and the menu follow `omarchy display text size`. `factor` is
// spacing.scale × fontScale. A nonsensical factor, or one of about 1,
// changes nothing.
function effective(cfg, factor) {
  if (!cfg.theme.follow_shell_scale) return cfg
  if (!isFinite(factor) || factor < 0.25 || factor > 4 || Math.abs(factor - 1) < 0.005) return cfg
  var out = copyConfig(cfg)
  Config.scaleGeometry(out, factor)
  out.dock.edge_offset = Math.round(out.dock.edge_offset * factor)
  return out
}

// The monitor's length along the dock's axis, less what Hyprland reserves
// there (reserved = [left, top, right, bottom]).
function usableSpan(width, height, reserved, vertical) {
  var r = reserved || [0, 0, 0, 0]
  var full = vertical ? height : width
  var taken = vertical ? (r[1] || 0) + (r[3] || 0) : (r[0] || 0) + (r[2] || 0)
  return Math.max(full - taken, 0)
}

function lengthOf(cfg, kinds) {
  var g = Geometry.computeGeometry(cfg, kinds)
  return Geometry.isVertical(cfg.dock.position) ? g.window_h : g.window_w
}

// cfg shrunk just enough to fit `room` px along its axis: never below
// MIN_FIT of its size and never grown. Dividers keep their width, so the
// factor is refined against the real geometry a few times.
function fitTo(cfg, kinds, room) {
  var natural = lengthOf(cfg, kinds)
  if (room <= 0 || natural <= room) return cfg
  var f = 1
  var fitted = copyConfig(cfg)
  for (var i = 0; i < 4; i++) {
    var len = lengthOf(fitted, kinds)
    if (len <= room || f <= MIN_FIT) break
    f = Math.max(f * room / len, MIN_FIT)
    fitted = copyConfig(cfg)
    Config.scaleGeometry(fitted, f)
  }
  return fitted
}

// cfg as a dock on a monitor with `span` usable px uses it, keeping the
// edge offset (at least 8 px) free at both ends. A null span (monitor not
// known yet) leaves it as it is.
function fitted(cfg, kinds, span) {
  if (span === null || span === undefined) return cfg
  var margin = Math.max(cfg.dock.edge_offset, 8)
  return fitTo(cfg, kinds, span - 2 * margin)
}

// Which of `connectors` a single dock goes on. `focused` follows focus,
// falling back to the primary, then the first; `primary` uses the
// configured output, falling back to the first.
function chooseMonitor(mode, primary, focused, connectors) {
  function find(name) { var i = connectors.indexOf(name); return i >= 0 ? i : null }
  var p = primary !== "" ? find(primary) : null
  if (mode === "focused") {
    var f = focused !== null && focused !== undefined ? find(focused) : null
    if (f !== null) return f
  }
  return p !== null ? p : 0
}

// The layer-shell exclusion for a dock: always "normal", so it is placed
// beside the bar and any other panel that reserves an edge, as the Rust dock
// is (exclusive zone 0, not -1). It reserves room itself only when asked:
// up to the far side of its panel.
function exclusionFor(cfg, g) {
  return { mode: "normal", zone: cfg.dock.reserve_space ? Math.ceil(Geometry.reach(g)) : 0 }
}
