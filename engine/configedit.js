.pragma library
.import "toml.js" as Toml
.import "tomledit.js" as TomlEdit
.import "config.js" as Config

// One edit of config.toml, planned from what `bin/replace read` printed, and
// the queue that runs edits one at a time. The process work is Service.qml's.

// "<hash>\n<text>" → {hash, text}; the file missing ("none\n") → text null.
function parseRead(out) {
  var nl = out.indexOf("\n")
  var hash = nl < 0 ? out : out.slice(0, nl)
  if (hash === "none") return { hash: "none", text: null }
  return { hash: hash, text: nl < 0 ? "" : out.slice(nl + 1) }
}

// Applies fn(cfg) to the fresh text, where cfg is the config parsed from it
// with the defaults filled in (a known key of the wrong type reads as its
// default, so an edit can repair it; cfg.invalid names such keys), and fn returns an op list (see
// TomlEdit.apply), null (nothing to do) or {refuse: reason}. Returns
// {action: "write", hash, text}, {action: "skip"} or {action: "refuse",
// reason}. No op reaches the editor unless Config.validateOp passes it.
function plan(readOut, fn) {
  var read = parseRead(readOut)
  var parsed = Config.parseLenient(read.text)
  if (!parsed.ok) {
    var bad = TomlEdit.apply(read.text, [])
    return { action: "refuse", reason: bad.ok ? parsed.error : bad.reason }
  }
  var ops = fn(parsed.cfg)
  if (ops === null || ops === undefined) return { action: "skip" }
  if (!Array.isArray(ops)) {
    if (ops && typeof ops.refuse === "string") return { action: "refuse", reason: ops.refuse }
    return { action: "refuse", reason: "an unknown setting was asked for" }
  }
  if (ops.length === 0) return { action: "skip" }
  for (var i = 0; i < ops.length; i++) {
    var why = Config.validateOp(ops[i])
    if (why !== null) return { action: "refuse", reason: why }
  }
  var edited = TomlEdit.apply(read.text, ops)
  if (!edited.ok) return { action: "refuse", reason: edited.reason }
  return { action: "write", hash: read.hash, text: edited.text }
}

// A list function fn(list) → list | null | false (false: a position edit whose
// entry is no longer where the dock saw it) as a config edit of items.pinned.
function pinnedEdit(fn) {
  return function(cfg) {
    if (cfg.invalid && cfg.invalid.indexOf("items.pinned") >= 0)
      return { refuse: "items.pinned is not a list of strings" }
    var next = fn(cfg.items.pinned.slice())
    if (next === false) return { refuse: "the pinned list changed; try again" }
    if (next === null || next === undefined) return null
    return [{ path: ["items", "pinned"], set: next }]
  }
}

// The autohide switch: never → intelligent, anything else → never.
function toggleAutohideOps(cfg) {
  return [{ path: ["autohide", "mode"], set: cfg.autohide.mode === "never" ? "intelligent" : "never" }]
}

// What to do after `replace write` exited with `code`, on attempt 0 or 1:
// "done", "retry" (the file changed since it was read: once more from a
// fresh read) or "fail".
function afterWrite(code, attempt) {
  if (code === 0) return "done"
  if (code === 4 && attempt === 0) return "retry"
  return "fail"
}

// Whether bin/replace exited with one of its own codes. Any other end, such as
// the number of the signal that stopped it at its time limit, or -1 when it
// never started, says nothing about the file.
function reported(code) { return code === 0 || code === 1 || code === 4 || code === 5 }

// bin/replace's write or remove that ended without a report is asked again as
// `replace settle <same arguments>`, which finishes or undoes it and exits as
// the call would have. The argv for that, or null for any other command.
function settleArgv(argv) {
  if (!argv || argv.length < 2 || !/\/replace$/.test(argv[0])) return null
  if (argv[1] !== "write" && argv[1] !== "remove") return null
  return [argv[0], "settle"].concat(argv.slice(1))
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
