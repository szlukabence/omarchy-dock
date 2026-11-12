.pragma library

// Turns scroll-wheel input into workspace steps (src/ui/dock.rs).

// Touchpad pixels per step.
var SCROLL_STEP_PX = 40

// Adds `dy` to what is pending and takes the whole steps out of it. `unit`
// is "wheel" (dy in notches, one notch a step) or "pixels" (dy in px).
// Positive is forward (scroll down). The remainder carries over, and can be
// negative after a change of direction.
function wheelSteps(pending, dy, unit) {
  var total = pending + (unit === "pixels" ? dy / SCROLL_STEP_PX : dy)
  var steps = Math.trunc(total) + 0
  return { steps: steps, pending: total - steps }
}

// What a wheel event means: {dy, unit} for wheelSteps, positive forward.
// With no scroll phase it is a mouse wheel, 120 angle units a notch. Any
// other phase is a touchpad gesture, 8 angle units a pixel. pixelDelta is
// not used: measured live, a mouse notch reports -15 and a gesture -30 or 0.
function wheelInput(angleY, pixelY, phase) {
  if (phase === 0) return { dy: -angleY / 120 + 0, unit: "wheel" }
  return { dy: -angleY / 8 + 0, unit: "pixels" }
}

// The workspace `step` places from `current` (an index into `names`, or null
// when something off the strip is in front), wrapping at the ends. Off the
// strip, forward starts before the first and back after the last.
function scrolledWorkspace(names, current, step) {
  var n = names.length
  if (n === 0 || step === 0) return null
  var from = current !== null && current !== undefined ? current : (step > 0 ? -1 : n)
  return names[(((from + step) % n) + n) % n]
}
