import { expect, test } from 'claude-code/testing';
import { diagram } from './register';
// Examples from mermaid's own syntax docs (packages/docs/syntax) that used to fall back to source, one or two a type.
// Every word of each must be in the drawing; what can't be read whole is checked to fall back.
const has = (art, ...words) => { for (const w of words)
    expect(art).toContain(w); };
const falls = (...sources) => { for (const s of sources)
    expect(diagram(s)).toBe(''); };
test('frontmatter and %%{init}%% are dropped before the type is read, a frontmatter title heads the drawing', () => {
    const flow = diagram('---\ntitle: Release flow\nconfig:\n  theme: dark\n  flowchart:\n    curve: linear\n---\nflowchart LR\n  A[Build] --> B[Ship]');
    expect(flow.split('\n')[0]).toBe('Release flow');
    has(flow, 'Build', 'Ship');
    has(diagram('%%{init: {"theme": "forest"}}%%\nflowchart LR\n  A --> B'), 'A', 'B');
    // Our own readers: the same, a multi-line directive too.
    const pie = diagram('---\ntitle: Pets\n---\npie showData\n  "Dogs" : 2\n  "Cats" : 1');
    has(pie, 'Pets', 'Dogs', 'Cats');
    has(diagram('%%{\n  init: { "theme": "base" }\n}%%\ngantt\n  A :2026-01-01, 2d'), '2026-01-01', '2026-01-03');
    // A title in the diagram wins over the one in the frontmatter.
    const own = diagram('---\ntitle: Ignored\n---\npie\n  title Shown\n  "a" : 1');
    has(own, 'Shown');
    expect(own).not.toContain('Ignored');
    // A setting that renames the first branch would leave `main` in the drawing; a frontmatter left open is not one.
    falls('%%{init: {"gitGraph": {"mainBranchName": "trunk"}}}%%\ngitGraph\n  commit', '---\ntitle: x\nflowchart LR\n  A --> B');
});
test('flowchart syntax newer than beautiful-mermaid reads is drawn from the older', () => {
    has(diagram('flowchart LR\n  A@{ shape: cyl, label: "Database" } --> B@{ shape: diamond, label: "Decision" }'), 'Database', 'Decision');
    has(diagram('flowchart TD\n  A@{ shape: doc, label: "Document" }'), 'Document');
    has(diagram('flowchart LR\n  A e1@--> B\n  e1@{ animate: true }'), 'A', 'B');
    // An invisible link sets only the layout.
    expect(diagram('flowchart LR\n  A ~~~ B')).toMatch(/A.*B/s);
    // An icon, an image or a grid position is not a shape.
    falls('flowchart TD\n  A@{ icon: "fa:user", form: "square", label: "User Icon" }', 'flowchart TD\n  A@{ row: 1, column: 1 }', 'flowchart LR\n  A --o B');
});
test('class, ER, sequence, state and xychart examples from the docs', () => {
    // The methods' parameters were dropped by the renderer.
    has(diagram('classDiagram\nclass BankAccount{\n  +String owner\n  +deposit(amount) bool\n  +withdrawal(amount) int\n}'), '+deposit(amount): bool', '+withdrawal(amount): int');
    has(diagram('classDiagram\nclassE o-- classF : aggregation\nclassC *-- classD'), 'classE', 'classF', 'aggregation');
    has(diagram('sequenceDiagram\n    participant API@{ "type": "boundary" } as Public API\n    participant DB@{ "type": "database", "alias": "User Database" }\n    API->>DB: Query'), 'Public API', 'User Database', 'Query');
    has(diagram('stateDiagram\n    accTitle: This is the accessible title\n    accDescr: This is an accessible description\n    [*] --> Still\n    Still --> Moving %% another comment\n    Moving --> [*]'), 'Still', 'Moving');
    const xy = diagram('xychart\n    title "Sales Revenue"\n    x-axis [jan, feb, mar]\n    y-axis "Revenue (in $)" 4000 --> 11000\n    bar [5000, 6000, 7500]');
    has(xy, 'Sales Revenue', 'jan', 'mar', '↑ Revenue (in $)');
    // A series name or a label on a point is dropped by the renderer.
    falls('xychart\n    x-axis [a, b]\n    line "avg" [1, 2]', 'xychart\n    x-axis [a, b]\n    line [1 "Launch", 2]');
});
test('gantt: excludes, until, other dateFormats, vert', () => {
    // 2024-01-05 is a Friday: three working days end on Tuesday, the weekend pushing the end two days out.
    const g = diagram('gantt\n  dateFormat YYYY-MM-DD\n  excludes weekends\n  A :a1, 2024-01-05, 3d\n  B :after a1, 1d\n  C :c1, 2024-01-05, 2024-01-08');
    has(g, '2024-01-05 – 2024-01-10', '2024-01-10 – 2024-01-11', '2024-01-05 – 2024-01-08');
    // `weekend friday` makes Friday and Saturday the days off.
    has(diagram('gantt\n  excludes weekends\n  weekend friday\n  A :a1, 2024-01-04, 2d'), '2024-01-04 – 2024-01-08');
    has(diagram('gantt\n  dateFormat YYYY-MM-DD\n  excludes 2024-01-02, sunday\n  A :a1, 2024-01-01, 3d'), '2024-01-01 – 2024-01-05');
    has(diagram('gantt\n  apple :a, 2017-07-20, 1w\n  banana :crit, b, 2017-07-23, 1d\n  cherry :active, c, after b a, 1d\n  kiwi :d, 2017-07-20, until b c'), '2017-07-27', '2017-07-24', '2017-07-20 – 2017-07-23');
    has(diagram('gantt\n  dateFormat HH:mm\n  axisFormat %H:%M\n  Initial :milestone, m1, 17:49, 2m\n  Task A :3m\n  Task B :8m'), '17:49 – 17:51', '17:51 – 17:54', '17:54 – 18:02');
    has(diagram('gantt\n  dateFormat X\n  section S\n  71 : 0, 71'), '0 – 71');
    has(diagram('gantt\n  dateFormat YYYY\n  A :a, 1900, 1930\n  B :vert, 1923, 1s'), 'vert', '┆');
});
test('block, gitGraph, requirement, architecture, C4 and timeline examples from the docs', () => {
    const b = diagram('block\n  columns 3\n  a:3\n  block:group1:2\n    columns 2\n    h i j k\n  end\n  g\n  id1(["Stadium"]) id2{{"Hex"}} id3[("Cyl")]');
    has(b, '│ h │', 'k', 'g', 'Stadium', 'Hex', 'Cyl');
    const arrow = diagram('block\n  columns 1\n  db(("DB"))\n  blockArrowId6<["&nbsp;&nbsp;&nbsp;"]>(down)\n  block:ID\n    A\n    B["A wide one in the middle"]\n  end\n  D\n  ID --> D');
    has(arrow, 'DB', '↓', 'A wide one in the middle', 'ID ──► D');
    falls('block\n  columns 1\n  a<["x"]>(sideways)', 'block\n  a\n  end');
    has(diagram('gitGraph TB:\n  commit id: "A"\n  branch b\n  commit id: "B"\n  checkout main\n  merge b id: "M"\n  branch c\n  cherry-pick id: "M" parent: "B"'), 'cherry-pick M (parent B)');
    has(diagram('requirementDiagram\n  direction LR\n  requirement r:::important {\n    id: 1\n    text: t\n  }\n  element e {\n    type: x\n    docRef: reqs/e\n  }\n  e - satisfies -> r\n  classDef important font-weight:bold\n  class e important\n  style e fill:#f9f'), 'docRef: reqs/e', 'e ──satisfies──► r');
    has(diagram('architecture\n  service a(server)[A]\n  service b(server)[B]\n  a:R --> L:b\n  align row a b'), 'A', 'B');
    has(diagram('C4Context\n  System_Ext(e, "E-Mail", "Exchange", $tags="v1.0")\n  Person(c, Customer, "A customer", $tags="v1.0")'), 'E-Mail', 'Exchange', 'A customer');
    const radar = diagram('radar\n  axis a["A1"], b["B2"], c["C3"]\n  curve k{ c: 30, a: 20, b: 10 }');
    expect(radar).toMatch(/A1 .* 20\n.*B2 .* 10\n.*C3 .* 30/);
    falls('radar\n  axis a, b\n  curve k{ a: 1 }', 'radar\n  axis a, b\n  curve k{ a: 1, a: 2 }');
    has(diagram('timeline TD\n  title T\n  section 2023 Q1\n    Bullet 1 : sub-point 1a : sub-point 1b'), 'sub-point 1b');
    // A mindmap indented with tabs.
    has(diagram('mindmap\n\troot\n\t\tkid'), 'root', 'kid');
});
