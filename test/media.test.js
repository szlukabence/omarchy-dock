const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const Media = loadEngine("media.js")

function player(bus, entry) {
  return { bus, desktop_entry: entry, identity: "Demo", playing: false, progress: null, can_next: false, can_previous: false }
}

test("a_player_belongs_to_the_icon_it_names", () => {
  assert.ok(Media.belongsTo(player("org.mpris.MediaPlayer2.spotify", "spotify"), "spotify"))
  assert.ok(Media.belongsTo(player("org.mpris.MediaPlayer2.spotify", "Spotify"), "spotify"))
  assert.ok(!Media.belongsTo(player("org.mpris.MediaPlayer2.spotify", "spotify"), "chromium"))
})

test("a_player_without_a_desktop_entry_matches_by_bus_name", () => {
  assert.ok(Media.belongsTo(player("org.mpris.MediaPlayer2.mpv", ""), "mpv"))
  // A browser instance suffix must not match the browser loosely.
  assert.ok(!Media.belongsTo(player("org.mpris.MediaPlayer2.chromium.instance42", ""), "chromium"))
  // A bus name outside the MPRIS prefix belongs to nothing.
  assert.ok(!Media.belongsTo(player("org.example.mpv", ""), "mpv"))
})

test("progress_is_clamped_and_unknown_without_a_length", () => {
  assert.equal(Media.progress(50, 0), null)
  assert.equal(Media.progress(50, -1), null)
  assert.equal(Media.progress(50, 200), 0.25)
  // Players overshoot at track change.
  assert.equal(Media.progress(900, 200), 1)
  assert.equal(Media.progress(-5, 200), 0)
})

test("a_ring_without_a_length_is_full", () => {
  const p = player("b", "e")
  p.playing = true
  assert.deepEqual(Media.ringState(p), { progress: 1, alpha: 1 })
})

test("a_paused_ring_is_half_bright", () => {
  const p = player("b", "e")
  p.progress = 0.25
  assert.deepEqual(Media.ringState(p), { progress: 0.25, alpha: 0.5 })
})

function live(over) {
  return Object.assign({ title: "", artist: "", identity: "Demo Player", playing: true, can_next: true, can_previous: false, bus: "org.mpris.MediaPlayer2.demo" }, over || {})
}

test("now_playing_reads_title_artist_or_identity", () => {
  assert.equal(Media.nowPlayingRows(live({ title: "Song", artist: "Band" }))[0].text, "Song — Band")
  assert.equal(Media.nowPlayingRows(live({ title: "Song" }))[0].text, "Song")
  assert.equal(Media.nowPlayingRows(live())[0].text, "Demo Player")
  assert.equal(Media.nowPlayingRows(live({ artist: "Band" }))[0].text, "Demo Player — Band")
})

test("the_controls_row_carries_what_the_player_can_do", () => {
  const rows = Media.nowPlayingRows(live({ playing: false, can_next: true, can_previous: false }))
  assert.deepEqual(rows.map(r => r.kind), ["now_playing", "media_controls", "separator"])
  assert.deepEqual(rows[1], { kind: "media_controls", bus: "org.mpris.MediaPlayer2.demo", can_previous: false, playing: false, can_next: true })
})
