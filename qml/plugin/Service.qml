import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import Quickshell.Services.SystemTray
import qs.Commons
import "engine/config.js" as Config
import "engine/state.js" as State
import "engine/icons.js" as Icons
import "engine/layout.js" as Layout
import "engine/dispatch.js" as Dispatch
import "engine/commands.js" as Commands
import "engine/minimize.js" as Minimize
import "engine/snapshot.js" as Snapshot
import "engine/attention.js" as Attention
import "engine/jobs.js" as Jobs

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
  // The first of the glyph fonts the dock's CSS names that is installed.
  readonly property string glyphFamily: {
    var have = Qt.fontFamilies()
    var want = ["omarchy", "JetBrainsMono Nerd Font", "Symbols Nerd Font"]
    for (var i = 0; i < want.length; i++) if (have.indexOf(want[i]) >= 0) return want[i]
    return "monospace"
  }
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

  // ── commands ───────────────────────────────────────────────────────────
  // The only place the dock's commands run (DockCommand, src/runtime.rs).
  // Single dispatches go straight to Hyprland; ordered steps go through one
  // `hyprctl eval` chunk each, one after another.

  // Restores whose home tag is still to come off: the untag runs once a
  // later snapshot shows the window off special:minimized, so a move that
  // failed never loses the home.
  property var pendingUntags: []
  // Commands that run processes, one at a time (Jobs). Only the integer
  // seq of a job goes to its Process: a JS object passed through a QML
  // property is copied, and the copy is not the queue's job.
  property var jobs: Jobs.newQueue()
  property var activeProc: null

  // Every surface hears of a window asking for attention: the item's key to
  // pulse (or ""), and whether to bring a hidden dock out.
  signal attend(string key, bool reveal)

  function runCommand(cmd) {
    switch (cmd.kind) {
    case "focus": Hyprland.dispatch(Dispatch.focusWindowExpr(cmd.window)); break
    case "close": Hyprland.dispatch(Dispatch.closeWindowExpr(cmd.window)); break
    case "exec": Hyprland.dispatch(Dispatch.execExpr(cmd.command)); break
    case "focus_workspace": Hyprland.dispatch(Dispatch.focusWorkspaceExpr(cmd.name)); break
    case "toggle_special": Hyprland.dispatch(Dispatch.toggleSpecialExpr(cmd.name)); break
    case "tray_activate":
    case "tray_secondary": {
      var live = root.trayLive[cmd.key]
      if (!live) {
        if (root.debug) console.log("omarchy-dock-qml: " + cmd.kind + " for a tray item that is gone")
        break
      }
      if (cmd.kind === "tray_activate") live.activate()
      else live.secondaryActivate()
      break
    }
    case "send_to_workspace": Hyprland.dispatch(Dispatch.moveWindowExpr(cmd.window, cmd.workspace, false)); break
    case "close_minimized":
      // Toggling opens it when nothing shows it, so ask the live monitors.
      queueJob(["hyprctl", "-j", "monitors"], function(code, text) {
        var expr = Commands.closeMinimizedExpr(root.liveMonitors(code, text))
        if (expr !== null) Hyprland.dispatch(expr)
      })
      break
    case "minimize":
      queueJob(Dispatch.evalArgv(Commands.minimizeChunk(cmd)), function() { root.handOffFocus(cmd.window, cmd.workspace) })
      break
    case "restore": {
      var pending = Commands.pendingUntag(cmd)
      if (pending !== null) root.pendingUntags = root.pendingUntags.concat([pending])
      queueJob(["hyprctl", "-j", "monitors"], function(code, text) {
        var monitors = root.liveMonitors(code, text)
        var current = "1"
        if (cmd.home === null || cmd.home === undefined) {
          for (var i = 0; i < monitors.length; i++) if (monitors[i].focused) current = monitors[i].active_workspace.name
        }
        root.queueJob(Dispatch.evalArgv(Commands.restoreChunk(cmd, current, Commands.needsCloseMinimized(monitors))), null)
      })
      break
    }
    default:
      console.warn("omarchy-dock-qml: unknown command " + cmd.kind)
    }
  }

  // ── the system tray ────────────────────────────────────────────────────
  // The live items by engine key. These are Quickshell objects and stay
  // here: the engine gets plain records, and a record never goes through
  // createObject.
  property var trayLive: ({})

  function trayStatus(s) {
    return s === Status.NeedsAttention ? "needsattention" : s === Status.Passive ? "passive" : "active"
  }

  function syncTray() {
    var live = SystemTray.items.values
    var records = []
    for (var i = 0; i < live.length; i++) {
      var it = live[i]
      records.push({ id: it.id || "", title: it.title || "", status: trayStatus(it.status),
        icon: String(it.icon || ""), has_menu: !!it.hasMenu, only_menu: !!it.onlyMenu })
    }
    var keys = State.trayKeys(records)
    var map = {}
    for (var j = 0; j < live.length; j++) map[keys[j]] = live[j]
    trayLive = map
    State.setTray(engineState, records)
    if (debug) console.log("omarchy-dock-qml: " + records.length + " tray items")
    recompute()
  }

  function scheduleTraySync() { Qt.callLater(syncTray) }

  Instantiator {
    model: SystemTray.items
    delegate: QtObject {
      id: watch
      required property var modelData
      readonly property var link: Connections {
        target: watch.modelData
        ignoreUnknownSignals: true
        function onIdChanged() { root.scheduleTraySync() }
        function onTitleChanged() { root.scheduleTraySync() }
        function onIconChanged() { root.scheduleTraySync() }
        function onStatusChanged() { root.scheduleTraySync() }
        function onHasMenuChanged() { root.scheduleTraySync() }
        function onOnlyMenuChanged() { root.scheduleTraySync() }
      }
    }
    onObjectAdded: root.scheduleTraySync()
    onObjectRemoved: root.scheduleTraySync()
  }

  // The monitors as just reported, else the last snapshot's.
  function liveMonitors(code, text) {
    try {
      if (code === 0) {
        var list = JSON.parse(text).map(Snapshot.monitorFromIpc).filter(function(m) { return m !== null })
        if (list.length > 0) return list
      }
    } catch (e) {}
    return engineState.monitors
  }

  // Runs argv after the jobs before it. done(code, text) gets the exit code
  // and stdout; it also runs, with code -1 and no text, for a job that never
  // finished and was abandoned.
  function queueJob(argv, done) {
    Jobs.enqueue(jobs, argv, done)
    pump()
  }

  function pump() {
    var job = Jobs.start(jobs)
    if (job !== null) launch(job)
  }

  function launch(job) {
    activeProc = jobComponent.createObject(root, { seq: job.seq, command: job.argv })
    jobWatchdog.restart()
    activeProc.running = true
  }

  // A job ended (or was given up on): tidy its process, run what it was
  // waiting to do, start the next.
  function ended(result) {
    if (result === null) return
    jobWatchdog.stop()
    if (activeProc) { activeProc.destroy(100); activeProc = null }
    var job = result.job
    if (job.code !== 0 && root.debug) console.log("omarchy-dock-qml: " + job.argv.slice(0, 2).join(" ") + " ended with " + job.code)
    if (result.next !== null) launch(result.next)
    try { if (job.done) job.done(job.code, job.text) } catch (e) { console.warn("omarchy-dock-qml: command step failed: " + e) }
    pump()
  }

  function jobStdout(seq, text) { ended(Jobs.stdout(jobs, seq, text)) }
  function jobExited(seq, code) { ended(Jobs.exited(jobs, seq, code)) }
  function jobStopped(seq) { ended(Jobs.stopped(jobs, seq)) }

  Component {
    id: jobComponent
    Process {
      id: proc
      property int seq: 0
      stdout: StdioCollector { onStreamFinished: root.jobStdout(proc.seq, text) }
      onExited: function(code) { root.jobExited(proc.seq, code) }
      // Stopped without an exit being reported: still over.
      onRunningChanged: if (!running) { stoppedCheck.seq = proc.seq; stoppedCheck.restart() }
    }
  }

  // Gives a process that stopped a moment to report its exit and output.
  Timer {
    id: stoppedCheck
    property int seq: 0
    interval: 500
    onTriggered: root.jobStopped(seq)
  }

  // A job that never finishes must not stall everything behind it.
  Timer {
    id: jobWatchdog
    interval: 3000
    onTriggered: {
      if (root.debug && root.jobs.active) console.log("omarchy-dock-qml: abandoning " + root.jobs.active.argv.slice(0, 2).join(" "))
      var proc = root.activeProc
      if (proc) proc.running = false
      root.ended(Jobs.abandon(root.jobs))
    }
  }

  // Hyprland does not always move focus off a window just parked, so it
  // gives it to the window used last on that workspace (hand_off_focus).
  function handOffFocus(window, workspace) {
    queueJob(["hyprctl", "--batch", "-j", "activewindow;clients;cursorpos"], function(code, text) {
      try {
        var v = Snapshot.parseBatch(text)
        if (code === 0 && v && v.length === 3 && v[0] && State.parseAddress(v[0].address || "") === window) {
          var clients = v[1].map(Snapshot.clientFromIpc).filter(function(c) { return c !== null })
          var next = Minimize.refocusTarget(clients, window, workspace)
          if (next !== null && v[2])
            root.queueJob(Dispatch.evalArgv(Dispatch.focusInPlaceChunk(next, v[2].x, v[2].y)), null)
        }
      } catch (e) {
        console.warn("omarchy-dock-qml: focus hand-off failed: " + e)
      }
    })
  }

  // The untags that have come due after a snapshot, then the attention
  // requests that were waiting for it.
  function afterSnapshot() {
    var split = Commands.untagsDue(pendingUntags, engineState.clients)
    pendingUntags = split.keep
    for (var i = 0; i < split.due.length; i++) {
      var p = split.due[i]
      Hyprland.dispatch(Dispatch.tagWindowExpr(p.window, p.tag))
      for (var j = 0; j < p.group.length; j++) Hyprland.dispatch(Dispatch.tagWindowExpr(p.group[j], p.tag))
    }
    var counted = State.settleUrgent(engineState)
    for (var k = 0; k < counted.length; k++) attendTo(counted[k])
    if (counted.length > 0) recompute()
  }

  function attendTo(address) {
    var plan = Attention.attendPlan(cfg, dockItems, address,
      Attention.quiet(State.hasFullscreen(engineState), State.screensaverShowing(engineState), false))
    if (plan.key !== null || plan.reveal) attend(plan.key === null ? "" : plan.key, plan.reveal)
  }

  // A focus burst settles FOCUS_SETTLE_MS after its first event.
  Timer {
    id: focusSettle
    interval: Attention.FOCUS_SETTLE_MS
    onTriggered: {
      var summons = State.settleFocus(engineState)
      if (summons === null) return
      if (summons.kind === "hand_back") root.runCommand({ kind: "close_minimized" })
      else root.runCommand(Commands.restoreCommand(summons.client.address, State.windowMetaOf(summons.client)))
    }
  }

  function handleFocusEvent(address) {
    if (State.focusEvent(engineState, address === "" ? null : address) && !focusSettle.running) focusSettle.start()
  }

  function handleUrgentEvent(address) {
    if (State.setUrgent(engineState, address)) attendTo(address)
  }

  // The Hyprland window behind an engine address, for capturing it.
  property int toplevelRevision: 0
  Connections {
    target: Hyprland.toplevels
    function onValuesChanged() { root.toplevelRevision++ }
  }

  function toplevelFor(address) {
    toplevelRevision
    var list = Hyprland.toplevels.values
    for (var i = 0; i < list.length; i++) if (State.parseAddress(list[i].address) === address) return list[i]
    return null
  }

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
    onSnapshot: root.afterSnapshot()
    onFocusEvent: function(address) { root.handleFocusEvent(address) }
    onUrgentEvent: function(address) { root.handleUrgentEvent(address) }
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
  Component.onCompleted: { borderSize.running = true; syncTray() }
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
