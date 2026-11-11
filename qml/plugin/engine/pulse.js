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
