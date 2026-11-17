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

// ── the widget planner (bar_widgets.rs reconcile) ───────────────────────────

const { fakeShell } = require("./fakeshell")

function runWidget(sh, hide) {
  let result
  let calls = 0
  B.syncWidget(sh.fx, B.WORKSPACES, hide, err => { calls++; result = err })
  sh.clock.run()
  assert.equal(calls, 1, "done is called exactly once")
  return result
}

const W = B.WIDGET_RECORD
const SAVED = B.placementRecordText({ section: "left", index: 1, after: "menu", before: null })

test("a_widget_the_shell_hid_keeps_its_record_whatever_the_shell_answered", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, reply: { setPluginEnabled: "unknown" } })
  assert.equal(runWidget(sh, true), null)
  assert.ok(sh.records.has(W), "the widget is off the bar: keep the record")
  // Turning hiding off still brings it back (the shell answers ok now).
  assert.equal(runWidget(sh, false), null)
  assert.ok(!sh.records.has(W))
  assert.deepEqual(sh.state.layout.left, ["menu", B.WORKSPACES])
})

test("a_shell_that_saves_after_it_answers_is_waited_for", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, saveDelayMs: 150 })
  assert.equal(runWidget(sh, true), null)
  assert.ok(sh.records.has(W))
  assert.deepEqual(sh.state.layout.left, ["menu"])
  assert.equal(runWidget(sh, false), null)
  assert.ok(!sh.records.has(W))
  assert.deepEqual(sh.state.layout.left, ["menu", B.WORKSPACES])
})

test("a_shell_that_never_answers_still_leaves_the_record", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, saveDelayMs: 150, noAnswer: true })
  const err = runWidget(sh, true)
  assert.match(err, /not responding/)
  assert.ok(sh.records.has(W))
  // Once it has landed, turning hiding off still brings it back.
  const back = fakeShell({ layout: { left: ["menu"] }, records: { [W]: sh.records.get(W) } })
  assert.equal(runWidget(back, false), null)
  assert.ok(!back.records.has(W))
})

test("a_widget_the_shell_left_on_the_bar_drops_its_record", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, refuse: true, reply: { setPluginEnabled: "unknown" } })
  assert.equal(runWidget(sh, true), "the shell would not disable omarchy.workspaces")
  assert.ok(!sh.records.has(W))
})

test("an_ok_that_never_shows_is_an_error_and_keeps_the_record", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, refuse: true })
  assert.equal(runWidget(sh, true), "the shell said it disabled omarchy.workspaces, but it is still on the bar")
  assert.ok(sh.records.has(W))
})

test("the_record_goes_only_once_the_widget_is_back", () => {
  const sh = fakeShell({ layout: { left: ["menu"] }, records: { [W]: SAVED }, refuse: true })
  assert.equal(runWidget(sh, false), "the shell would not re-enable omarchy.workspaces")
  assert.ok(sh.records.has(W))
  // It came back though the reply was lost: done.
  const back = fakeShell({ layout: { left: ["menu"] }, records: { [W]: SAVED }, reply: { enablePlugin: "unknown" } })
  assert.equal(runWidget(back, false), null)
  assert.ok(!back.records.has(W))
  assert.deepEqual(back.state.layout.left, ["menu", B.WORKSPACES])
})

test("the_record_is_written_before_the_switch", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES, "argus"] } })
  runWidget(sh, true)
  assert.deepEqual(sh.events.slice(0, 2), ["write:" + W, "call:setPluginEnabled omarchy.workspaces false"])
  assert.equal(
    sh.records.get(W),
    B.placementRecordText({ section: "left", index: 1, after: "menu", before: "argus" })
  )
})

test("no_shell_config_changes_nothing", () => {
  const sh = fakeShell({ noShellConfig: true, records: { [W]: SAVED } })
  assert.equal(runWidget(sh, true), null)
  assert.equal(runWidget(sh, false), null)
  assert.equal(sh.calls.length, 0)
  assert.deepEqual(sh.events, [])
  assert.ok(sh.records.has(W))
})

test("a_view_that_fails_keeps_the_record", () => {
  const sh = fakeShell({ viewError: true, records: { [W]: SAVED } })
  assert.match(runWidget(sh, false), /boom/)
  assert.equal(sh.calls.length, 0)
  assert.ok(sh.records.has(W))
})

test("a_widget_the_user_put_back_drops_the_stale_record", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, records: { [W]: SAVED } })
  assert.equal(runWidget(sh, false), null)
  assert.ok(!sh.records.has(W))
  assert.equal(sh.calls.length, 0)
})

test("a_foreign_record_is_no_record", () => {
  const sh = fakeShell({ layout: { left: ["menu"] }, records: { [W]: "garbage" } })
  assert.equal(runWidget(sh, false), null)
  assert.equal(sh.calls.length, 0)
  assert.equal(sh.records.get(W), "garbage", "never deleted: it is not ours")
})

test("settle_gives_up_after_twenty_reads", () => {
  let reads = 0, afters = 0, got
  const fx = { after(ms, fn) { afters++; assert.equal(ms, 50); fn() } }
  B.settle(fx, cb => { reads++; cb(false) }, true, true, r => { got = r })
  assert.equal(reads, 21, "the first read plus twenty more")
  assert.equal(afters, 20)
  assert.equal(got, false)
  // Without an ok there is a single read.
  reads = 0
  B.settle(fx, cb => { reads++; cb(false) }, true, false, r => { got = r })
  assert.equal(reads, 1)
  // It stops as soon as the read is what was wanted.
  reads = 0
  B.settle(fx, cb => { reads++; cb(reads >= 3) }, true, true, r => { got = r })
  assert.equal(reads, 3)
  assert.equal(got, true)
})

// ── the plugin planner (bar_widgets.rs reconcile_plugin) ────────────────────

function runPlugin(sh, off) {
  let result
  let calls = 0
  B.syncPlugin(sh.fx, B.OMARCHY_DOCK, off, err => { calls++; result = err })
  sh.clock.run()
  assert.equal(calls, 1, "done is called exactly once")
  return result
}

const P = B.PLUGIN_RECORD
const OURS = B.pluginRecordText(B.OMARCHY_DOCK)
const switchedOff = sh => B.pluginDisabled(sh.state, B.OMARCHY_DOCK)
const switches = sh => sh.calls.filter(c => c[1] === "setPluginEnabled").length

test("omarchys_dock_is_switched_off_and_given_back", () => {
  const sh = fakeShell({ disabledPlugins: ["omarchy.lock"] })
  assert.equal(runPlugin(sh, true), null)
  assert.ok(switchedOff(sh))
  assert.equal(sh.records.get(P), OURS, "the dock switched it off: remember that")
  assert.equal(runPlugin(sh, false), null)
  assert.ok(!switchedOff(sh))
  assert.ok(!sh.records.has(P))
  assert.ok(B.pluginDisabled(sh.state, "omarchy.lock"), "the user's own choices are kept")
})

test("a_dock_the_user_switched_off_is_never_switched_back_on", () => {
  const sh = fakeShell({ disabledPlugins: [B.OMARCHY_DOCK] })
  assert.equal(runPlugin(sh, true), null)
  assert.ok(!sh.records.has(P), "already off, and not by the dock")
  assert.equal(runPlugin(sh, false), null)
  assert.ok(switchedOff(sh))
  assert.equal(sh.calls.length, 0)
})

test("an_omarchy_without_a_dock_of_its_own_is_left_alone", () => {
  const sh = fakeShell({ known: ["omarchy.bar"], records: { [P]: OURS } })
  assert.equal(runPlugin(sh, true), null)
  assert.ok(!switchedOff(sh))
  assert.ok(!sh.records.has(P), "any record of ours is dropped")
  assert.equal(switches(sh), 0)
})

test("a_shell_that_saves_late_is_waited_for_both_ways", () => {
  const sh = fakeShell({ saveDelayMs: 150 })
  assert.equal(runPlugin(sh, true), null)
  assert.ok(switchedOff(sh) && sh.records.has(P))
  assert.equal(runPlugin(sh, false), null)
  assert.ok(!switchedOff(sh) && !sh.records.has(P))
})

test("a_switch_the_shell_never_answered_keeps_its_record", () => {
  const sh = fakeShell({ saveDelayMs: 150, noAnswer: true })
  assert.match(runPlugin(sh, true), /not responding/)
  assert.ok(sh.records.has(P), "it may have gone through: keep what gives it back")
  assert.ok(switchedOff(sh))
  const back = fakeShell({ disabledPlugins: [B.OMARCHY_DOCK], records: { [P]: OURS } })
  assert.equal(runPlugin(back, false), null)
  assert.ok(!switchedOff(back) && !back.records.has(P))
})

test("a_dock_the_user_switched_back_on_drops_the_record", () => {
  const sh = fakeShell({ records: { [P]: OURS } })
  assert.equal(runPlugin(sh, false), null)
  assert.ok(!sh.records.has(P))
  assert.equal(sh.calls.length, 0)
})

test("no_shell_config_leaves_the_plugin_alone", () => {
  const sh = fakeShell({ noShellConfig: true, records: { [P]: OURS } })
  assert.equal(runPlugin(sh, true), null)
  assert.equal(runPlugin(sh, false), null)
  assert.equal(sh.calls.length, 0)
  assert.ok(sh.records.has(P))
})

test("a_foreign_plugin_record_is_never_deleted_or_acted_on", () => {
  const sh = fakeShell({ disabledPlugins: [B.OMARCHY_DOCK], records: { [P]: '{"id":"other"}' } })
  assert.equal(runPlugin(sh, false), null)
  assert.equal(sh.calls.length, 0, "not ours, so the user's own switch stays")
  assert.equal(sh.records.get(P), '{"id":"other"}')
})

test("the_plugin_record_is_written_before_the_switch", () => {
  const sh = fakeShell()
  runPlugin(sh, true)
  assert.deepEqual(sh.events, ["call:listPlugins", "write:" + P, "call:setPluginEnabled omarchy.dock false"])
})

test("a_refused_or_unseen_plugin_switch_is_reported_as_rust_does", () => {
  const ok = fakeShell({ refuse: true })
  assert.equal(runPlugin(ok, true), "the shell said it switched omarchy.dock off, but it is on")
  assert.ok(ok.records.has(P))
  const no = fakeShell({ refuse: true, reply: { setPluginEnabled: "unknown" } })
  assert.equal(runPlugin(no, true), "the shell would not switch omarchy.dock off")
  assert.ok(!no.records.has(P))
  const back = fakeShell({ refuse: true, disabledPlugins: [B.OMARCHY_DOCK], records: { [P]: OURS } })
  assert.equal(runPlugin(back, false), "the shell would not switch omarchy.dock back on")
  assert.ok(back.records.has(P))
  const bad = fakeShell({ viewError: true })
  assert.match(runPlugin(bad, true), /boom/)
})
