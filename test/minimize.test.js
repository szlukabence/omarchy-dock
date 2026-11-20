const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const M = loadEngine("minimize.js")
const S = loadEngine("state.js")

const tag = t => ({ kind: "tag", tag: t })
const move = (workspace, follow) => ({ kind: "move", workspace, follow })
const FOCUS = { kind: "focus" }

test("the_home_workspace_is_read_from_the_tag", () => {
  assert.equal(S.homeOf(["default-opacity*", "omarchy-dock-home:3"]), "3")
  assert.equal(S.homeOf(["omarchy-dock-home:special:scratchpad"]), "special:scratchpad")
  assert.equal(S.homeOf(["default-opacity*"]), null)
  assert.equal(S.homeOf(["omarchy-dock-home:"]), null)
  assert.equal(S.homeOf(["omarchy-dock-home:special:minimized"]), null)
})

test("a_restored_window_is_sent_home_by_a_name_hyprland_accepts", () => {
  assert.equal(M.restoreTarget("3", "1"), "3")
  assert.equal(M.restoreTarget("special:scratchpad", "1"), "special:scratchpad")
  assert.equal(M.restoreTarget("mail", "1"), "name:mail")
  assert.equal(M.restoreTarget(null, "2"), "2")
  assert.equal(M.restoreTarget(null, "web"), "name:web")
  assert.equal(M.restoreTarget("special:minimized", "4"), "4")
})

test("minimizing_tags_the_window_before_moving_it", () => {
  assert.deepEqual(M.minimizeSteps("3", null),
    [tag("+omarchy-dock-home:3"), move("special:minimized", false)])
  assert.deepEqual(M.minimizeSteps("3", "5"),
    [tag("-omarchy-dock-home:5"), tag("+omarchy-dock-home:3"), move("special:minimized", false)])
})

test("restoring_follows_the_window_home_then_untags_it", () => {
  assert.deepEqual(M.restoreSteps("3", "1"), [move("3", true), tag("-omarchy-dock-home:3"), FOCUS])
  assert.deepEqual(M.restoreSteps(null, "2"), [move("2", true), FOCUS])
})

test("a_minimized_window_dropped_on_a_workspace_goes_there_untagged", () => {
  assert.deepEqual(M.unparkSteps("3", "5"), [move("5", false), tag("-omarchy-dock-home:3")])
  assert.deepEqual(M.unparkSteps(null, "special:scratchpad"), [move("special:scratchpad", false)])
})

function window(a, workspace, history) {
  return { address: a, class: "c", title: "t", initial_class: "c", workspace: { id: 1, name: workspace },
    monitor: 0, pid: 1, floating: true, hidden: false, mapped: true, fullscreen: 0, at: [0, 0],
    size: [1, 1], focus_history_id: history, tags: [], grouped: [] }
}

test("focus_goes_to_the_window_used_last_on_the_same_workspace", () => {
  const parked = window("1", "special:minimized", 0)
  const clients = [parked, window("2", "3", 4), window("3", "3", 2), window("4", "5", 1)]
  assert.equal(M.refocusTarget(clients, "1", "3"), "3")
  assert.equal(M.refocusTarget(clients, "1", "7"), null)
})

test("focus_skips_tab_mates_hidden_windows_and_other_minimized_ones", () => {
  const parked = window("1", "special:minimized", 0)
  parked.grouped = ["0x1", "0x2"]
  const mate = window("2", "special:minimized", 1)
  mate.grouped = parked.grouped.slice()
  const hidden = window("3", "3", 2)
  hidden.hidden = true
  const otherParked = window("4", "special:minimized", 3)
  const shown = window("5", "3", 9)
  assert.equal(M.refocusTarget([parked, mate, hidden, otherParked, shown], "1", "3"), "5")
})
