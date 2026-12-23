const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const G = loadEngine("appgrid.js")

function e(id, name, more) {
  return Object.assign({ id, name, icon: "", exec: id, wm_class: null, no_display: false, terminal: false,
    actions: [], path: "", generic_name: "", comment: "", keywords: [] }, more || {})
}

test("lists_apps_by_name_without_hidden_ones", () => {
  const list = [e("b", "beta"), e("a", "Alpha"), e("h", "Hidden", { no_display: true }), e("x", "Excluded")]
  const out = G.gridApps(list, "", { x: true })
  assert.deepEqual(out.map(a => a.id), ["a", "b"])
})

test("filter_ranks_a_name_prefix_first_and_needs_every_word", () => {
  const list = [e("org.gnome.Files", "Files"), e("firefox", "Firefox"), e("fm", "Profile Manager")]
  assert.deepEqual(G.gridApps(list, "fi", {}).map(a => a.id), ["org.gnome.Files", "firefox", "fm"])
  assert.deepEqual(G.gridApps(list, "pro man", {}).map(a => a.id), ["fm"])
  assert.deepEqual(G.gridApps(list, "zzz", {}), [])
})

test("filter_matches_generic_name_keywords_and_acronym", () => {
  const list = [e("org.gnome.Nautilus", "Files", { generic_name: "File Manager" }),
    e("vlc", "VLC", { keywords: ["video", "player"] }), e("lo", "LibreOffice Writer")]
  assert.deepEqual(G.gridApps(list, "manager", {}).map(a => a.id), ["org.gnome.Nautilus"])
  assert.deepEqual(G.gridApps(list, "video", {}).map(a => a.id), ["vlc"])
  assert.deepEqual(G.gridApps(list, "low", {}).map(a => a.id), ["lo"])
})

test("parses_launcher_hides_ignoring_blank_lines_and_desktop_suffix", () => {
  assert.deepEqual(G.parseHides("btop\n\n  cmake-gui.desktop \n"), { "btop": true, "cmake-gui": true })
  assert.deepEqual(G.parseHides(""), {})
})

test("launches_terminal_apps_through_the_tui_launcher", () => {
  assert.equal(G.launchCommand(e("nvim", "Neovim", { exec: "nvim %F", terminal: true })), "omarchy-launch-tui nvim")
  assert.equal(G.launchCommand(e("top", "Top", { exec: "htop -d \"1 0\" %F", terminal: true })), "omarchy-launch-tui htop -d '1 0'")
  assert.equal(G.launchCommand(e("bad", "Bad", { exec: "htop \"open", terminal: true })), "")
  assert.equal(G.launchCommand(e("ff", "Firefox", { exec: "firefox %u" })), "firefox")
})

test("keeps_selection_inside_the_list", () => {
  assert.equal(G.moveSelection(0, -1, 5), 0)
  assert.equal(G.moveSelection(3, 7, 5), 4)
  assert.equal(G.moveSelection(2, 1, 0), 0)
})

test("desktop_files_carry_search_fields_and_show_in_lists", () => {
  const D = loadEngine("desktop.js")
  const entry = D.parseDesktopFile("/x/org.gnome.Nautilus.desktop",
    "[Desktop Entry]\nName=Files\nGenericName=File Manager\nComment=Access files\nKeywords=folder;explorer;\n" +
    "OnlyShowIn=GNOME;Hyprland;\nNotShowIn=KDE;\nExec=nautilus\n")
  assert.equal(entry.generic_name, "File Manager")
  assert.equal(entry.comment, "Access files")
  assert.deepEqual(entry.keywords, ["folder", "explorer"])
  assert.deepEqual(entry.only_show_in, ["GNOME", "Hyprland"])
  assert.deepEqual(entry.not_show_in, ["KDE"])
})

test("leaves_out_apps_not_meant_for_this_desktop", () => {
  const only = e("g", "Gnome only", { only_show_in: ["GNOME"] })
  const not = e("k", "Not here", { not_show_in: ["Hyprland"] })
  const both = e("ok", "Fine", { only_show_in: ["GNOME", "Hyprland"] })
  assert.deepEqual(G.gridApps([only, not, both, e("p", "Plain")], "", {}, ["Hyprland"]).map(a => a.id), ["ok", "p"])
  // Not knowing the desktop shows the OnlyShowIn apps' absence, not the NotShowIn ones'.
  assert.deepEqual(G.gridApps([only, not], "", {}, []).map(a => a.id), ["k"])
})

test("the_grid_makes_way_for_the_menu_and_a_workspace_change", () => {
  assert.equal(G.closesGrid("openlayer", "omarchy-menu"), true)
  assert.equal(G.closesGrid("workspacev2", "1,1"), true)
  assert.equal(G.closesGrid("openlayer", "omarchy-dock-qml-apps"), false)
  assert.equal(G.closesGrid("openlayer", "omarchy-osd"), false)
  assert.equal(G.closesGrid("closelayer", "omarchy-menu"), false)
  assert.equal(G.closesGrid("focusedmon", "DP-1,2"), false)
})

test("the_grid_closes_when_the_last_window_goes", () => {
  assert.equal(G.lastWindowGone(3, 0), true)
  assert.equal(G.lastWindowGone(3, 1), false)
  assert.equal(G.lastWindowGone(0, 0), false)
})
