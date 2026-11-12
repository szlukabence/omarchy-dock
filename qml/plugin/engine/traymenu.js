.pragma library

// A tray item's DBusMenu level as plain rows. Entries are plain records
// copied from a QsMenuOpener's children:
//   {text, enabled, is_separator, button_type: "none"|"checkbox"|"radio",
//    check_state: "unchecked"|"checked"|"partial", has_children}
// Rows: {kind: "back"}, {kind: "separator"}, and
//   {kind: "tray_entry", index, text, enabled, button, checked, submenu}
// where `index` is the entry's position in `entries`.

function trayRows(entries, depth) {
  var rows = []
  if (depth > 0) rows.push({ kind: "back" })
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i]
    if (e.is_separator) {
      // Separators never lead, double, or (below) trail.
      if (rows.length === 0 || rows[rows.length - 1].kind === "separator") continue
      rows.push({ kind: "separator" })
      continue
    }
    rows.push({
      kind: "tray_entry", index: i, text: e.text, enabled: e.enabled,
      button: e.button_type, checked: e.check_state === "checked", submenu: e.has_children,
    })
  }
  while (rows.length > 0 && rows[rows.length - 1].kind === "separator") rows.pop()
  if (depth === 0 && !rows.some(function(r) { return r.kind === "tray_entry" })) return []
  return rows
}
