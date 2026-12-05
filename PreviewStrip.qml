import QtQuick
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "engine/preview.js" as Preview
import "engine/slots.js" as Slots

// The window preview strip (src/ui/preview.rs): one tile per window of the
// hovered app, each a snapshot of the window with its title and workspace
// underneath. Drawn inside the dock's own surface; the surface places it and
// puts it in its input mask. Windows on other workspaces and minimized ones
// capture the same as visible ones.
BorderSurface {
  id: strip

  // Theme.previewStyle, the dock (iconFor, toplevelFor), the thumbnail width.
  property var style: null
  property var dock: null
  property real tileWidth: 220
  property bool vertical: false

  // The engine's tiles (Preview.tilesFor).
  property var tiles: []
  property bool open: false

  // A tile picked: the command that opens its window.
  signal opened(var command)
  signal pointerEntered()
  signal pointerLeft()

  readonly property real thumbHeight: Preview.thumbHeight(tileWidth)
  readonly property var size: Preview.stripSize(model.count, tileWidth, vertical)
  readonly property real tileW: tileWidth + 16
  readonly property real tileH: thumbHeight + 44

  width: size.w
  height: size.h
  radius: style ? style.radius : 6
  color: style ? style.surface_background : Commons.Color.popups.background
  borderSpec: style && style.glass ? Border.flat(style.surface_border_color, style.surface_border_width)
    : Border.surfaceSpec("popups", "border", Commons.Color.popups.border, Style.normalBorderWidth)

  // The delegates are kept by window, so a refresh does not recreate them
  // (and capture them again): a fresh array as the model would.
  ListModel { id: model }

  function tileFor(address) {
    for (var i = 0; i < tiles.length; i++) if (tiles[i].address === address) return tiles[i]
    return null
  }

  onTilesChanged: {
    var current = []
    for (var i = 0; i < model.count; i++) current.push(model.get(i).address)
    var wanted = tiles.map(function(t) { return t.address })
    var ops = Slots.syncOps(current, wanted)
    for (var k = 0; k < ops.length; k++) {
      var op = ops[k]
      if (op.op === "move") model.move(op.from, op.to, 1)
      else if (op.op === "insert") model.insert(op.at, entry(tileFor(op.key)))
      else model.remove(op.at, op.count)
    }
    for (var j = 0; j < tiles.length; j++) {
      var t = tiles[j]
      model.setProperty(j, "title", t.title)
      model.setProperty(j, "workspace", t.workspace)
      model.setProperty(j, "minimized", t.minimized)
    }
  }

  function entry(t) {
    return { address: t.address, title: t.title, workspace: t.workspace, icon: t.icon, minimized: t.minimized }
  }

  // The strip is shown again: refresh the snapshots that already exist.
  // (A frame can be asked for only once the first has arrived.)
  function recapture() {
    for (var i = 0; i < tileRepeater.count; i++) {
      var it = tileRepeater.itemAt(i)
      if (it) it.recapture()
    }
  }

  HoverHandler {
    onHoveredChanged: if (hovered) strip.pointerEntered(); else strip.pointerLeft()
  }

  Item {
    x: 8
    y: 8
    width: strip.width - 16
    height: strip.height - 16

    Repeater {
      id: tileRepeater
      model: model
      delegate: Rectangle {
        id: tile
        required property int index
        required property string address
        required property string title
        required property string workspace
        required property string icon
        required property bool minimized

        readonly property var toplevel: strip.dock ? strip.dock.toplevelFor(address) : null

        x: strip.vertical ? 0 : index * (strip.tileW + 6)
        y: strip.vertical ? index * (strip.tileH + 6) : 0
        width: strip.tileW
        height: strip.tileH
        radius: strip.style ? strip.style.row_radius : 3
        color: hover.hovered && strip.style ? strip.style.selected_fill : "transparent"
        border.width: hover.hovered && strip.style && strip.style.selected_border_width ? strip.style.selected_border_width : 0
        border.color: strip.style ? strip.style.selected_border_color : "transparent"

        function recapture() { if (view.hasContent) view.captureFrame() }

        HoverHandler { id: hover }
        TapHandler {
          onTapped: {
            var t = strip.tileFor(tile.address)
            if (t) strip.opened(t.open)
          }
        }

        Column {
          x: 8
          y: 8
          spacing: 4

          Item {
            width: strip.tileWidth
            height: strip.thumbHeight

            Image {
              anchors.centerIn: parent
              width: strip.thumbHeight / 2
              height: width
              visible: !view.hasContent
              source: strip.dock ? strip.dock.iconFor(tile.icon) : ""
              sourceSize: Qt.size(width * 2, height * 2)
              fillMode: Image.PreserveAspectFit
              asynchronous: true
            }

            ScreencopyView {
              id: view
              anchors.fill: parent
              captureSource: tile.toplevel ? tile.toplevel.wayland : null
              live: false
              opacity: tile.minimized ? 0.45 : 1
            }
          }

          Row {
            width: strip.tileWidth
            spacing: 6
            Text {
              textFormat: Text.PlainText
              width: parent.width - (wsLabel.visible ? wsLabel.width + parent.spacing : 0)
              text: tile.title
              elide: Text.ElideRight
              color: (strip.style && strip.style.glass ? strip.style.surface_text : Commons.Color.menu.text)
              font.pixelSize: Style.font.caption
            }
            Text {
              textFormat: Text.PlainText
              id: wsLabel
              visible: tile.workspace !== ""
              text: tile.workspace
              color: (strip.style && strip.style.glass ? strip.style.surface_text : Commons.Color.menu.text)
              opacity: 0.55
              font.pixelSize: Style.font.caption
            }
          }
        }
      }
    }
  }
}
