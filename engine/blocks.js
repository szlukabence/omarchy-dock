.pragma library

// A block between two marker lines inside a file the user owns (the Omarchy
// menu extension, bindings.lua). Port of `find_block` in src/integrate.rs.

// {kind: "found", head, tail}: head is everything before the start marker,
// tail everything after the end marker. {kind: "absent"}: no start marker.
// {kind: "unterminated"}: a start marker without its end marker after it;
// nothing after it can be told from the block, so callers leave the file alone.
function findBlock(text, begin, end) {
  var at = text.indexOf(begin)
  if (at < 0) return { kind: "absent" }
  var rest = text.slice(at + begin.length)
  var to = rest.indexOf(end)
  if (to < 0) return { kind: "unterminated" }
  return { kind: "found", head: text.slice(0, at), tail: rest.slice(to + end.length) }
}
