import { expect, mock, test, type TestBody } from 'claude-code/testing'
import { activityIn, ancestorsOf, changedIn, dirname, editorArgv, forgetListings, GLOW_MS, glowsOf, inside, join, keyed, listDir, listings, logTouch, matches, READ_KEPT_MS, TOUCHES_MAX, middle, norm, parseStatus, press, printable, reveal, revealed, rowsOf, settle, shownDirs, staleDirs, statusOf, touch, type Entry, type Listings } from './tree'
import { cut, type TreeRow } from './tree-rows'
import type { EngineInterface } from 'claude-code'
import type { FileTree } from '../types'

// The test's environment has timers; the plugin's types do not name them.
declare const setTimeout: (done: () => void, ms: number) => void
type Kit = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]
const empty: FileTree = { root: '/p', open: [], glow: {}, top: 0, showFiles: true, tab: '', query: '', cursor: '' }
const dir = (name: string): Entry => ({ name, kind: 'dir', mtimeMs: 0, isLink: false })
const file = (name: string, mtimeMs = 1): Entry => ({ name, kind: 'file', mtimeMs, isLink: false })

// A disk made of file paths and their times; a folder is a path with files under it, its own time in `times`. The same
// disk answers the plugin's calls and, as `$`, a direct call of tree.ts.
function disk(on: On, files: Record<string, number>, times: Record<string, number> = {}) {
  const lists: string[] = []
  const isDir = (p: string) => Object.keys(files).some(f => f.startsWith(`${p}/`))
  const list = (at: string) => {
    lists.push(at)
    if (!isDir(at)) throw new Error(`list ${at} failed: ENOENT`)
    const names = [...new Set(Object.keys(files).filter(f => f.startsWith(`${at}/`)).map(f => f.slice(at.length + 1).split('/')[0]!))]
    return names.map(name => (isDir(`${at}/${name}`) ? { name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false } : { name, kind: 'file', size: 1, mtimeMs: files[`${at}/${name}`]!, isLink: false }))
  }
  const stat = (at: string) => {
    if (isDir(at)) return { kind: 'dir', size: 0, mtimeMs: times[at] ?? 1, isLink: false, version: '' }
    if (at in files) return { kind: 'file', size: 1, mtimeMs: files[at]!, isLink: false, version: '' }
    throw new Error(`stat ${at} failed: ENOENT`)
  }
  // On Windows the kit hands these hooks the path as the system spells it: `/p` arrives as `D:\\p`.
  const at = (e: unknown) => (e as { path: string }).path.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/')
  on('fs.list', (_, e) => ({ value: list(at(e)) }) as never)
  on('fs.stat', (_, e) => ({ value: stat(at(e)) }) as never)
  on('fs.exists', (_, e) => ({ value: isDir(at(e)) || at(e) in files }) as never)
  const fs = { list: async (at: string) => list(at), stat: async (at: string) => stat(at) }
  return { lists, files, times, $: { fs } as unknown as EngineInterface }
}

// What the plugin last wrote to a state key, passed on to the kit's own state.
function watchState(on: On) {
  const last = new Map<string, unknown>()
  on('state.set', (_, e, next) => {
    const { key, value } = e as { key: string; value: unknown }
    last.set(key, (value as { value?: unknown } | undefined)?.value ?? value)
    return next(e)
  })
  return { tree: () => last.get('tree') as FileTree, preview: () => last.get('preview') as { tabs: string[]; active: number } }
}

// /tree opened on a disk, in a folder that is no repository unless `git` answers.
async function openTree($: Kit, on: On, files: Record<string, number>, git?: (argv: readonly string[]) => string, text: (path: string) => string = () => '# A') {
  const d = disk(on, files)
  const state = watchState(on)
  // A clock the test moves by hand, for the once-a-second look; registered before the first call on $.
  const clock = mock.clock(on)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.cwd', () => ({ value: '/p' }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('fs.read', (_, e) => ({ value: text((e as { path: string }).path.replace(/\\/g, '/')) }))
  const ran: string[][] = []
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    const stdout = git?.(e.argv)
    return { value: { exitCode: stdout === undefined ? 128 : 0, stdout: stdout ?? '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.command.run({ command: 'tree', args: '' } as never)
  return { ...d, state, ran, clock }
}

const mountPane = ($: Kit, bodyColumns = 80) => $.ui.mount({
  plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
  props: { title: 'Preview', isFocused: true, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
})
type Ui = Awaited<ReturnType<typeof mountPane>>
const treeProps = async (ui: Ui) => (await ui.find({ type: 'Client' }))?.props?.props as { rows: TreeRow[]; gen: number }
const click = (ui: Ui, y: number) => ui.press({ key: `row-${y}` })

test('the tree shows folders first, names as people sort them, what open folders hold, and a folder it cannot open', () => {
  const listed: Listings = new Map([
    ['/p', [dir('docs'), dir('locked'), dir('src'), file('a2.md'), file('a10.md'), file('b.md')]],
    ['/p/src', [file('x.ts')]],
    ['/p/locked', null],
  ])
  const rows = rowsOf('/p', listed, ['/p/src', '/p/locked'])
  expect(rows.map(r => `${r.depth}${r.isNote ? '!' : ''}${r.name}`)).toEqual(['0docs', '0locked', '1!cannot open', '0src', '1x.ts', '0a2.md', '0a10.md', '0b.md'])
  expect(rows[3]).toEqual({ path: '/p/src', name: 'src', depth: 0, isDir: true, isOpen: true })
  // A folder inside a closed one is not shown, even when it was left open.
  expect(shownDirs({ ...empty, open: ['/p/a/b', '/p/c'] })).toEqual(['/p', '/p/c'])
  // A name that holds a line break or an escape is drawn on its own line, not across others.
  expect(printable('a\nb\x1b[2Jc')).toBe('a?b?[2Jc')
  // A long name is cut to its row by cells, a wide character taking two.
  expect(cut('made-by-bash.txt', 8)).toEqual({ text: 'made-by-', cells: 8 })
  expect(cut('a 漢字.txt', 4)).toEqual({ text: 'a 漢', cells: 4 })
  expect(cut('a 漢字.txt', 3)).toEqual({ text: 'a ', cells: 2 })
})

test('a touch glows and ends on time; it opens no folder', () => {
  const t = touch({ ...empty, open: ['/p/src'] }, ['/p/src/lib/sum.ts'], 'write', 1000)
  expect(t.glow).toEqual({ '/p/src/lib/sum.ts': { tone: 'write', until: 1000 + GLOW_MS } })
  expect(t.open).toEqual(['/p/src'])
  expect(settle(t, 1000 + GLOW_MS - 1)).toBe(t)
  expect(settle(t, 1000 + GLOW_MS).glow).toEqual({})
  // Outside the tree, or with no tree shown, nothing changes.
  expect(touch(t, ['/elsewhere/a.ts', '/p'], 'read', 2000)).toBe(t)
  expect(touch({ ...empty, root: '' }, ['/p/a.ts'], 'read', 2000).glow).toEqual({})
  // A click on a folder opens or closes it.
  expect(press(t, '/p/src', true).open).toEqual([])
  expect(press(empty, '/p/src', true).open).toEqual(['/p/src'])
})

test('a glowing file inside a closed folder lights the nearest folder shown, orange over purple', () => {
  const listed: Listings = new Map([['/p', [dir('docs'), dir('src'), file('a.md')]], ['/p/src', [dir('lib'), file('x.ts')]]])
  const rows = rowsOf('/p', listed, ['/p/src'])
  const lit = (tone: 'read' | 'write') => ({ tone, until: 1 })
  const glow = { '/p/docs/report/notes.txt': lit('read'), '/p/src/lib/a.ts': lit('read'), '/p/src/lib/b.ts': lit('write'), '/p/src/x.ts': lit('read'), '/p/a.md': lit('write') }
  expect(Object.fromEntries(glowsOf(rows, glow, '/p'))).toEqual({ '/p/docs': 'read', '/p/src/lib': 'write', '/p/src/x.ts': 'read', '/p/a.md': 'write' })
  // A file not listed in an open folder lights nothing: only a closed folder stands in for what it holds.
  expect(glowsOf(rows, { '/p/src/gone.ts': lit('write') }, '/p').size).toBe(0)
})

test('Windows paths match in either slash and any case, from the drive down', () => {
  expect(inside('C:/Users/Me/proj', 'c:\\users\\me\\PROJ\\src\\a.ts')).toBe(true)
  expect(inside('C:/Users/Me/proj', 'C:/Users/Me/project/a.ts')).toBe(false)
  expect(inside('D:/proj', 'C:/proj/a.ts')).toBe(false)
  expect(dirname('C:/a')).toBe('C:/')
  expect(join('C:/', 'a')).toBe('C:/a')
  expect(ancestorsOf('C:\\Users\\Me\\proj\\src\\lib\\a.ts', 'c:/users/me/proj')).toEqual(['c:/users/me/proj/src/lib', 'c:/users/me/proj/src'])
  expect(ancestorsOf('C:/a.ts', 'C:/')).toEqual([])
  // Claude names a file in its own case: the row the tree drew glows, or the closed folder holding it.
  const t = touch({ ...empty, root: 'C:/Users/Me/proj' }, ['c:/USERS/me/proj/Src/A.ts'], 'read', 0)
  const listed = new Map([['c:/users/me/proj', [dir('Src')]], ['c:/users/me/proj/src', [file('A.ts')]]])
  expect([...glowsOf(rowsOf('C:/Users/Me/proj', listed, []), t.glow, 'C:/Users/Me/proj')]).toEqual([['c:/users/me/proj/src', 'read']])
  expect([...glowsOf(rowsOf('C:/Users/Me/proj', listed, ['C:/Users/Me/proj/Src']), t.glow, 'C:/Users/Me/proj')]).toEqual([['c:/users/me/proj/src/a.ts', 'read']])
  expect(parseStatus(' M src/A.ts\0', 'C:/Users/Me/proj', '')).toEqual(new Map([['c:/users/me/proj/src/a.ts', 'M'], ['c:/users/me/proj/src', '•']]))
})

test('git letters: a change, a new or ignored folder whole, a rename, and the folders holding a change', () => {
  const out = [' M src/a.ts', 'A  src/new.ts', 'R  src/b.ts', 'src/old.ts', '?? notes/', '!! dist/', 'UU c.ts', ' D gone.ts', ''].join('\0')
  const marks = parseStatus(out, '/p', '')
  expect(statusOf(marks, '/p', '/p/src/a.ts')).toBe('M')
  expect(statusOf(marks, '/p', '/p/src/new.ts')).toBe('A')
  expect(statusOf(marks, '/p', '/p/src/b.ts')).toBe('R')
  expect(statusOf(marks, '/p', '/p/src/old.ts')).toBe(undefined)
  expect(statusOf(marks, '/p', '/p/notes/deep/x.md')).toBe('U')
  expect(statusOf(marks, '/p', '/p/notes')).toBe('U')
  expect(statusOf(marks, '/p', '/p/dist/app.js')).toBe('I')
  expect(statusOf(marks, '/p', '/p/c.ts')).toBe('!')
  expect(statusOf(marks, '/p', '/p/src')).toBe('•')
  expect(statusOf(marks, '/p', '/p/clean.ts')).toBe(undefined)
  // Opened in a folder below the repository's top, git names paths from the top.
  expect(parseStatus(' M web/src/a.ts\0 M api/b.ts\0', '/r/web', 'web/')).toEqual(new Map([['/r/web/src/a.ts', 'M'], ['/r/web/src', '•']]))
})

test('a shell command\'s change is told by comparing listings: new names, and files whose time moved since it began', () => {
  const before = [file('a.ts', 100), file('b.ts', 100), file('c.ts', 100)]
  const after = [file('a.ts', 100), file('b.ts', 5000), file('c.ts', 900), file('d.ts', 100)]
  expect(changedIn('/p', before, after, 1000)).toEqual(['/p/b.ts', '/p/d.ts'])
  // A folder not listed before has nothing to compare.
  expect(changedIn('/p', undefined, after, 1000)).toEqual([])
})

test('a glowing row out of view brings the tree to it, a third of the way down', () => {
  expect(revealed(0, 10, 20)).toBe(0)
  expect(revealed(0, 50, 30)).toBe(40)
  expect(revealed(60, 5, 30)).toBe(0)
  expect(revealed(0, -1, 30)).toBe(0)
})

test('the search finds files by name, names that start with the words first', () => {
  const paths = ['/p/src/summary.md', '/p/lib/sum.ts', '/p/a/b/c/sum.ts', '/p/consume.ts', '/p/other.ts']
  expect(matches(paths, 'SUM')).toEqual(['/p/lib/sum.ts', '/p/a/b/c/sum.ts', '/p/src/summary.md', '/p/consume.ts'])
  expect(matches(paths, '  ')).toEqual([])
})

test('a folder is listed once and kept; it is listed again only when its own time moves, and a change in names alone draws', async (_, on) => {
  forgetListings()
  const d = disk(on, { '/p/a.ts': 1, '/p/src/x.ts': 1 }, { '/p': 10 })
  expect(await listDir(d.$, '/p')).toBe(true)
  expect(listings.get('/p')?.map(e => e.name)).toEqual(['src', 'a.ts'])
  expect(await staleDirs(d.$, ['/p', '/p/src'])).toEqual(['/p/src'])
  // A file saved again changes no name: kept, and nothing to draw.
  d.files['/p/a.ts'] = 2
  expect(await listDir(d.$, '/p')).toBe(false)
  // A file made outside Claude moves the folder's time.
  d.files['/p/b.ts'] = 1
  d.times['/p'] = 11
  expect(await staleDirs(d.$, ['/p'])).toEqual(['/p'])
  expect(await listDir(d.$, '/p')).toBe(true)
  // A folder deleted while open is looked at once, and again only when it is back.
  delete d.files['/p/src/x.ts']
  await listDir(d.$, '/p/src')
  expect(listings.get('/p/src')).toBe(null)
  expect(await staleDirs(d.$, ['/p/src'])).toEqual([])
})

test('a link to a folder opens like a folder', async () => {
  forgetListings()
  const fs = {
    list: async (at: string) => (at === '/p' ? [{ name: 'up', kind: 'other', size: 0, mtimeMs: 0, isLink: true }, { name: 'f', kind: 'other', size: 0, mtimeMs: 0, isLink: true }] : []),
    stat: async (at: string) => ({ kind: at === '/p/up' ? 'dir' : 'file', size: 0, mtimeMs: 1, isLink: true, version: '' }),
  }
  await listDir({ fs } as unknown as EngineInterface, '/p')
  expect(rowsOf('/p', listings, ['/p/up']).map(r => [r.name, r.isDir])).toEqual([['up', true], ['f', false]])
})

test('/tree lists before its first drawing, and a drawing lists nothing', async ($, on) => {
  const d = await openTree($, on, { '/p/a.md': 1, '/p/src/x.ts': 1 })
  expect(d.state.tree().root).toBe('/p')
  const listed = d.lists.length
  const ui = await mountPane($)
  await click(ui, 0)
  const after = d.lists.length
  expect(after).toBeGreaterThan(listed)
  const rows = (await treeProps(ui)).rows.map(r => r.text)
  expect(rows).toEqual(['▾ src', '    x.ts', '  a.md'])
  // Drawn again with the folder open: nothing listed.
  expect(d.lists.length).toBe(after)
  // Outside a repository no letters.
  expect((await treeProps(ui)).rows.some(r => r.mark)).toBe(false)
  await ui.unmount()
})

test('a click in the tree reuses one tab, and leaves a tab the person has alone', async ($, on) => {
  const d = await openTree($, on, { '/p/a.md': 1, '/p/b.md': 1, '/p/c.md': 1, '/p/kept.md': 1 })
  await $.command.run({ command: 'preview', args: '/p/kept.md' } as never)
  const ui = await mountPane($, 200)
  await click(ui, 0)
  expect(d.state.preview()).toEqual({ tabs: ['/p/kept.md', '/p/a.md'], active: 1, showPath: false })
  await click(ui, 1)
  expect(d.state.preview().tabs).toEqual(['/p/kept.md', '/p/b.md'])
  await click(ui, 3)
  expect(d.state.preview()).toEqual({ tabs: ['/p/kept.md', '/p/b.md'], active: 0, showPath: false })
  // A press from a drawing the tree has since replaced does nothing.
  await ui.post({ press: 2, gen: -1 })
  expect(d.state.preview().tabs).toEqual(['/p/kept.md', '/p/b.md'])
  await ui.unmount()
})

test('git letters and ignored rows are drawn; .git is not', async ($, on) => {
  const d = await openTree($, on, { '/p/.git/HEAD': 1, '/p/a.ts': 1, '/p/dist/x.js': 1, '/p/new.md': 1 }, argv => (argv.includes('rev-parse') ? '\n' : ' M a.ts\0!! dist/\0?? new.md\0'))
  const ui = await mountPane($)
  expect((await treeProps(ui)).rows).toEqual([
    { text: '▸ dist', isDim: true },
    { text: '  a.ts', mark: 'M' },
    { text: '  new.md', mark: 'U' },
  ])
  // Read on this computer, without taking git's lock.
  expect(d.ran.length).toBeGreaterThan(0)
  expect(d.ran.every(argv => argv[0] === 'git' && argv[1] === '--no-optional-locks')).toBe(true)
  await ui.unmount()
})

// The transcript as the plugin reads it on: the rows after a uuid, or the newest `last`. A row seen before /tree is past.
type Said = { role: 'user' | 'assistant'; text: string; toolUses: unknown[]; toolResults?: unknown[]; uuid: string }
function transcript(on: On) {
  const rows: Said[] = [{ role: 'assistant', text: '', toolUses: [{ tool_use_id: 't0', tool: 'Read', input: { file_path: '/p/a.md' }, text: 'old' }], uuid: 'u0' }]
  on('session.messages', (_, e) => {
    const { after, last } = (e ?? {}) as { after?: string; last?: number }
    if (after !== undefined) return { value: rows.slice(rows.findIndex(r => r.uuid === after) + 1) } as never
    return { value: last ? rows.slice(-last) : rows } as never
  })
  const said = (row: Omit<Said, 'uuid' | 'text'>) => rows.push({ text: '', ...row, uuid: `u${rows.length}` })
  return { rows, said }
}
// A session started, so its once-a-second look runs as the test moves the clock.
async function startSession($: Kit, d: { clock: ReturnType<typeof mock.clock> }) {
  await $.session.start({ source: 'resume', cwd: '/p' } as never).catch(() => undefined)
  return d.clock
}
const tones = (t: FileTree) => Object.fromEntries(Object.entries(t.glow).map(([p, g]) => [p, g.tone]))

test('a file Claude reads glows purple and one it changes orange, read off the transcript within a second', async ($, on) => {
  const { said } = transcript(on)
  const d = await openTree($, on, { '/p/a.md': 1, '/p/src/x.ts': 1 })
  const clock = await startSession($, d)
  await clock.advance(1000)
  // What Claude did before /tree is not lit.
  expect(tones(d.state.tree())).toEqual({})
  said({ role: 'assistant', toolUses: [{ tool_use_id: 't1', tool: 'Read', input: { file_path: '/p/a.md' } }] })
  await clock.advance(1000)
  // A call still running has not read the file yet.
  expect(tones(d.state.tree())).toEqual({})
  said({ role: 'user', toolUses: [], toolResults: [{ tool_use_id: 't1', text: '# A' }] })
  said({ role: 'assistant', toolUses: [{ tool_use_id: 't2', tool: 'Edit', input: { file_path: '/p/src/x.ts' }, text: 'done' }] })
  // A refused or failed call changed nothing.
  said({ role: 'assistant', toolUses: [{ tool_use_id: 't3', tool: 'Write', input: { file_path: '/p/b.md' }, text: 'denied', isError: true }] })
  await clock.advance(1000)
  expect(tones(d.state.tree())).toEqual({ '/p/a.md': 'read', '/p/src/x.ts': 'write' })
})

test('a file a shell command made glows orange; one it left alone does not', async ($, on) => {
  const { said } = transcript(on)
  const d = await openTree($, on, { '/p/old.ts': 1 })
  const clock = await startSession($, d)
  said({ role: 'assistant', toolUses: [{ tool_use_id: 't1', tool: 'Bash', input: { command: 'touch made.ts' } }] })
  await clock.advance(1000)
  d.files['/p/made.ts'] = Date.now()
  said({ role: 'user', toolUses: [], toolResults: [{ tool_use_id: 't1', text: '' }] })
  await clock.advance(1000)
  expect(Object.keys(d.state.tree().glow)).toEqual(['/p/made.ts'])
})

test('a file Claude reads in a closed folder lights that folder, which stays closed', async ($, on) => {
  const { said } = transcript(on)
  const d = await openTree($, on, { '/p/docs/report/notes.txt': 1, '/p/a.md': 1 })
  const ui = await mountPane($)
  const clock = await startSession($, d)
  said({ role: 'assistant', toolUses: [{ tool_use_id: 't1', tool: 'Read', input: { file_path: '/p/docs/report/notes.txt' }, text: 'x' }] })
  await clock.advance(1000)
  expect(d.state.tree().open).toEqual([])
  expect((await treeProps(ui)).rows).toEqual([{ text: '▸ docs', tone: 'read' }, { text: '  a.md' }])
  await ui.unmount()
})

test('a glowing row out of view brings the tree to it', async ($, on) => {
  const { said } = transcript(on)
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`/p/f${String(i).padStart(2, '0')}.md`, 1]))
  const d = await openTree($, on, files)
  const ui = await mountPane($)
  const clock = await startSession($, d)
  expect(d.state.tree().top).toBe(0)
  said({ role: 'assistant', toolUses: [{ tool_use_id: 't1', tool: 'Read', input: { file_path: '/p/f55.md' }, text: '# A' }] })
  await clock.advance(1000)
  // 29 rows show under the search field: the row lands a third of the way down.
  expect(d.state.tree().top).toBe(55 - 9)
  await ui.unmount()
})

test('the search takes what is typed in its field and shows the files by name, with their folder', async ($, on) => {
  const d = await openTree($, on, { '/p/src/sum.ts': 1, '/p/lib/summary.md': 1, '/p/x.ts': 1 })
  const ui = await mountPane($)
  await ui.input({ key: 'search', text: 'sum', kind: 'change' })
  expect(d.state.tree().query).toBe('sum')
  expect((await treeProps(ui)).rows).toEqual([{ text: '  sum.ts', note: 'src' }, { text: '  summary.md', note: 'lib' }])
  await ui.unmount()
})

test('a narrow pane shows the tree alone until a file is opened, and t brings it back', async ($, on) => {
  await openTree($, on, { '/p/a.md': 1 })
  const ui = await mountPane($, 50)
  expect((await ui.find({ type: 'Client' }))?.props?.width).toBe(50)
  await $.command.run({ command: 'preview', args: '/p/a.md' } as never)
  expect(await ui.find({ type: 'Client' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^A$/ }))?.text).toBe('A')
  await ui.press({ key: 'files' })
  expect((await ui.find({ type: 'Client' }))?.props?.width).toBe(50)
  await ui.unmount()
})

test('keys move through the tree, open and close folders, and open files', () => {
  const listed: Listings = new Map([['/p', [dir('src'), file('a.md'), file('b.md')]], ['/p/src', [file('x.ts')]]])
  let t = empty
  const go = (k: string, view = 30) => {
    const done = keyed(t, rowsOf(t.root, listed, t.open), k, view)
    if (done) t = done.tree
    return done
  }
  // Nothing under the cursor yet: the first move lands on the first row; enter has nothing to act on.
  expect(go('return')).toBeUndefined()
  go('j')
  expect(t.cursor).toBe('/p/src')
  go('down')
  go('j')
  expect(t.cursor).toBe('/p/b.md')
  // Past the last row it stays.
  go('j')
  expect(t.cursor).toBe('/p/b.md')
  go('up')
  go('k')
  go('k')
  expect(t.cursor).toBe('/p/src')
  // l opens the folder under the cursor; it is listed first.
  expect(go('l')).toEqual({ tree: t, list: '/p/src' })
  expect(t.open).toEqual(['/p/src'])
  go('j')
  // Enter on a file shows it in the preview.
  expect(go('return')?.open).toBe('/p/src/x.ts')
  expect(go('l')?.open).toBe('/p/src/x.ts')
  // h goes up to the folder, then closes it.
  go('h')
  expect(t.cursor).toBe('/p/src')
  go('left')
  expect(t.open).toEqual([])
  // Enter on a folder opens and closes it.
  go('return')
  expect(t.open).toEqual(['/p/src'])
  go('return')
  expect(t.open).toEqual([])
  // A move keeps the cursor in view, scrolling as little as it can.
  t = { ...t, cursor: '' }
  go('j', 2)
  go('j', 2)
  go('j', 2)
  expect(t.top).toBe(1)
  go('k', 2)
  go('k', 2)
  expect(t.top).toBe(0)
  // Not the tree's: another key, or a modifier with it.
  expect(go('x')).toBeUndefined()
})

test('a click puts the cursor on its row, drawn only while the pane has the keys', async ($, on) => {
  await openTree($, on, { '/p/a.md': 1, '/p/b.md': 1 })
  const ui = await mountPane($, 200)
  await click(ui, 1)
  expect((await treeProps(ui)).rows.map(r => !!r.isCursor)).toEqual([false, true])
  await ui.redraw({ title: 'Preview', isFocused: false, bodyColumns: 200, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as never)
  expect((await treeProps(ui)).rows.some(r => r.isCursor)).toBe(false)
  await ui.unmount()
})

test('a code file opened from the tree is shown as highlighted source with line numbers; a binary file is not', async ($, on) => {
  await openTree($, on, { '/p/a.ts': 1, '/p/b.bin': 1 }, undefined, path => (path.endsWith('.ts') ? 'const a = 1\r\n\tb\x07\n' : 'PK\0\x03'))
  const ui = await mountPane($, 200)
  await click(ui, 0)
  expect((await ui.find({ type: 'Code' }))?.props).toMatchObject({ source: 'const a = 1\n\tb?', path: '/p/a.ts', startLine: 1 })
  await click(ui, 1)
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /b\.bin has no preview here/ })).toBeDefined()
  await ui.unmount()
})

test('the files Claude touched in a folder, newest first, a change staying a change; a long path cut in its middle', () => {
  const log = new Map()
  logTouch(log, '/p/docs/a.md', 'write', 0)
  logTouch(log, '/p/docs/b.md', 'read', 1)
  logTouch(log, '/p/src/x.ts', 'read', 2)
  logTouch(log, '/p/docs/a.md', 'read', 3)
  const paths = (now: number, dir = '/p/docs') => activityIn(log, dir, now).map(x => `${x.path} ${x.tone}`)
  // A file read after it was changed stays changed, and moves first.
  expect(paths(10)).toEqual(['/p/docs/a.md write', '/p/docs/b.md read'])
  expect(paths(10, '/p/do')).toEqual([])
  // A read drops out 15 minutes after the last read of it; a change stays all session.
  expect(paths(1 + READ_KEPT_MS - 1)).toEqual(['/p/docs/a.md write', '/p/docs/b.md read'])
  expect(paths(1 + READ_KEPT_MS)).toEqual(['/p/docs/a.md write'])
  logTouch(log, '/p/docs/b.md', 'read', 1 + READ_KEPT_MS)
  expect(paths(1 + READ_KEPT_MS)).toEqual(['/p/docs/b.md read', '/p/docs/a.md write'])
  expect(paths(99 * READ_KEPT_MS)).toEqual(['/p/docs/a.md write'])
  // The log keeps the newest TOUCHES_MAX files.
  const many = new Map()
  for (let i = 0; i <= TOUCHES_MAX; i++) logTouch(many, `/p/f${i}.md`, 'write', i)
  expect(many.size).toBe(TOUCHES_MAX)
  expect(many.has('/p/f0.md')).toBe(false)
  expect(many.has(`/p/f${TOUCHES_MAX}.md`)).toBe(true)
  expect(middle('report/notes.txt', 20)).toBe('report/notes.txt')
  expect(middle('report/2026/dec/notes.txt', 20)).toBe('report/…/notes.txt')
  expect(middle('a-long-folder-name/2026/notes.txt', 16)).toBe('…/notes.txt')
  expect(middle('report/a-very-long-file-name.txt', 10)).toBe('…-name.txt')
  // Picking one opens every folder down to it and puts the cursor on it.
  expect(reveal({ ...empty, open: ['/p/src'] }, '/p/docs/report/notes.txt')).toEqual({ ...empty, open: ['/p/src', '/p/docs/report', '/p/docs'], cursor: '/p/docs/report/notes.txt' })
})

test('the cursor on a closed folder Claude worked in lists its files under the tree; a row opens the file there', async ($, on) => {
  const { said } = transcript(on)
  const use = (id: string, tool: string, file: string) => said({ role: 'assistant', toolUses: [{ tool_use_id: id, tool, input: { file_path: file }, text: 'ok' }] })
  // Before /tree, still this session: a change is listed; a read, whose time the transcript doesn't give, is not.
  use('b0', 'Edit', '/p/docs/b.md')
  use('b1', 'Read', '/p/docs/old.md')
  const files = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map(n => [`/p/docs/${n}.md`, 1]))
  const d = await openTree($, on, { ...files, '/p/docs/old.md': 1, '/p/docs/report/2026/notes.txt': 1, '/p/z.md': 1 })
  const ui = await mountPane($, 200)
  const clock = await startSession($, d)
  use('t1', 'Edit', '/p/docs/c.md')
  use('t2', 'Read', '/p/docs/d.md')
  use('t3', 'Write', '/p/docs/e.md')
  use('t4', 'Read', '/p/docs/f.md')
  use('t5', 'Edit', '/p/docs/a.md')
  use('t6', 'Read', '/p/docs/a.md')
  use('t7', 'Read', '/p/docs/report/2026/notes.txt')
  await clock.advance(1000)
  const height = async () => (await ui.find({ type: 'Client' }))?.props?.height
  expect(await height()).toBe(29)
  // Open, then closed again: the cursor stays on it.
  await click(ui, 0)
  await click(ui, 0)
  expect((await ui.find({ type: 'Text', text: /touched by Claude/ }))?.text).toBe(' docs/ · touched by Claude')
  const listed = await Promise.all([0, 1, 2, 3, 4].map(async i => (await ui.find({ key: `activity-${i}` }))?.text.replace(/ +/g, ' ')))
  expect(listed).toEqual([' 1 report/…/notes.txt read', ' 2 a.md changed', ' 3 f.md read', ' 4 e.md changed', ' 5 d.md read'])
  expect((await ui.find({ type: 'Text', text: /more$/ }))?.text).toBe('   +2 more')
  // The rows it takes come off the tree.
  expect(await height()).toBe(21)
  await ui.press({ key: 'activity-0' })
  const path = '/p/docs/report/2026/notes.txt'
  expect(d.state.preview().tabs).toEqual([path])
  expect(d.state.tree()).toMatchObject({ cursor: path, open: ['/p/docs/report/2026', '/p/docs/report', '/p/docs'] })
  const rows = (await treeProps(ui)).rows
  expect(rows.find(r => r.isCursor)?.text).toBe('        notes.txt')
  expect(await ui.find({ type: 'Text', text: /touched by Claude/ })).toBeUndefined()
  expect(await height()).toBe(29)
  await ui.unmount()
})

test('o opens a file with the command the setting names, at a line, each word one argument and no shell', () => {
  expect(editorArgv('code -g {path}:{line}', '/p/a b.ts', 12)).toEqual(['code', '-g', '/p/a b.ts:12'])
  // Without {path} the path goes last.
  expect(editorArgv('zed', '/p/a.ts', 1)).toEqual(['zed', '/p/a.ts'])
  // Quotes keep a word whole; what the path holds stays as it is.
  expect(editorArgv(`"/Apps/My Editor/ed" --line {line} '{path}'`, '/p/$&;rm -rf ~.ts', 3)).toEqual(['/Apps/My Editor/ed', '--line', '3', '/p/$&;rm -rf ~.ts'])
  // An empty setting names no command: the system's default app opens the file.
  expect(editorArgv('   ', '/p/a.ts', 1)).toBeUndefined()
})
