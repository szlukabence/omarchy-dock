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

// The command lines that open `files` ([{path, uri}]) with the app whose
// Exec line is `exec` (src/desktop.rs open_command). %F and %U take every
// file in one launch; %f and %u one each, so several files mean several
// launches. Other field codes are dropped, %% becomes %. Each name is
// single-quoted (the line runs through a shell). Empty when the app takes no
// files, or no file was given.
function openCommand(exec, files) {
  var code = fileCode(exec)
  if (code === null || files.length === 0) return []
  var slot = "\u0000"
  var s = String(exec)
  var template = ""
  for (var i = 0; i < s.length; i++) {
    var c = s[i]
    if (c !== "%") { template += c; continue }
    var next = s[++i]
    if (next === "%") template += "%"
    else if (next === code) template += slot
  }
  // Tidy the spaces the dropped codes leave, before the names go in: a
  // name's own spaces are part of the name.
  template = template.split(/\s+/).filter(function(w) { return w !== "" }).join(" ")
  var quoteFor = function(f) { return shellQuote(code === "u" || code === "U" ? f.uri : f.path) }
  var put = function(text) {
    // Spliced by index: a name may contain $& or $1, which replace() would read.
    var at = template.indexOf(slot)
    return at < 0 ? template : template.slice(0, at) + text + template.slice(at + 1)
  }
  if (code === "F" || code === "U") return [put(files.map(quoteFor).join(" "))]
  return files.map(function(f) { return put(quoteFor(f)) })
}

function shellQuote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'"
}

// A dropped URL as {path, uri}: only file:// URLs on this machine, with the
// path percent-decoded. Anything else, or a path no process could open
// (NUL), is null.
function fileFromUrl(url) {
  var s = String(url)
  var m = /^file:\/\/([^\/]*)(\/.*)$/.exec(s)
  if (!m || (m[1] !== "" && m[1] !== "localhost")) return null
  var path
  try { path = decodeURIComponent(m[2]) } catch (e) { return null }
  if (path.indexOf("\u0000") >= 0) return null
  // The URI is rebuilt from the path, escaped as GIO escapes it: QML hands
  // the URL over decoded, and a raw space in a %U argument would split it.
  var uri = "file://" + encodeURI(path).replace(/#/g, "%23").replace(/\?/g, "%3F")
  return { path: path, uri: uri }
}

// One .desktop file, read as the Rust dock reads it (desktop::parse): only
// the [Desktop Entry] and [Desktop Action *] groups, the untranslated keys,
// NoDisplay or Hidden as no_display, and only the actions the entry
// advertises, in its order. null for a file without a Name.
// A `;`-separated desktop-file list, without its empty items.
function listValue(value) {
  return String(value).split(";").filter(function(x) { return x !== "" })
}

function parseDesktopFile(path, text) {
  var base = String(path).split("/").pop()
  var entry = {
    id: base.replace(/\.desktop$/, ""), name: "", icon: "", exec: "", wm_class: null,
    no_display: false, terminal: false, actions: [], path: String(path),
    generic_name: "", comment: "", keywords: [], only_show_in: [], not_show_in: [],
  }
  var group = "other"
  var action = null
  var advertised = []
  var lines = String(text).split("\n")
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim()
    if (line === "" || line[0] === "#") continue
    if (line[0] === "[" && line[line.length - 1] === "]") {
      var header = line.slice(1, -1)
      if (header === "Desktop Entry") { group = "main"; action = null }
      else if (header.indexOf("Desktop Action ") === 0) {
        var name = header.slice("Desktop Action ".length)
        action = { id: name, name: name, exec: "" }
        entry.actions.push(action)
        group = "action"
      } else { group = "other"; action = null }
      continue
    }
    var eq = line.indexOf("=")
    if (eq < 0) continue
    var key = line.slice(0, eq).trim()
    var value = line.slice(eq + 1).trim()
    // Localised variants such as Name[de]: the untranslated value is enough
    // for matching, and picking a locale is the shell's job.
    if (key.indexOf("[") >= 0) continue
    if (group === "main") {
      if (key === "Name") entry.name = value
      else if (key === "Icon") entry.icon = value
      else if (key === "Exec") entry.exec = value
      else if (key === "StartupWMClass") entry.wm_class = saneWmClass(value)
      else if (key === "NoDisplay" || key === "Hidden") entry.no_display = entry.no_display || value === "true"
      else if (key === "Terminal") entry.terminal = value === "true"
      else if (key === "Actions") advertised = value.split(";").filter(function(x) { return x !== "" })
      // What the app grid searches, and where it shows the app.
      else if (key === "GenericName") entry.generic_name = value
      else if (key === "Comment") entry.comment = value
      else if (key === "Keywords") entry.keywords = listValue(value)
      else if (key === "OnlyShowIn") entry.only_show_in = listValue(value)
      else if (key === "NotShowIn") entry.not_show_in = listValue(value)
    } else if (group === "action") {
      if (key === "Name") action.name = value
      else if (key === "Exec") action.exec = value
    }
  }
  if (advertised.length > 0) {
    entry.actions = entry.actions
      .filter(function(a) { return advertised.indexOf(a.id) >= 0 })
      .sort(function(a, b) { return advertised.indexOf(a.id) - advertised.indexOf(b.id) })
  }
  return entry.name !== "" ? entry : null
}

// Every entry from one scan of the applications folders: files in XDG
// precedence order, each preceded by a line of "\u0001" and its path. The
// first file for an id wins, as in desktop::scan, and the result is sorted
// by id. NoDisplay and Hidden entries are kept: the matcher indexes them.
function entriesFromScan(text) {
  var blocks = String(text).split("\u0001")
  var seen = Object.create(null)
  var out = []
  for (var i = 0; i < blocks.length; i++) {
    var nl = blocks[i].indexOf("\n")
    if (nl < 0) continue
    var path = blocks[i].slice(0, nl).trim()
    if (path.slice(-8) !== ".desktop") continue
    var e = parseDesktopFile(path, blocks[i].slice(nl + 1))
    if (!e || seen[e.id]) continue
    seen[e.id] = true
    out.push(e)
  }
  out.sort(function(a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0 })
  return out
}
