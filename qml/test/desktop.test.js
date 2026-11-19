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
    path: "/usr/share/applications/imv.desktop",
    generic_name: "", comment: "", keywords: [], only_show_in: [], not_show_in: [] })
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

// ── file drops (src/desktop.rs open_command) ─────────────────────────────
const f = path => ({ path, uri: "file://" + path.replace(/ /g, "%20") })

test("list_codes_take_every_file_in_one_launch", () => {
  assert.deepEqual(D.openCommand("code %F", [f("/a.rs"), f("/b.rs")]), ["code '/a.rs' '/b.rs'"])
  assert.deepEqual(D.openCommand("firefox %U", [f("/x y.html")]), ["firefox 'file:///x%20y.html'"])
})

test("single_codes_launch_once_per_file", () => {
  assert.deepEqual(D.openCommand("imv %f", [f("/1.png"), f("/2.png")]), ["imv '/1.png'", "imv '/2.png'"])
})

test("spaces_inside_a_file_name_are_kept", () => {
  assert.deepEqual(D.openCommand("app  %f  --x", [f("/a  b\tc.txt")]), ["app '/a  b\tc.txt' --x"])
})

test("paths_are_quoted_against_the_shell", () => {
  assert.deepEqual(D.openCommand("app %f", [f("/it's $(rm -rf ~).txt")]), ["app '/it'\\''s $(rm -rf ~).txt'"])
})

test("other_codes_are_dropped_and_percent_percent_survives", () => {
  assert.deepEqual(D.openCommand("app --name %c %i --pct=100%% %F %k", [f("/a")]), ["app --name --pct=100% '/a'"])
})

test("an_app_that_takes_no_files_refuses_the_drop", () => {
  assert.ok(!D.acceptsFiles("omarchy-launch-webapp \"https://x.com\""))
  assert.ok(!D.acceptsFiles("app --literal=%%F"))
  assert.deepEqual(D.openCommand("spotify", [f("/a")]), [])
  assert.ok(D.acceptsFiles("nautilus --new-window %U"))
  assert.deepEqual(D.openCommand("code %F", []), [])
})

test("a_replacement_dollar_in_a_name_is_not_a_pattern", () => {
  assert.deepEqual(D.openCommand("app %f", [f("/$&$1.txt")]), ["app '/$&$1.txt'"])
})

test("file_urls_become_paths_and_others_are_skipped", () => {
  assert.deepEqual(D.fileFromUrl("file:///tmp/a%20b.txt"), { path: "/tmp/a b.txt", uri: "file:///tmp/a%20b.txt" })
  assert.deepEqual(D.fileFromUrl("file://localhost/tmp/x"), { path: "/tmp/x", uri: "file:///tmp/x" })
  assert.equal(D.fileFromUrl("sftp://h/x"), null)
  assert.equal(D.fileFromUrl("https://example.com/x"), null)
  assert.equal(D.fileFromUrl("file://otherhost/x"), null)
  assert.equal(D.fileFromUrl("file:///bad%zz"), null)
  assert.equal(D.fileFromUrl("file:///a%00b"), null)
  assert.equal(D.fileFromUrl(""), null)
})

test("a_dropped_url_gives_an_escaped_uri", () => {
  // the decoded form QML's String(url) gives
  assert.deepEqual(D.fileFromUrl("file:///tmp/a b#c?.txt"), { path: "/tmp/a b#c?.txt", uri: "file:///tmp/a%20b%23c%3F.txt" })
  // the encoded form gives the same path and the same URI
  assert.deepEqual(D.fileFromUrl("file:///tmp/a%20b.txt"), { path: "/tmp/a b.txt", uri: "file:///tmp/a%20b.txt" })
  assert.deepEqual(D.fileFromUrl("file:///tmp/Café.txt"), { path: "/tmp/Café.txt", uri: "file:///tmp/Caf%C3%A9.txt" })
})
