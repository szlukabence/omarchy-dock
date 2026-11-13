.pragma library

// Where a dragged dock item lands (src/ui/dock.rs insertion_point,
// drop_position, set_drop_gap). Pure arithmetic over slot positions along
// the dock's main axis.

// The gap that opens at the drop point, as a share of the icon size.
var GAP_FACTOR = 0.45
// The springs the neighbours slide aside on.
var SHIFT_STIFFNESS = 900
var SHIFT_DAMPING = 60

// Which rendered slot a drop at `pos` would insert before, and the pinned
// index that corresponds to: {slot, pin}, or null with no pins (or, with
// `near`, when the drop is further than `near` from the pinned icons).
//
// Compares against slot centres so an item can go before the first entry as
// well as after the last. A pin dragged past the end goes last, wherever it
// is let go; `near` limits a running app being pinned to a drop among the
// pins.
// pins: [{slot, pin, start, extent}]
function insertionPoint(pins, pos, near) {
  if (pins.length === 0) return null
  var first = pins[0]
  var last = pins[pins.length - 1]
  if (near !== null && near !== undefined) {
    if (pos < first.start - near || pos > last.start + last.extent + near) return null
  }
  for (var i = 0; i < pins.length; i++) {
    if (pos < pins[i].start + pins[i].extent / 2) return { slot: pins[i].slot, pin: pins[i].pin }
  }
  return { slot: last.slot + 1, pin: last.pin + 1 }
}

// The pinned entries among the dock's items with their place along the main
// axis. starts/extents are per slot; a missing extent is `fallback`.
function pinSlots(items, starts, extents, fallback) {
  var out = []
  for (var i = 0; i < items.length; i++) {
    var pin = items[i].pin_index
    if (pin === null || pin === undefined) continue
    if (starts[i] === undefined) continue
    out.push({ slot: i, pin: pin, start: starts[i], extent: extents[i] !== undefined ? extents[i] : fallback })
  }
  return out
}

// Each slot's shift target: the gap split either side of the insertion
// slot, so the dock does not visibly grow past its own panel. All zero
// without an insertion point.
function shiftTargets(count, at, gap) {
  var out = []
  for (var i = 0; i < count; i++) {
    if (at === null || at === undefined) out.push(0)
    else out.push(i >= at ? gap / 2 : -gap / 2)
  }
  return out
}
