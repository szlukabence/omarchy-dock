.pragma library

// Where icons start when the dock's items change, so they glide to their
// new places instead of jumping there (src/ui/glide.rs).
//
// Each icon already in the dock starts where it was on screen and at the
// size it was drawn at, then springs to its slot; a new one grows in from
// nothing. The panel eases from its old rectangle to its new one. The
// surface is centred along its long axis, so every start is worked out to
// keep its screen position at the moment of the swap.
//
// Rect   {along, across, length, depth}
// Before {keys, centres, sizes, length, depth, panel: Rect}  as drawn
// Layout {centres, icon, length, depth, far_edge}            the new layout
// Glide  {pad, starts: [[shift, scale] | null], panel: Rect}

// The rectangle a fraction t of the way from a to b.
function lerpRect(a, b, t) {
  function mix(x, y) { return x + (y - x) * t }
  return { along: mix(a.along, b.along), across: mix(a.across, b.across),
    length: mix(a.length, b.length), depth: mix(a.depth, b.depth) }
}

// Where everything starts when `before` turns into `after`, whose items
// have the match keys `keys`.
function planGlide(before, keys, after) {
  // A shrinking dock keeps its old length until the glide is over, in whole
  // pixels so taking the room off later moves nothing.
  var pad = Math.ceil(Math.max((before.length - after.length) / 2, 0))
  // Both surfaces are centred: half the change in length names the same
  // place on screen.
  var delta = (after.length + 2 * pad - before.length) / 2
  // Each old item answers for one new one at most, in order, so dividers
  // sharing a key pair up rather than all claiming the first.
  var taken = before.keys.map(function() { return false })
  var starts = keys.map(function(key, j) {
    var k = -1
    for (var i = 0; i < before.keys.length; i++) {
      if (!taken[i] && before.keys[i] === key) { k = i; break }
    }
    if (k < 0 || after.centres[j] === undefined) return null
    taken[k] = true
    var slot = after.centres[j] + pad
    return [before.centres[k] + delta - slot, before.sizes[k] / after.icon]
  })
  // Across the axis, the panel keeps its distance from the screen edge.
  var across = after.far_edge
    ? after.depth - (before.depth - before.panel.across)
    : before.panel.across
  var panel = { along: before.panel.along + delta, across: across,
    length: before.panel.length, depth: before.panel.depth }
  return { pad: pad, starts: starts, panel: panel }
}
