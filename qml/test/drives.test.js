const { test } = require("node:test")
const assert = require("node:assert/strict")
const { loadEngine } = require("./harness")
const D = loadEngine("drives.js")

// ---- src/drives.rs -------------------------------------------------------

test("removable_drives_and_media_are_kept", () => {
  assert.equal(D.isRemovable([true, false], null), true)
  assert.equal(D.isRemovable([false, true], null), true)
})

test("internal_disks_are_left_out", () => {
  assert.equal(D.isRemovable([false, false], null), false)
})

test("phones_and_cameras_are_kept_by_their_gvfs_scheme", () => {
  assert.equal(D.isRemovable(null, "mtp"), true)
  assert.equal(D.isRemovable(null, "gphoto2"), true)
  assert.equal(D.isRemovable(null, "afc"), true)
})

test("driveless_internal_volumes_and_shares_are_left_out", () => {
  assert.equal(D.isRemovable(null, null), false)
  assert.equal(D.isRemovable(null, "smb"), false)
  assert.equal(D.isRemovable(null, "nfs"), false)
})

test("a_second_click_waits_for_the_first", () => {
  const b = D.newBusy()
  assert.equal(D.begin(b, "sdx1"), true)
  assert.equal(D.begin(b, "sdx1"), false)
  assert.equal(D.begin(b, "sdy1"), true, "another drive is not held up")
  D.end(b, "sdx1")
  assert.equal(D.begin(b, "sdx1"), true)
})

// ---- src/state/drive.rs --------------------------------------------------

test("a_phone_or_camera_is_known_by_its_icon_names", () => {
  assert.equal(D.deviceKindFromIcons(["phone-apple-iphone"]), "phone")
  assert.equal(D.deviceKindFromIcons(["multimedia-player"]), "phone")
  assert.equal(D.deviceKindFromIcons(["camera-photo"]), "camera")
  assert.equal(D.deviceKindFromIcons([]), "usb_stick")
})

test("a_drive_is_known_by_its_own_icons_and_whether_its_media_comes_out", () => {
  const kind = (n, m) => D.deviceKindOfDrive(n, m)
  assert.equal(kind(["media-removable", "media"], false), "usb_stick")
  assert.equal(kind(["drive-removable-media-usb"], false), "usb_stick")
  assert.equal(kind(["drive-harddisk-usb", "drive-harddisk"], false), "external_disk")
  assert.equal(kind(["drive-removable-media-usb", "drive-removable-media"], true), "sd_card")
  assert.equal(kind(["drive-removable-media-flash-sd"], true), "sd_card")
  assert.equal(kind(["drive-optical"], true), "optical")
})

test("every_kind_has_its_own_glyph", () => {
  const all = ["usb_stick", "sd_card", "external_disk", "optical", "phone", "camera"]
  for (const k of all) {
    assert.ok(D.glyphOf(k).length > 0, k)
    assert.equal(all.filter(o => D.glyphOf(o) === D.glyphOf(k)).length, 1, k)
  }
  assert.equal(D.glyphOf("usb_stick"), String.fromCodePoint(0xf129e))
  assert.equal(D.glyphOf("sd_card"), String.fromCodePoint(0xf0479))
  assert.equal(D.glyphOf("external_disk"), String.fromCodePoint(0xf02ca))
  assert.equal(D.glyphOf("optical"), String.fromCodePoint(0xf05ee))
  assert.equal(D.glyphOf("phone"), String.fromCodePoint(0xf011c))
  assert.equal(D.glyphOf("camera"), String.fromCodePoint(0xf0100))
})

test("an_sd_card_without_its_own_icon_looks_like_a_disk", () => {
  const gio = ["media-flash-sd", "media-removable"]
  const tries = D.iconCandidates("sd_card", gio)
  const yaru = n => n === "drive-harddisk-usb" || n === "media-removable"
  assert.equal(tries.find(yaru), "drive-harddisk-usb")
  assert.equal(tries[0], "media-flash-sd")
})

test("other_kinds_try_their_gio_icons_first", () => {
  const gio = ["drive-removable-media-usb", "drive-removable-media"]
  assert.deepEqual(D.iconCandidates("usb_stick", gio).slice(0, 2), gio)
})

const names = (...n) => n
const device = id => ({
  id, name: "Demo Cruzer", icons: names("drive-removable-media-usb"), media_removable: false, can_eject: true,
})
const volume = (id, name, dev) => ({
  id, name, icons: names("drive-removable-media"), mounted: false, can_eject: false, can_unmount: false,
  root: null, device: dev,
})

test("partitions_on_one_device_make_one_drive", () => {
  const drives = D.group([
    volume("/dev/sdx1", "EFI", device("/dev/sdx")),
    volume("/dev/sdy1", "KINGSTON", device("/dev/sdy")),
    volume("/dev/sdx2", "DATA", device("/dev/sdx")),
  ], () => true)
  assert.equal(drives.length, 2)
  assert.equal(drives[0].id, "/dev/sdx")
  assert.equal(drives[0].name, "Demo Cruzer", "several partitions: the drive's name")
  assert.deepEqual(drives[0].partitions.map(p => p.name), ["EFI", "DATA"])
  assert.equal(drives[0].can_eject, true)
  assert.equal(drives[1].name, "KINGSTON", "one partition: its own label")
})

test("a_phone_is_a_device_of_its_own", () => {
  const phone = volume("/dev/bus/usb/003/005", "Demo Phone", null)
  phone.icons = names("phone")
  phone.mounted = true
  phone.can_unmount = true
  const drives = D.group([phone], () => true)
  assert.equal(drives.length, 1)
  assert.equal(drives[0].id, "/dev/bus/usb/003/005")
  assert.equal(drives[0].kind, "phone")
  assert.equal(drives[0].can_eject, false)
  assert.equal(drives[0].can_unmount, true)
  assert.equal(drives[0].partitions.length, 1)
})

test("unmounting_is_offered_only_when_something_is_mounted", () => {
  const a = volume("/dev/sdx1", "A", device("/dev/sdx"))
  a.can_unmount = true
  assert.equal(D.group([a], () => true)[0].can_unmount, false)
  a.mounted = true
  assert.equal(D.group([a], () => true)[0].can_unmount, true)
})

test("a_partition_does_not_decide_what_its_drive_is", () => {
  const stick = device("/dev/sdx")
  stick.icons = names("media-removable", "media")
  const ventoy = volume("/dev/sdx1", "Demo Boot", stick)
  ventoy.icons = names("drive-harddisk-usb", "drive-harddisk")
  assert.equal(D.group([ventoy], () => true)[0].kind, "usb_stick")
})

test("the_icon_is_the_first_the_theme_can_draw", () => {
  const reader = device("/dev/sdz")
  reader.media_removable = true
  const card = volume("/dev/sdz1", "CARD", reader)
  card.icons = names("media-flash-sd", "media-removable")
  const drives = D.group([card], n => n === "drive-harddisk-usb" || n === "media-removable")
  assert.equal(drives[0].kind, "sd_card")
  assert.equal(drives[0].icon, "drive-harddisk-usb")
  assert.equal(drives[0].glyph, D.glyphOf("sd_card"))
})

// ---- new -----------------------------------------------------------------

test("a_single_partition_drive_opens_with_open", () => {
  const d = D.group([volume("/dev/sdx1", "STICK", device("/dev/sdx"))], () => true)[0]
  assert.deepEqual(D.driveMenuRows(d, false), [
    { kind: "heading", text: "STICK" },
    { kind: "action", label: "Open", command: { kind: "drive_open", id: "/dev/sdx1" } },
  ])
})

test("several_partitions_are_named_and_marked_mounted", () => {
  const a = volume("/dev/sdx1", "EFI", device("/dev/sdx"))
  const b = volume("/dev/sdx2", "DATA", device("/dev/sdx"))
  b.mounted = true
  const d = D.group([a, b], () => true)[0]
  const rows = D.driveMenuRows(d, false)
  assert.deepEqual(rows.map(r => r.label || r.text), ["Demo Cruzer", "Open EFI", "Open DATA (mounted)"])
  assert.equal(rows[2].command.id, "/dev/sdx2")
})

test("eject_is_offered_over_unmount_and_neither_when_nothing_applies", () => {
  const eject = { id: "d", name: "N", partitions: [{ id: "p", name: "P", mounted: true }], can_eject: true, can_unmount: true }
  let rows = D.driveMenuRows(eject, true)
  assert.deepEqual(rows.slice(-2), [
    { kind: "separator" },
    { kind: "action", label: "Eject", command: { kind: "drive_eject", id: "d" } },
  ])
  rows = D.driveMenuRows({ ...eject, can_eject: false }, true)
  assert.equal(rows[rows.length - 1].label, "Unmount")
  rows = D.driveMenuRows({ ...eject, can_eject: false, can_unmount: false }, true)
  assert.equal(rows.some(r => r.kind === "separator"), false)
  rows = D.driveMenuRows(eject, false)
  assert.equal(rows.some(r => r.label === "Eject"), false, "the left-click picker has no Eject")
})
