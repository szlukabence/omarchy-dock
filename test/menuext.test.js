const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")
const { loadEngine } = require("./harness")
const M = loadEngine("menuext.js")
const B = loadEngine("blocks.js")
const Ipc = loadEngine("ipc.js")

const RUST = fs.readFileSync(path.join(__dirname, "fixtures", "rust-menu-block.txt"), "utf8").replace(/\n$/, "")
const wrapped = body => M.MENU_BEGIN + "\n" + body + "\n" + M.MENU_END
const CLEANUP = []
test.after(() => { for (const d of CLEANUP) fs.rmSync(d, { recursive: true, force: true }) })

// A directory of stub commands that append "<name> <argv>" to a log; `exits`
// gives each stub's exit status (default 0). Returns {run(action, pathExtra), log()}.
function stubs(exits = {}, names = ["omarchy-dockctl", "omarchy-shell", "omarchy-menu", "pkill", "setsid", "uwsm-app"]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-menuext-"))
  CLEANUP.push(dir)
  const bin = path.join(dir, "bin")
  fs.mkdirSync(bin)
  const log = path.join(dir, "log")
  for (const n of names) {
    const body = typeof exits[n] === "string" ? exits[n] : `echo "${n} $*" >> ${log}; exit ${exits[n] ?? 0}`
    fs.writeFileSync(path.join(bin, n), `#!/bin/bash\n${body}\n`, { mode: 0o755 })
  }
  return {
    bin, log,
    run(action, okCodes = [0]) {
      const r = spawnSync("/bin/bash", ["-c", action], { env: { PATH: bin, HOME: dir } })
      assert.ok(okCodes.includes(r.status), r.stderr.toString())
      return { out: r.stdout.toString(), log: fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "" }
    },
  }
}
const rowAction = id => M.menuRows().find(r => r.id === id).action

test("a_start_marker_without_its_end_leaves_the_file_alone", () => {
  const existing = "{\n" + M.MENU_BEGIN + "\n  \"mine\": {\"label\":\"Mine\"},\n}\n"
  assert.equal(M.spliceMenu(existing, "BLOCK"), null)
  assert.equal(M.removeMenu(existing), existing)
  assert.equal(B.findBlock(existing, M.MENU_BEGIN, M.MENU_END).kind, "unterminated")
})

test("a_block_is_inserted_before_the_closing_brace", () => {
  const out = M.spliceMenu("{\n}\n", "BLOCK")
  assert.ok(out.includes("BLOCK"))
  assert.ok(out.trimEnd().endsWith("}"))
  assert.ok(out.indexOf("BLOCK") < out.lastIndexOf("}"))
})

test("an_existing_entry_gets_a_separating_comma", () => {
  const out = M.spliceMenu("{\n  \"a\": {\"label\":\"A\"}\n}\n", "BLOCK")
  assert.ok(out.includes("\"A\"},\nBLOCK"), out)
})

test("a_trailing_comma_is_not_doubled", () => {
  const out = M.spliceMenu("{\n  \"a\": {\"label\":\"A\"},\n}\n", "BLOCK")
  assert.ok(!out.includes(",,"), out)
})

test("an_all_comments_file_needs_no_comma", () => {
  const out = M.spliceMenu("{\n  // examples\n  // \"x\": {}\n}\n", "BLOCK")
  assert.ok(!out.includes(",\nBLOCK"), out)
  assert.ok(out.includes("BLOCK"))
})

test("reinstalling_replaces_the_block_rather_than_repeating_it", () => {
  const first = M.spliceMenu("{\n}\n", wrapped("OLD"))
  const second = M.spliceMenu(first, wrapped("NEW"))
  assert.ok(second.includes("NEW"))
  assert.ok(!second.includes("OLD"))
  assert.equal(second.split(M.MENU_BEGIN).length - 1, 1)
})

test("uninstalling_restores_what_the_user_had", () => {
  const original = "{\n  \"a\": {\"label\":\"A\"}\n}\n"
  const installed = M.spliceMenu(original, wrapped("BLOCK"))
  assert.ok(installed.includes("BLOCK"))
  const removed = M.removeMenu(installed)
  assert.ok(!removed.includes("BLOCK"))
  assert.ok(!removed.includes(M.MENU_BEGIN))
  assert.ok(removed.includes("\"a\""))
  assert.ok(!removed.includes("},\n\n}"), removed)
})

test("removing_from_a_file_we_never_touched_changes_nothing", () => {
  const original = "{\n  \"a\": {\"label\":\"A\"}\n}\n"
  assert.equal(M.removeMenu(original), original)
})

test("a_file_with_no_object_is_left_alone", () => {
  assert.equal(M.spliceMenu("", "BLOCK"), null)
  assert.equal(M.spliceMenu("// only comments\n", "BLOCK"), null)
})

test("comments_do_not_count_as_content_when_deciding_on_a_comma", () => {
  const ch = s => { const i = M.lastSignificant(s); return i < 0 ? null : s[i] }
  assert.equal(ch("{\n  // \"x\": {}\n"), "{")
  assert.equal(ch("{\n  /* \"x\": {} */\n"), "{")
  assert.equal(ch("{\n  \"a\": {\"label\":\"A\"}\n"), "}")
  assert.equal(ch("{\n  \"a\": \"b\"\n"), "\"")
  assert.equal(ch("{\n  \"a\": \"http://x\"\n"), "\"")
})

test("a_url_in_a_description_does_not_break_the_comma", () => {
  const out = M.spliceMenu("{\n  \"a\": {\"description\":\"see http://x\"}\n}\n", "BLOCK")
  assert.ok(out.includes("},\nBLOCK"), out)
})

test("a_brace_in_a_trailing_comment_is_not_the_closing_one", () => {
  const existing = "{\n  \"a\": 1\n}\n// e.g. \"b\": {\"x\": {}}\n"
  const out = M.spliceMenu(existing, "BLOCK")
  assert.ok(out.startsWith("{\n  \"a\": 1,\nBLOCK\n}"), out)
  assert.ok(out.endsWith("// e.g. \"b\": {\"x\": {}}\n"), out)
  assert.equal(M.spliceMenu("// just a comment }\n", "BLOCK"), null)
})

test("a_missing_menu_file_is_created", () => {
  const out = M.spliceMenu(M.EMPTY_FILE, M.menuBlock())
  assert.ok(out.includes(M.MENU_BEGIN) && out.includes(M.MENU_END))
  assert.ok(!M.removeMenu(out).includes(M.MENU_BEGIN))
})

test("the_generated_menu_block_carries_both_markers", () => {
  const block = M.menuBlock()
  assert.ok(block.startsWith(M.MENU_BEGIN))
  assert.ok(block.endsWith(M.MENU_END))
  assert.ok(block.includes("omarchy-shell -q omarchy-dock settings"))
})

test("apps_in_the_menu_opens_this_docks_grid_then_omarchys", () => {
  const row = M.menuRows().find(r => r.id === "apps")
  assert.equal(row.label, "Apps")
  assert.equal(row.provider, "apps")
  assert.deepEqual(row.aliases, ["app", "applications"])
  // As Omarchy's own row, whose action opens its dock's grid.
  assert.equal(row.action, "omarchy-shell -q omarchy-dock apps >/dev/null 2>&1 || omarchy-shell omarchy.dock apps")
})

test("the_menu_block_is_ascii_and_parses_as_jsonc_rows", () => {
  const block = M.menuBlock()
  for (const ch of block.replace(M.MENU_BEGIN, "")) assert.ok(ch.charCodeAt(0) < 0x80, ch)
  const rows = block.split("\n").slice(1, -1).map(l => l.trim()).join("\n").replace(/,$/, "")
  const obj = JSON.parse("{" + rows + "}")
  assert.deepEqual(Object.keys(obj), ["dock", "dock.reveal", "dock.toggle_autohide", "dock.settings", "dock.reload", "dock.restart", "apps"])
  assert.equal(obj.apps.icon, String.fromCodePoint(0xf003b))
})

test("every_menu_command_names_a_dock_verb", () => {
  const names = Ipc.VERBS.map(v => v.name)
  let seen = 0
  for (const r of M.menuRows()) {
    for (const m of (r.action || "").matchAll(/omarchy-shell -q omarchy-dock (\w+)/g)) {
      assert.ok(names.includes(m[1]), m[1])
      seen++
    }
  }
  assert.equal(seen, 4)
})

test("the_rust_block_is_recognised", () => {
  assert.equal(M.menuState("{\n" + RUST + "\n}\n"), "rust")
  assert.equal(M.RUST_MENU_BLOCK, RUST)
  assert.equal(M.menuState("{\n" + M.menuBlock() + "\n}\n"), "ours")
  assert.equal(M.menuState("{\n" + RUST.replace("Reveal", "Reveel") + "\n}\n"), "other")
  assert.equal(M.menuState("{\n" + M.MENU_BEGIN + "\n  \"x\": 1\n}\n"), "unterminated")
  assert.equal(M.menuState("{\n}\n"), "absent")
})

test("a_file_without_a_final_newline_gets_the_block_inside", () => {
  const input = "{\n  \"a\": {\"label\":\"A\"}\n}"
  const out = M.spliceMenu(input, M.menuBlock())
  assert.ok(out.startsWith("{\n  \"a\": {\"label\":\"A\"},\n" + M.MENU_BEGIN), out)
  assert.ok(out.endsWith(M.MENU_END + "\n}"), out)
  assert.equal(M.removeMenu(out), input)
})

test("menu_commands_fall_back_to_the_qml_dock", () => {
  const act = rowAction("dock.reveal")
  const failing = stubs({ "omarchy-dockctl": 1 })
  assert.match(failing.run(act).log, /omarchy-shell -q omarchy-dock reveal/)
  const working = stubs({ "omarchy-dockctl": 0 })
  const r = working.run(act)
  assert.match(r.log, /omarchy-dockctl reveal/)
  assert.ok(!r.log.includes("omarchy-shell"))
  const absent = stubs({}, ["omarchy-shell"])
  assert.match(absent.run(act).log, /omarchy-shell -q omarchy-dock reveal/)
  const toggled = stubs({ "omarchy-dockctl": 1 })
  assert.match(toggled.run(rowAction("dock.toggle_autohide")).log, /omarchy-shell -q omarchy-dock toggleAutohide/)
})

test("restart_does_nothing_without_a_running_berth", () => {
  const act = rowAction("dock.restart")
  const idle = stubs({ pgrep: "exit 1" }, ["pgrep", "pkill", "setsid", "uwsm-app"])
  const r = idle.run(act, [1])
  assert.ok(!r.log.includes("pkill") && !r.log.includes("setsid"), r.log)
  // berth runs for the guard and one wait, then is gone
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-menuext-"))
  CLEANUP.push(dir)
  const log = path.join(dir, "log")
  const bin = path.join(dir, "bin")
  fs.mkdirSync(bin)
  const stub = (n, body) => fs.writeFileSync(path.join(bin, n), `#!/bin/bash\n${body}\n`, { mode: 0o755 })
  // harmless tools the command and the pgrep stub need; never a dock command
  for (const n of ["grep", "seq", "sleep"]) fs.symlinkSync("/usr/bin/" + n, path.join(bin, n))
  stub("pgrep", `echo pgrep >> ${log}; [ $(grep -c pgrep ${log}) -le 2 ]`)
  stub("pkill", `echo pkill >> ${log}`)
  stub("setsid", `echo setsid >> ${log}`)
  const run = spawnSync("/bin/bash", ["-c", act], { env: { PATH: bin } })
  assert.equal(run.status, 0, run.stderr.toString())
  for (let i = 0; i < 30 && !fs.readFileSync(log, "utf8").includes("setsid"); i++) spawnSync("sleep", ["0.1"])
  const lines = fs.readFileSync(log, "utf8").trim().split("\n")
  assert.ok(lines.indexOf("pkill") >= 0 && lines.indexOf("pkill") < lines.indexOf("setsid"), lines.join(","))
  assert.equal(lines[lines.length - 1], "setsid")
})

// JSONC → value: // and /* */ comments outside strings dropped, trailing commas removed.
function parseJsonc(text) {
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "\"") {
      let j = i + 1
      while (text[j] !== "\"") j += text[j] === "\\" ? 2 : 1
      out += text.slice(i, j + 1)
      i = j
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++
      out += "\n"
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1
    } else out += c
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"))
}

test("a_comment_before_the_closing_brace_keeps_the_comma_outside_it", () => {
  const input = "{\n  \"a\": {\"label\":\"A\"}\n  // note\n}\n"
  const out = M.spliceMenu(input, M.menuBlock())
  assert.ok(!out.includes("// note,"), out)
  const obj = parseJsonc(out)
  assert.ok("a" in obj && "dock" in obj)
  assert.equal(M.removeMenu(out), input)
})

test("a_trailing_comment_on_the_last_entry_keeps_the_comma_outside_it", () => {
  const input = "{\n  \"a\": {\"label\":\"A\"} // c\n}\n"
  const out = M.spliceMenu(input, M.menuBlock())
  const obj = parseJsonc(out)
  assert.ok("a" in obj && "dock" in obj)
  assert.equal(M.removeMenu(out), input)
})
