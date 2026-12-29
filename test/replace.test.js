const { test } = require("node:test")
const assert = require("node:assert/strict")
const crypto = require("crypto")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")

const SCRIPT = path.join(__dirname, "..", "bin", "replace")
const CLEANUP = []
const isRoot = process.getuid() === 0

function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dock-replace-"))
  CLEANUP.push(root)
  // The helper's records live outside the folder the tests look into.
  const state = root + "-state"
  CLEANUP.push(state)
  const run = (args, input, extraEnv = {}) => {
    const env = { PATH: process.env.PATH, HOME: root, XDG_STATE_HOME: state, ...extraEnv }
    const r = spawnSync(SCRIPT, args, { env, input: input ?? "", maxBuffer: 4 * 1024 * 1024 })
    return { code: r.status, out: r.stdout, err: r.stderr.toString() }
  }
  return { root, state, run }
}

test.after(() => {
  for (const r of CLEANUP) {
    try { fs.chmodSync(r, 0o755) } catch {}
    fs.rmSync(r, { recursive: true, force: true })
  }
})

const sha = buf => crypto.createHash("sha256").update(buf).digest("hex")

test("replaces_contents_and_keeps_the_mode", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  fs.chmodSync(f, 0o600)
  const r = run(["write", f, sha("old\n"), String(Buffer.byteLength("new\n"))], "new\n")
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.readFileSync(f, "utf8"), "new\n")
  assert.equal(fs.statSync(f).mode & 0o777, 0o600)
  assert.deepEqual(fs.readdirSync(root), ["config.toml"])
})

test("a_symlink_stays_a_symlink", () => {
  const { root, run } = makeRoot()
  const target = path.join(root, "real.toml")
  const link = path.join(root, "config.toml")
  fs.writeFileSync(target, "old\n")
  fs.symlinkSync(target, link)
  const r = run(["write", link, sha("old\n"), String(Buffer.byteLength("new\n"))], "new\n")
  assert.equal(r.code, 0, r.err)
  assert.ok(fs.lstatSync(link).isSymbolicLink())
  assert.equal(fs.readFileSync(target, "utf8"), "new\n")
  assert.deepEqual(fs.readdirSync(root).sort(), ["config.toml", "real.toml"])
})

test("a_failed_write_leaves_the_old_file", { skip: isRoot }, () => {
  const { root, run } = makeRoot()
  const dir = path.join(root, "d")
  fs.mkdirSync(dir)
  const f = path.join(dir, "config.toml")
  fs.writeFileSync(f, "old\n")
  fs.chmodSync(dir, 0o555)
  const r = run(["write", f, sha("old\n"), String(Buffer.byteLength("new\n"))], "new\n")
  fs.chmodSync(dir, 0o755)
  assert.equal(r.code, 1)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
  assert.deepEqual(fs.readdirSync(dir), ["config.toml"])
})

test("read_prints_the_hash_then_the_bytes", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  const bytes = Buffer.from("a = 1\nb = \"é\"\n# no final newline")
  fs.writeFileSync(f, bytes)
  const r = run(["read", f])
  assert.equal(r.code, 0, r.err)
  const nl = r.out.indexOf(10)
  assert.equal(r.out.subarray(0, nl).toString(), sha(bytes))
  assert.ok(r.out.subarray(nl + 1).equals(bytes))
})

test("read_of_a_missing_file_prints_none", () => {
  const { root, run } = makeRoot()
  const r = run(["read", path.join(root, "nope.toml")])
  assert.equal(r.code, 0)
  assert.equal(r.out.toString(), "none\n")
})

test("read_of_an_unreadable_file_fails", { skip: isRoot }, () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "x\n")
  fs.chmodSync(f, 0o000)
  const r = run(["read", f])
  assert.equal(r.code, 1)
  assert.ok(!r.out.toString().includes("none"))
  assert.ok(r.err.length > 0)
})

test("a_stale_hash_writes_nothing", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "changed\n")
  const r = run(["write", f, sha("what read saw\n"), String(Buffer.byteLength("new\n"))], "new\n")
  assert.equal(r.code, 4)
  assert.equal(fs.readFileSync(f, "utf8"), "changed\n")
})

test("none_with_an_existing_file_writes_nothing", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "here\n")
  const r = run(["write", f, "none", String(Buffer.byteLength("new\n"))], "new\n")
  assert.equal(r.code, 4)
  assert.equal(fs.readFileSync(f, "utf8"), "here\n")
})

test("none_creates_the_file_and_its_folder", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "a", "b", "config.toml")
  const r = run(["write", f, "none", String(Buffer.byteLength("new\n"))], "new\n")
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.readFileSync(f, "utf8"), "new\n")
  assert.equal(fs.statSync(f).mode & 0o777, 0o644)
})

test("nothing_is_left_beside_the_file", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  assert.equal(run(["write", f, sha("old\n"), String(Buffer.byteLength("new\n"))], "new\n").code, 0)
  assert.deepEqual(fs.readdirSync(root), ["config.toml"])
  assert.equal(run(["write", f, sha("old\n"), String(Buffer.byteLength("newer\n"))], "newer\n").code, 4)
  assert.deepEqual(fs.readdirSync(root), ["config.toml"])
})

test("a_relative_path_is_refused", () => {
  const { run } = makeRoot()
  assert.equal(run(["read", "config.toml"]).code, 1)
  assert.equal(run(["write", "config.toml", "none", String(Buffer.byteLength("x"))], "x").code, 1)
})

test("root_is_refused", () => {
  const { root, run } = makeRoot()
  const shim = path.join(root, "shim")
  fs.mkdirSync(shim)
  fs.writeFileSync(path.join(shim, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 })
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const r = run(["write", f, sha("old\n"), "4"], "new\n", { PATH: shim + ":" + process.env.PATH })
  assert.equal(r.code, 1)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
  assert.equal(run(["read", f], "", { PATH: shim + ":" + process.env.PATH }).code, 1)
})

test("empty_stdin_is_refused", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  assert.equal(run(["write", f, sha("old\n"), "4"], "").code, 1)
  assert.equal(run(["write", f, sha("old\n"), "0"], "").code, 1)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
  assert.deepEqual(fs.readdirSync(root), ["config.toml"])
})

test("short_stdin_is_refused", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const r = run(["write", f, sha("old\n"), "10"], "new\n")
  assert.equal(r.code, 1)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
  assert.deepEqual(fs.readdirSync(root), ["config.toml"])
  // too long is refused as well, and a non-number is not a length
  assert.equal(run(["write", f, sha("old\n"), "2"], "new\n").code, 1)
  assert.equal(run(["write", f, sha("old\n"), "x"], "new\n").code, 1)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
})

test("exact_length_is_accepted_counting_bytes_not_characters", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  const text = "caf\u00e9 = 1\n"
  fs.writeFileSync(f, "old\n")
  assert.equal(run(["write", f, sha("old\n"), String(Buffer.byteLength(text))], text).code, 0)
  assert.equal(fs.readFileSync(f, "utf8"), text)
})

test("read_refuses_a_file_with_a_nul", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  const bytes = Buffer.from("a = 1\0\n")
  fs.writeFileSync(f, bytes)
  const r = run(["read", f])
  assert.equal(r.code, 1)
  assert.ok(r.err.length > 0)
  assert.ok(fs.readFileSync(f).equals(bytes))
})

test("read_refuses_a_file_that_is_not_utf8", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  const bytes = Buffer.concat([Buffer.from("# caf"), Buffer.from([0xe9]), Buffer.from("\n[items]\n")])
  fs.writeFileSync(f, bytes)
  const r = run(["read", f])
  assert.equal(r.code, 1)
  assert.ok(!r.out.toString().includes("[items]"))
  assert.ok(fs.readFileSync(f).equals(bytes))
  assert.equal(run(["write", f, sha(bytes), "3"], "x=1").code, 1)
  assert.ok(fs.readFileSync(f).equals(bytes))
})

test("remove_deletes_only_the_file_it_was_given_the_hash_of", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "made.lua")
  fs.writeFileSync(f, "made\n")
  assert.equal(run(["remove", f, sha("other")]).code, 4)
  assert.ok(fs.existsSync(f))
  assert.equal(run(["remove", f, sha("made\n")]).code, 0)
  assert.ok(!fs.existsSync(f))
})

test("remove_of_a_missing_file_is_4", () => {
  const { root, run } = makeRoot()
  assert.equal(run(["remove", path.join(root, "nope"), sha("x")]).code, 4)
})

test("remove_refuses_a_symlink", () => {
  const { root, run } = makeRoot()
  const t = path.join(root, "target")
  const l = path.join(root, "link")
  fs.writeFileSync(t, "x\n")
  fs.symlinkSync(t, l)
  assert.equal(run(["remove", l, sha("x\n")]).code, 1)
  assert.ok(fs.lstatSync(l).isSymbolicLink())
  assert.ok(fs.existsSync(t))
})

test("remove_refuses_root", { skip: !isRoot }, () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "made.lua")
  fs.writeFileSync(f, "made\n")
  assert.equal(run(["remove", f, sha("made\n")]).code, 1)
  assert.ok(fs.existsSync(f))
})

// Another program can change the file at any moment, also between the dock's
// check of what is there and its replacement of it. The check is made on the
// very file the replacement displaced (an atomic exchange), so a change made
// up to that moment is kept and the write is refused. RACE is run at the
// last moment before the swap: a copy of the script with it spliced in at
// the "# race:" marker.
function raced(root, race) { return spliced(root, { race }) }

// A copy of the script with a command spliced in at each "# <mark>:" line.
function spliced(root, marks) {
  let src = fs.readFileSync(SCRIPT, "utf8")
  for (const [mark, cmd] of Object.entries(marks)) {
    const re = new RegExp(`^(\\s*)# ${mark}: .*$`, "gm")
    assert.ok((src.match(re) || []).length >= 2, "markers: " + mark)
    src = src.replace(re, (m, ind) => m + "\n" + ind + cmd)
  }
  const copy = path.join(root, "replace-raced")
  fs.writeFileSync(copy, src, { mode: 0o755 })
  return (args, input) => {
    const r = spawnSync(copy, args, { env: { PATH: process.env.PATH, HOME: root, XDG_STATE_HOME: root + "-state" }, input: input ?? "" })
    return { code: r.status, signal: r.signal, err: r.stderr.toString() }
  }
}

for (const [how, race] of [
  ["in_place", `printf 'mine = 1\\n' > "$target"`],
  ["by_rename", `printf 'mine = 1\\n' > "$target.u" && mv -f -- "$target.u" "$target"`],
]) {
  test(`a_write_keeps_an_edit_made_${how}_just_before_the_swap`, () => {
    const { root } = makeRoot()
    const f = path.join(root, "config.toml")
    fs.writeFileSync(f, "old\n")
    fs.chmodSync(f, 0o600)
    const r = raced(root, race)(["write", f, sha("old\n"), String(Buffer.byteLength("new\n"))], "new\n")
    assert.equal(r.code, 4, r.err)
    assert.equal(fs.readFileSync(f, "utf8"), "mine = 1\n")
    assert.deepEqual(fs.readdirSync(root).filter(n => n !== "replace-raced"), ["config.toml"])
  })

  test(`a_remove_keeps_an_edit_made_${how}_just_before_it`, () => {
    const { root } = makeRoot()
    const f = path.join(root, "made.lua")
    fs.writeFileSync(f, "made\n")
    const r = raced(root, race)(["remove", f, sha("made\n")])
    assert.equal(r.code, 4, r.err)
    assert.equal(fs.readFileSync(f, "utf8"), "mine = 1\n")
    assert.deepEqual(fs.readdirSync(root).filter(n => n !== "replace-raced"), ["made.lua"])
  })
}

test("a_create_keeps_a_file_made_just_before_it", () => {
  const { root } = makeRoot()
  const f = path.join(root, "config.toml")
  const r = raced(root, `printf 'mine = 1\\n' > "$target"`)(["write", f, "none", "4"], "new\n")
  assert.equal(r.code, 4, r.err)
  assert.equal(fs.readFileSync(f, "utf8"), "mine = 1\n")
  assert.deepEqual(fs.readdirSync(root).filter(n => n !== "replace-raced"), ["config.toml"])
})

test("a_write_through_a_symlink_keeps_a_racing_edit_too", () => {
  const { root } = makeRoot()
  const real = path.join(root, "real.toml")
  const link = path.join(root, "config.toml")
  fs.writeFileSync(real, "old\n")
  fs.symlinkSync(real, link)
  const r = raced(root, `printf 'mine = 1\\n' > "$target"`)(["write", link, sha("old\n"), "4"], "new\n")
  assert.equal(r.code, 4, r.err)
  assert.ok(fs.lstatSync(link).isSymbolicLink())
  assert.equal(fs.readFileSync(real, "utf8"), "mine = 1\n")
})

// A call can be killed at any moment (the shell quits, a time limit runs
// out). It keeps a record first, so the next call on the same file, or a
// "settle" of that very call, finishes or undoes it: the file never stays
// half changed, nothing stays at a hidden path, and the result is reported
// as it really is.
const KILL = "kill -9 $$"
const others = root => fs.readdirSync(root).filter(n => n !== "replace-raced")

test("a_write_killed_after_the_swap_settles_as_written", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const args = [f, sha("old\n"), String(Buffer.byteLength("new\n"))]
  const r = spliced(root, { interrupt: KILL })(["write", ...args], "new\n")
  assert.equal(r.signal, "SIGKILL", r.err)
  const s = run(["settle", "write", ...args], "new\n")
  assert.equal(s.code, 0, s.err)
  assert.equal(fs.readFileSync(f, "utf8"), "new\n")
  assert.deepEqual(others(root), ["config.toml"])
})

test("a_write_killed_before_the_swap_settles_as_not_written", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const args = [f, sha("old\n"), String(Buffer.byteLength("new\n"))]
  const r = spliced(root, { race: KILL })(["write", ...args], "new\n")
  assert.equal(r.signal, "SIGKILL", r.err)
  const s = run(["settle", "write", ...args], "new\n")
  assert.equal(s.code, 1, s.err)
  assert.match(s.err, /stopped before it changed anything/)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
  assert.deepEqual(others(root), ["config.toml"])
})

test("a_write_killed_after_swapping_out_a_racing_edit_puts_the_edit_back", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const args = [f, sha("old\n"), String(Buffer.byteLength("new\n"))]
  const r = spliced(root, { race: `printf 'mine = 1\\n' > "$target"`, interrupt: KILL })(["write", ...args], "new\n")
  assert.equal(r.signal, "SIGKILL", r.err)
  const s = run(["settle", "write", ...args], "new\n")
  assert.equal(s.code, 4, s.err)
  assert.equal(fs.readFileSync(f, "utf8"), "mine = 1\n")
  assert.deepEqual(others(root), ["config.toml"])
})

test("a_remove_killed_after_taking_the_file_settles_as_removed", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "made.lua")
  fs.writeFileSync(f, "made\n")
  const r = spliced(root, { interrupt: KILL })(["remove", f, sha("made\n")])
  assert.equal(r.signal, "SIGKILL", r.err)
  const s = run(["settle", "remove", f, sha("made\n")])
  assert.equal(s.code, 0, s.err)
  assert.deepEqual(others(root), [])
})

test("a_remove_killed_after_taking_a_racing_edit_puts_it_back", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "made.lua")
  fs.writeFileSync(f, "made\n")
  const r = spliced(root, { race: `printf 'mine = 1\\n' > "$target"`, interrupt: KILL })(["remove", f, sha("made\n")])
  assert.equal(r.signal, "SIGKILL", r.err)
  const s = run(["settle", "remove", f, sha("made\n")])
  assert.equal(s.code, 4, s.err)
  assert.equal(fs.readFileSync(f, "utf8"), "mine = 1\n")
  assert.deepEqual(others(root), ["made.lua"])
})

test("the_next_call_on_the_file_finishes_an_interrupted_one_first", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "made.lua")
  fs.writeFileSync(f, "made\n")
  spliced(root, { race: `printf 'mine = 1\\n' > "$target"`, interrupt: KILL })(["remove", f, sha("made\n")])
  assert.deepEqual(others(root).filter(n => n !== "made.lua").length, 1, "set aside")
  const r = run(["read", f])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out.toString(), sha("mine = 1\n") + "\nmine = 1\n")
  assert.deepEqual(others(root), ["made.lua"])
})

test("records_are_kept_in_a_private_folder_and_gone_after_a_call", () => {
  const { root, state, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  assert.equal(run(["write", f, sha("old\n"), "4"], "new\n").code, 0)
  const dir = path.join(state, "omarchy-dock", "replace")
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700)
  assert.deepEqual(fs.readdirSync(dir).filter(n => !n.endsWith(".lock")), [])
})

test("a_read_of_a_file_never_edited_writes_nothing", () => {
  const { root, state, run } = makeRoot()
  const f = path.join(root, "config.toml"), other = path.join(root, "other.toml")
  fs.writeFileSync(f, "old\n")
  fs.writeFileSync(other, "x\n")
  assert.equal(run(["write", f, sha("old\n"), "4"], "new\n").code, 0)
  const dir = path.join(state, "omarchy-dock", "replace")
  const before = fs.readdirSync(dir)
  assert.equal(run(["read", other]).code, 0)
  assert.deepEqual(fs.readdirSync(dir), before)
})

test("a_symlinked_record_folder_is_refused", () => {
  const { root, state, run } = makeRoot()
  const elsewhere = path.join(root, "elsewhere")
  fs.mkdirSync(elsewhere)
  fs.mkdirSync(state)
  fs.symlinkSync(elsewhere, path.join(state, "omarchy-dock"))
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const r = run(["write", f, sha("old\n"), "4"], "new\n")
  assert.equal(r.code, 1)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
  assert.deepEqual(fs.readdirSync(elsewhere), [])
})

// The dock holds what it reads in memory twice (here and in the shell): a
// file over 1 MiB, or one that is not a regular file, is not read at all.
test("read_refuses_a_file_over_1_mib_and_anything_but_a_regular_file", () => {
  const { root, run } = makeRoot()
  const big = path.join(root, "big.toml")
  fs.writeFileSync(big, Buffer.alloc(1024 * 1024 + 1, 0x61))
  const r = run(["read", big])
  assert.equal(r.code, 1)
  assert.equal(r.out.length, 0)
  assert.match(r.err, /over 1 MiB/)
  const edge = path.join(root, "edge.toml")
  fs.writeFileSync(edge, Buffer.alloc(1024 * 1024, 0x61))
  assert.equal(run(["read", edge]).code, 0)
  const fifo = path.join(root, "fifo.toml")
  assert.equal(spawnSync("mkfifo", [fifo]).status, 0)
  const started = Date.now()
  const p = run(["read", fifo])
  assert.equal(p.code, 1)
  assert.ok(Date.now() - started < 3000)
})

// When another program's version cannot be put back (the file changed again
// in the meantime), it stays at the hidden path, and so does the record:
// every call on the file says so (exit 5, naming that path) and changes
// nothing, until the user moves or deletes that version.
const STUCK = {
  "a_write_killed_after_the_swap": {
    file: "config.toml", start: "old\n",
    args: f => ["write", f, sha("old\n"), "4"], input: "new\n",
    marks: { race: `printf 'mine = 1\\n' > "$target"`, interrupt: `printf 'third\\n' > "$target"; ${KILL}` },
    first: null, now: "third\n",
  },
  "a_write_that_cannot_swap_an_edit_back": {
    file: "config.toml", start: "old\n",
    args: f => ["write", f, sha("old\n"), "4"], input: "new\n",
    marks: { race: `printf 'mine = 1\\n' > "$target"`, interrupt: `printf 'third\\n' > "$target"` },
    first: 5, now: "mine = 1\n", kept: "third\n",
  },
  "a_remove_that_cannot_put_an_edit_back": {
    file: "made.lua", start: "made\n",
    args: f => ["remove", f, sha("made\n")], input: "",
    marks: { race: `printf 'mine = 1\\n' > "$target"`, interrupt: `printf 'third\\n' > "$target"` },
    first: 5, now: "third\n",
  },
}
for (const [name, c] of Object.entries(STUCK)) {
  test(`${name}_keeps_its_record_until_the_other_version_is_moved_away`, () => {
    const { root, state, run } = makeRoot()
    const f = path.join(root, c.file)
    fs.writeFileSync(f, c.start)
    const r = spliced(root, c.marks)(c.args(f), c.input)
    if (c.first === null) assert.equal(r.signal, "SIGKILL", r.err)
    else assert.equal(r.code, c.first, r.err)
    const side = others(root).filter(n => n !== c.file)
    assert.equal(side.length, 1, others(root).join(" "))
    const hidden = path.join(root, side[0])
    const kept = c.kept || "mine = 1\n"
    const calls = [["read", f], ["write", f, sha(c.now), "4"], ["remove", f, sha(c.now)]]
    if (c.first === null) calls.unshift(["settle", ...c.args(f)])
    for (const call of calls) {
      const s = run(call, c.input || "new\n")
      assert.equal(s.code, 5, call.join(" ") + ": " + s.err)
      assert.ok(s.err.includes(hidden), s.err)
      assert.equal(fs.readFileSync(hidden, "utf8"), kept)
      assert.equal(fs.readFileSync(f, "utf8"), c.now)
    }
    fs.renameSync(hidden, path.join(root, "kept"))
    const w = run(["write", f, sha(c.now), "4"], "new\n")
    assert.equal(w.code, 0, w.err)
    assert.equal(fs.readFileSync(f, "utf8"), "new\n")
    const dir = path.join(state, "omarchy-dock", "replace")
    assert.deepEqual(fs.readdirSync(dir).filter(n => !n.endsWith(".lock")), [])
  })
}

// Who may read or write the file stays as it was: its group, its mode and
// its access ACL go to the new file, and a file of another user is not
// replaced at all (its owner could not be kept).
const hasAcl = (() => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dock-acl-"))
  const f = path.join(d, "f")
  fs.writeFileSync(f, "")
  const ok = spawnSync("setfacl", ["-m", "u:nobody:r", f]).status === 0
  fs.rmSync(d, { recursive: true, force: true })
  return ok
})()
const acl = f => spawnSync("getfacl", ["-cpE", f]).stdout.toString()

test("a_replaced_file_keeps_its_group_mode_and_acl", { skip: isRoot || !hasAcl }, () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "bindings.lua")
  fs.writeFileSync(f, "old\n")
  fs.chmodSync(f, 0o640)
  assert.equal(spawnSync("setfacl", ["-m", "u:nobody:rw", f]).status, 0)
  const before = { acl: acl(f), stat: fs.statSync(f) }
  assert.match(before.acl, /user:nobody:rw-/)
  const r = run(["write", f, sha("old\n"), "4"], "new\n")
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.readFileSync(f, "utf8"), "new\n")
  assert.notEqual(fs.statSync(f).ino, before.stat.ino)
  assert.equal(acl(f), before.acl)
  assert.equal(fs.statSync(f).mode, before.stat.mode)
  assert.equal(fs.statSync(f).gid, before.stat.gid)

  // A file without an ACL gets none, even where new files inherit one.
  const d = path.join(root, "d")
  fs.mkdirSync(d)
  assert.equal(spawnSync("setfacl", ["-d", "-m", "u:nobody:rwx", d]).status, 0)
  const g = path.join(d, "config.toml")
  fs.writeFileSync(g, "old\n")
  assert.equal(spawnSync("setfacl", ["-b", g]).status, 0)
  fs.chmodSync(g, 0o600)
  const plain = acl(g)
  assert.doesNotMatch(plain, /nobody/)
  const w = run(["write", g, sha("old\n"), "4"], "new\n")
  assert.equal(w.code, 0, w.err)
  assert.equal(acl(g), plain)
  assert.equal(fs.statSync(g).mode & 0o7777, 0o600)
})

test("a_file_of_another_user_is_not_replaced", { skip: isRoot }, () => {
  const { root, run } = makeRoot()
  const link = path.join(root, "config.toml")
  fs.symlinkSync("/etc/passwd", link)
  const text = fs.readFileSync("/etc/passwd")
  const r = run(["write", link, sha(text), "4"], "new\n")
  assert.equal(r.code, 1)
  assert.match(r.err, /belongs to another user/)
})

// A change of who may read or write the file, made up to the swap, counts as
// a change of the file: it is kept and the call says 4, even when the bytes
// are the same (a user who has just restricted access keeps that).
const PERMS = {
  chmod: { race: `chmod 600 "$target"`, check: f => assert.equal(fs.statSync(f).mode & 0o777, 0o600) },
  acl: { race: `setfacl -m u:nobody:r "$target"`, check: f => assert.match(acl(f), /user:nobody:r--/), needs: () => hasAcl },
}
for (const [how, p] of Object.entries(PERMS)) {
  const skip = isRoot || (p.needs && !p.needs())
  test(`a_write_keeps_a_${how}_made_just_before_the_swap`, { skip }, () => {
    const { root } = makeRoot()
    const f = path.join(root, "config.toml")
    fs.writeFileSync(f, "old\n")
    fs.chmodSync(f, 0o644)
    const r = raced(root, p.race)(["write", f, sha("old\n"), "4"], "new\n")
    assert.equal(r.code, 4, r.err)
    assert.equal(fs.readFileSync(f, "utf8"), "old\n")
    p.check(f)
    assert.deepEqual(others(root), ["config.toml"])
  })

  test(`a_remove_keeps_a_file_whose_${how}_changed_just_before_it`, { skip }, () => {
    const { root } = makeRoot()
    const f = path.join(root, "made.lua")
    fs.writeFileSync(f, "made\n")
    fs.chmodSync(f, 0o644)
    const r = raced(root, p.race)(["remove", f, sha("made\n")])
    assert.equal(r.code, 4, r.err)
    assert.equal(fs.readFileSync(f, "utf8"), "made\n")
    p.check(f)
    assert.deepEqual(others(root), ["made.lua"])
  })

  test(`a_write_killed_after_swapping_out_a_${how}_puts_it_back`, { skip }, () => {
    const { root, run } = makeRoot()
    const f = path.join(root, "config.toml")
    fs.writeFileSync(f, "old\n")
    fs.chmodSync(f, 0o644)
    const args = [f, sha("old\n"), "4"]
    const r = spliced(root, { race: p.race, interrupt: KILL })(["write", ...args], "new\n")
    assert.equal(r.signal, "SIGKILL", r.err)
    const s = run(["settle", "write", ...args], "new\n")
    assert.equal(s.code, 1, s.err)
    assert.equal(fs.readFileSync(f, "utf8"), "old\n")
    p.check(f)
    assert.deepEqual(others(root), ["config.toml"])
  })

  test(`a_remove_killed_after_taking_a_file_whose_${how}_changed_puts_it_back`, { skip }, () => {
    const { root, run } = makeRoot()
    const f = path.join(root, "made.lua")
    fs.writeFileSync(f, "made\n")
    fs.chmodSync(f, 0o644)
    const r = spliced(root, { race: p.race, interrupt: KILL })(["remove", f, sha("made\n")])
    assert.equal(r.signal, "SIGKILL", r.err)
    const s = run(["settle", "remove", f, sha("made\n")])
    assert.equal(s.code, 1, s.err)
    assert.equal(fs.readFileSync(f, "utf8"), "made\n")
    p.check(f)
    assert.deepEqual(others(root), ["made.lua"])
  })

  // A version with the very bytes the dock writes is still not the dock's
  // file: only the file the dock staged (the same inode) is deleted as its
  // own, so another program's copy of that text keeps its permissions.
  test(`a_write_killed_after_swapping_out_its_own_text_with_a_${how}_puts_it_back`, { skip }, () => {
    const { root, run } = makeRoot()
    const f = path.join(root, "config.toml")
    fs.writeFileSync(f, "old\n")
    fs.chmodSync(f, 0o644)
    const args = [f, sha("old\n"), "4"]
    const r = spliced(root, { race: `printf 'new\\n' > "$target"; ${p.race}`, interrupt: KILL })(["write", ...args], "new\n")
    assert.equal(r.signal, "SIGKILL", r.err)
    const s = run(["settle", "write", ...args], "new\n")
    assert.equal(s.code, 0, s.err)
    assert.equal(fs.readFileSync(f, "utf8"), "new\n")
    p.check(f)
    assert.deepEqual(others(root), ["config.toml"])
  })

  test(`a_write_keeps_a_newer_copy_of_its_own_text_with_a_${how}`, { skip }, () => {
    const { root } = makeRoot()
    const f = path.join(root, "config.toml")
    fs.writeFileSync(f, "old\n")
    fs.chmodSync(f, 0o644)
    const newer = `printf 'new\\n' > "$target.u" && ${p.race.replaceAll('"$target"', '"$target.u"')} && mv -f -- "$target.u" "$target"`
    const r = spliced(root, { race: `printf 'mine = 1\\n' > "$target"`, interrupt: newer })(["write", f, sha("old\n"), "4"], "new\n")
    assert.equal(r.code, 5, r.err)
    assert.equal(fs.readFileSync(f, "utf8"), "mine = 1\n")
    const hidden = others(root).filter(n => n !== "config.toml")
    assert.equal(hidden.length, 1, String(hidden))
    const h = path.join(root, hidden[0])
    assert.equal(fs.readFileSync(h, "utf8"), "new\n")
    p.check(h)
    assert.match(r.err, new RegExp(hidden[0].replaceAll(".", "\\.")))
  })
}

// The dock stops a helper that runs too long with SIGTERM, and a logout
// sends it to every process: the helper's own clean-up must never delete a
// version another program wrote, whenever the signal comes.
const TERM = "kill -TERM $$"
const stopped = r => r.code !== 0 || r.signal !== null

test("a_write_stopped_by_sigterm_after_swapping_out_a_racing_edit_puts_the_edit_back", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const args = [f, sha("old\n"), "4"]
  const r = spliced(root, { race: `printf 'mine = 1\\n' > "$target"`, interrupt: TERM })(["write", ...args], "new\n")
  assert.ok(stopped(r), r.err)
  const s = run(["settle", "write", ...args], "new\n")
  assert.equal(s.code, 4, s.err)
  assert.equal(fs.readFileSync(f, "utf8"), "mine = 1\n")
  assert.deepEqual(others(root), ["config.toml"])
})

test("a_write_stopped_by_sigterm_before_the_swap_settles_as_not_written", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const args = [f, sha("old\n"), "4"]
  const r = spliced(root, { race: TERM })(["write", ...args], "new\n")
  assert.ok(stopped(r), r.err)
  const s = run(["settle", "write", ...args], "new\n")
  assert.equal(s.code, 1, s.err)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
  assert.deepEqual(others(root), ["config.toml"])
})

test("a_remove_stopped_by_sigterm_after_taking_a_racing_edit_puts_it_back", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "made.lua")
  fs.writeFileSync(f, "made\n")
  const r = spliced(root, { race: `printf 'mine = 1\\n' > "$target"`, interrupt: TERM })(["remove", f, sha("made\n")])
  assert.ok(stopped(r), r.err)
  const s = run(["settle", "remove", f, sha("made\n")])
  assert.equal(s.code, 4, s.err)
  assert.equal(fs.readFileSync(f, "utf8"), "mine = 1\n")
  assert.deepEqual(others(root), ["made.lua"])
})

// An inode number can be given to a new file once the old one is gone, so the
// staged file is known by its inode and its birth time together.
test("the_record_names_the_staged_file_by_inode_and_birth_time", () => {
  const { root, state } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n")
  const r = spliced(root, { interrupt: KILL })(["write", f, sha("old\n"), "4"], "new\n")
  assert.equal(r.signal, "SIGKILL", r.err)
  const dir = path.join(state, "omarchy-dock", "replace")
  const rec = fs.readdirSync(dir).filter(n => n.endsWith(".pending"))
  assert.equal(rec.length, 1)
  const lines = fs.readFileSync(path.join(dir, rec[0]), "utf8").split("\n")
  const want = spawnSync("stat", ["-c", "%d:%i:%.9W", "--", f]).stdout.toString().trim()
  assert.equal(lines[5], want)
})

// A symlink another program puts in the file's place is the user's: it is
// never deleted or replaced by a regular file, whatever its mode says.
test("a_write_keeps_a_symlink_put_in_place_just_before_the_swap", () => {
  const { root } = makeRoot()
  const dots = path.join(root, "dots")
  fs.mkdirSync(dots)
  const real = path.join(dots, "config.toml")
  fs.writeFileSync(real, "old\n"); fs.chmodSync(real, 0o777)
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n"); fs.chmodSync(f, 0o777)
  const r = raced(root, `ln -s ${JSON.stringify(real)} "$target.l" && mv -T -- "$target.l" "$target"`)(["write", f, sha("old\n"), "4"], "new\n")
  assert.equal(r.code, 4, r.err)
  assert.ok(fs.lstatSync(f).isSymbolicLink())
  assert.equal(fs.readFileSync(real, "utf8"), "old\n")
  assert.deepEqual(others(root).sort(), ["config.toml", "dots"])
})

test("a_remove_keeps_a_symlink_put_in_place_just_before_it", () => {
  const { root } = makeRoot()
  const dots = path.join(root, "dots")
  fs.mkdirSync(dots)
  const real = path.join(dots, "made.lua")
  fs.writeFileSync(real, "made\n"); fs.chmodSync(real, 0o777)
  const f = path.join(root, "made.lua")
  fs.writeFileSync(f, "made\n"); fs.chmodSync(f, 0o777)
  const r = raced(root, `ln -s ${JSON.stringify(real)} "$target.l" && mv -T -- "$target.l" "$target"`)(["remove", f, sha("made\n")])
  assert.equal(r.code, 4, r.err)
  assert.ok(fs.lstatSync(f).isSymbolicLink())
  assert.equal(fs.readFileSync(real, "utf8"), "made\n")
  assert.deepEqual(others(root).sort(), ["dots", "made.lua"])
})

// A record left by 2.0.5 (five lines, no identity) of a write stopped
// before its swap: the staged file beside the untouched target is the dock's
// own, and is deleted rather than reported as another program's version.
test("a_record_from_2_0_5_of_a_write_stopped_before_the_swap_is_finished", () => {
  const { root, state, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "old\n"); fs.chmodSync(f, 0o644)
  const side = path.join(root, ".config.toml.omarchy-dock-qml-4242")
  fs.writeFileSync(side, "new\n"); fs.chmodSync(side, 0o644)
  const permOf = p => spawnSync("bash", ["-c", '{ stat -c %u:%g:%a -- "$1" && getfacl -cpE -- "$1"; } 2>/dev/null | sha256sum | cut -c1-64', "_", p]).stdout.toString().trim()
  const dir = path.join(state, "omarchy-dock", "replace")
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.chmodSync(path.join(state, "omarchy-dock"), 0o700)
  fs.writeFileSync(path.join(dir, sha(f) + ".pending"), ["write", "4242", sha("old\n"), sha("new\n"), permOf(f), ""].join("\n"))
  const s = run(["settle", "write", f, sha("old\n"), "4"], "new\n")
  assert.equal(s.code, 1, s.err)
  assert.match(s.err, /stopped before it changed anything/)
  assert.equal(fs.readFileSync(f, "utf8"), "old\n")
  assert.deepEqual(others(root), ["config.toml"])
})

// What a symlink to nothing points at may only be unmounted: creating it
// there would put a file with nothing but the dock's edit in its place.
test("a_file_behind_a_symlink_to_nothing_is_not_created", () => {
  const { root, run } = makeRoot()
  const dotfiles = path.join(root, "dotfiles")
  fs.mkdirSync(dotfiles)
  fs.symlinkSync(path.join(dotfiles, "config.toml"), path.join(root, "file"))
  fs.symlinkSync("file", path.join(root, "twice"))
  fs.symlinkSync(path.join(root, "unmounted"), path.join(root, "folder"))
  for (const p of ["file", "twice", "folder/config.toml", "folder/a/config.toml"]) {
    const f = path.join(root, p)
    for (const args of [["read", f], ["write", f, "none", "4"], ["settle", "write", f, "none", "4"]]) {
      const r = run(args, "new\n")
      assert.equal(r.code, 1, args.join(" "))
      assert.match(r.err, /symlink to nothing/, args.join(" "))
      assert.equal(r.out.toString(), "")
    }
  }
  assert.deepEqual(fs.readdirSync(dotfiles), [])
  assert.deepEqual(fs.readdirSync(root).sort(), ["dotfiles", "file", "folder", "twice"])
  // A folder that is simply not there yet is still made.
  const fresh = path.join(root, "new", "dir", "config.toml")
  assert.equal(run(["read", fresh]).out.toString(), "none\n")
  assert.equal(run(["write", fresh, "none", "4"], "new\n").code, 0)
  assert.equal(fs.readFileSync(fresh, "utf8"), "new\n")
})

// The write it settles can still be at work, stalled and holding the lock:
// whether the file was changed is then not known, and "no" would be a guess.
test("a_settle_that_cannot_get_the_lock_does_not_say_nothing_was_written", () => {
  const { root, run } = makeRoot()
  const f = path.join(root, "config.toml")
  fs.writeFileSync(f, "new\n")
  const bin = path.join(root, "bin")
  fs.mkdirSync(bin)
  // What flock does once its wait is over.
  fs.writeFileSync(path.join(bin, "flock"), "#!/bin/sh\nexit 1\n", { mode: 0o755 })
  const env = { PATH: bin + ":" + process.env.PATH }
  for (const args of [["write", f, sha("old\n"), "4"], ["remove", f, sha("old\n")]]) {
    const s = run(["settle", ...args], "new\n", env)
    assert.equal(s.code, 5, s.err)
    assert.match(s.err, /not finished|still/)
    const plain = run(args, "new\n", env)
    assert.equal(plain.code, 1, plain.err)
    assert.match(plain.err, /busy/)
  }
  assert.equal(fs.readFileSync(f, "utf8"), "new\n")
})
