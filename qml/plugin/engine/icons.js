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
