import { expect, test } from 'claude-code/testing'
import { diagram } from './register'

// Every word of the source that is text must be in the drawing; the rest of the source must make it fall back whole.
const has = (art: string, ...words: string[]) => { for (const w of words) expect(art).toContain(w) }
const falls = (...sources: string[]) => { for (const s of sources) expect(diagram(s)).toBe('') }

test('a pie is drawn as bars with value and percent', () => {
  const art = diagram('pie showData title Pets\n  "Dogs" : 386\n  "Cats" : 85\n  "Rats" : 15')
  has(art, 'Pets', 'Dogs', 'Cats', 'Rats', '386', '85', '15', '79%', '17%', '3%')
  // The largest slice fills the bar; 15 of 386 is 9 eighths.
  expect(art).toMatch(/Dogs +█{30} /)
  expect(art).toMatch(/Rats +█▏ /)
  expect(diagram('pie\n  title Only\n  "A b" : 1.5')).toMatch(/A b +█{30} +1\.5 +100%/)
  // A title on its own line draws the same.
  expect(diagram('pie\n  title Pets\n  "Dogs" : 1')).toContain('Pets')
  falls('pie\n  "a" : x', 'pie\n  a : 1', 'pie\n  "a" : 1\n  accTitle: hi', 'pie\n  "a" : 0', 'pie\n  "a" : -1', 'pie\n  "a" : 1\n  "b" : 1,5', 'pie')
})

test('a gantt is drawn on one date axis', () => {
  const src = 'gantt\n  title Release plan\n  dateFormat YYYY-MM-DD\n  section Build\n  Design :done, d1, 2026-01-01, 5d\n  Code :active, c1, after d1, 2w\n  section Ship\n  Review :crit, 2026-01-20, 2026-01-22\n  Launch :milestone, m1, after c1, 0d\n  Notes :48h'
  const art = diagram(src)
  has(art, 'Release plan', 'Build', 'Ship', 'Design', 'Code', 'Review', 'Launch', 'Notes', '2026-01-01', '2026-01-06', '2026-01-20', '2026-01-22', '◆', 'done', 'active', 'crit')
  // Code starts where Design ends, Launch where Code ends; Notes follows Launch for 48 hours.
  expect(art).toMatch(/Code .*2026-01-06 – 2026-01-20/)
  expect(art).toMatch(/Launch .*◆.*2026-01-20/)
  expect(art).toMatch(/Notes .*2026-01-20 – 2026-01-22/)
  // One axis: every bar row is as wide as the axis row, and the room scales it.
  const rows = art.split('\n').filter(l => l.includes('│'))
  expect(new Set(rows.map(l => l.indexOf('│'))).size).toBe(1)
  expect(new Set(rows.map(l => l.lastIndexOf('│'))).size).toBe(1)
  expect(Math.max(...diagram(src, 140).split('\n').map(l => l.length))).toBeGreaterThan(Math.max(...diagram(src, 70).split('\n').map(l => l.length)))
  falls(
    'gantt\n  dateFormat DD/MM/YYYY\n  A :2026-01-01, 1d',
    'gantt\n  excludes weekends\n  A :2026-01-01, 1d',
    'gantt\n  A :a1, after nope, 1d',
    'gantt\n  A :1d',
    'gantt\n  A :2026-01-01, 3 days',
    'gantt\n  A :2026-13-45, 1d',
    'gantt\n  A 2026-01-01',
    'gantt\n  A :a, after b, 1d\n  B :b, after a, 1d',
    'gantt\n  title x',
  )
})

test('a timeline lists the events under each period', () => {
  const art = diagram('timeline\n  title History of Social Media\n  section Early\n    2002 : LinkedIn\n    2004 : Facebook : Google\n  section Later\n    2005 : YouTube\n         : Reddit\n    2006')
  has(art, 'History of Social Media', 'Early', 'Later', '2002', '2004', '2005', '2006', 'LinkedIn', 'Facebook', 'Google', 'YouTube', 'Reddit')
  expect(art).toMatch(/2004\n├─ Facebook\n└─ Google\n/)
  expect(art).toMatch(/2005\n├─ YouTube\n└─ Reddit\n/)
  expect(art).toMatch(/2002\n└─ LinkedIn\n/)
  falls('timeline LR\n  2002 : A', 'timeline\n  : orphan', '---\ntitle: x\n---\ntimeline\n  2002 : A', 'timeline\n  %%{init: {}}%%\n  2002 : A', 'timeline')
})

test('a mindmap is drawn as a tree', () => {
  const art = diagram('mindmap\n  root((mindmap))\n    Origins\n      Long history\n      ::icon(fa fa-book)\n      Popularisation\n        British author Tony Buzan\n    Research\n      On effectiveness<br/>and features\n    Tools\n      id[Square]\n      id2))Bang((\n      {{Hexagon}}')
  has(art, 'mindmap', 'Origins', 'Long history', 'Popularisation', 'British author Tony Buzan', 'Research', 'On effectiveness and features', 'Tools', 'Square', 'Bang', 'Hexagon')
  expect(art.startsWith('mindmap\n├── Origins\n│   ├── Long history\n│   └── Popularisation\n│       └── British author Tony Buzan\n├── Research\n│   └── On effectiveness and features\n└── Tools\n    ├── Square\n    ├── Bang\n    └── Hexagon')).toBe(true)
  expect(art).not.toContain('icon')
  expect(art).not.toContain('((')
  falls('mindmap\n  A\n  B', 'mindmap\n  A\n\tB', 'mindmap\n  A[b\n    C', 'mindmap\n  A\n    B\n C', 'mindmap\n  hello (world)', 'mindmap')
})

test('a gitGraph is drawn with one column per branch', () => {
  const art = diagram('gitGraph\n  commit id: "init"\n  branch develop\n  commit id: "feat" tag: "v0.1"\n  checkout main\n  commit\n  merge develop id: "m1"\n  switch develop\n  commit msg: "more"\n  cherry-pick id: "init"')
  has(art, 'main', 'develop', 'init', 'feat', 'v0.1', 'm1', 'more')
  expect(art.split('\n').filter(l => l.includes('●')).length).toBe(6)
  expect(art).toMatch(/├─╮ +branch develop/)
  expect(art).toMatch(/●─┤ +merge develop/)
  falls(
    'gitGraph\n  commit\n  rebase main',
    'gitGraph\n  checkout nope',
    'gitGraph\n  commit\n  branch a\n  branch a',
    'gitGraph\n  merge nope',
    'gitGraph\n  commit id: "x"\n  commit id: "x"',
    'gitGraph\n  cherry-pick id: "nope"',
    'gitGraph\n  branch a order: 2',
    'gitGraph LR:\n  commit',
    'gitGraph\n  %%{init: {}}%%\n  commit',
  )
})

test('a journey is drawn with stars and actors', () => {
  const art = diagram('journey\n  title My working day\n  section Go to work\n    Make tea: 5: Me\n    Go upstairs: 3: Me\n    Do work: 1: Me, Cat\n  section Go home\n    Sit down: 5\n')
  has(art, 'My working day', 'Go to work', 'Go home', 'Make tea', 'Go upstairs', 'Do work', 'Sit down', 'Me, Cat')
  expect(art).toMatch(/Make tea +★★★★★ +Me\n/)
  expect(art).toMatch(/Go upstairs +★★★☆☆ +Me\n/)
  expect(art).toMatch(/Do work +★☆☆☆☆ +Me, Cat\n/)
  falls('journey\n  A: 7: Me', 'journey\n  A: x: Me', 'journey\n  A', 'journey\n  A: 3: Me,', 'journey\n  A: 3: Me: x', 'journey')
})

test('a quadrantChart is drawn as a box with points', () => {
  const head = 'quadrantChart\n  title Reach and engagement\n  x-axis Low Reach --> High Reach\n  y-axis Low Engagement --> High Engagement\n  quadrant-1 We should expand\n  quadrant-2 Need to promote\n  quadrant-3 Re-evaluate\n  quadrant-4 May be improved\n'
  const art = diagram(`${head}  Campaign A: [0.3, 0.6]\n  Campaign B: [0.45, 0.23]\n  Campaign C: [0.9, 0.9]\n  Campaign D:::cls: [0.1, 0.1] radius: 8, color: #ff0000`)
  has(art, 'Reach and engagement', 'Low Reach', 'High Reach', 'Low Engagement', 'High Engagement', 'We should expand', 'Need to promote', 'Re-evaluate', 'May be improved', 'Campaign A', 'Campaign B', 'Campaign C', 'Campaign D')
  expect(art.split('\n').filter(l => l.includes('●')).length).toBe(4)
  expect(art).toMatch(/● Campaign A|Campaign A ●/)
  // The top quadrants are above the bottom ones, left is quadrant 2 and 3.
  const row = (s: string) => art.split('\n').findIndex(l => l.includes(s))
  expect(row('Need to promote')).toBe(row('We should expand'))
  expect(row('We should expand')).toBeLessThan(row('May be improved'))
  expect(row('Campaign C')).toBeLessThan(row('Campaign A'))
  expect(row('Campaign A')).toBeLessThan(row('Campaign B'))
  expect(art.split('\n')[row('Need to promote')]!.indexOf('Need')).toBeLessThan(art.split('\n')[row('We should expand')]!.indexOf('We should'))
  // Names that would overlap are listed under the box with their coordinates.
  const crowded = diagram(`${head}  Campaign A: [0.3, 0.6]\n  Campaign B: [0.3, 0.62]`)
  has(crowded, 'Campaign A', 'Campaign B', '(0.3, 0.6)', '(0.3, 0.62)')
  expect(crowded.split('\n').filter(l => l.includes('●')).length).toBeGreaterThanOrEqual(1)
  expect(crowded).not.toMatch(/● Campaign A|Campaign A ●/)
  falls(`${head}  A: [1.5, 0.2]`, `${head}  A: [0.2]`, `${head}  nonsense line`, 'quadrantChart\n  A: [0.5, 0.5] shape: round', 'quadrantChart\n  x-axis')
})

test('the types we do not draw still show their source', () => {
  falls('sankey-beta\n  a,b,1', 'C4Context\n  title x', 'block-beta\n  a b', 'architecture-beta\n  group a(cloud)[A]', 'packet-beta\n  0-7: "x"', 'requirementDiagram\n  requirement r {}', 'kanban\n  todo[Todo]', 'radar-beta\n  axis a', 'treemap-beta\n  "a": 1', 'zenuml\n  A.b()')
  // Wide characters fall back here as in every diagram.
  falls('pie\n  "日本" : 1', 'journey\n  A: 3: 🚀', 'mindmap\n  root\n    Deploy 🚀')
})
