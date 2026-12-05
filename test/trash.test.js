const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")

const SCRIPT = path.join(__dirname, "..", "bin", "trash")
const ROOT_CLEANUP = []

// A throwaway Trash under a mkdtemp tree. HOME and XDG_DATA_HOME both point
// inside it, so the real Trash is never reachable from here.
function makeTrash(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dock-trash-"))
  ROOT_CLEANUP.push(root)
  const data = path.join(root, "data")
  const files = path.join(data, "Trash", "files")
  const info = path.join(data, "Trash", "info")
  if (!opts.bare) {
    fs.mkdirSync(files, { recursive: true })
    fs.mkdirSync(info, { recursive: true })
  }
  const run = (args, extraEnv = {}, unset = []) => {
    const env = { PATH: process.env.PATH, HOME: root, XDG_DATA_HOME: data, ...extraEnv }
    for (const k of unset) delete env[k]
    const r = spawnSync(SCRIPT, args, { env, encoding: "utf8" })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const record = (name, text) => {
    fs.writeFileSync(path.join(info, name + ".trashinfo"),
      text ?? `[Trash Info]\nPath=/x/${name}\nDeletionDate=2026-11-12T10:00:00\n`)
  }
  return { root, data, files, info, run, record }
}

test.after(() => { for (const r of ROOT_CLEANUP) fs.rmSync(r, { recursive: true, force: true }) })

const RECORD = "[Trash Info]\nPath=/home/u/a.txt\nDeletionDate=2026-09-27T12:00:00\n"
const exists = p => { try { fs.lstatSync(p); return true } catch { return false } }

test("deleting_from_the_trash_takes_the_record_and_nothing_outside", () => {
  const t = makeTrash()
  fs.mkdirSync(path.join(t.files, "folder", "inner"), { recursive: true })
  fs.writeFileSync(path.join(t.files, "a.txt"), "x")
  t.record("a.txt", RECORD)
  t.record("folder", RECORD)
  fs.writeFileSync(path.join(t.root, "outside.txt"), "x")

  let r = t.run(["delete", path.join(t.files, "a.txt")])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, "deleted 1\n")
  assert.ok(!exists(path.join(t.files, "a.txt")) && !exists(path.join(t.info, "a.txt.trashinfo")))
  r = t.run(["delete", path.join(t.files, "folder")])
  assert.equal(r.code, 0, r.err)
  assert.ok(!exists(path.join(t.files, "folder")) && !exists(path.join(t.info, "folder.trashinfo")))

  // Only direct children of the trash's files directory.
  assert.notEqual(t.run(["delete", path.join(t.root, "outside.txt")]).code, 0)
  assert.notEqual(t.run(["delete", t.files]).code, 0)
  assert.ok(exists(path.join(t.root, "outside.txt")) && exists(t.files))
})

test("only_entries_with_a_trash_record_are_deleted", () => {
  const t = makeTrash()
  fs.writeFileSync(path.join(t.files, "trashed.txt"), "x")
  t.record("trashed.txt", RECORD)
  fs.writeFileSync(path.join(t.files, "unrecorded.txt"), "x")
  fs.writeFileSync(path.join(t.files, "fake.txt"), "x")
  t.record("fake.txt", "not a record")
  t.record("orphan", RECORD)

  assert.notEqual(t.run(["delete", path.join(t.files, "unrecorded.txt")]).code, 0)
  assert.notEqual(t.run(["delete", path.join(t.files, "fake.txt")]).code, 0)

  const r = t.run(["empty"])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, "deleted 2 kept 3 mounted 0\n")
  assert.ok(!exists(path.join(t.files, "trashed.txt")) && !exists(path.join(t.info, "orphan.trashinfo")))
  assert.ok(exists(path.join(t.files, "unrecorded.txt")) && exists(path.join(t.files, "fake.txt")))
  assert.ok(exists(path.join(t.info, "fake.txt.trashinfo")))
})

test("a_trashed_symlink_goes_but_not_what_it_points_at", () => {
  const t = makeTrash()
  fs.mkdirSync(path.join(t.root, "elsewhere"))
  fs.writeFileSync(path.join(t.root, "elsewhere", "keep.txt"), "x")
  fs.symlinkSync(path.join(t.root, "elsewhere"), path.join(t.files, "link"))
  t.record("link", RECORD)
  const r = t.run(["empty"])
  assert.equal(r.out, "deleted 1 kept 0 mounted 0\n")
  assert.ok(!exists(path.join(t.files, "link")))
  assert.ok(exists(path.join(t.root, "elsewhere", "keep.txt")))
})

test("a_linked_trash_directory_is_not_deleted_from", () => {
  // A symlinked Trash.
  let t = makeTrash({ bare: true })
  const target = path.join(t.root, "target")
  fs.mkdirSync(path.join(target, "files"), { recursive: true })
  fs.mkdirSync(path.join(target, "info"), { recursive: true })
  fs.writeFileSync(path.join(target, "files", "a"), "x")
  fs.writeFileSync(path.join(target, "info", "a.trashinfo"), RECORD)
  fs.mkdirSync(t.data, { recursive: true })
  fs.symlinkSync(target, path.join(t.data, "Trash"))
  let r = t.run(["empty"])
  assert.notEqual(r.code, 0)
  assert.match(r.err, /not a real directory/)
  assert.notEqual(t.run(["delete", path.join(t.files, "a")]).code, 0)
  assert.ok(exists(path.join(target, "files", "a")))

  // The same trash, really there, works.
  fs.unlinkSync(path.join(t.data, "Trash"))
  fs.renameSync(target, path.join(t.data, "Trash"))
  r = t.run(["empty"])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, "deleted 1 kept 0 mounted 0\n")

  // A symlinked files inside a real Trash is refused too.
  t = makeTrash()
  fs.writeFileSync(path.join(t.root, "victim"), "x")
  fs.rmSync(t.files, { recursive: true })
  fs.symlinkSync(t.root, t.files)
  t.record("victim", RECORD)
  r = t.run(["empty"])
  assert.notEqual(r.code, 0)
  assert.ok(exists(path.join(t.root, "victim")))
})

test("a_path_climbing_out_of_files_is_refused", () => {
  const t = makeTrash()
  fs.writeFileSync(path.join(t.root, "outside.txt"), "x")
  fs.mkdirSync(path.join(t.files, "dir"))
  fs.writeFileSync(path.join(t.files, "dir", "inner"), "x")
  t.record("outside.txt", RECORD)
  t.record("inner", RECORD)
  t.record("dir", RECORD)
  fs.writeFileSync(path.join(t.files, "x"), "x")
  t.record("x", RECORD)
  for (const p of [
    t.files + "/../outside.txt",
    t.files + "/dir/inner",
    "x",
    t.files + "/..",
    t.files + "/",
    t.files + "//x",
    t.files + "/./x",
    "",
  ]) {
    const r = t.run(["delete", p])
    assert.notEqual(r.code, 0, `refused: ${JSON.stringify(p)}`)
    assert.match(r.err, /outside the Trash/)
  }
  assert.ok(exists(path.join(t.root, "outside.txt")))
  assert.ok(exists(path.join(t.files, "dir", "inner")))
  assert.ok(exists(path.join(t.files, "x")))
})

test("odd_names_are_names_not_options", () => {
  const t = makeTrash()
  const names = ["-rf", "a b", "line\nbreak", "-", "--no-preserve-root"]
  for (const n of names) {
    fs.writeFileSync(path.join(t.files, n), "x")
    t.record(n, RECORD)
  }
  fs.writeFileSync(path.join(t.files, "survivor"), "x")
  // delete takes one by absolute path
  const r1 = t.run(["delete", path.join(t.files, "-rf")])
  assert.equal(r1.code, 0, r1.err)
  assert.ok(!exists(path.join(t.files, "-rf")))
  const r = t.run(["empty"])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, "deleted 4 kept 1 mounted 0\n")
  assert.deepEqual(fs.readdirSync(t.files), ["survivor"])
  assert.deepEqual(fs.readdirSync(t.info), [])
})

test("a_link_inside_a_trashed_directory_keeps_its_target", () => {
  const t = makeTrash()
  fs.mkdirSync(path.join(t.root, "precious"))
  fs.writeFileSync(path.join(t.root, "precious", "keep.txt"), "x")
  fs.mkdirSync(path.join(t.files, "dir"))
  fs.symlinkSync(path.join(t.root, "precious"), path.join(t.files, "dir", "link"))
  fs.writeFileSync(path.join(t.files, "dir", "plain"), "x")
  t.record("dir", RECORD)
  const r = t.run(["empty"])
  assert.equal(r.out, "deleted 1 kept 0 mounted 0\n")
  assert.ok(!exists(path.join(t.files, "dir")))
  assert.ok(exists(path.join(t.root, "precious", "keep.txt")))
})

test("a_symlinked_record_is_not_a_record", () => {
  const t = makeTrash()
  fs.writeFileSync(path.join(t.root, "real.trashinfo"), RECORD)
  fs.writeFileSync(path.join(t.files, "a"), "x")
  fs.symlinkSync(path.join(t.root, "real.trashinfo"), path.join(t.info, "a.trashinfo"))
  assert.notEqual(t.run(["delete", path.join(t.files, "a")]).code, 0)
  const r = t.run(["empty"])
  assert.equal(r.out, "deleted 0 kept 2 mounted 0\n")
  assert.ok(exists(path.join(t.files, "a")))
  assert.ok(exists(path.join(t.root, "real.trashinfo")))
})

test("a_record_is_read_only_to_64_kib", () => {
  const t = makeTrash()
  fs.writeFileSync(path.join(t.files, "late"), "x")
  fs.writeFileSync(path.join(t.info, "late.trashinfo"),
    "[Trash Info]\n" + "# pad\n".repeat(11000) + "Path=/x/late\nDeletionDate=2026-11-12T10:00:00\n")
  assert.ok(fs.statSync(path.join(t.info, "late.trashinfo")).size > 65536)
  assert.notEqual(t.run(["delete", path.join(t.files, "late")]).code, 0)
  assert.equal(t.run(["empty"]).out, "deleted 0 kept 2 mounted 0\n")
  assert.ok(exists(path.join(t.files, "late")))
})

test("a_record_whose_item_is_gone_is_cleared", () => {
  const t = makeTrash()
  t.record("gone", RECORD)
  const r = t.run(["empty"])
  assert.equal(r.out, "deleted 1 kept 0 mounted 0\n")
  assert.ok(!exists(path.join(t.info, "gone.trashinfo")))
})

test("it_refuses_to_run_as_root", () => {
  const t = makeTrash()
  fs.writeFileSync(path.join(t.files, "a"), "x")
  t.record("a", RECORD)
  const shim = path.join(t.root, "shim")
  fs.mkdirSync(shim)
  fs.writeFileSync(path.join(shim, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 })
  const env = { PATH: shim + ":" + process.env.PATH }
  for (const args of [["empty"], ["delete", path.join(t.files, "a")]]) {
    const r = t.run(args, env)
    assert.notEqual(r.code, 0)
    assert.match(r.err, /refusing to run as root/)
  }
  assert.ok(exists(path.join(t.files, "a")))
})

test("it_refuses_without_a_home", () => {
  const t = makeTrash()
  fs.writeFileSync(path.join(t.files, "a"), "x")
  t.record("a", RECORD)
  let r = t.run(["empty"], {}, ["HOME", "XDG_DATA_HOME"])
  assert.notEqual(r.code, 0)
  assert.match(r.err, /no HOME/)

  // A relative XDG_DATA_HOME falls back to HOME/.local/share, never to `.`.
  const cwdTrash = path.join(t.root, "rel", "Trash")
  fs.mkdirSync(path.join(cwdTrash, "files"), { recursive: true })
  fs.mkdirSync(path.join(cwdTrash, "info"), { recursive: true })
  fs.writeFileSync(path.join(cwdTrash, "files", "b"), "x")
  fs.writeFileSync(path.join(cwdTrash, "info", "b.trashinfo"), RECORD)
  const env = { PATH: process.env.PATH, HOME: t.root, XDG_DATA_HOME: "rel" }
  const s = spawnSync(SCRIPT, ["empty"], { env, encoding: "utf8", cwd: t.root })
  assert.notEqual(s.status, 0)
  assert.match(s.stderr, /\.local\/share\/Trash/)
  assert.ok(exists(path.join(cwdTrash, "files", "b")))
  assert.ok(exists(path.join(t.files, "a")))
})

test("odd_record_names_never_reach_the_files_directory", () => {
  const t = makeTrash()
  fs.writeFileSync(path.join(t.files, "keep.txt"), "x")
  for (const n of ["", ".", ".."]) fs.writeFileSync(path.join(t.info, n + ".trashinfo"), RECORD)
  const r = t.run(["empty"])
  assert.equal(r.code, 0, r.err)
  assert.ok(exists(t.files), "files survives")
  assert.ok(exists(path.join(t.files, "keep.txt")), "keep.txt survives")
  // Not records of anything: left where they are.
  assert.ok(exists(path.join(t.info, ".trashinfo")))
  assert.ok(exists(path.join(t.info, "..trashinfo")))
  assert.ok(exists(path.join(t.info, "...trashinfo")))
  // delete never takes the directories themselves either.
  for (const p of [t.files, t.files + "/.", t.files + "/..", t.info, t.info + "/"]) {
    assert.notEqual(t.run(["delete", p]).code, 0, p)
  }
  assert.ok(exists(t.files) && exists(t.info))
})

// A copy of the helper that reads the given file in place of
// /proc/self/mountinfo, so a mount can be shown without mounting anything.
function withMounts(t, mountinfo, data = t.data) {
  const fake = path.join(t.root, "mountinfo")
  if (mountinfo !== null) fs.writeFileSync(fake, mountinfo)
  const copy = path.join(t.root, "trash-copy")
  fs.writeFileSync(copy, fs.readFileSync(SCRIPT, "utf8").split("/proc/self/mountinfo").join(fake))
  fs.chmodSync(copy, 0o755)
  return args => {
    const env = { PATH: process.env.PATH, HOME: t.root, XDG_DATA_HOME: data }
    const r = spawnSync(copy, args, { env, encoding: "utf8" })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
}
// One mountinfo line for a mount at `at`, escaped the way the kernel does.
const mountLine = (n, at) =>
  `${n} 1 0:${n} / ${at.replace(/\\/g, "\\134").replace(/ /g, "\\040").replace(/\t/g, "\\011").replace(/\n/g, "\\012")} rw - ext4 /dev/x rw\n`

test("an_item_that_is_or_holds_a_mount_point_is_never_deleted", () => {
  const t = makeTrash()
  const real = fs.realpathSync(t.files)
  // A mount as the item itself (a name with a space), one deep inside a
  // folder, and one on a file.
  for (const n of ["my mount", "folder", "file.txt", "plain", "folder-other"]) t.record(n, RECORD)
  fs.mkdirSync(path.join(t.files, "my mount"))
  fs.writeFileSync(path.join(t.files, "my mount", "data"), "x")
  fs.mkdirSync(path.join(t.files, "folder", "a", "b"), { recursive: true })
  fs.writeFileSync(path.join(t.files, "folder", "a", "b", "data"), "x")
  fs.writeFileSync(path.join(t.files, "file.txt"), "x")
  fs.writeFileSync(path.join(t.files, "plain"), "x")
  fs.mkdirSync(path.join(t.files, "folder-other"))
  const run = withMounts(t,
    mountLine(20, "/") +
    mountLine(21, real) +                                   // the files directory itself: not inside any item
    mountLine(22, path.join(real, "my mount")) +
    mountLine(23, path.join(real, "folder", "a", "b")) +
    mountLine(24, path.join(real, "file.txt")) +
    mountLine(25, path.join(real, "plainX")) +              // only starts with an item's name
    mountLine(26, path.join(real, "folder-other") + "X"))

  for (const n of ["my mount", "folder", "file.txt"]) {
    const r = run(["delete", path.join(t.files, n)])
    assert.notEqual(r.code, 0, n)
    assert.match(r.err, /mount/, n)
  }
  const r = run(["empty"])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, "deleted 2 kept 0 mounted 3\n")
  assert.ok(exists(path.join(t.files, "my mount", "data")))
  assert.ok(exists(path.join(t.files, "folder", "a", "b", "data")))
  assert.ok(exists(path.join(t.files, "file.txt")))
  for (const n of ["my mount", "folder", "file.txt"]) assert.ok(exists(path.join(t.info, n + ".trashinfo")), n)
  // A mount whose name only starts with an item's name does not hold it.
  assert.ok(!exists(path.join(t.files, "plain")) && !exists(path.join(t.files, "folder-other")))
})

test("nothing_is_deleted_when_the_mount_table_cannot_be_read", () => {
  for (const table of [null, "", "1 2 3\n"]) {          // missing, empty, a line with no mount point
    const t = makeTrash()
    fs.writeFileSync(path.join(t.files, "a.txt"), "x")
    t.record("a.txt", RECORD)
    const run = withMounts(t, table)
    let r = run(["delete", path.join(t.files, "a.txt")])
    assert.notEqual(r.code, 0, String(table))
    assert.match(r.err, /cannot read the mount table/, String(table))
    r = run(["empty"])
    assert.notEqual(r.code, 0, String(table))
    assert.match(r.err, /cannot read the mount table/, String(table))
    assert.ok(exists(path.join(t.files, "a.txt")) && exists(path.join(t.info, "a.txt.trashinfo")), String(table))
  }
})

test("a_mount_is_found_through_a_symlinked_data_directory", () => {
  // ~/.local/share as a link (stow-style dotfiles): the mount table names
  // the real path, so the item's path must be resolved before comparing.
  const t = makeTrash()
  fs.mkdirSync(path.join(t.files, "m", "deep"), { recursive: true })
  t.record("m", RECORD)
  const linked = path.join(t.root, "linked-data")
  fs.symlinkSync(t.data, linked)
  const run = withMounts(t, mountLine(20, "/") + mountLine(21, path.join(fs.realpathSync(t.files), "m", "deep")), linked)
  assert.notEqual(run(["delete", path.join(linked, "Trash", "files", "m")]).code, 0)
  assert.equal(run(["empty"]).out, "deleted 0 kept 0 mounted 1\n")
  assert.ok(exists(path.join(t.files, "m", "deep")))
})

test("mount_points_with_a_tab_newline_or_backslash_are_matched", () => {
  const t = makeTrash()
  const real = fs.realpathSync(t.files)
  const names = ["tab\there", "new\nline", "back\\slash", "back\\040slash"]
  for (const n of names) { fs.mkdirSync(path.join(t.files, n)); t.record(n, RECORD) }
  // A decoy whose escaped form is what a decoder that ignores \134 would see.
  fs.mkdirSync(path.join(t.files, "back 040slash")); t.record("back 040slash", RECORD)
  const run = withMounts(t, mountLine(20, "/") + names.map((n, i) => mountLine(30 + i, path.join(real, n))).join(""))
  for (const n of names) assert.notEqual(run(["delete", path.join(t.files, n)]).code, 0, JSON.stringify(n))
  assert.equal(run(["empty"]).out, "deleted 1 kept 0 mounted 4\n")
  for (const n of names) assert.ok(exists(path.join(t.files, n)), JSON.stringify(n))
  assert.ok(!exists(path.join(t.files, "back 040slash")))
})
