import QtQuick
import Quickshell.Io
import "engine/retry.js" as Retry
import "engine/configedit.js" as ConfigEdit

// Runs programs that must say how they ended, each on its own and with a time
// limit.
Item {
  id: root

  property int seq: 0
  property var dones: ({})
  property var procs: ({})
  property var deadlines: ({})

  // done(code, stdout, stderr) is called once: code -1 when the program never
  // started, which is tried a few times (Retry), or was given up on. `input`,
  // when given, is written to its stdin and stdin is closed. limitMs 0: no
  // limit (the Trash helper is never killed midway).
  function run(argv, env, done, limitMs, input) {
    var n = ++seq
    dones[n] = done
    var limit = limitMs === 0 ? 0 : (limitMs || 120000)
    if (limit > 0) deadlines[n] = Date.now() + limit
    var proc = toolComponent.createObject(root, { seq: n, command: argv, environment: env || {}, limitMs: limit,
      input: input === undefined || input === null ? "" : String(input) })
    procs[n] = proc
    clock.running = true
    proc.running = true
    return n
  }

  // Runs bin/replace (or any program) like run. A write or remove that is
  // stopped before it reports is settled (ConfigEdit.settleArgv), so done
  // gets what really happened to the file, never a guess. Code 5: the change
  // did not finish (the settle was stopped too, or bin/replace kept another
  // program's version beside the file); the message says which.
  function replace(argv, done, limitMs, input) {
    run(argv, null, function(code, out, err) {
      var again = ConfigEdit.reported(code) ? null : ConfigEdit.settleArgv(argv)
      if (again === null) { done(code, out, err); return }
      root.run(again, null, function(scode, sout, serr) {
        if (ConfigEdit.reported(scode)) done(scode, sout, serr)
        else done(5, "", "it was stopped midway; the dock finishes or undoes it the next time it edits " + argv[2])
      }, limitMs, input)
    }, limitMs, input)
  }

  function finished(n, code, out, err) {
    var done = dones[n]
    if (done === undefined) return
    delete dones[n]
    delete deadlines[n]
    var proc = procs[n]
    delete procs[n]
    if (proc) proc.destroy(100)
    try { done(code, out, err) } catch (e) { console.warn("omarchy-dock-qml: tool step failed (" + e.name + ")") }
  }

  Component {
    id: toolComponent
    Helper {
      id: tool
      property int seq: 0
      property int limitMs: 0
      property int code: -1
      property bool exited: false
      property bool outDone: false
      property bool errDone: false
      property string outText: ""
      property string errText: ""
      // Text for stdin, written once when the process starts.
      property string input: ""
      // Starts in a row that failed.
      property int misses: 0
      stdinEnabled: input !== ""
      onStarted: if (input !== "") { write(input); stdinEnabled = false }
      function settle(force) {
        if (force || (exited && outDone && errDone)) root.finished(seq, exited ? code : -1, outText, errText)
      }
      stdout: StdioCollector { onStreamFinished: { tool.outText = text; tool.outDone = true; tool.settle(false) } }
      stderr: StdioCollector { onStreamFinished: { tool.errText = text; tool.errDone = true; tool.settle(false) } }
      readonly property Timer retry: Timer { onTriggered: tool.running = true }
      onEnded: function(ran, code) {
        if (ran) {
          tool.code = code
          tool.exited = true
          tool.settle(false)
          grace.add(tool.seq)
          return
        }
        // Never started: nothing was done, so it can be tried again, with
        // its whole time limit.
        var wait = Retry.delay(++misses)
        if (wait === null) { tool.settle(true); return }
        if (limitMs > 0) root.deadlines[seq] = Date.now() + wait + limitMs
        retry.interval = wait
        retry.restart()
      }
    }
  }

  // Gives a stopped tool half a second to deliver its output, then ends it.
  Timer {
    id: grace
    property var seqs: []
    interval: 500
    function add(n) { seqs.push(n); restart() }
    onTriggered: {
      var due = seqs
      seqs = []
      for (var i = 0; i < due.length; i++) {
        var proc = root.procs[due[i]]
        if (proc) proc.settle(true)
      }
    }
  }

  // Stops tools that outstay their limit.
  Timer {
    id: clock
    interval: 1000
    repeat: true
    onTriggered: {
      var now = Date.now()
      var live = 0
      for (var k in root.deadlines) {
        live++
        if (root.deadlines[k] < now) {
          var proc = root.procs[k]
          if (proc) proc.running = false
        }
      }
      if (live === 0) running = false
    }
  }
}
