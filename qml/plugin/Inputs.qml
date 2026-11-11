import QtQuick
import Quickshell
import Quickshell.Hyprland
import Quickshell.Io
import "engine/snapshot.js" as Snapshot
import "engine/desktop.js" as Desktop

// What the dock reads from the desktop, as the engine's plain objects:
// Hyprland's windows, monitors, workspaces and focus, taken as one snapshot
// the way the Rust dock takes them, and the installed applications.
Item {
  id: root

  property var clients: []
  property var monitors: []
  property var workspaces: []
  property var focused: null
  property bool ready: false

  // Quickshell's DesktopEntry objects, as the engine's Entry shape.
  readonly property var entries: {
    var list = DesktopEntries.applications.values
    var plain = []
    for (var i = 0; i < list.length; i++) {
      var e = list[i]
      var actions = []
      var acts = e.actions || []
      for (var j = 0; j < acts.length; j++)
        actions.push({ id: acts[j].id, name: acts[j].name, execString: acts[j].execString })
      plain.push({ id: e.id, name: e.name, icon: e.icon, execString: e.execString, startupClass: e.startupClass,
        noDisplay: e.noDisplay, runInTerminal: e.runInTerminal, actions: actions })
    }
    return Desktop.entriesFromQuickshell(plain)
  }

  signal changed()

  function refresh() { snapTimer.restart() }

  // Bursts of events (a window opening sends several) settle into one
  // snapshot.
  Timer {
    id: snapTimer
    interval: 30
    onTriggered: {
      if (snapProc.running) { snapTimer.restart(); return }
      snapProc.running = true
    }
  }

  Process {
    id: snapProc
    command: ["hyprctl", "--batch", "-j", "clients;monitors;workspaces;activewindow"]
    stdout: StdioCollector {
      onStreamFinished: {
        var s = Snapshot.snapshotFromBatch(text)
        if (!s) { console.warn("omarchy-dock-qml: unreadable Hyprland snapshot"); return }
        root.clients = s.clients
        root.monitors = s.monitors
        root.workspaces = s.workspaces
        root.focused = s.focused
        root.ready = true
        root.changed()
      }
    }
  }

  Connections {
    target: Hyprland
    function onRawEvent(event) { snapTimer.restart() }
  }

  onEntriesChanged: changed()
  Component.onCompleted: refresh()
}
