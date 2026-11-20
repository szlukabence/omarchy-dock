#!/bin/bash
# Copies the QML dock into the Omarchy shell's plugin folder under its
# development id, for testing inside the real shell. It touches only that
# one directory.

set -euo pipefail

id="io.github.szlukabence.omarchy-dock-qml"
src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../plugin" && pwd)"
plugins="${HOME:?}/.config/omarchy/plugins"
dest="$plugins/$id"

[[ -d $plugins ]] || { echo "install.sh: $plugins does not exist" >&2; exit 1; }
if [[ -L $dest ]]; then
  echo "install.sh: $dest is a symlink; leaving it alone" >&2
  exit 1
fi
if [[ -e $dest/.git ]]; then
  echo "install.sh: $dest is a git checkout; leaving it alone" >&2
  exit 1
fi

mkdir -p "$dest"
rsync -a --delete "$src/" "$dest/"
echo "Installed to $dest"
echo "Next: omarchy plugin disable io.github.szlukabence.omarchy-dock"
echo "      omarchy plugin enable $id"
echo "      omarchy-restart-shell   (the shell only reads plugin files at startup)"
