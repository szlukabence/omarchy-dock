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

const item = (kind, windows) => ({ kind, windows })

test("an_attention_pulse_starts_and_ends_dark", () => {
  assert.ok(close(P.attentionLevel(0), 0))
  assert.ok(close(P.attentionLevel(P.ATTENTION_S), 0))
  assert.ok(close(P.attentionLevel(P.ATTENTION_S + 1), 0))
})

test("an_attention_pulse_breathes_three_times", () => {
  const breath = P.ATTENTION_S / P.ATTENTION_BREATHS
  for (let k = 0; k < 3; k++) {
    assert.ok(close(P.attentionLevel(breath * (k + 0.5)), P.ATTENTION_PEAK), `breath ${k}`)
    assert.ok(close(P.attentionLevel(breath * (k + 1)), 0))
  }
})

test("an_attention_pulse_never_leaves_its_range", () => {
  for (let k = 0; k <= 1000; k++) {
    const level = P.attentionLevel(k * P.ATTENTION_S / 1000)
    assert.ok(level >= -1e-9 && level <= P.ATTENTION_PEAK + 1e-9, String(level))
  }
})

test("a_launch_pulse_on_a_closed_app_waits_for_its_window", () => {
  const p = P.launchPulse(item("app", []))
  assert.equal(p.until_window, true)
  assert.equal(P.pulseOver({ ...p, t: 5 }, false), false)
  assert.equal(P.pulseOver({ ...p, t: 5 }, true), true)
  assert.equal(P.pulseOver({ ...p, t: 10 }, false), true)
})

test("a_launch_pulse_on_a_running_app_breathes_once", () => {
  const p = P.launchPulse(item("app", ["1"]))
  assert.equal(p.until_window, false)
  assert.equal(P.pulseOver({ ...p, t: 1.0 }, true), false)
  assert.equal(P.pulseOver({ ...p, t: 1.1 }, true), true)
})

test("an_attention_pulse_ends_after_three_and_a_half_seconds", () => {
  const p = P.attentionPulse()
  assert.equal(P.pulseOver({ ...p, t: 3.4 }, true), false)
  assert.equal(P.pulseOver({ ...p, t: 3.5 }, false), true)
})

test("a_repeat_request_does_not_restart_attention", () => {
  const running = { ...P.attentionPulse(), t: 1.2 }
  assert.equal(P.startAttention(running), running)
  assert.equal(P.startAttention(null).t, 0)
  assert.equal(P.startAttention({ t: 0.4, until_window: false, attention: false }).attention, true)
})

test("a_launch_takes_the_plate_over_from_attention", () => {
  const p = P.launchPulse(item("app", ["1"]))
  assert.equal(p.attention, false)
  assert.equal(P.pulseLevelOf(p), P.pulseLevel(0))
  assert.ok(close(P.pulseLevelOf({ ...P.attentionPulse(), t: 0.5833333333333334 }), P.ATTENTION_PEAK))
})
