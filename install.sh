#!/bin/sh
set -eu
cd "$(dirname "$0")"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
editor="$data/yearline/app"
mkdir -p "$editor" "$data/applications"
install -m 644 editor.js model.js store.js "$editor/"
cat > "$data/applications/local.goutam.Yearline.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Yearline
Comment=Organize yearly resolutions
Exec=/usr/bin/gjs -m "$editor/editor.js"
Icon=appointment-soon
Categories=Utility;
StartupNotify=true
DESKTOP
out=$(mktemp -d)
gnome-extensions pack --extra-source=model.js --extra-source=store.js --out-dir="$out" .
gnome-extensions install --force "$out/yearline@goutam.local.shell-extension.zip"
rm "$out/yearline@goutam.local.shell-extension.zip"
rmdir "$out"
