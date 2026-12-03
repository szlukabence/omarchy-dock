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
