# Yearline

Yearline pairs a GNOME Shell checklist with a local GTK 4 desktop editor.

## Install

Run these commands in the project directory with GJS, GTK 4, libadwaita 1.6 or later and GNOME Shell installed. Tested on GNOME Shell 50.

```bash
sh install.sh
```

Log out and back in to load the extension code before editing. For a first installation, run `gnome-extensions enable yearline@goutam.local` after signing in.

## Editor

- Open **Yearline** from Activities. Use the year arrows to choose a list.
- Choose **Add resolution** or click a row to edit the title, group and optional description.
- Type a group name to create it, choose an existing group from the menu or leave it blank for Ungrouped.
- Click a group heading to collapse or expand it. Use the pencil beside the heading to rename the group for the selected year.
- While dragging, hold the pointer near the top or bottom of the window to scroll. Move closer to the edge to scroll faster.
- Drag a resolution by its handle and drop it above or below another resolution, including one in a different group. Drag the handle beside a group heading to move the whole group.
- Use the trash button to delete a resolution after confirmation.
- The editor and widget watch the same local file. Changes sync automatically. The editor can stay closed while using the widget.

## Widget

- Click the calendar icon in the top bar to show or hide the widget.
- Click a group heading to expand or collapse it. A completed group appears crossed out.
- Click a title to expand its two-line preview and read the full title and description. Scroll for more items.
- Click a checkbox to finish or reopen a goal.
- All goals are stored by year in ~/.local/share/yearline/resolutions.json
  (or the XDG_DATA_HOME equivalent).
- Click × in the header to hide the widget. Entering fullscreen on the primary monitor or opening Activities also hides it. Click the top-bar button to bring it back.
- The widget floats over windows; hide it whenever you need the screen space.
- The countdown follows the current year automatically at New Year unless you selected a different year.

## Disable
```bash
gnome-extensions disable yearline@goutam.local
```

Uninstall using `gnome-extensions uninstall yearline@goutam.local`.
This leaves your goal data intact.

## Troubleshooting
If it does not appear after enabling, check:

```bash
gnome-extensions info yearline@goutam.local
journalctl --user -b | grep -i yearline
```

After updating the extension, log out and back in to load the new JavaScript on Wayland.
