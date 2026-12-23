.pragma library

// What the dock asks Omarchy's shell to raise from the launcher's right-click
// menu (src/omarchy.rs). A fixed list: these are the surfaces a dock has any
// business raising. Argument vectors only; nothing is run from here.

function menuRoute(route) {
  return ["omarchy-shell", "-q", "shell", "summon", "omarchy.menu", JSON.stringify({ menu: route })]
}

var SURFACES = [
  { label: "Omarchy menu", argv: menuRoute("root") },
  { label: "Themes…", argv: menuRoute("appearance.theme") },
  { label: "Backgrounds…", argv: menuRoute("appearance.background") },
  { label: "Clipboard…", argv: ["omarchy-shell", "-q", "shell", "toggle", "omarchy.clipboard"] },
  { label: "Emojis…", argv: ["omarchy-shell", "-q", "shell", "toggle", "omarchy.emojis"] },
]

var HIDE_MENU = ["omarchy-shell", "-q", "shell", "hide", "omarchy.menu"]

var DND_QUERY = ["omarchy-shell", "notifications", "isDnd"]
var DND_TOGGLE = ["omarchy-shell", "-q", "notifications", "toggleDnd"]

// The shell's answer to isDnd: true, false, or null when it did not answer
// (no row is offered then).
function parseDnd(stdout) {
  if (typeof stdout !== "string") return null
  var s = stdout.trim()
  if (s === "on" || s === "true") return true
  if (s === "off" || s === "false") return false
  return null
}
