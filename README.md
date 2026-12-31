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
- Enter a goal and press Enter or +.
- Click a checkbox to finish or reopen a goal.
- Use ✎ to edit a goal and × to remove it.
- All goals are stored by year in ~/.local/share/yearline/resolutions.json
  (or the XDG_DATA_HOME equivalent).
- Click × in the header to hide the widget. The top-bar button restores it.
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

The extension was syntax-checked, and the countdown logic tested independently.
A running GNOME Shell session was not available for integration/UI testing.
