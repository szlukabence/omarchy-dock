import Quickshell.Io

// A process that says once, after each run, that the run is over. Quickshell
// reports no exit for a process that could not be started (no memory for
// another one, say): `running` just turns false again, so whoever waits for
// the exit alone waits for ever.
Process {
  id: helper

  // ran: whether it was started at all; code: how it exited, -1 when it never
  // ran; ranMs: for how long. What it printed has arrived by then.
  signal ended(bool ran, int code, double ranMs)

  property bool began: false
  property int exitCode: -1
  property double startedAt: 0

  onStarted: { began = true; startedAt = Date.now() }
  onExited: function(code) { exitCode = code }
  // The last signal of every run, after started and exited.
  onRunningChanged: {
    if (running) return
    var ran = began
    var code = ran ? exitCode : -1
    began = false
    exitCode = -1
    ended(ran, code, ran ? Date.now() - startedAt : 0)
  }
}
