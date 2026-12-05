const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

// Text's default format, AutoText, turns a string that looks like markup into
// rich text, and rich text loads the images an <img> names. Window titles,
// tray tooltips, menu entries and file names come from other programs, so
// every Text the dock draws is plain text.
test("every_text_is_plain_text", () => {
  const root = path.join(__dirname, "..")
  const loose = []
  let count = 0
  for (const file of fs.readdirSync(root).filter(f => f.endsWith(".qml"))) {
    const lines = fs.readFileSync(path.join(root, file), "utf8").split("\n")
    lines.forEach((line, i) => {
      const m = line.match(/^(\s*)(component\s+\w+\s*:\s*)?Text\s*\{/)
      if (!m) return
      count++
      let plain = false
      for (let j = i + 1; j < lines.length; j++) {
        const indent = lines[j].match(/^\s*/)[0].length
        if (lines[j].trim() === "}" && indent === m[1].length) break
        if (indent === m[1].length + 2 && /^\s*textFormat:\s*Text\.PlainText\s*$/.test(lines[j])) plain = true
      }
      if (!plain) loose.push(file + ":" + (i + 1))
    })
  }
  assert.ok(count >= 20, String(count))
  assert.deepEqual(loose, [])
})

// No other text type that could render markup.
test("no_rich_text_anywhere", () => {
  const root = path.join(__dirname, "..")
  const hits = []
  for (const file of fs.readdirSync(root).filter(f => f.endsWith(".qml"))) {
    const src = fs.readFileSync(path.join(root, file), "utf8")
    if (/Text\.(RichText|StyledText|AutoText|MarkdownText)|\b(TextEdit|TextArea)\s*\{/.test(src)) hits.push(file)
  }
  assert.deepEqual(hits, [])
})
