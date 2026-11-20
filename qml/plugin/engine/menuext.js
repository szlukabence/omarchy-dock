.pragma library
.import "blocks.js" as Blocks

// The "Dock" entry in Omarchy's menu extension (omarchy-menu.jsonc): the rows,
// the block they live in, and splicing it into / out of the user's file. The
// markers are the Rust dock's, byte for byte, so one block serves whichever
// dock runs. Port of src/integrate.rs:422-583.

var MENU_BEGIN = "  // >>> omarchy-dock \u2014 managed block, edits are overwritten >>>"
var MENU_END = "  // <<< omarchy-dock <<<"
var EMPTY_FILE = "{\n}\n"

// The Rust dock first (it exits 1 at once when berth is not running or not
// installed), then the QML dock, which stands aside while berth runs.
function shared(rustVerb, qmlVerb) {
  return "omarchy-dockctl " + rustVerb + " 2>/dev/null || omarchy-shell -q omarchy-dock " + qmlVerb
}

// Rust's restart, but only when berth is already running: unguarded it would
// start berth during a QML trial and push the QML dock aside.
var RESTART = "pgrep -x berth >/dev/null && { pkill -x berth; for i in $(seq 150); do pgrep -x berth >/dev/null || break; sleep 0.1; done; setsid uwsm-app -- berth >/dev/null 2>&1 & }"

// Nerd Font glyphs, written as escapes so the file stays plain ASCII. The
// Apps row opens this dock's app grid, as Omarchy's own row opens its dock's
// (and that one, when this dock is not running).
function menuRows() {
  return [
    { id: "dock", icon: "\uf07c", label: "Dock", description: "Application dock" },
    { id: "dock.reveal", icon: "\uf06e", label: "Reveal", action: shared("reveal", "reveal") },
    { id: "dock.toggle_autohide", icon: "\uf070", label: "Toggle auto-hide", action: shared("toggle-autohide", "toggleAutohide") },
    { id: "dock.settings", icon: "\uf013", label: "Settings", description: "Open the dock settings window", action: shared("settings", "settings") },
    { id: "dock.reload", icon: "\uf021", label: "Reload", description: "Re-read config and rebuild", action: "omarchy-dockctl reload" },
    { id: "dock.restart", icon: "\uf01e", label: "Restart", action: RESTART },
    { id: "apps", icon: "\udb80\udc3b", label: "Apps", action: "omarchy-shell -q omarchy-dock apps >/dev/null 2>&1 || omarchy-shell omarchy.dock apps",
      aliases: ["app", "applications"], provider: "apps" },
  ]
}

function ascii(s) {
  return s.replace(/[^\x00-\x7e]/g, function(c) {
    return "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4)
  })
}

// One row as Rust writes it: key order icon, label, description, action,
// aliases, provider; no spaces after ":" or ",".
function rowJson(row) {
  var parts = []
  var keys = ["icon", "label", "description", "action", "aliases", "provider"]
  for (var i = 0; i < keys.length; i++) {
    var v = row[keys[i]]
    if (v === undefined) continue
    parts.push(JSON.stringify(keys[i]) + ":" + JSON.stringify(v))
  }
  return ascii(JSON.stringify(row.id) + ": {" + parts.join(",") + "}")
}

// A trailing comma on every row, including the last: JSONC allows it, and
// the block can be removed without touching what follows.
function menuBlock() {
  var out = MENU_BEGIN
  var rows = menuRows()
  for (var i = 0; i < rows.length; i++) out += "\n  " + rowJson(rows[i]) + ","
  return out + "\n" + MENU_END
}

// What the Rust dock writes (menu_block in src/integrate.rs), so the panel
// can tell it from ours.
var RUST_MENU_BLOCK = MENU_BEGIN + "\n" +
  '  "dock": {"icon":"\\uf07c","label":"Dock","description":"Application dock"},\n' +
  '  "dock.reveal": {"icon":"\\uf06e","label":"Reveal","action":"omarchy-dockctl reveal"},\n' +
  '  "dock.toggle_autohide": {"icon":"\\uf070","label":"Toggle auto-hide","action":"omarchy-dockctl toggle-autohide"},\n' +
  '  "dock.settings": {"icon":"\\uf013","label":"Settings","description":"Open the dock settings window","action":"omarchy-dockctl settings"},\n' +
  '  "dock.reload": {"icon":"\\uf021","label":"Reload","description":"Re-read config and rebuild","action":"omarchy-dockctl reload"},\n' +
  '  "dock.restart": {"icon":"\\uf01e","label":"Restart","action":"pkill -x berth; for i in $(seq 150); do pgrep -x berth >/dev/null || break; sleep 0.1; done; setsid uwsm-app -- berth >/dev/null 2>&1 &"},\n' +
  '  "apps": {"icon":"\\udb80\\udc3b","label":"Apps","aliases":["app","applications"],"provider":"apps"},\n' +
  MENU_END

// The last character that is JSONC content, with its offset: {index, ch} or
// -1 for none. Comments are skipped; string contents count (a value ending in
// `"` is an entry we must put a comma after).
function lastSig(s) {
  var last = -1
  var inString = false
  var escaped = false
  var i = 0
  while (i < s.length) {
    var c = s.charAt(i)
    if (inString) {
      if (escaped) escaped = false
      else if (c === "\\") escaped = true
      else if (c === "\"") inString = false
      last = i
      i++
      continue
    }
    var next = s.charAt(i + 1)
    if (c === "\"") {
      inString = true
      last = i
    } else if (c === "/" && next === "/") {
      while (i < s.length && s.charAt(i) !== "\n") i++
    } else if (c === "/" && next === "*") {
      i += 2
      var prev = ""
      while (i < s.length) {
        var d = s.charAt(i)
        if (prev === "*" && d === "/") break
        prev = d
        i++
      }
    } else if (/\s/.test(c)) {
      // not content
    } else {
      last = i
    }
    i++
  }
  return last
}

// Offset of the last significant character, or -1 (port of last_significant).
function lastSignificant(text) { return lastSig(text) }

function lastChar(s) {
  var i = lastSig(s)
  return i < 0 ? null : s.charAt(i)
}

// Our block spliced into the user's file: an existing block is replaced in
// place, a new one goes just before the closing brace. null when there is no
// closing brace to insert before, or a start marker has no end marker.
function spliceMenu(text, block) {
  var f = Blocks.findBlock(text, MENU_BEGIN, MENU_END)
  if (f.kind === "found") return f.head + block + f.tail
  if (f.kind === "unterminated") return null
  var at = lastSig(text)
  if (at < 0 || text.charAt(at) !== "}") return null
  var before = text.slice(0, at)
  var after = text.slice(at)
  // The separating comma goes right after the last entry, not after whatever
  // comment follows it (a comma inside a line comment is no comma).
  var last = lastSig(before)
  if (last >= 0 && before.charAt(last) !== "," && before.charAt(last) !== "{")
    before = before.slice(0, last + 1) + "," + before.slice(last + 1)
  return before.replace(/\s+$/, "") + "\n" + block + "\n" + after
}

// The file without our block, the separator we added going with it.
function removeMenu(text) {
  var f = Blocks.findBlock(text, MENU_BEGIN, MENU_END)
  if (f.kind !== "found") return text
  var before = f.head
  var comma = lastSig(before)
  if (comma >= 0 && before.charAt(comma) === ",") before = before.slice(0, comma) + before.slice(comma + 1)
  before = before.replace(/\s+$/, "")
  return before + "\n" + f.tail.replace(/^\n+/, "")
}

// "absent" | "ours" | "rust" | "other" | "unterminated".
function menuState(text) {
  var f = Blocks.findBlock(text, MENU_BEGIN, MENU_END)
  if (f.kind === "absent") return "absent"
  if (f.kind === "unterminated") return "unterminated"
  var block = text.slice(f.head.length, text.length - f.tail.length)
  if (block === menuBlock()) return "ours"
  if (block === RUST_MENU_BLOCK) return "rust"
  return "other"
}
