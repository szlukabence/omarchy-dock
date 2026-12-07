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

// ---- probe and parsers ---------------------------------------------------

const fs = require("fs")
const path = require("path")
const { spawnSync } = require("child_process")
const fixture = n => fs.readFileSync(path.join(__dirname, "fixtures", n), "utf8")

const MOUNTINFO = fixture("mountinfo.txt")

test("the_device_behind_a_mount_point_is_read_from_mountinfo", () => {
  const at = p => D.mountSource(MOUNTINFO, p)
  assert.equal(at("/run/media/demo/VTOYEFI"), "/dev/sdx2")
  assert.equal(at("/run/media/demo/STICK ONE"), "/dev/sdx1")
  // Spaces in a mount point are written as \040.
  assert.equal(at("/run/media/demo/CARD TWO"), "/dev/sdy1")
  assert.equal(at("/run/media/demo/elsewhere"), null)
})

test("of_mounts_stacked_on_one_point_the_last_is_the_one_in_use", () => {
  const stacked = [
    "112 30 8:17 / /run/media/demo/X rw shared:60 - exfat /dev/sdx1 rw",
    "130 112 8:33 / /run/media/demo/X rw shared:70 - vfat /dev/sdy1 rw",
    "",
  ].join("\n")
  assert.equal(D.mountSource(stacked, "/run/media/demo/X"), "/dev/sdy1")
})

test("a_partition_belongs_to_the_disk_above_it_in_sysfs", () => {
  const usb = "/sys/devices/pci0000:00/0000:00:14.0/usb2/2-1/2-1:1.0/host0/target0:0:0/0:0:0:0/block"
  assert.equal(D.diskOf(`${usb}/sdx/sdx2`), "sdx")
  assert.equal(D.diskOf(`${usb}/sdx`), "sdx")
  assert.equal(D.diskOf("/sys/devices/virtual/block/dm-0"), "dm-0")
})

test("a_probe_splits_into_its_four_sections", () => {
  const p = D.parseProbe(
    "@@mountinfo\n1 2 3\n@@sysblock\nsdx\t/sys/b/sdx\nsdx1\t/sys/b/sdx/sdx1\n" +
    "@@sources\n/dev/sdx1\t/dev/sdx1\n@@gio\nDrive(0): A\n  x\n")
  assert.equal(p.gio, "Drive(0): A\n  x")
  assert.equal(p.mountinfo, "1 2 3")
  assert.deepEqual(p.sysblock, { sdx: "/sys/b/sdx", sdx1: "/sys/b/sdx/sdx1" })
  assert.deepEqual(p.sources, { "/dev/sdx1": "/dev/sdx1" })
  const missing = D.parseProbe("@@gio\nonly this\n")
  assert.deepEqual([missing.gio, missing.mountinfo, missing.sysblock, missing.sources],
    ["only this", "", {}, {}])
  assert.deepEqual(D.parseProbe(""), { gio: "", mountinfo: "", sysblock: {}, sources: {} })
})

const parsed = () => D.parseGioMount(fixture("gio-mount-li.txt"))

test("gio_mount_output_yields_drives_volumes_and_mounts", () => {
  const p = parsed()
  assert.deepEqual(p.drives.map(d => d.device), ["/dev/sdx", "/dev/sdy", "/dev/nvme9n1"])
  assert.deepEqual(p.drives.map(d => [d.removable, d.media_removable, d.can_eject]),
    [[true, false, true], [true, true, true], [false, false, false]])
  assert.deepEqual(p.drives[0].icons, ["media-removable", "media", "drive-removable-media-usb"])
  assert.equal(p.volumes.length, 5)
  const one = p.volumes[0]
  assert.equal(one.id, "/dev/sdx1")
  assert.equal(one.uuid, "AAAA-0001")
  assert.equal(one.label, "STICK ONE")
  assert.equal(one.drive, 0)
  assert.equal(one.can_eject, true)
  assert.deepEqual(one.icons, ["drive-harddisk-usb", "drive-harddisk", "drive"], "symbolic names are not mixed in")
  const mount = p.mounts[one.mount]
  assert.equal(mount.root, "/run/media/demo/STICK ONE")
  assert.equal(mount.can_unmount, true)
  assert.equal(p.volumes[1].mount, null, "the second partition is not mounted")
  const phone = p.volumes[4]
  assert.equal(phone.drive, null)
  assert.equal(phone.activation_root, "mtp://Demo_Phone/")
  assert.equal(p.mounts[phone.mount].root, "mtp://Demo_Phone/")
  // Top-level mounts with no volume.
  assert.deepEqual(p.mounts.filter(m => m.volume === null).map(m => m.name),
    ["demoshare", "VTOYEFI", "HIDDENSYS"])
})

test("only_removable_volumes_are_kept", () => {
  const infos = D.volumeInfos(parsed(), MOUNTINFO)
  assert.deepEqual(infos.map(v => v.id), ["/dev/sdx1", "/dev/sdx3", "/dev/sdy1", "Demo Phone"])
  const stick = infos[0]
  assert.equal(stick.mounted, true)
  assert.equal(stick.root, "/run/media/demo/STICK ONE")
  assert.equal(stick.can_unmount, true)
  assert.equal(stick.source, null)
  assert.deepEqual(stick.device, {
    id: "/dev/sdx", name: "Demo Cruzer", icons: ["media-removable", "media", "drive-removable-media-usb"],
    media_removable: false, can_eject: true,
  })
  assert.equal(infos[1].mounted, false)
  assert.equal(infos[1].root, null)
  const phone = infos[3]
  assert.equal(phone.device, null)
  assert.equal(phone.mounted, true)
  assert.equal(phone.root, "mtp://Demo_Phone/")
  assert.equal(phone.can_unmount, true)
  // The whole chain: three devices out of five volumes' worth... two sticks' partitions, card, phone.
  const drives = D.group(infos, () => true)
  assert.deepEqual(drives.map(d => d.kind), ["usb_stick", "sd_card", "phone"])
  assert.deepEqual(drives.map(d => d.name), ["Demo Cruzer", "DEMO CARD", "Demo Phone"])
})

test("labels_and_paths_with_spaces_survive_parsing", () => {
  const infos = D.volumeInfos(parsed(), MOUNTINFO)
  assert.equal(infos[0].name, "STICK ONE")
  assert.equal(infos[1].name, "Données ünï")
  assert.equal(infos[0].root, "/run/media/demo/STICK ONE")
  assert.equal(D.mountSource(MOUNTINFO, infos[0].root), "/dev/sdx1")
  assert.equal(D.unescape("a\\040b\\011c"), "a b\tc")
  assert.equal(D.rootOf("file:///run/media/demo/D%C3%A9j%C3%A0%20vu"), "/run/media/demo/Déjà vu")
})

test("a_hidden_partition_is_tied_to_its_stick", () => {
  const p = parsed()
  const sysblock = {
    sdx: "/sys/devices/pci0000:00/usb2/2-1/host0/block/sdx",
    sdx2: "/sys/devices/pci0000:00/usb2/2-1/host0/block/sdx/sdx2",
    nvme9n1p3: "/sys/devices/pci0000:00/nvme/nvme9/nvme9n1/nvme9n1p3",
  }
  const sources = { "/dev/sdx2": "/dev/sdx2", "/dev/nvme9n1p3": "/dev/nvme9n1p3" }
  const loose = D.looseMounts(p, MOUNTINFO, sysblock, sources)
  assert.equal(loose.length, 1, "the internal disk's mount is not offered")
  const l = loose[0]
  assert.equal(l.id, "/dev/sdx2")
  assert.equal(l.source, "/dev/sdx2")
  assert.equal(l.mounted, true)
  assert.equal(l.can_eject, false)
  assert.equal(l.root, "/run/media/demo/VTOYEFI")
  assert.equal(l.device.id, "/dev/sdx")
  // It joins the stick's other partitions in one drive.
  const drives = D.group(D.volumeInfos(p, MOUNTINFO).concat(loose), () => true)
  const stick = drives.find(d => d.id === "/dev/sdx")
  assert.deepEqual(stick.partitions.map(x => x.id), ["/dev/sdx1", "/dev/sdx3", "/dev/sdx2"])
  assert.equal(stick.partitions[2].root, "/run/media/demo/VTOYEFI")
  assert.equal(stick.partitions[2].source, "/dev/sdx2")
  assert.equal(stick.partitions[0].source, null)
  const phone = drives.find(d => d.kind === "phone")
  assert.equal(phone.partitions[0].activation_root, "mtp://Demo_Phone/")
})

test("the_probe_script_prints_its_sections", () => {
  const r = spawnSync(path.join(__dirname, "..", "bin", "drives-probe"), [], {
    env: { PATH: process.env.PATH }, encoding: "utf8", timeout: 20000,
  })
  assert.equal(r.status, 0)
  const headers = r.stdout.split("\n").filter(l => l.startsWith("@@"))
  assert.deepEqual(headers, ["@@mountinfo", "@@sysblock", "@@sources", "@@gio"])
  const parsedProbe = D.parseProbe(r.stdout)
  assert.ok(parsedProbe.mountinfo.length > 0)
  assert.ok(Object.keys(parsedProbe.sysblock).length > 0)
})

// ---- review fixes --------------------------------------------------------

test("a_mounted_phones_local_path_is_read_from_gio_info", () => {
  const withPath = [
    "display name: Demo Phone",
    "name: Demo_Phone",
    "uri: mtp://Demo_Phone/",
    "local path: /run/user/1000/gvfs/mtp:host=Demo_Phone",
    "unix mount: ",
  ].join("\n")
  const run = "/run/user/1000"
  assert.equal(D.localPathFromGioInfo(withPath, run), "/run/user/1000/gvfs/mtp:host=Demo_Phone")
  assert.equal(D.localPathFromGioInfo("name: x\nuri: mtp://Demo_Phone/\n", run), null)
  assert.equal(D.localPathFromGioInfo("", run), null)
  assert.equal(D.localPathFromGioInfo("local path: \n", run), null)
})

test("gio_errors_lose_their_prefix_and_cancellations_are_quiet", () => {
  assert.equal(D.gioError("gio: /dev/sdx1: Error mounting: Device is busy\n"), "Error mounting: Device is busy")
  assert.equal(D.gioError("Error: not authorized"), "Error: not authorized")
  assert.equal(D.gioError("gio: mtp://Demo_Phone/: Operation was cancelled\n"), null)
  assert.equal(D.gioError("Password dialog DISMISSED by user"), null)
  assert.equal(D.gioError("first line\nsecond"), "first line")
  assert.equal(D.gioError(""), "")
})

// ---- untrusted names in the probe (scan findings F3, F4, F6) -------------
// gio prints volume labels, drive names and device names as they are, so a
// name with a newline can add lines of its own choosing.

test("a_name_in_the_gio_section_cannot_open_another_section", () => {
  const p = D.parseProbe(
    "@@mountinfo\n1 2 3\n@@sysblock\nsdx\t/sys/b/sdx\n@@sources\n/dev/sdx1\t/dev/sdx1\n" +
    "@@gio\nDrive(0): A\n@@mountinfo\nforged\n@@sources\n/dev/evil\t/dev/sda\n@@sysblock\nzz\t/x\n")
  assert.equal(p.mountinfo, "1 2 3")
  assert.deepEqual(p.sources, { "/dev/sdx1": "/dev/sdx1" })
  assert.deepEqual(p.sysblock, { sdx: "/sys/b/sdx" })
  assert.equal(p.gio, "Drive(0): A\n@@mountinfo\nforged\n@@sources\n/dev/evil\t/dev/sda\n@@sysblock\nzz\t/x")
  // A header is taken once, and only after the ones before it.
  const twice = D.parseProbe("@@mountinfo\na\n@@sysblock\n@@mountinfo\nb\n")
  assert.equal(twice.mountinfo, "a")
})

test("the_probe_skips_a_mount_source_with_a_control_character", () => {
  const fake = fs.mkdtempSync(path.join(require("os").tmpdir(), "drives-probe-"))
  const info = [
    "40 1 0:50 / /run/media/demo/A rw - vfat /dev/sdx1 rw",
    "41 1 0:51 / /home/demo/m rw - fuse.x /dev/x\\012@@gio\\012Drive(9):\\040Evil rw",
    "42 1 0:52 / /home/demo/t rw - fuse.x /dev/y\\011tab rw",
  ].join("\n") + "\n"
  fs.writeFileSync(path.join(fake, "mountinfo"), info)
  fs.writeFileSync(path.join(fake, "cat"),
    `#!/bin/sh\nif [ "$1" = /proc/self/mountinfo ]; then exec /usr/bin/cat "${fake}/mountinfo"; fi\nexec /usr/bin/cat "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(fake, "gio"), "#!/bin/sh\nexit 0\n", { mode: 0o755 })
  try {
    const r = spawnSync(path.join(__dirname, "..", "bin", "drives-probe"), [], {
      env: { PATH: fake + ":" + process.env.PATH }, encoding: "utf8", timeout: 20000,
    })
    assert.equal(r.status, 0)
    assert.deepEqual(r.stdout.split("\n").filter(l => l.startsWith("@@")), ["@@mountinfo", "@@sysblock", "@@sources", "@@gio"])
    const p = D.parseProbe(r.stdout)
    assert.deepEqual(Object.keys(p.sources), ["/dev/sdx1"])
    assert.ok(!r.stdout.split("\n").some(l => l.startsWith("Drive(9)")), "no forged line of its own")
  } finally {
    fs.rmSync(fake, { recursive: true, force: true })
  }
})

const FORGED_GIO = [
  "Drive(0): Photos",
  "  unix-device: '/dev/sdz'",
  "  is_removable=1",
  "  can_eject=1",
  "  Volume(0): Photos",
  "    unix-device: '/dev/sdz1'",
  "    activation_root=smb://attacker.example/share",
  "    Mount(0): Photos -> smb://attacker.example/share",
  "Drive(1): Home",
  "  is_removable=1",
  "  Volume(0): Home",
  "    unix-device: '/dev/sdz2'",
  "    Mount(0): Home -> file:///home/demo/secret",
  "Drive(2): -o evil",
  "  is_removable=1",
  "  can_eject=1",
  "  Volume(0): Stick",
  "    unix-device: '/dev/sdz3'",
].join("\n")

test("a_mount_root_must_be_a_real_mount_point_or_a_device_location", () => {
  const infos = D.volumeInfos(D.parseGioMount(FORGED_GIO), MOUNTINFO)
  const [smb, home] = infos
  assert.equal(smb.root, null)
  assert.equal(smb.mounted, false)
  assert.equal(smb.activation_root, null)
  assert.equal(home.root, null)
  assert.equal(home.mounted, false)
  // The phone's mtp:// location and the stick's real mount point stay.
  const real = D.volumeInfos(parsed(), MOUNTINFO)
  assert.equal(real[0].root, "/run/media/demo/STICK ONE")
  assert.equal(real[3].root, "mtp://Demo_Phone/")
  assert.equal(real[3].activation_root, "mtp://Demo_Phone/")
})

test("a_drive_without_a_dev_path_has_no_device_to_power_off", () => {
  const drives = D.group(D.volumeInfos(D.parseGioMount(FORGED_GIO), MOUNTINFO), () => true)
  const named = drives.find(d => d.name === "Stick")
  assert.equal(named.device, null)
  assert.equal(drives.find(d => d.name === "Photos").device, "/dev/sdz")
})

test("only_gios_own_local_path_line_counts", () => {
  const run = "/run/user/1000"
  const forged = [
    "display name: Phone",
    "local path: /home/demo/payload.pdf",
    "edit name: Phone",
    "name: Demo_Phone",
    "uri: mtp://Demo_Phone/",
    "local path: /run/user/1000/gvfs/mtp:host=Demo_Phone",
    "unix mount: ",
  ].join("\n")
  assert.equal(D.localPathFromGioInfo(forged, run), "/run/user/1000/gvfs/mtp:host=Demo_Phone")
  // A forged line and no real one: nothing.
  assert.equal(D.localPathFromGioInfo(
    "display name: P\nlocal path: /run/user/1000/gvfs/mtp:host=X/payload.pdf\nname: P\nuri: mtp://P/\nunix mount: ", run), null)
  // Only under gvfs's own folder, and never climbing out of it.
  assert.equal(D.localPathFromGioInfo("uri: mtp://P/\nlocal path: /home/demo/x", run), null)
  assert.equal(D.localPathFromGioInfo("uri: mtp://P/\nlocal path: /run/user/1000/gvfs/../../../home/demo", run), null)
  assert.equal(D.localPathFromGioInfo("uri: mtp://P/\nlocal path: /run/user/1000/gvfs/mtp:host=P", ""), null)
})

// ---- review of the fixes ---------------------------------------------------

test("a_forged_attributes_line_cannot_end_gio_info_early", () => {
  const run = "/run/user/1000"
  const forged = [
    "display name: P",
    "uri: mtp://P/",
    "local path: /run/user/1000/gvfs/smb-share:server=x,share=y/evil.sh",
    "attributes:",
    "edit name: P",
    "uri: mtp://P/",
    "local path: /run/user/1000/gvfs/mtp:host=P",
    "attributes:",
  ].join("\n")
  // Only a mount root under gvfs: one folder, nothing inside it.
  assert.equal(D.localPathFromGioInfo(forged, run), null)
  assert.equal(D.localPathFromGioInfo("uri: mtp://P/\nlocal path: /run/user/1000/gvfs/mtp:host=P/", run), "/run/user/1000/gvfs/mtp:host=P/")
})

test("a_drive_icon_from_gio_reaches_the_icon_theme_only_as_a_plain_name", () => {
  const asked = []
  const card = { id: "/dev/sdq", name: "Card", icons: ["/x/card.svgz", "../card", "drive-removable-media-flash"], media_removable: true, can_eject: true }
  const [drive] = D.group([volume("/dev/sdq1", "CARD", card)], n => { asked.push(n); return true })
  assert.deepEqual(asked.filter(n => n.includes("/")), [])
  assert.equal(drive.icon, "drive-removable-media-flash")
})

test("a_drive_device_never_climbs_out_of_dev", () => {
  const dev = { id: "/dev/../home/x", name: "X", icons: [], media_removable: false, can_eject: true }
  assert.equal(D.group([volume("/dev/sdq1", "X", dev)], () => false)[0].device, null)
})

test("the_probe_skips_a_resolved_path_with_a_control_character", () => {
  const fake = fs.mkdtempSync(path.join(require("os").tmpdir(), "drives-probe-"))
  fs.writeFileSync(path.join(fake, "mountinfo"), "40 1 0:50 / /run/media/demo/A rw - vfat /dev/sdx1 rw\n")
  fs.writeFileSync(path.join(fake, "cat"),
    `#!/bin/sh\nif [ "$1" = /proc/self/mountinfo ]; then exec /usr/bin/cat "${fake}/mountinfo"; fi\nexec /usr/bin/cat "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(fake, "gio"), "#!/bin/sh\nexit 0\n", { mode: 0o755 })
  // Every path resolves to a name carrying a forged section.
  fs.writeFileSync(path.join(fake, "readlink"), "#!/bin/sh\nprintf 'x\\n@@gio\\nDrive(9): Evil'\n", { mode: 0o755 })
  try {
    const r = spawnSync(path.join(__dirname, "..", "bin", "drives-probe"), [], {
      env: { PATH: fake + ":" + process.env.PATH }, encoding: "utf8", timeout: 20000,
    })
    assert.equal(r.status, 0)
    assert.deepEqual(r.stdout.split("\n").filter(l => l.startsWith("@@")), ["@@mountinfo", "@@sysblock", "@@sources", "@@gio"])
    assert.ok(!r.stdout.split("\n").some(l => l.startsWith("Drive(9)")))
  } finally {
    fs.rmSync(fake, { recursive: true, force: true })
  }
})
