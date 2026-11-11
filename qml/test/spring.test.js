const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const Sp = loadEngine("spring.js")

test("a_long_frame_is_clamped", () => {
  const a = Sp.springAt(0); a.target = 1
  const b = Sp.springAt(0); b.target = 1
  Sp.stepSpring(a, 1, 460, 30)
  Sp.stepSpring(b, 1 / 30, 460, 30)
  assert.deepEqual(a, b)
})

test("the_default_spring_settles_without_ringing", () => {
  const s = Sp.springAt(0); s.target = 1
  const damping = Sp.dampingFor(460, 0.82)
  let t = 0, peak = 0
  while (!Sp.settled(s) && t < 2) {
    Sp.stepSpring(s, 1 / 60, 460, damping)
    peak = Math.max(peak, s.pos)
    t += 1 / 60
  }
  assert.ok(t <= 1, `settled after ${t}s`)
  assert.ok(peak <= 1.02, `overshot to ${peak}`)
})

test("settling_snaps_onto_the_target", () => {
  const s = Sp.springAt(0); s.target = 1; s.pos = 0.9999; s.vel = 0.0001
  Sp.settle(s)
  assert.deepEqual(s, { pos: 1, vel: 0, target: 1 })
})

test("damping_follows_the_ratio_as_the_rust_dock_computes_it", () => {
  assert.ok(Math.abs(Sp.dampingFor(460, 0.82) - 2 * Math.sqrt(460) * 0.82) < 1e-12)
})
