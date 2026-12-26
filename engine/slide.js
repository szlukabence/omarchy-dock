.pragma library
.import "spring.js" as Spring

// The auto-hide slide of one dock surface (struct Slide in src/ui/dock.rs).
//
// A hidden dock slides away along its depth but leaves a sliver at the
// screen edge, which still takes the pointer: reaching the edge peeks the
// dock back out.
//
// Slide {spring, hidden, peeking, held, away, edge, travel, extent, reach,
//        length, swap_waiting}
//   hidden   what the auto-hide policy wants
//   peeking  the pointer is over the surface; wins over policy
//   held     menus or drags holding the dock out
//   away     out of the way entirely (screensaver): no sliver, no peeking
//   travel   how far a hidden dock slides
//   extent   the surface's full depth
//   reach    how far the panel reaches from the edge when the dock reserves
//            space, else null
//   length   the dock's length along the screen edge

function newSlide(fields) {
  var s = {
    spring: Spring.springAt(0), hidden: false, peeking: false, held: 0, away: false,
    edge: "bottom", travel: 0, extent: 0, reach: null, length: 0, swap_waiting: false,
  }
  for (var k in fields) s[k] = fields[k]
  return s
}

// Whether a swap of the icons must wait because a menu or a drag hangs off
// them. Records that one is waiting.
function deferSwap(s) {
  if (s.held > 0) s.swap_waiting = true
  return s.held > 0
}

// Lets go of one hold. True when that was the last one and new icons were
// waiting for it.
function release(s) {
  s.held = Math.max(0, s.held - 1)
  if (s.held === 0 && s.swap_waiting) {
    s.swap_waiting = false
    return true
  }
  return false
}

// The part of the surface's depth that takes the pointer, [from, to], or
// null for all of it. It follows the slide, so the sliver a hidden dock
// leaves on screen still takes the pointer.
function inputBand(s) {
  if (s.reach === null) return null
  var pos = Math.max(s.spring.pos, 0)
  if (s.edge === "bottom" || s.edge === "right") return [Math.max(s.extent - s.reach - pos, 0), s.extent]
  return [0, Math.min(s.reach + pos, s.extent)]
}

// The part of the surface's length that takes the pointer, [from, to], or
// null before the compositor has sized the surface.
function inputSpan(s, surfaceLen) {
  if (surfaceLen <= 0) return null
  var from = Math.max((surfaceLen - s.length) / 2, 0)
  return [from, Math.min(from + s.length, surfaceLen)]
}

// Where the slide settles, from policy, peek and hold state.
function slideTarget(s) {
  if (s.away) return s.extent
  if (s.hidden && !s.peeking && s.held === 0) return s.travel
  return 0
}

// Whether the dock rests off screen (but for its trigger strip), so nothing
// on it needs to move.
function parked(s) {
  return s.spring.target > 0 && Spring.settled(s.spring)
}

// How far a hidden dock slides: all of its depth but the trigger strip,
// which keeps at least a pixel on screen.
function travelFor(extent, triggerPx) {
  return Math.max(extent - Math.max(triggerPx, 1), 0)
}

// The slide spring: about slide_ms long (floored at 40 ms), critically
// damped so a dock sliding back settles rather than wobbles.
function slideStiffness(slideMs) {
  return 1000 / (Math.max(slideMs, 40) / 100)
}
function slideDamping(stiffness) {
  return 2 * Math.sqrt(stiffness)
}
