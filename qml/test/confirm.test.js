const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const C = loadEngine("confirm.js")

test("the_first_click_arms_and_the_second_fires", () => {
  const first = C.arm(C.newArming(), "empty", 1000)
  assert.equal(first.fire, false)
  assert.equal(C.armed(first.state, "empty", 1001), true)
  const second = C.arm(first.state, "empty", 2500)
  assert.equal(second.fire, true)
  assert.equal(C.armed(second.state, "empty", 2501), false, "firing disarms")
})

test("arming_times_out_after_four_seconds", () => {
  const first = C.arm(C.newArming(), "empty", 0)
  assert.equal(C.CONFIRM_MS, 4000)
  assert.equal(C.armed(first.state, "empty", 4000), true)
  assert.equal(C.armed(first.state, "empty", 4001), false)
  const late = C.arm(first.state, "empty", 4001)
  assert.equal(late.fire, false, "re-arms instead of firing")
  assert.equal(C.armed(late.state, "empty", 4002), true)
})

test("another_key_takes_the_arming_over", () => {
  const a = C.arm(C.newArming(), "delete:/t/a", 0)
  const b = C.arm(a.state, "delete:/t/b", 100)
  assert.equal(b.fire, false)
  assert.equal(C.armed(b.state, "delete:/t/a", 101), false)
  assert.equal(C.armed(b.state, "delete:/t/b", 101), true)
})
