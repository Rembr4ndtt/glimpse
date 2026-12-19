// Adapted from FileTree by Kurt Buhler, MIT, https://github.com/data-goblin/claude-code-filetree, commit a952fb21c30c0a14e0355f984a9fa2004910a72f.
import type { EngineInterface } from 'claude-code'
import type { FileTree, Tone } from '../types'

export type Entry = { name: string; kind: 'file' | 'dir' | 'other'; mtimeMs: number; isLink: boolean }
// A folder's entries as last listed, sorted; null when it could not be listed (no permission, gone).
export type Listings = Map<string, Entry[] | null>
// `isNote`: a line in place of a folder's entries that could not be listed.
export type Row = { path: string; name: string; depth: number; isDir: boolean; isOpen: boolean; isNote?: boolean }

// How long a touched row glows.
export const GLOW_MS = 2700
// Never listed: git's own folder and Finder's notes.
const HIDDEN = new Set(['.git', '.DS_Store'])
// What one search walks at most, and how deep.
export const INDEX_MAX = 20_000
const INDEX_DEPTH = 16
// Rows a search shows at most.
const FOUND_MAX = 200
// Links looked through per folder: a folder of thousands of links shows the rest as files.
const LINKS_MAX = 200

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const isDrive = (path: string) => /^[A-Za-z]:/.test(path)
// Windows reads a name in any case and either slash: keys and comparisons use one spelling of it.
export const norm = (path: string) => (isDrive(path) ? path.replace(/\\/g, '/').toLowerCase() : path)
export const join = (dir: string, name: string) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`)
export const dirname = (path: string) => {
  const i = path.lastIndexOf('/')
  const up = i <= 0 ? '/' : path.slice(0, i)
  return /^[A-Za-z]:$/.test(up) ? `${up}/` : up
}
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const inside = (root: string, path: string) => {
  const r = norm(root)
  const p = norm(path)
  return p === r || p.startsWith(r.endsWith('/') ? r : `${r}/`)
}

// The folders between the root and a path, nearest first, in the one spelling; none for a path outside the root.
export function ancestorsOf(path: string, root: string): string[] {
  const out: string[] = []
  const r = norm(root)
  for (let dir = dirname(norm(path)), prev = norm(path); dir !== prev && dir !== r && inside(r, dir); prev = dir, dir = dirname(dir)) out.push(dir)
  return out
}

// The folders a drawing shows: the root, and each open folder whose parents are open too.
export const shownDirs = (t: FileTree) => {
  const open = new Set(t.open.map(norm))
  return [t.root, ...t.open.filter(d => norm(d) !== norm(t.root) && inside(t.root, d) && ancestorsOf(d, t.root).every(a => open.has(a)))]
}

// Folders first, then files, by name as people sort them (2 before 10).
export const sorted = (entries: Entry[]) =>
  entries.filter(e => !HIDDEN.has(e.name)).sort((a, b) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || collator.compare(a.name, b.name))

// The rows the tree shows: an open folder's entries under it.
export function rowsOf(root: string, listed: Listings, open: string[]): Row[] {
  const isOpen = new Set(open.map(norm))
  const rows: Row[] = []
  const walk = (dir: string, depth: number) => {
    const kids = listed.get(norm(dir))
    if (kids === null) rows.push({ path: dir, name: 'cannot open', depth, isDir: false, isOpen: false, isNote: true })
    for (const e of kids ?? []) {
      const path = join(dir, e.name)
      const row = { path, name: e.name, depth, isDir: e.kind === 'dir', isOpen: e.kind === 'dir' && isOpen.has(norm(path)) }
      rows.push(row)
      if (row.isOpen) walk(path, depth + 1)
    }
  }
  walk(root, 0)
  return rows
}

// A name as drawn: control characters, which would move the cursor, as '?'.
export const printable = (name: string) => name.replace(/[\0-\x1f\x7f-\x9f]/g, '?')

// A file Claude read or changed glows; no folder opens for it.
export function touch(t: FileTree, paths: string[], tone: Tone, now: number): FileTree {
  const within = paths.map(norm).filter(p => t.root && p !== norm(t.root) && inside(t.root, p))
  if (!within.length) return t
  const glow = { ...t.glow }
  for (const p of within) glow[p] = { tone, until: now + GLOW_MS }
  return { ...t, glow }
}

// Ends the glows that have run their time. The same tree when none ended.
export function settle(t: FileTree, now: number): FileTree {
  const glow = Object.entries(t.glow).filter(([, g]) => g.until > now)
  return glow.length === Object.keys(t.glow).length ? t : { ...t, glow: Object.fromEntries(glow) }
}

// The glow each shown row carries, by its path in the one spelling: a file's own, or for a closed folder that of the
// files glowing inside it, orange over purple.
export function glowsOf(rows: Row[], glow: FileTree['glow'], root: string) {
  const shown = new Map(rows.map(r => [norm(r.path), r]))
  const out = new Map<string, Tone>()
  for (const [p, g] of Object.entries(glow)) {
    const at = [p, ...ancestorsOf(p, root)].find(d => shown.has(d) && (d === p || !shown.get(d)!.isOpen))
    if (at && out.get(at) !== 'write') out.set(at, g.tone)
  }
  return out
}

// The files Claude touched this session, oldest first, by path in the one spelling, each with when it was last touched:
// a touch moves its file last, a file once changed stays changed, and past TOUCHES_MAX the oldest go.
export type Touch = { path: string; tone: Tone; at: number }
export const TOUCHES_MAX = 200
// How long a file only read stays in the list after its last read; a changed one stays all session.
export const READ_KEPT_MS = 15 * 60_000
export function logTouch(log: Map<string, Touch>, path: string, tone: Tone, now: number) {
  const key = norm(path)
  const was = log.get(key)
  log.delete(key)
  log.set(key, { path, tone: was?.tone === 'write' ? 'write' : tone, at: now })
  for (const old of log.keys()) {
    if (log.size <= TOUCHES_MAX) break
    log.delete(old)
  }
}
// Those inside a folder still kept, newest first.
export const activityIn = (log: Map<string, Touch>, dir: string, now: number) =>
  [...log.values()].filter(x => inside(dir, x.path) && norm(x.path) !== norm(dir) && (x.tone === 'write' || now - x.at < READ_KEPT_MS)).reverse()

// A path cut in its middle to `room` characters: its first folder and its name, else its name, else the name's end.
export function middle(rel: string, room: number) {
  if (rel.length <= room) return rel
  const parts = rel.split('/')
  const name = parts[parts.length - 1]!
  const tries = parts.length > 2 ? [`${parts[0]}/…/${name}`, `…/${name}`] : [`…/${name}`]
  return tries.find(t => t.length <= room) ?? `…${name.slice(-Math.max(1, room - 1))}`
}

// The tree opened down to a file, with the cursor on it.
export const reveal = (t: FileTree, path: string): FileTree => ({ ...t, open: [...new Set([...t.open.map(norm), ...ancestorsOf(path, t.root)])], cursor: path })

// The command `o` runs for a text file, from the person's setting: words split on spaces, quotes keep a word whole,
// {path} and {line} filled in, the path last when no word names it. Run as it is, by no shell; undefined when empty.
export function editorArgv(command: string, path: string, line: number) {
  const words = [...command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3]!)
  if (!words.length) return undefined
  const argv = words.map(w => w.replace(/\{path\}/g, () => path).replace(/\{line\}/g, () => String(line)))
  return words.some(w => w.includes('{path}')) ? argv : [...argv, path]
}

// The person's click. A folder opens or closes; a file is shown instead of the tree in a narrow pane.
export function press(t: FileTree, path: string, isDir: boolean): FileTree {
  if (!isDir) return { ...t, showFiles: false }
  const p = norm(path)
  const open = t.open.map(norm)
  return { ...t, open: open.includes(p) ? open.filter(d => d !== p) : [...open, p] }
}

// A key while the tree has the keys, over the rows it shows in a view of `view` rows: arrows and j/k move the cursor,
// enter opens a file or opens and closes a folder, l opens and h closes (or goes up to the folder). The tree after it,
// the folder to list before it opens, and the file to show; undefined for a key that isn't the tree's.
export function keyed(t: FileTree, shown: Row[], key: string, view: number): { tree: FileTree; list?: string; open?: string } | undefined {
  const rows = shown.filter(r => !r.isNote)
  const at = rows.findIndex(r => norm(r.path) === norm(t.cursor))
  const go = (to: number) => {
    const top = Math.min(t.top, Math.max(0, rows.length - view))
    return { tree: { ...t, cursor: rows[to]!.path, top: to < top ? to : to >= top + view ? to - view + 1 : top } }
  }
  const by = ({ up: -1, k: -1, down: 1, j: 1 } as Record<string, number>)[key]
  if (by) return rows.length ? go(at < 0 ? 0 : Math.min(Math.max(0, at + by), rows.length - 1)) : undefined
  const row = rows[at]
  if (!row || !['return', 'l', 'right', 'h', 'left'].includes(key)) return undefined
  const isOpening = key === 'return' || key === 'l' || key === 'right'
  if (!row.isDir) {
    if (isOpening) return { tree: press(t, row.path, false), open: row.path }
    const up = rows.findIndex(r => norm(r.path) === norm(dirname(row.path)))
    return up >= 0 ? go(up) : { tree: t }
  }
  if (isOpening) return row.isOpen && key !== 'return' ? { tree: t } : { tree: press(t, row.path, true), ...(row.isOpen ? {} : { list: row.path }) }
  if (row.isOpen) return { tree: press(t, row.path, true) }
  const up = rows.findIndex(r => norm(r.path) === norm(dirname(row.path)))
  return up >= 0 ? go(up) : { tree: t }
}

// The first row shown, moved so the row at `at` is in a view of `view` rows: a third of the way down, as little as needed.
export function revealed(top: number, at: number, view: number) {
  if (at < 0 || view <= 0 || (at >= top && at < top + view)) return top
  return Math.max(0, at - Math.floor(view / 3))
}

// Git's letter for a porcelain status: U untracked, A added, M modified, D deleted, R renamed, ! in conflict, and I for
// ignored, which is drawn dim instead.
export function letterOf(xy: string) {
  if (xy === '??') return 'U'
  if (xy === '!!') return 'I'
  if (/U/.test(xy) || xy === 'AA' || xy === 'DD') return '!'
  if (xy.includes('D')) return 'D'
  if (/^[RC]/.test(xy)) return 'R'
  if (xy[0] === 'A') return 'A'
  return 'M'
}

// `git status --porcelain=v1 -z` read into letters by path, in the one spelling. Git names paths from the repository's top,
// `prefix` being the root's place under it. A folder git reports whole (untracked, ignored) is keyed with a trailing `/`
// and holds for everything in it; a folder holding a change gets `•`.
export function parseStatus(out: string, root: string, prefix: string): Map<string, string> {
  const marks = new Map<string, string>()
  const fields = out.split('\0')
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!
    if (field.length < 4) continue
    const xy = field.slice(0, 2)
    // A rename or copy names the old path in the next field.
    if (/^[RC]/.test(xy)) i++
    const rel = field.slice(3)
    if (!rel.startsWith(prefix)) continue
    const isWhole = rel.endsWith('/')
    const path = norm(join(root, rel.slice(prefix.length).replace(/\/$/, '')))
    if (path === norm(root)) continue
    const letter = letterOf(xy)
    marks.set(isWhole ? `${path}/` : path, letter)
    if (letter !== 'I') for (const dir of ancestorsOf(path, root)) if (!marks.has(dir)) marks.set(dir, '•')
  }
  return marks
}

// The letter a row shows: its own, or that of a folder git reported whole around it.
export function statusOf(marks: Map<string, string>, root: string, path: string): string | undefined {
  const p = norm(path)
  const own = marks.get(p)
  if (own && own !== '•') return own
  for (let dir = p, r = norm(root); inside(r, dir) && dir !== r; dir = dirname(dir)) {
    const whole = marks.get(`${dir}/`)
    if (whole) return whole
  }
  return own
}

// The files a search shows: those whose name holds the words, names that start with them first, then the shortest paths.
export function matches(paths: string[], query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits = paths.filter(p => basename(p).toLowerCase().includes(q))
  const rank = (p: string) => (basename(p).toLowerCase().startsWith(q) ? 0 : 1)
  // shortcut: sorts every hit, a few ms at INDEX_MAX; a partial sort is the upgrade if searches feel slow.
  return hits.sort((a, b) => rank(a) - rank(b) || a.length - b.length || collator.compare(a, b)).slice(0, FOUND_MAX)
}

// What a listing gained or changed between two looks: new names, and files whose time is `since` or later. The time
// alone counts, since the once-a-second look may have listed the folder again while the command ran.
export function changedIn(dir: string, before: Entry[] | null | undefined, after: Entry[] | null, since: number) {
  if (!before || !after) return []
  const was = new Set(before.map(e => e.name))
  return after.filter(e => !was.has(e.name) || (e.kind === 'file' && e.mtimeMs >= since)).map(e => join(dir, e.name))
}

const sameEntries = (a: Entry[] | null | undefined, b: Entry[] | null) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((e, i) => e.name === b[i]!.name && e.kind === b[i]!.kind))

// The listings kept between drawings, with each folder's own time when it was listed: a drawing never lists.
export const listings: Listings = new Map()
const dirTimes = new Map<string, number>()

// Lists a folder into `listings`: a link shows as what it leads to, so a linked folder opens. Nothing here follows a link
// further, so a link to a folder above it never loops. True when what the tree shows of it changed.
export async function listDir($: EngineInterface, dir: string): Promise<boolean> {
  const key = norm(dir)
  // The folder's time before its listing: a change after the look moves it on, and the next look lists it again.
  const at = await $.fs.stat(dir).then(s => s.mtimeMs, () => 0)
  const found = await $.fs.list(dir).catch(() => null)
  let entries: Entry[] | null = null
  if (found) {
    const links = found.filter(e => e.isLink).slice(0, LINKS_MAX)
    const kinds = new Map(await Promise.all(links.map(async e => [e.name, await $.fs.stat(join(dir, e.name)).then(s => s.kind, () => e.kind)] as const)))
    entries = sorted(found.map(e => ({ name: e.name, kind: kinds.get(e.name) ?? e.kind, mtimeMs: e.mtimeMs, isLink: e.isLink })))
  }
  const before = listings.get(key)
  listings.set(key, entries)
  dirTimes.set(key, at)
  return !sameEntries(before, entries)
}

// The shown folders whose own time moved since they were listed, or not listed yet. A folder that could not be listed is
// looked at again only once it is back.
export async function staleDirs($: EngineInterface, dirs: string[]) {
  const times = await Promise.all(dirs.map(d => $.fs.stat(d).then(s => s.mtimeMs, () => undefined)))
  return dirs.filter((d, i) => {
    const key = norm(d)
    if (!listings.has(key)) return true
    return times[i] === undefined ? listings.get(key) !== null : times[i] !== dirTimes.get(key)
  })
}

export const forgetListings = () => {
  listings.clear()
  dirTimes.clear()
}

// Git status of the files under `root`, read on this computer without taking git's lock; undefined outside a repository
// or without git.
const prefixes = new Map<string, Promise<string | undefined>>()
const gitArgs = (root: string) => ['git', '--no-optional-locks', '-C', root]
export async function gitStatus($: EngineInterface, root: string): Promise<{ out: string; marks: Map<string, string> } | undefined> {
  let prefix = prefixes.get(root)
  if (!prefix) {
    prefix = $.process.run([...gitArgs(root), 'rev-parse', '--show-prefix'], { timeoutMs: 5000 }).then(r => (r.exitCode === 0 ? r.stdout.trim() : undefined), () => undefined)
    prefixes.set(root, prefix)
  }
  const at = await prefix
  if (at === undefined) {
    // Not a repository now; `git init` may make it one.
    prefixes.delete(root)
    return undefined
  }
  const run = await $.process.run([...gitArgs(root), 'status', '--porcelain=v1', '-z', '--ignored=traditional', '--untracked-files=normal', '--', '.'], { timeoutMs: 10_000 })
  return run.exitCode === 0 ? { out: run.stdout, marks: parseStatus(run.stdout, root, at) } : undefined
}

// Every file under the root for a search, folder by folder, at most INDEX_MAX of them and INDEX_DEPTH deep. Links and
// folders git ignores are not entered.
export async function indexOf($: EngineInterface, root: string, isIgnored: (path: string) => boolean) {
  const paths: string[] = []
  let level = [root]
  for (let depth = 0; depth < INDEX_DEPTH && level.length && paths.length < INDEX_MAX; depth++) {
    const next: string[] = []
    for (let i = 0; i < level.length && paths.length < INDEX_MAX; i += 16) {
      const lists = await Promise.all(level.slice(i, i + 16).map(async dir => [dir, await $.fs.list(dir).catch(() => [])] as const))
      for (const [dir, entries] of lists)
        for (const e of entries) {
          if (HIDDEN.has(e.name)) continue
          const path = join(dir, e.name)
          if (e.kind === 'dir') {
            if (!isIgnored(path)) next.push(path)
          } else paths.push(path)
        }
    }
    level = next
  }
  return { paths: paths.slice(0, INDEX_MAX), isCut: paths.length >= INDEX_MAX || level.length > 0 }
}
