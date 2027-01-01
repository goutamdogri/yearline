# Yearline

A compact, locally stored GNOME Shell widget for your year and resolutions.

## Install
On Ubuntu with GNOME Shell 45–50 (targeted, not runtime-tested):

```bash
gnome-shell --version
gnome-extensions install ~/Downloads/yearline.zip
```

Log out and back in once so GNOME discovers the new extension, then run:

```bash
gnome-extensions enable yearline@goutam.local
```

Click the calendar icon in your GNOME top bar to show or hide the widget.
No root privileges or network access are required.

## Use
- The countdown runs to January 1 of the following year in your system's time zone.
- Use ‹ and › to switch years and plan future resolutions.
- Click + Add resolution and enter a title. Optionally enter a description and group name. Press Enter or + to save, or use × or Escape to cancel.
- Type a new group name or click ↻ to cycle through existing groups. Leave the group blank for Ungrouped. Use ✎ to move a resolution between groups.
- Click a group heading to collapse or expand it. Its counter shows completed items, and the heading is crossed out when all items are done.
- Click a resolution with a chevron to show or hide its description.
- Scroll the resolution list when it exceeds the available screen height.
- Click a checkbox to finish or reopen a goal.
- Use ✎ to edit a goal and × to remove it.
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
