const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")

test("an_engine_file_loads_with_its_imports", () => {
  const v = loadEngine("version.js")
  assert.equal(v.engineName(), "omarchy-dock-qml")
})
