import QtQuick
import Quickshell.Io
import "engine/readfile.js" as ReadFile
import "engine/retry.js" as Retry

// One of the user's files, read at start and again whenever it changes.
// FileView only watches: the read is bounded and happens in another process.
Item {
  id: root

  required property var dock
  property string path: ""

  signal loaded(string text)
  signal missing()
  signal failed(string why)

  property bool reading: false
  // It changed during a read: read once more after it.
  property bool again: false

  // No final answer: the file is asked for again until there is one, since
  // the dock runs on its defaults meanwhile.
  property var lastWhy: null
  property int retryMs: Retry.SLOW_MS
  // FileView cannot watch what is behind a symlink to nothing, and does not
  // look again by itself: once the file is there it is told to, and the file
  // is read after that, so no change falls between.
  property bool unreachable: false
  property bool rewatching: false
  Timer { id: askAgain; interval: root.retryMs; onTriggered: root.load() }

  function load() {
    askAgain.stop()
    if (path === "") return
    if (reading) { again = true; return }
    reading = true
    dock.runTool(ReadFile.readArgv(path), null, function(code, out, err) {
      root.reading = false
      if (code === ReadFile.UNREACHABLE) root.unreachable = true
      else if (root.unreachable && ReadFile.answered(code)) {
        root.unreachable = false
        root.rewatching = true
        root.rewatching = false
        root.again = true
      }
      if (root.again) { root.again = false; root.load(); return }
      var why = code === 0 || code === ReadFile.MISSING ? null : String(err).trim()
      // Said once, however often it is asked for.
      var said = why !== null && why === root.lastWhy
      root.lastWhy = why
      if (code === 0) root.loaded(out)
      else if (code === ReadFile.MISSING) root.missing()
      else {
        if (!said) root.failed(why)
        if (!ReadFile.answered(code)) askAgain.restart()
      }
    }, 15000)
  }

  FileView {
    path: root.rewatching ? "" : root.path
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: root.load()
  }

  property bool completed: false
  onPathChanged: if (completed) load()
  Component.onCompleted: { completed = true; load() }
}
