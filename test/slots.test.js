const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const L = loadEngine("slots.js")

function apply(oldKeys, ops) {
  const v = oldKeys.slice()
  for (const op of ops) {
    if (op.op === "move") v.splice(op.to, 0, v.splice(op.from, 1)[0])
    else if (op.op === "insert") v.splice(op.at, 0, op.key)
    else if (op.op === "remove") v.splice(op.at, op.count)
  }
  return v
}

test("sync_ops_turn_old_keys_into_new_keys", () => {
  const cases = [
    [["a", "b"], ["a", "x", "b"]],
    [["a", "x", "b"], ["a", "b"]],
    [["a", "b", "c"], ["c", "a", "b"]],
    [["a", "b", "c", "d"], ["d", "x", "b", "a"]],
    [[], ["a", "b"]],
    [["a", "b"], []],
  ]
  for (const [o, n] of cases) assert.deepEqual(apply(o, L.syncOps(o, n)), n, JSON.stringify([o, n]))
})

test("unchanged_keys_need_no_ops", () => {
  assert.deepEqual(L.syncOps(["a", "b"], ["a", "b"]), [])
})

// ── how a new item list is swapped in (src/ui/dock.rs refresh_in_place / replace) ──
const St = loadEngine("state.js")
function it(key, kind) { return { kind: kind || "app", key, pin_index: null } }

test("the_same_items_refresh_in_place_without_a_glide", () => {
  assert.equal(L.swapKind([it("a"), it("b")], [it("a"), it("b")]), "in_place")
})

test("a_changed_item_set_glides", () => {
  assert.equal(L.swapKind([it("a"), it("b")], [it("a"), it("c")]), "glide")
  assert.equal(L.swapKind([it("a")], [it("b"), it("a")]), "glide")
  assert.equal(L.swapKind([], [it("a")]), "first")
})

test("a_glide_never_counts_the_zoom_twice", () => {
  // A hovered icon drawn at zoom 1.45: the glide's start scale already
  // carries it, so the zoom spring starts again from rest.
  const prev = { zoom: { pos: 1.45, vel: 0, target: 1.45 }, hover: { pos: 1, vel: 0, target: 1 },
    shift: { pos: 0, vel: 0, target: 0 }, gscale: { pos: 1, vel: 0, target: 1 }, grow: { pos: 1, vel: 0, target: 1 }, pulse: null }
  const a = L.glideAnim(prev, [0, 1.45])
  assert.equal(a.zoom.pos * a.gscale.pos * a.grow.pos, 1.45)
  assert.equal(a.hover.pos, 1, "the hover fill carries on")
  const fresh = L.glideAnim(null, null)
  assert.deepEqual([fresh.grow.pos, fresh.grow.target, fresh.zoom.pos], [0, 1, 1], "a new icon grows in")
})

// Per-slot redraw: only a slot whose springs moved re-reads them.
function anim(z, h, s, g, r) {
  const sp = (p) => ({ pos: p, vel: 0, target: p })
  return { zoom: sp(z), hover: sp(h), shift: sp(s), gscale: sp(g), grow: sp(r) }
}

test("a slot whose springs did not move needs no redraw", () => {
  const a = anim(1, 0, 0, 1, 1)
  assert.equal(L.motionOf(a, 0), L.motionOf(anim(1, 0, 0, 1, 1), 0))
})

test("any spring or the pulse level moving changes the motion", () => {
  const base = L.motionOf(anim(1, 0, 0, 1, 1), 0)
  assert.notEqual(L.motionOf(anim(1.2, 0, 0, 1, 1), 0), base)
  assert.notEqual(L.motionOf(anim(1, 0.5, 0, 1, 1), 0), base)
  assert.notEqual(L.motionOf(anim(1, 0, 3, 1, 1), 0), base)
  assert.notEqual(L.motionOf(anim(1, 0, 0, 0.9, 1), 0), base)
  assert.notEqual(L.motionOf(anim(1, 0, 0, 1, 0.8), 0), base)
  assert.notEqual(L.motionOf(anim(1, 0, 0, 1, 1), 0.3), base)
})

test("a missing anim has a motion of its own", () => {
  assert.equal(L.motionOf(null, 0), L.motionOf(undefined, 0))
  assert.notEqual(L.motionOf(null, 0), L.motionOf(anim(1, 0, 0, 1, 1), 0))
})

// Hover targets: what each slot's zoom and hover plate head for.
test("hover targets follow the mode and skip separators", () => {
  const items = [{ kind: "app" }, { kind: "separator" }, { kind: "app" }]
  assert.deepEqual(L.hoverTargets(items, 0, "scale", 2), [{ zoom: 2, hover: 0 }, { zoom: 1, hover: 0 }, { zoom: 1, hover: 0 }])
  assert.deepEqual(L.hoverTargets(items, 2, "fill", 2), [{ zoom: 1, hover: 0 }, { zoom: 1, hover: 0 }, { zoom: 1, hover: 1 }])
  assert.deepEqual(L.hoverTargets(items, 1, "scale", 2), [{ zoom: 1, hover: 0 }, { zoom: 1, hover: 0 }, { zoom: 1, hover: 0 }])
})

test("with hover off, a hover change moves no target", () => {
  const items = [{ kind: "app" }, { kind: "app" }]
  assert.deepEqual(L.hoverTargets(items, 0, "none", 2), L.hoverTargets(items, 1, "none", 2))
  assert.deepEqual(L.hoverTargets(items, -1, "none", 2), L.hoverTargets(items, 1, "none", 2))
})

// A window picks its own class, and an unknown class is the item's key: a
// name every plain object inherits must not be taken for a slot's springs.
const INHERITED = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]

test("a_window_class_that_every_object_inherits_gets_springs_of_its_own", () => {
  for (const key of INHERITED) {
    const none = L.newAnims()
    assert.equal(none[key], undefined, key)
    for (const a of [L.freshAnim(none[key]), L.glideAnim(none[key], [3, 1]), L.glideAnim(none[key], null)]) {
      for (const s of ["zoom", "hover", "shift", "gscale", "grow"]) assert.equal(typeof a[s].pos, "number", key + " " + s)
      assert.equal(a.pulse, null)
    }
    const anims = L.newAnims()
    anims[key] = L.freshAnim(undefined)
    assert.deepEqual(Object.keys(anims), [key])
    assert.equal(L.freshAnim(anims[key]).zoom, anims[key].zoom, "carried over")
  }
})

test("the_dock_keeps_its_springs_in_such_a_map", () => {
  const qml = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "DockSurface.qml"), "utf8")
  assert.match(qml, /property var anim: Slots\.newAnims\(\)/)
  assert.match(qml, /var nextAnim = Slots\.newAnims\(\)/)
  assert.doesNotMatch(qml, /\banim = \{\}|nextAnim = \{\}/)
})
