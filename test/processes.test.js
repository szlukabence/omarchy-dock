const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const text = fs.readFileSync(path.join(__dirname, "..", "Service.qml"), "utf8")

function block(start) {
  const at = text.indexOf(start)
  assert.ok(at >= 0, "Service.qml has " + start)
  const open = text.lastIndexOf("{", at)
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++
    else if (text[i] === "}" && --depth === 0) return text.slice(open, i + 1)
  }
  assert.fail("unbalanced block after " + start)
}

// Quickshell reports no exit for a process that could not start (no memory
// for the fork, say): `running` just turns false, without `started` before
// it. Whoever waits for the exit alone waits for ever.
test("a_process_that_could_not_start_is_not_waited_for", () => {
  for (const [id, then] of [["iconCheck", /root\.iconNotStarted\(\)/], ["noticeMonitor", /root\.noticeEnded\(0\)/], ["driveMonitor", /driveRestart\.start\(\)/]]) {
    const b = block("id: " + id + "\n")
    assert.match(b, /property bool began: false/, id)
    assert.match(b, /onStarted: \{?[^\n]*began = true/, id)
    const changed = b.slice(b.indexOf("onRunningChanged:"))
    assert.match(changed, /if \(running\) return\n\s*var ran = began\n\s*began = false\n/, id)
    assert.match(changed, then, id)
  }
})

test("an_icon_lookup_that_could_not_start_is_tried_again_and_then_passed_over", () => {
  const at = text.indexOf("function iconNotStarted()")
  assert.ok(at >= 0)
  const b = text.slice(at, text.indexOf("\n  }\n", at))
  assert.match(b, /\+\+iconMisses < iconTries/)
  assert.match(b, /iconRetry\.restart\(\)/)
  // Passed over: the queue moves on, so one lookup never blocks the rest.
  assert.match(b, /iconStepFailed\(\)/)
})
