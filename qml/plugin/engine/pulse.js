.pragma library

// Launch feedback (src/ui/dock.rs). A clicked app's hover plate breathes
// on a sine ease-in-out, the shell's own motion vocabulary, until the app
// has a window or PULSE_TIMEOUT_S passes.

// One breath, peak to trough and back.
var PULSE_PERIOD_S = 1.1
// The fill's floor mid-breath: dim, but never gone.
var PULSE_FLOOR = 0.3
// An app that never shows a window stops breathing after this long.
var PULSE_TIMEOUT_S = 10

// The plate's fill level t seconds into a pulse: full at the click, down to
// the floor and back once per period.
function pulseLevel(t) {
  var wave = (1 + Math.cos(2 * Math.PI * t / PULSE_PERIOD_S)) / 2
  return PULSE_FLOOR + (1 - PULSE_FLOOR) * wave
}

// ── attention ────────────────────────────────────────────────────────────
// A window asking for attention breathes its icon's plate in the urgent
// colour, three times, starting and ending dark.

var ATTENTION_S = 3.5
var ATTENTION_BREATHS = 3
var ATTENTION_PEAK = 0.55

function attentionLevel(t) {
  if (t < 0 || t >= ATTENTION_S) return 0
  var s = Math.sin(Math.PI * t / (ATTENTION_S / ATTENTION_BREATHS))
  return ATTENTION_PEAK * s * s
}

// A launch pulse waits for the app's first window when it has none; one
// that is running already breathes once.
function launchPulse(item) {
  return { t: 0, until_window: item.kind === "app" && item.windows.length === 0, attention: false }
}

function attentionPulse() {
  return { t: 0, until_window: false, attention: true }
}

function pulseOver(p, hasWindows) {
  if (p.attention) return p.t >= ATTENTION_S
  return p.t >= PULSE_TIMEOUT_S || (p.until_window ? hasWindows : p.t >= PULSE_PERIOD_S)
}

function pulseLevelOf(p) {
  return p.attention ? attentionLevel(p.t) : pulseLevel(p.t)
}

// A repeat request while attention is already breathing does not restart it.
function startAttention(current) {
  return current && current.attention ? current : attentionPulse()
}
