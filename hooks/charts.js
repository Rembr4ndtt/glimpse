// Mermaid types beautiful-mermaid doesn't draw, drawn here as text: pie, gantt, timeline, mindmap, gitGraph, journey and
// quadrantChart; the rest are in more.ts. Each reader is strict: a line it can't read whole makes the chart '' (the source shows), so no label,
// value or name is ever left out or changed. Input has no wide characters: the caller checks that first.
import { bar, clean, exact, forest, keyword, longest, lpad, once, pad, unquote, unread } from './chartkit';
import { architecture, block, c4, kanban, packet, radar, requirementDiagram, sankey, treemap } from './more';
const KIND = /^(?:(pie|gantt|timeline|mindmap|gitGraph|journey|quadrantChart|kanban|packet|requirementDiagram|block|architecture|sankey|radar|treemap)(?:-beta)?|(C4(?:Context|Container|Component|Dynamic|Deployment)))\b/;
// The drawing of `source`, '' when it is one of the seven types but can't be drawn whole, undefined for any other type.
export function chart(source, room = 80) {
    const all = source.split('\n').map(l => l.replace(/\r$/, ''));
    let i = 0;
    while (i < all.length && (!all[i].trim() || all[i].trim().startsWith('%%')))
        i++;
    const head = all[i]?.trim() ?? '';
    const found = KIND.exec(head);
    const kind = found?.[1] ?? (found?.[2] ? 'c4' : undefined);
    if (!kind)
        return undefined;
    try {
        const rows = [];
        for (const raw of all.slice(i + 1)) {
            const t = raw.trim();
            if (!t || t.startsWith('%%'))
                continue;
            const indent = /^\s*/.exec(raw)[0];
            rows.push({ t, indent: indent.length });
        }
        const drawers = { pie, gantt, timeline, mindmap, gitGraph, journey, quadrantChart, kanban, packet, requirementDiagram, block, architecture, c4, sankey, radar, treemap };
        const art = drawers[kind](head, rows, room);
        return art.split('\n').map(l => l.trimEnd()).join('\n');
    }
    catch {
        return '';
    }
}
function pie(head, rows) {
    let title = /^pie(?:\s+showData)?(?:\s+title\s+(.+))?$/.exec(head)?.[1] ?? (/^pie(?:\s+showData)?$/.test(head) ? undefined : unread());
    title = title === undefined ? undefined : clean(title);
    const slices = [];
    for (const { t } of rows) {
        const s = /^"([^"]*)"\s*:\s*(\d+(?:\.\d+)?)$/.exec(t);
        const ti = keyword(t, 'title');
        if (s)
            slices.push({ label: clean(s[1]), value: s[2], n: +s[2] });
        else if (ti !== undefined)
            title = once(title, clean(ti));
        else
            unread();
    }
    const total = slices.reduce((n, s) => n + s.n, 0);
    if (!slices.length || !(total > 0))
        unread();
    const max = Math.max(...slices.map(s => s.n)), W = 30;
    const labelW = longest(slices.map(s => s.label)), valueW = longest(slices.map(s => s.value));
    const pcts = slices.map(s => `${Math.round(s.n / total * 100)}%`), pctW = longest(pcts);
    const out = title === undefined ? [] : [title];
    slices.forEach((s, k) => {
        out.push(`${pad(s.label, labelW)}  ${pad(bar(s.n / max, W, s.n > 0), W)}  ${lpad(s.value, valueW)}  ${lpad(pcts[k], pctW)}`);
    });
    return out.join('\n');
}
const DAY = 86400000;
const UNIT = { ms: 1, s: 1000, m: 60000, h: 3600000, d: DAY, w: 7 * DAY };
// A dateFormat of YYYY MM DD HH mm ss (anything else in it stands for itself), or X, the seconds since 1970.
// `parse` is undefined for a word that isn't one, and unread for one that names a day that doesn't exist.
const reader = (format) => {
    if (format === 'X')
        return { isDate: false, parse: tok => (/^\d+$/.test(tok) ? +tok * 1000 : undefined), show: t => String(t / 1000) };
    const fields = [];
    const re = new RegExp(`^${format.replace(/YYYY|MM|DD|HH|mm|ss|[A-Za-z]|[^A-Za-z]/g, tk => {
        if (/^[A-Za-z]$/.test(tk))
            return unread();
        if (/^[A-Za-z]/.test(tk)) {
            fields.push(tk);
            return tk === 'YYYY' ? '(\\d{4})' : '(\\d{2})';
        }
        return tk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })}$`);
    const hasDate = fields.some(f => /^(YYYY|MM|DD)$/.test(f)), hasSeconds = fields.includes('ss');
    return {
        isDate: hasDate,
        parse: tok => {
            const m = re.exec(tok);
            if (!m)
                return undefined;
            const f = Object.fromEntries(fields.map((k, i) => [k, +m[i + 1]]));
            const [y, mo, d, h, mi, se] = [f.YYYY ?? 1970, f.MM ?? 1, f.DD ?? 1, f.HH ?? 0, f.mm ?? 0, f.ss ?? 0];
            const t = Date.UTC(y, mo - 1, d, h, mi, se);
            const u = new Date(t);
            return u.getUTCFullYear() === y && u.getUTCMonth() === mo - 1 && u.getUTCDate() === d && h < 24 && mi < 60 && se < 60 ? t : unread();
        },
        show: t => {
            const s = new Date(t).toISOString();
            if (!hasDate)
                return s.slice(11, hasSeconds ? 19 : 16);
            return s.slice(11, 16) === '00:00' ? s.slice(0, 10) : `${s.slice(0, 10)} ${s.slice(11, 16)}`;
        },
    };
};
const DURATION = /^(\d+(?:\.\d+)?)(ms|[smhdw])$/;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function gantt(head, rows, room) {
    exact(head, /^gantt$/);
    let title, section = '', format;
    let weekend = 6;
    const excludes = [];
    const raw = [];
    for (const { t } of rows) {
        const ti = keyword(t, 'title'), se = keyword(t, 'section'), df = keyword(t, 'dateFormat'), ex = keyword(t, 'excludes');
        if (ti !== undefined) {
            title = once(title, clean(ti));
            continue;
        }
        if (se !== undefined) {
            section = clean(se);
            continue;
        }
        if (df !== undefined) {
            format = once(format, df.trim());
            continue;
        }
        if (ex !== undefined) {
            excludes.push(...ex.split(/[\s,]+/).filter(Boolean));
            continue;
        }
        if (/^weekend\s+(friday|saturday)$/.test(t)) {
            weekend = t.endsWith('friday') ? 5 : 6;
            continue;
        }
        // Only how the axis is labelled: the drawing has its own.
        if (/^(axisFormat|tickInterval|todayMarker|weekday)\s+\S/.test(t))
            continue;
        const at = t.indexOf(':');
        const name = at < 0 ? '' : clean(t.slice(0, at));
        if (!name)
            unread();
        raw.push({ name, section, tokens: t.slice(at + 1).split(',').map(s => s.trim()) });
    }
    const fmt = reader(format ?? 'YYYY-MM-DD');
    const date = fmt.parse;
    for (const x of excludes)
        if (x !== 'weekends' && !DAYS.includes(x) && !(/^\d{4}-\d{2}-\d{2}$/.test(x) && reader('YYYY-MM-DD').parse(x) !== undefined))
            unread();
    const tasks = [];
    for (const { name, section, tokens } of raw) {
        const tags = [];
        while (/^(done|active|crit|milestone|vert)$/.test(tokens[0] ?? ''))
            tags.push(tokens.shift());
        const isStart = (s) => date(s) !== undefined || /^after(\s+[\w-]+)+$/.test(s);
        const isEnd = (s) => date(s) !== undefined || DURATION.test(s) || /^until(\s+[\w-]+)+$/.test(s);
        const n = tokens.length;
        if (n < 1 || n > 3)
            unread();
        const [id, start, end] = n === 3 ? tokens : n === 2 ? [undefined, tokens[0], tokens[1]] : [undefined, '', tokens[0]];
        if (!isEnd(end) || (n > 1 && !isStart(start)) || (id !== undefined && (!/^[\w-]+$/.test(id) || date(id) !== undefined || DURATION.test(id))))
            unread();
        if (id !== undefined && tasks.some(k => k.id === id))
            unread();
        tasks.push({ name, section, tags, id, start: n === 1 ? 'previous' : start.startsWith('after') ? start.split(/\s+/).slice(1) : start, end });
    }
    if (!tasks.length)
        unread();
    const isExcluded = (t) => {
        const w = new Date(t).getUTCDay(), iso = w || 7;
        return (excludes.includes('weekends') && (iso === weekend || iso === weekend + 1)) || excludes.includes(DAYS[w]) || excludes.includes(new Date(t).toISOString().slice(0, 10));
    };
    const refs = (ids) => ids.map(id => tasks.find(x => x.id === id) ?? unread());
    for (let pass = 0; pass <= tasks.length; pass++) {
        for (const [k, task] of tasks.entries()) {
            if (task.to !== undefined)
                continue;
            let from;
            if (task.start === 'previous')
                from = k === 0 ? unread() : tasks[k - 1].to;
            else if (typeof task.start === 'string')
                from = date(task.start);
            else {
                const ends = refs(task.start).map(d => d.to);
                from = ends.includes(undefined) ? undefined : Math.max(...ends);
            }
            if (from === undefined)
                continue;
            const m = DURATION.exec(task.end);
            let to;
            if (m)
                to = from + Math.round(+m[1] * UNIT[m[2]]);
            else if (task.end.startsWith('until')) {
                // The earliest start of the tasks named.
                const starts = refs(task.end.split(/\s+/).slice(1)).map(d => d.from);
                to = starts.includes(undefined) ? undefined : Math.min(...starts);
            }
            else
                to = date(task.end);
            if (to === undefined)
                continue;
            // Each excluded day inside a task, by its duration, pushes its end out a day; a written end date stays. Past ten
            // years it stops: every day excluded would never end, and a huge duration would hold up the drawing.
            if (excludes.length && !/^\d{4}-\d{2}-\d{2}$/.test(task.end)) {
                for (let day = from + DAY; day <= to; day += DAY) {
                    if (to - from > 3660 * DAY)
                        unread();
                    if (isExcluded(day))
                        to += DAY;
                }
            }
            if (to < from)
                unread();
            task.from = from;
            task.to = to;
        }
    }
    if (tasks.some(k => k.to === undefined))
        unread();
    const lo = Math.min(...tasks.map(k => k.from)), hi = Math.max(...tasks.map(k => k.to), lo + (fmt.isDate ? DAY : 60000));
    const [a, b] = [fmt.show(lo), fmt.show(hi)];
    const label = (k) => (k.section ? '  ' : '') + k.name;
    const nameW = longest(tasks.map(label));
    const span = (k) => `${fmt.show(k.from)} – ${fmt.show(k.to)}`;
    const tagged = (k) => { const g = k.tags.filter(x => x !== 'milestone'); return g.length ? ` [${g.join(', ')}]` : ''; };
    // The bar takes what the frame, the names and the dates leave of the room, in steps of 10 so a resize keeps the cache.
    const W = Math.max(a.length + b.length + 3, Math.min(60, Math.floor(room / 10) * 10 - 7 - nameW - 4 - longest(tasks.map(k => span(k) + tagged(k)))));
    const out = title === undefined ? [] : [title];
    out.push(`${pad('', nameW)} │${a}${'─'.repeat(W - a.length - b.length)}${b}│`);
    let last;
    for (const k of tasks) {
        if (k.section !== last && k.section)
            out.push(`── ${k.section}`);
        last = k.section;
        const s = Math.min(W - 1, Math.floor((k.from - lo) / (hi - lo) * W));
        const e = Math.min(W, Math.max(s + 1, Math.ceil((k.to - lo) / (hi - lo) * W)));
        const bar = k.tags.includes('milestone') ? ' '.repeat(s) + '◆' : k.tags.includes('vert') ? ' '.repeat(s) + '┆' : ' '.repeat(s) + '█'.repeat(e - s);
        out.push(`${pad(label(k), nameW)} │${pad(bar, W)}│ ${span(k)}${tagged(k)}`);
    }
    return out.join('\n');
}
function timeline(head, rows) {
    exact(head, /^timeline(\s+(LR|TD))?$/);
    const out = [];
    let title, isOpen = false, periods = 0;
    const flush = (events) => events.forEach((e, k) => out.push(`${k === events.length - 1 ? '└─' : '├─'} ${e}`));
    let events = [];
    for (const { t } of rows) {
        const ti = keyword(t, 'title'), se = keyword(t, 'section');
        if (ti !== undefined) {
            title = once(title, clean(ti));
            continue;
        }
        if (se !== undefined) {
            flush(events);
            events = [];
            isOpen = false;
            out.push(`── ${clean(se)}`);
            continue;
        }
        const parts = t.split(':').map(clean);
        if (t.startsWith(':')) {
            if (!isOpen || parts.slice(1).some(p => !p))
                unread();
            events.push(...parts.slice(1));
            continue;
        }
        flush(events);
        events = parts.slice(1);
        if (!parts[0] || events.some(p => !p))
            unread();
        out.push(parts[0]);
        isOpen = true;
        periods++;
    }
    flush(events);
    if (!periods)
        unread();
    return [...(title === undefined ? [] : [title]), ...out].join('\n');
}
const SHAPES = { '((': '))', '))': '((', '[': ']', '(': ')', ')': '(', '{{': '}}' };
function mindmap(head, rows) {
    exact(head, /^mindmap$/);
    const text = (t) => {
        const m = /^([\w-]*)(\(\(|\)\)|\[|\(|\)|\{\{)(.*?)(\)\)|\(\(|\]|\)|\(|\}\})$/.exec(t);
        if (!m)
            return /[()[\]{}]/.test(t) ? unread() : clean(t);
        if (SHAPES[m[2]] !== m[4])
            unread();
        const inner = unquote(m[3].trim());
        return !inner || /[()[\]{}]/.test(inner) ? unread() : inner;
    };
    const stack = [];
    let root;
    for (const { t, indent } of rows) {
        // An icon or a class on the line above: styling, no text.
        if (/^::(icon\(.*\)|:[\w-]+)$/.test(t))
            continue;
        const node = { text: text(t), kids: [], indent };
        while (stack.length && stack[stack.length - 1].indent >= indent)
            stack.pop();
        if (stack.length)
            stack[stack.length - 1].kids.push(node);
        else
            root = root ? unread() : node;
        stack.push(node);
    }
    if (!root)
        unread();
    return forest([root]);
}
const attrs = (rest, allowed) => {
    const out = {};
    const re = /\s*(\w+)\s*:\s*(?:"([^"]*)"|(\w+))\s*/y;
    for (let i = 0; i < rest.length;) {
        re.lastIndex = i;
        const m = re.exec(rest);
        if (!m || !allowed.includes(m[1]) || m[1] in out)
            return unread();
        out[m[1]] = clean(m[2] ?? m[3]);
        i = re.lastIndex;
    }
    if (out.type && !/^(NORMAL|REVERSE|HIGHLIGHT)$/.test(out.type))
        unread();
    return out;
};
const tidy = (...parts) => parts.filter(Boolean).join(' ');
function gitGraph(head, rows) {
    exact(head, /^gitGraph(\s+(LR|TB|BT))?:?$/);
    const names = ['main'], events = [{ kind: 'start', col: 0, label: 'main' }];
    const commits = new Map();
    let cur = 0;
    const name = (s) => { const m = /^(?:"([^"]+)"|([^\s":]+))(.*)$/.exec(s); return m ? [m[1] ?? m[2], m[3]] : unread(); };
    const known = (n) => { const c = names.indexOf(n); return c < 0 ? unread() : c; };
    const note = (a) => tidy(a.tag && `[${a.tag}]`, a.type && a.type !== 'NORMAL' && `(${a.type.toLowerCase()})`);
    const remember = (id, isMerge) => {
        if (id === undefined)
            return;
        if (commits.has(id))
            unread();
        commits.set(id, { col: cur, isMerge });
    };
    for (const { t } of rows) {
        const m = /^(commit|branch|checkout|switch|merge|cherry-pick)(?:\s+(.*))?$/.exec(t);
        if (!m)
            unread();
        const rest = m[2] ?? '';
        switch (m[1]) {
            case 'commit': {
                const a = attrs(rest, ['id', 'tag', 'msg', 'type']);
                remember(a.id, false);
                events.push({ kind: 'commit', col: cur, label: tidy(a.id, a.msg, note(a)) });
                break;
            }
            case 'branch': {
                const [n, more] = name(rest);
                if (more.trim() || names.includes(n))
                    unread();
                events.push({ kind: 'branch', col: names.length, other: cur, label: `branch ${n}` });
                cur = names.push(n) - 1;
                break;
            }
            case 'merge': {
                const [n, more] = name(rest);
                const a = attrs(more, ['id', 'tag', 'type']);
                const src = known(n);
                if (src === cur)
                    unread();
                remember(a.id, true);
                events.push({ kind: 'merge', col: cur, other: src, label: tidy(`merge ${n}`, a.id !== undefined && `(${a.id})`, note(a)) });
                break;
            }
            case 'cherry-pick': {
                const a = attrs(rest, ['id', 'parent', 'tag']);
                const from = commits.get(a.id ?? unread());
                // A merge commit is picked by naming the parent it is taken from.
                if (!from || from.col === cur || from.isMerge !== (a.parent !== undefined))
                    unread();
                events.push({ kind: 'pick', col: cur, label: tidy(`cherry-pick ${a.id}`, a.parent && `(parent ${a.parent})`, a.tag && `[${a.tag}]`) });
                break;
            }
            default: {
                const [n, more] = name(rest);
                if (more.trim())
                    unread();
                cur = known(n);
            }
        }
    }
    if (events.length < 2)
        unread();
    // A branch runs from its first row to the last one that commits on it, merges it or branches from it.
    const last = names.map(() => 0);
    events.forEach((e, r) => { for (const c of [e.col, e.other])
        if (c !== undefined)
            last[c] = r; });
    const first = names.map((_, c) => events.findIndex(e => e.col === c));
    const width = names.length;
    return events.map((e, r) => {
        const g = names.map((_, c) => (first[c] <= r && r <= last[c] ? '│' : ' ')), f = names.map(() => ' ');
        const join = (a, b) => {
            for (let c = a; c < b; c++)
                f[c] = '─';
            for (let c = a + 1; c < b; c++)
                g[c] = g[c] === '│' ? '┼' : '─';
        };
        if (e.kind === 'start')
            g[0] = '┬';
        else if (e.kind === 'commit' || e.kind === 'pick')
            g[e.col] = '●';
        else if (e.kind === 'branch') {
            g[e.other] = '├';
            g[e.col] = '╮';
            join(e.other, e.col);
        }
        else {
            const s = e.other, t = e.col, goes = last[s] > r;
            g[t] = '●';
            if (s > t) {
                g[s] = goes ? '┤' : '╯';
                join(t, s);
            }
            else {
                g[s] = goes ? '├' : '╰';
                join(s, t);
            }
        }
        return `${g.map((c, i) => (i < width - 1 ? c + f[i] : c)).join('')}  ${e.label}`;
    }).join('\n');
}
function journey(head, rows) {
    exact(head, /^journey$/);
    let title, section = '';
    const tasks = [];
    for (const { t } of rows) {
        const ti = keyword(t, 'title'), se = keyword(t, 'section');
        if (ti !== undefined) {
            title = once(title, clean(ti));
            continue;
        }
        if (se !== undefined) {
            section = clean(se);
            continue;
        }
        const p = t.split(':').map(clean);
        if (p.length < 2 || p.length > 3 || !p[0] || !/^[1-5]$/.test(p[1]))
            unread();
        const actors = p[2] === undefined ? [] : p[2].split(',').map(clean);
        if (p.length === 3 && actors.some(a => !a))
            unread();
        tasks.push({ name: p[0], section, score: +p[1], actors: actors.join(', ') });
    }
    if (!tasks.length)
        unread();
    const label = (k) => (k.section ? '  ' : '') + k.name;
    const nameW = longest(tasks.map(label));
    const out = title === undefined ? [] : [title];
    let last;
    for (const k of tasks) {
        if (k.section !== last && k.section)
            out.push(`── ${k.section}`);
        last = k.section;
        out.push(`${pad(label(k), nameW)}  ${'★'.repeat(k.score)}${'☆'.repeat(5 - k.score)}  ${k.actors}`);
    }
    return out.join('\n');
}
const STYLE = /^(?:(?:radius|color|stroke-color|stroke-width)\s*:\s*[#\w.]+\s*(?:,\s*)?)+$/;
function quadrantChart(head, rows) {
    exact(head, /^quadrantChart$/);
    let title, x, y;
    const quads = [];
    const points = [];
    const axis = (s) => { const m = /^(.+?)(?:\s*-->\s*(.+))?$/.exec(s); return [unquote(m[1]), ...(m[2] === undefined ? [] : [unquote(m[2])])]; };
    for (const { t } of rows) {
        const ti = keyword(t, 'title'), xa = keyword(t, 'x-axis'), ya = keyword(t, 'y-axis'), q = /^quadrant-([1-4])\s+(.+)$/.exec(t);
        const p = /^(.+?)(?::::[\w-]+)?\s*:\s*\[\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\s*\](?:\s+(.*))?$/.exec(t);
        if (ti !== undefined)
            title = once(title, clean(ti));
        else if (xa !== undefined)
            x = once(x, axis(xa));
        else if (ya !== undefined)
            y = once(y, axis(ya));
        else if (q)
            quads[+q[1] - 1] = once(quads[+q[1] - 1], unquote(q[2]));
        else if (/^classDef\s+[\w-]+\s+\S/.test(t))
            continue;
        else if (p && (p[4] === undefined || STYLE.test(p[4])) && +p[2] <= 1 && +p[3] <= 1)
            points.push({ name: unquote(p[1]), x: p[2], y: p[3] });
        else
            unread();
    }
    const [q1 = '', q2 = '', q3 = '', q4 = ''] = quads;
    const cw = Math.max(26, longest([q1, q2, q3, q4]) + 3), ch = 6, W = 2 * cw + 1, H = 2 * ch + 1;
    const grid = Array.from({ length: H }, (_, r) => Array.from({ length: W }, (_, c) => (r === ch ? (c === cw ? '┼' : '─') : c === cw ? '│' : ' ')));
    const taken = grid.map(r => r.map(c => c !== ' '));
    const put = (r, c, s) => [...s].forEach((chr, i) => { grid[r][c + i] = chr; taken[r][c + i] = true; });
    put(0, 1, q2);
    put(0, W - 1 - q1.length, q1);
    put(H - 1, 1, q3);
    put(H - 1, W - 1 - q4.length, q4);
    // Dots go in the cells inside the quadrants, never on a divider or a quadrant name.
    const n = 2 * (ch - 1), m = 2 * cw;
    const spot = points.map(p => {
        const c = Math.min(m - 1, Math.floor(+p.x * m)), k = Math.min(n - 1, Math.floor(+p.y * n)), r = n - 1 - k;
        return { ...p, c: c < cw ? c : c + 1, r: r < ch - 1 ? r + 1 : r + 2 };
    });
    let isCrowded = false;
    for (const s of spot) {
        if (taken[s.r][s.c])
            isCrowded = true;
        else
            put(s.r, s.c, '●');
    }
    // A name goes right of its dot, else left; it needs a free cell around it, never on a divider or another name.
    const free = (r, a, b) => { for (let c = a; c <= b; c++)
        if (c < 0 || c >= W || taken[r][c])
            return false; return true; };
    const names = [];
    if (!isCrowded)
        for (const s of spot) {
            const len = s.name.length;
            const right = free(s.r, s.c + 1, s.c + 1 + len) && (s.c + 2 + len >= W || free(s.r, s.c + 2 + len, s.c + 2 + len));
            const left = free(s.r, s.c - 1 - len, s.c - 1) && (s.c - 2 - len < 0 || free(s.r, s.c - 2 - len, s.c - 2 - len));
            if (!right && !left) {
                isCrowded = true;
                break;
            }
            const [a, b] = right ? [s.c + 1, s.c + 1 + len] : [s.c - 1 - len, s.c - 1];
            for (let c = a; c <= b; c++)
                taken[s.r][c] = true;
            names.push([s.name, s.r, right ? a + 1 : a]);
        }
    if (!isCrowded)
        for (const [name, r, c] of names)
            put(r, c, name);
    const box = grid.map((row, r) => `${r === ch ? '├' : '│'}${row.join('')}${r === ch ? '┤' : '│'}`);
    const out = title === undefined ? [] : [title];
    if (y?.[1] !== undefined)
        out.push(`↑ ${y[1]}`);
    out.push(`┌${'─'.repeat(cw)}┬${'─'.repeat(cw)}┐`, ...box, `└${'─'.repeat(cw)}┴${'─'.repeat(cw)}┘`);
    if (y)
        out.push(`↓ ${y[0]}`);
    if (x) {
        const l = `← ${x[0]}`, r = x[1] === undefined ? '' : `${x[1]} →`;
        out.push(l + ' '.repeat(Math.max(2, W + 2 - l.length - r.length)) + r);
    }
    if (isCrowded)
        out.push(...spot.map(s => `  ${s.name} (${s.x}, ${s.y})`));
    return out.join('\n');
}
