import QtQuick
import Quickshell
import Quickshell.Hyprland
import Quickshell.Io
import "engine/snapshot.js" as Snapshot
import "engine/desktop.js" as Desktop
import "engine/state.js" as State
import "engine/retry.js" as Retry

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

  // The installed applications, read from the .desktop files the way the
  // Rust dock reads them (desktop::scan), NoDisplay and Hidden entries
  // included: the matcher indexes those too. Read again whenever
  // Quickshell sees the applications change.
  property var entries: []
  property var dataDirs: []
  // A scan of the data dirs has finished, so a pin missing from `entries`
  // really has no launcher (false until then: everything would look gone).
  property bool scanned: false

  function rescan() {
    scanAgain.stop()
    if (scanProc.running) { scanTimer.restart(); return }
    scanDirs = root.dataDirs.length
    scanProc.running = true
  }
  // How many data dirs the running scan was started with.
  property int scanDirs: 0

  Timer { id: scanTimer; interval: 200; onTriggered: root.rescan() }

  Helper {
    id: scanProc
    command: Desktop.scanArgv(root.dataDirs)
    stdout: StdioCollector { id: scanOut }
    onEnded: function(ran, code) {
      // Only a scan that ran to its end counts: part of one would show the
      // rest of the applications as gone.
      if (code !== 0) {
        scanAgain.interval = Retry.steadyDelay(++root.scanMisses)
        scanAgain.restart()
        return
      }
      root.scanMisses = 0
      root.entries = Desktop.entriesFromScan(scanOut.text)
      if (root.scanDirs > 0) root.scanned = true
      root.changed()
    }
  }
  // Scans in a row that did not finish.
  property int scanMisses: 0
  Timer { id: scanAgain; onTriggered: root.rescan() }

  Connections {
    target: DesktopEntries.applications
    function onValuesChanged() { scanTimer.restart() }
  }
  onDataDirsChanged: rescan()

  signal changed()
  // A snapshot of the windows was just taken (not a rescan of the apps).
  signal snapshot()
  // Hyprland says focus landed on this window ("" for none) or that this
  // window asks for attention. Both come straight from the event stream, ahead
  // of the snapshot they also provoke.
  signal focusEvent(string address)
  signal urgentEvent(string address)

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
        root.snapshot()
      }
    }
  }

  Connections {
    target: Hyprland
    function onRawEvent(event) {
      if (event.name === "activewindowv2") root.focusEvent(event.data ? State.parseAddress(event.data) : "")
      else if (event.name === "urgent" && event.data) root.urgentEvent(State.parseAddress(event.data))
      snapTimer.restart()
    }
  }

  Component.onCompleted: refresh()
}
