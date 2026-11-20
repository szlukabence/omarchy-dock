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

// ---- apply(): any key, any table, unset, folder element (5a Task 1) ----

const set = (table, key, value, extra) => Object.assign({ path: [table, key], set: value }, extra || {})

test("an_edit_replaces_lists_and_clears_what_was_unset", () => {
  // not ported: the folder-removal half (no 5a action removes a folder)
  const text = "[dock]\nicon_size = 40.0\nspacing = 12.0 # tight\nposition = \"top\"\n"
  const r = E.apply(text, [{ path: ["dock", "spacing"], unset: true }])
  assert.equal(r.ok, true)
  assert.equal(r.text, "[dock]\nicon_size = 40.0\nposition = \"top\"\n")
  assert.ok(!r.text.includes("tight"))
  const l = E.apply("[items]\npinned = [\"a\"]\n", [{ path: ["items", "pinned"], set: ["b", "c"] }])
  assert.deepEqual(pinnedOf(l.text), ["b", "c"])
})

test("a_bool_is_replaced_keeping_its_comment", () => {
  const r = E.apply("[dock]\nreserve_space = false # x\n", [set("dock", "reserve_space", true)])
  assert.equal(r.ok, true)
  assert.equal(r.text, "[dock]\nreserve_space = true # x\n")
})

test("a_string_enum_is_replaced", () => {
  const r = E.apply("[dock]\nposition = \"bottom\" # edge\n", [set("dock", "position", "left")])
  assert.equal(r.text, "[dock]\nposition = \"left\" # edge\n")
})

test("an_integer_delay_is_written_plain", () => {
  const r = E.apply("[tooltip]\ndelay_ms = 100\n", [set("tooltip", "delay_ms", 300, { type: "int" })])
  assert.equal(r.text, "[tooltip]\ndelay_ms = 300\n")
})

test("floats_are_written_with_a_point_and_rounded_to_the_step", () => {
  const a = E.apply("[dock]\nicon_size = 48.0\n", [set("dock", "icon_size", 52, { type: "float", step: 2 })])
  assert.equal(a.text, "[dock]\nicon_size = 52.0\n")
  const b = E.apply("[magnify]\nzoom = 1.1\n", [set("magnify", "zoom", 1.1500000000000001, { type: "float", step: 0.05 })])
  assert.equal(b.text, "[magnify]\nzoom = 1.15\n")
  const c = E.apply("[dock]\nicon_size = 48\n", [set("dock", "icon_size", 56, { type: "float", step: 2 })])
  assert.equal(c.ok, true)
  assert.equal(c.text, "[dock]\nicon_size = 56.0\n")
  assert.equal(E.renderValue(1.1500000000000001, { type: "float", step: 0.05 }), "1.15")
  assert.equal(E.renderValue(7.6, { type: "int" }), "8")
})

// Rust writes an f64 in its shortest form: 1.9, not 1.90 (seen live on a
// slider release at 1.90).
test("floats_drop_trailing_zeros_as_rust_writes_them", () => {
  assert.equal(E.renderValue(1.9, { type: "float", step: 0.05 }), "1.9")
  assert.equal(E.renderValue(2.0, { type: "float", step: 0.05 }), "2.0")
  assert.equal(E.renderValue(1.8999999999999999, { type: "float", step: 0.05 }), "1.9")
  assert.equal(E.renderValue(1.05, { type: "float", step: 0.05 }), "1.05")
  assert.equal(E.renderValue(52, { type: "float", step: 2 }), "52.0")
})

test("a_missing_key_is_added_to_its_table", () => {
  const r = E.apply("[dock]\nicon_size = 40.0\n\n[items]\nshow_trash = true\n", [set("dock", "position", "top")])
  assert.equal(r.text, "[dock]\nicon_size = 40.0\nposition = \"top\"\n\n[items]\nshow_trash = true\n")
})

test("a_setting_creates_its_table_when_missing", () => {
  const text = "[dock]\nicon_size = 40.0\n"
  const r = E.apply(text, [set("magnify", "enabled", true)])
  assert.equal(r.ok, true)
  assert.ok(r.text.startsWith(text))
  assert.equal(r.text, text + "\n[magnify]\nenabled = true\n")
  assert.equal(E.apply(null, [set("magnify", "enabled", true)]).text, "[magnify]\nenabled = true\n")
})

test("a_setting_in_the_last_table_without_a_newline", () => {
  const r = E.apply("[dock]\nicon_size = 40.0", [set("dock", "position", "top")])
  assert.equal(r.text, "[dock]\nicon_size = 40.0\nposition = \"top\"\n")
  const v = E.apply("[dock]\nposition = \"top\"", [set("dock", "position", "left")])
  assert.equal(v.text, "[dock]\nposition = \"left\"")
})

test("unset_of_a_missing_key_changes_nothing", () => {
  for (const text of ["[dock]\nicon_size = 40.0\n", "[tray]\nenabled = true\n", ""]) {
    const r = E.apply(text, [{ path: ["dock", "spacing"], unset: true }])
    assert.equal(r.ok, true)
    assert.equal(r.text, text)
  }
})

test("two_ops_in_one_apply", () => {
  const text = "[magnify]\nhover = \"fill\" # mode\nenabled = false\n"
  const r = E.apply(text, [set("magnify", "hover", "scale"), set("magnify", "enabled", true)])
  assert.equal(r.ok, true)
  assert.equal(r.text, "[magnify]\nhover = \"scale\" # mode\nenabled = true\n")
})

const FOLDERS = "[items]\npinned = []\n\n[[items.folders]]\n# downloads\npath = \"~/Downloads\"\nenabled = true # on\n\n[[items.folders]]\n# music\npath = \"~/Music\"\nenabled = true\n"

test("a_folder_switch_edits_only_that_folder", () => {
  const r = E.apply(FOLDERS, [{ path: ["items", "folders", 1, "enabled"], set: false }])
  assert.equal(r.ok, true)
  assert.equal(r.text, FOLDERS.replace("# music\npath = \"~/Music\"\nenabled = true", "# music\npath = \"~/Music\"\nenabled = false"))
  const first = E.apply(FOLDERS, [{ path: ["items", "folders", 0, "enabled"], set: false }])
  assert.ok(first.text.includes("enabled = false # on"))
  // a missing `enabled` is inserted after the table's last key
  const bare = "[[items.folders]]\npath = \"a\"\n\n[[items.folders]]\npath = \"b\"\n# tail\n"
  const ins = E.apply(bare, [{ path: ["items", "folders", 1, "enabled"], set: false }])
  assert.equal(ins.text, "[[items.folders]]\npath = \"a\"\n\n[[items.folders]]\npath = \"b\"\nenabled = false\n# tail\n")
})

test("a_missing_folder_is_refused", () => {
  const r = E.apply(FOLDERS, [{ path: ["items", "folders", 2, "enabled"], set: false }])
  assert.equal(r.ok, false)
  assert.match(r.reason, /folder/)
  assert.equal(E.apply("[dock]\n", [{ path: ["items", "folders", 0, "enabled"], set: false }]).ok, false)
})

test("an_inline_table_is_refused", () => {
  const r = E.apply("dock = { icon_size = 40 }\n", [set("dock", "icon_size", 52, { type: "float", step: 2 })])
  assert.equal(r.ok, false)
  assert.match(r.reason, /dock/)
  assert.match(r.reason, /inline/)
})

test("a_dotted_key_is_refused", () => {
  const r = E.apply("dock.icon_size = 40\n", [set("dock", "icon_size", 52, { type: "float", step: 2 })])
  assert.equal(r.ok, false)
  assert.match(r.reason, /dock/)
})

test("a_sub_table_where_a_value_belongs_is_refused", () => {
  const r = E.apply("[dock.position]\nx = 1\n", [set("dock", "position", "top")])
  assert.equal(r.ok, false)
  assert.match(r.reason, /dock/)
  assert.match(r.reason, /position/)
})

test("the_reparse_guard_catches_a_change_elsewhere", () => {
  const before = "[dock]\nicon_size = 40.0\n[magnify]\nenabled = false\n"
  const ops = [set("magnify", "enabled", true)]
  assert.equal(E.checkOps(before, "[dock]\nicon_size = 41.0\n[magnify]\nenabled = true\n", ops), false)
  assert.equal(E.checkOps(before, "[dock]\nicon_size = 40.0\n[magnify]\nenabled = true\n", ops), true)
  assert.equal(E.checkOps(null, "[magnify]\nenabled = true\n", ops), true)
  assert.equal(E.checkOps(before, before + "[x]\n", [{ path: ["dock", "spacing"], unset: true }]), false)
  assert.equal(E.checkOps(before, before, [{ path: ["dock", "spacing"], unset: true }]), true)
})

test("a_value_outside_its_range_is_refused", () => {
  const r = E.apply("[dock]\nicon_size = 40.0\n", [set("dock", "icon_size", 500, { type: "float", step: 2, min: 16, max: 128 })])
  assert.equal(r.ok, false)
  assert.match(r.reason, /icon_size/)
})
