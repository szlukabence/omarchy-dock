.pragma library
.import "toml.js" as Toml
.import "tomledit.js" as TomlEdit

// One edit of items.pinned, planned from what `bin/replace read` printed, and
// the queue that runs edits one at a time. The process work is Service.qml's.

// "<hash>\n<text>" → {hash, text}; the file missing ("none\n") → text null.
function parseRead(out) {
  var nl = out.indexOf("\n")
  var hash = nl < 0 ? out : out.slice(0, nl)
  if (hash === "none") return { hash: "none", text: null }
  return { hash: hash, text: nl < 0 ? "" : out.slice(nl + 1) }
}

// Applies fn(list) → list|null to the fresh text. Returns {action: "write",
// hash, text}, {action: "skip"} (nothing to change) or {action: "refuse",
// reason}.
function plan(readOut, fn) {
  var read = parseRead(readOut)
  var current = []
  if (read.text !== null) {
    var doc
    try {
      doc = Toml.parseToml(read.text)
    } catch (e) {
      var bad = TomlEdit.setPinned(read.text, [])
      return { action: "refuse", reason: bad.ok ? String(e.message || e) : bad.reason }
    }
    var pins = doc.items && typeof doc.items === "object" ? doc.items.pinned : undefined
    if (pins !== undefined) {
      var ok = Array.isArray(pins)
      for (var i = 0; ok && i < pins.length; i++) if (typeof pins[i] !== "string") ok = false
      if (!ok) return { action: "refuse", reason: "items.pinned is not a list of strings" }
      current = pins.slice()
    }
  }
  var next = fn(current.slice())
  // false: a position edit whose entry is no longer where the dock saw it.
  if (next === false) return { action: "refuse", reason: "the pinned list changed; try again" }
  if (next === null || next === undefined) return { action: "skip" }
  var edited = TomlEdit.setPinned(read.text, next)
  if (!edited.ok) return { action: "refuse", reason: edited.reason }
  return { action: "write", hash: read.hash, text: edited.text }
}

// What to do after `replace write` exited with `code`, on attempt 0 or 1:
// "done", "retry" (the file changed since it was read: once more from a
// fresh read) or "fail".
function afterWrite(code, attempt) {
  if (code === 0) return "done"
  if (code === 4 && attempt === 0) return "retry"
  return "fail"
}

// Queue {pending: [edit], active: bool}. enqueue returns true when the edit
// should start now (nothing was running); done returns the next edit, or null
// and goes idle.
function newQueue() { return { pending: [], active: false } }

function enqueue(q, edit) {
  if (q.active) {
    q.pending.push(edit)
    return false
  }
  q.active = true
  return true
}

function done(q) {
  if (q.pending.length > 0) return q.pending.shift()
  q.active = false
  return null
}
