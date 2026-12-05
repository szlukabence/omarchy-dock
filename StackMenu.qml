import QtQuick
import QtQuick.Effects
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "engine/confirm.js" as Confirm

// The popup of a folder stack or the Trash (src/ui/stack.rs), drawn inside
// the dock's own surface like the window menu. The rows come from
// stacks.js stackRows, built once when it opens; it does not live-update.
// The surface places this item, puts its panel in the input mask and closes
// it after a command.
Item {
  id: menu

  // The engine's rows (Stacks.stackRows).
  property var rows: []
  // Theme.menuStyle: radius, pad, row_x, row_y, row_radius, menu_w, move_w, gap.
  property var style: null
  // The tallest the popup may be before it scrolls.
  property real maxHeight: 420
  property real lineHeight: 16
  // The dock service, for icons.
  property var dock: null

  // A row picked: the commands to run; the surface runs them and closes.
  signal run(var commands)

  readonly property alias panel: panel
  readonly property real rowHeight: lineHeight + 2 * style.row_y
  readonly property real stackWidth: Math.max(Style.spacing.searchableDropdownWidth, 220)
  readonly property real actionOpacity: 0.65

  width: panel.width
  height: panel.height

  // ── two-click arming (confirm.js) ──────────────────────────────────────
  // One arming per open popup. armRev repaints everything that reads it.
  property var arming: Confirm.newArming()
  property int armRev: 0

  function isArmed(key) {
    armRev
    return Confirm.armed(arming, key, Date.now())
  }

  function pick(key, commands) {
    var r = Confirm.arm(arming, key, Date.now())
    arming = r.state
    armRev++
    if (r.fire) menu.run(commands)
    else lapse.restart()
  }

  // The arming lapses by itself; repaint when it does.
  Timer {
    id: lapse
    interval: Confirm.CONFIRM_MS + 20
    onTriggered: menu.armRev++
  }

  onRowsChanged: {
    arming = Confirm.newArming()
    armRev++
    lapse.stop()
    tipOwner = null
  }

  // ── tooltip ────────────────────────────────────────────────────────────
  property var tipOwner: null

  Tooltip {
    id: tip
    style: menu.style.tip
    z: 10
    visible: menu.tipOwner !== null && text !== ""
    text: menu.tipOwner ? menu.tipOwner.tipText : ""
    readonly property point at: menu.tipOwner ? menu.tipOwner.mapToItem(menu, 0, 0) : Qt.point(0, 0)
    x: Math.max(0, Math.min(menu.width - width, at.x + menu.rowHeight - width))
    y: Math.max(0, at.y - height - 2)
  }

  // ── pieces ─────────────────────────────────────────────────────────────

  component Label: Text {
    textFormat: Text.PlainText
    color: menu.style.surface_text
    font.pixelSize: Style.font.body
    elide: Text.ElideRight
    verticalAlignment: Text.AlignVCenter
  }

  component HoverBox: Rectangle {
    id: hb
    signal clicked()
    property alias hovered: area.containsMouse
    radius: menu.style.row_radius
    color: area.containsMouse ? menu.style.selected_fill : "transparent"
    border.width: area.containsMouse && menu.style.selected_border_width ? menu.style.selected_border_width : 0
    border.color: menu.style.selected_border_color
    MouseArea {
      id: area
      anchors.fill: parent
      hoverEnabled: true
      onClicked: hb.clicked()
    }
  }

  // A small icon. When `tinted` it is painted in `tint` through its own
  // alpha, as the tray's symbolic icons are: a symbolic icon ships a fixed
  // dark fill that the menu's colours must replace.
  component Glyph16: Item {
    id: g
    property string name: ""
    property color tint: menu.style.surface_text
    property bool tinted: false
    width: 16
    height: 16
    Image {
      id: img
      anchors.fill: parent
      visible: !g.tinted
      source: g.name !== "" && menu.dock ? menu.dock.iconFor(g.name) : ""
      sourceSize: Qt.size(32, 32)
      fillMode: Image.PreserveAspectFit
      asynchronous: true
      smooth: true
      layer.enabled: g.tinted
    }
    Rectangle {
      anchors.fill: img
      visible: g.tinted
      color: g.tint
      layer.enabled: g.tinted
      layer.effect: MultiEffect {
        maskEnabled: true
        maskSource: img
        maskThresholdMin: 0.5
        maskSpreadAtMin: 1.0
      }
    }
  }

  // The small square buttons at the end of a file row.
  component ActionButton: HoverBox {
    id: ab
    property string iconName: ""
    property string tipText: ""
    property bool urgent: false
    width: menu.rowHeight
    height: menu.rowHeight
    opacity: ab.hovered || ab.urgent ? 1 : menu.actionOpacity
    onHoveredChanged: {
      if (hovered) menu.tipOwner = ab
      else if (menu.tipOwner === ab) menu.tipOwner = null
    }
    Glyph16 {
      anchors.centerIn: parent
      name: ab.iconName
      tinted: true
      tint: ab.urgent ? Commons.Color.urgent : menu.style.surface_text
    }
  }

  // ── the popup ──────────────────────────────────────────────────────────

  BorderSurface {
    id: panel
    width: menu.stackWidth
    height: Math.min(menu.maxHeight, col.implicitHeight + contentTopInset + contentBottomInset)
    radius: menu.style.radius
    color: menu.style.surface_background
    borderSpec: menu.style.glass ? Border.flat(menu.style.surface_border_color, menu.style.surface_border_width)
      : Border.surfaceSpec("menu", "border", Commons.Color.menu.border, Style.normalBorderWidth)
    padding: menu.style.pad

    Flickable {
      x: panel.contentLeftInset
      y: panel.contentTopInset
      width: panel.width - panel.contentLeftInset - panel.contentRightInset
      height: panel.height - panel.contentTopInset - panel.contentBottomInset
      contentWidth: width
      contentHeight: col.implicitHeight
      clip: true
      interactive: contentHeight > height
      boundsBehavior: Flickable.StopAtBounds

      Column {
        id: col
        width: parent.width

        Repeater {
          model: menu.rows
          delegate: Loader {
            id: ld
            required property var modelData
            width: col.width
            sourceComponent: modelData.kind === "heading" ? headingC
              : modelData.kind === "separator" ? ruleC
              : modelData.kind === "file" ? fileC
              : modelData.kind === "empty_trash" ? emptyC
              : openC

            Component {
              id: headingC
              Item {
                height: headingText.implicitHeight + menu.style.row_y + 2
                Label {
                  id: headingText
                  x: menu.style.row_x
                  y: menu.style.row_y
                  width: parent.width - 2 * menu.style.row_x
                  text: ld.modelData.text
                  font.pixelSize: Style.font.caption
                  opacity: 0.6
                }
              }
            }

            Component {
              id: ruleC
              Item {
                height: 1 + 2 * menu.style.gap
                Rectangle {
                  x: menu.style.pad
                  y: menu.style.gap
                  width: parent.width - 2 * menu.style.pad
                  height: 1
                  color: menu.style.surface_text
                  opacity: 0.18
                }
              }
            }

            Component {
              id: fileC
              Item {
                id: fileRow
                height: menu.rowHeight
                readonly property bool delArmed: ld.modelData.trash && menu.isArmed("delete:" + ld.modelData.path)
                readonly property string parentDir: ld.modelData.path.slice(0, ld.modelData.path.lastIndexOf("/"))
                HoverBox {
                  id: openBox
                  width: parent.width - 2 * (menu.rowHeight + 2)
                  height: parent.height
                  onClicked: menu.run([{ kind: "open_path", path: ld.modelData.path }])
                  Glyph16 {
                    id: fileIcon
                    x: menu.style.row_x
                    anchors.verticalCenter: parent.verticalCenter
                    name: ld.modelData.is_dir ? "folder" : "text-x-generic"
                  }
                  Label {
                    x: fileIcon.x + fileIcon.width + 6
                    width: parent.width - x - menu.style.row_x
                    height: parent.height
                    text: ld.modelData.name
                    elide: Text.ElideMiddle
                  }
                }
                ActionButton {
                  id: reveal
                  x: openBox.width + 2
                  iconName: "folder-open-symbolic"
                  tipText: "Reveal"
                  onClicked: menu.run([{ kind: "open_path", path: fileRow.parentDir }])
                }
                ActionButton {
                  x: reveal.x + reveal.width + 2
                  urgent: fileRow.delArmed
                  iconName: ld.modelData.trash ? "edit-delete-symbolic" : "user-trash-symbolic"
                  tipText: !ld.modelData.trash ? "Move to Trash"
                    : fileRow.delArmed ? "Click again to delete permanently" : "Delete permanently"
                  onClicked: {
                    if (ld.modelData.trash)
                      menu.pick("delete:" + ld.modelData.path, [{ kind: "trash_delete", path: ld.modelData.path }])
                    else menu.run([{ kind: "trash_path", path: ld.modelData.path }])
                  }
                }
              }
            }

            Component {
              id: emptyC
              HoverBox {
                readonly property bool armedNow: menu.isArmed("empty")
                height: menu.rowHeight
                onClicked: menu.pick("empty", [{ kind: "trash_empty" }])
                Label {
                  x: menu.style.row_x
                  width: parent.width - 2 * menu.style.row_x
                  height: parent.height
                  text: parent.armedNow ? "Click again to empty the Trash" : "Empty Trash"
                  color: parent.armedNow ? Commons.Color.urgent : menu.style.surface_text
                }
              }
            }

            Component {
              id: openC
              HoverBox {
                height: menu.rowHeight
                onClicked: menu.run([{ kind: "open_path", path: ld.modelData.path }])
                Label {
                  x: menu.style.row_x
                  width: parent.width - 2 * menu.style.row_x
                  height: parent.height
                  text: ld.modelData.label
                }
              }
            }
          }
        }
      }
    }
  }
}
