const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const DD = loadEngine("dragdrop.js")

// Three pins in slots 1..=3, 40 wide from x = 50, a launcher in slot 0
// (src/ui/dock.rs tests).
const PINS = [
  { slot: 1, pin: 0, start: 50, extent: 40 },
  { slot: 2, pin: 1, start: 90, extent: 40 },
  { slot: 3, pin: 2, start: 130, extent: 40 },
]

test("a_pin_dropped_anywhere_goes_where_it_lands_or_last", () => {
  assert.deepEqual(DD.insertionPoint(PINS, 60, null), { slot: 1, pin: 0 })
  assert.deepEqual(DD.insertionPoint(PINS, 120, null), { slot: 3, pin: 2 })
  assert.deepEqual(DD.insertionPoint(PINS, 160, null), { slot: 4, pin: 3 })
  // Far past the pins: still last.
  assert.deepEqual(DD.insertionPoint(PINS, 400, null), { slot: 4, pin: 3 })
  assert.equal(DD.insertionPoint([], 60, null), null)
})

test("a_running_app_is_pinned_only_when_dropped_at_the_pins", () => {
  const near = 20
  assert.deepEqual(DD.insertionPoint(PINS, 120, near), { slot: 3, pin: 2 })
  // Just past either end still counts.
  assert.deepEqual(DD.insertionPoint(PINS, 185, near), { slot: 4, pin: 3 })
  assert.deepEqual(DD.insertionPoint(PINS, 35, near), { slot: 1, pin: 0 })
  // Released over its own spot among the running apps, or away from the pins: no pin.
  assert.equal(DD.insertionPoint(PINS, 200, near), null)
  assert.equal(DD.insertionPoint(PINS, 10, near), null)
})

test("pin_slots_take_only_items_with_a_place_in_the_pinned_list", () => {
  const items = [{ pin_index: null }, { pin_index: 0 }, { pin_index: null }, { pin_index: 1 }]
  assert.deepEqual(DD.pinSlots(items, [0, 50, 90, 130], [40, 40, 40, 40], 40), [
    { slot: 1, pin: 0, start: 50, extent: 40 },
    { slot: 3, pin: 1, start: 130, extent: 40 },
  ])
  // a missing extent falls back to the icon size
  assert.equal(DD.pinSlots([{ pin_index: 0 }], [5], [], 33)[0].extent, 33)
})

test("shift_targets_open_a_gap_at_the_insertion_point", () => {
  assert.deepEqual(DD.shiftTargets(4, 2, 10), [-5, -5, 5, 5])
  assert.deepEqual(DD.shiftTargets(4, 0, 10), [5, 5, 5, 5])
  assert.deepEqual(DD.shiftTargets(3, null, 10), [0, 0, 0])
})

test("the_gap_and_spring_constants_are_the_rust_ones", () => {
  assert.equal(DD.GAP_FACTOR, 0.45)
  assert.equal(DD.SHIFT_STIFFNESS, 900)
  assert.equal(DD.SHIFT_DAMPING, 60)
})

// A drop over the Trash is trashed by `gio trash`, which runs after the drop
// is answered and can fail. Answering "moved" would let the drag source
// delete its original, so every drop is answered as a copy: the source keeps
// the file, and only gio moves it.
test("no_drop_is_answered_as_a_move", () => {
  const fs = require("node:fs")
  const path = require("node:path")
  const src = fs.readFileSync(path.join(__dirname, "..", "DockSurface.qml"), "utf8")
  assert.doesNotMatch(src, /Qt\.MoveAction/)
  assert.match(src, /drop\.accept\(Qt\.CopyAction\)/)
  assert.match(src, /drag\.accept\(Qt\.CopyAction\)/)
})
