const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { skip, scratch, runQml, binWithout } = require("./qml")

const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8")

// Quickshell reports no exit for a process that could not start (no memory
// for the fork, say): whoever waits for the exit alone waits for ever.
test("every_run_of_a_helper_ends_once_even_one_that_never_started", { skip }, async t => {
  const got = await runQml(scratch(t), `
  property var log: []
  function add(name, ran, code) { log = log.concat([[name, ran, code]]) }
  Helper { id: good; command: ["sh", "-c", "exit 3"]; running: true; onEnded: (ran, code) => test.add("good", ran, code) }
  Helper { id: missing; command: ["/nonexistent/program"]; running: true; onEnded: (ran, code) => test.add("missing", ran, code) }
  Helper { id: killed; command: ["sh", "-c", "kill -9 $$"]; running: true; onEnded: (ran, code) => test.add("killed", ran, code) }
  Helper { id: stopped; command: ["sleep", "20"]; running: true; onEnded: (ran, code) => test.add("stopped", ran, code !== 0) }
  // Off and on again at once, and then a run that cannot start: what an
  // earlier run did must not be taken for this one's.
  property int turns: 0
  Helper {
    id: turned; command: ["true"]; running: true
    onEnded: (ran, code) => {
      test.add("turned" + test.turns, ran, code)
      if (test.turns++ > 0) return
      command = ["/nonexistent/program"]
      again.start()
    }
  }
  Timer { id: again; interval: 100; onTriggered: turned.running = true }
  Timer { interval: 500; running: true; onTriggered: stopped.running = false }
  Timer { interval: 1500; running: true; onTriggered: test.report(test.log) }
`)
  assert.deepEqual(got.sort(), [
    ["good", true, 3], ["killed", true, 9], ["missing", false, -1], ["stopped", true, true],
    ["turned0", true, 0], ["turned1", false, -1]])
})

test("a_tool_that_cannot_start_yet_is_started_again_and_does_its_work_once", { skip }, async t => {
  const dir = scratch(t)
  const bin = binWithout(dir, ["sh"])
  const got = await runQml(dir, `
  property var got: ({})
  property var calls: ({})
  function done(name, code, out, err) {
    calls[name] = (calls[name] || 0) + 1
    got[name] = [code, out, err]
    if (Object.keys(got).length === 4) late.start()
  }
  Timer { id: late; interval: 800; onTriggered: test.report({ got: test.got, calls: test.calls }) }
  Tools { id: tools }
  // sh appears after the first failed starts.
  Process { id: appear; command: ["ln", "-s", "/usr/bin/sh", test.dir + "/bin/sh"] }
  Timer { interval: 900; running: true; onTriggered: appear.running = true }
  Component.onCompleted: {
    tools.run(["sh", "-c", "cat; echo x >> \\"$1\\"; echo oops >&2; exit 4", "sh", dir + "/runs"], null,
      (c, o, e) => done("late", c, o, e), 1000, "text in")
    tools.run(["/nonexistent/program"], null, (c, o, e) => done("never", c, o, e))
    tools.run(["bash", "-c", "echo $WHO; echo no >&2; exit 1"], { WHO: "me" }, (c, o, e) => done("now", c, o, e))
    // Over its limit: stopped, and not started again.
    tools.run(["bash", "-c", 'echo y >> "$1"; exec sleep 20', "bash", dir + "/slow"], null, (c, o, e) => done("slow", c !== 0, o, e), 1000)
  }
`, { env: { PATH: bin } })
  assert.deepEqual(got.got, {
    late: [4, "text in", "oops\n"], never: [-1, "", ""], now: [1, "me\n", "no\n"], slow: [true, "", ""] })
  assert.deepEqual(got.calls, { late: 1, never: 1, now: 1, slow: 1 })
  assert.equal(fs.readFileSync(path.join(dir, "runs"), "utf8"), "x\n")
  assert.equal(fs.readFileSync(path.join(dir, "slow"), "utf8"), "y\n")
})

test("the_applications_are_read_as_soon_as_a_scan_can_run_to_its_end", { skip }, async t => {
  const dir = scratch(t)
  const bin = binWithout(dir, ["sh"])
  fs.mkdirSync(path.join(dir, "data", "applications"), { recursive: true })
  fs.writeFileSync(path.join(dir, "data", "applications", "one.desktop"), "[Desktop Entry]\nName=One\nExec=one\n")
  // First a sh that prints part of a scan and dies, then the real one.
  fs.writeFileSync(path.join(dir, "half"), `#!/bin/bash\nprintf '\\001${dir}/data/applications/half.desktop\\n[Desktop Entry]\\nName=Half\\n'\nkill -9 $$\n`, { mode: 0o755 })
  const got = await runQml(dir, `
  property var seen: []
  Inputs {
    id: inputs
    dataDirs: [test.dir + "/data"]
    onChanged: test.seen = test.seen.concat([[scanned, entries.map(e => e.id)]])
  }
  Process { id: half; command: ["ln", "-s", test.dir + "/half", test.dir + "/bin/sh"] }
  Process { id: whole; command: ["ln", "-sfn", "/usr/bin/sh", test.dir + "/bin/sh"] }
  Timer { interval: 700; running: true; onTriggered: half.running = true }
  Timer { interval: 2200; running: true; onTriggered: whole.running = true }
  Timer { interval: 5500; running: true; onTriggered: test.report(test.seen) }
`, { env: { PATH: bin } })
  assert.deepEqual(got, [[true, ["one"]]])
})

test("a_file_is_asked_for_again_only_when_there_was_no_answer", { skip }, async t => {
  const got = await runQml(scratch(t), `
  property int reads: 0
  property var log: []
  // Answers as a helper would: no answer twice, then the text; and a file
  // that cannot be read.
  QtObject {
    id: dock
    function runTool(argv, env, done) {
      if (argv.indexOf("/a") >= 0) { test.reads++; done(test.reads < 3 ? -1 : 0, "text", "") }
      else { test.log = test.log.concat(["b asked"]); done(1, "", "no") }
    }
  }
  UserFile { dock: dock; path: "/a"; retryMs: 100
    onLoaded: text => test.log = test.log.concat(["a " + text]); onFailed: why => test.log = test.log.concat(["a failed"]) }
  UserFile { dock: dock; path: "/b"; retryMs: 100; onFailed: why => test.log = test.log.concat(["b " + why]) }
  Timer { interval: 1000; running: true; onTriggered: test.report(test.log.sort()) }
`)
  assert.deepEqual(got, ["a failed", "a text", "b asked", "b no"])
})

test("a_config_in_a_folder_mounted_later_is_read_then_and_watched", { skip }, async t => {
  const dir = scratch(t)
  fs.symlinkSync(path.join(dir, "dotfiles", "config.toml"), path.join(dir, "file"))
  fs.symlinkSync(path.join(dir, "dotfiles"), path.join(dir, "folder"))
  const got = await runQml(dir, `
  property var log: []
  function add(what) { log = log.concat([what]) }
  Tools { id: tools; function runTool(argv, env, done, limitMs) { return run(argv, env, done, limitMs) } }
  UserFile { dock: tools; path: test.dir + "/file"; retryMs: 300; onLoaded: text => test.add("file " + text); onFailed: why => test.add("file failed") }
  UserFile { dock: tools; path: test.dir + "/folder/config.toml"; retryMs: 300; onLoaded: text => test.add("folder " + text); onFailed: why => test.add("folder failed") }
  Process { id: mount; command: ["sh", "-c", 'mkdir "$1" && printf mine > "$1/config.toml"', "sh", test.dir + "/dotfiles"] }
  Timer { interval: 1200; running: true; onTriggered: mount.running = true }
  Process { id: edit; command: ["sh", "-c", 'printf more > "$1/config.toml"', "sh", test.dir + "/dotfiles"] }
  Timer { interval: 3000; running: true; onTriggered: edit.running = true }
  Timer { interval: 5000; running: true; onTriggered: test.report(test.log.sort()) }
`)
  // Said once, not at every try. A read can fall between the edit's emptying
  // the file and its writing it.
  assert.deepEqual([...new Set(got)].filter(l => !l.endsWith(" ")),
    ["file failed", "file mine", "file more", "folder failed", "folder mine", "folder more"])
  assert.equal(got.filter(l => l.endsWith("failed")).length, 2)
})

// Quickshell reports an exit for a process it stops, so a write over its time
// limit ends with a signal's number and not with -1.
test("a_write_stopped_midway_is_settled_and_its_real_end_reported", { skip }, async t => {
  const dir = scratch(t)
  fs.writeFileSync(path.join(dir, "replace"), `#!/bin/bash
echo "$*" >> "${dir}/calls"
case "$1 $2" in
  "settle write") cat > "${dir}/settled"; exit 0 ;;
  "settle remove") exec sleep 20 ;;
esac
[ "$1" = read ] && exit 1
cat > "${dir}/text"; exec sleep 20
`, { mode: 0o755 })
  const got = await runQml(dir, `
  property var got: ({})
  function add(name, code, err) { got[name] = [code, err]; if (Object.keys(got).length === 3) report(got) }
  Tools { id: tools }
  Component.onCompleted: {
    tools.replace([dir + "/replace", "write", "/f", "none", "3"], (c, o, e) => add("write", c, e), 1000, "new")
    tools.replace([dir + "/replace", "remove", "/g", "abc"], (c, o, e) => add("remove", c, e.indexOf("stopped midway") >= 0), 1000)
    tools.replace([dir + "/replace", "read", "/h"], (c, o, e) => add("read", c, e), 1000)
  }
`)
  assert.deepEqual(got, { write: [0, ""], remove: [5, true], read: [1, ""] })
  assert.equal(fs.readFileSync(path.join(dir, "settled"), "utf8"), "new", "settled with the same text")
  assert.deepEqual(fs.readFileSync(path.join(dir, "calls"), "utf8").trim().split("\n").sort(),
    ["read /h", "remove /g abc", "settle remove /g abc", "settle write /f none 3", "write /f none 3"])
})

// The rest of the plugin uses them.
test("the_docks_own_processes_go_through_the_helper", () => {
  const service = read("Service.qml")
  for (const id of ["noticeMonitor", "driveMonitor"]) assert.match(service, new RegExp("\\bHelper \\{\\s*id: " + id + "\\b"))
  assert.match(service, /function runTool\(argv, env, done, limitMs, input\) \{ return tools\.run\(argv, env, done, limitMs, input\) \}/)
  assert.match(service, /function runReplace\(argv, done, limitMs, input\) \{ tools\.replace\(argv, done, limitMs, input\) \}/)
  assert.match(read("Inputs.qml"), /\bHelper \{\s*id: scanProc\b/)
})
