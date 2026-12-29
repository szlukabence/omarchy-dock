.pragma library
.import "state.js" as State
.import "spring.js" as Spring

// Keeping a keyed ListModel in step with the dock's items, so a slot
// survives a window opening or closing instead of being rebuilt. The walk is
// the one Omarchy's own dock uses (syncItemModel): for each wanted position,
// keep the slot already there, move a later one up, or insert a new one,
// then drop what is left over.

// The ops that turn oldKeys into newKeys, in order:
//   {op: "move", from, to} | {op: "insert", at, key} | {op: "remove", at, count}
function syncOps(oldKeys, newKeys) {
  var cur = oldKeys.slice()
  var ops = []
  for (var i = 0; i < newKeys.length; i++) {
    if (i < cur.length && cur[i] === newKeys[i]) continue
    var found = -1
    for (var j = i + 1; j < cur.length; j++) {
      if (cur[j] === newKeys[i]) { found = j; break }
    }
    if (found >= 0) {
      ops.push({ op: "move", from: found, to: i })
      cur.splice(i, 0, cur.splice(found, 1)[0])
    } else {
      ops.push({ op: "insert", at: i, key: newKeys[i] })
      cur.splice(i, 0, newKeys[i])
    }
  }
  if (cur.length > newKeys.length) ops.push({ op: "remove", at: newKeys.length, count: cur.length - newKeys.length })
  return ops
}

// How a new item list replaces the drawn one (src/ui/dock.rs): "first" when
// nothing is drawn yet; "in_place" when the same items come back in the same
// order, which is most snapshots: a title or focus changed, so the slots stay
// and nothing glides; otherwise "glide".
function swapKind(oldItems, newItems) {
  if (oldItems.length === 0) return "first"
  var from = State.matchPermutation(oldItems, newItems)
  if (from === null) return "glide"
  for (var i = 0; i < from.length; i++) if (from[i] !== i) return "glide"
  return "in_place"
}

// An empty map of springs by item key. A key can be a class some window picked
// for itself, so the map inherits nothing: in a plain object "constructor" is
// already there, and is no spring.
function newAnims() { return Object.create(null) }

// A slot's springs with nothing to glide from: what `prev` had under way
// carries over.
function freshAnim(prev) {
  return {
    zoom: prev ? prev.zoom : Spring.springAt(1),
    hover: prev ? prev.hover : Spring.springAt(0),
    shift: Spring.springAt(0),
    gscale: Spring.springAt(1),
    grow: Spring.springAt(1),
    pulse: prev ? prev.pulse : null,
  }
}

// A slot's springs for a glide. `start` is the glide's [shift, scale] for an
// icon already drawn, or null for a new one, which grows in. The start scale
// already carries a hovered icon's zoom, so the zoom spring begins again at
// rest, as the Rust dock's new springs do; the hover fill and a running
// launch pulse carry over.
function glideAnim(prev, start) {
  var a = {
    zoom: Spring.springAt(1),
    hover: prev ? prev.hover : Spring.springAt(0),
    shift: Spring.springAt(0),
    gscale: Spring.springAt(1),
    grow: Spring.springAt(1),
    pulse: prev ? prev.pulse : null,
  }
  if (start) {
    a.shift = { pos: start[0], vel: 0, target: 0 }
    a.gscale = { pos: start[1], vel: 0, target: 1 }
  } else {
    a.grow = { pos: 0, vel: 0, target: 1 }
  }
  return a
}

// What a slot's drawing reads from its springs, as one comparable string:
// the frame loop re-draws a slot only when this changed, instead of every
// slot on every frame. pulseLevel is the pulse's current level, or 0.
function motionOf(a, pulseLevel) {
  if (!a) return "none"
  return a.zoom.pos + "|" + a.hover.pos + "|" + a.shift.pos + "|" + a.gscale.pos + "|" + a.grow.pos + "|" + pulseLevel
}

// Where each slot's zoom and hover plate head with slot `hovered` under the
// pointer (-1 for none). mode is "scale", "fill" or "none"; a divider never
// swells or lights up, which would read as a glitch.
function hoverTargets(items, hovered, mode, zoom) {
  var z = mode === "scale" ? zoom : 1
  var out = []
  for (var i = 0; i < items.length; i++) {
    var on = i === hovered && items[i].kind !== "separator"
    out.push({ zoom: on ? z : 1, hover: on && mode === "fill" ? 1 : 0 })
  }
  return out
}
