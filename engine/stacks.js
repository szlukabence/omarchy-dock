.pragma library

// Folder stacks and the Trash popup as plain data (src/stacks.rs, the pure
// half, and src/ui/stack.rs). Listing and deleting are processes in QML; this
// module only parses what they print and decides what to show.

var STACK_LIMIT = 12
var PARTIAL = ["crdownload", "part"]

// The newest entries of a folder that are not hidden, in the form parseListing
// reads. Sorted and cut by the helper: a folder can hold any number of files,
// and all of their names would be the shell's memory and time. find has a time
// limit of its own, within the 10 seconds the dock gives the whole: what it
// found by then is shown (unbuffered, or it would be lost when find is
// stopped), and it is not left running. Only an absolute path is
// a folder: find would act on others, such as -delete.
var LIST_MAX = 64
var LIST = 'export LC_ALL=C\n' +
  'case $1 in /*) ;; *) exit 1 ;; esac\n' +
  'timeout -k 1 7 stdbuf -o0 find "$1" -mindepth 1 -maxdepth 1 ! -name ".*" -printf "%y\\t%T@\\t%f\\0" |\n' +
  'sort -z -t "$(printf "\\t")" -k2,2gr | head -z -n ' + LIST_MAX

function listArgv(path) {
  return ["sh", "-c", LIST, "sh", String(path)]
}

// listArgv's output (`find -printf '%y\t%T@\t%f\0'`): one NUL-terminated record per entry,
// split at the first two tabs only, so a name may hold tabs or newlines. A
// directory is `d`; a symlink (`l`) and everything else is not one, as
// symlink_metadata sees it.
function parseListing(text) {
  var out = []
  if (!text) return out
  var records = String(text).split("\0")
  for (var i = 0; i < records.length; i++) {
    var rec = records[i]
    if (rec === "") continue
    var a = rec.indexOf("\t")
    if (a < 0) continue
    var b = rec.indexOf("\t", a + 1)
    if (b < 0) continue
    var t = Number(rec.slice(a + 1, b))
    out.push({
      name: rec.slice(b + 1),
      is_dir: rec.slice(0, a) === "d",
      mtime: isFinite(t) && rec.slice(a + 1, b) !== "" ? t : null,
    })
  }
  return out
}

// Newest first, dotfiles skipped, entries without a time last (by name).
function recent(entries, limit) {
  var kept = []
  for (var i = 0; i < entries.length; i++) {
    if (entries[i].name.charAt(0) !== ".") kept.push(entries[i])
  }
  kept.sort(function (x, y) {
    var xn = x.mtime === null, yn = y.mtime === null
    if (xn !== yn) return xn ? 1 : -1
    if (!xn && x.mtime !== y.mtime) return y.mtime - x.mtime
    return x.name < y.name ? -1 : x.name > y.name ? 1 : 0
  })
  return kept.slice(0, limit)
}

function heading(label, n) {
  if (n === 0) return label + " — empty"
  if (n === 1) return label + " — 1 item"
  return label + " — " + n + " recent"
}

function trashHeading(n) {
  return n === 0 ? "Trash — empty" : "Trash"
}

// A browser's unfinished download: the last extension, case-sensitive.
function isPartial(name) {
  var dot = name.lastIndexOf(".")
  if (dot <= 0) return false
  return PARTIAL.indexOf(name.slice(dot + 1)) >= 0
}

function activeDownloads(names) {
  var n = 0
  for (var i = 0; i < names.length; i++) if (isPartial(names[i])) n++
  return n
}

// XDG_DOWNLOAD_DIR from user-dirs.dirs, read like xdg-user-dirs: a quoted
// absolute path, with a leading $HOME expanded. Unset or unusable is null
// (the Rust dock shows no Downloads badge then either).
function downloadDir(text, home) {
  var found = null
  var lines = String(text || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var m = /^\s*XDG_DOWNLOAD_DIR\s*=\s*(.*?)\s*$/.exec(lines[i])
    if (!m) continue
    var v = m[1]
    if (v.length >= 2 && v.charAt(0) === '"' && v.charAt(v.length - 1) === '"') v = v.slice(1, -1)
    else if (v.length >= 2 && v.charAt(0) === "'" && v.charAt(v.length - 1) === "'") v = v.slice(1, -1)
    if (v.indexOf("$HOME") === 0) v = home + v.slice("$HOME".length)
    found = v.charAt(0) === "/" ? v : null
  }
  return found
}

// What Empty Trash tells the user (src/ui/stack.rs).
// mounted: items kept because something is mounted at or inside them.
function trashNotice(deleted, kept, mounted) {
  var body = deleted === 1 ? "1 item deleted" : deleted + " items deleted"
  if (mounted > 0) {
    body += ". " + mounted + " kept: something is mounted in " + (mounted === 1 ? "it" : "them")
  }
  if (kept > 0) {
    body += ". " + kept + " left: nothing in the Trash says "
      + (kept === 1 ? "it is" : "they are") + " trash"
  }
  return { headline: "Trash emptied", body: body }
}

function stackRows(item, entries) {
  var isTrash = item.kind === "trash"
  var rows = [{ kind: "heading", text: isTrash ? trashHeading(entries.length) : heading(item.label, entries.length) }]
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i]
    rows.push({
      kind: "file",
      name: e.name,
      path: item.path + "/" + e.name,
      is_dir: e.is_dir,
      trash: isTrash,
    })
  }
  if (isTrash && entries.length > 0) {
    rows.push({ kind: "separator" })
    rows.push({ kind: "empty_trash" })
  }
  rows.push({ kind: "separator" })
  rows.push({ kind: "open_folder", path: item.path, label: isTrash ? "Open Trash folder" : "Open folder" })
  return rows
}
