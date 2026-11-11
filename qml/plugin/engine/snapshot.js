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
