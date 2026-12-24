const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn, spawnSync } = require("node:child_process")
const { loadEngine } = require("./harness")
const N = loadEngine("notices.js")

// Invented content only: example.org, Demo App.
function hint(type, data) { return { type, data } }

function line(opts) {
  const o = Object.assign({ app: "Demo App", replaces: 0, summary: "Hello", body: "", hints: {}, member: "Notify", type: "method_call" }, opts || {})
  return JSON.stringify({
    type: o.type,
    endian: "l",
    flags: 0,
    version: 1,
    cookie: 3,
    sender: ":1.99",
    destination: "org.freedesktop.Notifications",
    path: "/org/freedesktop/Notifications",
    interface: "org.freedesktop.Notifications",
    member: o.member,
    payload: { type: "susssasa{sv}i", data: [o.app, o.replaces, "", o.summary, o.body, [], o.hints, -1] },
  })
}

function h(map) {
  const out = {}
  for (const k of Object.keys(map)) out[k] = hint("s", map[k])
  return out
}

test("a_chromium_notification_names_its_site_by_link", () => {
  const n = N.parseNotify(line({
    app: "Chromium",
    hints: h({ "desktop-entry": "chromium" }),
    body: "<a href=\"https://mail.example.org/\">mail.example.org</a>\n\nNew mail",
  }))
  assert.equal(n.desktop_entry, "chromium")
  assert.equal(n.origin, "mail.example.org")
})

test("a_chromium_notification_names_its_site_by_bare_host_or_kde_hint", () => {
  let n = N.parseNotify(line({ app: "Chromium", hints: h({ "desktop-entry": "chromium" }), body: "www.chat.example.org\n\nHi" }))
  assert.equal(n.origin, "www.chat.example.org")
  n = N.parseNotify(line({ app: "Chromium", hints: h({ "x-kde-origin-name": "https://outlook.example.org" }), body: "whatever" }))
  assert.equal(n.origin, "outlook.example.org")
})

test("a_link_quoted_with_a_character_of_several_bytes_is_read", () => {
  const hints = h({ "desktop-entry": "chromium" })
  let n = N.parseNotify(line({ app: "Chromium", hints, body: "<a href=“https://x.example.org/“>x</a>" }))
  assert.equal(n.origin, "x.example.org")
  n = N.parseNotify(line({ app: "Chromium", hints, body: "href=é" }))
  assert.equal(n.origin, null)
})

test("a_first_line_that_looks_like_a_host_means_nothing_from_a_non_browser", () => {
  const n = N.parseNotify(line({ app: "Demo Player", body: "feat.artist\nsong" }))
  assert.equal(n.origin, null)
})

test("updates_and_transient_notifications_are_not_counted", () => {
  assert.equal(N.parseNotify(line({ app: "Chromium", replaces: 7 })), null)
  assert.equal(N.parseNotify(line({ app: "volume", hints: { transient: hint("b", true) } })), null)
  // A transient hint that is false still counts.
  assert.notEqual(N.parseNotify(line({ app: "volume", hints: { transient: hint("b", false) } })), null)
})

test("parse_notify_keeps_only_three_fields", () => {
  const n = N.parseNotify(line({ summary: "Secret", body: "Secret body" }))
  assert.deepEqual(Object.keys(n).sort(), ["app_name", "desktop_entry", "origin"])
  assert.ok(!JSON.stringify(n).includes("Secret"))
  assert.equal(n.app_name, "Demo App")
})

test("parse_notify_reads_hints_by_type", () => {
  let n = N.parseNotify(line({ hints: { "desktop-entry": hint("u", 5) } }))
  assert.equal(n.desktop_entry, "")
  n = N.parseNotify(line({ hints: { "desktop-entry": hint("s", "demo-app") } }))
  assert.equal(n.desktop_entry, "demo-app")
  // A missing hint map.
  const raw = JSON.parse(line())
  raw.payload.data[6] = null
  n = N.parseNotify(JSON.stringify(raw))
  assert.equal(n.desktop_entry, "")
  delete raw.payload.data[6]
  assert.equal(N.parseNotify(JSON.stringify(raw)).desktop_entry, "")
  n = N.parseNotify(line({ hints: h({ "x-kde-origin-name": "https://News.Example.org:8080/x" }) }))
  assert.equal(n.origin, "news.example.org")
})

test("parse_notify_ignores_everything_else", () => {
  assert.equal(N.parseNotify(line({ type: "method_return" })), null)
  assert.equal(N.parseNotify(line({ member: "CloseNotification" })), null)
  const other = JSON.parse(line())
  other.interface = "org.example.Other"
  assert.equal(N.parseNotify(JSON.stringify(other)), null)
  assert.equal(N.parseNotify(""), null)
  assert.equal(N.parseNotify("{"), null)
  assert.equal(N.parseNotify("not json"), null)
  assert.equal(N.parseNotify("null"), null)
  assert.equal(N.parseNotify("[]"), null)
  const short = JSON.parse(line())
  short.payload.data = ["only"]
  assert.equal(N.parseNotify(JSON.stringify(short)), null)
  const big = N.parseNotify(line({ body: "x".repeat(4096) }))
  assert.equal(big.origin, null)
  assert.doesNotThrow(() => N.parseNotify(undefined))
})

test("browser_names_match_by_prefix_and_spaces", () => {
  assert.equal(N.isBrowser("", "Google Chrome"), true)
  assert.equal(N.isBrowser("brave-browser", ""), true)
  assert.equal(N.isBrowser("demo-app", "Demo App"), false)
})

test("url_host_strips_login_port_and_path", () => {
  assert.equal(N.urlHost("https://me@Example.org:8443/a?b#c"), "example.org")
  assert.equal(N.urlHost("example.org"), null)
  assert.equal(N.urlHost("https:///x"), null)
})

test("a_failing_monitor_backs_off_and_recovers", () => {
  let d = N.BACKOFF_MIN_MS
  assert.equal(d, 2000)
  const seen = []
  for (let i = 0; i < 7; i++) { seen.push(d); d = N.nextBackoff(d, 100) }
  assert.deepEqual(seen, [2000, 4000, 8000, 16000, 32000, 60000, 60000])
  // A run that lasted past the threshold starts over.
  assert.equal(N.nextBackoff(60000, 10001), 2000)
  assert.equal(N.nextBackoff(8000, 10000), 16000, "exactly 10 s is still a quick failure")
  assert.equal(N.nextBackoff(2000, 25000), 2000)
})

// ── bin/notices: what of a notification reaches the shell ────────────────
const HELPER = path.join(__dirname, "..", "bin", "notices")

// Runs the helper with a busctl of ours in front: `body` is its shell script.
function fakeBus(t, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-notices-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, "busctl"), "#!/bin/sh\n" + body.replace(/@DIR@/g, dir) + "\n", { mode: 0o755 })
  return { dir, env: Object.assign({}, process.env, { PATH: dir + ":" + process.env.PATH }) }
}
function reduced(t, lines) {
  const bus = fakeBus(t, "cat @DIR@/lines")
  fs.writeFileSync(path.join(bus.dir, "lines"), lines.map(l => l + "\n").join(""))
  const r = spawnSync(HELPER, [], { env: bus.env, encoding: "utf8", timeout: 60000 })
  return r.stdout.split("\n").filter(l => l !== "")
}

test("the_helper_listens_only_for_notify_calls", t => {
  const bus = fakeBus(t, "printf '%s\\n' \"$@\" > @DIR@/args")
  spawnSync(HELPER, [], { env: bus.env, timeout: 10000 })
  assert.deepEqual(fs.readFileSync(path.join(bus.dir, "args"), "utf8").trim().split("\n"), ["--user", "--json=short",
    "--match", "type='method_call',interface='org.freedesktop.Notifications',member='Notify'", "monitor"])
})

test("a_reduced_line_means_the_same_to_the_dock", t => {
  const chromium = h({ "desktop-entry": "chromium" })
  const lines = [
    line({ app: "Chromium", hints: chromium, body: '<a href="https://mail.example.org/">mail</a>\n\nNew mail' }),
    line({ app: "Chromium", hints: chromium, body: "www.chat.example.org\n\nHi" }),
    line({ app: "Chromium", hints: chromium, body: "chat.example.org\n<a href='nohost'>x</a>" }),
    line({ app: "Chromium", hints: chromium, body: "é\n<a href=“https://x.example.org/“>x</a>" }),
    line({ app: "Chromium", hints: chromium, body: "href=" }),
    line({ app: "Chromium", hints: h({ "x-kde-origin-name": "https://outlook.example.org" }), body: "whatever" }),
    line({ app: "Demo Player", body: "feat.artist\nsong" }),
    line({ app: "Chromium", replaces: 7 }),
    line({ app: "volume", hints: { transient: hint("b", true) } }),
    line({ app: "volume", hints: { transient: hint("b", false) } }),
    line({ hints: { "desktop-entry": hint("u", 5) } }),
    line({ body: "" }),
  ]
  const out = reduced(t, lines)
  assert.equal(out.length, lines.length)
  assert.deepEqual(out.map(N.parseNotify), lines.map(N.parseNotify))
})

test("titles_and_texts_stay_in_the_helper", t => {
  const [out] = reduced(t, [line({ summary: "Secret", body: "Hello there\nSecret body",
    hints: { "image-data": hint("(iiibiiay)", [1, 2, [3]]), "secret-hint": hint("s", "Secret") } })])
  assert.ok(!/Secret|image-data/.test(out), out)
})

test("a_huge_notification_reaches_the_shell_short_and_the_next_one_still_counts", t => {
  const big = "x".repeat(50 << 20)
  const image = { "image-data": hint("(iiibiiay)", [1024, 1024, 4096, true, 8, 4, Array(4 << 20).fill(255)]) }
  const hints = h({ "desktop-entry": big.slice(0, 5000), "x-kde-origin-name": big.slice(0, 5000) })
  const out = reduced(t, [
    line({ app: "Huge", body: big }),
    line({ app: big.slice(0, 5000), summary: big.slice(0, 5000), body: "href=" + big.slice(0, 5000), hints }),
    line({ app: "Picture", hints: image }),
    line({ app: "Normal" }),
  ])
  assert.equal(out.length, 4)
  for (const l of out) assert.ok(l.length < 8192, "a line of " + l.length)
  assert.deepEqual(out.map(N.parseNotify).map(n => n.app_name.slice(0, 10)), ["Huge", "xxxxxxxxxx", "Picture", "Normal"])
})

// A program that runs out of memory aborts, and Omarchy reports every core
// dump as a crash. A limit of 1 byte is the kernel's own "do not dump".
test("the_helper_runs_under_a_memory_limit_and_leaves_no_core_dump", t => {
  const bus = fakeBus(t, "cat /proc/self/limits > @DIR@/limits")
  spawnSync(HELPER, [], { env: bus.env, timeout: 10000 })
  const limits = fs.readFileSync(path.join(bus.dir, "limits"), "utf8")
  assert.match(limits, /Max core file size +1 +1 /)
  assert.match(limits, /Max address space +1073741824 +1073741824 /)
})

test("one_beyond_the_memory_limit_ends_the_helper_and_not_the_shell", t => {
  const bus = fakeBus(t, "head -c 700000000 /dev/zero | tr '\\0' x")
  const r = spawnSync(HELPER, [], { env: bus.env, encoding: "utf8", timeout: 60000 })
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, "")
})

test("the_listener_ends_with_the_helper", async t => {
  const bus = fakeBus(t, "echo $$ > @DIR@/pid; exec sleep 30")
  const child = spawn(HELPER, [], { env: bus.env, stdio: ["ignore", "pipe", "ignore"] })
  const pidFile = path.join(bus.dir, "pid")
  const until = async f => { for (let i = 0; i < 100 && !f(); i++) await new Promise(r => setTimeout(r, 50)); return f() }
  assert.ok(await until(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, "utf8").trim() !== ""))
  const pid = Number(fs.readFileSync(pidFile, "utf8"))
  // A killed one that nothing has reaped yet (a container's first process may
  // never do it) is a zombie: it still has a pid, and is not running.
  const alive = () => {
    try { return !/^State:\s+[ZX]/m.test(fs.readFileSync("/proc/" + pid + "/status", "utf8")) } catch { return false }
  }
  assert.ok(alive())
  child.kill("SIGKILL")
  assert.ok(await until(() => !alive()), "busctl still runs")
})

test("the_dock_reads_notifications_only_through_the_helper", () => {
  const service = fs.readFileSync(path.join(__dirname, "..", "Service.qml"), "utf8")
  assert.doesNotMatch(service, /"busctl"/)
  assert.match(service, /command: \["setpriv", "--pdeathsig", "SIGKILL", "--", root\.binDir \+ "\/notices"\]/)
})
