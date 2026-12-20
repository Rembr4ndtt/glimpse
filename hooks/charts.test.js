import { expect, test } from 'claude-code/testing';
import { diagram } from './register';
// Every word of the source that is text must be in the drawing; the rest of the source must make it fall back whole.
const has = (art, ...words) => { for (const w of words)
    expect(art).toContain(w); };
const falls = (...sources) => { for (const s of sources)
    expect(diagram(s)).toBe(''); };
test('a pie is drawn as bars with value and percent', () => {
    const art = diagram('pie showData title Pets\n  "Dogs" : 386\n  "Cats" : 85\n  "Rats" : 15');
    has(art, 'Pets', 'Dogs', 'Cats', 'Rats', '386', '85', '15', '79%', '17%', '3%');
    // The largest slice fills the bar; 15 of 386 is 9 eighths.
    expect(art).toMatch(/Dogs +█{30} /);
    expect(art).toMatch(/Rats +█▏ /);
    expect(diagram('pie\n  title Only\n  "A b" : 1.5')).toMatch(/A b +█{30} +1\.5 +100%/);
    // A title on its own line draws the same.
    expect(diagram('pie\n  title Pets\n  "Dogs" : 1')).toContain('Pets');
    falls('pie\n  "a" : x', 'pie\n  a : 1', 'pie\n  "a" : 0', 'pie\n  "a" : -1', 'pie\n  "a" : 1\n  "b" : 1,5', 'pie');
});
test('a gantt is drawn on one date axis', () => {
    const src = 'gantt\n  title Release plan\n  dateFormat YYYY-MM-DD\n  section Build\n  Design :done, d1, 2026-01-01, 5d\n  Code :active, c1, after d1, 2w\n  section Ship\n  Review :crit, 2026-01-20, 2026-01-22\n  Launch :milestone, m1, after c1, 0d\n  Notes :48h';
    const art = diagram(src);
    has(art, 'Release plan', 'Build', 'Ship', 'Design', 'Code', 'Review', 'Launch', 'Notes', '2026-01-01', '2026-01-06', '2026-01-20', '2026-01-22', '◆', 'done', 'active', 'crit');
    // Code starts where Design ends, Launch where Code ends; Notes follows Launch for 48 hours.
    expect(art).toMatch(/Code .*2026-01-06 – 2026-01-20/);
    expect(art).toMatch(/Launch .*◆.*2026-01-20/);
    expect(art).toMatch(/Notes .*2026-01-20 – 2026-01-22/);
    // One axis: every bar row is as wide as the axis row, and the room scales it.
    const rows = art.split('\n').filter(l => l.includes('│'));
    expect(new Set(rows.map(l => l.indexOf('│'))).size).toBe(1);
    expect(new Set(rows.map(l => l.lastIndexOf('│'))).size).toBe(1);
    expect(Math.max(...diagram(src, 140).split('\n').map(l => l.length))).toBeGreaterThan(Math.max(...diagram(src, 70).split('\n').map(l => l.length)));
    falls('gantt\n  dateFormat YYYY-MM\n  A :2026-01-01, 1d', 'gantt\n  excludes holidays\n  A :2026-01-01, 1d', 'gantt\n  A :2026-01-01, 2M', 'gantt\n  A :a1, after nope, 1d', 'gantt\n  A :1d', 'gantt\n  A :2026-01-01, 3 days', 'gantt\n  A :2026-13-45, 1d', 'gantt\n  A 2026-01-01', 'gantt\n  A :a, after b, 1d\n  B :b, after a, 1d', 'gantt\n  title x');
});
test('a gantt whose excluded days never end, or run for years, falls back at once', () => {
    const began = Date.now();
    falls('gantt\n  excludes weekends, monday, tuesday, wednesday, thursday, friday\n  Task :a1, 2026-01-01, 2d', 'gantt\n  excludes weekends\n  Task :a1, 2026-01-01, 30000000d');
    expect(Date.now() - began).toBeLessThan(500);
    // Within ten years it is still drawn.
    expect(diagram('gantt\n  excludes weekends\n  Task :a1, 2026-01-01, 2000d')).toContain('Task');
});
test('a timeline lists the events under each period', () => {
    const art = diagram('timeline\n  title History of Social Media\n  section Early\n    2002 : LinkedIn\n    2004 : Facebook : Google\n  section Later\n    2005 : YouTube\n         : Reddit\n    2006');
    has(art, 'History of Social Media', 'Early', 'Later', '2002', '2004', '2005', '2006', 'LinkedIn', 'Facebook', 'Google', 'YouTube', 'Reddit');
    expect(art).toMatch(/2004\n├─ Facebook\n└─ Google\n/);
    expect(art).toMatch(/2005\n├─ YouTube\n└─ Reddit\n/);
    expect(art).toMatch(/2002\n└─ LinkedIn\n/);
    falls('timeline XY\n  2002 : A', 'timeline\n  : orphan', 'timeline');
});
test('a mindmap is drawn as a tree', () => {
    const art = diagram('mindmap\n  root((mindmap))\n    Origins\n      Long history\n      ::icon(fa fa-book)\n      Popularisation\n        British author Tony Buzan\n    Research\n      On effectiveness<br/>and features\n    Tools\n      id[Square]\n      id2))Bang((\n      {{Hexagon}}');
    has(art, 'mindmap', 'Origins', 'Long history', 'Popularisation', 'British author Tony Buzan', 'Research', 'On effectiveness and features', 'Tools', 'Square', 'Bang', 'Hexagon');
    expect(art.startsWith('mindmap\n├── Origins\n│   ├── Long history\n│   └── Popularisation\n│       └── British author Tony Buzan\n├── Research\n│   └── On effectiveness and features\n└── Tools\n    ├── Square\n    ├── Bang\n    └── Hexagon')).toBe(true);
    expect(art).not.toContain('icon');
    expect(art).not.toContain('((');
    falls('mindmap\n  A\n  B', 'mindmap\n  A\n\tB', 'mindmap\n  A[b\n    C', 'mindmap\n  A\n    B\n C', 'mindmap\n  hello (world)', 'mindmap');
});
test('a gitGraph is drawn with one column per branch', () => {
    const art = diagram('gitGraph\n  commit id: "init"\n  branch develop\n  commit id: "feat" tag: "v0.1"\n  checkout main\n  commit\n  merge develop id: "m1"\n  switch develop\n  commit msg: "more"\n  cherry-pick id: "init"');
    has(art, 'main', 'develop', 'init', 'feat', 'v0.1', 'm1', 'more');
    expect(art.split('\n').filter(l => l.includes('●')).length).toBe(6);
    expect(art).toMatch(/├─╮ +branch develop/);
    expect(art).toMatch(/●─┤ +merge develop/);
    falls('gitGraph\n  commit\n  rebase main', 'gitGraph\n  checkout nope', 'gitGraph\n  commit\n  branch a\n  branch a', 'gitGraph\n  merge nope', 'gitGraph\n  commit id: "x"\n  commit id: "x"', 'gitGraph\n  cherry-pick id: "nope"', 'gitGraph\n  branch a order: 2', 'gitGraph LR:\n  commit\n  cherry-pick id: "nope"');
});
test('a journey is drawn with stars and actors', () => {
    const art = diagram('journey\n  title My working day\n  section Go to work\n    Make tea: 5: Me\n    Go upstairs: 3: Me\n    Do work: 1: Me, Cat\n  section Go home\n    Sit down: 5\n');
    has(art, 'My working day', 'Go to work', 'Go home', 'Make tea', 'Go upstairs', 'Do work', 'Sit down', 'Me, Cat');
    expect(art).toMatch(/Make tea +★★★★★ +Me\n/);
    expect(art).toMatch(/Go upstairs +★★★☆☆ +Me\n/);
    expect(art).toMatch(/Do work +★☆☆☆☆ +Me, Cat\n/);
    falls('journey\n  A: 7: Me', 'journey\n  A: x: Me', 'journey\n  A', 'journey\n  A: 3: Me,', 'journey\n  A: 3: Me: x', 'journey');
});
test('a quadrantChart is drawn as a box with points', () => {
    const head = 'quadrantChart\n  title Reach and engagement\n  x-axis Low Reach --> High Reach\n  y-axis Low Engagement --> High Engagement\n  quadrant-1 We should expand\n  quadrant-2 Need to promote\n  quadrant-3 Re-evaluate\n  quadrant-4 May be improved\n';
    const art = diagram(`${head}  Campaign A: [0.3, 0.6]\n  Campaign B: [0.45, 0.23]\n  Campaign C: [0.9, 0.9]\n  Campaign D:::cls: [0.1, 0.1] radius: 8, color: #ff0000`);
    has(art, 'Reach and engagement', 'Low Reach', 'High Reach', 'Low Engagement', 'High Engagement', 'We should expand', 'Need to promote', 'Re-evaluate', 'May be improved', 'Campaign A', 'Campaign B', 'Campaign C', 'Campaign D');
    expect(art.split('\n').filter(l => l.includes('●')).length).toBe(4);
    expect(art).toMatch(/● Campaign A|Campaign A ●/);
    // The top quadrants are above the bottom ones, left is quadrant 2 and 3.
    const row = (s) => art.split('\n').findIndex(l => l.includes(s));
    expect(row('Need to promote')).toBe(row('We should expand'));
    expect(row('We should expand')).toBeLessThan(row('May be improved'));
    expect(row('Campaign C')).toBeLessThan(row('Campaign A'));
    expect(row('Campaign A')).toBeLessThan(row('Campaign B'));
    expect(art.split('\n')[row('Need to promote')].indexOf('Need')).toBeLessThan(art.split('\n')[row('We should expand')].indexOf('We should'));
    // Names that would overlap are listed under the box with their coordinates.
    const crowded = diagram(`${head}  Campaign A: [0.3, 0.6]\n  Campaign B: [0.3, 0.62]`);
    has(crowded, 'Campaign A', 'Campaign B', '(0.3, 0.6)', '(0.3, 0.62)');
    expect(crowded.split('\n').filter(l => l.includes('●')).length).toBeGreaterThanOrEqual(1);
    expect(crowded).not.toMatch(/● Campaign A|Campaign A ●/);
    falls(`${head}  A: [1.5, 0.2]`, `${head}  A: [0.2]`, `${head}  nonsense line`, 'quadrantChart\n  A: [0.5, 0.5] shape: round', 'quadrantChart\n  x-axis');
});
test('a kanban is drawn as columns of cards', () => {
    const art = diagram("kanban\n  todo[Todo]\n    id1[Create Documentation]\n    docs[Write a blog]\n  id7[In progress]\n    id6[Build the renderer]@{ assigned: 'knsv' }\n  done[Done]");
    has(art, 'Todo', 'Create Documentation', 'Write a blog', 'In progress', 'Build the renderer', "assigned: 'knsv'", 'Done');
    expect(art.split('\n').find(l => l.includes('Todo'))).toMatch(/Todo .*In progress .*Done/);
    falls('kanban\n  a[x\n    b', 'kanban\n  a[A]\n    b[B]\n      c[C]', 'kanban\n    a[A]\n  b[B]', 'kanban');
});
test('a packet is drawn as rows of bit ranges', () => {
    const art = diagram('packet-beta\n  title UDP Packet\n  0-15: "Source Port"\n  16-31: "Destination Port"\n  106: "URG"\n  +8: "Next"');
    has(art, 'UDP Packet', ' 0-15 │ Source Port', '16-31 │ Destination Port', '  106 │ URG', '107-114 │ Next');
    falls('packet-beta\n  0-15: Source Port', 'packet-beta\n  15-0: "x"', 'packet-beta\n  title x', 'packet-beta\n  0-15 "x"');
});
test('a requirementDiagram is drawn as boxes and relations', () => {
    const art = diagram('requirementDiagram\n  requirement test_req {\n    id: 1\n    text: the test text.\n    risk: high\n    verifymethod: test\n  }\n  element test_entity {\n    type: simulation\n  }\n  test_entity - satisfies -> test_req\n  test_req <- contains - test_entity');
    has(art, '«requirement»', 'test_req', 'id: 1', 'text: the test text.', 'risk: high', 'verifymethod: test', '«element»', 'test_entity', 'type: simulation', 'test_entity ──satisfies──► test_req', 'test_entity ──contains──► test_req');
    falls('requirementDiagram\n  element e {\n    type: x\n  }\n  e - satisfies -> nope', 'requirementDiagram\n  requirement r {\n    color: red\n  }', 'requirementDiagram\n  requirement r {\n    id: 1', 'requirementDiagram\n  requirement r {\n    id: 1\n  }\n  nonsense', 'requirementDiagram');
});
test('a block diagram is drawn as boxes in columns', () => {
    const art = diagram('block-beta\n  columns 3\n  a["Alpha"] b:2\n  c d e\n  a --> b\n  c -- "uses" --> e');
    has(art, 'Alpha', 'Alpha ──► b', 'c ──uses──► e');
    expect(art.split('\n').filter(l => l.startsWith('╭')).length).toBe(2);
    expect(art.split('\n').find(l => l.includes('Alpha'))).toMatch(/Alpha +│ +│ +b +│/);
    falls('block-beta\n  block:grp\n    a', 'block-beta\n  a --> z', 'block-beta\n  columns 2\n  a:3', 'block-beta\n  a{{hex', 'block-beta');
});
test('an architecture diagram is drawn as groups, services and edges', () => {
    const art = diagram('architecture-beta\n  group api(cloud)[API]\n  service db(database)[Database] in api\n  service server(server)[Server] in api\n  service gw(internet)[Gateway]\n  junction j\n  db:L -- R:server\n  server:R --> L:gw\n  gw:T <-- B:j');
    has(art, '■ API', '├── • Database', '└── • Server', '• Gateway', '◦ j', 'Database ─── Server', 'Server ──► Gateway', 'Gateway ◄── j');
    falls('architecture-beta\n  service a(x)[A]\n  a:L -- R:z', 'architecture-beta\n  service a(x)[A] in nope', 'architecture-beta\n  service a(x)[]', 'architecture-beta\n  service a(x)[A]\n  service b(x)[B]\n  a:R -[t]- L:b', 'architecture-beta');
});
test('a C4 diagram is drawn as boxes in boundaries, with a list of relations', () => {
    const art = diagram('C4Context\n  title System Context\n  Person(customer, "Customer", "A bank customer")\n  Enterprise_Boundary(b0, "Bank") {\n    System(app, "Internet Banking", "Lets customers view accounts")\n    SystemDb_Ext(core, "Mainframe", "Stores everything")\n  }\n  Rel(customer, app, "Uses", "HTTPS")\n  UpdateRelStyle(customer, app, $offsetY="-40")');
    has(art, 'System Context', '«Person»', 'Customer', 'A bank customer', 'Bank «Enterprise_Boundary»', 'Internet Banking', 'Lets customers view accounts', '«SystemDb_Ext»', 'Mainframe', 'Stores everything', 'Customer ──Uses [HTTPS]──► Internet Banking');
    expect(art.split('\n').find(l => l.includes('Internet Banking') && l.startsWith('│'))).toBeDefined();
    falls('C4Context\n  Person(a, "A")\n  Rel(a, nope, "x")', 'C4Context\n  AddElementTag("t")', 'C4Dynamic\n  Person(a, "A")\n  Person(b, "B")\n  RelIndex(1, a, b, "x")', 'C4Context\n  Enterprise_Boundary(b0, "Bank") {\n    Person(a, "A")', 'C4Context\n  Person(a, "A", $descr="t")', 'C4Context');
});
test('a sankey is drawn as flows with a bar', () => {
    const art = diagram('sankey-beta\n  A,B,10\n  A,"C, d",5');
    expect(art).toMatch(/A ──10──► B +█{20}\n/);
    expect(art).toMatch(/A ──5───► C, d +█{10}$/);
    falls('sankey-beta\n  A,B,x', 'sankey-beta\n  A,B', 'sankey-beta\n  A,B,1,2', 'sankey-beta\n  A,"B,1', 'sankey-beta');
});
test('a radar is drawn as bars per curve', () => {
    const art = diagram('radar-beta\n  title Grades\n  axis m["Math"], s["Science"], e["English"]\n  curve a["Alice"]{85, 90, 80}\n  curve b["Bob"]{70, 75, 85}\n  max 100\n  min 0\n  graticule polygon');
    has(art, 'Grades', 'Alice', 'Bob', 'Math', 'Science', 'English', '90', '75');
    expect(art).toMatch(/Math +█{17} +85/);
    falls('radar-beta\n  axis a, b\n  curve c{1}', 'radar-beta\n  axis a\n  curve c{x}', 'radar-beta\n  axis a\n  nonsense', 'radar-beta\n  axis a', 'radar-beta');
});
test('a treemap is drawn as an indented tree with values', () => {
    const art = diagram('treemap-beta\n"Section 1"\n    "Leaf 1.1": 12\n    "Section 1.2":::class1\n      "Leaf 1.2.1": 12\n"Section 2"\n    "Leaf 2.1": 20');
    expect(art).toBe('Section 1\n├── Leaf 1.1  12\n└── Section 1.2\n    └── Leaf 1.2.1  12\nSection 2\n└── Leaf 2.1  20');
    falls('treemap-beta\nSection 1', 'treemap-beta\n"a": x', 'treemap-beta');
});
test('zenuml still shows its source', () => {
    falls('zenuml\n  A.b()', 'not a diagram');
    // Wide characters fall back here as in every diagram.
    falls('pie\n  "日本" : 1', 'journey\n  A: 3: 🚀', 'mindmap\n  root\n    Deploy 🚀', 'sankey-beta\n  A,日本,1', 'kanban\n  a[日本]');
});
