const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { loadEngine } = require("./harness")
const { skip, scratch, runQml } = require("./qml")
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

// Painting the ring anew on every frame kept the shell busy for as long as a
// download took, a hidden dock included.
test("the_spinner_turns_a_ring_drawn_once_and_only_on_screen", { skip }, async t => {
  assert.equal(R.SPIN_PERIOD_S, 1.2)
  assert.equal(R.SPIN_SWEEP, 0.3)
  const got = await runQml(scratch(t), `
  FloatingWindow {
    id: win
    property int frames: 0
    implicitWidth: 80; implicitHeight: 80
    Spinner { id: still; icon: 48; turning: false }
    Spinner { id: spinner; icon: 48; turning: step.n < 3; property int paints: 0; onPainted: paints++ }
  }
  Connections { target: spinner.Window.window; function onFrameSwapped() { win.frames++ } }
  property var log: []
  // The turn is on the render thread: the item shows it once it has stopped.
  Timer { id: step; property int n: 0; interval: 300; repeat: true; running: true; onTriggered: {
    test.log = test.log.concat([[spinner.rotation, win.frames]])
    if (++n === 7) test.report({ log: test.log, paints: spinner.paints, still: still.rotation,
      centre: spinner.transformOrigin === Item.Center, box: spinner.width })
  } }
`)
  const at = got.log.map(l => l[0]), frames = got.log.map(l => l[1])
  assert.ok(at[4] > 90 && at[4] < 360, "it turned: " + at)
  assert.equal(at[6], at[4], "and stands still")
  assert.ok(frames[2] - frames[0] > 5, "frames while it turns: " + frames)
  assert.ok(frames[6] - frames[4] <= 1, "none after: " + frames)
  assert.equal(got.paints, 1)
  assert.equal(got.still, 0)
  assert.equal(got.centre, true)
  assert.equal(got.box, R.ringBox(48))
})

test("the_slot_turns_it_while_the_dock_is_on_screen", () => {
  const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8")
  assert.match(read("DockSlot.qml"), /\bSpinner \{[^}]*turning: visible && slot\.onScreen\n/)
  assert.match(read("DockSurface.qml"), /onScreen: !surface\.parked/)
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
  // It never ran, or was stopped: that says nothing about the recording.
  assert.equal(Rec.recordingFromStatus(-1), null)
  assert.equal(Rec.recordingFromStatus(15), null)
  assert.equal(Rec.STOP_COMMAND, "omarchy-capture-screenrecording --stop-recording")
  assert.equal(Rec.RECORDING_GLYPH, String.fromCodePoint(0xf0ec2))
})
