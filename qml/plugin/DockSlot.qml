import QtQuick
import QtQuick.Effects
import Quickshell
import qs.Commons
import qs.Commons as Commons
import "engine/state.js" as State
import "engine/theme.js" as Theme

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

  property var dock: null

  readonly property string kind: item ? item.kind : ""
  readonly property bool isWorkspace: kind === "workspace"
  readonly property bool isTray: kind === "tray"
  // A symbolic tray icon ships a fixed fill: it is painted in the foreground
  // colour through its own alpha (as the bar's tray does).
  readonly property bool symbolic: isTray && String(item.icon).split("?")[0].slice(-9) === "-symbolic"
  // Drawn as a glyph instead of an icon. A tray item draws its icon, and
  // falls back to the gear when it has none or it fails to load.
  readonly property bool glyphShown: !!item && !isSeparator && !isWorkspace
    && (isTray ? (item.icon === "" || image.status === Image.Error)
               : State.showsGlyph(item, dock ? dock.cfg.items.glyph_ui : true))
  readonly property string glyphText: !item ? "" : (item.glyph !== null && item.glyph !== undefined ? item.glyph : State.GLYPH_TRAY)
  readonly property var tileStyle: Theme.workspaceStyle(style ? style : { radius: 6 })

  // The icon, as the dock resolved it once for this name.
  Image {
    id: image
    visible: !slot.isSeparator && !slot.isWorkspace && !slot.glyphShown && !slot.symbolic
    anchors.fill: parent
    source: !slot.item || slot.isSeparator || slot.isWorkspace ? ""
      : slot.isTray ? slot.item.icon
      : slot.glyphShown || !slot.dock ? "" : slot.dock.iconFor(slot.item.icon)
    sourceSize: Qt.size(Math.ceil(slot.icon * 2), Math.ceil(slot.icon * 2))
    fillMode: Image.PreserveAspectFit
    asynchronous: true
    smooth: true
    mipmap: true
    layer.enabled: slot.symbolic
  }

  Rectangle {
    anchors.fill: image
    visible: slot.symbolic
    color: Commons.Color.popups.text
    layer.enabled: slot.symbolic
    layer.effect: MultiEffect {
      maskEnabled: true
      maskSource: image
      maskThresholdMin: 0.5
      maskSpreadAtMin: 1.0
    }
  }

  // A glyph, centred on its ink rather than its advance box: Nerd Font
  // glyphs have lopsided side bearings.
  Text {
    id: glyph
    visible: slot.glyphShown
    text: slot.glyphText
    color: Commons.Color.popups.text
    font.family: slot.dock ? slot.dock.glyphFamily : "monospace"
    font.pixelSize: Theme.glyphPx(slot.icon)
    readonly property rect ink: glyphMetrics.tightBoundingRect
    x: slot.width / 2 - (ink.x + ink.width / 2)
    y: slot.height / 2 - (baselineOffset + ink.y + ink.height / 2)
  }
  TextMetrics {
    id: glyphMetrics
    font: glyph.font
    text: glyph.text
  }

  // A workspace tile: its number on a plain fill, dim when empty, brighter
  // with windows, full when current.
  Rectangle {
    visible: slot.isWorkspace
    anchors.fill: parent
    radius: slot.tileStyle.radius
    color: slot.item && slot.item.active ? Style.selectedFill : Style.normalFill
    opacity: !slot.item ? 0 : slot.item.active ? slot.tileStyle.current_opacity
      : slot.item.windows.length > 0 ? slot.tileStyle.occupied_opacity : slot.tileStyle.idle_opacity
    Text {
      anchors.centerIn: parent
      text: slot.item ? slot.item.label : ""
      color: Commons.Color.popups.text
      font.family: "JetBrainsMono Nerd Font"
      font.pixelSize: Theme.glyphPx(slot.icon)
    }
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
