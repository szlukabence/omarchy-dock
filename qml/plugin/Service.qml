import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import "engine/config.js" as Config
import "engine/state.js" as State

// The QML dock's root, loaded by the Omarchy shell as a service plugin.
// It reads the config and the desktop, asks the engine for the dock's
// items, and (from Task 11) draws a dock on the chosen screens.
Item {
  id: root

  property var shell: null
  property var manifest: null
  // The dev harness runs this dock beside the Rust one for comparison.
  property bool allowBesideBerth: false

  readonly property bool debug: Quickshell.env("OMARCHY_DOCK_QML_DEBUG") === "1"
  readonly property string home: Quickshell.env("HOME")
  // OMARCHY_DOCK_QML_CONFIG points the dev harness at a scratch config.
  readonly property string configPath: Quickshell.env("OMARCHY_DOCK_QML_CONFIG")
    || (home + "/.config/omarchy-dock/config.toml")

  property var cfg: Config.defaults()
  property var dockItems: []
  property var engineState: State.newState([])
  property bool blockedByBerth: false

  // What has been said once, so a repeating problem logs or notifies once.
  property string lastConfigError: ""
  property string lastEngineError: ""

  function run(argv) { Quickshell.execDetached(argv) }

  // The same notification the Rust dock sends (src/omarchy.rs notify).
  function notify(headline, body) {
    run(["omarchy", "notification", "send", "--app-name", "Dock", "-g", "", headline, body])
  }

  function applyConfig(text) {
    var r = Config.parseConfig(text)
    if (r.ok) {
      root.lastConfigError = ""
      root.cfg = r.cfg
      return
    }
    console.warn("omarchy-dock-qml: invalid config: " + r.error)
    if (r.error !== root.lastConfigError) {
      root.lastConfigError = r.error
      root.notify("Dock config is invalid", "Using defaults. " + r.error)
    }
    // The last good config stays; on first load that is the defaults.
  }

  function recompute() {
    if (!inputs.ready) return
    try {
      State.setEntries(engineState, inputs.entries)
      State.setClients(engineState, inputs.clients)
      State.setMonitors(engineState, inputs.monitors)
      State.setWorkspaces(engineState, inputs.workspaces)
      State.setFocused(engineState, inputs.focused)
      var next = State.items(engineState, cfg)
      root.lastEngineError = ""
      root.dockItems = next
      if (root.debug) console.log("omarchy-dock-qml items: " + next.map(function(i) { return i.key }).join(","))
    } catch (e) {
      var message = String(e && e.stack ? e.stack : e)
      if (message !== root.lastEngineError) {
        root.lastEngineError = message
        console.warn("omarchy-dock-qml: engine error, keeping the last items: " + message)
      }
    }
  }

  onCfgChanged: recompute()

  Inputs {
    id: inputs
    onChanged: root.recompute()
  }

  FileView {
    path: root.configPath
    watchChanges: true
    printErrors: false
    onLoaded: root.applyConfig(text())
    onLoadFailed: function(error) {
      if (error === FileViewError.FileNotFound) root.applyConfig(null)
      else console.warn("omarchy-dock-qml: cannot read " + root.configPath + ": " + FileViewError.toString(error))
    }
    onFileChanged: reload()
  }

  // Exactly one dock runs at a time: while the Rust dock (berth) runs, this
  // one draws nothing.
  Process {
    id: berthCheck
    command: ["pgrep", "-x", "berth"]
    onExited: function(code) {
      var running = code === 0
      if (running !== root.blockedByBerth)
        console.log(running ? "omarchy-dock-qml: berth is running; staying hidden"
                            : "omarchy-dock-qml: berth is not running; showing")
      root.blockedByBerth = running
    }
  }
  Timer {
    interval: 5000
    repeat: true
    running: !root.allowBesideBerth
    triggeredOnStart: true
    onTriggered: if (!berthCheck.running) berthCheck.running = true
  }
}
