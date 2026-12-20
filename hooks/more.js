// The other Mermaid types drawn as text: kanban, packet, requirementDiagram, block, architecture, C4, sankey, radar and
// treemap. Same rule as charts.ts: a line that isn't read whole makes the chart '' and the source shows.
import { args, bar, beside, box, clean, exact, forest, keyword, longest, lpad, once, pad, unquote, unread, wrap } from './chartkit';
const title = (t, have) => { const ti = keyword(t, 'title'); return ti === undefined ? undefined : once(have, clean(ti)); };
const heading = (t) => (t === undefined ? [] : [t]);
// An id is a name only the source needs: the drawing shows the label, or the id where there is none.
const NAME = String.raw `[\w-]+|"[^"]*"`;
function kanban(head, rows) {
    exact(head, /^kanban$/);
    const columns = [];
    const base = rows[0]?.indent ?? 0;
    const text = (t) => {
        const m = /^(.*?)\s*@\{(.*)\}$/.exec(t);
        const body = (m?.[1] ?? t).trim();
        const b = /^([\w-]*)\[(.*)\]$/.exec(body);
        const label = b ? clean(b[2]) : /[[\]{}]/.test(body) ? unread() : clean(body);
        if (!label)
            unread();
        return m ? `${label} (${clean(m[2])})` : label;
    };
    for (const { t, indent } of rows) {
        const col = columns[columns.length - 1];
        if (indent === base)
            columns.push({ title: text(t), cards: [] });
        else if (indent < base || !col)
            unread();
        else {
            col.indent ??= indent;
            if (col.indent !== indent)
                unread();
            col.cards.push(text(t));
        }
    }
    if (!columns.length)
        unread();
    return beside(columns.map(c => box(c.cards.length ? c.cards.map(k => `• ${k}`) : [''], c.title))).join('\n');
}
function packet(head, rows) {
    exact(head, /^packet(-beta)?$/);
    let heading_, next = 0;
    const fields = [];
    for (const { t } of rows) {
        const ti = title(t, heading_);
        if (ti !== undefined) {
            heading_ = ti;
            continue;
        }
        const m = /^(\+(\d+)|(\d+)(?:-(\d+))?)\s*:\s*"([^"]*)"$/.exec(t) ?? unread();
        const start = m[2] ? next : +m[3];
        const end = m[2] ? next + +m[2] - 1 : m[4] === undefined ? start : +m[4];
        if (end < start)
            unread();
        next = end + 1;
        fields.push({ range: start === end ? `${start}` : `${start}-${end}`, name: clean(m[5]) });
    }
    if (!fields.length)
        unread();
    const w = longest(fields.map(f => f.range));
    return [...heading(heading_), ...fields.map(f => `${lpad(f.range, w)} │ ${f.name}`)].join('\n');
}
const REQUIREMENT = /^(requirement|functionalRequirement|interfaceRequirement|performanceRequirement|physicalRequirement|designConstraint)$/;
const RELATION = /^(contains|copies|derives|satisfies|refines|verifies|traces)$/;
function requirementDiagram(head, rows) {
    exact(head, /^requirementDiagram$/);
    const names = new Map();
    const order = [];
    const relations = [];
    let current, allowed = [];
    const nameOf = (s) => unquote(s);
    for (const { t } of rows) {
        if (!current && (/^(style|classDef|class)\s/.test(t) || /^direction\s+(TB|BT|LR|RL)$/.test(t)))
            continue;
        if (current) {
            if (t === '}') {
                current = undefined;
                continue;
            }
            const f = /^(\w+)\s*:\s*(.*)$/.exec(t);
            if (!f || !allowed.includes(f[1].toLowerCase()) || !f[2].trim())
                return unread();
            current.push(`${f[1]}: ${unquote(f[2])}`);
            continue;
        }
        const b = new RegExp(`^(\\w+)\\s+(${NAME})(?::::\\w+)?\\s*\\{$`).exec(t);
        if (b) {
            const isElement = b[1] === 'element';
            if (!isElement && !REQUIREMENT.test(b[1]))
                unread();
            allowed = isElement ? ['type', 'docref'] : ['id', 'text', 'risk', 'verifymethod'];
            const name = nameOf(b[2]);
            if (names.has(name))
                unread();
            current = [`«${b[1]}»`, name];
            names.set(name, current);
            order.push(current);
            continue;
        }
        const r = new RegExp(`^(${NAME})\\s+-\\s+(\\w+)\\s+->\\s+(${NAME})$`).exec(t);
        const l = new RegExp(`^(${NAME})\\s+<-\\s+(\\w+)\\s+-\\s+(${NAME})$`).exec(t);
        const m = r ?? l ?? unread();
        const [from, to] = r ? [nameOf(m[1]), nameOf(m[3])] : [nameOf(m[3]), nameOf(m[1])];
        if (!RELATION.test(m[2]) || !names.has(from) || !names.has(to))
            unread();
        relations.push(`${from} ──${m[2]}──► ${to}`);
    }
    if (current || !order.length)
        unread();
    return [...order.flatMap(o => box(o.slice(1), o[0])), ...(relations.length ? ['', ...relations] : [])].join('\n');
}
// The delimiters of a block's shape, longest first; a shape is only the outline, so each is drawn as a box.
const OUTLINES = ['(((|)))', '((|))', '([|])', '[[|]]', '[(|)]', '{{|}}', '[/|/]', '[/|\\]', '[\\|\\]', '[\\|/]', '<[|]>', '>|]', '[|]', '(|)', '{|}'].map(p => p.split('|'));
const ARROWS = { right: '→', left: '←', up: '↑', down: '↓', x: '↔', y: '↕' };
function block(head, rows) {
    exact(head, /^block(-beta)?$/);
    const root = { label: '', span: 1, isSpace: false, kids: [] };
    const stack = [root];
    const ids = new Map();
    const edges = [];
    const known = (id, label) => { if (ids.has(id))
        unread(); ids.set(id, label); };
    for (const { t } of rows) {
        const c = /^columns\s+(\d+)$/.exec(t);
        if (c) {
            const here = stack[stack.length - 1];
            here.columns = once(here.columns, +c[1]);
            continue;
        }
        if (/^(style|classDef|class)\s/.test(t))
            continue;
        const e = /^(\w+)\s*(?:--\s*"([^"]*)"\s*-->|-->)\s*(\w+)$/.exec(t);
        if (e) {
            edges.push([e[1], e[2] ?? '', e[3]]);
            continue;
        }
        for (let i = 0; i < t.length;) {
            const rest = t.slice(i);
            const ws = /^\s+/.exec(rest);
            if (ws) {
                i += ws[0].length;
                continue;
            }
            // A group: `block:id`, or `block:id:2` across two columns, up to its `end`.
            const g = /^block(?::(\w+))?(?::(\d+))?(?=\s|$)/.exec(rest);
            if (g) {
                if (g[1])
                    known(g[1], g[1]);
                const kid = { label: '', span: g[2] === undefined ? 1 : +g[2], isSpace: false, kids: [] };
                stack[stack.length - 1].kids.push(kid);
                stack.push(kid);
                i += g[0].length;
                continue;
            }
            if (/^end(?=\s|$)/.test(rest)) {
                if (stack.length < 2)
                    unread();
                stack.pop();
                i += 3;
                continue;
            }
            const m = /^(\w+)/.exec(rest) ?? unread();
            let j = m[0].length, label, arrows = '';
            for (const [open, close] of OUTLINES) {
                if (!rest.startsWith(open, j))
                    continue;
                const q = rest[j + open.length] === '"';
                const from = j + open.length + (q ? 1 : 0);
                const to = rest.indexOf(q ? '"' : close, from);
                if (to < 0 || (q && !rest.startsWith(close, to + 1)) || (!q && /["]/.test(rest.slice(from, to))))
                    continue;
                label = rest.slice(from, to);
                j = to + (q ? 1 : 0) + close.length;
                if (open === '<[') {
                    const d = /^\(([a-z]+(?:\s*,\s*[a-z]+)*)\)/.exec(rest.slice(j)) ?? unread();
                    arrows = d[1].split(/\s*,\s*/).map(x => ARROWS[x] ?? unread()).join('');
                    j += d[0].length;
                }
                break;
            }
            const sp = /^:(\d+)/.exec(rest.slice(j));
            if (sp)
                j += sp[0].length;
            const text = clean((label ?? m[1]).replace(/&nbsp;/g, ' '));
            const isSpace = m[1] === 'space' && label === undefined;
            const span = sp ? +sp[1] : 1;
            if (!span || (!text && !arrows))
                unread();
            if (!isSpace)
                known(m[1], text || m[1]);
            stack[stack.length - 1].kids.push({ label: [text, arrows].filter(Boolean).join(' '), span, isSpace });
            i += j;
        }
    }
    if (stack.length > 1)
        unread();
    // Each column is as wide as the widest label or group needs it, a span sharing its columns' gaps.
    const draw = (b) => {
        const kids = b.kids;
        const per = b.columns ?? kids.reduce((n, k) => n + k.span, 0);
        if (!kids.some(k => !k.isSpace) || kids.some(k => k.span > per))
            unread();
        const inner = kids.map(k => (k.kids ? draw(k) : undefined));
        const unit = Math.max(...kids.map((k, n) => (k.isSpace ? 0 : Math.ceil(((inner[n] ? longest(inner[n]) + 4 : k.label.length + 4) - (k.span - 1) * 2) / k.span))));
        const lines = [];
        let row = [], used = 0;
        const flush = () => { if (row.length)
            lines.push(...beside(row)); row = []; used = 0; };
        kids.forEach((k, n) => {
            if (used + k.span > per)
                flush();
            const w = k.span * unit + (k.span - 1) * 2;
            const content = inner[n];
            row.push(k.isSpace ? Array.from({ length: 3 }, () => ' '.repeat(w)) : content ? box(content.map(l => pad(l, w - 4))) : box([pad(' '.repeat(Math.floor((w - 4 - k.label.length) / 2)) + k.label, w - 4)]));
            used += k.span;
        });
        flush();
        return lines;
    };
    const lines = draw(root);
    const named = (id) => ids.get(id) ?? unread();
    return [...lines, ...(edges.length ? ['', ...edges.map(([a, label, b]) => `${named(a)} ──${label}──► ${named(b)}`.replace('────►', '──►'))] : [])].join('\n');
}
function architecture(head, rows) {
    exact(head, /^architecture(-beta)?$/);
    const nodes = new Map();
    const roots = [];
    const edges = [];
    const decl = /^(group|service|junction)\s+(\w+)(?:\([^)]*\))?(?:\[([^\]]*)\])?(?:\s+in\s+(\w+))?$/;
    for (const { t } of rows) {
        // Only where the services sit.
        if (/^align\s+(row|column)\s+\w+(\s+\w+)+$/.test(t))
            continue;
        const d = decl.exec(t);
        if (d) {
            if (nodes.has(d[2]) || (d[1] === 'junction' && d[3] !== undefined))
                unread();
            const parent = d[4] === undefined ? undefined : nodes.get(d[4]) ?? unread();
            const label = d[3] === undefined ? d[2] : clean(d[3]);
            if (!label)
                unread();
            const node = { id: d[2], text: d[1] === 'group' ? `■ ${label}` : d[1] === 'junction' ? `◦ ${label}` : `• ${label}`, kids: [] };
            if (parent && !parent.text.startsWith('■'))
                unread();
            nodes.set(d[2], node);
            (parent?.kids ?? roots).push(node);
            continue;
        }
        const e = /^(\w+)(?:\{group\})?:[LRTB]\s*(<?)--(>?)\s*[LRTB]:(\w+)(?:\{group\})?$/.exec(t) ?? unread();
        const name = (id) => nodes.get(id)?.text.replace(/^\S+ /, '') ?? unread();
        edges.push(`${name(e[1])} ${e[2] ? (e[3] ? '◄─►' : '◄──') : e[3] ? '──►' : '───'} ${name(e[4])}`);
    }
    if (!roots.length)
        unread();
    return [forest(roots), ...(edges.length ? ['', ...edges] : [])].join('\n');
}
// C4: the name of an element macro is its kind, shown as written.
const ELEMENT = /^(Person|System|Container|Component)(Db|Queue)?(_Ext)?$/;
const BOUNDARY = /(Boundary|Node)(_[LR])?$/;
const REL = /^(Rel|BiRel)(_[UDLR]|_Back)?$/;
function c4(head, rows) {
    exact(head, /^C4(Context|Container|Component|Dynamic|Deployment)$/);
    let heading_;
    const top = { lines: [], kids: [] };
    const stack = [top];
    const labels = new Map();
    const relations = [];
    for (const { t } of rows) {
        const ti = title(t, heading_);
        if (ti !== undefined) {
            heading_ = ti;
            continue;
        }
        if (t === '}') {
            if (stack.length < 2)
                unread();
            stack.pop();
            continue;
        }
        // Styling and layout macros carry no text.
        if (/^(Update(Element|Rel)Style|UpdateLayoutConfig|LAYOUT_\w+|SHOW_LEGEND|HIDE_STEREOTYPE)\(.*\)$/.test(t))
            continue;
        const m = /^(\w+)\((.*)\)(\s*\{)?$/.exec(t) ?? unread();
        // A tag, a sprite and a link style or open the element: no text in them.
        const a = args(m[2]).filter(x => !/^\$(tags|sprite|link)\s*=/.test(x));
        if (a.some(x => x.startsWith('$')))
            unread();
        const macro = m[1];
        if (REL.test(macro)) {
            if (m[3] || a.length < 3 || a.length > 5)
                unread();
            const [from, to, label, tech, descr] = a;
            const name = (id) => labels.get(id) ?? unread();
            relations.push(`${name(from)} ──${[label, tech && `[${tech}]`].filter(Boolean).join(' ')}──► ${name(to)}${descr ? `: ${descr}` : ''}`);
            continue;
        }
        const isBox = !!m[3];
        if (isBox ? !BOUNDARY.test(macro) : !ELEMENT.test(macro))
            unread();
        if (a.length < 2 || !a[0] || labels.has(a[0]) || (!isBox && a.length > 4))
            unread();
        labels.set(a[0], a[1]);
        // Past the label: a technology in square brackets (containers, components, nodes), then the description.
        const [, label, ...more] = a.map((x, i) => (i > 1 && !x ? '' : x));
        const hasTech = /^(Container|Component)/.test(macro) || BOUNDARY.test(macro);
        const detail = more.flatMap((x, i) => (!x ? [] : hasTech && i === 0 ? [`[${x}]`] : wrap(x, 44)));
        const item = isBox ? { lines: detail, kids: [], title: `${label} «${macro}»` } : { lines: [`«${macro}»`, label, ...detail] };
        stack[stack.length - 1].kids.push(item);
        if (isBox)
            stack.push(item);
    }
    if (stack.length > 1)
        unread();
    const draw = (i) => (i.kids ? box([...i.lines, ...i.kids.flatMap(draw)], i.title) : box(i.lines));
    const body = top.kids.flatMap(draw);
    if (!body.length)
        unread();
    return [...heading(heading_), ...body, ...(relations.length ? ['', ...relations] : [])].join('\n');
}
// One CSV line: fields in quotes may hold commas; a doubled quote is left unread.
function csv(line) {
    if (line.includes('""'))
        unread();
    return args(line);
}
function sankey(head, rows) {
    exact(head, /^sankey(-beta)?$/);
    const flows = rows.map(({ t }) => {
        const f = csv(t);
        if (f.length !== 3 || !f[0] || !f[1] || !/^\d+(\.\d+)?$/.test(f[2]))
            unread();
        return { from: f[0], to: f[1], value: f[2], n: +f[2] };
    });
    if (!flows.length)
        unread();
    const max = Math.max(...flows.map(f => f.n)), fw = longest(flows.map(f => f.from)), tw = longest(flows.map(f => f.to)), vw = longest(flows.map(f => f.value));
    // The arrows line up: a short value is followed by dashes.
    return flows.map(f => `${pad(f.from, fw)} ──${f.value}${'─'.repeat(vw - f.value.length)}──► ${pad(f.to, tw)}  ${bar(max > 0 ? f.n / max : 0, 20, f.n > 0)}`).join('\n');
}
// `id`, `id["Label"]` or `id[Label]`.
const ENTRY = /(\w+)(?:\[(?:"([^"]*)"|([^\]"]*))\])?/g;
function radar(head, rows) {
    exact(head, /^radar(-beta)?$/);
    let heading_, min = 0, max;
    const axes = [], axisIds = [];
    const curves = [];
    for (const { t } of rows) {
        const ti = title(t, heading_);
        if (ti !== undefined) {
            heading_ = ti;
            continue;
        }
        const ax = /^axis\s+(.+)$/.exec(t);
        const cu = /^curve\s+(.+)$/.exec(t);
        const num = /^(max|min)\s+(-?\d+(?:\.\d+)?)$/.exec(t);
        if (ax) {
            const found = [...ax[1].matchAll(ENTRY)];
            if (!found.length || ax[1].replace(ENTRY, '').replace(/[\s,]/g, ''))
                unread();
            axes.push(...found.map(m => clean(m[2] ?? m[3] ?? m[1])));
            axisIds.push(...found.map(m => m[1]));
        }
        else if (cu) {
            // `a["A"]{1, 2}, b["B"]{3, 4}`: each curve is a name and its values in braces.
            const found = [...cu[1].matchAll(new RegExp(`${ENTRY.source}\\s*\\{([^{}]*)\\}`, 'g'))];
            if (!found.length || cu[1].replace(new RegExp(`${ENTRY.source}\\s*\\{([^{}]*)\\}`, 'g'), '').replace(/[\s,]/g, ''))
                unread();
            for (const c of found) {
                let values = c[4].split(',').map(v => v.trim());
                // `{ axis3: 30, axis1: 20 }`: each value by the id of its axis, in any order.
                if (values.every(v => /^\w+\s*:\s*-?\d/.test(v))) {
                    const named = new Map(values.map(v => v.split(/\s*:\s*/)));
                    if (named.size !== values.length)
                        unread();
                    values = axisIds.map(id => named.get(id) ?? unread());
                    if (named.size !== axisIds.length)
                        unread();
                }
                if (values.some(v => !/^-?\d+(\.\d+)?$/.test(v)))
                    unread();
                curves.push({ label: clean(c[2] ?? c[3] ?? c[1]), values });
            }
        }
        else if (num) {
            if (num[1] === 'max')
                max = once(max, +num[2]);
            else
                min = +num[2];
        }
        else if (!/^(showLegend\s+(true|false)|ticks\s+\d+|graticule\s+(circle|polygon))$/.test(t))
            unread();
    }
    if (!axes.length || !curves.length || curves.some(c => c.values.length !== axes.length))
        unread();
    const hi = max ?? Math.max(...curves.flatMap(c => c.values.map(Number)));
    if (!(hi > min))
        unread();
    const aw = longest(axes), vw = longest(curves.flatMap(c => c.values));
    return [...heading(heading_), ...curves.flatMap((c, i) => [...(i ? [''] : []), c.label, ...axes.map((a, k) => `  ${pad(a, aw)}  ${pad(bar((+c.values[k] - min) / (hi - min), 20, +c.values[k] > min), 20)}  ${lpad(c.values[k], vw)}`)])].join('\n');
}
function treemap(head, rows) {
    exact(head, /^treemap(-beta)?$/);
    const roots = [], stack = [];
    for (const { t, indent } of rows) {
        if (/^classDef\s+[\w-]+\s+\S/.test(t))
            continue;
        const m = /^"([^"]*)"(?:\s*:\s*(-?\d+(?:\.\d+)?))?(?::::[\w-]+)?$/.exec(t) ?? unread();
        const node = { text: m[2] === undefined ? clean(m[1]) : `${clean(m[1])}  ${m[2]}`, kids: [], indent };
        while (stack.length && stack[stack.length - 1].indent >= indent)
            stack.pop();
        if (stack.length)
            stack[stack.length - 1].kids.push(node);
        else
            roots.push(node);
        stack.push(node);
    }
    if (!roots.length)
        unread();
    return forest(roots);
}
export { architecture, block, c4, kanban, packet, radar, requirementDiagram, sankey, treemap };
