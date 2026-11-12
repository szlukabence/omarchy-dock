const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const T = loadEngine("traymenu.js")

const e = (text, o) => Object.assign({ text, enabled: true, is_separator: false, button_type: "none",
  check_state: "unchecked", has_children: false }, o || {})
const sep = () => e("", { is_separator: true })

test("entries_become_rows_in_order", () => {
  const rows = T.trayRows([e("Open"), e("Quit")], 0)
  assert.deepEqual(rows, [
    { kind: "tray_entry", index: 0, text: "Open", enabled: true, button: "none", checked: false, submenu: false },
    { kind: "tray_entry", index: 1, text: "Quit", enabled: true, button: "none", checked: false, submenu: false },
  ])
})

test("a_submenu_starts_with_its_back_row", () => {
  assert.deepEqual(T.trayRows([], 1), [{ kind: "back" }])
  const rows = T.trayRows([e("One")], 2)
  assert.deepEqual(rows.map(r => r.kind), ["back", "tray_entry"])
})

test("separators_collapse", () => {
  const rows = T.trayRows([sep(), e("A"), sep(), sep(), e("B"), sep()], 0)
  assert.deepEqual(rows.map(r => r.kind), ["tray_entry", "separator", "tray_entry"])
  assert.deepEqual(rows.filter(r => r.kind === "tray_entry").map(r => r.index), [1, 4])
  // The back row counts as leading content, so a separator after it stays.
  assert.deepEqual(T.trayRows([sep(), e("A")], 1).map(r => r.kind), ["back", "separator", "tray_entry"])
})

test("a_menu_of_only_separators_is_empty", () => {
  assert.deepEqual(T.trayRows([sep(), sep()], 0), [])
  assert.deepEqual(T.trayRows([], 0), [])
})

test("disabled_entries_stay_but_are_marked", () => {
  const rows = T.trayRows([e("Gone", { enabled: false })], 0)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].enabled, false)
})

test("check_and_radio_states_carry_over", () => {
  const rows = T.trayRows([
    e("c", { button_type: "checkbox", check_state: "checked" }),
    e("r", { button_type: "radio", check_state: "unchecked" }),
    e("p", { button_type: "checkbox", check_state: "partial" }),
    e("sub", { has_children: true }),
  ], 0)
  assert.deepEqual(rows.map(r => [r.button, r.checked, r.submenu]),
    [["checkbox", true, false], ["radio", false, false], ["checkbox", false, false], ["none", false, true]])
})
