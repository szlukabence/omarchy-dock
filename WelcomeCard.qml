pragma ComponentBehavior: Bound
import QtQuick
import Quickshell
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// Opened by the dock itself, once after it is installed ("welcome"), or at
// every start while the Omarchy menu entries or dock-app keys are still the
// ones the 1.x dock wrote ("update"). It offers the two entries that edit
// the user's own files, with the settings panel's own rows: nothing is
// written unless one of their buttons is pressed. Closing it (Done, ×,
// Escape) records that it was seen.
PanelWindow {
  id: card

  // The service (Service.qml): integration, editIntegration, closeWelcome.
  property var dock: null
  // "welcome" | "update"
  property string mode: "welcome"

  readonly property bool updating: mode === "update"

  function raise() { content.forceActiveFocus() }

  color: "transparent"
  WlrLayershell.namespace: "omarchy-dock-qml-welcome"
  WlrLayershell.layer: WlrLayer.Overlay
  // Opened at login: it takes the keyboard only when clicked, so typing goes
  // on where it was.
  WlrLayershell.keyboardFocus: WlrKeyboardFocus.OnDemand
  exclusionMode: ExclusionMode.Ignore

  implicitWidth: 460
  implicitHeight: surface.implicitHeight

  BorderSurface {
    id: surface
    width: parent.width
    implicitHeight: content.implicitHeight + contentTopInset + contentBottomInset
    color: Commons.Color.popups.background
    borderSpec: Border.surfaceSpec("popups", "border", Commons.Color.popups.border, Style.normalBorderWidth)
    radius: Style.cornerRadius
    padding: Style.spacing.popupPadding

    FocusScope {
      id: content
      x: surface.contentLeftInset
      y: surface.contentTopInset
      width: surface.width - surface.contentLeftInset - surface.contentRightInset
      implicitHeight: column.implicitHeight
      focus: true

      Keys.onEscapePressed: function(event) {
        event.accepted = true
        card.dock.closeWelcome()
      }

      Column {
        id: column
        width: parent.width
        spacing: Style.spacing.rowGap

        Item {
          width: parent.width
          height: Math.max(titleText.implicitHeight, closeButton.implicitHeight)

          Text {
            id: titleText
            anchors.left: parent.left
            anchors.verticalCenter: parent.verticalCenter
            textFormat: Text.PlainText
            text: card.updating ? "Finish moving to Dock 2.0" : "Omarchy Dock"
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
            onClicked: card.dock.closeWelcome()
          }
        }

        Text {
          width: parent.width
          textFormat: Text.PlainText
          wrapMode: Text.WordWrap
          text: card.updating
            ? "Some of your Omarchy entries are still the ones the old dock wrote. They run omarchy-dockctl, which the dock no longer has: press Update where it says so."
            : "The dock is running. Two extras change your own Omarchy files, so they wait for your OK."
          color: Commons.Color.popups.text
          font.family: Style.font.family
          font.pixelSize: Style.font.body
        }

        PanelSeparator { foreground: Commons.Color.popups.text }

        IntegrationRow {
          dock: card.dock
          title: "Dock in the Omarchy menu"
          kind: "menu"
          description: "Reveal, auto-hide and settings in the Omarchy menu, and its Apps opens the dock's app grid."
        }

        IntegrationRow {
          dock: card.dock
          title: "Dock app keys"
          kind: "keys"
          showChord: false
          description: "Hold Super+Ctrl+Alt to see each app's number on the dock, and add 1…9 to open it. Super+Alt+Space opens the app grid."
        }

        PanelSeparator { foreground: Commons.Color.popups.text }

        Text {
          width: parent.width
          textFormat: Text.PlainText
          wrapMode: Text.WordWrap
          text: card.updating
            ? "Then the old package can go: sudo pacman -Rns omarchy-dock"
            : "You can change these, and the keys' chord, later in the dock's settings: right-click the launcher."
          color: Qt.darker(Commons.Color.popups.text, 1.4)
          font.family: Style.font.family
          font.pixelSize: Style.font.caption
        }

        Item {
          width: parent.width
          height: doneButton.implicitHeight

          Button {
            id: doneButton
            anchors.right: parent.right
            text: "Done"
            bordered: true
            foreground: Commons.Color.popups.text
            onClicked: card.dock.closeWelcome()
          }
        }
      }
    }
  }
}
