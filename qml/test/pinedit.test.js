const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const P = loadEngine("pinedit.js")
const T = loadEngine("toml.js")

test("parse_read_splits_the_hash_from_the_text", () => {
  assert.deepEqual(P.parseRead("abc123\n[items]\npinned = []\n"), { hash: "abc123", text: "[items]\npinned = []\n" })
  assert.deepEqual(P.parseRead("none\n"), { hash: "none", text: null })
  assert.deepEqual(P.parseRead("abc\n"), { hash: "abc", text: "" })
  assert.deepEqual(P.parseRead("abc"), { hash: "abc", text: "" })
})

test("plan_skips_when_nothing_changes", () => {
  const out = "h1\n[items]\npinned = [\"a\"]\n"
  assert.deepEqual(P.plan(out, list => null), { action: "skip" })
})

test("plan_writes_the_edited_text_with_the_hash_it_read", () => {
  const out = "h1\n# mine\n[items]\npinned = [\"a\"]\n"
  const p = P.plan(out, list => list.concat(["b"]))
  assert.equal(p.action, "write")
  assert.equal(p.hash, "h1")
  assert.deepEqual(T.parseToml(p.text).items.pinned, ["a", "b"])
  assert.ok(p.text.startsWith("# mine\n"))
})

test("plan_refuses_with_the_editor_reason", () => {
  const p = P.plan("h1\n[dock]\nx = = 1\n", list => ["a"])
  assert.equal(p.action, "refuse")
  assert.match(p.reason, /does not parse/)
  const q = P.plan("h2\nitems = { pinned = [] }\n", list => ["a"])
  assert.equal(q.action, "refuse")
  assert.match(q.reason, /not supported/)
})

test("plan_starts_from_an_empty_list_without_a_file", () => {
  let seen = null
  const p = P.plan("none\n", list => { seen = list; return ["x"] })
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
