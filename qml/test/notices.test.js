const { test } = require("node:test")
const assert = require("node:assert/strict")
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
