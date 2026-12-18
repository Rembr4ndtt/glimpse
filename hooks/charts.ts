// Mermaid types beautiful-mermaid doesn't draw, drawn here as text: pie, gantt, timeline, mindmap, gitGraph, journey and
// quadrantChart. Each reader is strict: a line it can't read whole makes the chart '' (the source shows), so no label,
// value or name is ever left out or changed. Input has no wide characters: the caller checks that first.

const KIND = /^(pie|gantt|timeline|mindmap|gitGraph|journey|quadrantChart)\b/
const unread = (): never => { throw new Error('unread') }
// A <br> is a line break in mermaid; here a space.
const clean = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim()
const unquote = (s: string) => clean(/^"(.*)"$/.exec(s)?.[1] ?? s)
const pad = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - s.length))
const lpad = (s: string, n: number) => ' '.repeat(Math.max(0, n - s.length)) + s
const longest = (a: string[]) => Math.max(0, ...a.map(s => s.length))

type Row = { t: string, indent: number }

// The drawing of `source`, '' when it is one of the seven types but can't be drawn whole, undefined for any other type.
export function chart(source: string, room = 80): string | undefined {
  const all = source.split('\n').map(l => l.replace(/\r$/, ''))
  let i = 0
  let isStyled = false
  if (all[0]?.trim() === '---') {
    const end = all.indexOf('---', 1)
    if (end < 0) return undefined
    i = end + 1
    isStyled = true
  }
  for (; i < all.length; i++) {
    const t = all[i]!.trim()
    if (t.startsWith('%%{')) isStyled = true
    else if (t && !t.startsWith('%%')) break
  }
  const head = all[i]?.trim() ?? ''
  const kind = KIND.exec(head)?.[1]
  if (!kind) return undefined
  try {
    // Frontmatter and %%{init}%% directives carry a title or a theme this doesn't apply.
    if (isStyled) unread()
    const rows: Row[] = []
    for (const raw of all.slice(i + 1)) {
      const t = raw.trim()
      if (t.startsWith('%%{')) unread()
      if (!t || t.startsWith('%%')) continue
      const indent = /^\s*/.exec(raw)![0]
      if (indent.includes('\t') && kind === 'mindmap') unread()
      rows.push({ t, indent: indent.length })
    }
    const drawers = { pie, gantt, timeline, mindmap, gitGraph, journey, quadrantChart }
    const art = drawers[kind as keyof typeof drawers](head, rows, room)
    return art.split('\n').map(l => l.trimEnd()).join('\n')
  } catch {
    return ''
  }
}

const exact = (head: string, word: string) => { if (head !== word) unread() }
const once = <T>(have: T | undefined, value: T) => { if (have !== undefined) unread(); return value }
const keyword = (t: string, word: string) => new RegExp(`^${word}\\s+(.+)$`).exec(t)?.[1]

const EIGHTHS = '▏▎▍▌▋▊▉'
function pie(head: string, rows: Row[]) {
  let title = /^pie(?:\s+showData)?(?:\s+title\s+(.+))?$/.exec(head)?.[1] ?? (/^pie(?:\s+showData)?$/.test(head) ? undefined : unread())
  title = title === undefined ? undefined : clean(title)
  const slices: { label: string, value: string, n: number }[] = []
  for (const { t } of rows) {
    const s = /^"([^"]*)"\s*:\s*(\d+(?:\.\d+)?)$/.exec(t)
    const ti = keyword(t, 'title')
    if (s) slices.push({ label: clean(s[1]!), value: s[2]!, n: +s[2]! })
    else if (ti !== undefined) title = once(title, clean(ti))
    else unread()
  }
  const total = slices.reduce((n, s) => n + s.n, 0)
  if (!slices.length || !(total > 0)) unread()
  const max = Math.max(...slices.map(s => s.n)), W = 30
  const labelW = longest(slices.map(s => s.label)), valueW = longest(slices.map(s => s.value))
  const pcts = slices.map(s => `${Math.round(s.n / total * 100)}%`), pctW = longest(pcts)
  const out = title === undefined ? [] : [title]
  slices.forEach((s, k) => {
    const eighths = s.n > 0 ? Math.max(1, Math.round(s.n / max * W * 8)) : 0
    const bar = '█'.repeat(Math.floor(eighths / 8)) + (eighths % 8 ? EIGHTHS[eighths % 8 - 1] : '')
    out.push(`${pad(s.label, labelW)}  ${pad(bar, W)}  ${lpad(s.value, valueW)}  ${lpad(pcts[k]!, pctW)}`)
  })
  return out.join('\n')
}

const DAY = 86_400_000
const UNIT: Record<string, number> = { h: 3_600_000, d: DAY, w: 7 * DAY }
type Task = { name: string, section: string, tags: string[], id?: string, start: string | string[], end: string, from?: number, to?: number }
const date = (tok: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tok)
  if (!m) return undefined
  const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)
  return new Date(t).toISOString().slice(0, 10) === tok ? t : unread()
}
const stamp = (t: number) => { const s = new Date(t).toISOString(); return s.slice(11, 16) === '00:00' ? s.slice(0, 10) : `${s.slice(0, 10)} ${s.slice(11, 16)}` }
const DURATION = /^(\d+(?:\.\d+)?)([hdw])$/
function gantt(head: string, rows: Row[], room: number) {
  exact(head, 'gantt')
  let title: string | undefined, section = ''
  const tasks: Task[] = []
  for (const { t } of rows) {
    const ti = keyword(t, 'title'), se = keyword(t, 'section')
    if (ti !== undefined) { title = once(title, clean(ti)); continue }
    if (se !== undefined) { section = clean(se); continue }
    // Mermaid reads a missing dateFormat as this one too.
    if (/^dateFormat\s+YYYY-MM-DD$/.test(t)) continue
    // Only how the axis is labelled: the drawing has its own.
    if (/^(axisFormat|tickInterval|todayMarker)\s+\S/.test(t)) continue
    const at = t.indexOf(':')
    const name = at < 0 ? '' : clean(t.slice(0, at))
    if (!name) unread()
    const tokens = t.slice(at + 1).split(',').map(s => s.trim())
    const tags: string[] = []
    while (/^(done|active|crit|milestone)$/.test(tokens[0] ?? '')) tags.push(tokens.shift()!)
    const isStart = (s: string) => !!date(s) || /^after(\s+[\w-]+)+$/.test(s)
    const isEnd = (s: string) => !!date(s) || DURATION.test(s)
    const n = tokens.length
    if (n < 1 || n > 3) unread()
    const [id, start, end] = n === 3 ? tokens as [string, string, string] : n === 2 ? [undefined, tokens[0]!, tokens[1]!] : [undefined, '', tokens[0]!]
    if (!isEnd(end) || (n > 1 && !isStart(start)) || (id !== undefined && (!/^[\w-]+$/.test(id) || date(id) || DURATION.test(id)))) unread()
    if (id !== undefined && tasks.some(k => k.id === id)) unread()
    tasks.push({ name, section, tags, id, start: n === 1 ? 'previous' : start.startsWith('after') ? start.split(/\s+/).slice(1) : start, end })
  }
  if (!tasks.length) unread()
  for (let pass = 0; pass <= tasks.length; pass++) {
    for (const [k, task] of tasks.entries()) {
      if (task.to !== undefined) continue
      let from: number | undefined
      if (task.start === 'previous') from = k === 0 ? unread() : tasks[k - 1]!.to
      else if (typeof task.start === 'string') from = date(task.start)
      else {
        const ends = task.start.map(id => { const d = tasks.find(x => x.id === id) ?? unread(); return d.to })
        from = ends.includes(undefined) ? undefined : Math.max(...ends as number[])
      }
      if (from === undefined) continue
      const m = DURATION.exec(task.end)
      const to = m ? from + Math.round(+m[1]! * UNIT[m[2]!]!) : date(task.end)!
      if (to < from) unread()
      task.from = from
      task.to = to
    }
  }
  if (tasks.some(k => k.to === undefined)) unread()
  const lo = Math.min(...tasks.map(k => k.from!)), hi = Math.max(...tasks.map(k => k.to!), lo + DAY)
  const [a, b] = [stamp(lo), stamp(hi)]
  const label = (k: Task) => (k.section ? '  ' : '') + k.name
  const nameW = longest(tasks.map(label))
  const span = (k: Task) => `${stamp(k.from!)} – ${stamp(k.to!)}`
  const tagged = (k: Task) => { const g = k.tags.filter(x => x !== 'milestone'); return g.length ? ` [${g.join(', ')}]` : '' }
  // The bar takes what the frame, the names and the dates leave of the room, in steps of 10 so a resize keeps the cache.
  const W = Math.max(a.length + b.length + 3, Math.min(60, Math.floor(room / 10) * 10 - 7 - nameW - 4 - longest(tasks.map(k => span(k) + tagged(k)))))
  const out = title === undefined ? [] : [title]
  out.push(`${pad('', nameW)} │${a}${'─'.repeat(W - a.length - b.length)}${b}│`)
  let last: string | undefined
  for (const k of tasks) {
    if (k.section !== last && k.section) out.push(`── ${k.section}`)
    last = k.section
    const s = Math.min(W - 1, Math.floor((k.from! - lo) / (hi - lo) * W))
    const e = Math.min(W, Math.max(s + 1, Math.ceil((k.to! - lo) / (hi - lo) * W)))
    const bar = k.tags.includes('milestone') ? ' '.repeat(s) + '◆' : ' '.repeat(s) + '█'.repeat(e - s)
    out.push(`${pad(label(k), nameW)} │${pad(bar, W)}│ ${span(k)}${tagged(k)}`)
  }
  return out.join('\n')
}

function timeline(head: string, rows: Row[]) {
  exact(head, 'timeline')
  const out: string[] = []
  let title: string | undefined, isOpen = false, periods = 0
  const flush = (events: string[]) => events.forEach((e, k) => out.push(`${k === events.length - 1 ? '└─' : '├─'} ${e}`))
  let events: string[] = []
  for (const { t } of rows) {
    const ti = keyword(t, 'title'), se = keyword(t, 'section')
    if (ti !== undefined) { title = once(title, clean(ti)); continue }
    if (se !== undefined) { flush(events); events = []; isOpen = false; out.push(`── ${clean(se)}`); continue }
    const parts = t.split(':').map(clean)
    if (t.startsWith(':')) {
      if (!isOpen || parts.slice(1).some(p => !p)) unread()
      events.push(...parts.slice(1))
      continue
    }
    flush(events)
    events = parts.slice(1)
    if (!parts[0] || events.some(p => !p)) unread()
    out.push(parts[0]!)
    isOpen = true
    periods++
  }
  flush(events)
  if (!periods) unread()
  return [...(title === undefined ? [] : [title]), ...out].join('\n')
}

type Node = { text: string, kids: Node[], indent: number }
const SHAPES: Record<string, string> = { '((': '))', '))': '((', '[': ']', '(': ')', ')': '(', '{{': '}}' }
function mindmap(head: string, rows: Row[]) {
  exact(head, 'mindmap')
  const text = (t: string) => {
    const m = /^([\w-]*)(\(\(|\)\)|\[|\(|\)|\{\{)(.*?)(\)\)|\(\(|\]|\)|\(|\}\})$/.exec(t)
    if (!m) return /[()[\]{}]/.test(t) ? unread() : clean(t)
    if (SHAPES[m[2]!] !== m[4]) unread()
    const inner = unquote(m[3]!.trim())
    return !inner || /[()[\]{}]/.test(inner) ? unread() : inner
  }
  const stack: Node[] = []
  let root: Node | undefined
  for (const { t, indent } of rows) {
    // An icon or a class on the line above: styling, no text.
    if (/^::(icon\(.*\)|:[\w-]+)$/.test(t)) continue
    const node: Node = { text: text(t), kids: [], indent }
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop()
    if (stack.length) stack[stack.length - 1]!.kids.push(node)
    else root = root ? unread() : node
    stack.push(node)
  }
  if (!root) unread()
  const out = [root!.text]
  const walk = (n: Node, prefix: string) => n.kids.forEach((k, i) => {
    const isLast = i === n.kids.length - 1
    out.push(`${prefix}${isLast ? '└── ' : '├── '}${k.text}`)
    walk(k, prefix + (isLast ? '    ' : '│   '))
  })
  walk(root!, '')
  return out.join('\n')
}

type Event = { kind: 'start' | 'commit' | 'branch' | 'merge' | 'pick', col: number, other?: number, label: string }
const attrs = (rest: string, allowed: string[]) => {
  const out: Record<string, string> = {}
  const re = /\s*(\w+)\s*:\s*(?:"([^"]*)"|(\w+))\s*/y
  for (let i = 0; i < rest.length;) {
    re.lastIndex = i
    const m = re.exec(rest)
    if (!m || !allowed.includes(m[1]!) || m[1]! in out) return unread()
    out[m[1]!] = clean(m[2] ?? m[3]!)
    i = re.lastIndex
  }
  if (out.type && !/^(NORMAL|REVERSE|HIGHLIGHT)$/.test(out.type)) unread()
  return out
}
const tidy = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' ')
function gitGraph(head: string, rows: Row[]) {
  if (head !== 'gitGraph' && head !== 'gitGraph:') unread()
  const names = ['main'], events: Event[] = [{ kind: 'start', col: 0, label: 'main' }]
  const commits = new Map<string, { col: number, isMerge: boolean }>()
  let cur = 0
  const name = (s: string) => { const m = /^(?:"([^"]+)"|([^\s":]+))(.*)$/.exec(s); return m ? [m[1] ?? m[2]!, m[3]!] as const : unread() }
  const known = (n: string) => { const c = names.indexOf(n); return c < 0 ? unread() : c }
  const note = (a: Record<string, string>) => tidy(a.tag && `[${a.tag}]`, a.type && a.type !== 'NORMAL' && `(${a.type.toLowerCase()})`)
  const remember = (id: string | undefined, isMerge: boolean) => {
    if (id === undefined) return
    if (commits.has(id)) unread()
    commits.set(id, { col: cur, isMerge })
  }
  for (const { t } of rows) {
    const m = /^(commit|branch|checkout|switch|merge|cherry-pick)(?:\s+(.*))?$/.exec(t)
    if (!m) unread()
    const rest = m![2] ?? ''
    switch (m![1]) {
      case 'commit': {
        const a = attrs(rest, ['id', 'tag', 'msg', 'type'])
        remember(a.id, false)
        events.push({ kind: 'commit', col: cur, label: tidy(a.id, a.msg, note(a)) })
        break
      }
      case 'branch': {
        const [n, more] = name(rest)
        if (more.trim() || names.includes(n)) unread()
        events.push({ kind: 'branch', col: names.length, other: cur, label: `branch ${n}` })
        cur = names.push(n) - 1
        break
      }
      case 'merge': {
        const [n, more] = name(rest)
        const a = attrs(more, ['id', 'tag', 'type'])
        const src = known(n)
        if (src === cur) unread()
        remember(a.id, true)
        events.push({ kind: 'merge', col: cur, other: src, label: tidy(`merge ${n}`, a.id !== undefined && `(${a.id})`, note(a)) })
        break
      }
      case 'cherry-pick': {
        const a = attrs(rest, ['id', 'parent', 'tag'])
        const from = commits.get(a.id ?? unread())
        if (!from || from.isMerge || from.col === cur || a.parent !== undefined) unread()
        events.push({ kind: 'pick', col: cur, label: tidy(`cherry-pick ${a.id}`, a.tag && `[${a.tag}]`) })
        break
      }
      default: {
        const [n, more] = name(rest)
        if (more.trim()) unread()
        cur = known(n)
      }
    }
  }
  if (events.length < 2) unread()
  // A branch runs from its first row to the last one that commits on it, merges it or branches from it.
  const last = names.map(() => 0)
  events.forEach((e, r) => { for (const c of [e.col, e.other]) if (c !== undefined) last[c] = r })
  const first = names.map((_, c) => events.findIndex(e => e.col === c))
  const width = names.length
  return events.map((e, r) => {
    const g = names.map((_, c) => (first[c]! <= r && r <= last[c]! ? '│' : ' ')) as string[], f = names.map(() => ' ')
    const join = (a: number, b: number) => {
      for (let c = a; c < b; c++) f[c] = '─'
      for (let c = a + 1; c < b; c++) g[c] = g[c] === '│' ? '┼' : '─'
    }
    if (e.kind === 'start') g[0] = '┬'
    else if (e.kind === 'commit' || e.kind === 'pick') g[e.col] = '●'
    else if (e.kind === 'branch') {
      g[e.other!] = '├'; g[e.col] = '╮'
      join(e.other!, e.col)
    } else {
      const s = e.other!, t = e.col, goes = last[s]! > r
      g[t] = '●'
      if (s > t) { g[s] = goes ? '┤' : '╯'; join(t, s) } else { g[s] = goes ? '├' : '╰'; join(s, t) }
    }
    return `${g.map((c, i) => (i < width - 1 ? c + f[i] : c)).join('')}  ${e.label}`
  }).join('\n')
}

function journey(head: string, rows: Row[]) {
  exact(head, 'journey')
  let title: string | undefined, section = ''
  const tasks: { name: string, section: string, score: number, actors: string }[] = []
  for (const { t } of rows) {
    const ti = keyword(t, 'title'), se = keyword(t, 'section')
    if (ti !== undefined) { title = once(title, clean(ti)); continue }
    if (se !== undefined) { section = clean(se); continue }
    const p = t.split(':').map(clean)
    if (p.length < 2 || p.length > 3 || !p[0] || !/^[1-5]$/.test(p[1]!)) unread()
    const actors = p[2] === undefined ? [] : p[2].split(',').map(clean)
    if (p.length === 3 && actors.some(a => !a)) unread()
    tasks.push({ name: p[0]!, section, score: +p[1]!, actors: actors.join(', ') })
  }
  if (!tasks.length) unread()
  const label = (k: { name: string, section: string }) => (k.section ? '  ' : '') + k.name
  const nameW = longest(tasks.map(label))
  const out = title === undefined ? [] : [title]
  let last: string | undefined
  for (const k of tasks) {
    if (k.section !== last && k.section) out.push(`── ${k.section}`)
    last = k.section
    out.push(`${pad(label(k), nameW)}  ${'★'.repeat(k.score)}${'☆'.repeat(5 - k.score)}  ${k.actors}`)
  }
  return out.join('\n')
}

const STYLE = /^(?:(?:radius|color|stroke-color|stroke-width)\s*:\s*[#\w.]+\s*(?:,\s*)?)+$/
function quadrantChart(head: string, rows: Row[]) {
  exact(head, 'quadrantChart')
  let title: string | undefined, x: string[] | undefined, y: string[] | undefined
  const quads: string[] = []
  const points: { name: string, x: string, y: string }[] = []
  const axis = (s: string) => { const m = /^(.+?)(?:\s*-->\s*(.+))?$/.exec(s)!; return [unquote(m[1]!), ...(m[2] === undefined ? [] : [unquote(m[2])])] }
  for (const { t } of rows) {
    const ti = keyword(t, 'title'), xa = keyword(t, 'x-axis'), ya = keyword(t, 'y-axis'), q = /^quadrant-([1-4])\s+(.+)$/.exec(t)
    const p = /^(.+?)(?::::[\w-]+)?\s*:\s*\[\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\s*\](?:\s+(.*))?$/.exec(t)
    if (ti !== undefined) title = once(title, clean(ti))
    else if (xa !== undefined) x = once(x, axis(xa))
    else if (ya !== undefined) y = once(y, axis(ya))
    else if (q) quads[+q[1]! - 1] = once(quads[+q[1]! - 1], unquote(q[2]!))
    else if (/^classDef\s+[\w-]+\s+\S/.test(t)) continue
    else if (p && (p[4] === undefined || STYLE.test(p[4])) && +p[2]! <= 1 && +p[3]! <= 1) points.push({ name: unquote(p[1]!), x: p[2]!, y: p[3]! })
    else unread()
  }
  const [q1 = '', q2 = '', q3 = '', q4 = ''] = quads
  const cw = Math.max(26, longest([q1, q2, q3, q4]) + 3), ch = 6, W = 2 * cw + 1, H = 2 * ch + 1
  const grid = Array.from({ length: H }, (_, r) => Array.from({ length: W }, (_, c): string => (r === ch ? (c === cw ? '┼' : '─') : c === cw ? '│' : ' ')))
  const taken = grid.map(r => r.map(c => c !== ' '))
  const put = (r: number, c: number, s: string) => [...s].forEach((chr, i) => { grid[r]![c + i] = chr; taken[r]![c + i] = true })
  put(0, 1, q2); put(0, W - 1 - q1.length, q1); put(H - 1, 1, q3); put(H - 1, W - 1 - q4.length, q4)
  // Dots go in the cells inside the quadrants, never on a divider or a quadrant name.
  const n = 2 * (ch - 1), m = 2 * cw
  const spot = points.map(p => {
    const c = Math.min(m - 1, Math.floor(+p.x * m)), k = Math.min(n - 1, Math.floor(+p.y * n)), r = n - 1 - k
    return { ...p, c: c < cw ? c : c + 1, r: r < ch - 1 ? r + 1 : r + 2 }
  })
  let isCrowded = false
  for (const s of spot) { if (taken[s.r]![s.c]) isCrowded = true; else put(s.r, s.c, '●') }
  // A name goes right of its dot, else left; it needs a free cell around it, never on a divider or another name.
  const free = (r: number, a: number, b: number) => { for (let c = a; c <= b; c++) if (c < 0 || c >= W || taken[r]![c]) return false; return true }
  const names: [string, number, number][] = []
  if (!isCrowded) for (const s of spot) {
    const len = s.name.length
    const right = free(s.r, s.c + 1, s.c + 1 + len) && (s.c + 2 + len >= W || free(s.r, s.c + 2 + len, s.c + 2 + len))
    const left = free(s.r, s.c - 1 - len, s.c - 1) && (s.c - 2 - len < 0 || free(s.r, s.c - 2 - len, s.c - 2 - len))
    if (!right && !left) { isCrowded = true; break }
    const [a, b] = right ? [s.c + 1, s.c + 1 + len] : [s.c - 1 - len, s.c - 1]
    for (let c = a; c <= b; c++) taken[s.r]![c] = true
    names.push([s.name, s.r, right ? a + 1 : a])
  }
  if (!isCrowded) for (const [name, r, c] of names) put(r, c, name)
  const box = grid.map((row, r) => `${r === ch ? '├' : '│'}${row.join('')}${r === ch ? '┤' : '│'}`)
  const out = title === undefined ? [] : [title]
  if (y?.[1] !== undefined) out.push(`↑ ${y[1]}`)
  out.push(`┌${'─'.repeat(cw)}┬${'─'.repeat(cw)}┐`, ...box, `└${'─'.repeat(cw)}┴${'─'.repeat(cw)}┘`)
  if (y) out.push(`↓ ${y[0]}`)
  if (x) {
    const l = `← ${x[0]}`, r = x[1] === undefined ? '' : `${x[1]} →`
    out.push(l + ' '.repeat(Math.max(2, W + 2 - l.length - r.length)) + r)
  }
  if (isCrowded) out.push(...spot.map(s => `  ${s.name} (${s.x}, ${s.y})`))
  return out.join('\n')
}
