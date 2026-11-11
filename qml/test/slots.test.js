const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const L = loadEngine("slots.js")

function apply(oldKeys, ops) {
  const v = oldKeys.slice()
  for (const op of ops) {
    if (op.op === "move") v.splice(op.to, 0, v.splice(op.from, 1)[0])
    else if (op.op === "insert") v.splice(op.at, 0, op.key)
    else if (op.op === "remove") v.splice(op.at, op.count)
  }
  return v
}

test("sync_ops_turn_old_keys_into_new_keys", () => {
  const cases = [
    [["a", "b"], ["a", "x", "b"]],
    [["a", "x", "b"], ["a", "b"]],
    [["a", "b", "c"], ["c", "a", "b"]],
    [["a", "b", "c", "d"], ["d", "x", "b", "a"]],
    [[], ["a", "b"]],
    [["a", "b"], []],
  ]
  for (const [o, n] of cases) assert.deepEqual(apply(o, L.syncOps(o, n)), n, JSON.stringify([o, n]))
})

test("unchanged_keys_need_no_ops", () => {
  assert.deepEqual(L.syncOps(["a", "b"], ["a", "b"]), [])
})
