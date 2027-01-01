import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import GLib from 'gi://GLib';
import {currentYear} from './model.js';
import {load, update, watch, grouped} from './store.js';

const app = new Adw.Application({application_id: 'local.goutam.Yearline'});
const vertical = Gtk.Orientation.VERTICAL;
const center = Gtk.Align.CENTER;

function icon(name, tooltip, clicked) {
    const button = new Gtk.Button({icon_name: name, tooltip_text: tooltip,
        valign: center, css_classes: ['flat']});
    button.connect('clicked', clicked);
    return button;
}

function reorder(goals, source, target, after) {
    const groups = [...grouped(goals)];
    const byGroup = source.id === null;
    const origin = groups.find(([name]) => name === source.group);
    const destination = groups.find(([name]) => name === target.group);
    if (!origin || !destination) return;
    const from = byGroup ? groups : origin[1];
    const to = byGroup ? groups : destination[1];
    const item = byGroup ? origin : from.find(goal => goal.id === source.id);
    const anchor = byGroup ? destination : to.find(goal => goal.id === target.id);
    if (!item || !anchor || item === anchor) return;
    from.splice(from.indexOf(item), 1);
    if (!byGroup) item.group = target.group;
    to.splice(to.indexOf(anchor) + Number(after), 0, item);
    goals.splice(0, goals.length, ...groups.flatMap(([, members]) => members));
}

class Editor {
    constructor() {
        this.year = currentYear();
        this.collapsed = new Map();
        this.window = new Adw.ApplicationWindow({application: app, title: 'Yearline',
            default_width: 640, default_height: 680});
        const toolbar = new Adw.ToolbarView();
        const header = new Adw.HeaderBar();
        const navigation = new Gtk.Box({spacing: 8});
        this.yearLabel = new Gtk.Label({css_classes: ['heading']});
        navigation.append(icon('go-previous-symbolic', 'Previous year', () => this.select(-1)));
        navigation.append(this.yearLabel);
        navigation.append(icon('go-next-symbolic', 'Next year', () => this.select(1)));
        header.set_title_widget(navigation);
        const add = new Gtk.Button({label: 'Add resolution', css_classes: ['suggested-action']});
        add.connect('clicked', () => this.edit());
        header.pack_end(add);
        toolbar.add_top_bar(header);
        this.scroll = new Gtk.ScrolledWindow({hscrollbar_policy: Gtk.PolicyType.NEVER});
        this.clamp = new Adw.Clamp({maximum_size: 720});
        this.scroll.child = this.clamp;
        toolbar.set_content(this.scroll);
        this.overlay = new Adw.ToastOverlay({child: toolbar});
        this.window.set_content(this.overlay);
        const motion = new Gtk.DropControllerMotion({propagation_phase: Gtk.PropagationPhase.CAPTURE});
        motion.connect('motion', (_controller, _x, y) => this.scrollDuringDrag(y));
        motion.connect('leave', () => this.stopScrolling());
        this.window.add_controller(motion);
        this.monitor = watch(() => this.refresh());
        this.window.connect('close-request', () => {
            this.stopScrolling();
            this.monitor.cancel();
            return false;
        });
        this.refresh();
        this.window.present();
    }

    scrollDuringDrag(y) {
        if (!this.drag) return;
        const [, bounds] = this.scroll.compute_bounds(this.window);
        const edge = Math.min(64, bounds.size.height / 3);
        const top = bounds.origin.y + edge;
        const bottom = bounds.origin.y + bounds.size.height - edge;
        if (y >= top && y <= bottom) {
            this.stopScrolling();
            return;
        }
        const distance = y < top ? y - top : y - bottom;
        this.speed = Math.sign(distance) * Math.min(16, 2 + Math.abs(distance) / 4);
        if (this.scrollTimer) return;
        this.scrollTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            const adjustment = this.scroll.vadjustment;
            adjustment.value += this.speed;
            return GLib.SOURCE_CONTINUE;
        });
    }

    stopScrolling() {
        if (this.scrollTimer) GLib.Source.remove(this.scrollTimer);
        this.scrollTimer = null;
    }

    select(delta) {
        if (this.year + delta < 1970 || this.year + delta > 2099) return;
        this.year += delta;
        this.scroll.vadjustment.value = 0;
        this.refresh();
    }

    save(change) {
        try {
            update(this.year, change);
            this.refresh();
            return true;
        } catch (error) {
            console.error(error);
            this.overlay.add_toast(new Adw.Toast({title: 'Could not save changes'}));
            return false;
        }
    }

    refresh() {
        try {
            const goals = load().years[this.year] ?? [];
            // Keep the focused row and viewport intact for local and remote checkmarks.
            const snapshot = JSON.stringify([this.year, goals.map(({done, ...fields}) => fields)]);
            if (snapshot === this.snapshot) {
                for (const goal of goals) {
                    const {check, item} = this.checks.get(goal.id);
                    item.done = goal.done;
                    check.active = goal.done;
                }
                return;
            }
            this.checks = new Map();
            this.yearLabel.label = String(this.year);
            this.groups = grouped(goals);
            const content = new Gtk.Box({orientation: vertical, spacing: 20,
                margin_start: 20, margin_end: 20, margin_top: 14, margin_bottom: 24});
            if (!goals.length)
                content.append(new Adw.StatusPage({title: 'No resolutions yet',
                    icon_name: 'view-list-symbolic', description: 'Choose Add resolution to get started.'}));
            if (!this.collapsed.has(this.year))
                this.collapsed.set(this.year, new Set());
            for (const [group, members] of this.groups)
                content.append(this.groupSection(group, members));
            const position = this.scroll.vadjustment.value;
            this.clamp.child = content;
            // GTK can focus the first row while replacing the list after a drop.
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                if (this.clamp.child === content)
                    this.scroll.vadjustment.value = position;
                return GLib.SOURCE_REMOVE;
            });
            this.snapshot = snapshot;
        } catch (error) {
            console.error(error);
            this.overlay.add_toast(new Adw.Toast({title: 'Could not load resolutions'}));
        }
    }

    groupSection(group, members) {
        const section = new Gtk.Box({orientation: vertical, spacing: 6});
        const header = new Gtk.Box({spacing: 4});
        const rows = new Adw.PreferencesGroup();
        const closed = this.collapsed.get(this.year);
        const heading = new Gtk.Box({spacing: 8});
        const arrow = new Gtk.Image();
        heading.append(arrow);
        heading.append(new Gtk.Label({label: group || 'Ungrouped', xalign: 0, hexpand: true,
            wrap: true, wrap_mode: Pango.WrapMode.WORD_CHAR, css_classes: ['heading']}));
        heading.append(new Gtk.Label({label: String(members.length), css_classes: ['dim-label']}));
        const toggle = new Gtk.ToggleButton({child: heading, hexpand: true,
            active: !closed.has(group), css_classes: ['flat', 'group-toggle']});
        const sync = () => {
            rows.visible = toggle.active;
            arrow.icon_name = toggle.active ? 'pan-down-symbolic' : 'pan-end-symbolic';
            if (toggle.active) closed.delete(group);
            else closed.add(group);
        };
        toggle.connect('toggled', sync);
        sync();
        header.append(toggle);
        header.append(icon('document-edit-symbolic', 'Rename group', () => this.rename(group)));
        if (this.groups.size > 1)
            header.append(this.dragHandle(section, {group, id: null}));
        for (const goal of members)
            rows.add(this.row(goal));
        section.append(header);
        section.append(rows);
        return section;
    }

    rename(group) {
        const entry = new Gtk.Entry({text: group, placeholder_text: 'Group name', activates_default: true,
            width_request: Math.min(350, this.window.get_width() - 96)});
        const dialog = new Adw.AlertDialog({heading: 'Rename group', extra_child: entry});
        dialog.add_response('cancel', 'Cancel');
        dialog.add_response('rename', 'Rename');
        dialog.default_response = 'rename';
        dialog.set_response_appearance('rename', Adw.ResponseAppearance.SUGGESTED);
        const validate = () => {
            const name = entry.text.trim();
            const duplicate = [...this.groups.keys()].some(other =>
                other !== group && other.toLowerCase() === name.toLowerCase());
            dialog.body = duplicate ? 'A group with this name already exists.' : '';
            dialog.set_response_enabled('rename', Boolean(name) && name !== group && !duplicate);
        };
        entry.connect('changed', validate);
        validate();
        dialog.connect('response', (_dialog, response) => {
            if (response !== 'rename') return;
            const name = entry.text.trim();
            const closed = this.collapsed.get(this.year);
            const wasClosed = closed.has(group);
            if (wasClosed) closed.add(name);
            const saved = this.save(list => {
                for (const item of list) {
                    if (item.group === group) item.group = name;
                }
            });
            closed.delete(saved ? group : name);
        });
        dialog.present(this.window);
        entry.grab_focus();
    }

    dragHandle(widget, target) {
        const isGroup = target.id === null;
        const handle = new Gtk.Image({icon_name: 'list-drag-handle-symbolic', valign: center,
            width_request: 28, height_request: 28, css_classes: ['dim-label'],
            tooltip_text: isGroup ? 'Drag to move group' : 'Drag to move resolution'});
        handle.set_cursor_from_name('grab');
        const source = new Gtk.DragSource({actions: Gdk.DragAction.MOVE});
        source.connect('prepare', () => {
            const token = GLib.uuid_string_random();
            this.drag = {target, token, year: this.year};
            return Gdk.ContentProvider.new_for_value(token);
        });
        source.connect('drag-begin', (_source, drag) => {
            const preview = new Gtk.Label({label: isGroup ? target.group || 'Ungrouped' : widget.title,
                max_width_chars: 40, wrap: true, css_classes: ['card'], margin_start: 8, margin_end: 8});
            Gtk.DragIcon.get_for_drag(drag).child = preview;
        });
        source.connect('drag-end', () => {
            this.stopScrolling();
            this.drag = null;
        });
        handle.add_controller(source);

        const drop = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
        drop.connect('accept', () => this.drag?.year === this.year &&
            (this.drag.target.id === null) === isGroup);
        const clear = () => {
            widget.remove_css_class('insert-before');
            widget.remove_css_class('insert-after');
        };
        drop.connect('motion', (_drop, _x, y) => {
            clear();
            widget.add_css_class(y < widget.get_height() / 2 ? 'insert-before' : 'insert-after');
            return Gdk.DragAction.MOVE;
        });
        drop.connect('leave', clear);
        drop.connect('drop', (_drop, token, _x, y) => {
            clear();
            if (this.drag?.token !== token || this.drag.year !== this.year) return false;
            this.stopScrolling();
            const origin = this.drag.target;
            const after = y >= widget.get_height() / 2;
            return this.save(list => reorder(list, origin, target, after));
        });
        widget.add_controller(drop);
        return handle;
    }

    row(goal) {
        const row = new Adw.ActionRow({title: goal.text, subtitle: goal.description,
            use_markup: false, title_lines: 2, subtitle_lines: 1, activatable: true});
        const check = new Gtk.CheckButton({active: goal.done, valign: center, tooltip_text: 'Completed'});
        this.checks.set(goal.id, {check, item: goal});
        check.connect('toggled', () => {
            if (check.active === goal.done) return;
            const done = check.active;
            if (!this.save(list => {
                const item = list.find(entry => entry.id === goal.id);
                if (item) item.done = done;
            })) {
                check.active = goal.done;
            }
        });
        row.add_prefix(check);
        row.add_prefix(this.dragHandle(row, {group: goal.group, id: goal.id}));
        row.add_suffix(icon('document-edit-symbolic', 'Edit resolution', () => this.edit(goal)));
        row.add_suffix(icon('user-trash-symbolic', 'Delete resolution', () => this.remove(goal)));
        row.connect('activated', () => this.edit(goal));
        return row;
    }

    remove(goal) {
        const dialog = new Adw.AlertDialog({heading: 'Delete resolution?', body: goal.text});
        dialog.add_response('cancel', 'Cancel');
        dialog.add_response('delete', 'Delete');
        dialog.set_response_appearance('delete', Adw.ResponseAppearance.DESTRUCTIVE);
        dialog.connect('response', (_dialog, response) => {
            if (response !== 'delete') return;
            this.save(list => {
                const index = list.findIndex(entry => entry.id === goal.id);
                if (index >= 0) list.splice(index, 1);
            });
        });
        dialog.present(this.window);
    }

    edit(goal = null) {
        const dialog = new Adw.Dialog({title: goal ? 'Edit resolution' : 'Add resolution',
            content_width: 460});
        const view = new Adw.ToolbarView();
        const header = new Adw.HeaderBar({show_end_title_buttons: false, show_start_title_buttons: false});
        const cancel = new Gtk.Button({label: 'Cancel'});
        cancel.connect('clicked', () => dialog.close());
        header.pack_start(cancel);
        const save = new Gtk.Button({label: 'Save', css_classes: ['suggested-action']});
        header.pack_end(save);
        view.add_top_bar(header);
        const form = new Gtk.Box({orientation: vertical, spacing: 12, margin_top: 16,
            margin_bottom: 20, margin_start: 20, margin_end: 20});
        const fields = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
        const title = new Adw.EntryRow({title: 'Resolution', text: goal?.text ?? '', max_length: 240});
        const group = new Adw.EntryRow({title: 'Group (optional)', text: goal?.group ?? ''});
        const names = [...this.groups.keys()].filter(Boolean);
        if (names.length) {
            const choices = new Gtk.Box({orientation: vertical});
            const popover = new Gtk.Popover({child: new Gtk.ScrolledWindow({child: choices,
                hscrollbar_policy: Gtk.PolicyType.NEVER, propagate_natural_height: true,
                max_content_height: Math.min(400, Math.floor(this.window.get_height() * 0.6))})});
            for (const name of ['', ...names]) {
                const label = new Gtk.Label({label: name || 'Ungrouped', xalign: 0,
                    wrap: true, wrap_mode: Pango.WrapMode.WORD_CHAR});
                const choice = new Gtk.Button({child: label, css_classes: ['flat']});
                choice.connect('clicked', () => {
                    group.text = name;
                    popover.popdown();
                });
                choices.append(choice);
            }
            group.add_suffix(new Gtk.MenuButton({icon_name: 'pan-down-symbolic', valign: center,
                tooltip_text: 'Choose a group', popover, css_classes: ['flat']}));
            const [, naturalWidth] = choices.measure(Gtk.Orientation.HORIZONTAL, -1);
            popover.child.width_request = Math.min(naturalWidth, 420, this.window.get_width() - 64);
        }
        fields.append(title);
        fields.append(group);
        form.append(fields);
        form.append(new Gtk.Label({label: 'Description (optional)', xalign: 0, css_classes: ['heading']}));
        const description = new Gtk.TextView({wrap_mode: Gtk.WrapMode.WORD_CHAR,
            top_margin: 10, bottom_margin: 10, left_margin: 10, right_margin: 10});
        description.buffer.text = goal?.description ?? '';
        form.append(new Gtk.ScrolledWindow({child: description, min_content_height: 130, has_frame: true}));
        const error = new Gtk.Label({visible: false, css_classes: ['error'], label: 'Could not save changes.'});
        form.append(error);
        view.set_content(form);
        dialog.child = view;
        save.sensitive = Boolean(title.text.trim());
        title.connect('changed', () => save.sensitive = Boolean(title.text.trim()));
        save.connect('clicked', () => {
            const name = group.text.trim();
            const fields = {text: title.text.trim(), description: description.buffer.text.trim(),
                group: names.find(value => value.toLowerCase() === name.toLowerCase()) ?? name};
            const success = this.save(list => {
                if (goal) {
                    const current = list.find(entry => entry.id === goal.id);
                    if (!current) throw new Error('Resolution no longer exists');
                    Object.assign(current, fields);
                } else {
                    list.push({...fields, done: false, id: GLib.uuid_string_random()});
                }
            });
            if (success) dialog.close();
            else error.visible = true;
        });
        dialog.present(this.window);
        title.grab_focus();
    }
}

app.connect('startup', () => {
    const css = new Gtk.CssProvider();
    css.load_from_string(`
        .group-toggle:checked:not(:hover) { background: transparent; }
        .insert-before { box-shadow: inset 0 3px @accent_color; }
        .insert-after { box-shadow: inset 0 -3px @accent_color; }
    `);
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
});

app.connect('activate', () => {
    if (app.active_window) app.active_window.present();
    else new Editor();
});
app.run([]);
