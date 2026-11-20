const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const path = require("path")

// The shell runs QML JavaScript on Qt's V4 engine, which lacks these ES2019+
// methods; node has them, so only this scan catches a use.
const BANNED = [
  /(?<![A-Za-z0-9_$])(?<!Border)\.flat\(/, // Border.flat( is a QML type function, not Array.flat
  /\.trimEnd\(/, /\.trimStart\(/, /\.trimRight\(/, /\.trimLeft\(/,
  /\.matchAll\(/, /\.replaceAll\(/, /\.at\(/, /\.flatMap\(/,
  /\.findLast\(/, /\.findLastIndex\(/, /Object\.fromEntries/,
]
const PLUGIN = path.join(__dirname, "..", "plugin")

test("engine_uses_only_what_the_shell_runs", () => {
  const files = []
  for (const dir of [path.join(PLUGIN, "engine"), PLUGIN])
    for (const f of fs.readdirSync(dir))
      if (f.endsWith(".js") || f.endsWith(".qml")) files.push(path.join(dir, f))
  const hits = []
  for (const file of files) {
    fs.readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, "")
      for (const re of BANNED) if (re.test(code)) hits.push(`${path.relative(PLUGIN, file)}:${i + 1}: ${line.trim()}`)
    })
  }
  assert.deepEqual(hits, [])
})
