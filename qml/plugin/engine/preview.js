.pragma library
.import "state.js" as State
.import "commands.js" as Commands

// The window preview strip: sizes, tiles, placement and the hover logic
// (src/ui/preview.rs, src/capture.rs shrink, src/ui/dock.rs Previews).
// Drawing and capturing are QML's.

var MAX_TILES = 8
// Space kept between the strip, the dock and the screen's ends.
var GAP = 8
// The strip lingers this long after the pointer leaves.
var PREVIEW_LINGER_MS = 250

function thumbHeight(width) { return Math.round(width * 0.62) }

// A frame scaled to fit the box, keeping its aspect, never upscaled.
function fitThumb(w, h, maxW, maxH) {
  var scale = Math.min(maxW / w, maxH / h, 1)
  return { w: Math.max(Math.round(w * scale), 1), h: Math.max(Math.round(h * scale), 1) }
}

function previewable(item) { return item.kind === "app" && item.windows.length > 0 }

function tilesFor(item) {
  var out = []
  var n = Math.min(item.windows.length, MAX_TILES)
  for (var i = 0; i < n; i++) {
    var a = item.windows[i]
    var meta = State.metaOf(item, a)
    var ws = meta ? meta.workspace : ""
    if (ws.indexOf("special:") === 0) ws = ws.slice("special:".length)
    out.push({
      address: a,
      title: meta && meta.title !== "" ? meta.title : item.label,
      workspace: ws,
      icon: item.icon,
      minimized: !!meta && meta.minimized,
      open: Commands.openWindowCommand(a, meta),
    })
  }
  return out
}

// The strip's size, worked out rather than measured (a tile plus its
// padding, the rows' spacing, the strip's own padding).
function stripSize(n, tileWidth, vertical) {
  var count = Math.max(n, 1)
  var tileW = tileWidth + 16
  var tileH = thumbHeight(tileWidth) + 44
  if (vertical) return { w: tileW + 16, h: count * tileH + (count - 1) * 6 + 16 }
  return { w: count * tileW + (count - 1) * 6 + 16, h: tileH + 16 }
}

// Where along the dock the strip starts: centred on the icon, kept on screen.
function placeAlong(center, length, span) {
  var start = Math.round(center) - Math.floor(length / 2)
  return Math.min(Math.max(start, GAP), Math.max(span - length - GAP, GAP))
}

// ── hover ────────────────────────────────────────────────────────────────

function copy(st, over) {
  var out = { generation: st.generation, shown: st.shown, hovered: st.hovered, in_strip: st.in_strip }
  for (var k in over) out[k] = over[k]
  return out
}

// The hover reducer: {st, actions} from a state and an event. Timers are
// QML's; they come back as show_due / hide_due carrying the generation they
// were scheduled in, and a stale one does nothing.
function previewStep(st, ev) {
  var gen = st.generation
  switch (ev.kind) {
  case "hover": {
    var next = copy(st, { generation: gen + 1, hovered: ev.slot })
    if (ev.slot >= 0 && ev.previewable) {
      if (st.shown === ev.slot) return { st: next, actions: [] }
      if (st.shown >= 0) {
        next.shown = ev.slot
        return { st: next, actions: [{ kind: "show", slot: ev.slot }] }
      }
      return { st: next, actions: [{ kind: "schedule_show", slot: ev.slot, generation: next.generation }] }
    }
    if (st.shown >= 0) return { st: next, actions: [{ kind: "schedule_hide", generation: next.generation }] }
    return { st: next, actions: [] }
  }
  case "show_due":
    if (ev.generation !== gen || st.hovered !== ev.slot) return { st: st, actions: [] }
    return { st: copy(st, { shown: ev.slot }), actions: [{ kind: "show", slot: ev.slot }] }
  case "hide_due":
    if (ev.generation !== gen || st.in_strip || st.hovered === st.shown || st.shown < 0) return { st: st, actions: [] }
    return { st: copy(st, { shown: -1 }), actions: [{ kind: "hide" }] }
  // An enter or leave without its partner (the strip hidden under the
  // pointer) must not take or drop a hold twice.
  case "strip_enter":
    if (st.in_strip) return { st: st, actions: [] }
    return { st: copy(st, { generation: gen + 1, in_strip: true }), actions: [{ kind: "hold" }] }
  case "strip_leave":
    if (!st.in_strip) return { st: st, actions: [] }
    return {
      st: copy(st, { in_strip: false }),
      actions: [{ kind: "release" }, { kind: "schedule_hide", generation: gen }],
    }
  case "hide_now": {
    var actions = []
    if (st.shown >= 0) actions.push({ kind: "hide" })
    if (st.in_strip) actions.push({ kind: "release" })
    return { st: copy(st, { generation: gen + 1, shown: -1, in_strip: false }), actions: actions }
  }
  }
  return { st: st, actions: [] }
}
