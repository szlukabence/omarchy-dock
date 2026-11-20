.pragma library

// The rows of the settings panel, as the Rust window has them
// (src/ui/settings.rs): their order, copy, ranges and steps, and how a value
// from a control becomes the ops config editing applies. Pure; the QML builds
// the controls from ROWS and never decides a value itself.
//
// A row is {section, label, key: "table.key", control: "dropdown" | "switch" |
// "number" | "slider", options?, min?, max?, step?, tooltip?, dependsOn?}.

var SECTIONS = ["Placement", "Appearance", "Hover", "Items", "Separators"]

var SEPARATOR_NOTE = "Drag a separator on the dock to move it."

function sw(section, label, key) { return { section: section, label: label, key: key, control: "switch" } }
function drop(section, label, key, options, tooltip) {
  var r = { section: section, label: label, key: key, control: "dropdown", options: options }
  if (tooltip) r.tooltip = tooltip
  return r
}
function num(section, label, key, control, min, max, step, tooltip, dependsOn) {
  var r = { section: section, label: label, key: key, control: control, min: min, max: max, step: step }
  if (tooltip) r.tooltip = tooltip
  if (dependsOn) r.dependsOn = dependsOn
  return r
}
function opts(pairs) {
  return pairs.map(function(p) { return { value: p[0], label: p[1] } })
}

var ROWS = [
  drop("Placement", "Position", "dock.position", opts([["bottom", "Bottom"], ["top", "Top"], ["left", "Left"], ["right", "Right"]])),
  drop("Placement", "Auto-hide", "autohide.mode", opts([["never", "Never"], ["intelligent", "Intelligent"], ["always", "Always"]])),
  sw("Placement", "Show for apps that need attention", "autohide.reveal_on_attention"),
  sw("Placement", "Reserve screen space", "dock.reserve_space"),
  sw("Placement", "Replace Omarchy's dock", "dock.replace_omarchy_dock"),

  drop("Appearance", "Style", "theme.style", opts([["omarchy", "Omarchy"], ["glass", "Glass"]]),
    "Omarchy: the theme's own tokens, opaque. Glass: translucent and blurred. Blur needs Hyprland's blur switched on."),
  num("Appearance", "Icon size", "dock.icon_size", "number", 16, 128, 2),
  num("Appearance", "Icon spacing", "dock.spacing", "number", 0, 64, 1, "0 = automatic"),
  sw("Appearance", "Monochrome glyphs", "items.glyph_ui"),

  drop("Hover", "On hover", "magnify.hover", opts([["fill", "Highlight"], ["scale", "Magnify"], ["none", "Nothing"]]),
    "Highlight matches the rest of Omarchy; magnify is the classic dock effect."),
  num("Hover", "Magnification", "magnify.zoom", "slider", 1.05, 2.5, 0.05, undefined, { key: "magnify.hover", equals: "scale" }),
  num("Hover", "Name delay (ms)", "dock.tooltip_delay_ms", "number", 0, 2000, 50),
  sw("Hover", "Window previews", "preview.enabled"),
  num("Hover", "Preview delay (ms)", "preview.delay_ms", "number", 0, 3000, 50, undefined, { key: "preview.enabled", equals: true }),

  sw("Items", "Notification badges", "items.notification_badges"),
  sw("Items", "Show running apps", "items.show_running"),
  sw("Items", "Workspaces", "workspaces.enabled"),
  sw("Items", "Empty workspaces", "workspaces.show_empty"),
  sw("Items", "Hide the bar's workspaces", "workspaces.hide_bar_workspaces"),
  sw("Items", "Scratchpad", "workspaces.scratchpad"),
  sw("Items", "System tray", "tray.enabled"),
  sw("Items", "Show Trash", "items.show_trash"),
  sw("Items", "Show removable drives", "items.show_drives"),
  sw("Items", "Pulse apps that need attention", "items.urgent_pulse"),
]

function lookup(cfg, key) {
  var p = key.split(".")
  return cfg[p[0]][p[1]]
}

// What the control shows for the config's current value.
function valueOf(row, cfg) {
  var v = lookup(cfg, row.key)
  if (row.key === "dock.spacing") return v === null ? 0 : v
  if (row.key === "magnify.zoom") return Math.max(v, row.min)
  return v
}

function decimalsOf(step) {
  var s = String(step)
  var i = s.indexOf(".")
  return i < 0 ? 0 : s.length - i - 1
}

// The ops one control change makes. A number is clamped to the row's range
// and rounded to its step (so 1.1500000000000001 is 1.15); a value the row
// cannot hold gives no ops.
function opsFor(row, value) {
  var p = row.key.split(".")
  if (row.control === "switch") {
    return typeof value === "boolean" ? [{ path: p, set: value }] : []
  }
  if (row.control === "dropdown") {
    var known = row.options.some(function(o) { return o.value === value })
    if (!known) return []
    if (row.key === "magnify.hover") {
      // `enabled` gates hover reactions as a whole and the mode says which
      // one; one write keeps them in step.
      return [{ path: p, set: value }, { path: ["magnify", "enabled"], set: value !== "none" }]
    }
    return [{ path: p, set: value }]
  }
  if (typeof value !== "number" || !isFinite(value)) return []
  var v = Math.min(Math.max(value, row.min), row.max)
  v = Number((Math.round(v / row.step) * row.step).toFixed(decimalsOf(row.step)))
  v = Math.min(Math.max(v, row.min), row.max)
  if (row.key === "dock.spacing") {
    // 0 means automatic, which is the key being absent.
    return v <= 0 ? [{ path: p, unset: true }] : [{ path: p, set: v, type: "float", step: row.step, min: row.min, max: row.max }]
  }
  var isFloat = row.key === "dock.icon_size" || row.key === "magnify.zoom"
  var op = { path: p, set: v, type: isFloat ? "float" : "int", min: row.min, max: row.max }
  if (isFloat) op.step = row.step
  return [op]
}

// Whether the row's control is live: Magnification only for Magnify, Preview
// delay only with previews on.
function enabledFor(row, cfg) {
  if (!row.dependsOn) return true
  return lookup(cfg, row.dependsOn.key) === row.dependsOn.equals
}

// One switch per [[items.folders]] entry, labelled by name or "Folder".
function folderRows(cfg) {
  return cfg.items.folders.map(function(f, i) {
    return { label: f.name === "" ? "Folder" : f.name, index: i, enabled: f.enabled }
  })
}

function folderOps(index, enabled) {
  return [{ path: ["items", "folders", index, "enabled"], set: enabled === true }]
}

var SEPARATOR = "---"

function isSeparator(s) { return String(s).trim() === SEPARATOR }

// A new list with a divider where it will show, or null for no change.
// Appending would land where the automatic divider goes, so it goes to the
// middle, never next to another one.
function addSeparator(list) {
  var at = Math.floor(list.length / 2)
  function on(i) { return i >= 0 && i < list.length && isSeparator(list[i]) }
  while (at < list.length && (on(at) || (at > 0 && on(at - 1)))) at++
  if (at > 0 && on(at - 1)) return null
  var out = list.slice()
  out.splice(Math.min(at, out.length), 0, SEPARATOR)
  return out
}

// A new list without the last divider, or null when there is none.
function removeLastSeparator(list) {
  for (var i = list.length - 1; i >= 0; i--) {
    if (isSeparator(list[i])) {
      var out = list.slice()
      out.splice(i, 1)
      return out
    }
  }
  return null
}
