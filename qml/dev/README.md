# Developing the QML dock

- `qs -p qml/dev` runs the dock in its own Quickshell instance beside the real shell, and reloads it on every save.
- `node --test qml/test/` runs the engine tests.
- `qml/dev/install.sh` copies the plugin into the shell's plugin folder for a real-shell check. Then `omarchy plugin disable io.github.szlukabence.omarchy-dock`, `omarchy plugin enable io.github.szlukabence.omarchy-dock-qml` and `omarchy-restart-shell`.
- The harness reads the theme once at start. A theme switch only reaches the real shell, which pushes it over IPC; restart `qs` to follow one.
- `Commons` and `Ui` here are symlinks to `/usr/share/omarchy/shell`, so `qs.Commons` resolves as it does in the shell.
- Dev-only environment: `OMARCHY_DOCK_QML_DEBUG=1` logs the item keys on every change; `OMARCHY_DOCK_QML_CONFIG=/path/to/scratch.toml` reads that file instead of `~/.config/omarchy-dock/config.toml`.
- `OMARCHY_DOCK_QML_OFFSET=<px>` (dev only) sets a layer-shell margin, so the harness dock sits clear of the Rust dock it is compared with and leaves its trigger strip free.
- `qs ipc -p qml/dev call omarchy-dock <verb>` runs a command against the harness (`activate N`, `minimize`, `restore`, `restoreAll`, `reveal`, `hide`, `toggleAutohide`, `settings`); `qs ipc -p qml/dev show` lists them.
- The harness is **log-only for the bar swap** (`dock.replace_omarchy_dock`, `workspaces.hide_bar_workspaces`): it reads `shell.json` and the records, and logs `would ...` lines, but makes no `omarchy-shell` call and writes or deletes no record. It also waits while berth runs. `OMARCHY_DOCK_QML_SHELL_CALLS=1` makes the calls real. **That switches your real plugins** (Omarchy's dock, the bar's workspaces widget) and writes the real records in `~/.local/state/omarchy-dock/`; give them back with `omarchy plugin enable omarchy.dock` and `omarchy plugin enable omarchy.workspaces` if the harness dies mid-way.
- `OMARCHY_DOCK_QML_MENU_FILE=/abs/path` and `OMARCHY_DOCK_QML_BINDINGS_FILE=/abs/path` (dev only, absolute paths only) point the settings panel's "Omarchy integration" rows at scratch copies of `omarchy-menu.jsonc` and `bindings.lua`. **The panel's integration buttons write the real files (and reload Hyprland) unless both are set.**
