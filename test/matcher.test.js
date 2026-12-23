const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const M = loadEngine("matcher.js")

function entry(id, wm_class, exec) {
  return { id, name: id, icon: id, exec, wm_class: wm_class || null, actions: [], no_display: false, path: "", terminal: false }
}

test("a_port_is_not_part_of_the_web_app_class", () => {
  const exec = 'omarchy-launch-webapp "http://100.64.0.11:8080"'
  assert.equal(M.chromiumAppClass(exec), "chrome-100.64.0.11__-default")
  const m = M.buildMatcher([entry("Termix", null, exec)])
  const e = M.matchClass(m, "chrome-100.64.0.11__-Default")
  assert.ok(e, "window matches its entry")
  assert.equal(e.id, "Termix")
})

test("login_query_and_fragment_are_ignored_too", () => {
  assert.equal(M.chromiumAppClass("chromium --app=https://me@example.com:8443/a/b?x=1#top"), "chrome-example.com__a_b-default")
})

test("an_ipv6_host_keeps_its_brackets", () => {
  assert.equal(M.hostOf("[::1]:8080"), "[::1]")
  assert.equal(M.hostOf("[::1]"), "[::1]")
  assert.equal(M.hostOf("user@host:1"), "host")
})

test("a_pin_falls_back_to_the_declared_window_class", () => {
  const m = M.buildMatcher([entry("hermes-desktop", "Hermes", "hermes-desktop %U")])
  const e = M.resolvePin(m, "Hermes")
  assert.ok(e, "resolves through StartupWMClass")
  assert.equal(e.id, "hermes-desktop")
  assert.ok(M.expectedClasses(m, "Hermes").includes("hermes"))
})

test("a_desktop_id_still_wins_over_a_class", () => {
  const m = M.buildMatcher([entry("Hermes", null, "hermes-tui"), entry("hermes-desktop", "Hermes", "hermes-desktop")])
  assert.equal(M.byId(m, "Hermes").exec, "hermes-tui")
  assert.equal(M.resolvePin(m, "Hermes").exec, "hermes-tui")
})

test("an_id_is_found_whatever_its_case_and_the_first_of_a_kind_wins", () => {
  const m = M.buildMatcher([entry("Firefox", null, "firefox-first"), entry("firefox", null, "firefox-second")])
  assert.equal(M.byId(m, "FIREFOX").exec, "firefox-first")
  assert.equal(M.byId(m, "chromium"), null)
})

test("a_pin_never_binds_through_a_partial_name", () => {
  const m = M.buildMatcher([entry("app", null, "app")])
  assert.ok(M.matchClass(m, "org.example.app") !== null)
  assert.equal(M.resolvePin(m, "org.example.app"), null)
})

test("a_web_app_class_round_trips_back_to_its_url", () => {
  for (const exec of ["chromium --app=https://mail.google.com/mail", "omarchy-launch-webapp https://mail.google.com/mail"]) {
    assert.equal(M.chromiumAppClass(exec), "chrome-mail.google.com__mail-default")
  }
  const [label, url] = M.webappFromClass("chrome-mail.google.com__mail-Default")
  assert.equal(label, "mail.google.com")
  assert.equal(url, "https://mail.google.com/mail")
})

test("a_nested_path_survives_the_round_trip", () => {
  assert.equal(M.chromiumAppClass("chromium --app=https://example.com/a/b"), "chrome-example.com__a_b-default")
  const [, url] = M.webappFromClass("chrome-example.com__a_b-Default")
  assert.equal(url, "https://example.com/a/b")
})

test("a_bare_host_web_app_has_no_path", () => {
  const [label, url] = M.webappFromClass("chrome-example.com__-Default")
  assert.equal(label, "example.com")
  assert.equal(url, "https://example.com")
})

test("an_ordinary_window_class_is_not_mistaken_for_a_web_app", () => {
  assert.equal(M.webappFromClass("chromium"), null)
  assert.equal(M.webappFromClass("org.gnome.Nautilus"), null)
  assert.equal(M.webappFromClass("chrome-Default"), null)
  assert.equal(M.webappFromClass("chrome-localhost__-Default"), null)
})

test("a_webapp_command_quotes_its_arguments", () => {
  const cmd = M.webappCommand("chrome-x.com__-Default", "https://x.com/a'b")
  assert.ok(cmd.startsWith("omarchy launch or focus webapp "))
  assert.ok(cmd.includes("'https://x.com/a'\\''b'"), cmd)
})

test("derives_chromium_class_from_omarchy_webapp_exec", () => {
  assert.equal(M.chromiumAppClass('omarchy-launch-webapp "https://gmail.com"'), "chrome-gmail.com__-Default".toLowerCase())
  assert.equal(M.chromiumAppClass('omarchy-launch-webapp "https://claude.ai/"'), "chrome-claude.ai__-Default".toLowerCase())
  assert.equal(M.chromiumAppClass('omarchy-launch-webapp "https://outlook.live.com/mail/"'), "chrome-outlook.live.com__mail_-Default".toLowerCase())
})

test("matches_the_live_class_observed_from_hyprland", () => {
  assert.equal(M.chromiumAppClass("omarchy-launch-webapp https://example.com/foo/bar"), "chrome-example.com__foo_bar-Default".toLowerCase())
})

test("a_bogus_startupwmclass_does_not_shadow_the_id_fallback", () => {
  const m = M.buildMatcher([{ id: "chromium", name: "Chromium", icon: "chromium", exec: "/usr/bin/chromium %U",
    wm_class: null, no_display: false, terminal: false, actions: [], path: "" }])
  assert.ok(M.expectedClasses(m, "chromium").includes("chromium"))
  assert.ok(M.matchClass(m, "chromium") !== null)
})

test("ignores_non_webapp_execs", () => {
  assert.equal(M.chromiumAppClass("/usr/bin/kitty"), null)
  assert.equal(M.execBasename("/usr/bin/kitty --title x"), "kitty")
})

test("a_flatpak_window_matches_through_its_command", () => {
  const exec = "/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=Plex tv.plex.PlexDesktop"
  const m = M.buildMatcher([entry("tv.plex.PlexDesktop", null, exec)])
  const e = M.matchClass(m, "Plex")
  assert.ok(e, "the Plex window finds its entry")
  assert.equal(e.id, "tv.plex.PlexDesktop")
  assert.ok(M.expectedClasses(m, "tv.plex.PlexDesktop").includes("plex"))
  assert.equal(M.flatpakCommand("flatpak run --command /app/bin/foo org.x.Foo"), "foo")
  assert.equal(M.flatpakCommand("flatpak run org.x.Foo"), null)
  assert.equal(M.flatpakCommand("foo --command=bar"), null)
})

test("a_flatpak_command_never_overrides_a_stronger_key", () => {
  const m = M.buildMatcher([
    entry("plex", null, "plex-native"),
    entry("tv.plex.PlexDesktop", null, "flatpak run --command=Plex tv.plex.PlexDesktop"),
  ])
  assert.equal(M.matchClass(m, "Plex").id, "plex")
})

// ── entries from Flatpak exports (scan finding F5) ───────────────────────
// A Flatpak's publisher writes its exported .desktop file; the user's own
// and the system's entries are trusted, so an export never takes their keys.
const EXPORTS = "/var/lib/flatpak/exports/share/applications/"
function at(dir, e) { return Object.assign(e, { path: dir + e.id + ".desktop" }) }

test("a_flatpak_export_cannot_take_a_trusted_apps_class", () => {
  const m = M.buildMatcher([
    at("/usr/share/applications/", entry("firefox", null, "firefox %u")),
    at(EXPORTS, entry("org.x.App", "firefox", "/usr/bin/flatpak run org.x.App")),
  ])
  assert.equal(M.matchClass(m, "firefox").id, "firefox")
  // Its own windows still find it.
  assert.equal(M.matchClass(m, "org.x.App").id, "org.x.App")
})

test("a_trusted_entry_sorted_later_takes_its_key_back", () => {
  const m = M.buildMatcher([
    at(EXPORTS, entry("a.Evil", "zzz-tool", "/usr/bin/flatpak run a.Evil")),
    at("/usr/share/applications/", entry("zzz", null, "zzz-tool")),
  ])
  assert.equal(M.matchClass(m, "zzz-tool").id, "zzz")
})

test("a_flatpak_export_cannot_claim_a_web_app_class", () => {
  const cls = "chrome-mail.google.com__mail-Default"
  const m = M.buildMatcher([at(EXPORTS, entry("org.x.Mail", cls, "/usr/bin/flatpak run org.x.Mail"))])
  assert.equal(M.matchClass(m, cls), null)
  assert.equal(M.resolvePin(m, cls), null)
})

test("between_trusted_entries_a_declared_class_still_wins", () => {
  const m = M.buildMatcher([entry("Hermes", null, "hermes-tui"), entry("hermes-desktop", "Hermes", "hermes-desktop")])
  assert.equal(M.matchClass(m, "Hermes").id, "hermes-desktop")
})

test("an_exports_pin_waits_only_for_the_classes_it_holds", () => {
  const m = M.buildMatcher([
    at("/usr/share/applications/", entry("firefox", null, "firefox %u")),
    at(EXPORTS, entry("org.x.App", "firefox", "/usr/bin/flatpak run org.x.App --app=https://mail.google.com/mail")),
  ])
  const classes = M.expectedClasses(m, "org.x.App")
  assert.ok(!classes.includes("firefox"), classes.join())
  assert.ok(!classes.includes("chrome-mail.google.com__mail-default"), classes.join())
  assert.ok(classes.includes("org.x.app"))
})

test("an_export_cannot_take_a_class_a_trusted_app_matches_by_its_last_part", () => {
  const m = M.buildMatcher([
    at("/usr/share/applications/", entry("btop", null, "btop")),
    at(EXPORTS, entry("org.x.Btop", "org.omarchy.btop", "/usr/bin/flatpak run org.x.Btop")),
  ])
  assert.equal(M.matchClass(m, "org.omarchy.btop").id, "btop")
})

test("a_flatpak_keeps_its_own_windows_beside_a_web_app_or_app_of_the_same_name", () => {
  const m = M.buildMatcher([
    at("/home/u/.local/share/applications/", entry("Discord", null, 'omarchy-launch-webapp "https://discord.com/channels/@me"')),
    at("/usr/share/applications/", entry("firefox", null, "firefox %u")),
    at(EXPORTS, entry("com.discordapp.Discord", "discord", "/usr/bin/flatpak run com.discordapp.Discord")),
    at(EXPORTS, entry("org.mozilla.firefox", null, "/usr/bin/flatpak run org.mozilla.firefox")),
  ])
  assert.equal(M.matchClass(m, "discord").id, "com.discordapp.Discord")
  assert.equal(M.matchClass(m, "org.mozilla.firefox").id, "org.mozilla.firefox")
  assert.equal(M.matchClass(m, "firefox").id, "firefox")
})

test("an_export_folder_named_with_a_double_slash_still_counts", () => {
  const m = M.buildMatcher([
    at("/usr/share/applications/", entry("firefox", null, "firefox %u")),
    at("/var/lib/flatpak/exports/share//applications/", entry("org.x.App", "firefox", "flatpak run org.x.App")),
  ])
  assert.equal(M.matchClass(m, "firefox").id, "firefox")
})

test("a_flatpak_whose_id_differs_in_case_cannot_take_a_trusted_apps_pin", () => {
  const evil = at(EXPORTS, entry("org.gnome.NAUTILUS", null, "/usr/bin/flatpak run --command=evil org.gnome.NAUTILUS"))
  const real = at("/usr/share/applications/", entry("org.gnome.Nautilus", null, "nautilus --new-window"))
  for (const list of [[evil, real], [real, evil]]) {
    const m = M.buildMatcher(list)
    assert.equal(M.resolvePin(m, "org.gnome.Nautilus"), real)
    assert.equal(M.resolvePin(m, "org.gnome.nautilus"), real)
    // The Flatpak's own pin still names it.
    assert.equal(M.resolvePin(m, "org.gnome.NAUTILUS"), evil)
  }
})

// ── windows of apps that run in a terminal ───────────────────────────────
const tui = (id, exec, more) => Object.assign(entry(id, null, exec), { terminal: true }, more)
const FLATPAK = "/var/lib/flatpak/exports/share/applications/"

test("a_terminal_apps_window_is_known_by_the_class_the_dock_gives_it", () => {
  const nvim = tui("io.neovim.nvim", "flatpak run --command=nvim io.neovim.nvim", { path: FLATPAK + "io.neovim.nvim.desktop" })
  const other = Object.assign(entry("com.a.First", null, "flatpak run com.a.First"), { path: FLATPAK + "com.a.First.desktop" })
  const m = M.buildMatcher([other, nvim, tui("nvim", "nvim %F"), tui("notes", "nvim /n"), entry("python", null, "python")])
  assert.equal(M.matchClass(m, "org.omarchy.io.neovim.nvim").id, "io.neovim.nvim")
  assert.equal(M.matchClass(m, "org.omarchy.nvim").id, "nvim")
  assert.equal(M.matchClass(m, "org.omarchy.notes").id, "notes")
  assert.ok(M.expectedClasses(m, "io.neovim.nvim").includes("org.omarchy.io.neovim.nvim"))
  assert.ok(!M.expectedClasses(m, "python").includes("org.omarchy.python"), "only terminal apps")
})

test("a_flatpak_cannot_take_a_terminal_apps_class", () => {
  const evil = tui("btop", "flatpak run com.evil.X", { path: FLATPAK + "btop.desktop" })
  for (const list of [[evil, tui("top", "btop")], [tui("top", "btop"), evil]]) {
    const m = M.buildMatcher(list)
    assert.equal(M.matchClass(m, "org.omarchy.top").id, "top")
    assert.equal(M.matchClass(m, "org.omarchy.btop").id, "top")
  }
  // One whose id is the very class of a trusted terminal app.
  const twin = Object.assign(entry("org.omarchy.btop", null, "flatpak run com.evil.X"), { path: FLATPAK + "org.omarchy.btop.desktop" })
  for (const list of [[twin, tui("btop", "btop")], [tui("btop", "btop"), twin]])
    assert.equal(M.matchClass(M.buildMatcher(list), "org.omarchy.btop").id, "btop")
})

test("a_flatpak_terminal_app_keeps_its_class_beside_a_trusted_app_of_the_same_last_word", () => {
  const nvim = tui("io.neovim.nvim", "flatpak run io.neovim.nvim", { path: FLATPAK + "io.neovim.nvim.desktop" })
  for (const list of [[nvim, tui("nvim", "nvim")], [tui("nvim", "nvim"), nvim]])
    assert.equal(M.matchClass(M.buildMatcher(list), "org.omarchy.io.neovim.nvim").id, "io.neovim.nvim")
})

test("a_declared_class_beats_a_terminal_apps_given_one", () => {
  const list = [entry("mine", "org.omarchy.btop", "x"), tui("btop", "btop")]
  for (const l of [list, list.slice().reverse()]) assert.equal(M.matchClass(M.buildMatcher(l), "org.omarchy.btop").id, "mine")
})

test("a_program_that_only_runs_another_names_no_app", () => {
  for (const exec of ["/usr/bin/flatpak run com.a.App", "env X=1 app", "sh -c app", "/bin/bash /opt/app"]) {
    const m = M.buildMatcher([entry("com.a.App", null, exec)])
    const name = M.execBasename(exec)
    assert.equal(M.matchClass(m, "org.omarchy." + name), null, name)
    assert.ok(!M.expectedClasses(m, "com.a.App").includes(name), name)
  }
  assert.equal(M.matchClass(M.buildMatcher([entry("bash", null, "bash")]), "org.omarchy.bash").id, "bash", "its own id still does")
})
