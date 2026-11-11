.pragma library

// Keeping a keyed ListModel in step with the dock's items, so a slot
// survives a window opening or closing instead of being rebuilt. The walk is
// the one Omarchy's own dock uses (syncItemModel): for each wanted position,
// keep the slot already there, move a later one up, or insert a new one,
// then drop what is left over.

// The ops that turn oldKeys into newKeys, in order:
//   {op: "move", from, to} | {op: "insert", at, key} | {op: "remove", at, count}
function syncOps(oldKeys, newKeys) {
  var cur = oldKeys.slice()
  var ops = []
  for (var i = 0; i < newKeys.length; i++) {
    if (i < cur.length && cur[i] === newKeys[i]) continue
    var found = -1
    for (var j = i + 1; j < cur.length; j++) {
      if (cur[j] === newKeys[i]) { found = j; break }
    }
    if (found >= 0) {
      ops.push({ op: "move", from: found, to: i })
      cur.splice(i, 0, cur.splice(found, 1)[0])
    } else {
      ops.push({ op: "insert", at: i, key: newKeys[i] })
      cur.splice(i, 0, newKeys[i])
    }
  }
  if (cur.length > newKeys.length) ops.push({ op: "remove", at: newKeys.length, count: cur.length - newKeys.length })
  return ops
}
