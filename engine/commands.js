.pragma library
.import "state.js" as State
.import "config.js" as Config
.import "dispatch.js" as Dispatch
.import "minimize.js" as Minimize

// What the dock asks the system to do, as plain objects (ported from
// DockCommand, src/runtime.rs). Service.qml runs them; nothing here touches
// Hyprland. Addresses are in State.parseAddress form.

function minimizeCommand(address, meta) {
  return { kind: "minimize", window: address, workspace: meta.workspace, stale_home: meta.home, group: meta.group.slice() }
}

function restoreCommand(address, meta) {
  return { kind: "restore", window: address, home: meta.home, group: meta.group.slice() }
}

// Put a minimized window back on its home workspace, else on `current`,
// without going there with it.
function sendHomeCommand(address, meta, current) {
  return { kind: "unpark", window: address, workspace: Minimize.restoreTarget(meta.home, current),
    home: meta.home, group: meta.group.slice() }
}

// Bring one window to the front: restored if minimized, else focused.
function openWindowCommand(address, meta) {
  if (meta && meta.minimized) return restoreCommand(address, meta)
  return { kind: "focus", window: address }
}

// What a left-click on an item sends, if anything. The dock's own tiles
// go by kind first: a workspace tile that holds windows must not focus one.
function forClick(item) {
  switch (item.kind) {
  case "launcher":
    if (item.exec === "") return null
    // Omarchy's own toggle is only an IPC call: nothing to move out.
    return { kind: item.exec === Config.DEFAULT_LAUNCHER_COMMAND ? "exec" : "launch_shell", command: item.exec }
  case "recording":
    return { kind: "exec", command: item.exec }
  case "command":
    return item.exec !== "" ? { kind: "launch_shell", command: item.exec, pulse: true } : null
  case "workspace":
    return { kind: "focus_workspace", name: State.workspaceOf(item.key) }
  case "scratchpad":
    return { kind: "toggle_special", name: State.SCRATCHPAD }
  case "tray":
    return item.only_menu ? { kind: "tray_menu", key: item.key } : { kind: "tray_activate", key: item.key }
  case "folder":
  case "trash":
    return { kind: "stack_menu", key: item.key }
  case "drive":
    if (item.partitions.length === 0) return null
    // Mounting can take a moment, hence the pulse.
    if (item.partitions.length === 1) return { kind: "drive_open", id: item.partitions[0].id, pulse: true }
    return { kind: "drive_menu", key: item.key, eject: false }
  }
  // A pin with no launcher has nothing to launch: its menu says so.
  if (item.missing) return { kind: "window_menu" }
  var click = State.click(item)
  var metaFor = function(a) { return State.metaOf(item, a) || State.emptyMeta() }
  if (click.kind === "launch") return item.exec !== "" ? { kind: "launch", command: item.exec } : null
  if (click.kind === "focus") return { kind: "focus", window: click.address }
  if (click.kind === "minimize") return minimizeCommand(click.address, metaFor(click.address))
  return restoreCommand(click.address, metaFor(click.address))
}

// What a middle-click sends: a tray item's secondary action, another window
// of an app; nothing for the rest.
function forMiddleClick(item) {
  if (item.kind === "tray") return { kind: "tray_secondary", key: item.key }
  var command = State.newWindowCommand(item)
  return command === null ? null : { kind: "launch", command: command, pulse: true }
}

// Whether the tile breathes for `cmd`: a launch of an app or a command tile.
function pulses(cmd, item) {
  if (cmd.kind !== "launch" && cmd.kind !== "launch_shell") return false
  return !!cmd.pulse || item.kind === "app"
}

// What a right-click opens: "window_menu", "tray_menu", "stack_menu",
// "drive_menu_eject", "separator_menu", "launcher_menu", or null.
function rightClickAction(item) {
  if (item.kind === "launcher") return "launcher_menu"
  if (item.kind === "app" || item.kind === "command") return "window_menu"
  if (item.kind === "separator" && item.pin_index !== null && item.pin_index !== undefined) return "separator_menu"
  if (item.kind === "folder" || item.kind === "trash") return "stack_menu"
  if (item.kind === "drive") return "drive_menu_eject"
  if (item.kind === "tray" && item.has_menu) return "tray_menu"
  return null
}

// ── Lua chunks ───────────────────────────────────────────────────────────
// hyprctl eval runs these in order, atomically.

function stepToLua(step, address, group) {
  if (step.kind === "tag") {
    var out = [Dispatch.tagWindowExpr(address, step.tag)]
    for (var i = 0; i < group.length; i++) out.push(Dispatch.tagWindowExpr(group[i], step.tag))
    return out.map(wrap)
  }
  if (step.kind === "move") return [wrap(Dispatch.moveWindowExpr(address, step.workspace, step.follow))]
  return [wrap(Dispatch.focusWindowExpr(address))]
}

function wrap(expr) { return "hl.dispatch(" + expr + ")" }

// Each tag step goes to the window and every tab mate (Hyprland moves a
// group with any one of its windows); move and focus target the window only.
function stepsToLua(steps, address, group) {
  var parts = []
  for (var i = 0; i < steps.length; i++) parts = parts.concat(stepToLua(steps[i], address, group))
  return parts.join("; ")
}

function minimizeChunk(cmd) {
  return stepsToLua(Minimize.minimizeSteps(cmd.workspace, cmd.stale_home), cmd.window, cmd.group)
}

// The move and focus of a restore. The untag is left out: it runs only
// once a later snapshot shows the window off special:minimized, so a move
// that failed never loses the home (see pendingUntag, untagsDue).
function restoreChunk(cmd, current, closeMinimized) {
  var steps = Minimize.restoreSteps(cmd.home, current).filter(function(s) { return s.kind !== "tag" })
  var lua = stepsToLua(steps, cmd.window, cmd.group)
  return closeMinimized ? wrap(Dispatch.toggleSpecialExpr(State.MINIMIZED)) + "; " + lua : lua
}

function pendingUntag(cmd) {
  if (cmd.home === null || cmd.home === undefined) return null
  return { window: cmd.window, group: cmd.group.slice(), tag: "-" + State.HOME_TAG + cmd.home }
}

function untagsDue(pending, clients) {
  var due = []
  var keep = []
  for (var i = 0; i < pending.length; i++) {
    var c = null
    for (var j = 0; j < clients.length; j++) if (clients[j].address === pending[i].window) c = clients[j]
    if (c === null) continue
    if (State.isMinimizedClient(c)) keep.push(pending[i])
    else due.push(pending[i])
  }
  return { due: due, keep: keep }
}

function needsCloseMinimized(monitors) {
  for (var i = 0; i < monitors.length; i++) {
    var sw = monitors[i].special_workspace
    if (sw && sw.name === State.MINIMIZED) return true
  }
  return false
}

// The expression that closes an open special:minimized, or null when no
// monitor shows it (toggling then would open it).
function closeMinimizedExpr(monitors) {
  return needsCloseMinimized(monitors) ? Dispatch.toggleSpecialExpr(State.MINIMIZED) : null
}
