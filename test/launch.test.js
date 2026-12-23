const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

// What the shell starts itself lands in Hyprland's own service, where a
// kernel OOM kill ends the session. Whatever opens an app goes through
// Desktop.appArgv, inAppSlice or shellInAppSlice.
test("nothing_opens_an_app_inside_the_compositors_service", () => {
  const root = path.join(__dirname, "..")
  const hits = []
  for (const file of fs.readdirSync(root).filter(f => f.endsWith(".qml")))
    fs.readFileSync(path.join(root, file), "utf8").split("\n").forEach((line, i) => {
      if (/execDetached\(\[\s*"(xdg-open|gio)"/.test(line)) hits.push(file + ":" + (i + 1))
      if (/Dispatch\.execExpr\(/.test(line) && !/InAppSlice|inAppSlice|case "exec":/.test(line)) hits.push(file + ":" + (i + 1))
    })
  assert.deepEqual(hits, [])
})
