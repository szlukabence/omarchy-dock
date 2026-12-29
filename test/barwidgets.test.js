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

test("a_widget_in_any_bar_section_is_found_and_goes_back_there", () => {
  // Omarchy's bar has six sections (Util.barSections), not three.
  assert.deepEqual(Array.from(B.SECTIONS), ["left", "centerBegin", "center", "centerEnd", "right", "tray"])
  for (const section of ["centerBegin", "centerEnd", "tray"]) {
    const view = { layout: { [section]: ["a", B.WORKSPACES, "b"] }, disabledPlugins: [] }
    const p = B.locate(view, B.WORKSPACES)
    assert.deepEqual(p, { section, index: 1, after: "a", before: "b" })
    assert.equal(B.onBar(view, B.WORKSPACES), true)
    assert.deepEqual(B.restorePlacement({ layout: { [section]: ["a", "b"] } }, p), { section, after: "a" })
    assert.deepEqual(B.parsePlacementRecord(B.placementRecordText(p)), p)
  }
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
  // Not a list at all is "cannot tell", not "not there".
  assert.equal(B.pluginKnown("garbage", "omarchy.dock"), null)
  assert.equal(B.pluginKnown('{"id":"omarchy.dock"}', "omarchy.dock"), null)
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

test("a_widget_in_a_center_edge_section_is_hidden_and_given_back_there", () => {
  const sh = fakeShell({ layout: { centerBegin: ["indicators", B.WORKSPACES, "weather"] } })
  assert.equal(runWidget(sh, true), null)
  assert.deepEqual(sh.state.layout.centerBegin, ["indicators", "weather"])
  assert.equal(B.parsePlacementRecord(sh.records.get(W)).section, "centerBegin")
  assert.equal(runWidget(sh, false), null)
  assert.ok(!sh.records.has(W))
  assert.deepEqual(sh.state.layout.centerBegin, ["indicators", B.WORKSPACES, "weather"])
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

// ── the swap driver ─────────────────────────────────────────────────────────

const WANT_BOTH = { hide: true, off: true }

function readyState(over) {
  const s = B.newSwap()
  s.calls = true
  s.berthChecked = true
  s.berthRunning = false
  s.configLoaded = true
  return Object.assign(s, over || {})
}

test("swapWanted_reads_the_two_switches", () => {
  const cfg = (en, hide, off) => ({ workspaces: { enabled: en, hide_bar_workspaces: hide }, dock: { replace_omarchy_dock: off } })
  assert.deepEqual(B.swapWanted(cfg(true, true, true)), { hide: true, off: true })
  assert.deepEqual(B.swapWanted(cfg(false, true, false)), { hide: false, off: false })
  assert.deepEqual(B.swapWanted(cfg(true, false, true)), { hide: false, off: true })
})

test("mayAct_needs_calls_a_berth_answer_and_no_berth", () => {
  assert.equal(B.mayAct(readyState()), true)
  assert.equal(B.mayAct(readyState({ calls: false })), false)
  assert.equal(B.mayAct(readyState({ berthChecked: false })), false)
  assert.equal(B.mayAct(readyState({ berthRunning: true })), false)
})

test("no_swap_before_the_berth_check", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] } })
  const s = readyState({ berthChecked: false })
  B.requestSync(s, sh.fx, WANT_BOTH, () => assert.fail("no notice"))
  sh.clock.run()
  assert.deepEqual(sh.events, [])
  assert.equal(sh.counts.view, 0)
})

test("no_swap_beside_berth_even_when_allowed", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] } })
  const s = readyState({ berthRunning: true })
  B.requestSync(s, sh.fx, WANT_BOTH, () => assert.fail("no notice"))
  sh.clock.run()
  assert.deepEqual(sh.events, [])
  assert.equal(sh.counts.view, 0)
})

test("a_sync_switches_both_plugin_first_and_tells_when_it_settles", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] } })
  const s = readyState()
  let settled = 0
  B.requestSync(s, sh.fx, WANT_BOTH, () => assert.fail("no notice"), () => settled++)
  sh.clock.run()
  const verbs = sh.calls.map(c => c[1] + " " + (c[2] || ""))
  assert.deepEqual(verbs, ["listPlugins ", "setPluginEnabled omarchy.dock", "setPluginEnabled omarchy.workspaces"])
  assert.equal(settled, 1)
  assert.equal(s.running, false)
  assert.ok(s.lastView, "the last view a sync read is kept")
})

test("changes_during_a_sync_run_once_more", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, saveDelayMs: 150 })
  const s = readyState()
  let settled = 0
  const go = w => B.requestSync(s, sh.fx, w, () => {}, () => settled++)
  go({ hide: true, off: true })
  go({ hide: false, off: true })
  go({ hide: true, off: false })
  sh.clock.run()
  assert.equal(settled, 2, "one run, and exactly one more")
  // The follow-up used the latest wish: off=false gives the dock back.
  assert.ok(!B.pluginDisabled(sh.state, B.OMARCHY_DOCK))
  assert.ok(!B.onBar(sh.state, B.WORKSPACES))
})

test("a_berth_that_starts_mid_sync_stops_the_follow_up", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, saveDelayMs: 150 })
  const s = readyState()
  let settled = 0
  const go = w => B.requestSync(s, sh.fx, w, () => {}, () => settled++)
  go(WANT_BOTH)
  go({ hide: false, off: false })
  s.berthRunning = true
  sh.clock.run()
  assert.equal(settled, 1)
})

test("a_failure_notifies_once_until_it_succeeds", () => {
  const broken = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, refuse: true, reply: { setPluginEnabled: "unknown" } })
  const s = readyState()
  const notices = []
  const go = (sh, w) => { B.requestSync(s, sh.fx, w, n => notices.push(n)); sh.clock.run() }
  go(broken, WANT_BOTH)
  assert.equal(notices.length, 2, "one per failing switch")
  assert.deepEqual(notices.map(n => n.headline).sort(), [
    "Omarchy's dock was not switched", "The bar's workspaces were not switched"])
  assert.equal(notices[0].body.length > 0, true)
  go(broken, WANT_BOTH)
  assert.equal(notices.length, 2, "the same failure is not announced again")
  // A success clears the key; the next failure is news again.
  const fine = fakeShell({ layout: { left: ["menu", B.WORKSPACES] } })
  go(fine, WANT_BOTH)
  assert.equal(notices.length, 2)
  go(broken, WANT_BOTH)
  assert.equal(notices.length, 4)
})

test("noticeFor_is_once_per_key", () => {
  const s = B.newSwap()
  assert.equal(B.noticeFor(s, "omarchy.dock", null), null)
  assert.deepEqual(B.noticeFor(s, "omarchy.dock", "boom"), { headline: "Omarchy's dock was not switched", body: "boom" })
  assert.equal(B.noticeFor(s, "omarchy.dock", "boom"), null)
  assert.notEqual(B.noticeFor(s, "omarchy.workspaces", "x"), null, "keys are independent")
  B.noticeFor(s, "omarchy.dock", null)
  assert.notEqual(B.noticeFor(s, "omarchy.dock", "boom"), null)
})

test("log_only_makes_no_calls_and_writes_nothing", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] }, records: { [B.PLUGIN_RECORD]: OURS } })
  const touched = []
  const real = sh.fx
  const spy = Object.assign({}, real, {
    writeRecord(n, t, cb) { touched.push("write"); real.writeRecord(n, t, cb) },
    deleteRecord(n, cb) { touched.push("delete"); real.deleteRecord(n, cb) },
    call(a, cb) { touched.push("call"); real.call(a, cb) },
  })
  const s = readyState({ calls: false })
  const notices = []
  B.requestSync(s, B.dryEffects(spy), WANT_BOTH, n => notices.push(n))
  sh.clock.run()
  B.requestSync(s, B.dryEffects(spy), { hide: true, off: false }, n => notices.push(n))
  sh.clock.run()
  assert.deepEqual(touched, [])
  assert.deepEqual(notices, [], "no notices in log-only mode")
  const wouldLines = sh.events.filter(e => e.startsWith("log:would "))
  assert.ok(wouldLines.length >= 2, "the log says what it would do: " + sh.events.join(" | "))
  assert.ok(sh.records.has(B.PLUGIN_RECORD), "the real record is untouched")
  assert.deepEqual(sh.state.layout.left, ["menu", B.WORKSPACES])
})


test("the_exit_argvs_always_name_both_switches", () => {
  const bin = "/p/bin"
  const placement = B.placementRecordText({ section: "left", index: 1, after: "menu", before: "argus" })
  // No records known (destroyed before the first settle): both, no placement.
  assert.deepEqual(B.exitArgvs(bin, null, null), [
    ["/p/bin/giveback", "plugin", "omarchy.dock"],
    ["/p/bin/giveback", "widget", "omarchy.workspaces"],
  ])
  // A known record and view: the widget carries the neighbour still there.
  assert.deepEqual(B.exitArgvs(bin, placement, bar(["menu", "argus"])), [
    ["/p/bin/giveback", "plugin", "omarchy.dock"],
    ["/p/bin/giveback", "widget", "omarchy.workspaces", '{"section":"left","after":"menu"}'],
  ])
  assert.deepEqual(B.exitArgvs(bin, placement, null)[1],
    ["/p/bin/giveback", "widget", "omarchy.workspaces", '{"section":"left","index":1}'])
  assert.deepEqual(B.exitArgvs(bin, "garbage", null)[1], ["/p/bin/giveback", "widget", "omarchy.workspaces"])
})

test("the_record_is_read_before_the_view_so_a_giveback_it_waited_for_shows", () => {
  // The record read waits for a running give-back (swaphelper's lock): when
  // it returns, the give-back has switched the plugin on and dropped the
  // record. A view read before that wait would still say "off, ours".
  const sh = fakeShell({ disabledPlugins: [B.OMARCHY_DOCK], records: { [B.PLUGIN_RECORD]: B.pluginRecordText(B.OMARCHY_DOCK) } })
  const read = sh.fx.readRecord
  sh.fx.readRecord = (name, cb) => {
    if (name === B.PLUGIN_RECORD) {
      sh.state.disabledPlugins = []
      sh.records.delete(B.PLUGIN_RECORD)
    }
    read(name, cb)
  }
  const notices = []
  B.requestSync(readyState(), sh.fx, { hide: false, off: true }, n => notices.push(n))
  sh.clock.run()
  assert.deepEqual(notices, [])
  assert.deepEqual(sh.state.disabledPlugins, [B.OMARCHY_DOCK], "switched off again")
  assert.ok(sh.records.has(B.PLUGIN_RECORD))
})

test("an_unreadable_plugin_list_is_an_error_that_keeps_the_record", () => {
  const sh = fakeShell({ disabledPlugins: [], listGarbage: "garbage",
    records: { [B.PLUGIN_RECORD]: B.pluginRecordText(B.OMARCHY_DOCK) } })
  const notices = []
  B.requestSync(readyState(), sh.fx, { hide: false, off: true }, n => notices.push(n))
  sh.clock.run()
  assert.equal(notices.length, 1)
  assert.match(notices[0].body, /plugin list/)
  assert.ok(sh.records.has(B.PLUGIN_RECORD), "the record is kept")
  assert.deepEqual(sh.events.filter(e => !e.startsWith("log:")), ["call:listPlugins"])
})

test("no_swap_before_the_config_has_loaded", () => {
  const sh = fakeShell({ layout: { left: ["menu", B.WORKSPACES] } })
  const s = readyState({ configLoaded: false })
  assert.equal(B.requestSync(s, sh.fx, WANT_BOTH, () => assert.fail("no notice")), false)
  sh.clock.run()
  assert.deepEqual(sh.events, [])
  assert.equal(sh.counts.view, 0, "the defaults must not drive a switch")
})

test("a_placement_record_without_neighbour_keys_reads_them_as_null", () => {
  // jq's ours() and serde both accept a missing after/before.
  assert.deepEqual(B.parsePlacementRecord('{"section":"left","index":2}'),
    { section: "left", index: 2, after: null, before: null })
  assert.equal(B.parsePlacementRecord('{"section":"left","index":2,"after":3}'), null)
})

// ── looking for berth ───────────────────────────────────────────────────────

test("berth_is_looked_for_often_only_while_that_can_change_something", () => {
  assert.equal(B.berthCheckMs(false, false), 5000, "no answer yet: the swap waits for one")
  assert.equal(B.berthCheckMs(true, true), 5000, "the dock shows soon after berth is gone")
  assert.equal(B.berthCheckMs(true, false), 60000, "each look costs a scan of every process")
})

test("only_berths_own_layer_opening_is_berth_opening", () => {
  assert.equal(B.berthOpens("openlayer", "berth"), true)
  for (const [name, data] of [["closelayer", "berth"], ["openlayer", "berth-2"], ["openlayer", ""], ["openwindow", "berth"], ["openlayer", undefined]])
    assert.equal(B.berthOpens(name, data), false, name + " " + data)
})
