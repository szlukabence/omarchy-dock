const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")
const { loadEngine } = require("./harness")
const H = loadEngine("hotkeys.js")

const RUST = fs.readFileSync(path.join(__dirname, "fixtures", "rust-keys-block.txt"), "utf8").replace(/\n$/, "")
const CLEANUP = []
test.after(() => { for (const d of CLEANUP) fs.rmSync(d, { recursive: true, force: true }) })

// Stub commands (the stub directory is the whole PATH) that log their argv.
function stubs(exits = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-hotkeys-"))
  CLEANUP.push(dir)
  const bin = path.join(dir, "bin")
  fs.mkdirSync(bin)
  const log = path.join(dir, "log")
  for (const n of Object.keys(exits)) {
    fs.writeFileSync(path.join(bin, n), `#!/bin/bash\necho "${n} $*" >> ${log}; echo "noise from ${n}"; exit ${exits[n]}\n`, { mode: 0o755 })
  }
  return {
    run(cmd) {
      const r = spawnSync("/bin/bash", ["-c", cmd], { env: { PATH: bin } })
      assert.equal(r.status, 0, r.stderr.toString())
      return { out: r.stdout.toString(), log: fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "" }
    },
  }
}

test("modifier_chords_are_normalised_and_validated", () => {
  assert.deepEqual(H.normalizeMods("super+alt+ctrl"), { ok: true, mods: "SUPER + CTRL + ALT" })
  assert.deepEqual(H.normalizeMods(" SUPER + Control "), { ok: true, mods: "SUPER + CTRL" })
  assert.equal(H.normalizeMods("SUPER + \"); os.execute(\"x").ok, false)
  assert.equal(H.normalizeMods("").ok, false)
  assert.equal(H.normalizeMods("").reason, "no modifiers given")
  assert.equal(H.normalizeMods("SUPER + FOO").reason, "`FOO` is not a modifier; use SUPER, SHIFT, CTRL and ALT")
})

test("omarchys_number_row_loops_are_recognised", () => {
  const src = `
  o.bind("SUPER + " .. key, "Switch to workspace " .. workspace, x)
  o.bind("SUPER + ALT + code:" .. tostring(index + 9), "Switch to group window " .. index, y)
  o.bind(
    "SUPER + CTRL + code:" .. tostring(panel + 9),
    "Bar panel " .. panel,
  o.bind("SUPER + SHIFT + R", "SSH", "alacritty")
  o.bind("CTRL + ALT + 3", "three", "z")
`
  assert.deepEqual(H.numberRowChords(src).sort(), ["CTRL + ALT", "SUPER", "SUPER + ALT", "SUPER + CTRL"])
})

test("chords_compare_regardless_of_order", () => {
  assert.deepEqual(H.modSet("ALT + SUPER + CTRL"), H.modSet("SUPER + CTRL + ALT"))
  assert.notDeepEqual(H.modSet("SUPER + ALT"), H.modSet("SUPER + CTRL + ALT"))
})

test("our_own_block_is_not_a_conflict_with_itself", () => {
  const src = "-- mine\n" + H.keysBlock(H.DEFAULT_MODS) + "\n"
  assert.deepEqual(H.numberRowChords(src), [H.DEFAULT_MODS])
  assert.deepEqual(H.numberRowChords(H.withoutKeysBlock(src)), [])
  assert.deepEqual(H.conflicts(H.DEFAULT_MODS, [{ path: "/x/bindings.lua", text: src }]), [])
  const other = "o.bind(\"ALT + CTRL + SUPER + code:\" .. tostring(i + 9), \"x\", \"y\")"
  assert.deepEqual(H.conflicts(H.DEFAULT_MODS, [{ path: "/a", text: other }, { path: "/b", text: src }]), ["/a"])
})

test("the_keys_block_binds_the_apps_shortcut", () => {
  const block = H.keysBlock(H.DEFAULT_MODS)
  const line = block.split("\n").find(l => l.includes("SUPER + ALT + SPACE"))
  assert.equal(line, `o.rebind("SUPER + ALT + SPACE", "Apps", "${H.APPS_COMMAND}")`)
  assert.ok(H.numberRowChords(block).every(c => c === H.DEFAULT_MODS))
})

test("the_apps_shortcut_opens_this_docks_grid_then_omarchys_then_the_menus_list", () => {
  const ours = stubs({ "omarchy-shell": 0, "omarchy-menu": 0 }).run(H.APPS_COMMAND)
  assert.equal(ours.log, "omarchy-shell omarchy-dock apps\n")
  const down = stubs({ "omarchy-shell": 1, "omarchy-menu": 0 }).run(H.APPS_COMMAND)
  assert.equal(down.log, "omarchy-shell omarchy-dock apps\nomarchy-shell omarchy.dock apps\nomarchy-menu summon apps\n")
  // -q makes omarchy-shell exit 0 even for a target that is not there
  assert.ok(!H.APPS_COMMAND.includes(" -q "))
  // the menu's own output is not the shell's; only the shell's answer is hidden
  assert.ok(!down.out.includes("noise from omarchy-shell"))
})

test("each_dock_key_tries_the_rust_dock_then_the_qml_dock", () => {
  const cmd = H.activateCommand(3)
  assert.equal(cmd, "omarchy-dockctl activate 3 2>/dev/null || omarchy-shell -q omarchy-dock activate 3")
  assert.match(stubs({ "omarchy-dockctl": 1, "omarchy-shell": 0 }).run(cmd).log, /omarchy-shell -q omarchy-dock activate 3/)
  const ok = stubs({ "omarchy-dockctl": 0, "omarchy-shell": 0 }).run(cmd)
  assert.ok(!ok.log.includes("omarchy-shell"))
  assert.ok(H.keysBlock(H.DEFAULT_MODS).includes("\"omarchy-dockctl activate \" .. i .. \" 2>/dev/null || omarchy-shell -q omarchy-dock activate \" .. i"))
})

test("the_rust_keys_block_is_recognised", () => {
  assert.equal(H.rustKeysBlock("SUPER + CTRL + ALT"), RUST)
  assert.deepEqual(H.keysState("-- a\n" + RUST + "\n"), { state: "rust", chord: "SUPER + CTRL + ALT" })
  assert.deepEqual(H.keysState(H.keysBlock("SUPER + SHIFT + ALT")), { state: "ours", chord: "SUPER + SHIFT + ALT" })
  assert.equal(H.keysState(RUST.replace("Nth", "Mth")).state, "other")
  assert.deepEqual(H.keysState("-- nothing\n"), { state: "absent", chord: null })
  assert.equal(H.keysState(H.KEYS_BEGIN + "\nfoo\n").state, "unterminated")
})

test("chord_of_reads_any_valid_chord", () => {
  for (const c of [...H.CHORDS, "SHIFT + ALT"]) assert.equal(H.chordOf(H.keysBlock(c)), c)
  assert.equal(H.chordOf(H.KEYS_BEGIN + "\no.bind(\"SUPER + FOO + code:\" .. x)\n" + H.KEYS_END), null)
  assert.equal(H.chordOf("-- nothing\n"), null)
  assert.equal(H.CHORDS.length, 8)
  assert.ok(H.CHORDS.every(c => c.startsWith("SUPER")))
})

test("keys_splice_appends_with_one_blank_line_and_removes_cleanly", () => {
  const block = H.keysBlock(H.DEFAULT_MODS)
  const added = H.spliceKeys("a\n", block)
  assert.deepEqual(added, { ok: true, text: "a\n\n" + block + "\n" })
  assert.deepEqual(H.removeKeys(added.text), { ok: true, text: "a\n" })
  assert.deepEqual(H.spliceKeys("", block), { ok: true, text: "\n\n" + block + "\n" })
  assert.deepEqual(H.removeKeys("a\n"), { ok: true, text: "a\n" })
  const open = "a\n" + H.KEYS_BEGIN + "\nb\n"
  assert.deepEqual(H.spliceKeys(open, block), { ok: false, reason: "unterminated" })
  assert.deepEqual(H.removeKeys(open), { ok: false, reason: "unterminated" })
  // replaced in place when there already
  assert.deepEqual(H.spliceKeys("x\n" + RUST + "\ny\n", block), { ok: true, text: "x\n" + block + "\ny\n" })
})

test("holding_the_chord_shows_the_numbers", () => {
  const block = H.keysBlock(H.DEFAULT_MODS)
  const show = "omarchy-shell -q omarchy-dock showNumbers"
  const hide = "omarchy-shell -q omarchy-dock hideNumbers"
  assert.ok(block.includes("if o.bind_hold then"), "older Omarchy without bind_hold skips it")
  assert.ok(block.includes("pcall(o.bind_hold, keys, nil, \"" + show + "\", nil, \"" + hide + "\")"))
  // each modifier key of the chord, pressed last: with its own modifier in
  // the mask or without it, whichever way Hyprland reports it
  for (const k of ["Super_L", "Super_R", "Control_L", "Control_R", "Alt_L", "Alt_R"]) {
    assert.ok(block.includes(`"SUPER + CTRL + ALT + ${k}"`), k)
  }
  assert.ok(block.includes(`"CTRL + ALT + Super_L"`))
  assert.ok(block.includes(`"SUPER + ALT + Control_R"`))
  assert.ok(block.includes(`"SUPER + CTRL + Alt_L"`))
  assert.ok(!block.includes("Shift_L"))
  assert.ok(H.keysBlock("SUPER + SHIFT").includes(`"SUPER + Shift_L"`))
  assert.ok(H.keysBlock("SUPER").includes(`"Super_L"`))
  // still one chord, still ours, no number-row chord added
  assert.deepEqual(H.numberRowChords(block), [H.DEFAULT_MODS])
  assert.equal(H.chordOf(block), H.DEFAULT_MODS)
  assert.deepEqual(H.keysState(block), { state: "ours", chord: H.DEFAULT_MODS })
})
