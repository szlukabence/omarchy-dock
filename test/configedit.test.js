const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const P = loadEngine("configedit.js")
const T = loadEngine("toml.js")
const C = loadEngine("config.js")

const pin = fn => P.pinnedEdit(fn)

test("parse_read_splits_the_hash_from_the_text", () => {
  assert.deepEqual(P.parseRead("abc123\n[items]\npinned = []\n"), { hash: "abc123", text: "[items]\npinned = []\n" })
  assert.deepEqual(P.parseRead("none\n"), { hash: "none", text: null })
  assert.deepEqual(P.parseRead("abc\n"), { hash: "abc", text: "" })
  assert.deepEqual(P.parseRead("abc"), { hash: "abc", text: "" })
})

test("plan_skips_when_nothing_changes", () => {
  const out = "h1\n[items]\npinned = [\"a\"]\n"
  assert.deepEqual(P.plan(out, pin(list => null)), { action: "skip" })
})

test("plan_writes_the_edited_text_with_the_hash_it_read", () => {
  const out = "h1\n# mine\n[items]\npinned = [\"a\"]\n"
  const p = P.plan(out, pin(list => list.concat(["b"])))
  assert.equal(p.action, "write")
  assert.equal(p.hash, "h1")
  assert.deepEqual(T.parseToml(p.text).items.pinned, ["a", "b"])
  assert.ok(p.text.startsWith("# mine\n"))
})

test("plan_refuses_with_the_editor_reason", () => {
  const p = P.plan("h1\n[dock]\nx = = 1\n", pin(list => ["a"]))
  assert.equal(p.action, "refuse")
  assert.match(p.reason, /does not parse/)
  const q = P.plan("h2\nitems = { pinned = [] }\n", pin(list => ["a"]))
  assert.equal(q.action, "refuse")
  assert.match(q.reason, /not supported/)
})

test("plan_starts_from_an_empty_list_without_a_file", () => {
  let seen = null
  const p = P.plan("none\n", pin(list => { seen = list; return ["x"] }))
  assert.deepEqual(seen, [])
  assert.deepEqual(p, { action: "write", hash: "none", text: "[items]\npinned = [\n    \"x\",\n]\n" })
})

test("two_edits_run_one_after_the_other", () => {
  const q = P.newQueue()
  assert.equal(P.enqueue(q, "A"), true)
  assert.equal(P.enqueue(q, "B"), false)
  assert.equal(P.done(q), "B")
  assert.equal(P.done(q), null)
  // idle again: the next one starts at once
  assert.equal(P.enqueue(q, "C"), true)
})

test("a_stale_position_edit_is_refused_with_a_reason", () => {
  const p = P.plan("h\n[items]\npinned = [\"a\"]\n", pin(list => false))
  assert.equal(p.action, "refuse")
  assert.match(p.reason, /pinned list changed/)
})

test("non_string_pins_are_refused_not_coerced", () => {
  const p = P.plan("h\n[items]\npinned = [1, \"a\"]\n", pin(list => list.concat(["b"])))
  assert.equal(p.action, "refuse")
  assert.equal(p.reason, "items.pinned is not a list of strings")
  const q = P.plan("h\n[items]\npinned = \"a\"\n", pin(list => ["b"]))
  assert.equal(q.action, "refuse")
  assert.equal(q.reason, "items.pinned is not a list of strings")
})

test("a_conflict_is_redone_once", () => {
  assert.equal(P.afterWrite(0, 0), "done")
  assert.equal(P.afterWrite(0, 1), "done")
  assert.equal(P.afterWrite(4, 0), "retry")
  assert.equal(P.afterWrite(4, 1), "fail")
})

test("any_other_exit_code_fails", () => {
  for (const code of [1, 2, 3, 5, 127, -1]) assert.equal(P.afterWrite(code, 0), "fail", String(code))
})

test("out_of_range_or_unknown_values_are_never_written", () => {
  const out = "h\n[dock]\nicon_size = 48.0\n"
  const run = op => P.plan(out, () => [op])
  const a = run({ path: ["dock", "position"], set: "middle" })
  assert.equal(a.action, "refuse")
  assert.match(a.reason, /dock\.position/)
  const b = run({ path: ["dock", "icon_size"], set: 500, type: "float", step: 2, min: 16, max: 128 })
  assert.equal(b.action, "refuse")
  assert.match(b.reason, /dock\.icon_size/)
  const c = run({ path: ["dock", "nonsense"], set: 1 })
  assert.equal(c.action, "refuse")
  assert.match(c.reason, /dock\.nonsense/)
  const d = run({ path: ["dock", "reserve_space"], set: "yes" })
  assert.equal(d.action, "refuse")
  assert.match(d.reason, /dock\.reserve_space/)
  const e = run({ path: ["dock", "icon_size"], set: NaN, type: "float", step: 2 })
  assert.equal(e.action, "refuse")
  const f = run({ path: ["dock", "icon_size"], set: 64, type: "float", step: 2, min: 16, max: 128 })
  assert.equal(f.action, "write")
  assert.deepEqual(T.parseToml(f.text).dock, { icon_size: 64.0 })
})

test("validate_op_names_the_key_and_accepts_good_ops", () => {
  assert.equal(C.validateOp({ path: ["magnify", "hover"], set: "scale" }), null)
  assert.equal(C.validateOp({ path: ["dock", "spacing"], unset: true }), null)
  assert.match(C.validateOp({ path: ["magnify", "hover"], set: "grow" }), /magnify\.hover/)
  assert.match(C.validateOp({ path: ["dock", "icon_size"], set: 1, min: 16 }), /dock\.icon_size/)
  assert.match(C.validateOp({ path: ["nope", "x"], set: 1 }), /nope\.x/)
  assert.match(C.validateOp({ path: ["items", "folders", 0, "enabled"], set: 3 }), /enabled/)
  assert.equal(C.validateOp({ path: ["items", "folders", 0, "enabled"], set: false }), null)
  assert.ok(C.validateOp(null))
})

test("edits_of_different_keys_run_in_order_on_fresh_text", () => {
  const q = P.newQueue()
  const a = { fn: () => [{ path: ["dock", "position"], set: "top" }] }
  const b = { fn: cfg => [{ path: ["magnify", "enabled"], set: !cfg.magnify.enabled }] }
  assert.equal(P.enqueue(q, a), true)
  assert.equal(P.enqueue(q, b), false)
  const pa = P.plan("h1\n# mine\n[dock]\nicon_size = 50.0\n", a.fn)
  assert.equal(pa.action, "write")
  const next = P.done(q)
  assert.equal(next, b)
  const pb = P.plan("h2\n" + pa.text, next.fn)
  assert.equal(pb.action, "write")
  const doc = T.parseToml(pb.text)
  assert.equal(doc.dock.position, "top")
  assert.equal(doc.dock.icon_size, 50)
  assert.equal(doc.magnify.enabled, false)
  assert.ok(pb.text.startsWith("# mine\n"))
})

test("a_function_can_refuse_or_see_defaults", () => {
  const r = P.plan("h\n", () => ({ refuse: "not now" }))
  assert.deepEqual(r, { action: "refuse", reason: "not now" })
  let seen = null
  P.plan("none\n", cfg => { seen = cfg; return null })
  assert.equal(seen.dock.position, "bottom")
  assert.deepEqual(P.plan("h\n[dock]\n", () => []), { action: "skip" })
})

test("toggle_autohide_flips_between_never_and_intelligent", () => {
  const set = mode => ({ autohide: { mode } })
  const ops = mode => P.toggleAutohideOps(set(mode))
  assert.deepEqual(ops("never"), [{ path: ["autohide", "mode"], set: "intelligent" }])
  assert.deepEqual(ops("intelligent"), [{ path: ["autohide", "mode"], set: "never" }])
  assert.deepEqual(ops("always"), [{ path: ["autohide", "mode"], set: "never" }])
  const p = P.plan("h\n[autohide]\nmode = \"always\"\n", P.toggleAutohideOps)
  assert.equal(p.action, "write")
  assert.equal(T.parseToml(p.text).autohide.mode, "never")
})

test("a_bad_unrelated_key_does_not_block_an_edit", () => {
  const out = "h\n[dock]\nposition = \"middle\"\n[magnify]\nzoom = 1.5\n"
  let seen = null
  const p = P.plan(out, cfg => { seen = cfg; return [{ path: ["magnify", "enabled"], set: false }] })
  assert.equal(p.action, "write")
  assert.equal(seen.dock.position, "bottom")
  assert.equal(seen.magnify.zoom, 1.5)
  assert.equal(p.text, "[dock]\nposition = \"middle\"\n[magnify]\nzoom = 1.5\nenabled = false\n")
  const q = P.plan("h\n[dock]\nicon_size = \"big\"\n", pin(list => list.concat(["a"])))
  assert.equal(q.action, "write")
})

test("an_edit_can_repair_a_bad_value", () => {
  const out = "h\n# mine\n[dock]\nposition = \"middle\"\nradius = 20.0\n"
  const p = P.plan(out, () => [{ path: ["dock", "position"], set: "top" }])
  assert.equal(p.action, "write")
  assert.equal(p.text, "# mine\n[dock]\nposition = \"top\"\nradius = 20.0\n")
})

test("unparseable_toml_is_still_refused", () => {
  const p = P.plan("h\n[dock]\nposition = = 1\n", () => [{ path: ["dock", "position"], set: "top" }])
  assert.equal(p.action, "refuse")
  assert.match(p.reason, /does not parse/)
})

test("a_bad_pinned_value_blocks_only_pin_edits", () => {
  const out = "h\n[items]\npinned = [1, \"a\"]\n"
  const a = P.plan(out, pin(list => ["b"]))
  assert.equal(a.action, "refuse")
  assert.equal(a.reason, "items.pinned is not a list of strings")
  const b = P.plan(out, () => [{ path: ["dock", "position"], set: "top" }])
  assert.equal(b.action, "write")
})

// A write or remove that was stopped before it reported is asked again as a
// settle of the same call; nothing else is.
test("only_a_stopped_write_or_remove_is_settled", () => {
  assert.deepEqual(P.settleArgv(["/p/bin/replace", "write", "/c", "abc", "4"]), ["/p/bin/replace", "settle", "write", "/c", "abc", "4"])
  assert.deepEqual(P.settleArgv(["/p/bin/replace", "remove", "/c", "abc"]), ["/p/bin/replace", "settle", "remove", "/c", "abc"])
  assert.equal(P.settleArgv(["/p/bin/replace", "read", "/c"]), null)
  assert.equal(P.settleArgv(["/p/bin/replace", "settle", "write", "/c", "abc", "4"]), null)
  assert.equal(P.settleArgv(["hyprctl", "write", "x"]), null)
  assert.equal(P.settleArgv(["/p/bin/replacer", "write", "x"]), null)
  assert.equal(P.settleArgv([]), null)
  // Only an exit bin/replace documents is its report.
  for (const code of [0, 1, 4, 5]) assert.equal(P.reported(code), true, String(code))
  for (const code of [-1, 2, 9, 15, 126, 127, 137, 143]) assert.equal(P.reported(code), false, String(code))
})
