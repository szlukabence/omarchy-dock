#!/bin/bash
# Runs the dock in its own Quickshell instance beside the real shell, reloading
# on every save. Quickshell only imports from inside its config folder, so this
# builds one in the runtime directory: shell.qml from here, the plugin (this
# repository), and the shell's own Commons and Ui, all as links. Arguments go
# on to qs, e.g. `dev/run.sh ipc call omarchy-dock apps`.

set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
runtime="${XDG_RUNTIME_DIR:?XDG_RUNTIME_DIR is not set}"
[[ $runtime == /* ]] || { echo "run.sh: XDG_RUNTIME_DIR is not an absolute path" >&2; exit 1; }
dir="$runtime/omarchy-dock-dev"
shell=/usr/share/omarchy/shell

if [[ -L $dir ]]; then
  echo "run.sh: $dir is a symlink; leaving it alone" >&2
  exit 1
fi
mkdir -p "$dir"
for name in shell.qml plugin Commons Ui; do
  if [[ -e $dir/$name && ! -L $dir/$name ]]; then
    echo "run.sh: $dir/$name is not a link; leaving it alone" >&2
    exit 1
  fi
done
ln -sfn "$repo/dev/shell.qml" "$dir/shell.qml"
ln -sfn "$repo" "$dir/plugin"
ln -sfn "$shell/Commons" "$dir/Commons"
ln -sfn "$shell/Ui" "$dir/Ui"

if [[ $# -gt 0 ]]; then
  exec qs -p "$dir" "$@"
fi
exec qs -p "$dir"
