import QtQuick
import "engine/rings.js" as Rings

// The ring of a download in progress. It is painted once and turned as a
// whole. Any motion redraws the dock on every frame, so it turns only when
// told to: a hidden dock's stands still.
Ring {
  id: spinner

  property bool turning: false

  arcSweep: Rings.SPIN_SWEEP * 2 * Math.PI

  RotationAnimator on rotation {
    running: spinner.turning
    from: 0
    to: 360
    duration: Rings.SPIN_PERIOD_S * 1000
    loops: Animation.Infinite
  }
}
