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

test("a_close_dispatch_names_the_window", () => {
  assert.equal(D.closeWindowExpr("A1"), "hl.dsp.window.close({ window = 'address:0xa1' })")
})

test("a_move_dispatch_carries_workspace_and_follow", () => {
  assert.equal(D.moveWindowExpr("a1", "3", true),
    "hl.dsp.window.move({ window = 'address:0xa1', workspace = '3', follow = true })")
  assert.equal(D.moveWindowExpr("0xa1", "special:scratchpad", false),
    "hl.dsp.window.move({ window = 'address:0xa1', workspace = 'special:scratchpad', follow = false })")
})

test("a_tag_dispatch_carries_the_signed_tag", () => {
  assert.equal(D.tagWindowExpr("a1", "+omarchy-dock-home:3"),
    "hl.dsp.window.tag({ window = 'address:0xa1', tag = '+omarchy-dock-home:3' })")
})

test("toggling_a_special_workspace_drops_the_prefix", () => {
  assert.equal(D.toggleSpecialExpr("special:minimized"), "hl.dsp.workspace.toggle_special('minimized')")
  assert.equal(D.toggleSpecialExpr("minimized"), "hl.dsp.workspace.toggle_special('minimized')")
})

test("a_workspace_focus_dispatch_escapes_its_name", () => {
  assert.equal(D.focusWorkspaceExpr("e+1"), "hl.dsp.focus({ workspace = 'e+1' })")
})

test("focusing_in_place_moves_the_cursor_back_in_one_chunk", () => {
  assert.equal(D.focusInPlaceChunk("a1", 100.5, 200),
    "hl.dispatch(hl.dsp.focus({ window = 'address:0xa1' })); hl.dispatch(hl.dsp.cursor.move({ x = 100.5, y = 200 }))")
})

test("an_eval_runs_through_hyprctl_eval", () => {
  assert.deepEqual(D.evalArgv("hl.dispatch(x)"), ["hyprctl", "eval", "hl.dispatch(x)"])
})

test("a_hostile_file_name_survives_both_quoting_layers", () => {
  const Desktop = loadEngine("desktop.js")
  const name = "/tmp/it's $(touch x)\n.txt"
  const [line] = Desktop.openCommand("viewer %f", [{ path: name, uri: "file://" + name }])
  // Shell layer: the name sits inside single quotes with ' as '\'' .
  assert.equal(line, "viewer '/tmp/it'\\''s $(touch x)\n.txt'")
  // Lua layer: read the literal back the way Lua does.
  const lua = D.execExpr(line)
  const m = /^hl\.dsp\.exec_cmd\('(.*)'\)$/s.exec(lua)
  assert.ok(m, lua)
  assert.ok(!m[1].includes("\n"), "the newline is escaped in the Lua source")
  const unescaped = m[1].replace(/\\(\d{3}|.)/gs, (_, e) => (/^\d{3}$/.test(e) ? String.fromCharCode(parseInt(e, 10)) : e))
  assert.equal(unescaped, line)
  // The hostile text appears in the shell line only inside single quotes.
  let inQuote = false
  let bare = ""
  for (let i = 0; i < line.length; i++) {
    if (!inQuote && line[i] === "\\") { i++; continue }   // a backslash-escaped character outside quotes
    if (line[i] === "'") { inQuote = !inQuote; continue }
    if (!inQuote) bare += line[i]
  }
  assert.ok(!bare.includes("$("), bare)
  assert.ok(!bare.includes("touch"), bare)
})
