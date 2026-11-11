import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import qs.Commons
import "engine/config.js" as Config
import "engine/state.js" as State
import "engine/icons.js" as Icons
import "engine/layout.js" as Layout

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

  readonly property var monitors: inputs.monitors
  // Hyprland's general:border_size: the dock is bordered like the windows
  // beside it. null until known.
  property var windowBorderWidth: null
  // XDG data folders, in precedence order, for icon lookups.
  readonly property var dataDirs: {
    var dirs = [Quickshell.env("XDG_DATA_HOME") || (home + "/.local/share")]
    var xdg = Quickshell.env("XDG_DATA_DIRS") || "/usr/local/share:/usr/share"
    return dirs.concat(xdg.split(":").filter(function(d) { return d !== "" }))
  }

  // Icon files by name, resolved once each: a chosen icon theme, then the
  // system theme, then the icon folders directly (src/desktop.rs icon_file),
  // then a generic application icon. "" while a lookup is under way.
  property var iconCache: ({})
  property int iconRevision: 0
  property var iconQueue: []
  property var iconJob: null

  function iconFor(name) {
    iconRevision
    var key = name + "\u0000" + cfg.theme.icon_theme
    if (iconCache[key] !== undefined) return iconCache[key]
    iconCache[key] = ""
    iconQueue.push({ key: key, name: name, step: cfg.theme.icon_theme ? "themed" : "system" })
    Qt.callLater(nextIcon)
    return ""
  }

  function settleIcon(job, path) {
    var next = Object.assign({}, iconCache)
    next[job.key] = path
    iconCache = next
    iconRevision++
    iconJob = null
    Qt.callLater(nextIcon)
  }

  // Runs one lookup step; the steps that need the file system ask a shell
  // for the first of the candidate files that exists.
  function nextIcon() {
    if (iconJob !== null || iconQueue.length === 0) return
    var job = iconQueue.shift()
    for (;;) {
      if (job.step === "themed") {
        job.step = "system"
        var themed = Icons.themedIconPaths(job.name, cfg.theme.icon_theme, dataDirs, cfg.dock.icon_size)
        if (themed.length > 0) { checkFiles(job, themed); return }
      } else if (job.step === "system") {
        job.step = "files"
        var sys = job.name && job.name[0] !== "/" ? Quickshell.iconPath(job.name, true) : ""
        if (sys) { settleIcon(job, sys); return }
      } else if (job.step === "files") {
        job.step = "generic"
        var files = Icons.fallbackIconPaths(job.name, cfg.theme.icon_paths, dataDirs)
        if (files.length > 0) { checkFiles(job, files); return }
      } else {
        settleIcon(job, Quickshell.iconPath("application-x-executable", true))
        return
      }
    }
  }

  function checkFiles(job, paths) {
    iconJob = job
    iconCheck.command = ["sh", "-c", 'for p; do [ -f "$p" ] && { printf %s "$p"; exit 0; }; done; exit 1', "sh"].concat(paths)
    iconCheck.running = true
  }

  Process {
    id: iconCheck
    stdout: StdioCollector { id: iconOut }
    onExited: function(code) {
      var job = root.iconJob
      if (!job) return
      if (code === 0 && iconOut.text !== "") { root.settleIcon(job, "file://" + iconOut.text); return }
      // Not found here: carry on with the next step.
      root.iconJob = null
      root.iconQueue.unshift(job)
      Qt.callLater(root.nextIcon)
    }
  }

  // Dev only: a layer-shell margin that lifts the harness dock clear of the
  // Rust one it is compared with, leaving that dock's edge free.
  readonly property real devOffset: Number(Quickshell.env("OMARCHY_DOCK_QML_OFFSET") || 0)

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
    dataDirs: root.dataDirs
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

  Process {
    id: borderSize
    command: ["hyprctl", "getoption", "general:border_size", "-j"]
    stdout: StdioCollector {
      onStreamFinished: {
        try { root.windowBorderWidth = JSON.parse(text).int } catch (e) { root.windowBorderWidth = null }
      }
    }
  }
  Component.onCompleted: borderSize.running = true
  Connections {
    target: Hyprland
    function onRawEvent(event) { if (event.name === "configreloaded" && !borderSize.running) borderSize.running = true }
  }

  // Which screens get a dock: every one, the primary, or one that follows
  // focus (monitors.mode).
  readonly property var dockScreens: {
    var screens = Quickshell.screens
    if (root.blockedByBerth || screens.length === 0) return []
    var mode = cfg.monitors.mode
    if (mode === "all") return screens
    var names = []
    for (var i = 0; i < screens.length; i++) names.push(screens[i].name)
    var focused = null
    for (var j = 0; j < monitors.length; j++) if (monitors[j].focused) focused = monitors[j].name
    return [screens[Layout.chooseMonitor(mode, cfg.monitors.primary, focused, names)]]
  }

  // One dock per chosen screen.
  Variants {
    model: root.dockScreens
    delegate: Component {
      DockSurface {
        required property var modelData
        screen: modelData
        dock: root
      }
    }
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
