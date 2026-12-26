const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const Sl = loadEngine("slide.js")
const Sp = loadEngine("spring.js")

function slide() {
  return Sl.newSlide({ edge: "bottom", travel: 76, extent: 80, length: 300 })
}

test("new_icons_wait_until_nothing_holds_the_dock", () => {
  const s = slide()
  assert.ok(!Sl.deferSwap(s), "nothing holds it: swap now")
  s.held = 2
  assert.ok(Sl.deferSwap(s))
  assert.ok(!Sl.release(s), "one hold is still on")
  assert.ok(Sl.release(s), "the last hold is gone: swap now")
  s.held = 1
  assert.ok(!Sl.release(s), "no swap was waiting")
})

test("a_reserving_dock_takes_input_only_where_its_panel_reaches", () => {
  const s = slide()
  assert.equal(Sl.inputBand(s), null, "a floating dock takes it everywhere")
  s.reach = 50
  assert.deepEqual(Sl.inputBand(s), [30, 80])
  s.spring = Sp.springAt(20)
  assert.deepEqual(Sl.inputBand(s), [10, 80])
  s.spring = Sp.springAt(76)
  assert.deepEqual(Sl.inputBand(s), [0, 80], "the sliver peeks")
  s.edge = "top"
  s.spring = Sp.springAt(0)
  assert.deepEqual(Sl.inputBand(s), [0, 50])
  s.spring = Sp.springAt(20)
  assert.deepEqual(Sl.inputBand(s), [0, 70])
})

test("only_the_docks_own_stretch_of_the_screen_edge_takes_input", () => {
  const s = slide()
  assert.deepEqual(Sl.inputSpan(s, 1000), [350, 650])
  assert.equal(Sl.inputSpan(s, 0), null)
  s.length = 1200
  assert.deepEqual(Sl.inputSpan(s, 1000), [0, 1000])
})

test("a_hidden_dock_keeps_its_sliver_and_peeks", () => {
  const s = slide()
  s.hidden = true
  assert.equal(Sl.slideTarget(s), 76)
  s.peeking = true
  assert.equal(Sl.slideTarget(s), 0)
})

test("away_leaves_the_screen_whatever_the_pointer_does", () => {
  const s = slide()
  s.away = true
  s.peeking = true
  s.held = 1
  assert.equal(Sl.slideTarget(s), 80)
})

test("a_top_docks_input_band_never_runs_past_its_surface", () => {
  const s = slide()
  s.reach = 50
  s.edge = "top"
  s.spring = Sp.springAt(76)
  assert.deepEqual(Sl.inputBand(s), [0, 80])
})

test("the_slide_spring_takes_about_slide_ms_and_never_wobbles", () => {
  assert.equal(Sl.slideStiffness(220), 1000 / 2.2)
  assert.equal(Sl.slideStiffness(10), 1000 / 0.4, "floored at 40 ms")
  assert.equal(Sl.slideDamping(400), 40)
})

test("a_hidden_dock_slides_all_but_its_trigger_strip", () => {
  assert.equal(Sl.travelFor(80, 2), 78)
  assert.equal(Sl.travelFor(80, 0), 79, "at least one pixel stays")
  assert.equal(Sl.travelFor(0, 2), 0)
})

test("a_dock_is_parked_only_once_it_rests_off_screen", () => {
  const s = slide()
  assert.equal(Sl.parked(s), false, "shown")
  s.spring.target = 76
  assert.equal(Sl.parked(s), false, "about to leave")
  s.spring.pos = 40
  s.spring.vel = 100
  assert.equal(Sl.parked(s), false, "on its way out")
  s.spring = Sp.springAt(76)
  assert.equal(Sl.parked(s), true)
  s.spring.target = 0
  assert.equal(Sl.parked(s), false, "coming back")
})
