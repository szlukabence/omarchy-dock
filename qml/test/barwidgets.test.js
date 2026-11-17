const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const B = loadEngine("barwidgets.js")

function bar(left, right) {
  return { layout: { left: left || [], center: [], right: right || [] }, disabledPlugins: [] }
}

// ── placement (bar_widgets.rs) ──────────────────────────────────────────────

test("a_widget_is_located_with_its_neighbours", () => {
  const view = bar(["omarchy.menu", "omarchy.workspaces", "argus"])
  assert.deepEqual(B.locate(view, B.WORKSPACES), {
    section: "left", index: 1, after: "omarchy.menu", before: "argus",
  })
  assert.equal(B.locate(view, "missing"), null)
})

test("it_goes_back_after_the_widget_it_followed", () => {
  const saved = B.locate(bar(["menu", "omarchy.workspaces", "argus"]), B.WORKSPACES)
  assert.deepEqual(B.restorePlacement(bar(["menu", "argus"]), saved), { section: "left", after: "menu" })
})

test("it_falls_back_to_the_next_widget_then_to_the_index", () => {
  const saved = B.locate(bar(["menu", "omarchy.workspaces", "argus"]), B.WORKSPACES)
  assert.deepEqual(B.restorePlacement(bar(["argus"]), saved), { section: "left", before: "argus" })
  // Both gone, or moved to another section: the old index.
  assert.deepEqual(B.restorePlacement(bar(["other"], ["menu", "argus"]), saved), { section: "left", index: 1 })
})

test("plain_string_entries_are_understood", () => {
  // The helper maps plain strings to themselves, so a view holds ids either way.
  const view = bar(["a", "omarchy.workspaces"])
  assert.equal(B.locate(view, B.WORKSPACES).after, "a")
})

test("an_entry_with_no_id_is_a_null_neighbour", () => {
  const p = B.locate(bar([null, "omarchy.workspaces", null]), B.WORKSPACES)
  assert.equal(p.after, null)
  assert.equal(p.before, null)
  assert.equal(p.index, 1)
})

// ── records ─────────────────────────────────────────────────────────────────

test("record_bytes_match_rust", () => {
  const p = { section: "left", index: 1, after: "omarchy.menu", before: null }
  assert.equal(
    B.placementRecordText(p),
    '{\n  "section": "left",\n  "index": 1,\n  "after": "omarchy.menu",\n  "before": null\n}'
  )
  assert.equal(B.pluginRecordText("omarchy.dock"), '{"id":"omarchy.dock"}')
  assert.deepEqual(B.parsePlacementRecord(B.placementRecordText(p)), p)
  assert.equal(B.isPluginRecord(B.pluginRecordText("omarchy.dock"), B.OMARCHY_DOCK), true)
})

test("record_names_are_fixed", () => {
  assert.equal(B.WIDGET_RECORD, "hidden-bar-widget-omarchy.workspaces.json")
  assert.equal(B.PLUGIN_RECORD, "switched-off-plugin-omarchy.dock.json")
})

test("a_garbled_record_is_no_record", () => {
  assert.equal(B.parsePlacementRecord("{"), null)
  assert.equal(B.parsePlacementRecord("[]"), null)
  assert.equal(B.parsePlacementRecord(null), null)
  assert.equal(B.parsePlacementRecord('{"section":"up","index":1,"after":null,"before":null}'), null)
  assert.equal(B.parsePlacementRecord('{"section":"left","after":null,"before":null}'), null)
  assert.equal(B.parsePlacementRecord('{"section":"left","index":-1,"after":null,"before":null}'), null)
  assert.equal(B.parsePlacementRecord('{"section":"left","index":1.5,"after":null,"before":null}'), null)
  assert.equal(B.parsePlacementRecord('{"section":"left","index":1,"after":3,"before":null}'), null)
  assert.equal(B.isPluginRecord('{"id":"other"}', B.OMARCHY_DOCK), false)
  assert.equal(B.isPluginRecord("{}", B.OMARCHY_DOCK), false)
  assert.equal(B.isPluginRecord("nope", B.OMARCHY_DOCK), false)
  assert.equal(B.isPluginRecord(null, B.OMARCHY_DOCK), false)
})

// ── plugins ─────────────────────────────────────────────────────────────────

test("listPlugins_shapes", () => {
  assert.equal(B.pluginKnown(JSON.stringify([{ id: "omarchy.dock", name: "Dock" }]), "omarchy.dock"), true)
  assert.equal(B.pluginKnown(JSON.stringify([{ id: "omarchy.bar" }]), "omarchy.dock"), false)
  assert.equal(B.pluginKnown("garbage", "omarchy.dock"), false)
  assert.equal(B.pluginKnown('{"id":"omarchy.dock"}', "omarchy.dock"), false)
})

test("on_bar_and_plugin_disabled_read_the_view", () => {
  const view = bar(["omarchy.workspaces"])
  view.disabledPlugins = ["omarchy.dock"]
  assert.equal(B.onBar(view, B.WORKSPACES), true)
  assert.equal(B.onBar(bar([]), B.WORKSPACES), false)
  assert.equal(B.pluginDisabled(view, "omarchy.dock"), true)
  assert.equal(B.pluginDisabled(bar([]), "omarchy.dock"), false)
})
