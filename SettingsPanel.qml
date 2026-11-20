pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "engine/settings.js" as Settings
import "engine/integration.js" as Integration
import "engine/hotkeys.js" as Hotkeys

// The dock's settings (src/ui/settings.rs), as an Omarchy-style panel in the
// shell's own controls: an overlay that takes the keyboard while it is open
// and stays clear of the dock. Every control writes config.toml through the
// service's edit queue and nothing else; the file watcher applies the change,
// and a control shows the config's value whenever it is not being edited, so
// a write that did not happen is visibly not applied.
PanelWindow {
  id: panel

  // The service (Service.qml): cfg, editConfig, editPinned, runCommand.
  property var dock: null

  readonly property var cfg: dock ? dock.cfg : null
  readonly property string edge: cfg ? cfg.dock.position : "bottom"
  readonly property bool vertical: edge === "left" || edge === "right"
  // How far the dock on this screen reaches in from its edge (0 without one).
  readonly property int extent: dock ? dock.dockExtent(screen) : 0
  readonly property int gap: 24

  // Sent whenever the config changes (settled false) or an edit ends,
  // written or not (settled true), so a control that set its own value goes
  // back to the file's.
  signal synced(bool settled)
  Connections {
    target: panel.dock
    function onCfgChanged() { panel.synced(false) }
    function onConfigEditSettled() { panel.synced(true) }
  }

  // A Dropdown's list opens below its trigger and the panel window clips it, so
  // while one is open the scrolling column gets room for the whole list and
  // the panel scrolls until the trigger and the list are in view.
  property Item openDropdown: null
  readonly property real popupRoom: Style.spacing.popupRowHeight * 8 + Style.spacing.labelGap * 7 + Style.spacing.xl

  function popupToggled(dd) {
    if (dd.popupOpen) {
      openDropdown = dd
      Qt.callLater(revealPopup)
    } else if (openDropdown === dd) {
      openDropdown = null
    }
  }

  function revealPopup() {
    var dd = openDropdown
    if (!dd) return
    var bottom = dd.mapToItem(flick.contentItem, 0, dd.height).y
    var want = bottom + popupRoom - flick.height
    var most = Math.max(0, flick.contentHeight - flick.height)
    flick.contentY = Math.max(flick.contentY, Math.min(want, most))
  }

  // Colours for PanelSlider, which takes them from a bar.
  readonly property QtObject sliderColors: QtObject {
    readonly property color foreground: Commons.Color.popups.text
    readonly property color background: Commons.Color.popups.background
  }

  // One control change → one write of the ops the row makes of the value.
  function write(row, value) {
    dock.editConfig(function() { return Settings.opsFor(row, value) })
  }

  function writeFolder(index, on) {
    dock.editConfig(function() { return Settings.folderOps(index, on) })
  }

  // The rows of a section; Items splits at "System tray", where the folder
  // switches go, as in the Rust window.
  function rowsIn(section, part) {
    var rows = Settings.ROWS.filter(function(r) { return r.section === section })
    var tray = -1
    for (var i = 0; i < rows.length; i++) if (rows[i].key === "tray.enabled") tray = i
    if (tray < 0) return part === "head" ? rows : []
    return part === "head" ? rows.slice(0, tray + 1) : rows.slice(tray + 1)
  }

  // The folder labels, as a string: the folder switches are rebuilt only when
  // a folder comes, goes or is renamed, not on every config change.
  readonly property string folderLabels: JSON.stringify((cfg ? Settings.folderRows(cfg) : []).map(function(f) { return f.label }))
  readonly property var folders: JSON.parse(folderLabels)

  // Opening it again while it is open: take the keyboard back.
  function raise() { content.forceActiveFocus() }

  color: "transparent"
  WlrLayershell.namespace: "omarchy-dock-qml-settings"
  WlrLayershell.layer: WlrLayer.Overlay
  WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive
  exclusionMode: ExclusionMode.Ignore

  // A screen that went away leaves it without one until the service closes it.
  readonly property int screenW: screen ? screen.width : 0
  readonly property int screenH: screen ? screen.height : 0

  implicitWidth: 440
  implicitHeight: Math.max(160, Math.min(640, screenH - (vertical ? 0 : extent) - 2 * gap))

  // Centred on the screen across the dock's edge; along it, centred in the
  // room the dock leaves, anchored to the far edge.
  anchors {
    top: panel.edge === "bottom"
    bottom: panel.edge === "top"
    left: panel.edge === "right"
    right: panel.edge === "left"
  }
  margins.top: edge === "bottom" ? alongMargin : 0
  margins.bottom: edge === "top" ? alongMargin : 0
  margins.left: edge === "right" ? alongMargin : 0
  margins.right: edge === "left" ? alongMargin : 0
  readonly property int alongMargin: Math.max(gap, Math.round(
    ((vertical ? screenW : screenH) - extent - (vertical ? implicitWidth : implicitHeight)) / 2))

  BorderSurface {
    id: card
    anchors.fill: parent
    color: Commons.Color.popups.background
    borderSpec: Border.surfaceSpec("popups", "border", Commons.Color.popups.border, Style.normalBorderWidth)
    radius: Style.cornerRadius
    padding: Style.spacing.popupPadding

    FocusScope {
      id: content
      x: card.contentLeftInset
      y: card.contentTopInset
      width: card.width - card.contentLeftInset - card.contentRightInset
      height: card.height - card.contentTopInset - card.contentBottomInset
      focus: true

      Keys.onEscapePressed: function(event) {
        event.accepted = true
        panel.dock.closeSettings()
      }

      Item {
        id: titleRow
        width: parent.width
        height: Math.max(titleText.implicitHeight, closeButton.implicitHeight)

        Text {
          id: titleText
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          textFormat: Text.PlainText
          text: "Dock Settings"
          color: Commons.Color.popups.text
          font.family: Style.font.family
          font.pixelSize: Style.font.title
          font.bold: true
        }

        Button {
          id: closeButton
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter
          iconText: "×"
          foreground: Commons.Color.popups.text
          onClicked: panel.dock.closeSettings()
        }
      }

      Flickable {
        id: flick
        anchors.top: titleRow.bottom
        anchors.topMargin: Style.spacing.md
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        clip: true
        contentWidth: width
        contentHeight: column.implicitHeight
        boundsBehavior: Flickable.StopAtBounds
        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

        Column {
          id: column
          // Room for the scroll bar on the right.
          width: flick.width - Style.spacing.lg
          spacing: Style.spacing.rowGap

          Repeater {
            model: Settings.SECTIONS
            delegate: Column {
              id: section
              required property string modelData
              width: column.width
              spacing: Style.spacing.rowGap

              PanelSectionHeader {
                text: section.modelData
                foreground: Commons.Color.popups.text
              }

              Repeater {
                model: panel.rowsIn(section.modelData, "head")
                delegate: SettingRow {
                  required property var modelData
                  row: modelData
                  host: panel
                }
              }

              Repeater {
                model: section.modelData === "Items" ? panel.folders : []
                delegate: FolderRow {
                  required property var modelData
                  required property int index
                  label: modelData
                  folderIndex: index
                  host: panel
                }
              }

              Repeater {
                model: panel.rowsIn(section.modelData, "tail")
                delegate: SettingRow {
                  required property var modelData
                  row: modelData
                  host: panel
                }
              }

              ActionRow {
                visible: section.modelData === "Separators"
                text: "Add separator"
                onClicked: panel.dock.editPinned(Settings.addSeparator)
              }
              ActionRow {
                visible: section.modelData === "Separators"
                text: "Remove last separator"
                onClicked: panel.dock.editPinned(Settings.removeLastSeparator)
              }
              Text {
                visible: section.modelData === "Separators"
                width: parent.width
                textFormat: Text.PlainText
                wrapMode: Text.WordWrap
                text: Settings.SEPARATOR_NOTE
                color: Qt.darker(Commons.Color.popups.text, 1.4)
                font.family: Style.font.family
                font.pixelSize: Style.font.caption
              }
            }
          }

          // The shared menu entry and dock-app keys: buttons that write the
          // two files (and nothing else), only when pressed.
          Column {
            id: integrationSection
            width: column.width
            spacing: Style.spacing.rowGap
            Component.onCompleted: if (panel.dock) panel.dock.refreshIntegration()

            PanelSectionHeader {
              text: "Omarchy integration"
              foreground: Commons.Color.popups.text
            }
            IntegrationRow { title: "Dock in the Omarchy menu"; kind: "menu" }
            IntegrationRow { title: "Dock app keys"; kind: "keys" }
          }

          PanelSeparator { foreground: Commons.Color.popups.text }

          ActionRow {
            text: "Edit config file..."
            // The editor opens under this panel, which holds the keyboard:
            // close it so the file can be typed in.
            onClicked: {
              panel.dock.runCommand({ kind: "open_path", path: panel.dock.configPath })
              panel.dock.closeSettings()
            }
          }

          // Room for an open Dropdown's list below the last row.
          Item {
            width: 1
            height: panel.openDropdown ? panel.popupRoom : 0
          }
        }
      }
    }
  }

  // A full-width row that does something when clicked.
  component ActionRow: Button {
    width: parent ? parent.width : implicitWidth
    leftAlign: true
    bordered: true
    foreground: Commons.Color.popups.text
  }

  // One of the two integration files: what is in it, and the buttons.
  component IntegrationRow: Column {
    id: irow

    required property string title
    required property string kind

    readonly property bool keys: kind === "keys"
    readonly property var info: panel.dock && panel.dock.integration ? panel.dock.integration[kind] : null
    readonly property string blockState: info ? info.state : "unknown"
    readonly property string blockChord: keys && info && info.chord ? info.chord : ""
    readonly property string fileName: keys ? "bindings.lua" : "omarchy-menu.jsonc"
    readonly property bool busy: panel.dock ? panel.dock.integrationBusy : false
    // The chord picked in the dropdown; picking writes nothing.
    property string chosen: blockChord !== "" ? blockChord : Hotkeys.DEFAULT_MODS
    readonly property var chords: blockChord !== "" && Hotkeys.CHORDS.indexOf(blockChord) < 0
      ? Hotkeys.CHORDS.concat([blockChord]) : Hotkeys.CHORDS
    readonly property var rules: Integration.buttons(blockState, keys ? chosen : null, keys ? blockChord : null, busy)
    readonly property string statusText: {
      switch (blockState) {
      case "absent": return "Not added"
      case "ours": return keys ? "Added \u2014 " + blockChord + " + 1\u20269" : "Added"
      case "rust": return "Rust version \u2014 reaches only the Rust dock until updated"
      case "other": return "Different version \u2014 Update replaces it"
      case "unreadable": return "Can't read " + fileName + " \u2014 left alone"
      case "unterminated": return "Start marker without an end \u2014 left alone"
      case "unavailable": return "No home folder to write to"
      default: return "Checking\u2026"
      }
    }
    readonly property bool showMessage: panel.dock !== null && panel.dock.integrationFailed
      && panel.dock.integrationKind === kind && panel.dock.integrationMessage !== ""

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
          onClicked: panel.dock.editIntegration(irow.kind, "add", irow.keys ? irow.chosen : "")
        }
        Button {
          text: "Remove"
          bordered: true
          enabled: irow.rules.removeEnabled
          opacity: enabled ? 1 : 0.5
          foreground: Commons.Color.popups.text
          onClicked: panel.dock.editIntegration(irow.kind, "remove", "")
        }
      }
    }

    Text {
      width: parent.width
      textFormat: Text.PlainText
      wrapMode: Text.WordWrap
      text: irow.showMessage ? panel.dock.integrationMessage : irow.statusText
      color: Qt.darker(Commons.Color.popups.text, 1.4)
      font.family: Style.font.family
      font.pixelSize: Style.font.caption
    }

    Item {
      visible: irow.keys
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
        onPopupOpenChanged: panel.popupToggled(chordDropdown)
      }
    }
  }

  // A label on the left, the row's control on the right.
  component SettingRow: Item {
    id: setting

    required property var row
    required property var host

    readonly property var shown: host.cfg ? Settings.valueOf(row, host.cfg) : null
    readonly property bool live: host.cfg ? Settings.enabledFor(row, host.cfg) : false

    width: parent ? parent.width : 0
    implicitHeight: Math.max(label.implicitHeight, control.implicitHeight)
    opacity: live ? 1 : 0.5

    HoverHandler { id: hover }

    PanelToolTip {
      visible: hover.hovered && !!setting.row.tooltip
      text: setting.row.tooltip || ""
    }

    Text {
      id: label
      anchors.left: parent.left
      anchors.right: control.left
      anchors.rightMargin: Style.spacing.controlGap
      anchors.verticalCenter: parent.verticalCenter
      textFormat: Text.PlainText
      text: setting.row.label
      elide: Text.ElideRight
      color: Commons.Color.popups.text
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }

    Loader {
      id: control
      anchors.right: parent.right
      anchors.verticalCenter: parent.verticalCenter
      enabled: setting.live
      sourceComponent: setting.row.control === "switch" ? switchControl
        : setting.row.control === "dropdown" ? dropdownControl
        : setting.row.control === "number" ? numberControl
        : sliderControl
    }

    Component {
      id: switchControl
      ToggleSwitch {
        checked: setting.shown === true
        foreground: Commons.Color.popups.text
        onToggled: setting.host.write(setting.row, !setting.shown)
      }
    }

    Component {
      id: dropdownControl
      Dropdown {
        id: dropdown
        width: 180
        showLabel: false
        options: setting.row.options
        value: String(setting.shown)
        onChanged: function(value) { setting.host.write(setting.row, value) }
        onPopupOpenChanged: setting.host.popupToggled(dropdown)
        // A pick sets the dropdown's own value; once the config has it (or
        // the write is refused) show the file's again.
        Connections {
          target: setting.host
          function onSynced(settled) {
            if (!dropdown.popupOpen) dropdown.value = Qt.binding(function() { return String(setting.shown) })
          }
        }
      }
    }

    Component {
      id: numberControl
      NumberField {
        id: number
        from: setting.row.min
        to: setting.row.max
        stepSize: setting.row.step
        value: Math.round(setting.shown)
        foreground: Commons.Color.popups.text
        // Set by this field's own write: once it has ended, the field shows
        // the file's value even with the focus still in it (a typed 51 is
        // saved as 52, which the spin box would not snap to itself).
        property bool pendingSync: false
        // Enter, leaving the field, and each step arrow.
        onModified: function(value) {
          pendingSync = true
          setting.host.write(setting.row, value)
        }
        // A change from elsewhere while it is typed in leaves what is typed.
        Connections {
          target: setting.host
          function onSynced(settled) {
            if (settled && number.pendingSync) number.pendingSync = false
            else if (number.field.activeFocus) return
            number.field.value = Qt.binding(function() { return number.value })
          }
        }
      }
    }

    Component {
      id: sliderControl
      Row {
        spacing: Style.spacing.controlGap

        PanelSlider {
          id: slider
          anchors.verticalCenter: parent.verticalCenter
          width: 150
          bar: setting.host.sliderColors
          minimum: setting.row.min
          maximum: setting.row.max
          step: setting.row.step
          // Its own value while dragged; written once, on release.
          value: setting.shown === null ? setting.row.min : setting.shown
          onReleased: function(value) { setting.host.write(setting.row, value) }
        }

        Text {
          anchors.verticalCenter: parent.verticalCenter
          textFormat: Text.PlainText
          text: {
            var v = slider.dragging ? slider.liveValue : slider.value
            return (Math.round(v / setting.row.step) * setting.row.step).toFixed(Settings.decimalsOf(setting.row.step))
          }
          color: Commons.Color.popups.text
          font.family: Style.font.family
          font.pixelSize: Style.font.body
        }
      }
    }
  }

  // One switch per [[items.folders]] entry.
  component FolderRow: Item {
    id: folder

    required property string label
    required property int folderIndex
    required property var host

    readonly property var entry: host.cfg && folderIndex < host.cfg.items.folders.length ? host.cfg.items.folders[folderIndex] : null

    width: parent ? parent.width : 0
    implicitHeight: Math.max(folderLabel.implicitHeight, folderSwitch.implicitHeight)

    Text {
      id: folderLabel
      anchors.left: parent.left
      anchors.right: folderSwitch.left
      anchors.rightMargin: Style.spacing.controlGap
      anchors.verticalCenter: parent.verticalCenter
      textFormat: Text.PlainText
      text: folder.label
      elide: Text.ElideRight
      color: Commons.Color.popups.text
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }

    ToggleSwitch {
      id: folderSwitch
      anchors.right: parent.right
      anchors.verticalCenter: parent.verticalCenter
      enabled: folder.entry !== null
      checked: folder.entry !== null && folder.entry.enabled === true
      foreground: Commons.Color.popups.text
      onToggled: folder.host.writeFolder(folder.folderIndex, !checked)
    }
  }
}
