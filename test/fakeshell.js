// A fake shell, record store and clock for driving barwidgets.js planners.
// Not a test file. Time is virtual: `clock.run()` drains `after` callbacks
// and delayed shell saves in order.

const { loadEngine } = require("./harness")
const B = loadEngine("barwidgets.js")
const BAR_SECTIONS = ["left", "centerBegin", "center", "centerEnd", "right", "tray"]

function fakeShell(opts) {
  opts = opts || {}
  const state = {
    // Every section Omarchy's bar has (Util.barSections).
    layout: Object.fromEntries(BAR_SECTIONS.map(s => [s, (opts.layout && opts.layout[s] || []).slice()])),
    disabledPlugins: (opts.disabledPlugins || []).slice(),
  }
  const known = opts.known === undefined ? [B.OMARCHY_DOCK, "omarchy.bar"] : opts.known
  const reply = opts.reply || {}              // verb → answer text (default "ok")
  const saveDelayMs = opts.saveDelayMs || 0
  const records = new Map(Object.entries(opts.records || {}))
  const calls = []                            // args of every omarchy-shell call
  const events = []                           // every effect, in order
  const counts = { view: 0 }

  const queue = []
  const clock = {
    now: 0,
    run() {
      while (queue.length) {
        queue.sort((a, b) => a.at - b.at)
        const t = queue.shift()
        clock.now = Math.max(clock.now, t.at)
        t.fn()
      }
    },
  }
  const later = (ms, fn) => queue.push({ at: clock.now + ms, fn })

  function save(verb, args) {
    if (verb === "setPluginEnabled") {
      const [id, on] = [args[2], args[3] === "true"]
      state.disabledPlugins = state.disabledPlugins.filter(e => e !== id)
      if (!on) {
        for (const s of BAR_SECTIONS) state.layout[s] = state.layout[s].filter(e => e !== id)
        state.disabledPlugins.push(id)
      }
    } else if (verb === "enablePlugin") {
      const id = args[2]
      const p = JSON.parse(args[3])
      state.disabledPlugins = state.disabledPlugins.filter(e => e !== id)
      const list = state.layout[p.section]
      let at = list.length
      if (p.after !== undefined && list.indexOf(p.after) >= 0) at = list.indexOf(p.after) + 1
      else if (p.before !== undefined && list.indexOf(p.before) >= 0) at = list.indexOf(p.before)
      else if (p.index !== undefined) at = Math.min(p.index, list.length)
      list.splice(at, 0, id)
    }
  }

  const fx = {
    view(cb) {
      counts.view++
      if (opts.viewError) return cb("reading shell.json: boom", null)
      if (opts.noShellConfig) return cb(null, null)
      cb(null, JSON.parse(JSON.stringify(state)))
    },
    readRecord(name, cb) { cb(null, records.has(name) ? records.get(name) : null) },
    writeRecord(name, text, cb) { events.push("write:" + name); records.set(name, text); cb(null) },
    deleteRecord(name, cb) { events.push("delete:" + name); records.delete(name); cb(null) },
    call(args, cb) {
      calls.push(args)
      events.push("call:" + args.slice(1).join(" "))
      const verb = args[1]
      if (verb === "listPlugins") {
        if (opts.listError) return cb("omarchy-shell is not responding")
        if (opts.listGarbage !== undefined) return cb(null, opts.listGarbage)
        return cb(null, JSON.stringify(known.map(id => ({ id }))))
      }
      if (opts.refuse !== true) {
        if (saveDelayMs > 0) later(saveDelayMs, () => save(verb, args))
        else save(verb, args)
      }
      if (opts.noAnswer) return cb("omarchy-shell is not responding")
      cb(null, reply[verb] === undefined ? "ok" : reply[verb])
    },
    after(ms, fn) { later(ms, fn) },
    log(msg) { events.push("log:" + msg) },
  }
  return { fx, clock, records, calls, events, state, counts }
}

module.exports = { fakeShell }
