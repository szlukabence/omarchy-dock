.pragma library

// The order commands run in: one process at a time, each job started when
// the one before has finished. Pure bookkeeping; the Process objects are
// QML's, and only a job's integer `seq` crosses to them (a JS object passed
// through a QML property is copied, so identity would be lost).
//
// Queue {pending: [job], active: job|null, seq}
// Job   {seq, argv, done, code, text, exited, streamed}

function newQueue() { return { pending: [], active: null, seq: 0 } }

function enqueue(q, argv, done) {
  q.seq++
  q.pending.push({ seq: q.seq, argv: argv, done: done, code: -1, text: "", exited: false, streamed: false })
  return q.seq
}

// Makes the next pending job the active one, when none is.
function start(q) {
  if (q.active !== null || q.pending.length === 0) return null
  q.active = q.pending.shift()
  return q.active
}

// Ends the active job if it is `seq`: {job, next} with the job that was
// started in its place, or null for a stale seq.
function finish(q, seq, code, text) {
  if (q.active === null || q.active.seq !== seq) return null
  var job = q.active
  if (code !== undefined) job.code = code
  if (text !== undefined) job.text = text
  q.active = null
  return { job: job, next: start(q) }
}

function settle(q, job) {
  return job.exited && job.streamed ? finish(q, job.seq) : null
}

// The job is over once it has both exited and delivered its output.
function stdout(q, seq, text) {
  if (q.active === null || q.active.seq !== seq) return null
  q.active.text = text
  q.active.streamed = true
  return settle(q, q.active)
}

function exited(q, seq, code) {
  if (q.active === null || q.active.seq !== seq) return null
  q.active.code = code
  q.active.exited = true
  return settle(q, q.active)
}

// The process stopped without reporting an exit.
function stopped(q, seq) {
  if (q.active === null || q.active.seq !== seq) return null
  return finish(q, seq, q.active.exited ? q.active.code : -1)
}

// Gives up on the active job (it never finished).
function abandon(q) {
  if (q.active === null) return null
  return finish(q, q.active.seq, -1, "")
}
