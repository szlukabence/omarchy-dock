const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const E = loadEngine("tomledit.js")
const T = loadEngine("toml.js")

const pinnedOf = text => T.parseToml(text).items.pinned

test("render_pinned_matches_the_rust_layout", () => {
  assert.equal(E.renderPinned([]), "pinned = []")
  assert.equal(E.renderPinned(["a", "b"]), "pinned = [\n    \"a\",\n    \"b\",\n]")
})

test("pins_with_quotes_and_unicode_round_trip", () => {
  const list = ["Bob's \"App\"", "Café", "a\\b", "tab\there", "nl\nx", "\u0001"]
  const r = E.setPinned(null, list)
  assert.equal(r.ok, true)
  assert.deepEqual(pinnedOf(r.text), list)
  const again = E.setPinned("[items]\npinned = [\"z\"]\n", list)
  assert.equal(again.ok, true)
  assert.deepEqual(pinnedOf(again.text), list)
})

test("an_edit_never_saves_over_a_file_it_could_not_parse", () => {
  const text = "[dock]\nicon_size = = 3   # a typo, and a comment worth keeping\n"
  const r = E.setPinned(text, ["x"])
  assert.equal(r.ok, false)
  assert.ok(r.reason.length > 0)
  assert.match(r.reason, /does not parse \(line 2\)/)
  // pinned of the wrong type is refused too (Rust's serde refused a type error)
  const bad = E.setPinned("[items]\npinned = \"x\"\n", ["y"])
  assert.equal(bad.ok, false)
  assert.ok(bad.reason.length > 0)
})

test("an_edit_keeps_the_rest_of_the_file", () => {
  const text = "[dock]\nicon_size = 61\n\n[items]\npinned = [\"a\"]\n"
  const r = E.setPinned(text, ["a", "x"])
  assert.equal(r.ok, true)
  const doc = T.parseToml(r.text)
  assert.equal(doc.dock.icon_size, 61)
  assert.deepEqual(doc.items.pinned, ["a", "x"])
})

test("an_edit_keeps_comments_layout_and_unknown_keys", () => {
  const text = "# my dock\n[dock]\nicon_size = 40   # big enough\nsome_future_key = \"kept\"\n\n[items]\n# the apps I use\npinned = [\"a\", \"b\"]\n"
  const r = E.setPinned(text, ["a", "b", "x"])
  assert.equal(r.ok, true)
  for (const kept of ["# my dock", "icon_size = 40   # big enough", "some_future_key = \"kept\"", "# the apps I use"])
    assert.ok(r.text.includes(kept), "lost " + kept + ":\n" + r.text)
  assert.deepEqual(pinnedOf(r.text), ["a", "b", "x"])
  assert.equal(T.parseToml(r.text).dock.icon_size, 40)
  assert.ok(!r.text.includes("[magnify]"))
})

test("a_first_edit_starts_from_fresh", () => {
  assert.equal(E.setPinned(null, ["x"]).text, "[items]\npinned = [\n    \"x\",\n]\n")
})

test("an_inline_items_table_is_refused", () => {
  const r = E.setPinned("items = { pinned = [\"a\"] }\n", ["b"])
  assert.equal(r.ok, false)
  assert.match(r.reason, /not supported/)
})

test("a_dotted_items_key_is_refused", () => {
  const r = E.setPinned("items.pinned = [\"a\"]\n", ["b"])
  assert.equal(r.ok, false)
  assert.match(r.reason, /not supported/)
})

test("an_items_pinned_table_is_refused", () => {
  const r = E.setPinned("[items.pinned]\nx = 1\n", ["b"])
  assert.equal(r.ok, false)
  assert.match(r.reason, /not supported/)
})

test("pinned_is_added_to_an_existing_items_table", () => {
  const r = E.setPinned("[items]\nshow_trash = false\n\n[tray]\nenabled = true\n", ["a"])
  assert.equal(r.ok, true)
  assert.equal(r.text, "[items]\nshow_trash = false\npinned = [\n    \"a\",\n]\n\n[tray]\nenabled = true\n")
})

test("pinned_goes_into_items_before_the_next_table", () => {
  const r = E.setPinned("[items]\nshow_trash = false\n[tray]\nenabled = true\n", ["a"])
  assert.equal(r.ok, true)
  assert.equal(r.text, "[items]\nshow_trash = false\npinned = [\n    \"a\",\n]\n[tray]\nenabled = true\n")
  assert.deepEqual(pinnedOf(r.text), ["a"])
  assert.equal(T.parseToml(r.text).tray.enabled, true)
})

test("an_items_table_is_appended_when_missing", () => {
  const text = "[dock]\nicon_size = 40\n"
  const r = E.setPinned(text, ["a"])
  assert.equal(r.ok, true)
  assert.ok(r.text.startsWith(text))
  assert.ok(r.text.endsWith("\n[items]\npinned = [\n    \"a\",\n]\n"))
  // no doubled blank line, and a missing final newline is supplied
  assert.equal(E.setPinned("[dock]\nicon_size = 40\n\n", ["a"]).text, "[dock]\nicon_size = 40\n\n[items]\npinned = [\n    \"a\",\n]\n")
  assert.equal(E.setPinned("[dock]\nicon_size = 40", ["a"]).text, "[dock]\nicon_size = 40\n\n[items]\npinned = [\n    \"a\",\n]\n")
})

test("a_file_without_a_final_newline_keeps_the_rest", () => {
  const r = E.setPinned("[items]\npinned = [\"a\"]", ["b"])
  assert.equal(r.ok, true)
  assert.equal(r.text, "[items]\npinned = [\n    \"b\",\n]")
  // and the key-less last table case adds the line with a newline
  const k = E.setPinned("[items]\nshow_trash = false", ["b"])
  assert.equal(k.ok, true)
  assert.equal(k.text, "[items]\nshow_trash = false\npinned = [\n    \"b\",\n]\n")
})

test("a_multiline_commented_array_is_replaced_whole", () => {
  const text = "[items]\n# pins\npinned = [\n  \"a\", # one\n  # gone\n  \"b\",\n] # after\n"
  const r = E.setPinned(text, ["c"])
  assert.equal(r.ok, true)
  assert.ok(r.text.includes("# pins"))
  assert.ok(r.text.includes("] # after"))
  assert.ok(!r.text.includes("# one"))
  assert.ok(!r.text.includes("# gone"))
  assert.deepEqual(pinnedOf(r.text), ["c"])
})

test("a_bracket_line_inside_another_array_is_not_a_table", () => {
  const text = "[dock]\nlist = [\n[1],\n[\"items\"],\n]\n[items]\npinned = [\"a\"]\n"
  const r = E.setPinned(text, ["b"])
  assert.equal(r.ok, true)
  assert.deepEqual(pinnedOf(r.text), ["b"])
})

test("the_reparse_guard_refuses_a_change_elsewhere", () => {
  const before = "[dock]\nicon_size = 40\n[items]\npinned = [\"a\"]\n"
  const sneaky = "[dock]\nicon_size = 41\n[items]\npinned = [\"b\"]\n"
  assert.equal(E.checkEdit(before, sneaky, ["b"]), false)
  const good = "[dock]\nicon_size = 40\n[items]\npinned = [\"b\"]\n"
  assert.equal(E.checkEdit(before, good, ["b"]), true)
  assert.equal(E.checkEdit(null, "[items]\npinned = [\"b\"]\n", ["b"]), true)
})
