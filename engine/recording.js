.pragma library

// Screen recording (src/state/mod.rs). Omarchy's own indicator is the bar's;
// the dock shows a stop button beside the launcher while a recording runs.

var RECORDING_GLYPH = String.fromCodePoint(0xf0ec2)
// Omarchy's command for stopping a recording, what the bar's indicator runs.
var STOP_COMMAND = "omarchy-capture-screenrecording --stop-recording"

// `omarchy-capture-screenrecording --status` exits 0 while recording and 1
// otherwise. Any other end (never started, stopped) tells nothing: null.
function recordingFromStatus(code) { return code === 0 ? true : code === 1 ? false : null }
