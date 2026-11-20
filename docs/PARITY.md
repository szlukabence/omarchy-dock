# QML dock parity with the Rust dock

> Written while both docks were in this repository. Since 2.0 the QML dock is the repository root (`qml/plugin/` and `qml/test/` here are now `/` and `test/`) and the Rust dock (`src/`) lives on the `rust` branch.

The record for deciding between the two docks. The Rust dock (`src/`) is the reference; the QML dock (`qml/`) replicates it as an Omarchy shell plugin, one sub-project at a time:

1. Foundation
2. Window management
3. Tiles
4. Live integrations
5. Omarchy integration

Status after **sub-project 5b (replace Omarchy's dock, hide the bar's workspaces): checked live in the real shell (2026-11-18, after the Opus review fixes).** The QML dock switched Omarchy's dock off with a record byte-identical to Rust's, Replace off and on brought it back and removed/rewrote the record, hide on removed the bar's workspaces and hide off put it back in the same place with its record gone, and disabling the plugin gave both back without a shell restart. Disabling the Rust plugin does not stop berth (the supervisor leaves it running): stop berth first so it gives its switch back. The earlier harness smoke run was log-only, with berth running: no QML errors, a log line saying the swap waits, no `would` lines, and `~/.local/state/omarchy-dock/` and `omarchy plugin list` unchanged. Before it, **sub-project 5a (settings panel, launcher popover, `omarchy-shell omarchy-dock` commands): checked live in the dev harness (2026-11-18, see below).** Before it, **sub-project 4b (Live integrations, part b: Keep in Dock, the separator menu, drag to reorder / pin / send to a workspace, file drops, Remove Web App)**: checked live on a scratch config (see below). On top of sub-project 4a (notification badges, media ring and controls, the Downloads ring, stop recording) and sub-project 3 (Tiles: launcher, command tiles, workspace strip and scratchpad, tray, folder stacks, the Trash and removable drives):
- **Tests:** 229 of the Rust dock's 302 unit tests are ported to `node --test qml/test/`. Every other one is listed below with the sub-project that will port it, or why it has no QML counterpart.
- **New tests:** the QML engine has 396 tests of its own, for what QML does differently (snapshots, icon candidates, the input mask on a sliding surface, the `.desktop` scan, refreshing items in place, Lua chunks, the preview strip and menu rows, the tile strip, tray keys and menu rows, click routing, the Trash helper against real temporary trees, listings, `gio mount -li` and mountinfo parsing, two-click arming, the `items.pinned` editor, the config helper against real temporary trees, the pin edit queue, menu rows for pinning, file URLs, drop positions; in 5a: the settings rows, config ops and their validation against the schema, the edit queue with mixed ops, the launcher popover rows, the `omarchy-shell omarchy-dock` verbs; in 5b: the planners against a fake shell and clock, the record bytes, `swaphelper` and `giveback` against real temporary trees with a fake `omarchy-shell`, the sync driver, and the `Service.qml` wiring). With the ported ones, the suite runs 625.
- **Checked live (dev harness, 2026-11-12):** the item order, workspace clicks and the wheel, the scratchpad toggle, the launcher, a command tile, `glyph_ui`, glyph sizes against the Rust dock, and the tray (icons, menus, submenus, clicks; checked by the user). In the real shell (installed plugin, berth stopped): the launcher and the scratchpad tile. Sub-project 3b (dev harness, demo folders and a demo Trash, 2026-11-12): folder stacks, Move to Trash, Delete permanently and Empty Trash with two clicks (a record-less entry kept), the Trash icon filling when the Trash appears after start, and a USB stick (tile, menu, Open, Eject). Not checked live: phones, failure notifications, the drive watcher restarting, the Downloads badge (tests only).
- **Settings, popover and commands (5a), checked live (dev harness, a symlinked scratch config with comments, berth running, 2026-11-18):** the panel opens with no QML errors, once only (a second `settings` keeps the one panel), and stays clear of a left dock; a hand edit reaches the open panel. Every control once, with the file diffed after each: the five Placement rows, Style (a missing `[theme]` table created at the end), Icon size (the arrows step by 2; a typed 51 is saved as `52.0` and shown as 52), Icon spacing (written on Tab, `0` removes the key), Monochrome glyphs, On hover (`hover` and `enabled` in one write; Magnification greys out on Nothing), the Magnification slider (nothing written mid-drag, one write on release; three quick wheel ticks give three steps with none lost), Name delay, Window previews (Preview delay greys out) and Preview delay, the ten Items switches, Add separator / Remove last separator (a no-op with none left), and Edit config file (`xdg-open`; the panel closes). The file stayed a symlink with mode 640, comments kept. Escape closes the panel; Escape while a number field holds typed text drops it (no write). The × button closes it. The popover: all rows present; Omarchy menu, Themes, Backgrounds, Clipboard and Emojis each open their shell surface and close on Escape; Do Not Disturb shows the current state and toggles it; Settings, Add separator and Edit config file work. Every `qs ipc` verb: `activate 1` launches a pinned app and then minimizes and restores it when it is in front, `minimize`, `restore`, `restoreAll` (home to its workspace), `toggleAutohide` (never → intelligent → never; from always to never), `hide` (the dock slides away), `reveal`, and a policy change clearing the hold; `activate` with `0`, `x`, `-1`, `1.5` or nothing answers `bad argument`. Fixed after what the check showed: floats written in their shortest form (`1.9`, not `1.90`), a binding loop when the tray is switched on, and the Themes / Backgrounds routes. Not checked live: a refused write's notice (tests only), the real config and the real shell.
- **Pinning, drag and drop (4b), checked live (dev harness, a symlinked scratch config with comments, 2026-11-13):** Remove from Dock and Keep in Dock twice in a row (the file stays a symlink with its mode, the comment above `pinned` and the trailing comment are kept, comments inside the array go, nothing is left beside it, and the dock reloads after each rename), a hand edit picked up, Remove separator, Remove Web App on a throwaway web app (armed label, unpinned, launcher removed), drag to reorder (faded original, lifted copy, gap), a running app pinned only when dropped at the pins, a drop on a workspace tile (the window moves, the view stays), a right-click cancelling a drag, a file dropped on mpv (opened) and on kitty (refused), two files dropped on a demo Trash (moved). The escaped `%U` URI and the drop action agreed during motion were fixed after the check and are covered by tests only. Not checked live: a minimized window dropped on a workspace tile, the real config.
- **Live integrations (4a), checked live (dev harness, 2026-11-13):** an unread badge (red, with the count) from test notifications sent under a pinned app's name, cleared by focusing the app; the media ring (progress arc, dimmed when paused), the now-playing menu block and its Pause button with a silent local `mpv` player; a real screen recording (the dock hides with `hide_while_recording`; with it off, the stop slot sits right after the launcher, a click on it stops the recording and the slot goes away). One `busctl` monitor runs while badges are on, none after the dock exits. Not checked live: the Downloads spinner and its finished pulse (tests only), a browser site notification badging a web app (tests only).

## Features

| Feature (README "What it does") | QML dock |
| --- | --- |
| Pinned and running apps, running dots, window-count badges | done |
| Window previews | done: hover (after `preview.delay_ms`, at once between apps, lingering 250 ms), up to 8 tiles of snapshots with title and workspace, windows on other workspaces and minimized ones included, click opens (restores) the window |
| Window menu | done: Window/Windows rows with minimize/restore and move-to-workspace (1–9, scratchpad), desktop actions, Keep in Dock / Remove from Dock (apps and command tiles), Remove Web App…, Quit / Quit All |
| Minimize | done: click on the app in front, menu or strip; tab groups tagged as one; restore goes home; a minimized window focused from outside is brought back |
| Middle-click | done: a new window of the app; on a tray item, its secondary activate |
| Attention | done: the urgent pulse (three breaths in the urgent colour) and `reveal_on_attention` |
| Notification badges | done: unread counts per app from a `busctl` monitor (only while `items.notification_badges` is on), a web app's site badges the web app, cleared when the app is focused; the badge is urgent-coloured with readable text |
| Media ring and controls | done: a progress ring on the player's icon (full when the length is unknown, half-bright when paused) and a now-playing block at the top of its menu with Previous / Play-Pause / Next |
| Remove web app | done: a web app with a launcher in the user's applications folder gets "Remove Web App…"; the first click arms it for 4 s ("Click again to remove …"), the second unpins and runs `omarchy-webapp-remove` |
| Downloads ring | done: a spinner on the Downloads folder while downloads are in progress, and one breath when one finishes |
| Stop recording | done: a red stop button beside the launcher only while Omarchy is recording; `hide_while_recording` hides the dock |
| File drops | done: files dropped on an app that takes files open with it (per the Exec field code, names single-quoted), on the Trash move there with a "Moved to Trash" notice |
| Drag to reorder (and pin, unpin) | done: pinned entries and user separators reorder by drag, a running app is pinned by dropping it among the pinned entries, a window dropped on a workspace or scratchpad tile is sent there (a minimized one unparked); "Keep in Dock" / "Remove from Dock" and "Remove separator" in the menus |
| Folder stacks and Trash | done: a folder tile opens a popup of the 12 newest entries (heading, open, Reveal, Move to Trash, Open folder), the Trash tile lists its items with Delete permanently and Empty Trash (two clicks each, armed for 4 s); both deletions run in a bundled helper that deletes only what a `.trashinfo` record proves. The Downloads folder counts browser downloads in progress (badge, and the spinner). Files dropped on the Trash move there |
| Removable drives | done: one tile per stick, card, disc or phone (partitions grouped), click opens (mounting first) or picks a partition, right-click offers Eject / Unmount, hidden partitions such as `VTOYEFI` are tied to their stick; a second click waits for the first |
| Workspace strip and scratchpad tile | done: tiles `1..persistent` plus existing workspaces by id (label `0` for 10), dim / brighter with windows / full when current, click focuses, the wheel steps through them and wraps; the scratchpad tile shows what is stashed and toggles it. Dropping an app's window on a tile sends it there |
| Command tiles | done: `cmd:<id>` pins draw their glyph (or the generic one), run the command on click with one pulse, take part in reordering and hotkey numbering; `items.glyph_ui` is followed |
| System tray | done: Quickshell's tray items (passive ones per `tray.show_passive`), left click activates (or opens the menu for a menu-only item), middle click activates secondary, right click opens the item's DBusMenu inside the dock with submenus, check and radio rows. Icons, titles and status update live |
| Intelligent auto-hide | done: `never`/`intelligent`/`always`, the reveal and hide delays, the trigger strip, the slide, `hide_on_fullscreen`. `reveal_on_attention`, `hide_while_recording` |
| Live theming | done: shell tokens, theme switches and the shell's scale, through `qs.Commons` |
| Hover modes `fill` / `scale` / `none`, glide | done |
| Launch pulse | done (the hover plate breathes until a window appears) |
| Name label on hover | done |
| Launcher button | done: leads the dock, runs `launcher.command` (default `omarchy-menu toggle`), draws the Omarchy glyph (or `launcher.icon` with `glyph_ui = false`). Its right-click popover (Omarchy menu, Themes, Backgrounds, Clipboard, Emojis, Do Not Disturb; Dock: Settings, Add separator, Edit config file) is done in 5a |
| Settings panel | done in 5a (checked live in the dev harness, see above): an overlay panel with the Rust window's rows, copy, ranges and steps, writing `config.toml` only |
| Launcher popover | done in 5a (checked live in the dev harness, see above) |
| Commands | done in 5a (checked live in the dev harness, see above): `omarchy-shell omarchy-dock activate N`, `minimize`, `restore`, `restoreAll`, `reveal`, `hide`, `toggleAutohide`, `settings` |
| Omarchy menu entries, hotkeys (`--keys`), the Apps shortcut | done in 5d (checked live in the dev harness on scratch copies of both files: Update over the Rust blocks, Remove, Add, a chord change, a taken chord refused, a broken block and an unreadable file left alone; also on the real files: Update over the Rust blocks left everything outside them byte-identical with no Hyprland config errors; with the Rust dock running the menu commands reach it, and with it stopped and the real shell loading the plugin the menu's Settings and Reveal commands reach the QML dock and its panel reads the real files; the key chords themselves were not pressed, since they open or focus apps; both files were then restored byte for byte): the settings panel's "Omarchy integration" rows add, update and remove the same marked blocks the Rust dock writes in `omarchy-menu.jsonc` and `bindings.lua`, with commands that reach whichever dock runs. Nothing is written without a button press |
| Blur (`--blur`) | done in 5c (blur behind the panel seen live; blur behind popups not yet): the dock asks Hyprland for blur behind its own surfaces through `ext_background_effect_manager_v1` while glass is on, and writes no file. Hyprland 0.56.2 blurs only with its global `decoration:blur:enabled` on |
| Replace Omarchy's dock, hide the bar's workspaces | done in 5b (tests and harness smoke run; live check pending): `qml/plugin/engine/barwidgets.js` plans, `bin/swaphelper` keeps the two record files and a filtered view of `shell.json`, `bin/giveback` gives both back after the dock exits. Same record files and bytes as the Rust dock |

## Config keys

| Key | QML dock |
| --- | --- |
| `dock.position`, `edge_offset`, `icon_size`, `padding_x`, `padding_y`, `spacing`, `radius`, `reserve_space`, `tooltip_delay_ms` | done |
| `dock.replace_omarchy_dock` | done in 5b (live check pending) |
| `magnify.enabled`, `hover`, `zoom`, `lift`, `stiffness`, `damping_ratio` | done |
| `autohide.mode`, `reveal_delay_ms`, `hide_delay_ms`, `trigger_px`, `slide_ms`, `hide_on_fullscreen` | done |
| `autohide.hide_while_recording` | done |
| `autohide.reveal_on_attention` | done (a recording suppresses the reveal) |
| `theme.follow_shell_scale`, `radius`, `icon_theme`, `icon_paths` | done |
| `theme.style = "glass"`, `theme.opacity` (glass only) | `theme.style` switch (Style dropdown) in 5a; the glass look and `theme.opacity` (no control, as in Rust) done in 5c |
| `theme.follow_omarchy` | done (always follows the shell) |
| `theme.user_css` | not supported by design: Qt Quick has no stylesheet; users who rely on style.css stay on the Rust dock |
| `launcher.enabled`, `icon`, `command` | done |
| `monitors.mode`, `monitors.primary` | done |
| `items.pinned`, `show_running` | done |
| `items.commands`, `glyph_ui` | done |
| `items.folders`, `show_trash`, `show_drives` | done |
| `items.urgent_pulse` | done |
| `items.media_controls`, `notification_badges` | done |
| `workspaces.enabled`, `show_empty`, `persistent`, `scratchpad` | done |
| `workspaces.hide_bar_workspaces` | done in 5b (live check pending) |
| `tray.enabled`, `show_passive` | done (followed live; the Rust dock reads `tray.enabled` once at startup) |
| `preview.enabled`, `delay_ms`, `width` | done |

## Known differences

- **Blur (5c)** only exists in the glass style (Rust's `--blur` rule blurs either style). A Region follows its parent's transform only when re-mapped, so the panel's blur is withdrawn while the dock slides or glides and while it is hidden or peeking, and returns when it settles; a peeking sliver is unblurred. An empty blur region blurs the whole layer on Hyprland 0.56.2, so the request is withdrawn when no target is left. The compositor's own blur size and passes apply, not the dock's.
- **Glass dark/light (5c)** is chosen by the palette background's luminance; a third-party light theme without `mode` is light here and dark in Rust.
- **Glass shadow (5c)** is a `RectangularShadow` inside the layer surface, so it is clipped at the surface edge; the Rust dock's is not.
- **Not compared side by side with berth in 5c:** `theme.opacity` 0.3 and 0.9, a theme switch dark to light, the folder stack, the preview strip, the move panel, workspace tiles, badges. Their code reads the same style objects as the checked surfaces.

- **A window with an empty class** shows as an item with an empty key until the next snapshot gives it a class. The Rust dock does the same; this is recorded so it isn't mistaken for a QML bug.
- **Icon sizes at unusual folder sizes.** For icons the theme doesn't know, the QML dock tries a fixed list of hicolor sizes (1024 down to 16). The Rust dock ranks whatever size folders exist.
- **The active running dot is centred** on its icon. In the Rust dock it grows 4 px to the right.
- **The QML dock writes `config.toml`, any key the settings panel or `toggleAutohide` changes (and `items.pinned` for pinning),** through the bundled helper `bin/replace` (temp file in the same folder, fsync, rename; a symlinked file stays a link and keeps its mode; the write is refused when the file changed since it was read). Four decisions differ from Rust:
  - a missing `config.toml` is created holding only `[items]` and `pinned` (no defaults dump, no import of Omarchy's old dock);
  - the pin rows exist only on apps (pinned or running) and command tiles, never on workspace, scratchpad, folder, drive, Trash, launcher or recording tiles (Rust offers it on workspace tiles and writes `__ws:N`);
  - "Remove Web App…" arms for 4 s (Rust has no time limit);
  - an `items` written as an inline table, a dotted key or `[items.pinned]` is refused (a notice says so) instead of edited.
  The first edit rewrites the pinned array's layout (comments inside it are lost), as in Rust.
- **The settings UI is an overlay panel** (a service-owned layer-shell window built from the shell's own controls), anchored to the edge opposite the dock, not a separate window. The tray note of the Rust window is dropped.
- **The config editor refuses what it cannot edit safely,** naming the key: an inline table, a dotted key or a sub-table form is not edited. The notice reads "Dock config not saved". Folder switches keep the comments inside `[[items.folders]]` (Rust rewrites them).
- **A bad value in one key does not block an edit:** the editor reads the file leniently (`Config.parseLenient`), so any edit, including one that repairs the bad key, is written. Only pin edits are refused, and only when `items.pinned` itself is bad; a file that does not parse at all refuses every edit. While a known key is invalid the dock keeps its last good config (`applyConfig` is strict), so edits of other keys are written but not applied, and the panel shows them snapping back until the bad key is fixed.
- **`reload` and `restyle` are not offered:** the dock follows the file live.
- **The commands are `omarchy-shell omarchy-dock <verb>`** (`activate N`, `minimize`, `restore`, `restoreAll`, `reveal`, `hide`, `toggleAutohide`, `settings`), not `omarchy-dockctl` over a socket; the shell owns the socket, so Rust's socket takeover has no counterpart. `activate` takes only a positive integer within the app count and ignores anything else.
- **`restoreAll()` sends windows home** (else to the current workspace), as Rust does. With no focused monitor in the snapshot, the current workspace falls back to `1`.
- **The Magnification slider writes once per wheel tick.** The shell's `PanelSlider` emits `released` on every wheel step, so scrolling over it queues one validated write per tick (and scrolling the panel with the pointer over the slider changes the zoom).
- **`reveal()` and `hide()` hold only until the next autohide re-evaluation** (every snapshot or rebuild). There is no override flag, as in Rust; the 5a design spec said one was needed, and it was not added. The hold can be short-lived on a busy desktop.
- **The launcher menu's "Edit config file..." opens the config with `xdg-open`.**
- **Themes… and Backgrounds… open `appearance.theme` and `appearance.background`,** Omarchy 4.5's routes. The Rust dock (1.4.5) still sends `style.theme` and `style.background`, which Omarchy 4.5 no longer has, so it opens the root menu.
- **A number field commits on Enter, on Tab or a click on another control, and on each arrow.** A click on empty panel space keeps the focus in the field. Escape closes the panel and drops a typed value that was not committed.
- **The QML dock runs inside the shell process.** The spike measured occasional 45–110 ms frames when other plugins keep the shell busy.
- **The preview strip and the window menu are drawn inside the dock's own surface,** in transparent, input-masked room inward of the dock (as Omarchy's own dock does). The Rust dock gives each its own layer surface.
- **A Trash drop is accepted when at least one usable file path arrived;** Rust refuses it when none could be moved (the QML dock cannot know before `gio trash` finishes). The "Moved to Trash" notice follows only when something moved.
- **Escape does not cancel a drag:** the layer surface takes no keyboard focus. A right-click cancels.
- **A right-click on an automatic divider opens nothing,** and a user separator's menu is the one row "Remove separator".
- **Restore untags after the next snapshot** instead of in the same call. `hyprctl eval` answers `ok` even when a step fails, so the home tag comes off only once a snapshot shows the window off `special:minimized`.
- **A minimize chunk does not stop at a failed step.** Checked live: a failing `hl.dispatch` in an `eval` chunk leaves the later ones running. A tab mate that has since closed therefore never blocks the move, as in Rust (which logs and skips a mate). But if tagging the window itself failed, the move still happens and the window would later restore to the current workspace; Rust stops before the move.
- **Recording is detected through `$XDG_RUNTIME_DIR` and `omarchy-capture-screenrecording --status`:** a change to the `omarchy-screenrecord-*` markers there triggers one status check. The released Rust dock still looks in `/tmp` for its marker, which Omarchy 4.5 no longer writes there.
- **Media players come from Quickshell's `Mpris` service,** not a D-Bus snapshot of `org.mpris.MediaPlayer2.*` names; the position is re-read once a second while something plays. Titles and artists are read from the live player only when a menu opens, and are never kept.
- **Notification badges read a `busctl --user monitor` child process** (started only while badges are on, killed with the dock, restarted after 2 s if it dies) instead of a bus connection in the dock process. Only the app name, desktop id and site of each notification are kept.
- **A second attention request extends the one reveal hold** instead of taking another.
- **Developing it needs `omarchy-restart-shell`.** Quickshell serves plugin files from a startup scan. The dev harness (`qs -p qml/dev`) avoids that during development.
- **Glyphs and labels are drawn with the shell's native text rendering (sub-pixel),** as Omarchy's own bar glyphs are; the Rust dock's GTK text is greyscale-antialiased. Measured live: `GLYPH_FACTOR = 0.62 × 4/3` matches the Rust dock's glyph size.
- **The workspace strip is flat on every monitor and wraps.** Omarchy's bar numbers workspaces in blocks of ten per monitor and clamps its wheel at the ends; the Rust dock (and so this one) lists `1..persistent` plus existing workspaces by id, the same on each monitor, and wraps.
- **Tray menus are drawn from the item's DBusMenu,** inside the dock's surface. The Rust dock asks the application to post its own menu and shows nothing for an item that serves its menu only over DBusMenu.
- **`tray.enabled` is followed live.** The Rust dock reads it once at startup, because hosting claims a bus name; the QML dock claims none.
- **Tray order is Quickshell's;** the Rust dock sorts by bus name, which Quickshell does not expose. Icons, titles and status update live; the Rust dock reads them once per registration.
- **Glyph size is `GLYPH_FACTOR` pixels per icon pixel** (`0.62 * 4 / 3`, `qml/plugin/engine/theme.js`). The Rust dock sets `0.62 x icon` as a Pango point size. Measured live, it matches the Rust dock's glyph size.
- **No mount dialogs.** Where the Rust dock shows GTK's password or "busy" dialog, a failed open or eject is a notification ("Couldn't open X") with gio's message; an encrypted drive has to be unlocked elsewhere.
- **The Trash icon is watched,** not re-read on every snapshot: the tile follows its folder as it changes.
- **Drives are read through `gio mount -li`** (and `/proc/self/mountinfo` and sysfs) and refreshed when `gio mount -o` reports an event, instead of GIO's `VolumeMonitor`. The same gvfs source, so the same drives and icons; a refresh follows an event within about 300 ms.
- **Empty Trash and Delete permanently run in a bundled helper script** (`qml/plugin/bin/trash`, tested against real temporary trees) rather than in the dock process. It applies the Rust rules: real `Trash`, `files` and `info` directories, a regular-file `.trashinfo` record, direct children of `files` only, a link removed and never its target, and never `gio trash --empty`.
- **File names that are not valid UTF-8 come back lossy** from the process output, so Open and Delete fail for them. The Rust dock uses the raw path.
- **A stack is listed with `find`** when it opens (a symlink is a plain file, with its own time, as in Rust); it does not live-update.

- **The bar swap (5b) writes the Rust dock's two record files, and deletes one only when it parses as ours.** A foreign or garbled record reads as "no record", is never deleted, and never lets the dock switch anything back on. Rust's `record.exists()` trusted any file at the path. A record that cannot be read (anything but "does not exist") stops that switch with an error instead of reading as empty.
- **The Apps shortcut (`SUPER + ALT + SPACE`) and the stock "Apps" menu row work once the keys block and the menu block are added (5d).** They fail with "Target not found" while Omarchy's dock is off until then, as with the Rust dock without `--keys`.
- **The menu and keys blocks are shared between the two docks (5d).** The QML dock writes into the Rust dock's markers, byte for byte; each command is `omarchy-dockctl <verb> 2>/dev/null || omarchy-shell -q omarchy-dock <verb>`, so it reaches the Rust dock when berth runs and the QML dock otherwise. Different from Rust: Restart runs only when berth already runs (`pgrep -x berth` guards it); Reload is `omarchy-dockctl reload` only (the QML dock follows the file live, so it does nothing there); the keys block's comment names both docks.
- **A Rust package install or upgrade puts the Rust-only menu block back** (`omarchy-dockctl install`). The panel then says "Rust version" and Update puts the shared block back. The keys block is only touched by `install --keys`.
- **`replace remove` refuses a symlink** and deletes a file only when its hash still matches (used to undo a `bindings.lua` the dock created). The buttons add, update and remove blocks; there is no `install`, `uninstall` or `status` command, no theme-set hook and no plugin files.
- **Omarchy's dock flashes on `omarchy-restart-shell`.** A plugin cannot tell "disabled" from "the shell exiting", so the give-back runs on every exit (always for both switches, even before the first sync finished), and the restarted dock switches it off again. The give-back holds a lock (`~/.local/state/omarchy-dock/.swap.lock`) that the restarted dock's record reads, writes and deletes wait for, so the two cannot interleave; the dock waits up to 10 s per try (three tries) for it, and a give-back that cannot finish leaves its record, so the next start tries again. Unlike Rust's `reconcile`, the give-back checks the shell first and only drops the record (no shell call) when the switch is already back by hand, and it does nothing while berth runs.
- **The harness is log-only unless `OMARCHY_DOCK_QML_SHELL_CALLS=1`:** no `omarchy-shell` calls, no record writes or deletions, only "would ..." lines, and no failure notices.
- **The swap never runs beside berth,** even in the harness with real calls allowed, and not before the first look for berth has answered. While berth runs the two docks share the records and berth owns them.
- **A switch changed behind the running dock's back is picked up at the next config change or start,** not polled (as Rust).
- **A failed switch sends one notification** ("Omarchy's dock was not switched", "The bar's workspaces were not switched") with the Rust error text as its body, once until that switch succeeds. Rust logged it.
- **`listPlugins` that cannot be read as a list is an error,** as in Rust: no switch is made, the record is kept, and one notification says "reading the shell's plugin list".

## Visual

Side by side with the Rust dock in the dev harness, and in the real shell. Both used the privacy routine: workspace 9, demo windows, Do Not Disturb on.

| Check | Result |
| --- | --- |
| Bottom, at rest, beside the Rust dock | Matches at a glance: icon size, spacing, dividers, running dots, the panel in the popup colours with a window-width border. The Rust dock additionally shows the launcher, tray, folders and Trash (sub-project 3) |
| Bottom, `fill` hover | The plate (faint control fill and hairline) matches the Rust dock's at a 1:1 crop; the name label appears in the shell's tooltip colours |
| Bottom, `scale` hover (zoom 1.45) | Only the hovered icon grows, lifted away from the edge, as in Rust |
| `none` hover | No plate, no zoom |
| A new window | Its icon glides in; the focused app's dot is wider and in the foreground colour |
| Click | Focuses the app's window; the app in front is minimized |
| Auto-hide `intelligent`, real shell | Hides behind the focused window; both strip rows reveal it; clicks above the strip reach the windows beneath |
| Theme re-applied, real shell | Restyles with no errors |
| Top, left, right | Panel against its edge, dots on the edge side, hover works. Only the QML dock was checked: the Rust dock follows the user's real config |
| Top, after the exclusion fix | The surface keeps out of the bar's zone (y = 26) and reserves none of its own, as in Rust |
| `scale` hover while Hyprland reports changes | Five title-change snapshots while an icon was hovered: the zoom stays put (unchanged items refresh in place) |
| Labels from the `.desktop` scan | Untranslated `Name=`, and pins of `NoDisplay` apps (e.g. `hermes-desktop`) resolve to their entry |

A quirk the two docks share: the name label is always drawn at the top of the surface (`y = 2`), so on a top, left or right dock it overlaps the panel's top end rather than sitting in the headroom. It's a candidate fix for both.

## Rust tests

### `src/app.rs`

| Rust test | Status |
| --- | --- |
| `a_setting_the_icons_read_rebuilds_them` | not ported: GTK rebuild decisions; QML bindings update what changed |
| `a_setting_the_window_reads_rebuilds_the_window` | not ported: GTK rebuild decisions; QML bindings update what changed |
| `reordering_pins_or_saving_unchanged_leaves_the_icons_alone` | not ported: GTK rebuild decisions; QML bindings update what changed |
| `focused_mode_goes_where_focus_is` | ported → `qml/test/layout.test.js` |
| `focused_mode_falls_back_to_the_primary_then_the_first` | ported → `qml/test/layout.test.js` |
| `primary_mode_ignores_focus` | ported → `qml/test/layout.test.js` |
| `a_dock_that_fits_is_left_alone` | ported → `qml/test/layout.test.js` |
| `a_crowded_dock_shrinks_just_enough_to_fit` | ported → `qml/test/layout.test.js` |
| `it_never_shrinks_past_the_floor` | ported → `qml/test/layout.test.js` |
| `spacing_and_padding_shrink_with_the_icons` | ported → `qml/test/layout.test.js` |

### `src/autohide.rs`

| Rust test | Status |
| --- | --- |
| `intelligent_hides_only_when_the_focused_window_overlaps` | ported → `qml/test/autohide.test.js` |
| `touching_edges_do_not_count_as_overlap` | ported → `qml/test/autohide.test.js` |
| `windows_on_other_monitors_are_ignored` | ported → `qml/test/autohide.test.js` |
| `a_scratchpad_counts_only_while_it_is_shown` | ported → `qml/test/autohide.test.js` |
| `empty_desktop_keeps_the_dock_visible` | ported → `qml/test/autohide.test.js` |
| `the_other_modes_ignore_geometry_entirely` | ported → `qml/test/autohide.test.js` |

### `src/bar_widgets.rs`

| Rust test | Status |
| --- | --- |
| `a_widget_is_located_with_its_neighbours` | ported → `qml/test/barwidgets.test.js` (same name) |
| `it_goes_back_after_the_widget_it_followed` | ported → `qml/test/barwidgets.test.js` (same name) |
| `it_falls_back_to_the_next_widget_then_to_the_index` | ported → `qml/test/barwidgets.test.js` (same name) |
| `a_widget_the_shell_hid_keeps_its_record_whatever_the_shell_answered` | ported → `qml/test/barwidgets.test.js` (same name) |
| `a_shell_that_saves_after_it_answers_is_waited_for` | ported → `qml/test/barwidgets.test.js` (same name) |
| `a_shell_that_never_answers_still_leaves_the_record` | ported → `qml/test/barwidgets.test.js` (same name) |
| `a_widget_the_shell_left_on_the_bar_drops_its_record` | ported → `qml/test/barwidgets.test.js` (same name) |
| `the_record_goes_only_once_the_widget_is_back` | ported → `qml/test/barwidgets.test.js` (same name) |
| `plain_string_entries_are_understood` | ported → `qml/test/barwidgets.test.js` (same name) |
| `omarchys_dock_is_switched_off_and_given_back` | ported → `qml/test/barwidgets.test.js` (same name) |
| `a_dock_the_user_switched_off_is_never_switched_back_on` | ported → `qml/test/barwidgets.test.js` (same name) |
| `an_omarchy_without_a_dock_of_its_own_is_left_alone` | ported → `qml/test/barwidgets.test.js` (same name) |
| `a_shell_that_saves_late_is_waited_for_both_ways` | ported → `qml/test/barwidgets.test.js` (same name) |
| `a_switch_the_shell_never_answered_keeps_its_record` | ported → `qml/test/barwidgets.test.js` (same name) |
| `a_dock_the_user_switched_back_on_drops_the_record` | ported → `qml/test/barwidgets.test.js` (same name) |

### `src/capture.rs`

| Rust test | Status |
| --- | --- |
| `captures_the_focused_window` | not ported: live capture, checked by hand |
| `a_frame_shrinks_to_fit_keeping_its_aspect` | ported → `qml/test/preview.test.js` |
| `a_small_frame_is_never_upscaled` | ported → `qml/test/preview.test.js` |
| `stride_padding_is_skipped` | not ported: Quickshell's ScreencopyView owns the frame buffers |
| `y_inverted_frames_are_flipped_and_xrgb_is_made_opaque` | not ported: Quickshell's ScreencopyView owns the frame buffers |

### `src/config/mod.rs`

| Rust test | Status |
| --- | --- |
| `expands_bare_tilde_as_well_as_tilde_slash` | ported → `qml/test/config.test.js` |
| `an_edit_never_saves_over_a_file_it_could_not_parse` | ported → `qml/test/tomledit.test.js` |
| `an_edit_keeps_the_rest_of_the_file` | ported → `qml/test/tomledit.test.js` |
| `an_edit_keeps_comments_layout_and_unknown_keys` | ported → `qml/test/tomledit.test.js` |
| `an_edit_reaches_into_an_inline_table` | rewritten: an inline `items` table is refused (`an_inline_items_table_is_refused` → `qml/test/tomledit.test.js`) |
| `an_edit_replaces_lists_and_clears_what_was_unset` | ported → `qml/test/tomledit.test.js` |
| `a_first_edit_starts_from_fresh` | ported → `qml/test/tomledit.test.js` |
| `drives_are_shown_unless_turned_off` | ported → `qml/test/config.test.js` |
| `a_hidden_dock_stays_hidden_for_attention_unless_asked` | ported → `qml/test/config.test.js` |
| `urgent_apps_pulse_unless_turned_off` | ported → `qml/test/config.test.js` |

### `src/desktop.rs`

| Rust test | Status |
| --- | --- |
| `a_png_name_on_other_data_is_caught` | not ported: Qt reads the image content (web-app icons draw, checked live) |
| `an_icon_at_a_size_the_theme_does_not_list_is_still_found` | ported → `qml/test/icons.test.js` |
| `scalable_beats_the_largest_bitmap_which_beats_smaller_ones` | ported → `qml/test/icons.test.js` |
| `pixmaps_are_the_last_resort_and_earlier_dirs_win` | ported → `qml/test/icons.test.js` |
| `list_codes_take_every_file_in_one_launch` | ported → `qml/test/desktop.test.js` |
| `single_codes_launch_once_per_file` | ported → `qml/test/desktop.test.js` |
| `spaces_inside_a_file_name_are_kept` | ported → `qml/test/desktop.test.js` |
| `paths_are_quoted_against_the_shell` | ported → `qml/test/desktop.test.js` |
| `other_codes_are_dropped_and_percent_percent_survives` | ported → `qml/test/desktop.test.js` |
| `an_app_that_takes_no_files_refuses_the_drop` | ported → `qml/test/desktop.test.js` |
| `rejects_unsubstituted_startupwmclass_templates` | ported → `qml/test/desktop.test.js` |
| `strips_field_codes_but_keeps_literal_percent` | ported → `qml/test/desktop.test.js` |

### `src/drives.rs`

| Rust test | Status |
| --- | --- |
| `the_device_behind_a_mount_point_is_read_from_mountinfo` | ported → `qml/test/drives.test.js` |
| `of_mounts_stacked_on_one_point_the_last_is_the_one_in_use` | ported → `qml/test/drives.test.js` |
| `a_partition_belongs_to_the_disk_above_it_in_sysfs` | ported → `qml/test/drives.test.js` |
| `removable_drives_and_media_are_kept` | ported → `qml/test/drives.test.js` |
| `internal_disks_are_left_out` | ported → `qml/test/drives.test.js` |
| `phones_and_cameras_are_kept_by_their_gvfs_scheme` | ported → `qml/test/drives.test.js` |
| `driveless_internal_volumes_and_shares_are_left_out` | ported → `qml/test/drives.test.js` |
| `a_second_click_waits_for_the_first` | ported → `qml/test/drives.test.js` |

### `src/hypr/dispatch.rs`

| Rust test | Status |
| --- | --- |
| `a_lua_literal_cannot_be_broken_out_of` | ported → `qml/test/dispatch.test.js` |

### `src/hypr/events.rs`

| Rust test | Status |
| --- | --- |
| `splits_only_on_the_first_comma_so_titles_survive` | not ported: one hyprctl batch snapshot per event burst replaces the event parser |
| `a_config_reload_is_reported` | not ported: one hyprctl batch snapshot per event burst replaces the event parser |
| `focus_moving_to_another_monitor_names_it` | not ported: one hyprctl batch snapshot per event burst replaces the event parser |
| `normalises_addresses_across_both_sources` | ported → `qml/test/dispatch.test.js` |
| `openwindow_keeps_title_commas_but_splits_leading_fields` | not ported: one hyprctl batch snapshot per event burst replaces the event parser |
| `focus_loss_and_unknown_events` | not ported: one hyprctl batch snapshot per event burst replaces the event parser |

### `src/hypr/minimize.rs`

| Rust test | Status |
| --- | --- |
| `the_home_workspace_is_read_from_the_tag` | ported → `qml/test/minimize.test.js` |
| `a_restored_window_is_sent_home_by_a_name_hyprland_accepts` | ported → `qml/test/minimize.test.js` |
| `minimizing_tags_the_window_before_moving_it` | ported → `qml/test/minimize.test.js` |
| `restoring_follows_the_window_home_then_untags_it` | ported → `qml/test/minimize.test.js` |
| `a_minimized_window_dropped_on_a_workspace_goes_there_untagged` | ported → `qml/test/minimize.test.js` |
| `focus_goes_to_the_window_used_last_on_the_same_workspace` | ported → `qml/test/minimize.test.js` |
| `focus_skips_tab_mates_hidden_windows_and_other_minimized_ones` | ported → `qml/test/minimize.test.js` |
| `clients_parse_with_and_without_tags` | ported → `qml/test/snapshot.test.js` |
| `a_grouped_window_knows_its_tab_mates_but_not_itself` | ported → `qml/test/state.test.js` |

### `src/hypr/request.rs`

| Rust test | Status |
| --- | --- |
| `a_long_reply_is_cut_between_characters` | not ported: Quickshell and hyprctl talk to Hyprland |

### `src/integrate.rs`

| Rust test | Status |
| --- | --- |
| `modifier_chords_are_normalised_and_validated` | ported → `qml/test/hotkeys.test.js` |
| `omarchys_number_row_loops_are_recognised` | ported → `qml/test/hotkeys.test.js` |
| `chords_compare_regardless_of_order` | ported → `qml/test/hotkeys.test.js` |
| `our_own_block_is_not_a_conflict_with_itself` | ported → `qml/test/hotkeys.test.js` |
| `the_manifest_version_matches_the_crate` | not ported: installer (no plugin files in the QML plugin) |
| `shell_json_keeps_its_key_order` | not ported: installer (no plugin files in the QML plugin) |
| `the_dock_removes_its_own_plugin_directory` | not ported: installer (no plugin files in the QML plugin) |
| `files_the_dock_did_not_write_are_left_with_their_directory` | not ported: installer (no plugin files in the QML plugin) |
| `an_edited_plugin_file_is_the_users` | not ported: installer (no plugin files in the QML plugin) |
| `a_file_an_earlier_build_wrote_is_recognised_by_its_copy` | not ported: installer (no plugin files in the QML plugin) |
| `install_never_overwrites_an_edited_file` | not ported: installer (no plugin files in the QML plugin) |
| `install_never_writes_into_another_plugin` | not ported: installer (no plugin files in the QML plugin) |
| `install_upgrades_what_a_release_wrote` | not ported: installer (no plugin files in the QML plugin) |
| `an_empty_or_missing_directory_is_installed_into` | not ported: installer (no plugin files in the QML plugin) |
| `the_old_plugin_goes_only_if_it_is_what_1_2_0_wrote` | not ported: installer (no plugin files in the QML plugin) |
| `the_released_files_are_the_releases` | not ported: installer (no plugin files in the QML plugin) |
| `someone_elses_plugin_is_untouched` | not ported: installer (no plugin files in the QML plugin) |
| `a_start_marker_without_its_end_leaves_the_file_alone` | ported → `qml/test/menuext.test.js` |
| `a_block_is_inserted_before_the_closing_brace` | ported → `qml/test/menuext.test.js` |
| `an_existing_entry_gets_a_separating_comma` | ported → `qml/test/menuext.test.js` |
| `a_trailing_comma_is_not_doubled` | ported → `qml/test/menuext.test.js` |
| `an_all_comments_file_needs_no_comma` | ported → `qml/test/menuext.test.js` |
| `reinstalling_replaces_the_block_rather_than_repeating_it` | ported → `qml/test/menuext.test.js` |
| `uninstalling_restores_what_the_user_had` | ported → `qml/test/menuext.test.js` |
| `removing_from_a_file_we_never_touched_changes_nothing` | ported → `qml/test/menuext.test.js` |
| `a_file_with_no_object_is_left_alone` | ported → `qml/test/menuext.test.js` |
| `the_generated_menu_block_carries_both_markers` | ported → `qml/test/menuext.test.js` |
| `apps_in_the_menu_lists_the_apps_itself` | ported → `qml/test/menuext.test.js` |
| `the_apps_shortcut_opens_omarchys_grid_or_else_the_menus_list` | ported → `qml/test/hotkeys.test.js` |
| `the_keys_block_binds_the_apps_shortcut` | ported → `qml/test/hotkeys.test.js` |
| `restart_starts_the_dock_only_once_the_old_one_is_gone` | ported (reshaped, with the berth guard) → `qml/test/menuext.test.js` `restart_does_nothing_without_a_running_berth` |
| `comments_do_not_count_as_content_when_deciding_on_a_comma` | ported → `qml/test/menuext.test.js` |
| `a_url_in_a_description_does_not_break_the_comma` | ported → `qml/test/menuext.test.js` |
| `a_file_that_cannot_be_read_is_never_replaced` | ported → `qml/test/replace.test.js` (`read_refuses_a_file_that_is_not_utf8`) and `integration.test.js` (`status_reports_each_state`, unreadable) |
| `a_blur_block_already_up_to_date_is_left_as_it_is` | not ported: blur writes no file in the QML dock (5c) |
| `a_blur_block_already_there_counts_as_opted_in` | not ported: blur writes no file in the QML dock (5c) |
| `a_missing_menu_file_is_created` | ported → `qml/test/menuext.test.js` |
| `a_brace_in_a_trailing_comment_is_not_the_closing_one` | ported → `qml/test/menuext.test.js` |
| `a_symlinked_plugin_directory_is_left_alone` | not ported: installer (no plugin files in the QML plugin) |
| `a_dangling_symlink_is_present` | not ported: installer (no plugin files in the QML plugin) |
| `a_rollback_only_undoes_what_is_still_ours` | ported → `qml/test/integration.test.js` (real `bin/replace`, stub `hyprctl`) |

### `src/ipc_ctl.rs`

| Rust test | Status |
| --- | --- |
| `only_a_dock_from_before_the_rename_is_replaced` | not ported: the shell owns the socket, so there is no takeover |
| `a_process_that_is_gone_or_a_zombie_has_exited` | not ported: the shell owns the socket, so there is no takeover |
| `activate_is_one_based_on_the_wire` | ported → `qml/test/ipc.test.js` |
| `rejects_unknown_and_malformed` | ported → `qml/test/ipc.test.js` |
| `accepts_the_simple_verbs` | ported → `qml/test/ipc.test.js` |
| `minimize_and_restore_are_verbs` | ported → `qml/test/ipc.test.js` |

### `src/media.rs`

| Rust test | Status |
| --- | --- |
| `a_player_belongs_to_the_icon_it_names` | ported → `qml/test/media.test.js` |
| `a_player_without_a_desktop_entry_matches_by_bus_name` | ported → `qml/test/media.test.js` |
| `progress_is_clamped_and_unknown_without_a_length` | ported → `qml/test/media.test.js` |

### `src/notices.rs`

| Rust test | Status |
| --- | --- |
| `a_chromium_notification_names_its_site_by_link` | ported → `qml/test/notices.test.js` |
| `a_chromium_notification_names_its_site_by_bare_host_or_kde_hint` | ported → `qml/test/notices.test.js` |
| `a_link_quoted_with_a_character_of_several_bytes_is_read` | ported → `qml/test/notices.test.js` |
| `a_first_line_that_looks_like_a_host_means_nothing_from_a_non_browser` | ported → `qml/test/notices.test.js` |
| `badges_are_off_unless_asked_for` | ported → `qml/test/config.test.js` |
| `watching_stops_when_badges_are_turned_off` | not ported: the QML dock ties the monitor process to the setting (`noticeMonitor.running`), with no channel to test |
| `updates_and_transient_notifications_are_not_counted` | ported → `qml/test/notices.test.js` |

### `src/omarchy.rs`

| Rust test | Status |
| --- | --- |
| `every_surface_has_a_label_and_is_offered` | ported → `qml/test/omarchy.test.js` |

### `src/runtime.rs`

| Rust test | Status |
| --- | --- |
| `minimizing_remembers_where_the_window_was` | ported → `qml/test/commands.test.js` |
| `a_group_goes_and_comes_back_tagged_as_one` | ported → `qml/test/commands.test.js` |
| `opening_a_minimized_window_restores_it_and_any_other_is_focused` | ported → `qml/test/commands.test.js` |
| `sending_a_window_home_puts_it_back_where_it_came_from` | ported → `qml/test/commands.test.js` |

### `src/safe_write.rs`

| Rust test | Status |
| --- | --- |
| `replaces_contents_and_keeps_the_mode` | ported → `qml/test/replace.test.js` |
| `a_symlink_stays_a_symlink` | ported → `qml/test/replace.test.js` |
| `a_failed_write_leaves_the_old_file` | ported → `qml/test/replace.test.js` |

### `src/stacks.rs`

| Rust test | Status |
| --- | --- |
| `downloads_in_progress_are_counted_by_their_browsers_suffix` | ported → `qml/test/stacks.test.js` |
| `recent_lists_newest_first_and_skips_dotfiles` | ported → `qml/test/stacks.test.js` |
| `deleting_from_the_trash_takes_the_record_and_nothing_outside` | ported → `qml/test/trash.test.js` |
| `only_entries_with_a_trash_record_are_deleted` | ported → `qml/test/trash.test.js` |
| `a_trashed_symlink_goes_but_not_what_it_points_at` | ported → `qml/test/trash.test.js` |
| `a_linked_trash_directory_is_not_deleted_from` | ported → `qml/test/trash.test.js` |
| `a_missing_directory_is_empty_rather_than_an_error` | ported → `qml/test/stacks.test.js` |

### `src/state/drive.rs`

| Rust test | Status |
| --- | --- |
| `a_phone_or_camera_is_known_by_its_icon_names` | ported → `qml/test/drives.test.js` |
| `a_drive_is_known_by_its_own_icons_and_whether_its_media_comes_out` | ported → `qml/test/drives.test.js` |
| `every_kind_has_its_own_glyph` | ported → `qml/test/drives.test.js` |
| `an_sd_card_without_its_own_icon_looks_like_a_disk` | ported → `qml/test/drives.test.js` |
| `other_kinds_try_their_gio_icons_first` | ported → `qml/test/drives.test.js` |
| `partitions_on_one_device_make_one_drive` | ported → `qml/test/drives.test.js` |
| `a_phone_is_a_device_of_its_own` | ported → `qml/test/drives.test.js` |
| `unmounting_is_offered_only_when_something_is_mounted` | ported → `qml/test/drives.test.js` |
| `a_partition_does_not_decide_what_its_drive_is` | ported → `qml/test/drives.test.js` |
| `the_icon_is_the_first_the_theme_can_draw` | ported → `qml/test/drives.test.js` |

### `src/state/matcher.rs`

| Rust test | Status |
| --- | --- |
| `a_port_is_not_part_of_the_web_app_class` | ported → `qml/test/matcher.test.js` |
| `login_query_and_fragment_are_ignored_too` | ported → `qml/test/matcher.test.js` |
| `an_ipv6_host_keeps_its_brackets` | ported → `qml/test/matcher.test.js` |
| `a_pin_falls_back_to_the_declared_window_class` | ported → `qml/test/matcher.test.js` |
| `a_desktop_id_still_wins_over_a_class` | ported → `qml/test/matcher.test.js` |
| `an_id_is_found_whatever_its_case_and_the_first_of_a_kind_wins` | ported → `qml/test/matcher.test.js` |
| `a_pin_never_binds_through_a_partial_name` | ported → `qml/test/matcher.test.js` |
| `a_web_app_class_round_trips_back_to_its_url` | ported → `qml/test/matcher.test.js` |
| `a_nested_path_survives_the_round_trip` | ported → `qml/test/matcher.test.js` |
| `a_bare_host_web_app_has_no_path` | ported → `qml/test/matcher.test.js` |
| `an_ordinary_window_class_is_not_mistaken_for_a_web_app` | ported → `qml/test/matcher.test.js` |
| `a_webapp_command_quotes_its_arguments` | ported → `qml/test/matcher.test.js` |
| `derives_chromium_class_from_omarchy_webapp_exec` | ported → `qml/test/matcher.test.js` |
| `matches_the_live_class_observed_from_hyprland` | ported → `qml/test/matcher.test.js` |
| `a_bogus_startupwmclass_does_not_shadow_the_id_fallback` | ported → `qml/test/matcher.test.js` |
| `ignores_non_webapp_execs` | ported → `qml/test/matcher.test.js` |

### `src/state/mod.rs`

| Rust test | Status |
| --- | --- |
| `clicking_the_focused_app_minimizes_its_focused_window` | ported → `qml/test/state.test.js` |
| `clicking_from_elsewhere_focuses_the_first_window_on_screen` | ported → `qml/test/state.test.js` |
| `an_app_with_every_window_minimized_restores_the_last_one_minimized` | ported → `qml/test/state.test.js` |
| `a_focused_window_that_is_minimized_is_not_minimized_again` | ported → `qml/test/state.test.js` |
| `a_stale_focus_does_not_minimize_anything` | ported → `qml/test/state.test.js` |
| `a_drop_sends_a_window_on_screen_before_a_minimized_one` | ported → `qml/test/state.test.js` |
| `a_drop_on_an_app_with_everything_minimized_takes_the_last_one` | ported → `qml/test/state.test.js` |
| `a_pinned_entry_drags_by_its_place_and_a_running_app_by_its_id` | ported → `qml/test/state.test.js` |
| `a_drop_finds_the_dragged_item_again` | ported → `qml/test/state.test.js` |
| `nothing_running_launches` | ported → `qml/test/state.test.js` |
| `an_empty_workspace_really_clears_focus` | ported → `qml/test/state.test.js` |
| `urgency_from_the_focused_window_is_refused_and_repeats_are_accepted` | ported → `qml/test/state.test.js` |
| `a_window_asking_for_attention_as_it_opens_does_not_count` | ported → `qml/test/state.test.js` |
| `a_window_that_opens_behind_and_asks_for_attention_counts_once_seen` | ported → `qml/test/state.test.js` |
| `a_minimized_window_focused_from_outside_is_recalled_once` | ported → `qml/test/state.test.js` |
| `a_window_that_went_home_can_be_recalled_on_its_next_trip` | ported → `qml/test/state.test.js` |
| `focus_handed_back_to_a_window_that_never_lost_it_leaves_it_minimized` | ported → `qml/test/state.test.js` |
| `only_where_focus_lands_is_recalled_not_where_it_passed` | ported → `qml/test/state.test.js` |
| `a_focused_window_on_screen_is_not_recalled` | ported → `qml/test/state.test.js` |
| `every_minimized_window_is_listed_once_per_tab_group` | ported → `qml/test/state.test.js` |
| `the_window_minimized_last_is_the_most_recently_focused_one` | ported → `qml/test/state.test.js` |
| `an_app_with_only_minimized_windows_stays_in_the_dock` | ported → `qml/test/state.test.js` |
| `a_minimized_app_keeps_its_icon_when_running_apps_are_hidden` | ported → `qml/test/state.test.js` |
| `running_apps_are_fenced_off_from_pinned_ones` | ported → `qml/test/state.test.js` |
| `no_divider_when_there_is_nothing_to_divide` | ported → `qml/test/state.test.js` |
| `user_separators_are_placed_but_never_left_dangling` | ported → `qml/test/state.test.js` |
| `launcher_leads_and_trash_trails_behind_a_divider` | ported → `qml/test/layout.test.js` |
| `adjacent_dividers_collapse_into_one` | ported → `qml/test/state.test.js` |
| `a_dock_of_only_separators_collapses_rather_than_looping` | ported → `qml/test/state.test.js` |
| `drives_sit_between_the_folders_and_trash` | ported → `qml/test/layout.test.js` |
| `a_drives_only_tail_gets_its_divider` | ported → `qml/test/layout.test.js` |
| `drives_are_hidden_when_turned_off` | ported → `qml/test/layout.test.js` |
| `drives_take_no_hotkey_number` | ported → `qml/test/layout.test.js` |
| `app_numbering_skips_the_docks_furniture` | ported → `qml/test/state.test.js` |
| `the_first_five_always_have_a_tile_like_the_bar` | ported → `qml/test/state.test.js` |
| `workspaces_past_the_fixed_row_join_it_in_order` | ported → `qml/test/state.test.js` |
| `workspace_ten_is_labelled_zero_like_its_key` | ported → `qml/test/state.test.js` |
| `hiding_empty_workspaces_hides_the_fixed_row_too` | ported → `qml/test/state.test.js` |
| `workspace_tiles_carry_the_windows_on_them` | ported → `qml/test/state.test.js` |
| `tiles_are_ordered_by_id_not_by_creation` | ported → `qml/test/state.test.js` |
| `empty_workspaces_can_be_hidden_but_the_current_one_never_is` | ported → `qml/test/state.test.js` |
| `special_workspaces_never_get_a_tile_of_their_own` | ported → `qml/test/state.test.js` |
| `the_scratchpad_tile_counts_what_is_stashed_in_it` | ported → `qml/test/state.test.js` (the counting rule; the tile is covered by the QML-only `the_scratchpad_tile_follows_the_strip_with_what_is_stashed`) |
| `the_scratchpad_tile_does_not_count_minimized_windows` | ported → `qml/test/state.test.js` |
| `a_workspace_tile_has_no_running_dot` | ported → `qml/test/state.test.js` |
| `a_tile_key_round_trips_to_its_workspace_name` | ported → `qml/test/state.test.js` |
| `fullscreen_counts_only_on_a_visible_workspace` | ported → `qml/test/state.test.js` |
| `the_screensaver_is_recognised_by_its_class` | ported → `qml/test/state.test.js` |
| `a_dropped_app_is_pinned_where_it_lands` | ported → `qml/test/state.test.js` |
| `pinning_an_app_that_is_already_pinned_moves_it_instead_of_doubling_it` | ported → `qml/test/state.test.js` |
| `reordering_inserts_rather_than_swapping` | ported → `qml/test/state.test.js` |
| `moving_clamps_at_the_ends_instead_of_wrapping` | ported → `qml/test/state.test.js` |
| `only_user_placed_separators_carry_an_editable_index` | ported → `qml/test/state.test.js` |
| `a_moved_separator_is_still_matched_to_its_own_widget` | ported → `qml/test/state.test.js` |
| `each_separator_claims_a_distinct_slot` | ported → `qml/test/state.test.js` |
| `a_user_separator_never_matches_an_automatic_divider` | ported → `qml/test/state.test.js` |
| `a_changed_item_set_falls_back_to_a_rebuild` | ported → `qml/test/state.test.js` |
| `the_permutation_maps_new_positions_back_to_old_ones` | ported → `qml/test/state.test.js` |
| `a_site_notification_badges_its_web_app_not_the_browser` | ported → `qml/test/state.test.js` |
| `neighbouring_sites_keep_their_own_badges` | ported → `qml/test/state.test.js` |
| `a_site_with_no_web_app_badges_the_browser` | ported → `qml/test/state.test.js` |
| `an_app_is_found_by_desktop_id_then_by_name` | ported → `qml/test/state.test.js` |
| `counts_grow_until_the_app_is_looked_at` | ported → `qml/test/state.test.js` |
| `middle_click_prefers_the_entrys_new_window_action` | ported → `qml/test/state.test.js` |
| `middle_click_otherwise_launches_again` | ported → `qml/test/state.test.js` |
| `only_an_omarchy_web_app_with_a_launcher_can_be_removed` | ported → `qml/test/state.test.js` |
| `the_removal_command_quotes_the_name` | ported → `qml/test/state.test.js` |
| `middle_click_means_nothing_on_furniture` | ported → `qml/test/state.test.js` |
| `an_unread_count_takes_the_badge_over_the_window_count` | ported → `qml/test/state.test.js` |
| `a_stop_button_sits_beside_the_launcher_only_while_recording` | ported → `qml/test/layout.test.js` |

### `src/theme/css.rs`

| Rust test | Status |
| --- | --- |
| `a_gradient_border_is_painted_as_rounded_backgrounds` | not ported: Border.qml draws gradient borders |
| `a_gradient_flattens_where_there_is_no_fill_to_cover_it` | not ported: Border.qml draws gradient borders |
| `the_panel_border_is_as_thick_as_the_windows_border` | ported → `qml/test/theme.test.js` |
| `the_preview_strip_is_drawn_as_a_popup_not_a_menu` | ported → `qml/test/theme.test.js` |
| `a_glass_panel_keeps_its_hairline` | ported → `qml/test/theme.test.js` |
| `a_zero_width_or_transparent_border_is_omitted_entirely` | ported → `qml/test/theme.test.js` |
| `a_sub_pixel_border_is_still_drawn` | ported → `qml/test/theme.test.js` |
| `the_omarchy_style_takes_its_opacity_from_the_theme_not_the_config` | ported → `qml/test/theme.test.js` |
| `the_omarchy_style_has_no_drop_shadow` | ported → `qml/test/theme.test.js` |
| `hover_and_selected_fills_come_from_the_control_tokens` | ported → `qml/test/theme.test.js` |
| `the_shell_scale_drives_the_type_and_spacing_of_dock_surfaces` | ported → `qml/test/theme.test.js` |
| `an_explicit_radius_overrides_both_styles` | ported → `qml/test/theme.test.js` |

### `src/theme/mod.rs`

| Rust test | Status |
| --- | --- |
| `a_colour_with_odd_spacing_is_read_without_panicking` | not ported: qs.Commons Color reads colors.toml |

### `src/theme/shell.rs`

| Rust test | Status |
| --- | --- |
| `a_border_reference_resolves_through_the_hyprland_block` | not ported: qs.Commons Style/Color parse shell.toml |
| `an_unresolvable_reference_keeps_the_fallback` | not ported: qs.Commons Style/Color parse shell.toml |
| `a_flat_border_colour_parses_as_a_single_stop` | not ported: qs.Commons Style/Color parse shell.toml |
| `missing_sections_fall_back_per_key` | not ported: qs.Commons Style/Color parse shell.toml |
| `hover_border_width_defaults_to_the_normal_width` | not ported: qs.Commons Style/Color parse shell.toml |
| `the_scale_folds_the_font_size_in_the_way_the_shell_does` | not ported: qs.Commons Style/Color parse shell.toml |
| `a_pinned_token_overrides_the_scale_but_still_scales` | not ported: qs.Commons Style/Color parse shell.toml |
| `a_gradient_flattens_to_its_average_rather_than_an_endpoint` | not ported: qs.Commons Style/Color parse shell.toml |

### `src/tray.rs`

| Rust test | Status |
| --- | --- |
| `a_service_with_a_path_splits_at_the_first_slash` | not ported: Quickshell owns D-Bus addressing |
| `a_bare_bus_name_gets_the_conventional_path` | not ported: Quickshell owns D-Bus addressing |
| `the_label_prefers_the_title_but_falls_back_to_the_id` | ported → `qml/test/state.test.js` |
| `only_needs_attention_counts_as_urgent` | ported → `qml/test/state.test.js` |

### `src/ui/dock.rs`

| Rust test | Status |
| --- | --- |
| `a_pin_dropped_anywhere_goes_where_it_lands_or_last` | ported → `qml/test/dragdrop.test.js` |
| `a_running_app_is_pinned_only_when_dropped_at_the_pins` | ported → `qml/test/dragdrop.test.js` |
| `new_icons_wait_until_nothing_holds_the_dock` | ported → `qml/test/slide.test.js` |
| `a_reserving_dock_takes_input_only_where_its_panel_reaches` | ported → `qml/test/slide.test.js` |
| `only_the_docks_own_stretch_of_the_screen_edge_takes_input` | ported → `qml/test/slide.test.js` |
| `a_hidden_dock_keeps_its_sliver_and_peeks` | ported → `qml/test/slide.test.js` |
| `away_leaves_the_screen_whatever_the_pointer_does` | ported → `qml/test/slide.test.js` |
| `scrolling_steps_through_the_strip_and_wraps` | ported → `qml/test/wheel.test.js` |
| `scrolling_from_off_the_strip_starts_at_an_end` | ported → `qml/test/wheel.test.js` |
| `less_than_a_step_does_nothing` | ported → `qml/test/wheel.test.js` |
| `a_pulse_starts_full_so_the_click_is_acknowledged_at_once` | ported → `qml/test/pulse.test.js` |
| `a_pulse_dims_to_its_floor_mid_breath_and_comes_back` | ported → `qml/test/pulse.test.js` |
| `an_attention_pulse_starts_and_ends_dark` | ported → `qml/test/pulse.test.js` |
| `an_attention_pulse_breathes_three_times` | ported → `qml/test/pulse.test.js` |
| `an_attention_pulse_never_leaves_its_range` | ported → `qml/test/pulse.test.js` |
| `a_pulse_never_leaves_its_range` | ported → `qml/test/pulse.test.js` |

### `src/ui/geometry.rs`

| Rust test | Status |
| --- | --- |
| `room_at_the_ends_moves_everything_along_and_comes_off_again` | ported → `qml/test/geometry.test.js` |
| `the_panel_reaches_its_offset_and_depth_out_from_the_screen_edge` | ported → `qml/test/geometry.test.js` |

### `src/ui/glide.rs`

| Rust test | Status |
| --- | --- |
| `icons_make_room_for_a_new_one_from_where_they_were` | ported → `qml/test/glide.test.js` |
| `a_shrinking_dock_keeps_its_length_until_the_glide_is_over` | ported → `qml/test/glide.test.js` |
| `the_room_a_shrinking_dock_keeps_is_whole_pixels` | ported → `qml/test/glide.test.js` |
| `icons_shrinking_to_fit_start_at_the_size_they_were` | ported → `qml/test/glide.test.js` |
| `dividers_sharing_a_key_pair_up_in_order` | ported → `qml/test/glide.test.js` |
| `the_panel_keeps_its_distance_from_the_screen_edge` | ported → `qml/test/glide.test.js` |
| `the_panel_eases_between_two_rectangles` | ported → `qml/test/glide.test.js` |

### `src/ui/mod.rs`

| Rust test | Status |
| --- | --- |
| `a_large_icon_is_shrunk_by_averaging_and_a_small_one_kept` | not ported: Qt scales icons (Image sourceSize/mipmap) |
## QML-only tests

Tests with no Rust twin, for what the QML engine does differently:

- `a_bad_config_reports_its_line`
- `a_batch_reply_splits_into_its_values`
- `a_bracket_line_inside_another_array_is_not_a_table`
- `a_changed_item_set_glides`
- `a_chosen_icon_theme_is_searched_first`
- `a_chunk_escapes_every_string`
- `a_class_pinned_web_app_gets_its_sites_badge`
- `a_click_becomes_the_command_it_means`
- `a_click_hides_at_once`
- `a_client_takes_hyprctls_fields`
- `a_client_without_its_optional_fields_gets_their_defaults`
- `a_close_dispatch_names_the_window`
- `a_command_pin_becomes_its_tile`
- `a_command_without_a_glyph_gets_the_generic_one`
- `a_desktop_file_parses_like_the_rust_dock`
- `a_disabled_folder_has_no_item`
- `a_dock_keeps_out_of_other_panels_zones_and_reserves_only_when_asked`
- `a_dotted_items_key_is_refused`
- `a_drive_tile_carries_its_partitions`
- `a_drop_on_a_workspace_sends_or_unparks_the_dragged_apps_window`
- `a_failed_restore_keeps_the_home_tag`
- `a_failing_monitor_backs_off_and_recovers`
- `a_file_without_a_final_newline_keeps_the_rest`
- `a_finished_job_frees_the_queue_for_the_next`
- `a_float_setting_takes_a_whole_number`
- `a_focus_dispatch_targets_the_normalised_address`
- `a_folder_path_has_its_tilde_expanded`
- `a_fullscreen_window_hides_the_dock_even_in_never_mode`
- `a_glide_never_counts_the_zoom_twice`
- `a_hidden_dock_slides_all_but_its_trigger_strip`
- `a_hidden_partition_is_tied_to_its_stick`
- `a_hostile_file_name_survives_both_quoting_layers`
- `a_late_result_for_an_abandoned_job_is_ignored`
- `a_launch_pulse_on_a_closed_app_waits_for_its_window`
- `a_launch_pulse_on_a_running_app_breathes_once`
- `a_launch_takes_the_plate_over_from_attention`
- `a_link_inside_a_trashed_directory_keeps_its_target`
- `a_listing_parses_names_types_and_times`
- `a_literal_percent_before_f_is_not_a_file_code`
- `a_long_frame_is_clamped`
- `a_menu_of_only_separators_is_empty`
- `a_menu_only_tray_item_opens_its_menu_on_click`
- `a_minimize_chunk_tags_the_whole_group_then_moves_only_the_window`
- `a_minimized_window_offers_restore_and_cannot_move`
- `a_missing_file_gives_the_defaults_and_writes_nothing`
- `a_monitor_and_a_workspace_take_hyprctls_fields`
- `a_mounted_phones_local_path_is_read_from_gio_info`
- `a_move_dispatch_carries_workspace_and_follow`
- `a_multiline_commented_array_is_replaced_whole`
- `a_named_workspace_with_a_negative_id_gets_its_tile`
- `a_notice_with_no_target_counts_nothing`
- `a_path_climbing_out_of_files_is_refused`
- `a_paused_ring_is_half_bright`
- `a_pinned_app_claims_its_windows_and_counts_them`
- `a_player_that_changed_is_a_change`
- `a_probe_splits_into_its_four_sections`
- `a_record_is_read_only_to_64_kib`
- `a_record_whose_item_is_gone_is_cleared`
- `a_recording_hides_the_dock_unless_turned_off`
- `a_relative_path_is_refused`
- `a_repeat_request_does_not_restart_attention`
- `a_replacement_dollar_in_a_name_is_not_a_pattern`
- `a_restore_chunk_never_untags`
- `a_restore_without_a_home_has_nothing_to_untag`
- `a_reversed_touchpad_scroll_cancels_its_remainder`
- `a_ring_without_a_length_is_full`
- `a_running_app_lists_its_windows_actions_and_quit`
- `a_scan_keeps_the_first_directory_per_id_and_sorts`
- `a_separator_slot_is_narrow_and_hit_tests_by_its_own_extent`
- `a_single_partition_drive_opens_with_open`
- `a_snapshot_reads_clients_monitors_workspaces_and_focus`
- `a_stale_hash_writes_nothing`
- `a_stale_timer_does_nothing`
- `a_stop_click_runs_the_stop_command`
- `a_stopped_job_without_exit_still_finishes`
- `a_stray_strip_enter_or_leave_never_unbalances_the_holds`
- `a_submenu_starts_with_its_back_row`
- `a_symlinked_record_is_not_a_record`
- `a_tag_dispatch_carries_the_signed_tag`
- `a_thumbnail_is_62_percent_as_tall_as_it_is_wide`
- `a_thumbnail_is_never_zero_sized`
- `a_tile_falls_back_to_the_app_label_and_names_its_workspace`
- `a_top_docks_input_band_never_runs_past_its_surface`
- `a_touchpad_gesture_counts_pixels_from_the_angle`
- `a_tray_item_with_no_title_or_id_gets_an_empty_label`
- `a_tray_item_without_an_icon_gets_the_gear_glyph`
- `a_truncated_batch_reply_is_refused`
- `a_user_separator_drags_by_its_place`
- `a_vertical_strip_swaps_its_sizes`
- `a_webapp_pin_without_an_entry_keeps_its_url_and_browser_icon`
- `a_wheel_notch_is_one_step`
- `a_wheel_notch_with_a_pixel_delta_is_still_one_step`
- `a_window_with_no_entry_still_shows_by_its_class`
- `a_workspace_focus_dispatch_escapes_its_name`
- `a_wrong_type_fails_the_whole_parse`
- `actions_without_a_command_are_skipped`
- `all_four_positions_put_the_panel_against_their_edge`
- `an_absolute_icon_path_is_tried_first`
- `an_attention_pulse_ends_after_three_and_a_half_seconds`
- `an_empty_name_has_no_candidates`
- `an_empty_strip_adds_no_divider`
- `an_engine_file_loads_with_its_imports`
- `an_entry_takes_quickshells_fields`
- `an_entry_without_a_name_is_dropped_like_the_scan`
- `an_eval_runs_through_hyprctl_eval`
- `an_exec_dispatch_escapes_its_command`
- `an_inline_items_table_is_refused`
- `an_item_with_nothing_to_offer_has_no_menu`
- `an_items_pinned_table_is_refused`
- `an_items_table_is_appended_when_missing`
- `an_open_minimized_workspace_must_be_closed_before_a_restore`
- `an_unknown_command_pin_is_skipped_without_moving_the_others`
- `an_unknown_monitor_falls_back_to_the_focused_one`
- `an_unreported_toplevel_is_skipped`
- `another_key_takes_the_arming_over`
- `arming_times_out_after_four_seconds`
- `attention_goes_to_the_app_not_a_tile`
- `badge_text_contrasts_with_the_urgent_colour`
- `badges_show_only_while_the_setting_is_on`
- `browser_names_match_by_prefix_and_spaces`
- `check_and_radio_states_carry_over`
- `damping_follows_the_ratio_as_the_rust_dock_computes_it`
- `disabled_entries_stay_but_are_marked`
- `drop_targets_are_apps_that_take_files_and_the_trash`
- `each_tile_kind_clicks_as_rust_does`
- `eject_is_offered_over_unmount_and_neither_when_nothing_applies`
- `entries_are_sorted_by_id_like_the_scan`
- `entries_become_rows_in_order`
- `entries_without_a_time_go_last_by_name`
- `enum_values_are_lowercase_like_the_file`
- `file_urls_become_paths_and_others_are_skipped`
- `fitted_keeps_the_edge_offset_free_at_both_ends`
- `fitting_leaves_the_given_config_untouched`
- `focusing_in_place_moves_the_cursor_back_in_one_chunk`
- `folder_glyphs_follow_the_basename_then_home`
- `folder_keys_ignore_trailing_slashes`
- `gio_errors_lose_their_prefix_and_cancellations_are_quiet`
- `gio_mount_output_yields_drives_volumes_and_mounts`
- `glyphs_follow_glyph_ui`
- `glyphs_scale_with_the_icon`
- `headings_count_what_is_shown`
- `headroom_leaves_room_for_the_zoom_and_the_label`
- `hidden_counts_as_no_display_and_a_nameless_file_is_no_entry`
- `hover_waits_before_showing`
- `intelligent_mode_hides_only_the_dock_the_focused_window_covers`
- `it_refuses_to_run_as_root`
- `it_refuses_without_a_home`
- `items_take_their_element_defaults`
- `labels_and_paths_with_spaces_survive_parsing`
- `leaving_lingers_then_hides`
- `menus_open_away_from_the_edge`
- `middle_and_right_clicks_by_kind`
- `minimized_is_closed_only_where_a_monitor_shows_it`
- `moving_to_another_app_while_shown_switches_at_once`
- `no_icon_theme_means_no_themed_candidates`
- `no_pin_row_on_tiles_that_cannot_be_pinned`
- `no_pulse_when_urgent_pulse_is_off`
- `none_creates_the_file_and_its_folder`
- `none_with_an_existing_file_writes_nothing`
- `nothing_is_left_beside_the_file`
- `now_playing_alone_leaves_no_trailing_separator`
- `now_playing_reads_title_artist_or_identity`
- `odd_names_are_names_not_options`
- `odd_record_names_never_reach_the_files_directory`
- `one_window_says_window_and_quit`
- `only_a_running_app_previews`
- `only_advertised_actions_are_kept_in_their_declared_order`
- `only_removable_volumes_are_kept`
- `only_the_downloads_folder_counts_downloads`
- `parse_notify_ignores_everything_else`
- `parse_notify_keeps_only_three_fields`
- `parse_notify_reads_hints_by_type`
- `parse_read_splits_the_hash_from_the_text`
- `passive_items_hide_unless_shown`
- `pin_row_says_keep_or_remove`
- `pin_slots_take_only_items_with_a_place_in_the_pinned_list`
- `pinned_goes_into_items_before_the_next_table`
- `pinned_is_added_to_an_existing_items_table`
- `pins_with_quotes_and_unicode_round_trip`
- `plan_refuses_with_the_editor_reason`
- `plan_skips_when_nothing_changes`
- `plan_starts_from_an_empty_list_without_a_file`
- `plan_writes_the_edited_text_with_the_hash_it_read`
- `plates_and_badges_round_less_than_the_panel_but_never_square`
- `players_attach_only_to_apps_and_only_when_asked`
- `read_of_a_missing_file_prints_none`
- `read_of_an_unreadable_file_fails`
- `read_prints_the_hash_then_the_bytes`
- `recording_follows_the_status_exit_code`
- `remove_pin_ignores_an_index_out_of_range`
- `render_pinned_matches_the_rust_layout`
- `reorder_and_pin_at_return_a_new_list_or_null`
- `repeated_tray_ids_get_distinct_keys`
- `reveal_only_when_asked_and_quiet`
- `right_click_on_a_command_or_user_separator_opens_its_menu`
- `rings_scale_with_the_icon`
- `root_is_refused`
- `same_site_ignores_www_and_trailing_dots_and_aliases_are_loose_only`
- `scaling_the_geometry_scales_every_size_and_the_lift`
- `scrolling_up_is_negative`
- `separator_menu_has_one_row`
- `separators_collapse`
- `separators_never_lead_trail_or_double`
- `set_pinned_appends_and_removes_every_copy`
- `settling_snaps_onto_the_target`
- `several_partitions_are_named_and_marked_mounted`
- `shift_targets_open_a_gap_at_the_insertion_point`
- `stack_rows_for_a_folder_and_for_the_trash`
- `stacks_and_drives_click_as_rust_does`
- `sync_ops_turn_old_keys_into_new_keys`
- `the_automatic_spacing_follows_the_zoom`
- `the_controls_row_carries_what_the_player_can_do`
- `the_current_workspace_is_not_a_move_target`
- `the_default_spring_settles_without_ringing`
- `the_defaults_match_the_rust_dock`
- `the_dock_rect_sits_on_its_edge_in_logical_pixels`
- `the_download_dir_is_read_like_xdg_user_dirs`
- `the_first_click_arms_and_the_second_fires`
- `the_first_player_by_bus_name_wins`
- `the_gap_and_spring_constants_are_the_rust_ones`
- `the_indicator_sits_against_the_screen_edge_side_of_the_panel`
- `the_launcher_item_carries_its_command_and_glyph`
- `the_launcher_leads_the_dock`
- `the_launcher_runs_the_omarchy_menu_by_default`
- `the_menu_leads_with_now_playing`
- `the_menu_takes_the_shells_spacing_with_floors`
- `the_move_panel_never_covers_the_dock`
- `the_move_panel_opens_beside_the_menu_on_the_side_with_room`
- `the_omarchy_radius_mirrors_hyprlands_rounding`
- `the_pointer_in_the_strip_keeps_it_and_holds_the_dock`
- `the_probe_script_prints_its_sections`
- `the_reparse_guard_refuses_a_change_elsewhere`
- `the_same_items_refresh_in_place_without_a_glide`
- `the_scratchpad_row_is_off_on_the_scratchpad`
- `the_scratchpad_tile_follows_the_strip_with_what_is_stashed`
- `the_scratchpad_tile_names_the_special_workspace`
- `the_scratchpad_tile_stands_alone_behind_its_divider`
- `the_screensaver_sends_the_dock_away_whatever_the_mode`
- `the_shell_scale_scales_the_configured_sizes`
- `the_slide_spring_takes_about_slide_ms_and_never_wobbles`
- `the_spinner_turns_once_per_period`
- `the_stop_button_leads_when_the_launcher_is_off`
- `the_strip_never_leaves_the_span`
- `the_strip_sits_between_the_launcher_and_the_apps`
- `the_trash_heading_has_no_count`
- `the_trash_icon_follows_whether_it_is_empty`
- `the_trash_notice_counts_and_explains_what_was_left`
- `the_tray_comes_before_the_folders`
- `the_tray_opens_the_tail_behind_a_divider`
- `the_tray_shows_only_when_enabled`
- `tiles_are_capped_at_eight`
- `toggling_a_special_workspace_drops_the_prefix`
- `toml_reads_strings_numbers_bools_and_multiline_arrays`
- `toml_reads_tables_arrays_of_tables_and_inline_tables`
- `toml_rejects_a_key_given_twice`
- `toml_rejects_unsupported_syntax_with_its_line`
- `touchpad_pixels_add_up_to_a_step`
- `trailing_slashes_are_stripped_but_the_root_stays`
- `two_edits_run_one_after_the_other`
- `unchanged_keys_need_no_ops`
- `unknown_keys_are_ignored`
- `unread_counts_never_land_on_furniture`
- `url_host_strips_login_port_and_path`
- `usable_span_leaves_out_what_hyprland_reserves`
- `user_icon_paths_come_before_pixmaps`
- `webapp_row_follows_the_pin_row`
- `workspace_tiles_round_their_corners_less_than_the_dock`
- `a_block_with_an_unlisted_chord_is_ours_after_update`
- `a_file_without_a_final_newline_gets_the_block_inside`
- `a_second_edit_while_one_runs_is_refused`
- `a_taken_chord_is_refused_before_anything_is_written`
- `an_error_that_was_already_there_is_not_new`
- `an_unreadable_scan_is_a_refusal`
- `button_rules_follow_the_state`
- `chord_of_reads_any_valid_chord`
- `config_errors_are_the_non_empty_lines_that_are_not_no_errors`
- `each_dock_key_tries_the_rust_dock_then_the_qml_dock`
- `empty_stdin_is_refused`
- `every_menu_command_names_a_dock_verb`
- `exact_length_is_accepted_counting_bytes_not_characters`
- `hyprctl_missing_keeps_the_write`
- `keys_add_undo_leaves_a_file_changed_since`
- `keys_add_undo_removes_a_file_it_created`
- `keys_add_with_new_errors_puts_the_file_back`
- `keys_add_with_no_new_errors_keeps_the_write`
- `keys_remove_refuses_an_unterminated_block`
- `keys_remove_reloads_after_taking_the_block_out`
- `keys_splice_appends_with_one_blank_line_and_removes_cleanly`
- `luascan_lists_lua_files_with_their_text`
- `luascan_of_missing_dirs_is_an_empty_list`
- `luascan_skips_unreadable_and_non_utf8_files`
- `luascan_survives_a_directory_loop`
- `menu_add_creates_a_missing_file`
- `menu_add_refuses_an_unterminated_block`
- `menu_add_replaces_the_rust_block_in_place`
- `menu_commands_fall_back_to_the_qml_dock`
- `menu_remove_restores_what_the_user_had`
- `menu_write_retries_once_when_the_file_changed`
- `paths_ignore_relative_and_missing_homes`
- `read_refuses_a_file_that_is_not_utf8`
- `read_refuses_a_file_with_a_nul`
- `remove_deletes_only_the_file_it_was_given_the_hash_of`
- `remove_of_a_missing_file_is_4`
- `remove_refuses_a_symlink`
- `remove_refuses_root`
- `restart_does_nothing_without_a_running_berth`
- `short_stdin_is_refused`
- `status_reports_each_state`
- `the_menu_block_is_ascii_and_parses_as_jsonc_rows`
- `the_rust_block_is_recognised`
- `the_rust_keys_block_is_recognised`
