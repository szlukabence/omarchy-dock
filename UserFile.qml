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

  // The helper ended without an answer: the file is asked for again until
  // there is one, since the dock runs on its defaults meanwhile.
  property int retryMs: Retry.SLOW_MS
  Timer { id: askAgain; interval: root.retryMs; onTriggered: root.load() }

  function load() {
    askAgain.stop()
    if (path === "") return
    if (reading) { again = true; return }
    reading = true
    dock.runTool(ReadFile.readArgv(path), null, function(code, out, err) {
      root.reading = false
      if (root.again) { root.again = false; root.load(); return }
      if (code === 0) root.loaded(out)
      else if (code === ReadFile.MISSING) root.missing()
      else {
        root.failed(String(err).trim())
        if (!ReadFile.answered(code)) askAgain.restart()
      }
    }, 15000)
  }

  FileView {
    path: root.path
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: root.load()
  }

  property bool completed: false
  onPathChanged: if (completed) load()
  Component.onCompleted: { completed = true; load() }
}
