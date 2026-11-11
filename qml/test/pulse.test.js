const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const P = loadEngine("pulse.js")
const close = (a, b) => Math.abs(a - b) < 1e-9

test("a_pulse_starts_full_so_the_click_is_acknowledged_at_once", () => {
  assert.ok(close(P.pulseLevel(0), 1))
})

test("a_pulse_dims_to_its_floor_mid_breath_and_comes_back", () => {
  assert.ok(close(P.pulseLevel(P.PULSE_PERIOD_S / 2), P.PULSE_FLOOR))
  assert.ok(close(P.pulseLevel(P.PULSE_PERIOD_S), 1))
})

test("a_pulse_never_leaves_its_range", () => {
  for (let k = 0; k <= 1000; k++) {
    const level = P.pulseLevel(k * P.PULSE_TIMEOUT_S / 1000)
    assert.ok(level >= P.PULSE_FLOOR - 1e-9 && level <= 1 + 1e-9, String(level))
  }
})
