const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const D = loadEngine("desktop.js")

test("rejects_unsubstituted_startupwmclass_templates", () => {
  // Real value from Arch's chromium.desktop.
  assert.equal(D.saneWmClass("@@startup_wm_class"), null)
  assert.equal(D.saneWmClass("${WMCLASS}"), null)
  assert.equal(D.saneWmClass(""), null)
  assert.equal(D.saneWmClass("Code"), "Code")
})

test("strips_field_codes_but_keeps_literal_percent", () => {
  assert.equal(D.stripFieldCodes("chromium --app=x %U"), "chromium --app=x")
  assert.equal(D.stripFieldCodes("foo %F --bar %i"), "foo  --bar")
  assert.equal(D.stripFieldCodes("wine 100%% --go"), "wine 100% --go")
})

test("an_entry_takes_quickshells_fields", () => {
  const e = D.entryFromQuickshell({
    id: "chromium", name: "Chromium", icon: "chromium", execString: "/usr/bin/chromium %U",
    startupClass: "@@u %u @@", noDisplay: false, runInTerminal: false,
    actions: [{ id: "new-window", name: "New Window", execString: "/usr/bin/chromium --new-window" }],
  })
  assert.deepEqual(e, {
    id: "chromium", name: "Chromium", icon: "chromium", exec: "/usr/bin/chromium %U",
    wm_class: null, no_display: false, terminal: false,
    actions: [{ id: "new-window", name: "New Window", exec: "/usr/bin/chromium --new-window" }],
    path: "",
  })
  assert.equal(D.entryCommand(e), "/usr/bin/chromium")
  // Missing fields read as empty, as an unset key does in a .desktop file.
  assert.deepEqual(D.entryFromQuickshell({ id: "x", name: "X" }).actions, [])
  assert.equal(D.entryFromQuickshell({ id: "x", name: "X" }).exec, "")
})

test("entries_are_sorted_by_id_like_the_scan", () => {
  const list = D.entriesFromQuickshell([{ id: "b", name: "B" }, { id: "B", name: "B2" }, { id: "a", name: "A" }])
  assert.deepEqual(list.map(e => e.id), ["B", "a", "b"])
})

test("an_entry_without_a_name_is_dropped_like_the_scan", () => {
  assert.deepEqual(D.entriesFromQuickshell([{ id: "x", name: "" }, { id: "y", name: "Y" }]).map(e => e.id), ["y"])
})

test("a_literal_percent_before_f_is_not_a_file_code", () => {
  assert.equal(D.acceptsFiles("app %%f"), false)
  assert.equal(D.acceptsFiles("app %U"), true)
  assert.equal(D.acceptsFiles("app --x"), false)
})
