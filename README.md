# omarchy-dock

A dock for [Omarchy](https://omarchy.org/) that looks like it came with it.

It is an Omarchy shell plugin: it runs inside the shell, draws itself with the
shell's own controls and the active theme's design tokens, and talks to
Hyprland directly. So it has the same background, borders, hover fills, corner
radius and type scale as the bar and the menus — rather than being a dock that
merely runs on the same desktop. There is nothing to build and no package to
install.

![The dock on Omarchy](preview.png)

If the dock earns a place on your desktop, a ❤️ on its
[Omarchy plugin page](https://plugins.omarchy.org/plugin.html?id=io.github.szlukabence.omarchy-dock)
helps other people find it.

## Install

```bash
omarchy plugin add https://github.com/szlukabence/omarchy-dock.git --enable
```

or find **Omarchy Dock** in the plugin marketplace. It needs Omarchy 4.5 or
later. Update it with `omarchy plugin update io.github.szlukabence.omarchy-dock`;
the shell reads plugin files when it starts, so run `omarchy-restart-shell`
after an update.

While the dock runs it switches Omarchy's own dock off, so the screen shows one
dock rather than two; turn `dock.replace_omarchy_dock` off to keep
both. The first time it starts, the dock opens a small card offering the two
extras that edit your own files: its entries in the Omarchy menu, and the
dock-app hotkeys. Press **Add** on the ones you want; nothing is changed until
you do. The card does not open again once closed; the same rows are in the
dock's settings (right-click the launcher → **Settings…**), under **Omarchy
integration**.

### Moving from 1.x

Versions 1.x were a separate program, `berth`, installed as the `omarchy-dock`
package, with this plugin only starting and stopping it. 2.0 is the dock
itself, so the package and what `omarchy-dockctl install` added can go. Your
`config.toml` (pins and settings) carries over as it is.

```bash
omarchy-dockctl uninstall      # the old hook, menu entries, hotkeys and blur block
sudo pacman -Rns omarchy-dock  # the old program
omarchy plugin remove io.github.szlukabence.omarchy-dock --yes   # only if it is still listed
omarchy plugin add https://github.com/szlukabence/omarchy-dock.git --enable
```

Then add the menu entries and hotkeys again from the card that opens, as above.

If you only ran `omarchy plugin update`, the new dock already runs: the old
plugin stopped `berth` on its way out, and the new one doesn't start it. The
menu entries and hotkeys are then still the old ones, which call
`omarchy-dockctl`, so at each start the dock opens a card that says so, until
you press **Update** on them there (or under **Omarchy integration** in the
settings). Then `sudo pacman -Rns omarchy-dock`. A few leftovers of the old install stay until you remove them:
the theme hook `~/.config/omarchy/hooks/theme-set.d/omarchy-dock`, which does
nothing without the old package, and its copy in
`~/.local/state/omarchy-dock/plugin-files/`; the blur block in
`~/.config/hypr/looknfeel.lua`, if you had added it with `--blur`; and, if you
built 1.x from the plugin folder with `./install.sh`, its `target/` and
`packaging/` build output there.

The old dock is kept on the [`rust` branch](https://github.com/szlukabence/omarchy-dock/tree/rust),
and its last release is [1.4.6](https://github.com/szlukabence/omarchy-dock/releases/tag/v1.4.6).
While `berth` runs, this dock draws nothing and leaves Omarchy's dock and the
bar alone, so the two never fight.

### Removal

Press **Remove** on both rows under **Omarchy integration** first, then:

```bash
omarchy plugin disable io.github.szlukabence.omarchy-dock
# wait until Omarchy's dock is back, a few seconds
omarchy plugin remove io.github.szlukabence.omarchy-dock
rm -rf ~/.config/omarchy-dock    # your settings, if you want them gone
```

When the plugin stops, it switches Omarchy's dock and the bar's workspaces back
on, if it was the one that switched them off. It does that with helpers in its
own folder, which `plugin remove` deletes at once, so disable it first. If
Omarchy's dock stays off anyway, `omarchy plugin enable omarchy.dock` brings it
back. Blocks left in the menu file or in `bindings.lua` stay where they are;
their commands then do nothing.

## What it does

| | |
| --- | --- |
| ![Hover previews of an app's two windows](screenshots/previews.png) | ![A minimized window, dimmed in the previews](screenshots/minimize.png) |
| Rest on an app to see its windows, and click one to go to it. | Minimize from the dock: the window waits, dimmed, until you bring it back. |
| ![The window menu, with restore, minimize and move buttons](screenshots/menu.png) | ![A USB stick in the dock, with Open and Eject](screenshots/drives.png) |
| Every window in the menu, to restore, minimize or move to another workspace. | USB sticks, SD cards and phones show while plugged in, ready to open or eject. |

- **Pinned and running apps**, with running indicators, window-count badges,
  and a pulse when an app asks for attention. Click to focus, click the app in
  front to minimize it, click an idle icon to launch (a terminal app such as
  btop opens in your terminal), middle-click for a new
  window. A pin with nothing to launch — an app you uninstalled, or one that
  never had a launcher — stays where it was, faded with a **?** badge; click
  it and choose **Remove from Dock** to drop it. The dock never unpins
  anything by itself.
- **Window previews**: rest the pointer on a running app and its windows appear
  as thumbnails, each with its title and workspace — including windows on
  workspaces that are not on screen and minimized ones. Click one to jump
  straight to it.
- **Window menu**: right-click an app to see its windows by title and
  workspace, and minimize any of them, or move it to another workspace or the
  scratchpad. The app's own actions, Keep in Dock / Remove from Dock, and Quit
  are there too.
- **Minimize**, which Hyprland lacks: click the app in front, use the button
  beside a window in its menu, or bind `omarchy-shell omarchy-dock minimize`.
  The window is parked on a hidden `special:minimized` workspace, and its dot
  dims while all its windows are away. Click its dimmed preview or its menu row
  — or the icon, once all the app's windows are minimized — to bring it back to
  the workspace it came from. Focusing it any other way, like an app's
  launch-or-focus key or a notification, brings it back too. Tabbed windows go
  and come back as their whole group.
- **App grid**: every app on one full-screen grid, as in Omarchy's own dock.
  Type to narrow it, arrows and Enter to launch, drag an app onto the dock to
  pin it there. It opens from the launcher's menu (**Apps…**), from the Omarchy
  menu's **Apps** and from Super+Alt+Space once the menu entries and hotkeys are
  added, and with `omarchy-shell omarchy-dock apps`. It closes when you open the
  Omarchy menu, change workspace or close the last window.
- **Notification badges** (opt-in): an app's icon counts the notifications it
  sent since you last looked at it — Gmail's mail on the Gmail web app, not on
  Chromium. Focusing the app clears it.
- **Media**: a progress ring on the app playing music, with play/pause, next
  and previous in its menu.
- **Remove web app**: an Omarchy web app's right-click menu can remove it,
  through Omarchy's own `omarchy-webapp-remove` — after a second click to
  confirm — and unpins it.
- **Downloads**: while a browser is downloading into your Downloads folder,
  its stack shows how many and a turning ring, and gives one breath when a
  download lands.
- **Stop recording**: while Omarchy is screen-recording, a red stop button
  sits beside the launcher. With `hide_while_recording` on, the dock is out
  of the way but reveals it when you reach for the screen edge.
- **File drops**: drop files on an app to open them with it, or on Trash to
  trash them.
- **Drag to reorder**, with the icons parting to show where the drop lands.
  User-placed dividers drag too. Drag a running app that is not pinned among
  the pinned ones to pin it right there.
- **Folder stacks and Trash**, drawn as monochrome glyphs so only real
  applications carry colour — the way the bar draws its widgets. A stack's
  delete button moves the file to the Trash. Only in the Trash can anything be
  deleted for good, and both that and "Empty Trash" take a second click. Even
  then only a trashed item goes — one with the `.trashinfo` record every trash
  keeps — and never through a `Trash`, `files` or `info` that is a symlink,
  nor an item with something mounted at or inside it.
- **Removable drives**: a USB stick, SD card, external disk or phone shows up
  beside Trash while it is plugged in, drawn as what it is. Click to open it
  in your file manager — mounting it first if need be, and letting you pick
  the partition when it has several — and right-click to eject it. Internal
  disks never show. An encrypted drive has to be unlocked elsewhere first.
- **A workspace strip and scratchpad tile**, styled like the bar's own. Click a
  tile to switch, or scroll over the strip to step through them; drop an app
  icon on one to send that window there.
- **Command tiles** — a glyph, a label and a shell command, exactly how Omarchy
  menu rows are defined, so anything reachable from `omarchy` can be a tile.
- **The system tray**, hosted in the dock instead of the bar if you prefer,
  menus included.
- **Intelligent auto-hide** that also gets out of the way of fullscreen windows
  and screen recordings.
- **Live theming**: change theme, font size or Hyprland's rounding and the dock
  follows without a restart.

## Requirements

| | |
| --- | --- |
| [Omarchy](https://omarchy.org/) 4.5 or later | the shell the dock runs in, its theme tokens, menu and notifications |
| [Hyprland](https://hypr.land/) 0.56 | window state, workspaces, dispatching |
| A Nerd Font | glyphs for the launcher, stacks and Trash (Omarchy ships one) |
| `gvfs` | removable drives; phones and cameras need its backends too: `gvfs-mtp` for Android, `gvfs-afc` for iPhones and `gvfs-gphoto2` for cameras |
| `uwsm` | starts apps outside the desktop's own service, as Omarchy does (Omarchy ships it) |

Nothing here reaches the network.

## What it writes

Everything the dock changes outside the shell's own memory, and apart from the
icon copies in the runtime folder, only ever in response to something you did:

| What | When | How |
| --- | --- | --- |
| `~/.config/omarchy-dock/config.toml` | You change a setting from the dock: the settings panel, pinning, unpinning, reordering, a divider, toggling auto-hide | Only the setting you changed is rewritten; your comments, layout and any keys the dock does not know stay as they were. A missing file is created holding only the pinned list. An edit the dock cannot make safely — a file that does not parse, a table written as an inline table, a dotted key or a sub-table — is refused with a notification naming the key, rather than saved over what you wrote |
| `~/.config/omarchy/extensions/omarchy-menu.jsonc` | **Only** when you press Add, Update or Remove on its row in the settings | A block between marker lines: the **Dock** rows, and an **Apps** row that opens the dock's app grid. Around it the dock adds, and on Remove takes out again, the separating comma and blank line, and it trims the whitespace right before the closing brace; nothing else changes |
| `~/.config/hypr/bindings.lua` | **Only** when you press Add, Update or Remove on its row in the settings | A block between marker lines binding the dock-app hotkeys, and Super+Alt+Space to the app grid. The dock then asks Hyprland to reload; if Hyprland reports errors it did not report before, the file is put back as it was (or removed again, if the dock created it), unless it changed in the meantime |
| Omarchy's dock and the bar's workspaces | `dock.replace_omarchy_dock` (on by default), `workspaces.hide_bar_workspaces` (off by default) | Through the shell's own plugin switch (`omarchy-shell shell setPluginEnabled`, as `omarchy plugin disable` does), never by editing `shell.json`. Both are switched back on when the setting goes off and when the dock stops — but only one the dock switched off: the record of that is kept in `~/.local/state/omarchy-dock/` (`switched-off-plugin-omarchy.dock.json`, `hidden-bar-widget-omarchy.workspaces.json`, and an empty `.swap.lock` that keeps two of the dock's own processes from editing them at once). A record that is not the dock's own is never trusted or deleted |
| `~/.local/state/omarchy-dock/welcome-shown` | You close the card that opens after install | A marker, so the card opens only once |
| `$XDG_RUNTIME_DIR/omarchy-dock/icons/` | The dock shows an icon that comes from a file: an app's own icon file, a file in the icon theme you chose in `theme.icon_theme` or a folder in `theme.icon_paths`, or a file in a tray item's icon folder | A copy of that file, and the shell loads only the copy. A bundled helper makes it in its own process: only a regular file of at most 2 MiB, read within 2 seconds, so an icon file that never finishes reading (a pipe, a stalled mount) cannot hold up the shell, and the helper itself is stopped after 10 seconds. The shell is only ever given a PNG of at most 256 pixels a side that the same helper made, so nothing the shell loads is big once decoded or can send it out to read another file: the helper decodes every icon in a child process under a time and memory limit, a PNG, JPEG, GIF, BMP, WebP, ICO or XPM (told by its first bytes) with ImageMagick and that format's own decoder, refusing a picture over 4096 pixels a side before decoding it, and anything else, an SVG above all, with `rsvg-convert`. What it cannot decode within those limits is not shown. An unchanged file is copied once. When a tray item has gone through many different icon files, the copies it no longer shows are deleted. The folder is private to you, a symlinked folder is refused, and it goes away with your session. Icons the shell's icon theme finds by name are not copied |
| One Hyprland tag on a minimized window | You minimize a window | `omarchy-dock-home:<workspace>`, so the window can go back where it was; restoring removes it. It is the dock's only record of minimized windows, so a restarted dock finds them again |
| The Trash | You move something to it, delete something in it, or empty it | Moving goes through `gio trash`; a dropped file is taken as a copy, so the program you dragged it from never deletes it, even if trashing fails. Deleting for good runs a bundled helper that deletes only a direct child of `Trash/files` with its `.trashinfo` record, and refuses a `Trash`, `files` or `info` that is a symlink. An item that is a mount point, or has one anywhere inside it (a bind mount of the same disk included), is kept, and the notice says why; when the mount table cannot be read, nothing is deleted |
| A web app's launcher and its icons | You choose **Remove Web App** in its menu and confirm | Through Omarchy's own `omarchy-webapp-remove` |
| Removable drives | You open, unmount or eject one | Through gvfs and udisks2 as you, the way your file manager does it. The dock never writes to a drive |

Every file the dock writes goes to a temporary file next to it that is flushed
to disk and renamed over it, so a crash or a full disk leaves the old file
whole, and a symlinked file stays a symlink. The new file keeps the old one's
group, mode and access ACL, or nothing is written, and a file of another user
is never replaced or removed. Nothing is
written if the file's bytes changed since the dock read it, or if who may
read or write it changed while the dock was writing it: the check is made on
the very file the new one replaces, at the moment it does, and a change made
by then is put back. A change of who may read or write it made before that
is kept too: the new file gets the group, mode and ACL the file has then. If that is cut short (the shell quits midway), a record in
`~/.local/state/omarchy-dock/replace/` lets the dock finish or undo it the
next time it edits that file, keeping any version another program wrote (even
one with the same text the dock was writing: only the very file the dock made
counts as its own), and
the dock says what happened rather than guessing. If such a version cannot be
put back because the file changed again, it stays next to the file as
`.<name>.omarchy-dock-qml-<number>`, the dock tells you where, and it leaves
that file alone until you move or delete that version. The dock reads no file of
these over 1 MiB, and only regular files. A start marker without its
end leaves the file alone, and a file that cannot be read is never treated as
empty. Nor is one behind a symlink that leads nowhere, such as into a dotfiles
folder that is not mounted yet: the dock creates nothing there. Apart from switching Omarchy's dock and the bar's workspaces as their
settings say, and the icon copies, nothing is written on start, on a config change or on its own. The dock
never runs `sudo`, makes no network requests, and never uses `/tmp`.

## What it reads

A few features look at what other programs are doing. All of it stays in the
dock's memory: nothing is saved to disk or sent anywhere. What you launch is
another matter: `uwsm`, which starts your apps, writes each command to the
system journal, as it does for every app Omarchy starts. That includes the names
of files you drop on an app and the text of your command tiles, so keep
passwords and tokens out of those.

| What | For | Kept | Off with |
| --- | --- | --- | --- |
| Window images, through Hyprland's screen copy | Hover previews, captured only while you rest on an app | The thumbnails on screen, until the previews close | `preview.enabled = false` |
| Notifications, through a `busctl --user monitor` on the session bus (it listens, never answers) — only while badges are on, which they are not by default | Unread badges | Who sent each one — app name, desktop id, and a browser notification's site — as a count per app. Titles and text are never kept: a bundled helper reads each notification in processes of its own, under a memory limit, and passes the shell one short line with the sender, the first line and the first link of the text (which name the site), each cut to a fixed length | `items.notification_badges = false` |
| Media players, over MPRIS | The progress ring and play controls | Title and artist are read when a menu opens, never kept | `items.media_controls = false` |
| Your Downloads folder | The download ring | How many partial `.crdownload`/`.part` files are in it | — |
| The `omarchy-screenrecord-*` names Omarchy keeps in `$XDG_RUNTIME_DIR` (names only, never their contents), and `omarchy-capture-screenrecording --status` | The stop button and `hide_while_recording` | Whether a recording runs | — |
| The shell's `~/.config/omarchy/shell.json`, through a helper that keeps only the bar's widget ids and `disabledPlugins`, and `omarchy-shell shell listPlugins` | Where the bar's workspaces widget sits, and whether Omarchy's dock is on | Nothing; widget settings never reach the dock | `dock.replace_omarchy_dock = false`, `workspaces.hide_bar_workspaces = false` |
| The menu file and `bindings.lua` | The **Omarchy integration** rows, and once at start, to decide whether to open the card | Which block is there | — |
| Every `*.lua` file under `/usr/share/omarchy/default/hypr` and under the folder of your `bindings.lua`, and `hyprctl configerrors` | Only when you press Add or Update on the hotkeys: to refuse a chord Omarchy already binds to the number row, and to see whether Hyprland objects to the new bindings | Nothing; file contents are never logged, and unreadable files are skipped | Do not press the button |
| Removable drives, through `gio mount`, the kernel's mount table, and `/sys/class/block`, which shows partitions gvfs hides (like Ventoy's `VTOYEFI`) and lets the dock check a drive itself rather than trust its label: a stick, card or disk shows only when the kernel lists it as a removable disk, with only the partitions and mounts that are on it (a phone or camera, which has no disk, shows by its gvfs location), and an eject first checks the same disk is still there. A device gio names twice (which only a forged label does) is left out | Drive icons, the partition picker, eject | Each drive's name, icon, device path, and which partitions are mounted | `items.show_drives = false` |
| Your applications' `.desktop` files (up to 1 MiB each), and Omarchy's `launcher.hides` | Icons, launching, the app grid | The entries, in memory | — |

## Looking like Omarchy

By default the dock draws itself the way the Omarchy shell draws the bar, the
menu and notifications, from the active theme's `shell.toml` — the same design
tokens every other surface is built from:

- panel, menus and tooltips from the shell's own popups, menus and tooltips;
  hover from its controls
- the border is the Hyprland active-border gradient the shell references
- corner radius mirrors Hyprland's `decoration:rounding`, which is where the
  shell gets its own — set rounding to 0 and the dock is square too
- sizes follow the shell's scale, so `omarchy display text size` resizes the
  dock along with the bar
- the dock's own furniture (launcher, folder stacks, Trash) is drawn as
  monochrome glyphs, so only real applications carry colour. The launcher uses
  the same Omarchy mark as the bar's menu widget.

Set `theme.style = "glass"` for the translucent rounded slab instead. The glass
style asks Hyprland for blur behind the dock, which Hyprland gives only while
its global blur is on; Omarchy ships with it off. To turn it on, add to
`~/.config/hypr/looknfeel.lua`:

```lua
hl.config({ decoration = { blur = { enabled = true, size = 6, passes = 3 } } })
```

The dock writes no file for this.

## Configuration

`~/.config/omarchy-dock/config.toml`. Every key is optional, and keys the dock
does not know are ignored. Edits apply on save — no restart. The common
settings are also in the settings panel: right-click the launcher →
**Settings…**, **Dock → Settings** in the Omarchy menu, or
`omarchy-shell omarchy-dock settings`.

Notable keys:

| Key | Meaning |
| --- | --- |
| `dock.position` | `bottom` \| `top` \| `left` \| `right` |
| `dock.icon_size`, `dock.spacing` | Sizing; spacing defaults to whatever keeps magnified icons from overlapping. A dock too long for its screen shrinks to fit, down to 75% of this size |
| `magnify.hover` | `fill` (default, the shell's own hover treatment) \| `scale` (dock magnification) \| `none` |
| `magnify.zoom`, `.lift`, `.stiffness`, `.damping_ratio` | Hover feel for `scale`. Only the hovered icon scales |
| `autohide.mode` | `never` \| `intelligent` \| `always` (default: `intelligent`) |
| `launcher.enabled`, `.icon`, `.command` | Omarchy menu button at the head of the dock; empty command runs `omarchy-menu toggle` |
| `monitors.mode` | `all` (a dock on every monitor) \| `primary` (only `monitors.primary`) \| `focused` (one dock that moves to whichever monitor has focus) |
| `items.folders` | Folder stacks, each with its own `enabled` flag |
| `items.commands` | Command tiles: `id`, `label`, `glyph`, `command`. Pin one by putting `cmd:<id>` in `pinned` |
| `workspaces.enabled`, `.show_empty`, `.scratchpad` | Workspace strip and scratchpad tile (both off by default — the bar already has workspaces) |
| `workspaces.hide_bar_workspaces` | Hide the bar's own workspace numbers while the dock shows workspaces, and restore them in place when turned off or when the dock stops (default: off) |
| `workspaces.persistent` | Workspaces 1 to N always get a tile, as the bar always shows 1–5, so there is somewhere to drop a window even on an empty workspace (default: 5) |
| `preview.enabled`, `.delay_ms`, `.width` | Window previews on hover (default: on, after 600 ms, 220 px tiles) |
| `items.notification_badges` | Red badge with how many notifications an app sent since you last focused it; a web app's come from its site, so Gmail's mail badges Gmail (default: off — it means watching every notification) |
| `items.media_controls` | Progress ring and play/pause/next on the icon of the app playing media (default: on) |
| `tray.enabled`, `.show_passive` | Host the system tray in the dock (off by default — the bar already has one) |
| `autohide.hide_on_fullscreen`, `.hide_while_recording` | Get out of the way of fullscreen windows and screen recordings, whatever `mode` says |
| `autohide.reveal_on_attention` | Slide a hidden dock out while an app's attention pulse runs — never over a fullscreen window or a recording (default: off) |
| `dock.tooltip_delay_ms` | Delay before a hovered icon's name appears |
| `dock.replace_omarchy_dock` | Switch Omarchy's own dock off while this one runs, and back on when it stops (default: on) |
| `theme.style` | `omarchy` (default) \| `glass` |
| `theme.opacity` | How see-through the glass style is |
| `theme.follow_shell_scale` | Track the shell's spacing/font scale (default: on) |
| `theme.radius` | Corner radius; omit to mirror Hyprland's `decoration:rounding` |
| `items.glyph_ui` | Draw launcher, folders, drives and Trash as monochrome glyphs (default: on) |
| `items.show_drives` | Show plugged-in removable drives beside Trash (default: on) |
| `items.urgent_pulse` | Pulse an app's icon three times when it asks for attention; its red dot stays until you look (default: on) |

`theme.user_css` from 1.x is not read: the dock is drawn by the shell, which has
no stylesheet.

Workspace tiles switch on click; dropping an app icon on one sends that
window there, and dropping on the scratchpad tile stashes it. A Chromium web
app with no `.desktop` file can still be pinned — its window class encodes its
URL, so the dock reconstructs `omarchy launch or focus webapp` for it.

Put `"---"` anywhere in `items.pinned` to insert a divider, or add one from the
launcher's menu. Drag pinned icons and dividers to reorder them; right-click a
divider to remove it. A divider is also added automatically between pinned apps
and running-but-unpinned ones, and before Trash.

Right-click the launcher for a short menu: the Omarchy surfaces the dock can
raise (the Omarchy menu, themes, backgrounds, clipboard, emojis, Do Not
Disturb), the app grid, and the dock's settings.

## Hotkeys

Under **Omarchy integration** in the settings, the hotkeys row binds a chord
plus 1…9 to the first nine apps on the dock — pinned or running, plus pinned
command tiles, in the order they appear. The launcher, dividers, workspace
tiles, stacks and Trash are not counted, so adding a divider does not renumber
anything. A press focuses the app, minimizes it if it is already in front,
brings back the minimized window you used last if all of them are minimized, or
launches it. Hold the chord on its own and the dock comes out with each app's
number on its icon, so there is nothing to memorise; let go and it goes back.
The same block binds Super+Alt+Space to the app grid.

The default chord is `SUPER + CTRL + ALT`, because every simpler chord with the
number row is already Omarchy's: `SUPER` switches workspace, `SUPER + SHIFT`
and `SUPER + SHIFT + ALT` move windows between them, `SUPER + ALT` switches
group windows and `SUPER + CTRL` opens bar panels. The dock checks Omarchy's
bindings and yours before writing anything and refuses a chord that is taken.

The same actions are available as shell commands:

```bash
omarchy-shell omarchy-dock activate 3     # focus / minimize / launch dock app 3
omarchy-shell omarchy-dock minimize       # minimize the focused window
omarchy-shell omarchy-dock restore        # bring back the minimized window used last
omarchy-shell omarchy-dock restoreAll     # put every minimized window back where it was
omarchy-shell omarchy-dock toggleAutohide
omarchy-shell omarchy-dock reveal | hide | settings | apps
omarchy-shell omarchy-dock showNumbers | hideNumbers   # what holding the chord runs
```

The hotkeys do not bind minimize. To put it on a key, add a line to
`~/.config/hypr/bindings.lua`, for example:

```lua
o.bind("SUPER + CTRL + M", "Minimize window", "omarchy-shell -q omarchy-dock minimize")
o.bind("SUPER + CTRL + SHIFT + M", "Restore window", "omarchy-shell -q omarchy-dock restore")
```

## Development

```bash
node --test test/     # the engine tests
dev/run.sh            # the dock in its own Quickshell, beside the real shell
```

The logic lives in `engine/` as plain JavaScript, tested with Node; the QML
files draw it. `bin/` holds the small helpers the dock runs for file writes,
the Trash, drives and the shell switches. See `dev/README.md` for the harness
and its environment variables. CI runs the tests for every push to
`master` and `dev` and every pull request; see `.github/workflows/ci.yml`. `docs/PARITY.md` records how this dock
was checked against the 1.x one, feature by feature.

## License

MIT. See [LICENSE](LICENSE). The app grid and its search are adapted from
Omarchy's own (MIT); see [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
