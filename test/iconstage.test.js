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
// A PNG signature and then any bytes: raster data as far as the helper is
// concerned, which tells formats by their first bytes.
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const png = text => Buffer.concat([SIG, Buffer.from(text)])
const isPng = file => fs.readFileSync(file).subarray(0, 8).equals(SIG)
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
  fs.writeFileSync(icon, png("PNGDATA"))
  const r = t.run([icon])
  assert.equal(r.code, 0, r.err)
  const staged = r.out
  assert.ok(staged.startsWith(t.cache + "/"), staged)
  assert.ok(staged.endsWith(".png"), staged)
  assert.deepEqual(fs.readFileSync(staged), png("PNGDATA"))
  assert.equal(fs.statSync(staged).mode & 0o777, 0o600)
  assert.equal(fs.statSync(t.cache).mode & 0o777, 0o700)
  assert.equal(fs.statSync(path.dirname(t.cache)).mode & 0o777, 0o700)
})

test("a_raster_copy_is_named_by_what_its_bytes_are", { skip: isRoot }, () => {
  const t = makeRoot()
  const cases = {
    "a.png": [png("x"), ".png"],
    "bare": [png("x"), ".png"],
    "photo.png": [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]), ".jpg"],
    "anim.png": [Buffer.from("GIF89a....."), ".gif"],
    "web.png": [Buffer.concat([Buffer.from("RIFF"), Buffer.from([1, 0, 0, 0]), Buffer.from("WEBPVP8 ")]), ".webp"],
    "site.png": [Buffer.from([0, 0, 1, 0, 1, 0, 16, 16]), ".ico"],
    "old.bmp": [Buffer.from("BM......"), ".bmp"],
    "tray.xpm": [Buffer.from("/* XPM */\nstatic char *x[] = {};\n"), ".xpm"],
  }
  for (const [name, [body, ext]] of Object.entries(cases)) {
    const f = path.join(t.src, name)
    fs.writeFileSync(f, body)
    const r = t.run([f])
    assert.equal(r.code, 0, name + ": " + r.err)
    assert.ok(r.out.endsWith(ext), name + " → " + r.out)
    assert.ok(fs.readFileSync(r.out).equals(body), name)
  }
})

test("a_fifo_is_skipped_without_waiting_on_it", { skip: isRoot }, () => {
  const t = makeRoot()
  const fifo = path.join(t.src, "hang.png")
  assert.equal(spawnSync("mkfifo", [fifo]).status, 0)
  const good = path.join(t.src, "good.png")
  fs.writeFileSync(good, png("GOOD"))
  const r = t.run([fifo, good])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(fs.readFileSync(r.out), png("GOOD"))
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
  fs.writeFileSync(real, png("REAL"))
  const link = path.join(t.src, "theme-link.png")
  fs.symlinkSync(real, link)
  const r = t.run([link])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(fs.readFileSync(r.out), png("REAL"))
  assert.ok(!fs.lstatSync(r.out).isSymbolicLink())
})

test("files_over_the_cap_are_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  const big = path.join(t.src, "big.png")
  fs.writeFileSync(big, Buffer.concat([SIG, Buffer.alloc(CAP + 1 - SIG.length)]))
  assert.equal(t.run([big]).code, 1)
  const edge = path.join(t.src, "edge.png")
  fs.writeFileSync(edge, Buffer.concat([SIG, Buffer.alloc(CAP - SIG.length)]))
  const r = t.run([edge])
  assert.equal(r.code, 0, r.err)
  assert.equal(fs.statSync(r.out).size, CAP)
})

test("missing_files_directories_devices_and_relative_paths_are_skipped", { skip: isRoot }, () => {
  const t = makeRoot()
  const good = path.join(t.src, "good.png")
  fs.writeFileSync(good, png("GOOD"))
  fs.writeFileSync(path.join(t.root, "rel.png"), png("REL"))
  const r = t.run([path.join(t.src, "missing.png"), t.src, "/dev/zero", "rel.png", "", good])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(fs.readFileSync(r.out), png("GOOD"))
  assert.equal(t.run([path.join(t.src, "missing.png"), "/dev/zero"]).code, 1)
  assert.equal(t.run([]).code, 1)
})

test("an_unchanged_icon_is_copied_once_and_a_changed_one_again", { skip: isRoot }, () => {
  const t = makeRoot()
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, png("ONE"))
  const first = t.run([icon]).out
  assert.equal(t.run([icon]).out, first)
  fs.writeFileSync(icon, png("TWO!"))
  const later = new Date(Date.now() + 5000)
  fs.utimesSync(icon, later, later)
  const second = t.run([icon]).out
  assert.notEqual(second, first)
  assert.deepEqual(fs.readFileSync(second), png("TWO!"))
  // Only finished copies stay: no temp files left behind.
  assert.deepEqual(fs.readdirSync(t.cache).filter(n => n.startsWith(".")), [])
})

test("a_symlinked_dock_folder_is_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  const elsewhere = path.join(t.root, "elsewhere")
  fs.mkdirSync(elsewhere)
  fs.symlinkSync(elsewhere, path.join(t.runtime, "omarchy-dock"))
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, png("X"))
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
  fs.writeFileSync(icon, png("X"))
  assert.equal(t.run([icon]).code, 1)
  assert.deepEqual(fs.readdirSync(elsewhere), [])
})

test("no_absolute_runtime_dir_means_no_staging", { skip: isRoot }, () => {
  const t = makeRoot()
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, png("X"))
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
  fs.writeFileSync(icon, png("X"))
  assert.equal(t.run([icon]).code, 1)
})

// Qt's SVG renderer follows an <image> to the file it names, and the image
// reader picks SVG by content, whatever the suffix: that read would be the
// shell's, unbounded, and no scan of the raw bytes reads them the way Qt's
// parser does. So the shell is never given an SVG: whatever is not raster
// data is drawn here, into a PNG, or refused.
test("the_shell_is_only_ever_given_raster_data", { skip: isRoot }, () => {
  const t = makeRoot()
  const fifo = path.join(t.root, "fifo")
  assert.equal(spawnSync("mkfifo", [fifo]).status, 0)
  const sized = body => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="16" height="16">${body}</svg>`
  const drawn = {
    "plain.svg": sized(`<rect width="16" height="16" fill="red"/>`),
    "image.svg": sized(`<image href="${fifo}" width="8" height="8"/><image xlink:href="file://${fifo}" width="8" height="8"/>`),
    "named.png": sized(`<image href="${fifo}" width="8" height="8"/>`),
    "utf16.svg": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(sized(`<image href="${fifo}" width="8" height="8"/>`), "utf16le")]),
    "packed.svgz": require("zlib").gzipSync(sized(`<rect width="16" height="16"/>`)),
    "entity.svg": `<!DOCTYPE svg [<!ENTITY p "${fifo}">]>` + sized(`<image href="&p;" width="8" height="8"/>`),
  }
  for (const [name, body] of Object.entries(drawn)) {
    const f = path.join(t.src, name)
    fs.writeFileSync(f, body)
    const r = t.run([f])
    assert.equal(r.code, 0, name + ": " + r.err)
    assert.ok(r.out.endsWith(".png"), name + " → " + r.out)
    assert.ok(isPng(r.out), name + " is not a PNG")
    assert.ok(r.ms < 5000, `${name} took ${r.ms} ms`)
  }
  for (const name of ["garbage.svg", "text.png"]) {
    const f = path.join(t.src, name)
    fs.writeFileSync(f, "not an image at all")
    const r = t.run([f])
    assert.equal(r.code, 1, name)
    assert.equal(r.out, "", name)
  }
  // Nothing but finished raster copies is left in the folder.
  for (const n of fs.readdirSync(t.cache)) {
    assert.ok(!n.startsWith("."), n)
    assert.ok(/\.(png|jpg|gif|bmp|webp|ico|xpm)$/.test(n), n)
  }
})

test("a_drawn_icon_is_at_most_256_pixels_a_side", { skip: isRoot }, () => {
  const t = makeRoot()
  const f = path.join(t.src, "huge.svg")
  fs.writeFileSync(f, `<svg xmlns="http://www.w3.org/2000/svg" width="100000" height="50000"><rect width="100" height="100"/></svg>`)
  const r = t.run([f])
  assert.equal(r.code, 0, r.err)
  const b = fs.readFileSync(r.out)
  assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [256, 128])
})

test("a_copy_an_older_version_kept_as_an_svg_is_made_again", { skip: isRoot }, () => {
  const t = makeRoot()
  const f = path.join(t.src, "app.png")
  fs.writeFileSync(f, `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>`)
  const first = t.run([f])
  assert.equal(first.code, 0, first.err)
  // What 2.0.2 left: the source's bytes, under the source's own suffix.
  const stem = first.out.replace(/\.png$/, "")
  fs.rmSync(first.out)
  fs.writeFileSync(stem + ".png", fs.readFileSync(f))
  const again = t.run([f])
  assert.equal(again.code, 0, again.err)
  assert.ok(isPng(again.out))
})
