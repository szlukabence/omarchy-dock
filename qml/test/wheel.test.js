const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const W = loadEngine("wheel.js")

const ws = names => names.slice()
const close = (a, b) => Math.abs(a - b) < 1e-9

test("scrolling_steps_through_the_strip_and_wraps", () => {
  const names = ws(["1", "2", "3", "4", "5"])
  assert.equal(W.scrolledWorkspace(names, 1, 1), "3")
  assert.equal(W.scrolledWorkspace(names, 1, -1), "1")
  assert.equal(W.scrolledWorkspace(names, 4, 1), "1")
  assert.equal(W.scrolledWorkspace(names, 0, -1), "5")
  assert.equal(W.scrolledWorkspace(names, 0, 2), "3")
})

test("scrolling_from_off_the_strip_starts_at_an_end", () => {
  const names = ws(["1", "2", "3"])
  assert.equal(W.scrolledWorkspace(names, null, 1), "1")
  assert.equal(W.scrolledWorkspace(names, null, -1), "3")
})

test("less_than_a_step_does_nothing", () => {
  assert.equal(W.scrolledWorkspace(ws(["1", "2"]), 0, 0), null)
  assert.equal(W.scrolledWorkspace([], 0, 1), null)
})

test("a_wheel_notch_is_one_step", () => {
  assert.deepEqual(W.wheelSteps(0, 1, "wheel"), { steps: 1, pending: 0 })
  assert.deepEqual(W.wheelSteps(0, -2, "wheel"), { steps: -2, pending: 0 })
})

test("touchpad_pixels_add_up_to_a_step", () => {
  const a = W.wheelSteps(0, 25, "pixels")
  assert.equal(a.steps, 0)
  assert.ok(close(a.pending, 0.625))
  const b = W.wheelSteps(a.pending, 25, "pixels")
  assert.equal(b.steps, 1)
  assert.ok(close(b.pending, 0.25))
})

test("a_reversed_touchpad_scroll_cancels_its_remainder", () => {
  const r = W.wheelSteps(0.625, -30, "pixels")
  assert.equal(r.steps, 0)
  assert.ok(close(r.pending, -0.125))
})

test("a_wheel_notch_with_a_pixel_delta_is_still_one_step", () => {
  const i = W.wheelInput(-120, -15, 0)
  assert.deepEqual(i, { dy: 1, unit: "wheel" })
  assert.equal(W.wheelSteps(0, i.dy, i.unit).steps, 1)
})

test("a_touchpad_gesture_counts_pixels_from_the_angle", () => {
  const i = W.wheelInput(-320, 0, 2)
  assert.deepEqual(i, { dy: 40, unit: "pixels" })
  assert.equal(W.wheelSteps(0, i.dy, i.unit).steps, 1)
})

test("scrolling_up_is_negative", () => {
  assert.equal(W.wheelInput(120, 15, 0).dy, -1)
})
