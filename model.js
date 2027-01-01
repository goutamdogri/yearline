export const currentYear = () => new Date().getFullYear();
export const pad = n => String(n).padStart(2, '0');
export function yearMetrics(year, now = new Date()) {
    const start = new Date(year, 0, 1).getTime();
    const end = new Date(year + 1, 0, 1).getTime();
    const ms = now.getTime();
    const secondsLeft = Math.max(0, Math.ceil((end - ms) / 1000));
    return {
        days: Math.floor(secondsLeft / 86400),
        hours: Math.floor((secondsLeft % 86400) / 3600),
        minutes: Math.floor((secondsLeft % 3600) / 60),
        seconds: secondsLeft % 60,
        progress: Math.max(0, Math.min(1, (ms - start) / (end - start))),
        ended: ms >= end,
        upcoming: ms < start,
    };
}
export function cleanData(value) {
    const out = {years: {}};
    if (!value || typeof value.years !== 'object' || value.years === null)
        return out;
    for (const [year, goals] of Object.entries(value.years)) {
        if (!/^\d{4}$/.test(year) || !Array.isArray(goals)) continue;
        out.years[year] = goals.filter(g => g && typeof g.id === 'string' &&
            typeof g.text === 'string' && g.text.trim()).map(g =>
            ({
                id: g.id,
                text: g.text.trim().slice(0, 240),
                done: g.done === true,
                group: typeof g.group === 'string' ? g.group.trim() : '',
                description: typeof g.description === 'string' ? g.description.trim() : '',
            }));
    }
    return out;
}
