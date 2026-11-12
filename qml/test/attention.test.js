const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const A = loadEngine("attention.js")
const C = loadEngine("config.js")

const items = [
  { kind: "workspace", key: "ws1", windows: ["a1"] },
  { kind: "app", key: "term", windows: ["a1", "b2"] },
]

test("attention_goes_to_the_app_not_a_tile", () => {
  assert.equal(A.attendTarget(items, "a1"), "term")
  assert.equal(A.attendTarget(items, "zz"), null)
})

test("no_pulse_when_urgent_pulse_is_off", () => {
  const cfg = C.defaults()
  cfg.items.urgent_pulse = false
  assert.equal(A.attendPlan(cfg, items, "a1", true).key, null)
  cfg.items.urgent_pulse = true
  assert.equal(A.attendPlan(cfg, items, "a1", true).key, "term")
})

test("reveal_only_when_asked_and_quiet", () => {
  const cfg = C.defaults()
  assert.equal(A.attendPlan(cfg, items, "a1", true).reveal, false)
  cfg.autohide.reveal_on_attention = true
  assert.equal(A.attendPlan(cfg, items, "a1", A.quiet(true, false, false)).reveal, false)
  assert.equal(A.attendPlan(cfg, items, "a1", A.quiet(false, false, false)).reveal, true)
  assert.equal(A.quiet(false, true, false), false)
  assert.equal(A.quiet(false, false, true), false)
  assert.equal(A.FOCUS_SETTLE_MS, 100)
})
