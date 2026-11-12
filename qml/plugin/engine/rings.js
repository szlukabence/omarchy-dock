.pragma library

// Ring geometry and badge colour (src/ui/dock.rs MediaRing and Spinner,
// src/theme/css.rs badge_fg).

// One turn of the Downloads spinner, and how much of the circle its arc covers.
var SPIN_PERIOD_S = 1.2
var SPIN_SWEEP = 0.3

// The square a ring is drawn in, at the icon's bottom-right.
function ringBox(icon) { return Math.round(icon * 0.36) }

// Line width and radius for a ring drawn in a w x h box.
function ringGeometry(w, h) {
  var line = Math.max(w * 0.16, 2)
  return { line: line, r: Math.min(w, h) / 2 - line / 2 }
}

// Where the spinner's arc starts, in radians [0, 2pi), t seconds in.
function spinStart(t) {
  var turns = t / SPIN_PERIOD_S
  return (turns - Math.floor(turns)) * 2 * Math.PI
}

// sRGB relative luminance (0..1) of "#rrggbb".
function luminance(hex) {
  var s = String(hex).replace("#", "")
  function channel(i) {
    var c = parseInt(s.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}

// Text colour on the urgent badge: black on a light fill, white on a dark one.
function badgeForeground(urgentLuminance) {
  return urgentLuminance > 0.45 ? "#000000" : "#ffffff"
}
