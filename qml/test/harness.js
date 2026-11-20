// Loads a QML engine file (`.pragma library` JavaScript) into node.
//
// The engine files ship as QML JavaScript resources: they have a
// `.pragma library` line, `.import "x.js" as X` lines, and no module
// exports. This evaluates one as plain source in a function scope, passes
// each import in as the variable it is imported as, and returns every
// top-level function and var. The shipped files carry no test-only code.

const fs = require("fs")
const path = require("path")

const ENGINE = path.join(__dirname, "..", "plugin", "engine")
const cache = new Map()

function loadEngine(file) {
  if (cache.has(file)) return cache.get(file)
  let source = fs.readFileSync(path.join(ENGINE, file), "utf8")
  source = source.replace(/^\.pragma library\s*$/m, "")

  const imports = []
  source = source.replace(/^\.import\s+"([^"]+)"\s+as\s+([A-Za-z_$][\w$]*)\s*$/gm, (_, f, name) => {
    imports.push({ file: f, name })
    return ""
  })

  const names = [
    ...source.matchAll(/^function ([A-Za-z_$][\w$]*)/gm),
    ...source.matchAll(/^var ([A-Za-z_$][\w$]*)/gm),
  ].map(m => m[1])

  const body = source + "\nreturn {" + names.map(n => `${n}: ${n}`).join(",") + "};"
  const api = new Function(...imports.map(i => i.name), body)(...imports.map(i => loadEngine(i.file)))
  cache.set(file, api)
  return api
}

module.exports = { loadEngine }
