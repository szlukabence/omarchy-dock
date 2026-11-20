#!/bin/bash
# Runs the dock in its own Quickshell instance beside the real shell, reloading
# on every save. Quickshell only imports from inside its config folder, so this
# builds one in the runtime directory: shell.qml from here, the plugin (this
# repository), and the shell's own Commons and Ui, all as links. Arguments go
# on to qs, e.g. `dev/run.sh ipc call omarchy-dock apps`.

set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dir="${XDG_RUNTIME_DIR:?XDG_RUNTIME_DIR is not set}/omarchy-dock-dev"
shell=/usr/share/omarchy/shell

if [[ -L $dir ]]; then
  echo "run.sh: $dir is a symlink; leaving it alone" >&2
  exit 1
fi
mkdir -p "$dir"
ln -sfn "$repo/dev/shell.qml" "$dir/shell.qml"
ln -sfn "$repo" "$dir/plugin"
ln -sfn "$shell/Commons" "$dir/Commons"
ln -sfn "$shell/Ui" "$dir/Ui"

if [[ $# -gt 0 ]]; then
  exec qs -p "$dir" "$@"
fi
exec qs -p "$dir"
