.pragma library
.import "toml.js" as Toml

// Edits `items.pinned` in the dock's config.toml and nothing else.
//
// The editor works on the text: it finds the `pinned` key inside the
// [items] table and swaps its value for a freshly rendered array, so every
// comment, blank line and unknown key stays byte for byte. After the edit the
// result is parsed again and must equal the original with only `items.pinned`
// changed; anything else is refused and nothing is saved.

var UNSUPPORTED = "this form of items (a dotted key, an inline table or [items.pinned]) is not supported; edit pinned by hand"

function quote(s) {
  var out = "\""
  for (var i = 0; i < s.length; i++) {
    var c = s[i]
    var code = s.charCodeAt(i)
    if (c === "\\") out += "\\\\"
    else if (c === "\"") out += "\\\""
    else if (c === "\b") out += "\\b"
    else if (c === "\t") out += "\\t"
    else if (c === "\n") out += "\\n"
    else if (c === "\f") out += "\\f"
    else if (c === "\r") out += "\\r"
    else if (code < 0x20 || code === 0x7f) out += "\\u" + ("0000" + code.toString(16).toUpperCase()).slice(-4)
    else out += c
  }
  return out + "\""
}

// `pinned = [...]` in the layout the Rust dock writes.
function renderPinned(list) {
  if (!list || list.length === 0) return "pinned = []"
  var out = "pinned = [\n"
  for (var i = 0; i < list.length; i++) out += "    " + quote(String(list[i])) + ",\n"
  return out + "]"
}

function sameValue(a, b) {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  var ka = Object.keys(a), kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  for (var i = 0; i < ka.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(b, ka[i])) return false
    if (!sameValue(a[ka[i]], b[ka[i]])) return false
  }
  return true
}

// True when `after` is `before` with only items.pinned set to `list`.
function checkEdit(before, after, list) {
  try {
    var expected = (before === null || before === undefined) ? {} : Toml.parseToml(before)
    if (typeof expected.items !== "object" || expected.items === null || Array.isArray(expected.items)) {
      if (expected.items !== undefined) return false
      expected.items = {}
    }
    expected.items.pinned = list.slice()
    return sameValue(expected, Toml.parseToml(after))
  } catch (e) {
    return false
  }
}

function isBare(c) { return /[A-Za-z0-9_-]/.test(c) }

// Reads a (possibly dotted) key at `pos`. Returns {segments, end} where end
// is the offset of the character after the key (before spaces and `=`), or
// null when no key is there.
function readKey(text, pos) {
  var segments = []
  var i = pos
  for (;;) {
    while (text[i] === " " || text[i] === "\t") i++
    var c = text[i]
    var seg = ""
    if (c === "\"") {
      i++
      while (i < text.length && text[i] !== "\"" && text[i] !== "\n") {
        if (text[i] === "\\") { seg += text[i + 1] === "\"" ? "\"" : text[i] + (text[i + 1] || ""); i += 2; continue }
        seg += text[i++]
      }
      if (text[i] !== "\"") return null
      i++
    } else if (c === "'") {
      i++
      while (i < text.length && text[i] !== "'" && text[i] !== "\n") seg += text[i++]
      if (text[i] !== "'") return null
      i++
    } else {
      while (i < text.length && isBare(text[i])) seg += text[i++]
      if (seg === "") return null
    }
    segments.push(seg)
    var end = i
    while (text[i] === " " || text[i] === "\t") i++
    if (text[i] === ".") { i++; continue }
    return { segments: segments, end: end, next: i }
  }
}

// From `pos` (just after `=`) to the end of the value: the offset just past
// its last significant character. Strings, nested brackets and comments are
// honoured, so a value may span lines.
function valueEnd(text, pos) {
  var i = pos
  var depth = 0
  var last = pos
  while (i < text.length) {
    var c = text[i]
    if (c === "\n") {
      if (depth === 0) break
      i++
    } else if (c === " " || c === "\t" || c === "\r") {
      i++
    } else if (c === "#") {
      while (i < text.length && text[i] !== "\n") i++
    } else if (c === "\"") {
      i++
      while (i < text.length && text[i] !== "\"" && text[i] !== "\n") i += text[i] === "\\" ? 2 : 1
      i++
      last = i
    } else if (c === "'") {
      i++
      while (i < text.length && text[i] !== "'" && text[i] !== "\n") i++
      i++
      last = i
    } else {
      if (c === "[" || c === "{") depth++
      else if (c === "]" || c === "}") depth--
      i++
      last = i
    }
  }
  return Math.min(last, text.length)
}

function lineEnd(text, pos) {
  var nl = text.indexOf("\n", pos)
  return nl < 0 ? text.length : nl + 1
}

// A table header line at `pos` (after leading spaces): the dotted name, or
// null for an array of tables.
function readHeader(text, pos) {
  if (text[pos + 1] === "[") return { name: null, isArray: true }
  var key = readKey(text, pos + 1)
  if (!key) return { name: null, isArray: false }
  return { name: key.segments.join("."), segments: key.segments, isArray: false }
}

function refuse(reason) { return { ok: false, reason: reason } }

function setPinned(text, list) {
  if (text === null || text === undefined || text === "")
    return { ok: true, text: "[items]\n" + renderPinned(list) + "\n" }

  var doc
  try {
    doc = Toml.parseToml(text)
  } catch (e) {
    var msg = String(e.message || e).replace(/^line \d+: /, "")
    return refuse("config.toml does not parse (line " + (e.line || 0) + "): " + msg)
  }
  if (doc.items !== undefined && (typeof doc.items !== "object" || doc.items === null || Array.isArray(doc.items)))
    return refuse(UNSUPPORTED)

  var current = ""        // the table the scan is in ("" = the top)
  var seenItems = false
  var keyStart = -1, keyValueEnd = -1
  var insertAt = -1       // just past the last key line of [items], or its header
  var pos = 0
  while (pos < text.length) {
    var ls = pos
    var i = pos
    while (text[i] === " " || text[i] === "\t") i++
    var c = text[i]
    if (c === undefined || c === "\n" || c === "\r" || c === "#") { pos = lineEnd(text, ls); continue }
    if (c === "[") {
      var h = readHeader(text, i)
      current = h.isArray ? "\u0000" + (h.name || "") : (h.name === null ? "\u0000" : h.name)
      if (h.name === "items" && !h.isArray) {
        seenItems = true
        insertAt = lineEnd(text, ls)
      } else if (h.name !== null && (h.name === "items.pinned" || h.name.indexOf("items.pinned.") === 0)) {
        return refuse(UNSUPPORTED)
      } else if (h.isArray) {
        // [[items.pinned]] and friends
        var k = readKey(text, i + 2)
        if (k && k.segments[0] === "items" && k.segments[1] === "pinned") return refuse(UNSUPPORTED)
      }
      pos = lineEnd(text, ls)
      continue
    }
    var key = readKey(text, i)
    if (!key) { pos = lineEnd(text, ls); continue }
    var eq = key.next
    var vEnd = text[eq] === "=" ? valueEnd(text, eq + 1) : eq
    var after = lineEnd(text, vEnd)
    if (current === "" && key.segments[0] === "items") return refuse(UNSUPPORTED)
    if (current === "items") {
      insertAt = after
      if (key.segments.length === 1 && key.segments[0] === "pinned") {
        keyStart = i
        keyValueEnd = vEnd
      }
    }
    pos = after
  }

  if (doc.items && doc.items.pinned !== undefined && !Array.isArray(doc.items.pinned))
    return refuse("items.pinned in config.toml is not a list; edit it by hand")

  var out
  if (keyStart >= 0) {
    out = text.slice(0, keyStart) + renderPinned(list) + text.slice(keyValueEnd)
  } else if (seenItems) {
    var lead = insertAt > 0 && text[insertAt - 1] !== "\n" ? "\n" : ""
    out = text.slice(0, insertAt) + lead + renderPinned(list) + "\n" + text.slice(insertAt)
  } else {
    var sep = text.slice(-2) === "\n\n" ? "" : (text.slice(-1) === "\n" ? "\n" : "\n\n")
    out = text + sep + "[items]\n" + renderPinned(list) + "\n"
  }
  if (!checkEdit(text, out, list)) return refuse("could not apply the change, nothing was saved")
  return { ok: true, text: out }
}
