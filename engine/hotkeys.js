.pragma library
.import "blocks.js" as Blocks

// The dock-app keys (Super+Ctrl+Alt+1…9 by default) and the Apps shortcut:
// the block in bindings.lua, the chord rules and the conflict check. The
// markers are the Rust dock's, so one block serves whichever dock runs. Port
// of src/integrate.rs:848-1076.

var KEYS_BEGIN = "-- >>> omarchy-dock keys — managed block, edits are overwritten >>>"
var KEYS_END = "-- <<< omarchy-dock keys <<<"
var DEFAULT_MODS = "SUPER + CTRL + ALT"
// This dock's app grid; with it not running, Omarchy's own dock's, and with
// neither, the menu's list of apps.
var APPS_COMMAND = "omarchy-shell omarchy-dock apps >/dev/null 2>&1 || omarchy-shell omarchy.dock apps >/dev/null 2>&1 || omarchy-menu summon apps"

// The Apps shortcut as the Rust dock writes it.
var RUST_APPS_COMMAND = "omarchy-shell omarchy.dock apps >/dev/null 2>&1 || omarchy-menu summon apps"

var MODIFIERS = ["SUPER", "SHIFT", "CTRL", "ALT"]

// The chords of the dropdown: every combination that includes SUPER.
var CHORDS = [
  "SUPER", "SUPER + SHIFT", "SUPER + CTRL", "SUPER + ALT",
  "SUPER + SHIFT + CTRL", "SUPER + SHIFT + ALT", "SUPER + CTRL + ALT",
  "SUPER + SHIFT + CTRL + ALT",
]

// "super+alt+ctrl" → {ok: true, mods: "SUPER + CTRL + ALT"}. Only the four
// real modifiers are accepted: the chord is written into a Lua string literal,
// so anything else is refused rather than escaped.
function normalizeMods(input) {
  var seen = []
  var parts = String(input).split("+")
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i].trim().toUpperCase()
    if (part === "") continue
    if (part === "CONTROL") part = "CTRL"
    if (MODIFIERS.indexOf(part) < 0)
      return { ok: false, reason: "`" + part + "` is not a modifier; use SUPER, SHIFT, CTRL and ALT" }
    if (seen.indexOf(part) < 0) seen.push(part)
  }
  if (seen.length === 0) return { ok: false, reason: "no modifiers given" }
  return { ok: true, mods: MODIFIERS.filter(function(m) { return seen.indexOf(m) >= 0 }).join(" + ") }
}

function modSet(chord) {
  return chord.split("+").map(function(p) { return p.trim().toUpperCase() })
    .filter(function(p) { return p !== "" }).sort()
}

function endsWith(s, suffix) {
  return s.length >= suffix.length && s.slice(s.length - suffix.length) === suffix
}

// Modifier chords that `src` binds together with a number-row key. Omarchy
// builds those in loops (`"SUPER + ALT + code:" .. tostring(i + 9)`,
// `"SUPER + " .. key`), so the chord is the prefix of a string literal and
// the call can span lines; reading string literals finds all three forms, a
// literal digit included.
function numberRowChords(src) {
  var out = []
  var rest = src
  for (;;) {
    var open = rest.indexOf("\"")
    if (open < 0) break
    var after = rest.slice(open + 1)
    var close = after.indexOf("\"")
    if (close < 0) break
    var lit = after.slice(0, close)
    var tail = after.slice(close + 1).replace(/^\s+/, "")
    var prefix = null
    if (endsWith(lit, " + code:")) {
      prefix = lit.slice(0, lit.length - 8)
    } else if (endsWith(lit, " + ") && tail.slice(0, 2) === "..") {
      prefix = lit.slice(0, lit.length - 3)
    } else {
      var at = lit.lastIndexOf(" + ")
      if (at >= 0) {
        var key = lit.slice(at + 3)
        var digit = /^[1-9]$/.test(key)
        var code = false
        if (key.slice(0, 5) === "code:" && /^[0-9]+$/.test(key.slice(5))) {
          var n = Number(key.slice(5))
          code = n >= 10 && n <= 18
        }
        if (digit || code) prefix = lit.slice(0, at)
      }
    }
    if (prefix !== null) {
      var mods = prefix.split("+")
      var all = true
      for (var i = 0; i < mods.length; i++)
        if (MODIFIERS.indexOf(mods[i].trim()) < 0) all = false
      if (all) out.push(prefix)
    }
    rest = after.slice(close + 1)
  }
  return out
}

// A file's text without our own block, so it is not a conflict with itself.
function withoutKeysBlock(src) {
  var f = Blocks.findBlock(src, KEYS_BEGIN, KEYS_END)
  return f.kind === "found" ? f.head + f.tail : src
}

// What a dock key runs: the Rust dock first (it exits 1 at once when berth is
// not running or not installed), then the QML dock.
function activateCommand(n) {
  return "omarchy-dockctl activate " + n + " 2>/dev/null || omarchy-shell -q omarchy-dock activate " + n
}

// The two keys of each modifier, by the names Hyprland reads.
var MODIFIER_KEYS = {
  SUPER: ["Super_L", "Super_R"], SHIFT: ["Shift_L", "Shift_R"],
  CTRL: ["Control_L", "Control_R"], ALT: ["Alt_L", "Alt_R"],
}
var SHOW_NUMBERS = "omarchy-shell -q omarchy-dock showNumbers"
var HIDE_NUMBERS = "omarchy-shell -q omarchy-dock hideNumbers"

// The key combinations that complete `mods` by pressing one of its modifier
// keys last: each such key with the whole chord as modifiers, and with the
// rest of it, since a modifier being pressed may or may not count yet.
function holdKeys(mods) {
  var set = modSet(mods)
  var chord = MODIFIERS.filter(function(m) { return set.indexOf(m) >= 0 })
  var out = []
  for (var i = 0; i < chord.length; i++) {
    var rest = chord.filter(function(m) { return m !== chord[i] }).join(" + ")
    var keys = MODIFIER_KEYS[chord[i]]
    for (var k = 0; k < keys.length; k++) {
      out.push(chord.join(" + ") + " + " + keys[k])
      out.push(rest === "" ? keys[k] : rest + " + " + keys[k])
    }
  }
  return out
}

function keysBlock(mods) {
  return KEYS_BEGIN + "\n" +
    "-- " + mods + " + 1…9 focuses, cycles or launches the Nth app on the dock.\n" +
    "-- Written by the dock's settings (omarchy-dockctl install --keys or the QML dock's panel).\n" +
    "for i = 1, 9 do\n" +
    "  o.bind(\"" + mods + " + code:\" .. tostring(i + 9), \"Dock app \" .. i, \"omarchy-dockctl activate \" .. i .. \" 2>/dev/null || omarchy-shell -q omarchy-dock activate \" .. i)\n" +
    "end\n" +
    "-- Holding the chord shows each app's number on the dock. Omarchy before\n" +
    "-- o.bind_hold skips it, and a combination Hyprland refuses costs only that.\n" +
    "if o.bind_hold then\n" +
    "  for _, keys in ipairs({ " + holdKeys(mods).map(function(k) { return "\"" + k + "\"" }).join(", ") + " }) do\n" +
    "    pcall(o.bind_hold, keys, nil, \"" + SHOW_NUMBERS + "\", nil, \"" + HIDE_NUMBERS + "\")\n" +
    "  end\n" +
    "end\n" +
    "-- Omarchy's Apps shortcut opens its own dock's app grid, which is gone\n" +
    "-- while this dock replaces it; this dock's grid, or the menu's list of\n" +
    "-- apps, stands in.\n" +
    "o.rebind(\"SUPER + ALT + SPACE\", \"Apps\", \"" + APPS_COMMAND + "\")\n" +
    KEYS_END
}

// The block the Rust dock writes (keys_block in src/integrate.rs).
function rustKeysBlock(mods) {
  return KEYS_BEGIN + "\n" +
    "-- " + mods + " + 1…9 focuses, cycles or launches the Nth app on the dock.\n" +
    "-- Installed by `omarchy-dockctl install --keys`; removed by `uninstall`.\n" +
    "for i = 1, 9 do\n" +
    "  o.bind(\"" + mods + " + code:\" .. tostring(i + 9), \"Dock app \" .. i, \"omarchy-dockctl activate \" .. i)\n" +
    "end\n" +
    "-- Omarchy's Apps shortcut opens its own dock's app grid, which is gone\n" +
    "-- while this dock replaces it; the menu's list of apps stands in.\n" +
    "o.rebind(\"SUPER + ALT + SPACE\", \"Apps\", \"" + RUST_APPS_COMMAND + "\")\n" +
    KEYS_END
}

function blockText(text, f) { return text.slice(f.head.length, text.length - f.tail.length) }

// The normalised chord of the first `o.bind("<chord> + code:"` inside the keys
// block of `text`; null when there is no complete block or the chord is not
// made of the four modifiers.
function chordOf(text) {
  var f = Blocks.findBlock(text, KEYS_BEGIN, KEYS_END)
  if (f.kind !== "found") return null
  var m = /o\.bind\("([^"]*) \+ code:"/.exec(blockText(text, f))
  if (!m) return null
  var n = normalizeMods(m[1])
  return n.ok ? n.mods : null
}

// Paths of the files that already bind `mods` + a number-row key; files is
// [{path, text}].
function conflicts(mods, files) {
  var want = modSet(mods).join(",")
  var out = []
  for (var i = 0; i < files.length; i++) {
    var chords = numberRowChords(withoutKeysBlock(files[i].text))
    for (var j = 0; j < chords.length; j++) {
      if (modSet(chords[j]).join(",") === want) { out.push(files[i].path); break }
    }
  }
  return out
}

// Our block into the file: replaced in place, or appended after one blank
// line. A start marker without its end is refused.
function spliceKeys(text, block) {
  var f = Blocks.findBlock(text, KEYS_BEGIN, KEYS_END)
  if (f.kind === "found") return { ok: true, text: f.head + block + f.tail }
  if (f.kind === "unterminated") return { ok: false, reason: "unterminated" }
  return { ok: true, text: text.replace(/\s+$/, "") + "\n\n" + block + "\n" }
}

function removeKeys(text) {
  var f = Blocks.findBlock(text, KEYS_BEGIN, KEYS_END)
  if (f.kind === "unterminated") return { ok: false, reason: "unterminated" }
  if (f.kind === "absent") return { ok: true, text: text }
  return { ok: true, text: f.head.replace(/\s+$/, "") + "\n" + f.tail.replace(/^\n+/, "") }
}

// {state: "absent" | "ours" | "rust" | "other" | "unterminated", chord}.
function keysState(text) {
  var f = Blocks.findBlock(text, KEYS_BEGIN, KEYS_END)
  if (f.kind === "absent") return { state: "absent", chord: null }
  if (f.kind === "unterminated") return { state: "unterminated", chord: null }
  var chord = chordOf(text)
  var block = blockText(text, f)
  if (chord !== null && block === keysBlock(chord)) return { state: "ours", chord: chord }
  if (chord !== null && block === rustKeysBlock(chord)) return { state: "rust", chord: chord }
  return { state: "other", chord: chord }
}
