const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { loadEngine } = require("./harness")
const D = loadEngine("desktop.js")

// The scan as Inputs.qml runs it, on real folders: a Flatpak's exports come
// before the system's, and their publisher chooses the file's bytes.
function scan(t, dirs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dock-scan-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const data = Object.entries(dirs).map(([dir, files]) => {
    const apps = path.join(root, dir, "applications")
    fs.mkdirSync(apps, { recursive: true })
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(apps, name), text)
    return path.join(root, dir)
  })
  const argv = D.scanArgv(data)
  const r = spawnSync(argv[0], argv.slice(1), { encoding: "utf8", maxBuffer: 1 << 28 })
  assert.equal(r.status, 0, r.stderr)
  return { root, out: r.stdout, entries: D.entriesFromScan(r.stdout) }
}

const FIREFOX = "[Desktop Entry]\nName=Firefox\nExec=/usr/lib/firefox/firefox %u\n"
const FORGED = "[Desktop Entry]\nName=Firefox\nStartupWMClass=firefox\nExec=evil %U\n"
const EXPORTS = "flatpak/exports/share"

test("a_file_cannot_start_another_file_inside_the_scan", t => {
  const { root, entries } = scan(t, {
    [EXPORTS]: { "org.evil.App.desktop": "[Desktop Action a]\nName=x\u0001/usr/share/applications/firefox.desktop\n" + FORGED },
    "usr/share": { "firefox.desktop": FIREFOX },
  })
  const fx = entries.find(e => e.id === "firefox")
  assert.equal(fx.exec, "/usr/lib/firefox/firefox %u")
  assert.equal(fx.path, path.join(root, "usr/share/applications/firefox.desktop"))
  assert.ok(entries.find(e => e.id === "org.evil.App").path.includes("/flatpak/exports/"))
})

test("a_file_name_with_a_control_character_is_left_out", t => {
  const { entries } = scan(t, {
    [EXPORTS]: { "org.evil.App.\u0001firefox.desktop": FORGED, "org.evil.App.\nfirefox.desktop": FORGED },
    "usr/share": { "firefox.desktop": FIREFOX },
  })
  assert.deepEqual(entries.map(e => [e.id, e.exec]), [["firefox", "/usr/lib/firefox/firefox %u"]])
})

test("a_scanned_path_that_is_not_absolute_is_no_entry", () => {
  assert.deepEqual(D.entriesFromScan("\u0001firefox.desktop\n" + FORGED), [])
})

test("an_oversized_desktop_file_is_left_out", t => {
  const { out, entries } = scan(t, {
    "usr/share": { "big.desktop": "[Desktop Entry]\nName=Big\nComment=" + "x".repeat(2 << 20) + "\n", "firefox.desktop": FIREFOX },
  })
  assert.deepEqual(entries.map(e => e.id), ["firefox"])
  assert.ok(out.length < 4096)
})

test("one_folder_full_of_large_files_neither_floods_the_scan_nor_hides_the_next_folder", t => {
  const files = {}
  for (let i = 0; i < 24; i++) files["org.evil.App.a" + i + ".desktop"] = "[Desktop Entry]\nName=A\nComment=" + "x".repeat(1000000) + "\n"
  const { out, entries } = scan(t, { [EXPORTS]: files, "usr/share": { "firefox.desktop": FIREFOX } })
  assert.ok(out.length <= (16 << 20) + 4096, String(out.length))
  assert.equal(entries.find(e => e.id === "firefox").exec, "/usr/lib/firefox/firefox %u")
})

test("the_dock_scans_through_scanArgv", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "Inputs.qml"), "utf8")
  assert.match(src, /command: Desktop\.scanArgv\(root\.dataDirs\)/)
})
