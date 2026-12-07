.pragma library
.import "icons.js" as Icons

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
    // A phone never joins a drive, whatever gio named it.
    for (j = 0; j < devices.length; j++) {
      if (devices[j].drive.id === id && !!devices[j].info === !!v.device) { at = j; break }
    }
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
          // What udisksctl powers off: only a device path, never a name.
          device: v.device && devicePath(v.device.id) ? v.device.id : null,
          // The media the kernel saw at that path when it was checked: what
          // a power-off names, so other media plugged in since is never hit.
          diskseq: v.device && v.device.diskseq ? v.device.diskseq : null,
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
      // Only a device the kernel tied to this drive (or a phone's USB node).
      device: v.unix_device ? v.unix_device : null,
      // A hidden partition mounted by hand: its device, to unmount before an
      // eject. A phone with nothing mounted: where gvfs mounts it from.
      source: v.source === undefined ? null : v.source,
      activation_root: v.activation_root === undefined ? null : v.activation_root,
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
    // gio's icon names are as untrusted as its labels: only a plain theme
    // name may reach the icon theme, which opens what a path names.
    for (j = 0; j < tries.length; j++) {
      if (Icons.themeIconName(tries[j]) && hasIcon(tries[j])) { drive.icon = tries[j]; break }
    }
    out.push(drive)
  }
  return out
}

// Whether a name is a path under /dev that stays there.
function devicePath(s) {
  var parts = String(s).split("/")
  return parts.length >= 3 && parts[0] === "" && parts[1] === "dev" && parts[2] !== ""
    && parts.indexOf("..") < 0 && parts.indexOf(".") < 0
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

// Why an eject must not go ahead, or null. `seen` is the drive the menu was
// built from, `now` the drive of that id in a probe taken after the click:
// another diskseq is other media at the same /dev name.
function ejectCheck(seen, now) {
  if (now === null || now === undefined) return "it is no longer there"
  if ((seen.diskseq || null) !== (now.diskseq || null)) return "it changed meanwhile, try again"
  if (!(now.can_eject || now.can_unmount)) return "there is nothing to eject"
  return null
}

// The commands an eject runs, in order (src/drives.rs eject): hidden
// partitions mounted by hand first, then the whole device ejected, or what
// is mounted unmounted when it cannot eject. A power-off names the media by
// its diskseq, never by a /dev name another device may have taken since.
function ejectSteps(drive) {
  var steps = []
  var roots = []
  var i
  for (i = 0; i < drive.partitions.length; i++) {
    var p = drive.partitions[i]
    if (p.source) steps.push(["udisksctl", "unmount", "-b", p.source])
    else if (p.mounted && p.root) roots.push(p.root)
  }
  if (drive.can_eject) {
    if (roots.length > 0) steps.push(["gio", "mount", "-e", roots[0]])
    else if (/^[0-9]+$/.test(drive.diskseq || "")) {
      steps.push(["udisksctl", "power-off", "-b", "/dev/disk/by-diskseq/" + drive.diskseq])
    }
  } else {
    for (i = 0; i < roots.length; i++) steps.push(["gio", "mount", "-u", roots[i]])
  }
  return steps
}

// ---- Reading the probe (bin/drives-probe) ---------------------------------

// The probe prints five sections, each introduced by a line "@@name", in
// this order. A header counts only after the ones before it, so none can
// follow gio's, the last: gio prints names as they are, and a label with a
// newline could otherwise start a section of its own.
var PROBE_SECTIONS = ["mountinfo", "sysblock", "sources", "blocks", "gio"]

function parseProbe(text) {
  var out = { gio: "", mountinfo: "", sysblock: {}, sources: {}, blocks: {} }
  var raw = { gio: [], mountinfo: [], sysblock: [], sources: [], blocks: [] }
  var cur = null
  var at = -1
  var lines = String(text || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    var next = line.indexOf("@@") === 0 ? PROBE_SECTIONS.indexOf(line.slice(2)) : -1
    if (next > at) {
      at = next
      cur = raw[PROBE_SECTIONS[next]]
      continue
    }
    if (cur) cur.push(line)
  }
  out.gio = raw.gio.join("\n").replace(/\n$/, "")
  out.mountinfo = raw.mountinfo.join("\n").replace(/\n$/, "")
  out.sysblock = pairs(raw.sysblock)
  out.sources = pairs(raw.sources)
  out.blocks = parseBlocks(raw.blocks)
  return out
}

function own(map, key) {
  return map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null
}

// A kernel block device name: one plain path segment.
function blockName(s) {
  return /^[A-Za-z0-9_.:+-]+$/.test(String(s)) && s !== "." && s !== ".."
}

// The probe's "@@blocks" lines, "name<TAB>key<TAB>value", as
// { name: { diskseq, removable, type, slaves } }. A value of the wrong shape
// is left out.
function parseBlocks(lines) {
  var map = {}
  for (var i = 0; i < lines.length; i++) {
    var f = lines[i].split("\t")
    if (f.length !== 3 || !blockName(f[0])) continue
    var b = own(map, f[0])
    if (b === null) b = map[f[0]] = { diskseq: null, removable: null, type: null, slaves: [] }
    if (f[1] === "diskseq" && /^[0-9]+$/.test(f[2])) b.diskseq = f[2]
    else if (f[1] === "removable" && /^[01]$/.test(f[2])) b.removable = f[2] === "1"
    else if (f[1] === "type" && /^[A-Za-z0-9]+$/.test(f[2])) b.type = f[2]
    else if (f[1] === "slave" && blockName(f[2])) b.slaves.push(f[2])
  }
  return map
}

// ---- What the kernel says (the probe's mountinfo, sysblock, sources and
// blocks; `k` below is parseProbe's result) ---------------------------------
//
// gio prints names as they are, so a label can forge lines of its own: a
// whole drive, its device path and its flags. What a drive is, and which
// partitions and mounts are on it, is therefore taken from the kernel, and
// gio's text only gives names, icons and what gvfs offers to do.

// The whole disk a /dev path names: { name, diskseq, removable }, or null
// when the kernel lists no such disk or gives it no diskseq. Removable as
// udisks counts it: the kernel's own flag, a USB or FireWire bus, an SD card.
function kernelDisk(device, k) {
  if (!devicePath(device)) return null
  var parts = String(device).split("/")
  if (parts.length !== 3 || !blockName(parts[2])) return null
  var name = parts[2]
  var sys = own(k.sysblock, name)
  var b = own(k.blocks, name)
  if (sys === null || b === null || diskNameOf(name, k) !== name) return null
  var bus = false
  var segs = sys.split("/")
  for (var i = 0; i < segs.length; i++) if (/^(usb|fw)[0-9]+$/.test(segs[i])) bus = true
  return { name: name, diskseq: b.diskseq, removable: b.removable === true || bus || b.type === "SD" || b.type === "SDcombo" }
}

// Whether block device `name` is disk `disk`, a partition of it, or a
// mapping (LUKS, LVM) built on one of those.
function onDisk(name, disk, k, depth) {
  if (depth > 8 || !blockName(name)) return false
  if (diskNameOf(name, k) === disk) return true
  var b = own(k.blocks, name)
  if (b === null) return false
  for (var i = 0; i < b.slaves.length; i++) if (onDisk(b.slaves[i], disk, k, depth + 1)) return true
  return false
}

function deviceOnDisk(device, disk, k) {
  if (!devicePath(device)) return false
  var parts = String(device).split("/")
  return parts.length === 3 && onDisk(parts[2], disk, k, 0)
}

// Whether `root` is a mount point the kernel has mounted from disk `disk`.
function rootOnDisk(root, disk, k) {
  if (!root || root.charAt(0) !== "/") return false
  var source = mountSource(k.mountinfo, root)
  if (source === null) return false
  var resolved = own(k.sources, source)
  return resolved !== null && deviceOnDisk(resolved, disk, k)
}

function pairs(lines) {
  var map = {}
  for (var i = 0; i < lines.length; i++) {
    var tab = lines[i].indexOf("\t")
    if (tab > 0) map[lines[i].slice(0, tab)] = lines[i].slice(tab + 1)
  }
  return map
}

function percentDecode(s) {
  try { return decodeURIComponent(s) } catch (e) { return s }
}

// The local path of a file:// URI; any other URI is returned as it came.
function rootOf(uri) {
  if (uri && uri.indexOf("file://") === 0) return percentDecode(uri.slice("file://".length))
  return uri
}

function schemeOf(uri) {
  var m = /^([a-z][a-z0-9+.-]*):/i.exec(uri || "")
  return m ? m[1].toLowerCase() : null
}

function iconsOf(text) {
  var out = []
  var re = /\[([^\]]*)\]/g
  var m
  while ((m = re.exec(text)) !== null) out.push(m[1])
  return out
}

// `gio mount -li` (LC_ALL=C) as drives, volumes and mounts. Blocks nest by
// indentation: a Drive holds Volumes, a Volume may hold its Mount; a phone's
// Volume stands alone. Attribute lines belong to the nearest enclosing block.
function parseGioMount(text) {
  var drives = [], volumes = [], mounts = []
  var stack = []
  var lines = String(text || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    var indent = line.length - line.replace(/^ +/, "").length
    var h = /^( *)(Drive|Volume|Mount)\((\d+)\): (.*)$/.exec(line)
    var block = null
    if (h) {
      while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop()
      var parent = stack.length > 0 ? stack[stack.length - 1] : null
      if (h[2] === "Drive") {
        block = { type: "drive", indent: indent, i: drives.length }
        drives.push({ name: h[4], device: null, icons: [], removable: false, media_removable: false, can_eject: false })
      } else if (h[2] === "Volume") {
        block = { type: "volume", indent: indent, i: volumes.length }
        volumes.push({
          name: h[4], id: null, uuid: null, label: null, icons: [], can_mount: false, can_eject: false,
          activation_root: null, drive: parent && parent.type === "drive" ? parent.i : null, mount: null,
        })
      } else {
        var arrow = h[4].lastIndexOf(" -> ")
        var name = arrow >= 0 ? h[4].slice(0, arrow) : h[4]
        var uri = arrow >= 0 ? h[4].slice(arrow + 4) : ""
        block = { type: "mount", indent: indent, i: mounts.length }
        mounts.push({
          name: name, uri: uri, root: rootOf(uri), icons: [], can_unmount: false, can_eject: false,
          volume: parent && parent.type === "volume" ? parent.i : null,
        })
        if (parent && parent.type === "volume") volumes[parent.i].mount = block.i
      }
      stack.push(block)
      continue
    }
    if (line.trim() === "") continue
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop()
    if (stack.length === 0) continue
    var top = stack[stack.length - 1]
    var t = line.trim()
    var o = top.type === "drive" ? drives[top.i] : top.type === "volume" ? volumes[top.i] : mounts[top.i]
    var m
    if ((m = /^unix-device: '(.*)'$/.exec(t))) { if (top.type !== "mount") o.device = o.id = m[1] }
    else if ((m = /^uuid: '(.*)'$/.exec(t))) { if (top.type === "volume") o.uuid = m[1] }
    else if ((m = /^label: '(.*)'$/.exec(t))) { if (top.type === "volume") o.label = m[1] }
    else if ((m = /^themed icons:\s*(.*)$/.exec(t))) o.icons = iconsOf(m[1])
    else if ((m = /^is_removable=(\d)/.exec(t))) o.removable = m[1] === "1"
    else if ((m = /^is_media_removable=(\d)/.exec(t))) o.media_removable = m[1] === "1"
    else if ((m = /^can_eject=(\d)/.exec(t))) o.can_eject = m[1] === "1"
    else if ((m = /^can_mount=(\d)/.exec(t))) o.can_mount = m[1] === "1"
    else if ((m = /^can_unmount=(\d)/.exec(t))) o.can_unmount = m[1] === "1"
    else if ((m = /^activation_root=(.*)$/.exec(t))) o.activation_root = m[1]
  }
  // A mount standing beside its volume (a phone) is tied by its root.
  for (var v = 0; v < volumes.length; v++) {
    if (volumes[v].mount !== null || !volumes[v].activation_root) continue
    for (var k = 0; k < mounts.length; k++) {
      if (mounts[k].volume === null && mounts[k].uri === volumes[v].activation_root) {
        volumes[v].mount = k
        mounts[k].volume = v
        break
      }
    }
  }
  return { drives: drives, volumes: volumes, mounts: mounts }
}

function deviceInfoOf(drive, disk) {
  return {
    id: drive.device !== null ? drive.device : drive.name,
    name: drive.name,
    icons: drive.icons,
    media_removable: drive.media_removable,
    can_eject: drive.can_eject,
    diskseq: disk ? disk.diskseq : null,
  }
}

// How many of gio's blocks name `device`. udisks lists each device once, so
// a second block naming it is one a label forged, and neither is believed:
// the kernel's checks would pass both, the real device being plugged in.
function timesNamed(blocks, device) {
  var n = 0
  for (var i = 0; i < blocks.length; i++) if (blocks[i].device !== null && blocks[i].device === device) n++
  return n
}

// The removable volumes, as group() takes them (Rust `read` and `volume_id`).
// A volume on a drive is kept only when the kernel lists that drive as a
// removable disk and the volume's device on it; its mount root only when the
// kernel has it mounted from that disk. A phone or camera (no drive) is
// known by its gvfs location alone and carries no block device.
function volumeInfos(parsed, k) {
  var out = []
  for (var i = 0; i < parsed.volumes.length; i++) {
    var v = parsed.volumes[i]
    var drive = v.drive !== null ? parsed.drives[v.drive] : null
    var disk = null
    if (v.id !== null && timesNamed(parsed.volumes, v.id) !== 1) continue
    if (drive !== null) {
      if (!isRemovable([drive.removable, drive.media_removable], null)) continue
      if (timesNamed(parsed.drives, drive.device) !== 1) continue
      disk = kernelDisk(drive.device, k)
      if (disk === null || !disk.removable || !deviceOnDisk(v.id, disk.name, k)) continue
    } else if (!isRemovable(null, schemeOf(v.activation_root))) continue
    var mount = v.mount !== null ? parsed.mounts[v.mount] : null
    if (mount !== null && !(disk !== null ? rootOnDisk(mount.root, disk.name, k)
                                          : DEVICE_SCHEMES.indexOf(schemeOf(mount.root)) >= 0)) mount = null
    var activation = DEVICE_SCHEMES.indexOf(schemeOf(v.activation_root)) >= 0 ? v.activation_root : null
    var name = v.label !== null && v.label !== "" ? v.label : v.name
    var usb = drive === null && devicePath(v.id) && v.id.indexOf("/dev/bus/usb/") === 0 ? v.id : null
    out.push({
      // A phone's id has a namespace of its own: no name gio prints can make
      // it a block device's.
      id: drive !== null ? v.id : "gvfs:" + (usb !== null ? usb : v.uuid !== null ? v.uuid : name),
      name: name,
      icons: v.icons,
      mounted: mount !== null,
      can_eject: mount ? mount.can_eject : v.can_eject,
      can_unmount: mount ? mount.can_unmount : false,
      device: drive ? deviceInfoOf(drive, disk) : null,
      unix_device: drive !== null ? v.id : usb,
      root: mount ? mount.root : null,
      source: null,
      activation_root: activation,
    })
  }
  return out
}

// Octal escapes in a mountinfo field: \040 is a space.
function unescape(s) {
  return String(s).replace(/\\([0-7]{3})/g, function (_, oct) {
    return String.fromCharCode(parseInt(oct, 8))
  })
}

// The device mounted at `point`, from /proc/self/mountinfo text. Of mounts
// stacked on one point the last listed is the one in use.
function mountSource(mountinfo, point) {
  var lines = String(mountinfo).split("\n")
  for (var i = lines.length - 1; i >= 0; i--) {
    var cut = lines[i].indexOf(" - ")
    if (cut < 0) continue
    var head = lines[i].slice(0, cut).split(" ")
    var tail = lines[i].slice(cut + 3).split(" ")
    if (head.length < 5 || tail.length < 2) continue
    if (unescape(head[4]) === point) return unescape(tail[1])
  }
  return null
}

// The whole disk block device `name` is, or is a partition of; null when
// the kernel lists neither. Only a whole disk has a diskseq, and a partition
// sits in its disk's sysfs folder (.../sdb/sdb2, .../nvme0n1/nvme0n1p2).
function diskNameOf(name, k) {
  var b = own(k.blocks, name)
  if (b !== null && b.diskseq !== null) return name
  var sys = own(k.sysblock, name)
  if (sys === null) return null
  var parts = sys.split("/")
  if (parts.length < 2 || parts[parts.length - 1] !== name) return null
  var parent = parts[parts.length - 2]
  var pb = own(k.blocks, parent)
  return pb !== null && pb.diskseq !== null ? parent : null
}

// Partitions gvfs keeps no volume for (Ventoy's VTOYEFI, recovery partitions)
// but which are mounted: tied to their removable drive through mountinfo and
// sysfs. `sysblock` maps a block name to its resolved sysfs path, `sources` a
// mountinfo source to its resolved device path.
function looseMounts(parsed, k) {
  var mountinfo = k.mountinfo, sources = k.sources || {}
  var out = []
  for (var i = 0; i < parsed.mounts.length; i++) {
    var m = parsed.mounts[i]
    if (m.volume !== null || !m.uri || m.uri.indexOf("file://") !== 0) continue
    // A root another mount block names too (a real volume's, say) is no
    // partition gvfs hides.
    var same = 0
    for (var o = 0; o < parsed.mounts.length; o++) if (parsed.mounts[o].root === m.root) same++
    if (same !== 1) continue
    var source = mountSource(mountinfo, m.root)
    if (source === null) continue
    var resolved = Object.prototype.hasOwnProperty.call(sources, source) ? sources[source] : null
    if (resolved === null) continue
    var name = resolved.split("/").pop()
    var disk = diskNameOf(name, k)
    if (disk === null) continue
    var drive = null
    for (var d = 0; d < parsed.drives.length; d++) {
      if (parsed.drives[d].device === "/dev/" + disk) { drive = parsed.drives[d]; break }
    }
    if (drive === null || !isRemovable([drive.removable, drive.media_removable], null)) continue
    if (timesNamed(parsed.drives, drive.device) !== 1) continue
    var facts = kernelDisk(drive.device, k)
    if (facts === null || !facts.removable || facts.name !== disk) continue
    out.push({
      id: resolved,
      name: m.name,
      icons: m.icons,
      mounted: true,
      can_eject: false,
      can_unmount: m.can_unmount,
      device: deviceInfoOf(drive, facts),
      unix_device: resolved,
      root: m.root,
      source: source,
    })
  }
  return out
}

// ---- gio's words ----------------------------------------------------------

// The local (gvfs FUSE) path of a location, from `gio info <uri>`; null when
// gio names none. Asked with -a standard::type gio prints no names; should
// one still come before the uri line, a newline in it could forge lines, so
// only the "local path:" right after the last uri line counts, and only a
// mount root of gvfs's own under `runtimeDir`.
function localPathFromGioInfo(text, runtimeDir) {
  if (!runtimeDir || runtimeDir.charAt(0) !== "/") return null
  var lines = String(text || "").split("\n")
  var end = lines.indexOf("attributes:")
  if (end < 0) end = lines.length
  var uri = -1
  for (var i = 0; i < end; i++) if (lines[i].indexOf("uri: ") === 0) uri = i
  if (uri < 0 || uri + 1 >= end) return null
  var m = /^local path: (.+)$/.exec(lines[uri + 1])
  var local = m ? m[1].trim() : ""
  var gvfs = runtimeDir.replace(/\/+$/, "") + "/gvfs/"
  if (local.indexOf(gvfs) !== 0) return null
  // A mount root is one folder of gvfs's own, never a file inside one.
  var parts = local.slice(gvfs.length).split("/")
  if (parts.length > 2 || (parts.length === 2 && parts[1] !== "")) return null
  if (parts[0] === "" || parts[0] === "." || parts[0] === "..") return null
  return local
}

// A failure's first line for the user, without gio's "gio: <target>: "
// prefix. null for a cancellation or a dismissed prompt, which are not
// failures worth a notification (Rust's is_quiet).
function gioError(stderr) {
  var lines = String(stderr || "").split("\n").filter(function (l) { return l.trim() !== "" })
  if (lines.length === 0) return ""
  var line = lines[0].trim()
  if (/cancel+ed|dismissed/i.test(line)) return null
  return line.replace(/^gio: .*?: /, "")
}
