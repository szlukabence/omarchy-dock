const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")
const { loadEngine } = require("./harness")
const B = loadEngine("barwidgets.js")

const SCRIPT = path.join(__dirname, "..", "bin", "giveback")
const CLEANUP = []

// A fake omarchy-shell: edits shell.json as FAKE_MODE says and logs each call.
//   ok          applies the change, answers ok
//   late        answers ok, applies it 300 ms later (in the background)
//   refuse      answers "refused", changes nothing
//   refuse-after  refuses a placement with "after", applies any other
//   silent      exit 1, stderr "omarchy-shell: no answer", changes nothing
const FAKE = `#!${process.execPath}
const fs = require("fs")
const { spawn } = require("child_process")
const file = process.env.XDG_CONFIG_HOME + "/omarchy/shell.json"
function apply(verb, id, arg) {
  const v = JSON.parse(fs.readFileSync(file, "utf8"))
  v.disabledPlugins = (v.disabledPlugins || []).filter(e => e !== id)
  if (verb === "setPluginEnabled" && arg === "false") v.disabledPlugins.push(id)
  if (verb === "enablePlugin") {
    const p = JSON.parse(arg)
    const list = v.bar.layout[p.section]
    const ids = list.map(e => e.id)
    let at = list.length
    if (p.after !== undefined && ids.includes(p.after)) at = ids.indexOf(p.after) + 1
    else if (p.before !== undefined && ids.includes(p.before)) at = ids.indexOf(p.before)
    else if (p.index !== undefined) at = Math.min(p.index, list.length)
    list.splice(at, 0, { id })
  }
  fs.writeFileSync(file, JSON.stringify(v))
}
const a = process.argv.slice(2)
if (a[0] === "--apply") { setTimeout(() => { apply(a[1], a[2], a[3]); }, 300); return }
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args: a, timeout: process.env.OMARCHY_SHELL_IPC_TIMEOUT }) + "\\n")
const [, verb, id, arg] = a
const mode = process.env.FAKE_MODE
if (mode === "silent") { process.stderr.write("omarchy-shell: no answer\\n"); process.exit(1) }
if (mode === "refuse" || (mode === "refuse-after" && verb === "enablePlugin" && JSON.parse(arg).after !== undefined)) {
  console.log("refused"); process.exit(0)
}
if (mode === "late") {
  spawn(process.execPath, [__filename, "--apply", verb, id, arg || ""], { detached: true, stdio: "ignore" }).unref()
} else apply(verb, id, arg)
console.log("ok")
`

function makeRoot(mode, layoutLeft, disabled) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dock-giveback-"))
  CLEANUP.push(root)
  const config = path.join(root, "config")
  const state = path.join(root, "state")
  const bin = path.join(root, "bin")
  fs.mkdirSync(path.join(config, "omarchy"), { recursive: true })
  fs.mkdirSync(path.join(state, "omarchy-dock"), { recursive: true })
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, "omarchy-shell"), FAKE, { mode: 0o755 })
  // A fake pgrep, so a berth on this machine does not matter. It answers
  // only when asked for this user's berth: another user's is not ours.
  fs.writeFileSync(path.join(bin, "pgrep"), `#!/bin/sh\n[ "$FAKE_BERTH" = 1 ] && [ "$*" = "-u ${process.getuid()} -x berth" ]\n`, { mode: 0o755 })
  const shellFile = path.join(config, "omarchy", "shell.json")
  fs.writeFileSync(shellFile, JSON.stringify({
    bar: { layout: { left: (layoutLeft || []).map(id => ({ id })), center: [], right: [] } },
    disabledPlugins: disabled || [],
  }))
  const log = path.join(root, "calls.log")
  const dir = path.join(state, "omarchy-dock")
  const run = (args, extra) => {
    const r = spawnSync(SCRIPT, args, {
      env: {
        ...extra,
        PATH: bin + ":" + process.env.PATH, HOME: root, XDG_CONFIG_HOME: config, XDG_STATE_HOME: state,
        FAKE_MODE: mode, FAKE_LOG: log,
      },
    })
    return { code: r.status, out: r.stdout.toString(), err: r.stderr.toString() }
  }
  const calls = () => fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map(l => JSON.parse(l)) : []
  const shell = () => JSON.parse(fs.readFileSync(shellFile, "utf8"))
  const record = name => path.join(dir, name)
  return { root, run, calls, shell, record }
}

test.after(() => { for (const r of CLEANUP) fs.rmSync(r, { recursive: true, force: true }) })

const SAVED = { section: "left", index: 1, after: "menu", before: null }
const WIDGET_TEXT = B.placementRecordText(SAVED)
const PLUGIN_TEXT = B.pluginRecordText("omarchy.dock")
const leftIds = t => t.shell().bar.layout.left.map(e => e.id)

test("giveback_restores_and_removes_the_record", () => {
  const p = makeRoot("ok", [], ["omarchy.dock", "omarchy.lock"])
  fs.writeFileSync(p.record(B.PLUGIN_RECORD), PLUGIN_TEXT)
  const r = p.run(["plugin", "omarchy.dock"])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(p.shell().disabledPlugins, ["omarchy.lock"])
  assert.ok(!fs.existsSync(p.record(B.PLUGIN_RECORD)))
  assert.deepEqual(p.calls()[0].args, ["shell", "setPluginEnabled", "omarchy.dock", "true"])
  assert.equal(p.calls()[0].timeout, "10s")

  const w = makeRoot("ok", ["menu", "argus"], ["omarchy.workspaces"])
  fs.writeFileSync(w.record(B.WIDGET_RECORD), WIDGET_TEXT)
  const placement = JSON.stringify({ section: "left", after: "menu" })
  const r2 = w.run(["widget", "omarchy.workspaces", placement])
  assert.equal(r2.code, 0, r2.err)
  assert.deepEqual(leftIds(w), ["menu", "omarchy.workspaces", "argus"])
  assert.ok(!fs.existsSync(w.record(B.WIDGET_RECORD)))
  assert.deepEqual(w.calls()[0].args, ["shell", "enablePlugin", "omarchy.workspaces", placement])
})

test("giveback_waits_for_a_late_save", () => {
  const p = makeRoot("late", [], ["omarchy.dock"])
  fs.writeFileSync(p.record(B.PLUGIN_RECORD), PLUGIN_TEXT)
  const r = p.run(["plugin", "omarchy.dock"])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(p.shell().disabledPlugins, [])
  assert.ok(!fs.existsSync(p.record(B.PLUGIN_RECORD)), "removed only after the view confirmed")
})

test("giveback_keeps_the_record_without_an_answer", () => {
  const p = makeRoot("silent", [], ["omarchy.dock"])
  fs.writeFileSync(p.record(B.PLUGIN_RECORD), PLUGIN_TEXT)
  assert.equal(p.run(["plugin", "omarchy.dock"]).code, 1)
  assert.ok(fs.existsSync(p.record(B.PLUGIN_RECORD)))
  const w = makeRoot("silent", ["menu"], ["omarchy.workspaces"])
  fs.writeFileSync(w.record(B.WIDGET_RECORD), WIDGET_TEXT)
  assert.equal(w.run(["widget", "omarchy.workspaces", '{"section":"left","after":"menu"}']).code, 1)
  assert.ok(fs.existsSync(w.record(B.WIDGET_RECORD)))
})

test("giveback_keeps_the_record_when_the_shell_refuses", () => {
  const p = makeRoot("refuse", [], ["omarchy.dock"])
  fs.writeFileSync(p.record(B.PLUGIN_RECORD), PLUGIN_TEXT)
  assert.equal(p.run(["plugin", "omarchy.dock"]).code, 1)
  assert.ok(fs.existsSync(p.record(B.PLUGIN_RECORD)))
})

test("giveback_retries_the_widget_at_its_index", () => {
  const w = makeRoot("refuse-after", ["other", "argus"], ["omarchy.workspaces"])
  fs.writeFileSync(w.record(B.WIDGET_RECORD), WIDGET_TEXT)
  const r = w.run(["widget", "omarchy.workspaces", '{"section":"left","after":"menu"}'])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(w.calls().map(c => c.args[3]), ['{"section":"left","after":"menu"}', '{"section":"left","index":1}'])
  assert.deepEqual(leftIds(w), ["other", "omarchy.workspaces", "argus"])
  assert.ok(!fs.existsSync(w.record(B.WIDGET_RECORD)))
})

test("giveback_without_a_record_makes_no_call", () => {
  const p = makeRoot("ok", [], ["omarchy.dock"])
  assert.equal(p.run(["plugin", "omarchy.dock"]).code, 0)
  assert.equal(p.run(["widget", "omarchy.workspaces", '{"section":"left","index":0}']).code, 0)
  assert.equal(p.calls().length, 0)
  assert.deepEqual(p.shell().disabledPlugins, ["omarchy.dock"])
})

test("giveback_ignores_a_foreign_record", () => {
  const p = makeRoot("ok", [], ["omarchy.dock"])
  fs.writeFileSync(p.record(B.PLUGIN_RECORD), '{"id":"other"}')
  fs.writeFileSync(p.record(B.WIDGET_RECORD), "garbage")
  assert.equal(p.run(["plugin", "omarchy.dock"]).code, 0)
  assert.equal(p.run(["widget", "omarchy.workspaces", '{"section":"left","index":0}']).code, 0)
  assert.equal(p.calls().length, 0)
  assert.equal(fs.readFileSync(p.record(B.PLUGIN_RECORD), "utf8"), '{"id":"other"}')
  assert.equal(fs.readFileSync(p.record(B.WIDGET_RECORD), "utf8"), "garbage")
})

test("giveback_takes_only_the_two_fixed_ids", () => {
  const p = makeRoot("ok", [], ["omarchy.dock"])
  assert.equal(p.run(["plugin", "omarchy.bar"]).code, 1)
  assert.equal(p.run(["widget", "omarchy.dock", "{}"]).code, 1)
  assert.equal(p.run([]).code, 1)
  assert.equal(p.calls().length, 0)
})

test("giveback_widget_without_a_placement_uses_the_record", () => {
  const w = makeRoot("ok", ["menu", "argus"], ["omarchy.workspaces"])
  fs.writeFileSync(w.record(B.WIDGET_RECORD), WIDGET_TEXT)
  const r = w.run(["widget", "omarchy.workspaces"])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(w.calls()[0].args.slice(3), ['{"section":"left","index":1}'])
  assert.deepEqual(leftIds(w), ["menu", "omarchy.workspaces", "argus"])
  assert.ok(!fs.existsSync(w.record(B.WIDGET_RECORD)))
})

test("giveback_leaves_the_records_to_a_running_berth", () => {
  const p = makeRoot("ok", [], ["omarchy.dock"])
  fs.writeFileSync(p.record(B.PLUGIN_RECORD), PLUGIN_TEXT)
  assert.equal(p.run(["plugin", "omarchy.dock"], { FAKE_BERTH: "1" }).code, 0)
  assert.equal(p.calls().length, 0)
  assert.ok(fs.existsSync(p.record(B.PLUGIN_RECORD)))
})

test("a_record_written_during_a_giveback_waits_and_survives", async () => {
  const { spawn } = require("child_process")
  const p = makeRoot("late", [], ["omarchy.dock"])
  fs.writeFileSync(p.record(B.PLUGIN_RECORD), PLUGIN_TEXT)
  const env = { PATH: path.join(p.root, "bin") + ":" + process.env.PATH, HOME: p.root,
    XDG_CONFIG_HOME: path.join(p.root, "config"), XDG_STATE_HOME: path.join(p.root, "state"),
    FAKE_MODE: "late", FAKE_LOG: path.join(p.root, "calls.log") }
  const g = spawn(SCRIPT, ["plugin", "omarchy.dock"], { env, stdio: "ignore" })
  const done = new Promise(res => g.on("close", res))
  await new Promise(res => setTimeout(res, 150))
  // The new dock writes the same record while giveback waits for the shell.
  const helper = path.join(__dirname, "..", "bin", "swaphelper")
  const w = spawnSync(helper, ["record", "write", B.PLUGIN_RECORD], { env, input: PLUGIN_TEXT })
  assert.equal(w.status, 0, w.stderr.toString())
  assert.equal(await done, 0)
  assert.equal(fs.readFileSync(p.record(B.PLUGIN_RECORD), "utf8"), PLUGIN_TEXT, "the new record was not deleted")
})

test("giveback_drops_a_stale_widget_record_without_a_call", () => {
  const w = makeRoot("ok", ["menu", "omarchy.workspaces", "argus"], [])
  fs.writeFileSync(w.record(B.WIDGET_RECORD), WIDGET_TEXT)
  const r = w.run(["widget", "omarchy.workspaces", '{"section":"left","after":"menu"}'])
  assert.equal(r.code, 0, r.err)
  assert.equal(w.calls().length, 0, "a hand-restored widget is not moved")
  assert.deepEqual(leftIds(w), ["menu", "omarchy.workspaces", "argus"])
  assert.ok(!fs.existsSync(w.record(B.WIDGET_RECORD)))
})

test("giveback_drops_a_stale_plugin_record_without_a_call", () => {
  const p = makeRoot("ok", [], [])
  fs.writeFileSync(p.record(B.PLUGIN_RECORD), PLUGIN_TEXT)
  assert.equal(p.run(["plugin", "omarchy.dock"]).code, 0)
  assert.equal(p.calls().length, 0)
  assert.ok(!fs.existsSync(p.record(B.PLUGIN_RECORD)))
})

test("giveback_returns_a_widget_to_a_center_edge_section", () => {
  const w = makeRoot("ok", ["menu"], ["omarchy.workspaces"])
  const shellFile = path.join(w.root, "config", "omarchy", "shell.json")
  const v = w.shell()
  v.bar.layout.centerBegin = [{ id: "indicators" }, { id: "weather" }]
  fs.writeFileSync(shellFile, JSON.stringify(v))
  fs.writeFileSync(w.record(B.WIDGET_RECORD),
    B.placementRecordText({ section: "centerBegin", index: 1, after: "indicators", before: "weather" }))
  const r = w.run(["widget", "omarchy.workspaces"])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(w.shell().bar.layout.centerBegin.map(e => e.id), ["indicators", "omarchy.workspaces", "weather"])
  assert.ok(!fs.existsSync(w.record(B.WIDGET_RECORD)))

  // Already back in centerEnd by hand: a stale record, dropped without a call.
  const s = makeRoot("ok", ["menu"], [])
  const sv = s.shell()
  sv.bar.layout.centerEnd = [{ id: "omarchy.workspaces" }]
  fs.writeFileSync(path.join(s.root, "config", "omarchy", "shell.json"), JSON.stringify(sv))
  fs.writeFileSync(s.record(B.WIDGET_RECORD), WIDGET_TEXT)
  assert.equal(s.run(["widget", "omarchy.workspaces"]).code, 0)
  assert.equal(s.calls().length, 0)
  assert.ok(!fs.existsSync(s.record(B.WIDGET_RECORD)))
})
