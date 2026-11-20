const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const Gl = loadEngine("glide.js")

const SCREEN = 2000
const onScreen = (local, length) => (SCREEN - length) / 2 + local
const close = (a, b) => Math.abs(a - b) < 1e-9

function row(keys, icon, gap, padX) {
  const centres = keys.map((_, i) => padX + i * (icon + gap) + icon / 2)
  const length = 2 * padX + keys.length * icon + (keys.length - 1) * gap
  return [centres, length]
}
function before(keys, icon) {
  const [centres, length] = row(keys, icon, 4, 10)
  return { keys: keys.slice(), centres, sizes: keys.map(() => icon), length, depth: icon + 50,
    panel: { along: 0, across: 30, length, depth: icon + 20 } }
}
function layout(keys, icon) {
  const [centres, length] = row(keys, icon, 4, 10)
  return { centres, icon, length, depth: icon + 50, far_edge: true }
}
function assertNothingJumps(b, keys, a, g) {
  const length = a.length + 2 * g.pad
  const taken = b.keys.map(() => false)
  g.starts.forEach((start, j) => {
    if (start === null) return
    const k = b.keys.findIndex((key, i) => !taken[i] && key === keys[j])
    taken[k] = true
    const was = onScreen(b.centres[k], b.length)
    const starts = onScreen(a.centres[j] + g.pad + start[0], length)
    assert.ok(close(was, starts), `${keys[j]}: was at ${was}, starts at ${starts}`)
  })
}

test("icons_make_room_for_a_new_one_from_where_they_were", () => {
  const b = before(["a", "b", "c"], 60)
  const keys = ["a", "new", "b", "c"]
  const a = layout(keys, 60)
  const g = Gl.planGlide(b, keys, a)
  assert.equal(g.pad, 0, "a growing dock needs no extra room")
  assert.equal(g.starts.length, 4)
  assert.equal(g.starts[1], null, "the new icon grows in")
  assertNothingJumps(b, keys, a, g)
  assert.ok(g.starts[0][0] > 0)
  assert.ok(g.starts[2][0] < 0)
  assert.ok(g.starts[3][0] < 0)
})

test("a_shrinking_dock_keeps_its_length_until_the_glide_is_over", () => {
  const b = before(["a", "gone", "b", "c"], 60)
  const keys = ["a", "b", "c"]
  const a = layout(keys, 60)
  const g = Gl.planGlide(b, keys, a)
  assert.ok(a.length + 2 * g.pad >= b.length, "the surface keeps its old length")
  assertNothingJumps(b, keys, a, g)
  assert.ok(close(g.panel.length, b.panel.length))
  assert.ok(close(onScreen(g.panel.along, a.length + 2 * g.pad), onScreen(b.panel.along, b.length)))
})

test("the_room_a_shrinking_dock_keeps_is_whole_pixels", () => {
  const b = before(["a", "|", "b"], 60)
  const a = layout(["a", "b"], 60)
  a.length = b.length - 17
  const g = Gl.planGlide(b, ["a", "b"], a)
  assert.equal(g.pad, 9)
  assertNothingJumps(b, ["a", "b"], a, g)
})

test("icons_shrinking_to_fit_start_at_the_size_they_were", () => {
  const b = before(["a", "b"], 60)
  const keys = ["a", "b", "new"]
  const a = layout(keys, 55)
  const g = Gl.planGlide(b, keys, a)
  assert.ok(close(g.starts[0][1] * 55, 60), `drawn at ${g.starts[0][1] * 55}`)
  assertNothingJumps(b, keys, a, g)
})

test("dividers_sharing_a_key_pair_up_in_order", () => {
  const b = before(["a", "|", "b", "|", "c"], 60)
  const keys = ["a", "|", "b", "new", "|", "c"]
  const a = layout(keys, 60)
  const g = Gl.planGlide(b, keys, a)
  assert.equal(g.starts[3], null)
  assert.ok(g.starts.every((s, j) => j === 3 || s !== null))
  assertNothingJumps(b, keys, a, g)
})

test("the_panel_keeps_its_distance_from_the_screen_edge", () => {
  const b = before(["a"], 60)
  const keys = ["a", "new"]
  const a = layout(keys, 55)
  const g = Gl.planGlide(b, keys, a)
  assert.ok(close(g.panel.depth, b.panel.depth), "it starts as deep as it was")
  const gapBefore = b.depth - (b.panel.across + b.panel.depth)
  const gapAfter = a.depth - (g.panel.across + g.panel.depth)
  assert.ok(close(gapBefore, gapAfter))
  b.panel.across = 25
  const top = Object.assign(layout(keys, 55), { far_edge: false })
  assert.ok(close(Gl.planGlide(b, keys, top).panel.across, 25))
})

test("the_panel_eases_between_two_rectangles", () => {
  const from = { along: 0, across: 10, length: 100, depth: 40 }
  const to = { along: 20, across: 14, length: 60, depth: 36 }
  assert.deepEqual(Gl.lerpRect(from, to, 0), from)
  assert.deepEqual(Gl.lerpRect(from, to, 1), to)
  assert.deepEqual(Gl.lerpRect(from, to, 0.5), { along: 10, across: 12, length: 80, depth: 38 })
})
