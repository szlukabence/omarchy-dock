const { test } = require("node:test")
const assert = require("node:assert/strict")
const crypto = require("crypto")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")
const { loadEngine } = require("./harness")
const I = loadEngine("integration.js")
const MenuExt = loadEngine("menuext.js")
const H = loadEngine("hotkeys.js")

const FIX = n => fs.readFileSync(path.join(__dirname, "fixtures", n), "utf8").replace(/\n$/, "")
const RUST_MENU = FIX("rust-menu-block.txt")
const RUST_KEYS = FIX("rust-keys-block.txt")
const BIN = "/bin-dir"
const MENU = "/cfg/omarchy/extensions/omarchy-menu.jsonc"
const BIND = "/cfg/hypr/bindings.lua"
const ctx = { binDir: BIN, paths: { menu: MENU, bindings: BIND } }
const sha = t => crypto.createHash("sha256").update(t).digest("hex")
const CLEANUP = []
test.after(() => { for (const d of CLEANUP) fs.rmSync(d, { recursive: true, force: true }) })

// An io over an in-memory file map answering bin/replace read|write|remove
// with the real helper's protocol, a scripted hyprctl and a luascan answer.
// `hooks.afterWrite(path)` may change files behind the dock's back.
function fake(files, opts = {}) {
  const f = {
    files: { ...files },
    calls: [],
    errors: opts.errors || [],          // configerrors outputs, one per call (last repeats)
    luascan: opts.luascan || [],
    writeCodes: opts.writeCodes || [],  // forced exit codes for successive writes
    hyprctl: opts.hyprctl,              // forced code for every hyprctl call
    onReload: opts.onReload,
    run(argv, input, done) {
      const name = argv[0].split("/").pop()
      const sub = argv[1]
      f.calls.push(name === "replace" ? `replace ${sub} ${argv[2]}` : name === "hyprctl" ? `hyprctl ${sub}` : name)
      if (name === "hyprctl") {
        if (f.hyprctl !== undefined) return done(f.hyprctl, "", "")
        if (sub === "reload") { if (f.onReload) f.onReload(f); return done(0, "", "") }
        const out = f.errors.length > 1 ? f.errors.shift() : (f.errors[0] || "no errors")
        return done(0, out, "")
      }
      if (name === "luascan") return done(0, JSON.stringify(f.luascan), "")
      const p = argv[2]
      if (sub === "read") {
        if (!(p in f.files)) return done(0, "none\n", "")
        return done(0, sha(f.files[p]) + "\n" + f.files[p], "")
      }
      if (sub === "write") {
        const forced = f.writeCodes.shift()
        if (forced !== undefined && forced !== 0) return done(forced, "", "forced")
        const have = p in f.files ? sha(f.files[p]) : "none"
        if (have !== argv[3]) return done(4, "", "changed")
        assert.equal(Buffer.byteLength(input), Number(argv[4]))
        f.files[p] = input
        return done(0, "", "")
      }
      if (sub === "remove") {
        if (!(p in f.files) || sha(f.files[p]) !== argv[3]) return done(4, "", "changed")
        delete f.files[p]
        return done(0, "", "")
      }
      done(1, "", "unknown")
    },
  }
  return f
}
const edit = (kind, f, ...args) => {
  let result
  const fn = kind === "menu" ? I.runMenuEdit : I.runKeysEdit
  if (kind === "keys" && args.length < 2) args = [args[0], null]
  fn(f, ctx, ...args, r => { result = r })
  assert.ok(result, "the protocol did not finish")
  return result
}
const status = f => { let r; I.readStatus(f, ctx, x => { r = x }); return r }

test("paths_ignore_relative_and_missing_homes", () => {
  assert.deepEqual(I.paths({ HOME: "/h", XDG_CONFIG_HOME: "rel" }),
    { menu: "/h/.config/omarchy/extensions/omarchy-menu.jsonc", bindings: "/h/.config/hypr/bindings.lua" })
  assert.deepEqual(I.paths({ HOME: "/h", XDG_CONFIG_HOME: "" }).bindings, "/h/.config/hypr/bindings.lua")
  assert.deepEqual(I.paths({ XDG_CONFIG_HOME: "/x" }), { menu: "/x/omarchy/extensions/omarchy-menu.jsonc", bindings: "/x/hypr/bindings.lua" })
  assert.deepEqual(I.paths({}), { menu: null, bindings: null })
  assert.deepEqual(I.paths({ HOME: "relative" }), { menu: null, bindings: null })
  const o = I.paths({ HOME: "/h", OMARCHY_DOCK_QML_MENU_FILE: "rel.lua", OMARCHY_DOCK_QML_BINDINGS_FILE: "/s/b.lua" })
  assert.equal(o.menu, null)
  assert.equal(o.bindings, "/s/b.lua")
  assert.deepEqual(I.scanDirs("/s/hypr/bindings.lua"), ["/usr/share/omarchy/default/hypr", "/s/hypr"])
  // no path: nothing is written
  const f = fake({})
  let r
  I.runMenuEdit(f, { binDir: BIN, paths: { menu: null, bindings: null } }, "add", x => { r = x })
  I.runKeysEdit(f, { binDir: BIN, paths: { menu: null, bindings: null } }, "add", "SUPER", x => { r = x })
  assert.equal(r.ok, false)
  assert.deepEqual(f.calls, [])
})

test("menu_add_creates_a_missing_file", () => {
  const f = fake({})
  assert.equal(edit("menu", f, "add").ok, true)
  assert.equal(f.files[MENU], MenuExt.spliceMenu(MenuExt.EMPTY_FILE, MenuExt.menuBlock()))
  assert.equal(MenuExt.menuState(f.files[MENU]), "ours")
})

test("menu_add_replaces_the_rust_block_in_place", () => {
  const head = "{\n  // mine\n  \"a\": {\"label\":\"A\"},\n"
  const tail = "\n  \"z\": {\"label\":\"Z\"}\n}\n"
  const f = fake({ [MENU]: head + RUST_MENU + tail })
  assert.equal(status(f).menu.state, "rust")
  assert.equal(edit("menu", f, "add").ok, true)
  assert.equal(f.files[MENU], head + MenuExt.menuBlock() + tail)
  assert.equal(status(f).menu.state, "ours")
})

test("menu_remove_restores_what_the_user_had", () => {
  const original = "{\n  \"a\": {\"label\":\"A\"}\n}\n"
  const f = fake({ [MENU]: original })
  edit("menu", f, "add")
  assert.notEqual(f.files[MENU], original)
  assert.equal(edit("menu", f, "remove").ok, true)
  assert.equal(f.files[MENU], original)
  const writes = f.calls.length
  assert.equal(edit("menu", f, "remove").ok, true)
  assert.equal(f.calls.slice(writes).join(","), "replace read " + MENU)
})

test("menu_add_refuses_an_unterminated_block", () => {
  const text = "{\n" + MenuExt.MENU_BEGIN + "\n  \"mine\": 1,\n}\n"
  const f = fake({ [MENU]: text })
  const r = edit("menu", f, "add")
  assert.equal(r.ok, false)
  assert.match(r.message, /omarchy-menu\.jsonc/)
  assert.equal(f.files[MENU], text)
  assert.ok(!f.calls.some(c => c.startsWith("replace write")))
  assert.equal(edit("menu", f, "remove").ok, false)
  assert.equal(status(f).menu.state, "unterminated")
})

test("menu_write_retries_once_when_the_file_changed", () => {
  let f = fake({ [MENU]: "{\n}\n" }, { writeCodes: [4] })
  assert.equal(edit("menu", f, "add").ok, true)
  assert.equal(f.calls.filter(c => c.startsWith("replace read")).length, 2)
  assert.equal(MenuExt.menuState(f.files[MENU]), "ours")
  f = fake({ [MENU]: "{\n}\n" }, { writeCodes: [4, 4] })
  const r = edit("menu", f, "add")
  assert.equal(r.ok, false)
  assert.equal(r.message, MENU + " kept changing; left alone")
  assert.equal(f.files[MENU], "{\n}\n")
})

// Code 5: another version is kept at a hidden path, and the file may or may
// not hold the new block; the dock does not say it was left unchanged.
test("a_write_that_ends_with_another_version_kept_is_reported_as_unfinished", () => {
  for (const kind of ["menu", "keys"]) {
    const file = kind === "menu" ? MENU : BIND
    const f = fake({ [file]: kind === "menu" ? "{\n}\n" : "-- mine\n" }, { writeCodes: [5] })
    const r = kind === "menu" ? edit(kind, f, "add") : edit(kind, f, "add", "SUPER + CTRL + ALT")
    assert.equal(r.ok, false, kind)
    assert.equal(r.unfinished, true, kind)
    assert.equal(r.message, "forced", kind)
  }
})

test("keys_add_with_no_new_errors_keeps_the_write", () => {
  const f = fake({ [BIND]: "-- mine\n" })
  const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
  assert.deepEqual(r, { ok: true, message: "SUPER + CTRL + ALT + 1…9 now open dock apps 1–9" })
  assert.deepEqual(f.calls.filter(c => !c.startsWith("luascan")),
    ["hyprctl configerrors", "replace read " + BIND, "replace write " + BIND, "hyprctl reload", "hyprctl configerrors"])
  assert.equal(H.keysState(f.files[BIND]).state, "ours")
  assert.ok(f.files[BIND].startsWith("-- mine\n"))
})

test("keys_add_with_new_errors_puts_the_file_back", () => {
  const f = fake({ [BIND]: "-- mine\n" }, { errors: ["no errors", "bindings.lua:9: boom"] })
  const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
  assert.equal(r.ok, false)
  assert.match(r.message, /^Hyprland rejected the bindings, so bindings\.lua was put back as it was: bindings\.lua:9: boom/)
  assert.equal(f.files[BIND], "-- mine\n")
  assert.equal(f.calls.filter(c => c === "hyprctl reload").length, 2)
})

test("keys_add_undo_removes_a_file_it_created", () => {
  const f = fake({}, { errors: ["no errors", "boom"] })
  const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
  assert.equal(r.ok, false)
  assert.ok(!(BIND in f.files))
  assert.ok(f.calls.includes("replace remove " + BIND))
})

test("keys_add_undo_leaves_a_file_changed_since", () => {
  const f = fake({ [BIND]: "-- mine\n" }, {
    errors: ["no errors", "boom"],
    onReload(self) { self.files[BIND] += "-- user edit\n" },
  })
  const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
  assert.equal(r.ok, false)
  assert.match(r.message, /has changed since, so it was not put back: boom/)
  assert.ok(f.files[BIND].endsWith("-- user edit\n"))
  assert.ok(f.files[BIND].includes(H.KEYS_BEGIN))
})

test("an_error_that_was_already_there_is_not_new", () => {
  const f = fake({ [BIND]: "-- mine\n" }, { errors: ["x"] })
  const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
  assert.equal(r.ok, true)
  assert.equal(H.keysState(f.files[BIND]).state, "ours")
  assert.equal(f.calls.filter(c => c === "hyprctl reload").length, 1)
})

test("hyprctl_missing_keeps_the_write", () => {
  for (const code of [-1, 1]) {
    const f = fake({ [BIND]: "-- mine\n" }, { hyprctl: code })
    const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
    assert.equal(r.ok, true)
    assert.equal(H.keysState(f.files[BIND]).state, "ours")
    assert.ok(!f.calls.includes("replace remove " + BIND))
    // Written, but nothing loaded or checked it: that is not "now open".
    assert.doesNotMatch(r.message, /now open/)
    assert.match(r.message, /Hyprland could not be asked/)
  }
})

test("a_reload_that_failed_does_not_hide_new_errors", () => {
  // hyprctl gives up waiting after a while, but Hyprland has reloaded.
  for (const [errors, ok] of [[["no errors", "bindings.lua:9: boom"], false], [["no errors"], true]]) {
    const f = fake({ [BIND]: "-- mine\n" }, { errors })
    const run = f.run
    f.run = (argv, input, done) => argv[1] === "reload" ? done(6, "", "") : run(argv, input, done)
    const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
    assert.equal(r.ok, ok, r.message)
    if (ok) {
      assert.match(r.message, /could not be asked to load/)
      assert.equal(H.keysState(f.files[BIND]).state, "ours")
    } else {
      assert.match(r.message, /boom/)
      assert.equal(f.files[BIND], "-- mine\n", "put back")
    }
  }
})

test("errors_that_cannot_be_compared_are_not_called_new", () => {
  // Only the look before the write fails.
  const f = fake({ [BIND]: "-- mine\n" }, { errors: ["old error"] })
  const run = f.run
  let first = true
  f.run = (argv, input, done) => {
    if (argv[1] === "configerrors" && first) { first = false; return done(-1, "", "") }
    run(argv, input, done)
  }
  const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
  assert.equal(r.ok, true)
  assert.equal(H.keysState(f.files[BIND]).state, "ours", "not rolled back for an error it may not have caused")
  assert.match(r.message, /old error/)
  assert.doesNotMatch(r.message, /now open/)
})

test("a_taken_chord_is_refused_before_anything_is_written", () => {
  const f = fake({ [BIND]: "-- mine\n" }, {
    luascan: [{ path: "/usr/share/omarchy/default/hypr/bindings/tiling.lua", text: "o.bind(\"ALT + SUPER + CTRL + code:\" .. tostring(i + 9), \"x\", \"y\")\n" }],
  })
  const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
  assert.equal(r.ok, false)
  assert.equal(r.message, "SUPER + CTRL + ALT + 1…9 is already bound in /usr/share/omarchy/default/hypr/bindings/tiling.lua. Pick another chord.")
  assert.deepEqual(f.calls, ["luascan"])
  const bad = edit("keys", fake({}), "add", "SUPER + FOO")
  assert.equal(bad.message, "`FOO` is not a modifier; use SUPER, SHIFT, CTRL and ALT")
})

test("an_unreadable_scan_is_a_refusal", () => {
  const f = fake({ [BIND]: "-- mine\n" })
  const run = f.run
  f.run = (argv, input, done) => argv[0].endsWith("luascan") ? done(1, "", "x") : run(argv, input, done)
  const r = edit("keys", f, "add", "SUPER + CTRL + ALT")
  assert.deepEqual(r, { ok: false, message: "the keybinding files could not be read" })
  assert.equal(f.files[BIND], "-- mine\n")
})

test("keys_remove_reloads_after_taking_the_block_out", () => {
  const f = fake({ [BIND]: "-- mine\n" })
  edit("keys", f, "add", "SUPER + CTRL + ALT")
  f.calls.length = 0
  const r = edit("keys", f, "remove")
  assert.equal(r.ok, true)
  assert.equal(f.files[BIND], "-- mine\n")
  assert.deepEqual(f.calls, ["replace read " + BIND, "replace write " + BIND, "hyprctl reload"])
})

test("keys_remove_refuses_an_unterminated_block", () => {
  const text = "-- mine\n" + H.KEYS_BEGIN + "\nstuff\n"
  const f = fake({ [BIND]: text })
  const r = edit("keys", f, "remove")
  assert.equal(r.ok, false)
  assert.match(r.message, /bindings\.lua/)
  assert.equal(f.files[BIND], text)
  assert.deepEqual(f.calls, ["replace read " + BIND])
  const none = fake({})
  assert.equal(edit("keys", none, "remove").ok, true)
  assert.deepEqual(none.calls, ["replace read " + BIND])
})

test("status_reports_each_state", () => {
  const cases = [
    [{}, "absent", "absent"],
    [{ [MENU]: "{\n" + MenuExt.menuBlock() + "\n}\n", [BIND]: H.keysBlock(H.DEFAULT_MODS) + "\n" }, "ours", "ours"],
    [{ [MENU]: "{\n" + RUST_MENU + "\n}\n", [BIND]: RUST_KEYS + "\n" }, "rust", "rust"],
    [{ [MENU]: "{\n" + RUST_MENU.replace("Reveal", "R") + "\n}\n", [BIND]: RUST_KEYS.replace("Nth", "N") }, "other", "other"],
    [{ [MENU]: MenuExt.MENU_BEGIN + "\n", [BIND]: H.KEYS_BEGIN + "\n" }, "unterminated", "unterminated"],
  ]
  for (const [files, menu, keys] of cases) {
    const s = status(fake(files))
    assert.equal(s.menu.state, menu)
    assert.equal(s.keys.state, keys)
  }
  assert.equal(status(fake({ [BIND]: RUST_KEYS })).keys.chord, "SUPER + CTRL + ALT")
  const f = fake({})
  const run = f.run
  f.run = (argv, input, done) => argv[1] === "read" ? done(1, "", "replace: cannot read " + argv[2]) : run(argv, input, done)
  const u = status(f)
  assert.equal(u.menu.state, "unreadable")
  assert.match(u.menu.reason, /omarchy-menu\.jsonc/)
  assert.equal(u.keys.state, "unreadable")
  let n
  I.readStatus(fake({}), { binDir: BIN, paths: { menu: null, bindings: null } }, x => { n = x })
  assert.equal(n.menu.state, "unavailable")
  assert.equal(n.keys.state, "unavailable")
})

test("a_block_with_an_unlisted_chord_is_ours_after_update", () => {
  const f = fake({ [BIND]: "-- mine\n" })
  assert.equal(edit("keys", f, "add", "shift+alt").ok, true)
  assert.deepEqual(status(f).keys, { state: "ours", chord: "SHIFT + ALT" })
  // Update over a Rust block with another chord keeps the block ours
  const g = fake({ [BIND]: RUST_KEYS + "\n" })
  assert.equal(status(g).keys.state, "rust")
  edit("keys", g, "add", "SUPER + SHIFT + ALT")
  assert.deepEqual(status(g).keys, { state: "ours", chord: "SUPER + SHIFT + ALT" })
})

test("config_errors_are_the_non_empty_lines_that_are_not_no_errors", () => {
  assert.deepEqual(I.configErrors(0, "no errors\n"), [])
  assert.deepEqual(I.configErrors(0, " a \n\nb\n"), ["a", "b"])
  assert.deepEqual(I.configErrors(1, "a"), null)
  assert.deepEqual(I.configErrors(-1, ""), null)
  assert.deepEqual(I.newErrors(["a"], ["a", "b"]), ["b"])
})

test("a_second_edit_while_one_runs_is_refused", () => {
  const g = I.newGate()
  assert.equal(I.begin(g), true)
  assert.equal(I.begin(g), false)
  I.end(g)
  assert.equal(I.begin(g), true)
})

// The real helper, a temp tree and a stub hyprctl on PATH.
test("a_rollback_only_undoes_what_is_still_ours", () => {
  const helper = path.join(__dirname, "..", "bin")
  for (const changedInReload of [false, true]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-integration-"))
    CLEANUP.push(dir)
    const stub = path.join(dir, "stub")
    fs.mkdirSync(stub)
    const file = path.join(dir, "hypr", "bindings.lua")
    fs.mkdirSync(path.dirname(file))
    fs.writeFileSync(file, "-- mine\n")
    const counter = path.join(dir, "count")
    fs.writeFileSync(path.join(stub, "hyprctl"), `#!/bin/bash
if [ "$1" = reload ]; then
  ${changedInReload ? `echo '-- user edit' >> '${file}'` : ":"}
  exit 0
fi
echo x >> '${counter}'
if [ "$(wc -l < '${counter}')" -ge 2 ]; then echo 'bad line'; else echo 'no errors'; fi
`, { mode: 0o755 })
    const io = {
      run(argv, input, done) {
        if (argv[0].endsWith("luascan")) return done(0, "[]", "")
        const r = spawnSync(argv[0], argv.slice(1), { input: input || "", env: { PATH: stub + ":" + process.env.PATH, HOME: dir } })
        done(r.status === null ? -1 : r.status, r.stdout.toString(), r.stderr.toString())
      },
    }
    let result
    I.runKeysEdit(io, { binDir: helper, paths: { menu: null, bindings: file } }, "add", "SUPER + CTRL + ALT", r => { result = r })
    assert.equal(result.ok, false)
    if (changedInReload) {
      assert.match(result.message, /has changed since/)
      assert.ok(fs.readFileSync(file, "utf8").endsWith("-- user edit\n"))
      assert.ok(fs.readFileSync(file, "utf8").includes(H.KEYS_BEGIN))
    } else {
      assert.match(result.message, /put back as it was: bad line/)
      assert.equal(fs.readFileSync(file, "utf8"), "-- mine\n")
    }
  }
})

test("button_rules_follow_the_state", () => {
  const b = (state, chosen, block, busy) => I.buttons(state, chosen, block, busy)
  assert.deepEqual(b("absent", null, null, false), { primary: "Add", primaryEnabled: true, removeEnabled: false })
  for (const s of ["rust", "other"])
    assert.deepEqual(b(s, null, null, false), { primary: "Update", primaryEnabled: true, removeEnabled: true })
  assert.deepEqual(b("ours", null, null, false), { primary: "Update", primaryEnabled: false, removeEnabled: true })
  // keys: the chord was changed in the dropdown
  assert.deepEqual(b("ours", "SUPER", "SUPER + CTRL + ALT", false), { primary: "Update", primaryEnabled: true, removeEnabled: true })
  assert.equal(b("ours", "SUPER + CTRL + ALT", "SUPER + CTRL + ALT", false).primaryEnabled, false)
  for (const s of ["unreadable", "unterminated", "unavailable", undefined])
    assert.deepEqual(b(s, null, null, false), { primary: "Update", primaryEnabled: false, removeEnabled: false })
  // nothing while an action runs
  for (const s of ["absent", "rust", "other", "ours"])
    assert.deepEqual(b(s, "SUPER", "SUPER + ALT", true), { primary: s === "absent" ? "Add" : "Update", primaryEnabled: false, removeEnabled: false })
})

test("an_undo_that_declined_says_the_file_changed", () => {
  // the file changed behind the dock's back
  const a = fake({ [BIND]: "-- mine\n" }, { errors: ["no errors", "boom"], onReload(self) { self.files[BIND] += "-- user edit\n" } })
  assert.equal(edit("keys", a, "add", "SUPER + CTRL + ALT").changed, true)
  // the undo write itself failed
  const b = fake({ [BIND]: "-- mine\n" }, { errors: ["no errors", "boom"], writeCodes: [0, 1] })
  const rb = edit("keys", b, "add", "SUPER + CTRL + ALT")
  assert.match(rb.message, /could not be put back/)
  assert.equal(rb.changed, true)
  // the undo write did not finish (code 5): the helper's reason is passed on,
  // since it says whether the dock finishes it or the user has to
  const s = fake({ [BIND]: "-- mine\n" }, { errors: ["no errors", "boom"], writeCodes: [0, 5] })
  const rs = edit("keys", s, "add", "SUPER + CTRL + ALT")
  assert.match(rs.message, /putting bindings\.lua back did not finish \(forced\): boom/)
  assert.equal(rs.changed, true)
  // the undo worked: the file is as it was, nothing "changed"
  const c = fake({ [BIND]: "-- mine\n" }, { errors: ["no errors", "boom"] })
  assert.equal(edit("keys", c, "add", "SUPER + CTRL + ALT").changed, undefined)
  // other failures
  assert.equal(edit("keys", fake({}), "add", "SUPER + FOO").changed, undefined)
  assert.equal(edit("menu", fake({ [MENU]: MenuExt.MENU_BEGIN + "\n" }), "add").changed, undefined)
})

test("a_file_that_cannot_be_read_is_never_replaced_by_an_edit", () => {
  const cases = [["menu", MENU, ["add"]], ["menu", MENU, ["remove"]], ["keys", BIND, ["add", "SUPER + CTRL + ALT"]], ["keys", BIND, ["remove"]]]
  for (const [kind, file, args] of cases) {
    const f = fake({ [file]: "x\n" })
    const run = f.run
    f.run = (argv, input, done) => argv[1] === "read" ? (f.calls.push("replace read " + argv[2]), done(1, "", "replace: cannot read " + argv[2])) : run(argv, input, done)
    const r = edit(kind, f, ...args)
    assert.equal(r.ok, false)
    assert.ok(r.message.includes(file), r.message)
    assert.ok(!f.calls.some(c => /^replace (write|remove)|^hyprctl reload/.test(c)), f.calls.join(","))
    assert.equal(f.files[file], "x\n")
  }
})

test("an_internal_error_ends_the_edit_with_one_message_and_no_file_text", () => {
  const Menu = loadEngine("menuext.js")
  const Keys = loadEngine("hotkeys.js")
  const withBroken = (mod, name, fn) => {
    const real = mod[name]
    mod[name] = () => { throw new TypeError("SECRET-FILE-TEXT") }
    try { fn() } finally { mod[name] = real }
  }
  const check = (kind, file, f, args) => {
    const results = []
    const run = kind === "menu" ? I.runMenuEdit : I.runKeysEdit
    run(f, ctx, ...args, r => results.push(r))
    assert.equal(results.length, 1, "done called once")
    assert.equal(results[0].ok, false)
    assert.match(results[0].message, /TypeError/)
    assert.ok(results[0].message.includes(file), results[0].message)
    assert.ok(!results[0].message.includes("SECRET"), results[0].message)
  }
  withBroken(Menu, "removeMenu", () => {
    check("menu", MENU, fake({ [MENU]: "{\n  \"a\": 1\n" + MenuExt.menuBlock() + "\n}\n" }), ["remove"])
  })
  withBroken(Keys, "removeKeys", () => {
    check("keys", BIND, fake({ [BIND]: "-- mine\n" + H.keysBlock(H.DEFAULT_MODS) + "\n" }), ["remove", null])
  })
  // readStatus: the affected row reads as unreadable, without the message
  withBroken(Menu, "menuState", () => {
    const s = status(fake({ [MENU]: "{\n}\n" }))
    assert.equal(s.menu.state, "unreadable")
    assert.ok(!JSON.stringify(s).includes("SECRET"))
    assert.match(s.menu.reason, /TypeError/)
    assert.equal(s.keys.state, "absent")
  })
})

test("an_older_rust_block_still_asks_for_the_update", () => {
  // 1.4.4's menu block: another Restart row and no Apps row; its keys block
  // has no Super+Alt+Space line. Neither is byte for byte 1.4.6's.
  const oldMenu = MenuExt.MENU_BEGIN + '\n  "dock.reveal": {"icon":"\\uf06e","label":"Reveal","action":"omarchy-dockctl reveal"},\n' + MenuExt.MENU_END
  const oldKeys = H.KEYS_BEGIN + "\nfor i = 1, 9 do\n  o.bind(\"SUPER + CTRL + ALT + code:\" .. tostring(i + 9), \"Dock app \" .. i, \"omarchy-dockctl activate \" .. i)\nend\n" + H.KEYS_END
  assert.equal(I.oldDockBlock("{\n" + oldMenu + "\n}\n", MenuExt.MENU_BEGIN, MenuExt.MENU_END), true)
  assert.equal(I.oldDockBlock("-- x\n" + oldKeys + "\n", H.KEYS_BEGIN, H.KEYS_END), true)
  assert.equal(I.oldDockBlock("{\n" + MenuExt.menuBlock() + "\n}\n", MenuExt.MENU_BEGIN, MenuExt.MENU_END), false)
  assert.equal(I.oldDockBlock("{\n}\n", MenuExt.MENU_BEGIN, MenuExt.MENU_END), false)
  assert.equal(I.oldDockBlock("-- x\n" + H.keysBlock(H.DEFAULT_MODS) + "\n", H.KEYS_BEGIN, H.KEYS_END), false)
  assert.equal(I.welcomeMode({ menu: { state: "other", old: true }, keys: { state: "absent" } }, true), "update")
})

test("read_status_marks_an_older_rust_block", () => {
  const oldMenu = MenuExt.MENU_BEGIN + '\n  "dock.reveal": {"icon":"\\uf06e","label":"Reveal","action":"omarchy-dockctl reveal"},\n' + MenuExt.MENU_END
  const st = status(fake({ [MENU]: "{\n" + oldMenu + "\n}\n" }))
  assert.equal(st.menu.state, "other")
  assert.equal(st.menu.old, true)
  assert.equal(st.keys.state, "absent")
})

test("the_welcome_card_shows_once_and_the_update_card_until_updated", () => {
  const ours = { menu: { state: "ours" }, keys: { state: "ours", chord: "SUPER + CTRL + ALT" } }
  const none = { menu: { state: "absent" }, keys: { state: "absent", chord: null } }
  assert.equal(I.welcomeMode(none, false), "welcome")
  assert.equal(I.welcomeMode(none, true), null)
  assert.equal(I.welcomeMode({ menu: { state: "ours" }, keys: { state: "absent" } }, false), "welcome")
  assert.equal(I.welcomeMode(ours, false), null)
  // the old dock's blocks: every start, seen or not
  assert.equal(I.welcomeMode({ menu: { state: "rust" }, keys: { state: "absent" } }, true), "update")
  assert.equal(I.welcomeMode({ menu: { state: "ours" }, keys: { state: "other", old: true } }, true), "update")
  assert.equal(I.welcomeMode(null, false), null)
})

test("the_welcome_marker_lives_in_the_state_folder", () => {
  assert.equal(I.welcomePath({ HOME: "/h" }), "/h/.local/state/omarchy-dock/welcome-shown")
  assert.equal(I.welcomePath({ HOME: "/h", XDG_STATE_HOME: "/s" }), "/s/omarchy-dock/welcome-shown")
  assert.equal(I.welcomePath({ HOME: "/h", XDG_STATE_HOME: "rel" }), "/h/.local/state/omarchy-dock/welcome-shown")
  assert.equal(I.welcomePath({}), null)
  assert.equal(I.welcomePath({ HOME: "relative" }), null)
  assert.equal(I.welcomePath({ HOME: "/h", OMARCHY_DOCK_QML_WELCOME_FILE: "/tmp-x/w" }), "/tmp-x/w")
  assert.equal(I.welcomePath({ HOME: "/h", OMARCHY_DOCK_QML_WELCOME_FILE: "rel" }), null)
})

test("check_welcome_reads_both_files_and_the_marker_and_writes_nothing", () => {
  const W = "/state/omarchy-dock/welcome-shown"
  const c = { binDir: BIN, paths: { menu: MENU, bindings: BIND, welcome: W } }
  let got
  const f = fake({})
  I.checkWelcome(f, c, (mode, st) => { got = { mode, st } })
  assert.equal(got.mode, "welcome")
  assert.equal(got.st.menu.state, "absent")
  assert.ok(!f.calls.some(c => /^replace (write|remove)/.test(c)), JSON.stringify(f.calls))
  const g = fake({ [W]: "shown\n" })
  I.checkWelcome(g, c, mode => { got = mode })
  assert.equal(got, null)
})

test("seeing_the_welcome_writes_the_marker_once", () => {
  const W = "/state/omarchy-dock/welcome-shown"
  const c = { binDir: BIN, paths: { menu: MENU, bindings: BIND, welcome: W } }
  const f = fake({})
  let ok
  I.markWelcomeSeen(f, c, r => { ok = r })
  assert.equal(ok, true)
  assert.equal(f.files[W], "shown\n")
  const writes = f.calls.filter(c => c.startsWith("replace write")).length
  I.markWelcomeSeen(f, c, r => { ok = r })
  assert.equal(f.calls.filter(c => c.startsWith("replace write")).length, writes)
  // no state folder to write to: nothing, and no error
  I.markWelcomeSeen(f, { binDir: BIN, paths: { menu: MENU, bindings: BIND, welcome: null } }, r => { ok = r })
  assert.equal(ok, false)
})
