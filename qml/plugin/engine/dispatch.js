.pragma library
.import "state.js" as State

// Hyprland 0.56 dispatch strings (src/hypr/dispatch.rs). Dispatch takes Lua
// expressions (`hyprctl dispatch 'hl.dsp.…'`), and every dispatcher names
// its window by address, never "the focused window".

// A Lua string literal that nothing inside can break out of: backslash and
// quote escaped, control characters as decimal escapes.
function luaStr(s) {
  var out = "'"
  var str = String(s)
  for (var i = 0; i < str.length; i++) {
    var c = str[i]
    var code = str.charCodeAt(i)
    if (c === "\\") out += "\\\\"
    else if (c === "'") out += "\\'"
    else if (code < 0x20 || code === 0x7f) out += "\\" + ("00" + code).slice(-3)
    else out += c
  }
  return out + "'"
}

// An address as dispatchers take it: 0x and lowercase, whichever form it
// came in.
function normalizeAddress(a) {
  return "0x" + State.parseAddress(a)
}

function focusWindowExpr(address) {
  return "hl.dsp.focus({ window = " + luaStr("address:" + normalizeAddress(address)) + " })"
}

function execExpr(command) {
  return "hl.dsp.exec_cmd(" + luaStr(command) + ")"
}

function dispatchArgv(expr) {
  return ["hyprctl", "dispatch", expr]
}
