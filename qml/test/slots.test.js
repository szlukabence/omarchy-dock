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
