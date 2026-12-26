import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import Quickshell.Services.SystemTray
import Quickshell.Services.Mpris
import Qt.labs.folderlistmodel
import qs.Commons
import "engine/config.js" as Config
import "engine/appgrid.js" as AppGridEngine
import "engine/omarchy.js" as Omarchy
import "engine/state.js" as State
import "engine/icons.js" as Icons
import "engine/layout.js" as Layout
import "engine/dispatch.js" as Dispatch
import "engine/commands.js" as Commands
import "engine/minimize.js" as Minimize
import "engine/snapshot.js" as Snapshot
import "engine/attention.js" as Attention
import "engine/jobs.js" as Jobs
import "engine/stacks.js" as Stacks
import "engine/drives.js" as Drives
import "engine/notices.js" as Notices
import "engine/media.js" as Media
import "engine/recording.js" as Recording
import "engine/configedit.js" as ConfigEdit
import "engine/integration.js" as Integration
import "engine/settings.js" as Settings
import "engine/desktop.js" as Desktop
import "engine/ipc.js" as Ipc
import "engine/barwidgets.js" as Swap

// The QML dock's root, loaded by the Omarchy shell as a service plugin.
// It reads the config and the desktop, asks the engine for the dock's
// items, and (from Task 11) draws a dock on the chosen screens.
Item {
  id: root

  property var shell: null
  property var manifest: null
  // The dev harness runs this dock beside the Rust one for comparison.
  property bool allowBesideBerth: false
  // Real omarchy-shell calls and record writes for the bar swap. The dev
  // harness turns this off: it then only logs what it would do.
  property bool shellCalls: true

  readonly property bool debug: Quickshell.env("OMARCHY_DOCK_QML_DEBUG") === "1"
  // Dev harness only: an item key whose popup opens by itself, for checking
  // a popup without a pointer.
  readonly property string debugOpen: debug ? Quickshell.env("OMARCHY_DOCK_QML_DEBUG_OPEN") : ""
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
  // A local file is never handed to the image loader as it is (the loader
  // thread is shared by the whole shell): bin/iconstage reads it with a byte
  // cap and a time limit into the dock's runtime folder, decodes it there
  // under a time and memory limit, and the loader gets a PNG of at most
  // 256x256 that the helper made (so the loader never decodes a big picture,
  // and Qt's SVG renderer never reads a file). Icon theme names go to Qt's
  // icon theme.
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

  // A tray item's icon: theme names and the item's own pixmaps as they are,
  // local files staged (Icons.trayIconRequest). "" while staging, and when
  // nothing usable is left (trayIconMissing: the tray draws its glyph).
  function trayIconFor(icon) {
    iconRevision
    var req = Icons.trayIconRequest(icon)
    if (req.kind === "direct") return req.url
    if (req.kind === "none") return ""
    var key = "\u0001tray\u0000" + icon
    var have = iconCache[key]
    if (have !== undefined) return have === null ? "" : have
    iconCache[key] = null
    iconQueue.push({ key: key, name: req.theme, candidates: req.candidates, step: "traytheme" })
    Qt.callLater(nextIcon)
    return ""
  }

  function trayIconMissing(icon) {
    iconRevision
    var req = Icons.trayIconRequest(icon)
    if (req.kind === "direct") return false
    if (req.kind === "none") return true
    return iconCache["\u0001tray\u0000" + icon] === ""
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
      if (job.step === "traytheme") {
        job.step = "trayfiles"
        var named = Icons.themeIconName(job.name) ? Quickshell.iconPath(job.name, true) : ""
        if (named) { settleIcon(job, named); return }
      } else if (job.step === "trayfiles") {
        job.step = "trayfailed"
        checkFiles(job, job.candidates)
        return
      } else if (job.step === "trayfailed") {
        settleIcon(job, "")
        return
      } else if (job.step === "themed") {
        job.step = "system"
        var themed = Icons.themedIconPaths(job.name, cfg.theme.icon_theme, dataDirs, cfg.dock.icon_size)
        if (themed.length > 0) { checkFiles(job, themed); return }
      } else if (job.step === "system") {
        job.step = "files"
        // Only a plain name: Qt opens what a name like ../x resolves to.
        var sys = Icons.themeIconName(job.name) ? Quickshell.iconPath(job.name, true) : ""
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

  // The first usable candidate, staged by bin/iconstage (which prints the
  // copy's path); exit 1 when none is. The helper bounds each read; the
  // outer limit keeps one stuck lookup from holding up the icons queued
  // behind it.
  function checkFiles(job, paths) {
    iconJob = job
    iconCheck.command = ["timeout", "-k", "2", "10", binDir + "/iconstage"].concat(paths)
    iconCheck.running = true
  }

  // Nothing usable among these files: carry on with the job's next step.
  function iconStepFailed() {
    var job = iconJob
    iconJob = null
    iconQueue.unshift(job)
    Qt.callLater(nextIcon)
  }

  // The helper could not even be started (no memory to fork, say). The same
  // files are tried again a few times before the lookup moves on: a result
  // is kept, so moving on at once would leave the wrong icon for good.
  readonly property int iconTries: 5
  property int iconMisses: 0
  function iconNotStarted() {
    if (iconJob === null) return
    if (++iconMisses < iconTries) { iconRetry.restart(); return }
    iconMisses = 0
    iconStepFailed()
  }
  Timer {
    id: iconRetry
    interval: 2000
    onTriggered: if (root.iconJob !== null) iconCheck.running = true
  }

  Process {
    id: iconCheck
    stdout: StdioCollector { id: iconOut }
    // No exit is reported for a process that never started: `running` just
    // turns false again.
    property bool began: false
    onStarted: began = true
    onRunningChanged: {
      if (running) return
      var ran = began
      began = false
      if (!ran) root.iconNotStarted()
    }
    onExited: function(code) {
      var job = root.iconJob
      if (!job) return
      root.iconMisses = 0
      if (code === 0 && iconOut.text !== "") root.settleIcon(job, root.fileUrl(iconOut.text))
      else root.iconStepFailed()
    }
  }

  // Dev only: a layer-shell margin that lifts the harness dock clear of the
  // Rust one it is compared with, leaving that dock's edge free.
  readonly property real devOffset: Number(Quickshell.env("OMARCHY_DOCK_QML_OFFSET") || 0)

  // ── Trash, downloads and drives: where things live ───────────────────
  // OMARCHY_DOCK_QML_DATA_HOME points the dev harness at a demo data folder
  // (and so a demo Trash), like OMARCHY_DOCK_QML_CONFIG does for the config.
  // Only an absolute data folder counts; there is no fallback to /tmp or ".".
  readonly property string dataDir: {
    var picks = [Quickshell.env("OMARCHY_DOCK_QML_DATA_HOME"), Quickshell.env("XDG_DATA_HOME")]
    for (var i = 0; i < picks.length; i++) if (picks[i] && picks[i].charAt(0) === "/") return Config.stripSlashes(picks[i])
    return home + "/.local/share"
  }
  readonly property string trashFilesDir: dataDir + "/Trash/files"
  // The plugin's bundled helper scripts.
  readonly property string binDir: decodeURIComponent(String(Qt.resolvedUrl("bin")).replace(/^file:\/\//, ""))
  readonly property string userDirsPath: (Quickshell.env("XDG_CONFIG_HOME") || (home + "/.config")) + "/user-dirs.dirs"
  // The Downloads folder as user-dirs.dirs names it; "" when it names none.
  property string downloadsDir: ""

  function fileUrl(path) {
    return "file://" + String(path).split("/").map(encodeURIComponent).join("/")
  }

  property var cfg: Config.defaults()
  property var dockItems: []
  property var engineState: State.newState([])
  // Whether berth runs, and whether the first look for it has answered:
  // the bar swap never acts before that, and never beside berth.
  property bool berthRunning: false
  property bool berthChecked: false
  property bool configLoaded: false
  // Drawing ignores berth in the dev harness; the swap never does.
  readonly property bool blockedByBerth: berthRunning && !allowBesideBerth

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
    case "launch": launchLine(Desktop.inAppSlice(cmd.command)); break
    case "launch_shell": launchLine(Desktop.shellInAppSlice(cmd.command)); break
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
    case "open_path": Quickshell.execDetached(Desktop.appArgv(["xdg-open", cmd.path])); break
    case "trash_path":
      runTool(["gio", "trash", "--", cmd.path], trashEnv(), function(code, out, err) {
        if (code !== 0 && root.debug) console.log("omarchy-dock-qml: cannot trash: " + root.firstLine(err))
        root.recheckTrash()
      })
      break
    case "trash_delete":
      // No deadline: the helper keeps deleting however long it takes, and
      // must never be killed halfway.
      runTool([binDir + "/trash", "delete", cmd.path], trashEnv(), function(code, out, err) {
        if (code !== 0) root.sendNotice("", "Couldn't delete for good", root.firstLine(err))
        root.recheckTrash()
      }, 0)
      break
    case "trash_empty": trashEmpty(); break
    case "drive_open": driveOpen(cmd.id); break
    case "drive_eject": driveEject(cmd.id); break
    case "media_toggle":
    case "media_next":
    case "media_previous": {
      // The live player by bus name; one that has gone is a no-op.
      var player = root.livePlayers[cmd.bus]
      if (!player) break
      if (cmd.kind === "media_toggle") player.togglePlaying()
      else if (cmd.kind === "media_next") player.next()
      else player.previous()
      break
    }
    case "notify": sendNotice(cmd.glyph, cmd.headline, cmd.body); break
    case "open_files": openFiles(cmd.exec, cmd.urls); break
    case "trash_files": trashFiles(cmd.urls); break
    case "set_pinned": {
      var setKey = cmd.key, setOn = cmd.pinned
      editPinned(function(list) { return State.setPinned(list, setKey, setOn) })
      break
    }
    case "reorder_pin": {
      var from = cmd.from, to = cmd.to, fromKey = cmd.key
      editPinned(function(list) { return State.reorderPin(list, from, to, fromKey) })
      break
    }
    case "pin_at": {
      var atKey = cmd.key, atIndex = cmd.index
      editPinned(function(list) { return State.pinKeyAt(list, atKey, atIndex) })
      break
    }
    case "remove_pin": {
      var removeIndex = cmd.index, removeKey = cmd.key
      editPinned(function(list) { return State.removePin(list, removeIndex, removeKey) })
      break
    }
    case "run": Quickshell.execDetached(cmd.argv); break
    case "open_settings": openSettings(); break
    case "open_apps": toggleApps(); break
    case "open_config": Quickshell.execDetached(Desktop.appArgv(["xdg-open", configPath])); break
    case "add_separator": editPinned(Settings.addSeparator); break
    case "send_to_workspace": Hyprland.dispatch(Dispatch.moveWindowExpr(cmd.window, cmd.workspace, false)); break
    case "unpark":
      // A minimized window dropped on a workspace: move it there and drop its
      // home tag (and its tab mates'), as a restore does.
      queueJob(Dispatch.evalArgv(Commands.stepsToLua(Minimize.unparkSteps(cmd.home, cmd.workspace), cmd.window, cmd.group)), null)
      break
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

  // A line from Desktop.inAppSlice or shellInAppSlice; "" runs nothing.
  function launchLine(inAppSlice) {
    if (inAppSlice !== "") Hyprland.dispatch(Dispatch.execExpr(inAppSlice))
  }

  // ── file drops ──────────────────────────────────────────────────────────
  // Opens dropped files (their URLs) with an app's Exec line, one launch line
  // each through the shell the way the Rust dock does. False when nothing
  // usable was dropped or the app takes no files.
  function openFiles(exec, urls) {
    var files = []
    for (var i = 0; i < urls.length; i++) {
      var f = Desktop.fileFromUrl(String(urls[i]))
      if (f !== null) files.push(f)
    }
    var lines = Desktop.openCommand(exec, files)
    for (var j = 0; j < lines.length; j++) Hyprland.dispatch(Dispatch.execExpr(Desktop.inAppSlice(lines[j])))
    return lines.length > 0
  }

  // Moves dropped files to the Trash, then says how many went. False when
  // there was nothing to move (the drop is refused).
  function trashFiles(urls) {
    var paths = []
    for (var i = 0; i < urls.length; i++) {
      var f = Desktop.fileFromUrl(String(urls[i]))
      if (f !== null) paths.push(f.path)
    }
    if (paths.length === 0) return false
    var moved = 0
    var left = paths.length
    for (var j = 0; j < paths.length; j++) {
      runTool(["gio", "trash", "--", paths[j]], trashEnv(), function(code) {
        if (code === 0) moved++
        if (--left > 0) return
        if (moved > 0) root.sendNotice("\uf1f8", "Moved to Trash", moved === 1 ? "1 item" : moved + " items")
        root.recheckTrash()
      })
    }
    return true
  }

  // The Omarchy web app name of a dock item (State.webappName), or null.
  function webappFor(item) { return State.webappName(item, dataDir, inputs.entries) }

  // ── config edits ───────────────────────────────────────────────────────────
  // config.toml is the only file the dock writes. Edits run one at a time:
  // read the file with its hash, apply fn to the fresh config, write it back
  // only if the file is still what was read. The dock never changes its own
  // config here: UserFile applies the result.
  property var configEdits: ConfigEdit.newQueue()

  // fn(cfg) → an op list for TomlEdit.apply, null when there is nothing to
  // change, or {refuse: reason}.
  function editConfig(fn) {
    var edit = { fn: fn, retried: false }
    if (ConfigEdit.enqueue(configEdits, edit)) runConfigEdit(edit)
  }

  // fn(list) → the new pinned list, null when there is nothing to change,
  // false when a position edit's entry moved.
  function editPinned(fn) { editConfig(ConfigEdit.pinnedEdit(fn)) }

  // The autohide hotkey: never ↔ intelligent.
  function toggleAutohide() { editConfig(ConfigEdit.toggleAutohideOps) }

  // An edit has ended, written or not: the settings panel's controls go back
  // to showing the file's value.
  signal configEditSettled()

  function configEditDone() {
    configEditSettled()
    var next = ConfigEdit.done(configEdits)
    if (next) runConfigEdit(next)
  }

  function configEditFailed(reason) {
    sendNotice("\uf071", "Dock config not saved", "The change was not written, to keep the file as it is. " + reason)
    configEditDone()
  }

  // A callback that throws must not leave the queue stuck: the failure is
  // reported and the next edit starts.
  function guardedEdit(step) {
    return function(code, out, err) {
      try { step(code, out, err) } catch (e) { root.configEditFailed("an internal error (" + e.name + ")") }
    }
  }

  function utf8Length(text) {
    return unescape(encodeURIComponent(text)).length
  }

  // Runs bin/replace (or any tool) like runTool. A write or remove that is
  // stopped before it reports is settled (ConfigEdit.settleArgv), so done
  // gets what really happened to the file, never a guess. Code 5: the change
  // did not finish (the settle was stopped too, or bin/replace kept another
  // program's version beside the file); the message says which.
  function runReplace(argv, done, limitMs, input) {
    runTool(argv, null, function(code, out, err) {
      var again = code === -1 ? ConfigEdit.settleArgv(argv) : null
      if (again === null) { done(code, out, err); return }
      root.runTool(again, null, function(scode, sout, serr) {
        if (scode === -1) done(5, "", "it was stopped midway; the dock finishes or undoes it the next time it edits " + argv[2])
        else done(scode, sout, serr)
      }, limitMs, input)
    }, limitMs, input)
  }

  function runConfigEdit(edit) {
    runReplace([binDir + "/replace", "read", configPath], guardedEdit(function(code, out, err) {
      if (code !== 0) { root.configEditFailed(root.firstLine(err) || "the config could not be read"); return }
      var plan = ConfigEdit.plan(out, edit.fn)
      if (plan.action === "skip") { root.configEditDone(); return }
      if (plan.action === "refuse") { root.configEditFailed(plan.reason); return }
      // The helper checks that exactly this many bytes arrive on stdin.
      root.runReplace([root.binDir + "/replace", "write", root.configPath, plan.hash, String(root.utf8Length(plan.text))],
        root.guardedEdit(function(wcode, wout, werr) {
          if (wcode === 5) {
            root.sendNotice("\uf071", "Dock config change not finished", "The change may or may not be in the file: " + root.firstLine(werr))
            root.configEditDone()
            return
          }
          var next = ConfigEdit.afterWrite(wcode, edit.retried ? 1 : 0)
          if (next === "done") { root.configEditDone(); return }
          if (next === "retry") {
            // The file changed between the read and the write: once more from a fresh read.
            edit.retried = true
            root.runConfigEdit(edit)
            return
          }
          root.configEditFailed(wcode === 4 ? "the file kept changing underneath it" : (root.firstLine(werr) || "the config could not be written"))
        }), undefined, plan.text)
    }))
  }

  // ── Omarchy integration: the shared menu and dock-app keys blocks ──────
  // Written only when a button of the settings panel is pressed (never at
  // start, on a config change or on its own), one edit at a time.
  // OMARCHY_DOCK_QML_MENU_FILE / OMARCHY_DOCK_QML_BINDINGS_FILE point the dev
  // harness at scratch copies of the two files.
  readonly property var integrationPaths: Integration.paths({
    HOME: Quickshell.env("HOME"),
    XDG_CONFIG_HOME: Quickshell.env("XDG_CONFIG_HOME"),
    OMARCHY_DOCK_QML_MENU_FILE: Quickshell.env("OMARCHY_DOCK_QML_MENU_FILE"),
    OMARCHY_DOCK_QML_BINDINGS_FILE: Quickshell.env("OMARCHY_DOCK_QML_BINDINGS_FILE"),
  })
  // {menu: {state, reason?}, keys: {state, chord, reason?}}; null until the
  // panel has asked.
  property var integration: null
  property bool integrationBusy: false
  property string integrationMessage: ""
  // Which row the last action was on ("menu" | "keys").
  property string integrationKind: ""
  property bool integrationFailed: false
  property var integrationGate: Integration.newGate()

  readonly property var integrationIo: ({
    run: function(argv, input, done) { root.runReplace(argv, done, 30000, input) }
  })

  function integrationCtx() { return { binDir: binDir, paths: integrationPaths } }

  function refreshIntegration() {
    Integration.readStatus(integrationIo, integrationCtx(), function(status) { root.integration = status })
  }

  // ── the welcome card ───────────────────────────────────────────────────
  // Once per start, after the first look for berth: opens the card once after
  // install, or while a block is still the 1.x dock's (Integration.welcomeMode).
  // Checking only reads. Never while berth runs; in the dev harness only with
  // OMARCHY_DOCK_QML_WELCOME_FILE, _MENU_FILE and _BINDINGS_FILE all set, so
  // neither the card's buttons nor its marker reach the real files.
  readonly property string welcomeFile: Integration.welcomePath({
    HOME: Quickshell.env("HOME"),
    XDG_STATE_HOME: Quickshell.env("XDG_STATE_HOME"),
    OMARCHY_DOCK_QML_WELCOME_FILE: Quickshell.env("OMARCHY_DOCK_QML_WELCOME_FILE"),
  }) || ""
  readonly property bool devWelcome: allowBesideBerth
    && !!Quickshell.env("OMARCHY_DOCK_QML_WELCOME_FILE")
    && !!Quickshell.env("OMARCHY_DOCK_QML_MENU_FILE")
    && !!Quickshell.env("OMARCHY_DOCK_QML_BINDINGS_FILE")
  function welcomeCtx() {
    return { binDir: binDir, paths: { menu: integrationPaths.menu, bindings: integrationPaths.bindings, welcome: welcomeFile || null } }
  }
  property bool welcomeChecked: false
  property string welcomeMode: "welcome"
  property var welcomeScreen: null
  function checkWelcome() {
    if (welcomeChecked || !berthChecked || berthRunning) return
    if (allowBesideBerth && !devWelcome) return
    welcomeChecked = true
    Integration.checkWelcome(integrationIo, welcomeCtx(), function(mode, status) {
      root.integration = status
      if (mode === null) return
      var screen = root.focusedScreen()
      if (screen === null) return
      root.welcomeMode = mode
      root.welcomeScreen = screen
      welcomeLoader.active = true
    })
  }

  function closeWelcome() {
    welcomeLoader.active = false
    Integration.markWelcomeSeen(integrationIo, welcomeCtx(), function(ok) {
      if (!ok) console.warn("omarchy-dock-qml: could not record that the welcome card was seen")
    })
  }

  LazyLoader {
    id: welcomeLoader
    active: false
    WelcomeCard {
      dock: root
      mode: root.welcomeMode
      screen: root.welcomeScreen
    }
  }

  // kind "menu" | "keys", op "add" | "remove"; mods is the keys chord.
  function editIntegration(kind, op, mods) {
    if (!Integration.begin(integrationGate)) return
    integrationBusy = true
    integrationKind = kind
    integrationMessage = ""
    integrationFailed = false
    // One way out, however the edit ends: the gate opens, the buttons come
    // back and the status is read again. Runs at most once.
    var ended = false
    function finish(result) {
      if (ended) return
      ended = true
      try {
        root.integrationMessage = result.message
        root.integrationFailed = !result.ok
        if (!result.ok) root.sendNotice("\uf071", result.changed ? "bindings.lua was not put back"
          : result.unfinished ? "Dock integration change not finished" : "Dock integration not changed", result.message)
      } finally {
        Integration.end(root.integrationGate)
        root.integrationBusy = false
        root.refreshIntegration()
      }
    }
    try {
      if (kind === "menu") Integration.runMenuEdit(integrationIo, integrationCtx(), op, finish)
      else Integration.runKeysEdit(integrationIo, integrationCtx(), op, mods, finish)
    } catch (e) {
      finish({ ok: false, message: "an internal error (" + e.name + ") stopped the change" })
    }
  }

  // ── tools: processes that report stdout, stderr and the exit code ──────
  // Unlike the command queue (Jobs) these may take a while (mounting, trashing
  // a big folder) and must say why they failed, so they run on their own,
  // each with a time limit. done(code, stdout, stderr): code -1 when the
  // process never started or was given up on.
  property int toolSeq: 0
  property var toolDone: ({})
  property var toolProcs: ({})
  property var toolDeadline: ({})

  // `input`, when given, is written to the tool's stdin and stdin is closed.
  function runTool(argv, env, done, limitMs, input) {
    var seq = ++toolSeq
    toolDone[seq] = done
    // limitMs 0: no deadline (the Trash helper is never killed midway).
    if (limitMs !== 0) toolDeadline[seq] = Date.now() + (limitMs || 120000)
    var proc = toolComponent.createObject(root, { seq: seq, command: argv, environment: env || {},
      input: input === undefined || input === null ? "" : String(input) })
    toolProcs[seq] = proc
    toolClock.running = true
    proc.running = true
    return seq
  }

  function toolEnded(seq, code, out, err) {
    var done = toolDone[seq]
    if (done === undefined) return
    delete toolDone[seq]
    delete toolDeadline[seq]
    var proc = toolProcs[seq]
    delete toolProcs[seq]
    if (proc) proc.destroy(100)
    try { done(code, out, err) } catch (e) { console.warn("omarchy-dock-qml: tool step failed (" + e.name + ")") }
  }

  Component {
    id: toolComponent
    Process {
      id: tool
      property int seq: 0
      property int code: -1
      property bool exited: false
      property bool outDone: false
      property bool errDone: false
      property string outText: ""
      property string errText: ""
      // Text for stdin, written once when the process starts.
      property string input: ""
      stdinEnabled: input !== ""
      onStarted: if (input !== "") { write(input); stdinEnabled = false }
      function settle(force) {
        if (force || (exited && outDone && errDone)) root.toolEnded(seq, exited ? code : -1, outText, errText)
      }
      stdout: StdioCollector { onStreamFinished: { tool.outText = text; tool.outDone = true; tool.settle(false) } }
      stderr: StdioCollector { onStreamFinished: { tool.errText = text; tool.errDone = true; tool.settle(false) } }
      onExited: function(c) { tool.code = c; tool.exited = true; tool.settle(false) }
      // Stopped without an exit report (never started, or killed): still over.
      onRunningChanged: if (!running) toolGrace.add(seq)
    }
  }

  // Gives a stopped tool half a second to deliver its output, then ends it.
  Timer {
    id: toolGrace
    property var seqs: []
    interval: 500
    function add(seq) { seqs.push(seq); restart() }
    onTriggered: {
      var due = seqs
      seqs = []
      for (var i = 0; i < due.length; i++) {
        var proc = root.toolProcs[due[i]]
        if (proc) proc.settle(true)
      }
    }
  }

  // Stops tools that outstay their limit.
  Timer {
    id: toolClock
    interval: 1000
    repeat: true
    onTriggered: {
      var now = Date.now()
      var live = 0
      for (var k in root.toolDeadline) {
        live++
        if (root.toolDeadline[k] < now) {
          var proc = root.toolProcs[k]
          if (proc) proc.running = false
        }
      }
      if (live === 0) running = false
    }
  }

  // The notification the Rust dock sends (src/omarchy.rs notify): a glyph is
  // optional, so is the body.
  function sendNotice(glyph, headline, body) {
    var argv = ["omarchy", "notification", "send", "--app-name", "Dock"]
    if (glyph) argv = argv.concat(["-g", glyph])
    argv.push(headline)
    if (body) argv.push(body)
    run(argv)
  }

  function firstLine(text) {
    var line = String(text || "").split("\n").filter(function(l) { return l.trim() !== "" })[0]
    return line ? line.trim() : ""
  }

  // Everything that touches the Trash runs with the data folder this dock
  // was told to use, so a demo Trash and the real one are never mixed up.
  function trashEnv() { return { XDG_DATA_HOME: dataDir } }

  // A folder's entries as { name, is_dir, mtime } (stacks.js parseListing),
  // for the stack popup. A missing or unreadable folder is empty.
  function listDir(path, callback) {
    runTool(["find", path, "-mindepth", "1", "-maxdepth", "1", "-printf", "%y\\t%T@\\t%f\\0"], null,
      function(code, out) {
        var entries = Stacks.parseListing(out)
        if (root.debug) console.log("omarchy-dock-qml: listed " + entries.length + " entries (" + code + ")")
        callback(entries)
      }, 10000)
  }

  // ── the Trash ──────────────────────────────────────────────────────────
  // Watched, not re-read per snapshot: the icon follows the folder.
  FolderListModel {
    id: trashModel
    showHidden: true
    showDirs: true
    showDotAndDotDot: false
    onCountChanged: root.syncTrash()
    onStatusChanged: root.syncTrash()
  }

  // A model cannot watch a folder that does not exist yet, so while
  // Trash/files is missing its parents are watched, and the model is pointed
  // at it again when it appears.
  FolderListModel {
    id: trashParent
    folder: root.fileUrl(root.dataDir)
    nameFilters: ["Trash"]
    showFiles: false
    showDirs: true
    onCountChanged: root.repointTrash()
  }
  FolderListModel {
    id: trashInner
    folder: root.fileUrl(root.dataDir + "/Trash")
    nameFilters: ["files"]
    showFiles: false
    showDirs: true
    onCountChanged: root.repointTrash()
  }

  function repointTrash() {
    // Via another folder, so the model really reloads.
    trashModel.folder = "file:///nonexistent-omarchy-dock"
    trashModel.folder = fileUrl(trashFilesDir)
    trashRecheck.restart()
  }

  // Looks at the Trash directly: after the dock changed it, and whenever the
  // watched folders change.
  function recheckTrash() {
    runTool(["find", trashFilesDir, "-mindepth", "1", "-maxdepth", "1", "-print", "-quit"], null,
      function(code, out) {
        var empty = String(out).trim() === ""
        if (root.engineState.trash_empty === empty) return
        if (root.debug) console.log("omarchy-dock-qml: trash_empty " + empty)
        State.setTrashEmpty(root.engineState, empty)
        root.recompute()
      }, 10000)
  }

  // The models only say that something changed; `find` is the one that
  // decides whether the Trash is empty (a missing folder counts as empty).
  function syncTrash() { trashRecheck.restart() }

  Timer {
    id: trashRecheck
    interval: 150
    onTriggered: root.recheckTrash()
  }

  // ── downloads in progress ──────────────────────────────────────────────
  UserFile {
    dock: root
    path: root.userDirsPath
    onLoaded: function(text) { var d = Stacks.downloadDir(text, root.home); root.downloadsDir = d ? Config.stripSlashes(d) : "" }
    onMissing: root.downloadsDir = ""
    onFailed: root.downloadsDir = ""
  }

  FolderListModel {
    id: downloadsModel
    folder: root.downloadsDir !== "" ? root.fileUrl(root.downloadsDir) : "file:///nonexistent-omarchy-dock"
    nameFilters: ["*.crdownload", "*.part"]
    showDirs: false
    showHidden: true
    onCountChanged: root.syncDownloads()
    onStatusChanged: root.syncDownloads()
  }

  onDownloadsDirChanged: {
    State.setDownloadsDir(engineState, downloadsDir === "" ? null : downloadsDir)
    syncDownloads()
    recompute()
  }

  function syncDownloads() {
    if (downloadsModel.status === FolderListModel.Loading) return
    var n = downloadsDir === "" ? 0 : downloadsModel.count
    var before = engineState.downloads
    if (!State.setDownloads(engineState, n)) return
    recompute()
    // A download finishing gives the Downloads stack one breath.
    if (n < before && downloadsDir !== "") attend(State.FOLDER_KEY + downloadsDir, false)
  }

  // ── notification badges ────────────────────────────────────────────────
  // A bus monitor child process, running only while badges are on. It hands
  // over a short line for each notification, however big that was; the line
  // goes straight to parseNotify, which keeps app, desktop id and site and
  // nothing else, and is never logged or kept.
  readonly property bool wantBadges: cfg.items.notification_badges

  onWantBadgesChanged: noticeMonitor.running = wantBadges

  Process {
    id: noticeMonitor
    command: ["setpriv", "--pdeathsig", "SIGKILL", "--", root.binDir + "/notices"]
    property double startedAt: 0
    property bool began: false
    onStarted: { startedAt = Date.now(); began = true }
    // Never started: no exit is reported (as for iconCheck).
    onRunningChanged: {
      if (running) return
      var ran = began
      began = false
      if (!ran) root.noticeEnded(0)
    }
    onExited: function(code) {
      if (root.debug) console.log("omarchy-dock-qml: notification monitor exited (" + code + ")")
      root.noticeEnded(Date.now() - startedAt)
    }
    stdout: SplitParser { onRead: function(line) { root.onNotice(line) } }
  }

  // Quick failures back off (Notices.nextBackoff); a long run starts over.
  function noticeEnded(ranMs) {
    if (!wantBadges) return
    var delay = ranMs > Notices.BACKOFF_STABLE_MS ? Notices.BACKOFF_MIN_MS : noticeDelay
    noticeDelay = Notices.nextBackoff(delay, ranMs)
    noticeRestart.interval = delay
    noticeRestart.start()
  }

  property int noticeDelay: Notices.BACKOFF_MIN_MS

  // The monitor ended by itself: start it again after the back-off delay.
  Timer {
    id: noticeRestart
    interval: Notices.BACKOFF_MIN_MS
    onTriggered: if (root.wantBadges && !noticeMonitor.running) noticeMonitor.running = true
  }

  function onNotice(line) {
    if (!wantBadges) return
    var notice = Notices.parseNotify(line)
    if (notice !== null && State.noteNotice(engineState, dockItems, notice)) recompute()
  }

  // ── media players ──────────────────────────────────────────────────────
  // Records without titles go to the engine; the live players stay here, by
  // bus name, for the menu and the transport buttons.
  readonly property bool wantMedia: cfg.items.media_controls
  property var playerList: []
  property var livePlayers: ({})
  property bool anyPlaying: false

  onWantMediaChanged: refreshPlayers()

  function refreshPlayers() {
    playerList = wantMedia && Mpris.players ? Mpris.players.values : []
    syncPlayers()
  }

  Connections {
    target: Mpris.players
    function onValuesChanged() { root.refreshPlayers() }
  }

  Instantiator {
    model: root.playerList
    delegate: Connections {
      required property var modelData
      target: modelData
      function onIsPlayingChanged() { Qt.callLater(root.syncPlayers) }
      function onPositionChanged() { Qt.callLater(root.syncPlayers) }
      function onLengthChanged() { Qt.callLater(root.syncPlayers) }
      function onCanGoNextChanged() { Qt.callLater(root.syncPlayers) }
      function onCanGoPreviousChanged() { Qt.callLater(root.syncPlayers) }
      function onDesktopEntryChanged() { Qt.callLater(root.syncPlayers) }
      function onIdentityChanged() { Qt.callLater(root.syncPlayers) }
      function onPositionSupportedChanged() { Qt.callLater(root.syncPlayers) }
      function onLengthSupportedChanged() { Qt.callLater(root.syncPlayers) }
      function onPostTrackChanged() { Qt.callLater(root.syncPlayers) }
    }
  }

  function syncPlayers() {
    var live = {}
    var records = []
    for (var i = 0; i < playerList.length; i++) {
      var p = playerList[i]
      live[p.dbusName] = p
      records.push({
        bus: p.dbusName,
        desktop_entry: p.desktopEntry || "",
        identity: p.identity || "",
        playing: p.isPlaying,
        progress: p.positionSupported && p.lengthSupported ? Media.progress(p.position, p.length) : null,
        can_next: p.canGoNext,
        can_previous: p.canGoPrevious,
      })
    }
    livePlayers = live
    anyPlaying = records.some(function(r) { return r.playing })
    if (State.setPlayers(engineState, records)) recompute()
  }

  // Position is the one property players do not signal: re-read it once a
  // second, and only while something plays.
  Timer {
    interval: 1000
    repeat: true
    running: root.anyPlaying && root.wantMedia
    onTriggered: {
      for (var bus in root.livePlayers) {
        var p = root.livePlayers[bus]
        if (p && p.isPlaying) p.positionChanged()
      }
    }
  }

  // Title and artist, read from the live player when a menu opens and kept
  // nowhere.
  function liveNowPlaying(bus) {
    var p = livePlayers[bus]
    if (!p) return null
    return {
      title: p.trackTitle || "", artist: p.trackArtist || "", identity: p.identity || "",
      playing: p.isPlaying, can_next: p.canGoNext, can_previous: p.canGoPrevious, bus: bus,
    }
  }

  // ── screen recording ───────────────────────────────────────────────────
  // Omarchy keeps a marker file in the runtime directory while it records;
  // any change there leads to one `--status` check (exit 0: recording).
  readonly property string runtimeDir: Quickshell.env("XDG_RUNTIME_DIR")
  property bool statusRunning: false
  property bool statusDirty: false

  FolderListModel {
    folder: root.runtimeDir !== "" ? root.fileUrl(root.runtimeDir) : "file:///nonexistent-omarchy-dock"
    nameFilters: ["omarchy-screenrecord-*"]
    showDirs: false
    showHidden: true
    onCountChanged: statusDebounce.restart()
    onStatusChanged: statusDebounce.restart()
  }

  Timer {
    id: statusDebounce
    interval: 200
    onTriggered: root.checkRecording()
  }

  function checkRecording() {
    if (statusRunning) { statusDirty = true; return }
    statusRunning = true
    statusDirty = false
    runTool(["omarchy-capture-screenrecording", "--status"], null, function(code) {
      root.statusRunning = false
      if (State.setRecording(root.engineState, Recording.recordingFromStatus(code))) root.recompute()
      if (root.statusDirty) root.checkRecording()
    }, 10000)
  }

  // ── removable drives ───────────────────────────────────────────────────
  readonly property bool wantDrives: cfg.items.show_drives
  property bool probeRunning: false
  property bool probeDirty: false
  property var probeWaiters: []
  property string drivesJson: "[]"

  onWantDrivesChanged: {
    if (wantDrives) { driveMonitor.running = true; driveDebounce.restart(); return }
    // Whoever waits for a probe must still release its busy guard.
    var dropped = probeWaiters
    probeWaiters = []
    for (var w = 0; w < dropped.length; w++) dropped[w](null)
    driveMonitor.running = false
    drivesJson = "[]"
    State.setDrives(engineState, [])
    recompute()
  }

  // gio prints a line whenever a drive, volume or mount appears, changes or
  // goes; each burst of them leads to one fresh look.
  Process {
    id: driveMonitor
    command: ["setpriv", "--pdeathsig", "SIGKILL", "gio", "mount", "-o"]
    // Started and restarted by hand (onWantDrivesChanged, driveRestart).
    property bool began: false
    onStarted: began = true
    // Never started: no exit is reported (as for iconCheck).
    onRunningChanged: {
      if (running) return
      var ran = began
      began = false
      if (!ran && root.wantDrives) driveRestart.start()
    }
    onExited: if (root.wantDrives) driveRestart.start()
    stdout: SplitParser { onRead: function(line) { if (root.wantDrives) driveDebounce.restart() } }
  }

  // The monitor ended by itself: start it again, at most once in 2 s.
  Timer {
    id: driveRestart
    interval: 2000
    onTriggered: if (root.wantDrives && !driveMonitor.running) driveMonitor.running = true
  }

  Timer {
    id: driveDebounce
    interval: 300
    onTriggered: root.probeDrives(null)
  }

  // One probe at a time; a request made meanwhile runs once more after it.
  // `then` runs when a probe that started after this call has finished.
  function probeDrives(then) {
    if (then) probeWaiters.push(then)
    if (probeRunning) { probeDirty = true; return }
    probeRunning = true
    probeDirty = false
    var waiting = probeWaiters
    probeWaiters = []
    runTool([binDir + "/drives-probe"], null, function(code, out) {
      root.probeRunning = false
      // Whether the list now is this probe's: an eject acts only on that.
      var fresh = false
      if (code === 0 && root.wantDrives) {
        try {
          var parsed = Drives.parseProbe(out)
          var gio = Drives.parseGioMount(parsed.gio)
          var volumes = Drives.volumeInfos(gio, parsed).concat(Drives.looseMounts(gio, parsed))
          var drives = Drives.group(volumes, function(n) { return Quickshell.hasThemeIcon(n) })
          var json = JSON.stringify(drives)
          if (json !== root.drivesJson) {
            root.drivesJson = json
            State.setDrives(root.engineState, drives)
            root.recompute()
            if (root.debug) console.log("omarchy-dock-qml: " + drives.length + " drives")
          }
          fresh = true
        } catch (e) {
          console.warn("omarchy-dock-qml: drive probe unreadable, keeping the last list: " + e)
        }
      } else if (root.debug) {
        console.log("omarchy-dock-qml: drive probe ended with " + code)
      }
      for (var i = 0; i < waiting.length; i++) waiting[i](root.wantDrives ? fresh : null)
      if (root.probeDirty || root.probeWaiters.length > 0) root.probeDrives(null)
    }, 10000)
  }

  // The drive and partition behind a partition id, from the current list.
  function findPartition(id) {
    var drives = engineState.drives
    for (var i = 0; i < drives.length; i++)
      for (var j = 0; j < drives[i].partitions.length; j++)
        if (drives[i].partitions[j].id === id) return { drive: drives[i], part: drives[i].partitions[j] }
    return null
  }

  function findDrive(id) {
    var drives = engineState.drives
    for (var i = 0; i < drives.length; i++) if (drives[i].id === id) return drives[i]
    return null
  }

  property var driveBusy: Drives.newBusy()

  function failed(verb, name, err) {
    var why = Drives.gioError(err)
    // A cancelled or dismissed prompt is not a failure to report.
    if (why === null) return
    sendNotice("", "Couldn't " + verb + " " + name, why)
  }

  // Opens a mount root: a local path as it is; a location such as mtp://
  // through the local (gvfs FUSE) path gio names for it, else through gio.
  function openRoot(location, then) {
    if (location.charAt(0) === "/") { Quickshell.execDetached(Desktop.appArgv(["xdg-open", location])); then(); return }
    // Only the type: gio then prints no names, which a device chooses.
    runTool(["gio", "info", "-a", "standard::type", location], null, function(code, out) {
      var local = code === 0 ? Drives.localPathFromGioInfo(out, root.runtimeDir) : null
      if (local !== null) Quickshell.execDetached(Desktop.appArgv(["xdg-open", local]))
      else Quickshell.execDetached(Desktop.appArgv(["gio", "open", location]))
      then()
    }, 15000)
  }

  // Opens what a click on a drive means: its mount root, mounting it first
  // when it is not mounted. There is no password dialog here: a failure (an
  // encrypted drive, say) is reported as a notification.
  function driveOpen(id) {
    var found = findPartition(id)
    if (found === null || !Drives.begin(driveBusy, id)) return
    var name = found.part.name
    var done = function() { Drives.end(root.driveBusy, id) }
    if (found.part.mounted && found.part.root) {
      openRoot(found.part.root, done)
      return
    }
    var target = found.part.device ? ["-d", found.part.device]
      : found.part.activation_root ? [found.part.activation_root] : null
    if (target === null) { failed("open", name, "nothing to mount it from"); done(); return }
    runTool(["gio", "mount"].concat(target), null, function(code, out, err) {
      if (code !== 0) { root.failed("open", name, err); done(); return }
      root.probeDrives(function(ok) {
        // null: drives were turned off meanwhile; just let go.
        if (ok === null) { done(); return }
        var again = root.findPartition(id)
        if (again !== null && again.part.root) root.openRoot(again.part.root, done)
        else { root.failed("open", name, "it did not mount"); done() }
      })
    }, 60000)
  }

  // Runs argv steps one after another, stopping at the first that fails.
  function runSteps(steps, done) {
    if (steps.length === 0) { done(true, ""); return }
    runTool(steps[0], null, function(code, out, err) {
      if (code !== 0) { done(false, err); return }
      root.runSteps(steps.slice(1), done)
    }, 60000)
  }

  // Eject the whole device, or unmount what is mounted when it cannot eject
  // (src/drives.rs eject). The drives are probed again first, and the steps
  // come from that probe: the kernel must still list the same media (its
  // diskseq) as a removable disk, with each mount root mounted from it.
  function driveEject(id) {
    var seen = findDrive(id)
    if (seen === null || !(seen.can_eject || seen.can_unmount) || !Drives.begin(driveBusy, id)) return
    var done = function() { Drives.end(root.driveBusy, id) }
    probeDrives(function(fresh) {
      // null: drives were turned off meanwhile; just let go.
      if (fresh === null) { done(); return }
      var drive = fresh ? root.findDrive(id) : null
      var why = fresh ? Drives.ejectCheck(seen, drive) : "its state could not be read"
      if (why !== null) { done(); root.failed("eject", seen.name, why); return }
      root.runSteps(Drives.ejectSteps(drive), function(ok, err) {
        done()
        if (ok) root.sendNotice(drive.glyph, "Safe to remove " + drive.name, "")
        else root.failed("eject", drive.name, err)
        root.probeDrives(null)
      })
    })
  }

  // ── commands that go through the file manager and the Trash ─────────────
  function trashEmpty() {
    runTool([binDir + "/trash", "empty"], trashEnv(), function(code, out, err) {
      root.recheckTrash()
      var m = /^deleted (\d+) kept (\d+)(?: mounted (\d+))?/.exec(String(out).trim())
      if (code === 0 && m) {
        var notice = Stacks.trashNotice(Number(m[1]), Number(m[2]), Number(m[3] || 0))
        root.sendNotice(State.GLYPH_TRASH_EMPTY, notice.headline, notice.body)
      } else {
        root.sendNotice("", "Couldn't empty the Trash", root.firstLine(err))
      }
    }, 0)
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
  property int windowCount: 0
  function afterSnapshot() {
    var windows = engineState.clients.length
    if (appGrid.opened && AppGridEngine.lastWindowGone(windowCount, windows)) appGrid.close()
    windowCount = windows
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
      Attention.quiet(State.hasFullscreen(engineState), State.screensaverShowing(engineState), engineState.recording))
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
    root.configLoaded = true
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
      State.setHome(engineState, home)
      State.setTrashDir(engineState, trashFilesDir)
      State.setEntries(engineState, inputs.entries, inputs.scanned)
      State.setClients(engineState, inputs.clients)
      State.setMonitors(engineState, inputs.monitors)
      State.setWorkspaces(engineState, inputs.workspaces)
      State.setFocused(engineState, inputs.focused)
      var next = State.items(engineState, cfg)
      // Looking at an app reads its notifications.
      if (State.clearSeen(engineState, next)) next = State.items(engineState, cfg)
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

  onCfgChanged: { recompute(); swapDebounce.restart() }

  Inputs {
    id: inputs
    dataDirs: root.dataDirs
    onChanged: root.recompute()
    onSnapshot: root.afterSnapshot()
    onFocusEvent: function(address) { root.handleFocusEvent(address) }
    onUrgentEvent: function(address) { root.handleUrgentEvent(address) }
  }

  UserFile {
    dock: root
    path: root.configPath
    onLoaded: function(text) { root.applyConfig(text) }
    onMissing: root.applyConfig(null)
    onFailed: function(why) { console.warn("omarchy-dock-qml: cannot read " + root.configPath + ": " + why) }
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
  Component.onCompleted: {
    borderSize.running = true
    syncTray()
    noticeMonitor.running = wantBadges
    refreshPlayers()
    checkRecording()
    if (wantDrives) { driveMonitor.running = true; driveDebounce.restart() }
    repointTrash()
    if (debug) listDir(trashFilesDir, function() {})
  }
  Connections {
    target: Hyprland
    function onRawEvent(event) {
      if (event.name === "configreloaded" && !borderSize.running) borderSize.running = true
      if (event.name === "openlayer" && event.data === "berth" && !berthCheck.running) berthCheck.running = true
      if (appGrid.opened && AppGridEngine.closesGrid(event.name, event.data)) appGrid.close()
    }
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

  // ── the settings panel ─────────────────────────────────────────────────
  // One at a time, on the focused monitor: two panels editing one file could
  // disagree (src/ui/settings.rs open_window).
  property var settingsScreen: null

  function focusedScreen() {
    var monitor = Hyprland.focusedMonitor
    var name = monitor ? String(monitor.name || "") : ""
    var screens = Quickshell.screens
    for (var i = 0; i < screens.length; i++) if (screens[i].name === name) return screens[i]
    return screens.length > 0 ? screens[0] : null
  }

  // Opens the panel, or brings the open one to the focused monitor and gives
  // it the keyboard again.
  function openSettings() {
    var screen = focusedScreen()
    if (screen === null) return
    settingsScreen = screen
    if (settingsLoader.active && settingsLoader.item) settingsLoader.item.raise()
    else settingsLoader.active = true
  }

  function closeSettings() { settingsLoader.active = false }

  // How far the dock on a screen reaches in from its edge; 0 when that
  // screen has none.
  function dockExtent(screen) {
    if (!screen) return 0
    var list = docks.instances
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].screen && list[i].screen.name === screen.name) return list[i].depthPx + devOffset
    }
    return 0
  }

  // A monitor unplugged under the open panel: it moves to the focused one.
  Connections {
    target: Quickshell
    function onScreensChanged() {
      if (!settingsLoader.active || Quickshell.screens.indexOf(root.settingsScreen) >= 0) return
      // After the removed output has finished closing (as the shell's
      // OverlayWindow does).
      Qt.callLater(function() {
        if (!settingsLoader.active || Quickshell.screens.indexOf(root.settingsScreen) >= 0) return
        var screen = root.focusedScreen()
        if (screen === null) root.closeSettings()
        else root.settingsScreen = screen
      })
    }
  }

  LazyLoader {
    id: settingsLoader
    active: false
    SettingsPanel {
      dock: root
      screen: root.settingsScreen
    }
  }

  // ── shell commands ─────────────────────────────────────────────────────
  // `omarchy-shell omarchy-dock <verb> [arg]` (Ipc.VERBS): the
  // omarchy-dockctl verbs a plugin keeps (src/app.rs on_control). Each
  // answers "" when done, else a short reason; a bad argument does nothing.

  // The dock on the focused monitor, else the first; null with none.
  function focusedSurface() {
    var list = docks.instances
    var m = State.focusedMonitor(engineState)
    var first = null
    for (var i = 0; i < list.length; i++) {
      var d = list[i]
      if (!d || !d.screen) continue
      if (first === null) first = d
      if (m !== null && d.screen.name === m.name) return d
    }
    return first
  }

  // The n-th app, from 1, exactly as a left-click on it: through its tile,
  // so it pulses like a click.
  function commandActivate(arg) {
    var index = Ipc.activateIndex(arg)
    if (index === null) return "bad argument"
    var item = State.nthApp(dockItems, index)
    if (item === null) return "no such app"
    var surface = focusedSurface()
    var slot = surface === null ? -1 : surface.slotIndexOf(item.key)
    if (slot >= 0) {
      surface.activate(slot)
    } else {
      // No tile for it right now: the click's command alone, as Rust sends it.
      var cmd = Commands.forClick(item)
      // Its menu needs a tile to open from.
      if (cmd !== null && cmd.kind === "window_menu") return "no launcher"
      if (cmd !== null) runCommand(cmd)
    }
    return ""
  }

  function commandMinimize() {
    var c = State.focusedClient(engineState)
    if (c === null || State.isMinimizedClient(c)) return "no window"
    runCommand(Commands.minimizeCommand(c.address, State.windowMetaOf(c)))
    return ""
  }

  function commandRestore() {
    var c = State.lastMinimizedClient(engineState)
    if (c === null) return "nothing minimized"
    runCommand(Commands.restoreCommand(c.address, State.windowMetaOf(c)))
    return ""
  }

  // Every minimized window home (else to the current workspace), without
  // going there with them.
  function commandRestoreAll() {
    var m = State.focusedMonitor(engineState)
    var current = m !== null && m.active_workspace ? String(m.active_workspace.name) : "1"
    var list = State.minimizedClients(engineState)
    for (var i = 0; i < list.length; i++)
      runCommand(Commands.sendHomeCommand(list[i].address, State.windowMetaOf(list[i]), current))
    return ""
  }

  // Shows or hides every dock until auto-hide next decides.
  // Held while the dock-app chord is (the keys block binds its press and
  // release): every dock shows itself and the number each app answers to.
  function commandNumbers(on) {
    var list = docks.instances
    for (var i = 0; i < list.length; i++) if (list[i]) list[i].setNumbers(on)
    return ""
  }

  function commandSetHidden(hidden) {
    var list = docks.instances
    for (var i = 0; i < list.length; i++) if (list[i]) list[i].setHidden(hidden)
    return ""
  }

  // Only the verbs: the shell's fast path answers every function declared
  // here.
  ShellIpc {
    target: "omarchy-dock"

    function activate(n: string): string { return root.commandActivate(n) }
    function minimize(): string { return root.commandMinimize() }
    function restore(): string { return root.commandRestore() }
    function restoreAll(): string { return root.commandRestoreAll() }
    function reveal(): string { return root.commandSetHidden(false) }
    function hide(): string { return root.commandSetHidden(true) }
    function toggleAutohide(): string { root.toggleAutohide(); return "" }
    function settings(): string { root.openSettings(); return "" }
    function apps(): string { root.toggleApps(); return "" }
    function showNumbers(): string { return root.commandNumbers(true) }
    function hideNumbers(): string { return root.commandNumbers(false) }
  }

  // ── the app grid ───────────────────────────────────────────────────────

  readonly property var appInputs: inputs

  // The grid and the Omarchy menu never stand over each other.
  function toggleApps() {
    if (appGrid.opened) { appGrid.close(); return }
    run(Omarchy.HIDE_MENU)
    appGrid.open()
  }

  function launchEntry(entry) { runCommand({ kind: "launch", command: Desktop.entryCommand(entry) }) }
  function isPinned(id) { return cfg.items.pinned.indexOf(id) >= 0 }
  function setPinned(id, on) { runCommand({ kind: "set_pinned", key: id, pinned: on }) }

  // An app dragged out of the grid: the dock on the grid's screen opens a gap
  // where it would go, and pins it there when it is let go over the dock.
  function dockOn(screen) {
    var list = docks.instances
    for (var i = 0; i < list.length; i++) if (list[i] && screen && list[i].screen && list[i].screen.name === screen.name) return list[i]
    return null
  }
  function moveExternalDrag(screen, x, y) {
    var list = docks.instances
    for (var i = 0; i < list.length; i++) if (list[i] && list[i] !== dockOn(screen)) list[i].externalDragEnd()
    var d = dockOn(screen)
    if (d) d.externalDragMove(x, y)
  }
  function dropExternalDrag(screen, x, y, id) {
    var d = dockOn(screen)
    if (d) d.externalDrop(x, y, id)
  }
  function endExternalDrag() {
    var list = docks.instances
    for (var i = 0; i < list.length; i++) if (list[i]) list[i].externalDragEnd()
  }

  AppGrid {
    id: appGrid
    dock: root
  }

  // One dock per chosen screen.
  Variants {
    id: docks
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
      // 0 = found, 1 = not found; 2 and up (a bad call, pgrep missing) say
      // nothing, so the swap keeps waiting rather than assume no berth.
      if (code !== 0 && code !== 1) return
      var running = code === 0
      if (running !== root.berthRunning)
        console.log(running ? "omarchy-dock-qml: berth is running; " + (root.allowBesideBerth ? "the bar swap waits" : "staying hidden")
                            : "omarchy-dock-qml: berth is not running; showing")
      root.berthRunning = running
      root.berthChecked = true
    }
  }
  // berth is also looked for the moment it opens its layer (onRawEvent); the
  // timer is for what that cannot tell: berth already running, or gone again.
  Timer {
    interval: Swap.berthCheckMs(root.berthChecked, root.berthRunning)
    repeat: true
    running: true
    triggeredOnStart: true
    onTriggered: if (!berthCheck.running) berthCheck.running = true
  }

  // ── the bar swap ───────────────────────────────────────────────────────
  // dock.replace_omarchy_dock and workspaces.hide_bar_workspaces
  // (src/bar_widgets.rs). Never while berth runs, and never before the first
  // look for berth has answered.
  property var swapState: Swap.newSwap()
  property string giveBackWidgetText: ""

  onBerthCheckedChanged: { swapDebounce.restart(); checkWelcome() }
  onConfigLoadedChanged: swapDebounce.restart()
  onBerthRunningChanged: { swapGate(); swapDebounce.restart(); checkWelcome() }

  Timer {
    id: swapDebounce
    interval: 300
    repeat: false
    onTriggered: root.syncSwap()
  }

  function swapGate() {
    swapState.calls = shellCalls
    swapState.berthChecked = berthChecked
    swapState.berthRunning = berthRunning
    swapState.configLoaded = configLoaded
  }

  function syncSwap() {
    swapGate()
    var real = swapEffects()
    var fx = shellCalls ? real : Swap.dryEffects(real)
    Swap.requestSync(swapState, fx, Swap.swapWanted(cfg), function(n) {
      root.sendNotice("", n.headline, n.body)
    }, function() { root.rememberGiveBack(real) })
  }

  // The give-back commands for the records now on disk, for when the
  // service is destroyed (the plugin disabled, or the shell exiting).
  function rememberGiveBack(fx) {
    fx.readRecord(Swap.WIDGET_RECORD, function(e1, widgetText) {
      fx.readRecord(Swap.PLUGIN_RECORD, function(e2, pluginText) {
        if (e1 || e2) return
        root.giveBackWidgetText = widgetText || ""
      })
    })
  }

  Component {
    id: afterComponent
    Timer {
      property var fn: null
      repeat: false
      running: true
      onTriggered: { var f = fn; fn = null; destroy(); if (f) f() }
    }
  }

  // The effects the planners run on: the helpers, omarchy-shell, a Timer.
  function swapEffects() {
    var helper = binDir + "/swaphelper"
    function busyRetry(start, cb) {
      var tries = 0
      function go() {
        start(function(code, out, err) {
          if (code === 4 && ++tries < 3) return go()
          cb(code, out, err)
        })
      }
      go()
    }
    function reason(code, err, what) {
      return firstLine(err).replace(/^omarchy-shell: /, "") || (what + (code === -1 ? " timed out" : " failed"))
    }
    return {
      view: function(cb) {
        runTool([helper, "view"], null, function(code, out, err) {
          if (code !== 0) return cb(reason(code, err, "reading shell.json"), null)
          var t = String(out).trim()
          if (t === "none") return cb(null, null)
          var v = null
          try { v = JSON.parse(t) } catch (e) { return cb("reading shell.json: unreadable answer", null) }
          cb(null, v)
        }, 15000)
      },
      // Exit 4 = the swap lock stayed taken (a give-back is running): try
      // again, up to three times, before it counts as a failure.
      readRecord: function(name, cb) {
        busyRetry(function(done) { runTool([helper, "record", "read", name], null, done, 15000) }, function(code, out, err) {
          if (code !== 0) return cb(reason(code, err, "reading " + name), null)
          var t = String(out)
          cb(null, t === "none\n" ? null : t)
        })
      },
      writeRecord: function(name, text, cb) {
        busyRetry(function(done) { runTool([helper, "record", "write", name], null, done, 15000, text) }, function(code, out, err) {
          cb(code === 0 ? null : reason(code, err, "writing " + name))
        })
      },
      deleteRecord: function(name, cb) {
        busyRetry(function(done) { runTool([helper, "record", "delete", name], null, done, 15000) }, function(code, out, err) {
          cb(code === 0 ? null : reason(code, err, "deleting " + name))
        })
      },
      call: function(args, cb) {
        runTool(["omarchy-shell"].concat(args), { OMARCHY_SHELL_IPC_TIMEOUT: "10s" }, function(code, out, err) {
          if (code !== 0) return cb(reason(code, err, "omarchy-shell"), null)
          cb(null, String(out).trim())
        }, 15000)
      },
      after: function(ms, fn) { afterComponent.createObject(root, { interval: ms, fn: fn }) },
      log: function(msg) { console.log("omarchy-dock-qml: swap: " + msg) }
    }
  }

  // The plugin is disabled or the shell exits: this service goes, and what
  // the swap changed is given back by processes that outlive it.
  Component.onDestruction: {
    // Always, even before the first sync settled: giveback itself does
    // nothing without our record, and nothing while berth runs.
    if (shellCalls) {
      var argvs = Swap.exitArgvs(binDir, giveBackWidgetText, swapState.lastView)
      for (var i = 0; i < argvs.length; i++) Quickshell.execDetached(argvs[i])
    }
  }
}
