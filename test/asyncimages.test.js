const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

// An icon file that never finishes reading (a FIFO, a stalled network mount)
// must not freeze the shell: every image the dock draws loads on Qt's image
// thread, never on the GUI thread. Checked live with a FIFO as an app icon.
test("every_image_loads_off_the_gui_thread", () => {
  const root = path.join(__dirname, "..")
  const sync = []
  for (const file of fs.readdirSync(root).filter(f => f.endsWith(".qml"))) {
    const lines = fs.readFileSync(path.join(root, file), "utf8").split("\n")
    lines.forEach((line, i) => {
      const m = line.match(/^(\s*)(Image|IconImage|AnimatedImage|BorderImage)\s*\{/)
      if (!m) return
      let async = false
      for (let j = i + 1; j < lines.length; j++) {
        const indent = lines[j].match(/^\s*/)[0].length
        if (lines[j].trim() === "}" && indent === m[1].length) break
        if (indent === m[1].length + 2 && /^\s*asynchronous:\s*true\b/.test(lines[j])) async = true
      }
      if (!async) sync.push(file + ":" + (i + 1))
    })
  }
  assert.deepEqual(sync, [])
})

// The image thread is shared by the whole shell, so it must not be the one
// that waits on a file either: a local icon file reaches an image only as the
// copy bin/iconstage made (bounded in bytes and time), through the dock's
// lookups. Checked live with a FIFO as a tray item's icon and as an app icon.
function imageSources() {
  const root = path.join(__dirname, "..")
  const out = []
  for (const file of fs.readdirSync(root).filter(f => f.endsWith(".qml"))) {
    const lines = fs.readFileSync(path.join(root, file), "utf8").split("\n")
    lines.forEach((line, i) => {
      const m = line.match(/^(\s*)(Image|IconImage|AnimatedImage|BorderImage)\s*\{/)
      if (!m) return
      for (let j = i + 1; j < lines.length; j++) {
        const indent = lines[j].match(/^\s*/)[0].length
        if (lines[j].trim() === "}" && indent === m[1].length) break
        if (indent !== m[1].length + 2 || !/^\s*source:/.test(lines[j])) continue
        let expr = lines[j]
        for (let k = j + 1; k < lines.length && lines[k].match(/^\s*/)[0].length > indent; k++) expr += "\n" + lines[k]
        out.push({ where: file + ":" + (j + 1), expr })
      }
    })
  }
  return out
}

test("every_image_source_comes_from_a_staged_lookup", () => {
  const sources = imageSources()
  assert.ok(sources.length >= 4)
  const raw = sources.filter(s => !/\b(iconFor|trayIconFor|iconSource)\(/.test(s.expr)
    || /file:\/\//.test(s.expr) || /\?\s*[\w.]*\.icon\s*$/m.test(s.expr))
  assert.deepEqual(raw.map(s => s.where), [])
})

test("lookups_hand_over_files_only_as_iconstage_copies", () => {
  const root = path.join(__dirname, "..")
  const lookup = fs.readFileSync(path.join(root, "IconLookup.qml"), "utf8")
  assert.match(lookup, /helper\.command = \["timeout", "-k", "2", "10", binDir \+ "\/iconstage"\]\.concat\(args\)/)
  // A file's URL is made of what the helper printed, and nowhere else (the
  // other one is compared with, to tell which copies are still used).
  assert.deepEqual(lookup.match(/fileUrl\((?!path\))[^)]*\)/g), ["fileUrl(c)", "fileUrl(printed.text)"])
  const grid = fs.readFileSync(path.join(root, "AppGrid.qml"), "utf8")
  const body = grid.slice(grid.indexOf("function iconSource("), grid.indexOf("function openMenu("))
  assert.doesNotMatch(body, /"file:\/\/" \+/)
  assert.doesNotMatch(body, /return value\b/)
})
