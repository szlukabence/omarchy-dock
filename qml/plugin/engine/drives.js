.pragma library

// Removable devices as the dock shows them: one tile per physical device,
// however many partitions it carries (src/drives.rs and src/state/drive.rs).
// Pure: gio's output is parsed further down (parseGioMount), the icon theme
// is injected as hasIcon, and nothing here touches a process.

var DEVICE_SCHEMES = ["mtp", "gphoto2", "afc"]
var DEFAULT_ICON = "drive-removable-media"

// Whether a volume belongs in the dock. `flags` is its drive's
// [removable, media_removable] when it has one; without a drive the scheme of
// its activation root decides (gvfs presents phones and cameras that way).
function isRemovable(flags, scheme) {
  if (flags) return !!(flags[0] || flags[1])
  return scheme !== null && scheme !== undefined && DEVICE_SCHEMES.indexOf(scheme) >= 0
}

function anyContains(names, word) {
  for (var i = 0; i < names.length; i++) if (names[i].indexOf(word) >= 0) return true
  return false
}

// A phone or camera, from its volume's icon names: gvfs gives it no drive.
function deviceKindFromIcons(icons) {
  if (anyContains(icons, "phone") || anyContains(icons, "multimedia-player")) return "phone"
  if (anyContains(icons, "camera")) return "camera"
  return "usb_stick"
}

// A drive, from its own icon names and whether its media comes out of it
// (never from its partitions': gvfs draws a stick's partition as a disk).
function deviceKindOfDrive(icons, mediaRemovable) {
  if (anyContains(icons, "optical")) return "optical"
  if (mediaRemovable || anyContains(icons, "flash") || anyContains(icons, "card-reader")) return "sd_card"
  if (anyContains(icons, "harddisk")) return "external_disk"
  return "usb_stick"
}

// Material Design glyphs from the Nerd Font, as the recording button uses.
function glyphOf(kind) {
  switch (kind) {
    case "usb_stick": return String.fromCodePoint(0xf129e)
    case "sd_card": return String.fromCodePoint(0xf0479)
    case "external_disk": return String.fromCodePoint(0xf02ca)
    case "optical": return String.fromCodePoint(0xf05ee)
    case "phone": return String.fromCodePoint(0xf011c)
    case "camera": return String.fromCodePoint(0xf0100)
  }
  return String.fromCodePoint(0xf129e)
}

// Icon names to try, best first. A card tries its own flash/card icons, then
// a disk's; a stick and an external disk their USB names; then the rest.
function iconCandidates(kind, icons) {
  var tries = []
  var i
  if (kind === "sd_card") {
    for (i = 0; i < icons.length; i++) {
      if (icons[i].indexOf("flash") >= 0 || icons[i].indexOf("card") >= 0) tries.push(icons[i])
    }
    tries.push("drive-harddisk-usb", "drive-harddisk")
  } else if (kind === "usb_stick") {
    tries.push("drive-removable-media-usb")
  } else if (kind === "external_disk") {
    tries.push("drive-harddisk-usb")
  }
  for (i = 0; i < icons.length; i++) if (tries.indexOf(icons[i]) < 0) tries.push(icons[i])
  return tries
}

// Gather volumes into devices, in the order their first volume came.
// `volumes` are { id, name, icons, mounted, can_eject, can_unmount, root,
// device: { id, name, icons, media_removable, can_eject } | null }.
function group(volumes, hasIcon) {
  var devices = []
  var i, j
  for (i = 0; i < volumes.length; i++) {
    var v = volumes[i]
    var id = v.device ? v.device.id : v.id
    var at = -1
    for (j = 0; j < devices.length; j++) if (devices[j].drive.id === id) { at = j; break }
    if (at < 0) {
      devices.push({
        drive: {
          id: id,
          name: "",
          icon: "",
          kind: "usb_stick",
          glyph: "",
          can_eject: v.device ? !!v.device.can_eject : !!v.can_eject,
          can_unmount: false,
          device: v.device ? v.device.id : null,
          partitions: [],
        },
        info: v.device,
        icons: [],
      })
      at = devices.length - 1
    }
    var d = devices[at]
    d.drive.can_unmount = d.drive.can_unmount || (!!v.mounted && !!v.can_unmount)
    d.icons = d.icons.concat(v.icons || [])
    d.drive.partitions.push({
      id: v.id,
      name: v.name,
      mounted: !!v.mounted,
      root: v.root === undefined ? null : v.root,
      device: v.id,
    })
  }

  var out = []
  for (i = 0; i < devices.length; i++) {
    var dev = devices[i]
    var drive = dev.drive
    var kind, icons
    if (dev.info) {
      kind = deviceKindOfDrive(dev.info.icons || [], !!dev.info.media_removable)
      icons = dev.info.icons || []
    } else {
      kind = deviceKindFromIcons(dev.icons)
      icons = dev.icons
    }
    // One partition goes by its own label, several by the plugged-in thing.
    if (drive.partitions.length === 1) drive.name = drive.partitions[0].name
    else if (dev.info) drive.name = dev.info.name
    else drive.name = drive.partitions[0].name
    drive.kind = kind
    drive.glyph = glyphOf(kind)
    var tries = iconCandidates(kind, icons)
    drive.icon = DEFAULT_ICON
    for (j = 0; j < tries.length; j++) if (hasIcon(tries[j])) { drive.icon = tries[j]; break }
    out.push(drive)
  }
  return out
}

// The menu for a drive (src/ui/menu.rs build_drive). `eject` adds Eject, or
// Unmount when only that applies; a left-click picker has neither.
function driveMenuRows(drive, eject) {
  var rows = [{ kind: "heading", text: drive.name }]
  var single = drive.partitions.length === 1
  for (var i = 0; i < drive.partitions.length; i++) {
    var p = drive.partitions[i]
    var label = single ? "Open" : p.mounted ? "Open " + p.name + " (mounted)" : "Open " + p.name
    rows.push({ kind: "action", label: label, command: { kind: "drive_open", id: p.id } })
  }
  var undo = drive.can_eject ? "Eject" : drive.can_unmount ? "Unmount" : null
  if (eject && undo) {
    rows.push({ kind: "separator" })
    rows.push({ kind: "action", label: undo, command: { kind: "drive_eject", id: drive.id } })
  }
  return rows
}

// A second click waits for the first: one operation per drive at a time.
function newBusy() {
  return {}
}

function begin(busy, id) {
  if (Object.prototype.hasOwnProperty.call(busy, id)) return false
  busy[id] = true
  return true
}

function end(busy, id) {
  delete busy[id]
}
