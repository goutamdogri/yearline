import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {cleanData} from './model.js';

const directory = GLib.build_filenamev([GLib.get_user_data_dir(), 'yearline']);
const file = Gio.File.new_for_path(directory).get_child('resolutions.json');

function read() {
    try {
        const [, bytes, etag] = file.load_contents(null);
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (!data?.years || typeof data.years !== 'object' || Array.isArray(data.years))
            throw new Error('Invalid Yearline data');
        return {data: cleanData(data), etag};
    } catch (error) {
        if (error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            return {data: {years: {}}, etag: null};
        throw error;
    }
}

export function load() {
    return read().data;
}

// Apply each operation to the latest list, including changes from the other process.
export function update(year, change) {
    GLib.mkdir_with_parents(directory, 0o700);
    for (let attempt = 0; ; attempt++) {
        const {data, etag} = read();
        const goals = data.years[year] ??= [];
        change(goals);
        try {
            const contents = new TextEncoder().encode(JSON.stringify(data, null, 2));
            file.replace_contents(contents, etag, false, Gio.FileCreateFlags.PRIVATE, null);
            return data;
        } catch (error) {
            if (attempt >= 2 || !error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.WRONG_ETAG))
                throw error;
        }
    }
}

export function watch(refresh) {
    GLib.mkdir_with_parents(directory, 0o700);
    const monitor = file.get_parent().monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
    monitor.connect('changed', (_monitor, source, target) => {
        if (source.equal(file) || target?.equal(file))
            refresh();
    });
    return monitor;
}

export function grouped(goals) {
    const groups = new Map();
    for (const goal of goals) {
        if (!groups.has(goal.group))
            groups.set(goal.group, []);
        groups.get(goal.group).push(goal);
    }
    return groups;
}
