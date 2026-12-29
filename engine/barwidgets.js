.pragma library

// Taking Omarchy's own dock and the bar's workspace widget out of the way
// (src/bar_widgets.rs on branch dev). Pure: placement logic, the record
// texts, and (further down) the planners, which run against injected
// effects so node can drive them with a fake shell and a fake clock.
//
// A *view* is what bin/swaphelper prints: {layout: {<section>: [id|null]},
// disabledPlugins: [id]}, one list per section in SECTIONS. A *placement* is {section, index,
// after: id|null, before: id|null}.

var WORKSPACES = "omarchy.workspaces"
var OMARCHY_DOCK = "omarchy.dock"
var WIDGET_RECORD = "hidden-bar-widget-omarchy.workspaces.json"
var PLUGIN_RECORD = "switched-off-plugin-omarchy.dock.json"

// Every section of Omarchy's bar, in the order they run along it
// (Util.barSections): centerBegin and centerEnd hang off the center box, and
// tray is the tray's drawer. A widget can sit in any of them.
var SECTIONS = ["left", "centerBegin", "center", "centerEnd", "right", "tray"]

function sectionIds(view, section) {
  var list = view && view.layout && view.layout[section]
  return Array.isArray(list) ? list : []
}

function idOrNull(v) {
  return typeof v === "string" ? v : null
}

// Where widget `id` sits in the view's layout, or null.
function locate(view, id) {
  for (var s = 0; s < SECTIONS.length; s++) {
    var ids = sectionIds(view, SECTIONS[s])
    var index = ids.indexOf(id)
    if (index >= 0) {
      return {
        section: SECTIONS[s],
        index: index,
        after: index > 0 ? idOrNull(ids[index - 1]) : null,
        before: index + 1 < ids.length ? idOrNull(ids[index + 1]) : null
      }
    }
  }
  return null
}

// The placement to hand enablePlugin so the widget returns to where `saved`
// says it was, given the bar as it is now.
function restorePlacement(view, saved) {
  function present(id) {
    if (id === null || id === undefined) return false
    var p = locate(view, id)
    return p !== null && p.section === saved.section
  }
  if (present(saved.after)) return { section: saved.section, after: saved.after }
  if (present(saved.before)) return { section: saved.section, before: saved.before }
  return { section: saved.section, index: saved.index }
}

function onBar(view, id) {
  return locate(view, id) !== null
}

function pluginDisabled(view, id) {
  var list = view && view.disabledPlugins
  return Array.isArray(list) && list.indexOf(id) >= 0
}

// Whether `omarchy-shell shell listPlugins` output names plugin `id`; null
// when the output is not a list (cannot tell).
function pluginKnown(text, id) {
  var list
  try { list = JSON.parse(text) } catch (e) { return null }
  if (!Array.isArray(list)) return null
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === id) return true
  }
  return false
}

// serde_json::to_string_pretty of the Rust Placement: 2-space indent, keys
// in this order, null for a missing neighbour, no trailing newline.
function placementRecordText(p) {
  return JSON.stringify({
    section: p.section, index: p.index,
    after: p.after === undefined ? null : p.after,
    before: p.before === undefined ? null : p.before
  }, null, 2)
}

function parsePlacementRecord(text) {
  if (typeof text !== "string") return null
  var v
  try { v = JSON.parse(text) } catch (e) { return null }
  if (v === null || typeof v !== "object" || Array.isArray(v)) return null
  if (SECTIONS.indexOf(v.section) < 0) return null
  if (typeof v.index !== "number" || v.index < 0 || Math.floor(v.index) !== v.index) return null
  // A missing neighbour key reads as null, as jq and serde do.
  var after = v.after === undefined ? null : v.after
  var before = v.before === undefined ? null : v.before
  if (after !== null && typeof after !== "string") return null
  if (before !== null && typeof before !== "string") return null
  return { section: v.section, index: v.index, after: after, before: before }
}

function pluginRecordText(id) {
  return JSON.stringify({ id: id })
}

function isPluginRecord(text, id) {
  if (typeof text !== "string") return false
  var v
  try { v = JSON.parse(text) } catch (e) { return false }
  return v !== null && typeof v === "object" && !Array.isArray(v) && v.id === id
}

// ── planners ────────────────────────────────────────────────────────────────
//
// Effects (every callback is called exactly once, possibly asynchronously):
//   view(cb(err, view|null))          null = no shell.json
//   readRecord(name, cb(err, text|null))
//   writeRecord(name, text, cb(err))
//   deleteRecord(name, cb(err))
//   call(args, cb(err, answer))       args follow "omarchy-shell"; err = no answer
//   after(ms, fn)
//   log(msg)
// A planner ends with done(err: string|null).

var SETTLE_READS = 20
var SETTLE_MS = 50

// What `read` says, read again for a moment while it is not yet `want` and
// the shell said "ok": the shell saves shell.json in the background.
// read(cb(bool|null)); cb(result: bool|null), null = cannot tell.
function settle(fx, read, want, saidOk, cb) {
  var again = 0
  function step() {
    read(function (now) {
      if (saidOk && now !== want && again < SETTLE_READS) {
        again++
        fx.after(SETTLE_MS, step)
        return
      }
      cb(now)
    })
  }
  step()
}

function viewRead(fx, pick) {
  return function (cb) {
    fx.view(function (err, view) {
      cb(err || view === null ? null : pick(view))
    })
  }
}

function errText(err) {
  return typeof err === "string" ? err : String(err)
}

// Hide widget `id` from the bar, or put it back if the dock hid it
// (Rust `reconcile`): over (hide, here, saved).
// The record is read first: that read waits for a give-back in progress, so
// the view read after it already shows what the give-back did.
function syncWidget(fx, id, hide, done) {
  fx.readRecord(WIDGET_RECORD, function (rerr, text) {
    fx.view(function (verr, view) {
      if (verr) return done(errText(verr))
      // No shell config: no bar to change.
      if (view === null) return done(null)
      if (rerr) return done(errText(rerr))
      var saved = parsePlacementRecord(text)
      var here = locate(view, id)
      var read = viewRead(fx, function (v) { return onBar(v, id) })

      if (hide && here) {
        // Recorded first: if the shell removes the widget but the dock dies
        // before noting it, the widget can still come back.
        fx.writeRecord(WIDGET_RECORD, placementRecordText(here), function (werr) {
          if (werr) return done(errText(werr))
          fx.call(["shell", "setPluginEnabled", id, "false"], function (cerr, answer) {
            var saidOk = !cerr && answer === "ok"
            settle(fx, read, false, saidOk, function (now) {
              if (now === false) return done(null)
              if (now === null) return done("cannot tell whether the shell disabled " + id + "; keeping its record")
              // Still on the bar. It said it did: a record left over is
              // harmless, the next sync drops it while the widget is on.
              if (saidOk) return done("the shell said it disabled " + id + ", but it is still on the bar")
              // No answer: it may still go through; keep the record.
              if (cerr) return done(errText(cerr))
              fx.deleteRecord(WIDGET_RECORD, function (derr) {
                done(derr ? errText(derr) : "the shell would not disable " + id)
              })
            })
          })
        })
      } else if (!hide && !here && saved) {
        var placement = JSON.stringify(restorePlacement(view, saved))
        fx.call(["shell", "enablePlugin", id, placement], function (cerr, answer) {
          var saidOk = !cerr && answer === "ok"
          settle(fx, read, true, saidOk, function (now) {
            if (now === true) {
              fx.deleteRecord(WIDGET_RECORD, function (derr) { done(derr ? errText(derr) : null) })
            } else if (cerr) {
              done(errText(cerr))
            } else {
              done("the shell would not re-enable " + id)
            }
          })
        })
      } else if (!hide && here && saved) {
        // The user put it back themselves while hiding was off: it is theirs
        // again, and the record is stale.
        fx.deleteRecord(WIDGET_RECORD, function (derr) { done(derr ? errText(derr) : null) })
      } else {
        done(null)
      }
    })
  })
}

// Switch shell plugin `id` off, or back on if the dock switched it off
// (Rust `reconcile_plugin`): over (off, disabled, ours). Whether it is off,
// and every settle, come from the view's disabledPlugins; listPlugins only
// checks the shell has the id before it is switched off.
function syncPlugin(fx, id, off, done) {
  fx.readRecord(PLUGIN_RECORD, function (rerr, text) {
    fx.view(function (verr, view) {
      if (verr) return done(errText(verr))
      // No shell config: no shell to change.
      if (view === null) return done(null)
      if (rerr) return done(errText(rerr))
      var ours = isPluginRecord(text, id)
      var disabled = pluginDisabled(view, id)
      var read = viewRead(fx, function (v) { return pluginDisabled(v, id) })
      function dropRecord(then) {
        fx.deleteRecord(PLUGIN_RECORD, function (derr) { then(derr ? errText(derr) : null) })
      }

      if (off && !disabled) {
        fx.call(["shell", "listPlugins"], function (lerr, listing) {
          if (lerr) return done(errText(lerr))
          // The shell records any id it is handed, so only one it has.
          var known = pluginKnown(listing, id)
          if (known === null) return done("reading the shell's plugin list: not a list")
          if (!known) return ours ? dropRecord(done) : done(null)
          fx.writeRecord(PLUGIN_RECORD, pluginRecordText(id), function (werr) {
            if (werr) return done(errText(werr))
            fx.call(["shell", "setPluginEnabled", id, "false"], function (cerr, answer) {
              // No answer: it may still go through. Keep the record.
              if (cerr) return done(errText(cerr))
              var saidOk = answer === "ok"
              settle(fx, read, true, saidOk, function (now) {
                if (now === true) return done(null)
                if (now === null) return done("cannot tell whether the shell switched " + id + " off; keeping its record")
                // It said it did: a record left over is harmless, the next
                // sync drops it while the plugin is on.
                if (saidOk) return done("the shell said it switched " + id + " off, but it is on")
                dropRecord(function (derr) { done(derr || "the shell would not switch " + id + " off") })
              })
            })
          })
        })
      } else if (!off && disabled && ours) {
        fx.call(["shell", "setPluginEnabled", id, "true"], function (cerr, answer) {
          if (cerr) return done(errText(cerr))
          settle(fx, read, false, answer === "ok", function (now) {
            if (now === false) return dropRecord(done)
            done("the shell would not switch " + id + " back on")
          })
        })
      } else if (!off && !disabled && ours) {
        // Switched back on by hand while the dock had it off: it is the
        // user's again, and there is nothing to give back.
        dropRecord(done)
      } else {
        done(null)
      }
    })
  })
}

// ── the swap driver ─────────────────────────────────────────────────────────

var NOTICE_HEADLINES = {
  "omarchy.dock": "Omarchy's dock was not switched",
  "omarchy.workspaces": "The bar's workspaces were not switched"
}

function newSwap() {
  return {
    calls: false,          // real shell calls allowed (give-back on exit)
    berthChecked: false,   // the first `pgrep berth` has answered
    berthRunning: false,
    configLoaded: false,   // the dock's config has been read (not the defaults)
    running: false,        // a sync is in flight
    again: false,          // another is wanted when it ends
    wanted: null,
    noticed: {},           // key → true while its failure has been announced
    lastView: null         // the last view a sync read
  }
}

// What the settings ask for: hide the bar's workspace widget while the
// dock's own strip is on, and switch Omarchy's dock off.
function swapWanted(cfg) {
  return {
    hide: !!(cfg.workspaces.enabled && cfg.workspaces.hide_bar_workspaces),
    off: !!cfg.dock.replace_omarchy_dock
  }
}

// How long until the next look for berth. A look reads every process on the
// machine, so without berth it is rare: berth opening its layer is noticed by
// itself.
function berthCheckMs(checked, running) {
  return checked && !running ? 60000 : 5000
}

// Whether a Hyprland event is berth opening its layer.
function berthOpens(eventName, data) { return eventName === "openlayer" && data === "berth" }

// Whether the swap may touch the shell on exit: real calls allowed, berth
// has been looked for and is not there.
function mayAct(state) {
  return !!(state.calls && state.berthChecked && !state.berthRunning)
}

// A notice for a failed switch, at most once per key until it succeeds.
function noticeFor(state, key, err) {
  if (!err) {
    delete state.noticed[key]
    return null
  }
  if (state.noticed[key]) return null
  state.noticed[key] = true
  return { headline: NOTICE_HEADLINES[key] || "A bar switch failed", body: String(err) }
}

// The effects with every write, deletion and shell call replaced by a log
// line and a "log-only" error. Reads are real. For the dev harness.
function dryEffects(fx) {
  return {
    dry: true,
    view: fx.view,
    readRecord: fx.readRecord,
    writeRecord: function (name, text, cb) { fx.log("would write " + name); cb("log-only") },
    deleteRecord: function (name, cb) { fx.log("would delete " + name); cb("log-only") },
    call: function (args, cb) { fx.log("would call omarchy-shell " + args.join(" ")); cb("log-only") },
    after: fx.after,
    log: fx.log
  }
}

// Ask for a sync. One runs at a time: a request during a run keeps the
// latest wish and runs once more afterwards. Nothing happens until berth
// has been looked for, and never beside it. The plugin planner goes first.
// onNotice({headline, body}) for a failure not yet announced; onSettled()
// after each run.
function requestSync(state, fx, wanted, onNotice, onSettled) {
  if (!state.berthChecked || state.berthRunning || !state.configLoaded) return false
  state.wanted = wanted
  if (state.running) {
    state.again = true
    return true
  }
  state.running = true

  var seen = {}
  for (var k in fx) seen[k] = fx[k]
  seen.view = function (cb) {
    fx.view(function (err, view) {
      if (!err && view) state.lastView = view
      cb(err, view)
    })
  }

  function report(key, err) {
    var n = noticeFor(state, key, err === "log-only" ? null : err)
    if (err) fx.log("swap " + key + ": " + err)
    if (n && !fx.dry && onNotice) onNotice(n)
  }
  function finish() {
    state.running = false
    if (onSettled) onSettled()
    if (state.again && state.berthChecked && !state.berthRunning) {
      state.again = false
      requestSync(state, fx, state.wanted, onNotice, onSettled)
    } else {
      state.again = false
    }
  }
  var w = wanted
  syncPlugin(seen, OMARCHY_DOCK, w.off, function (perr) {
    report(OMARCHY_DOCK, perr)
    syncWidget(seen, WORKSPACES, w.hide, function (werr) {
      report(WORKSPACES, werr)
      finish()
    })
  })
  return true
}

// The detached give-back commands to start when the dock exits: always both
// switches, since the dock may go before it has read its records (giveback
// itself does nothing for a switch without a record of ours). The widget's
// placement comes from the last view a sync read, or the record's own section
// and index; with no readable record it is left out and giveback reads it.
function exitArgvs(binDir, widgetText, lastView) {
  var out = [[binDir + "/giveback", "plugin", OMARCHY_DOCK]]
  var argv = [binDir + "/giveback", "widget", WORKSPACES]
  var saved = parsePlacementRecord(widgetText)
  if (saved) {
    var p = lastView ? restorePlacement(lastView, saved) : { section: saved.section, index: saved.index }
    argv.push(JSON.stringify(p))
  }
  out.push(argv)
  return out
}
