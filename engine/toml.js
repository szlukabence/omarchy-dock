.pragma library

// A TOML reader for the dock's config.toml.
//
// It covers the TOML the dock's config uses and nothing more:
//   * comments,
//   * [tables] and [[arrays of tables]],
//   * bare, quoted and dotted keys,
//   * basic and literal strings,
//   * integers and floats, booleans,
//   * arrays (nested, multi-line, trailing comma) and inline tables.
// Anything else, such as multi-line strings and dates, is refused with the
// line it is on. Refusing is safer than guessing: the dock then keeps its
// last good config and says why.
//
// A whole-number float (`400.0`) reads as the number 400, so the config
// layer cannot tell it from an integer. The Rust dock's serde would refuse
// one for an integer setting; here it is accepted.

function TomlError(line, message) {
  this.line = line
  this.message = "line " + line + ": " + message
}
TomlError.prototype.toString = function() { return "TomlError: " + this.message }

// Parses `text` and returns a plain object. Throws a TomlError ({line,
// message}) on anything it does not read.
function parseToml(text) {
  var src = String(text)
  var pos = 0
  var line = 1
  var root = {}
  var current = root
  // Tables a header or a dotted key defined, so defining one again is an error.
  var defined = new Set()
  var implicit = new Set()

  function fail(message) { throw new TomlError(line, message) }
  function peek(n) { return src.substr(pos, n || 1) }
  function atEnd() { return pos >= src.length }

  function advance() {
    if (src[pos] === "\n") line++
    pos++
  }

  // Spaces and tabs only: a newline ends a key/value pair.
  function skipSpaces() {
    while (!atEnd() && (src[pos] === " " || src[pos] === "\t")) pos++
  }

  function skipComment() {
    if (src[pos] === "#") while (!atEnd() && src[pos] !== "\n") pos++
  }

  // Whitespace, newlines and comments, as found inside arrays.
  function skipBlank() {
    for (;;) {
      skipSpaces()
      if (src[pos] === "#") { skipComment(); continue }
      if (src[pos] === "\r" && src[pos + 1] === "\n") { pos++; continue }
      if (src[pos] === "\n") { advance(); continue }
      return
    }
  }

  function expectLineEnd() {
    skipSpaces()
    skipComment()
    if (src[pos] === "\r") pos++
    if (atEnd()) return
    if (src[pos] !== "\n") fail("expected the end of the line, found " + JSON.stringify(src[pos]))
    advance()
  }

  function bareKey() {
    var start = pos
    while (!atEnd() && /[A-Za-z0-9_-]/.test(src[pos])) pos++
    if (pos === start) fail("expected a key")
    return src.slice(start, pos)
  }

  function key() {
    if (peek(3) === '"""' || peek(3) === "'''") fail("multi-line strings are not supported")
    if (src[pos] === '"') return basicString()
    if (src[pos] === "'") return literalString()
    return bareKey()
  }

  // A dotted key: a.b."c d".e
  function keyPath() {
    var parts = []
    for (;;) {
      skipSpaces()
      parts.push(key())
      skipSpaces()
      if (src[pos] !== ".") return parts
      pos++
    }
  }

  function basicString() {
    if (peek(3) === '"""') fail("multi-line strings are not supported")
    pos++
    var out = ""
    for (;;) {
      if (atEnd() || src[pos] === "\n") fail("unterminated string")
      var c = src[pos++]
      if (c === '"') return out
      if (c !== "\\") { out += c; continue }
      var e = src[pos++]
      if (e === "n") out += "\n"
      else if (e === "t") out += "\t"
      else if (e === "r") out += "\r"
      else if (e === "b") out += "\b"
      else if (e === "f") out += "\f"
      else if (e === '"') out += '"'
      else if (e === "\\") out += "\\"
      else if (e === "u" || e === "U") {
        var len = e === "u" ? 4 : 8
        var hex = src.substr(pos, len)
        if (!/^[0-9A-Fa-f]+$/.test(hex) || hex.length !== len) fail("bad unicode escape")
        out += String.fromCodePoint(parseInt(hex, 16))
        pos += len
      } else fail("bad escape \\" + e)
    }
  }

  function literalString() {
    if (peek(3) === "'''") fail("multi-line strings are not supported")
    pos++
    var start = pos
    while (!atEnd() && src[pos] !== "'" && src[pos] !== "\n") pos++
    if (src[pos] !== "'") fail("unterminated string")
    var out = src.slice(start, pos)
    pos++
    return out
  }

  function number() {
    var m = /^[+-]?(inf|nan)/.exec(src.slice(pos))
    if (m) {
      pos += m[0].length
      var v = m[1] === "inf" ? Infinity : NaN
      return m[0][0] === "-" ? -v : v
    }
    var radix = /^0([xob])[0-9A-Fa-f_]+/.exec(src.slice(pos))
    if (radix) {
      pos += radix[0].length
      var digits = radix[0].slice(2).replace(/_/g, "")
      return parseInt(digits, { x: 16, o: 8, b: 2 }[radix[1]])
    }
    var tok = /^[+-]?[0-9_]+(\.[0-9_]+)?([eE][+-]?[0-9_]+)?/.exec(src.slice(pos))
    if (!tok) fail("expected a value")
    var rest = src.slice(pos + tok[0].length)
    // 1979-05-27 or 07:32:00 would read as a number and then a stray dash.
    if (/^[-:]/.test(rest)) fail("dates and times are not supported")
    pos += tok[0].length
    var text = tok[0].replace(/_/g, "")
    var n = Number(text)
    if (isNaN(n)) fail("bad number " + tok[0])
    return n
  }

  function array() {
    pos++
    var out = []
    for (;;) {
      skipBlank()
      if (src[pos] === "]") { pos++; return out }
      out.push(value())
      skipBlank()
      if (src[pos] === ",") { pos++; continue }
      if (src[pos] === "]") { pos++; return out }
      fail("expected , or ] in an array")
    }
  }

  function inlineTable() {
    pos++
    var table = {}
    var seen = new Set()
    skipSpaces()
    if (src[pos] === "}") { pos++; return table }
    for (;;) {
      var path = keyPath()
      if (src[pos] !== "=") fail("expected = after a key")
      pos++
      skipSpaces()
      assign(table, path, value(), seen)
      skipSpaces()
      if (src[pos] === ",") { pos++; skipSpaces(); continue }
      if (src[pos] === "}") { pos++; return table }
      fail("expected , or } in an inline table")
    }
  }

  function value() {
    var c = src[pos]
    if (c === '"') return basicString()
    if (c === "'") return literalString()
    if (c === "[") return array()
    if (c === "{") return inlineTable()
    if (src.startsWith("true", pos) && !/[A-Za-z0-9_]/.test(src[pos + 4] || "")) { pos += 4; return true }
    if (src.startsWith("false", pos) && !/[A-Za-z0-9_]/.test(src[pos + 5] || "")) { pos += 5; return false }
    if (c !== undefined && /[0-9+\-in]/.test(c)) return number()
    fail("expected a value")
  }

  function isTable(v) { return v !== null && typeof v === "object" && !Array.isArray(v) }

  // Sets table[path] = v, making the intermediate tables of a dotted key.
  // `seen` holds the full dotted names already set in this table.
  function assign(table, path, v, seen) {
    var t = table
    for (var i = 0; i < path.length - 1; i++) {
      var k = path[i]
      if (t[k] === undefined) t[k] = {}
      else if (!isTable(t[k])) fail("key " + path.slice(0, i + 1).join(".") + " is not a table")
      t = t[k]
    }
    var full = path.join("\u0000")
    var last = path[path.length - 1]
    if (seen.has(full) || t[last] !== undefined) fail("key " + path.join(".") + " is given twice")
    seen.add(full)
    t[last] = v
  }

  var seenKeys = new Map()
  function seenFor(table) {
    if (!seenKeys.has(table)) seenKeys.set(table, new Set())
    return seenKeys.get(table)
  }

  function header() {
    var arrayOfTables = peek(2) === "[["
    pos += arrayOfTables ? 2 : 1
    var path = keyPath()
    if (arrayOfTables) {
      if (peek(2) !== "]]") fail("expected ]] to close the header")
      pos += 2
    } else {
      if (src[pos] !== "]") fail("expected ] to close the header")
      pos++
    }
    expectLineEnd()

    var t = root
    for (var i = 0; i < path.length - 1; i++) {
      var k = path[i]
      if (t[k] === undefined) { t[k] = {}; implicit.add(t[k]) }
      t = Array.isArray(t[k]) ? t[k][t[k].length - 1] : t[k]
      if (!isTable(t)) fail("key " + path.slice(0, i + 1).join(".") + " is not a table")
    }
    var last = path[path.length - 1]
    if (arrayOfTables) {
      if (t[last] === undefined) t[last] = []
      if (!Array.isArray(t[last])) fail(path.join(".") + " is not an array of tables")
      var fresh = {}
      t[last].push(fresh)
      current = fresh
      return
    }
    if (t[last] === undefined) t[last] = {}
    else if (!isTable(t[last])) fail(path.join(".") + " is not a table")
    else if (defined.has(t[last]) || !implicit.has(t[last])) fail("table [" + path.join(".") + "] is defined twice")
    implicit.delete(t[last])
    defined.add(t[last])
    current = t[last]
  }

  while (!atEnd()) {
    skipSpaces()
    if (atEnd()) break
    var c = src[pos]
    if (c === "#") { skipComment(); continue }
    if (c === "\r") { pos++; continue }
    if (c === "\n") { advance(); continue }
    if (c === "[") { header(); continue }
    var path = keyPath()
    if (src[pos] !== "=") fail("expected = after a key")
    pos++
    skipSpaces()
    if (atEnd() || src[pos] === "\n") fail("expected a value")
    var startLine = line
    var v = value()
    // A dotted key makes tables that a later header may not redefine.
    assign(current, path, v, seenFor(current))
    if (line !== startLine && !Array.isArray(v)) fail("a value must end on its own line")
    expectLineEnd()
  }
  return root
}
