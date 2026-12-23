.pragma library
.import "desktop.js" as Desktop

// Matching Hyprland window classes to desktop entries, ported from
// src/state/matcher.rs.
//
// A window class and a desktop id agree far less often than one would hope.
// These keys are indexed per entry, tried most-specific first:
//   1. StartupWMClass: authoritative when present, but often absent.
//   2. The desktop id itself (chromium -> class chromium).
//   3. A derived Chromium web-app class.
//   4. The executable's basename (Exec=/usr/bin/foo -x -> foo), and for a
//      Flatpak the program it runs (flatpak run --command=Plex ... -> plex),
//      since its Exec basename is just flatpak. A program that only runs
//      another (RUNNERS) names no app.
//   5. For a terminal app, the class the dock opens its window under.
//
// Chromium web apps: Omarchy's web apps exec `omarchy-launch-webapp <url>`,
// which runs `chromium --app=<url>`, and Chromium derives the class from the
// URL: chrome-<host>__<path>-Default, the path without its leading slash and
// with its other slashes as underscores.

// Returns {entries, keys: Map(lowercased key -> index), ids: Map(lowercased
// id -> index of the first entry with it, a trusted one before a Flatpak's),
// exact: Map(id as written -> index)}.
//
// An entry exported by a Flatpak was written by the app's publisher, where
// the user's own and the system's entries were not. It may not claim a class
// a trusted app goes by (its declared class, web-app class, id or program
// name, also as the last dotted part of a class such as org.omarchy.btop),
// nor any web-app class (an ad-hoc web-app pin would launch it), and a
// trusted entry takes back a key it held. A web app's id is not a class it
// goes by, so a Flatpak of the same name keeps its own windows.
function buildMatcher(entries) {
  var keys = new Map()
  var ids = new Map()
  var exact = new Map()
  var guarded = new Set()
  var claim = function(key, i, weak, own) {
    if (key === null) return
    var exported = fromFlatpakExport(entries[i])
    if (exported) {
      if (isWebappClass(key) || guarded.has(key)) return
      var parts = key.split(".")
      if (!own && parts.length > 1 && guarded.has(parts[parts.length - 1])) return
    } else if (keys.has(key) && fromFlatpakExport(entries[keys.get(key)])) {
      weak = false
    }
    if (!weak || !keys.has(key)) keys.set(key, i)
  }
  var guard = function(key) { if (key !== null) guarded.add(key) }
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i]
    var id = e.id.toLowerCase()
    if (!exact.has(e.id)) exact.set(e.id, i)
    if (!ids.has(id) || (fromFlatpakExport(entries[ids.get(id)]) && !fromFlatpakExport(e))) ids.set(id, i)
    var exe = programName(e.exec)
    var cmd = flatpakCommand(e.exec)
    var app = chromiumAppClass(e.exec)
    var cls = e.wm_class ? e.wm_class.toLowerCase() : null
    var tui = terminalKey(e)
    // Weakest keys first so stronger ones overwrite them; the weak ones
    // only fill a key nothing else holds.
    claim(exe, i, true, false)
    claim(cmd, i, true, false)
    claim(tui, i, true, true)
    claim(app, i, false, false)
    claim(id, i, false, true)
    claim(cls, i, false, false)
    if (!fromFlatpakExport(e)) {
      guard(exe); guard(cmd); guard(app); guard(cls); guard(tui)
      if (app === null) guard(id)
    }
  }
  return { entries: entries, keys: keys, ids: ids, exact: exact }
}

// The class the dock opens a terminal app's window under, lowercased, or null.
// None for a Flatpak whose id has no dot, which no real one lacks: it would be
// the class of the trusted program it is named after.
function terminalKey(e) {
  if (!e.terminal || (fromFlatpakExport(e) && e.id.indexOf(".") < 0)) return null
  return Desktop.terminalClass(e.id).toLowerCase()
}

// Whether an entry comes from a Flatpak exports folder (system or user).
function fromFlatpakExport(e) {
  return String(e.path || "").replace(/\/+/g, "/").indexOf("/flatpak/exports/share/applications/") >= 0
}

// A Chromium web-app class, as the matcher keys it (lowercased).
function isWebappClass(key) {
  return /^chrome-.+__.*-default$/.test(key)
}

// The entry a Hyprland window class belongs to, or null. Falls back to the
// last dotted segment, which catches org.gnome.Nautilus reported as nautilus.
function matchClass(m, cls) {
  var c = String(cls).toLowerCase()
  if (m.keys.has(c)) return m.entries[m.keys.get(c)]
  var parts = c.split(".")
  var head = parts[parts.length - 1]
  return m.keys.has(head) ? m.entries[m.keys.get(head)] : null
}

// The entry with this desktop id, or null: the one spelled the same, else one
// that differs only in case.
function byId(m, id) {
  if (m.exact.has(String(id))) return m.entries[m.exact.get(String(id))]
  var key = String(id).toLowerCase()
  return m.ids.has(key) ? m.entries[m.ids.get(key)] : null
}

// The entry a pin names: a desktop id first, then any exact match key, such
// as a declared StartupWMClass. Never the dotted-segment fallback, so a pin
// cannot turn into an unrelated app sharing a word.
function resolvePin(m, id) {
  var e = byId(m, id)
  if (e) return e
  var key = String(id).toLowerCase()
  return m.keys.has(key) ? m.entries[m.keys.get(key)] : null
}

// Every class a pinned entry's windows might report, best first.
function expectedClasses(m, id) {
  var out = []
  function push(s) { if (s && out.indexOf(s) < 0) out.push(s) }
  var e = resolvePin(m, id)
  if (e) {
    // A Flatpak export waits only for the classes the matcher gave it.
    var at = m.entries.indexOf(e)
    var mine = function(c) { return !fromFlatpakExport(e) || (c && m.keys.get(c) === at) }
    var add = function(c) { if (mine(c)) push(c) }
    if (e.wm_class) add(e.wm_class.toLowerCase())
    add(chromiumAppClass(e.exec))
    add(e.id.toLowerCase())
    add(programName(e.exec))
    add(flatpakCommand(e.exec))
    add(terminalKey(e))
  }
  push(String(id).toLowerCase())
  return out
}

// The lowercased basename of the executable in an Exec line, or null.
function execBasename(exec) {
  var first = String(exec).trim().split(/\s+/)[0]
  if (!first) return null
  var parts = first.split("/")
  var base = parts[parts.length - 1]
  return base !== "" && base[0] !== "%" ? base.toLowerCase() : null
}

// Programs that only run another: their name is no app's, and an app that took
// it would get the windows of every other one started the same way.
var RUNNERS = ["flatpak", "env", "sh", "bash"]

// The program an Exec line names its app by, or null.
function programName(exec) {
  var name = execBasename(exec)
  return RUNNERS.indexOf(name) >= 0 ? null : name
}

// The lowercased basename of the program a `flatpak run --command=X` Exec
// line runs, or null: Flatpak apps without StartupWMClass usually report it
// as their class.
function flatpakCommand(exec) {
  var words = String(exec).trim().split(/\s+/)
  if (execBasename(words[0] || "") !== "flatpak" || words.indexOf("run") < 0) return null
  for (var i = 1; i < words.length; i++) {
    var cmd = null
    if (words[i].indexOf("--command=") === 0) cmd = words[i].slice(10)
    else if (words[i] === "--command" && i + 1 < words.length) cmd = words[i + 1]
    if (cmd !== null) return cmd === "" ? null : execBasename(cmd)
  }
  return null
}

// The class Chromium will use for this entry's web app, or null. Built from
// the URL's host and path only: no scheme, port, login, query or fragment.
function chromiumAppClass(exec) {
  var url = webappUrl(exec)
  if (url === null) return null
  var at = url.indexOf("://")
  var rest = at >= 0 ? url.slice(at + 3) : url
  rest = rest.split(/[?#]/)[0]
  var slash = rest.indexOf("/")
  var authority = slash >= 0 ? rest.slice(0, slash) : rest
  var path = slash >= 0 ? rest.slice(slash + 1) : ""
  var host = hostOf(authority)
  if (host === "") return null
  return ("chrome-" + host + "__" + path.replace(/\//g, "_") + "-Default").toLowerCase()
}

// The host of a URL authority, without user@ and :port. An IPv6 literal
// keeps its brackets.
function hostOf(authority) {
  var at = authority.lastIndexOf("@")
  var host = at >= 0 ? authority.slice(at + 1) : authority
  if (host[0] === "[") {
    var end = host.indexOf("]")
    return end >= 0 ? host.slice(0, end + 1) : host
  }
  return host.split(":")[0]
}

// The inverse of chromiumAppClass: [label, url] for a running web app's
// class, or null. This is what keeps an ad-hoc web app (no .desktop file)
// pinnable and launchable.
function webappFromClass(cls) {
  var s = String(cls)
  if (s.indexOf("chrome-") !== 0 || s.slice(-8) !== "-Default") return null
  var rest = s.slice(7, s.length - 8)
  var split = rest.indexOf("__")
  if (split < 0) return null
  var host = rest.slice(0, split)
  if (host === "" || host.indexOf(".") < 0) return null
  var path = rest.slice(split + 2).replace(/_/g, "/")
  var url = path === "" ? "https://" + host : "https://" + host + "/" + path
  var label = host.indexOf("www.") === 0 ? host.slice(4) : host
  return [label, url]
}

// The command Omarchy itself uses to start or focus a web app.
function webappCommand(cls, url) {
  return "omarchy launch or focus webapp " + shellQuote(cls) + " " + shellQuote(url)
}

// Single-quotes a value for a shell command line.
function shellQuote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'"
}

// The lowercased host of the site a web-app Exec line opens, or null.
function webappHost(exec) {
  var url = webappUrl(exec)
  if (url === null) return null
  var at = url.indexOf("://")
  var rest = at >= 0 ? url.slice(at + 3) : url
  var authority = rest.split(/[/?#]/)[0]
  var host = hostOf(authority).toLowerCase()
  return host !== "" ? host : null
}

// The web-app URL in an Exec line: Omarchy's wrapper or a direct --app=.
function webappUrl(exec) {
  var s = String(exec)
  var app = s.indexOf("--app=")
  if (app >= 0) {
    var first = s.slice(app + 6).trim().split(/\s+/)[0]
    return first ? unquote(first) : null
  }
  var w = s.indexOf("omarchy-launch-webapp")
  if (w >= 0) {
    var arg = s.slice(w + "omarchy-launch-webapp".length).trim().split(/\s+/)[0]
    return arg ? unquote(arg) : null
  }
  return null
}

function unquote(s) {
  return s.replace(/^["']+|["']+$/g, "")
}
