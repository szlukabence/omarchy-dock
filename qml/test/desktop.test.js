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

// ── reading .desktop files the way the Rust dock does (desktop::scan/parse) ──
test("a_desktop_file_parses_like_the_rust_dock", () => {
  const e = D.parseDesktopFile("/usr/share/applications/imv.desktop", [
    "[Desktop Entry]", "Name=imv", "Name[de]=Bildbetrachter", "Icon=multimedia-photo-viewer",
    "Exec=imv %F", "StartupWMClass=imv", "NoDisplay=true", "Actions=new;",
    "[Desktop Action new]", "Name=New", "Exec=imv --new",
    "[Other Group]", "Name=ignored",
  ].join("\n"))
  assert.deepEqual(e, { id: "imv", name: "imv", icon: "multimedia-photo-viewer", exec: "imv %F", wm_class: "imv",
    no_display: true, terminal: false, actions: [{ id: "new", name: "New", exec: "imv --new" }],
    path: "/usr/share/applications/imv.desktop" })
})

test("hidden_counts_as_no_display_and_a_nameless_file_is_no_entry", () => {
  assert.equal(D.parseDesktopFile("/a/x.desktop", "[Desktop Entry]\nName=X\nHidden=true").no_display, true)
  assert.equal(D.parseDesktopFile("/a/y.desktop", "[Desktop Entry]\nExec=y"), null)
})

test("only_advertised_actions_are_kept_in_their_declared_order", () => {
  const e = D.parseDesktopFile("/a/z.desktop", "[Desktop Entry]\nName=Z\nActions=b;a;\n[Desktop Action a]\nName=A\nExec=a\n[Desktop Action b]\nName=B\nExec=b\n[Desktop Action c]\nName=C\nExec=c")
  assert.deepEqual(e.actions.map(a => a.id), ["b", "a"])
})

test("a_scan_keeps_the_first_directory_per_id_and_sorts", () => {
  const text = [
    "\u0001/home/u/.local/share/applications/b.desktop", "[Desktop Entry]", "Name=B user",
    "\u0001/usr/share/applications/b.desktop", "[Desktop Entry]", "Name=B system",
    "\u0001/usr/share/applications/a.desktop", "[Desktop Entry]", "Name=A", "NoDisplay=true",
  ].join("\n")
  const list = D.entriesFromScan(text)
  assert.deepEqual(list.map(e => [e.id, e.name, e.no_display]), [["a", "A", true], ["b", "B user", false]])
})
