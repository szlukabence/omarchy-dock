import QtQuick
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "engine/integration.js" as Integration
import "engine/hotkeys.js" as Hotkeys

// One of the two integration files (the Omarchy menu's, bindings.lua): what
// is in it, and the buttons that add, update or remove the dock's block. Used
// by the settings panel and the welcome card; writes only through
// dock.editIntegration, when a button is pressed.
Column {
  id: irow

  // The service (Service.qml): integration, integrationBusy, editIntegration.
  property var dock: null
  // What the entry does, under the title; none in the settings panel.
  property string description: ""
  // The chord dropdown; the welcome card adds the default chord.
  property bool showChord: true
  signal dropdownToggled(var dropdown)

  required property string title
  required property string kind

  readonly property bool keys: kind === "keys"
  readonly property var info: irow.dock && irow.dock.integration ? irow.dock.integration[kind] : null
  readonly property string blockState: info ? info.state : "unknown"
  readonly property string blockChord: keys && info && info.chord ? info.chord : ""
  readonly property string fileName: keys ? "bindings.lua" : "omarchy-menu.jsonc"
  readonly property bool busy: irow.dock ? irow.dock.integrationBusy : false
  // The chord picked in the dropdown; picking writes nothing.
  property string chosen: blockChord !== "" ? blockChord : Hotkeys.DEFAULT_MODS
  readonly property var chords: blockChord !== "" && Hotkeys.CHORDS.indexOf(blockChord) < 0
    ? Hotkeys.CHORDS.concat([blockChord]) : Hotkeys.CHORDS
  readonly property var rules: Integration.buttons(blockState, keys ? chosen : null, keys ? blockChord : null, busy)
  readonly property string statusText: {
    if (info && info.old) return "From the old dock \u2014 Update switches it over"
    switch (blockState) {
    case "absent": return "Not added"
    case "ours": return keys ? "Added \u2014 " + blockChord + " + 1\u20269" : "Added"
    case "other": return "Different version \u2014 Update replaces it"
    case "unreadable": return "Can't read " + fileName + " \u2014 left alone"
    case "unterminated": return "Start marker without an end \u2014 left alone"
    case "unavailable": return "No home folder to write to"
    default: return "Checking\u2026"
    }
  }
  readonly property bool showMessage: irow.dock !== null && irow.dock.integrationFailed
    && irow.dock.integrationKind === kind && irow.dock.integrationMessage !== ""

  width: parent ? parent.width : 0
  spacing: Style.spacing.rowGap

  Item {
    width: parent.width
    implicitHeight: Math.max(titleText.implicitHeight, buttonRow.implicitHeight)

    Text {
      id: titleText
      anchors.left: parent.left
      anchors.right: buttonRow.left
      anchors.rightMargin: Style.spacing.controlGap
      anchors.verticalCenter: parent.verticalCenter
      textFormat: Text.PlainText
      text: irow.title
      elide: Text.ElideRight
      color: Commons.Color.popups.text
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }

    Row {
      id: buttonRow
      anchors.right: parent.right
      anchors.verticalCenter: parent.verticalCenter
      spacing: Style.spacing.controlGap

      Button {
        text: irow.rules.primary
        bordered: true
        enabled: irow.rules.primaryEnabled
        opacity: enabled ? 1 : 0.5
        foreground: Commons.Color.popups.text
        onClicked: irow.dock.editIntegration(irow.kind, "add", irow.keys ? irow.chosen : "")
      }
      Button {
        text: "Remove"
        bordered: true
        enabled: irow.rules.removeEnabled
        opacity: enabled ? 1 : 0.5
        foreground: Commons.Color.popups.text
        onClicked: irow.dock.editIntegration(irow.kind, "remove", "")
      }
    }
  }

  Text {
    visible: irow.description !== ""
    width: parent.width
    textFormat: Text.PlainText
    wrapMode: Text.WordWrap
    text: irow.description
    color: Commons.Color.popups.text
    font.family: Style.font.family
    font.pixelSize: Style.font.body
  }

  Text {
    width: parent.width
    textFormat: Text.PlainText
    wrapMode: Text.WordWrap
    text: irow.showMessage ? irow.dock.integrationMessage : irow.statusText
    color: Qt.darker(Commons.Color.popups.text, 1.4)
    font.family: Style.font.family
    font.pixelSize: Style.font.caption
  }

  Item {
    visible: irow.keys && irow.showChord
    width: parent.width
    implicitHeight: visible ? chordDropdown.implicitHeight : 0

    Text {
      anchors.left: parent.left
      anchors.verticalCenter: parent.verticalCenter
      textFormat: Text.PlainText
      text: "Chord"
      color: Commons.Color.popups.text
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }
    Dropdown {
      id: chordDropdown
      anchors.right: parent.right
      width: 220
      showLabel: false
      options: irow.chords
      value: irow.chosen
      enabled: !irow.busy
      onChanged: function(value) { irow.chosen = value }
      onPopupOpenChanged: irow.dropdownToggled(chordDropdown)
    }
  }
}
