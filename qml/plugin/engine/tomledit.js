.pragma library
.import "toml.js" as Toml

// Edits single settings in the dock's config.toml and nothing else.
//
// The editor works on the text: it finds a key inside its [table] (or the i-th
// [[items.folders]]) and swaps its value for a freshly rendered one, adds the
// key after the table's last key, creates the table at the end, or deletes the
// key line for an unset. Every comment, blank line and unknown key stays byte
// for byte. After the edit the result is parsed again and must equal the
// original with only the targeted keys changed; anything else is refused and
// nothing is saved.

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

function decimalsOf(step) {
  if (!(step > 0)) return 1
  var s = String(step)
  var e = s.match(/e-(\d+)$/)
  if (e) return parseInt(e[1], 10)
  var p = s.indexOf(".")
  return p < 0 ? 0 : s.length - p - 1
}

// A bare array (the layout the Rust dock writes for `items.pinned`).
function renderArray(list) {
  if (!list || list.length === 0) return "[]"
  var out = "[\n"
  for (var i = 0; i < list.length; i++) out += "    " + quote(String(list[i])) + ",\n"
  return out + "]"
}

// `pinned = [...]` in the layout the Rust dock writes.
function renderPinned(list) { return "pinned = " + renderArray(list) }

// The TOML text of one value. Floats always carry a decimal point and are
// rounded to the decimals of op.step, in the shortest form as Rust writes an
// f64 (1.9, not 1.90); type "int" is a plain integer.
function renderValue(value, op) {
  var type = op && op.type
  if (Array.isArray(value)) return renderArray(value)
  if (typeof value === "boolean") return value ? "true" : "false"
  if (typeof value === "string") return quote(value)
  if (typeof value === "number") {
    if (type === "int") return String(Math.round(value))
    if (type === "float") {
      var s = String(Number(value.toFixed(decimalsOf(op.step))))
      return s.indexOf(".") < 0 ? s + ".0" : s
    }
    return String(value)
  }
  return quote(String(value))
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

function cloneDoc(v) { return JSON.parse(JSON.stringify(v)) }

function pathName(path) {
  var parts = []
  for (var i = 0; i < path.length; i++) parts.push(String(path[i]))
  return parts.join(".")
}

// Where an op points: the table (an array-of-tables element when `index` is
// set), the key inside it, and a name for messages.
function target(op) {
  var p = op.path
  if (p.length === 4 && p[0] === "items" && p[1] === "folders")
    return { table: "items.folders", index: p[2], key: p[3], label: "items.folders[" + p[2] + "]." + p[3] }
  return { table: String(p[0]), index: -1, key: String(p[1]), label: p[0] + "." + p[1] }
}

function unsupported(t) {
  return t.table + " in config.toml uses a form that is not supported (a dotted key, an inline table or [" + t.table + "." + t.key + "]); edit " + t.label + " by hand"
}

// The expected value of an op as the parser will read it back.
function expectedValue(op) {
  var v = op.set
  if (typeof v === "number" && (op.type === "float" || op.type === "int")) return Number(renderValue(v, op))
  return Array.isArray(v) ? v.slice() : v
}

function applyToDoc(doc, op) {
  var t = target(op)
  var tbl
  if (t.index >= 0) {
    var arr = doc.items && doc.items.folders
    if (!Array.isArray(arr) || !arr[t.index]) return false
    tbl = arr[t.index]
  } else {
    tbl = doc[t.table]
    if (tbl === undefined) {
      if (op.unset) return true
      tbl = doc[t.table] = {}
    }
  }
  if (typeof tbl !== "object" || tbl === null || Array.isArray(tbl)) return false
  if (op.unset) delete tbl[t.key]
  else tbl[t.key] = expectedValue(op)
  return true
}

// True when `after` is `before` with only the ops' keys changed.
function checkOps(before, after, ops) {
  try {
    var expected = (before === null || before === undefined) ? {} : cloneDoc(Toml.parseToml(before))
    for (var i = 0; i < ops.length; i++) if (!applyToDoc(expected, ops[i])) return false
    return sameValue(expected, Toml.parseToml(after))
  } catch (e) {
    return false
  }
}

function checkEdit(before, after, list) {
  return checkOps(before, after, [{ path: ["items", "pinned"], set: list }])
}

// Scans `text` for the op's key. Returns {error} or
// {tableFound, keyFound, lineStart, valueStart, valueEnd, afterLine, insertAt}.
function locate(text, t) {
  var current = null            // {name, index} of the table the scan is in
  var folderCount = 0
  var res = { tableFound: false, keyFound: false, insertAt: -1 }
  var pos = 0
  while (pos < text.length) {
    var ls = pos
    var i = pos
    while (text[i] === " " || text[i] === "\t") i++
    var c = text[i]
    if (c === undefined || c === "\n" || c === "\r" || c === "#") { pos = lineEnd(text, ls); continue }
    if (c === "[") {
      var isArray = text[i + 1] === "["
      var hk = readKey(text, i + (isArray ? 2 : 1))
      var name = hk ? hk.segments.join(".") : null
      if (name !== null && (name === t.table + "." + t.key || name.indexOf(t.table + "." + t.key + ".") === 0))
        return { error: unsupported(t) }
      if (isArray) {
        current = { name: name === null ? "\u0000" : name, index: -1 }
        if (name === t.table) {
          current.index = folderCount++
          if (current.index === t.index) { res.tableFound = true; res.insertAt = lineEnd(text, ls) }
        }
      } else {
        current = { name: name === null ? "\u0000" : name, index: -1 }
        if (t.index < 0 && name === t.table) { res.tableFound = true; res.insertAt = lineEnd(text, ls) }
      }
      pos = lineEnd(text, ls)
      continue
    }
    var key = readKey(text, i)
    if (!key) { pos = lineEnd(text, ls); continue }
    var eq = key.next
    var vEnd = text[eq] === "=" ? valueEnd(text, eq + 1) : eq
    var after = lineEnd(text, vEnd)
    if (current === null && key.segments[0] === t.table) return { error: unsupported(t) }
    var inTable = current !== null && current.name === t.table && current.index === t.index
    if (inTable) {
      res.insertAt = after
      if (key.segments[0] === t.key) {
        if (key.segments.length > 1) return { error: unsupported(t) }
        res.keyFound = true
        res.lineStart = ls
        res.valueStart = i
        res.valueEnd = vEnd
        res.afterLine = after
      }
    }
    pos = after
  }
  return res
}

function applyOne(text, op) {
  var t = target(op)
  var loc = locate(text, t)
  if (loc.error) return refuse(loc.error)
  if (op.unset) {
    if (!loc.keyFound) return { ok: true, text: text }
    return { ok: true, text: text.slice(0, loc.lineStart) + text.slice(loc.afterLine) }
  }
  var value = op.set
  if (typeof value === "number") {
    if (!isFinite(value)) return refuse(t.label + " is not a number; nothing was saved")
    if (typeof op.min === "number" && value < op.min) return refuse(t.label + " must be at least " + op.min + "; nothing was saved")
    if (typeof op.max === "number" && value > op.max) return refuse(t.label + " must be at most " + op.max + "; nothing was saved")
  }
  var line = t.key + " = " + renderValue(value, op)
  if (loc.keyFound) return { ok: true, text: text.slice(0, loc.valueStart) + line + text.slice(loc.valueEnd) }
  if (t.index >= 0 && !loc.tableFound) return refuse("config.toml has no [[items.folders]] number " + (t.index + 1) + ", so " + t.label + " was not changed")
  if (loc.tableFound) {
    var at = loc.insertAt
    var lead = at > 0 && text[at - 1] !== "\n" ? "\n" : ""
    return { ok: true, text: text.slice(0, at) + lead + line + "\n" + text.slice(at) }
  }
  if (text === "") return { ok: true, text: "[" + t.table + "]\n" + line + "\n" }
  var sep = text.slice(-2) === "\n\n" ? "" : (text.slice(-1) === "\n" ? "\n" : "\n\n")
  return { ok: true, text: text + sep + "[" + t.table + "]\n" + line + "\n" }
}

function validShape(op) {
  if (!op || !Array.isArray(op.path)) return false
  if (op.path.length === 2) return typeof op.path[0] === "string" && typeof op.path[1] === "string"
  return op.path.length === 4 && op.path[0] === "items" && op.path[1] === "folders" && op.path[2] >= 0 && Math.floor(op.path[2]) === op.path[2] && typeof op.path[3] === "string"
}

// Applies every op to `text` (null = no file yet). Returns {ok, text} or
// {ok: false, reason}; nothing is half applied.
function apply(text, ops) {
  var original = (text === null || text === undefined) ? "" : text
  var doc
  try {
    doc = original === "" ? {} : Toml.parseToml(original)
  } catch (e) {
    var msg = String(e.message || e).replace(/^line \d+: /, "")
    return refuse("config.toml does not parse (line " + (e.line || 0) + "): " + msg)
  }
  var out = original
  for (var i = 0; i < ops.length; i++) {
    var op = ops[i]
    if (!validShape(op)) return refuse("an unknown setting was asked for; nothing was saved")
    var t = target(op)
    var cur = t.index >= 0 ? (doc.items && Array.isArray(doc.items.folders) && doc.items.folders[t.index] || {})[t.key] : (doc[t.table] || {})[t.key]
    if (!op.unset && cur !== undefined && !(cur !== null && typeof cur === "object" && !Array.isArray(cur)) && Array.isArray(cur) !== Array.isArray(op.set))
      return refuse(t.label + " in config.toml is not a " + (Array.isArray(op.set) ? "list" : "single value") + "; edit it by hand")
    var r = applyOne(out, op)
    if (!r.ok) return r
    out = r.text
  }
  if (!checkOps(original, out, ops)) return refuse("could not apply the change, nothing was saved")
  return { ok: true, text: out }
}

function setPinned(text, list) {
  return apply(text, [{ path: ["items", "pinned"], set: list }])
}
