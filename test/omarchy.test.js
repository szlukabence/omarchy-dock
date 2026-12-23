const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const O = loadEngine("omarchy.js")

test("every_surface_has_a_label_and_is_offered", () => {
  assert.equal(O.SURFACES.length, 5)
  for (const s of O.SURFACES) {
    assert.ok(s.label.length > 0)
    assert.ok(s.argv.length > 0)
    assert.ok(s.argv.every(a => typeof a === "string"))
  }
  assert.deepEqual(O.SURFACES.map(s => s.label),
    ["Omarchy menu", "Themes…", "Backgrounds…", "Clipboard…", "Emojis…"])
  assert.deepEqual(O.SURFACES[0].argv,
    ["omarchy-shell", "-q", "shell", "summon", "omarchy.menu", "{\"menu\":\"root\"}"])
  // Omarchy 4.5 renamed the Style menu to Appearance; the old routes open
  // the root menu (seen live on Themes…).
  assert.equal(JSON.parse(O.SURFACES[1].argv[5]).menu, "appearance.theme")
  assert.equal(JSON.parse(O.SURFACES[2].argv[5]).menu, "appearance.background")
  assert.deepEqual(O.SURFACES[3].argv, ["omarchy-shell", "-q", "shell", "toggle", "omarchy.clipboard"])
  assert.deepEqual(O.SURFACES[4].argv, ["omarchy-shell", "-q", "shell", "toggle", "omarchy.emojis"])
})

test("dnd_answers_are_read_and_anything_else_is_no_row", () => {
  assert.equal(O.parseDnd("on\n"), true)
  assert.equal(O.parseDnd("true"), true)
  assert.equal(O.parseDnd(" off "), false)
  assert.equal(O.parseDnd("false\n"), false)
  for (const bad of ["", "maybe", "Target not found", null, undefined, "on off"])
    assert.equal(O.parseDnd(bad), null, String(bad))
  assert.deepEqual(O.DND_QUERY, ["omarchy-shell", "notifications", "isDnd"])
  assert.deepEqual(O.DND_TOGGLE, ["omarchy-shell", "-q", "notifications", "toggleDnd"])
})

test("the_menu_is_hidden_by_its_id", () => {
  assert.deepEqual(O.HIDE_MENU, ["omarchy-shell", "-q", "shell", "hide", "omarchy.menu"])
})
