const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync, spawn } = require("child_process")
const { loadEngine } = require("./harness")
const B = loadEngine("barwidgets.js")

const SCRIPT = path.join(__dirname, "..", "bin", "swaphelper")
const CLEANUP = []
const isRoot = process.getuid() === 0

function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dock-swap-"))
  CLEANUP.push(root)
  const config = path.join(root, "config")
  const state = path.join(root, "state")
  fs.mkdirSync(path.join(config, "omarchy"), { recursive: true })
  fs.mkdirSync(state)
  const dir = path.join(state, "omarchy-dock")
  const run = (args, input, env) => {
    const r = spawnSync(SCRIPT, args, {
      env: { PATH: process.env.PATH, HOME: root, XDG_CONFIG_HOME: config, XDG_STATE_HOME: state, ...(env || {}) },
      input: input ?? "",
    })
    return { code: r.status, out: r.stdout.toString(), err: r.stderr.toString() }
  }
  const shellJson = obj => fs.writeFileSync(path.join(config, "omarchy", "shell.json"),
    typeof obj === "string" ? obj : JSON.stringify(obj))
  return { root, config, state, dir, run, shellJson }
}

test.after(() => {
  for (const r of CLEANUP) {
    try { fs.chmodSync(path.join(r, "config", "omarchy", "shell.json"), 0o644) } catch {}
    fs.rmSync(r, { recursive: true, force: true })
  }
})

const PLACEMENT = B.placementRecordText({ section: "left", index: 1, after: "omarchy.menu", before: null })
const PLUGIN = B.pluginRecordText("omarchy.dock")

test("view_keeps_only_ids", () => {
  const t = makeRoot()
  t.shellJson({
    bar: { layout: { left: [{ id: "argus", settings: { accessToken: "SECRET" } }, { id: "omarchy.workspaces" }], center: [], right: [] } },
    disabledPlugins: ["omarchy.lock"],
    secretTop: "SECRET2",
  })
  const r = t.run(["view"])
  assert.equal(r.code, 0, r.err)
  assert.ok(r.out.includes("argus"))
  assert.ok(!r.out.includes("SECRET"))
  assert.deepEqual(JSON.parse(r.out), {
    layout: { left: ["argus", "omarchy.workspaces"], centerBegin: [], center: [], centerEnd: [], right: [], tray: [] },
    disabledPlugins: ["omarchy.lock"],
  })
})

test("view_maps_plain_strings_and_missing_sections", () => {
  const t = makeRoot()
  t.shellJson({ bar: { layout: { left: ["a", { id: "b" }, { nope: 1 }, 7] } } })
  const r = t.run(["view"])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(JSON.parse(r.out), {
    layout: { left: ["a", "b", null, null], centerBegin: [], center: [], centerEnd: [], right: [], tray: [] },
    disabledPlugins: [],
  })
  t.shellJson({})
  assert.deepEqual(JSON.parse(t.run(["view"]).out), { layout: { left: [], centerBegin: [], center: [], centerEnd: [], right: [], tray: [] }, disabledPlugins: [] })
})

test("view_reads_every_bar_section", () => {
  const t = makeRoot()
  t.shellJson({ bar: { layout: {
    left: [{ id: "menu" }], centerBegin: [{ id: "omarchy.workspaces" }], center: [{ id: "clock" }],
    centerEnd: [{ id: "weather" }], right: [{ id: "omarchy.tray" }], tray: [{ id: "drawn" }],
  } } })
  const r = t.run(["view"])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(JSON.parse(r.out).layout, {
    left: ["menu"], centerBegin: ["omarchy.workspaces"], center: ["clock"],
    centerEnd: ["weather"], right: ["omarchy.tray"], tray: ["drawn"],
  })
})

test("view_is_none_only_for_a_missing_file", () => {
  const t = makeRoot()
  let r = t.run(["view"])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out.trim(), "none")
  t.shellJson("{ not json")
  r = t.run(["view"])
  assert.equal(r.code, 2)
  assert.notEqual(r.out.trim(), "none")
  if (!isRoot) {
    t.shellJson({})
    fs.chmodSync(path.join(t.config, "omarchy", "shell.json"), 0)
    r = t.run(["view"])
    assert.equal(r.code, 2)
    assert.notEqual(r.out.trim(), "none")
  }
})

test("record_round_trip_keeps_bytes", () => {
  const t = makeRoot()
  assert.equal(t.run(["record", "read", B.WIDGET_RECORD]).out.trim(), "none")
  let r = t.run(["record", "write", B.WIDGET_RECORD], PLACEMENT)
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.readFileSync(path.join(t.dir, B.WIDGET_RECORD), "utf8"), PLACEMENT)
  assert.equal(t.run(["record", "read", B.WIDGET_RECORD]).out, PLACEMENT)
  assert.equal(fs.statSync(t.dir).mode & 0o777, 0o700)
  assert.deepEqual(fs.readdirSync(t.dir).filter(n => n !== ".swap.lock"), [B.WIDGET_RECORD], "no temp file left")
  r = t.run(["record", "write", B.PLUGIN_RECORD], PLUGIN)
  assert.equal(r.code, 0, r.err)
  assert.equal(t.run(["record", "read", B.PLUGIN_RECORD]).out, PLUGIN)
})

test("delete_removes_our_record_and_an_absent_one_is_fine", () => {
  const t = makeRoot()
  t.run(["record", "write", B.WIDGET_RECORD], PLACEMENT)
  t.run(["record", "write", B.PLUGIN_RECORD], PLUGIN)
  assert.equal(t.run(["record", "delete", B.WIDGET_RECORD]).code, 0)
  assert.equal(t.run(["record", "delete", B.PLUGIN_RECORD]).code, 0)
  assert.deepEqual(fs.readdirSync(t.dir).filter(n => n !== ".swap.lock"), [])
  assert.equal(t.run(["record", "delete", B.PLUGIN_RECORD]).code, 0)
})

test("delete_takes_a_record_from_any_bar_section", () => {
  for (const section of ["centerBegin", "centerEnd", "tray"]) {
    const t = makeRoot()
    const text = B.placementRecordText({ section, index: 0, after: null, before: null })
    assert.equal(t.run(["record", "write", B.WIDGET_RECORD], text).code, 0)
    const r = t.run(["record", "delete", B.WIDGET_RECORD])
    assert.equal(r.code, 0, r.err)
    assert.ok(!fs.existsSync(path.join(t.dir, B.WIDGET_RECORD)))
  }
})

test("delete_refuses_a_foreign_record", () => {
  const t = makeRoot()
  fs.mkdirSync(t.dir)
  const plugin = path.join(t.dir, B.PLUGIN_RECORD)
  const widget = path.join(t.dir, B.WIDGET_RECORD)
  for (const text of ['{"id":"other"}', "garbage", "{}", "[]"]) {
    fs.writeFileSync(plugin, text)
    assert.equal(t.run(["record", "delete", B.PLUGIN_RECORD]).code, 3, text)
    assert.equal(fs.readFileSync(plugin, "utf8"), text)
  }
  for (const text of [PLUGIN, "garbage", '{"section":"up","index":1,"after":null,"before":null}',
    '{"section":"left","index":-1,"after":null,"before":null}', '{"section":"left","index":1.5,"after":null,"before":null}',
    '{"section":"left","after":null,"before":null}', '{"section":"left","index":1,"after":5,"before":null}']) {
    fs.writeFileSync(widget, text)
    assert.equal(t.run(["record", "delete", B.WIDGET_RECORD]).code, 3, text)
    assert.equal(fs.readFileSync(widget, "utf8"), text)
  }
})

test("delete_refuses_a_symlinked_record", () => {
  const t = makeRoot()
  fs.mkdirSync(t.dir)
  const target = path.join(t.root, "real.json")
  fs.writeFileSync(target, PLUGIN)
  fs.symlinkSync(target, path.join(t.dir, B.PLUGIN_RECORD))
  assert.equal(t.run(["record", "delete", B.PLUGIN_RECORD]).code, 3)
  assert.ok(fs.existsSync(target))
  assert.ok(fs.lstatSync(path.join(t.dir, B.PLUGIN_RECORD)).isSymbolicLink())
})

test("refuses_root", { skip: false }, () => {
  const t = makeRoot()
  const shim = path.join(t.root, "shim")
  fs.mkdirSync(shim)
  fs.writeFileSync(path.join(shim, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 })
  const env = { PATH: shim + ":" + process.env.PATH }
  for (const args of [["view"], ["record", "read", B.WIDGET_RECORD], ["record", "write", B.WIDGET_RECORD], ["record", "delete", B.WIDGET_RECORD]]) {
    const r = t.run(args, PLACEMENT, env)
    assert.equal(r.code, 1)
    assert.match(r.err, /refusing to run as root/)
  }
  assert.ok(!fs.existsSync(t.dir))
})

test("refuses_a_symlinked_state_dir", () => {
  const t = makeRoot()
  const elsewhere = path.join(t.root, "elsewhere")
  fs.mkdirSync(elsewhere)
  fs.writeFileSync(path.join(elsewhere, B.PLUGIN_RECORD), PLUGIN)
  fs.symlinkSync(elsewhere, t.dir)
  for (const args of [["record", "read", B.PLUGIN_RECORD], ["record", "write", B.PLUGIN_RECORD], ["record", "delete", B.PLUGIN_RECORD]]) {
    const r = t.run(args, PLUGIN)
    assert.equal(r.code, 1, args.join(" "))
    assert.match(r.err, /symlink/)
  }
  assert.ok(fs.existsSync(path.join(elsewhere, B.PLUGIN_RECORD)))
})

test("refuses_other_names", () => {
  const t = makeRoot()
  for (const name of ["../x", "foo.json", "hidden-bar-widget-omarchy.workspaces.json/../x", "", "-"]) {
    for (const verb of ["read", "write", "delete"]) {
      const r = t.run(["record", verb, name], "x")
      assert.equal(r.code, 1, verb + " " + name)
    }
  }
  assert.ok(!fs.existsSync(t.dir))
  assert.equal(t.run([]).code, 1)
  assert.equal(t.run(["nonsense"]).code, 1)
})

test("relative_xdg_state_home_falls_back_to_home", () => {
  const t = makeRoot()
  const r = t.run(["record", "write", B.PLUGIN_RECORD], PLUGIN, { XDG_STATE_HOME: "relative/state" })
  assert.equal(r.code, 0, r.err)
  assert.ok(fs.existsSync(path.join(t.root, ".local", "state", "omarchy-dock", B.PLUGIN_RECORD)))
  assert.ok(!fs.existsSync(path.join(process.cwd(), "relative")))
})

test("a_relative_or_unset_base_is_refused", () => {
  const t = makeRoot()
  const bare = { PATH: process.env.PATH }
  const run = (env, args, input) => {
    const r = spawnSync(SCRIPT, args, { env: { ...bare, ...env }, input: input ?? "", cwd: t.root })
    return { code: r.status, err: r.stderr.toString() }
  }
  assert.equal(run({}, ["record", "write", B.PLUGIN_RECORD], PLUGIN).code, 1)
  assert.equal(run({ HOME: "rel" }, ["record", "write", B.PLUGIN_RECORD], PLUGIN).code, 1)
  assert.equal(run({}, ["view"]).code, 1)
  assert.deepEqual(fs.readdirSync(t.root).sort(), ["config", "state"], "nothing written to the cwd")
})

// A process holding the swap lock for `secs`, as giveback does.
function holdLock(t, secs) {
  fs.mkdirSync(t.dir, { recursive: true, mode: 0o700 })
  const h = spawn("flock", [path.join(t.dir, ".swap.lock"), "sleep", String(secs)], { stdio: "ignore" })
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150)
  return h
}

test("record_write_waits_for_the_swap_lock", () => {
  const t = makeRoot()
  const h = holdLock(t, 0.6)
  const t0 = Date.now()
  const r = t.run(["record", "write", B.PLUGIN_RECORD], PLUGIN)
  assert.equal(r.code, 0, r.err)
  assert.ok(Date.now() - t0 >= 300, "waited for the holder")
  assert.equal(fs.readFileSync(path.join(t.dir, B.PLUGIN_RECORD), "utf8"), PLUGIN)
  h.kill()
})

test("record_read_and_delete_wait_for_the_swap_lock", () => {
  const t = makeRoot()
  fs.mkdirSync(t.dir, { recursive: true })
  fs.writeFileSync(path.join(t.dir, B.PLUGIN_RECORD), PLUGIN)
  const h = holdLock(t, 0.6)
  let t0 = Date.now()
  assert.equal(t.run(["record", "read", B.PLUGIN_RECORD]).out, PLUGIN)
  assert.ok(Date.now() - t0 >= 300, "read waited")
  const h2 = holdLock(t, 0.6)
  t0 = Date.now()
  assert.equal(t.run(["record", "delete", B.PLUGIN_RECORD]).code, 0)
  assert.ok(Date.now() - t0 >= 300, "delete waited")
  h.kill(); h2.kill()
})

test("a_record_call_that_cannot_get_the_lock_reports_busy", () => {
  const t = makeRoot()
  const h = holdLock(t, 1)
  const r = t.run(["record", "write", B.PLUGIN_RECORD], PLUGIN, { SWAPHELPER_LOCK_WAIT: "0.2" })
  assert.equal(r.code, 4)
  assert.match(r.err, /busy/)
  assert.ok(!fs.existsSync(path.join(t.dir, B.PLUGIN_RECORD)))
  h.kill()
})

test("locked_runs_a_command_holding_the_lock_and_its_helper_calls_do_not_wait", () => {
  const t = makeRoot()
  fs.mkdirSync(t.dir, { recursive: true })
  const r = t.run(["locked", SCRIPT, "record", "write", B.PLUGIN_RECORD], PLUGIN)
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.readFileSync(path.join(t.dir, B.PLUGIN_RECORD), "utf8"), PLUGIN)
})

test("a_symlinked_lock_file_is_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  fs.mkdirSync(t.dir, { recursive: true })
  fs.writeFileSync(path.join(t.root, "elsewhere"), "")
  fs.symlinkSync(path.join(t.root, "elsewhere"), path.join(t.dir, ".swap.lock"))
  const r = t.run(["record", "write", B.PLUGIN_RECORD], PLUGIN)
  assert.equal(r.code, 1)
  assert.ok(!fs.existsSync(path.join(t.dir, B.PLUGIN_RECORD)))
})

test("view_refuses_an_empty_or_multi_document_shell_json", () => {
  const t = makeRoot()
  for (const body of ["", "   \n", "{}{}"]) {
    t.shellJson(body)
    const r = t.run(["view"])
    assert.equal(r.code, 2, JSON.stringify(body))
    assert.equal(r.out, "")
  }
})

test("read_of_a_symlinked_record_is_an_error", () => {
  const t = makeRoot()
  fs.mkdirSync(t.dir)
  const target = path.join(t.root, "real.json")
  fs.writeFileSync(target, PLUGIN)
  fs.symlinkSync(target, path.join(t.dir, B.PLUGIN_RECORD))
  const r = t.run(["record", "read", B.PLUGIN_RECORD])
  assert.equal(r.code, 2)
  assert.equal(r.out, "")
})

test("write_refuses_a_symlinked_or_non_regular_target", () => {
  const t = makeRoot()
  fs.mkdirSync(t.dir)
  const target = path.join(t.root, "real.json")
  fs.writeFileSync(target, "keep")
  fs.symlinkSync(target, path.join(t.dir, B.PLUGIN_RECORD))
  fs.mkdirSync(path.join(t.dir, B.WIDGET_RECORD))
  for (const name of [B.PLUGIN_RECORD, B.WIDGET_RECORD]) {
    const r = t.run(["record", "write", name], "{}")
    assert.equal(r.code, 2, r.err)
  }
  assert.equal(fs.readFileSync(target, "utf8"), "keep")
  assert.ok(fs.lstatSync(path.join(t.dir, B.PLUGIN_RECORD)).isSymbolicLink())
  assert.ok(fs.statSync(path.join(t.dir, B.WIDGET_RECORD)).isDirectory())
  assert.deepEqual(fs.readdirSync(t.dir).filter(n => n.startsWith(".") && n !== ".swap.lock"), [], "no temp left")
})

test("every_helper_lists_the_same_bar_sections_as_the_planner", () => {
  // A record the planner writes must pass giveback's and swaphelper's checks,
  // or the widget stays hidden after the dock stops.
  for (const name of ["swaphelper", "giveback"]) {
    const src = fs.readFileSync(path.join(__dirname, "..", "bin", name), "utf8")
    const lists = [...src.matchAll(/\.section \| IN\(([^)]*)\)/g)]
    assert.ok(lists.length > 0, `${name}: no section check found`)
    for (const m of lists) {
      const got = [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1])
      assert.deepEqual(got, [...B.SECTIONS], `${name} section list`)
    }
  }
})

test("what_cannot_be_reached_is_an_error_and_not_none", { skip: isRoot }, () => {
  const t = makeRoot()
  t.shellJson({})
  t.run(["record", "write", B.PLUGIN_RECORD], PLUGIN)
  const omarchy = path.join(t.config, "omarchy")
  fs.chmodSync(omarchy, 0)
  fs.chmodSync(t.state, 0)
  const view = t.run(["view"])
  const read = t.run(["record", "read", B.PLUGIN_RECORD])
  const del = t.run(["record", "delete", B.PLUGIN_RECORD])
  fs.chmodSync(omarchy, 0o700)
  fs.chmodSync(t.state, 0o700)
  for (const r of [view, read, del]) {
    assert.equal(r.code, 2, r.out + r.err)
    assert.equal(r.out, "")
    assert.match(r.err, /Permission denied/)
  }
  assert.equal(t.run(["record", "read", B.PLUGIN_RECORD]).out, PLUGIN)
})

test("a_record_over_1_mib_is_not_read", () => {
  const t = makeRoot()
  fs.mkdirSync(t.dir)
  fs.writeFileSync(path.join(t.dir, B.PLUGIN_RECORD), Buffer.alloc(1048577, 0x61))
  const r = t.run(["record", "read", B.PLUGIN_RECORD])
  assert.equal(r.code, 2)
  assert.equal(r.out, "")
  assert.match(r.err, /over 1 MiB/)
})

test("a_file_behind_a_symlink_to_nothing_is_an_error_not_none", () => {
  const t = makeRoot()
  const omarchy = path.join(t.config, "omarchy")
  fs.symlinkSync(path.join(t.root, "unmounted", "shell.json"), path.join(omarchy, "shell.json"))
  let r = t.run(["view"])
  assert.equal(r.code, 2)
  fs.rmSync(omarchy, { recursive: true })
  fs.symlinkSync(path.join(t.root, "unmounted"), omarchy)
  r = t.run(["view"])
  assert.equal(r.code, 2)
  assert.match(r.err, /symlink to nothing/)
  fs.rmSync(t.state, { recursive: true, force: true })
  fs.symlinkSync(path.join(t.root, "unmounted"), t.state)
  r = t.run(["record", "read", B.PLUGIN_RECORD])
  assert.equal(r.code, 2)
  assert.match(r.err, /symlink to nothing/)
})
