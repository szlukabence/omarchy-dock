const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const R = loadEngine("retry.js")

test("a_program_that_could_not_start_is_tried_again_soon_and_then_given_up", () => {
  const waits = []
  for (let n = 1; R.delay(n) !== null; n++) {
    waits.push(R.delay(n))
    assert.ok(n < 20, "it ends")
  }
  assert.ok(waits[0] <= 500, "the first one soon")
  const total = waits.reduce((a, b) => a + b, 0)
  assert.ok(total >= 5000 && total <= 10000, "a login's rush is outlasted, a missing program is not waited for long: " + total)
  assert.deepEqual(waits, [...waits].sort((a, b) => a - b))
})

test("what_the_dock_cannot_do_without_is_tried_for_as_long_as_it_takes", () => {
  assert.equal(R.steadyDelay(1), R.delay(1))
  for (const n of [5, 6, 1000]) assert.equal(R.steadyDelay(n), R.SLOW_MS)
})
