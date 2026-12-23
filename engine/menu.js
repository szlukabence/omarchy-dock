.pragma library
.import "state.js" as State
.import "desktop.js" as Desktop
.import "commands.js" as Commands
.import "media.js" as Media
.import "omarchy.js" as Omarchy

// The right-click window menu as plain rows (src/ui/menu.rs build).

// Workspaces offered as move targets: the nine Omarchy binds to SUPER+1..9.
var MOVE_TARGETS = 9
var SCRATCHPAD = "special:scratchpad"
var GLYPH_RESTORE = ""
var GLYPH_MINIMIZE = ""
var GLYPH_MOVE = ""

function windowRow(item, address) {
  var meta = State.metaOf(item, address) || State.emptyMeta()
  var ws = meta.workspace
  if (ws.indexOf("special:") === 0) ws = ws.slice("special:".length)
  return {
    kind: "window",
    address: address,
    title: meta.title !== "" ? meta.title : item.label,
    workspace: ws,
    // The workspace as Hyprland names it (special: kept), for the move targets.
    raw_workspace: meta.workspace,
    minimized: meta.minimized,
    open: Commands.openWindowCommand(address, meta),
    toggle: meta.minimized
      ? { glyph: GLYPH_RESTORE, tip: "Restore", command: Commands.restoreCommand(address, meta) }
      : { glyph: GLYPH_MINIMIZE, tip: "Minimize", command: Commands.minimizeCommand(address, meta) },
    // A moved minimized window would keep a stale home tag.
    can_move: !meta.minimized,
  }
}

// `live` (optional) is the item's live media player, for the now-playing
// block; `webapp` (optional) the name State.webappName found for the item.
function menuRows(item, live, webapp) {
  if (item.kind === "separator") return []
  var rows = live ? Media.nowPlayingRows(live) : []
  if (item.missing) rows.push({ kind: "heading", text: "No launcher found" })
  if (item.windows.length > 0) {
    rows.push({ kind: "heading", text: item.windows.length === 1 ? "Window" : "Windows" })
    for (var i = 0; i < item.windows.length; i++) rows.push(windowRow(item, item.windows[i]))
    rows.push({ kind: "separator" })
  }
  for (var j = 0; j < item.actions.length; j++) {
    var exec = Desktop.launchLine(item.actions[j].exec, item.terminal)
    if (exec === "") continue
    rows.push({ kind: "action", label: item.actions[j].name, command: { kind: "launch", command: exec } })
  }
  rows.push({ kind: "separator" })
  // Only apps and command tiles can be kept in the dock.
  if (item.kind === "app" || item.kind === "command") {
    rows.push({
      kind: "pin",
      label: item.pinned ? "Remove from Dock" : "Keep in Dock",
      key: item.key,
      pinned: !!item.pinned,
      command: { kind: "set_pinned", key: item.key, pinned: !item.pinned },
    })
  }
  if (webapp) {
    // Armed by a first click; the second runs `commands`: unpin first, so the
    // dock keeps no tile for an app whose launcher is about to go.
    var removal = []
    if (item.pinned) removal.push({ kind: "set_pinned", key: item.key, pinned: false })
    removal.push({ kind: "exec", command: State.removeWebappCommand(webapp) })
    rows.push({ kind: "webapp", name: webapp, label: "Remove Web App…",
      armed_label: "Click again to remove " + item.label, commands: removal })
  }
  if (State.running(item)) {
    rows.push({
      kind: "quit",
      label: item.windows.length > 1 ? "Quit All" : "Quit",
      commands: item.windows.map(function(w) { return { kind: "close", window: w } }),
    })
  }
  // Separators never lead, trail, double or follow a heading.
  var out = []
  for (var k = 0; k < rows.length; k++) {
    if (rows[k].kind === "separator" && (out.length === 0 || out[out.length - 1].kind === "separator"
        || out[out.length - 1].kind === "heading")) continue
    out.push(rows[k])
  }
  while (out.length > 0 && out[out.length - 1].kind === "separator") out.pop()
  return out
}

// The menu of a user separator: one row that takes it out of the pinned list.
function separatorRows(item) {
  return [
    { kind: "heading", text: "Separator" },
    { kind: "remove_pin", label: "Remove separator", index: item.pin_index,
      command: { kind: "remove_pin", index: item.pin_index, key: "---" } },
  ]
}

function moveTargets(meta) {
  var workspaces = []
  for (var i = 1; i <= MOVE_TARGETS; i++) {
    var name = String(i)
    workspaces.push({ name: name, disabled: meta.workspace === name })
  }
  return { workspaces: workspaces, scratchpad: { disabled: meta.workspace === SCRATCHPAD } }
}

// A chosen move target (never follows the window).
function sendToWorkspaceCommand(address, workspace) {
  return { kind: "send_to_workspace", window: address, workspace: workspace }
}

// Menus open on the side facing away from the screen edge.
function menuSide(position) {
  if (position === "bottom") return "up"
  if (position === "top") return "down"
  if (position === "left") return "right"
  return "left"
}

// Where the "Move to workspace" panel sits relative to the menu (its top
// left corner), for a window row at `rowY` (menu-relative). Beside the menu
// on the preferred side, the other side only when that runs off the surface;
// never past the menu's edge-side bound, so it cannot cover the dock.
// g: {position, side, menuX, menuY, menuW, menuH, panelW, panelH, surfaceW,
//     surfaceH, gap}
function movePanelSpot(g) {
  var right = g.menuW + g.gap
  var left = -g.panelW - g.gap
  var pref = g.side === "right" ? right : left
  var alt = g.side === "right" ? left : right
  var fits = function(x) { return g.menuX + x >= 0 && g.menuX + x + g.panelW <= g.surfaceW }
  var x = fits(pref) ? pref : (fits(alt) ? alt : pref)
  // Beside a side dock the panel stays on the far side of the menu.
  if (g.position === "left" && x < 0) x = pref
  if (g.position === "right" && x > 0) x = pref
  x = Math.max(-g.menuX, Math.min(x, g.surfaceW - g.menuX - g.panelW))
  if (g.position === "left") x = Math.max(x, 0)
  if (g.position === "right") x = Math.min(x, g.menuW - g.panelW)

  var lo = -g.menuY
  var hi = g.surfaceH - g.menuY - g.panelH
  if (g.position === "bottom") hi = Math.min(hi, g.menuH - g.panelH)
  if (g.position === "top") lo = Math.max(lo, 0)
  var y = Math.min(Math.max(g.rowY, lo), hi)
  return { x: x, y: y }
}

// The launcher's right-click menu (src/ui/settings.rs build). `dnd` is the
// shell's Do Not Disturb answer: true, false, or null for no row.
function launcherRows(dnd) {
  var rows = [{ kind: "heading", text: "Omarchy" }]
  for (var i = 0; i < Omarchy.SURFACES.length; i++) {
    var surface = Omarchy.SURFACES[i]
    rows.push({ kind: "action", label: surface.label, command: { kind: "run", argv: surface.argv.slice() } })
    // The dock's own app grid, next to the menu.
    if (i === 0) rows.push({ kind: "action", label: "Apps…", command: { kind: "open_apps" } })
  }
  if (dnd === true || dnd === false) {
    rows.push({ kind: "state", label: "Do Not Disturb", value: dnd ? "On" : "Off", checked: dnd,
      command: { kind: "run", argv: Omarchy.DND_TOGGLE.slice() } })
  }
  rows.push({ kind: "separator" })
  rows.push({ kind: "heading", text: "Dock" })
  rows.push({ kind: "action", label: "Settings...", command: { kind: "open_settings" } })
  rows.push({ kind: "action", label: "Add separator", command: { kind: "add_separator" } })
  rows.push({ kind: "action", label: "Edit config file...", command: { kind: "open_config" } })
  return rows
}
