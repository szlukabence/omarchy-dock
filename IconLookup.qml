import QtQuick
import Quickshell
import Quickshell.Io
import "engine/icons.js" as Icons
import "engine/retry.js" as Retry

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
Item {
  id: root

  required property string binDir
  property string iconTheme: ""
  property var iconPaths: []
  property var dataDirs: []
  property real iconSize: 48
  // The icons the tray items have now: their copies are kept.
  property var trayIcons: []

  // What each icon came to, by key: its URL, "" for none (yet).
  property var cache: ({})
  property int revision: 0
  // Lookups to do, one at a time, and the one under way.
  property var queue: []
  property var job: null
  // Tray icons whose lookup is done, longest unused first, and their copies
  // by key.
  property var trayOrder: []
  property var trayCopies: ({})
  property double trimmedAt: 0

  function iconFor(name) {
    revision
    var key = name + "\u0000" + iconTheme
    if (cache[key] !== undefined) return cache[key]
    cache[key] = ""
    ask({ key: key, name: name, first: iconTheme ? "themed" : "system" })
    return ""
  }

  function trayKey(icon) { return "\u0001tray\u0000" + icon }

  // A tray item's icon: theme names and the item's own pixmaps as they are,
  // local files staged (Icons.trayIconRequest). "" while staging, and when
  // nothing usable is left (trayIconMissing: the tray draws its glyph).
  function trayIconFor(icon) {
    revision
    var req = Icons.trayIconRequest(icon)
    if (req.kind === "direct") return req.url
    if (req.kind === "none") return ""
    var key = trayKey(icon)
    var have = cache[key]
    if (have !== undefined) { trayUsed(icon); return have === null ? "" : have }
    cache[key] = null
    ask({ key: key, icon: icon, name: req.theme, candidates: req.candidates, first: "traytheme" })
    return ""
  }

  function trayUsed(icon) {
    var at = trayOrder.indexOf(icon)
    if (at >= 0 && at < trayOrder.length - 1) trayOrder.push(trayOrder.splice(at, 1)[0])
  }

  function trayIconMissing(icon) {
    revision
    var req = Icons.trayIconRequest(icon)
    if (req.kind === "direct") return false
    if (req.kind === "none") return true
    return cache[trayKey(icon)] === ""
  }

  // A lookup from its first step on. round: how many came before it.
  function ask(lookup) {
    lookup.step = lookup.first
    lookup.round = lookup.round || 0
    lookup.unsure = false
    queue.push(lookup)
    Qt.callLater(next)
  }

  function fileUrl(path) {
    return "file://" + String(path).split("/").map(encodeURIComponent).join("/")
  }

  function settle(done, url) {
    var now = Object.assign({}, cache)
    now[done.key] = url
    cache = now
    revision++
    job = null
    // Some step got no answer, so this may not be the right icon: it does for
    // now, and the lookup is made again later.
    if (done.unsure && done.round < Icons.LOOK_AGAIN) {
      later.jobs.push({ key: done.key, icon: done.icon, name: done.name, candidates: done.candidates, first: done.first, round: done.round + 1 })
      later.start()
    }
    if (done.icon !== undefined && trayOrder.indexOf(done.icon) < 0) trayOrder.push(done.icon)
    trimTray()
    Qt.callLater(next)
  }

  property int againMs: Retry.SLOW_MS
  Timer {
    id: later
    property var jobs: []
    interval: root.againMs
    onTriggered: {
      var due = jobs
      jobs = []
      // One forgotten meanwhile (trimTray) is asked for anew if it returns.
      for (var i = 0; i < due.length; i++) if (root.cache[due[i].key] !== undefined) root.ask(due[i])
    }
  }

  // Forgets old tray icons when there are too many, and has their copies
  // deleted: before any other lookup, which could be given one of them.
  function trimTray() {
    var gone = Icons.staleTray(trayOrder, trayIcons, Date.now() - trimmedAt)
    if (gone.length === 0) return
    trimmedAt = Date.now()
    var now = Object.assign({}, cache)
    var copies = []
    for (var i = 0; i < gone.length; i++) {
      var key = trayKey(gone[i])
      if (trayCopies[key]) copies.push(trayCopies[key])
      delete trayCopies[key]
      delete now[key]
    }
    // A copy that another icon came to as well stays.
    var used = Object.keys(now).map(function(k) { return now[k] })
    copies = copies.filter(function(c) { return used.indexOf(root.fileUrl(c)) < 0 })
    trayOrder = trayOrder.filter(function(icon) { return gone.indexOf(icon) < 0 })
    cache = now
    if (copies.length > 0) queue.unshift({ step: "forget", copies: copies })
  }

  // Runs one lookup step; the steps that need the file system ask a helper
  // for the first of the candidate files that is usable.
  function next() {
    if (job !== null || queue.length === 0) return
    var todo = queue.shift()
    for (;;) {
      if (todo.step === "forget") {
        todo.step = "forgotten"
        stage(todo, ["--forget"].concat(todo.copies))
        return
      } else if (todo.step === "forgotten") {
        if (queue.length === 0) return
        todo = queue.shift()
      } else if (todo.step === "traytheme") {
        todo.step = "trayfiles"
        var named = Icons.themeIconName(todo.name) ? Quickshell.iconPath(todo.name, true) : ""
        if (named) { settle(todo, named); return }
      } else if (todo.step === "trayfiles") {
        todo.step = "trayfailed"
        stage(todo, todo.candidates)
        return
      } else if (todo.step === "trayfailed") {
        settle(todo, "")
        return
      } else if (todo.step === "themed") {
        todo.step = "system"
        var themed = Icons.themedIconPaths(todo.name, iconTheme, dataDirs, iconSize)
        if (themed.length > 0) { stage(todo, themed); return }
      } else if (todo.step === "system") {
        todo.step = "files"
        // Only a plain name: Qt opens what a name like ../x resolves to.
        var sys = Icons.themeIconName(todo.name) ? Quickshell.iconPath(todo.name, true) : ""
        if (sys) { settle(todo, sys); return }
      } else if (todo.step === "files") {
        todo.step = "generic"
        var files = Icons.fallbackIconPaths(todo.name, iconPaths, dataDirs)
        if (files.length > 0) { stage(todo, files); return }
      } else {
        settle(todo, Quickshell.iconPath("application-x-executable", true))
        return
      }
    }
  }

  // The first usable candidate, staged by bin/iconstage (which prints the
  // copy's path). The helper bounds each read; the outer limit keeps one
  // stuck lookup from holding up the icons queued behind it.
  function stage(todo, args) {
    job = todo
    misses = 0
    helper.command = ["timeout", "-k", "2", "10", binDir + "/iconstage"].concat(args)
    helper.running = true
  }

  // Starts in a row that failed: the same files are tried again a few times
  // before the lookup moves on.
  property int misses: 0
  Timer { id: startAgain; onTriggered: helper.running = true }

  Helper {
    id: helper
    stdout: StdioCollector { id: printed }
    onEnded: function(ran, code) {
      var wait = ran ? null : Retry.delay(++root.misses)
      if (wait !== null) { startAgain.interval = wait; startAgain.restart(); return }
      var todo = root.job
      var end = Icons.lookupEnd(ran, code, printed.text)
      if (end === "found") {
        if (todo.icon !== undefined) root.trayCopies[todo.key] = printed.text
        root.settle(todo, root.fileUrl(printed.text))
        return
      }
      // Nothing usable among these files: on with the job's next step.
      if (end === "unsure") todo.unsure = true
      root.job = null
      root.queue.unshift(todo)
      Qt.callLater(root.next)
    }
  }
}
