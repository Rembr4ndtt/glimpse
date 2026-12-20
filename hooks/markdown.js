// Words in backticks after the mark make it inline code, not a block.
const FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const CHECK = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/;
const DASHES = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const QUOTE = /^\s*>\s?/;
// A heading is drawn in one color, so its marks go and a link leaves its words.
const plain = (text) => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '');
const cellsOf = (line) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
// Whether the list that `lines` ends in has numbered items, whatever is nested under them.
function isNumbered(lines) {
    for (let i = lines.length - 1; i >= 0 && ITEM.test(lines[i]); i--)
        if (/^\s*\d/.test(lines[i]))
            return true;
    return false;
}
export function pieces(source) {
    // Front matter reads as code.
    const text = source.replace(/\r\n?/g, '\n').replace(/^---\n([\s\S]*?)\n---(?=\n|$)/, '```yaml\n$1\n```');
    const lines = text.split('\n');
    const out = [];
    let gap = false;
    // The paragraph or list being gathered, and whether the next line may still belong to its last one.
    let open = [];
    let openGap = false;
    let isRunning = false;
    // Inside a list four spaces are its own text, not code.
    let inList = false;
    const add = (piece) => { out.push(piece); gap = false; };
    const flush = () => {
        while (open.length && !open[open.length - 1].trim())
            open.pop();
        if (open.length) {
            const indent = /^ */.exec(open[0])[0].length;
            out.push({ kind: 'text', gap: openGap, indent, text: open.map(l => (l.slice(0, indent).trim() ? l.trimStart() : l.slice(indent))).join('\n') });
        }
        open = [];
        isRunning = false;
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const fence = FENCE.exec(line);
        if (fence) {
            flush();
            const indent = /^\s*/.exec(line)[0].length;
            const body = [line.trim()];
            const mark = fence[1];
            while (++i < lines.length) {
                const l = lines[i];
                const end = l.trim();
                if (end.length >= mark.length && end === mark[0].repeat(end.length))
                    break;
                body.push(l.slice(0, indent).trim() ? l : l.slice(indent));
            }
            add({ kind: 'fence', gap: true, text: body.join('\n') + `\n${mark}` });
            gap = true;
            continue;
        }
        if (!line.trim()) {
            if (open.length)
                open.push('');
            isRunning = false;
            gap = true;
            continue;
        }
        if (line.trimStart().startsWith('<!--')) {
            // Comments are notes to whoever edits the file.
            while (i < lines.length && !lines[i].includes('-->'))
                i++;
            isRunning = false;
            continue;
        }
        const last = open[open.length - 1] ?? '';
        if (ITEM.test(line))
            inList = true;
        else if (!isRunning && /^\S/.test(line))
            inList = false;
        // A line of = or - under a one-line paragraph makes it a heading.
        const under = isRunning && !ITEM.test(last) && !QUOTE.test(last) ? /^ {0,3}(=+|-{2,})\s*$/.exec(line) : null;
        if (under) {
            open.pop();
            flush();
            add({ kind: 'heading', gap: true, level: under[1][0] === '=' ? 1 : 2, text: plain(last.trim()) });
            continue;
        }
        const heading = HEADING.exec(line);
        if (heading) {
            flush();
            add({ kind: 'heading', gap: true, level: heading[1].length, text: plain(heading[2]) });
            continue;
        }
        if (RULE.test(line)) {
            flush();
            add({ kind: 'rule', gap: true });
            gap = true;
            continue;
        }
        if (line.includes('|') && DASHES.test(lines[i + 1] ?? '') && lines[i + 1].includes('|') && cellsOf(line).length === cellsOf(lines[i + 1]).length) {
            flush();
            const head = cellsOf(line);
            const rows = [];
            // Every line up to a blank one or another block is a row, with or without a |.
            for (i += 2; i < lines.length && lines[i].trim() && ![FENCE, HEADING, RULE, ITEM, QUOTE].some(b => b.test(lines[i])); i++) {
                const cells = cellsOf(lines[i]);
                rows.push(head.map((_, at) => cells[at] ?? ''));
            }
            i--;
            add({ kind: 'table', gap: true, head, rows });
            gap = true;
            continue;
        }
        const check = CHECK.exec(line);
        if (check) {
            flush();
            add({ kind: 'check', gap, indent: check[1].length, isDone: check[2] !== ' ', text: check[3] });
            continue;
        }
        const before = out[out.length - 1];
        const item = ITEM.exec(line);
        // A number starts a list only as 1, or inside one: a paragraph may wrap just before "26. ".
        const isItem = !!item && (!isRunning || !/^\d/.test(item[2]) || /^1[.)]$/.test(item[2]) || isNumbered(open));
        // The rest of a check item that the file wrapped.
        if (!open.length && before?.kind === 'check' && !gap && !isItem) {
            before.text += ` ${line.trim()}`;
            continue;
        }
        const isQuote = QUOTE.test(line);
        const isCode = !isRunning && !isItem && !inList && /^( {4}|\t)/.test(line);
        if (isRunning && !isItem && isQuote === QUOTE.test(last) && !/( {2}|\\)$/.test(last) && !(isQuote && !line.replace(QUOTE, '').trim()) && !(isQuote && !last.replace(QUOTE, '').trim())) {
            open[open.length - 1] = `${last.trimEnd()} ${(isQuote ? line.replace(QUOTE, '') : line).trim()}`;
            continue;
        }
        if (isCode) {
            flush();
            const body = [];
            for (; i < lines.length && (/^( {4}|\t)/.test(lines[i]) || !lines[i].trim()); i++)
                body.push(lines[i].replace(/^( {4}|\t)/, ''));
            i--;
            add({ kind: 'fence', gap: true, text: `\`\`\`\n${body.join('\n').trimEnd()}\n\`\`\`` });
            gap = true;
            continue;
        }
        if (!open.length) {
            openGap = gap || !!before && before.kind !== 'check';
            gap = false;
        }
        open.push(line);
        isRunning = true;
    }
    flush();
    return out;
}
// How many lines `text` takes in `width` cells, its words kept whole where they fit.
function linesIn(words, width) {
    let lines = 1;
    let at = 0;
    for (const word of words) {
        if (at && at + 1 + word > width) {
            lines++;
            at = 0;
        }
        lines += Math.floor(Math.max(0, word - 1) / width);
        at = word > width ? word % width || width : at + (at ? 1 : 0) + word;
    }
    return lines;
}
// How wide each column of a table is in `room` cells, two between columns: as wide as its text where all of it fits, else
// each column starts at its longest word and the rest goes, cell by cell, where it makes the table shortest. Undefined
// where a column would be too narrow to read.
export function columnsOf(head, rows, room) {
    // A long table is judged by its first rows.
    const cells = [head, ...rows.slice(0, 80)].map(r => r.map(c => plain(c).split(/\s+/).map(w => w.length)));
    const full = head.map((h, at) => Math.max(1, plain(h).length, ...rows.map(r => plain(r[at]).length)));
    let left = room - 2 * (head.length - 1);
    if (full.reduce((n, w) => n + w, 0) <= left)
        return full;
    const out = head.map((_, at) => Math.min(16, Math.max(3, ...cells.map(r => Math.max(0, ...r[at])))));
    left -= out.reduce((n, w) => n + w, 0);
    if (left < 0)
        return undefined;
    const tall = cells.map(r => r.map((c, at) => linesIn(c, out[at])));
    while (left > 0) {
        // What each column gains a row for, per cell spent, looking a few cells ahead: one cell alone often changes nothing.
        let best = { at: -1, by: 0, gain: 0 };
        for (let at = 0; at < out.length; at++)
            for (let by = 1; by <= Math.min(left, 12, full[at] - out[at]); by++) {
                let gain = 0;
                cells.forEach((r, n) => {
                    const now = tall[n][at];
                    const others = Math.max(1, ...tall[n].filter((_, k) => k !== at));
                    const next = linesIn(r[at], out[at] + by);
                    // A shorter cell counts a little even where another one keeps the row tall.
                    gain += Math.max(now, others) - Math.max(next, others) + (now - next) * 0.1;
                });
                if (gain / by > best.gain)
                    best = { at, by, gain: gain / by };
            }
        if (best.at < 0)
            break;
        out[best.at] += best.by;
        left -= best.by;
        cells.forEach((r, n) => { tall[n][best.at] = linesIn(r[best.at], out[best.at]); });
    }
    return out;
}
// A table as one run of text, for one too long to draw cell by cell: the words alone, wrapped to their columns.
export function flat(rows, widths) {
    const wrap = (text, width) => {
        const lines = [''];
        for (let word of plain(text).split(/\s+/)) {
            if (lines[lines.length - 1] && lines[lines.length - 1].length + 1 + word.length > width)
                lines.push('');
            for (; word.length > width; word = word.slice(width))
                lines.splice(-1, 1, word.slice(0, width), '');
            lines[lines.length - 1] += (lines[lines.length - 1] ? ' ' : '') + word;
        }
        return lines;
    };
    return rows.map(row => {
        const cells = row.map((c, at) => wrap(c, widths[at]));
        return Array.from({ length: Math.max(...cells.map(c => c.length)) }, (_, n) => cells.map((c, at) => (c[n] ?? '').padEnd(widths[at])).join('  ').trimEnd()).join('\n');
    }).join('\n');
}
// A list of long items reads better with a row between them; one of short items stays together, under what leads into it.
export function spread(text, room) {
    const parts = [[]];
    for (const line of text.split('\n')) {
        if (/^[-*+]\s/.test(line))
            parts.push([line]);
        else
            parts[parts.length - 1].push(line);
    }
    const items = parts.slice(1);
    const long = items.filter(i => i[0].length > room * 1.5).length;
    if (items.length < 2 || long * 2 < items.length)
        return [text];
    return parts.map(i => i.join('\n').trim()).filter(Boolean);
}
// Links to files beside this one, as [plan](../plan.md#goals), become whole file: links; a picture becomes a link to it.
export function beside(text, dir) {
    return text.replace(/(`+)[^`][\s\S]*?\1(?!`)|(!?)\[([^\]]*)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g, (all, tick, bang, label, target) => {
        if (tick || /^[a-z][a-z0-9+.-]+:/i.test(target) || /^(#|\/\/)/.test(target))
            return all;
        const file = target.replace(/[#?].*$/, '');
        if (/^(\/|~\/|[A-Za-z]:)/.test(file))
            return bang ? `[${label || file.split('/').pop()}](${file})` : all;
        const path = [];
        for (const part of `${dir.split('/').map(encodeURIComponent).join('/')}/${file}`.split('/')) {
            if (part === '..')
                path.length > 1 && path.pop();
            else if (part !== '.')
                path.push(part);
        }
        return `[${label || file.split('/').pop()}](${path.join('/').replace(/^([A-Za-z])%3A/, '$1:').replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
    });
}
