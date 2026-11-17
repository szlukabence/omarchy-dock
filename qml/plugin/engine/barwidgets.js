.pragma library

// Taking Omarchy's own dock and the bar's workspace widget out of the way
// (src/bar_widgets.rs on branch dev). Pure: placement logic, the record
// texts, and (further down) the planners, which run against injected
// effects so node can drive them with a fake shell and a fake clock.
//
// A *view* is what bin/swaphelper prints: {layout: {left, center, right:
// [id|null]}, disabledPlugins: [id]}. A *placement* is {section, index,
// after: id|null, before: id|null}.

var WORKSPACES = "omarchy.workspaces"
var OMARCHY_DOCK = "omarchy.dock"
var WIDGET_RECORD = "hidden-bar-widget-omarchy.workspaces.json"
var PLUGIN_RECORD = "switched-off-plugin-omarchy.dock.json"

var SECTIONS = ["left", "center", "right"]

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

// Whether `omarchy-shell shell listPlugins` output names plugin `id`.
function pluginKnown(text, id) {
  var list
  try { list = JSON.parse(text) } catch (e) { return false }
  if (!Array.isArray(list)) return false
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
  if (v.after !== null && typeof v.after !== "string") return null
  if (v.before !== null && typeof v.before !== "string") return null
  return { section: v.section, index: v.index, after: v.after, before: v.before }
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
