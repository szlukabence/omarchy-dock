.pragma library
.import "desktop.js" as Desktop

// The app grid's list: every app, sorted by name, narrowed by what is typed.
// The search and its ranking are Omarchy's own (shell/services/AppSearch.js,
// MIT), read against this dock's entry shape (desktop.js), so the grid finds
// apps the way Omarchy's grid does.

function entryName(entry) {
  return String((entry && entry.name) || (entry && entry.id) || "")
}

function keywordText(entry) {
  return entry && entry.keywords && entry.keywords.join ? entry.keywords.join(" ") : ""
}

function searchText(entry) {
  return [entry.name, entry.generic_name, entry.comment, keywordText(entry), entry.id].join(" ").toLowerCase()
}

function words(value) {
  var parts = String(value || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._:/\\-]+/g, " ")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
  return parts.filter(function(w) { return w !== "" })
}

function acronym(entry) {
  var ws = words([entry.name, entry.generic_name, keywordText(entry), entry.id].join(" "))
  var out = ""
  for (var i = 0; i < ws.length; i++) out += ws[i].charAt(0)
  return out
}

function termMatches(entry, term) {
  if (!term) return true
  if (entryName(entry).toLowerCase().indexOf(term) >= 0) return true
  if (String(entry.id || "").toLowerCase().indexOf(term) >= 0) return true
  if (searchText(entry).indexOf(term) >= 0) return true
  return term.length <= 5 && acronym(entry).indexOf(term) >= 0
}

// How well an entry answers the query: higher is better, -1 is no match.
function score(entry, query) {
  var q = String(query || "").trim().toLowerCase()
  if (!q) return 0
  var terms = q.split(/\s+/)
  for (var i = 0; i < terms.length; i++) if (!termMatches(entry, terms[i])) return -1
  var name = entryName(entry).toLowerCase()
  var id = String(entry.id || "").toLowerCase()
  var inName = name.indexOf(q)
  var inId = id.indexOf(q)
  if (inName === 0) return 10000 - name.length
  if (inId === 0) return 9500 - id.length
  if (inName > 0) return 8000 - inName * 10 - name.length
  if (inId > 0) return 7600 - inId * 10 - id.length
  var inText = searchText(entry).indexOf(q)
  if (inText >= 0) return 6000 - inText
  var ac = acronym(entry)
  var inAc = ac.indexOf(q)
  if (inAc === 0) return 5000 - ac.length
  if (inAc > 0) return 4600 - inAc * 10 - ac.length
  return 4000 - name.length
}

// The entries the grid shows for `query`: no NoDisplay entries and none in
// `hidden` ({id: true}, Omarchy's launcher.hides), none kept off `desktops`
// (XDG_CURRENT_DESKTOP's names) by OnlyShowIn or NotShowIn; best match first
// while filtering, else by name.
function gridApps(entries, query, hidden, desktops) {
  var q = String(query || "").trim()
  var rows = []
  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i]
    if (!entry || entry.no_display || (hidden && hidden[entry.id] === true)) continue
    if (!shownOn(entry, desktops || [])) continue
    var name = entryName(entry)
    if (!name) continue
    var s = score(entry, q)
    if (s < 0) continue
    rows.push({ entry: entry, score: s, key: name.toLowerCase() })
  }
  rows.sort(function(a, b) {
    if (q && a.score !== b.score) return b.score - a.score
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0
  })
  return rows.map(function(r) { return r.entry })
}

// Whether OnlyShowIn and NotShowIn let the entry show on `desktops`.
function shownOn(entry, desktops) {
  function meets(list) {
    for (var i = 0; i < (list || []).length; i++) if (desktops.indexOf(list[i]) >= 0) return true
    return false
  }
  if (entry.only_show_in && entry.only_show_in.length > 0 && !meets(entry.only_show_in)) return false
  return !meets(entry.not_show_in)
}

// Omarchy's launcher.hides: one desktop id per line, as {id: true}.
function parseHides(text) {
  var out = {}
  var lines = String(text || "").split(/\n/)
  for (var i = 0; i < lines.length; i++) {
    var id = lines[i].trim()
    if (id.slice(-8) === ".desktop") id = id.slice(0, -8)
    if (id !== "") out[id] = true
  }
  return out
}

// The command that starts an entry. A terminal app goes through Omarchy's TUI
// launcher, as Omarchy's grid starts it, so it opens in a terminal at all.
function launchCommand(entry) {
  if (!entry.terminal) return Desktop.entryCommand(entry)
  var args = Desktop.execArgs(entry.exec)
  return args === null || args.length === 0 ? "" : Desktop.shellJoin(["omarchy-launch-tui"].concat(args))
}

// Whether a Hyprland event means the grid should make way: the Omarchy menu
// opening over it, or a change of workspace. Nothing tells a third-party dock
// about the shell's hideAll, and close-all ends by going to workspace 1.
function closesGrid(eventName, data) {
  if (eventName === "openlayer") return data === "omarchy-menu"
  return eventName === "workspacev2"
}

// Whether the last window went, between two window counts.
function lastWindowGone(before, after) {
  return before > 0 && after === 0
}

// A selection moved by `delta`, kept on the list of `count` apps.
function moveSelection(index, delta, count) {
  if (count <= 0) return 0
  return Math.max(0, Math.min(count - 1, index + delta))
}
