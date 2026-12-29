const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const S = loadEngine("stacks.js")

const rec = (type, t, name) => `${type}\t${t}\t${name}\0`

test("downloads_in_progress_are_counted_by_their_browsers_suffix", () => {
  const names = ["done.zip", "Unconfirmed 1234.crdownload", "video.mp4.part", "notes.txt"]
  assert.equal(S.activeDownloads(names), 2)
  assert.equal(S.isPartial("a.crdownload"), true)
  assert.equal(S.isPartial("partial.zip"), false)
  assert.equal(S.isPartial("A.PART"), false, "case-sensitive")
  assert.equal(S.isPartial(".part"), false, "a dotfile has no extension")
  // A folder that is not there has nothing downloading.
  assert.equal(S.activeDownloads([]), 0)
})

test("recent_lists_newest_first_and_skips_dotfiles", () => {
  const entries = S.parseListing(
    rec("f", "100.5", "old.txt") + rec("f", "150.0", ".hidden") + rec("f", "200.25", "new.txt"))
  const names = S.recent(entries, 10).map(e => e.name)
  assert.deepEqual(names, ["new.txt", "old.txt"], "dotfiles excluded, newest first")
  assert.equal(S.recent(entries, 1).length, 1, "limit honoured")
})

test("a_missing_directory_is_empty_rather_than_an_error", () => {
  assert.deepEqual(S.parseListing(""), [])
  assert.deepEqual(S.recent([], 5), [])
})

test("a_listing_parses_names_types_and_times", () => {
  const got = S.parseListing(
    rec("d", "10.5", "folder") + rec("f", "11", "a\tb") + rec("l", "12.25", "line\nbreak"))
  assert.deepEqual(got, [
    { name: "folder", is_dir: true, mtime: 10.5 },
    { name: "a\tb", is_dir: false, mtime: 11 },
    { name: "line\nbreak", is_dir: false, mtime: 12.25 },
  ])
})

test("entries_without_a_time_go_last_by_name", () => {
  const entries = [
    { name: "z", is_dir: false, mtime: null },
    { name: "a", is_dir: false, mtime: null },
    { name: "m", is_dir: false, mtime: 5 },
  ]
  assert.deepEqual(S.recent(entries, 10).map(e => e.name), ["m", "a", "z"])
})

test("headings_count_what_is_shown", () => {
  assert.equal(S.heading("Docs", 0), "Docs — empty")
  assert.equal(S.heading("Docs", 1), "Docs — 1 item")
  assert.equal(S.heading("Docs", 3), "Docs — 3 recent")
  assert.equal(S.heading("Docs", 12), "Docs — 12 recent")
  assert.equal(S.STACK_LIMIT, 12)
})

test("the_trash_heading_has_no_count", () => {
  assert.equal(S.trashHeading(0), "Trash — empty")
  assert.equal(S.trashHeading(1), "Trash")
  assert.equal(S.trashHeading(12), "Trash")
})

test("the_download_dir_is_read_like_xdg_user_dirs", () => {
  const home = "/home/u"
  assert.equal(S.downloadDir('XDG_DOWNLOAD_DIR="$HOME/Downloads"\n', home), "/home/u/Downloads")
  assert.equal(S.downloadDir('XDG_DESKTOP_DIR="$HOME/Desktop"\nXDG_DOWNLOAD_DIR="/data/dl"\n', home), "/data/dl")
  assert.equal(S.downloadDir('XDG_DESKTOP_DIR="$HOME/Desktop"\n', home), null)
  assert.equal(S.downloadDir('# XDG_DOWNLOAD_DIR="$HOME/Downloads"\n', home), null)
  assert.equal(S.downloadDir("", home), null)
  assert.equal(S.downloadDir('XDG_DOWNLOAD_DIR="relative/dir"\n', home), null)
})

test("the_trash_notice_counts_and_explains_what_was_left", () => {
  const n = (d, k) => S.trashNotice(d, k)
  assert.deepEqual(n(1, 0), { headline: "Trash emptied", body: "1 item deleted" })
  assert.equal(n(3, 0).body, "3 items deleted")
  assert.equal(n(2, 1).body, "2 items deleted. 1 left: nothing in the Trash says it is trash")
  assert.equal(n(2, 4).body, "2 items deleted. 4 left: nothing in the Trash says they are trash")
  // Kept because something is mounted at or inside them: said as such.
  assert.equal(S.trashNotice(1, 0, 1).body, "1 item deleted. 1 kept: something is mounted in it")
  assert.equal(S.trashNotice(0, 2, 3).body,
    "0 items deleted. 3 kept: something is mounted in them. 2 left: nothing in the Trash says they are trash")
})

test("empty_trash_reads_the_mounted_count_and_a_refused_delete_is_told", () => {
  const service = require("fs").readFileSync(require("path").join(__dirname, "..", "Service.qml"), "utf8")
  const empty = service.slice(service.indexOf("function trashEmpty()"), service.indexOf("// ── the system tray"))
  assert.match(empty, /Stacks\.trashNotice\(Number\(m\[1\]\), Number\(m\[2\]\), Number\(m\[3\] \|\| 0\)\)/)
  assert.match(empty, /deleted \(\\d\+\) kept \(\\d\+\)\(\?: mounted \(\\d\+\)\)\?/)
  const del = service.slice(service.indexOf('case "trash_delete":'), service.indexOf('case "trash_empty":'))
  assert.match(del, /if \(code !== 0\) root\.sendNotice\("", "Couldn't delete for good", root\.firstLine\(err\)\)/)
})

test("stack_rows_for_a_folder_and_for_the_trash", () => {
  const e = [{ name: "a.txt", is_dir: false, mtime: 2 }, { name: "d", is_dir: true, mtime: 1 }]
  const folder = { kind: "folder", label: "Docs", path: "/h/Docs" }
  assert.deepEqual(S.stackRows(folder, e), [
    { kind: "heading", text: "Docs — 2 recent" },
    { kind: "file", name: "a.txt", path: "/h/Docs/a.txt", is_dir: false, trash: false },
    { kind: "file", name: "d", path: "/h/Docs/d", is_dir: true, trash: false },
    { kind: "separator" },
    { kind: "open_folder", path: "/h/Docs", label: "Open folder" },
  ])
  const trash = { kind: "trash", label: "Trash", path: "/h/Trash/files" }
  assert.deepEqual(S.stackRows(trash, e), [
    { kind: "heading", text: "Trash" },
    { kind: "file", name: "a.txt", path: "/h/Trash/files/a.txt", is_dir: false, trash: true },
    { kind: "file", name: "d", path: "/h/Trash/files/d", is_dir: true, trash: true },
    { kind: "separator" },
    { kind: "empty_trash" },
    { kind: "separator" },
    { kind: "open_folder", path: "/h/Trash/files", label: "Open Trash folder" },
  ])
  assert.deepEqual(S.stackRows(trash, []), [
    { kind: "heading", text: "Trash — empty" },
    { kind: "separator" },
    { kind: "open_folder", path: "/h/Trash/files", label: "Open Trash folder" },
  ])
})

test("a_big_folder_is_cut_to_its_newest_before_it_reaches_the_shell", t => {
  const fs = require("node:fs"), path = require("node:path")
  const { spawnSync } = require("node:child_process")
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "dock-list-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const names = []
  for (let i = 0; i < 300; i++) {
    const name = i === 299 ? "new\nest\t" : "f" + i
    names.push(name)
    fs.writeFileSync(path.join(dir, name), "")
    fs.utimesSync(path.join(dir, name), 1000 + i, 1000 + i + 0.25)
    // Hidden ones are newer still, and must not crowd the others out.
    fs.writeFileSync(path.join(dir, ".h" + i), "")
  }
  fs.mkdirSync(path.join(dir, "folder"))
  const list = d => {
    const a = S.listArgv(d)
    const r = spawnSync(a[0], a.slice(1), { encoding: "utf8" })
    return S.parseListing(r.stdout)
  }
  const got = list(dir)
  assert.ok(got.length >= S.STACK_LIMIT && got.length <= S.LIST_MAX, String(got.length))
  const shown = S.recent(got, S.STACK_LIMIT)
  assert.deepEqual(shown.map(e => e.name), ["folder", ...names.slice(-(S.STACK_LIMIT - 1)).reverse()])
  assert.equal(shown[0].is_dir, true)
  assert.deepEqual(list(path.join(dir, "gone")), [])
  // A path that find would read as an expression or an option is no folder.
  for (const p of ["-delete", "-maxdepth", "sub", "", "(", "!"]) {
    const a = S.listArgv(p)
    const r = spawnSync(a[0], a.slice(1), { cwd: dir, encoding: "utf8" })
    assert.equal(r.stdout, "", p)
    assert.notEqual(r.status, 0, p)
  }
  assert.equal(fs.readdirSync(dir).length, 601)
})

test("a_folder_that_is_slow_to_list_shows_what_was_found_in_time", t => {
  const fs = require("node:fs"), path = require("node:path")
  const { spawnSync } = require("node:child_process")
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "dock-slow-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  // tr writes like find: what it has said stays with it until there is a block
  // of it, and is lost when it is stopped.
  fs.writeFileSync(path.join(dir, "find"), `#!/bin/sh\necho $$ > "${dir}/pid"\n{ printf 'f\\t10.5\\tfirst\\n'; exec sleep 30; } | tr '\\n' '\\0'\n`, { mode: 0o755 })
  const a = S.listArgv(dir)
  // The dock stops a listing after 10 seconds: it must be over by then.
  const r = spawnSync(a[0], a.slice(1), { encoding: "utf8", timeout: 9500, env: { PATH: dir + ":" + process.env.PATH } })
  assert.equal(r.error, undefined)
  assert.deepEqual(S.parseListing(r.stdout).map(e => e.name), ["first"])
  const pid = fs.readFileSync(path.join(dir, "pid"), "utf8").trim()
  const state = fs.existsSync(`/proc/${pid}/stat`) ? fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1][0] : "gone"
  assert.ok(["gone", "Z"].includes(state), "find is not left running: " + state)
})
