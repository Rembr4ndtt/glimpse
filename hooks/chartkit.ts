// Helpers the text drawings of Mermaid types share (charts.ts, more.ts).
export type Row = { t: string, indent: number }
export type Tree = { text: string, kids: Tree[] }

export const unread = (): never => { throw new Error('unread') }
// A <br> is a line break in mermaid; here a space.
export const clean = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim()
export const unquote = (s: string) => clean(/^"(.*)"$/.exec(s.trim())?.[1] ?? s)
export const pad = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - s.length))
export const lpad = (s: string, n: number) => ' '.repeat(Math.max(0, n - s.length)) + s
export const longest = (a: string[]) => Math.max(0, ...a.map(s => s.length))
export const exact = (head: string, re: RegExp) => { if (!re.test(head)) unread() }
export const once = <T>(have: T | undefined, value: T) => { if (have !== undefined) unread(); return value }
export const keyword = (t: string, word: string) => new RegExp(`^${word}\\s+(.+)$`).exec(t)?.[1]

const EIGHTHS = '▏▎▍▌▋▊▉'
// A bar of `width` cells filled to `frac`, in eighths; a value above zero shows at least one eighth.
export const bar = (frac: number, width: number, isMore = true) => {
  const n = isMore ? Math.max(1, Math.round(Math.min(1, Math.max(0, frac)) * width * 8)) : 0
  return '█'.repeat(Math.floor(n / 8)) + (n % 8 ? EIGHTHS[n % 8 - 1] : '')
}

// A box around lines, the title set into its top edge.
export const box = (lines: string[], title = ''): string[] => {
  const w = Math.max(longest(lines), title ? title.length + 2 : 0)
  const top = title ? `╭─ ${title} ${'─'.repeat(w - title.length - 1)}╮` : `╭${'─'.repeat(w + 2)}╮`
  return [top, ...lines.map(l => `│ ${pad(l, w)} │`), `╰${'─'.repeat(w + 2)}╯`]
}

// Blocks of lines side by side, tops aligned.
export const beside = (blocks: string[][], gap = 2) => {
  const h = Math.max(0, ...blocks.map(b => b.length)), ws = blocks.map(b => longest(b))
  return Array.from({ length: h }, (_, r) => blocks.map((b, i) => pad(b[r] ?? '', ws[i]!)).join(' '.repeat(gap)).trimEnd())
}

// A tree as ├── └── │ lines: the roots flush left, their kids under them.
export const forest = (roots: Tree[]) => {
  const out: string[] = []
  const walk = (n: Tree, prefix: string) => n.kids.forEach((k, i) => {
    const isLast = i === n.kids.length - 1
    out.push(`${prefix}${isLast ? '└── ' : '├── '}${k.text}`)
    walk(k, prefix + (isLast ? '    ' : '│   '))
  })
  for (const r of roots) { out.push(r.text); walk(r, '') }
  return out.join('\n')
}

// Words wrapped to `width` cells; a word longer than that stays whole.
export const wrap = (s: string, width: number) => {
  const out: string[] = []
  let line = ''
  for (const w of s.split(' ')) {
    if (line && line.length + 1 + w.length > width) { out.push(line); line = w } else line = line ? `${line} ${w}` : w
  }
  return [...out, line]
}

// `a, "b, c", d` split on the commas outside quotes, each part unquoted. A quote left open is unread.
export const args = (s: string) => {
  const out: string[] = []
  let cur = '', isOpen = false
  for (const ch of s) {
    if (ch === '"') isOpen = !isOpen
    if (ch === ',' && !isOpen) { out.push(unquote(cur)); cur = '' } else cur += ch
  }
  if (isOpen) unread()
  out.push(unquote(cur))
  return out
}
