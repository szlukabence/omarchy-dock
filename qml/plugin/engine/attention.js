.pragma library
.import "state.js" as State

// What a window asking for attention does to the dock (src/app.rs attend).

// Focus events in a burst settle this long before the dock acts on them.
var FOCUS_SETTLE_MS = 100

// The item that pulses: the first app holding the window, never a
// workspace or scratchpad tile that lists it too.
function attendTarget(items, address) {
  for (var i = 0; i < items.length; i++) {
    if (items[i].kind === "app" && items[i].windows.indexOf(address) >= 0) return items[i].key
  }
  return null
}

// Whether nothing is better left undisturbed: no fullscreen window, no
// screensaver, no screen recording.
function quiet(hasFullscreen, screensaver, recording) {
  return !hasFullscreen && !screensaver && !recording
}

function attendPlan(cfg, items, address, isQuiet) {
  return {
    key: cfg.items.urgent_pulse ? attendTarget(items, address) : null,
    reveal: !!cfg.autohide.reveal_on_attention && isQuiet,
  }
}
