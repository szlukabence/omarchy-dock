const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawnSync } = require("child_process")
const zlib = require("zlib")

// bin/iconstage: the only way a local icon file reaches the shell's image
// loader. It copies the first usable candidate, with a byte cap and a time
// limit, into the dock's own folder in the runtime directory.

const SCRIPT = path.join(__dirname, "..", "bin", "iconstage")
const CAP = 2 * 1024 * 1024
const CLEANUP = []
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, "latin1"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(body))
  return Buffer.concat([len, body, crc])
}

// A real PNG, w by h pixels of one grey (so even a huge one is a small
// file). pad adds a private chunk of that many bytes.
function png(w = 16, h = 16, { grey = 128, pad = 0 } = {}) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  const raw = Buffer.alloc((w + 1) * h, grey)
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0
  const parts = [SIG, chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 }))]
  if (pad > 0) parts.push(chunk("prVt", Buffer.alloc(pad)))
  parts.push(chunk("IEND", Buffer.alloc(0)))
  return Buffer.concat(parts)
}

// The same picture in another format, made by ImageMagick (which the helper
// uses to read it back).
function convert(buf, to) {
  const r = spawnSync("magick", ["png:-", to + ":-"], { input: buf })
  assert.equal(r.status, 0, r.stderr.toString())
  return r.stdout
}

// A copy's name without its suffixes: what every version names it by.
const stemOf = file => path.join(path.dirname(file), path.basename(file).split(".")[0])

// What the shell is given: a PNG and its size, by its header.
const isPng = file => fs.readFileSync(file).subarray(0, 8).equals(SIG)
function pngSize(file) {
  const b = fs.readFileSync(file)
  assert.ok(b.subarray(0, 8).equals(SIG), file + " is not a PNG")
  assert.equal(b.subarray(12, 16).toString("latin1"), "IHDR")
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}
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
  fs.writeFileSync(icon, png(24, 12))
  const r = t.run([icon])
  assert.equal(r.code, 0, r.err)
  const staged = r.out
  assert.ok(staged.startsWith(t.cache + "/"), staged)
  assert.ok(staged.endsWith(".png"), staged)
  assert.deepEqual(pngSize(staged), [24, 12])
  assert.equal(fs.statSync(staged).mode & 0o777, 0o600)
  assert.equal(fs.statSync(t.cache).mode & 0o777, 0o700)
  assert.equal(fs.statSync(path.dirname(t.cache)).mode & 0o777, 0o700)
})

// A raster file's header says how big it is once decoded, and the shell
// would decode it in its own memory: a small file can claim a huge picture.
// So every icon is decoded here, by ImageMagick with the decoder its first
// bytes name (never a guess from its contents), under a time and memory
// limit, and the shell gets a PNG of at most 256 by 256 that this helper made.
test("every_raster_format_is_read_back_into_a_small_png", { skip: isRoot }, () => {
  const t = makeRoot()
  const picture = png(24, 12, { grey: 200 })
  const cases = {
    "a.png": picture,
    "bare": picture,
    "photo.png": convert(picture, "jpg"),
    "anim.png": convert(picture, "gif"),
    "web.png": convert(picture, "webp"),
    "site.png": convert(picture, "ico"),
    "old.bmp": convert(picture, "bmp"),
    "tray.xpm": convert(picture, "xpm"),
  }
  for (const [name, body] of Object.entries(cases)) {
    const f = path.join(t.src, name)
    fs.writeFileSync(f, body)
    const r = t.run([f])
    assert.equal(r.code, 0, name + ": " + r.err)
    assert.ok(r.out.endsWith(".png"), name + " → " + r.out)
    assert.deepEqual(pngSize(r.out), [24, 12], name)
    // Decoded, not just re-wrapped: the grey is still there.
    const mean = spawnSync("magick", ["identify", "-format", "%[fx:mean]", "png:" + r.out]).stdout.toString()
    assert.ok(Math.abs(Number(mean) - 200 / 255) < 0.05, name + " mean " + mean)
  }
})

test("a_raster_icon_too_big_to_decode_is_refused_and_a_large_one_shrunk", { skip: isRoot }, () => {
  const t = makeRoot()
  const bomb = path.join(t.src, "bomb.png")
  fs.writeFileSync(bomb, png(5000, 5000))
  assert.ok(fs.statSync(bomb).size < 100000)
  const b = t.run([bomb])
  assert.equal(b.code, 1, b.out)
  assert.ok(b.ms < 5000, `took ${b.ms} ms`)
  for (const [w, h, want] of [[3000, 1500, [256, 128]], [4096, 4096, [256, 256]], [300, 20, [256, 17]]]) {
    const f = path.join(t.src, `big-${w}x${h}.png`)
    fs.writeFileSync(f, png(w, h))
    const r = t.run([f])
    assert.equal(r.code, 0, r.err)
    assert.deepEqual(pngSize(r.out), want)
  }
  assert.deepEqual(fs.readdirSync(t.cache).filter(n => !n.endsWith(".png")), [])
})

test("an_ico_gives_its_largest_picture", { skip: isRoot }, () => {
  const t = makeRoot()
  const parts = path.join(t.root, "parts")
  fs.mkdirSync(parts)
  fs.writeFileSync(path.join(parts, "s.png"), png(16, 16))
  fs.writeFileSync(path.join(parts, "l.png"), png(64, 64))
  const f = path.join(t.src, "app.ico")
  const m = spawnSync("magick", [path.join(parts, "s.png"), path.join(parts, "l.png"), "ico:" + f])
  assert.equal(m.status, 0, m.stderr.toString())
  const r = t.run([f])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(pngSize(r.out), [64, 64])
})

test("a_fifo_is_skipped_without_waiting_on_it", { skip: isRoot }, () => {
  const t = makeRoot()
  const fifo = path.join(t.src, "hang.png")
  assert.equal(spawnSync("mkfifo", [fifo]).status, 0)
  const good = path.join(t.src, "good.png")
  fs.writeFileSync(good, png(20, 10))
  const r = t.run([fifo, good])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(pngSize(r.out), [20, 10])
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
  fs.writeFileSync(real, png(20, 10))
  const link = path.join(t.src, "theme-link.png")
  fs.symlinkSync(real, link)
  const r = t.run([link])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(pngSize(r.out), [20, 10])
  assert.ok(!fs.lstatSync(r.out).isSymbolicLink())
})

test("files_over_the_cap_are_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  const big = path.join(t.src, "big.png")
  const pad = CAP - png().length - 12
  fs.writeFileSync(big, png(16, 16, { pad: pad + 1 }))
  assert.equal(fs.statSync(big).size, CAP + 1)
  assert.equal(t.run([big]).code, 1)
  const edge = path.join(t.src, "edge.png")
  fs.writeFileSync(edge, png(16, 16, { pad }))
  assert.equal(fs.statSync(edge).size, CAP)
  const r = t.run([edge])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(pngSize(r.out), [16, 16])
})

test("missing_files_directories_devices_and_relative_paths_are_skipped", { skip: isRoot }, () => {
  const t = makeRoot()
  const good = path.join(t.src, "good.png")
  fs.writeFileSync(good, png(20, 10))
  fs.writeFileSync(path.join(t.root, "rel.png"), png())
  const r = t.run([path.join(t.src, "missing.png"), t.src, "/dev/zero", "rel.png", "", good])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(pngSize(r.out), [20, 10])
  assert.equal(t.run([path.join(t.src, "missing.png"), "/dev/zero"]).code, 1)
  assert.equal(t.run([]).code, 1)
})

test("an_unchanged_icon_is_copied_once_and_a_changed_one_again", { skip: isRoot }, () => {
  const t = makeRoot()
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, png(16, 16))
  const first = t.run([icon]).out
  assert.equal(t.run([icon]).out, first)
  fs.writeFileSync(icon, png(32, 32))
  const later = new Date(Date.now() + 5000)
  fs.utimesSync(icon, later, later)
  const second = t.run([icon]).out
  assert.notEqual(second, first)
  assert.deepEqual(pngSize(second), [32, 32])
  // Only finished copies stay: no temp files left behind.
  assert.deepEqual(fs.readdirSync(t.cache).filter(n => n.startsWith(".")), [])
})

test("a_symlinked_dock_folder_is_refused", { skip: isRoot }, () => {
  const t = makeRoot()
  const elsewhere = path.join(t.root, "elsewhere")
  fs.mkdirSync(elsewhere)
  fs.symlinkSync(elsewhere, path.join(t.runtime, "omarchy-dock"))
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, png())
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
  fs.writeFileSync(icon, png())
  assert.equal(t.run([icon]).code, 1)
  assert.deepEqual(fs.readdirSync(elsewhere), [])
})

test("no_absolute_runtime_dir_means_no_staging", { skip: isRoot }, () => {
  const t = makeRoot()
  const icon = path.join(t.src, "app.png")
  fs.writeFileSync(icon, png())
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
  fs.writeFileSync(icon, png())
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
    assert.ok(pngSize(r.out).every(n => n >= 1 && n <= 256), name)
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
    assert.ok(n.endsWith(".png"), n)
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
  const stem = stemOf(first.out)
  fs.rmSync(first.out)
  fs.writeFileSync(stem + ".png", fs.readFileSync(f))
  const again = t.run([f])
  assert.equal(again.code, 0, again.err)
  assert.ok(isPng(again.out))
})

// Older versions kept raster files as they came, under the source's suffix
// or its format's, or under no suffix at all: names this version never
// reuses, whatever the file's header says, since only a copy it decoded
// itself may reach the shell.
test("a_copy_an_older_version_kept_as_it_came_is_made_again", { skip: isRoot }, () => {
  const t = makeRoot()
  const f = path.join(t.src, "app.png")
  fs.writeFileSync(f, png(32, 32))
  const first = t.run([f])
  assert.equal(first.code, 0, first.err)
  const stem = stemOf(first.out)
  assert.notEqual(first.out, stem + ".png")
  for (const [name, body] of [
    [stem + ".jpg", convert(png(32, 32), "jpg")],
    [stem + ".png", png(1000, 1000)],
    [stem + ".png", png(8, 8)],
    [stem, png(8, 8)],
  ]) {
    for (const n of fs.readdirSync(t.cache)) fs.rmSync(path.join(t.cache, n))
    fs.writeFileSync(name, body)
    const again = t.run([f])
    assert.equal(again.code, 0, again.err)
    assert.equal(again.out, first.out)
    assert.deepEqual(pngSize(again.out), [32, 32])
    assert.deepEqual(fs.readdirSync(t.cache), [path.basename(first.out)])
  }
})

test("a_file_that_takes_too_long_is_not_called_unusable", { skip: isRoot }, () => {
  const t = makeRoot()
  // The drawing never ends, as on a machine too busy to get to it.
  const bin = path.join(t.root, "stubs")
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, "rsvg-convert"), "#!/bin/sh\nexec sleep 20\n", { mode: 0o755 })
  const slow = path.join(t.root, "slow.svg")
  fs.writeFileSync(slow, "<svg/>")
  const env = { PATH: bin + ":" + process.env.PATH }
  const r = t.run([slow, "/nonexistent.png"], env)
  assert.equal(r.code, 2, r.err)
  assert.equal(r.out, "")
  // Another candidate that is usable is still an answer.
  const good = path.join(t.root, "good.png")
  fs.writeFileSync(good, png())
  assert.equal(t.run([slow, good], env).code, 0)
})

test("forget_deletes_only_copies_it_made", { skip: isRoot }, () => {
  const t = makeRoot()
  const make = name => { const f = path.join(t.root, name); fs.writeFileSync(f, png()); return t.run([f]).out }
  const a = make("a.png"), b = make("b.png")
  const dir = path.dirname(a)
  const outside = path.join(t.root, path.basename(a))
  fs.copyFileSync(a, outside)
  const other = path.join(dir, "notes.png")
  fs.writeFileSync(other, "x")
  const link = path.join(dir, "0".repeat(32) + "-1-1-1.decoded.png")
  fs.symlinkSync(outside, link)
  const r = t.run(["--forget", a, outside, other, link, dir + "/../icons/" + path.basename(b), dir, "", "/nonexistent"])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, "")
  assert.ok(!fs.existsSync(a))
  for (const f of [b, outside, other, link]) assert.ok(fs.existsSync(f), f)
})
