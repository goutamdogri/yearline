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
const TRACK = 308;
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
        this._panel = new PanelMenu.Button(0.5, 'Yearline', true);
        this._panel.add_child(new St.Icon({icon_name: 'appointment-soon-symbolic',
            style_class: 'system-status-icon'}));
        this._panel.connect('button-press-event', () => {
            this._widget.visible ? this._widget.hide() : this._widget.show();
            return Clutter.EVENT_STOP;
        });
        Main.panel.addToStatusArea(this.uuid, this._panel);
        this._build();
        Main.layoutManager.addChrome(this._widget, {affectsStruts: false, trackFullscreen: true});
        this._monitorSignal = Main.layoutManager.connect('monitors-changed', () => this._position());
        this._position();
        this._renderGoals();
        this._updateClock();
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
        this._widget.set_width(348);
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

        this._widget.add_child(new St.Widget({style_class: 'yl-divider'}));
        const heading = row('yl-section');
        heading.add_child(label('Resolutions', 'yl-heading'));
        heading.add_child(flex());
        this._goalCount = label('0 / 0', 'yl-percent');
        heading.add_child(this._goalCount);
        this._widget.add_child(heading);
        this._goalFill = this._bar('yl-track', 'yl-goal-fill');

        this._scroll = new St.ScrollView({style_class: 'yl-scroll', overlay_scrollbars: true,
            x_expand: true, hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC});
        this._goalsBox = column('yl-goals');
        if (typeof this._scroll.set_child === 'function')
            this._scroll.set_child(this._goalsBox);
        else
            this._scroll.add_actor(this._goalsBox);
        this._scroll.set_height(200);
        this._widget.add_child(this._scroll);
        const form = row('yl-form');
        this._entry = new St.Entry({hint_text: 'Add a resolution…', style_class: 'yl-entry',
            can_focus: true, x_expand: true, track_hover: true});
        this._entry.clutter_text.set_max_length(240);
        this._entry.clutter_text.connect('activate', () => this._submit());
        this._entry.clutter_text.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                this._resetForm();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this._add = button('+', 'yl-add', 'Add resolution');
        this._add.connect('clicked', () => this._submit());
        this._cancel = button('×', 'yl-icon', 'Cancel edit');
        this._cancel.connect('clicked', () => this._resetForm());
        this._cancel.hide();
        form.add_child(this._entry);
        form.add_child(this._add);
        form.add_child(this._cancel);
        this._widget.add_child(form);
        this._status = label('', 'yl-status');
        this._widget.add_child(this._status);
        this._status.hide();
        this._status.connect('notify::text', () => {
            this._status.visible = Boolean(this._status.text);
        });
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
        this._scroll.set_height(Math.max(80, Math.min(200, monitor.height - 440)));
        this._widget.set_position(Math.max(monitor.x + 12, monitor.x + monitor.width - 370),
            monitor.y + Main.panel.height + 18);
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
        this._yearPercent.set_text((m.progress * 100).toFixed(1) + '%');
        this._yearFill.set_width(Math.round(TRACK * m.progress));
    }
    _renderGoals() {
        const goals = this._goals();
        const done = goals.filter(g => g.done).length;
        this._goalCount.set_text(done + ' / ' + goals.length);
        this._goalFill.set_width(goals.length ? Math.round(TRACK * done / goals.length) : 0);
        this._goalsBox.destroy_all_children();
        if (!goals.length) {
            this._goalsBox.add_child(label('Your resolutions start here.', 'yl-empty'));
            return;
        }
        for (const goal of goals) {
            const item = row('yl-goal-row');
            const check = button(goal.done ? '✓' : '', goal.done ? 'yl-check yl-checked' : 'yl-check',
                goal.done ? 'Mark incomplete' : 'Mark completed');
            check.connect('clicked', () => {
                goal.done = !goal.done;
                if (!this._save()) goal.done = !goal.done;
                this._renderGoals();
            });
            item.add_child(check);
            const name = label(goal.text, goal.done ? 'yl-goal-text yl-done' : 'yl-goal-text');
            name.x_expand = true;
            name.clutter_text.set_line_wrap(true);
            name.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);
            name.clutter_text.set_ellipsize(Pango.EllipsizeMode.NONE);
            if (goal.done)
                name.clutter_text.set_markup('<s>' + GLib.markup_escape_text(goal.text, -1) + '</s>');
            item.add_child(name);
            const edit = button('✎', 'yl-action', 'Edit resolution');
            edit.connect('clicked', () => {
                this._editId = goal.id;
                this._entry.set_text(goal.text);
                this._add.set_label('✓');
                this._cancel.show();
                this._entry.grab_key_focus();
            });
            const remove = button('×', 'yl-action', 'Remove resolution');
            remove.connect('clicked', () => {
                const index = goals.findIndex(g => g.id === goal.id);
                if (index < 0) return;
                const [removed] = goals.splice(index, 1);
                if (!this._save()) goals.splice(index, 0, removed);
                else if (this._editId === goal.id) this._resetForm();
                this._renderGoals();
            });
            item.add_child(edit);
            item.add_child(remove);
            this._goalsBox.add_child(item);
        }
    }
    _resetForm() {
        this._editId = null;
        this._entry.set_text('');
        this._add.set_label('+');
        this._cancel.hide();
    }
    _submit() {
        const text = this._entry.get_text().trim();
        if (!text) return;
        const goals = this._goals();
        if (this._editId !== null) {
            const goal = goals.find(g => g.id === this._editId);
            if (!goal) { this._resetForm(); return; }
            const oldText = goal.text;
            goal.text = text;
            if (!this._save()) { goal.text = oldText; return; }
        } else {
            goals.push({id: GLib.uuid_string_random(), text, done: false});
            if (!this._save()) { goals.pop(); return; }
        }
        this._resetForm();
        this._renderGoals();
    }
    disable() {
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
