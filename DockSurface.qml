import QtQuick
import Quickshell
import Quickshell.Wayland
import Quickshell.Hyprland
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import QtQuick.Effects
import "engine/geometry.js" as Geometry
import "engine/layout.js" as Layout
import "engine/glide.js" as Glide
import "engine/spring.js" as Spring
import "engine/pulse.js" as Pulse
import "engine/theme.js" as Theme
import "engine/state.js" as State
import "engine/slots.js" as Slots
import "engine/slide.js" as Slide
import "engine/autohide.js" as Autohide
import "engine/commands.js" as Commands
import "engine/menu.js" as Menu
import "engine/omarchy.js" as Omarchy
import "engine/preview.js" as Preview
import "engine/wheel.js" as Wheel
import "engine/traymenu.js" as TrayMenu
import "engine/stacks.js" as Stacks
import "engine/drives.js" as Drives
import "engine/dragdrop.js" as DragDrop

// One screen's dock (the drawing half of src/ui/dock.rs). The engine
// decides; this draws: the panel, a hover plate and a running dot per slot,
// the icons, and the name label in the band above the panel. One frame loop
// steps every spring and stops once they have all settled.
PanelWindow {
  id: surface

  property var dock: null

  // Springs the Rust dock uses for the hover fill and for gliding.
  readonly property real hoverStiffness: 1600
  readonly property real hoverDamping: 80
  readonly property real glideStiffness: 144
  readonly property real glideDamping: 24

  readonly property var cfgEff: Layout.effective(dock.cfg, Style.effectiveSpacingScale)
  readonly property string position: cfgEff.dock.position
  readonly property bool vertical: position === "left" || position === "right"
  readonly property var monitor: {
    var list = dock.monitors
    for (var i = 0; i < list.length; i++) if (list[i].name === screen.name) return list[i]
    return null
  }
  readonly property real span: Layout.usableSpan(screen.width, screen.height,
    monitor ? monitor.reserved : [0, 0, 0, 0], vertical)
  readonly property var fitCfg: Layout.fitted(cfgEff, dock.dockItems.map(function(i) { return i.kind }), span)
  readonly property real icon: fitCfg.dock.icon_size

  readonly property var tokens: ({
    corner_radius: Style.cornerRadius,
    window_border_width: dock.windowBorderWidth,
    popups_border_width: Style.normalBorderWidth,
    popups_border_alpha: Commons.Color.popups.border.a,
    hover_border_width: Style.hoverBorderWidth,
    hover_border_alpha: Style.hoverBorderColor.a,
    hover_fill: Style.hoverFill,
    selected_fill: Style.selectedFill,
    font_caption: Style.font.caption,
    font_body: Style.font.body,
    space_xs: Style.spacing.xs,
    space_sm: Style.spacing.sm,
    space_dropdown_width: Style.spacing.dropdownWidth,
    space_control_height: Style.spacing.controlHeight,
    space_popup_padding: Style.spacing.popupPadding,
    space_row_padding_x: Style.spacing.rowPaddingX,
    space_control_padding_y: Style.spacing.controlPaddingY,
    palette_background: Commons.Color.background.toString(),
    palette_foreground: Commons.Color.foreground.toString(),
    palette_accent: Commons.Color.accent.toString(),
    popups_background: Commons.Color.popups.background,
    popups_text: Commons.Color.popups.text,
    popups_border: Commons.Color.popups.border,
    menu_background: Commons.Color.menu.background,
    menu_text: Commons.Color.menu.text,
    menu_border: Commons.Color.menu.border,
    menu_selected_background: Commons.Color.menu.selectedBackground,
    menu_selected_border: Commons.Color.menu.selectedBorder,
    menu_selected_border_alpha: Commons.Color.menu.selectedBorder.a,
    tooltip_background: Commons.Color.tooltip.background,
    tooltip_text: Commons.Color.tooltip.text,
    tooltip_border: Commons.Color.tooltip.border,
    tooltip_border_width: Style.normalBorderWidth,
  })
  readonly property var style: Theme.dockStyle(cfgEff, tokens)
  readonly property var menuSt: Theme.menuStyle(cfgEff, tokens)
  readonly property var stackSt: Theme.stackStyle(cfgEff, tokens)
  readonly property var previewSt: Theme.previewStyle(cfgEff, tokens)

  // What is drawn: the items, their geometry (padded while a shrinking dock
  // glides), and each slot's springs by item key.
  property var items: []
  property var geom: Geometry.computeGeometry(fitCfg, [])
  property var anim: ({})
  property var panelFrom: panelTarget(geom)
  property var panelGlide: Spring.springAt(1)
  property int hovered: -1
  // Auto-hide: the policy's wish, the pointer's peek, and the slide.
  property var slide: Slide.newSlide({ edge: "bottom" })
  // The slide changes in place, so this re-reads on every frame.
  readonly property bool parked: { surface.frame; return Slide.parked(surface.slide) }
  property int frame: 0

  color: "transparent"
  WlrLayershell.namespace: "omarchy-dock-qml"
  WlrLayershell.layer: WlrLayer.Top
  WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
  // A reserving dock takes the screen space up to the far side of its panel,
  // as the bar does; otherwise windows go where they are put.
  readonly property var exclusion: Layout.exclusionFor(fitCfg, Geometry.padded(geom, 0))
  exclusionMode: ExclusionMode.Normal
  exclusiveZone: exclusion.zone

  anchors {
    bottom: surface.position !== "top"
    top: surface.position !== "bottom"
    left: surface.position !== "right"
    right: surface.position !== "left"
  }
  margins.bottom: position === "bottom" ? dock.devOffset : 0
  margins.top: position === "top" ? dock.devOffset : 0
  margins.left: position === "left" ? dock.devOffset : 0
  margins.right: position === "right" ? dock.devOffset : 0
  // Whole pixels: the compositor sizes the surface in them, and the slide
  // and the input mask must line up with what it gives.
  // The dock's own depth, which the slide, the auto-hide and the space it
  // reserves are all measured in.
  readonly property int depthPx: Math.ceil(vertical ? Geometry.padded(geom, 0).window_w : Geometry.padded(geom, 0).window_h)

  // Room inward of the dock for the window menu and the preview strip: the
  // surface is deeper than the dock by this much, transparent and out of the
  // input mask except where a menu or a strip is shown. The dock itself sits
  // against the screen edge, so for a bottom or right dock everything along
  // the depth shifts by the room.
  readonly property real reachPx: Geometry.reach(Geometry.padded(geom, 0))
  readonly property real popupDepth: Math.max(
    vertical ? Preview.stripSize(1, fitCfg.preview.width, true).w : Preview.stripSize(1, fitCfg.preview.width, false).h,
    vertical ? Math.max(menuSt.menu_w + 2 * Style.normalBorderWidth + Preview.GAP + moveWidth,
                        Math.max(Style.spacing.searchableDropdownWidth, 220) + 2 * Style.normalBorderWidth)
             : Math.max(menuRoomRows * (bodyFm.height + 2 * menuSt.row_y) + 2 * menuSt.pad + 2 * Style.normalBorderWidth,
                        420 + 2 * menuSt.pad + 2 * Style.normalBorderWidth))
  readonly property int roomPx: Math.max(0, Math.ceil(reachPx + Preview.GAP + popupDepth) - depthPx)
  readonly property int roomOffset: position === "bottom" || position === "right" ? roomPx : 0
  readonly property int menuRoomRows: 14
  // The "Move to workspace" panel: nine buttons in a row.
  readonly property real moveWidth: Math.max(9 * menuSt.move_w + 16 + 4 * menuSt.pad + 2 * Style.normalBorderWidth, 190)
  FontMetrics {
    id: bodyFm
    font.pixelSize: Style.font.body
  }
  implicitWidth: vertical ? depthPx + roomPx : 0
  implicitHeight: vertical ? 0 : depthPx + roomPx

  // Only the dock's own stretch of the edge takes the pointer, and only the
  // band its panel reaches when it reserves space. Both follow the slide, so
  // a hidden dock's sliver still takes the pointer.
  mask: Region {
    readonly property int f: surface.frame
    readonly property var band: { f; return Slide.inputBand(surface.slide) }
    // The slide's measures change in place, so these re-read on every frame.
    readonly property var span: { f; return Slide.inputSpan(surface.slide, surface.vertical ? surface.height : surface.width) }
    readonly property real depth: surface.depthPx
    readonly property real from: span ? span[0] : 0
    readonly property real to: span ? span[1] : (surface.vertical ? surface.height : surface.width)
    // The Rust dock moves its whole surface off screen; this one stays put
    // and slides its content, so the mask also shrinks to the part still on
    // screen, or a hidden dock would swallow clicks meant for the windows
    // beneath it.
    readonly property real slid: { f; return Math.round(Math.max(surface.slide.spring.pos, 0)) }
    readonly property bool fromFar: surface.position === "bottom" || surface.position === "right"
    readonly property real near: Math.max(band ? band[0] : 0, fromFar ? slid : 0)
    readonly property real far: Math.min(band ? band[1] : depth, fromFar ? depth : depth - slid)
    x: surface.vertical ? near + surface.roomOffset : from
    y: surface.vertical ? from : near + surface.roomOffset
    width: surface.vertical ? far - near : to - from
    height: surface.vertical ? to - from : far - near

    // The open menu and its move panel take the pointer too.
    Region { item: surface.listOpen ? menuView.panel : null }
    Region { item: surface.listOpen && menuView.moveFor ? menuView.movePanel : null }
    Region { item: surface.stackOpen ? stackView.panel : null }
    Region { item: surface.stripOpen ? stripView : null }
    // While files are dragged over the dock the whole surface takes the
    // pointer, or a drop a little off the strip would fall through.
    Region { item: surface.dropActive ? dropArea : null }
  }

  // Blur behind the glass surfaces (ext_background_effect_manager_v1). Only
  // the glass style asks; the Omarchy style sets null, so switching back
  // removes every blur. A Region that follows a moving parent keeps its old
  // mapping (spike Q4), so the panel's drops out while the slide or the glide
  // moves (or the dock is hidden) and returns, re-mapped, once they settle.
  readonly property bool panelBlurred: {
    surface.frame
    return Math.round(surface.slide.spring.pos) === 0 && Spring.settled(surface.slide.spring) && Spring.settled(surface.panelGlide)
  }
  readonly property var blurOn: Theme.blurTargets(style, {
    list: listOpen, move: listOpen && !!menuView.moveFor, stack: stackOpen, strip: stripOpen, tip: tip.visible })
  // A region with nothing in it blurs the whole layer (seen live), so with no
  // target left the request is withdrawn instead.
  readonly property bool blurAny: style.blur && (panelBlurred || blurOn.length > 1)
  BackgroundEffect.blurRegion: blurAny ? blurTree : null
  Region {
    id: blurTree
    // Explicit geometry, not an item: the dock area can move on its own (bar
    // toggled, popup room changed) and a Region only re-maps an item when it
    // is re-evaluated.
    Region {
      readonly property bool on: surface.panelBlurred && surface.blurOn.indexOf("panel") >= 0
      x: dockArea.x + panelSurface.x
      y: dockArea.y + panelSurface.y
      width: on ? panelSurface.width : 0
      height: on ? panelSurface.height : 0
      radius: surface.style.radius
    }
    Region { item: surface.blurOn.indexOf("list") >= 0 ? menuView.panel : null; radius: surface.menuSt.radius }
    Region { item: surface.blurOn.indexOf("move") >= 0 ? menuView.movePanel : null; radius: surface.menuSt.radius }
    Region { item: surface.blurOn.indexOf("stack") >= 0 ? stackView.panel : null; radius: surface.stackSt.radius }
    Region { item: surface.blurOn.indexOf("strip") >= 0 ? stripView : null; radius: surface.previewSt.radius }
    Region { item: surface.blurOn.indexOf("tip") >= 0 ? tip : null; radius: surface.style.tip_radius }
  }

  // ── dragging a dock item ───────────────────────────────────────────────
  // Press a pinned entry or a running app and move past the drag distance:
  // the neighbours part where it would land, and a lifted copy follows the
  // pointer. Let go on a workspace tile to send its window there, or among
  // the pinned entries to reorder or pin. A press that never moves is a
  // click. The grab stays with this surface when the pointer leaves it.
  property var dragState: null
  property bool dragActive: false
  property string dragKey: ""
  property var ghostItem: null
  property real ghostX: 0
  property real ghostY: 0
  property bool dragMode: false
  property bool suppressLeft: false
  property bool suppressRight: false

  function dragPress(i, x, y) {
    suppressLeft = false
    suppressRight = false
    var item = itemAt(i)
    if (!item) return
    var d = State.dragged(item)
    if (d === null) return
    // The entry the drag starts from, as the config lists it now: an edit
    // that finds something else there at the end refuses.
    var pins = dock.cfg.items.pinned
    var pinKey = d.pin !== undefined && d.pin < pins.length ? pins[d.pin] : undefined
    dragState = { d: d, item: item, sx: x, sy: y, active: false, x: x, y: y, pinKey: pinKey }
  }

  // Where the dragged item would go among the pinned entries: {slot, pin}
  // or null. A running app is pinned only when dropped at the pins; with
  // nothing pinned yet it becomes the first.
  function dropAt(x, y, d) {
    var p = Geometry.horizontal(geom) ? x : y
    var starts = []
    for (var k = 0; k < geom.slots.length; k++) starts.push(along(geom.slots[k]))
    var pins = DragDrop.pinSlots(items, starts, geom.extents, icon)
    var isApp = d.app !== undefined
    var at = DragDrop.insertionPoint(pins, p, isApp ? icon / 2 : null)
    if (at === null && isApp && pins.length === 0) {
      var first = items.length
      for (var j = 0; j < items.length; j++) if (items[j].kind === "app") { first = j; break }
      at = { slot: first, pin: 0 }
    }
    return at
  }

  function applyGap(slot) {
    var targets = DragDrop.shiftTargets(items.length, slot, icon * DragDrop.GAP_FACTOR)
    for (var i = 0; i < items.length; i++) {
      var a = anim[items[i].key]
      if (a) a.shift.target = targets[i]
    }
    wake()
  }

  function dragMove(x, y) {
    var st = dragState
    if (!st) return
    st.x = x
    st.y = y
    if (!st.active) {
      var dx = x - st.sx
      var dy = y - st.sy
      var th = Qt.styleHints.startDragDistance
      if (dx * dx + dy * dy < th * th) return
      st.active = true
      closeMenu()
      hidePreviews()
      tip.visible = false
      tipTimer.stop()
      setHovered(-1)
      hold()
      dragMode = true
      ghostItem = st.item
      dragKey = st.item.key
      dragActive = true
    }
    ghostX = x - icon / 2
    ghostY = y - icon / 2
    var i = Geometry.slotAt(geom, x, y, icon)
    var over = i === null ? null : itemAt(i)
    var ws = over ? State.tileWorkspace(over) : null
    if (ws !== null) {
      // A workspace tile lights up like a hovered one; no gap opens.
      st.ws = ws
      setHovered(i)
      applyGap(null)
    } else {
      st.ws = null
      setHovered(-1)
      var at = dropAt(x, y, st.d)
      applyGap(at ? at.slot : null)
    }
  }

  // The button went up. The payload is read again from the items as they are
  // now: they may have changed under the drag.
  function dragRelease(x, y) {
    var st = dragState
    dragState = null
    if (!st || !st.active) return
    suppressLeft = true
    dragActive = false
    dragKey = ""
    dragMode = false
    ghostItem = null
    setHovered(-1)
    // The gap closes before the write, so the dock settles while it happens.
    applyGap(null)
    var cmd = null
    if (st.ws !== null && st.ws !== undefined) cmd = State.dropCommand(items, st.d, st.ws)
    if (cmd !== null) {
      dock.runCommand(cmd)
    } else if (State.findDragged(items, st.d) !== null) {
      var at = dropAt(x, y, st.d)
      if (at !== null) {
        if (st.d.pin !== undefined) dock.runCommand({ kind: "reorder_pin", from: st.d.pin, to: at.pin, key: st.pinKey })
        else dock.runCommand({ kind: "pin_at", key: st.d.app, index: at.pin })
      }
    }
    release()
  }

  // An app dragged out of the app grid, at (sx, sy) on this dock's screen.
  // The dock comes out and opens a gap where the app would be pinned.
  property bool externalHeld: false

  // The point in the dock's own coordinates (those its pointer reports), or
  // null when it is off this surface.
  function fromScreen(sx, sy) {
    var ox = position === "right" ? screen.width - dock.devOffset - width : position === "left" ? dock.devOffset : 0
    var oy = position === "bottom" ? screen.height - dock.devOffset - height : position === "top" ? dock.devOffset : 0
    var lx = sx - ox, ly = sy - oy
    if (lx < 0 || ly < 0 || lx >= width || ly >= height) return null
    return { x: lx - dockArea.x, y: ly - dockArea.y }
  }

  function externalDragMove(sx, sy) {
    if (!externalHeld) { externalHeld = true; closeMenu(); hidePreviews(); hold() }
    var p = fromScreen(sx, sy)
    var at = p ? dropAt(p.x, p.y, { app: "" }) : null
    applyGap(at ? at.slot : null)
  }

  function externalDrop(sx, sy, id) {
    var p = fromScreen(sx, sy)
    var at = p && id !== "" ? dropAt(p.x, p.y, { app: id }) : null
    externalDragEnd()
    if (at !== null) dock.runCommand({ kind: "pin_at", key: id, index: at.pin })
  }

  function externalDragEnd() {
    if (!externalHeld) return
    externalHeld = false
    applyGap(null)
    release()
  }

  // Escape or a right-click: put everything back, write nothing.
  function dragCancel() {
    var st = dragState
    dragState = null
    if (!st || !st.active) return
    suppressLeft = true
    dragActive = false
    dragKey = ""
    dragMode = false
    ghostItem = null
    setHovered(-1)
    applyGap(null)
    release()
  }

  // ── file drops ─────────────────────────────────────────────────────────
  // Files dragged over the dock: one DropArea over the whole surface. An app
  // that takes files opens them; the Trash takes them in. The first position
  // of a drag is stale (the compositor reports a fixed point), so targeting
  // starts with the second.
  readonly property int grabSettleMs: 250
  property bool dropActive: false
  property bool dropFresh: false
  property int dropRelease: 0

  function dropBegin() {
    if (dropActive) return
    closeMenu()
    hidePreviews()
    dropActive = true
    dropFresh = true
    hold()
  }

  function dropEnd() {
    if (!dropActive) return
    dropActive = false
    setHovered(-1)
    // Let go after the grab has settled, as the pointer-leave of a drag
    // reaches the dock late.
    dropRelease++
    dropSettle.restart()
  }

  Timer {
    id: dropSettle
    interval: surface.grabSettleMs
    onTriggered: {
      while (surface.dropRelease > 0) { surface.dropRelease--; surface.release() }
    }
  }

  // The slot under a point of the drop area, or -1.
  function dropSlotAt(x, y) {
    var p = dropArea.mapToItem(pointer, x, y)
    var i = Geometry.slotAt(geom, p.x, p.y, icon)
    return i === null ? -1 : i
  }

  function dropMove(drag) {
    if (dropFresh) { dropFresh = false; drag.accepted = false; return }
    var i = dropSlotAt(drag.x, drag.y)
    setHovered(i)
    // Say the same action here as at the drop, or a source offering several
    // sees the drop as refused.
    var what = i >= 0 ? State.dropTargetFor(itemAt(i)) : null
    if (what !== null) drag.accept(Qt.CopyAction)
    else drag.accepted = false
  }

  function dropDone(drop) {
    var urls = []
    for (var k = 0; k < drop.urls.length; k++) urls.push(String(drop.urls[k]))
    var i = dropSlotAt(drop.x, drop.y)
    var item = i >= 0 ? itemAt(i) : null
    var what = item ? State.dropTargetFor(item) : null
    var used = false
    if (what === "open") {
      used = dock.openFiles(item.open_with, urls)
      if (used) startPulse(item)
    } else if (what === "trash") {
      used = dock.trashFiles(urls)
    }
    // Always a copy, over the Trash too: gio trash moves the files after
    // this answer and can fail, and "moved" would let the source delete
    // its original.
    if (used) drop.accept(Qt.CopyAction)
    else drop.accepted = false
    dropEnd()
  }

  DropArea {
    id: dropArea
    anchors.fill: parent
    keys: ["text/uri-list"]
    onEntered: function(drag) { surface.dropBegin() }
    onPositionChanged: function(drag) { surface.dropMove(drag) }
    onExited: surface.dropEnd()
    onDropped: function(drop) { surface.dropDone(drop) }
  }

  // ── geometry helpers ───────────────────────────────────────────────────

  function panelTarget(g) {
    return Geometry.horizontal(g)
      ? { along: g.panel_x, across: g.panel_y, length: g.panel_w, depth: g.panel_h }
      : { along: g.panel_y, across: g.panel_x, length: g.panel_h, depth: g.panel_w }
  }

  function panelRect() {
    surface.frame
    var r = Glide.lerpRect(panelFrom, panelTarget(geom), panelGlide.pos)
    return Geometry.horizontal(geom)
      ? { x: r.along, y: r.across, w: r.length, h: r.depth }
      : { x: r.across, y: r.along, w: r.depth, h: r.length }
  }

  function along(p) { return Geometry.horizontal(geom) ? p[0] : p[1] }

  function itemAt(i) { return i >= 0 && i < items.length ? items[i] : null }

  // The slot showing the item with this key, or -1.
  function slotIndexOf(key) {
    for (var i = 0; i < items.length; i++) if (items[i].key === key) return i
    return -1
  }

  function animOf(key) { return anim[key] || null }

  // ── swapping in new items ──────────────────────────────────────────────

  function freshAnim(prev) {
    return {
      zoom: prev ? prev.zoom : Spring.springAt(1),
      hover: prev ? prev.hover : Spring.springAt(0),
      shift: Spring.springAt(0),
      gscale: Spring.springAt(1),
      grow: Spring.springAt(1),
      pulse: prev ? prev.pulse : null,
    }
  }

  function rebuild() {
    var next = dock.dockItems
    var kinds = next.map(function(i) { return i.kind })
    var fresh = Geometry.computeGeometry(fitCfg, kinds)
    var nextAnim = {}
    var j

    var kind = Slots.swapKind(items, next)
    if (kind === "in_place") {
      // Same items in the same order, as most snapshots bring: the slots
      // stay put and nothing glides; only what the items say is updated.
      if (Geometry.horizontal(geom) === Geometry.horizontal(fresh) && fresh.extents.join() === Geometry.padded(geom, 0).extents.join()
          && fresh.window_w === Geometry.padded(geom, 0).window_w && fresh.window_h === Geometry.padded(geom, 0).window_h) {
        items = next
        retarget()
        updateAutohide()
        refreshStrip()
        applyPendingAttention()
        return
      }
    }
    // A menu or a strip hanging off the icons would be taken away mid-use:
    // the swap waits for the last hold to go.
    if (Slide.deferSwap(slide)) return
    // The strip names a slot by its index.
    hidePreviews()
    if (kind === "first") {
      for (j = 0; j < next.length; j++) nextAnim[next[j].key] = freshAnim(anim[next[j].key])
      geom = fresh
      panelFrom = panelTarget(fresh)
      panelGlide = Spring.springAt(1)
    } else {
      // Where everything is drawn now, for the new layout to glide from.
      var h = Geometry.horizontal(geom)
      var before = {
        keys: items.map(State.matchKey),
        centres: items.map(function(it, i) {
          var a = anim[it.key]
          return along(geom.slots[i]) + (a ? a.shift.pos : 0) + geom.extents[i] / 2
        }),
        sizes: items.map(function(it) {
          var a = anim[it.key]
          return a ? icon * a.zoom.pos * a.gscale.pos * a.grow.pos : icon
        }),
        length: h ? geom.window_w : geom.window_h,
        depth: h ? geom.window_h : geom.window_w,
        panel: Glide.lerpRect(panelFrom, panelTarget(geom), panelGlide.pos),
      }
      var layout = {
        centres: fresh.slots.map(function(s, i) { return (h ? s[0] : s[1]) + fresh.extents[i] / 2 }),
        icon: fitCfg.dock.icon_size,
        length: h ? fresh.window_w : fresh.window_h,
        depth: h ? fresh.window_h : fresh.window_w,
        far_edge: position === "bottom" || position === "right",
      }
      var plan = Glide.planGlide(before, next.map(State.matchKey), layout)
      for (j = 0; j < next.length; j++) nextAnim[next[j].key] = Slots.glideAnim(anim[next[j].key], plan.starts[j])
      geom = Geometry.padded(fresh, plan.pad)
      panelFrom = plan.panel
      panelGlide = { pos: 0, vel: 0, target: 1 }
    }

    anim = nextAnim
    items = next
    syncModel(next.map(function(i) { return i.key }))
    if (hovered >= items.length) hovered = -1
    retarget()
    // The new slots glide into place even when no hover target moved.
    wake()
    measureSlide()
    updateAutohide()
    applyPendingAttention()
  }

  // The slide's measures from the current layout (src/ui/dock.rs
  // fit_to_contents).
  function measureSlide() {
    var g = Geometry.padded(geom, 0)
    var extent = depthPx
    slide.edge = position
    slide.extent = extent
    slide.travel = Slide.travelFor(extent, fitCfg.autohide.trigger_px)
    slide.reach = fitCfg.dock.reserve_space ? Geometry.reach(g) : null
    slide.length = vertical ? g.window_h : g.window_w
    // The mask reads the measures on the next frame.
    frame++
    retargetSlide()
  }

  function updateAutohide() {
    var g = Geometry.padded(geom, 0)
    var p = Autohide.autohidePolicy(fitCfg, dock.engineState, screen.name, g.panel_w, g.panel_h, dock.engineState.recording)
    if (p.away !== slide.away) { slide.away = p.away; slide.peeking = false }
    slide.hidden = p.hidden
    retargetSlide()
  }

  // The reveal and hide commands: shown or hidden until the policy next
  // decides (updateAutohide), as the Rust dock's set_hidden.
  function setHidden(hidden) {
    if (slide.hidden === hidden) return
    slide.hidden = hidden
    retargetSlide()
  }

  function retargetSlide() {
    var t = Slide.slideTarget(slide)
    if (slide.spring.target !== t) { slide.spring.target = t; wake() }
  }

  function syncModel(keys) {
    var current = []
    for (var i = 0; i < slotModel.count; i++) current.push(slotModel.get(i).key)
    var ops = Slots.syncOps(current, keys)
    for (var k = 0; k < ops.length; k++) {
      var op = ops[k]
      if (op.op === "move") slotModel.move(op.from, op.to, 1)
      else if (op.op === "insert") slotModel.insert(op.at, { key: op.key, t: 0 })
      else slotModel.remove(op.at, op.count)
    }
  }

  // ── hover, clicks, pulses ──────────────────────────────────────────────

  function hoverMode() {
    return fitCfg.magnify.enabled ? fitCfg.magnify.hover : "none"
  }

  function retarget() {
    var targets = Slots.hoverTargets(items, hovered, hoverMode(), fitCfg.magnify.zoom)
    var changed = false
    for (var i = 0; i < items.length; i++) {
      var a = anim[items[i].key]
      if (!a) continue
      if (a.zoom.target !== targets[i].zoom || a.hover.target !== targets[i].hover) changed = true
      a.zoom.target = targets[i].zoom
      a.hover.target = targets[i].hover
    }
    // A hover change that moves no target (hover off) draws nothing new.
    if (changed) wake()
  }

  function setHovered(i) {
    if (i === hovered) return
    hovered = i
    var over = itemAt(i)
    if (!over || (over.kind !== "workspace" && over.kind !== "scratchpad")) wheelPending = 0
    tip.visible = false
    retarget()
    // Under an open menu the dock still sees the pointer; neither the name
    // nor a preview belongs there.
    if (menuOpen) { tipTimer.stop(); return }
    if (i >= 0) tipTimer.restart()
    else tipTimer.stop()
    if (fitCfg.preview.enabled) {
      var item = itemAt(i)
      previewEvent({ kind: "hover", slot: i, previewable: !!item && Preview.previewable(item) })
    }
  }

  function activate(i) {
    var item = itemAt(i)
    if (!item || item.kind === "separator") return
    hidePreviews()
    closeMenu()
    var cmd = Commands.forClick(item)
    if (cmd === null) return
    if (cmd.kind === "tray_menu") { openTrayMenu(i); return }
    if (cmd.kind === "window_menu") { openMenu(i); return }
    if (cmd.kind === "stack_menu") { openStack(i); return }
    if (cmd.kind === "drive_menu") { openDriveMenu(i, cmd.eject); return }
    // Mounting can take a moment: the tile breathes once.
    if (cmd.kind === "drive_open" && cmd.pulse) startPulse(item)
    // An app breathes until its window shows; a command tile once.
    if (Commands.pulses(cmd, item)) startPulse(item)
    dock.runCommand(cmd)
  }

  // A launch feedback pulse on the item's hover plate; it takes the plate
  // over from an attention pulse.
  function startPulse(item) {
    var a = anim[item.key]
    if (!a) return
    a.pulse = Pulse.launchPulse(item)
    wake()
  }

  // Middle-click: another window of an app, a tray item's secondary action.
  function middleClick(i) {
    var item = itemAt(i)
    if (!item) return
    var cmd = Commands.forMiddleClick(item)
    if (cmd === null) return
    hidePreviews()
    if (cmd.pulse) startPulse(item)
    dock.runCommand(cmd)
  }

  // Right-click: the window menu of an app, the menu of a tray item.
  function rightClick(i) {
    var item = itemAt(i)
    if (!item) return
    var what = Commands.rightClickAction(item)
    if (what === "window_menu") openMenu(i)
    else if (what === "separator_menu") openSeparatorMenu(i)
    else if (what === "tray_menu") openTrayMenu(i)
    else if (what === "stack_menu") openStack(i)
    else if (what === "drive_menu_eject") openDriveMenu(i, true)
    else if (what === "launcher_menu") openLauncherMenu(i)
  }

  // The wheel over a workspace or scratchpad tile steps through the
  // workspace tiles, wrapping; elsewhere it does nothing.
  property real wheelPending: 0

  function wheelScroll(wheel) {
    var item = itemAt(hovered)
    if (!item || (item.kind !== "workspace" && item.kind !== "scratchpad")) {
      wheelPending = 0
      wheel.accepted = false
      return
    }
    wheel.accepted = true
    var input = Wheel.wheelInput(wheel.angleDelta.y, wheel.pixelDelta.y, wheel.phase)
    var r = Wheel.wheelSteps(wheelPending, input.dy, input.unit)
    wheelPending = r.pending
    if (r.steps === 0) return
    var names = []
    var current = null
    for (var i = 0; i < items.length; i++) {
      if (items[i].kind !== "workspace") continue
      if (items[i].active) current = names.length
      names.push(State.workspaceOf(items[i].key))
    }
    var name = Wheel.scrolledWorkspace(names, current, r.steps)
    if (name !== null) dock.runCommand({ kind: "focus_workspace", name: name })
  }

  // Sub-project 2, later tasks: the strip and the menu.
  // ── the preview strip ──────────────────────────────────────────────────

  property var previewState: ({ generation: 0, shown: -1, hovered: -1, in_strip: false })
  property var stripTiles: []
  property real stripCenter: 0
  // The tiles stay when the strip hides, so showing it again finds its
  // snapshots and only refreshes them.
  property bool stripVisible: false
  readonly property bool stripOpen: stripVisible && stripTiles.length > 0 && previewState.shown >= 0

  function hidePreviews() { previewEvent({ kind: "hide_now" }) }

  // The hover reducer decides; this does what it asks, and runs the timers.
  function previewEvent(ev) {
    var r = Preview.previewStep(previewState, ev)
    previewState = r.st
    for (var i = 0; i < r.actions.length; i++) {
      var a = r.actions[i]
      if (a.kind === "show") showStrip(a.slot)
      else if (a.kind === "hide") stripVisible = false
      else if (a.kind === "schedule_show") { showTimer.slot = a.slot; showTimer.generation = a.generation; showTimer.restart() }
      else if (a.kind === "schedule_hide") { hideTimer.generation = a.generation; hideTimer.restart() }
      else if (a.kind === "hold") hold()
      else if (a.kind === "release") release()
    }
  }

  function showStrip(slot) {
    var item = itemAt(slot)
    var tiles = item && Preview.previewable(item) ? Preview.tilesFor(item) : []
    if (tiles.length === 0) { previewEvent({ kind: "hide_now" }); return }
    var s = geom.slots[slot]
    var origin = vertical ? Math.floor((height - geom.window_h) / 2) : Math.floor((width - geom.window_w) / 2)
    stripCenter = origin + (vertical ? s[1] : s[0]) + geom.extents[slot] / 2
    var again = !stripVisible
    stripTiles = tiles
    stripVisible = true
    // The name tooltip would sit where the strip is.
    tip.visible = false
    tipTimer.stop()
    if (again) Qt.callLater(stripView.recapture)
  }

  // A window opened, closed or was retitled while the strip is up.
  function refreshStrip() {
    if (!stripOpen) return
    var item = itemAt(previewState.shown)
    var tiles = item && Preview.previewable(item) ? Preview.tilesFor(item) : []
    if (tiles.length === 0) previewEvent({ kind: "hide_now" })
    else stripTiles = tiles
  }

  Timer {
    id: showTimer
    property int slot: -1
    property int generation: 0
    interval: surface.fitCfg.preview.delay_ms
    onTriggered: surface.previewEvent({ kind: "show_due", slot: slot, generation: generation })
  }

  Timer {
    id: hideTimer
    property int generation: 0
    interval: Preview.PREVIEW_LINGER_MS
    onTriggered: surface.previewEvent({ kind: "hide_due", generation: generation })
  }

  // ── the window menu ────────────────────────────────────────────────────

  property var menuRows: []
  property real menuCenter: 0
  // The list menus (windows, tray, drives) and the stack popup are never
  // open together; either keeps the dock out of auto-hide.
  readonly property bool listOpen: menuRows.length > 0
  readonly property bool stackOpen: stackRows.length > 0
  readonly property bool menuOpen: listOpen || stackOpen

  function openMenu(i) {
    var item = itemAt(i)
    if (!item) return
    // The now-playing block reads its live player now, and keeps nothing.
    var live = item.media ? dock.liveNowPlaying(item.media.bus) : null
    var rows = Menu.menuRows(item, live, dock.webappFor(item))
    if (rows.length === 0) return
    hidePreviews()
    tip.visible = false
    tipTimer.stop()
    closeMenu()
    // Where along the dock the menu is centred: the icon's centre.
    var s = geom.slots[i]
    var e = geom.extents[i]
    var origin = vertical ? Math.floor((height - geom.window_h) / 2) : Math.floor((width - geom.window_w) / 2)
    menuCenter = origin + (vertical ? s[1] : s[0]) + e / 2
    menuRows = rows
    hold()
  }

  // The menu of a user separator.
  function openSeparatorMenu(i) {
    var item = itemAt(i)
    if (!item) return
    hidePreviews()
    tip.visible = false
    tipTimer.stop()
    closeMenu()
    menuCenter = centerOf(i)
    menuRows = Menu.separatorRows(item)
    hold()
  }

  // The launcher's menu. Do Not Disturb is asked of the shell now (300 ms at
  // most); an unanswered question leaves that row out. A late answer for a
  // menu that was replaced or closed is dropped.
  property int launcherSeq: 0

  function openLauncherMenu(i) {
    if (!itemAt(i)) return
    hidePreviews()
    tip.visible = false
    tipTimer.stop()
    closeMenu()
    var seq = ++launcherSeq
    var center = centerOf(i)
    dock.runTool(Omarchy.DND_QUERY, null, function(code, out) {
      if (surface.launcherSeq !== seq) return
      surface.menuCenter = center
      surface.menuRows = Menu.launcherRows(code === 0 ? Omarchy.parseDnd(out) : null)
      surface.hold()
    }, 300)
  }

  function closeMenu() {
    launcherSeq++
    var wasOpen = menuOpen
    stackKey = ""
    stackSeq++
    closeTrayMenu()
    if (!wasOpen) return
    menuRows = []
    stackRows = []
    release()
  }

  // Where along the dock a menu opened from slot i is centred: its icon.
  function centerOf(i) {
    var s = geom.slots[i]
    var e = geom.extents[i]
    var origin = vertical ? Math.floor((height - geom.window_h) / 2) : Math.floor((width - geom.window_w) / 2)
    return origin + (vertical ? s[1] : s[0]) + e / 2
  }

  // ── the stack popup and the drive menu ─────────────────────────────────
  property var stackRows: []
  // The stack being listed; a late answer for another one is dropped.
  property string stackKey: ""
  // Each open takes a number; only the latest listing may show or hold.
  property int stackSeq: 0

  function openStack(i) {
    var item = itemAt(i)
    if (!item || (item.kind !== "folder" && item.kind !== "trash") || !item.path) return
    hidePreviews()
    tip.visible = false
    tipTimer.stop()
    closeMenu()
    var key = item.key
    var seq = ++stackSeq
    stackKey = key
    var center = centerOf(i)
    dock.listDir(item.path, function(entries) {
      if (surface.stackSeq !== seq || surface.stackKey !== key) return
      surface.menuCenter = center
      var wasOpen = surface.stackOpen
      surface.stackRows = Stacks.stackRows(item, Stacks.recent(entries, Stacks.STACK_LIMIT))
      // Held once, on the way into open.
      if (!wasOpen) surface.hold()
    })
  }

  // The partitions of a drive (left-click, several) or those and Eject
  // (right-click), looked up fresh so it offers what can be done now.
  function openDriveMenu(i, eject) {
    var item = itemAt(i)
    if (!item || item.kind !== "drive") return
    var drive = dock.findDrive(State.driveOf(item.key))
    if (drive === null) return
    var rows = Drives.driveMenuRows(drive, eject)
    hidePreviews()
    tip.visible = false
    tipTimer.stop()
    closeMenu()
    menuCenter = centerOf(i)
    menuRows = rows
    hold()
  }

  // Dev harness only: open a stack or drive menu by item key, so the popup
  // can be checked without a pointer (OMARCHY_DOCK_QML_DEBUG_OPEN).
  Timer {
    interval: 2500
    running: surface.dock.debug && surface.dock.debugOpen !== ""
    onTriggered: {
      for (var i = 0; i < surface.items.length; i++) {
        if (surface.items[i].key !== surface.dock.debugOpen) continue
        if (surface.items[i].kind === "drive") surface.openDriveMenu(i, true)
        else surface.openStack(i)
      }
    }
  }

  // ── the tray menu ──────────────────────────────────────────────────────
  // A tray item's DBusMenu, drawn by the same DockMenu. Each level keeps its
  // own live QsMenuOpener, as the bar does: a submenu's entry belongs to its
  // parent's opener, so one opener re-pointed at it would destroy the very
  // entry being shown. The rows are rebuilt whenever the level's children
  // change, since they arrive after the menu is asked for.

  property string trayMenuKey: ""
  property var trayOpeners: []
  property var trayTop: null
  // A click right after a level changes lands on whatever took the row under
  // the pointer, so it is ignored for a beat.
  property bool traySettling: false

  Component {
    id: openerComponent
    QsMenuOpener {}
  }

  Timer {
    id: traySettle
    interval: 250
    onTriggered: surface.traySettling = false
  }

  // Nothing to show after this long: close without a word.
  Timer {
    id: trayEmpty
    interval: 1000
    onTriggered: if (surface.trayMenuKey !== "" && !surface.menuOpen) surface.closeMenu()
  }

  Connections {
    target: surface.trayTop ? surface.trayTop.children : null
    ignoreUnknownSignals: true
    function onValuesChanged() { surface.rebuildTray() }
  }

  // The opener swaps in a filled model when the layout arrives, with no
  // valuesChanged after it.
  Connections {
    target: surface.trayTop
    ignoreUnknownSignals: true
    function onChildrenChanged() { surface.rebuildTray() }
  }

  Connections {
    target: surface.dock
    function onTrayLiveChanged() {
      if (surface.trayMenuKey !== "" && !surface.dock.trayLive[surface.trayMenuKey]) surface.closeMenu()
    }
  }

  function pushOpener(menu) {
    var o = openerComponent.createObject(surface, { menu: menu })
    if (!o) return false
    trayOpeners = trayOpeners.concat([o])
    trayTop = o
    return true
  }

  function popOpener() {
    if (trayOpeners.length <= 1) return
    var list = trayOpeners.slice()
    var top = list.pop()
    trayOpeners = list
    trayTop = list[list.length - 1]
    top.destroy()
  }

  // Tear the session down, deepest opener first.
  function closeTrayMenu() {
    trayEmpty.stop()
    traySettling = false
    if (trayMenuKey === "") return
    var list = trayOpeners
    trayMenuKey = ""
    trayTop = null
    trayOpeners = []
    for (var i = list.length - 1; i >= 0; i--) list[i].destroy()
  }

  function trayEntries() {
    var ch = trayTop ? trayTop.children : null
    var vals = ch ? ch.values : []
    var out = []
    for (var i = 0; i < vals.length; i++) {
      var e = vals[i]
      out.push({
        text: e.text, enabled: e.enabled, is_separator: e.isSeparator,
        button_type: e.buttonType === QsMenuButtonType.CheckBox ? "checkbox"
          : e.buttonType === QsMenuButtonType.RadioButton ? "radio" : "none",
        check_state: e.checkState === Qt.Checked ? "checked"
          : e.checkState === Qt.PartiallyChecked ? "partial" : "unchecked",
        has_children: e.hasChildren,
      })
    }
    return out
  }

  function rebuildTray() {
    if (trayMenuKey === "" || !trayTop) return
    var rows = TrayMenu.trayRows(trayEntries(), trayOpeners.length - 1)
    var was = menuOpen
    menuRows = rows
    if (!was && rows.length > 0) {
      trayEmpty.stop()
      hold()
    } else if (was && rows.length === 0) {
      closeMenu()
    }
  }

  function openTrayMenu(i) {
    var item = itemAt(i)
    if (!item || item.kind !== "tray") return
    var live = dock.trayLive[item.key]
    if (!live || !live.hasMenu || !live.menu) return
    hidePreviews()
    tip.visible = false
    tipTimer.stop()
    closeMenu()
    var s = geom.slots[i]
    var e = geom.extents[i]
    var origin = vertical ? Math.floor((height - geom.window_h) / 2) : Math.floor((width - geom.window_w) / 2)
    menuCenter = origin + (vertical ? s[1] : s[0]) + e / 2
    trayMenuKey = item.key
    if (!pushOpener(live.menu)) { trayMenuKey = ""; return }
    trayEmpty.restart()
    rebuildTray()
  }

  function trayEntryPicked(index) {
    if (traySettling || !trayTop) return
    var ch = trayTop.children
    var entry = ch && index < ch.values.length ? ch.values[index] : null
    if (!entry) return
    if (entry.hasChildren) {
      if (pushOpener(entry)) {
        traySettling = true
        traySettle.restart()
        rebuildTray()
      }
      return
    }
    entry.triggered()
    closeMenu()
  }

  function trayBack() {
    if (traySettling) return
    popOpener()
    traySettling = true
    traySettle.restart()
    rebuildTray()
  }

  // A menu row was picked: run what it names, and put the menu away.
  function menuRun(commands) {
    for (var i = 0; i < commands.length; i++) dock.runCommand(commands[i])
    closeMenu()
  }

  PreviewStrip {
    id: stripView
    visible: surface.stripOpen
    style: surface.previewSt
    dock: surface.dock
    tileWidth: surface.fitCfg.preview.width
    vertical: surface.vertical
    tiles: surface.stripTiles
    onOpened: function(command) {
      surface.dock.runCommand(command)
      surface.hidePreviews()
    }
    onPointerEntered: surface.previewEvent({ kind: "strip_enter" })
    onPointerLeft: surface.previewEvent({ kind: "strip_leave" })
    x: surface.vertical
      ? (surface.position === "left" ? surface.reachPx + Preview.GAP : surface.width - surface.reachPx - Preview.GAP - width)
      : Preview.placeAlong(surface.stripCenter, width, surface.width)
    y: surface.vertical
      ? Preview.placeAlong(surface.stripCenter, height, surface.height)
      : (surface.position === "top" ? surface.reachPx + Preview.GAP : surface.height - surface.reachPx - Preview.GAP - height)
  }

  HyprlandFocusGrab {
    active: surface.menuOpen
    windows: [surface]
    onCleared: surface.closeMenu()
  }

  // A window asked for attention: its item pulses in the urgent colour.
  function attention(key) {
    var a = anim[key]
    if (!a) {
      // The item has not been drawn yet (the snapshot that brought it is
      // still to be swapped in): the next rebuild applies it.
      if (pendingAttention.indexOf(key) < 0) pendingAttention.push(key)
      return
    }
    a.pulse = Pulse.startAttention(a.pulse)
    wake()
  }

  property var pendingAttention: []
  function applyPendingAttention() {
    var keys = pendingAttention
    pendingAttention = []
    for (var i = 0; i < keys.length; i++) {
      var a = anim[keys[i]]
      if (a) a.pulse = Pulse.startAttention(a.pulse)
    }
    if (keys.length > 0) wake()
  }

  // ── holds ──────────────────────────────────────────────────────────────
  // A menu, the pointer in the preview strip, or an attention reveal keeps
  // the dock out of auto-hide.

  function hold() {
    slide.held++
    retargetSlide()
  }

  function release() {
    var swap = Slide.release(slide)
    if (slide.held === 0) pointerRecheck.restart()
    retargetSlide()
    if (swap) rebuild()
  }

  // The dock-app numbers, while the chord is held: the dock is held out.
  // A release that never arrives (focus moved to a lock screen, say) is
  // covered by the timer.
  property bool numbersShown: false
  readonly property var appNumbers: numbersShown ? State.appNumbers(dock.dockItems) : ({})
  function setNumbers(on) {
    if (on) {
      if (!numbersShown) { numbersShown = true; hold() }
      numbersTimer.restart()
    } else if (numbersShown) {
      numbersShown = false
      numbersTimer.stop()
      release()
    }
  }

  Timer {
    id: numbersTimer
    interval: 10000
    onTriggered: surface.setNumbers(false)
  }

  // Bring a hidden dock out for an attention request, then let it go again.
  property bool revealHeld: false
  function revealForAttention() {
    if (!revealHeld) { revealHeld = true; hold() }
    revealTimer.restart()
  }

  Timer {
    id: revealTimer
    interval: Pulse.ATTENTION_S * 1000
    onTriggered: { surface.revealHeld = false; surface.release() }
  }

  // A grab that ends produces a leave the dock never saw, so once nothing
  // holds it, ask where the pointer is.
  Timer {
    id: pointerRecheck
    interval: 250
    onTriggered: {
      if (surface.slide.held !== 0 || surface.slide.away) return
      surface.slide.peeking = edgeHover.hovered
      surface.retargetSlide()
    }
  }

  function wake() { if (!ticker.running) ticker.running = true }

  // ── frame loop ─────────────────────────────────────────────────────────

  FrameAnimation {
    id: ticker
    onTriggered: {
      var dt = frameTime
      var k = surface.fitCfg.magnify.stiffness
      var c = Spring.dampingFor(k, surface.fitCfg.magnify.damping_ratio)
      var moving = false
      var gliding = false
      for (var i = 0; i < surface.items.length; i++) {
        var item = surface.items[i]
        var a = surface.anim[item.key]
        if (!a) continue
        if (a.pulse) {
          a.pulse.t += dt
          // A launch breathes until its app has a window (or once, for an
          // app that has one); attention breathes three times. Either gives
          // up after its time.
          if (Pulse.pulseOver(a.pulse, item.windows.length > 0)) {
            a.hover.pos = Pulse.pulseLevelOf(a.pulse)
            a.hover.vel = 0
            a.pulse = null
          }
          moving = true
        }
        Spring.stepSpring(a.zoom, dt, k, c)
        Spring.stepSpring(a.hover, dt, surface.hoverStiffness, surface.hoverDamping)
        // A drag moves the neighbours aside on its own, quicker springs.
        Spring.stepSpring(a.shift, dt, surface.dragMode ? DragDrop.SHIFT_STIFFNESS : surface.glideStiffness,
          surface.dragMode ? DragDrop.SHIFT_DAMPING : surface.glideDamping)
        Spring.stepSpring(a.gscale, dt, surface.glideStiffness, surface.glideDamping)
        Spring.stepSpring(a.grow, dt, surface.glideStiffness, surface.glideDamping)
        var glideBusy = !Spring.settled(a.shift) || !Spring.settled(a.gscale) || !Spring.settled(a.grow)
        if (glideBusy) gliding = true
        if (glideBusy || !Spring.settled(a.zoom) || !Spring.settled(a.hover)) moving = true
        else { Spring.settle(a.zoom); Spring.settle(a.hover) }
        if (!glideBusy) { Spring.settle(a.shift); Spring.settle(a.gscale); Spring.settle(a.grow) }
        // Only a slot whose springs moved re-reads them (its row's t).
        var m = Slots.motionOf(a, a.pulse ? Pulse.pulseLevelOf(a.pulse) : 0)
        if (m !== a.drawn && i < slotModel.count && slotModel.get(i).key === item.key) {
          a.drawn = m
          slotModel.setProperty(i, "t", slotModel.get(i).t + 1)
        }
      }
      var sk = Slide.slideStiffness(surface.fitCfg.autohide.slide_ms)
      Spring.stepSpring(surface.slide.spring, dt, sk, Slide.slideDamping(sk))
      if (!Spring.settled(surface.slide.spring)) moving = true
      else Spring.settle(surface.slide.spring)
      Spring.stepSpring(surface.panelGlide, dt, surface.glideStiffness, surface.glideDamping)
      if (!Spring.settled(surface.panelGlide)) { moving = true; gliding = true }
      else Spring.settle(surface.panelGlide)
      // The room a shrinking dock kept for its glide comes off once it is over.
      if (!gliding && surface.geom.pad !== 0) {
        surface.geom = Geometry.padded(surface.geom, 0)
        surface.panelFrom = surface.panelTarget(surface.geom)
      }
      surface.frame++
      if (!moving) running = false
    }
  }

  // ── drawing ────────────────────────────────────────────────────────────

  ListModel { id: slotModel }

  // Peeking follows the pointer over the whole input region, not the panel:
  // the panel slides, so with an edge offset a pointer at the very edge
  // would leave the shown panel, hide it, meet the sliver and peek again.
  // The handler sits on the window's content item, the dock's ancestor, so
  // the dock's MouseArea taking the hover does not hide it from the handler.
  HoverHandler {
    id: edgeHover
    onHoveredChanged: {
      peekTimer.peek = hovered
      peekTimer.interval = hovered ? surface.fitCfg.autohide.reveal_delay_ms : surface.fitCfg.autohide.hide_delay_ms
      peekTimer.restart()
    }
  }

  Item {
    id: dockArea
    // Whole pixels, so the strip a hidden dock leaves is exactly where the
    // input mask is.
    readonly property real slid: { surface.frame; return Math.round(surface.slide.spring.pos) }
    x: (surface.vertical ? surface.roomOffset : Math.floor((surface.width - surface.geom.window_w) / 2))
      + (surface.position === "right" ? slid : surface.position === "left" ? -slid : 0)
    y: (surface.vertical ? Math.floor((surface.height - surface.geom.window_h) / 2) : surface.roomOffset)
      + (surface.position === "bottom" ? slid : surface.position === "top" ? -slid : 0)
    width: surface.geom.window_w
    height: surface.geom.window_h

    // Glass drop shadow, drawn only outside the panel (CSS box-shadow does
    // not show through a translucent box): the shadow layer is masked by the
    // inverse of the panel's shape.
    Item {
      id: shadowLayer
      visible: surface.style.shadow !== false
      anchors.fill: parent
      layer.enabled: visible
      layer.effect: MultiEffect {
        maskEnabled: true
        maskInverted: true
        maskSource: shadowCut
        maskThresholdMin: 0.5
        maskSpreadAtMin: 1.0
      }
      RectangularShadow {
        readonly property var r: surface.panelRect()
        x: r.x
        y: r.y
        width: r.w
        height: r.h
        radius: surface.style.radius
        offset.y: surface.style.shadow ? surface.style.shadow.y : 0
        blur: surface.style.shadow ? surface.style.shadow.blur : 0
        color: surface.style.shadow ? surface.style.shadow.color : "transparent"
      }
    }
    Item {
      id: shadowCut
      visible: false
      anchors.fill: parent
      layer.enabled: true
      Rectangle {
        readonly property var r: surface.panelRect()
        x: r.x
        y: r.y
        width: r.w
        height: r.h
        radius: surface.style.radius
        color: "black"
      }
    }

    BorderSurface {
      id: panelSurface
      readonly property var r: surface.panelRect()
      x: r.x
      y: r.y
      width: r.w
      height: r.h
      radius: surface.style.radius
      color: surface.style.panel_background
      borderSpec: surface.style.panel_border_width === null ? Border.none()
        : surface.style.glass ? Border.flat(surface.style.panel_border_color, surface.style.panel_border_width)
        : Border.surfaceSpec("popups", "border", Commons.Color.popups.border, surface.style.panel_border_width)
    }

    // Hover plates: the shell's own control fill, behind each icon. They
    // follow the slot along the dock but do not zoom or lift.
    Repeater {
      model: slotModel
      delegate: Rectangle {
        required property string key
        required property int index
        property var a: surface.animOf(key)
        // Springs change in place; t moves on when this slot's did.
        required property int t
        readonly property int f: t
        readonly property bool horizontal: Geometry.horizontal(surface.geom)
        readonly property real extent: surface.geom.extents[index] || surface.icon
        readonly property var origin: surface.geom.slots[index] || [0, 0]
        readonly property real level: { f; return a ? (a.pulse ? Pulse.pulseLevelOf(a.pulse) : a.hover.pos) : 0 }
        visible: level > 0.001
        opacity: Math.max(0, Math.min(1, level))
        x: { f; return origin[0] - 4 + (horizontal && a ? a.shift.pos : 0) }
        y: { f; return origin[1] - 4 + (!horizontal && a ? a.shift.pos : 0) }
        width: (horizontal ? extent : surface.icon) + 8
        height: (horizontal ? surface.icon : extent) + 8
        radius: surface.style.plate_radius
        color: { f; return a && a.pulse && a.pulse.attention ? Commons.Color.urgent : surface.style.hover_fill }
        border.width: surface.style.plate_border_width === null ? 0 : surface.style.plate_border_width
        border.color: Style.hoverBorderColor
      }
    }

    // Running dots: separate from the icons, so they stay put while the
    // icon above them grows.
    Repeater {
      model: slotModel
      delegate: Rectangle {
        required property string key
        required property int index
        readonly property var item: surface.itemAt(index)
        property var a: surface.animOf(key)
        // Springs change in place; t moves on when this slot's did.
        required property int t
        readonly property int f: t
        readonly property bool horizontal: Geometry.horizontal(surface.geom)
        readonly property real len: item && item.active ? 10 : 6
        readonly property real baseLen: 6
        readonly property real thick: 3
        readonly property var at: Geometry.indicatorAt(surface.geom, index, surface.icon,
          horizontal ? baseLen : thick, horizontal ? thick : baseLen)
        visible: !!item && !!at && State.showsIndicator(item)
        // An active dot is wider, and stays centred on its icon.
        x: { f; return at ? at[0] + (horizontal ? (baseLen - len) / 2 + (a ? a.shift.pos : 0) : 0) : 0 }
        y: { f; return at ? at[1] + (!horizontal ? (baseLen - len) / 2 + (a ? a.shift.pos : 0) : 0) : 0 }
        width: horizontal ? len : thick
        height: horizontal ? thick : len
        radius: Math.min(2, thick / 2)
        opacity: item && State.allMinimized(item) ? 0.4 : 1
        color: !item ? "transparent"
          : item.urgent ? Commons.Color.urgent
          : item.active ? surface.style.panel_text
          : Commons.Color.accent
      }
    }

    Repeater {
      model: slotModel
      delegate: DockSlot {
        required property string key
        required property int index
        property var a: surface.animOf(key)
        // Springs change in place; t moves on when this slot's did.
        required property int t
        readonly property int f: t
        item: surface.itemAt(index)
        hotkeyNumber: surface.appNumbers[key] || 0
        horizontal: Geometry.horizontal(surface.geom)
        slotX: (surface.geom.slots[index] || [0, 0])[0]
        slotY: (surface.geom.slots[index] || [0, 0])[1]
        extent: surface.geom.extents[index] || surface.icon
        icon: surface.icon
        anchor: surface.geom.anchor
        liftDir: surface.geom.lift_dir
        zoom: { f; return a ? a.zoom.pos : 1 }
        scaleExtra: { f; return a ? a.gscale.pos * a.grow.pos : 1 }
        shift: { f; return a ? a.shift.pos : 0 }
        // The slot being dragged stays behind, faded (a divider does not).
        opacity: surface.dragKey === key && !isSeparator ? 0.35 : 1
        lift: {
          f
          var zoomTo = surface.fitCfg.magnify.zoom
          var p = a && zoomTo > 1 ? Math.max(0, Math.min(1, (a.zoom.pos - 1) / (zoomTo - 1))) : 0
          return surface.fitCfg.magnify.lift * p
        }
        onScreen: !surface.parked
        style: surface.style
        dock: surface.dock
      }
    }

    // The lifted copy of the dragged icon, centred on the pointer.
    DockSlot {
      visible: surface.dragActive && surface.ghostItem !== null
      z: 50
      item: surface.ghostItem
      horizontal: true
      slotX: surface.ghostX
      slotY: surface.ghostY
      extent: surface.icon
      icon: surface.icon
      anchor: [surface.icon / 2, surface.icon / 2]
      liftDir: [0, 0]
      style: surface.style
      dock: surface.dock
    }

    Tooltip {
      id: tip
      visible: false
      y: 2
      style: surface.style
    }

    // Reveal after reveal_delay_ms on the sliver, hide hide_delay_ms after
    // the pointer leaves; a timer whose pointer moved on is replaced.
    Timer {
      id: peekTimer
      property bool peek: false
      onTriggered: {
        if (surface.slide.away) return
        surface.slide.peeking = peek
        surface.retargetSlide()
      }
    }

    Timer {
      id: tipTimer
      interval: surface.fitCfg.dock.tooltip_delay_ms
      onTriggered: {
        var item = surface.itemAt(surface.hovered)
        if (!item || item.kind === "separator" || item.label === "" || surface.stripOpen) return
        tip.text = item.missing ? item.label + " (no launcher found)"
          : item.windows.length > 1 ? item.label + " (" + item.windows.length + " windows)" : item.label
        var s = surface.geom.slots[surface.hovered]
        var e = surface.geom.extents[surface.hovered]
        tip.x = Math.max(0, Math.min(Math.max(surface.geom.window_w - tip.width, 0), s[0] + e / 2 - tip.width / 2))
        tip.visible = true
      }
    }

    MouseArea {
      id: pointer
      anchors.fill: parent
      hoverEnabled: true
      acceptedButtons: Qt.LeftButton | Qt.MiddleButton | Qt.RightButton
      focus: true
      Keys.onEscapePressed: surface.dragCancel()
      onPressed: function(mouse) {
        // A flag left over from a drag whose release never reached a click
        // (it ended outside the surface) must not swallow this press's click.
        // The cancel below sets suppressRight again for its own release.
        surface.suppressLeft = false
        surface.suppressRight = false
        if (mouse.button === Qt.RightButton) {
          if (surface.dragState && surface.dragState.active) { surface.dragCancel(); surface.suppressRight = true }
          else surface.dragState = null
          return
        }
        if (mouse.button !== Qt.LeftButton) return
        var i = Geometry.slotAt(surface.geom, mouse.x, mouse.y, surface.icon)
        if (i !== null) surface.dragPress(i, mouse.x, mouse.y)
      }
      onReleased: function(mouse) {
        if (mouse.button === Qt.LeftButton) surface.dragRelease(mouse.x, mouse.y)
      }
      onCanceled: surface.dragCancel()
      onPositionChanged: function(mouse) {
        if (surface.dragState) { surface.dragMove(mouse.x, mouse.y); return }
        var i = Geometry.slotAt(surface.geom, mouse.x, mouse.y, surface.icon)
        surface.setHovered(i === null ? -1 : i)
      }
      onExited: surface.setHovered(-1)
      onClicked: function(mouse) {
        // The end of a drag is not a click.
        if (mouse.button === Qt.LeftButton && surface.suppressLeft) { surface.suppressLeft = false; return }
        if (mouse.button === Qt.RightButton && surface.suppressRight) { surface.suppressRight = false; return }
        var i = Geometry.slotAt(surface.geom, mouse.x, mouse.y, surface.icon)
        if (i === null) return
        if (mouse.button === Qt.MiddleButton) surface.middleClick(i)
        else if (mouse.button === Qt.RightButton) surface.rightClick(i)
        else surface.activate(i)
      }
      onWheel: function(wheel) { surface.wheelScroll(wheel) }
    }
  }

  // The window menu, in the room inward of the dock, away from the screen
  // edge and level with the icon it belongs to.
  DockMenu {
    id: menuView
    visible: surface.listOpen
    rows: surface.menuRows
    style: surface.menuSt
    lineHeight: Math.ceil(bodyFm.height)
    surfaceW: surface.width
    surfaceH: surface.height
    moveSide: surface.position === "right" ? "left" : "right"
    position: surface.position
    glyphFamily: surface.dock.glyphFamily
    moveWidth: surface.moveWidth
    // Taller than the room: it scrolls instead of growing the surface.
    maxHeight: surface.vertical ? surface.height - 2 * Preview.GAP
      : surface.height - Math.ceil(surface.reachPx) - Preview.GAP
    x: surface.vertical
      ? (surface.position === "left" ? surface.reachPx + Preview.GAP : surface.width - surface.reachPx - Preview.GAP - width)
      : Preview.placeAlong(surface.menuCenter, width, surface.width)
    y: surface.vertical
      ? Preview.placeAlong(surface.menuCenter, height, surface.height)
      : (surface.position === "top" ? surface.reachPx + Preview.GAP : surface.height - surface.reachPx - Preview.GAP - height)
    onRun: function(commands) { surface.menuRun(commands) }
    onTrayEntry: function(index) { surface.trayEntryPicked(index) }
    onTrayBack: surface.trayBack()
  }

  // The stack popup, placed like the window menu.
  StackMenu {
    id: stackView
    visible: surface.stackOpen
    rows: surface.stackRows
    style: surface.stackSt
    dock: surface.dock
    lineHeight: Math.ceil(bodyFm.height)
    maxHeight: Math.min(420, surface.vertical ? surface.height - 2 * Preview.GAP
      : surface.height - Math.ceil(surface.reachPx) - Preview.GAP)
    x: surface.vertical
      ? (surface.position === "left" ? surface.reachPx + Preview.GAP : surface.width - surface.reachPx - Preview.GAP - width)
      : Preview.placeAlong(surface.menuCenter, width, surface.width)
    y: surface.vertical
      ? Preview.placeAlong(surface.menuCenter, height, surface.height)
      : (surface.position === "top" ? surface.reachPx + Preview.GAP : surface.height - surface.reachPx - Preview.GAP - height)
    onRun: function(commands) { surface.menuRun(commands) }
  }

  Connections {
    target: surface.dock
    function onDockItemsChanged() { Qt.callLater(surface.rebuild) }
    function onAttend(key, reveal) {
      if (key !== "") surface.attention(key)
      if (reveal) surface.revealForAttention()
    }
  }
  onFitCfgChanged: Qt.callLater(rebuild)
  Component.onCompleted: rebuild()
}
