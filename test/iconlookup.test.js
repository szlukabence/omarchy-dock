const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { loadEngine } = require("./harness")
const { skip, scratch, runQml } = require("./qml")
const I = loadEngine("icons.js")

test("only_a_no_from_the_helper_means_there_is_no_icon", () => {
  assert.equal(I.lookupEnd(true, 0, "/copy.png"), "found")
  assert.equal(I.lookupEnd(true, 1, ""), "none")
  assert.equal(I.lookupEnd(false, -1, ""), "unsure", "never started")
  for (const code of [0, 2, 9, 124, 127, 137]) assert.equal(I.lookupEnd(true, code, ""), "unsure", String(code))
})

test("the_oldest_tray_icons_nobody_shows_are_forgotten", () => {
  const order = Array.from({ length: I.TRAY_MAX }, (_, i) => "i" + i)
  const LONG = I.TRAY_REST_MS
  assert.deepEqual(I.staleTray(order, [], LONG), [], "not before there are too many")
  order.push("new")
  assert.deepEqual(I.staleTray(order, [], LONG - 1), [], "nor again right after the last time")
  const many = Array.from({ length: I.TRAY_MOST + 1 }, (_, i) => "i" + i)
  assert.equal(I.staleTray(many, [], 0).length, many.length - I.TRAY_KEEP, "unless there are far too many")
  const gone = I.staleTray(order, ["i0", "i2", "new"], LONG)
  assert.equal(order.length - gone.length, I.TRAY_KEEP)
  assert.deepEqual(gone.slice(0, 3), ["i1", "i3", "i4"], "oldest first, never one that is shown")
  assert.deepEqual(I.staleTray(order, order, LONG), [])
})

// A stand-in for bin/: iconstage says what the test's script tells it to, and
// notes how it was called.
function stub(dir, script) {
  const bin = path.join(dir, "helpers")
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, "iconstage"), `#!/bin/bash\necho "$*" >> "${dir}/calls"\n${script}\n`, { mode: 0o755 })
  return bin
}

test("an_icon_whose_lookup_was_cut_short_is_looked_up_again", { skip }, async t => {
  const dir = scratch(t)
  stub(dir, `case "$1" in
  */slow.png) [ -e "${dir}/ready" ] && { printf /copy/slow.png; exit 0; }; : > "${dir}/ready"; kill -9 $$ ;;
  */ok.png) printf /copy/ok.png; exit 0 ;;
esac
exit 1`)
  const got = await runQml(dir, `
  IconLookup { id: icons; binDir: test.dir + "/helpers"; againMs: 2000 }
  property string slow: icons.iconFor("/i/slow.png")
  property string ok: icons.iconFor("/i/ok.png")
  property string none: icons.iconFor("/i/none.png")
  property var first: null
  // By now each has had its first lookup: the one behind it was not held up.
  Timer { interval: 1500; running: true; onTriggered: test.first = [test.slow !== "file:///copy/slow.png", test.ok] }
  Timer { interval: 4500; running: true; onTriggered: test.report([test.first, test.slow, test.ok, test.none.indexOf("/copy/") < 0]) }
`)
  assert.deepEqual(got, [[true, "file:///copy/ok.png"], "file:///copy/slow.png", "file:///copy/ok.png", true])
  const calls = fs.readFileSync(path.join(dir, "calls"), "utf8").trim().split("\n")
  assert.equal(calls.filter(c => c === "/i/none.png").length, 1, "a plain no is final")
  assert.equal(calls.filter(c => c === "/i/slow.png").length, 2)
})

test("a_lookup_that_never_gets_an_answer_is_given_up", { skip }, async t => {
  const dir = scratch(t)
  stub(dir, "exit 2")
  await runQml(dir, `
  IconLookup { id: icons; binDir: test.dir + "/helpers"; againMs: 50 }
  property string stuck: icons.iconFor("/i/stuck.png")
  Timer { interval: 1800; running: true; onTriggered: test.report(1) }
`)
  const calls = fs.readFileSync(path.join(dir, "calls"), "utf8").trim().split("\n")
  assert.equal(calls.length, 1 + I.LOOK_AGAIN)
})

test("copies_of_tray_icons_no_longer_shown_are_deleted", { skip }, async t => {
  const dir = scratch(t)
  // Two of them come from one file, as when a tray names an app's icon.
  stub(dir, `[ "$1" = --forget ] && exit 0
case "$1" in */t0) n=shared ;; */app.png) n=shared ;; *) n=\${1##*/} ;; esac
printf "/copy/$n"`)
  const total = I.TRAY_MAX + 1
  const got = await runQml(dir, `
  IconLookup { id: icons; binDir: test.dir + "/helpers"; trayIcons: ["/t/t1", "/t/t${total - 1}"] }
  // Each icon is asked for once, as a tray item going through them would.
  Component.onCompleted: {
    icons.iconFor("/i/app.png")
    for (var i = 0; i < ${total}; i++) icons.trayIconFor("/t/t" + i)
  }
  Timer { interval: 100; repeat: true; running: true; onTriggered: {
    if (icons.job !== null || icons.queue.length > 0) return
    test.report([icons.iconFor("/i/app.png"), icons.trayIconFor("/t/t1")])
  } }
`)
  assert.deepEqual(got, ["file:///copy/shared", "file:///copy/t1"])
  const forgets = fs.readFileSync(path.join(dir, "calls"), "utf8").split("\n").filter(c => c.startsWith("--forget"))
  assert.equal(forgets.length, 1)
  const files = forgets[0].split(" ").slice(1)
  assert.equal(files.length, total - I.TRAY_KEEP - 1, "all but the one an app's icon uses too")
  assert.ok(files.includes("/copy/t2"))
  for (const kept of ["/copy/shared", "/copy/t1", "/copy/t" + (total - 1)]) assert.ok(!files.includes(kept), kept)
})

// An animated icon with more pictures than are kept must not have each one
// copied again every time it comes round.
test("a_tray_icon_going_round_many_files_is_not_copied_over_and_over", { skip }, async t => {
  const dir = scratch(t)
  stub(dir, '[ "$1" = --forget ] && exit 0\nprintf "/copy/${1##*/}"')
  const files = I.TRAY_MAX + 4
  await runQml(dir, `
  IconLookup { id: icons; binDir: test.dir + "/helpers"; trayIcons: ["/t/t" + (test.n % ${files})] }
  property int n: 0
  Timer { interval: 1; repeat: true; running: true; onTriggered: {
    if (icons.job !== null || icons.queue.length > 0) return
    if (test.n === ${files * 3}) { test.report(1); return }
    icons.trayIconFor("/t/t" + test.n % ${files}); test.n++
  } }
`)
  const calls = fs.readFileSync(path.join(dir, "calls"), "utf8").trim().split("\n").filter(c => !c.startsWith("--forget"))
  assert.ok(calls.length <= files + I.TRAY_MAX - I.TRAY_KEEP + 5, calls.length + " copies for " + files + " files")
})

test("the_dock_tells_the_lookup_which_tray_icons_it_shows", () => {
  const service = fs.readFileSync(path.join(__dirname, "..", "Service.qml"), "utf8")
  assert.match(service, /IconLookup \{\s*id: icons\b/)
  assert.match(service, /icons\.trayIcons = records\.map\(function\(r\) \{ return r\.icon \}\)/)
})
