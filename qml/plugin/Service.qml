import QtQuick
import Quickshell
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons

// The QML dock's root, loaded by the Omarchy shell as a service plugin.
// Placeholder: proves the plugin and the dev harness load and theme.
Item {
  id: root

  property var shell: null
  property var manifest: null
  // The dev harness runs this dock next to the Rust one for comparison.
  property bool allowBesideBerth: false

  Component.onCompleted: console.log("omarchy-dock-qml loaded, radius=" + Style.cornerRadius)

  PanelWindow {
    color: "transparent"
    WlrLayershell.namespace: "omarchy-dock-qml"
    WlrLayershell.layer: WlrLayer.Top
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
    exclusionMode: ExclusionMode.Ignore
    anchors.bottom: true
    margins.bottom: 140
    implicitWidth: 200
    implicitHeight: 60

    Rectangle {
      anchors.fill: parent
      color: Commons.Color.popups.background
      radius: Style.cornerRadius
    }
  }
}
