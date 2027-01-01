import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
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

function moveButtons(index, count, move) {
    const box = new Gtk.Box({valign: center});
    const up = icon('go-up-symbolic', 'Move up', () => move(-1));
    const down = icon('go-down-symbolic', 'Move down', () => move(1));
    up.sensitive = index > 0;
    down.sensitive = index < count - 1;
    box.append(up);
    box.append(down);
    return box;
}

function reorder(goals, group, id, direction) {
    const groups = [...grouped(goals)];
    const groupIndex = groups.findIndex(([name]) => name === group);
    if (groupIndex < 0) return;
    const list = id === null ? groups : groups[groupIndex][1];
    const index = id === null ? groupIndex : list.findIndex(goal => goal.id === id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= list.length) return;
    [list[index], list[next]] = [list[next], list[index]];
    goals.splice(0, goals.length, ...groups.flatMap(([, members]) => members));
}

class Editor {
    constructor() {
        this.year = currentYear();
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
        this.monitor = watch(() => this.refresh());
        this.window.connect('close-request', () => {
            this.monitor.cancel();
            return false;
        });
        this.refresh();
        this.window.present();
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
            const snapshot = JSON.stringify([this.year, goals]);
            if (snapshot === this.snapshot) return;
            this.yearLabel.label = String(this.year);
            this.groups = grouped(goals);
            const content = new Gtk.Box({orientation: vertical, spacing: 20,
                margin_start: 20, margin_end: 20, margin_top: 14, margin_bottom: 24});
            if (!goals.length)
                content.append(new Adw.StatusPage({title: 'No resolutions yet',
                    icon_name: 'view-list-symbolic', description: 'Choose Add resolution to get started.'}));
            let index = 0;
            for (const [group, members] of this.groups) {
                const section = new Adw.PreferencesGroup({title: GLib.markup_escape_text(group || 'Ungrouped', -1)});
                if (this.groups.size > 1)
                    section.header_suffix = moveButtons(index, this.groups.size, direction =>
                        this.save(list => reorder(list, group, null, direction)));
                members.forEach((goal, position) => section.add(this.row(goal, position, members.length)));
                content.append(section);
                index++;
            }
            this.clamp.child = content;
            this.snapshot = snapshot;
        } catch (error) {
            console.error(error);
            this.overlay.add_toast(new Adw.Toast({title: 'Could not load resolutions'}));
        }
    }

    row(goal, position, count) {
        const row = new Adw.ActionRow({title: goal.text, subtitle: goal.description,
            use_markup: false, title_lines: 2, subtitle_lines: 1, activatable: true});
        const check = new Gtk.CheckButton({active: goal.done, valign: center, tooltip_text: 'Completed'});
        check.connect('toggled', () => {
            const done = check.active;
            if (!this.save(list => {
                const item = list.find(entry => entry.id === goal.id);
                if (item) item.done = done;
            })) {
                this.snapshot = null;
                this.refresh();
            }
        });
        row.add_prefix(check);
        row.add_suffix(moveButtons(position, count, direction =>
            this.save(list => reorder(list, goal.group, goal.id, direction))));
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
                propagate_natural_height: true, max_content_height: 240, min_content_width: 200})});
            for (const name of ['', ...names]) {
                const choice = new Gtk.Button({label: name || 'Ungrouped', css_classes: ['flat']});
                choice.connect('clicked', () => {
                    group.text = name;
                    popover.popdown();
                });
                choices.append(choice);
            }
            group.add_suffix(new Gtk.MenuButton({icon_name: 'pan-down-symbolic', valign: center,
                tooltip_text: 'Choose a group', popover, css_classes: ['flat']}));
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

app.connect('activate', () => {
    if (app.active_window) app.active_window.present();
    else new Editor();
});
app.run([]);
