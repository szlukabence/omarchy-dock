# Developing the QML dock

- `qs -p qml/dev` runs the dock in its own Quickshell instance beside the real shell, and reloads it on every save.
- `node --test qml/test/` runs the engine tests.
- `qml/dev/install.sh` copies the plugin into the shell's plugin folder for a real-shell check. Then `omarchy plugin disable io.github.szlukabence.omarchy-dock`, `omarchy plugin enable io.github.szlukabence.omarchy-dock-qml` and `omarchy-restart-shell`.
- The harness reads the theme once at start. A theme switch only reaches the real shell, which pushes it over IPC; restart `qs` to follow one.
- `Commons` and `Ui` here are symlinks to `/usr/share/omarchy/shell`, so `qs.Commons` resolves as it does in the shell.
- Dev-only environment: `OMARCHY_DOCK_QML_DEBUG=1` logs the item keys on every change; `OMARCHY_DOCK_QML_CONFIG=/path/to/scratch.toml` reads that file instead of `~/.config/omarchy-dock/config.toml`.
- `OMARCHY_DOCK_QML_OFFSET=<px>` (dev only) sets a layer-shell margin, so the harness dock sits clear of the Rust dock it is compared with and leaves its trigger strip free.
- `qs ipc -p qml/dev call omarchy-dock <verb>` runs a command against the harness (`activate N`, `minimize`, `restore`, `restoreAll`, `reveal`, `hide`, `toggleAutohide`, `settings`); `qs ipc -p qml/dev show` lists them.
