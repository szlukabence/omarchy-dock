const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync, execFileSync } = require("node:child_process")
const { loadEngine } = require("./harness")
const R = loadEngine("readfile.js")
const COMMONS = "/usr/share/omarchy/shell/Commons/qmldir"

function read(file) {
  const argv = R.readArgv(file)
  const r = spawnSync(argv[0], argv.slice(1), { encoding: "utf8", maxBuffer: 1 << 26, timeout: 5000 })
  return { code: r.status, out: r.stdout, err: r.stderr.trim() }
}

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-read-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test("a_file_is_read_whole_and_through_a_symlink", t => {
  const dir = tmp(t)
  const text = "# é\n[dock]\nx = 1\n\n"
  fs.writeFileSync(path.join(dir, "-c.toml"), text)
  fs.symlinkSync("-c.toml", path.join(dir, "link"))
  assert.deepEqual(read(path.join(dir, "-c.toml")), { code: 0, out: text, err: "" })
  assert.equal(read(path.join(dir, "link")).out, text)
})

test("a_missing_file_is_told_from_one_that_cannot_be_read", t => {
  const dir = tmp(t)
  assert.equal(read(path.join(dir, "none")).code, R.MISSING)
  assert.equal(read(dir).code, 1)
  assert.equal(read(dir).err, "not a regular file")
})

// The dock takes "missing" for an empty config and acts on the defaults.
test("a_file_that_cannot_be_reached_is_not_missing", t => {
  const dir = tmp(t)
  fs.symlinkSync("/nonexistent/dotfiles", path.join(dir, "folder"))
  fs.symlinkSync("/nonexistent/config.toml", path.join(dir, "file"))
  for (const p of ["file", "folder/config.toml", "folder/a/config.toml"]) {
    const r = read(path.join(dir, p))
    assert.equal(r.code, R.UNREACHABLE, p)
    assert.match(r.err, /symlink/, p)
  }
  assert.equal(read(path.join(dir, "No such file or directory", "x")).code, R.MISSING, "no folder either")
  if (process.getuid() === 0) return
  const closed = path.join(dir, "closed")
  fs.mkdirSync(closed)
  fs.writeFileSync(path.join(closed, "config.toml"), "x = 1\n")
  fs.chmodSync(closed, 0)
  const r = read(path.join(closed, "config.toml"))
  fs.chmodSync(closed, 0o700)
  assert.equal(r.code, 1)
  assert.match(r.err, /Permission denied/)
})

test("a_pipe_is_never_opened", t => {
  const fifo = path.join(tmp(t), "fifo")
  execFileSync("mkfifo", [fifo])
  assert.equal(read(fifo).code, 1)
})

test("a_file_over_1_MiB_is_refused_and_one_of_exactly_1_MiB_is_not", t => {
  const file = path.join(tmp(t), "c")
  fs.writeFileSync(file, "x".repeat(1048576))
  assert.equal(read(file).out.length, 1048576)
  fs.writeFileSync(file, "x".repeat(1048577))
  assert.deepEqual(read(file), { code: 1, out: "", err: "over 1 MiB" })
})

// FileView has no size limit: it may watch the user's own files, not load them.
test("the_users_files_are_only_watched_by_FileView", () => {
  const root = path.join(__dirname, "..")
  const service = fs.readFileSync(path.join(root, "Service.qml"), "utf8")
  assert.doesNotMatch(service, /\bFileView \{/)
  assert.match(fs.readFileSync(path.join(root, "UserFile.qml"), "utf8"), /preload: false/)
})

// An imported type wins over a file beside it: the shell's own Commons has a
// WatchedFile. Runs where Omarchy is installed.
test("no_component_shares_a_name_with_the_shells_commons", { skip: !fs.existsSync(COMMONS) }, () => {
  const theirs = fs.readFileSync(COMMONS, "utf8").split("\n").map(l => (/([\w-]+)\.qml\s*$/.exec(l) || [])[1]).filter(Boolean)
  assert.ok(theirs.includes("Color"))
  const ours = fs.readdirSync(path.join(__dirname, "..")).filter(f => f.endsWith(".qml")).map(f => f.slice(0, -4))
  assert.deepEqual(ours.filter(n => theirs.includes(n)), [])
})

test("only_an_answer_about_the_file_is_final", () => {
  assert.equal(R.answered(0), true)
  assert.equal(R.answered(R.MISSING), true)
  assert.equal(R.answered(1), true, "it cannot be read, and the reason was given")
  // What a symlink points at can be mounted any moment.
  for (const code of [-1, 2, R.UNREACHABLE, 9, 15, 137, 254]) assert.equal(R.answered(code), false, String(code))
})
