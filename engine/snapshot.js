.pragma library
.import "state.js" as State

// Hyprland's JSON (Quickshell's lastIpcObject, the same objects `hyprctl -j`
// prints) turned into the engine's Client, Monitor and Workspace shapes, as
// the serde renames in src/hypr/model.rs read them. An object that lacks
// what identifies it (not reported yet) gives null and is skipped.

function num(v, d) { return typeof v === "number" ? v : d }
function wsRef(v) { return v && typeof v === "object" ? { id: num(v.id, 0), name: String(v.name || "") } : { id: 0, name: "" } }
function pair(v) { return Array.isArray(v) && v.length === 2 ? [v[0], v[1]] : [0, 0] }

function clientFromIpc(o) {
  if (!o || typeof o.address !== "string" || o.address === "") return null
  return {
    address: State.parseAddress(o.address),
    class: String(o.class || ""),
    title: String(o.title || ""),
    initial_class: String(o.initialClass || ""),
    workspace: wsRef(o.workspace),
    monitor: num(o.monitor, -1),
    pid: num(o.pid, 0),
    floating: !!o.floating,
    hidden: !!o.hidden,
    mapped: o.mapped !== false,
    fullscreen: num(o.fullscreen, 0),
    at: pair(o.at),
    size: pair(o.size),
    focus_history_id: num(o.focusHistoryID, 0),
    tags: Array.isArray(o.tags) ? o.tags.slice() : [],
    grouped: Array.isArray(o.grouped) ? o.grouped.slice() : [],
  }
}

// Also keeps `reserved` ([left, top, right, bottom]), which fitting the dock
// to its monitor needs.
function monitorFromIpc(o) {
  if (!o || typeof o.name !== "string" || o.name === "") return null
  return {
    id: num(o.id, 0),
    name: o.name,
    width: num(o.width, 0),
    height: num(o.height, 0),
    x: num(o.x, 0),
    y: num(o.y, 0),
    scale: num(o.scale, 1),
    focused: !!o.focused,
    active_workspace: wsRef(o.activeWorkspace),
    special_workspace: o.specialWorkspace ? wsRef(o.specialWorkspace) : null,
    reserved: Array.isArray(o.reserved) ? o.reserved.slice() : [0, 0, 0, 0],
  }
}

function workspaceFromIpc(o) {
  if (!o || typeof o.id !== "number") return null
  return {
    id: o.id,
    name: String(o.name || ""),
    monitor: String(o.monitor || ""),
    monitor_id: num(o.monitorID, 0),
    windows: num(o.windows, 0),
  }
}

// Splits `hyprctl --batch -j` output, several JSON values back to back, into
// those values. null when the text is cut short or not JSON.
function parseBatch(text) {
  var s = String(text)
  var out = []
  var i = 0
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++
    if (i >= s.length) break
    var start = i
    var depth = 0
    var inString = false
    for (; i < s.length; i++) {
      var c = s[i]
      if (inString) {
        if (c === "\\") i++
        else if (c === '"') inString = false
        continue
      }
      if (c === '"') inString = true
      else if (c === "[" || c === "{") depth++
      else if (c === "]" || c === "}") { depth--; if (depth === 0) { i++; break } }
    }
    if (depth !== 0 || inString) return null
    try { out.push(JSON.parse(s.slice(start, i))) } catch (e) { return null }
  }
  return out
}

// One consistent snapshot from `hyprctl --batch -j
// "clients;monitors;workspaces;activewindow"`: {clients, monitors,
// workspaces, focused}, or null when the reply is not those four values.
function snapshotFromBatch(text) {
  var v = parseBatch(text)
  if (!v || v.length !== 4 || !Array.isArray(v[0]) || !Array.isArray(v[1]) || !Array.isArray(v[2])) return null
  function keep(list, f) { return list.map(f).filter(function(x) { return x !== null }) }
  var active = v[3]
  return {
    clients: keep(v[0], clientFromIpc),
    monitors: keep(v[1], monitorFromIpc),
    workspaces: keep(v[2], workspaceFromIpc),
    focused: active && typeof active.address === "string" && active.address !== "" ? State.parseAddress(active.address) : null,
  }
}
