import QtQuick
import Quickshell
import qs.Commons
import qs.Commons as Commons
import "engine/state.js" as State

// One item's icon, with its badge, placed and scaled by the surface. The
// running dot and the hover plate are the surface's: on macOS the dot stays
// put while the icon above it grows, and the plate is the seat the icon
// sits in, not part of it.
Item {
  id: slot

  property var item: null
  // The slot box: x, y, width (the slot's extent along the dock) and height.
  property real slotX: 0
  property real slotY: 0
  property real extent: 48
  property real icon: 48
  property bool horizontal: true
  // Scale origin within the box and the unit vector away from the screen
  // edge, from the geometry.
  property var anchor: [24, 48]
  property var liftDir: [0, -1]
  // Animation state, set every frame by the surface.
  property real zoom: 1
  property real lift: 0
  property real shift: 0
  property real scaleExtra: 1
  property var style: null

  readonly property bool isSeparator: !!item && item.kind === "separator"

  x: slotX + (horizontal ? shift : 0) + liftDir[0] * lift
  y: slotY + (horizontal ? 0 : shift) + liftDir[1] * lift
  width: horizontal ? extent : icon
  height: horizontal ? icon : extent

  transform: Scale {
    origin.x: slot.anchor[0]
    origin.y: slot.anchor[1]
    // Never quite zero: a new icon grows in from nothing.
    xScale: Math.max(slot.zoom * slot.scaleExtra, 0.01)
    yScale: Math.max(slot.zoom * slot.scaleExtra, 0.01)
  }

  // A divider: a short line in the foreground colour, centred in its slot.
  Rectangle {
    visible: slot.isSeparator
    anchors.centerIn: parent
    width: slot.horizontal ? 2 : Math.round(slot.icon * 0.58)
    height: slot.horizontal ? Math.round(slot.icon * 0.58) : 2
    radius: 1
    color: Qt.alpha(Commons.Color.popups.text, 0.34)
  }

  // The icon, as the dock resolved it once for this name.
  property var dock: null
  Image {
    id: image
    visible: !slot.isSeparator
    anchors.fill: parent
    source: slot.item && !slot.isSeparator && slot.dock ? slot.dock.iconFor(slot.item.icon) : ""
    sourceSize: Qt.size(Math.ceil(slot.icon * 2), Math.ceil(slot.icon * 2))
    fillMode: Image.PreserveAspectFit
    asynchronous: true
    smooth: true
    mipmap: true
  }

  // How many windows (more than one), at the icon's top-right corner.
  Rectangle {
    id: badge
    readonly property var count: slot.item && !slot.isSeparator ? State.badge(slot.item) : null
    visible: count !== null
    anchors.right: parent.right
    anchors.top: parent.top
    height: badgeText.implicitHeight
    width: Math.max(height, badgeText.implicitWidth + (slot.style ? slot.style.badge_pad : 3) * 2)
    radius: slot.style ? slot.style.badge_radius : 2
    // Solid, not translucent: it sits on a colourful icon.
    color: Qt.tint(Commons.Color.popups.background, Qt.alpha(Commons.Color.popups.text, 0.3))

    Text {
      id: badgeText
      anchors.centerIn: parent
      text: badge.count === null ? "" : String(badge.count)
      color: Commons.Color.popups.text
      font.pixelSize: slot.style ? slot.style.caption : 10
      font.bold: true
    }
  }
}
