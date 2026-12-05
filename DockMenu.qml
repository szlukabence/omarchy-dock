import QtQuick
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "engine/menu.js" as Menu
import "engine/media.js" as Media
import "engine/confirm.js" as Confirm

// The right-click window menu (src/ui/menu.rs), drawn inside the dock's own
// surface. The rows come from the engine, built once when the menu opens.
// Two panels: the menu, and beside it the "Move to workspace" panel of one
// window row. The surface places this item and puts both panels in its input
// mask.
Item {
  id: menu

  // The engine's rows (Menu.menuRows).
  property var rows: []
  // Theme.menuStyle: radius, pad, row_x, row_y, row_radius, menu_w, move_w, gap.
  property var style: null
  // The tallest the menu may be before it scrolls.
  property real maxHeight: 400
  // Where the menu sits in the surface, to keep the move panel on screen, and
  // which side of the menu it prefers ("right" or "left").
  property real surfaceW: 0
  property real surfaceH: 0
  property string moveSide: "right"
  property string position: "bottom"
  property real moveWidth: 190
  property real lineHeight: 16

  // A row picked: the commands to run; the surface runs them and closes.
  signal run(var commands)
  // A tray menu row picked (its index in the level), or "Back".
  signal trayEntry(int index)
  signal trayBack()

  // Whether any row of a tray menu has a check or radio, so the texts line up.
  readonly property bool trayButtons: rows.some(function(r) { return r.kind === "tray_entry" && r.button !== "none" })

  // ── two-click arming of "Remove Web App…" (confirm.js) ─────────────────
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

  readonly property alias panel: panel
  readonly property alias movePanel: movePanel
  readonly property real rowHeight: lineHeight + 2 * style.row_y

  // The window row whose move panel is open: {address, workspace, y}.
  property var moveFor: null
  onRowsChanged: { moveFor = null; tipText = ""; arming = Confirm.newArming(); armRev++; lapse.stop() }

  width: panel.width
  height: panel.height

  // The glyph font (Service.glyphFamily).
  property string glyphFamily: "monospace"

  // A tinted, clickable box: hover shows the shell's selected fill and, when
  // the theme has one, its hairline.
  component HoverBox: Rectangle {
    id: hb
    signal clicked()
    property var st: ({ row_radius: 0, row_x: 0, row_y: 0, pad: 0, gap: 0, move_w: 0,
      selected_fill: "transparent", selected_border_color: "transparent", selected_border_width: null })
    property real rowH: 0
    property alias hovered: mouse.containsMouse
    radius: st.row_radius
    color: hb.enabled && mouse.containsMouse ? st.selected_fill : "transparent"
    border.width: hb.enabled && mouse.containsMouse && st.selected_border_width ? st.selected_border_width : 0
    border.color: st.selected_border_color
    opacity: hb.enabled ? 1 : 0.35
    MouseArea {
      id: mouse
      anchors.fill: parent
      hoverEnabled: true
      enabled: hb.enabled
      onClicked: hb.clicked()
    }
  }

  component Label: Text {
    textFormat: Text.PlainText
    color: menu.style.surface_text
    font.pixelSize: Style.font.body
    elide: Text.ElideRight
    verticalAlignment: Text.AlignVCenter
  }

  component Rule: Item {
    property var st: ({ row_radius: 0, row_x: 0, row_y: 0, pad: 0, gap: 0, move_w: 0,
      selected_fill: "transparent", selected_border_color: "transparent", selected_border_width: null })
    height: 1 + 2 * st.gap
    Rectangle {
      x: st.pad
      y: st.gap
      width: parent.width - 2 * st.pad
      height: 1
      color: menu.style.surface_text
      opacity: 0.18
    }
  }

  component Heading: Item {
    property var st: ({ row_radius: 0, row_x: 0, row_y: 0, pad: 0, gap: 0, move_w: 0,
      selected_fill: "transparent", selected_border_color: "transparent", selected_border_width: null })
    property alias text: label.text
    // The most the text may take (0: all the room); it elides at its end.
    property real limit: 0
    height: label.implicitHeight + st.row_y + 2
    Label {
      id: label
      x: st.row_x
      y: st.row_y
      width: limit > 0 ? Math.min(limit, parent.width - 2 * st.row_x) : parent.width - 2 * st.row_x
      font.pixelSize: Style.font.caption
      opacity: 0.6
    }
  }

  component TextRow: HoverBox {
    property alias text: label.text
    height: rowH
    Label {
      id: label
      x: st.row_x
      width: parent.width - 2 * st.row_x
      height: parent.height
    }
  }

  component GlyphBox: HoverBox {
    property alias glyph: g.text
    property string family: "monospace"
    width: st.move_w
    height: rowH
    Text {
      textFormat: Text.PlainText
      id: g
      anchors.centerIn: parent
      color: menu.style.surface_text
      font.pixelSize: Style.font.body
      font.family: family
    }
  }

  // A button's tooltip, drawn above it (outside the scrolling list).
  property string tipText: ""
  property point tipAt: Qt.point(0, 0)
  function tipFor(box, on, text) {
    if (!on) { tipText = ""; return }
    var p = box.mapToItem(menu, box.width / 2, 0)
    tipAt = p
    tipText = text
  }
  Tooltip {
    visible: menu.tipText !== ""
    style: menu.style.tip
    z: 10
    text: menu.tipText
    x: Math.max(0, Math.min(menu.tipAt.x - width / 2, panel.width - width))
    y: menu.tipAt.y - height - 2
  }

  // ── the menu ───────────────────────────────────────────────────────────

  BorderSurface {
    id: panel
    width: menu.style.menu_w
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
              : modelData.kind === "now_playing" ? nowPlayingC
              : modelData.kind === "media_controls" ? controlsC
              : modelData.kind === "window" ? windowC
              : modelData.kind === "webapp" ? webappC
              : modelData.kind === "back" ? backC
              : modelData.kind === "tray_entry" ? trayEntryC
              : modelData.kind === "state" ? stateC
              : textC

            Component { id: headingC; Heading { st: menu.style; text: ld.modelData.text } }
            Component { id: ruleC; Rule { st: menu.style } }
            Component {
              id: nowPlayingC
              Heading {
                st: menu.style
                // About 34 characters wide; the label elides at its end.
                limit: 34 * nowFm.averageCharacterWidth
                text: ld.modelData.text
                FontMetrics { id: nowFm; font.pixelSize: Style.font.caption }
              }
            }
            Component {
              id: controlsC
              Item {
                height: menu.rowHeight
                Row {
                  anchors.horizontalCenter: parent.horizontalCenter
                  spacing: 2
                  GlyphBox {
                    id: prevBtn
                    st: menu.style
                    rowH: menu.rowHeight
                    family: menu.glyphFamily
                    glyph: Media.GLYPH_PREVIOUS
                    enabled: ld.modelData.can_previous
                    onHoveredChanged: menu.tipFor(prevBtn, prevBtn.hovered, "Previous")
                    onClicked: menu.run([{ kind: "media_previous", bus: ld.modelData.bus }])
                  }
                  GlyphBox {
                    id: toggleMedia
                    st: menu.style
                    rowH: menu.rowHeight
                    family: menu.glyphFamily
                    glyph: ld.modelData.playing ? Media.GLYPH_PAUSE : Media.GLYPH_PLAY
                    onHoveredChanged: menu.tipFor(toggleMedia, toggleMedia.hovered, ld.modelData.playing ? "Pause" : "Play")
                    onClicked: menu.run([{ kind: "media_toggle", bus: ld.modelData.bus }])
                  }
                  GlyphBox {
                    id: nextBtn
                    st: menu.style
                    rowH: menu.rowHeight
                    family: menu.glyphFamily
                    glyph: Media.GLYPH_NEXT
                    enabled: ld.modelData.can_next
                    onHoveredChanged: menu.tipFor(nextBtn, nextBtn.hovered, "Next")
                    onClicked: menu.run([{ kind: "media_next", bus: ld.modelData.bus }])
                  }
                }
              }
            }
            Component {
              id: textC
              TextRow {
                st: menu.style
                rowH: menu.rowHeight
                text: ld.modelData.label
                onClicked: menu.run(ld.modelData.kind === "quit" ? ld.modelData.commands : [ld.modelData.command])
              }
            }
            // A row with its state at the right edge ("On"/"Off"); a checked
            // one's state is bold and at full strength, an unchecked one dimmed.
            Component {
              id: stateC
              HoverBox {
                st: menu.style
                rowH: menu.rowHeight
                height: rowH
                onClicked: menu.run([ld.modelData.command])
                Label {
                  x: menu.style.row_x
                  width: parent.width - 2 * menu.style.row_x
                  height: parent.height
                  text: ld.modelData.label
                }
                Label {
                  x: menu.style.row_x
                  width: parent.width - 2 * menu.style.row_x
                  height: parent.height
                  horizontalAlignment: Text.AlignRight
                  text: ld.modelData.value
                  opacity: ld.modelData.checked ? 1 : 0.6
                  font.bold: ld.modelData.checked
                }
              }
            }
            Component {
              id: webappC
              HoverBox {
                readonly property bool armedNow: menu.isArmed("webapp")
                st: menu.style
                rowH: menu.rowHeight
                height: rowH
                onClicked: menu.pick("webapp", ld.modelData.commands)
                Label {
                  x: menu.style.row_x
                  width: parent.width - 2 * menu.style.row_x
                  height: parent.height
                  text: parent.armedNow ? ld.modelData.armed_label : ld.modelData.label
                  color: parent.armedNow ? Commons.Color.urgent : menu.style.surface_text
                }
              }
            }
            Component {
              id: backC
              HoverBox {
                st: menu.style
                rowH: menu.rowHeight
                height: rowH
                onClicked: menu.trayBack()
                Text {
                  textFormat: Text.PlainText
                  id: backGlyph
                  x: menu.style.row_x
                  height: parent.height
                  verticalAlignment: Text.AlignVCenter
                  text: "\uf060"
                  color: menu.style.surface_text
                  font.pixelSize: Style.font.body
                  font.family: menu.glyphFamily
                }
                Label {
                  x: backGlyph.x + backGlyph.width + 8
                  width: parent.width - x - menu.style.row_x
                  height: parent.height
                  text: "Back"
                }
              }
            }
            Component {
              id: trayEntryC
              HoverBox {
                id: entryBox
                st: menu.style
                rowH: menu.rowHeight
                height: rowH
                enabled: ld.modelData.enabled
                readonly property real glyphW: Math.ceil(Style.font.body * 1.2)
                readonly property real textX: menu.style.row_x + (menu.trayButtons ? glyphW + 6 : 0)
                onClicked: menu.trayEntry(ld.modelData.index)
                Text {
                  textFormat: Text.PlainText
                  visible: ld.modelData.button !== "none"
                  x: menu.style.row_x
                  height: parent.height
                  verticalAlignment: Text.AlignVCenter
                  text: ld.modelData.button === "radio" ? (ld.modelData.checked ? "\uf192" : "\uf10c")
                    : (ld.modelData.checked ? "\uf14a" : "\uf096")
                  color: menu.style.surface_text
                  font.pixelSize: Style.font.body
                  font.family: menu.glyphFamily
                }
                Label {
                  x: entryBox.textX
                  width: parent.width - x - menu.style.row_x - (ld.modelData.submenu ? entryBox.glyphW : 0)
                  height: parent.height
                  text: ld.modelData.text
                }
                Text {
                  textFormat: Text.PlainText
                  visible: ld.modelData.submenu
                  x: parent.width - menu.style.row_x - width
                  height: parent.height
                  verticalAlignment: Text.AlignVCenter
                  text: "\uf054"
                  color: menu.style.surface_text
                  font.pixelSize: Style.font.caption
                  font.family: menu.glyphFamily
                }
              }
            }
            Component {
              id: windowC
              Item {
                height: menu.rowHeight
                HoverBox {
                  id: focusRow
                  st: menu.style
                  rowH: menu.rowHeight
                  width: parent.width - (moveBtn.visible ? 2 : 1) * (menu.style.move_w + 2)
                  height: parent.height
                  onClicked: menu.run([ld.modelData.open])
                  Label {
                    x: menu.style.row_x
                    width: ws.x - x - 8
                    height: parent.height
                    text: ld.modelData.title
                  }
                  Label {
                    id: ws
                    x: parent.width - width - menu.style.row_x
                    width: Math.min(implicitWidth, parent.width / 3)
                    height: parent.height
                    text: ld.modelData.workspace
                    font.pixelSize: Style.font.caption
                    opacity: 0.55
                  }
                }
                GlyphBox {
                  id: toggleBtn
                  st: menu.style
                  rowH: menu.rowHeight
                  x: focusRow.width + 2
                  family: menu.glyphFamily
                  glyph: ld.modelData.toggle.glyph
                  onClicked: menu.run([ld.modelData.toggle.command])
                }
                GlyphBox {
                  id: moveBtn
                  st: menu.style
                  rowH: menu.rowHeight
                  visible: ld.modelData.can_move
                  x: toggleBtn.x + toggleBtn.width + 2
                  family: menu.glyphFamily
                  glyph: Menu.GLYPH_MOVE
                  onClicked: {
                    if (menu.moveFor && menu.moveFor.address === ld.modelData.address) { menu.moveFor = null; return }
                    menu.moveFor = {
                      address: ld.modelData.address,
                      workspace: ld.modelData.raw_workspace,
                      y: moveBtn.mapToItem(menu, 0, 0).y,
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // ── the move panel ─────────────────────────────────────────────────────

  BorderSurface {
    id: movePanel
    visible: menu.moveFor !== null
    readonly property var targets: menu.moveFor ? Menu.moveTargets({ workspace: menu.moveFor.workspace }) : null
    width: menu.moveWidth
    height: moveCol.implicitHeight + contentTopInset + contentBottomInset
    radius: menu.style.radius
    color: menu.style.surface_background
    borderSpec: menu.style.glass ? Border.flat(menu.style.surface_border_color, menu.style.surface_border_width)
      : Border.surfaceSpec("menu", "border", Commons.Color.menu.border, Style.normalBorderWidth)
    padding: menu.style.pad

    // Beside the menu, level with the row, never covering the dock.
    readonly property var spot: menu.moveFor ? Menu.movePanelSpot({
      position: menu.position, side: menu.moveSide, menuX: menu.x, menuY: menu.y,
      menuW: panel.width, menuH: panel.height, panelW: width, panelH: height,
      surfaceW: menu.surfaceW, surfaceH: menu.surfaceH, gap: menu.style.gap * 2,
      rowY: menu.moveFor.y - menu.style.pad }) : ({ x: 0, y: 0 })
    x: spot.x
    y: spot.y

    Column {
      id: moveCol
      x: movePanel.contentLeftInset
      y: movePanel.contentTopInset
      width: movePanel.width - movePanel.contentLeftInset - movePanel.contentRightInset

      Heading { st: menu.style; width: parent.width; text: "Move to workspace" }
      Row {
        x: menu.style.pad
        spacing: 2
        Repeater {
          model: movePanel.targets ? movePanel.targets.workspaces : []
          delegate: HoverBox {
            id: target
            st: menu.style
            rowH: menu.rowHeight
            required property var modelData
            enabled: !modelData.disabled
            width: menu.style.move_w
            height: menu.rowHeight
            onClicked: menu.run([Menu.sendToWorkspaceCommand(menu.moveFor.address, target.modelData.name)])
            Label {
              anchors.fill: parent
              horizontalAlignment: Text.AlignHCenter
              text: target.modelData.name
            }
          }
        }
      }
      Rule { st: menu.style; width: parent.width }
      TextRow {
        st: menu.style
        rowH: menu.rowHeight
        width: parent.width
        enabled: movePanel.targets ? !movePanel.targets.scratchpad.disabled : false
        text: "Send to scratchpad"
        onClicked: menu.run([Menu.sendToWorkspaceCommand(menu.moveFor.address, Menu.SCRATCHPAD)])
      }
    }
  }
}
