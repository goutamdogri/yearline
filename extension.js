import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {yearMetrics, currentYear, pad, cleanData} from './model.js';

const DATA_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'yearline']);
const DATA_PATH = GLib.build_filenamev([DATA_DIR, 'resolutions.json']);
const WIDGET_WIDTH = 390;
const TRACK = WIDGET_WIDTH - 40;
function label(text = '', style_class = '') {
    return new St.Label({text, style_class, y_align: Clutter.ActorAlign.CENTER});
}
function button(text, style = 'yl-icon', name = text) {
    return new St.Button({label: text, style_class: style, can_focus: true,
        reactive: true, track_hover: true, accessible_name: name});
}
function row(style_class = '') {
    return new St.BoxLayout({style_class, vertical: false, x_expand: true});
}
function column(style_class = '') {
    return new St.BoxLayout({style_class, vertical: true, x_expand: true});
}
function flex() { return new St.Widget({x_expand: true}); }

export default class Yearline extends Extension {
    enable() {
        this._data = this._load();
        this._year = currentYear();
        this._followingCurrent = true;
        this._editId = null;
        this._collapsed = new Map();
        this._expanded = new Set();
        this._panel = new PanelMenu.Button(0.5, 'Yearline', true);
        this._panel.add_child(new St.Icon({icon_name: 'appointment-soon-symbolic',
            style_class: 'system-status-icon'}));
        this._panel.connect('button-press-event', () => {
            this._widget.visible ? this._widget.hide() : this._widget.show();
            return Clutter.EVENT_STOP;
        });
        Main.panel.addToStatusArea(this.uuid, this._panel);
        this._build();
        Main.layoutManager.addChrome(this._widget);
        this._overviewSignal = Main.overview.connect('showing', () => this._widget.hide());
        this._fullscreenSignal = global.display.connect('in-fullscreen-changed', () => {
            if (Main.layoutManager.primaryMonitor?.inFullscreen)
                this._widget.hide();
        });
        if (Main.layoutManager.primaryMonitor?.inFullscreen)
            this._widget.hide();
        this._monitorSignal = Main.layoutManager.connect('monitors-changed', () => this._position());
        this._updateClock();
        this._renderGoals();
        this._position();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            this._updateClock();
            return GLib.SOURCE_CONTINUE;
        });
    }
    _load() {
        try {
            const [ok, bytes] = GLib.file_get_contents(DATA_PATH);
            if (ok) return cleanData(JSON.parse(new TextDecoder().decode(bytes)));
        } catch (error) {
            if (GLib.file_test(DATA_PATH, GLib.FileTest.EXISTS))
                console.error('Yearline: unable to read goals', error);
        }
        return {years: {}};
    }
    _save() {
        try {
            GLib.mkdir_with_parents(DATA_DIR, 0o700);
            GLib.file_set_contents(DATA_PATH, JSON.stringify(this._data, null, 2));
            this._status.set_text('');
            return true;
        } catch (error) {
            console.error('Yearline: unable to save goals', error);
            this._status.set_text('Could not save changes.');
            return false;
        }
    }
    _goals() {
        return this._data.years[this._year] ??= [];
    }
    _build() {
        this._widget = column('yl-root');
        this._widget.reactive = true;
        this._widget.set_width(WIDGET_WIDTH);
        const head = row('yl-head');
        head.add_child(label('Yearline', 'yl-brand'));
        head.add_child(flex());
        const hide = button('×', 'yl-icon', 'Hide widget');
        hide.connect('clicked', () => this._widget.hide());
        head.add_child(hide);
        this._widget.add_child(head);

        const yearRow = row('yl-year-row');
        const prev = button('‹', 'yl-icon', 'Previous year');
        const next = button('›', 'yl-icon', 'Next year');
        prev.connect('clicked', () => this._selectYear(this._year - 1));
        next.connect('clicked', () => this._selectYear(this._year + 1));
        this._yearLabel = label('', 'yl-year');
        yearRow.add_child(this._yearLabel);
        yearRow.add_child(flex());
        yearRow.add_child(prev);
        yearRow.add_child(next);
        this._widget.add_child(yearRow);
        this._timeCaption = label('', 'yl-muted');
        this._widget.add_child(this._timeCaption);

        const clock = row('yl-clock');
        this._values = [];
        for (const unit of ['DAYS', 'HRS', 'MIN', 'SEC']) {
            const cell = column('yl-time-cell');
            cell.x_expand = true;
            const value = label('00', 'yl-digit');
            const caption = label(unit, 'yl-unit');
            value.x_align = caption.x_align = Clutter.ActorAlign.CENTER;
            cell.add_child(value);
            cell.add_child(caption);
            this._values.push(value);
            clock.add_child(cell);
        }
        this._widget.add_child(clock);
        const progressRow = row('yl-progress-row');
        progressRow.add_child(label('Year elapsed', 'yl-muted'));
        progressRow.add_child(flex());
        this._yearPercent = label('0%', 'yl-percent');
        progressRow.add_child(this._yearPercent);
        this._widget.add_child(progressRow);
        this._yearFill = this._bar('yl-track', 'yl-year-fill');

        const heading = row('yl-section');
        heading.add_child(label('Resolutions', 'yl-heading'));
        heading.add_child(flex());
        this._goalCount = label('0 / 0', 'yl-percent');
        heading.add_child(this._goalCount);
        this._widget.add_child(heading);
        this._goalFill = this._bar('yl-track', 'yl-goal-fill');

        this._scroll = new St.ScrollView({style_class: 'yl-scroll', overlay_scrollbars: true,
            x_expand: true, hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.EXTERNAL});
        this._goalsBox = column('yl-goals');
        if (typeof this._scroll.set_child === 'function')
            this._scroll.set_child(this._goalsBox);
        else
            this._scroll.add_actor(this._goalsBox);
        this._widget.add_child(this._scroll);
        this._openForm = button('+ Add resolution', 'yl-open-form', 'Add a resolution');
        this._openForm.connect('clicked', () => this._showForm());
        this._widget.add_child(this._openForm);

        this._form = column('yl-form');
        this._entry = this._field('Resolution', 240);
        this._description = this._field('Description (optional)', 2000);
        this._group = this._field('Group name (optional)', 80);
        this._form.add_child(this._entry);
        this._form.add_child(this._description);
        const actions = row('yl-form');
        actions.add_child(this._group);
        this._chooseGroup = button('↻', 'yl-icon', 'Cycle through existing groups');
        this._chooseGroup.connect('clicked', () => {
            const groups = ['', ...this._groupNames()];
            const index = groups.indexOf(this._group.get_text().trim());
            this._group.set_text(groups[(index + 1) % groups.length]);
        });
        actions.add_child(this._chooseGroup);
        this._add = button('+', 'yl-add', 'Add resolution');
        this._add.connect('clicked', () => this._submit());
        actions.add_child(this._add);
        const cancel = button('×', 'yl-icon', 'Cancel');
        cancel.connect('clicked', () => this._resetForm());
        actions.add_child(cancel);
        this._form.add_child(actions);
        this._form.hide();
        this._widget.add_child(this._form);
        this._status = label('', 'yl-status');
        this._widget.add_child(this._status);
        this._status.hide();
        this._status.connect('notify::text', () => {
            this._status.visible = Boolean(this._status.text);
            this._resizeGoals();
        });
    }
    _field(hint, limit) {
        const field = new St.Entry({hint_text: hint, accessible_name: hint,
            style_class: 'yl-entry', can_focus: true, x_expand: true, track_hover: true});
        field.clutter_text.set_max_length(limit);
        field.clutter_text.connect('activate', () => this._submit());
        field.clutter_text.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this._resetForm();
            return Clutter.EVENT_STOP;
        });
        return field;
    }
    _bar(trackStyle, fillStyle) {
        const track = new St.BoxLayout({style_class: trackStyle, width: TRACK,
            x_align: Clutter.ActorAlign.START});
        const fill = new St.Widget({style_class: fillStyle, width: 0, height: 4});
        track.add_child(fill);
        this._widget.add_child(track);
        return fill;
    }
    _position() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor || !this._widget) return;
        this._resizeGoals();
        this._widget.set_position(Math.max(monitor.x + 12, monitor.x + monitor.width - WIDGET_WIDTH - 22),
            monitor.y + Main.panel.height + 18);
    }
    _resizeGoals() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) return;
        const [, naturalHeight] = this._goalsBox.get_preferred_height(TRACK);
        // Measure the fixed controls independently of the previous list allocation.
        this._widget.set_height(-1);
        this._scroll.set_height(0);
        const [, widgetHeight] = this._widget.get_preferred_height(WIDGET_WIDTH);
        const available = monitor.height - Main.panel.height - 36 - widgetHeight;
        const listHeight = Math.min(naturalHeight, Math.max(0, available));
        this._scroll.set_height(listHeight);
        this._widget.set_height(widgetHeight + listHeight);
    }
    _selectYear(year) {
        if (year < 1970 || year > 2099) return;
        this._year = year;
        this._followingCurrent = year === currentYear();
        this._resetForm();
        this._renderGoals();
        this._updateClock();
    }
    _updateClock() {
        if (this._followingCurrent && this._year !== currentYear()) {
            this._year = currentYear();
            this._resetForm();
            this._renderGoals();
        }
        const m = yearMetrics(this._year);
        this._yearLabel.set_text(String(this._year));
        this._timeCaption.set_text(m.ended ? 'Year complete' : 'Time until ' + (this._year + 1));
        [m.days, m.hours, m.minutes, m.seconds].forEach((n, i) =>
            this._values[i].set_text(pad(n)));
        this._yearPercent.set_text((m.progress * 100).toFixed(2) + '%');
        this._yearFill.set_width(Math.round(TRACK * m.progress));
    }
    _renderGoals() {
        const goals = this._goals();
        const done = goals.filter(g => g.done).length;
        this._goalCount.set_text(done + ' / ' + goals.length);
        this._goalFill.set_width(goals.length ? Math.round(TRACK * done / goals.length) : 0);
        this._goalsBox.destroy_all_children();
        if (!goals.length)
            this._goalsBox.add_child(label('Your resolutions start here.', 'yl-empty'));

        const groups = new Map();
        for (const goal of goals) {
            if (!groups.has(goal.group))
                groups.set(goal.group, []);
            groups.get(goal.group).push(goal);
        }
        this._chooseGroup.visible = this._groupNames().length > 0;
        for (const [group, members] of groups) {
            const closed = this._closedGroups().has(group);
            const count = members.filter(goal => goal.done).length;
            const header = row('yl-group');
            header.add_child(label(closed ? '▸' : '▾', 'yl-muted'));
            header.add_child(this._title(group || 'Ungrouped', 'yl-group-name', count === members.length));
            header.add_child(label(count + ' / ' + members.length, 'yl-percent'));
            const toggle = this._disclosure(header, group || 'Ungrouped');
            toggle.connect('clicked', () => {
                const collapsed = this._closedGroups();
                if (closed) collapsed.delete(group);
                else collapsed.add(group);
                this._renderGoals();
            });
            this._goalsBox.add_child(toggle);
            if (!closed) {
                for (const goal of members)
                    this._goalsBox.add_child(this._goalCard(goal));
            }
        }
        this._resizeGoals();
    }
    _closedGroups() {
        if (!this._collapsed.has(this._year))
            this._collapsed.set(this._year, new Set());
        return this._collapsed.get(this._year);
    }
    _groupNames() {
        return [...new Set(this._goals().map(goal => goal.group).filter(Boolean))];
    }
    _title(text, style, done = false) {
        const title = label(text, done ? style + ' yl-done' : style);
        title.x_expand = true;
        title.clutter_text.set_line_wrap(true);
        title.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);
        title.clutter_text.set_ellipsize(Pango.EllipsizeMode.NONE);
        if (done)
            title.clutter_text.set_markup('<s>' + GLib.markup_escape_text(text, -1) + '</s>');
        return title;
    }
    _disclosure(child, name) {
        return new St.Button({child, accessible_name: name, can_focus: true,
            reactive: true, track_hover: true, x_expand: true, style_class: 'yl-disclosure'});
    }
    _goalCard(goal) {
        const goals = this._goals();
        const card = column('yl-card');
        const item = row('yl-goal-row');
        const check = button(goal.done ? '✓' : '', goal.done ? 'yl-check yl-checked' : 'yl-check',
            goal.done ? 'Mark incomplete' : 'Mark completed');
        check.y_align = Clutter.ActorAlign.CENTER;
        check.connect('clicked', () => {
            goal.done = !goal.done;
            if (!this._save()) goal.done = !goal.done;
            this._renderGoals();
        });
        item.add_child(check);
        const name = this._title(goal.text, 'yl-goal-text', goal.done);
        const expanded = this._expanded.has(goal.id);
        if (goal.description) {
            const summary = row('yl-summary');
            summary.add_child(name);
            summary.add_child(label(expanded ? '▴' : '▾', 'yl-muted'));
            const toggle = this._disclosure(summary, goal.text);
            toggle.connect('clicked', () => {
                if (expanded) this._expanded.delete(goal.id);
                else this._expanded.add(goal.id);
                this._renderGoals();
            });
            item.add_child(toggle);
        } else {
            item.add_child(name);
        }
        const edit = button('✎', 'yl-action', 'Edit resolution');
        edit.connect('clicked', () => this._showForm(goal));
        const remove = button('×', 'yl-action', 'Remove resolution');
        remove.connect('clicked', () => {
            const index = goals.findIndex(g => g.id === goal.id);
            if (index < 0) return;
            const [removed] = goals.splice(index, 1);
            if (!this._save()) goals.splice(index, 0, removed);
            else {
                this._expanded.delete(goal.id);
                if (this._editId === goal.id) this._resetForm();
            }
            this._renderGoals();
        });
        item.add_child(edit);
        item.add_child(remove);
        card.add_child(item);
        if (expanded && goal.description)
            card.add_child(this._title(goal.description, 'yl-description'));
        return card;
    }
    _showForm(goal = null) {
        this._editId = goal?.id ?? null;
        this._entry.set_text(goal?.text ?? '');
        this._description.set_text(goal?.description ?? '');
        this._group.set_text(goal?.group ?? '');
        this._add.set_label(goal ? '✓' : '+');
        this._add.accessible_name = goal ? 'Save changes' : 'Add resolution';
        this._openForm.hide();
        this._form.show();
        this._resizeGoals();
        this._entry.grab_key_focus();
    }
    _resetForm() {
        this._editId = null;
        this._form.hide();
        this._openForm.show();
        this._resizeGoals();
    }
    _submit() {
        const text = this._entry.get_text().trim();
        if (!text) {
            this._entry.grab_key_focus();
            return;
        }
        const goals = this._goals();
        const groupName = this._group.get_text().trim();
        const group = this._groupNames().find(name =>
            name.toLowerCase() === groupName.toLowerCase()) ?? groupName;
        const description = this._description.get_text().trim();
        const index = this._editId === null ? goals.length :
            goals.findIndex(goal => goal.id === this._editId);
        if (index < 0) {
            this._resetForm();
            return;
        }
        const previous = goals[index];
        const goal = previous ?? {id: GLib.uuid_string_random(), done: false};
        goals[index] = {...goal, text, group, description};
        if (!this._save()) {
            if (previous) goals[index] = previous;
            else goals.pop();
            return;
        }
        this._closedGroups().delete(group);
        this._expanded.delete(goal.id);
        this._resetForm();
        this._renderGoals();
    }
    disable() {
        Main.overview.disconnect(this._overviewSignal);
        global.display.disconnect(this._fullscreenSignal);
        if (this._timer) GLib.Source.remove(this._timer);
        this._timer = null;
        if (this._monitorSignal) Main.layoutManager.disconnect(this._monitorSignal);
        this._monitorSignal = null;
        if (this._widget) {
            Main.layoutManager.removeChrome(this._widget);
            this._widget.destroy();
            this._widget = null;
        }
        this._panel?.destroy();
        this._panel = null;
    }
}
