const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const A = loadEngine("autohide.js")
const C = loadEngine("config.js")

function cfg(mode) { const c = C.defaults(); c.autohide.mode = mode; return c }
function client(at, size) {
  return { address: "1", class: "x", title: "x", initial_class: "x", workspace: { id: 1, name: "1" },
    monitor: 0, pid: 1, floating: false, hidden: false, mapped: true, fullscreen: 0, at, size,
    focus_history_id: 0, tags: [], grouped: [] }
}
const DOCK = { x: 400, y: 1000, w: 500, h: 70 }

test("intelligent_hides_only_when_the_focused_window_overlaps", () => {
  const c = cfg("intelligent")
  assert.ok(A.shouldHide(c, DOCK, 0, null, [], client([0, 0], [1728, 1152])))
  assert.ok(!A.shouldHide(c, DOCK, 0, null, [], client([0, 0], [1728, 900])))
})

test("touching_edges_do_not_count_as_overlap", () => {
  assert.ok(!A.shouldHide(cfg("intelligent"), DOCK, 0, null, [], client([0, 0], [1728, 1000])))
})

test("windows_on_other_monitors_are_ignored", () => {
  const other = client([0, 0], [1728, 1152])
  other.monitor = 1
  assert.ok(!A.shouldHide(cfg("intelligent"), DOCK, 0, null, [], other))
})

test("a_scratchpad_counts_only_while_it_is_shown", () => {
  const c = cfg("intelligent")
  const scratch = client([0, 0], [1728, 1152])
  scratch.workspace.name = "special:scratchpad"
  assert.ok(A.shouldHide(c, DOCK, 0, "special:scratchpad", [], scratch))
  assert.ok(!A.shouldHide(c, DOCK, 0, null, [], scratch))
  assert.ok(!A.shouldHide(c, DOCK, 0, "special:minimized", [], scratch))
})

test("empty_desktop_keeps_the_dock_visible", () => {
  assert.ok(!A.shouldHide(cfg("intelligent"), DOCK, 0, null, [], null))
})

test("the_other_modes_ignore_geometry_entirely", () => {
  const big = client([0, 0], [1728, 1152])
  assert.ok(!A.shouldHide(cfg("never"), DOCK, 0, null, [], big))
  assert.ok(A.shouldHide(cfg("always"), DOCK, 0, null, [], null))
})

test("the_dock_rect_sits_on_its_edge_in_logical_pixels", () => {
  const c = cfg("intelligent")
  const m = { id: 0, name: "eDP-1", width: 2160, height: 1440, x: 0, y: 0, scale: 1.25, focused: true,
    active_workspace: { id: 1, name: "1" }, special_workspace: null }
  assert.deepEqual(A.dockRect(c, m, 500, 70), { x: 614, y: 1152 - 12 - 70, w: 500, h: 70 })
  c.dock.position = "left"
  assert.deepEqual(A.dockRect(c, m, 70, 500), { x: 12, y: 326, w: 70, h: 500 })
})
