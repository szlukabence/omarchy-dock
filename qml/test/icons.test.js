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
