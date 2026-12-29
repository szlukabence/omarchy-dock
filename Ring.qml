import QtQuick
import "engine/rings.js" as Rings

// A disc, a faint track and an arc, in a small box at the icon's
// bottom-right: the media progress on an app, the spinner on a Downloads
// folder.
Canvas {
  id: ring

  property real arcStart: -Math.PI / 2
  property real arcSweep: 0
  property real alpha: 1
  property color tone: "white"
  // The icon size, set by the slot.
  property real icon: 48
  readonly property int box: Rings.ringBox(icon)

  width: box
  height: box
  enabled: false
  onArcStartChanged: requestPaint()
  onArcSweepChanged: requestPaint()
  onAlphaChanged: requestPaint()
  onToneChanged: requestPaint()
  onBoxChanged: requestPaint()
  onVisibleChanged: if (visible) requestPaint()
  onPaint: {
    var ctx = getContext("2d")
    ctx.reset()
    var g = Rings.ringGeometry(box, box)
    var cx = box / 2, cy = box / 2
    ctx.beginPath()
    ctx.arc(cx, cy, g.r + g.line / 2, 0, 2 * Math.PI)
    ctx.fillStyle = "rgba(0,0,0,0.55)"
    ctx.fill()
    ctx.lineWidth = g.line
    ctx.lineCap = "butt"
    ctx.beginPath()
    ctx.arc(cx, cy, g.r, 0, 2 * Math.PI)
    ctx.strokeStyle = Qt.alpha(tone, 0.25 * alpha)
    ctx.stroke()
    if (arcSweep > 0) {
      ctx.beginPath()
      ctx.arc(cx, cy, g.r, arcStart, arcStart + arcSweep)
      ctx.strokeStyle = Qt.alpha(tone, alpha)
      ctx.stroke()
    }
  }
}
