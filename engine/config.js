.pragma library
.import "toml.js" as Toml

// The dock's configuration, read from ~/.config/omarchy-dock/config.toml.
//
// The same file and the same rules as the Rust dock (src/config/mod.rs):
// every key is optional and falls back to its default, unknown keys and
// sections are ignored, and a known key holding the wrong type fails the
// whole file, as serde does. Field names stay snake_case, as in the file.
//
// This module only reads. The QML dock never writes the config, and never
// creates one when it is missing.

// One description per setting: its type, and for an enum its values.
//   bool, string, float, int (signed), uint (unsigned), optfloat (absent =
//   null), strings (array of strings), enum, folders, commands.
var SCHEMA = {
  dock: {
    position: { type: "enum", values: ["bottom", "top", "left", "right"] },
    edge_offset: { type: "int" },
    icon_size: { type: "float" },
    padding_x: { type: "float" },
    padding_y: { type: "float" },
    spacing: { type: "optfloat" },
    radius: { type: "float" },
    reserve_space: { type: "bool" },
    replace_omarchy_dock: { type: "bool" },
    tooltip_delay_ms: { type: "uint" },
  },
  magnify: {
    enabled: { type: "bool" },
    hover: { type: "enum", values: ["scale", "fill", "none"] },
    zoom: { type: "float" },
    lift: { type: "float" },
    stiffness: { type: "float" },
    damping_ratio: { type: "float" },
  },
  autohide: {
    mode: { type: "enum", values: ["never", "always", "intelligent"] },
    reveal_delay_ms: { type: "uint" },
    hide_delay_ms: { type: "uint" },
    trigger_px: { type: "int" },
    slide_ms: { type: "uint" },
    hide_on_fullscreen: { type: "bool" },
    hide_while_recording: { type: "bool" },
    reveal_on_attention: { type: "bool" },
  },
  theme: {
    follow_omarchy: { type: "bool" },
    style: { type: "enum", values: ["omarchy", "glass"] },
    follow_shell_scale: { type: "bool" },
    radius: { type: "optfloat" },
    opacity: { type: "float" },
    user_css: { type: "string" },
    icon_theme: { type: "string" },
    icon_paths: { type: "strings" },
  },
  launcher: {
    enabled: { type: "bool" },
    icon: { type: "string" },
    command: { type: "string" },
  },
  monitors: {
    mode: { type: "enum", values: ["all", "primary", "focused"] },
    primary: { type: "string" },
  },
  items: {
    pinned: { type: "strings" },
    folders: { type: "folders" },
    show_trash: { type: "bool" },
    show_drives: { type: "bool" },
    urgent_pulse: { type: "bool" },
    commands: { type: "commands" },
    show_running: { type: "bool" },
    glyph_ui: { type: "bool" },
    media_controls: { type: "bool" },
    notification_badges: { type: "bool" },
  },
  workspaces: {
    enabled: { type: "bool" },
    show_empty: { type: "bool" },
    persistent: { type: "uint" },
    hide_bar_workspaces: { type: "bool" },
    scratchpad: { type: "bool" },
  },
  tray: {
    enabled: { type: "bool" },
    show_passive: { type: "bool" },
  },
  preview: {
    enabled: { type: "bool" },
    delay_ms: { type: "uint" },
    width: { type: "float" },
  },
}

// Fields of a [[items.folders]] and a [[items.commands]] entry. A field
// with a default may be left out; one without must be given.
var FOLDER = {
  path: { type: "string" },
  name: { type: "string" },
  icon: { type: "string", default: "" },
  enabled: { type: "bool", default: true },
}
var COMMAND = {
  id: { type: "string" },
  label: { type: "string" },
  glyph: { type: "string", default: "" },
  command: { type: "string" },
}

// The Rust dock's defaults (impl Default for each section in
// src/config/mod.rs). `user_css` is ~/.config/omarchy-dock/style.css, kept
// in its ~ form like every other path here; expandTilde resolves it.
function defaults() {
  return {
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
  }
}

// The command the launcher runs: the configured one, or Omarchy's menu.
var DEFAULT_LAUNCHER_COMMAND = "omarchy-menu toggle"

function launcherCommand(cfg) {
  var c = String(cfg.launcher.command).trim()
  return c === "" ? DEFAULT_LAUNCHER_COMMAND : c
}

// Expands a leading ~ against `home`: a bare ~ as well as ~/…, as the Rust
// dock's expand_tilde does. A ~ anywhere else is left alone.
function expandTilde(path, home) {
  var p = String(path)
  if (p === "~") return home
  if (p.indexOf("~/") === 0) return home + p.slice(1)
  return p
}

// A path without trailing slashes; "/" itself stays.
function stripSlashes(path) {
  var p = String(path)
  while (p.length > 1 && p.charAt(p.length - 1) === "/") p = p.slice(0, -1)
  return p
}

function isTable(v) { return v !== null && typeof v === "object" && !Array.isArray(v) }

// Checks one value against its description, returning it (copied where it
// is an array or table) or throwing a message naming the key.
function checked(name, desc, v) {
  function bad(what) { throw name + ": expected " + what + ", found " + JSON.stringify(v) }
  switch (desc.type) {
  case "bool":
    if (typeof v !== "boolean") bad("true or false")
    return v
  case "string":
    if (typeof v !== "string") bad("a string")
    return v
  case "float":
  case "optfloat":
    if (typeof v !== "number") bad("a number")
    return v
  case "int":
    if (typeof v !== "number" || !Number.isInteger(v)) bad("a whole number")
    return v
  case "uint":
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) bad("a whole number of 0 or more")
    return v
  case "enum":
    if (typeof v !== "string" || desc.values.indexOf(v) < 0) bad("one of " + desc.values.join(", "))
    return v
  case "strings":
    if (!Array.isArray(v) || !v.every(function(s) { return typeof s === "string" })) bad("a list of strings")
    return v.slice()
  case "folders":
    if (!Array.isArray(v)) bad("a list of folders")
    return v.map(function(e, i) { return record(name + "[" + i + "]", FOLDER, e) })
  case "commands":
    if (!Array.isArray(v)) bad("a list of commands")
    return v.map(function(e, i) { return record(name + "[" + i + "]", COMMAND, e) })
  }
  throw name + ": unknown setting type " + desc.type
}

// One [[items.folders]] or [[items.commands]] entry.
function record(name, fields, v) {
  if (!isTable(v)) throw name + ": expected a table"
  var out = {}
  for (var key in fields) {
    var desc = fields[key]
    if (v[key] === undefined) {
      if (desc.default === undefined) throw name + ": missing " + key
      out[key] = desc.default
    } else {
      out[key] = checked(name + "." + key, desc, v[key])
    }
  }
  return out
}

// Checks one op of a config edit before it reaches the editor. Returns null
// when it may be written, or a reason that names the key. The type and the
// enum values come from SCHEMA (or the folder fields); the op's own min and
// max, when it has them, bound a number.
function validateOp(op) {
  if (!op || typeof op !== "object" || !Array.isArray(op.path)) return "an unknown setting was asked for"
  var p = op.path
  var name, desc
  if (p.length === 2 && typeof p[0] === "string" && typeof p[1] === "string") {
    name = p[0] + "." + p[1]
    desc = SCHEMA.hasOwnProperty(p[0]) && SCHEMA[p[0]].hasOwnProperty(p[1]) ? SCHEMA[p[0]][p[1]] : null
  } else if (p.length === 4 && p[0] === "items" && p[1] === "folders" && p[2] >= 0 && Math.floor(p[2]) === p[2] && typeof p[3] === "string") {
    name = "items.folders[" + p[2] + "]." + p[3]
    desc = FOLDER.hasOwnProperty(p[3]) ? FOLDER[p[3]] : null
  } else {
    return "an unknown setting was asked for"
  }
  if (!desc) return name + " is not a setting the dock has"
  if (op.unset) return null
  if (op.set === undefined) return name + ": no value was given"
  try {
    checked(name, desc, op.set)
  } catch (message) {
    if (typeof message !== "string") throw message
    return message
  }
  if (typeof op.set === "number") {
    if (!isFinite(op.set)) return name + ": expected a finite number"
    if (typeof op.min === "number" && op.set < op.min) return name + ": " + op.set + " is below " + op.min
    if (typeof op.max === "number" && op.set > op.max) return name + ": " + op.set + " is above " + op.max
  }
  return null
}

// Builds a config from config.toml's text, or from null when there is no
// file. Returns {ok: true, cfg} or {ok: false, error, line}, where line is
// the TOML line for a syntax error and null for a setting of the wrong type.
function parseConfig(text) {
  var cfg = defaults()
  if (text === null || text === undefined) return { ok: true, cfg: cfg }
  var doc
  try {
    doc = Toml.parseToml(text)
  } catch (e) {
    if (e && e.line !== undefined) return { ok: false, error: e.message, line: e.line }
    throw e
  }
  try {
    for (var section in SCHEMA) {
      var given = doc[section]
      if (given === undefined) continue
      if (!isTable(given)) throw section + ": expected a table"
      for (var key in SCHEMA[section]) {
        if (given[key] === undefined) continue
        cfg[section][key] = checked(section + "." + key, SCHEMA[section][key], given[key])
      }
    }
  } catch (message) {
    if (typeof message !== "string") throw message
    return { ok: false, error: message, line: null }
  }
  return { ok: true, cfg: cfg }
}

// Like parseConfig, but a known key holding the wrong type or an unknown enum
// value falls back to its default instead of failing the file, so an editor
// can repair it. Returns {ok: true, cfg, invalid: ["dock.position", ...]} (also
// as a non-enumerable cfg.invalid), or {ok: false, error, line} when the text
// is not TOML.
function parseLenient(text) {
  var cfg = defaults()
  var invalid = []
  if (text !== null && text !== undefined) {
    var doc
    try {
      doc = Toml.parseToml(text)
    } catch (e) {
      if (e && e.line !== undefined) return { ok: false, error: e.message, line: e.line }
      throw e
    }
    for (var section in SCHEMA) {
      var given = doc[section]
      if (given === undefined) continue
      if (!isTable(given)) { invalid.push(section); continue }
      for (var key in SCHEMA[section]) {
        if (given[key] === undefined) continue
        try {
          cfg[section][key] = checked(section + "." + key, SCHEMA[section][key], given[key])
        } catch (message) {
          if (typeof message !== "string") throw message
          invalid.push(section + "." + key)
        }
      }
    }
  }
  Object.defineProperty(cfg, "invalid", { value: invalid, enumerable: false })
  return { ok: true, cfg: cfg, invalid: invalid }
}

// ── derived sizes (impl Config in src/config/mod.rs) ──────────────────────

// Room a hovered icon's name label takes above the panel.
var LABEL_BAND = 26

// The gap between icons: as configured, or enough to keep magnified icons
// from overlapping.
function spacing(cfg) {
  if (cfg.dock.spacing !== null) return cfg.dock.spacing
  if (!cfg.magnify.enabled) return 12
  return Math.max((cfg.magnify.zoom - 1) * cfg.dock.icon_size, 10) + 2
}

// Headroom beyond the panel: room for a magnified icon to grow into, plus
// the name label above it.
function headroom(cfg) {
  var zoom = cfg.magnify.enabled
    ? (cfg.magnify.zoom - 1) * cfg.dock.icon_size + cfg.magnify.lift + 4
    : 0
  return zoom + LABEL_BAND
}

// Scales every configured size by f, in place. The lift is a distance too,
// so it tracks the icon size.
function scaleGeometry(cfg, f) {
  cfg.dock.icon_size *= f
  cfg.dock.padding_x *= f
  cfg.dock.padding_y *= f
  if (cfg.dock.spacing !== null) cfg.dock.spacing *= f
  cfg.dock.radius *= f
  cfg.magnify.lift *= f
}
