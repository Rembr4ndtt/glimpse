import { expect, test, type TestBody } from 'claude-code/testing'
import { beside, columnsOf, flat, pieces, spread } from './markdown'
import { blocks, diagram, nextPicture, paneTakes, drawsOwnThumbnails, drawsThumbnails, editorArgv, hasNoAlpha, inCells, leastFor, linkable, LINKS, opensFiles, PICTURES, PICTURE_COPY, REMOTE_ON, REMOTE_OFF, PICTURE_READ, pressable, showing, submitted, textRows, takesOverDraft, thumbsAbove, toPath, wrapped, pointed, shownZoom, zoomed } from './register'

type Zoomed = { z: number; x: number; y?: number }

test('bold and code paragraphs and flat lists are drawn, the rest stays markdown', async () => {
  const lead = blocks('**Cover** — this time.')
  expect(lead.map(b => b.kind)).toEqual(['para'])
  const out = blocks('Iya, **betul** di `src/a.ts`.\n\n- satu **dua**\n- tiga\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\n# Judul **x**\n\nbiasa saja')
  expect(out.map(b => b.kind)).toEqual(['para', 'list', 'markdown', 'markdown', 'markdown'])
  expect(out[0]).toEqual({ kind: 'para', spans: [{ text: 'Iya, ', kind: 'plain' }, { text: 'betul', kind: 'bold' }, { text: ' di ', kind: 'plain' }, { text: 'src/a.ts', kind: 'code' }, { text: '.', kind: 'plain' }] })
  expect((out[2] as { text: string }).text).toContain('const b = 2')
})

test('the copy icon puts the code alone on the clipboard', async ($, on) => {
  const copied: string[] = []
  on('ui.copy', (_, e) => { copied.push(e.text); return { value: { isCopied: true } } })
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>code</Text> })
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'CodeBlock', requestId: 'b1', surface: 'terminal',
    props: { language: 'bash', source: 'ls -la', isClosed: true },
  })
  await ui.press({ key: 'copy' })
  expect(copied).toEqual(['ls -la'])
  await ui.unmount()
})

test('a mermaid fence is drawn as a diagram, and as its source where it does not fit', async ($, on) => {
  const copied: string[] = []
  on('ui.copy', (_, e) => { copied.push(e.text); return { value: { isCopied: true } } })
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>source</Text> })
  const source = 'graph TD\n  A[Start] --> B[Ship]'
  const mount = (columns: number) => $.ui.mount({
    plugin: 'glimpse', component: 'CodeBlock', requestId: `m${columns}`, surface: 'terminal', viewport: { columns, rows: 40 },
    props: { language: 'mermaid', source, isClosed: true },
  })
  const wide = await mount(80)
  expect((await wide.find({ type: 'Text', text: /│ Start │/ }))?.text).toMatch(/│ +Ship +│/)
  expect(await wide.find({ type: 'Text', text: 'source' })).toBeUndefined()
  expect(await wide.find({ type: 'Text', text: /too wide/ })).toBeUndefined()
  await wide.press({ key: 'copy' })
  expect(copied).toEqual([source])
  await wide.unmount()
  const narrow = await mount(16)
  // Claude Code doesn't highlight mermaid, so the source is drawn plain, under a line that says why.
  expect((await narrow.find({ type: 'Text', text: source }))?.text).toBe(source)
  expect(await narrow.find({ type: 'Text', text: 'too wide to draw here; source shown' })).toBeDefined()
  await narrow.unmount()
})

test('code in a language Claude Code does not highlight has no second language line under the label', async ($, on) => {
  on('clock.sleep', () => ({ value: undefined }))
  // Claude Code's own block, which puts a line with the language over code it can't highlight.
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>own block</Text> })
  const source = 'graph LR\n  A --> B --> C --> D'
  const mount = (language: string) => $.ui.mount({
    plugin: 'glimpse', component: 'CodeBlock', requestId: `l-${language}`, surface: 'terminal', viewport: { columns: 16, rows: 40 },
    props: { language, source, isClosed: true },
  })
  for (const language of ['mermaid', 'vue', 'csv', 'foo']) {
    const ui = await mount(language)
    expect((await ui.find({ type: 'Text', text: source }))?.text).toBe(source)
    expect(await ui.find({ type: 'Text', text: 'own block' })).toBeUndefined()
    await ui.unmount()
  }
  for (const language of ['python', 'ts', 'diff', 'toml', '']) {
    const ui = await mount(language)
    expect(await ui.find({ type: 'Text', text: 'own block' })).toBeDefined()
    await ui.unmount()
  }
})

test('a mermaid diagram that would lose or change a word is not drawn', () => {
  // `A-->B` without spaces was read as one node `A--`, and D was lost.
  for (const arrow of ['-->', '-.->', '---']) expect(diagram(`graph LR\n  C${arrow}D`)).toMatch(/│ C [│├].*│ D │/s)
  expect(diagram('graph LR\n  my-node-->other')).toMatch(/my-node.*other/s)
  // Text inside a label stays as written.
  expect(diagram('graph LR\n  A["a--b"] --> B')).toContain('a--b')
  // Labelled ids, aliases and <br> are not words of the drawing.
  expect(diagram('graph TD\n  A[Start] --> B{OK?}\n  B -->|yes| C[Ship]\n  B -->|no| A')).toContain('yes')
  expect(diagram('sequenceDiagram\n  participant U as User\n  U->>U: think')).toContain('think')
  expect(diagram('graph TD\n  A["one<br/>two"] --> B')).toContain('two')
  // Its parser drops these words without a fault.
  for (const text of ['graph LR\n  Ölçer --> B', 'graph LR\n  A --> B;C --> D', 'graph LR\n  A --o B']) expect(diagram(text)).toBe('')
  // It counts every character as one cell, so a wider or zero-width one pushes its box out of line; accents are fine.
  for (const label of ['日本語 ラベル', 'Deploy 🚀', '한국어', 'ｆｕｌｌ', 'Flag 🇮🇩', 'Cafe\u0301']) expect(diagram(`graph LR\n  A["${label}"] --> B`)).toBe('')
  expect(diagram('graph LR\n  A["Café über"] --> B')).toContain('Café über')
  // Kinds it can't draw throw, and so does nonsense. (pie and gantt are drawn by charts.ts: see charts.test.tsx.)
  for (const text of ['zenuml\n  A.b()', 'not a diagram']) expect(diagram(text)).toBe('')
})

test('a flowchart too big to draw quickly shows its source, without being drawn', () => {
  // Thirty short chains side by side: 150 edges took about a second to draw, and the drawing was wider than any screen.
  const chains = (n: number, label = '') => `graph TD\n${Array.from({ length: n }, (_, i) => `  C${i % 30}_${Math.floor(i / 30)}${label ? `["${label} ${i}"]` : ''} --> C${i % 30}_${Math.floor(i / 30) + 1}`).join('\n')}`
  const began = Date.now()
  expect(diagram(chains(150))).toBe('')
  expect(diagram(chains(20, 'x'.repeat(200)))).toBe('')
  expect(Date.now() - began).toBeLessThan(100)
  expect(diagram(chains(10))).toContain('C9_0')
  // A chain of 25 boxes sent its path search over an endless grid until memory ran out.
  const chain = (n: number) => `graph TD\n${Array.from({ length: n }, (_, i) => `  N${i} --> N${i + 1}`).join('\n')}`
  const at = Date.now()
  expect(diagram(chain(25))).toBe('')
  expect(Date.now() - at).toBeLessThan(1000)
  expect(diagram(chain(20))).toContain('N20')
})

test('a .mmd or .mermaid file is drawn as one diagram in the preview pane, and as code where it is not one', async ($, on) => {
  let text = 'pie\n  "a" : 1'
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/a/flow.mmd'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }))
  on('fs.read', () => ({ value: text }))
  // Saved again with new text: its time changes too.
  on('fs.stat', () => ({ value: { mtimeMs: text.length, size: text.length } }) as never)
  const mount = () => $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  const drawn = await mount()
  expect((await drawn.find({ type: 'Text', text: /a +█{30} /s }))?.text).toBeDefined()
  await drawn.unmount()
  text = 'zenuml\n  A.b()'
  const source = await mount()
  expect((await source.find({ type: 'Text', text: /A\.b\(\)/ }))?.text).toBe(text)
  await source.unmount()
})

test('an image line is drawn inline and local links become file links', async () => {
  const out = blocks('![Cover](/Users/a/b.webp)\n\n[Front](/Users/a/front.webp) · [Web](https://x.dev)')
  expect(out[0]).toEqual({ kind: 'image', alt: 'Cover', path: '/Users/a/b.webp' })
  expect(linkable((out[1] as { text: string }).text)).toBe('[Front](file:///Users/a/front.webp) · [Web](https://x.dev)')
})

test('an image line right under or above text is still drawn', () => {
  for (const isPlain of [true, false]) {
    const out = blocks('**In the pane**\n![Chart](/a/b.png)\n![Menu](/a/c.png)\nBoth from today.', isPlain)
    expect(out.map(b => b.kind === 'image' ? b.path : 'text')).toEqual(['text', '/a/b.png', '/a/c.png', 'text'])
  }
  // Shown as written: inside a sentence, a list, a quote, a fence of any kind or an indented block.
  for (const text of ['See ![Chart](/a/b.png) here', '- one\n    ![Chart](/a/b.png)', '> ![Chart](/a/b.png)', '```\n![Chart](/a/b.png)\n```', '~~~\n![Chart](/a/b.png)\n~~~', '- a\n  ```\n  ![Chart](/a/b.png)\n  ```', 'a\n![Web](https://x.dev/b.png)'])
    expect(blocks(text, true).some(b => b.kind === 'image')).toBe(false)
})

test('a picture line inside any fence stays code, blank lines in the fence or not', () => {
  for (const text of [
    '~~~\na\n\n![p](/a/b.png)\n~~~',
    '````\n```\n\n![p](/a/b.png)\n```\n````',
    '- a\n\n  ```\n  x\n\n  ![p](/a/b.png)\n  ```',
    '   ```\nx\n\n![p](/a/b.png)\n   ```',
  ]) for (const isPlain of [true, false]) expect(blocks(text, isPlain).some(b => b.kind === 'image')).toBe(false)
  // A fence closed by a shorter run or the other mark is still open; after the real close, pictures are drawn again.
  expect(blocks('````\n```\n\n![p](/a/b.png)\n````\n\n![q](/a/c.png)', true).filter(b => b.kind === 'image').map(b => b.kind === 'image' && b.path)).toEqual(['/a/c.png'])
  expect(blocks('```\n~~~\n\n![p](/a/b.png)\n```\n\n![q](/a/c.png)', true).filter(b => b.kind === 'image').length).toBe(1)
  // Backticks in the info string make no fence.
  expect(blocks('```a``` b\n\n![q](/a/c.png)', true).some(b => b.kind === 'image')).toBe(true)
})

test('an md tab is drawn as Markdown in the preview pane', async ($, on) => {
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/a/notes.md'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }))
  on('fs.read', () => ({ value: '# Judul\n\n[gambar](/a/b.png)' }))
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  expect((await ui.find({ type: 'Markdown' }))?.props?.text).toBe('[gambar](file:///a/b.png)')
  expect((await ui.find({ type: 'Text', text: /Judul/ }))?.text).toBe('Judul')
  await ui.unmount()
})

test('in the Markdown preview a web link opens on a plain click; file links open in the preview', async ($, on) => {
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/a/notes.md'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }))
  on('fs.read', () => ({ value: 'See [web](https://x.dev), [n](/a/n.md) and [code](x.ts).' }))
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  expect((await ui.find({ type: 'Markdown' }))?.props?.pressableLinks).toEqual(['file:///a/n.md', 'file:///a/x.ts'])
  await ui.unmount()
})

test('pictures in the draft are drawn above the prompt, one per image', async ($, on) => {
  on('state.get', (_, e) => ((e as { key?: string }).key === 'pasted'
    ? { value: { value: [{ n: 1, file: '/a.png' }, { n: 2, file: '/b.png' }], version: 1 } }
    : { value: { value: undefined, version: 0 } }))
  on('process.run', (_, e) => ({ value: { exitCode: 0, stdout: 'pixelWidth: 100\npixelHeight: 100', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.read', () => ({ value: { base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=' } }))
  const ui = await $.ui.mount({ plugin: 'glimpse', component: 'AbovePrompt', requestId: 'above', surface: 'terminal', props: { hasSurvey: false } as never })
  expect((await ui.find({ type: 'Text', text: /#1/ }))?.text).toBe('#1')
  expect((await ui.find({ type: 'Text', text: /#2/ }))?.text).toBe('#2')
  await ui.unmount()
})

test('a pasted picture is the file Claude Code keeps for its number, and the clipboard is read only without one', async () => {
  const ran: string[][] = []
  let isKept = true
  const kept = '/tmp/claude-501/-w-app/b0e7c2d4-1111-4222-8333-444455556666/images/3.png'
  // The kit raises no prompt.change, so the lookup runs on its own, on a stand-in for the engine.
  const $ = {
    session: { info: async () => ({ platform: 'macos' }), id: async () => 'b0e7c2d4-1111-4222-8333-444455556666' },
    process: { run: async (argv: string[]) => {
      ran.push(argv)
      const stdout = argv[0] === 'sh' && argv.at(-1) === '3' && isKept ? `${kept}\n` : argv[0] === 'printenv' ? '/T/' : ''
      return { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    } },
  } as never
  expect(await nextPicture($, 3)).toBe(kept)
  expect(ran.filter(c => c[0] === 'osascript')).toEqual([])
  // Not kept, as by an older Claude Code: the clipboard is read.
  isKept = false
  await nextPicture($, 3)
  expect(ran.filter(c => c[0] === 'osascript').length).toBe(1)
})

test('the picture script keeps its escapes, so osascript can parse it', () => {
  expect(PICTURE_READ).toContain("out.join('\\n')")
  expect(PICTURE_READ.split('\n').every(line => (line.match(/'/g)?.length ?? 0) % 2 === 0)).toBe(true)
})

test('in the theme palette text stays whole for Claude Code to draw; only pictures and fences split off', () => {
  expect(blocks('a **b**\n\n- c `d`\n\n# e', true)).toEqual([{ kind: 'markdown', text: 'a **b**\n\n- c `d`\n\n# e' }])
  expect(blocks('a **b**\n\n![p](/x/p.png)\n\nc', true).map(b => b.kind)).toEqual(['markdown', 'image', 'markdown'])
})

test('a long md is cut below the drawing cap, with a note', async ($, on) => {
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/a/long.md'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }))
  on('fs.read', () => ({ value: 'x'.repeat(150_000) }))
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  const text = String((await ui.find({ type: 'Markdown' }))?.props?.text)
  expect(text.length).toBeLessThan(91_000)
  expect(await ui.find({ type: 'Text', text: /Preview cut here/ })).toBeDefined()
  await ui.unmount()
})

test('a PDF without poppler says how to get it', async ($, on) => {
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/a/doc.pdf'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }))
  on('process.run', () => { throw new Error('spawn pdfinfo ENOENT') })
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  expect((await ui.find({ type: 'Text', text: /Cannot read/ }))?.text).toContain('brew install poppler')
  await ui.unmount()
})

test('two drawings of one PDF page at once make it once', async ($, on) => {
  const ran: string[] = []
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/a/doc.pdf'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  on('process.run', async (_, e) => {
    ran.push(e.argv[0]!)
    if (e.argv[0] === 'pdftoppm') await new Promise<void>(go => (globalThis as unknown as { setTimeout: (go: () => void, ms: number) => void }).setTimeout(go, 20))
    const stdout = e.argv[0] === 'pdfinfo' ? 'Pages: 3' : e.argv[0] === 'printenv' ? '/T/' : 'pixelWidth: 1200\npixelHeight: 1600'
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  // The same pane drawn twice at once, as on the terminal and an attached desktop.
  const mount = (surface: string) => $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface,
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  } as never)
  const panes = await Promise.all([mount('terminal'), mount('desktop')])
  expect(ran.filter(c => c === 'pdftoppm').length).toBe(1)
  for (const pane of panes) await pane.unmount()
})

test('the strip shows at most 8 tiles and counts the rest', async ($, on) => {
  const list = Array.from({ length: 11 }, (_, i) => ({ n: i + 1, file: `/p/${i}.png` }))
  on('state.get', (_, e) => ((e as { key?: string }).key === 'pasted'
    ? { value: { value: list, version: 1 } }
    : { value: { value: undefined, version: 0 } }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: 'no', isStdoutTruncated: false, isStderrTruncated: false } }))
  const ui = await $.ui.mount({ plugin: 'glimpse', component: 'AbovePrompt', requestId: 'above', surface: 'terminal', props: { hasSurvey: false } as never })
  expect((await ui.find({ type: 'Text', text: /more/ }))?.text).toBe('+3 more')
  expect(await ui.find({ type: 'Text', text: /^#9$/ })).toBeUndefined()
  await ui.unmount()
})

test('the copy script keeps its escapes, so osascript matches .png alone', async () => {
  expect(PICTURE_COPY).toContain('/\\.png$/i')
})

test('Windows paths become file links and come back as paths', async () => {
  expect(linkable('[a](C:\\Users\\a\\b.md) [w](https://x.dev)')).toBe('[a](file:///C:/Users/a/b.md) [w](https://x.dev)')
  expect(toPath('file:///C:/Users/a/b%20c.md')).toBe('C:/Users/a/b c.md')
  expect(toPath('file:///home/a/b.md')).toBe('/home/a/b.md')
  // An escaped slash is part of a name, never a folder break.
  expect(toPath('/tmp/a%2Fb%20c.png')).toBe('/tmp/a%2Fb c.png')
  expect(toPath('/tmp/x%2f..%2F..%2Fetc.png')).toBe('/tmp/x%2f..%2F..%2Fetc.png')
})

test('only replies with a local picture or link are asked about; the rest scrolls as without the mod', () => {
  const plain = 'Teks **tebal** dengan `kode` dan [web](https://x.dev).\n\n```ts\nconst a = 1\n```'
  const link = 'Lihat [rencana](/a/plan.md).'
  const picture = 'Lihat [rencana](/a/plan.md).\n\n![Grafik](/a/b.png)\n\nSelesai.'
  expect([plain, link, picture].map(x => PICTURES.test(x))).toEqual([false, false, true])
  expect([plain, link, picture].map(x => LINKS.test(x))).toEqual([false, true, false])
})

test('a picture passing by in a scroll keeps its place, without being converted', async ($, on) => {
  const ran: string[] = []
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => { ran.push(e.argv.join(' ')); return { value: { exitCode: 0, stdout: 'pixelWidth: 1600\npixelHeight: 900', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  // The first 24 bytes of a 1000 × 1000 PNG.
  on('fs.read', () => ({ value: { base64: 'iVBORw0KGgoAAAANSUhEUgAAA+gAAAPo' } }) as never)
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'r1', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: true },
    props: { text: '![Grafik](/a/b.png)', isFirstOfReply: true },
  } as never)
  expect((await ui.find({ type: 'Image' }))?.props).toMatchObject({ source: { width: 1, height: 1 }, columns: 63, rows: 29 })
  expect(ran.filter(c => !c.startsWith('sips -g'))).toEqual([])
  await ui.unmount()
})

test('in a fast scroll a reply\'s pictures fold away in their place and come back once it stops; in a slow one they stay', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>()
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  const wait = (ms: number) => new Promise<void>(go => (globalThis as unknown as { setTimeout: (go: () => void, ms: number) => void }).setTimeout(go, ms))
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('clock.sleep', async (_, e) => { await wait((e as { ms: number }).ms); return { value: undefined } })
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'pixelWidth: 1000\npixelHeight: 1000', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  // The head of a 1000 × 1000 PNG: its first 24 bytes when asked for those.
  on('fs.read', (_, e) => ({ value: { base64: 'iVBORw0KGgoAAAANSUhEUgAAA+gAAAPo' + ((e as { length?: number }).length ? '' : 'CAYAAAAAAAAA') } }) as never)
  // How the picture stands when rows `first` to `last` of its reply show.
  const at = async (first: number, last: number) => {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: 'fold', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: true },
      props: { text: '![Grafik](/fold/b.png)', isFirstOfReply: true, onScreen: { first, last } },
    } as never)
    const place = (await ui.find({ key: 'place-0' }))?.props as { height: number }
    const fold = (await ui.find({ key: 'fold-0' }))?.props as { height: number }
    const source = (await ui.find({ type: 'Image' }))?.props.source as { png?: string }
    await ui.unmount()
    return { place: place.height, isFolded: fold.height === 0, hasPicture: !!source.png }
  }
  // Its place is kept from the first drawing, and the picture comes once the chat is still.
  const first = await at(0, 30)
  expect(first).toMatchObject({ isFolded: true, hasPicture: false })
  await wait(400)
  expect(await at(0, 30)).toEqual({ ...first, isFolded: false, hasPicture: true })
  // A row at a time it stays in view.
  expect((await at(1, 31)).isFolded).toBe(false)
  await wait(250)
  // Fast, it folds, still loaded and its place as tall as before.
  expect(await at(14, 31)).toEqual({ ...first, isFolded: true, hasPicture: true })
  await wait(250)
  expect(await at(14, 31)).toEqual({ ...first, isFolded: false, hasPicture: true })
})

test('an SVG is drawn at the size it says, a small one raised as a small picture is, and fills the preview', async ($, on) => {
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/a/logo.svg'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  // sips reads the size an SVG says it has: here a tiny 40 × 20.
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/a/logo.svg\n  pixelWidth: 40.000\n  pixelHeight: 20.000', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  on('session.messages', () => ({ value: [{ role: 'assistant', text: '![Logo](/a/logo.svg)' }] }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  await $.session.start({ source: 'resume', cwd: '/a' } as never).catch(() => undefined)
  for (let i = 0; i < 200; i++) await Promise.resolve()
  for (const isFullscreen of [true, false]) {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: `s${isFullscreen}`, surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen },
      props: { text: '![Logo](/a/logo.svg)', isFirstOfReply: true },
    } as never)
    // 40 × 20 CSS pixels, 80 × 40 on screen: raised 1.5 times, as an SVG is at most.
    expect((await ui.find({ type: 'Image' }))?.props).toMatchObject({ columns: 8, rows: 2 })
    await ui.unmount()
  }
  const pane = await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  expect((await pane.find({ type: 'Image' }))?.props).toMatchObject({ columns: 58 })
  await pane.unmount()
})

test('an SVG is drawn at the size it states, as a picture of that size is: an icon never fills the reply', async ($, on) => {
  const said: Record<string, string> = { '/a/icon.svg': '100.000', '/a/logo.svg': '400.000' }
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  // sips reads the size an SVG states, or its viewBox: a square icon, and a logo twice as wide as high.
  on('process.run', (_, e) => {
    const file = e.argv.find(a => a.endsWith('.svg')) ?? ''
    const w = said[file] ?? '100.000', h = file === '/a/logo.svg' ? '200.000' : w
    return { value: { exitCode: 0, stdout: `${file}\n  pixelWidth: ${w}\n  pixelHeight: ${h}`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const columns = async (path: string) => {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: path, surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
      props: { text: `![x](${path})`, isFirstOfReply: true },
    } as never)
    const image = (await ui.find({ type: 'Image' }))?.props.columns
    await ui.unmount()
    return image
  }
  // 400 by 200 CSS pixels are 800 by 400 on a Retina screen: 50 columns. The 100-pixel icon is raised 1.5 times: 19.
  expect(await columns('/a/logo.svg')).toBe(50)
  expect(await columns('/a/icon.svg')).toBe(19)
})

test('on Linux an SVG is drawn with rsvg-convert, and stays a link where it is missing', async ($, on) => {
  let hasRsvg = false
  const ran: string[][] = []
  on('session.info', () => ({ value: { platform: 'linux' } as never }))
  on('state.get', (_, e) => {
    const key = (e as { key?: string }).key
    if (key === 'preview') return { value: { value: { shape: 'preview-1', value: { tabs: ['/a/logo.svg'], active: 0, showPath: false } }, version: 1 } } as never
    return { value: { value: key === 'hasFfmpeg' ? true : key === 'hasRsvg' ? hasRsvg : undefined, version: 1 } } as never
  })
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    return { value: { exitCode: 0, stdout: e.argv[0] === 'mktemp' ? '/tmp/glimpse-x7Kq' : 'width=240\nheight=120', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  for (hasRsvg of [false, true]) {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: `r${hasRsvg}`, surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
      props: { text: '![Logo](/a/logo.svg)', isFirstOfReply: true },
    } as never)
    expect(!!(await ui.find({ type: 'Image' }))).toBe(hasRsvg)
    if (!hasRsvg) expect((await ui.find({ type: 'Markdown' }))?.props?.text).toBe('[Logo](file:///a/logo.svg)')
    await ui.unmount()
    const pane = await $.ui.mount({
      plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
      props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
    })
    expect(!!(await pane.find({ type: 'Image' }))).toBe(hasRsvg)
    if (!hasRsvg) expect(await pane.find({ type: 'Text', text: /no preview here/ })).toBeDefined()
    await pane.unmount()
  }
  // ffmpeg reads no SVG: only rsvg-convert is given one.
  const given = ran.filter(c => c.includes('/a/logo.svg')).map(c => c[0])
  expect(given.length > 0).toBe(true)
  expect(given.filter(p => p !== 'rsvg-convert')).toEqual([])
})

test('on Linux without rsvg-convert, ffmpeg draws an SVG that states its size; one with only a viewBox stays a link', async ($, on) => {
  const ran: string[][] = []
  const files: Record<string, string> = {
    '/a/sized.svg': '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="460.8pt" height="345.6pt" viewBox="0 0 460.8 345.6">',
    '/a/box.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220" stroke-width="2">',
  }
  on('session.info', () => ({ value: { platform: 'linux' } as never }))
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    return { value: { exitCode: 0, stdout: e.argv[0] === 'mktemp' ? '/tmp/glimpse-x7Kq' : 'width=240\nheight=180', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  // On Windows the engine hands fs.read the path as C:\a\sized.svg.
  on('fs.read', (_, e) => ({ value: e.as === 'bytes' ? { base64: '' } : files[e.path.replace(/^[A-Za-z]:/, '').replaceAll('\\', '/')] ?? '' }) as never)
  for (const [path, isDrawn] of [['/a/sized.svg', true], ['/a/box.svg', false]] as const) {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: path, surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
      props: { text: `![Chart](${path})`, isFirstOfReply: true },
    } as never)
    expect(!!(await ui.find({ type: 'Image' }))).toBe(isDrawn)
    if (!isDrawn) expect((await ui.find({ type: 'Markdown' }))?.props?.text).toBe(`[Chart](file://${path})`)
    await ui.unmount()
  }
  // ffmpeg draws the SVG itself at the size it is shown, not at its stated size, and never the one with only a viewBox.
  const given = ran.filter(c => c.some(w => w.endsWith('.svg')))
  expect(given.length > 0).toBe(true)
  expect(given.filter(c => c[0] !== 'ffmpeg' || !c.includes('-width') || c.includes('/a/box.svg'))).toEqual([])
})

test('on Linux without rsvg-convert an SVG\'s head is read once per save, not on every drawing', async ($, on) => {
  let reads = 0
  on('session.info', () => ({ value: { platform: 'linux' } as never }))
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => ({ value: { exitCode: 0, stdout: e.argv[0] === 'mktemp' ? '/tmp/glimpse-x7Kq' : 'width=240\nheight=180', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', (_, e) => {
    if (e.as === 'bytes') return { value: { base64: '' } } as never
    reads++
    return { value: '<svg xmlns="http://www.w3.org/2000/svg" width="460.8pt" height="345.6pt">' } as never
  })
  const draw = async () => (await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'svg', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { text: '![Chart](/a/sized.svg)', isFirstOfReply: true },
  } as never)).unmount()
  await draw()
  const first = reads
  await draw()
  await draw()
  expect(reads).toBe(first)
})

test('a picture fills the place it has in its own shape, and lines that wrap are counted', () => {
  const cell = { width: 16, height: 32 }
  expect(inCells({ width: 1600, height: 800 }, { width: 50, height: 40 }, cell)).toEqual({ width: 50, height: 13 })
  expect(inCells({ width: 800, height: 1600 }, { width: 50, height: 20 }, cell)).toEqual({ width: 20, height: 20 })
  expect([wrapped([10, 10], 20), wrapped([10, 11], 20), wrapped([30], 20)]).toEqual([1, 2, 1])
})

test('on Linux a picture is drawn once ffmpeg was found, and drawing starts no search for it', async ($, on) => {
  let isFound = false
  const ran: string[] = []
  on('session.info', () => ({ value: { platform: 'linux' } as never }))
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? isFound : undefined, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => { ran.push(e.argv.join(' ')); return { value: { exitCode: 0, stdout: 'width=1600\nheight=900', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: 'iVBORw0KGgoAAAANSUhEUgAAA+gAAAPo' } }) as never)
  for (isFound of [false, true]) {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: `l${isFound}`, surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: true },
      props: { text: '![Grafik](/a/b.png)', isFirstOfReply: true },
    } as never)
    expect(!!(await ui.find({ type: 'Image' }))).toBe(isFound)
    await ui.unmount()
  }
  expect(ran.filter(c => c.includes('-version'))).toEqual([])
})

test('an audio waveform is raised to fill its height, however quiet the file', async ($, on) => {
  const waves: string[] = []
  on('session.info', () => ({ value: { platform: 'linux' } as never }))
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    if (line.includes('showwavespic')) waves.push(e.argv[e.argv.indexOf('-filter_complex') + 1]!)
    const stderr = line.includes('volumedetect') ? '[Parsed_volumedetect_0 @ 0x1] max_volume: -52.0 dB' : ''
    return { value: { exitCode: 0, stdout: e.argv[0] === 'mktemp' ? '/tmp/glimpse-x7Kq' : 'width=1200\nheight=160', stderr, isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'wav', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { text: '![Beep](/a/beep.wav)', isFirstOfReply: true },
  } as never)
  await ui.unmount()
  expect(waves[0]).toMatch(/^volume=52(\.0)?dB,showwavespic=/)
})

test('a small picture is drawn large enough to read: 40 columns at least in a reply, filling the preview', async ($, on) => {
  const cell = { width: 16, height: 34 }
  expect(inCells({ width: 220, height: 60 }, { width: 80, height: 40 }, cell, 40)).toEqual({ width: 40, height: 5 })
  // Within the place still, and a large one is as before.
  expect(inCells({ width: 40, height: 400 }, { width: 80, height: 40 }, cell, 40)).toEqual({ width: 9, height: 40 })
  expect(inCells({ width: 1600, height: 900 }, { width: 80, height: 40 }, cell, 40)).toEqual(inCells({ width: 1600, height: 900 }, { width: 80, height: 40 }, cell))
  // At most three times its own size: a 220-pixel screenshot reaches 40 columns, a 100-pixel icon 19.
  expect(inCells({ width: 220, height: 60 }, { width: 80, height: 40 }, cell, leastFor({ width: 220, height: 60 }, false, cell)).width).toBe(40)
  expect(inCells({ width: 100, height: 100 }, { width: 80, height: 40 }, cell, leastFor({ width: 100, height: 100 }, false, cell)).width).toBe(19)
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/a/tiny.jpg'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/a/tiny.jpg\n  pixelWidth: 220\n  pixelHeight: 60', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 500 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const reply = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'tiny', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { text: '![Toast](/a/tiny.jpg)', isFirstOfReply: true },
  } as never)
  expect((await reply.find({ type: 'Image' }))?.props).toMatchObject({ columns: 40 })
  await reply.unmount()
  const pane = await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  expect((await pane.find({ type: 'Image' }))?.props).toMatchObject({ columns: 58 })
  await pane.unmount()
})

test('a narrow picture\'s name stays on one line, an audio card names its file, and a video still is framed as a picture is', async ($, on) => {
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => {
    const file = e.argv.find(a => a.startsWith('/a/')) ?? ''
    const stdout = file.endsWith('.jpg') ? `${file}\n  pixelWidth: 40\n  pixelHeight: 400` : 'width=1920\nheight=1080\npixelWidth: 1200\npixelHeight: 160'
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const mount = (text: string) => $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: text, surface: 'terminal', viewport: { columns: 120, rows: 60, isFullscreen: false },
    props: { text, isFirstOfReply: true },
  } as never)
  const narrow = await mount('![Bar](/a/a-rather-long-file-name-for-a-bar.jpg)')
  const row = (await narrow.find({ type: 'Box', key: 'name-0-row' }))!.props as { width: number }
  expect(row.width).toBeGreaterThanOrEqual(24)
  // Cut in its middle to the row, never wrapped.
  const label = (await narrow.find({ type: 'Text', text: /^a-rather.*….*bar\.jpg$/ }))?.text ?? ''
  expect(label.length > 0 && label.length <= row.width).toBe(true)
  await narrow.unmount()
  const audio = await mount('![Song](/a/deep/folder/song.mp3)')
  expect(await audio.find({ type: 'Text', text: 'song.mp3' })).toBeDefined()
  expect(await audio.find({ type: 'Text', text: '/a/deep/folder/song.mp3' })).toBeUndefined()
  await audio.unmount()
  const video = await mount('![Clip](/a/clip.mp4)')
  expect((await video.find({ type: 'Box', key: 'frame-0' }))?.props).toMatchObject({ borderStyle: 'single' })
  await video.unmount()
})

test('a picture that may be see-through is never taken for an opaque one', () => {
  for (const name of ['rgb24', 'gray', 'gray16be', 'yuvj420p', 'yuv444p', 'bgr24']) expect(hasNoAlpha(name)).toBe(true)
  for (const name of ['rgba', 'bgra', 'rgba64be', 'ya8', 'yuva420p', 'gbrap', 'pal8', '']) expect(hasNoAlpha(name)).toBe(false)
})

test('on Linux a % in a file name reaches ffmpeg as no pattern for other files', async ($, on) => {
  const ran: string[][] = []
  on('session.info', () => ({ value: { platform: 'linux' } as never }))
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => { ran.push([...e.argv]); return { value: { exitCode: 0, stdout: 'width=1600\nheight=900', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'p1', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { text: '![Shot](/a/shot%2503d.jpg)', isFirstOfReply: true },
  } as never)
  const read = ran.filter(c => /^ff/.test(c[0]!))
  expect(read.length > 0).toBe(true)
  expect(read.flat().filter(w => w.includes('%03d'))).toEqual([])
  await ui.unmount()
})

test('on Linux temp files go to a new folder only this account can open, whatever the environment says', async ($, on) => {
  const ran: string[][] = []
  on('session.info', () => ({ value: { platform: 'linux' } as never }))
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    const said: Record<string, string> = { printenv: 'project/cache', mktemp: '/tmp/glimpse-x7Kq', ffprobe: 'width=1600\nheight=900' }
    return { value: { exitCode: 0, stdout: said[e.argv[0]!] ?? '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 't1', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { text: '![Shot](/a/b.jpg)', isFirstOfReply: true },
  } as never)
  // It never looks at another session's folder: in a container that shares /tmp, nothing says whether that one is still used.
  expect(ran.filter(c => c[0] === 'find' || c[0] === 'ps')).toEqual([])
  expect(ran.find(c => c[0] === 'mktemp')).toEqual(['mktemp', '-d', '/tmp/glimpse-XXXXXXXXXX'])
  const written = ran.filter(c => c[0] === 'ffmpeg').map(c => c[c.length - 1]!)
  expect(written.length > 0).toBe(true)
  expect(written.filter(f => !f.startsWith('/tmp/glimpse-x7Kq/'))).toEqual([])
  await ui.unmount()
})

test('a video filmed upright gets an upright place', async ($, on) => {
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'width=1920\nheight=1080\nrotation=-90', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  on('session.messages', () => ({ value: [{ role: 'assistant', text: '![Clip](/a/clip.mov)' }] }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  // The pictures of a session are measured beside its start, which a test has no engine to finish: give that a moment.
  await $.session.start({ source: 'resume', cwd: '/a' } as never).catch(() => undefined)
  for (let i = 0; i < 200; i++) await Promise.resolve()
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'v1', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: true },
    props: { text: '![Clip](/a/clip.mov)', isFirstOfReply: true },
  } as never)
  expect((await ui.find({ type: 'Image' }))?.props).toMatchObject({ columns: 38, rows: 32 })
  await ui.unmount()
})

test('on a Mac without ffmpeg a video or audio file stays a link, and Claude is not told they are drawn', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>()
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('process.run', (_, e) => {
    if (/^(ffmpeg|ffprobe)$/.test(e.argv[0]!)) throw new Error(`spawn ${e.argv[0]} ENOENT`)
    return { value: { exitCode: 0, stdout: 'pixelWidth: 1600\npixelHeight: 900', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  on('prompt.compose', () => ({ sections: [] }))
  await $.session.start({ source: 'startup', cwd: '/a' } as never).catch(() => undefined)
  for (const name of ['clip.mp4', 'song.mp3']) {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: name, surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
      props: { text: `![${name}](/x/${name})`, isFirstOfReply: true },
    } as never)
    expect(await ui.find({ type: 'Image' })).toBeUndefined()
    expect((await ui.find({ type: 'Markdown' }))?.props?.text).toBe(`[${name}](file:///x/${name})`)
    await ui.unmount()
  }
  const told = await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['terminal' as const], tools: [], outputStyle: null, traits: [] })
  expect(told.sections[0]!.text).toContain('![description]')
  expect(told.sections[0]!.text).not.toContain('Picture, video or audio')
  expect(told.sections[0]!.text).toContain('Video, audio, PDF, Markdown and any other file: [name](/full/path)')
})

test('on Linux Claude hears about pictures even when it is asked before ffmpeg was looked for', async ($, on) => {
  on('session.info', () => ({ value: { platform: 'linux' } as never }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('prompt.compose', () => ({ sections: [] }))
  const told = await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['terminal' as const], tools: [], outputStyle: null, traits: [] })
  expect(told.sections[0]!.text).toContain('![description]')
})

test('only a terminal on this Mac that opens files itself is sent names; tmux and ssh get the bytes', () => {
  const ghostty = { isTmux: false, isRemote: false, program: 'ghostty', term: 'xterm-ghostty' }
  expect(opensFiles(ghostty)).toBe(true)
  expect(opensFiles({ ...ghostty, program: '', term: 'xterm-kitty' })).toBe(true)
  expect(opensFiles({ ...ghostty, isTmux: true })).toBe(false)
  expect(opensFiles({ ...ghostty, isRemote: true })).toBe(false)
  expect(opensFiles({ ...ghostty, program: 'iTerm.app', term: 'xterm-256color' })).toBe(false)
})

test('what a reply names is never taken for an option, and code is shown as written', () => {
  for (const target of ['file://-x', 'file://--out', 'file://host/a.png', 'file:///a%00.png'])
    expect(blocks(`![a](${target})`, true).map(b => b.kind)).toEqual(['markdown'])
  expect(blocks('![a](/tmp/100%_done.png)', true)).toEqual([{ kind: 'image', alt: 'a', path: '/tmp/100%_done.png' }])
  expect(linkable('`![c](/tmp/c.png)` dan [d](/tmp/d.md)')).toBe('`![c](/tmp/c.png)` dan [d](file:///tmp/d.md)')
  const spaced = linkable('[n](/Users/me/My%20Notes.md)')
  expect(spaced).toBe('[n](file:///Users/me/My%20Notes.md)')
  expect(toPath(spaced.slice(4, -1))).toBe('/Users/me/My Notes.md')
  expect(linkable('```\n[a](/b.md)\n```\n[c](/d.md)')).toBe('```\n[a](/b.md)\n```\n[c](file:///d.md)')
})

test('a path with parentheses is drawn and linked whole, as Claude Code\'s own Markdown reads it', async ($, on) => {
  expect(blocks('![shot](/tmp/Shot%20(2).png)', true)).toEqual([{ kind: 'image', alt: 'shot', path: '/tmp/Shot (2).png' }])
  const linked = linkable('[notes](/tmp/notes%20(1).md) and [a](/tmp/a(b).md)')
  expect(linked).toBe('[notes](file:///tmp/notes%20%281%29.md) and [a](file:///tmp/a%28b%29.md)')
  expect(pressable(linked, true)).toEqual(['file:///tmp/notes%20%281%29.md', 'file:///tmp/a%28b%29.md'])
  expect(toPath('file:///tmp/notes%20%281%29.md')).toBe('/tmp/notes (1).md')
  // Where pictures are not drawn the picture is a link, its parentheses escaped too.
  on('session.info', () => ({ value: { platform: 'windows' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'w1', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { text: '![shot](/tmp/Shot%20(2).png)', isFirstOfReply: true },
  } as never)
  expect((await ui.find({ type: 'Markdown' }))?.props?.text).toBe('[shot](file:///tmp/Shot%20%282%29.png)')
  await ui.unmount()
})

test('Claude is told how to show a file, last and only where a terminal draws', async ($, on) => {
  // A Mac with ffmpeg, which draws video and audio.
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'x', scope: 'shared' as const }] }))
  const facts = { model: 'm', promptModel: 'm', surfaces: ['terminal' as const], tools: [], outputStyle: null, traits: [] }
  const told = await $.prompt.compose(facts)
  expect(told.sections.map(s => s.id)).toEqual(['intro', 'glimpse:showing-files'])
  expect(told.sections[1]).toEqual({ id: 'glimpse:showing-files', text: showing(true), scope: 'session' })
  expect((await $.prompt.compose({ ...facts, surfaces: [] })).sections.map(s => s.id)).toEqual(['intro'])
  expect(showing(false)).not.toContain('![')
})

test('the session note stays the terminal one under Remote Control, since a session note is fixed at its first render', async ($, on) => {
  // A Mac with ffmpeg, which draws video and audio.
  on('state.get', (_, e) => ({ value: { value: (e as { key?: string }).key === 'hasFfmpeg' ? true : undefined, version: 1 } }) as never)
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('prompt.compose', () => ({ sections: [] }))
  const told = await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['terminal' as const], tools: ['Read', 'SendUserFile'], outputStyle: null, traits: [] })
  expect(told.sections).toEqual([{ id: 'glimpse:showing-files', text: showing(true), scope: 'session' }])
})

test('Remote Control gets one line when it turns on and one when it turns off, wherever a message is typed', async ($, on) => {
  let tools = ['Read', 'SendUserFile']
  on('tool.list', () => ({ value: tools.map(name => ({ name, description: '' })) as never }))
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  const send = async (kind: 'composer' | 'bridge') => (await $.prompt.submit({ text: 'hi', wait: false, origin: { kind } })).context ?? []
  // A message typed at the Mac was read on the phone: the terminal is no sign of where the reply is read.
  expect(await send('composer')).toEqual([REMOTE_ON])
  expect(await send('bridge')).toEqual([])
  expect(await send('composer')).toEqual([])
  tools = ['Read']
  expect(await send('composer')).toEqual([REMOTE_OFF])
  expect(await send('composer')).toEqual([])
  tools = ['Read', 'SendUserFile']
  expect(await send('bridge')).toEqual([REMOTE_ON])
  // /clear, a resume or a rewind swaps in a conversation that may never have heard the last line; a compaction may drop it.
  await $.session.load({ id: 'other' }).catch(() => undefined)
  expect(await send('composer')).toEqual([REMOTE_ON])
  await $.session.compact({ trigger: 'manual' } as never).catch(() => undefined)
  expect(await send('bridge')).toEqual([REMOTE_ON])
  // Compacting ahead of time keeps the conversation as it is until it is used.
  await $.session.compact({ trigger: 'precompute' } as never).catch(() => undefined)
  expect(await send('bridge')).toEqual([])
  // Without Remote Control a session hears nothing.
  tools = ['Read']
  await $.session.load({ id: 'third' }).catch(() => undefined)
  expect(await send('composer')).toEqual([])
})

test('after a rewind or a compaction the conversation\'s own last Remote Control line counts; a failed tool list changes nothing', async ($, on) => {
  let tools = ['Read', 'SendUserFile']
  let isListed = true
  let said: { role: string; text: string; toolUses: never[] }[] = []
  let kept: { role: string; text: string; toolUses: never[] }[] = []
  on('tool.list', () => {
    if (!isListed) throw new Error('aborted')
    return { value: tools.map(name => ({ name, description: '' })) as never }
  })
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  on('session.messages', () => ({ value: said }) as never)
  // The kit can't swap a conversation in: the load is refused, and the conversation read afterwards is the one given here.
  on('session.load', () => ({ skip: 'no engine' }) as never)
  on('session.compact', () => ({ messages: kept }) as never)
  const compact = () => $.session.compact({ trigger: 'manual', messages: [user('a')] } as never).catch(() => undefined)
  const send = async () => (await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })).context ?? []
  const user = (text: string) => ({ role: 'user', text, toolUses: [] as never[] })
  expect(await send()).toEqual([REMOTE_ON])
  // A tool list that fails says nothing about Remote Control.
  isListed = false
  expect(await send()).toEqual([])
  isListed = true
  expect(await send()).toEqual([])
  // Turned off, then rewound to a point that still holds the on line: Claude must hear it is off.
  tools = ['Read']
  said = [user('hi'), user(`hi\n\n${REMOTE_ON}`), { role: 'assistant', text: 'ok', toolUses: [] }]
  await $.session.load({ id: 'other' }).catch(() => undefined)
  expect(await send()).toEqual([REMOTE_OFF])
  // A compaction that kept the off line keeps it; one that dropped every line, with Remote Control on, says it again.
  kept = [user(REMOTE_OFF)]
  await compact()
  expect(await send()).toEqual([])
  tools = ['Read', 'SendUserFile']
  kept = [user(`${REMOTE_ON}\n\n${REMOTE_OFF}`)]
  await compact()
  expect(await send()).toEqual([REMOTE_ON])
  kept = [user('summary')]
  await compact()
  expect(await send()).toEqual([REMOTE_ON])
  // With Remote Control off and no line in the conversation, nothing is said.
  tools = ['Read']
  said = []
  await $.session.load({ id: 'third' }).catch(() => undefined)
  expect(await send()).toEqual([])
})

test('files Claude sends with SendUserFile take the place of Claude Code\'s list: a picture, then each name with its size', async ($, on) => {
  const opened: string[] = []
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('session.cwd', () => ({ value: '/w' }) as never)
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('ui.open', (_, e) => { opened.push((e as { id: string }).id); return { value: undefined } as never })
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'pixelWidth: 1600\npixelHeight: 900', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.exists', (_, e) => ({ value: !(e as { path: string }).path.includes('gone') }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  // Claude Code's own list of what it sent.
  on('ui.render', { component: 'ToolResult' }, ($, e) => { const { Text } = $.ui.resolve(e); return <Text>own row</Text> })
  const mount = (files: [unknown, number][], extra = {}) => $.ui.mount({
    plugin: 'glimpse', component: 'ToolResult', requestId: 't1', surface: 'terminal', viewport: { columns: 120, rows: 66, isFullscreen: true },
    props: { tool_use_id: 't1', tool: 'SendUserFile', output: { attachments: files.map(([path, size]) => ({ path, size, isImage: false })) }, isErrored: false, ...extra },
  } as never)
  const ui = await mount([['/w/shot.png', 870], ['notes.md', 12_500]])
  expect(await ui.find({ type: 'Text', text: 'own row' })).toBeUndefined()
  expect((await ui.findAll({ type: 'Image' })).length).toBe(1)
  expect((await ui.find({ type: 'Markdown' }))?.props.pressableLinks).toEqual(['file:///w/notes.md'])
  expect((await ui.findAll({ type: 'Text', text: /bytes|KB/ })).map(t => t.text.trim())).toEqual(['(870 bytes)', '(12.2KB)'])
  await ui.press({ key: 'name-0' })
  expect(opened).toEqual(['preview'])
  await ui.unmount()
  // One file it can't find, or a name that is no path, and Claude Code's list stays, whole.
  for (const files of [[['/w/shot.png', 1], ['/w/gone.png', 1]], [['/w/shot.png', 1], [7, 1]]] as [unknown, number][][]) {
    const kept = await mount(files)
    expect((await kept.find({ type: 'Text', text: 'own row' }))?.text).toBe('own row')
    expect(await kept.find({ type: 'Image' })).toBeUndefined()
    await kept.unmount()
  }
  // A call that failed keeps Claude Code's row alone.
  const failed = await mount([['/w/shot.png', 1]], { isErrored: true })
  expect(await failed.find({ type: 'Image' })).toBeUndefined()
  await failed.unmount()
})

test('the preview\'s zoom keys step through 50% to 400% of the fitted size, 0 fits again, and h l move a wide picture', () => {
  // A picture as wide as the pane, a little shorter than it.
  const v = { fit: { width: 58, height: 33 }, room: { width: 58, height: 40 } }
  const fit = { z: 1, x: 0 }
  expect(zoomed('+', fit, v)?.z).toBe(1.5)
  expect(zoomed('=', fit, v)?.z).toBe(1.5)
  expect(zoomed('-', fit, v)).toEqual({ z: 0.75, x: 0, y: 0 })
  expect(zoomed('+', { z: 4, x: 0 }, v)?.z).toBe(4)
  expect(zoomed('-', { z: 0.5, x: 0 }, v)).toEqual({ z: 0.5, x: 0, y: 0 })
  expect(zoomed('0', { z: 3, x: 12, y: 5 }, v)).toEqual({ z: 1, x: 0, y: 0 })
  // At 200% it is 116 columns: 58 to move.
  expect(zoomed('l', { z: 2, x: 0 }, v)).toEqual({ z: 2, x: 4, y: 0 })
  expect(zoomed('right', { z: 2, x: 56 }, v)).toEqual({ z: 2, x: 58, y: 0 })
  expect(zoomed('h', { z: 2, x: 2 }, v)).toEqual({ z: 2, x: 0, y: 0 })
  // A picture as narrow as the pane has nothing to move: the arrows stay the pane's.
  expect(zoomed('left', fit, v)).toBeUndefined()
  expect(zoomed('x', fit, v)).toBeUndefined()
})

test('zooming keeps what is in the middle of the view in the middle, the first zoom the picture\'s middle', () => {
  const v = { fit: { width: 58, height: 33 }, room: { width: 58, height: 40 } }
  // 150% is 87 × 50: its middle, column 43.5 and row 25, in the middle of the 58 × 40 window.
  const once = zoomed('+', { z: 1, x: 0 }, v)!
  expect(once).toEqual({ z: 1.5, x: 15, y: 5 })
  // 200% is 116 × 66: the middle stays in the middle.
  expect(zoomed('+', once, v)).toEqual({ z: 2, x: 30, y: 13 })
  // Moved to the bottom right corner and zoomed out, it stays at that corner.
  expect(zoomed('-', { z: 2, x: 58, y: 26 }, v)).toEqual({ z: 1.5, x: 29, y: 10 })
  // A place moved to and zoomed in on stays in view: the middle of the right half, 300% at most here.
  const right = zoomed('+', { z: 1.5, x: 29, y: 5 }, v)!
  expect(right.z).toBe(2)
  expect(Math.abs(right.x + 29 - ((29 + 29) / 87) * 116)).toBeLessThanOrEqual(1)
})

test('a picture is zoomed no larger than one picture can be drawn, 255 cells each way', () => {
  // 88 columns fitted: 200% is 176, 300% would be 264.
  const v = { fit: { width: 88, height: 50 }, room: { width: 88, height: 50 } }
  expect(zoomed('+', { z: 2, x: 0 }, v)?.z).toBe(2)
  expect(zoomed('-', { z: 4, x: 0 }, v)?.z).toBe(1.5)
  // A zoom kept from a wider pane is drawn at the largest that fits, and says so.
  expect(shownZoom(v, { z: 4, x: 500, y: 9 })).toEqual({ z: 2, x: 88, y: 9 })
})

test('the preview takes every key it names, even where it does nothing there; its buttons\' keys go to them', () => {
  const drawn = new Set(['c', 'p', 'o', '1'])
  // Passed on, ← on an empty prompt opened Claude Code's background agents view.
  for (const key of ['left', 'right', 'h', 'l', 'j', 'k', '+', '=', '-', '0', '[', ']', '/', 'n', 'N', 'e', 'space', '2', '9']) expect(paneTakes(key, drawn)).toBe(true)
  // A drawn button answers its own key; the rest is not the preview's.
  for (const key of ['c', 'p', 'o', '1', 'up', 'down', 'escape', 'tab', 'x', 'q']) expect(paneTakes(key, drawn)).toBe(false)
  expect(paneTakes('n', new Set(['n']))).toBe(false)
})

test('with text in the prompt, the preview\'s signs and arrows still act on it, and what a draft is typed with stays in the draft', () => {
  const view = { fit: { width: 60, height: 20 }, room: { width: 60, height: 30 } }
  const picture = { isZoomable: true, view, at: { z: 1, x: 0 }, pages: 1 }
  for (const key of ['+', '=', '-', '0']) expect(takesOverDraft(key, picture)).toBe(true)
  // Letters, the space and the tabs' digits are typed; an arrow moves the cursor until there is a picture to move.
  for (const key of ['c', 'p', 'o', 'e', 'n', 'h', 'l', 'space', '1', '/', 'left', 'up', '[', ']']) expect(takesOverDraft(key, picture)).toBe(false)
  for (const key of ['left', 'right']) expect(takesOverDraft(key, { ...picture, at: { z: 2, x: 30 } })).toBe(true)
  for (const key of ['[', ']']) expect(takesOverDraft(key, { ...picture, pages: 3 })).toBe(true)
  // A text file, or a picture not drawn yet.
  expect(takesOverDraft('+', { ...picture, isZoomable: false })).toBe(false)
  expect(takesOverDraft('+', { ...picture, view: undefined })).toBe(false)
})

test('a zoomed picture in the preview is drawn larger, says how much, and its [−] [+] change it', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>([
    ['preview', { value: { shape: 'preview-1', value: { tabs: ['/a/shot.png'], active: 0, showPath: false } }, version: 1 }],
    ['zoom', { value: { z: 2, x: 0 }, version: 1 }],
  ])
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'pixelWidth: 1600\npixelHeight: 900', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.exists', () => ({ value: true }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const mount = () => $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  let pane = await mount()
  // Fitted, 1600 × 900 takes the pane's 58 columns; at 200% twice that, moved within a box as wide as the pane.
  expect((await pane.find({ type: 'Image' }))?.props).toMatchObject({ columns: 116 })
  expect((await pane.find({ type: 'Text', text: /200%/ }))?.text).toContain('200%')
  expect((await pane.find({ type: 'Text', text: /\+\/-/ }))).toBeDefined()
  // Larger than the pane, the hint row says how to move it.
  expect(await pane.find({ type: 'Text', text: 'drag / h j k l' })).toBeDefined()
  await pane.press({ key: 'zoom-in' })
  expect((store.get('zoom')?.value as Zoomed).z).toBe(3)
  await pane.press({ key: 'zoom-out' })
  await pane.press({ key: 'zoom-out' })
  expect((store.get('zoom')?.value as Zoomed).z).toBe(1.5)
  await pane.unmount()
  store.set('zoom', { value: { z: 1, x: 0 }, version: 9 })
  pane = await mount()
  expect((await pane.find({ type: 'Image' }))?.props).toMatchObject({ columns: 58 })
  expect(await pane.find({ type: 'Text', text: 'drag / h j k l' })).toBeUndefined()
  await pane.unmount()
})

test('a drag moves a zoomed picture by the cells moved; a click zooms one step in, centred where it was clicked', () => {
  const v = { fit: { width: 58, height: 33 }, room: { width: 58, height: 40 } }
  const press = { n: 1, x: 10, y: 5, dx: 0, dy: 0, isMoved: false, isUp: false }
  // Only pressed: nothing yet.
  expect(pointed(press, { z: 2, x: 30, y: 13 }, v)).toBeUndefined()
  // Dragged 6 left and 3 down: the picture follows the pointer, from where the press found it.
  expect(pointed({ ...press, dx: -6, dy: 3, isMoved: true }, { z: 2, x: 30, y: 13 }, v)).toEqual({ z: 2, x: 36, y: 10 })
  // No further than its edges, and let go after a move, it stays: no zoom.
  expect(pointed({ ...press, dx: 100, dy: -100, isMoved: true, isUp: true }, { z: 2, x: 30, y: 13 }, v)).toEqual({ z: 2, x: 0, y: 26 })
  // Moved and brought back before letting go is still a drag.
  expect(pointed({ ...press, isMoved: true, isUp: true }, { z: 2, x: 30, y: 13 }, v)).toEqual({ z: 2, x: 30, y: 13 })
  // A click on the fitted picture's cell 35, 20 zooms to 150% with that point in the middle of the window.
  expect(pointed({ ...press, x: 35, y: 20, isUp: true }, { z: 1, x: 0, y: 0 }, v)).toEqual({ z: 1.5, x: 24, y: 10 })
  // A drag on a picture that fits moves nothing.
  expect(pointed({ ...press, dx: 5, dy: 5, isMoved: true }, { z: 1, x: 0, y: 0 }, v)).toEqual({ z: 1, x: 0, y: 0 })
})

test('the preview\'s picture hears the pointer: a drag moves it, a click zooms in', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>([
    ['preview', { value: { shape: 'preview-1', value: { tabs: ['/a/shot.png'], active: 0, showPath: false } }, version: 1 }],
    ['zoom', { value: { z: 1, x: 0 }, version: 1 }],
  ])
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'pixelWidth: 1600\npixelHeight: 900', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.exists', () => ({ value: true }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const mount = () => $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  let pane = await mount()
  expect(await pane.find({ type: 'Client', key: 'zoom-pointer' })).toBeDefined()
  // A click on the fitted picture zooms it in one step.
  await pane.pointer({ type: 'down', x: 20, y: 5, button: 'left' })
  await pane.pointer({ type: 'up', x: 20, y: 5, button: 'left' })
  expect((store.get('zoom')?.value as Zoomed).z).toBe(1.5)
  await pane.unmount()
  // At 200%, a drag 5 columns left and 3 rows up shows 5 columns further right and 3 rows further down.
  store.set('zoom', { value: { z: 2, x: 10, y: 2 }, version: 9 })
  pane = await mount()
  await pane.pointer({ type: 'down', x: 30, y: 8, button: 'left' })
  await pane.pointer({ type: 'move', x: 27, y: 6, button: 'left' })
  await pane.pointer({ type: 'move', x: 25, y: 5, button: 'left' })
  await pane.pointer({ type: 'up', x: 25, y: 5, button: 'left' })
  expect(store.get('zoom')?.value).toEqual({ z: 2, x: 15, y: 5 })
  await pane.unmount()
})

test('a PDF page zooms like a picture: a click zooms in there, and turning the page fits the new one', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>([
    ['preview', { value: { shape: 'preview-1', value: { tabs: ['/a/doc.pdf'], active: 0, showPath: false } }, version: 1 }],
    ['zoom', { value: { z: 1, x: 0 }, version: 1 }],
  ])
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => ({ value: { exitCode: 0, stdout: e.argv[0] === 'pdfinfo' ? 'Pages: 3' : 'pixelWidth: 1200\npixelHeight: 1600', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.exists', () => ({ value: true }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const mount = () => $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  let pane = await mount()
  expect(await pane.find({ type: 'Client', key: 'zoom-pointer' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: 'click / +/-' })).toBeDefined()
  // A click low on the page zooms one step in, with the point clicked moved toward the middle: the view goes down.
  await pane.pointer({ type: 'down', x: 20, y: 15, button: 'left' })
  await pane.pointer({ type: 'up', x: 20, y: 15, button: 'left' })
  const zoomed = store.get('zoom')?.value as Zoomed & { y: number }
  expect(zoomed.z).toBe(1.5)
  expect(zoomed.y).toBeGreaterThan(0)
  await pane.unmount()
  // [ on the first page turns nothing, so the zoom stays; ] opens page 2 fitted.
  store.set('zoom', { value: { z: 2, x: 10, y: 4 }, version: 9 })
  pane = await mount()
  expect(await pane.find({ type: 'Text', text: 'drag / h j k l' })).toBeDefined()
  await pane.press({ key: 'pdf-prev' })
  expect(store.get('zoom')?.value).toEqual({ z: 2, x: 10, y: 4 })
  await pane.press({ key: 'pdf-next' })
  expect(store.get('zoom')?.value).toEqual({ z: 1, x: 0 })
  expect(store.get('pdfPage')?.value).toBe(2)
  await pane.unmount()
})

test('a zoomed picture narrower than the pane is centred, and a taller one moves inside its window, under the header', async ($, on) => {
  // j k and the up and down arrows move a picture taller than the pane, by at most `maxY` rows.
  // A tall picture, 20 × 30 at 200%, in a window 40 × 20: 10 rows to move, none sideways.
  const tall = { fit: { width: 10, height: 15 }, room: { width: 40, height: 20 } }
  expect(zoomed('j', { z: 2, x: 0 }, tall)).toEqual({ z: 2, x: 0, y: 2 })
  expect(zoomed('down', { z: 2, x: 0, y: 9 }, tall)).toEqual({ z: 2, x: 0, y: 10 })
  expect(zoomed('k', { z: 2, x: 0, y: 1 }, tall)).toEqual({ z: 2, x: 0, y: 0 })
  expect(zoomed('up', { z: 1, x: 0 }, tall)).toBeUndefined()
  expect(zoomed('l', { z: 2, x: 0 }, tall)).toBeUndefined()
  const store = new Map<string, { value: unknown; version: number }>([
    ['preview', { value: { shape: 'preview-1', value: { tabs: ['/a/phone.jpg'], active: 0, showPath: false } }, version: 1 }],
    ['zoom', { value: { z: 2, x: 0, y: 4 }, version: 1 }],
  ])
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'pixelWidth: 600\npixelHeight: 1600', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const pane = await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  const image = (await pane.find({ type: 'Image' }))!.props as { columns: number; rows: number }
  const held = (await pane.find({ type: 'Box', key: 'zoom-picture' }))!.props as { marginLeft: number; marginTop: number }
  const window = (await pane.find({ type: 'Box', key: 'zoom-window' }))!.props as { width: number; height: number }
  expect(image.columns < window.width && image.rows > window.height).toBe(true)
  expect(held.marginLeft).toBe(Math.floor((window.width - image.columns) / 2))
  expect(held.marginTop).toBe(-4)
  await pane.unmount()
})

test('with Claude Code\'s thumbnails turned off, its settings file is not read for their flag', async ($, on) => {
  const greps: string[][] = []
  let setting = ''
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('process.run', (_, e) => {
    if (e.argv[0] === 'grep') greps.push([...e.argv])
    const stdout = e.argv[0] === 'printenv' ? (e.argv[1] === 'CLAUDE_CODE_IMAGE_THUMBNAILS' ? setting : '/T/') : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ source: 'startup', cwd: '/a' } as never).catch(() => undefined)
  expect(greps.length).toBe(1)
  setting = '0'
  await $.session.start({ source: 'startup', cwd: '/a' } as never).catch(() => undefined)
  expect(greps.length).toBe(1)
})

// A session start on macOS where Claude Code's thumbnail setting reads `setting`; says what glimpse set and whether it read
// Claude Code's flag for its thumbnails.
const startWith = async ($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], setting: string | undefined) => {
  const sets: [string, string | undefined][] = []
  const greps: string[][] = []
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('env.get', () => ({ value: setting }) as never)
  on('env.set', (_, e) => { sets.push([(e as { name: string }).name, (e as { value?: string }).value]); return { value: {} } as never })
  on('process.run', (_, e) => {
    if (e.argv[0] === 'grep') greps.push([...e.argv])
    return { value: { exitCode: 0, stdout: e.argv[0] === 'printenv' ? (e.argv[1] === 'CLAUDE_CODE_IMAGE_THUMBNAILS' ? setting ?? '' : '/T/') : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ source: 'startup', cwd: '/a' } as never).catch(() => undefined)
  return { sets, greps }
}

test('glimpse turns off Claude Code\'s own thumbnails when the session starts, and then draws every picture', async ($, on) => {
  const { sets, greps } = await startWith($, on, undefined)
  expect(sets).toEqual([['CLAUDE_CODE_IMAGE_THUMBNAILS', '0']])
  // Off, they wait on no flag: it is not read.
  expect(greps).toEqual([])
})

test('Claude Code\'s thumbnails stay where the person set the variable to 1', async ($, on) => {
  const { sets, greps } = await startWith($, on, '1')
  expect(sets).toEqual([])
  expect(greps.length).toBe(1)
})

test('Claude Code\'s thumbnails stay with Draw every picture switched off', { options: { drawEveryPicture: false } }, async ($, on) => {
  const { sets } = await startWith($, on, undefined)
  expect(sets).toEqual([])
})

test('/preview runs at once, even while Claude works, and opens the file without a line in the chat', async ($, on) => {
  const specs: unknown[] = []
  const opened: string[] = []
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('state.set', () => ({ value: { isSet: true, version: 1 } }) as never)
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('command.register', (_, e) => { specs.push(e); return { value: undefined } as never })
  on('fs.exists', () => ({ value: true }) as never)
  on('ui.open', (_, e) => { opened.push((e as { id: string }).id); return { value: undefined } as never })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  await $.session.start({ source: 'startup', cwd: '/a' } as never).catch(() => undefined)
  expect(specs).toMatchObject([{ name: 'preview', immediate: true }])
  const done = await $.command.run({ command: 'preview', args: '/a/notes.md' } as never)
  expect(opened).toEqual(['preview'])
  expect(done.text).toBeUndefined()
})

test('a picture is written only into a temp folder that was made again if it went missing', async ($, on) => {
  const ran: string[][] = []
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    const stdout = e.argv[0] === 'printenv' ? '/T/' : e.argv.join(' ').includes('PPID') ? '4242' : 'pixelWidth: 1600\npixelHeight: 900'
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  for (const name of ['one', 'two']) {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: name, surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
      props: { text: `![Shot](/a/${name}.jpg)`, isFirstOfReply: true },
    } as never)
    await ui.unmount()
  }
  // Into a missing folder, sips --out writes a file in its place, and every later picture fails with "not a directory".
  const writes = ran.flatMap((c, at) => (c.includes('--out') ? [at] : []))
  expect(writes.length).toBe(2)
  writes.forEach((at, i) => {
    const dir = ran[at]!.at(-1)!.replace(/\/[^/]+$/, '')
    const before = ran.slice(i ? writes[i - 1]! + 1 : 0, at)
    expect(before.some(c => /mkdir.* 700 /.test(c.join(' ') + ' ') && c.includes(dir))).toBe(true)
  })
})

test('a reply picture is converted no larger than the 80 × 40 cells it is shown in', async ($, on) => {
  const sizes: string[] = []
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', (_, e) => {
    if (e.argv.includes('-Z')) sizes.push(e.argv[e.argv.indexOf('-Z') + 1]!)
    const stdout = e.argv[0] === 'printenv' ? '/T/' : e.argv.join(' ').includes('PPID') ? '4242' : 'pixelWidth: 3000\npixelHeight: 3000'
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'big', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { text: '![Shot](/a/big.jpg)', isFirstOfReply: true },
  } as never)
  await ui.unmount()
  // 80 columns of 16 pixels, 40 rows of 34: a square picture fits 1280 wide.
  expect(sizes[0]).toBe('1280')
})

test('at most three pictures are converted at once', async ($, on) => {
  let now = 0
  let most = 0
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', async (_, e) => {
    const stdout = e.argv[0] === 'printenv' ? '/T/' : e.argv.join(' ').includes('PPID') ? '4242' : 'pixelWidth: 3000\npixelHeight: 3000'
    if (e.argv.includes('--out')) {
      most = Math.max(most, ++now)
      await new Promise<void>(go => (globalThis as unknown as { setTimeout: (go: () => void, ms: number) => void }).setTimeout(go, 20))
      now--
    }
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'many', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { text: [1, 2, 3, 4, 5, 6].map(n => `![${n}](/a/${n}.jpg)`).join('\n\n'), isFirstOfReply: true },
  } as never)
  await ui.unmount()
  expect(most).toBe(3)
})

test('a Markdown file is cut into what the preview draws, its wrapped lines joined', () => {
  const kinds = (md: string) => pieces(md).map(p => p.kind)
  expect(kinds('# A `b`\n\none\ntwo\n- x\n  y\n\n| a | b |\n|---|:-:|\n| 1 | 2 \\| 3 |\n\n```ts\n# no\n```\n- [x] done\n- [ ] not\n  yet\n***'))
    .toEqual(['heading', 'text', 'table', 'fence', 'check', 'check', 'rule'])
  expect(pieces('# A `b`')[0]).toEqual({ kind: 'heading', gap: true, level: 1, text: 'A b' })
  expect(pieces('one\ntwo\n- x\n  y')[0]).toMatchObject({ text: 'one two\n- x y' })
  expect(pieces('| a | b |\n|---|---|\n| 1 | 2 \\| 3 |')[0]).toMatchObject({ head: ['a', 'b'], rows: [['1', '2 | 3']] })
  expect(pieces('- [ ] not\n  yet')[0]).toMatchObject({ isDone: false, text: 'not yet' })
  // A hard break stays, a wrapped line that starts with a number is no list, and a title may be underlined.
  expect(pieces('one  \ntwo')[0]).toMatchObject({ text: 'one  \ntwo' })
  expect(pieces('see rows\n26. and on')[0]).toMatchObject({ text: 'see rows 26. and on' })
  expect(pieces('1. a\n2. b')[0]).toMatchObject({ text: '1. a\n2. b' })
  expect(pieces('1. a\n   - x\n2. b')[0]).toMatchObject({ text: '1. a\n   - x\n2. b' })
  expect(pieces('Title\n=====\ntext').map(p => p.kind)).toEqual(['heading', 'text'])
  expect(pieces('> a\n> b\n>\n> c')[0]).toMatchObject({ text: '> a b\n>\n> c' })
  expect(kinds('---\nname: x\n---\n\nhi <!-- -->')).toEqual(['fence', 'text'])
  expect(kinds('```\nnever closed')).toEqual(['fence'])
  expect(kinds('text\n\n    code\n\n- item\n\n    its own text')).toEqual(['text', 'fence', 'text'])
  expect(kinds('```` ```a``` ```` in words\n\n# B')).toEqual(['text', 'heading'])
  expect(pieces('| a | b |\n|---|---|\n| 1 | 2 |\nmore\n# C')[0]).toMatchObject({ rows: [['1', '2'], ['more', '']] })
  expect(pieces('')).toEqual([])
})

test('table columns fill the pane without passing it, and long list items get room', () => {
  expect(columnsOf(['a', 'bb'], [['1', '2']], 40)).toEqual([1, 2])
  const long = 'word '.repeat(40).trim()
  const widths = columnsOf(['Code', 'What', 'Why'], [['gap-38', long, long]], 60)!
  expect(widths[0]).toBe(6)
  expect(widths.reduce((n, w) => n + w, 0) + 4).toBeLessThanOrEqual(60)
  expect(columnsOf(Array(12).fill('header'), [Array(12).fill(long)], 40)).toBeUndefined()
  expect(flat([['a `b`', 'one two three'], ['abcdefgh', 'x']], [4, 7])).toBe('a b   one two\n      three\nabcd  x\nefgh')
  expect(spread(`lead\n- ${long}\n- ${long}`, 40)).toEqual(['lead', `- ${long}`, `- ${long}`])
  expect(spread('- a\n- b', 40)).toEqual(['- a\n- b'])
})

test('a link to a file beside the Markdown file is a whole path, and the web is left alone', () => {
  expect(beside('[p](../plan.md#goals) ![c](img/a.png) `[x](y.md)`', '/r/My docs')).toBe('[p](/r/plan.md) [c](/r/My%20docs/img/a.png) `[x](y.md)`')
  expect(beside('[w](https://a.dev/b.md) [t](#top) [a](/x/y.md) [m](mailto:a@b.c)', '/r')).toBe('[w](https://a.dev/b.md) [t](#top) [a](/x/y.md) [m](mailto:a@b.c)')
  expect(beside('[p](../../../../etc/a.md)', '/r')).toBe('[p](/etc/a.md)')
  expect(beside('[p](b.md)', 'C:/r')).toBe('[p](C:/r/b.md)')
})

test('glimpse leaves picture thumbnails to Claude Code only where it draws them itself', () => {
  const ghostty = { version: '2.1.352', setting: '', isGhosttyOrKitty: true, isFlagOn: true }
  expect(drawsThumbnails(ghostty, true, '2.1.346')).toBe(true)
  expect(drawsThumbnails({ ...ghostty, version: '2.1.346' }, true, '2.1.346')).toBe(true)
  expect(drawsThumbnails({ ...ghostty, version: '2.2.0' }, true, '2.1.347')).toBe(true)
  expect(drawsThumbnails({ ...ghostty, setting: '1' }, true, '2.1.346')).toBe(true)
  // Switched on, Claude Code draws them whatever its flag says.
  expect(drawsThumbnails({ ...ghostty, setting: '1', isFlagOn: false }, true, '2.1.346')).toBe(true)
  // Older, off the fullscreen layout, switched off, another terminal, or not known yet: glimpse draws its own.
  expect(drawsThumbnails({ ...ghostty, version: '2.1.346' }, true, '2.1.347')).toBe(false)
  expect(drawsThumbnails(ghostty, false, '2.1.346')).toBe(false)
  expect(drawsThumbnails({ ...ghostty, setting: '0' }, true, '2.1.346')).toBe(false)
  expect(drawsThumbnails({ ...ghostty, isGhosttyOrKitty: false }, true, '2.1.346')).toBe(false)
  expect(drawsThumbnails({ ...ghostty, version: '' }, true, '2.1.346')).toBe(false)
  // Its flag off or not found, as signed out: Claude Code draws none by default (measured, 2.1.352).
  expect(drawsThumbnails({ ...ghostty, isFlagOn: false }, true, '2.1.346')).toBe(false)
})

test('Claude Code draws its thumbnails in Ghostty and kitty, inside tmux too, where tmux says which terminal is attached', () => {
  const ghostty = { isTmux: false, isRemote: false, program: 'ghostty', term: 'xterm-ghostty', client: '' }
  expect(drawsOwnThumbnails(ghostty)).toBe(true)
  expect(drawsOwnThumbnails({ ...ghostty, program: '', term: 'xterm-kitty' })).toBe(true)
  expect(drawsOwnThumbnails({ ...ghostty, isTmux: true, program: 'tmux', term: 'tmux-256color', client: 'xterm-ghostty' })).toBe(true)
  expect(drawsOwnThumbnails({ ...ghostty, isTmux: true, program: 'tmux', term: 'tmux-256color', client: 'xterm-256color' })).toBe(false)
  expect(drawsOwnThumbnails({ ...ghostty, isRemote: true, program: '', term: 'xterm-ghostty' })).toBe(true)
  expect(drawsOwnThumbnails({ ...ghostty, isRemote: true, program: '', term: 'xterm-256color' })).toBe(false)
  expect(drawsOwnThumbnails({ ...ghostty, program: 'iTerm.app', term: 'xterm-256color' })).toBe(false)
})

const read = (...paths: string[]) => ({ role: 'assistant', text: '', toolUses: paths.map(p => ({ tool_use_id: p, tool: 'Read', input: { file_path: p } })) })
const answered = { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'x', text: '' }] }
const says = (text: string, role = 'assistant') => ({ role, text, toolUses: [] })

test('a reply knows which of its pictures Claude Code drew under a Read row earlier in its turn', () => {
  const first = '![p1](/w/p1.png)\n\n![never](/w/never.png)'
  const five = ['p1', 'p2', 'p3', 'p4', 'p5'].map(p => `![${p}](/w/${p}.png)`).join('\n\n')
  const said = [
    says('show p1', 'user'), says('Reading it first.'), read('/w/p1.png'), answered, says(first),
    // A new turn: one row of five reads, of which Claude Code draws the last 3.
    says('five', 'user'), says('Reading five.'), read('/w/p1.png'), answered, read('/w/p2.png'), answered, read('/w/p3.png', '/w/p4.png'), answered,
    { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'g', tool: 'Grep', input: { pattern: 'x' } }] }, answered, read('/w/p5.png'), answered, says(five),
    // Text, or a tool that is no read or search, ends a row; an errored read and a file that is no picture draw nothing.
    says('again', 'user'), read('/w/p1.png', '/w/p2.png', '/w/p3.png'), answered, says('Next row.'), read('/w/p4.png'), answered,
    { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'b', tool: 'Bash', input: { command: 'ls' } }] }, answered,
    read('/w/doc.pdf'), { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'e', tool: 'Read', input: { file_path: '/w/p5.png' }, isError: true }] }, answered,
    says(`${five}\n\nend`),
    // A picture read in an earlier turn is not drawn above this one.
    says('once more', 'user'), says('![p1](/w/p1.png)\n\nlater'),
  ]
  const whole = thumbsAbove()
  whole.add(said as never)
  expect(whole.byReply.get(first)).toEqual(['/w/p1.png'])
  expect(whole.byReply.get(five)).toEqual(['/w/p3.png', '/w/p4.png', '/w/p5.png'])
  expect(whole.byReply.get(`${five}\n\nend`)).toEqual(['/w/p1.png', '/w/p2.png', '/w/p3.png', '/w/p4.png'])
  expect(whole.byReply.get('![p1](/w/p1.png)\n\nlater')).toEqual([])
  // Read in parts, as a session that goes on is read, it says the same.
  const parts = thumbsAbove()
  for (let at = 0; at < said.length; at += 4) parts.add(said.slice(at, at + 4) as never)
  expect([...parts.byReply]).toEqual([...whole.byReply])
})

test('a click on a file link opens the preview only for what it draws; other files keep Claude Code\'s own view', async ($, on) => {
  const text = '[plan](/w/plan.md) [code](/w/x.ts) [pic](/w/p.png) [doc](/w/My%20doc.pdf) [flow](/w/f.mmd) [web](https://x.dev)'
  expect(pressable(linkable(text), true)).toEqual(['file:///w/plan.md', 'file:///w/p.png', 'file:///w/My%20doc.pdf', 'file:///w/f.mmd'])
  expect(pressable(linkable(text), false)).toEqual(['file:///w/plan.md', 'file:///w/f.mmd'])
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  const ui = await $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'k1', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: true },
    props: { text, isFirstOfReply: true, onScreen: { first: 0, last: 1 } },
  } as never)
  expect((await ui.find({ type: 'Markdown' }))?.props.pressableLinks).toEqual(['file:///w/plan.md', 'file:///w/p.png', 'file:///w/My%20doc.pdf', 'file:///w/f.mmd'])
  await ui.unmount()
})

test('reply pictures are large enough to read; a click on a picture or its file name opens the preview', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>()
  const opened: string[] = []
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  on('ui.open', (_, e) => { opened.push((e as { id: string }).id); return { value: undefined } as never })
  on('clock.sleep', () => new Promise(() => {}) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'pixelWidth: 1600\npixelHeight: 900', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  // The first 24 bytes of a 3000 × 3000 PNG.
  on('fs.read', () => ({ value: { base64: 'iVBORw0KGgoAAAANSUhEUgAAC7gAAAu4' } }) as never)
  // The test has no engine to draw the row again when its state changes, so each look mounts it anew.
  const mount = () => $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'u1', surface: 'terminal', viewport: { columns: 120, rows: 66, isFullscreen: true },
    props: { text: '![A](/a/one.png)\n\n![B](/a/two.png)', isFirstOfReply: true },
  } as never)
  let ui = await mount()
  const sizes = async () => { await ui.unmount(); ui = await mount(); return (await ui.findAll({ type: 'Image' })).map(i => [i.props.columns, i.props.rows]) }
  // At most 80 columns by 40 rows; a click on the picture or its name opens it in the preview, and the picture keeps its size.
  expect(await sizes()).toEqual([[80, 38], [80, 38]])
  expect(opened).toEqual([])
  await ui.press({ key: 'img-0' })
  expect(opened).toEqual(['preview'])
  expect(await sizes()).toEqual([[80, 38], [80, 38]])
  await ui.press({ key: 'name-1' })
  expect(opened).toEqual(['preview', 'preview'])
  await ui.unmount()
})

test('a click on a copy icon in a reply leaves the keys with the preview that held them', async ($, on) => {
  const focused: unknown[] = []
  let pane = { id: 'preview', title: 'Preview', isShown: true, isFocused: false, isPlaced: true }
  const store = new Map<string, { value: unknown; version: number }>([['preview', { value: { shape: 'preview-1', value: { tabs: ['/a/notes.md'], active: 0, showPath: false } }, version: 1 }]])
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  on('fs.read', () => ({ value: '# Notes' }))
  on('ui.copy', () => ({ value: { isCopied: true } }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [pane] }) as never)
  on('ui.open', (_, e) => { focused.push((e as { focus?: true }).focus); return { value: undefined } as never })
  on('ui.render', { component: 'CodeBlock' }, ($, e) => { const { Text } = $.ui.resolve(e); return <Text>code</Text> })
  const drawPane = async (isFocused: boolean) => (await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })).unmount()
  const block = await $.ui.mount({
    plugin: 'glimpse', component: 'CodeBlock', requestId: 'k1', surface: 'terminal',
    props: { language: 'bash', source: 'ls', isClosed: true },
  })
  // The click takes the keys to the prompt before the press runs; the pane was last drawn holding them.
  await drawPane(true)
  await block.press({ key: 'copy' })
  expect(focused).toEqual([true])
  // A pane the person had left, or one closed since, is not brought back.
  await drawPane(false)
  await block.press({ key: 'copy' })
  await drawPane(true)
  pane = { ...pane, isPlaced: false }
  await block.press({ key: 'copy' })
  expect(focused).toEqual([true])
  await block.unmount()
})

// Last: it makes this module send file names, as outside tmux in Ghostty.
test('a picture that cannot be converted is its link, never an empty box, where the terminal is sent file names', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>()
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  // Short waits are over at once; the 5 seconds before a failed picture is tried again are not.
  on('clock.sleep', (_, e) => ((e as { ms: number }).ms >= 5000 ? new Promise(() => {}) : { value: undefined }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const done = (stdout = '', exitCode = 0) => ({ value: { exitCode, stdout, stderr: exitCode ? 'failed' : '', isStdoutTruncated: false, isStderrTruncated: false } })
  on('process.run', (_, e) => {
    const [name, ...args] = e.argv
    if (name === 'printenv') return done(args[0] === 'TERM_PROGRAM' ? 'ghostty' : args[0] === 'TMPDIR' ? '/t' : '')
    if (name === 'sh') return done('123')
    if (name === 'sips' && args[0] === '-g') return done(args.filter(a => a.startsWith('/')).map(f => `${f}\n  pixelWidth: 2000\n  pixelHeight: 2000`).join('\n'))
    // The second picture fails to convert, as when its temp folder could not be made.
    if (args.includes('/a/bad.png')) return done('', 1)
    return done()
  })
  await $.session.start({ source: 'resume', cwd: '/a' } as never).catch(() => undefined)
  for (let i = 0; i < 200; i++) await Promise.resolve()
  const mount = () => $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'f1', surface: 'terminal', viewport: { columns: 120, rows: 66, isFullscreen: true },
    props: { text: '![A](/a/good.png)\n\n![B](/a/bad.png)', isFirstOfReply: true, onScreen: { first: 0, last: 30 } },
  } as never)
  let ui = await mount()
  for (let i = 0; i < 100 && (await ui.findAll({ type: 'Image' })).length > 1; i++) {
    await new Promise<void>(go => (globalThis as unknown as { setTimeout: (go: () => void, ms: number) => void }).setTimeout(go, 20))
    await ui.unmount()
    ui = await mount()
  }
  expect((await ui.findAll({ type: 'Image' })).length).toBe(1)
  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain('/a/bad.png')
  await ui.unmount()
})

test('a picture is sent once while its reply is on screen, not again at each step of a scroll, where the terminal is sent file names', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>()
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  on('clock.sleep', () => ({ value: undefined }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  on('process.run', (_, e) => {
    const [name, first] = e.argv
    const stdout = name === 'printenv' ? (first === 'TERM_PROGRAM' ? 'ghostty' : first === 'TMPDIR' ? '/t' : '') : name === 'sh' ? '123' : first === '-g' ? '/once/a.png\n  pixelWidth: 2000\n  pixelHeight: 2000' : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  let sent = 0
  let isRefused = false
  on('ui.blit', () => { sent++; return { value: isRefused ? { deny: 'not mounted' } : {} } as never })
  await $.session.start({ source: 'resume', cwd: '/once' } as never).catch(() => undefined)
  const wait = () => new Promise<void>(go => (globalThis as unknown as { setTimeout: (go: () => void, ms: number) => void }).setTimeout(go, 20))
  const draw = async (onScreen: { first: number; last: number } | null, columns = 120) => {
    const ui = await $.ui.mount({
      plugin: 'glimpse', component: 'AssistantMessage', requestId: 'once', surface: 'terminal', viewport: { columns, rows: 66, isFullscreen: true },
      props: { text: '![A](/once/a.png)', isFirstOfReply: true, onScreen },
    } as never)
    await wait()
    await ui.unmount()
  }
  for (let i = 0; i < 100 && !sent; i++) await draw({ first: 0, last: 30 })
  expect(sent).toBe(1)
  for (let first = 1; first < 9; first++) await draw({ first, last: 30 })
  expect(sent).toBe(1)
  // Another width is another place for it, and a reply that left the screen is drawn anew.
  await draw({ first: 9, last: 30 }, 60)
  expect(sent).toBe(2)
  await draw(null, 60)
  await draw({ first: 0, last: 3 }, 60)
  expect(sent).toBe(3)
  // One the terminal refused is sent again at the next drawing.
  isRefused = true
  await draw(null, 60)
  await draw({ first: 0, last: 3 }, 60)
  isRefused = false
  const before = sent
  await draw({ first: 0, last: 4 }, 60)
  expect(sent).toBe(before + 1)
})

test('a picture that failed to convert is tried again once its retry wait is over, where the terminal is sent file names', async ($, on) => {
  const store = new Map<string, { value: unknown; version: number }>()
  let fails = 1
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  // Every wait is over at once, the 5 seconds before a retry too.
  on('clock.sleep', () => ({ value: undefined }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 5000 } }) as never)
  on('fs.read', () => ({ value: { base64: '' } }) as never)
  const done = (stdout = '', exitCode = 0) => ({ value: { exitCode, stdout, stderr: exitCode ? 'failed' : '', isStdoutTruncated: false, isStderrTruncated: false } })
  on('process.run', (_, e) => {
    const [name, ...args] = e.argv
    if (name === 'printenv') return done(args[0] === 'TERM_PROGRAM' ? 'ghostty' : args[0] === 'TMPDIR' ? '/t' : '')
    if (name === 'sh') return done('123')
    if (name === 'sips' && args[0] === '-g') return done(args.filter(a => a.startsWith('/')).map(f => `${f}\n  pixelWidth: 2000\n  pixelHeight: 2000`).join('\n'))
    // The first conversion fails, as when its temp folder was swept away; the next works.
    if (args.includes('/a/once.png') && name === 'sips' && fails-- > 0) return done('', 1)
    return done()
  })
  await $.session.start({ source: 'resume', cwd: '/a' } as never).catch(() => undefined)
  for (let i = 0; i < 200; i++) await Promise.resolve()
  const mount = () => $.ui.mount({
    plugin: 'glimpse', component: 'AssistantMessage', requestId: 'g1', surface: 'terminal', viewport: { columns: 120, rows: 66, isFullscreen: true },
    props: { text: '![A](/a/good.png)\n\n![B](/a/once.png)', isFirstOfReply: true, onScreen: { first: 0, last: 30 } },
  } as never)
  // Drawn while it is converted again, then shown: never left as its link for good.
  for (let i = 0; i < 40 && fails >= 0; i++) {
    await new Promise<void>(go => (globalThis as unknown as { setTimeout: (go: () => void, ms: number) => void }).setTimeout(go, 20))
    await (await mount()).unmount()
  }
  expect(fails).toBe(-1)
  for (let i = 0; i < 20; i++) await new Promise<void>(go => (globalThis as unknown as { setTimeout: (go: () => void, ms: number) => void }).setTimeout(go, 5))
  const ui = await mount()
  expect((await ui.findAll({ type: 'Image' })).length).toBe(2)
  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).not.toContain('/a/once.png')
  await ui.unmount()
})

// Presses o in the preview on each path, on one platform; /a/run and /a/build.sh are executable.
const pressOpen = async ($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], platform: string, paths: string[]) => {
  let tab = ''
  const opened: string[][] = []
  const toasts: string[] = []
  const programs = ['/a/run', '/a/build.sh']
  on('session.info', () => ({ value: { platform } as never }))
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: [tab], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }) as never)
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 50 } }) as never)
  on('fs.read', () => ({ value: 'echo hi\n' }) as never)
  on('ui.toast', (_, e) => { toasts.push((e as { text: string }).text); return { value: undefined } as never })
  on('process.run', (_, e) => {
    const argv = [...e.argv]
    if (/^(open|xdg-open)$/.test(argv[0]!)) opened.push(argv)
    const exitCode = argv[0] === 'test' ? (programs.includes(argv.at(-1)!) ? 0 : 1) : 0
    return { value: { exitCode, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  for (const path of paths) {
    tab = path
    const pane = await $.ui.mount({
      plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
      props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
    })
    await pane.press({ key: 'open' })
    await pane.unmount()
  }
  return { opened, toasts }
}

test('o on a program in the preview shows it in Finder on macOS instead of starting it', async ($, on) => {
  const { opened } = await pressOpen($, on, 'macos', ['/a/Tool.command', '/a/run', '/a/build.sh', '/a/notes.txt'])
  expect(opened).toEqual([['open', '-R', '/a/Tool.command'], ['open', '-R', '/a/run'], ['open', '-R', '/a/build.sh'], ['open', '/a/notes.txt']])
})

test('o on a program in the preview never starts it on Linux', async ($, on) => {
  const { opened, toasts } = await pressOpen($, on, 'linux', ['/a/run', '/a/notes.txt'])
  expect(opened).toEqual([['xdg-open', '/a/notes.txt']])
  expect(toasts.join()).toContain('/a/run')
})

const rowText = (r: { parts: { text: string }[] }) => r.parts.map(p => p.text).join('')

test('a text file is laid out as numbered rows, wrapped to the pane, tabs as spaces', () => {
  const view = textRows(`def f():\n\treturn 1\n${'x'.repeat(25)}\n`, 10, '', 0)
  expect(view.rows.map(r => r.n)).toEqual([1, 2, 0, 3, 0, 0])
  expect(view.rows.map(rowText)).toEqual(['def f():', '    return', ' 1', 'xxxxxxxxxx', 'xxxxxxxxxx', 'xxxxx'])
  expect(view.gutter).toBe(2)
  expect(view.isCut).toBe(false)
  // What a drawing holds is the cap: past it the rows stop and say so.
  const long = textRows('abc\n'.repeat(50_000), 40, '', 0)
  expect(long.isCut).toBe(true)
  expect(long.rows.length).toBeLessThan(50_000)
})

test('a long line wraps at a space where it has one, and mid-word only where it has none', () => {
  expect(textRows('hello world foo', 8, '', 0).rows.map(rowText)).toEqual(['hello ', 'world ', 'foo'])
  expect(textRows('a verylongword b', 6, '', 0).rows.map(rowText)).toEqual(['a ', 'verylo', 'ngword', ' b'])
  // A match split by the wrap is still marked on both rows.
  expect(textRows('see hello there', 7, 'hello', 0).rows.map(r => r.parts)).toEqual([[{ text: 'see ' }], [{ text: 'hello', hit: 0 }, { text: ' ' }], [{ text: 'there' }]])
})

test('search finds a keyword in any case, counts it, and steps through it both ways, wrapping around', () => {
  const text = 'Hello\nnothing\nsay hello, HELLO\n'
  const first = textRows(text, 40, 'hello', 0)
  expect(first.count).toBe(3)
  expect(first.current).toBe(0)
  expect(first.line).toBe(1)
  expect(first.rows[first.hitRow]?.n).toBe(1)
  expect(first.rows[2]!.parts).toEqual([{ text: 'say ' }, { text: 'hello', hit: 1 }, { text: ', ' }, { text: 'HELLO', hit: 2 }])
  expect(textRows(text, 40, 'hello', 2).line).toBe(3)
  expect(textRows(text, 40, 'hello', 3).current).toBe(0)
  expect(textRows(text, 40, 'hello', -1).current).toBe(2)
  // A keyword is matched as written, never as a pattern.
  expect(textRows('a.b axb', 40, 'a.b', 0).count).toBe(1)
  const none = textRows(text, 40, 'bye', 0)
  expect([none.count, none.current, none.line, none.hitRow]).toEqual([0, -1, 0, -1])
  // A match cut by the wrap is marked on both rows.
  expect(textRows('xxhello', 4, 'hello', 0).rows.map(r => r.parts)).toEqual([[{ text: 'xx' }, { text: 'he', hit: 0 }], [{ text: 'llo', hit: 0 }]])
})

test('Enter in the search field jumps to the first match, again to the next; with no keyword it leaves the search', () => {
  const s = { path: '/w/a.py', query: '', at: 0, isOpen: true, jump: 0 }
  const found = submitted(s, '/w/a.py', 'foo')
  expect(found).toEqual({ path: '/w/a.py', query: 'foo', at: 0, isOpen: true, jump: 1 })
  expect(submitted(found, '/w/a.py', 'foo')).toMatchObject({ query: 'foo', at: 1, jump: 2 })
  expect(submitted({ ...found, at: 4 }, '/w/a.py', 'bar')).toMatchObject({ query: 'bar', at: 0 })
  // Another file's search starts over.
  expect(submitted({ ...found, at: 4 }, '/w/b.py', 'foo')).toMatchObject({ path: '/w/b.py', at: 0 })
  // The field empties itself on Enter: Enter again in it goes on to the next match.
  expect(submitted(found, '/w/a.py', '')).toMatchObject({ query: 'foo', at: 1, isOpen: true })
  expect(submitted(s, '/w/a.py', '')).toMatchObject({ query: '', isOpen: false })
  expect(submitted(found, '/w/b.py', '')).toMatchObject({ path: '/w/b.py', query: '', isOpen: false })
})

test('the editor is VISUAL, else EDITOR, else nano, split into words with no shell, at the line where it can be', () => {
  expect(editorArgv('', '', '/w/a.py', 0)).toEqual(['nano', '/w/a.py'])
  expect(editorArgv('', '', '/w/a.py', 12)).toEqual(['nano', '+12', '/w/a.py'])
  expect(editorArgv('nvim', 'nano', '/w/a.py', 3)).toEqual(['nvim', '+3', '/w/a.py'])
  expect(editorArgv('  ', '/usr/bin/vim -u NONE', '/w/a b.py', 3)).toEqual(['/usr/bin/vim', '-u', 'NONE', '+3', '/w/a b.py'])
  expect(editorArgv('', 'vi', '/w/a.py', 7)).toEqual(['vi', '+7', '/w/a.py'])
  // One it is not sure reads +line gets the file alone.
  expect(editorArgv('', 'code --wait', '/w/a.py', 7)).toEqual(['code', '--wait', '/w/a.py'])
  expect(editorArgv('', 'hx; rm -rf ~', '/w/a.py', 0)).toEqual(['hx;', 'rm', '-rf', '~', '/w/a.py'])
})

const textPane = async ($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], search: unknown, runs: { argv: readonly string[]; terminal?: true }[], toasts: string[]) => {
  const store = new Map<string, { value: unknown; version: number }>([
    ['preview', { value: { shape: 'preview-1', value: { tabs: ['/w/app.py'], active: 0, showPath: false } }, version: 1 }],
    ['search', { value: search, version: 1 }],
  ])
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ({ value: store.get((e as { key: string }).key) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    const version = (store.get(key)?.version ?? 0) + 1
    store.set(key, { value, version })
    return { value: { isSet: true, version } } as never
  })
  on('fs.stat', () => ({ value: { mtimeMs: 1, size: 50 } }) as never)
  on('fs.exists', () => ({ value: true }) as never)
  on('fs.read', () => ({ value: 'import os\nprint("Hi")\nprint("hi again")\n' }) as never)
  on('ui.toast', (_, e) => { toasts.push((e as { text: string }).text); return { value: undefined } as never })
  on('ui.scroll', () => ({ value: {} }) as never)
  on('ui.focus', () => ({ value: {} }) as never)
  on('process.run', (_, e, next) => {
    const { argv, init } = e as unknown as { argv: string[]; init?: { terminal?: true } }
    runs.push({ argv, terminal: init?.terminal })
    // Refused, as when another program holds the terminal: the kit's bottom hook rejects the call.
    if (init?.terminal) return next(e)
    return { value: { exitCode: 0, stdout: argv[0] === 'printenv' && argv[1] === 'EDITOR' ? 'vim\n' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  return { store, pane: await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  }) }
}

test('a code file opens in the preview as numbered text, with search and edit keys', async ($, on) => {
  const { pane } = await textPane($, on, undefined, [], [])
  const texts = JSON.stringify(await pane.findAll({ type: 'Text' }))
  expect(texts).toContain('print(\\"Hi\\")')
  expect(texts).toMatch(/1\\n2\\n3/)
  expect(texts).not.toContain('has no preview here')
  expect(await pane.find({ type: 'Button', key: 'search-open' })).toBeDefined()
  expect(await pane.find({ type: 'Button', key: 'edit' })).toBeDefined()
  expect(await pane.find({ type: 'Input' })).toBeUndefined()
  await pane.unmount()
})

test('the preview reads a text file once per save, not on every scroll step', async ($, on) => {
  let reads = 0
  let mtimeMs = 1
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('state.get', (_, e) => ((e as { key?: string }).key === 'preview'
    ? { value: { value: { shape: 'preview-1', value: { tabs: ['/w/app.py'], active: 0, showPath: false } }, version: 1 } }
    : { value: { value: undefined, version: 0 } }) as never)
  on('fs.stat', () => ({ value: { mtimeMs, size: 50 } }) as never)
  on('fs.read', () => { reads++; return { value: 'import os\n' } as never })
  const draw = async (offset: number) => (await $.ui.mount({
    plugin: 'glimpse', component: 'Pane', requestId: 'preview', surface: 'terminal',
    props: { title: 'Preview', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset, bodyRows: 30 }, view: {} },
  })).unmount()
  for (const offset of [0, 1, 2]) await draw(offset)
  expect(reads).toBe(1)
  mtimeMs = 2
  await draw(3)
  expect(reads).toBe(2)
})

test('an open search puts a field in the header, counts the matches and marks them', async ($, on) => {
  const { pane, store } = await textPane($, on, { path: '/w/app.py', query: 'hi', at: 1, isOpen: true, jump: 3 }, [], [])
  // Empty, with the keyword dim in it: Enter goes on to the next match, typing starts a new keyword.
  expect((await pane.find({ type: 'Input' }))?.props).toMatchObject({ placeholder: 'hi' })
  expect(JSON.stringify(await pane.findAll({ type: 'Text' }))).toContain('2/2')
  expect(await pane.find({ type: 'Box', key: 'search-hit-3' })).toBeDefined()
  await pane.press({ key: 'search-next' })
  expect(store.get('search')?.value).toMatchObject({ at: 2, jump: 4 })
  await pane.unmount()
})

test('e hands the file to the editor at the match, and says why and what else to do when the terminal is refused', async ($, on) => {
  const runs: { argv: readonly string[]; terminal?: true }[] = []
  const toasts: string[] = []
  const { pane } = await textPane($, on, { path: '/w/app.py', query: 'again', at: 0, isOpen: false, jump: 1 }, runs, toasts)
  await pane.press({ key: 'edit' })
  expect(runs.find(r => r.terminal)?.argv).toEqual(['vim', '+3', '/w/app.py'])
  expect(toasts.join()).toMatch(/^Could not open vim here: .+\. Press o to open it in its own app\.$/)
  await pane.unmount()
})
