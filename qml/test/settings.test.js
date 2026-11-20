const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const S = loadEngine("settings.js")
const C = loadEngine("config.js")

const row = label => S.ROWS.find(r => r.label === label)
const cfgOf = text => C.parseConfig(text).cfg
const at = (cfg, key) => key.split(".").reduce((o, k) => o[k], cfg)

test("every_row_maps_to_a_schema_key_of_the_right_type", () => {
  const kinds = { bool: "switch", enum: "dropdown" }
  for (const r of S.ROWS) {
    const [t, k] = r.key.split(".")
    const desc = C.SCHEMA[t] && C.SCHEMA[t][k]
    assert.ok(desc, r.key + " is in the schema")
    if (desc.type === "bool") assert.equal(r.control, "switch", r.key)
    else if (desc.type === "enum") assert.equal(r.control, "dropdown", r.key)
    else assert.ok(r.control === "number" || r.control === "slider", r.key)
    if (desc.type === "enum" && r.key !== "magnify.hover") {
      assert.deepEqual(r.options.map(o => o.value).sort(), desc.values.slice().sort(), r.key)
    }
    if (r.control === "number" || r.control === "slider") {
      assert.ok(r.min < r.max && r.step > 0, r.key)
    }
  }
  assert.ok(kinds)
})

test("every_row_produces_ops_the_config_accepts", () => {
  for (const r of S.ROWS) {
    let values
    if (r.control === "switch") values = [true, false]
    else if (r.control === "dropdown") values = r.options.map(o => o.value)
    else values = [r.min, r.max, (r.min + r.max) / 2, r.max + 100, r.min - 100]
    for (const v of values) {
      for (const op of S.opsFor(r, v)) {
        assert.equal(C.validateOp(op), null, r.key + " = " + v)
        if (op.type === "float") assert.ok(op.step > 0, r.key)
      }
    }
  }
  for (const op of S.folderOps(2, true)) assert.equal(C.validateOp(op), null)
})

test("rows_follow_the_rust_window_order_and_copy", () => {
  assert.deepEqual(S.SECTIONS, ["Placement", "Appearance", "Hover", "Items", "Separators"])
  assert.deepEqual(S.ROWS.map(r => r.section + "/" + r.label), [
    "Placement/Position", "Placement/Auto-hide", "Placement/Show for apps that need attention",
    "Placement/Reserve screen space", "Placement/Replace Omarchy's dock",
    "Appearance/Style", "Appearance/Icon size", "Appearance/Icon spacing", "Appearance/Monochrome glyphs",
    "Hover/On hover", "Hover/Magnification", "Hover/Name delay (ms)", "Hover/Window previews",
    "Hover/Preview delay (ms)",
    "Items/Notification badges", "Items/Show running apps", "Items/Workspaces", "Items/Empty workspaces",
    "Items/Hide the bar's workspaces", "Items/Scratchpad", "Items/System tray",
    "Items/Show Trash", "Items/Show removable drives", "Items/Pulse apps that need attention",
  ])
  assert.deepEqual(row("Position").options.map(o => o.label), ["Bottom", "Top", "Left", "Right"])
  assert.deepEqual(row("Auto-hide").options.map(o => o.label), ["Never", "Intelligent", "Always"])
  assert.deepEqual(row("Style").options.map(o => o.label), ["Omarchy", "Glass"])
  assert.deepEqual(row("On hover").options, [
    { value: "fill", label: "Highlight" }, { value: "scale", label: "Magnify" }, { value: "none", label: "Nothing" }])
  assert.equal(row("Style").tooltip, "Omarchy: the theme's own tokens, opaque. Glass: translucent and blurred. Blur needs Hyprland's blur switched on.")
  assert.equal(row("Icon spacing").tooltip, "0 = automatic")
  assert.equal(row("On hover").tooltip, "Highlight matches the rest of Omarchy; magnify is the classic dock effect.")
  assert.ok(!S.ROWS.some(r => /restart/.test(r.tooltip || "")))
  assert.equal(S.SEPARATOR_NOTE, "Drag a separator on the dock to move it.")
  const num = l => [row(l).min, row(l).max, row(l).step]
  assert.deepEqual(num("Icon size"), [16, 128, 2])
  assert.deepEqual(num("Icon spacing"), [0, 64, 1])
  assert.deepEqual(num("Magnification"), [1.05, 2.5, 0.05])
  assert.deepEqual(num("Name delay (ms)"), [0, 2000, 50])
  assert.deepEqual(num("Preview delay (ms)"), [0, 3000, 50])
})

test("hover_writes_mode_and_enabled_together", () => {
  const r = row("On hover")
  assert.deepEqual(S.opsFor(r, "none").map(o => [o.path.join("."), o.set]), [["magnify.hover", "none"], ["magnify.enabled", false]])
  assert.deepEqual(S.opsFor(r, "scale").map(o => [o.path.join("."), o.set]), [["magnify.hover", "scale"], ["magnify.enabled", true]])
  assert.deepEqual(S.opsFor(r, "fill").map(o => [o.path.join("."), o.set]), [["magnify.hover", "fill"], ["magnify.enabled", true]])
})

test("values_are_read_from_the_config", () => {
  assert.equal(S.valueOf(row("On hover"), cfgOf("[magnify]\nhover = \"scale\"\n")), "scale")
  assert.equal(S.valueOf(row("Position"), cfgOf("[dock]\nposition = \"left\"\n")), "left")
  assert.equal(S.valueOf(row("Icon spacing"), cfgOf("")), 0)
  assert.equal(S.valueOf(row("Icon spacing"), cfgOf("[dock]\nspacing = 9.0\n")), 9)
  assert.equal(S.valueOf(row("Magnification"), cfgOf("[magnify]\nzoom = 1.0\n")), 1.05)
  assert.equal(S.valueOf(row("Magnification"), cfgOf("")), 1.45)
})

test("spacing_zero_unsets_the_key", () => {
  const r = row("Icon spacing")
  assert.deepEqual(S.opsFor(r, 0), [{ path: ["dock", "spacing"], unset: true }])
  assert.deepEqual(S.opsFor(r, -3), [{ path: ["dock", "spacing"], unset: true }])
  const op = S.opsFor(r, 10)[0]
  assert.equal(op.set, 10); assert.equal(op.type, "float"); assert.equal(op.step, 1)
})

test("numbers_are_clamped_and_rounded", () => {
  assert.equal(S.opsFor(row("Icon size"), 130)[0].set, 128)
  assert.equal(S.opsFor(row("Icon size"), 3)[0].set, 16)
  assert.equal(S.opsFor(row("Icon size"), 51)[0].set, 52)
  assert.equal(S.opsFor(row("Magnification"), 1.0)[0].set, 1.05)
  assert.equal(S.opsFor(row("Magnification"), 1.1500000000000001)[0].set, 1.15)
  assert.equal(S.opsFor(row("Magnification"), 9)[0].set, 2.5)
  const delay = S.opsFor(row("Name delay (ms)"), 130)[0]
  assert.equal(delay.set, 150); assert.equal(delay.type, "int")
  assert.equal(S.opsFor(row("Preview delay (ms)"), 99999)[0].set, 3000)
  const size = S.opsFor(row("Icon size"), 52)[0]
  assert.equal(size.type, "float"); assert.equal(size.step, 2)
  assert.deepEqual(size.path, ["dock", "icon_size"])
  assert.equal(S.opsFor(row("Icon size"), NaN).length, 0)
})

test("switches_and_dropdowns_write_their_value", () => {
  assert.deepEqual(S.opsFor(row("Reserve screen space"), true), [{ path: ["dock", "reserve_space"], set: true }])
  assert.deepEqual(S.opsFor(row("Position"), "top"), [{ path: ["dock", "position"], set: "top" }])
  assert.deepEqual(S.opsFor(row("Position"), "middle"), [])
})

test("magnification_is_live_only_for_magnify", () => {
  const r = row("Magnification")
  assert.equal(S.enabledFor(r, cfgOf("[magnify]\nhover = \"scale\"\n")), true)
  assert.equal(S.enabledFor(r, cfgOf("")), false)
  assert.equal(S.enabledFor(r, cfgOf("[magnify]\nhover = \"none\"\n")), false)
  assert.equal(S.enabledFor(row("Position"), cfgOf("")), true)
})

test("preview_delay_is_live_only_with_previews", () => {
  const r = row("Preview delay (ms)")
  assert.equal(S.enabledFor(r, cfgOf("")), true)
  assert.equal(S.enabledFor(r, cfgOf("[preview]\nenabled = false\n")), false)
})

test("folders_are_labelled_by_name_or_folder", () => {
  const cfg = cfgOf('[[items.folders]]\npath = "~/a"\nname = "Docs"\n[[items.folders]]\npath = "~/b"\nname = ""\nenabled = false\n')
  assert.deepEqual(S.folderRows(cfg), [
    { label: "Docs", index: 0, enabled: true }, { label: "Folder", index: 1, enabled: false }])
  assert.deepEqual(S.folderOps(1, false), [{ path: ["items", "folders", 1, "enabled"], set: false }])
  assert.deepEqual(S.folderRows(cfgOf("")), [])
})

test("a_separator_goes_to_the_middle", () => {
  assert.deepEqual(S.addSeparator(["a", "b", "c", "d"]), ["a", "b", "---", "c", "d"])
  assert.deepEqual(S.addSeparator([]), ["---"])
  assert.deepEqual(S.addSeparator(["a"]), ["---", "a"])
  const list = ["a", "b"]
  S.addSeparator(list)
  assert.deepEqual(list, ["a", "b"])
})

test("a_separator_next_to_one_is_not_added", () => {
  assert.equal(S.addSeparator(["---"]), null)
  // at = 1 is "---" itself: advance to 2, right after one: advance to 3 = end, entry before is not one.
  assert.deepEqual(S.addSeparator(["a", "---", "b"]), ["a", "---", "b", "---"])
  assert.equal(S.addSeparator(["---", "a", "---"]), null)
  assert.deepEqual(S.addSeparator(["a", "b", "---"]), ["a", "---", "b", "---"])
  assert.deepEqual(S.addSeparator(["a", " --- ", "b", "c"]), ["a", " --- ", "b", "---", "c"])
})

test("the_last_separator_is_removed", () => {
  assert.deepEqual(S.removeLastSeparator(["a", "---", "b", " --- ", "c"]), ["a", "---", "b", "c"])
  const list = ["a", "---"]
  S.removeLastSeparator(list)
  assert.deepEqual(list, ["a", "---"])
})

test("no_separator_to_remove_is_no_change", () => {
  assert.equal(S.removeLastSeparator(["a", "b"]), null)
  assert.equal(S.removeLastSeparator([]), null)
})
