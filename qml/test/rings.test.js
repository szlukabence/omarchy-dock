const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const R = loadEngine("rings.js")
const Rec = loadEngine("recording.js")

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " vs " + b)

test("rings_scale_with_the_icon", () => {
  assert.equal(R.ringBox(48), 17)
  const g = R.ringGeometry(17, 17)
  near(g.line, 2.72)
  near(g.r, 7.14)
  // Tiny rings keep a visible line.
  near(R.ringGeometry(8, 8).line, 2)
  // A non-square box uses the shorter side.
  near(R.ringGeometry(20, 10).r, 5 - R.ringGeometry(20, 10).line / 2)
})

test("the_spinner_turns_once_per_period", () => {
  assert.equal(R.SPIN_PERIOD_S, 1.2)
  assert.equal(R.SPIN_SWEEP, 0.3)
  near(R.spinStart(0), 0)
  near(R.spinStart(0.6), Math.PI)
  near(R.spinStart(1.2), 0)
  assert.ok(R.spinStart(5.9) >= 0 && R.spinStart(5.9) < 2 * Math.PI)
})

test("badge_text_contrasts_with_the_urgent_colour", () => {
  assert.equal(R.badgeForeground(0.45), "#ffffff")
  assert.equal(R.badgeForeground(0.4501), "#000000")
  near(R.luminance("#ffffff"), 1)
  near(R.luminance("#000000"), 0)
  // A very light colour gets dark text, a dark one light text.
  assert.equal(R.badgeForeground(R.luminance("#ffe9a8")), "#000000")
  assert.equal(R.badgeForeground(R.luminance("#8b1a1a")), "#ffffff")
})

test("recording_follows_the_status_exit_code", () => {
  assert.equal(Rec.recordingFromStatus(0), true)
  assert.equal(Rec.recordingFromStatus(1), false)
  assert.equal(Rec.recordingFromStatus(-1), false)
  assert.equal(Rec.STOP_COMMAND, "omarchy-capture-screenrecording --stop-recording")
  assert.equal(Rec.RECORDING_GLYPH, String.fromCodePoint(0xf0ec2))
})
