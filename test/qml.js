// Runs the dock's own QML components in a Quickshell of their own, without a
// desktop: no compositor, no session bus, a home and a runtime folder of the
// test's. For what only the real thing can tell, such as which signals a
// process that never started sends.
//
// `body` is what goes inside ShellRoot. It calls report(value) once; the
// value comes back.

const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn, spawnSync } = require("node:child_process")

const ROOT = path.join(__dirname, "..")
const found = spawnSync("sh", ["-c", "command -v qs"]).status === 0
// CI installs it, so there a missing one is a failure, never a skip.
const skip = !found && !process.env.CI ? "Quickshell (qs) is not installed" : false

// A scratch folder with links to every program but the ones in `without`, for
// a PATH on which those cannot be started.
function binWithout(dir, without) {
  const bin = path.join(dir, "bin")
  fs.mkdirSync(bin)
  for (const name of fs.readdirSync("/usr/bin"))
    if (!without.includes(name)) fs.symlinkSync(path.join("/usr/bin", name), path.join(bin, name))
  return bin
}

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-qml-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const d of ["home", "run", "config"]) fs.mkdirSync(path.join(dir, d), { mode: 0o700 })
  return dir
}

function runQml(dir, body, { env = {}, timeout = 25000 } = {}) {
  const config = path.join(dir, "config")
  fs.symlinkSync(ROOT, path.join(config, "plugin"))
  fs.writeFileSync(path.join(config, "shell.qml"), `import QtQuick
import Quickshell
import Quickshell.Io
import "plugin"
ShellRoot {
  id: test
  readonly property string dir: ${JSON.stringify(dir)}
  function report(value) { console.log("REPORT " + encodeURIComponent(JSON.stringify(value))); Qt.quit() }
${body}
}
`)
  return new Promise((resolve, reject) => {
    const qs = spawn("qs", ["--no-color", "-p", config], { env: {
      PATH: "/usr/bin", HOME: path.join(dir, "home"), XDG_RUNTIME_DIR: path.join(dir, "run"), LANG: "C.UTF-8",
      QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", ...env } })
    let out = ""
    qs.stdout.on("data", d => { out += d })
    qs.stderr.on("data", d => { out += d })
    const timer = setTimeout(() => qs.kill("SIGKILL"), timeout)
    qs.on("error", reject)
    qs.on("close", () => {
      clearTimeout(timer)
      const m = out.match(/REPORT (\S+)/)
      if (m) resolve(JSON.parse(decodeURIComponent(m[1])))
      else reject(new Error("no report from Quickshell:\n" + out))
    })
  })
}

module.exports = { skip, scratch, runQml, binWithout }
