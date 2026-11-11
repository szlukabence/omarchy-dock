const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const G = loadEngine("geometry.js")
const C = loadEngine("config.js")

test("room_at_the_ends_moves_everything_along_and_comes_off_again", () => {
  const cfg = C.defaults()
  for (const position of ["bottom", "left"]) {
    cfg.dock.position = position
    const g = G.computeGeometry(cfg, ["app", "separator", "app"])
    const p = G.padded(g, 20)
    const h = G.horizontal(g)
    const along = v => h ? v[0] : v[1]
    const length = g => h ? g.window_w : g.window_h
    assert.equal(length(p), length(g) + 40)
    g.slots.forEach((a, i) => assert.equal(along(p.slots[i]), along(a) + 20))
    assert.equal(along([p.panel_x, p.panel_y]), along([g.panel_x, g.panel_y]) + 20)
    assert.equal(p.panel_w, g.panel_w)
    assert.equal(p.panel_h, g.panel_h)
    assert.deepEqual(G.padded(p, 0), g, position)
  }
})

test("the_panel_reaches_its_offset_and_depth_out_from_the_screen_edge", () => {
  const cfg = C.defaults()
  cfg.dock.edge_offset = 12
  for (const position of ["bottom", "top", "left", "right"]) {
    cfg.dock.position = position
    const g = G.computeGeometry(cfg, ["app", "app"])
    const depth = G.horizontal(g) ? g.panel_h : g.panel_w
    assert.equal(G.reach(g), 12 + depth, position)
    const surface = G.horizontal(g) ? g.window_h : g.window_w
    assert.equal(surface - G.reach(g), C.headroom(cfg), position)
  }
})

test("all_four_positions_put_the_panel_against_their_edge", () => {
  const cfg = C.defaults()
  for (const position of ["bottom", "top", "left", "right"]) {
    cfg.dock.position = position
    const g = G.computeGeometry(cfg, ["app"])
    const gap = { bottom: g.window_h - (g.panel_y + g.panel_h), top: g.panel_y,
      left: g.panel_x, right: g.window_w - (g.panel_x + g.panel_w) }[position]
    assert.equal(gap, cfg.dock.edge_offset, position)
  }
})

test("a_separator_slot_is_narrow_and_hit_tests_by_its_own_extent", () => {
  const cfg = C.defaults()
  const g = G.computeGeometry(cfg, ["app", "separator", "app"])
  assert.deepEqual(g.extents, [48, 13, 48])
  const [sx, sy] = g.slots[2]
  assert.equal(G.slotAt(g, sx + 1, sy + 1, 48), 2)
  // Over the headroom, outside the panel band: no slot.
  assert.equal(G.slotAt(g, sx + 1, 0, 48), null)
})

test("the_indicator_sits_against_the_screen_edge_side_of_the_panel", () => {
  const cfg = C.defaults()
  const g = G.computeGeometry(cfg, ["app"])
  const [x, y] = G.indicatorAt(g, 0, 48, 6, 3)
  assert.equal(x, g.slots[0][0] + 21)
  assert.equal(y, g.panel_y + g.panel_h - 3 - 3)
  assert.equal(G.indicatorAt(g, 5, 48, 6, 3), null)
})
