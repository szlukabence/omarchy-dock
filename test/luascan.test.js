const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")

const SCRIPT = path.join(__dirname, "..", "bin", "luascan")
const CLEANUP = []
const isRoot = process.getuid() === 0

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dock-luascan-"))
  CLEANUP.push(root)
  return root
}
function scan(root, dirs) {
  const r = spawnSync(SCRIPT, dirs, { env: { PATH: process.env.PATH, HOME: root } })
  return { code: r.status, list: JSON.parse(r.stdout.toString()) }
}
test.after(() => {
  for (const r of CLEANUP) {
    try { fs.chmodSync(path.join(r, "a", "locked.lua"), 0o644) } catch {}
    fs.rmSync(r, { recursive: true, force: true })
  }
})

test("luascan_lists_lua_files_with_their_text", () => {
  const root = tree()
  fs.mkdirSync(path.join(root, "a", "b"), { recursive: true })
  fs.writeFileSync(path.join(root, "c.lua"), "-- c\n")
  fs.writeFileSync(path.join(root, "a", "b", "z.lua"), "-- z\n")
  fs.writeFileSync(path.join(root, "a", "b.lua"), "-- b\n")
  fs.writeFileSync(path.join(root, "c.txt"), "no\n")
  const r = scan(root, [root])
  assert.equal(r.code, 0)
  assert.deepEqual(r.list, [
    { path: path.join(root, "a", "b.lua"), text: "-- b\n" },
    { path: path.join(root, "a", "b", "z.lua"), text: "-- z\n" },
    { path: path.join(root, "c.lua"), text: "-- c\n" },
  ])
})

test("luascan_skips_unreadable_and_non_utf8_files", () => {
  const root = tree()
  fs.mkdirSync(path.join(root, "a"))
  fs.writeFileSync(path.join(root, "a", "ok.lua"), "ok\n")
  fs.writeFileSync(path.join(root, "a", "bad.lua"), Buffer.from([0x61, 0xff, 0x0a]))
  fs.writeFileSync(path.join(root, "a", "locked.lua"), "x\n")
  if (!isRoot) fs.chmodSync(path.join(root, "a", "locked.lua"), 0)
  const r = scan(root, [root])
  assert.equal(r.code, 0)
  assert.deepEqual(r.list.map(e => path.basename(e.path)), ["ok.lua"])
})

test("luascan_of_missing_dirs_is_an_empty_list", () => {
  const root = tree()
  const r = scan(root, [path.join(root, "nope")])
  assert.equal(r.code, 0)
  assert.deepEqual(r.list, [])
  assert.deepEqual(scan(root, []).list, [])
})

test("luascan_survives_a_directory_loop", () => {
  const root = tree()
  fs.mkdirSync(path.join(root, "d"))
  fs.writeFileSync(path.join(root, "d", "one.lua"), "1\n")
  fs.symlinkSync(".", path.join(root, "d", "loop"))
  const r = scan(root, [root])
  assert.equal(r.code, 0)
  assert.ok(r.list.some(e => e.path === path.join(root, "d", "one.lua")))
})

test("luascan_skips_a_file_over_1_mib", () => {
  const root = tree()
  fs.mkdirSync(path.join(root, "a"))
  fs.writeFileSync(path.join(root, "a", "big.lua"), "-- " + "x".repeat(1048576) + "\n")
  fs.writeFileSync(path.join(root, "a", "small.lua"), "-- small\n")
  const r = scan(root, [path.join(root, "a")])
  assert.equal(r.code, 0)
  assert.deepEqual(r.list.map(e => path.basename(e.path)), ["small.lua"])
})
