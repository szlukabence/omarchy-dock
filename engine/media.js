.pragma library

// Media players (src/media.rs). Quickshell's Mpris service reads the bus;
// this file holds the rules. Titles and artists are never stored in the
// engine: nowPlayingRows takes them from the live player when a menu opens.

var MPRIS_PREFIX = "org.mpris.MediaPlayer2."
var GLYPH_PREVIOUS = ""
var GLYPH_PAUSE = ""
var GLYPH_PLAY = ""
var GLYPH_NEXT = ""

// Whether the player belongs to the dock item with desktop id `key`: by the
// DesktopEntry it declares, else by its bus name suffix. Exact matches only,
// ignoring case.
function belongsTo(player, key) {
  var lower = String(key).toLowerCase()
  if (player.desktop_entry !== "") return player.desktop_entry.toLowerCase() === lower
  if (player.bus.indexOf(MPRIS_PREFIX) !== 0) return false
  return player.bus.slice(MPRIS_PREFIX.length).toLowerCase() === lower
}

// Fraction of the track played, 0..1, or null when the length is unknown.
function progress(positionS, lengthS) {
  if (!(lengthS > 0)) return null
  return Math.min(1, Math.max(0, positionS / lengthS))
}

// What the ring draws: a player with no known length is a full ring.
function ringState(player) {
  return { progress: player.progress === null ? 1 : player.progress, alpha: player.playing ? 1 : 0.5 }
}

// The top of the window menu. `live` is read from the live player when the
// menu opens: {title, artist, identity, playing, can_next, can_previous, bus}.
function nowPlayingRows(live) {
  var text = live.title !== "" ? live.title : live.identity
  if (live.artist !== "") text += " — " + live.artist
  return [
    { kind: "now_playing", text: text },
    { kind: "media_controls", bus: live.bus, can_previous: live.can_previous, playing: live.playing, can_next: live.can_next },
    { kind: "separator" },
  ]
}
