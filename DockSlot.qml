import QtQuick
import QtQuick.Effects
import Quickshell
import qs.Commons
import qs.Commons as Commons
import "engine/state.js" as State
import "engine/theme.js" as Theme
import "engine/rings.js" as Rings
import "engine/media.js" as Media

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
  // False while the dock is hidden: nothing on it needs to move then.
  property bool onScreen: true
  property var style: null
  readonly property color panelText: style ? style.panel_text : Commons.Color.popups.text
  readonly property color panelBg: style ? style.panel_background : Commons.Color.popups.background

  // Text on the urgent badge: black on a light fill, white on a dark one.
  readonly property string urgentText: {
    var c = Commons.Color.urgent
    function hex(v) { return ("0" + Math.round(v * 255).toString(16)).slice(-2) }
    return Rings.badgeForeground(Rings.luminance("#" + hex(c.r) + hex(c.g) + hex(c.b)))
  }

  // Text on the number tag, the same way, on the accent fill.
  readonly property string accentText: {
    var c = Commons.Color.accent
    function hex(v) { return ("0" + Math.round(v * 255).toString(16)).slice(-2) }
    return Rings.badgeForeground(Rings.luminance("#" + hex(c.r) + hex(c.g) + hex(c.b)))
  }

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
    color: Qt.alpha(slot.panelText, 0.34)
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
  // Not image.status itself: reading it while a reused slot turns into a
  // tray item ran the Image's stale source binding, whose status change
  // re-entered this one (a binding loop when the tray is switched on).
  property bool iconFailed: false
  readonly property bool glyphShown: !!item && !isSeparator && !isWorkspace
    && (isTray ? (item.icon === "" || iconFailed || (!!dock && dock.trayIconMissing(item.icon)))
               : State.showsGlyph(item, dock ? dock.cfg.items.glyph_ui : true))
  readonly property string glyphText: !item ? "" : (item.glyph !== null && item.glyph !== undefined ? item.glyph : State.GLYPH_TRAY)
  readonly property var tileStyle: Theme.workspaceStyle(style ? style : { radius: 6 })
  // A pin with no launcher (uninstalled, say): drawn faded under its "?" badge.
  readonly property real missingFade: !!item && !!item.missing ? 0.45 : 1

  // The icon, as the dock resolved it once for this name.
  Image {
    id: image
    visible: !slot.isSeparator && !slot.isWorkspace && !slot.glyphShown && !slot.symbolic
    anchors.fill: parent
    source: !slot.item || slot.isSeparator || slot.isWorkspace ? ""
      : slot.isTray ? (slot.dock ? slot.dock.trayIconFor(slot.item.icon) : "")
      : slot.glyphShown || !slot.dock ? "" : slot.dock.iconFor(slot.item.icon)
    sourceSize: Qt.size(Math.ceil(slot.icon * 2), Math.ceil(slot.icon * 2))
    fillMode: Image.PreserveAspectFit
    asynchronous: true
    smooth: true
    mipmap: true
    layer.enabled: slot.symbolic
    opacity: slot.missingFade
    onStatusChanged: slot.iconFailed = status === Image.Error
  }

  Rectangle {
    anchors.fill: image
    visible: slot.symbolic
    opacity: slot.missingFade
    color: slot.panelText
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
    textFormat: Text.PlainText
    id: glyph
    visible: slot.glyphShown
    opacity: slot.missingFade
    text: slot.glyphText
    // The stop-recording button is the one red glyph.
    color: slot.kind === "recording" ? Commons.Color.urgent : slot.panelText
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
      textFormat: Text.PlainText
      anchors.centerIn: parent
      text: slot.item ? slot.item.label : ""
      color: slot.panelText
      font.family: "JetBrainsMono Nerd Font"
      font.pixelSize: Theme.glyphPx(slot.icon)
    }
  }

  // ── rings ──────────────────────────────────────────────────────────────
  // A disc, a faint track and an arc, in a small box at the icon's
  // bottom-right: the media progress on an app, the spinner on a Downloads
  // folder. They sit inside the slot, so they follow its zoom and lift.
  component Ring: Canvas {
    id: ring
    property real arcStart: -Math.PI / 2
    property real arcSweep: 0
    property real alpha: 1
    property color tone: Commons.Color.accent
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

  // The icon's own square, within a slot that may be wider.
  Item {
    id: iconBox
    width: slot.icon
    height: slot.icon
    anchors.centerIn: parent

    Ring {
      id: mediaRing
      icon: slot.icon
      readonly property var info: slot.item && slot.item.media ? Media.ringState(slot.item.media) : null
      visible: slot.kind === "app" && info !== null
      anchors.right: parent.right
      anchors.bottom: parent.bottom
      arcSweep: info ? info.progress * 2 * Math.PI : 0
      alpha: info ? info.alpha : 1
    }

    Ring {
      id: spinner
      icon: slot.icon
      visible: slot.kind === "folder" && !!slot.item && slot.item.downloading > 0
      anchors.right: parent.right
      anchors.bottom: parent.bottom
      arcSweep: Rings.SPIN_SWEEP * 2 * Math.PI
      alpha: 1
      // The ring is painted once and turned as a whole. Any motion redraws the
      // dock on every frame, so a hidden dock's stands still.
      RotationAnimator on rotation {
        running: spinner.visible && slot.onScreen
        from: 0
        to: 360
        duration: Rings.SPIN_PERIOD_S * 1000
        loops: Animation.Infinite
      }
    }
  }

  // The dock-app key's number, at the icon's top-left corner, while the
  // chord is held.
  property int hotkeyNumber: 0
  Rectangle {
    id: numberTag
    visible: slot.hotkeyNumber > 0
    anchors.left: parent.left
    anchors.top: parent.top
    height: numberText.implicitHeight + 2
    width: Math.max(height, numberText.implicitWidth + (slot.style ? slot.style.badge_pad : 3) * 2)
    radius: slot.style ? slot.style.badge_radius : 2
    color: Commons.Color.accent
    z: 2

    Text {
      textFormat: Text.PlainText
      id: numberText
      anchors.centerIn: parent
      text: String(slot.hotkeyNumber)
      color: slot.accentText
      font.pixelSize: slot.style ? slot.style.caption + 2 : 12
      font.bold: true
    }
  }

  // How many windows (more than one), at the icon's top-right corner; "?" on
  // a pin with no launcher.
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
    readonly property bool unread: !!slot.item && slot.item.unread > 0
    color: unread ? Commons.Color.urgent : Qt.tint(slot.panelBg, Qt.alpha(slot.panelText, 0.3))

    Text {
      textFormat: Text.PlainText
      id: badgeText
      anchors.centerIn: parent
      text: badge.count === null ? "" : String(badge.count)
      color: badge.unread ? slot.urgentText : slot.panelText
      font.pixelSize: slot.style ? slot.style.caption : 10
      font.bold: true
    }
  }
}
