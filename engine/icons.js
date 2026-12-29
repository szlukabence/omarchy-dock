.pragma library

// Icon files to try when the icon theme does not know a name (the fallback
// chain of src/desktop.rs icon_file, and the theme.icon_theme and
// theme.icon_paths settings).
//
// The engine cannot list folders, so it names candidate paths in the order
// the Rust dock prefers them, and the QML side tries each until one loads.

// hicolor sizes, largest first. Rust ranks whatever folders exist by size,
// which finds an icon at a size the theme does not list (AionUi ships only
// 1024x1024); this list covers the sizes apps ship.
var SIZES = [1024, 512, 384, 256, 192, 128, 96, 72, 64, 48, 36, 32, 24, 22, 16]

// Whether a name may go to Qt's icon theme (Quickshell.iconPath, or an
// image://icon/ URL) as it is. Qt joins the name onto its search folders and
// opens the file it finds there in the shell, past bin/iconstage, so a name
// that could climb out of them (../), carry a query (?path=) or be read as
// a path is no theme name: the caller sends it to the staged lookup or the
// generic icon instead. Names come from window classes, tray items and
// .desktop Icon= keys, none of which the dock wrote.
function themeIconName(name) {
  return typeof name === "string" && /^[A-Za-z0-9_][A-Za-z0-9._+-]*$/.test(name)
}

// Candidates in a chosen icon theme, tried before the system theme:
// scalable, the wanted size, then large to small.
function themedIconPaths(name, iconTheme, dataDirs, size) {
  if (!iconTheme || !name || name.indexOf("/") >= 0) return []
  var out = []
  function add(p) { if (out.indexOf(p) < 0) out.push(p) }
  var sizes = [Math.round(size), 256, 128, 96, 64, 48, 32]
  for (var d = 0; d < dataDirs.length; d++) {
    var base = dataDirs[d] + "/icons/" + iconTheme
    add(base + "/scalable/apps/" + name + ".svg")
    for (var i = 0; i < sizes.length; i++) add(base + "/" + sizes[i] + "x" + sizes[i] + "/apps/" + name + ".png")
  }
  return out
}

// Candidates after the icon theme has failed. An absolute path is the only
// candidate. Otherwise theme.icon_paths first, then for each data dir in
// XDG order: hicolor scalable, hicolor large to small, then pixmaps/.
function fallbackIconPaths(name, iconPaths, dataDirs) {
  if (!name) return []
  if (name[0] === "/") return [name]
  if (name.indexOf("/") >= 0) return []
  var out = []
  for (var p = 0; p < iconPaths.length; p++) {
    out.push(iconPaths[p] + "/" + name + ".svg")
    out.push(iconPaths[p] + "/" + name + ".png")
  }
  for (var d = 0; d < dataDirs.length; d++) {
    var root = dataDirs[d]
    out.push(root + "/icons/hicolor/scalable/apps/" + name + ".svg")
    for (var i = 0; i < SIZES.length; i++) {
      var dir = root + "/icons/hicolor/" + SIZES[i] + "x" + SIZES[i] + "/apps/" + name
      out.push(dir + ".svg")
      out.push(dir + ".png")
    }
    out.push(root + "/pixmaps/" + name + ".svg")
    out.push(root + "/pixmaps/" + name + ".png")
    out.push(root + "/pixmaps/" + name + ".xpm")
  }
  return out
}

// A tray item's icon, as Quickshell hands it over, sorted by how it may
// reach the shell's image loader (which every image of the shell shares):
//   direct: an icon theme name, or the item's own pixmap (already in
//           memory); loaded as it is.
//   files:  a local file the item points at. Never loaded directly: the
//           candidates go to bin/iconstage, which reads them with a byte cap
//           and a time limit, and the loader gets only its copy. A theme
//           name, when there is one, is tried first, as Quickshell does.
//   none:   nothing to load; the tray draws its glyph.
// Quickshell's form is image://icon/NAME, with ?path=DIR when the item names
// an icon folder; it then reads DIR/<last part of NAME>, and Qt tries the
// usual suffixes on a name without one.
var TRAY_SUFFIXES = ["", ".png", ".svg", ".xpm"]

function trayIconRequest(icon) {
  var value = String(icon === undefined || icon === null ? "" : icon)
  if (value === "") return { kind: "none" }
  if (value.indexOf("file://") === 0) {
    var local = ""
    try { local = decodeURIComponent(value.slice(7)) } catch (e) { local = "" }
    return local.charAt(0) === "/" ? { kind: "files", theme: "", candidates: [local] } : { kind: "none" }
  }
  if (value.charAt(0) === "/") return { kind: "files", theme: "", candidates: [value] }
  var prefix = "image://icon/"
  if (value.indexOf(prefix) !== 0) return { kind: "direct", url: value }

  var rest = value.slice(prefix.length)
  var cut = rest.indexOf("?path=")
  if (cut < 0) {
    if (rest.charAt(0) === "/") return { kind: "files", theme: "", candidates: [rest] }
    return themeIconName(rest) ? { kind: "direct", url: value } : { kind: "none" }
  }
  var name = rest.slice(0, cut)
  var dir = rest.slice(cut + 6).replace(/\/+$/, "")
  var leaf = name.slice(name.lastIndexOf("/") + 1)
  if (dir.charAt(0) !== "/" || leaf === "" || leaf === "." || leaf === "..") {
    return themeIconName(name) ? { kind: "direct", url: prefix + name } : { kind: "none" }
  }
  return {
    kind: "files",
    theme: themeIconName(name) ? name : "",
    candidates: TRAY_SUFFIXES.map(function(s) { return dir + "/" + leaf + s }),
  }
}

// What a run of bin/iconstage says about the files it was given: "found" (it
// printed a copy's path), "none" (exit 1: none of them is usable) or "unsure"
// for any other end: never started, stopped, or a file that took too long.
function lookupEnd(ran, code, out) {
  if (!ran) return "unsure"
  if (code === 0 && out !== "") return "found"
  return code === 1 ? "none" : "unsure"
}

// How many more times an icon is looked up after a lookup that was unsure.
var LOOK_AGAIN = 3

// A tray program can name a new icon file as often as it likes, and each one
// is copied: past TRAY_MAX of them, all but TRAY_KEEP go again. Not more than
// once in TRAY_REST_MS, or an animation of many files would have each of them
// copied anew every time round, unless there are more than TRAY_MOST.
var TRAY_MAX = 96
var TRAY_KEEP = 64
var TRAY_MOST = 512
var TRAY_REST_MS = 60000

// The tray icons to forget: of `order` (longest unused first) the first that
// no tray item shows now. sinceMs: how long ago some were last forgotten.
function staleTray(order, shown, sinceMs) {
  if (order.length <= TRAY_MAX || (sinceMs < TRAY_REST_MS && order.length <= TRAY_MOST)) return []
  var extra = order.length - TRAY_KEEP
  return order.filter(function(icon) { return shown.indexOf(icon) < 0 }).slice(0, extra)
}
