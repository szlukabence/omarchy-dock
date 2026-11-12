const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const V = loadEngine("preview.js")

test("a_frame_shrinks_to_fit_keeping_its_aspect", () => {
  assert.deepEqual(V.fitThumb(400, 200, 100, 100), { w: 100, h: 50 })
})

test("a_small_frame_is_never_upscaled", () => {
  assert.deepEqual(V.fitThumb(40, 20, 400, 400), { w: 40, h: 20 })
})

test("a_thumbnail_is_never_zero_sized", () => {
  assert.deepEqual(V.fitThumb(1000, 1, 10, 10), { w: 10, h: 1 })
})

test("a_thumbnail_is_62_percent_as_tall_as_it_is_wide", () => {
  assert.equal(V.thumbHeight(220), 136)
})

function appItem(n, metas) {
  const windows = []
  for (let i = 0; i < n; i++) windows.push("w" + i)
  return { kind: "app", key: "k", label: "Term", icon: "term", windows,
    window_meta: metas || windows.map(() => ({ title: "t", workspace: "1", minimized: false, home: null, recency: 0, group: [] })) }
}

test("tiles_are_capped_at_eight", () => {
  assert.equal(V.tilesFor(appItem(11)).length, 8)
  assert.equal(V.MAX_TILES, 8)
})

test("a_tile_falls_back_to_the_app_label_and_names_its_workspace", () => {
  const item = appItem(2, [
    { title: "", workspace: "special:scratchpad", minimized: false, home: null, recency: 0, group: [] },
    { title: "Mail", workspace: "special:minimized", minimized: true, home: "2", recency: 0, group: [] },
  ])
  const [a, b] = V.tilesFor(item)
  assert.equal(a.title, "Term")
  assert.equal(a.workspace, "scratchpad")
  assert.equal(a.icon, "term")
  assert.equal(a.minimized, false)
  assert.deepEqual(a.open, { kind: "focus", window: "w0" })
  assert.equal(b.title, "Mail")
  assert.equal(b.workspace, "minimized")
  assert.equal(b.minimized, true)
  assert.equal(b.open.kind, "restore")
})

test("only_a_running_app_previews", () => {
  assert.equal(V.previewable(appItem(1)), true)
  assert.equal(V.previewable(appItem(0)), false)
  assert.equal(V.previewable({ kind: "workspace", windows: ["a"] }), false)
})

test("the_strip_never_leaves_the_span", () => {
  assert.equal(V.placeAlong(0, 300, 1000), V.GAP)
  assert.equal(V.placeAlong(1000, 300, 1000), 1000 - 300 - V.GAP)
  assert.equal(V.placeAlong(500, 300, 1000), 350)
  assert.equal(V.placeAlong(500, 1200, 1000), V.GAP)
})

test("a_vertical_strip_swaps_its_sizes", () => {
  // tile 236 x 180, spacing 6, padding 16
  assert.deepEqual(V.stripSize(3, 220, false), { w: 3 * 236 + 2 * 6 + 16, h: 180 + 16 })
  assert.deepEqual(V.stripSize(3, 220, true), { w: 236 + 16, h: 3 * 180 + 2 * 6 + 16 })
  assert.deepEqual(V.stripSize(0, 220, false), V.stripSize(1, 220, false))
})

const start = () => ({ generation: 0, shown: -1, hovered: -1, in_strip: false })
const kinds = r => r.actions.map(a => a.kind)

test("hover_waits_before_showing", () => {
  let r = V.previewStep(start(), { kind: "hover", slot: 2, previewable: true })
  assert.deepEqual(r.actions, [{ kind: "schedule_show", slot: 2, generation: 1 }])
  r = V.previewStep(r.st, { kind: "show_due", slot: 2, generation: 1 })
  assert.deepEqual(r.actions, [{ kind: "show", slot: 2 }])
  assert.equal(r.st.shown, 2)
})

test("a_stale_timer_does_nothing", () => {
  let r = V.previewStep(start(), { kind: "hover", slot: 2, previewable: true })
  r = V.previewStep(r.st, { kind: "hover", slot: 3, previewable: true })
  const stale = V.previewStep(r.st, { kind: "show_due", slot: 2, generation: 1 })
  assert.deepEqual(stale.actions, [])
  assert.equal(stale.st.shown, -1)
  // Right generation, but the pointer has moved on.
  r = V.previewStep(start(), { kind: "hover", slot: 2, previewable: true })
  const gen = r.st.generation
  r = V.previewStep(r.st, { kind: "hover", slot: -1, previewable: false })
  assert.deepEqual(V.previewStep(r.st, { kind: "show_due", slot: 2, generation: gen }).actions, [])
})

test("moving_to_another_app_while_shown_switches_at_once", () => {
  let st = { generation: 4, shown: 2, hovered: 2, in_strip: false }
  let r = V.previewStep(st, { kind: "hover", slot: 2, previewable: true })
  assert.deepEqual(r.actions, [], "back on the shown slot: nothing")
  r = V.previewStep(r.st, { kind: "hover", slot: 5, previewable: true })
  assert.deepEqual(r.actions, [{ kind: "show", slot: 5 }])
  assert.equal(r.st.shown, 5)
})

test("leaving_lingers_then_hides", () => {
  let st = { generation: 4, shown: 2, hovered: 2, in_strip: false }
  let r = V.previewStep(st, { kind: "hover", slot: -1, previewable: false })
  assert.deepEqual(r.actions, [{ kind: "schedule_hide", generation: 5 }])
  assert.equal(V.PREVIEW_LINGER_MS, 250)
  const hid = V.previewStep(r.st, { kind: "hide_due", generation: 5 })
  assert.deepEqual(hid.actions, [{ kind: "hide" }])
  assert.equal(hid.st.shown, -1)
  // Back on the icon before the linger ends: stays.
  r = V.previewStep(st, { kind: "hover", slot: -1, previewable: false })
  const back = V.previewStep(r.st, { kind: "hover", slot: 2, previewable: true })
  assert.deepEqual(V.previewStep(back.st, { kind: "hide_due", generation: 5 }).actions, [])
  // A non-previewable icon while shown also hides later.
  assert.deepEqual(kinds(V.previewStep(st, { kind: "hover", slot: 7, previewable: false })), ["schedule_hide"])
})

test("the_pointer_in_the_strip_keeps_it_and_holds_the_dock", () => {
  let st = { generation: 4, shown: 2, hovered: -1, in_strip: false }
  let r = V.previewStep(st, { kind: "strip_enter" })
  assert.deepEqual(r.actions, [{ kind: "hold" }])
  assert.equal(r.st.in_strip, true)
  assert.deepEqual(V.previewStep(r.st, { kind: "hide_due", generation: r.st.generation }).actions, [])
  const left = V.previewStep(r.st, { kind: "strip_leave" })
  assert.deepEqual(left.actions, [{ kind: "release" }, { kind: "schedule_hide", generation: left.st.generation }])
  assert.equal(left.st.in_strip, false)
  assert.deepEqual(V.previewStep(left.st, { kind: "hide_due", generation: left.st.generation }).actions, [{ kind: "hide" }])
})

test("a_click_hides_at_once", () => {
  let st = { generation: 4, shown: 2, hovered: 2, in_strip: false }
  let r = V.previewStep(st, { kind: "hide_now" })
  assert.deepEqual(r.actions, [{ kind: "hide" }])
  assert.equal(r.st.shown, -1)
  // A pending show timer from before the click is stale.
  assert.deepEqual(V.previewStep(r.st, { kind: "show_due", slot: 2, generation: 4 }).actions, [])
  // In the strip, the hold goes too.
  r = V.previewStep({ generation: 4, shown: 2, hovered: -1, in_strip: true }, { kind: "hide_now" })
  assert.deepEqual(r.actions, [{ kind: "hide" }, { kind: "release" }])
  assert.equal(r.st.in_strip, false)
  // Nothing shown, nothing to do.
  assert.deepEqual(V.previewStep(start(), { kind: "hide_now" }).actions, [])
})

test("a_stray_strip_enter_or_leave_never_unbalances_the_holds", () => {
  // Hiding the strip under the pointer can make the toolkit report a leave
  // that never had an enter; a second enter would hold the dock twice.
  const out = { generation: 4, shown: -1, hovered: -1, in_strip: false }
  assert.deepEqual(V.previewStep(out, { kind: "strip_leave" }).actions, [])
  const inside = V.previewStep({ generation: 4, shown: 2, hovered: -1, in_strip: false }, { kind: "strip_enter" })
  assert.deepEqual(V.previewStep(inside.st, { kind: "strip_enter" }).actions, [])
})
