import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {yearMetrics, currentYear, pad} from './model.js';

import {load, update, watch, grouped} from './store.js';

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
        this._data = {years: {}};
        this._year = currentYear();
        this._followingCurrent = true;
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
        this._fileMonitor = watch(() => this._refresh());
        this._refresh();
        this._position();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            this._updateClock();
            return GLib.SOURCE_CONTINUE;
        });
    }
    _refresh() {
        try {
            const data = load();
            this._status.set_text('');
            if (this._goalsBox.get_n_children() &&
                JSON.stringify(data.years[this._year]) === JSON.stringify(this._data.years[this._year])) {
                this._data = data;
                return;
            }
            this._data = data;
            this._renderGoals();
        } catch (error) {
            console.error('Yearline: unable to refresh', error);
            this._status.set_text('Could not load resolutions.');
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
        this._status = label('', 'yl-status');
        this._widget.add_child(this._status);
        this._status.hide();
        this._status.connect('notify::text', () => {
            this._status.visible = Boolean(this._status.text);
            this._resizeGoals();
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
        this._renderGoals();
        this._updateClock();
    }
    _updateClock() {
        if (this._followingCurrent && this._year !== currentYear()) {
            this._year = currentYear();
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
            this._goalsBox.add_child(label('Add resolutions in the Yearline app.', 'yl-empty'));

        for (const [group, members] of grouped(goals)) {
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
                    this._addCard(goal);
            }
        }
        this._resizeGoals();
    }
    _closedGroups() {
        if (!this._collapsed.has(this._year))
            this._collapsed.set(this._year, new Set());
        return this._collapsed.get(this._year);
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
    _addCard(goal) {
        const card = column('yl-card');
        const item = row('yl-goal-row');
        const check = button(goal.done ? '✓' : '', goal.done ? 'yl-check yl-checked' : 'yl-check',
            goal.done ? 'Mark incomplete' : 'Mark completed');
        check.y_align = Clutter.ActorAlign.CENTER;
        check.connect('clicked', () => {
            try {
                this._data = update(this._year, goals => {
                    const current = goals.find(entry => entry.id === goal.id);
                    if (current) current.done = !goal.done;
                });
                this._status.set_text('');
                this._renderGoals();
            } catch (error) {
                console.error('Yearline: unable to save', error);
                this._status.set_text('Could not save changes.');
            }
        });
        item.add_child(check);
        const name = this._title(goal.text, 'yl-goal-text', goal.done);
        const expanded = this._expanded.has(goal.id);
        const summary = row('yl-summary');
        summary.add_child(name);
        const toggle = this._disclosure(summary, goal.text);
        toggle.connect('clicked', () => {
            if (expanded) this._expanded.delete(goal.id);
            else this._expanded.add(goal.id);
            this._renderGoals();
        });
        item.add_child(toggle);
        card.add_child(item);
        if (expanded && goal.description)
            card.add_child(this._title(goal.description, 'yl-description'));
        this._goalsBox.add_child(card);
        if (!expanded) {
            const layout = name.clutter_text.get_layout().copy();
            layout.set_text('A\nA', -1);
            const [, twoLines] = layout.get_pixel_size();
            const width = card.get_theme_node().adjust_for_width(TRACK);
            if (item.get_preferred_height(width)[1] > twoLines) {
                name.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
                name.set_height(twoLines);
            }
        }
        // St.ScrollView starts scrolling at the minimum height of its children.
        card.set_height(card.get_preferred_height(TRACK)[1]);
    }
    disable() {
        this._fileMonitor?.cancel();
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
