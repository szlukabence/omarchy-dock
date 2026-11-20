.pragma library
.import "state.js" as State

// Minimize and restore as plain steps, ported from src/hypr/minimize.rs.
// A window is minimized iff it sits on special:minimized; the workspace it
// goes back to is a Hyprland tag on the window, so nothing is kept on disk.
//
// Steps: {kind: "tag", tag} ("+omarchy-dock-home:3" / "-…"),
//        {kind: "move", workspace, follow}, {kind: "focus"}.

function isHome(name) { return name !== "" && name !== State.MINIMIZED }

// A workspace as Hyprland's dispatchers accept it: numbers and special
// workspaces as they are, anything else by name (a bare word would create
// a new workspace).
function selector(name) {
  var n = String(name)
  if (/^[+-]?\d+$/.test(n) || n.indexOf("special:") === 0) return n
  return "name:" + n
}

// Where a restored window goes: home, else the workspace in front.
function restoreTarget(home, current) {
  return selector(home !== null && home !== undefined && isHome(home) ? home : current)
}

// Tag first, then move: the move is what makes the dock resync, and the
// snapshot it takes must already see where the window came from.
function minimizeSteps(workspace, staleHome) {
  var steps = []
  if (staleHome !== null && staleHome !== undefined) steps.push({ kind: "tag", tag: "-" + State.HOME_TAG + staleHome })
  steps.push({ kind: "tag", tag: "+" + State.HOME_TAG + workspace })
  steps.push({ kind: "move", workspace: State.MINIMIZED, follow: false })
  return steps
}

// Send the window home and follow it there, untag it, then focus it. The
// tag goes only once the move has worked.
function restoreSteps(home, current) {
  var steps = [{ kind: "move", workspace: restoreTarget(home, current), follow: true }]
  if (home !== null && home !== undefined) steps.push({ kind: "tag", tag: "-" + State.HOME_TAG + home })
  steps.push({ kind: "focus" })
  return steps
}

// A minimized window dropped on a workspace: send it there without
// following, then untag it.
function unparkSteps(home, workspace) {
  var steps = [{ kind: "move", workspace: workspace, follow: false }]
  if (home !== null && home !== undefined) steps.push({ kind: "tag", tag: "-" + State.HOME_TAG + home })
  return steps
}

// Who gets focus once `window` is parked away from `workspace`: the window
// used last that is still on screen there, never a tab mate.
function refocusTarget(clients, window, workspace) {
  var mates = []
  for (var i = 0; i < clients.length; i++) {
    if (clients[i].address === window) mates = State.tabMates(clients[i])
  }
  var best = null
  for (var j = 0; j < clients.length; j++) {
    var c = clients[j]
    if (c.address === window || mates.indexOf(c.address) >= 0) continue
    if (c.workspace.name !== workspace || !c.mapped || c.hidden) continue
    if (best === null || c.focus_history_id < best.focus_history_id) best = c
  }
  return best === null ? null : best.address
}
