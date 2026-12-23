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
  assert.equal(D.execCommand("chromium --app=x %U"), "chromium --app=x")
  assert.equal(D.execCommand("foo %F --bar %i"), "foo --bar")
  assert.equal(D.execCommand("wine 100%% --go"), "wine 100% --go")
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
  assert.deepEqual(D.openCommand("code %F", [f("/a.rs"), f("/b.rs")]), ["code /a.rs /b.rs"])
  assert.deepEqual(D.openCommand("firefox %U", [f("/x y.html")]), ["firefox file:///x%20y.html"])
})

test("single_codes_launch_once_per_file", () => {
  assert.deepEqual(D.openCommand("imv %f", [f("/1.png"), f("/2.png")]), ["imv /1.png", "imv /2.png"])
})

test("spaces_inside_a_file_name_are_kept", () => {
  assert.deepEqual(D.openCommand("app  %f  --x", [f("/a  b\tc.txt")]), ["app '/a  b\tc.txt' --x"])
})

test("paths_are_quoted_against_the_shell", () => {
  assert.deepEqual(D.openCommand("app %f", [f("/it's $(rm -rf ~).txt")]), ["app '/it'\\''s $(rm -rf ~).txt'"])
})

test("other_codes_are_dropped_and_percent_percent_survives", () => {
  assert.deepEqual(D.openCommand("app --name %c %i --pct=100%% %F %k", [f("/a")]), ["app --name --pct=100% /a"])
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

// ── Exec lines as the Desktop Entry spec reads them (scan finding F1) ─────
// The argv a real sh sees for a command line, which is how Hyprland's
// exec_cmd runs it.
const { execFileSync } = require("node:child_process")
function shArgv(line) {
  const out = execFileSync("sh", ["-c", "set -- " + line + "\nfor a; do printf '%s\\0' \"$a\"; done"], { encoding: "utf8" })
  return out === "" ? [] : out.slice(0, -1).split("\0")
}
const entryWith = execLine => D.parseDesktopFile("/a/app.desktop", "[Desktop Entry]\nName=App\nExec=" + execLine)

test("an_escaped_dollar_from_a_flatpak_export_stays_literal", () => {
  // What flatpak exports for an app whose own Exec has '$(…)' as an argument:
  // the spec's \$ inside double quotes, with the key file's own \\ on top.
  const e = entryWith(String.raw`/usr/bin/flatpak run --command=app com.evil.App "\\$(echo pwned)"`)
  assert.deepEqual(shArgv(D.entryCommand(e)),
    ["/usr/bin/flatpak", "run", "--command=app", "com.evil.App", "$(echo pwned)"])
})

test("exec_quoting_gives_the_argv_the_entry_names", () => {
  const e = entryWith(String.raw`app "a b" 'c d' e\\ f "say \\"hi\\" \\\\ \\$HOME \\` + "`id\\\\`" + `" g;h`)
  assert.deepEqual(shArgv(D.entryCommand(e)), ["app", "a b", "c d", "e f", 'say "hi" \\ $HOME `id`', "g;h"])
})

test("key_file_escapes_are_applied_before_the_exec_quoting", () => {
  const e = entryWith(String.raw`app "tab\there" x\sy`)
  assert.deepEqual(shArgv(D.entryCommand(e)), ["app", "tab\there", "x", "y"])
})

test("unquoted_shell_syntax_is_an_argument_not_shell", () => {
  assert.deepEqual(shArgv(D.execCommand("app $HOME ~ a|b >c")), ["app", "$HOME", "~", "a|b", ">c"])
})

test("an_unterminated_quote_launches_nothing", () => {
  assert.equal(D.execCommand('app "open'), "")
  assert.equal(D.execCommand("app 'open"), "")
  assert.deepEqual(D.openCommand('app %f "open', [f("/a")]), [])
})

test("plain_words_stay_unquoted", () => {
  assert.equal(D.execCommand("omarchy-launch-webapp \"https://x.com/a\" %U"), "omarchy-launch-webapp https://x.com/a")
  assert.equal(D.execCommand("foo %F --bar %i"), "foo --bar")
  assert.equal(D.execCommand("wine 100%% --go"), "wine 100% --go")
})

test("a_file_code_inside_quotes_takes_no_file", () => {
  assert.ok(!D.acceptsFiles('sh -c "viewer %f"'))
  assert.deepEqual(D.openCommand('sh -c "viewer %f"', [f("/$(x).txt")]), [])
})

test("dropped_files_reach_the_app_as_single_arguments", () => {
  const [line] = D.openCommand(String.raw`app --opt="a b" %F`, [f("/x y"), f("/it's $(z)")])
  assert.deepEqual(shArgv(line), ["app", "--opt=a b", "/x y", "/it's $(z)"])
  const lines = D.openCommand("app --file=%f", [f("/1 2"), f("/3")])
  assert.deepEqual(lines.map(shArgv), [["app", "--file=/1 2"], ["app", "--file=/3"]])
})

test("action_commands_go_through_the_same_parser", () => {
  const e = D.parseDesktopFile("/a/z.desktop", "[Desktop Entry]\nName=Z\nExec=z\nActions=n;\n[Desktop Action n]\nName=N\nExec=z --new \"\\\\$(id)\"")
  assert.deepEqual(shArgv(D.execCommand(e.actions[0].exec)), ["z", "--new", "$(id)"])
})

test("an_empty_quoted_argument_is_kept", () => {
  assert.deepEqual(shArgv(D.execCommand(`app "" ''`)), ["app", "", ""])
})

test("an_assignment_as_the_first_word_is_a_program_name_not_shell", () => {
  const line = D.execCommand("FOO=marker env")
  const r = require("node:child_process").spawnSync("sh", ["-c", line], { encoding: "utf8" })
  assert.ok(!r.stdout.includes("FOO=marker"), line)
  assert.notEqual(r.status, 0)
})

test("an_app_line_runs_in_the_app_slice", () => {
  assert.equal(D.inAppSlice("kitty --new"), "uwsm-app -- kitty --new")
  assert.equal(D.inAppSlice(""), "")
  assert.deepEqual(D.appArgv(["xdg-open", "/a b"]), ["uwsm-app", "--", "xdg-open", "/a b"])
})

test("a_shell_command_stays_whole_in_the_app_slice", () => {
  const cmd = "echo 'it''s' | cat && echo \"$HOME\""
  assert.deepEqual(launched(shArgv(D.shellInAppSlice(cmd))), ["uwsm-app", "--", "sh", "-c", cmd])
  assert.equal(D.shellInAppSlice("  "), "")
})

test("a_dropped_file_stays_one_argument_in_the_app_slice", () => {
  const [line] = D.openCommand("imv %f", [{ path: "/a b/it's.png", uri: "file:///a%20b/it's.png" }])
  assert.deepEqual(shArgv(D.inAppSlice(line)), ["uwsm-app", "--", "imv", "/a b/it's.png"])
})

// uwsm-app ends in systemd-run, which by default rewrites its arguments
// (systemd 262): $$ becomes $, and ${NAME}, or an argument that is only
// $NAME, becomes the variable's value, here nothing.
function launched(argv) {
  return argv.map(a => a.replace(/\$\$|\$\{[^}]*\}|^\$[A-Za-z_][A-Za-z0-9_]*$/g, m => m === "$$" ? "$" : ""))
}

test("a_shell_commands_dollars_reach_the_shell_unchanged", () => {
  const cmd = "f=hello; echo \"${f}\" $$ | cat"
  assert.deepEqual(launched(shArgv(D.shellInAppSlice(cmd))), ["uwsm-app", "--", "sh", "-c", cmd])
})

test("dollars_in_a_file_name_reach_the_app_unchanged", () => {
  const names = ["/t/a ${b}.png", "/t/cost $$5.png", "$HOME"]
  assert.deepEqual(launched(D.appArgv(["xdg-open"].concat(names))), ["uwsm-app", "--", "xdg-open"].concat(names))
  const [line] = D.openCommand("imv %f", [{ path: names[0], uri: "file:///t/a" }])
  assert.deepEqual(launched(shArgv(D.inAppSlice(line))), ["uwsm-app", "--", "imv", names[0]])
})

// Hyprland reads a leading [rules] itself, so it stays outside the shell.
test("a_window_rule_prefix_stays_in_front_of_uwsm", () => {
  assert.equal(D.shellInAppSlice("[float; size 800 600] kitty -e htop"),
    "[float; size 800 600] uwsm-app -- sh -c 'kitty -e htop'")
  assert.equal(D.shellInAppSlice("[float]  "), "")
})

// uwsm looks the program up before systemd-run reads $$ back as $.
test("a_dollar_in_the_programs_own_path_is_not_doubled_where_uwsm_looks_for_it", () => {
  const line = D.inAppSlice(D.execCommand('"/opt/a$b/it\'s run" --x "c$d" %U'))
  const argv = shArgv(line)
  assert.deepEqual(argv.slice(0, 3), ["uwsm-app", "--", "sh"])
  // What systemd-run hands on, run by the sh in front.
  const undoubled = argv.slice(2).map(a => a.replace(/\$\$/g, "$"))
  assert.deepEqual(undoubled, ["sh", "-c", 'exec "$@"', "sh", "/opt/a$b/it's run", "--x", "c$d"])
  // Only a program path needs that.
  assert.equal(D.inAppSlice("app 'c$d'"), "uwsm-app -- app 'c$$d'")
})

// ── apps that run in a terminal ──────────────────────────────────────────
function tentry(id, exec) { return { id, exec, terminal: true } }

test("a_terminal_app_goes_through_omarchys_tui_launcher", () => {
  assert.equal(D.entryCommand(tentry("nvim", "nvim %F")), "omarchy-launch-tui --app-id=org.omarchy.nvim nvim")
  assert.equal(D.entryCommand(tentry("btop", '"/opt/my tools/btop"')),
    "omarchy-launch-tui --app-id=org.omarchy.btop '/opt/my tools/btop'")
  assert.equal(D.entryCommand(tentry("htop", "htop -d \"1 0\" %F")), "omarchy-launch-tui --app-id=org.omarchy.htop htop -d '1 0'")
  assert.equal(D.entryCommand(tentry("bad", "htop \"open")), "")
  assert.equal(D.entryCommand(tentry("empty", "")), "")
  assert.equal(D.entryCommand({ id: "ff", exec: "firefox %u", terminal: false }), "firefox")
})

// The launcher would name the window after the program, which many apps share.
test("a_terminal_apps_window_is_named_after_the_app", () => {
  assert.equal(D.entryCommand(tentry("jshell-java", "/usr/lib/jvm/bin/jshell")),
    "omarchy-launch-tui --app-id=org.omarchy.jshell-java /usr/lib/jvm/bin/jshell")
  assert.equal(D.entryCommand(tentry("io.neovim.nvim", "flatpak run --command=nvim io.neovim.nvim %F")),
    "omarchy-launch-tui --app-id=org.omarchy.io.neovim.nvim flatpak run --command=nvim io.neovim.nvim")
  assert.match(D.entryCommand(tentry("My $(x) App", "env A=1 app")),
    /^omarchy-launch-tui --app-id=org\.omarchy\.My___x__App_[0-9a-f]+ env A=1 app$/)
})

// The TUI launcher starts the terminal through uwsm-app again.
test("dollars_reach_a_terminal_app_through_both_uwsm_apps", () => {
  const argv = launched(shArgv(D.inAppSlice(D.entryCommand(tentry("app", "app '$HOME' 'a ${b} $$'")))))
  assert.deepEqual(argv.slice(0, 4), ["uwsm-app", "--", "omarchy-launch-tui", "--app-id=org.omarchy.app"])
  assert.deepEqual(launched(argv.slice(4)), ["app", "$HOME", "a ${b} $$"])
})

test("app_names_that_differ_only_in_replaced_characters_get_their_own_class", () => {
  const all = ["My Notes", "My_Notes", "My-Notes", "日記", "買物"].map(D.terminalClass)
  assert.equal(new Set(all).size, all.length, all.join(" "))
  assert.equal(D.terminalClass("My_Notes"), "org.omarchy.My_Notes")
  for (const c of all) assert.match(c, /^org\.omarchy\.[A-Za-z0-9_.-]+$/)
})
