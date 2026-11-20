const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { loadEngine } = require("./harness")
const I = loadEngine("ipc.js")
const S = loadEngine("state.js")

// The functions the ShellIpc in Service.qml declares: name, parameters and
// return type, as `function name(a: string): string`.
function declaredFunctions() {
  const text = fs.readFileSync(path.join(__dirname, "..", "Service.qml"), "utf8")
  const start = text.indexOf("ShellIpc {")
  assert.ok(start >= 0, "Service.qml declares a ShellIpc")
  let depth = 0
  let end = start
  for (let i = text.indexOf("{", start); i < text.length; i++) {
    if (text[i] === "{") depth++
    else if (text[i] === "}" && --depth === 0) { end = i; break }
  }
  const block = text.slice(start, end)
  assert.match(block, /target:\s*"omarchy-dock"/)
  const out = []
  const re = /function\s+(\w+)\s*\(([^)]*)\)\s*(:\s*\w+)?/g
  let m
  while ((m = re.exec(block)) !== null) {
    const params = m[2].trim() === "" ? [] : m[2].split(",").map(p => p.trim())
    out.push({ name: m[1], params, ret: m[3] ? m[3].replace(/[:\s]/g, "") : null })
  }
  return out
}

// ── src/ipc_ctl.rs tests, rewritten for the shell's string arguments ──────
test("activate_is_one_based_on_the_wire", () => {
  // Keybindings read `activate 1` for the first icon.
  assert.equal(I.activateIndex("1"), 0)
  assert.equal(I.activateIndex("9"), 8)
  assert.equal(I.activateIndex("12"), 11)
  // Zero would silently mean "last item" if we just subtracted.
  assert.equal(I.activateIndex("0"), null)
})

test("rejects_unknown_and_malformed", () => {
  // Also activate_rejects_what_is_not_a_positive_integer: the fast path
  // passes the argument as typed, so nothing is trimmed or rounded.
  for (const bad of ["", "x", "1.5", "-1", " 3", "3 ", "+3", "03", "1e2", "0x1", null, undefined])
    assert.equal(I.activateIndex(bad), null, JSON.stringify(bad))
})

test("accepts_the_simple_verbs", () => {
  assert.deepEqual(I.VERBS.map(v => v.name),
    ["activate", "minimize", "restore", "restoreAll", "reveal", "hide", "toggleAutohide", "settings", "apps", "showNumbers", "hideNumbers"])
  // Exactly the functions the ShellIpc declares, with the arity the shell's
  // fast path checks, every parameter typed string and every result a string
  // (qs ipc needs the types).
  const declared = declaredFunctions()
  assert.deepEqual(declared.map(f => f.name), I.VERBS.map(v => v.name))
  for (const f of declared) {
    const verb = I.VERBS.find(v => v.name === f.name)
    assert.equal(f.params.length, verb.arity, f.name)
    for (const p of f.params) assert.match(p, /^\w+:\s*string$/, f.name)
    assert.equal(f.ret, "string", f.name)
  }
})

test("minimize_and_restore_are_verbs", () => {
  for (const name of ["minimize", "restore", "restoreAll"]) {
    const verb = I.VERBS.find(v => v.name === name)
    assert.ok(verb, name)
    assert.equal(verb.arity, 0, name)
  }
  assert.equal(I.VERBS.find(v => v.name === "activate").arity, 1)
})

// ── activate past the apps there are ──────────────────────────────────────
function tile(kind, key) {
  return { kind, key, windows: [], label: key }
}

test("activate_past_the_last_app_does_nothing", () => {
  const items = [tile("launcher", "__launcher"), tile("app", "a"), tile("separator", "sep"), tile("app", "b")]
  assert.equal(S.nthApp(items, I.activateIndex("1")).key, "a")
  assert.equal(S.nthApp(items, I.activateIndex("2")).key, "b")
  assert.equal(S.nthApp(items, 5), null)
  assert.equal(S.nthApp(items, I.activateIndex("99")), null)
})
