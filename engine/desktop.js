.pragma library

// Desktop entries, as the dock uses them (src/desktop.rs).
//
// Quickshell's DesktopEntries parses the .desktop files; this turns each of
// its entries into the Rust dock's Entry shape, so the matcher and the item
// engine read the same fields:
//   {id, name, icon, exec, wm_class: string|null, no_display, terminal,
//    actions: [{id, name, exec}], path}
// One difference: Quickshell gives the localised Name, where the Rust dock
// reads the untranslated one.

// Rejects StartupWMClass values that cannot be a real window class. Arch's
// chromium.desktop ships `StartupWMClass=@@startup_wm_class`, an
// unsubstituted build template.
function saneWmClass(value) {
  var v = String(value === null || value === undefined ? "" : value).trim()
  var bogus = v === "" || v.indexOf("@@") >= 0 || v.indexOf("${") >= 0 || v[0] === "@" || /\s/.test(v)
  return bogus ? null : v
}

// An Exec line as the Desktop Entry spec reads it, after the key file's own
// escapes: words split on unquoted blanks; '…' literal; "…" with \" \` \$
// and \\ escaped; an unquoted \ escaping the next character (GLib's
// g_shell_parse_argv, which GNOME launches with). Field codes are read only
// outside quotes: %% is a percent, %f %F %u %U stay as file slots, the
// others (%i %c %k and the deprecated ones) are dropped, and a word that was
// only a dropped code goes with it. Inside quotes %% is a percent and every
// other code is dropped, so no file name is ever put inside a quoted word.
// Each word is a list of parts: text, or {code} for a file slot. null for a
// line no shell could split (an open quote, a trailing backslash).
function execTemplate(exec) {
  var s = String(exec)
  var words = []
  var word = null
  var start = function() { if (word === null) word = [] }
  var text = function(t) {
    start()
    if (typeof word[word.length - 1] === "string") word[word.length - 1] += t
    else word.push(t)
  }
  var percent = function(i, quoted) {
    var next = s[i + 1]
    if (next === "%") { text("%"); return i + 1 }
    if (next !== undefined && "fFuU".indexOf(next) >= 0) {
      if (!quoted) { start(); word.push({ code: next }) }
      return i + 1
    }
    if (next !== undefined && "ickdDnNvm".indexOf(next) >= 0) return i + 1
    text("%")
    return i
  }
  for (var i = 0; i < s.length; i++) {
    var c = s[i]
    if (c === " " || c === "\t" || c === "\n") {
      if (word !== null) { words.push(word); word = null }
    } else if (c === "'") {
      var close = s.indexOf("'", i + 1)
      if (close < 0) return null
      text("")
      for (var j = i + 1; j < close; j++) {
        if (s[j] === "%") j = percent(j, true)
        else text(s[j])
      }
      i = close
    } else if (c === '"') {
      text("")
      var closed = false
      for (i = i + 1; i < s.length; i++) {
        var d = s[i]
        if (d === '"') { closed = true; break }
        if (d === "\\" && i + 1 < s.length && '"`$\\'.indexOf(s[i + 1]) >= 0) text(s[++i])
        else if (d === "\\" && s[i + 1] === "\n") i++
        else if (d === "%") i = percent(i, true)
        else text(d)
      }
      if (!closed) return null
    } else if (c === "\\") {
      if (i + 1 >= s.length) return null
      if (s[i + 1] !== "\n") text(s[i + 1])
      i++
    } else if (c === "%") {
      i = percent(i, false)
    } else text(c)
  }
  if (word !== null) words.push(word)
  return words
}

// The words of an Exec line with its file slots left out, or null.
function execArgs(exec) {
  var t = execTemplate(exec)
  if (t === null) return null
  var out = []
  for (var i = 0; i < t.length; i++) {
    var w = fill(t[i], null, "")
    if (w !== null) out.push(w)
  }
  return out
}

// One word with its `code` slots filled by `value` and any other slot left
// out; null for a word that was nothing but left-out slots.
function fill(word, code, value) {
  var out = ""
  var any = false
  for (var i = 0; i < word.length; i++) {
    var p = word[i]
    if (typeof p === "string") { out += p; any = true }
    else if (p.code === code) { out += value; any = true }
  }
  return any ? out : null
}

// The shell line that runs `exec` with no files: each word quoted, so sh -c
// (Hyprland's exec_cmd) runs exactly the argv the entry names. "" for a line
// that cannot be split.
function execCommand(exec) {
  var args = execArgs(exec)
  return args === null ? "" : shellJoin(args)
}

// Hyprland's exec_cmd children belong to the compositor's own service, where
// a kernel OOM kill ends the session: an app is started through uwsm-app,
// which puts it in app.slice. uwsm-app ends in systemd-run, which expands
// ${NAME}, a lone $NAME and $$ in its arguments, so every $ is doubled.
function keepDollars(s) {
  return String(s).replace(/\$/g, "$$$$")
}

// For a line that is already one quoted argv: its $ are all inside quotes.
// uwsm looks the program up by the doubled name, before systemd-run reads it
// back, so a program with a $ in its path is run by an sh in front.
function inAppSlice(line) {
  if (line === "") return ""
  var program = /^(?:'[^']*'|\\.|[^\s'\\])*/.exec(line)[0]
  if (program.indexOf("$") >= 0) line = "sh -c 'exec \"$@\"' sh " + line
  return "uwsm-app -- " + keepDollars(line)
}

// The same for the user's own shell command, all of it in one scope. A
// leading [rules] is Hyprland's to read, so it stays in front.
function shellInAppSlice(command) {
  var parts = /^(\s*\[[^\]]*\]\s*)?([\s\S]*)$/.exec(String(command))
  if (parts[2].trim() === "") return ""
  return (parts[1] || "") + inAppSlice("sh -c " + shellQuote(parts[2]))
}

// The same for what the shell starts itself.
function appArgv(argv) {
  return ["uwsm-app", "--"].concat(argv.map(keepDollars))
}

// The class the window of a terminal app opens under when the dock starts it.
// Omarchy's rules for terminals go by the prefix. An id with a character not
// every terminal takes in a class has it replaced, and a hash of the id added,
// so that "My Notes" and "My_Notes" stay two apps.
function terminalClass(id) {
  var s = String(id)
  var plain = s.replace(/[^A-Za-z0-9_.-]/g, "_")
  if (plain === s) return "org.omarchy." + s
  var h = 0
  for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return "org.omarchy." + plain + "_" + h.toString(16)
}

// The command for an entry's Exec line or for one of its actions'. `terminal`
// is the entry's id when it runs in a terminal, else null: it then goes
// through Omarchy's TUI launcher. That names a window after its program unless
// told otherwise, which many apps share (flatpak, env, two running nvim), so
// it is told the entry's name. The launcher starts the terminal through
// uwsm-app once more, so every $ is doubled for that too.
function launchLine(exec, terminal) {
  var args = execArgs(exec)
  if (args === null || args.length === 0) return ""
  if (!terminal) return shellJoin(args)
  return shellJoin(["omarchy-launch-tui", "--app-id=" + terminalClass(terminal)].concat(args.map(keepDollars)))
}

// The command to run for an entry.
function entryCommand(entry) {
  return launchLine(entry.exec, entry.terminal ? entry.id : null)
}

// A word as sh reads it back: bare when it has nothing sh would act on.
// The first word is quoted when it has an =, which sh would take for an
// assignment.
function shellWord(s, first) {
  var safe = first ? /^[A-Za-z0-9_@%+:,.\/-]+$/ : /^[A-Za-z0-9_@%+=:,.\/-]+$/
  return safe.test(s) ? s : shellQuote(s)
}

function shellJoin(args) {
  return args.map(function(a, i) { return shellWord(a, i === 0) }).join(" ")
}

function str(v) { return v === null || v === undefined ? "" : String(v) }

// One Quickshell DesktopEntry, given as a plain object with its property
// names (id, name, icon, execString, startupClass, noDisplay,
// runInTerminal, actions[{id, name, execString}]).
function entryFromQuickshell(de) {
  var actions = de.actions || []
  var out = []
  for (var i = 0; i < actions.length; i++) {
    var a = actions[i]
    out.push({ id: str(a.id), name: str(a.name), exec: str(a.execString) })
  }
  return {
    id: str(de.id),
    name: str(de.name),
    icon: str(de.icon),
    exec: str(de.execString),
    wm_class: saneWmClass(de.startupClass),
    no_display: !!de.noDisplay,
    terminal: !!de.runInTerminal,
    actions: out,
    path: "",
  }
}

// Every entry, in the Rust scan's order (sorted by id), leaving out those
// without a name as its parser does.
function entriesFromQuickshell(list) {
  var out = []
  for (var i = 0; i < list.length; i++) {
    var e = entryFromQuickshell(list[i])
    if (e.name !== "") out.push(e)
  }
  out.sort(function(a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0 })
  return out
}

// The file field code an Exec line uses (F, U, f or u), or null: the first
// file slot outside quotes.
function fileCode(exec) {
  var t = execTemplate(exec)
  if (t === null) return null
  for (var i = 0; i < t.length; i++)
    for (var j = 0; j < t[i].length; j++)
      if (typeof t[i][j] !== "string") return t[i][j].code
  return null
}

// Whether files dropped on the app can be opened with it.
function acceptsFiles(exec) {
  return fileCode(exec) !== null
}

// The command lines that open `files` ([{path, uri}]) with the app whose
// Exec line is `exec` (src/desktop.rs open_command). A word that is only %F
// or %U becomes one word per file, in one launch; otherwise (%f, %u, or a
// list code inside a longer word) each file gets its own launch. Only the
// first file code counts; other slots are left out. Every word is quoted
// for the shell the line runs through. Empty when the app takes no files,
// no file was given, or the line cannot be split.
function openCommand(exec, files) {
  var code = fileCode(exec)
  if (code === null || files.length === 0) return []
  var t = execTemplate(exec)
  var valueOf = function(f) { return code === "u" || code === "U" ? f.uri : f.path }
  var whole = function(w) { return w.length === 1 && typeof w[0] !== "string" && w[0].code === code }
  var listed = (code === "F" || code === "U") && t.every(function(w) {
    return whole(w) || w.every(function(p) { return typeof p === "string" || p.code !== code })
  })
  var line = function(one) {
    var args = []
    for (var i = 0; i < t.length; i++) {
      if (listed && whole(t[i])) { args = args.concat(files.map(valueOf)); continue }
      var w = fill(t[i], code, one === null ? "" : valueOf(one))
      if (w !== null) args.push(w)
    }
    return shellJoin(args)
  }
  if (listed) return [line(null)]
  return files.map(line)
}

function shellQuote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'"
}

// A dropped URL as {path, uri}: only file:// URLs on this machine, with the
// path percent-decoded. Anything else, or a path no process could open
// (NUL), is null.
function fileFromUrl(url) {
  var s = String(url)
  var m = /^file:\/\/([^\/]*)(\/.*)$/.exec(s)
  if (!m || (m[1] !== "" && m[1] !== "localhost")) return null
  var path
  try { path = decodeURIComponent(m[2]) } catch (e) { return null }
  if (path.indexOf("\u0000") >= 0) return null
  // The URI is rebuilt from the path, escaped as GIO escapes it: QML hands
  // the URL over decoded, and a raw space in a %U argument would split it.
  var uri = "file://" + encodeURI(path).replace(/#/g, "%23").replace(/\?/g, "%3F")
  return { path: path, uri: uri }
}

// A key file string value with its escapes read: \s \n \t \r and \\.
// Any other backslash is kept, for the Exec quoting to read.
function unescapeValue(value) {
  return String(value).replace(/\\([sntr\\])/g, function(_, c) {
    return c === "s" ? " " : c === "n" ? "\n" : c === "t" ? "\t" : c === "r" ? "\r" : "\\"
  })
}

// One .desktop file, read as the Rust dock reads it (desktop::parse): only
// the [Desktop Entry] and [Desktop Action *] groups, the untranslated keys,
// NoDisplay or Hidden as no_display, and only the actions the entry
// advertises, in its order. null for a file without a Name.
// A `;`-separated desktop-file list, without its empty items.
function listValue(value) {
  return String(value).split(";").filter(function(x) { return x !== "" })
}

function parseDesktopFile(path, text) {
  var base = String(path).split("/").pop()
  var entry = {
    id: base.replace(/\.desktop$/, ""), name: "", icon: "", exec: "", wm_class: null,
    no_display: false, terminal: false, actions: [], path: String(path),
    generic_name: "", comment: "", keywords: [], only_show_in: [], not_show_in: [],
  }
  var group = "other"
  var action = null
  var advertised = []
  var lines = String(text).split("\n")
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim()
    if (line === "" || line[0] === "#") continue
    if (line[0] === "[" && line[line.length - 1] === "]") {
      var header = line.slice(1, -1)
      if (header === "Desktop Entry") { group = "main"; action = null }
      else if (header.indexOf("Desktop Action ") === 0) {
        var name = header.slice("Desktop Action ".length)
        action = { id: name, name: name, exec: "" }
        entry.actions.push(action)
        group = "action"
      } else { group = "other"; action = null }
      continue
    }
    var eq = line.indexOf("=")
    if (eq < 0) continue
    var key = line.slice(0, eq).trim()
    var value = line.slice(eq + 1).trim()
    // Localised variants such as Name[de]: the untranslated value is enough
    // for matching, and picking a locale is the shell's job.
    if (key.indexOf("[") >= 0) continue
    if (group === "main") {
      if (key === "Name") entry.name = value
      else if (key === "Icon") entry.icon = value
      else if (key === "Exec") entry.exec = unescapeValue(value)
      else if (key === "StartupWMClass") entry.wm_class = saneWmClass(value)
      else if (key === "NoDisplay" || key === "Hidden") entry.no_display = entry.no_display || value === "true"
      else if (key === "Terminal") entry.terminal = value === "true"
      else if (key === "Actions") advertised = value.split(";").filter(function(x) { return x !== "" })
      // What the app grid searches, and where it shows the app.
      else if (key === "GenericName") entry.generic_name = value
      else if (key === "Comment") entry.comment = value
      else if (key === "Keywords") entry.keywords = listValue(value)
      else if (key === "OnlyShowIn") entry.only_show_in = listValue(value)
      else if (key === "NotShowIn") entry.not_show_in = listValue(value)
    } else if (group === "action") {
      if (key === "Name") action.name = value
      else if (key === "Exec") action.exec = unescapeValue(value)
    }
  }
  if (advertised.length > 0) {
    entry.actions = entry.actions
      .filter(function(a) { return advertised.indexOf(a.id) >= 0 })
      .sort(function(a, b) { return advertised.indexOf(a.id) - advertised.indexOf(b.id) })
  }
  return entry.name !== "" ? entry : null
}

// Prints the .desktop files of the data dirs, each after a line of "\001" and
// its path. A Flatpak's publisher picks the bytes of what it exports, and
// trust goes by that path, so no file may forge the line: names with a
// control character are skipped and \001 is taken out of the contents. A file
// over 1 MiB is skipped, and a folder stops at 16 MiB without costing the
// folders after it theirs.
var SCAN = 'LC_ALL=C\n' +
  'for d; do for f in "$d"/applications/*.desktop; do\n' +
  'case "$f" in *[[:cntrl:]]*) continue ;; esac\n' +
  '[ -f "$f" ] || continue\n' +
  'n=$(stat -L -c %s -- "$f") && [ "$n" -le 1048576 ] || continue\n' +
  'printf "\\001%s\\n" "$f"; head -c 1048576 -- "$f" | tr -d "\\001"; printf "\\n"\n' +
  'done | head -c 16777216; done'

function scanArgv(dataDirs) {
  return ["sh", "-c", SCAN, "sh"].concat(dataDirs)
}

// Every entry from one scan of the applications folders: files in XDG
// precedence order, each preceded by a line of "\u0001" and its path. The
// first file for an id wins, as in desktop::scan, and the result is sorted
// by id. NoDisplay and Hidden entries are kept: the matcher indexes them.
function entriesFromScan(text) {
  var blocks = String(text).split("\u0001")
  var seen = Object.create(null)
  var out = []
  for (var i = 0; i < blocks.length; i++) {
    var nl = blocks[i].indexOf("\n")
    if (nl < 0) continue
    var path = blocks[i].slice(0, nl).trim()
    if (path[0] !== "/" || path.slice(-8) !== ".desktop") continue
    var e = parseDesktopFile(path, blocks[i].slice(nl + 1))
    if (!e || seen[e.id]) continue
    seen[e.id] = true
    out.push(e)
  }
  out.sort(function(a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0 })
  return out
}
