.pragma library
.import "names.js" as Names
.import "matcher.js" as Matcher
.import "desktop.js" as Desktop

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
//             urgent, scratchpad, active_window, exec, actions, path,
//             pin_index, glyph, window_meta: [WindowMeta], open_with,
//             unread, downloading}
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
    urgent: false, scratchpad: false, active_window: null, exec: "", actions: [], path: null,
    pin_index: null, glyph: null, window_meta: [], open_with: null, unread: 0, downloading: 0,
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

// ── state ────────────────────────────────────────────────────────────────

function newState(entries) {
  return {
    matcher: Matcher.buildMatcher(entries),
    clients: [],
    monitors: [],
    workspaces: [],
    focused: null,
    urgent: [],
  }
}

function setEntries(s, entries) { s.matcher = Matcher.buildMatcher(entries) }

function setClients(s, clients) {
  s.clients = clients
  // An urgent window that has since closed must not stay urgent.
  s.urgent = s.urgent.filter(function(a) { return clients.some(function(c) { return c.address === a }) })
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

// The raw Exec line to open dropped files with, when the entry takes files
// (src/state/mod.rs open_with). Terminal apps are left out: launched bare
// with a file they would fail invisibly. Used by file drops, sub-project 4.
function openWith(entry) {
  return entry && !entry.terminal && Desktop.acceptsFiles(entry.exec) ? entry.exec : null
}

// The ordered dock: pinned apps (with user separators), an automatic
// divider, then running-but-unpinned apps.
function items(s, cfg) {
  var pinned = cfg.items.pinned
  var showRunning = cfg.items.show_running
  var out = []

  // sub-project 3: the launcher (cfg.launcher.enabled) leads here.
  // sub-project 4: the recording stop button follows it.
  var headEnd = out.length
  // sub-project 3: the workspace strip and scratchpad tile (cfg.workspaces).
  var stripEnd = out.length

  var claimed = s.clients.map(function() { return false })
  for (var p = 0; p < pinned.length; p++) {
    var id = pinned[p]
    if (id.trim() === Names.SEPARATOR) {
      out.push(userSeparator(p))
      continue
    }
    // sub-project 3: command tiles (`cmd:<id>` pins, cfg.items.commands).
    if (id.trim().indexOf(COMMAND_KEY) === 0) continue

    var entry = Matcher.resolvePin(s.matcher, id)
    var expected = Matcher.expectedClasses(s.matcher, id)
    var windows = []
    for (var i = 0; i < s.clients.length; i++) {
      if (claimed[i]) continue
      var key = clientMatchKey(s.clients[i]).toLowerCase()
      if (expected.indexOf(key) >= 0) {
        claimed[i] = true
        windows.push(s.clients[i].address)
      }
    }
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
    item.open_with = openWith(entry)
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
      if (claimed[j] || (isSpecialClient(c) && !isMinimizedClient(c)) || (!showRunning && !isMinimizedClient(c)))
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
      gi.open_with = openWith(Matcher.byId(s.matcher, gi.key))
      out.push(gi)
    }
  }

  if (stripEnd > headEnd && out.length > stripEnd) out.splice(stripEnd, 0, separator())

  var tailStart = out.length
  // sub-project 3: tray (cfg.tray), folder stacks (cfg.items.folders),
  // drives (cfg.items.show_drives) and Trash (cfg.items.show_trash) go here.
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
  // sub-project 4: unread notification counts (cfg.items.notification_badges).
  return out
}
