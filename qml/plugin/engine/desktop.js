.pragma library

// Desktop entries, as the dock uses them (src/desktop.rs).
//
// Quickshell's DesktopEntries parses the .desktop files; this turns each of
// its entries into the Rust dock's Entry shape, so the matcher and the item
// engine read the same fields:
//   {id, name, icon, exec, wm_class: string|null, no_display, terminal,
//    actions: [{id, name, exec}], path}
// One difference: Quickshell gives the localised Name, where the Rust dock
// reads the untranslated one.

// Rejects StartupWMClass values that cannot be a real window class. Arch's
// chromium.desktop ships `StartupWMClass=@@startup_wm_class`, an
// unsubstituted build template.
function saneWmClass(value) {
  var v = String(value === null || value === undefined ? "" : value).trim()
  var bogus = v === "" || v.indexOf("@@") >= 0 || v.indexOf("${") >= 0 || v[0] === "@" || /\s/.test(v)
  return bogus ? null : v
}

// The Exec line without its field codes (%f %F %u %U %i %c %k and the
// deprecated ones), with %% kept as a literal percent.
function stripFieldCodes(exec) {
  var s = String(exec)
  var out = ""
  for (var i = 0; i < s.length; i++) {
    var c = s[i]
    if (c !== "%") { out += c; continue }
    var next = s[i + 1]
    if (next === "%") { out += "%"; i++ }
    else if (next !== undefined && "fFuUickdDnNvm".indexOf(next) >= 0) i++
    else out += c
  }
  return out.trim()
}

// The command to run for an entry.
function entryCommand(entry) {
  return stripFieldCodes(entry.exec)
}

function str(v) { return v === null || v === undefined ? "" : String(v) }

// One Quickshell DesktopEntry, given as a plain object with its property
// names (id, name, icon, execString, startupClass, noDisplay,
// runInTerminal, actions[{id, name, execString}]).
function entryFromQuickshell(de) {
  var actions = de.actions || []
  var out = []
  for (var i = 0; i < actions.length; i++) {
    var a = actions[i]
    out.push({ id: str(a.id), name: str(a.name), exec: str(a.execString) })
  }
  return {
    id: str(de.id),
    name: str(de.name),
    icon: str(de.icon),
    exec: str(de.execString),
    wm_class: saneWmClass(de.startupClass),
    no_display: !!de.noDisplay,
    terminal: !!de.runInTerminal,
    actions: out,
    path: "",
  }
}

// Every entry, in the Rust scan's order (sorted by id), leaving out those
// without a name as its parser does.
function entriesFromQuickshell(list) {
  var out = []
  for (var i = 0; i < list.length; i++) {
    var e = entryFromQuickshell(list[i])
    if (e.name !== "") out.push(e)
  }
  out.sort(function(a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0 })
  return out
}

// The file field code an Exec line uses (F, U, f or u), or null. %% is a
// literal percent, not a code.
function fileCode(exec) {
  var s = String(exec)
  for (var i = 0; i < s.length; i++) {
    if (s[i] !== "%") continue
    var code = s[i + 1]
    i++
    if (code === "f" || code === "F" || code === "u" || code === "U") return code
  }
  return null
}

// Whether files dropped on the app can be opened with it.
function acceptsFiles(exec) {
  return fileCode(exec) !== null
}
