const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const I = loadEngine("icons.js")

test("scalable_beats_the_largest_bitmap_which_beats_smaller_ones", () => {
  const c = I.fallbackIconPaths("app", [], ["/d"])
  const at = p => c.indexOf(p)
  assert.ok(at("/d/icons/hicolor/scalable/apps/app.svg") >= 0)
  assert.ok(at("/d/icons/hicolor/scalable/apps/app.svg") < at("/d/icons/hicolor/512x512/apps/app.png"))
  assert.ok(at("/d/icons/hicolor/512x512/apps/app.png") < at("/d/icons/hicolor/48x48/apps/app.png"))
})

test("an_icon_at_a_size_the_theme_does_not_list_is_still_found", () => {
  assert.ok(I.fallbackIconPaths("aionui", [], ["/d"]).includes("/d/icons/hicolor/1024x1024/apps/aionui.png"))
})

test("pixmaps_are_the_last_resort_and_earlier_dirs_win", () => {
  const c = I.fallbackIconPaths("app", [], ["/home", "/usr"])
  const at = p => c.indexOf(p)
  assert.ok(at("/home/icons/hicolor/48x48/apps/app.png") < at("/home/pixmaps/app.png"))
  assert.ok(at("/home/pixmaps/app.xpm") < at("/usr/icons/hicolor/scalable/apps/app.svg"))
})

test("an_absolute_icon_path_is_tried_first", () => {
  assert.deepEqual(I.fallbackIconPaths("/opt/app/icon.png", ["/x"], ["/d"]), ["/opt/app/icon.png"])
})

test("user_icon_paths_come_before_pixmaps", () => {
  const c = I.fallbackIconPaths("app", ["/mine"], ["/d"])
  assert.equal(c[0], "/mine/app.svg")
  assert.ok(c.indexOf("/mine/app.png") < c.indexOf("/d/icons/hicolor/scalable/apps/app.svg"))
})

test("a_chosen_icon_theme_is_searched_first", () => {
  const c = I.themedIconPaths("kitty", "Papirus", ["/usr/share"], 48)
  assert.equal(c[0], "/usr/share/icons/Papirus/scalable/apps/kitty.svg")
  assert.equal(c[1], "/usr/share/icons/Papirus/48x48/apps/kitty.png")
  assert.equal(new Set(c).size, c.length, "no candidate twice")
})

test("no_icon_theme_means_no_themed_candidates", () => {
  assert.deepEqual(I.themedIconPaths("kitty", "", ["/usr/share"], 48), [])
})

test("an_empty_name_has_no_candidates", () => {
  assert.deepEqual(I.fallbackIconPaths("", [], ["/d"]), [])
})

// A tray item's icon as Quickshell hands it over (image://icon/NAME, with
// ?path=DIR when the item names an icon folder, or its own pixmap provider):
// what may go to the image loader as it is, and which local files have to be
// staged first (bin/iconstage).
test("tray_theme_names_and_pixmaps_go_to_the_loader_as_they_are", () => {
  assert.deepEqual(I.trayIconRequest("image://icon/nm-applet"), { kind: "direct", url: "image://icon/nm-applet" })
  assert.deepEqual(I.trayIconRequest("image://service.sni/:1.42/StatusNotifierItem/3"),
    { kind: "direct", url: "image://service.sni/:1.42/StatusNotifierItem/3" })
  assert.deepEqual(I.trayIconRequest(""), { kind: "none" })
  assert.deepEqual(I.trayIconRequest(undefined), { kind: "none" })
})

test("tray_icon_folder_is_tried_after_the_theme_and_staged", () => {
  const r = I.trayIconRequest("image://icon/hang-icon?path=/home/u/.cache/app/icons")
  assert.equal(r.kind, "files")
  assert.equal(r.theme, "hang-icon")
  assert.deepEqual(r.candidates, [
    "/home/u/.cache/app/icons/hang-icon",
    "/home/u/.cache/app/icons/hang-icon.png",
    "/home/u/.cache/app/icons/hang-icon.svg",
    "/home/u/.cache/app/icons/hang-icon.xpm",
  ])
})

test("tray_icon_folder_uses_only_the_names_last_part", () => {
  const r = I.trayIconRequest("image://icon/sub/dir/tray.png?path=/opt/app/")
  assert.equal(r.theme, "")
  assert.equal(r.candidates[0], "/opt/app/tray.png")
})

test("tray_absolute_icon_names_are_staged_never_loaded_directly", () => {
  assert.deepEqual(I.trayIconRequest("image://icon//tmp/x/icon.png"),
    { kind: "files", theme: "", candidates: ["/tmp/x/icon.png"] })
  assert.deepEqual(I.trayIconRequest("/srv/icon.png"),
    { kind: "files", theme: "", candidates: ["/srv/icon.png"] })
  assert.deepEqual(I.trayIconRequest("file:///srv/my%20icon.png"),
    { kind: "files", theme: "", candidates: ["/srv/my icon.png"] })
})

test("tray_relative_paths_without_a_folder_load_nothing", () => {
  assert.deepEqual(I.trayIconRequest("image://icon/../../etc/x.png"), { kind: "none" })
  assert.deepEqual(I.trayIconRequest("file://relative.png"), { kind: "none" })
})

// ── names that may reach Qt's icon theme (scan finding F2) ───────────────
// Qt joins a theme name onto its search folders and opens what it finds,
// bypassing bin/iconstage, so only plain names may go there.
test("only_plain_names_are_icon_theme_names", () => {
  for (const ok of ["firefox", "org.gnome.Nautilus", "libreoffice-writer", "steam_icon_570",
                    "chrome-x.com__-Default", "c++", "Alacritty", "nm-signal-75"])
    assert.equal(I.themeIconName(ok), true, ok)
  for (const bad of ["", ".", "..", "../x", "a/b", "/abs", "x?path=/tmp", "a#b", "a b", "~x",
                     "..hidden", ".x", "a\nb", "%2e%2e", "x\\y", null, undefined])
    assert.equal(I.themeIconName(bad), false, String(bad))
})

test("a_tray_name_that_is_not_a_plain_name_loads_nothing", () => {
  assert.deepEqual(I.trayIconRequest("image://icon/x?foo=1"), { kind: "none" })
  assert.deepEqual(I.trayIconRequest("image://icon/.."), { kind: "none" })
  assert.deepEqual(I.trayIconRequest("image://icon/nm-signal-75"), { kind: "direct", url: "image://icon/nm-signal-75" })
  // A ?path= item keeps its staged files but no unusable theme name.
  assert.equal(I.trayIconRequest("image://icon/a b?path=/opt/x").theme, "")
})
