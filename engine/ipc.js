.pragma library

// The dock's shell commands: `omarchy-shell omarchy-dock <verb> [arg]`, the
// `omarchy-dockctl` verbs that make sense inside a plugin (src/ipc_ctl.rs
// parse). The ShellIpc in Service.qml declares exactly these functions; the
// shell's fast path calls one only when the argument count matches, and
// passes every argument as a string.

var VERBS = [
  { name: "activate", arity: 1 },
  { name: "minimize", arity: 0 },
  { name: "restore", arity: 0 },
  { name: "restoreAll", arity: 0 },
  { name: "reveal", arity: 0 },
  { name: "hide", arity: 0 },
  { name: "toggleAutohide", arity: 0 },
  { name: "settings", arity: 0 },
  { name: "apps", arity: 0 },
  { name: "showNumbers", arity: 0 },
  { name: "hideNumbers", arity: 0 },
]

// `activate n` names the n-th app from 1, as keybindings read; the index
// from 0, or null for anything but a plain positive integer. Zero would
// silently mean "last item" if it were just decremented; nothing is
// trimmed or rounded.
function activateIndex(arg) {
  if (typeof arg !== "string" || !/^[1-9][0-9]*$/.test(arg)) return null
  var n = Number(arg)
  return Number.isSafeInteger(n) ? n - 1 : null
}
