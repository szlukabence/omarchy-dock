const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const D = loadEngine("dispatch.js")

test("a_lua_literal_cannot_be_broken_out_of", () => {
  assert.equal(D.luaStr("it's"), "'it\\'s'")
  assert.equal(D.luaStr("a\\'b"), "'a\\\\\\'b'")
  assert.equal(D.luaStr("line\nbreak\ttab"), "'line\\010break\\009tab'")
  assert.equal(D.luaStr("héllo ✓"), "'héllo ✓'")
})

test("normalises_addresses_across_both_sources", () => {
  // The event stream omits 0x; the JSON includes it. Both must agree.
  assert.equal(D.normalizeAddress("5654d12de5b0"), "0x5654d12de5b0")
  assert.equal(D.normalizeAddress("0x5654D12DE5B0"), "0x5654d12de5b0")
})

test("a_focus_dispatch_targets_the_normalised_address", () => {
  assert.equal(D.focusWindowExpr("5654D12DE5B0"), "hl.dsp.focus({ window = 'address:0x5654d12de5b0' })")
})

test("an_exec_dispatch_escapes_its_command", () => {
  assert.equal(D.execExpr("omarchy launch or focus webapp 'x' 'y'"),
    "hl.dsp.exec_cmd('omarchy launch or focus webapp \\'x\\' \\'y\\'')")
  assert.deepEqual(D.dispatchArgv("hl.dsp.focus({})"), ["hyprctl", "dispatch", "hl.dsp.focus({})"])
})
