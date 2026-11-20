const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const T = loadEngine("toml.js")

test("toml_reads_tables_arrays_of_tables_and_inline_tables", () => {
  const doc = T.parseToml([
    "# a comment",
    "[dock]",
    "position = \"left\" # trailing comment",
    "[a.b]",
    "\"quoted key\" = 1",
    "dotted.key = true",
    "[[items.folders]]",
    "path = \"~\"",
    "name = \"Home\"",
    "[[items.folders]]",
    "path = '/tmp'",
    "name = \"Tmp\"",
    "[x]",
    "inline = { a = 1, b.c = \"two\" }",
  ].join("\n"))
  assert.deepEqual(doc.dock, { position: "left" })
  assert.deepEqual(doc.a, { b: { "quoted key": 1, dotted: { key: true } } })
  assert.deepEqual(doc.items.folders, [{ path: "~", name: "Home" }, { path: "/tmp", name: "Tmp" }])
  assert.deepEqual(doc.x.inline, { a: 1, b: { c: "two" } })
})

test("toml_reads_strings_numbers_bools_and_multiline_arrays", () => {
  const doc = T.parseToml([
    "s = \"tab\\tquote\\\" back\\\\ uni\\u00e9\"",
    "lit = 'C:\\path'",
    "i = -1_000",
    "f = 1.45",
    "e = 2e3",
    "t = true",
    "n = false",
    "pinned = [",
    "    \"---\",",
    "    \"chromium\", # a comment inside",
    "    \"Telekom TV GO\",",
    "]",
    "nested = [[1, 2], []]",
  ].join("\n"))
  assert.equal(doc.s, "tab\tquote\" back\\ uni\u00e9")
  assert.equal(doc.lit, "C:\\path")
  assert.equal(doc.i, -1000)
  assert.equal(doc.f, 1.45)
  assert.equal(doc.e, 2000)
  assert.equal(doc.t, true)
  assert.equal(doc.n, false)
  assert.deepEqual(doc.pinned, ["---", "chromium", "Telekom TV GO"])
  assert.deepEqual(doc.nested, [[1, 2], []])
})

test("toml_rejects_unsupported_syntax_with_its_line", () => {
  assert.throws(() => T.parseToml('a = 1\nb = """x"""'), e => e.line === 2)
  assert.throws(() => T.parseToml("a = 1\n\nd = 1979-05-27"), e => e.line === 3)
})

test("toml_rejects_a_key_given_twice", () => {
  assert.throws(() => T.parseToml("a = 1\na = 2"), e => e.line === 2)
})
