.pragma library
.import "menuext.js" as MenuExt
.import "hotkeys.js" as Hotkeys
.import "configedit.js" as ConfigEdit
.import "blocks.js" as Blocks

// Adding, updating and removing the dock's shared menu block and dock-app
// keys block, as callback protocols over an injected runner, so node drives
// them with fakes and with real processes. The files are only read and
// written through bin/replace (and read through bin/luascan); Hyprland is
// asked through `hyprctl`. Nothing here touches a QML type.
//
//   io = { run(argv, input, done(code, out, err)) }   code -1: did not start
//   ctx = { binDir, paths: {menu, bindings} }

function isAbs(p) { return typeof p === "string" && p.charAt(0) === "/" }

// The two files, or null for one that cannot be placed: the config home is an
// absolute XDG_CONFIG_HOME, else HOME + "/.config" for an absolute HOME;
// never a relative path, never "/tmp" or ".". A relative override is no path.
function paths(env) {
  var home = null
  if (isAbs(env.XDG_CONFIG_HOME)) home = env.XDG_CONFIG_HOME
  else if (isAbs(env.HOME)) home = env.HOME + "/.config"
  function pick(override, rel) {
    if (override !== undefined && override !== null && override !== "")
      return isAbs(override) ? override : null
    return home === null ? null : home + "/" + rel
  }
  return {
    menu: pick(env.OMARCHY_DOCK_QML_MENU_FILE, "omarchy/extensions/omarchy-menu.jsonc"),
    bindings: pick(env.OMARCHY_DOCK_QML_BINDINGS_FILE, "hypr/bindings.lua"),
  }
}

// Directories whose *.lua files can bind the number-row keys: Omarchy's
// defaults and the folder of the user's bindings file.
function scanDirs(bindingsPath) {
  var i = bindingsPath.lastIndexOf("/")
  return ["/usr/share/omarchy/default/hypr", i <= 0 ? "/" : bindingsPath.slice(0, i)]
}

function firstLine(s) {
  var t = String(s || "").trim()
  var n = t.indexOf("\n")
  return n < 0 ? t : t.slice(0, n)
}

function utf8Length(text) { return unescape(encodeURIComponent(text)).length }

// Hyprland's config errors, the non-empty lines that are not "no errors"; null
// when hyprctl is missing or fails, which tells nothing (the write then
// stands, and the message says so).
function configErrors(code, out) {
  if (code !== 0) return null
  var lines = String(out).split("\n")
  var res = []
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i].trim()
    if (l !== "" && l !== "no errors") res.push(l)
  }
  return res
}

function newErrors(before, after) {
  return after.filter(function(e) { return before.indexOf(e) < 0 })
}

// One edit at a time: begin → false while one runs.
function newGate() { return { busy: false } }
function begin(gate) {
  if (gate.busy) return false
  gate.busy = true
  return true
}
function end(gate) { gate.busy = false }

// ── guarding ────────────────────────────────────────────────────────────
// An exception in a step must end the operation, once, with a message that
// names the error's kind and the file but never carries the exception's text:
// the engine puts string values (the user's file) into a TypeError's message.

function errName(e) { return e && e.name ? e.name : "Error" }

function internalError(path, e) {
  return { ok: false, message: "an internal error (" + errName(e) + ") stopped the change to " + path + "; check the file" }
}

function once(done) {
  var called = false
  return function(r) {
    if (called) return
    called = true
    done(r)
  }
}

// An io whose callbacks cannot throw into the caller: onError(e) instead.
function guarded(io, onError) {
  return {
    run: function(argv, input, cb) {
      io.run(argv, input, function(code, out, err) {
        try { cb(code, out, err) } catch (e) { onError(e) }
      })
    }
  }
}

// ── file steps ──────────────────────────────────────────────────────────

// cb({ok: true, hash, text|null}) or cb({ok: false, reason}).
function readFile(io, ctx, path, cb) {
  io.run([ctx.binDir + "/replace", "read", path], null, function(code, out, err) {
    if (code !== 0) {
      cb({ ok: false, reason: firstLine(err) || (path + " could not be read") })
      return
    }
    var r = ConfigEdit.parseRead(out)
    cb({ ok: true, hash: r.hash, text: r.text })
  })
}

function writeFile(io, ctx, path, hash, text, cb) {
  io.run([ctx.binDir + "/replace", "write", path, hash, String(utf8Length(text))], text, cb)
}

// Reads path and writes edit(text|null) back, once more from a fresh read when
// the file changed in between. edit returns {text} (write it), {same: true}
// (nothing to do) or {refuse: reason}. cb({ok: true, wrote, written, original,
// hash}) or cb({ok: false, message}).
function editFile(io, ctx, path, edit, cb) {
  function attempt(n) {
    readFile(io, ctx, path, function(r) {
      if (!r.ok) { cb({ ok: false, message: r.reason }); return }
      var plan = edit(r.text)
      if (plan.refuse) { cb({ ok: false, message: plan.refuse }); return }
      if (plan.same) { cb({ ok: true, wrote: false }); return }
      writeFile(io, ctx, path, r.hash, plan.text, function(code, out, err) {
        var next = ConfigEdit.afterWrite(code, n)
        if (next === "done") { cb({ ok: true, wrote: true, written: plan.text, original: r.text }); return }
        if (next === "retry") { attempt(1); return }
        // 5: another version is kept at a hidden path; the file may or may
        // not hold the new text, so the edit is not reported as left undone.
        if (code === 5) { cb({ ok: false, unfinished: true, message: firstLine(err) || path + " was not finished" }); return }
        cb({ ok: false, message: code === 4 ? path + " kept changing; left alone"
          : (firstLine(err) || path + " could not be written") })
      })
    })
  }
  attempt(0)
}

// ── status ──────────────────────────────────────────────────────────────

// done({menu: {state, reason?, old?}, keys: {state, chord, reason?, old?}}); old is
// true for a block the Rust dock wrote, in any release (oldDockBlock). state is one
// of absent, ours, rust, other, unterminated, unreadable, unavailable.
function readStatus(io, ctx, done) {
  var result = {
    menu: { state: "unavailable" },
    keys: { state: "unavailable", chord: null },
  }
  var finished = false
  function finish() {
    if (finished) return
    finished = true
    done(result)
  }
  function broken(e) { return { state: "unreadable", reason: "an internal error (" + errName(e) + ")" } }
  function keys() {
    if (!ctx.paths.bindings) { finish(); return }
    readFile(io, ctx, ctx.paths.bindings, function(r) {
      try {
        if (!r.ok) result.keys = { state: "unreadable", chord: null, reason: r.reason }
        else if (r.text === null) result.keys = { state: "absent", chord: null }
        else {
          result.keys = Hotkeys.keysState(r.text)
          if (oldDockBlock(r.text, Hotkeys.KEYS_BEGIN, Hotkeys.KEYS_END)) result.keys.old = true
        }
      } catch (e) {
        result.keys = broken(e)
        result.keys.chord = null
      }
      finish()
    })
  }
  if (!ctx.paths.menu) { keys(); return }
  readFile(io, ctx, ctx.paths.menu, function(r) {
    try {
      if (!r.ok) result.menu = { state: "unreadable", reason: r.reason }
      else if (r.text === null) result.menu = { state: "absent" }
      else {
        result.menu = { state: MenuExt.menuState(r.text) }
        if (oldDockBlock(r.text, MenuExt.MENU_BEGIN, MenuExt.MENU_END)) result.menu.old = true
      }
    } catch (e) {
      result.menu = broken(e)
    }
    keys()
  })
}

// ── menu ────────────────────────────────────────────────────────────────

function runMenuEdit(io0, ctx, op, done0) {
  var path = ctx.paths.menu
  var done = once(done0)
  if (!path) { done({ ok: false, message: "there is no home folder to find the Omarchy menu file in" }); return }
  var io = guarded(io0, function(e) { done(internalError(path, e)) })
  try {
    menuEdit(io, ctx, op, path, done)
  } catch (e) {
    done(internalError(path, e))
  }
}

function menuEdit(io, ctx, op, path, done) {
  var left = path + " has no closing brace or a start marker without its end; left alone"
  editFile(io, ctx, path, function(text) {
    if (op === "add") {
      var next = MenuExt.spliceMenu(text === null ? MenuExt.EMPTY_FILE : text, MenuExt.menuBlock())
      if (next === null) return { refuse: left }
      return next === text ? { same: true } : { text: next }
    }
    if (text === null) return { same: true }
    if (MenuExt.menuState(text) === "unterminated") return { refuse: left }
    var removed = MenuExt.removeMenu(text)
    return removed === text ? { same: true } : { text: removed }
  }, function(r) {
    if (!r.ok) { done(r); return }
    done({ ok: true, message: op === "add" ? "Dock added to the Omarchy menu" : "Dock removed from the Omarchy menu" })
  })
}

// ── keys ────────────────────────────────────────────────────────────────

function hyprErrors(io, cb) {
  io.run(["hyprctl", "configerrors"], null, function(code, out) { cb(configErrors(code, out)) })
}

function reload(io, cb) { io.run(["hyprctl", "reload"], null, function(code) { cb(code === 0) }) }

function runKeysEdit(io0, ctx, op, mods, done0) {
  var path = ctx.paths.bindings
  var done = once(done0)
  if (!path) { done({ ok: false, message: "there is no home folder to find bindings.lua in" }); return }
  var io = guarded(io0, function(e) { done(internalError(path, e)) })
  try {
    keysEdit(io, ctx, op, mods, path, done)
  } catch (e) {
    done(internalError(path, e))
  }
}

function keysEdit(io, ctx, op, mods, path, done) {
  if (op === "remove") { removeKeys(io, ctx, path, done); return }
  var n = Hotkeys.normalizeMods(mods)
  if (!n.ok) { done({ ok: false, message: n.reason }); return }
  var chord = n.mods
  io.run([ctx.binDir + "/luascan"].concat(scanDirs(path)), null, function(code, out) {
    var files = null
    if (code === 0) { try { files = JSON.parse(out) } catch (e) { files = null } }
    if (!Array.isArray(files)) { done({ ok: false, message: "the keybinding files could not be read" }); return }
    var clash = Hotkeys.conflicts(chord, files)
    if (clash.length > 0) {
      done({ ok: false, message: chord + " + 1…9 is already bound in " + clash.join(", ") + ". Pick another chord." })
      return
    }
    hyprErrors(io, function(before) { addKeys(io, ctx, path, chord, before, done) })
  })
}

function addKeys(io, ctx, path, chord, before, done) {
  var refuse = path + " has a start marker without its end; left alone"
  editFile(io, ctx, path, function(text) {
    var s = Hotkeys.spliceKeys(text === null ? "" : text, Hotkeys.keysBlock(chord))
    if (!s.ok) return { refuse: refuse }
    return s.text === text ? { same: true } : { text: s.text }
  }, function(r) {
    if (!r.ok) { done(r); return }
    var good = { ok: true, message: chord + " + 1…9 now open dock apps 1–9" }
    if (!r.wrote) { done(good); return }
    reload(io, function(reloaded) {
      hyprErrors(io, function(after) {
        // hyprctl can give up on a reload that Hyprland then does all the
        // same, so what decides is whether there are new errors.
        var unasked = { ok: true, message: chord + " + 1…9 added to " + path + ", but Hyprland could not be asked to load or check it" }
        if (after === null) { done(unasked); return }
        if (before === null && after.length > 0) {
          done({ ok: true, message: chord + " + 1…9 added to " + path + ". Hyprland reports errors, and the dock cannot tell whether they are new: " + after.join("; ") })
          return
        }
        var fresh = newErrors(before || [], after)
        if (fresh.length === 0) { done(reloaded ? good : unasked); return }
        undoKeys(io, ctx, path, r, fresh, done)
      })
    })
  })
}

// Hyprland objects to what was written: put the file back as it was, unless
// it changed since (compare before restore).
function undoKeys(io, ctx, path, r, errors, done) {
  var list = errors.join("; ")
  var changed = "Hyprland reports errors after adding the bindings, and bindings.lua has changed since, so it was not put back: " + list
  readFile(io, ctx, path, function(now) {
    if (!now.ok || now.text !== r.written) { done({ ok: false, changed: true, message: changed }); return }
    function finished(code, err) {
      if (code === 4) { done({ ok: false, changed: true, message: changed }); return }
      if (code === 5) {
        // The put-back did not finish: it was stopped (Service.runReplace,
        // settled on the next edit) or another version is kept beside the
        // file (bin/replace). The helper's reason says which.
        done({ ok: false, changed: true, message: "Hyprland rejected the bindings, and putting bindings.lua back did not finish (" + (firstLine(err) || path) + "): " + list })
        return
      }
      if (code !== 0) {
        done({ ok: false, changed: true, message: "Hyprland rejected the bindings, and bindings.lua could not be put back (" + path + "): " + list })
        return
      }
      reload(io, function() {
        done({ ok: false, message: "Hyprland rejected the bindings, so bindings.lua was put back as it was: " + list })
      })
    }
    if (r.original === null)
      io.run([ctx.binDir + "/replace", "remove", path, now.hash], null, function(code, out, err) { finished(code, err) })
    else
      writeFile(io, ctx, path, now.hash, r.original, function(code, out, err) { finished(code, err) })
  })
}

function removeKeys(io, ctx, path, done) {
  editFile(io, ctx, path, function(text) {
    if (text === null) return { same: true }
    var s = Hotkeys.removeKeys(text)
    if (!s.ok) return { refuse: path + " has a start marker without its end; left alone" }
    return s.text === text ? { same: true } : { text: s.text }
  }, function(r) {
    if (!r.ok) { done(r); return }
    var good = { ok: true, message: "Dock app keys removed" }
    if (!r.wrote) { done(good); return }
    reload(io, function() { done(good) })
  })
}

// ── panel ───────────────────────────────────────────────────────────────

// The buttons of one row: Add when nothing is there, else Update. Update is
// live when a block is there that is not ours or not at the chosen chord;
// Remove when a block is there; both off while an action runs and for a file
// that cannot be edited (unreadable, unterminated, no path). chosen and
// blockChord are null for the menu row.
function buttons(state, chosen, blockChord, busy) {
  var present = state === "ours" || state === "rust" || state === "other"
  var update = state === "absent" || state === "rust" || state === "other" ||
    (state === "ours" && chosen !== null && chosen !== blockChord)
  return {
    primary: state === "absent" ? "Add" : "Update",
    primaryEnabled: !busy && update,
    removeEnabled: !busy && present,
  }
}

// ── moving from the Rust dock ───────────────────────────────────────────

// Whether the block between the markers is one the Rust dock wrote, in any
// release: it runs omarchy-dockctl without falling back to this dock, as
// every block this dock writes does. Blocks of 1.4.4 and earlier differ from
// 1.4.6's (state "rust"), so the bytes alone would miss them.
function oldDockBlock(text, begin, end) {
  var f = Blocks.findBlock(text, begin, end)
  if (f.kind !== "found") return false
  var block = text.slice(f.head.length, text.length - f.tail.length)
  return block.indexOf("omarchy-dockctl") >= 0 && block.indexOf("|| omarchy-shell -q omarchy-dock ") < 0
}

// ── the welcome card ────────────────────────────────────────────────────
// Opened by itself once after the dock is installed, so the two entries
// that edit the user's own files are offered where they are seen, not only
// in the README. Its "update" form replaces the notice above while a block
// is still the old dock's.

// The marker that the welcome card was seen: in the state folder, as the
// swap records are. OMARCHY_DOCK_QML_WELCOME_FILE (absolute only) points the
// dev harness elsewhere. null when there is nowhere to keep it.
function welcomePath(env) {
  var o = env.OMARCHY_DOCK_QML_WELCOME_FILE
  if (o !== undefined && o !== null && o !== "") return isAbs(o) ? o : null
  var state = null
  if (isAbs(env.XDG_STATE_HOME)) state = env.XDG_STATE_HOME
  else if (isAbs(env.HOME)) state = env.HOME + "/.local/state"
  return state === null ? null : state + "/omarchy-dock/welcome-shown"
}

// "update" while either block is the old dock's (every start, until both
// are updated); "welcome" when it was never seen and either entry is not
// added; else null.
function welcomeMode(status, seen) {
  if (!status) return null
  function old(row) { return !!(row && (row.state === "rust" || row.old === true)) }
  if (old(status.menu) || old(status.keys)) return "update"
  if (seen) return null
  var menuOurs = !!(status.menu && status.menu.state === "ours")
  var keysOurs = !!(status.keys && status.keys.state === "ours")
  return menuOurs && keysOurs ? null : "welcome"
}

// done(mode, status): reads the two files and the marker, writes nothing.
// A marker that cannot be read counts as seen, so a broken state folder never
// opens the card at every start.
function checkWelcome(io, ctx, done) {
  readStatus(io, ctx, function(status) {
    var path = ctx.paths.welcome
    if (!path) { done(welcomeMode(status, true), status); return }
    readFile(io, ctx, path, function(r) {
      done(welcomeMode(status, !r.ok || r.text !== null), status)
    })
  })
}

// cb(true) once the marker is there (written now or before), cb(false) when
// it could not be.
function markWelcomeSeen(io, ctx, cb) {
  var path = ctx.paths.welcome
  if (!path) { cb(false); return }
  readFile(io, ctx, path, function(r) {
    if (!r.ok) { cb(false); return }
    if (r.text !== null) { cb(true); return }
    writeFile(io, ctx, path, "none", "shown\n", function(code) { cb(code === 0) })
  })
}
