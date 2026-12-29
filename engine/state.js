.pragma library
.import "names.js" as Names
.import "matcher.js" as Matcher
.import "desktop.js" as Desktop
.import "config.js" as Config
.import "media.js" as Media
.import "recording.js" as Recording

// The dock's window-state engine, ported from src/state/mod.rs.
//
// Reconciles three inputs (the pinned list, the live Hyprland window set,
// and which window is focused) into the ordered items the dock draws.
//
// Shapes, with the Rust field names:
//   Client   {address, class, title, initial_class, workspace: {id, name},
//             monitor, pid, floating, hidden, mapped, fullscreen, at: [x, y],
//             size: [w, h], focus_history_id, tags: [], grouped: []}
//   Monitor  {id, name, width, height, x, y, scale, focused,
//             active_workspace: {id, name}, special_workspace: {id, name}|null}
//   Workspace {id, name, monitor, monitor_id, windows}
//   DockItem {kind, key, label, icon, windows: [address], pinned, active,
//             urgent, scratchpad, active_window, exec, actions,
//             terminal (the launcher's id when it runs in a terminal), path,
//             pin_index, glyph, window_meta: [WindowMeta], open_with,
//             unread, downloading, media}
//   WindowMeta {title, workspace, minimized, home, recency, group}
// window_meta runs index for index with windows. Addresses are kept as
// Hyprland's hex without 0x, lowercased (parseAddress).
//
// Foundation ports the pinned and running sections. The launcher,
// recording button, workspace strip, scratchpad, command tiles, tray,
// folders, drives, Trash, media and notification counts come with later
// sub-projects; each is marked where it goes.

// Where the dock parks minimized windows.
var MINIMIZED = "special:minimized"
// The tag a minimized window carries naming the workspace it goes back to.
var HOME_TAG = "omarchy-dock-home:"
var SCREENSAVER_CLASS = "org.omarchy.screensaver"
var COMMAND_KEY = "cmd:"
var LAUNCHER_KEY = "__launcher"
var SCRATCHPAD_KEY = "__scratchpad"
var WORKSPACE_KEY = "__ws:"
var TRAY_KEY = "__tray:"
var FOLDER_KEY = "__folder:"
var TRASH_KEY = "__trash"
var DRIVE_KEY = "__drive:"
var RECORDING_KEY = "__recording"
var SCRATCHPAD = "scratchpad"
var GLYPH_LAUNCHER = "\ue900"
var GLYPH_SCRATCHPAD = "\uf01c"
var GLYPH_COMMAND = "\uf120"
var GLYPH_TRAY = "\uf013"
var GLYPH_TRASH_EMPTY = "\uf1f8"
var GLYPH_TRASH_FULL = "\uf014"
var GLYPH_DOWNLOADS = "\uf019"
var GLYPH_DOCUMENTS = "\uf0f6"
var GLYPH_PICTURES = "\uf03e"
var GLYPH_HOME = "\uf015"
var GLYPH_FOLDER = "\uf07b"

// An address as the engine keeps it: no 0x, lowercased.
function parseAddress(s) {
  var t = String(s).trim()
  if (t.indexOf("0x") === 0) t = t.slice(2)
  return t.toLowerCase()
}

function isMinimizedClient(c) { return c.workspace.name === MINIMIZED }
function isSpecialClient(c) { return c.workspace.name.indexOf("special") === 0 }

// The class a window is matched by: its first class, which an app cannot
// change later, else the current one.
function clientMatchKey(c) { return c.initial_class ? c.initial_class : c.class }

function tabMates(c) {
  var out = []
  for (var i = 0; i < c.grouped.length; i++) {
    var a = parseAddress(c.grouped[i])
    if (a !== c.address) out.push(a)
  }
  return out
}

// The workspace a minimized window goes back to, from its tag.
function homeOf(tags) {
  for (var i = 0; i < tags.length; i++) {
    if (tags[i].indexOf(HOME_TAG) !== 0) continue
    var home = tags[i].slice(HOME_TAG.length)
    return home !== "" && home !== MINIMIZED ? home : null
  }
  return null
}

function windowMetaOf(c) {
  return {
    title: c.title,
    workspace: c.workspace.name,
    minimized: isMinimizedClient(c),
    home: homeOf(c.tags),
    recency: c.focus_history_id,
    group: tabMates(c),
  }
}

function emptyMeta() {
  return { title: "", workspace: "", minimized: false, home: null, recency: 0, group: [] }
}

// ── items ────────────────────────────────────────────────────────────────

function blankItem(kind, key) {
  return {
    kind: kind, key: key, label: "", icon: "", windows: [], pinned: false, active: false,
    urgent: false, scratchpad: false, active_window: null, exec: "", actions: [], terminal: null, path: null,
    pin_index: null, glyph: null, window_meta: [], open_with: null, unread: 0, downloading: 0, media: null,
    partitions: [], missing: false,
  }
}

// An automatic divider.
function separator() { return blankItem("separator", Names.SEPARATOR) }

// A divider the user placed at `pinIndex` in the pinned list.
function userSeparator(pinIndex) {
  var item = separator()
  item.key = Names.SEPARATOR + ":" + pinIndex
  item.pin_index = pinIndex
  return item
}

// Whether the item gets a running dot. Workspace tiles show fullness
// themselves, and command tiles never run anything.
function showsIndicator(item) {
  return item.kind !== "workspace" && item.kind !== "command" && running(item)
}

function running(item) { return item.windows.length > 0 }

// Separators take no input.
function interactive(item) { return item.kind !== "separator" }

// The number on the icon: unread notifications first, then downloads in
// progress, otherwise how many windows are open (when more than one).
function badge(item) {
  if (item.missing) return "?"
  if (item.unread > 0) return item.unread
  if (item.downloading > 0) return item.downloading
  return item.windows.length > 1 ? item.windows.length : null
}

function metaOf(item, address) {
  var at = item.windows.indexOf(address)
  return at < 0 ? null : (item.window_meta[at] || null)
}

function itemWindowMinimized(item, address) {
  var m = metaOf(item, address)
  return !!m && m.minimized
}

// Running, with every window minimized: its dot dims.
function allMinimized(item) {
  return item.windows.length > 0 && item.windows.every(function(w) { return itemWindowMinimized(item, w) })
}

// Of the item's minimized windows, the most recently focused (lowest
// focus-history id), which is the one minimized last.
function lastMinimized(item) {
  var best = null
  var bestRecency = Infinity
  for (var i = 0; i < item.windows.length; i++) {
    var w = item.windows[i]
    if (!itemWindowMinimized(item, w)) continue
    var m = metaOf(item, w)
    var r = m ? m.recency : 2147483647
    if (r < bestRecency) { best = w; bestRecency = r }
  }
  return best
}

// The launcher button (src/state/mod.rs).
function launcherItem(cfg) {
  var item = blankItem("launcher", LAUNCHER_KEY)
  item.label = "Omarchy"
  item.icon = cfg.launcher.icon
  item.pinned = true
  item.exec = Config.launcherCommand(cfg)
  item.glyph = GLYPH_LAUNCHER
  return item
}

// The tile for a `cmd:<id>` pin, or null when no command has that id. It
// claims no windows.
function commandItem(cfg, id, pinIndex) {
  var cmds = cfg.items.commands
  for (var i = 0; i < cmds.length; i++) {
    if (cmds[i].id !== id) continue
    var item = blankItem("command", COMMAND_KEY + id)
    item.label = cmds[i].label
    item.pinned = true
    item.exec = cmds[i].command
    item.pin_index = pinIndex
    item.glyph = cmds[i].glyph !== "" ? cmds[i].glyph : GLYPH_COMMAND
    return item
  }
  return null
}

// Whether the item is drawn as a glyph: only with one to draw, and when
// glyph_ui is on or the kind has nothing else to show.
function showsGlyph(item, glyphUi) {
  if (item.glyph === null || item.glyph === undefined) return false
  return !!glyphUi || item.kind === "command" || item.kind === "scratchpad" || item.kind === "recording"
}

// The n-th item that takes a hotkey number: apps and command tiles.
function nthApp(items, n) {
  var seen = 0
  for (var i = 0; i < items.length; i++) {
    if (items[i].kind !== "app" && items[i].kind !== "command") continue
    if (seen === n) return items[i]
    seen++
  }
  return null
}

// {key: n} for the items the dock-app keys reach, numbered 1 to 9 in the
// order nthApp counts them, for the numbers shown while the chord is held.
function appNumbers(items) {
  // Keys can be names a plain object inherits (Slots.newAnims).
  var out = Object.create(null)
  for (var n = 0; n < 9; n++) {
    var item = nthApp(items, n)
    if (item === null) break
    out[item.key] = n + 1
  }
  return out
}

// The workspace the dock calls current: the focused monitor's, else the
// first monitor's; null with no monitors.
function activeWorkspaceId(s) {
  var m = focusedMonitor(s)
  if (m === null && s.monitors.length > 0) m = s.monitors[0]
  return m === null ? null : m.active_workspace.id
}

// Whether any monitor has a special workspace open.
function specialIsOpen(s) {
  return s.monitors.some(function(m) { return !!m.special_workspace && m.special_workspace.name !== "" })
}

// The workspace a tile key names, or null for any other key.
function workspaceOf(key) {
  var k = String(key)
  return k.indexOf(WORKSPACE_KEY) === 0 ? k.slice(WORKSPACE_KEY.length) : null
}

// The workspace tiles (when enabled) and the scratchpad tile (when asked).
function workspaceItems(s, cfg) {
  var out = []
  var w = cfg.workspaces
  if (w.enabled) {
    var shown = []
    for (var i = 0; i < s.workspaces.length; i++) {
      var ws = s.workspaces[i]
      if (ws.name.indexOf("special") === 0) continue
      shown.push({ id: ws.id, name: ws.name })
    }
    // Hyprland destroys empty workspaces; the fixed row keeps its tiles.
    if (w.show_empty) {
      var top = Math.min(w.persistent, 10)
      for (var id = 1; id <= top; id++) {
        if (!shown.some(function(x) { return x.id === id })) shown.push({ id: id, name: String(id) })
      }
    }
    shown.sort(function(a, b) { return a.id - b.id })
    var active = activeWorkspaceId(s)
    for (var j = 0; j < shown.length; j++) {
      var sid = shown[j].id
      var windows = s.clients.filter(function(c) { return c.workspace.id === sid })
        .map(function(c) { return c.address })
      if (!w.show_empty && windows.length === 0 && sid !== active) continue
      var tile = blankItem("workspace", WORKSPACE_KEY + shown[j].name)
      tile.label = sid === 10 ? "0" : shown[j].name
      tile.windows = windows
      tile.active = active === sid
      out.push(tile)
    }
  }
  if (w.scratchpad) {
    var sp = blankItem("scratchpad", SCRATCHPAD_KEY)
    sp.label = "Scratchpad"
    sp.glyph = GLYPH_SCRATCHPAD
    sp.windows = scratchpadWindows(s)
    sp.active = specialIsOpen(s)
    sp.scratchpad = true
    out.push(sp)
  }
  return out
}

// What a left click does. Clicking the app in front minimizes its focused
// window; clicking from elsewhere goes to its first window on screen; an app
// with every window minimized gets back the one minimized last.
function click(item) {
  var a = item.active_window
  if (a !== null && item.windows.indexOf(a) >= 0 && !itemWindowMinimized(item, a))
    return { kind: "minimize", address: a }
  for (var i = 0; i < item.windows.length; i++) {
    if (!itemWindowMinimized(item, item.windows[i])) return { kind: "focus", address: item.windows[i] }
  }
  var last = lastMinimized(item)
  return last === null ? { kind: "launch" } : { kind: "restore", address: last }
}

// ── dragging ─────────────────────────────────────────────────────────────

// What dragging this item carries: {pin: n} (an entry of the pinned list, by
// its place), {app: key} (a running app that is not pinned), or null.
function dragged(item) {
  if (item.pin_index !== null && item.pin_index !== undefined) return { pin: item.pin_index }
  if (item.kind === "app" && running(item)) return { app: item.key }
  return null
}

// The item a drag started from, found again when it is dropped.
function findDragged(items, d) {
  for (var i = 0; i < items.length; i++) {
    var it = items[i]
    if (d.pin !== undefined) {
      if (it.pin_index === d.pin) return it
    } else if (it.pin_index === null && it.kind === "app" && it.key === d.app) {
      return it
    }
  }
  return null
}

// Which window a drop on a workspace tile sends: the focused one, else the
// first on screen, and only when every window is minimized, the one
// minimized last. {address, meta} or null.
function dropTarget(item) {
  var pick = null
  var a = item.active_window
  if (a !== null && a !== undefined && item.windows.indexOf(a) >= 0 && !itemWindowMinimized(item, a)) pick = a
  for (var i = 0; pick === null && i < item.windows.length; i++) {
    if (!itemWindowMinimized(item, item.windows[i])) pick = item.windows[i]
  }
  if (pick === null) pick = lastMinimized(item)
  if (pick === null) return null
  return { address: pick, meta: metaOf(item, pick) || emptyMeta() }
}

// The workspace a workspace or scratchpad tile stands for, or null.
function tileWorkspace(item) {
  if (item.kind === "scratchpad") return "special:scratchpad"
  if (item.kind === "workspace") return workspaceOf(item.key)
  return null
}

// What dropping the dragged item on a workspace tile does: send its window
// there, or unpark it when minimized (leaving its home tag behind). Null
// when the item is gone or has no window (dropping a pinned-but-closed app
// cannot mean anything, and never launches it).
function dropCommand(items, d, workspace) {
  var item = findDragged(items, d)
  if (!item) return null
  var target = dropTarget(item)
  if (target === null) return null
  if (target.meta.minimized)
    return { kind: "unpark", window: target.address, workspace: workspace, home: target.meta.home, group: target.meta.group }
  return { kind: "send_to_workspace", window: target.address, workspace: workspace }
}

// ── slot identity ────────────────────────────────────────────────────────

// The identity used to match an item against an updated list. Separators
// are interchangeable within their class (user-placed or automatic), since
// their key encodes a position that changes when one is dragged.
function matchKey(item) {
  if (item.kind !== "separator") return item.key
  return item.pin_index !== null ? "\u0000separator:user" : "\u0000separator:auto"
}

// For each position in `neu`, the position in `old` holding the same item,
// each old position claimed once; null when the item set changed.
function matchPermutation(old, neu) {
  if (old.length !== neu.length) return null
  var taken = old.map(function() { return false })
  var from = []
  for (var i = 0; i < neu.length; i++) {
    var want = matchKey(neu[i])
    var at = -1
    for (var j = 0; j < old.length; j++) {
      if (!taken[j] && matchKey(old[j]) === want) { at = j; break }
    }
    if (at < 0) return null
    taken[at] = true
    from.push(at)
  }
  return from
}

// ── pinned-list edits ────────────────────────────────────────────────────

// The pinned-list index a separator key refers to, or null for an
// automatic divider or anything else.
function separatorPinIndex(key) {
  var prefix = Names.SEPARATOR + ":"
  if (String(key).indexOf(prefix) !== 0) return null
  var rest = String(key).slice(prefix.length)
  return /^[0-9]+$/.test(rest) ? parseInt(rest, 10) : null
}

// Shifts list[index] by delta places, clamped at the ends (no wrap).
function moveInList(list, index, delta) {
  if (index >= list.length || list.length === 0) return false
  var target = Math.max(0, Math.min(list.length - 1, index + delta))
  if (target === index) return false
  var t = list[index]
  list[index] = list[target]
  list[target] = t
  return true
}

// Pins `key` so it lands before position `to`; one already pinned moves.
function pinAt(list, key, to) {
  to = Math.min(to, list.length)
  var at = list.indexOf(key)
  if (at >= 0) {
    list.splice(at, 1)
    if (at < to) to -= 1
  }
  list.splice(to, 0, key)
}

// Moves list[from] to before position `to`, shifting the rest.
function reorderInList(list, from, to) {
  if (from >= list.length || to > list.length || from === to) return false
  var item = list.splice(from, 1)[0]
  if (to > from) to -= 1
  list.splice(Math.min(to, list.length), 0, item)
  return true
}

// The pin edits as pure list functions: each returns the new list, or null
// when nothing would change (the caller then writes nothing).
function setPinned(list, key, pinned) {
  var out = list.filter(function(p) { return p !== key })
  if (pinned) out.push(key)
  return sameList(out, list) ? null : out
}

// `key`, when given, is the entry the caller saw at that position: a list
// that has changed since (a hand edit, another window) answers false, which
// the edit queue reports instead of touching some other entry.
function removePin(list, index, key) {
  if (key !== undefined && list[index] !== key) return false
  if (index < 0 || index >= list.length) return null
  var out = list.slice()
  out.splice(index, 1)
  return out
}

function reorderPin(list, from, to, key) {
  if (key !== undefined && list[from] !== key) return false
  var out = list.slice()
  return reorderInList(out, from, to) && !sameList(out, list) ? out : null
}

function pinKeyAt(list, key, to) {
  var out = list.slice()
  pinAt(out, key, to)
  return sameList(out, list) ? null : out
}

function sameList(a, b) {
  if (a.length !== b.length) return false
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

// The name omarchy-webapp-remove knows an app by, when it is an Omarchy web
// app: one whose launcher, in the user's applications folder, runs Omarchy's
// web-app wrapper (src/state/mod.rs omarchy_webapp_in). `entries` are the
// scanned desktop entries ({path, ...}); the launcher must be one of them.
function webappName(item, dataHome, entries) {
  var exec = item.exec || ""
  var wrapped = exec.indexOf("omarchy-launch-webapp") >= 0 || exec.indexOf("omarchy-webapp-handler") >= 0
  if (item.kind !== "app" || !wrapped || item.key.indexOf("/") >= 0) return null
  var launcher = dataHome + "/applications/" + item.key + ".desktop"
  for (var i = 0; i < entries.length; i++) if (entries[i].path === launcher) return item.key
  return null
}

function removeWebappCommand(name) {
  return "omarchy-webapp-remove " + Matcher.shellQuote(name)
}

// ── state ────────────────────────────────────────────────────────────────

function newState(entries) {
  return {
    matcher: Matcher.buildMatcher(entries),
    launchersKnown: true,
    clients: [],
    // Plain records of the system tray's items; see setTray.
    tray: [],
    // Grouped removable drives (drives.js group), the Trash's emptiness, the
    // count of downloads in progress and the folder they are counted in.
    drives: [],
    trash_empty: true,
    trash_dir: null,
    downloads: 0,
    downloads_dir: null,
    // Whether Omarchy is screen-recording; see setRecording.
    recording: false,
    // Media players as plain records, sorted by bus name; see setPlayers.
    players: [],
    // Unread notification counts by item key (noteNotice); they survive the
    // badges setting being switched off and on.
    // By item key, which can be a name a plain object inherits.
    unread: Object.create(null),
    // The home directory, for folderGlyph and the Downloads comparison.
    home: "",
    monitors: [],
    workspaces: [],
    focused: null,
    urgent: [],
    // Attention requests for windows not known yet: [{address, missed}].
    waiting_urgent: [],
    // The minimized window already on its way home after a focus from outside.
    recalled: null,
    // undefined: no focus burst running. Otherwise what was focused when it
    // started (null: nothing was).
    burst_from: undefined,
  }
}

// Replace the media players (records without titles); returns whether the
// set changed.
function setPlayers(s, records) {
  var sorted = records.slice().sort(function(a, b) { return a.bus < b.bus ? -1 : a.bus > b.bus ? 1 : 0 })
  var changed = JSON.stringify(sorted) !== JSON.stringify(s.players)
  s.players = sorted
  return changed
}

// Returns whether it changed.
function setRecording(s, on) {
  on = !!on
  var changed = s.recording !== on
  s.recording = on
  return changed
}

function recordingItem() {
  var item = blankItem("recording", RECORDING_KEY)
  item.label = "Stop recording"
  item.exec = Recording.STOP_COMMAND
  item.glyph = Recording.RECORDING_GLYPH
  return item
}

// `scanned` false: the first read of the launchers has not finished, so no
// pin can be said to have lost its launcher yet.
function setEntries(s, entries, scanned) {
  s.matcher = Matcher.buildMatcher(entries)
  s.launchersKnown = scanned !== false
}

function setClients(s, clients) {
  s.clients = clients
  // An urgent window that has since closed must not stay urgent.
  s.urgent = s.urgent.filter(function(a) { return clients.some(function(c) { return c.address === a }) })
  // A recalled window that is no longer parked has made its trip.
  if (s.recalled !== null && !clients.some(function(c) { return c.address === s.recalled && isMinimizedClient(c) }))
    s.recalled = null
}

// The tray's items as plain records, in the order Quickshell lists them:
// {id, title, status: "passive"|"active"|"needsattention", icon (an image
// URL, "" for none), has_menu, only_menu}.
function setTray(s, records) { s.tray = records }

function setDrives(s, drives) { s.drives = drives }
function setTrashEmpty(s, empty) { s.trash_empty = !!empty }
function setTrashDir(s, dir) { s.trash_dir = dir }
function setDownloadsDir(s, dir) { s.downloads_dir = dir }
function setHome(s, home) { s.home = home }

// Returns whether the count changed.
function setDownloads(s, n) {
  if (s.downloads === n) return false
  s.downloads = n
  return true
}

var trimSlash = Config.stripSlashes

// The mark on a folder's tile, by its directory's name (not its label: a
// renamed stack keeps its mark), then whether it is home.
function folderGlyph(path, home) {
  var p = trimSlash(path)
  var base = p.slice(p.lastIndexOf("/") + 1).toLowerCase()
  if (base === "downloads") return GLYPH_DOWNLOADS
  if (base === "documents") return GLYPH_DOCUMENTS
  if (base === "pictures" || base === "photos") return GLYPH_PICTURES
  if (home !== "" && p === trimSlash(home)) return GLYPH_HOME
  return GLYPH_FOLDER
}

// A folder stack, or null for a disabled one.
function folderItem(cfg, folder, s) {
  if (folder.enabled === false) return null
  var path = Config.stripSlashes(Config.expandTilde(folder.path, s.home))
  var item = blankItem("folder", FOLDER_KEY + path)
  item.label = folder.name
  item.icon = folder.icon ? folder.icon : "folder"
  item.path = path
  item.pinned = true
  item.glyph = folderGlyph(path, s.home)
  if (s.downloads_dir !== null && trimSlash(path) === trimSlash(s.downloads_dir)) item.downloading = s.downloads
  return item
}

function trashItem(s) {
  var item = blankItem("trash", TRASH_KEY)
  item.label = "Trash"
  item.icon = s.trash_empty ? "user-trash" : "user-trash-full"
  item.glyph = s.trash_empty ? GLYPH_TRASH_EMPTY : GLYPH_TRASH_FULL
  item.path = s.trash_dir
  item.pinned = true
  return item
}

function driveItem(drive) {
  var item = blankItem("drive", DRIVE_KEY + drive.id)
  item.label = drive.name
  item.icon = drive.icon
  item.glyph = drive.glyph
  item.pinned = true
  item.partitions = drive.partitions.map(function(p) {
    return { id: p.id, name: p.name, mounted: p.mounted }
  })
  return item
}

// The drive id behind a drive tile's key, or null for any other key.
function driveOf(key) {
  var k = String(key)
  return k.indexOf(DRIVE_KEY) === 0 ? k.slice(DRIVE_KEY.length) : null
}

// The key for each record: TRAY_KEY + id, with #2, #3... added to a repeated
// id in list order (an index in every key would rename slots whenever an
// earlier item left).
function trayKeys(records) {
  var seen = Object.create(null)
  return records.map(function(r) {
    var n = (seen[r.id] || 0) + 1
    seen[r.id] = n
    return TRAY_KEY + r.id + (n > 1 ? "#" + n : "")
  })
}

// The part of a tray key after TRAY_KEY, or null for any other key.
function trayKeyOf(key) {
  var k = String(key)
  return k.indexOf(TRAY_KEY) === 0 ? k.slice(TRAY_KEY.length) : null
}

// A tray item. It has no windows, so it never shows a running dot.
function trayItem(rec, key) {
  var item = blankItem("tray", key)
  item.label = rec.title || rec.id || ""
  item.icon = rec.icon
  item.urgent = rec.status === "needsattention"
  item.glyph = rec.icon === "" ? GLYPH_TRAY : null
  item.has_menu = !!rec.has_menu
  item.only_menu = !!rec.only_menu
  return item
}

function trayItems(s, cfg) {
  if (!cfg.tray.enabled) return []
  var keys = trayKeys(s.tray)
  var out = []
  for (var i = 0; i < s.tray.length; i++) {
    if (s.tray[i].status === "passive" && !cfg.tray.show_passive) continue
    out.push(trayItem(s.tray[i], keys[i]))
  }
  return out
}

function setMonitors(s, monitors) { s.monitors = monitors }

// Sorted by id: Hyprland reports creation order.
function setWorkspaces(s, workspaces) {
  s.workspaces = workspaces.slice().sort(function(a, b) { return a.id - b.id })
}

// Focusing a window clears its attention request.
function setFocused(s, address) {
  if (address !== null) s.urgent = s.urgent.filter(function(u) { return u !== address })
  s.focused = address
}

// Record an attention request. Returns whether it counts: a window in front
// has the user's attention already. A repeat counts again. A window not
// known yet waits for the next snapshot (Chromium asks for attention for its
// own new window just before Hyprland reports it, then focuses it).
function setUrgent(s, address) {
  if (s.focused === address) return false
  if (!clientByAddress(s, address)) {
    if (!s.waiting_urgent.some(function(w) { return w.address === address }))
      s.waiting_urgent.push({ address: address, missed: 0 })
    return false
  }
  if (s.urgent.indexOf(address) < 0) s.urgent.push(address)
  return true
}

// After a snapshot, decide the requests that waited for it: one from the
// window now in front is dropped, one from a window now known counts and is
// returned, one whose window has not turned up after two snapshots is
// forgotten.
function settleUrgent(s) {
  var counted = []
  var waiting = s.waiting_urgent
  s.waiting_urgent = []
  for (var i = 0; i < waiting.length; i++) {
    var w = waiting[i]
    if (s.focused === w.address) continue
    if (clientByAddress(s, w.address)) {
      if (s.urgent.indexOf(w.address) < 0) s.urgent.push(w.address)
      counted.push(w.address)
    } else if (w.missed < 1) {
      s.waiting_urgent.push({ address: w.address, missed: w.missed + 1 })
    }
  }
  return counted
}

// Hyprland reported focus landing on `address` (null: nothing). Returns
// whether that starts a burst for the caller to settle with settleFocus a
// moment later: opening special:minimized for one window, Hyprland focuses
// the one minimized last on the way.
function focusEvent(s, address) {
  var before = s.focused
  setFocused(s, address)
  var c = focusedClient(s)
  if (c !== null && isMinimizedClient(c) && s.burst_from === undefined) {
    s.burst_from = before
    return true
  }
  return false
}

// What the focus burst came to, once it is over: null, {kind: "hand_back"}
// (a parked window that never lost focus got it handed back; close the
// overlay, leave it parked) or {kind: "restore", client} (something outside
// focused a parked window: bring it back, once per trip). Only focus events
// count, never a snapshot.
function settleFocus(s) {
  if (s.burst_from === undefined) return null
  var before = s.burst_from
  s.burst_from = undefined
  var c = focusedClient(s)
  if (c === null || !isMinimizedClient(c)) return null
  if (s.recalled === c.address) return null
  if (before === c.address) return { kind: "hand_back" }
  s.recalled = c.address
  return { kind: "restore", client: c }
}

// The window minimized last: the most recently focused of the minimized ones.
function lastMinimizedClient(s) {
  var best = null
  for (var i = 0; i < s.clients.length; i++) {
    var c = s.clients[i]
    if (isMinimizedClient(c) && (best === null || c.focus_history_id < best.focus_history_id)) best = c
  }
  return best
}

// Every minimized window, one per tab group (Hyprland moves a group with any
// one of its windows), the one minimized last first, as lastMinimizedClient
// picks, and the oldest last.
function minimizedClients(s) {
  var seen = []
  var out = []
  for (var i = 0; i < s.clients.length; i++) {
    var c = s.clients[i]
    if (!isMinimizedClient(c) || seen.indexOf(c.address) >= 0) continue
    seen.push(c.address)
    seen = seen.concat(tabMates(c))
    out.push(c)
  }
  // Stable: windows with the same focus-history id keep the snapshot's order.
  return out.map(function(c, i) { return { c: c, i: i } })
    .sort(function(a, b) { return (a.c.focus_history_id - b.c.focus_history_id) || (a.i - b.i) })
    .map(function(x) { return x.c })
}

// What the scratchpad tile holds: stashed windows, not minimized ones
// (those are on a special workspace too).
function scratchpadWindows(s) {
  return s.clients.filter(function(c) { return isSpecialClient(c) && !isMinimizedClient(c) })
    .map(function(c) { return c.address })
}

function focusedClient(s) {
  if (s.focused === null) return null
  for (var i = 0; i < s.clients.length; i++) if (s.clients[i].address === s.focused) return s.clients[i]
  return null
}

function focusedMonitor(s) {
  for (var i = 0; i < s.monitors.length; i++) if (s.monitors[i].focused) return s.monitors[i]
  return null
}

function monitorByName(s, name) {
  for (var i = 0; i < s.monitors.length; i++) if (s.monitors[i].name === name) return s.monitors[i]
  return null
}

// Records that focus moved to monitor `name`, ahead of the next snapshot.
function setFocusedMonitor(s, name) {
  for (var i = 0; i < s.monitors.length; i++) s.monitors[i].focused = s.monitors[i].name === name
}

// Whether a window on a currently visible workspace is fullscreen. One
// parked on another workspace covers nothing here.
function hasFullscreen(s) {
  var visible = s.monitors.map(function(m) { return m.active_workspace.id })
  return s.clients.some(function(c) { return c.fullscreen > 0 && visible.indexOf(c.workspace.id) >= 0 })
}

function screensaverShowing(s) {
  return s.clients.some(function(c) { return c.class === SCREENSAVER_CLASS })
}

function clientByAddress(s, address) {
  for (var i = 0; i < s.clients.length; i++) if (s.clients[i].address === address) return s.clients[i]
  return null
}

function makeItem(s, key, label, icon, windows, pinned, exec, actions) {
  var item = blankItem("app", key)
  item.label = label
  item.icon = icon
  item.windows = windows
  item.pinned = pinned
  item.exec = exec
  item.actions = actions
  item.window_meta = windows.map(function(w) {
    var c = clientByAddress(s, w)
    return c ? windowMetaOf(c) : emptyMeta()
  })
  item.active_window = s.focused !== null && windows.indexOf(s.focused) >= 0 ? s.focused : null
  item.active = item.active_window !== null
  item.urgent = windows.some(function(w) { return s.urgent.indexOf(w) >= 0 })
  item.scratchpad = windows.length > 0
    && windows.every(function(w) { var c = clientByAddress(s, w); return !!c && isSpecialClient(c) })
    && !item.window_meta.every(function(m) { return m.minimized })
  return item
}

// What a middle-click on an app starts: a new window. The entry's own "New
// Window" action when it has one (launching some apps again only raises the
// window they have), otherwise the launch command, except for a web app
// pinned by its window class, whose command is "launch or focus" and so is
// swapped for a plain launch.
function newWindowCommand(item) {
  if (item.kind !== "app") return null
  for (var i = 0; i < item.actions.length; i++) {
    var id = item.actions[i].id.toLowerCase().replace(/[-_]/g, "")
    if (id === "newwindow" || id === "newemptywindow") {
      var exec = Desktop.launchLine(item.actions[i].exec, item.terminal)
      if (exec !== "") return exec
      break
    }
  }
  if (item.exec.indexOf("launch or focus webapp") >= 0) {
    var wa = Matcher.webappFromClass(item.key)
    if (wa) return "omarchy-launch-webapp " + Matcher.shellQuote(wa[1])
  }
  return item.exec !== "" ? item.exec : null
}

// The id of an entry that runs in a terminal, or null.
function terminalId(entry) {
  return entry && entry.terminal ? entry.id : null
}

// The raw Exec line to open dropped files with, when the entry takes files
// (src/state/mod.rs open_with). Terminal apps are left out: launched bare
// with a file they would fail invisibly. Used by file drops, sub-project 4.
function openWith(entry) {
  return entry && !entry.terminal && Desktop.acceptsFiles(entry.exec) ? entry.exec : null
}

// What a file dropped on the item does: "open" it with the app, "trash" it,
// or null (the drop is refused). Web apps and terminal apps have no open_with.
function dropTargetFor(item) {
  if (item.kind === "trash") return "trash"
  if (item.kind === "app" && item.open_with) return "open"
  return null
}

// The pin each window belongs to, as an index into `pinned` per client, or -1.
// Every pin first takes the windows that report a class it expects, the first
// pin winning. A window left over goes to the first pin whose launcher the
// matcher gives it, which also knows a class by its last dotted part
// (com.nousresearch.hermes for Hermes): it would show that launcher's icon
// anyway, beside the pin's. A pin without a launcher has nothing to compare.
function pinOwners(s, pinned) {
  var owners = s.clients.map(function() { return -1 })
  var entries = pinned.map(function() { return null })
  for (var p = 0; p < pinned.length; p++) {
    var id = pinned[p].trim()
    if (id === Names.SEPARATOR || id.indexOf(COMMAND_KEY) === 0) continue
    entries[p] = Matcher.resolvePin(s.matcher, pinned[p])
    var expected = Matcher.expectedClasses(s.matcher, pinned[p])
    for (var i = 0; i < s.clients.length; i++) {
      if (owners[i] < 0 && expected.indexOf(clientMatchKey(s.clients[i]).toLowerCase()) >= 0) owners[i] = p
    }
  }
  for (var j = 0; j < s.clients.length; j++) {
    if (owners[j] >= 0) continue
    var e = Matcher.matchClass(s.matcher, clientMatchKey(s.clients[j]))
    if (e) owners[j] = entries.indexOf(e)
  }
  return owners
}

// The ordered dock: pinned apps (with user separators), an automatic
// divider, then running-but-unpinned apps.
function items(s, cfg) {
  var pinned = cfg.items.pinned
  var showRunning = cfg.items.show_running
  var out = []

  if (cfg.launcher.enabled) out.push(launcherItem(cfg))
  // While recording, a stop button follows the launcher.
  if (s.recording) out.push(recordingItem())
  var headEnd = out.length
  var strip = workspaceItems(s, cfg)
  if (strip.length > 0) {
    if (headEnd > 0) out.push(separator())
    out = out.concat(strip)
  }
  var stripEnd = out.length

  var owners = pinOwners(s, pinned)
  for (var p = 0; p < pinned.length; p++) {
    var id = pinned[p]
    if (id.trim() === Names.SEPARATOR) {
      out.push(userSeparator(p))
      continue
    }
    if (id.trim().indexOf(COMMAND_KEY) === 0) {
      var tile = commandItem(cfg, id.trim().slice(COMMAND_KEY.length), p)
      if (tile !== null) out.push(tile)
      continue
    }

    var entry = Matcher.resolvePin(s.matcher, id)
    var windows = []
    for (var i = 0; i < s.clients.length; i++) if (owners[i] === p) windows.push(s.clients[i].address)
    // A pin can name a Chromium web-app class directly, which is what
    // pinning an ad-hoc web app stores.
    var webapp = entry ? null : Matcher.webappFromClass(id)
    var item = makeItem(s, id,
      entry ? entry.name : webapp ? webapp[0] : id,
      entry && entry.icon !== "" ? entry.icon : webapp ? "web-browser" : id,
      windows, true,
      entry ? Desktop.entryCommand(entry) : webapp ? Matcher.webappCommand(id, webapp[1]) : "",
      entry ? entry.actions.slice() : [])
    item.pin_index = p
    item.terminal = terminalId(entry)
    item.open_with = openWith(entry)
    // Pinned, but there is no launcher for it (the app was uninstalled, or it
    // never had one) and no window of it is open: nothing to launch. Marked,
    // never unpinned behind the user's back.
    item.missing = s.launchersKnown && !entry && !webapp && windows.length === 0
    out.push(item)
  }

  var pinnedEnd = out.length
  // Minimized windows show even when running apps don't: their icon is the
  // only way back to them.
  if (showRunning || s.clients.some(isMinimizedClient)) {
    var groups = []
    for (var j = 0; j < s.clients.length; j++) {
      var c = s.clients[j]
      // Scratchpad windows show on its tile, not as apps.
      if (owners[j] >= 0 || (isSpecialClient(c) && !isMinimizedClient(c)) || (!showRunning && !isMinimizedClient(c)))
        continue
      var mk = clientMatchKey(c)
      var e = Matcher.matchClass(s.matcher, mk)
      var gkey = e ? e.id : mk
      var wa = e ? null : Matcher.webappFromClass(mk)
      var g = null
      for (var k = 0; k < groups.length; k++) if (groups[k].key === gkey) { g = groups[k]; break }
      if (g) { g.windows.push(c.address); continue }
      groups.push({
        key: gkey,
        label: e ? e.name : wa ? wa[0] : c.class,
        icon: e && e.icon !== "" ? e.icon : wa ? "web-browser" : c.class,
        windows: [c.address],
        exec: e ? Desktop.entryCommand(e) : wa ? Matcher.webappCommand(mk, wa[1]) : "",
        actions: e ? e.actions.slice() : [],
      })
    }
    // Fence running apps off from pinned ones when both sides have some.
    if (groups.length > 0 && pinnedEnd > 0) out.splice(pinnedEnd, 0, separator())
    for (var n = 0; n < groups.length; n++) {
      var gi = makeItem(s, groups[n].key, groups[n].label, groups[n].icon, groups[n].windows, false,
        groups[n].exec, groups[n].actions)
      var launcher = Matcher.byId(s.matcher, gi.key)
      gi.terminal = terminalId(launcher)
      gi.open_with = openWith(launcher)
      out.push(gi)
    }
  }

  if (stripEnd > headEnd && out.length > stripEnd) out.splice(stripEnd, 0, separator())

  var tailStart = out.length
  out = out.concat(trayItems(s, cfg))
  for (var f = 0; f < cfg.items.folders.length; f++) {
    var fi = folderItem(cfg, cfg.items.folders[f], s)
    if (fi !== null) out.push(fi)
  }
  if (cfg.items.show_drives) {
    for (var dr = 0; dr < s.drives.length; dr++) out.push(driveItem(s.drives[dr]))
  }
  if (cfg.items.show_trash) out.push(trashItem(s))
  if (out.length > tailStart && tailStart > 0) out.splice(tailStart, 0, separator())

  // Adjacent dividers collapse into one.
  var deduped = []
  for (var d = 0; d < out.length; d++) {
    var prev = deduped[deduped.length - 1]
    if (prev && prev.kind === "separator" && out[d].kind === "separator") continue
    deduped.push(out[d])
  }
  out = deduped
  // sub-project 4: media players (cfg.items.media_controls).
  while (out.length > 0 && out[0].kind === "separator") out.shift()
  while (out.length > 1 && out[out.length - 1].kind === "separator") out.pop()
  var badges = cfg.items.notification_badges
  for (var u = 0; u < out.length; u++) {
    if (out[u].kind !== "app") continue
    out[u].unread = badges ? (s.unread[out[u].key] || 0) : 0
    out[u].media = cfg.items.media_controls ? firstPlayer(s, out[u].key) : null
  }
  return out
}

// The first player (by bus name) that belongs to the item key, or null.
function firstPlayer(s, key) {
  for (var i = 0; i < s.players.length; i++) {
    if (Media.belongsTo(s.players[i], key)) return s.players[i]
  }
  return null
}

// Notifications -> badges (src/state/mod.rs notice_target, same_site).

var ALIASES = [["gmail.com", "mail.google.com"], ["outlook.com", "outlook.live.com"]]

function endsWith(s, suffix) {
  return s.length >= suffix.length && s.slice(s.length - suffix.length) === suffix
}

// Whether two hosts are the same site as far as a user is concerned: www.
// and m. never matter; beyond `exact` a subdomain matches its parent and the
// ALIASES are the same site.
function sameSite(a, b, exact) {
  function norm(h) {
    h = h.toLowerCase().replace(/\.+$/, "")
    if (h.indexOf("www.") === 0) return h.slice(4)
    if (h.indexOf("m.") === 0) return h.slice(2)
    return h
  }
  a = norm(a)
  b = norm(b)
  if (a === b) return true
  if (exact) return false
  if (endsWith(a, "." + b) || endsWith(b, "." + a)) return true
  for (var i = 0; i < ALIASES.length; i++) {
    var x = ALIASES[i][0], y = ALIASES[i][1]
    if ((a === x && b === y) || (a === y && b === x)) return true
  }
  return false
}

function appHost(item) {
  var host = Matcher.webappHost(item.exec)
  if (host !== null) return host
  var wa = Matcher.webappFromClass(item.key)
  return wa ? Matcher.webappHost("--app=" + wa[1]) : null
}

// The key of the dock icon a notification belongs to, or null. A browser
// notification belongs to the web app for its site when there is one, and
// otherwise to whatever the sender names: its desktop id, then its app name.
function noticeTarget(items, notice) {
  var apps = items.filter(function(i) { return i.kind === "app" })
  var i
  if (notice.origin) {
    for (var pass = 0; pass < 2; pass++) {
      for (i = 0; i < apps.length; i++) {
        var host = appHost(apps[i])
        if (host !== null && sameSite(host, notice.origin, pass === 0)) return apps[i].key
      }
    }
  }
  function named(name) {
    if (!name) return null
    var lower = name.toLowerCase()
    for (var k = 0; k < apps.length; k++) {
      var key = apps[k].key.toLowerCase()
      if (key === lower || key.split(".").pop() === lower) return apps[k].key
    }
    return null
  }
  var found = named(notice.desktop_entry) || named(notice.app_name)
  if (found !== null) return found
  if (notice.app_name) {
    for (i = 0; i < apps.length; i++) {
      if (apps[i].label.toLowerCase() === notice.app_name.toLowerCase()) return apps[i].key
    }
  }
  return null
}

// Count a notification for the app it belongs to, unless that app is in
// front (seen as it arrived). Returns whether it was counted.
function noteNotice(s, items, notice) {
  var key = noticeTarget(items, notice)
  if (key === null) return false
  for (var i = 0; i < items.length; i++) {
    if (items[i].key === key && items[i].active) return false
  }
  s.unread[key] = (s.unread[key] || 0) + 1
  return true
}

// Clear the count of every app with a focused window: looking at it is
// what reading means. Returns whether anything changed.
function clearSeen(s, items) {
  var changed = false
  for (var key in s.unread) {
    for (var i = 0; i < items.length; i++) {
      if (items[i].active && items[i].key === key) {
        delete s.unread[key]
        changed = true
        break
      }
    }
  }
  return changed
}
