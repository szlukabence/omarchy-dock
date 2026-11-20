.pragma library

// Notifications as they are sent, for unread badges (src/notices.rs).
//
// Every notification is a `Notify` call to org.freedesktop.Notifications on
// the session bus. The dock listens with a `busctl --json=short monitor`
// child process and keeps only who sent each one: the app's name, its
// desktop id and, for a browser, the site. parseNotify drops the summary,
// the body, the actions and the icon inside itself; nothing else may keep
// a monitor line.

// Browsers whose notifications stand for a site rather than the browser.
var BROWSERS = ["chromium", "chrome", "google-chrome", "microsoft-edge", "brave", "vivaldi", "opera", "helium"]

// True when the desktop entry or the app name starts with a browser's name,
// also after replacing spaces with dashes.
function isBrowser(entry, app) {
  function named(s) {
    var lower = String(s).toLowerCase()
    var dashed = lower.replace(/ /g, "-")
    for (var i = 0; i < BROWSERS.length; i++) {
      if (lower.indexOf(BROWSERS[i]) === 0 || dashed.indexOf(BROWSERS[i]) === 0) return true
    }
    return false
  }
  return named(entry) || named(app)
}

// The lowercased host of a URL, or null.
function urlHost(url) {
  var s = String(url)
  var at = s.indexOf("://")
  if (at < 0) return null
  var rest = s.slice(at + 3)
  var authority = rest.split(/[\/?#]/)[0]
  var login = authority.lastIndexOf("@")
  var host = login >= 0 ? authority.slice(login + 1) : authority
  host = host.split(":")[0].toLowerCase()
  return host !== "" ? host : null
}

// The site a browser notification came from: the KDE origin hint, then a
// link in the body, then (browsers only) a bare host on the first line.
// `hints` is a plain {name: value} map.
function origin(hints, body, browser) {
  body = typeof body === "string" ? body : ""
  var hint = hints && typeof hints["x-kde-origin-name"] === "string" ? hints["x-kde-origin-name"] : ""
  if (hint !== "") return urlHost(hint) || hint.toLowerCase()
  var i = body.indexOf("href=")
  if (i >= 0) {
    var rest = body.slice(i + 5)
    // The quote may be any character, including one outside the BMP.
    var chars = Array.from(rest)
    if (chars.length === 0) return null
    var quote = chars[0]
    var url = rest.slice(quote.length).split(quote)[0]
    var host = urlHost(url)
    if (host !== null) return host
  }
  if (browser) {
    var first = body.split("\n")[0].trim()
    var bare = first !== "" && first.indexOf(".") >= 0 && !/\s/.test(first)
    if (bare) return urlHost(first) || first.toLowerCase()
  }
  return null
}

function hintValue(raw) {
  return raw !== null && typeof raw === "object" ? raw.data : undefined
}

// One `busctl --json=short monitor` line -> {app_name, desktop_entry, origin}
// for a countable Notify call, else null. Never throws.
function parseNotify(line) {
  try {
    var msg = JSON.parse(line)
    if (msg === null || typeof msg !== "object") return null
    if (msg.type !== "method_call" || msg.member !== "Notify") return null
    if (msg.interface !== "org.freedesktop.Notifications") return null
    var data = msg.payload && msg.payload.data
    if (!Array.isArray(data) || data.length < 8) return null
    var app = data[0], replaces = data[1], body = data[4], raw = data[6]
    if (typeof app !== "string" || typeof replaces !== "number") return null
    if (replaces !== 0) return null
    var hints = {}
    if (raw !== null && typeof raw === "object") {
      for (var k in raw) hints[k] = hintValue(raw[k])
    }
    if (hints["transient"] === true) return null
    var entry = typeof hints["desktop-entry"] === "string" ? hints["desktop-entry"] : ""
    return { app_name: app, desktop_entry: entry, origin: origin(hints, body, isBrowser(entry, app)) }
  } catch (e) {
    return null
  }
}

// Restart delay for the monitor process: 2 s, doubled after each run that
// lasted 10 s or less, capped at 60 s, and reset by a longer run.
var BACKOFF_MIN_MS = 2000
var BACKOFF_MAX_MS = 60000
var BACKOFF_STABLE_MS = 10000

function nextBackoff(prevMs, ranMs) {
  if (ranMs > BACKOFF_STABLE_MS) return BACKOFF_MIN_MS
  return Math.min(prevMs * 2, BACKOFF_MAX_MS)
}
