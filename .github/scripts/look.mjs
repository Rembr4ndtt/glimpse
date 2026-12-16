// Lists what in a pull request deserves a slow read: new commands, network use, file writes, what
// Claude is told, changes to the checks themselves. Reads the diff as text and runs none of it.
// Usage: node look.mjs <pages of GitHub's "list pull request files">. Exits 1 when it lists something.
import { readFileSync, readdirSync } from 'node:fs'

const files = JSON.parse(readFileSync(process.argv[2], 'utf8')).flat()
const ours = readdirSync('hooks').map(name => readFileSync(`hooks/${name}`, 'utf8')).join('\n')
const callsIn = text => [...text.matchAll(/\$\s*\??\.\s*(\w+)\s*\??\.\s*(\w+)/g)].map(m => `$.${m[1]}.${m[2]}`)
const eventsIn = text => [...text.matchAll(/\bon\(\s*['"`]([\w.*]+)/g)].map(m => m[1])
const known = new Set([...callsIn(ours), ...eventsIn(ours)])
// The note Claude gets, line by line: a change that touches or borders one of these lines changes the note
const note = new Set((/const showing = [\s\S]*?\n\n(?=export )/.exec(ours)?.[0] ?? '').split('\n').filter(l => l.length > 20))
if (note.size === 0) throw new Error('look.mjs no longer finds `showing` in hooks/register.tsx')

const inCode = [
  [/\bprocess\s*\??\.|\bspawn\b/, 'runs a command'],
  [/\bhttp\s*\??\.|\bfetch\b|WebSocket|https?:|\b(curl|wget|nc|ssh|scp|rsync|git|gh)\b['"`]/, 'may use the network'],
  [/\bfs\s*\??\.\s*(write|remove|rename|copy)/, 'changes files'],
  [/['"`](sh|bash|zsh|cmd|powershell|pwsh|osascript|python3?|node|perl|ruby|eval)(\.exe)?['"`]/, 'starts a shell or an interpreter'],
  [/\beval\b|\bFunction\s*\(|\batob\b|fromCharCode|fromCodePoint|\$\s*\[|=\s*\$\s*(;|$)|\}\s*=\s*\$/, 'hides what it calls'],
  [/\.ssh|\.aws|\.env\b|\.netrc|credential|keychain|password|secret|token/i, 'mentions secrets'],
]
const anywhere = [
  [/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/, 'has invisible characters'],
  [/.{400}/, 'has a very long line'],
]
const inText = [[/plugin (install|marketplace)|\b(curl|npx|npm|brew|bash)\b/, 'changes a command people copy']]

const found = []
const add = (file, line, why, text = '') => found.push({ file, line, why, text })

for (const { filename, previous_filename, status, patch, changes } of files) {
  const names = [filename, previous_filename ?? '']
  const isCode = !/\.(md|txt)$/i.test(filename)
  if (names.some(n => n.startsWith('.github/'))) add(filename, 0, 'changes the checks or forms of this repository')
  if (names.some(n => /^(\.claude|types\/|hooks\/hooks\.json|tsconfig|package|\.npmrc|\.gitignore|\.gitattributes)/.test(n))) add(filename, 0, 'changes how the plugin is loaded or built')
  if (status === 'added' && isCode) add(filename, 0, 'is a new file')
  if (patch === undefined && changes !== 0) add(filename, 0, 'is too large to show here')
  if (patch === undefined && changes === 0 && status !== 'renamed') add(filename, 0, 'is a picture or another binary file')

  for (const hunk of (patch ?? '').split(/^(?=@@ )/m)) {
    const rows = hunk.split('\n').slice(1)
    const changed = rows.filter(row => /^[+-]/.test(row))
    if (isCode && (rows.some(row => note.has(row.slice(1))) || changed.some(row => /prompt\.compose|\bsections\b|\bshowing\b/.test(row)))) {
      const at = Number(/^@@ -\S+ \+(\d+)/.exec(hunk)?.[1] ?? 0)
      for (const row of changed) if (row.trim().length > 1) add(filename, at, 'is in or beside what Claude is told', row)
    }
  }

  let line = 0
  for (const row of (patch ?? '').split('\n')) {
    const hunk = /^@@ -\S+ \+(\d+)/.exec(row)
    if (hunk) {
      line = Number(hunk[1])
      continue
    }
    const text = row.slice(1)
    if (row.startsWith('-')) {
      if (/\.test\.tsx?$/.test(filename) && /^\s*(test|expect)\b|\bexpect\(/.test(text)) add(filename, line, 'removes or changes a test', text)
      continue
    }
    if (row.startsWith('+')) {
      for (const [pattern, why] of [...anywhere, ...(isCode ? inCode : inText)]) if (pattern.test(text)) add(filename, line, why, text)
      if (isCode) for (const name of [...callsIn(text), ...eventsIn(text)]) if (!known.has(name)) add(filename, line, `uses ${name}, which pretty-chat never used before`, text)
    }
    if (!row.startsWith('\\')) line++
  }
}

// The text comes from a stranger: cut it short and keep it from breaking out of its code span
const shown = text => `\`${text.trim().replace(/[`\r\n\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '·').replaceAll('|', '¦').slice(0, 120) || ' '}\``
if (found.length === 0) console.log('Nothing here stands out. Read it as usual before merging.')
else {
  const groups = Map.groupBy(found, f => f.why)
  console.log('**A red mark here is no verdict.** It lists what to read slowly before merging.\n')
  for (const [why, rows] of groups) {
    console.log(`\n### ${why} (${rows.length})\n`)
    for (const { file, line, text } of rows.slice(0, 30)) console.log(`- ${shown(file)}${line ? ` near line ${line}` : ''}${text ? `: ${shown(text)}` : ''}`)
    if (rows.length > 30) console.log(`- and ${rows.length - 30} more`)
  }
  process.exitCode = 1
}
