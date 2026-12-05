const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")

// bin/iconstage: the only way a local icon file reaches the shell's image
// loader. It copies the first usable candidate, with a byte cap and a time
// limit, into the dock's own folder in the runtime directory.

const SCRIPT = path.join(__dirname, "..", "bin", "iconstage")
const CAP = 2 * 1024 * 1024
const CLEANUP = []
const isRoot = process.getuid() === 0

function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dock-icons-"))
  CLEANUP.push(root)
  const runtime = path.join(root, "run")
  fs.mkdirSync(runtime, { mode: 0o700 })
  const src = path.join(root, "src")
  fs.mkdirSync(src)
  const cache = path.join(runtime, "omarchy-dock", "icons")
  const run = (args, env) => {
    const started = Date.now()
    const r = spawnSync(SCRIPT, args, {
      env: { PATH: process.env.PATH, XDG_RUNTIME_DIR: runtime, ...(env || {}) },
      timeout: 20000,
    })
    return { code: r.status, out: r.stdout.toString(), err: r.stderr.toString(), ms: Date.now() - started }
  }
  return { root, runtime, src, cache, run }
}

test.after(() => { for (const r of CLEANUP) fs.rmSync(r, { recursive: true, force: true }) })

test("stages_a_regular_icon_into_the_runtime_folder", { skip: isRoot }, () => {
  const t = makeRoot()
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, "PNGDATA")
  const r = t.run([icon])
  assert.equal(r.code, 0, r.err)
  const staged = r.out
  assert.ok(staged.startsWith(t.cache + "/"), staged)
  assert.ok(staged.endsWith(".png"), staged)
  assert.equal(fs.readFileSync(staged, "utf8"), "PNGDATA")
  assert.equal(fs.statSync(staged).mode & 0o777, 0o600)
  assert.equal(fs.statSync(t.cache).mode & 0o777, 0o700)
  assert.equal(fs.statSync(path.dirname(t.cache)).mode & 0o777, 0o700)
})

test("keeps_the_suffix_qt_reads_the_format_from", { skip: isRoot }, () => {
  const t = makeRoot()
  const svg = path.join(t.src, "logo.SVG")
  fs.writeFileSync(svg, "<svg/>")
  assert.ok(t.run([svg]).out.endsWith(".svg"))
  const bare = path.join(t.src, "bare")
  fs.writeFileSync(bare, "x")
  const out = t.run([bare]).out
  assert.equal(path.basename(out).indexOf("."), -1, out)
})

test("a_fifo_is_skipped_without_waiting_on_it", { skip: isRoot }, () => {
  const t = makeRoot()
  const fifo = path.join(t.src, "hang.png")
  assert.equal(spawnSync("mkfifo", [fifo]).status, 0)
  const good = path.join(t.src, "good.png")
  fs.writeFileSync(good, "GOOD")
  const r = t.run([fifo, good])
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.readFileSync(r.out, "utf8"), "GOOD")
  assert.ok(r.ms < 3000, `took ${r.ms} ms`)
  const only = t.run([fifo])
  assert.equal(only.code, 1)
  assert.equal(only.out, "")
})

test("a_symlink_to_a_fifo_is_skipped", { skip: isRoot }, () => {
  const t = makeRoot()
  const fifo = path.join(t.src, "hang")
  assert.equal(spawnSync("mkfifo", [fifo]).status, 0)
  const link = path.join(t.src, "link.png")
  fs.symlinkSync(fifo, link)
  const r = t.run([link])
  assert.equal(r.code, 1)
  assert.ok(r.ms < 3000, `took ${r.ms} ms`)
})

test("a_symlink_to_a_regular_icon_is_staged", { skip: isRoot }, () => {
  const t = makeRoot()
  const real = path.join(t.src, "real.png")
  fs.writeFileSync(real, "REAL")
  const link = path.join(t.src, "theme-link.png")
  fs.symlinkSync(real, link)
  const r = t.run([link])
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.readFileSync(r.out, "utf8"), "REAL")
  assert.ok(!fs.lstatSync(r.out).isSymbolicLink())
})

test("files_over_the_cap_are_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  const big = path.join(t.src, "big.png")
  fs.writeFileSync(big, Buffer.alloc(CAP + 1))
  assert.equal(t.run([big]).code, 1)
  const edge = path.join(t.src, "edge.png")
  fs.writeFileSync(edge, Buffer.alloc(CAP))
  const r = t.run([edge])
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.statSync(r.out).size, CAP)
})

test("missing_files_directories_devices_and_relative_paths_are_skipped", { skip: isRoot }, () => {
  const t = makeRoot()
  const good = path.join(t.src, "good.png")
  fs.writeFileSync(good, "GOOD")
  fs.writeFileSync(path.join(t.root, "rel.png"), "REL")
  const r = t.run([path.join(t.src, "missing.png"), t.src, "/dev/zero", "rel.png", "", good])
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.readFileSync(r.out, "utf8"), "GOOD")
  assert.equal(t.run([path.join(t.src, "missing.png"), "/dev/zero"]).code, 1)
  assert.equal(t.run([]).code, 1)
})

test("an_unchanged_icon_is_copied_once_and_a_changed_one_again", { skip: isRoot }, () => {
  const t = makeRoot()
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, "ONE")
  const first = t.run([icon]).out
  assert.equal(t.run([icon]).out, first)
  fs.writeFileSync(icon, "TWO!")
  const later = new Date(Date.now() + 5000)
  fs.utimesSync(icon, later, later)
  const second = t.run([icon]).out
  assert.notEqual(second, first)
  assert.equal(fs.readFileSync(second, "utf8"), "TWO!")
  // Only finished copies stay: no temp files left behind.
  assert.deepEqual(fs.readdirSync(t.cache).filter(n => n.startsWith(".")), [])
})

test("a_symlinked_dock_folder_is_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  const elsewhere = path.join(t.root, "elsewhere")
  fs.mkdirSync(elsewhere)
  fs.symlinkSync(elsewhere, path.join(t.runtime, "omarchy-dock"))
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, "X")
  const r = t.run([icon])
  assert.equal(r.code, 1)
  assert.equal(r.out, "")
  assert.deepEqual(fs.readdirSync(elsewhere), [])
})

test("a_symlinked_icons_folder_is_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  const elsewhere = path.join(t.root, "elsewhere")
  fs.mkdirSync(elsewhere)
  fs.mkdirSync(path.join(t.runtime, "omarchy-dock"), { mode: 0o700 })
  fs.symlinkSync(elsewhere, t.cache)
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, "X")
  assert.equal(t.run([icon]).code, 1)
  assert.deepEqual(fs.readdirSync(elsewhere), [])
})

test("no_absolute_runtime_dir_means_no_staging", { skip: isRoot }, () => {
  const t = makeRoot()
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, "X")
  for (const value of ["", "run", undefined]) {
    const env = { PATH: process.env.PATH }
    if (value !== undefined) env.XDG_RUNTIME_DIR = value
    const r = spawnSync(SCRIPT, [icon], { env, cwd: t.root })
    assert.equal(r.status, 1, String(value))
    assert.equal(r.stdout.toString(), "")
  }
  assert.ok(!fs.existsSync(path.join(t.root, "run", "omarchy-dock")))
})

test("refuses_to_run_as_root", { skip: !isRoot }, () => {
  const t = makeRoot()
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, "X")
  assert.equal(t.run([icon]).code, 1)
})

// Qt's SVG renderer follows an <image> to the file it names, and the image
// reader picks SVG by content, whatever the suffix: that read would be the
// shell's, unbounded. So a copy that refers to anything outside itself is
// refused, whatever it is called. Only "#fragment" references stay.
test("a_copy_that_refers_outside_itself_is_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  const refused = {
    "image.svg": `<svg xmlns="http://www.w3.org/2000/svg"><image href="/dev/zero"/></svg>`,
    "xlink.svg": `<svg><image xlink:href = 'file:///run/user/1000/fifo' width="1"/></svg>`,
    "split.svg": `<svg><svg:image\n  width="4"\n  xlink:href="\n/tmp/x.png"/></svg>`,
    "data.svg": `<svg><image href="data:image/svg+xml;base64,PHN2Zz4="/></svg>`,
    "fakepng.svg": `<svg><image href="data:image/png;base64,PHN2Zz4="/></svg>`,
    "quoted.svg": `<svg><rect fill="url( '/x.svg#g')"/></svg>`,
    "entity.svg": `<!DOCTYPE svg [<!ENTITY p "/dev/zero">]><svg><image href="&p;"/></svg>`,
    "css.svg": `<svg><style>rect{fill:url( /x.svg#g)}</style></svg>`,
    "import.svg": `<svg><style>@import "/x.css";</style></svg>`,
    "named.png": `<svg><image href="/dev/zero"/></svg>`,
    "gzip.svg": Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]),
    "packed.svgz": `<svg/>`,
  }
  for (const [name, body] of Object.entries(refused)) {
    const f = path.join(t.src, name)
    fs.writeFileSync(f, body)
    const r = t.run([f])
    assert.equal(r.code, 1, name)
    assert.equal(r.out, "", name)
  }
  assert.deepEqual(fs.readdirSync(t.cache), [])
  const kept = {
    "plain.svg": `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs><linearGradient id="g"/></defs><use xlink:href="#a"/><rect style="fill:url(#g)" fill="url( '#g')"/></svg>`,
    "embedded.svg": `<svg><image xlink:href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="/><image href='data:image/jpeg;base64,/9j/4AAQ'/></svg>`,
    "icon.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
  }
  for (const [name, body] of Object.entries(kept)) {
    const f = path.join(t.src, name)
    fs.writeFileSync(f, body)
    const r = t.run([f])
    assert.equal(r.code, 0, name + ": " + r.err)
  }
})
