import { atom, read, update } from 'claude-code'
import { beside, columnsOf, flat, pieces, spread, type Piece } from './markdown'
import { chart } from './charts'
import { renderMermaidASCII } from './vendor/mermaid-ascii.js'
import type { EngineInterface, Register, RenderInputOf, RenderSurface } from 'claude-code'

import type { Pasted, Preview, Search } from '../types'
import type { Pointer } from './pointer'

// Two palettes, picked in /config (userConfig `palette`). `theme` uses the colors Claude Code's own replies use,
// read off its rendering: inline code in the `permission` key, bold as plain bold, links bright blue; theme keys
// follow the person's light or dark theme. `catppuccin` is the fixed palette tuned for dark terminals.
type Palette = { bold?: string; code: string; link: string; frame: string; done: string }
const PALETTES: Record<string, Palette> = {
  theme: { bold: undefined, code: 'permission', link: 'blueBright', frame: 'inactive', done: 'success' },
  catppuccin: { bold: '#f38ba8', code: '#a6e3a1', link: '#89b4fa', frame: '#585b70', done: '#a6e3a1' },
}
let C: Palette = PALETTES.theme!
// ffmpeg paints the audio waveform into a picture, so it takes a hex color, not a theme key.
const WAVE = '#89b4fa'
const PANE = 'preview'
// The copy button just pressed, shown as ✓ for two seconds.
const copied = atom({ plugin: 'glimpse', key: 'copied' } as const, '')
// The audio file playing now, '' when none.
const playing = atom({ plugin: 'glimpse', key: 'playing' } as const, '')
// The files open in the preview pane, as tabs.
const preview = atom({ plugin: 'glimpse', key: 'preview' } as const, { tabs: [], active: 0, showPath: false }, { shape: 'preview-1' })
// The PDF page shown, and the active file's modification time: a save redraws the pane.
const pdfPageAt = atom({ plugin: 'glimpse', key: 'pdfPage' } as const, 1)
// The preview picture's zoom, as a share of fitting the pane, and how far a wider one is moved left, in columns.
const zoomAt = atom({ plugin: 'glimpse', key: 'zoom' } as const, { z: 1, x: 0 })
const seen = atom({ plugin: 'glimpse', key: 'seen' } as const, 0)
// Counts replies whose pictures are ready: one that drew their empty places reads it, so it is drawn again with them.
const loaded = atom({ plugin: 'glimpse', key: 'loaded' } as const, 0)
// The pictures in the prompt draft, by their [Image #n] token, shown as small tiles above the prompt.
const pasted = atom({ plugin: 'glimpse', key: 'pasted' } as const, [] as Pasted[])
// The preview's search, for one file at a time.
const searchAt = atom({ plugin: 'glimpse', key: 'search' } as const, { path: '', query: '', at: 0, isOpen: false, jump: 0 } as Search)

export type Span = { text: string; kind: 'plain' | 'bold' | 'code' }
export type Block =
  | { kind: 'markdown'; text: string }
  | { kind: 'para'; spans: Span[] }
  | { kind: 'list'; items: { marker: string; spans: Span[] }[] }
  | { kind: 'image'; alt: string; path: string }

const LIST_ITEM = /^([-*]|\d+\.) (.*)$/
// A link's target as CommonMark reads it: no space, and parentheses only in balanced pairs, one level deep.
const TARGET = String.raw`(?:[^()\s]|\([^()\s]*\))+`
// One that is a file on this machine; LOCAL_PATH leaves out file:// targets.
const LOCAL_PATH = String.raw`\/${TARGET}|~\/${TARGET}|[A-Za-z]:[\\/]${TARGET}`
// A markdown link or image whose target is a file on this machine.
const LOCAL = new RegExp(String.raw`\]\((${LOCAL_PATH}|file:\/\/${TARGET})\)`)
// The replies this mod draws, by their text: with a picture line, or else with a link to a local file (or, in the fixed
// palette, bold or code). Claude Code waits for a hook before a row's first drawing, and a late answer makes the transcript
// jump while scrolling, so the rest is never asked about.
export const PICTURES = /(^|\n)!\[[^\]]*\]\((\/|~\/|[A-Za-z]:[\\/]|file:\/\/)/
export const LINKS = /^(?![\s\S]*(^|\n)!\[[^\]]*\]\((\/|~\/|[A-Za-z]:[\\/]|file:\/\/))[\s\S]*\]\((\/|~\/|[A-Za-z]:[\\/]|file:\/\/)/
const COLORED = /^(?![\s\S]*(^|\n)!\[[^\]]*\]\((\/|~\/|[A-Za-z]:[\\/]|file:\/\/))[\s\S]*(\*\*|`|\]\((\/|~\/|[A-Za-z]:[\\/]|file:\/\/))/
const IMAGE_LINE = new RegExp(String.raw`^!\[([^\]]*)\]\((${LOCAL_PATH}|file:\/\/${TARGET})\)$`)
const PICTURE = /\.(png|jpe?g|webp|gif|heic|tiff?|bmp|svg)$/i
const SVG = /\.svg$/i
const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi)$/i
const AUDIO = /\.(mp3|m4a|wav|aac|flac|ogg|opus|aiff?|caf)$/i
const MARKDOWN = /\.(md|markdown)$/i
// A whole file of one mermaid diagram: drawn as a fence of its own.
const MERMAID = /\.(mmd|mermaid)$/i
const PDF = /\.pdf$/i
const MD_CHARS = 90_000
const MD_READ = 400_000

export function spans(line: string): Span[] {
  return line
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map(part =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4
        ? { text: part.slice(2, -2), kind: 'bold' as const }
        : part.startsWith('`') && part.endsWith('`') && part.length > 2
          ? { text: part.slice(1, -1), kind: 'code' as const }
          : { text: part, kind: 'plain' as const },
    )
}

// Plain text left after bold and code still holds markdown only Markdown can draw.
function isSimple(line: string) {
  const rest = line.replace(/\*\*[^*]+\*\*|`[^`]+`/g, '')
  // Heading, quote and indent marks are read on the line itself: a leading bold leaves a space at the start of `rest`.
  return !/[*_\[\]<>\\|]/.test(rest) && !/^(#|>|\s)/.test(line)
}

// Windows paths are kept with forward slashes, which Windows reads too: file:///C:/a and C:\a are both C:/a.
const slashed = (path: string) => (/^[A-Za-z]:/.test(path) ? path.replace(/\\/g, '/') : path)
// The person's home folder, for ~/ paths; '' until the session starts.
let home = ''
export function toPath(target: string) {
  let path = target.replace(/^file:\/\/(?:\/(?=[A-Za-z]:))?/, '')
  // A bare % in a name is no escape. An escaped slash stays escaped: decoded, it would make a name into folders.
  try { path = decodeURIComponent(path.replace(/%2F/gi, m => `%25${m.slice(1)}`)) } catch {}
  if (home && path.startsWith('~/')) path = home + path.slice(1)
  return slashed(path)
}
// A reply is not to be trusted: what it names reaches programs as an argument, so only a whole path is taken. One that
// starts with - would be read as an option.
const isWhole = (path: string) => /^(\/|[A-Za-z]:\/)[^\0-\x1f]*$/.test(path)
// Code spans and fences show links and pictures as they are written.
const CODE = /(`+)[^`][\s\S]*?\1(?!`)/g
const hasLocal = (text: string) => LOCAL.test(text.replace(CODE, ''))
const LOCAL_TARGET = new RegExp(String.raw`(\`+)[^\`][\s\S]*?\1(?!\`)|\]\((${LOCAL_PATH})\)`, 'g')

// The fence each line is in, numbered from 1, or 0, as CommonMark reads them: ``` or ~~~ (any indent, for a list item's),
// closed by a run of the same mark at least as long with nothing after it. One never closed runs to the end.
function fences(lines: string[]) {
  let open: { mark: string; length: number } | undefined
  let n = 0
  return lines.map(line => {
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (open) {
      if (m && m[1]![0] === open.mark && m[1]!.length >= open.length && !m[2]!.trim()) open = undefined
      return n
    }
    // Backticks after ``` make it inline code, not a fence.
    if (!m || (m[1]![0] === '`' && m[2]!.includes('`'))) return 0
    open = { mark: m[1]![0]!, length: m[1]!.length }
    return ++n
  })
}

// A picture needs no blank line around it: a line that holds only one stands apart.
function picturesApart(chunk: string) {
  const out: string[] = []
  let wasPicture = true
  for (const line of chunk.split('\n')) {
    const isPicture = IMAGE_LINE.test(line.trimEnd())
    if (isPicture || wasPicture) out.push(line)
    else out[out.length - 1] += `\n${line}`
    wasPicture = isPicture
  }
  return out
}

// Splits a reply into blocks: paragraphs, flat lists and image lines we draw, everything else Markdown draws.
// `isPlain` (the theme palette) leaves all text to Markdown, Claude Code's own drawing: only pictures and fences are split off.
export function blocks(text: string, isPlain = false): Block[] {
  const out: Block[] = []
  const chunks: string[] = []
  // Paragraphs end at a blank line outside a fence. A fence is kept whole, blank lines and all, and one at the line's start
  // stands apart; a paragraph that holds one is never split for its pictures.
  const lines = text.split('\n')
  const ids = fences(lines)
  let part: string[] = []
  let hasFence = false
  let alone = 0
  const end = () => {
    if (part.length) chunks.push(...(hasFence ? [part.join('\n')] : picturesApart(part.join('\n'))))
    part = []
    hasFence = false
  }
  lines.forEach((line, i) => {
    const id = ids[i]!
    if (id && ids[i - 1] !== id && !/^\s/.test(line)) {
      end()
      alone = id
    }
    if (!id && !line.trim()) end()
    else {
      part.push(line)
      hasFence ||= !!id
    }
    if (id && id === alone && ids[i + 1] !== id) end()
  })
  end()
  for (const chunk of chunks.map(c => c.replace(/^\n+|\n+$/g, '')).filter(Boolean)) {
    const lines = chunk.split('\n')
    const image = IMAGE_LINE.exec(chunk.trim())
    const path = image ? toPath(image[2]!) : ''
    if (image && isWhole(path)) out.push({ kind: 'image', alt: image[1]!, path })
    else if (isPlain && !chunk.startsWith('```')) {
      const last = out[out.length - 1]
      if (last?.kind === 'markdown' && !last.text.startsWith('```')) last.text += `\n\n${chunk}`
      else out.push({ kind: 'markdown', text: chunk })
    } else if (chunk.startsWith('```') || !/\*\*|`/.test(chunk)) out.push({ kind: 'markdown', text: chunk })
    else if (lines.every(l => LIST_ITEM.test(l) && isSimple(l.replace(LIST_ITEM, '$2'))))
      out.push({ kind: 'list', items: lines.map(l => { const m = LIST_ITEM.exec(l)!; return { marker: m[1] === '*' ? '-' : m[1]!, spans: spans(m[2]!) } }) })
    else if (lines.every(l => !LIST_ITEM.test(l) && isSimple(l))) out.push({ kind: 'para', spans: spans(lines.join(' ')) })
    else out.push({ kind: 'markdown', text: chunk })
  }
  return out
}

// Local targets become file: links, the only local kind Markdown draws as a link.
export function linkable(text: string) {
  return text.replace(LOCAL_TARGET, (all, _tick, target?: string) => {
    if (!target) return all
    return `](${fileHref(toPath(target))})`
  })
}
// A whole path as a file: link. A bracket would end the link early.
const fileHref = (path: string) => `file://${path.startsWith('/') ? '' : '/'}${encodeURI(path).replace(/\(/g, '%28').replace(/\)/g, '%29')}`

// Claude Code draws pictures in kitty, Ghostty and iTerm2, not in Windows Terminal. So on macOS and Linux they are drawn;
// on Windows and WSL a picture is a link, and a click on it is Claude Code's own (see `pressable`).
let os: Promise<string> | undefined
function platform($: EngineInterface) {
  return (os ??= $.session.info().then(i => i.platform ?? 'macos', () => 'macos'))
}
const isMac = async ($: EngineInterface) => (await platform($)) === 'macos'
// macOS reads pictures with the sips it ships; Linux does all of it with ffmpeg, so without ffmpeg files are links there.
// Video and audio need ffmpeg everywhere: without it they are links on macOS too.
// Looked up once, when the session starts: a program started while something is drawn is stopped when that drawing is done.
// Reading the answer makes whatever was drawn before it came draw again.
const hasFfmpeg = atom({ plugin: 'glimpse', key: 'hasFfmpeg' } as const, false)
// sips on macOS reads SVG. Linux draws it with rsvg-convert where it is installed, else with ffmpeg where it has librsvg, as
// Ubuntu's does; that one gets an SVG right only when it states its width and height (one with only a viewBox came out
// 2400 × 100), so any other stays a link.
const hasRsvg = atom({ plugin: 'glimpse', key: 'hasRsvg' } as const, false)
async function hasDrawing($: EngineInterface) {
  const on = await platform($)
  return on === 'linux' ? read($, hasFfmpeg) : on === 'macos'
}
// Whether each SVG states its size, by path and save: asked on every drawing of its reply.
const svgSized = new Map<string, boolean>()
async function drawsSvg($: EngineInterface, path: string) {
  if ((await platform($)) !== 'linux' || (await read($, hasRsvg))) return true
  const key = `${path}@${stamps.get(path) ?? 0}`
  let sized = svgSized.get(key)
  if (sized === undefined) {
    const svg = await $.fs.read(path, { length: 16_384 }).catch(() => undefined)
    // A read cut short says nothing about the file.
    if (svg === undefined) return false
    sized = statesSize(svg)
    svgSized.set(key, sized)
  }
  return sized
}
// An SVG tag's width or height in CSS pixels, where it gives one in absolute units, not in % or em.
const PER_UNIT: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 }
const svgLength = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(["'])\\s*([\\d.]+)\\s*(px|pt|pc|in|cm|mm)?\\s*\\1`).exec(tag)
  return m ? Number(m[2]) * PER_UNIT[m[3] ?? 'px']! : undefined
}
const svgTag = (svg: string) => /<svg\b[^>]*>/i.exec(svg)?.[0] ?? ''
// Whether an SVG's own tag gives its width and height in absolute units, not in % or em, nor only as a viewBox.
export const statesSize = (svg: string) => !!svgLength(svgTag(svg), 'width') && !!svgLength(svgTag(svg), 'height')
// The size an SVG says it is drawn at, in CSS pixels: its width and height, else its viewBox's.
export function svgShape(svg: string): Shape | undefined {
  const tag = svgTag(svg)
  const width = svgLength(tag, 'width'), height = svgLength(tag, 'height')
  if (width && height) return { width, height }
  const box = /\sviewBox\s*=\s*(["'])\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*\1/i.exec(tag)
  return box && Number(box[2]) && Number(box[3]) ? { width: Number(box[2]), height: Number(box[3]) } : undefined
}
const isPlayed = (path: string) => VIDEO.test(path) || AUDIO.test(path)
// Whether the picture, video or audio file at `path` is drawn here.
const draws = async ($: EngineInterface, path: string) =>
  (await hasDrawing($)) && (!SVG.test(path) || (await drawsSvg($, path))) && (!isPlayed(path) || (await read($, hasFfmpeg)))
let isSearched = false
async function findFfmpeg($: EngineInterface) {
  if (isSearched || (await platform($)) === 'windows' || (await platform($)) === 'wsl') return
  const runs = (argv: string[]) => $.process.run(argv).then(r => r.exitCode === 0, () => false)
  // rsvg-convert is for Linux: macOS draws SVG with sips.
  const isLinux = (await platform($)) === 'linux'
  const [ffmpeg, ffprobe, rsvg] = await Promise.all([runs(['ffmpeg', '-version']), runs(['ffprobe', '-version']), isLinux && runs(['rsvg-convert', '--version'])])
  await update($, hasFfmpeg, () => ffmpeg && ffprobe)
  await update($, hasRsvg, () => rsvg)
  isSearched = true
}

const findHome = async ($: EngineInterface) =>
  slashed((await $.process.run((await platform($)) === 'windows' ? ['cmd', '/c', 'echo %USERPROFILE%'] : ['printenv', 'HOME'])).stdout.trim())

// Files the system would run, not open: an app, a Terminal script, or one marked executable. Pictures, video, audio and
// PDFs open by their kind whatever their mode, so only other files are asked about.
const RUNS = /\.(app|command|terminal|tool)$/i
const isProgram = async ($: EngineInterface, path: string) =>
  RUNS.test(path) || (!isMedia(path) && (await $.process.run(['test', '-f', path, '-a', '-x', path]).then(r => r.exitCode === 0, () => false)))
// Opens a file in the app the system has for it. A program is shown in Finder on macOS, and left alone on Linux.
async function openFile($: EngineInterface, path: string) {
  const on = await platform($)
  const runs = (on === 'macos' || on === 'linux') && (await isProgram($, path))
  if (runs && on === 'linux') return $.ui.toast(`${path} is a program: glimpse doesn't start it.`)
  let command = on === 'linux' ? ['xdg-open', path] : runs ? ['open', '-R', path] : ['open', path]
  if (on === 'windows' || on === 'wsl') {
    const target = on === 'wsl' ? (await $.process.run(['wslpath', '-w', path])).stdout.trim() : path.replace(/\//g, '\\')
    // PowerShell reads curly quotes as quotes too; doubled, each stays part of the name.
    command = ['powershell.exe', '-NoProfile', '-Command', `Invoke-Item -LiteralPath '${target.replace(/['\u2018-\u201B]/g, '$&$&')}'`]
  }
  const done = await $.process.run(command).catch(() => undefined)
  if (done?.exitCode !== 0) await $.ui.toast(`Could not open ${path}`)
}

// Temp files live in a folder only this account can open (0700). On macOS it is in the person's own temp folder, named for
// this Claude Code process: loading the plugin anew, which a resume does, finds the same one. On Linux each load makes a new
// one in /tmp and removes only that: where containers share /tmp, nothing says whether another session is still alive.
const output = async ($: EngineInterface, argv: string[]) => (await $.process.run(argv)).stdout.trim()
const macRoot = async ($: EngineInterface) => {
  const base = (await output($, ['printenv', 'TMPDIR'])) || (await output($, ['getconf', 'DARWIN_USER_TEMP_DIR']))
  if (!base) throw new Error('no temp folder of your own')
  return `${base.replace(/\/$/, '')}/glimpse`
}
let tempDir: Promise<string> | undefined
async function temp($: EngineInterface) {
  const dir = await (tempDir ??= (async () => {
    if (!(await isMac($))) {
      const dir = await output($, ['mktemp', '-d', '/tmp/glimpse-XXXXXXXXXX'])
      if (!dir) throw new Error('no temp folder of your own')
      return dir
    }
    const pid = await output($, ['sh', '-c', 'echo $PPID'])
    return `${await macRoot($)}/${/^\d+$/.test(pid) ? pid : 'shared'}`
  })())
  // Checked before every write: once it is gone (a sweep, the system's cleaner), sips --out writes a file in its place and
  // every later picture fails. Only a folder of this account's that is no link is kept; a file there is a past write's.
  // Pictures converted at once all find it missing: whichever makes it, each checks it after.
  const made = await $.process.run(['sh', '-c', 'ok() { [ -d "$1" ] && [ ! -L "$1" ] && [ -O "$1" ]; }; ok "$1" || { rm -f "$1" 2>/dev/null; mkdir -p "${1%/*}" && mkdir -m 700 "$1" 2>/dev/null; ok "$1"; }', 'sh', dir])
  if (made.exitCode !== 0) throw new Error(made.stderr.trim() || 'no temp folder of your own')
  return dir
}
// On macOS: removes the folders of processes that are gone, as after a crash, and what older versions left loose.
async function sweep($: EngineInterface) {
  const root = await macRoot($)
  const names = (await output($, ['ls', root])).split('\n').filter(n => /^\d+$/.test(n))
  const alive = names.length ? (await output($, ['ps', '-o', 'pid=', '-p', names.join(',')])).split(/\s+/) : []
  const dead = names.filter(n => !alive.includes(n)).map(n => `${root}/${n}`)
  if (dead.length) await $.process.run(['rm', '-rf', ...dead])
  await $.process.run(['find', root, '-maxdepth', '1', '-type', 'f', '-mmin', '+1440', '-delete'])
}

// Makes a value once per key, callers at the same time sharing the one run. A failure is tried again after 5 seconds.
function once<T>(kept: Map<string, Promise<T>>, $: EngineInterface, key: string, make: () => Promise<T>) {
  let value = kept.get(key)
  if (!value) {
    value = make()
    kept.set(key, value)
    value.catch(() => $.clock.sleep(5000).then(() => kept.delete(key))).catch(() => undefined)
  }
  return value
}

type Shape = { width: number; height: number }
// The bytes of a PNG, or the name of one the terminal reads itself.
type Picture = Shape & { png: string; file?: string }
// Outside tmux, Ghostty and kitty on this computer open a picture's file themselves, so only its name is sent: nothing to wait
// for, whatever its size. Elsewhere (tmux, iTerm2, ssh) the bytes go through Claude Code.
let isDirect = false
async function learnTerminal($: EngineInterface) {
  if (!(await hasDrawing($))) return
  const [tmux, pane, ssh, program, term, setting, config, home] = await Promise.all(['TMUX', 'TMUX_PANE', 'SSH_CONNECTION', 'TERM_PROGRAM', 'TERM', 'CLAUDE_CODE_IMAGE_THUMBNAILS', 'CLAUDE_CONFIG_DIR', 'HOME'].map(async name => (await $.process.run(['printenv', name])).stdout.trim()))
  const at = { isTmux: !!(tmux || pane), isRemote: !!ssh, program: program ?? '', term: term ?? '' }
  isDirect = opensFiles(at)
  const client = at.isTmux ? await output($, ['tmux', 'display-message', '-p', '#{client_termname}']).catch(() => '') : ''
  // Claude Code's own flag, as it keeps it: only this one key is read, and where it can't be, glimpse draws. Thumbnails
  // turned off with the setting make it moot.
  const flag = (setting === '0' || thumbnailsOff) ? '' : await output($, ['grep', '-o', `"${THUMBNAIL_FLAG}": *[a-z]*`, `${config || home}/.claude.json`]).catch(() => '')
  // Last: where it fails, as in the test kit, which has no version(), the rest is learned.
  const { version, base } = await $.session.version()
  own = { version: base ?? version, setting: thumbnailsOff ? '0' : setting ?? '', isGhosttyOrKitty: drawsOwnThumbnails({ ...at, client }), isFlagOn: /true/.test(flag) }
}
// Inside tmux the terminal attached is tmux's to say.
export const drawsOwnThumbnails = (t: { isTmux: boolean; isRemote: boolean; program: string; term: string; client: string }) =>
  (!t.isRemote && t.program === 'ghostty') || /ghostty|kitty/.test(t.isTmux ? t.client : t.term)
// Claude Code draws thumbnails of pictures itself in fullscreen, in Ghostty and kitty, unless CLAUDE_CODE_IMAGE_THUMBNAILS is
// 0: of pasted ones since 2.1.346, of ones Claude reads since 2.1.347 (measured on 2.1.352). There glimpse draws neither.
// Over ssh TERM_PROGRAM stays behind but TERM comes along, and Claude Code draws its thumbnails there too (measured).
// Unless CLAUDE_CODE_IMAGE_THUMBNAILS is 1, they also wait on a feature flag Claude Code gets only with a sign-in and keeps
// in .claude.json: signed out none were drawn, and with that one flag copied in they were (2.1.352). Not found: glimpse draws.
const THUMBNAIL_FLAG = 'tengu_curried_ember'
// Whether glimpse turned Claude Code's thumbnails off in this process: it then draws every picture itself.
let thumbnailsOff = false
// Claude Code reads CLAUDE_CODE_IMAGE_THUMBNAILS each time it draws, so set from a hook it holds in this same session
// (measured on 2.1.353). Kept where the person set it to 1 or switched Draw every picture off.
async function turnOffThumbnails($: EngineInterface) {
  if ((await $.env.get('CLAUDE_CODE_IMAGE_THUMBNAILS')) === '1') return
  const done = await $.env.set('CLAUDE_CODE_IMAGE_THUMBNAILS', '0')
  if (done.deny) return $.ui.log(`could not turn off Claude Code's thumbnails: ${done.deny}`, { to: 'debug' })
  thumbnailsOff = true
}
type Own = { version: string; setting: string; isGhosttyOrKitty: boolean; isFlagOn: boolean }
let own: Own = { version: '', setting: '', isGhosttyOrKitty: false, isFlagOn: false }
const PASTED_SINCE = '2.1.346'
const READ_SINCE = '2.1.347'
const release = (v: string) => v.split('.').reduce((n, part) => n * 10_000 + (parseInt(part, 10) || 0), 0)
export const drawsThumbnails = (cc: Own, isFullscreen: boolean, since: string) =>
  isFullscreen && cc.isGhosttyOrKitty && release(cc.version) >= release(since) &&
  (cc.setting === '1' || (cc.setting !== '0' && cc.isFlagOn))
export const opensFiles = (t: { isTmux: boolean; isRemote: boolean; program: string; term: string }) =>
  !t.isTmux && !t.isRemote && (t.program === 'ghostty' || /ghostty|kitty/.test(t.term))
const sourceOf = (p: Picture) => (p.file ? { file: p.file, format: 'png' as const } : p.png ? { png: p.png } : { rgba: 'AAAAAA==', width: 1, height: 1 })
// What one drawing's pictures may weigh together.
const WHOLE = 1.9 * 1024 * 1024
// A cell in pixels on a Retina screen; the preview asks the terminal for its own, which tmux does not pass on.
const CELL: Shape = { width: 16, height: 34 }
// A picture in a reply: at most 80 columns by 40 rows, so a screenshot's text reads. A click opens it in the preview,
// where it zooms.
const PLACE: Shape = { width: 80, height: 40 }
// A smaller picture is drawn at least this wide, within that place, but never more than three times its own size (an SVG,
// already sharp at the size it states and counted in screen pixels, 1.5 times): a tiny screenshot's text reads, and an
// icon stays an icon.
const SMALLEST = 40
export const leastFor = (picture: Shape, isSvg = false, cell = CELL) => Math.min(SMALLEST, ((isSvg ? 1.5 : 3) * picture.width) / cell.width)
// Converted once, as large as that place: the terminal scales it down well enough to a narrower one.
const INLINE: Shape = { width: PLACE.width * CELL.width, height: PLACE.height * CELL.height }
// The columns and rows a picture takes in a place of at most `max` cells: its shape kept, and never larger than it is,
// but for a small one, raised to `least` columns where the place allows, so a tiny screenshot's text reads.
export function inCells(picture: Shape, max: Shape, cell = CELL, least = 0): Shape {
  const fits = Math.min((max.width * cell.width) / picture.width, (max.height * cell.height) / picture.height)
  const scale = Math.min(fits, Math.max(1, (least * cell.width) / picture.width))
  return { width: Math.max(1, Math.round((picture.width * scale) / cell.width)), height: Math.max(1, Math.round((picture.height * scale) / cell.height)) }
}
// When each file was last changed, as last looked: a picture saved again under its name is read again.
const stamps = new Map<string, number>()
async function look($: EngineInterface, path: string) {
  const at = await $.fs.stat(path).then(s => s.mtimeMs, async () => ((await $.fs.exists(path).catch(() => true)) ? undefined : 0))
  // A look cut short, as when its row is drawn anew, says nothing about the file.
  if (at === undefined) return stamps.get(path) ?? 0
  if (stamps.get(path) !== at) {
    stamps.set(path, at)
    lengths.delete(path)
    // 0 is a file that is gone: it has no shape, and its reply says its name.
    if (at) shapes.delete(path)
    else shapes.set(path, undefined)
  }
  return at
}
// Pictures by path, change and size, the last used of this process.
const cache = new Map<string, Promise<Picture>>()
// What `cache` holds that is done, for a drawing that cannot wait: undefined is a file that could not be converted.
const finished = new Map<string, Picture | undefined>()
// How wide and high a file's picture is (undefined: not a picture, or gone) and how long an audio file plays, read before
// its reply is drawn: a row whose first drawing waits stays empty off screen, and one that changes height makes the
// transcript jump.
const shapes = new Map<string, Shape | undefined>()
const lengths = new Map<string, string>()
async function measure($: EngineInterface, files: string[]) {
  const all = [...new Set(files)]
  await Promise.all(all.map(f => look($, f)))
  const fresh = all.filter(f => !shapes.has(f))
  const pictures = fresh.filter(f => !VIDEO.test(f) && !AUDIO.test(f))
  for (let i = 0; i < pictures.length; i += 100) {
    const some = pictures.slice(i, i + 100)
    // One sips reads them all. It prints each path as it resolves it (/tmp is /private/tmp), so they are told by order.
    let found = await sizes($, some)
    if (found.length !== some.length) found = await Promise.all(some.map(async f => (await sizes($, [f]))[0]))
    some.forEach((f, at) => shapes.set(f, found[at]))
  }
  for (const f of fresh.filter(f => AUDIO.test(f))) {
    lengths.set(f, await sizeOf($, f).catch(() => ''))
    shapes.set(f, { width: 1200, height: 160 })
  }
  for (const f of fresh.filter(f => VIDEO.test(f))) {
    shapes.set(f, await probed($, f).catch(() => undefined))
  }
}
async function sizes($: EngineInterface, files: string[]): Promise<(Shape | undefined)[]> {
  if (!(await isMac($))) {
    // ffprobe reads one file a run: eight at a time, and one that fails leaves the others alone.
    const found: (Shape | undefined)[] = []
    for (let i = 0; i < files.length; i += 8) found.push(...(await Promise.all(files.slice(i, i + 8).map(f => pixels($, f).catch(() => undefined)))))
    return found
  }
  const { stdout } = await $.process.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', ...files])
  return [...stdout.matchAll(/^\/.*\n +pixelWidth: (\S+)\n +pixelHeight: (\S+)/gm)].map((m, at) => (Number(m[1]) && Number(m[2]) ? asDrawn(files[at]!, { width: Number(m[1]), height: Number(m[2]) }) : undefined))
}
// An SVG is as large as it says, in CSS pixels, which are two of the screen's on a Retina screen, as a screenshot's are; it
// is drawn from the SVG itself, sharp at the size its place needs. Drawn as large as its place, a 100 × 100 icon filled it.
const asDrawn = (path: string, s: Shape): Shape => (SVG.test(path) ? { width: Math.max(1, Math.round(s.width * 2)), height: Math.max(1, Math.round(s.height * 2)) } : s)
// The pixels of a picture's or a video's frame. A phone's photo is stored on its side and says how to turn it.
async function pixels($: EngineInterface, file: string): Promise<Shape | undefined> {
  if (await isMac($)) {
    const { stdout } = await $.process.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', file])
    const width = Number(/pixelWidth: (\d+)/.exec(stdout)?.[1]), height = Number(/pixelHeight: (\d+)/.exec(stdout)?.[1])
    return width && height ? asDrawn(file, { width, height }) : undefined
  }
  if (!SVG.test(file)) return byName($, file, name => probed($, name))
  if (!(await drawsSvg($, file))) return undefined
  // Neither rsvg-convert nor ffmpeg tells an SVG's shape right: its own tag does.
  const shape = svgShape(await $.fs.read(file, { length: 16_384 }).catch(() => ''))
  return shape && asDrawn(file, shape)
}
async function probed($: EngineInterface, file: string): Promise<Shape | undefined> {
  const { stdout } = await $.process.run(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation:frame_side_data=rotation', '-read_intervals', '%+#1', '-show_frames', '-of', 'default=nw=1', file])
  const width = Number(/width=(\d+)/.exec(stdout)?.[1]), height = Number(/height=(\d+)/.exec(stdout)?.[1])
  if (!width || !height) return undefined
  return Math.abs(Number(/rotation=(-?\d+)/.exec(stdout)?.[1] ?? 0)) % 180 === 90 ? { width: height, height: width } : { width, height }
}
// ffmpeg reads shot%03d.png as a row of files, shot000.png and on. Such a picture is read through a link with a plain name.
async function byName<T>($: EngineInterface, file: string, use: (name: string) => Promise<T>): Promise<T> {
  if (!file.includes('%')) return use(file)
  const link = `${await temp($)}/link-${Date.now()}-${Math.random().toString(36).slice(2)}${/\.\w+$/.exec(file)?.[0] ?? ''}`
  await $.process.run(['ln', '-s', file, link])
  return use(link).finally(() => $.process.run(['rm', '-f', link]))
}
// `source` as a PNG at `to`, its long side `long` pixels.
async function scaled($: EngineInterface, source: string, long: number, to: string) {
  const made = (await isMac($)) ? await $.process.run(['sips', '-s', 'format', 'png', '-Z', String(long), source, '--out', to])
    : SVG.test(source) && (await read($, hasRsvg)) ? await $.process.run(['rsvg-convert', '-w', String(long), '-h', String(long), '-a', '-o', to, source])
    // ffmpeg draws an SVG `long` wide, from the SVG itself, then fits it.
    // shortcut: a tall SVG is drawn taller than `long` first; pass its shape in if very tall ones prove slow.
    : await byName($, source, name => $.process.run(['ffmpeg', '-y', '-loglevel', 'error', '-protocol_whitelist', 'file', ...(SVG.test(source) ? ['-width', String(long)] : []), '-i', name, '-frames:v', '1', '-vf', `scale=${long}:${long}:force_original_aspect_ratio=decrease:flags=lanczos`, to]))
  if (made.exitCode !== 0) throw new Error(made.stderr.trim() || 'could not read the image')
}
// A PNG says its size in its first 24 bytes: quick enough for a reply drawn before it was measured.
async function peek($: EngineInterface, path: string) {
  const { base64 } = await $.fs.read(path, { as: 'bytes', length: 24 })
  const head = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
  const at = new DataView(head.buffer)
  if (head.length === 24 && at.getUint32(0) === 0x89504e47) shapes.set(path, { width: at.getUint32(16), height: at.getUint32(20) })
}
const picturesIn = (text: string) => blocks(text, true).flatMap(b => (b.kind === 'image' ? [b.path] : []))
// The pictures of a resumed session, measured before anyone scrolls to them.
async function measureSession($: EngineInterface) {
  if (!(await hasDrawing($))) return
  const said = await $.session.messages()
  await measure($, said.flatMap(m => (m.role === 'assistant' && PICTURES.test(m.text) ? picturesIn(m.text) : [])))
}

// Reading and converting files runs on the session's own $, through this queue. A drawing's $ stops when the row is drawn
// anew or scrolls away, and would take work that other rows share down with it.
type Job =
  | { kind: 'png'; path: string; budget: number; box: Shape }
  | { kind: 'pdf'; path: string; page: number; mtime: number; box: Shape }
  | { kind: 'size'; path: string }
  | { kind: 'settle' }
  | { kind: 'show'; id: string; paths: string[]; budget: number }
  | { kind: 'warm' }
  | { kind: 'swap'; id: string; pictures: (Picture | undefined)[] }
  | { kind: 'edit'; path: string; line: number }
  | { kind: 'reveal' }
  | { kind: 'focus'; key: string }
  | { kind: 'restore'; mark: number }
type Results = { png: Picture; pdf: { picture: Picture; page: number; pages: number }; size: string; show: void; warm: void; settle: void; swap: void; edit: void; reveal: unknown; focus: unknown; restore: unknown }
const jobs: { job: Job; done: (value: never) => void; fail: (why: unknown) => void }[] = []
let wake: (() => void) | undefined
function ask<K extends Job['kind']>($: EngineInterface, job: Job & { kind: K }): Promise<Results[K]> {
  if (!wake) return work($, job) as Promise<Results[K]>
  return new Promise<Results[K]>((done, fail) => {
    jobs.push({ job, done, fail })
    wake?.()
  })
}
function work($: EngineInterface, job: Job): Promise<unknown> {
  if (job.kind === 'png') return toPng($, job.path, job.budget, job.box)
  if (job.kind === 'pdf') return pdfOnce($, job.path, job.page, job.mtime, job.box)
  if (job.kind === 'size') return sizeOf($, job.path)
  if (job.kind === 'warm') return warm($)
  if (job.kind === 'swap') return swapIn($, job.id, job.pictures)
  if (job.kind === 'settle') return settlePane($)
  if (job.kind === 'edit') return edit($, job.path, job.line)
  if (job.kind === 'reveal') return reveal($)
  if (job.kind === 'focus') return focusOn($, job.key)
  if (job.kind === 'restore') return $.ui.scroll({ in: PANE, to: { key: `scroll-at-${job.mark}` }, block: 'start' })
  return showPictures($, job.id, job.paths, job.budget)
}
async function serve($: EngineInterface) {
  for (;;) {
    const woken = new Promise<void>(go => { wake = go })
    for (const { job, done, fail } of jobs.splice(0)) work($, job).then(done as (value: unknown) => void, fail)
    await woken
  }
}

// Conversions (sips, ffmpeg, pdftoppm) run at most three at once: a reply of many pictures started them all together.
let converting = 0
const turns: (() => void)[] = []
async function limited<T>(make: () => Promise<T>) {
  while (converting >= 3) await new Promise<void>(go => turns.push(go))
  converting++
  try {
    return await make()
  } finally {
    converting--
    turns.shift()?.()
  }
}

// Inside tmux Claude Code sends a picture again each time its tab gets the focus, and it is blank until all of it is
// there; the wait after a scroll grows with the bytes too. So one over this size is drawn with the 256 colors that fit it
// best, about half the size. The preview shows one picture, large: it keeps every color up to a higher size.
const lightFrom = (box: Shape) => (box !== INLINE && Math.max(box.width, box.height) > 896 ? 700 * 1024 : 40 * 1024)
// Any picture sips or ffmpeg reads (or a video's first second) as a PNG under `budget` bytes, no larger than the
// pixels it is shown in: the terminal scales roughly, sips does it well. Converted once.
// The Image element's 2 MiB cap holds for a whole tree, so a reply with several pictures splits it.
function toPng($: EngineInterface, path: string, budget: number, box: Shape, cacheKey = path): Promise<Picture> {
  const key = keyOf(cacheKey, budget, box)
  const isNew = !cache.has(key)
  const made = once(cache, $, key, () => limited(() => convert($, path, budget, box)))
  // A failure is kept as one for the 5 seconds `once` waits, then forgotten with it, so the next drawing tries again.
  if (isNew) void made.then(p => finished.set(key, p), () => {
    finished.set(key, undefined)
    return $.clock.sleep(5000).then(() => {
      if (cache.get(key) === made) cache.delete(key)
      if (finished.has(key) && !finished.get(key)) finished.delete(key)
    })
  }).catch(() => undefined)
  // Used last, dropped last.
  cache.delete(key)
  cache.set(key, made)
  for (const old of [...cache.keys()].slice(0, isDirect ? -KEEP_FILES : -KEEP)) {
    const file = finished.get(old)?.file
    if (file) void $.process.run(['rm', '-f', file]).catch(() => undefined)
    cache.delete(old)
    finished.delete(old)
  }
  return made
}
const KEEP = 24
const KEEP_FILES = 100
const keyOf = (path: string, budget: number, box: Shape) => `${path}@${stamps.get(path) ?? 0}@${budget}@${box.width}x${box.height}`
// ffmpeg's name for a picture's pixels has an a for alpha (rgba, ya8, gbrap); a palette (pal8) may hold see-through colors.
export const hasNoAlpha = (format: string) => !!format && format !== 'pal8' && !format.replace('gray', '').includes('a')
// 256 colors hold no half-transparent edges or shadows. Most screenshots have an alpha channel that is opaque throughout.
async function isOpaque($: EngineInterface, png: string) {
  if (await isMac($) ? /hasAlpha: no/.test((await $.process.run(['sips', '-g', 'hasAlpha', png])).stdout)
    : hasNoAlpha((await $.process.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'default=nw=1:nk=1', png])).stdout.trim())) return true
  const alpha = await $.process.run(['ffmpeg', '-loglevel', 'error', '-i', png, '-vf', 'alphaextract,signalstats,metadata=print:key=lavfi.signalstats.YMIN:file=-', '-f', 'null', '-']).catch(() => undefined)
  return /YMIN=255\b/.test(alpha?.stdout ?? '')
}
// A video or audio file may be a playlist that names web addresses: ffmpeg is held to files, so nothing goes out.
async function convert($: EngineInterface, path: string, budget: number, box: Shape): Promise<Picture> {
  const light = lightFrom(box)
  const out = `${await temp($)}/${Date.now()}-${Math.random().toString(36).slice(2)}.png`
  const fewer = out.replace('.png', '-fewer.png')
  const kept = out.replace('.png', '-shown.png')
  let source = path
  try {
    if (VIDEO.test(path)) {
      source = out.replace('.png', '-frame.png')
      const frame = await $.process.run(['ffmpeg', '-y', '-loglevel', 'error', '-protocol_whitelist', 'file', '-ss', '1', '-i', path, '-frames:v', '1', source])
      if (frame.exitCode !== 0) throw new Error(frame.stderr.trim() || 'ffmpeg could not read the video')
    } else if (AUDIO.test(path)) {
      source = out.replace('.png', '-wave.png')
      // Raised so its loudest point fills the height: a quiet file drew as a thin line.
      const peak = await $.process.run(['ffmpeg', '-hide_banner', '-nostats', '-protocol_whitelist', 'file', '-i', path, '-af', 'volumedetect', '-f', 'null', '-'])
      const max = Number(/max_volume: (-?[\d.]+) dB/.exec(peak.stderr)?.[1])
      const gain = max < 0 ? `volume=${-max}dB,` : ''
      const wave = await $.process.run(['ffmpeg', '-y', '-loglevel', 'error', '-protocol_whitelist', 'file', '-i', path, '-filter_complex', `${gain}showwavespic=s=1200x160:colors=${WAVE}`, '-frames:v', '1', source])
      if (wave.exitCode !== 0) throw new Error(wave.stderr.trim() || 'ffmpeg could not read the audio')
    }
    const full = (await pixels($, source)) ?? { width: 1, height: 1 }
    // An SVG is drawn as large as the box: it may be shown larger than it says.
    const fit = Math.min(SVG.test(source) ? Infinity : 1, box.width / full.width, box.height / full.height)
    const long = Math.max(1, Math.round(Math.max(full.width, full.height) * fit))
    if (isDirect && box.width > 240) {
      if (fit === 1 && /\.png$/i.test(source)) {
        const made = await $.process.run(['cp', source, kept])
        if (made.exitCode !== 0) throw new Error(made.stderr.trim() || 'could not read the image')
      } else await scaled($, source, long, kept)
      return { png: '', file: kept, ...full }
    }
    // A small PNG goes as it is. sips would enlarge it (-Z is a target, not a limit) and make the file bigger.
    if (/\.png$/i.test(source) && fit === 1 && (await $.fs.stat(source)).size <= Math.min(budget, light)) {
      const { base64 } = await $.fs.read(source, { as: 'bytes' })
      if (base64.startsWith('iVBORw0KGgo')) return { png: base64, ...full }
    }
    for (const to of [long, long * 0.7, long * 0.5, long * 0.3].map(Math.round).filter(Boolean)) {
      await scaled($, source, to, out)
      let file = out
      let bytes = (await $.fs.stat(out)).size
      if (bytes > light && (await isOpaque($, out))) {
        // Without ffmpeg the picture stays as it is.
        const done = await $.process.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', out, '-filter_complex', '[0]split[a][b];[a]palettegen=stats_mode=single[p];[b][p]paletteuse=dither=sierra2_4a', fewer]).catch(() => undefined)
        const less = done?.exitCode === 0 ? (await $.fs.stat(fewer)).size : bytes
        if (less < bytes) [file, bytes] = [fewer, less]
      }
      // Sized before it is read: $.fs.read refuses a file over 4 MiB.
      if (bytes <= budget) return { png: (await $.fs.read(file, { as: 'bytes' })).base64, ...full }
    }
    throw new Error('image too large even at a third of its size')
  } finally {
    await $.process.run(['rm', '-f', out, fewer, source === path ? out : source])
  }
}

// The original size of a picture or video and the length of a video or audio file, for the pane's info line.
async function sizeOf($: EngineInterface, path: string) {
  if (AUDIO.test(path)) {
    const probe = await $.process.run(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', path])
    const d = Number(probe.stdout.trim() || 0)
    return `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}`
  }
  if (VIDEO.test(path)) {
    const probe = await $.process.run(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file', '-show_entries', 'format=duration', '-of', 'default=nw=1', path])
    const size = await probed($, path), d = Number(/duration=([\d.]+)/.exec(probe.stdout)?.[1] ?? 0)
    return size ? `${size.width} × ${size.height} · ${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}` : ''
  }
  // The size an SVG says is no size it is drawn at.
  const size = SVG.test(path) ? undefined : await pixels($, path)
  return size ? `${size.width} × ${size.height}` : ''
}

const infos = new Map<string, Promise<string>>()

// One PDF page as a picture, made as any other from the PNG pdftoppm writes, which is deleted at once.
// -scale-to bounds the page whatever its paper size (a poster, a scan), so a big PDF costs one bounded page; a zoomed
// page is made as large as it is drawn, since one made at 2400 and enlarged to 300% showed soft small print.
const pdfPages = new Map<string, number>()
async function pdfCount($: EngineInterface, path: string, mtime: number) {
  const id = `${path}@${mtime}`
  let pages = pdfPages.get(id)
  if (pages === undefined) {
    // process.run rejects when the program cannot start: poppler is not installed.
    const info = await $.process.run(['pdfinfo', path]).catch(async () => { throw new Error(`poppler is missing: ${(await isMac($)) ? 'brew install poppler' : 'install poppler-utils'}`) })
    if (info.exitCode !== 0) throw new Error(info.stderr.trim() || 'pdfinfo could not read the PDF')
    pages = Number(/Pages:\s+(\d+)/.exec(info.stdout)?.[1] ?? 1)
    pdfPages.set(id, pages)
  }
  return pages
}
// A page being made, by its file, save, page and size: drawings at the same time share the one pdftoppm run.
const pdfJobs = new Map<string, ReturnType<typeof pdfPage>>()
function pdfOnce($: EngineInterface, path: string, page: number, mtime: number, box: Shape) {
  const id = `${path}@${mtime}@${page}@${box.width}x${box.height}`
  let job = pdfJobs.get(id)
  if (!job) {
    job = pdfPage($, path, page, mtime, box).finally(() => pdfJobs.delete(id))
    pdfJobs.set(id, job)
  }
  return job
}
async function pdfPage($: EngineInterface, path: string, page: number, mtime: number, box: Shape) {
  const id = `${path}@${mtime}`
  const pages = await pdfCount($, path, mtime)
  const at = Math.min(Math.max(1, page), pages)
  const key = `pdf:${id}@${at}`
  const hit = cache.get(keyOf(key, WHOLE, box))
  if (hit) return { picture: await hit, page: at, pages }
  const out = `${await temp($)}/${Date.now()}-${Math.random().toString(36).slice(2)}`
  try {
    const made = await limited(() => $.process.run(['pdftoppm', '-png', '-scale-to', String(Math.max(2400, box.width, box.height)), '-f', String(at), '-l', String(at), '-singlefile', path, out]))
    if (made.exitCode !== 0) throw new Error(made.stderr.trim() || 'pdftoppm could not read the PDF')
    return { picture: await toPng($, `${out}.png`, WHOLE, box, key), page: at, pages }
  } finally {
    await $.process.run(['rm', '-f', `${out}.png`])
  }
}

// Claude Code turns a dropped path into [Image #n] before any plugin sees it, so the picture is looked up once, when
// a new token appears; nothing runs in between. macOS says how long ago the mouse last dragged and a key was last
// pressed: a drag more recent than any key is a drop (read the drag pasteboard), else it is a paste (read the
// clipboard). Only the one that is the source is read.
// JXA wraps ObjC numbers, so counts go through Number(); pasteboard types are spelled as UTIs.
export const PICTURE_READ = `function run(argv) {
  ObjC.import('AppKit');
  ObjC.import('CoreGraphics');
  const age = type => Number($.CGEventSourceSecondsSinceLastEventType(0, type));
  const dragged = age(6), key = age(10);
  const isDrop = dragged < key && dragged < 30;
  const pb = isDrop ? $.NSPasteboard.pasteboardWithName($.NSPasteboardNameDrag) : $.NSPasteboard.generalPasteboard;
  const urls = pb.readObjectsForClassesOptions($([$.NSURL]), $({ NSPasteboardURLReadingFileURLsOnlyKey: true }));
  const out = [];
  if (urls) for (let i = 0; i < Number(urls.count); i++) out.push(ObjC.unwrap(urls.objectAtIndex(i).path));
  if (!out.length) {
    let data = pb.dataForType('public.png');
    if (data.isNil()) {
      const tiff = pb.dataForType('public.tiff');
      if (!tiff.isNil()) data = $.NSBitmapImageRep.imageRepWithData(tiff).representationUsingTypeProperties(4, $({}));
    }
    if (!data.isNil() && data.writeToFileAtomically(argv[0], true)) out.push(argv[0]);
  }
  return out.join('\\n');
}`
// Puts a picture on the clipboard at full size, as PNG: the one kind every app pastes.
export const PICTURE_COPY = `function run(argv) {
  ObjC.import('AppKit');
  const image = $.NSImage.alloc.initWithContentsOfFile(argv[0]);
  if (image.isNil()) throw new Error('not a picture');
  const data = /\\.png$/i.test(argv[0]) ? $.NSData.dataWithContentsOfFile(argv[0])
    : $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation).representationUsingTypeProperties(4, $({}));
  const pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  if (!pb.setDataForType(data, 'public.png')) throw new Error('clipboard refused');
}`
async function copyPicture($: EngineInterface, path: string) {
  const done = await ((await isMac($)) ? $.process.run(['osascript', '-l', 'JavaScript', '-e', PICTURE_COPY, path]) : copyOnLinux($, path)).catch(() => undefined)
  if (done?.exitCode !== 0) return $.ui.toast(`Could not copy the picture${done && !(await isMac($)) ? ': it needs wl-clipboard on Wayland, xclip on X11' : ''}`)
  await $.ui.toast('Picture copied')
  await tick($, 'picture')
}
// wl-copy on Wayland, else xclip. Both stay behind to hand the picture out, so nothing may wait for their output to end.
async function copyOnLinux($: EngineInterface, path: string) {
  const png = `${await temp($)}/copy-${Date.now()}.png`
  try {
    const size = await pixels($, path)
    if (!size) return undefined
    await scaled($, path, Math.max(size.width, size.height), png)
    return await $.process.run(['sh', '-c', 'if [ -n "$WAYLAND_DISPLAY" ] && command -v wl-copy; then wl-copy --type image/png < "$1"; else xclip -selection clipboard -t image/png -i "$1"; fi >/dev/null 2>&1', 'sh', png])
  } finally {
    await $.process.run(['rm', '-f', png])
  }
}
// Says on the button itself, for 2 seconds, that what it copies is on the clipboard.
async function tick($: EngineInterface, id: string) {
  await update($, copied, () => id)
  await $.clock.sleep(2000)
  await update($, copied, v => (v === id ? '' : v))
}
const THUMB_COLS = 12
const THUMB_ROWS = 5
const MAX_TILES = 8
// Thumbnails, made once per file, as small PNG bytes: inside tmux Claude Code draws bytes only, never a file source.
type Thumb = { source: { png: string }; width: number; height: number }
const thumbs = new Map<string, Promise<Thumb | undefined>>()
const ready = new Map<string, Thumb | undefined>()
function thumb($: EngineInterface, file: string) {
  let made = thumbs.get(file)
  if (!made) {
    made = makeThumb($, file).catch(() => undefined)
    thumbs.set(file, made)
    // Redraw the strip once it is ready.
    void made.then(t => { ready.set(file, t); return update($, pasted, l => [...l]) }).catch(() => undefined)
  }
  return made
}
async function makeThumb($: EngineInterface, file: string): Promise<Thumb> {
  const pic = await ask($, { kind: 'png', path: file, budget: 512 * 1024, box: { width: 240, height: 240 } })
  return { source: { png: pic.png }, width: pic.width, height: pic.height }
}

// The clipboard pictures this process wrote: the only files of the prompt it may delete.
const ownPastes = new Set<string>()
// One drop or paste of several files gives them in order; Claude Code may number them in one change or one by one.
let queue: string[] = []
let queuedAt = 0
// Claude Code keeps each pasted picture as <tmp>/claude-<uid>/<project>/<session>/images/<n>.png, its tmp being
// CLAUDE_CODE_TMPDIR, else /tmp (seen on 2.1.353): the very file of that token, whatever the clipboard holds since. Found by
// the session's id, whatever the project's folder is called.
async function keptPaste($: EngineInterface, n: number) {
  const id = await $.session.id()
  if (!/^[\w-]+$/.test(id)) return undefined
  return (await output($, ['sh', '-c', 'for f in "${CLAUDE_CODE_TMPDIR:-/tmp}"/claude-"$(id -u)"/*/"$1"/images/"$2".png; do [ -f "$f" ] && { echo "$f"; break; }; done', 'sh', id, String(n)])) || undefined
}
// The file kept for that token; else, on macOS, what the clipboard or the last drop holds.
export async function nextPicture($: EngineInterface, n: number) {
  const kept = await keptPaste($, n).catch(() => undefined)
  if (kept) return kept
  if (!(await isMac($))) return undefined
  if (!queue.length || Date.now() - queuedAt > 3000) {
    const to = `${await temp($)}/paste-${Date.now()}-${n}.png`
    const r = await $.process.run(['osascript', '-l', 'JavaScript', '-e', PICTURE_READ, to])
    if (r.stdout.split('\n').includes(to)) ownPastes.add(to)
    queue = r.stdout.split('\n').filter(f => PICTURE.test(f))
    queuedAt = Date.now()
  }
  return queue.shift()
}

// Matches the strip to the [Image #n] tokens in the draft: new ones get a picture, removed ones go.
const resolving = new Set<number>()
// One lookup at a time: two at once would both find the same picture.
let looking: Promise<unknown> = Promise.resolve()
// Counts prompts sent: a lookup that ends after its prompt was sent has no strip to join.
let sent = 0
// Whether the prompt was last drawn in fullscreen: where Claude Code shows pasted pictures there, none is looked up.
let isPromptFullscreen = false
async function syncPasted($: EngineInterface, draft: string) {
  if (!(await hasDrawing($)) || drawsThumbnails(own, isPromptFullscreen, PASTED_SINCE)) return
  const tokens = [...draft.matchAll(/\[Image #(\d+)\]/g)].map(m => Number(m[1]))
  const list = await read($, pasted)
  const fresh = tokens.filter(n => !list.some(x => x.n === n) && !resolving.has(n))
  const gone = list.filter(x => !tokens.includes(x.n))
  if (!fresh.length && !gone.length) return
  fresh.forEach(n => resolving.add(n))
  const prompt = sent
  try {
    const added: Pasted[] = []
    for (const n of fresh) {
      const turn = looking.then(() => nextPicture($, n)).catch(() => undefined)
      looking = turn
      const file = await turn
      if (file && prompt !== sent) await forget($, [file])
      else if (file) {
        added.push({ n, file })
        void thumb($, file)
      }
    }
    await update($, pasted, now => (prompt === sent ? [...now.filter(x => !gone.some(g => g.n === x.n)), ...added].sort((a, b) => a.n - b.n) : now))
    const open = (await read($, preview)).tabs
    await forget($, gone.map(x => x.file).filter(f => !open.includes(f)))
  } finally {
    fresh.forEach(n => resolving.delete(n))
  }
}

// Drops what the strip held for these files: their thumbnails, and a clipboard picture's temp file.
async function forget($: EngineInterface, files: string[]) {
  for (const f of files) {
    thumbs.delete(f)
    ready.delete(f)
  }
  const own = files.filter(f => ownPastes.delete(f))
  if (own.length) await $.process.run(['rm', '-f', ...own])
}

const pattern = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The program that plays audio without a window: afplay ships with macOS, ffplay comes with ffmpeg.
const player = async ($: EngineInterface) => ((await isMac($)) ? ['afplay'] : ['ffplay', '-nodisp', '-autoexit', '-loglevel', 'quiet', '-protocol_whitelist', 'file'])
// Stops what is playing, then plays `path` unless it was the one playing (the same button stops it).
async function toggleAudio($: EngineInterface, path: string) {
  const now = await read($, playing)
  const play = await player($)
  if (now) await $.process.run(['pkill', '-f', `^${play.join(' ')} ${pattern(now)}$`])
  await update($, playing, () => (now === path ? '' : path))
  if (now === path) return
  // shortcut: process.run stops at its 10-minute cap, so longer audio ends there; a detached player is the upgrade.
  // Some builds of ffmpeg come without ffplay.
  const began = Date.now()
  void $.process.run([...play, path], { timeoutMs: 600_000 }).catch(() => (Date.now() - began < 5000 ? $.ui.toast(`Could not play it: ${play[0]} is missing`) : undefined)).then(() => update($, playing, v => (v === path ? '' : v)))
}

// A Nerd Font glyph on macOS: Ghostty, kitty and WezTerm carry it. The fonts Windows ships do not, but they have ⧉;
// those of a plain Ubuntu have neither, but ❐.
const copyIcon = async ($: EngineInterface) => ({ macos: '\u{F018F}', linux: '❐' } as Record<string, string>)[await platform($)] ?? '⧉'

// Ask for the widest dock, about half the screen: the engine caps it at 45% of the terminal.
const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Preview', focus: true, closeOnEscape: true, columns: 400 })
// Whether the preview held the keys when it was last drawn. A click on a button in a reply hands them to the prompt before
// the press runs, and the pane is drawn again only after it: so a press that finds this true gives them back.
let isPaneFocused = false
const keepKeys = ($: EngineInterface, run: () => unknown) => async () => {
  if (isPaneFocused && (await $.ui.panes()).some(p => p.id === PANE && p.isPlaced && !p.isFocused)) await openPane($)
  await run()
}

const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4]
// The zoom, and how far a larger picture is moved left (columns) and up (rows, 0 when left out).
type Zoom = { z: number; x: number; y?: number }
// What a zoom acts on: the picture's cells fitted to the pane (100%) and the room it shows in.
export type ZoomView = { fit: Shape; room: Shape }
const sizeAt = (fit: Shape, z: number) => ({ width: Math.max(1, Math.round(fit.width * z)), height: Math.max(1, Math.round(fit.height * z)) })
// An Image takes at most 255 cells each way; a larger one refuses the whole pane.
const topOf = (fit: Shape) => ZOOMS.filter(z => z <= 1 || (sizeAt(fit, z).width <= 255 && sizeAt(fit, z).height <= 255)).at(-1)!
const within = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n)))
// How far a picture zoomed to z moves: columns left, rows up.
const reach = (v: ZoomView, z: number) => {
  const size = sizeAt(v.fit, z)
  return { x: Math.max(0, size.width - v.room.width), y: Math.max(0, size.height - v.room.height) }
}
// The zoom as drawn: no larger than a picture can be, moved no further than it reaches.
export function shownZoom(v: ZoomView, at: Zoom): Required<Zoom> {
  const z = Math.min(at.z, topOf(v.fit))
  const r = reach(v, z)
  return { z, x: within(at.x, r.x), y: within(at.y ?? 0, r.y) }
}
// Zoomed to z, with the picture's point under the window's cell `point` (its middle when left out) in the middle.
function zoomTo(v: ZoomView, at: Zoom, to: number, point?: { x: number; y: number }): Required<Zoom> {
  const now = shownZoom(v, at)
  const z = Math.min(to, topOf(v.fit))
  const size = sizeAt(v.fit, now.z)
  const next = sizeAt(v.fit, z)
  // A picture narrower than its window stands in its middle; the window is as tall as the picture or the room.
  const x = (point?.x ?? v.room.width / 2) + (reach(v, now.z).x ? now.x : -Math.floor((v.room.width - size.width) / 2))
  const y = (point?.y ?? Math.min(v.room.height, size.height) / 2) + now.y
  const fx = Math.max(0, Math.min(1, x / size.width))
  const fy = Math.max(0, Math.min(1, y / size.height))
  return shownZoom(v, { z, x: fx * next.width - v.room.width / 2, y: fy * next.height - Math.min(v.room.height, next.height) / 2 })
}
const stepIn = (z: number) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z)) + 1)]!
// A zoom key's new zoom: + or = in, - out, keeping the middle of the view in the middle; 0 fits; h l and the side arrows
// move a picture wider than the pane, j k and the up and down arrows one taller than it. undefined: not a zoom key, or
// nothing to move.
export function zoomed(key: string, at: Zoom, v: ZoomView): Zoom | undefined {
  const now = shownZoom(v, at)
  const r = reach(v, now.z)
  if (key === '+' || key === '=') return zoomTo(v, now, stepIn(now.z))
  if (key === '-') return zoomTo(v, now, ZOOMS[Math.max(0, ZOOMS.indexOf(now.z) - 1)]!)
  if (key === '0') return { z: 1, x: 0, y: 0 }
  if (r.x && (key === 'h' || key === 'left')) return { ...now, x: Math.max(0, now.x - 4) }
  if (r.x && (key === 'l' || key === 'right')) return { ...now, x: Math.min(r.x, now.x + 4) }
  if (r.y && (key === 'k' || key === 'up')) return { ...now, y: Math.max(0, now.y - 2) }
  if (r.y && (key === 'j' || key === 'down')) return { ...now, y: Math.min(r.y, now.y + 2) }
  return undefined
}
// A press on the preview's picture, from where it found the zoom: a drag moves the picture by the cells moved, a click
// without a move zooms one step in, centred on the point clicked. undefined: nothing to change yet.
export function pointed(p: Pointer, from: Zoom, v: ZoomView): Zoom | undefined {
  if (p.isMoved) return shownZoom(v, { ...from, x: from.x - p.dx, y: (from.y ?? 0) - p.dy })
  return p.isUp ? zoomTo(v, from, stepIn(shownZoom(v, from).z), { x: p.x, y: p.y }) : undefined
}
// What the preview drew last, for its keys: whether its picture zooms, what it zooms in, and its zoom as drawn.
type Shown = { isZoomable: boolean; view?: ZoomView; at: Zoom; pages: number }
let zoomView: Shown = { isZoomable: false, at: { z: 1, x: 0 }, pages: 1 }
// The keys the preview names. One it has no use for here (← on a picture with no room to move, [ on a one-page PDF) is still
// taken: passed on, ← on an empty prompt opened Claude Code's background agents view. A drawn Button answers its own key.
const PANE_KEYS = new Set([...'hjkl+=-0[]/necpo123456789', 'left', 'right', 'space'])
export const paneTakes = (key: string, drawn: ReadonlySet<string>) => PANE_KEYS.has(key.toLowerCase()) && !drawn.has(key.toLowerCase())
// With text in the prompt Claude Code leaves the keys there when a click opens the preview. Until the draft changes, the
// preview's signs and arrows still act on it; letters, digits and the space are what a draft is typed with, and stay in it.
let isAsked = false
const DRAFT_KEYS = ['+', '=', '-', '0', 'left', 'right', 'up', 'down', '[', ']']
export const takesOverDraft = (key: string, { isZoomable, view, at, pages }: Shown) =>
  isZoomable && DRAFT_KEYS.includes(key) && (key === '[' || key === ']' ? pages > 1 : !!view && !!zoomed(key, at, view))
// The hotkeys of the Buttons the preview drew last.
let paneHotkeys = new Set<string>()

// A text file as the preview draws it: rows `width` cells wide, each line numbered on its first row, and the keyword's
// matches, found as written in any case, as parts holding their number. `at` picks the current match, wrapping both
// ways. A drawing holds 100,000 characters: past `budget` the rows stop.
export type Row = { n: number; parts: { text: string; hit?: number }[] }
export function textRows(text: string, width: number, query: string, at: number, budget = 96_000) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
  const gutter = String(lines.length).length + 1
  const find = query ? new RegExp(pattern(query), 'giu') : undefined
  const rows: Row[] = []
  // The line of each match, by its number.
  const lineOf: number[] = []
  let isCut = false
  for (let i = 0; i < lines.length && !isCut; i++) {
    const line = untabbed(lines[i]!)
    const hits = find ? [...line.matchAll(find)].map(m => [m.index, m.index + m[0].length, lineOf.push(i + 1) - 1] as const) : []
    let start = 0
    let n = i + 1
    for (const end of breaks(line, width)) {
      if ((budget -= end - start + gutter + 1) < 0) {
        isCut = true
        break
      }
      const parts: Row['parts'] = []
      let from = start
      for (const [s, e, k] of hits) {
        if (e <= start || s >= end) continue
        if (s > from) parts.push({ text: line.slice(from, s) })
        const to = Math.min(e, end)
        parts.push({ text: line.slice(Math.max(s, start), to), hit: k })
        from = to
      }
      if (end > from || !parts.length) parts.push({ text: line.slice(from, end) })
      rows.push({ n, parts })
      n = 0
      start = end
    }
  }
  const count = lineOf.length
  const current = count ? ((at % count) + count) % count : -1
  return { rows, gutter, isCut, count, current, line: lineOf[current] ?? 0, hitRow: rows.findIndex(r => r.parts.some(p => p.hit === current)) }
}
// Tabs as spaces to the next stop of 4, and control characters as �: the terminal would act on them.
function untabbed(line: string) {
  let out = ''
  for (const [i, part] of line.replace(/[\0-\x08\x0b-\x1f\x7f]/g, '\uFFFD').split('\t').entries()) out += (i ? ' '.repeat(4 - (out.length % 4)) : '') + part
  return out
}
// Where a line breaks into rows of `width` cells: after its last space that fits, else mid-word. Wide characters take two
// cells, marks none.
function breaks(line: string, width: number) {
  const ends: number[] = []
  let used = 0
  let at = 0
  let start = 0
  // Just after the row's last space, and the cells used up to there.
  let space = -1
  let usedThere = 0
  for (const ch of line) {
    const w = /[\p{M}\u200B-\u200F]/u.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1
    // A space that would pass the edge starts the next row itself.
    if (used && used + w > width && ch !== ' ' && space > start) {
      ends.push((start = space))
      used -= usedThere
      space = -1
    }
    if (used && used + w > width) {
      ends.push((start = at))
      used = 0
      space = -1
    }
    used += w
    at += ch.length
    if (ch === ' ') [space, usedThere] = [at, used]
  }
  ends.push(at)
  return ends
}
// Enter in the search field: a new keyword jumps to its first match, the same one to the next. The field empties itself on
// Enter, so an empty one goes on with the keyword, and with none leaves the search.
export function submitted(s: Search, path: string, value: string): Search {
  const query = value || (s.path === path ? s.query : '')
  if (!query) return { path, query: '', at: 0, isOpen: false, jump: s.jump + 1 }
  return { path, query, at: s.path === path && s.query === query ? s.at + 1 : 0, isOpen: true, jump: s.jump + 1 }
}
// The preview's text file as last read and laid out, by path and save (and width and search): each scroll step draws the
// pane again, and 400 KB read and wrapped anew took tens of milliseconds a step.
let lastText: { key: string; text: string; isFull: boolean; lines: number } | undefined
async function readText($: EngineInterface, path: string, mtime: number) {
  const key = `${path}@${mtime}`
  if (lastText?.key !== key) {
    const text = await $.fs.read(path, { length: MD_READ }).catch(() => undefined)
    if (text === undefined) return undefined
    // A read that filled its whole length stopped before the file's end.
    lastText = { key, text, isFull: new TextEncoder().encode(text).length >= MD_READ, lines: text.split('\n').length }
  }
  return lastText
}
let lastRows: { key: string; view: ReturnType<typeof textRows> } | undefined
function rowsOf(file: { key: string; text: string; lines: number }, columns: number, query: string, at: number) {
  const width = columns - 1 - String(file.lines).length - 1
  const key = `${file.key}@${width}@${query}@${at}`
  if (lastRows?.key !== key) lastRows = { key, view: textRows(file.text.slice(0, MD_CHARS), width, query, at) }
  return lastRows.view
}
// What the preview drew last, for its keys: whether its search field holds them, its matches, and the current one's line.
let isSearchFocused = false
// The field keeps what was typed in it by its key: each opening draws a new one, holding the keyword.
let field = 'find-0'
let textView = { count: 0, line: 0 }

// The person's terminal editor: $VISUAL, else $EDITOR, else nano, as words with no shell between. Those known to read
// +line open at it.
export function editorArgv(visual: string, editor: string, path: string, line: number) {
  const argv = (visual.trim() || editor.trim() || 'nano').split(/\s+/)
  const name = argv[0]!.split(/[\\/]/).pop()!.replace(/\.exe$/i, '')
  return [...argv, ...(line > 0 && /^(nano|vi|vim|nvim|emacs)$/.test(name) ? [`+${line}`] : []), path]
}
// Where each tab was left scrolled, by path: switching back finds it there, and a tab opened anew starts at its top. A
// mod's own $.ui.scroll never reaches its ui.scroll hook, so the pane is scrolled to a mark drawn at that row instead.
const tabScroll = new Map<string, number>()
let shownTab = ''
let scrollMark = { n: 0, row: 0 }
// Scrolls the preview to the current match, drawn under a new key at each jump, once it is drawn.
async function reveal($: EngineInterface) {
  return $.ui.scroll({ in: PANE, to: { key: `search-hit-${(await read($, searchAt)).jump}` }, block: 'center' })
}
// The ui.focus hook doesn't hear the plugin's own moves, so this one says where it put the keys.
async function focusOn($: EngineInterface, key: string) {
  const done = await $.ui.focus({ requestId: PANE, key })
  if (!done.deny) isSearchFocused = key === field
  return done
}
// Runs on the session's $: an editor stays open far longer than a drawing does. The preview then shows the save.
async function edit($: EngineInterface, path: string, line: number) {
  if (!isWhole(path)) return
  const env = (name: string) => output($, ['printenv', name]).catch(() => '')
  const argv = editorArgv(await env('VISUAL'), await env('EDITOR'), path, line)
  // It is refused on Windows, after remote input, and while another program holds the terminal.
  const done = await $.process.run(argv, { terminal: true }).catch((err: Error) => err)
  if (done instanceof Error) return $.ui.toast(`Could not open ${argv[0]} here: ${done.message.split('\n')[0]}. Press o to open it in its own app.`)
  if (done.exitCode === 127) return $.ui.toast(`${argv[0]} was not found. Press o to open it in its own app.`)
  const { mtimeMs } = await $.fs.stat(path)
  await update($, seen, () => mtimeMs)
}

// Turns the PDF shown by so many pages; the new one opens fitted.
async function turnPage($: EngineInterface, by: number, pages: number) {
  const now = await read($, pdfPageAt)
  if (Math.min(Math.max(1, now + by), pages) === now) return
  await update($, zoomAt, () => ({ z: 1, x: 0 }))
  await update($, pdfPageAt, n => Math.min(Math.max(1, n + by), pages))
}

// Opens a file in the preview pane: a new tab, or the one that holds it already.
async function openPreview($: EngineInterface, path: string) {
  if (!isWhole(path)) return
  await update($, preview, p => {
    const at = p.tabs.indexOf(path)
    return at >= 0 ? { ...p, active: at } : { ...p, tabs: [...p.tabs, path], active: p.tabs.length }
  })
  await update($, pdfPageAt, () => 1)
  await update($, zoomAt, () => ({ z: 1, x: 0 }))
  isAsked = true
  await openPane($)
}

// A ```mermaid fence drawn in box-drawing lines by beautiful-mermaid; '' where it can't be drawn whole.
// Newer syntax beautiful-mermaid doesn't read, as the older syntax it does: `A@{ shape: cyl, label: "x" }` is `A[("x")]`,
// an edge id (`A e1@--> B`) and its animation lines are dropped, a sequence participant's `@{ "type": ... }` is a shape.
const SHAPES: Record<string, [string, string]> = {
  rect: ['[', ']'], rectangle: ['[', ']'], proc: ['[', ']'], process: ['[', ']'], rounded: ['(', ')'], event: ['(', ')'],
  stadium: ['([', '])'], terminal: ['([', '])'], subproc: ['[[', ']]'], subroutine: ['[[', ']]'], 'fr-rect': ['[[', ']]'],
  cyl: ['[(', ')]'], cylinder: ['[(', ')]'], db: ['[(', ')]'], database: ['[(', ')]'], circle: ['((', '))'], circ: ['((', '))'],
  diamond: ['{', '}'], decision: ['{', '}'], question: ['{', '}'], hex: ['{{', '}}'], hexagon: ['{{', '}}'], prepare: ['{{', '}}'],
  'lean-r': ['[/', '/]'], 'lean-right': ['[/', '/]'], 'in-out': ['[/', '/]'], 'lean-l': ['[\\', '\\]'], 'lean-left': ['[\\', '\\]'],
  'out-in': ['[\\', '\\]'], 'trap-b': ['[/', '\\]'], 'trap-bottom': ['[/', '\\]'], priority: ['[/', '\\]'],
  'trap-t': ['[\\', '/]'], 'trap-top': ['[\\', '/]'], manual: ['[\\', '/]'], 'dbl-circ': ['(((', ')))'], 'double-circle': ['(((', ')))'],
  odd: ['>', ']'],
}
const KEYS = /(?:"(\w+)"|(\w+))\s*:\s*(?:"([^"]*)"|([\w-]+))/g
// The keys of `{ shape: cyl, "label": "x" }`; undefined where something else is in it.
const keys = (inner: string) => inner.replace(KEYS, '').replace(/[\s,]/g, '') ? undefined : new Map([...inner.matchAll(KEYS)].map(m => [m[1] ?? m[2]!, m[3] ?? m[4]!]))
function modern(source: string) {
  if (/^(graph|flowchart)\b/.test(source)) {
    return source.split('\n').filter(l => !/^\s*\w+@\{\s*(?:animate|animation|curve|step)\b[^}]*\}\s*$/.test(l)).join('\n')
      .replace(/(\w+)@\{([^{}]*)\}/g, (all, id: string, inner: string) => {
        const k = keys(inner), shape = k?.get('shape')
        // A shape it has no outline for is a box: the label is the text.
        const pair = shape === undefined ? undefined : SHAPES[shape] ?? ['[', ']']
        return pair && [...k!.keys()].every(x => x === 'shape' || x === 'label') ? `${id}${pair[0]}"${k!.get('label') ?? id}"${pair[1]}` : all
      })
      .replace(/(?<=\s)\w+@(?=--|==|-\.)/g, '')
      // An invisible link only sets the layout: its two ends are nodes with nothing between them.
      .replace(/[ \t]*~~~[ \t]*/g, '\n')
  }
  if (/^sequenceDiagram\b/.test(source)) {
    return source.replace(/^(\s*(?:participant|actor)\s+\w+)@\{([^{}]*)\}(\s+as\s+\S.*)?$/gm, (all, head: string, inner: string, as?: string) => {
      const k = keys(inner)
      if (!k || ![...k.keys()].every(x => x === 'type' || x === 'alias') || (as && k.has('alias'))) return all
      return head + (as ?? (k.has('alias') ? ` as ${k.get('alias')}` : ''))
    })
  }
  return source
}

// Words of the source that are syntax, not text in the drawing.
const SYNTAX = /^(graph|flowchart|subgraph|end|direction|TB|TD|BT|RL|LR|stateDiagram|v2|state|sequenceDiagram|participant|actor|as|Note|note|over|left|right|of|loop|alt|else|opt|par|and|rect|activate|deactivate|autonumber|classDiagram|class|erDiagram)$/
const WORD = /[\p{L}\p{N}_]+/gu
// Characters not one cell wide: East Asian wide and fullwidth, emoji, flags, combining and zero-width marks.
const WIDE = /[\p{Extended_Pictographic}\p{M}\u{1F1E6}-\u{1F1FF}\u200B-\u200F\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6\u{20000}-\u{3FFFD}]/u
// shortcut: kept for the session, a few hundred bytes a diagram; cap it if sessions hold thousands.
const diagrams = new Map<string, string>()
// `room` only sizes a gantt, in steps of 10 so that a resize doesn't fill the cache.
export function diagram(raw: string, room = 80) {
  const key = /gantt/.test(raw) ? `${Math.floor(room / 10)}\n${raw}` : raw
  let art = diagrams.get(key)
  if (art !== undefined) return art
  // Frontmatter and %%{init}%% directives carry settings, not text, but for a `title:`, which heads the drawing.
  let source = raw.replace(/\r/g, '').replace(/%%\{[\s\S]*?\}%%[ \t]*/g, '')
  let title = ''
  const front = /^\s*---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(source)
  if (front) {
    source = source.slice(front[0].length)
    const t = /^title:[ \t]*(.*?)[ \t]*$/m.exec(front[1]!)?.[1] ?? ''
    title = (/^(["'])(.*)\1$/.exec(t)?.[2] ?? t).trim()
    // A title in the diagram wins over this one.
    if (!/^\s*(graph|flowchart|stateDiagram|classDiagram|erDiagram|sequenceDiagram)/.test(source) && /^[ \t]*title[ \t]+\S/m.test(source)) title = ''
  }
  // Read aloud, not drawn.
  source = source.replace(/^[ \t]*accDescr[ \t]*\{[^}]*\}[ \t]*$/gm, '').replace(/^[ \t]*acc(?:Title|Descr)[ \t]*:.*$/gm, '').replace(/^(\s*%%[^\n]*\n)*\s*/, '')
  // Only a gitGraph names its first branch from a setting; the drawing would say `main`.
  if (/mainBranchName/.test(raw) && /^gitGraph\b/.test(source)) { diagrams.set(key, ''); return '' }
  art = ''
  // It counts each character as one cell, so one of these would push its box out of line.
  const isWide = WIDE.test(source + title)
  // The types it doesn't draw: charts.ts draws seven of them, and gives '' where one can't be read whole.
  const own = isWide ? undefined : chart(source, Math.floor(room / 10) * 10)
  if (own !== undefined) art = own
  else if (!isWide) try {
    // Drawn while the row is drawn, and its time grows fast with size: 150 edges took near a second, wider than any
    // screen. Past this it shows as its source.
    if (source.length > 4096 || (source.match(/--|==|-\.|->/g)?.length ?? 0) > 80) throw new Error('too big to draw')
    // A state diagram allows a comment after a line.
    if (/^stateDiagram/.test(source)) source = source.replace(/[ \t]+%%.*$/gm, '')
    // Its parser reads `A-->B` as one node `A--` and drops B: a space before the arrow, outside any label, keeps them apart.
    // A class or ER relation has `o--`, `}o--o{`: there that space would break it.
    const norm = modern(source)
    const spaced = /^(classDiagram|erDiagram)/.test(source) ? norm : norm.replace(/("[^"]*"|\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|\|[^|]*\|)|(\w)(?=--|-\.)/g, (_, label, c) => label ?? `${c} `)
    art = renderMermaidASCII(spaced, { colorMode: 'none', paddingY: 1 }).split('\n').map(l => l.trimEnd()).join('\n')
    // A chart shows its numbers by position and has no room for the y axis title: the line above has it.
    const isChart = /^xychart/.test(source)
    const yTitle = isChart ? /^[ \t]*y-axis[ \t]+(?:"([^"]*)"|([^\s\d]\S*))/m.exec(source) : null
    if (yTitle) art = `↑ ${yTitle[1] ?? yTitle[2]}\n${art}`
    // It drops other things it can't read without a fault, so each word of the source must be in the drawing. Not drawn
    // as written: the header, styling lines, tags, ids that have a label and aliases.
    let body = norm.split('\n').slice(1).filter(l => !/^\s*(%%|style|classDef|class |linkStyle|click)/.test(l)).join('\n').replace(/<[^>]*>|:::\w+/g, ' ')
    // The `o` of `o--` and `--o` is an arrowhead.
    body = body.replace(/(?<![\w])o--|--o(?![\w])/g, ' -- ')
    if (isChart) body = body.replace(/^[ \t]*y-axis\b.*$/gm, '').replace(/\b\d+(?:\.\d+)?\b|\b(?:title|x-axis|bar|line|horizontal)\b/g, ' ')
    const named = new Set([...(body.match(/\w+(?:-\w+)*(?=\s*(\[|\(|\{|>[^>]))/g) ?? []), ...[...body.matchAll(/\b(?:participant|actor)\s+(\S+)\s+as\b/g)].map(m => m[1]!)])
    const drawn = new Set(art.match(WORD))
    if (body.replace(/\w+(?:-\w+)*/g, w => (named.has(w) ? ' ' : w)).match(WORD)?.some(w => !SYNTAX.test(w) && !drawn.has(w))) art = ''
  } catch {
    art = ''
  }
  if (art && title) art = `${title}\n\n${art}`
  diagrams.set(key, art)
  return art
}

// The languages Claude Code highlights (highlight.js ids and aliases, measured on 2.1.352). Over code in any other it
// puts a line with the language, which the frame's label would repeat.
// shortcut: a list, since nothing tells a plugin which languages it highlights; measure again if a fence shows its language twice.
const HIGHLIGHTED = new Set(`
abnf accesslog actionscript ada ado adoc ahk angelscript apache apacheconf applescript arcade arduino arm armasm as
asc asciidoc aspectj atom autohotkey autoit avrasm awk axapta bash basic bat bf bind bnf brainfuck c c# c++ cal
capnp capnproto cc ceylon cjs clean clj clojure clojure-repl cls cmake cmake.in cmd coffee coffeescript console coq
cos cpp cr craftcms crm crmsh crystal cs csharp cson csp css cts cxx d dart dcl delphi dfm diff django dns do docker
dockerfile dos dpr dsconfig dst dts dust ebnf edn elixir elm erb erl erlang erlang-repl ex excel exs f# f90 f95
feature fix flix fortran fs fsharp gams gauss gcode gemspec gherkin glsl gms go golang golo gql gradle graph graphql
groovy gss gyp h h++ haml handlebars haskell haxe hbs hh hpp hs hsp html html.handlebars html.hbs htmlbars http
https hx hxx hy hylang i7 iced icl inform7 ini ino instances ipython irb irpf90 java javascript jboss-cli jinja
jldoctest js json jsonc jsp jsx julia julia-repl k kdb kotlin kt kts lasso lassoscript latex ldif leaf less lisp
livecodeserver livescript llvm ls lsl lua m mak make makefile markdown matlab md mel mercury mikrotik mips mipsasm
mizar mjs mk mkd mkdown ml mm mojolicious monkey moo moon moonscript mts n1ql nc nestedtext nginx nginxconf nim nix
nixos node-repl nsis nt obj-c obj-c++ objc objective-c++ objectivec ocaml openscad osascript oxygene p21 parser3 pas
pascal patch pb pbi pcmk pde perl pf pf.conf pgsql php php-template pl plaintext plist pluto pm podspec pony
postgres postgresql powershell pp processing profile prolog properties proto protobuf ps ps1 puppet purebasic pwsh
py pycon python python-repl q qml qt r rb re reasonml rib roboconf routeros rs rsl rss ruby ruleslanguage rust sas
scad scala scheme sci scilab scm scss sh shell shellsession smali smalltalk sml sql st stan stanfuncs stata step
step21 stp styl stylus subunit sv svg svh swift taggerscript tao tap tcl tex text thor thrift tk toml tp ts tsx twig
txt typescript v vala vb vbnet vbs vbscript vbscript-html verilog vhdl vim wasm wildfly-cli wren wsf x++ x86asm
xhtml xjb xl xls xlsx xml xpath xq xqm xquery xsd xsl yaml yml zep zephir zone zsh
`.split(/\s+/))

// Code in a frame as wide as its longest line: the language on the top line, the copy icon on the right line beside the
// first row of code. Neither takes room from the code. A press puts the code alone on the clipboard.
// Both are moved onto the line with a negative margin, not position: absolute: an absolute Box half scrolled out of view
// sticks to the top row of the screen and covers what is there. What comes later is drawn on top, hence column-reverse.
function framed($: EngineInterface, ui: ReturnType<EngineInterface['ui']['resolve']>, surface: RenderSurface, source: string, language: string | undefined, key: string, id: string, isDone: boolean, code: JSX.Element, icon: string, room: number) {
  const { Box, Button, Text } = ui
  // A diagram where it fits: the frame and the copy icon take 7 columns.
  const art = language?.toLowerCase() === 'mermaid' ? diagram(source, room) : ''
  const isDrawn = !!art && Math.max(...art.split('\n').map(l => l.length)) + 7 <= room
  return (
    <Box key={`${key}-row`} flexDirection="column-reverse" alignSelf="flex-start">
      <Box flexDirection="row">
        <Box borderStyle="round" borderColor={C.frame} paddingX={2} paddingY={1} flexDirection="column">
          {/* Room for the language over tiny code; the engine refuses minWidth on a Box that holds its own drawing. */}
          {language && <Box width={language.length} height={0} />}
          {art && !isDrawn && <Text dimColor>too wide to draw here; source shown</Text>}
          {isDrawn ? <Text>{art}</Text> : language && !HIGHLIGHTED.has(language.toLowerCase()) ? <Text>{source}</Text> : code}
        </Box>
        {/* A space each side pads the box the pointer highlights, and gives the wide glyph its second cell. */}
        <Box marginTop={2} marginLeft={-2} flexShrink={0} width={3}>
          <Button key={key} plain label="copy" onPress={keepKeys($, async () => {
            const { isCopied } = await $.ui.copy({ text: source, surface })
            if (!isCopied) return $.ui.toast('Could not copy the code')
            await tick($, id)
          })}>
            {isDone ? <Text color={C.done}> ✓ </Text> : <Text dimColor>{` ${icon} `}</Text>}
          </Button>
        </Box>
      </Box>
      {language && <Box marginBottom={-1} marginLeft={2} marginRight={4} height={1}><Text dimColor>{` ${language} `}</Text></Box>}
    </Box>
  )
}

// A file of more pieces than this is drawn by Claude Code whole.
const MANY = 600
// A Markdown file as a page `columns` wide. Claude Code's Markdown draws every run of text, so bold, code and links look
// as they do in a reply.
function page($: EngineInterface, ui: ReturnType<EngineInterface['ui']['resolve']>, surface: RenderSurface, text: string, path: string, columns: number, done: string, icon: string) {
  const { Box, Text, Markdown } = ui
  const dir = path.slice(0, path.lastIndexOf('/'))
  // The pane keeps a column for its scroll mark.
  const room = columns - 1
  // A drawing holds 100,000 characters: the lines drawn across the page get what the text leaves.
  let spare = Math.min(20_000, 96_000 - text.length)
  const across = (wide = room, isFaint = false) => ((spare -= wide) > 0 ? <Text color={isFaint ? 'subtle' : C.frame}>{'─'.repeat(wide)}</Text> : undefined)
  // It also holds 20,000 elements, and scrolls slower the more there are: past these many cells a table is plain text.
  let cells = 600
  // Every file link opens in the preview; the rest, as web links, are Claude Code's to open.
  const prose = (md: string, key: string, isDim = false) => {
    const text = linkable(beside(md, dir))
    return <Markdown key={key} dimColor={isDim} text={text} pressableLinks={fileHrefs(text)} onLinkPress={link => (link.href.startsWith('file://') ? openPreview($, toPath(link.href)) : undefined)} />
  }
  // A cell that starts as a list or a heading would be drawn as one.
  const cell = (md: string) => md.replace(/^([-+*#>])(?=\s)/, '\\$1').replace(/^(\d+)([.)])(?=\s)/, '$1\\$2')
  // Most cells hold plain words, bold and code: one Text each, far lighter to scroll than a Markdown.
  const words = (md: string, key: string) => (isSimple(md) && !/https?:|~~|&\w+;/.test(md)
    ? <Text>{spans(md).map(s => (s.kind === 'bold' ? <Text bold color={C.bold}>{s.text}</Text> : s.kind === 'code' ? <Text color={C.code}>{s.text}</Text> : s.text))}</Text>
    : prose(cell(md), key))
  const draw = (p: Piece, i: number) => {
    if (p.kind === 'heading') {
      const title = <Text bold color={p.level === 1 ? C.link : p.level === 2 ? C.code : undefined}>{p.text}</Text>
      return p.level === 1 ? <Box flexDirection="column">{title}{across()}</Box> : title
    }
    if (p.kind === 'rule') return across()
    if (p.kind === 'fence') {
      const m = /^[`~]+\s*(\S*)[^\n]*\n([\s\S]*?)\n?[`~]+$/.exec(p.text)
      const id = `md-code-${i}`
      return framed($, ui, surface, m?.[2] ?? p.text, m?.[1] || undefined, id, id, done === id, <Markdown text={p.text} />, icon, room)
    }
    if (p.kind === 'check') return (
      <Box flexDirection="row" marginLeft={p.indent}>
        <Box width={2} flexShrink={0}><Text color={p.isDone ? C.done : undefined}>{p.isDone ? '☑' : '☐'}</Text></Box>
        <Box flexShrink={1}>{prose(p.text, `md-${i}`, p.isDone)}</Box>
      </Box>
    )
    if (p.kind === 'table') {
      const widths = columnsOf(p.head, p.rows, room)
      const wide = widths && widths.reduce((n, w) => n + w + 2, -2)
      const isLong = (cells -= p.rows.length * p.head.length) < 0
      if (isLong) return widths
        ? <Box flexDirection="column"><Text bold>{flat([p.head], widths)}</Text>{across(wide)}<Text>{flat(p.rows, widths)}</Text></Box>
        : <Text>{p.rows.map(row => row.map((c, at) => `${p.head[at]}: ${c}`).join('\n')).join('\n\n')}</Text>
      // Too many columns for the page: each row becomes a list of its own, every value under its column's name.
      if (!widths) return (
        <Box flexDirection="column">
          {p.rows.map((row, r) => (
            <Box flexDirection="column" marginTop={r ? 1 : 0}>
              {row.map((c, at) => c && prose(p.head[at] ? `**${p.head[at]!.replace(/\*\*/g, '')}:** ${c}` : c, `md-${i}-${r}-${at}`))}
            </Box>
          ))}
        </Box>
      )
      const isTall = p.rows.some(row => row.some((c, at) => c.length > widths[at]!))
      return (
        <Box flexDirection="column">
          <Box flexDirection="row">{p.head.map((name, at) => <Box width={widths[at]!} flexShrink={0} marginRight={at < widths.length - 1 ? 2 : 0}><Text bold>{name.replace(/\*\*|`/g, '') || ' '}</Text></Box>)}</Box>
          {across(wide)}
          {p.rows.map((row, r) => (
            <Box flexDirection="column">
              {/* Rows of several lines are told apart by a faint line. */}
              {r > 0 && isTall && (across(wide, true) ?? <Text> </Text>)}
              <Box flexDirection="row">
                {row.map((c, at) => <Box width={widths[at]!} flexShrink={0} marginRight={at < widths.length - 1 ? 2 : 0}>{c ? words(c, `md-${i}-${r}-${at}`) : <Text> </Text>}</Box>)}
              </Box>
            </Box>
          ))}
        </Box>
      )
    }
    const parts = spread(p.text, room)
    return <Box flexDirection="column" marginLeft={p.indent}>{parts.map((t, at) => <Box marginTop={at ? 1 : 0}>{prose(t, `md-${i}-${at}`)}</Box>)}</Box>
  }
  const all = pieces(text)
  if (all.length > MANY) return <Box flexDirection="column" paddingTop={1}>{prose(text, 'md-whole')}</Box>
  return (
    <Box flexDirection="column" paddingTop={1}>
      {all.map((p, i) => <Box flexDirection="column" marginTop={!i ? 0 : p.kind === 'heading' && p.level <= 2 ? 2 : p.gap || all[i - 1]!.kind === 'heading' ? 1 : 0}>{draw(p, i)}</Box>)}
    </Box>
  )
}

// Sending a picture to the terminal holds the screen up, so a reply passing by in a scroll keeps only its pictures' places,
// and gets them once the transcript has been still for STILL ms with the reply on screen.
const STILL = 100
const onScreen = new Map<string, string>()
const waiting = new Set<string>()
const shown = new Set<string>()
const looked = new Set<string>()
let movedAt = 0
// Inside tmux Claude Code writes every cell of a picture again at each step of a scroll, which held a wall of pictures at
// 5 to 14 frames a second (2.1.357). So once a reply moves FAST rows within 200 ms the pictures fold away in their places
// until the transcript is still: folded, one stays loaded and nothing is sent again. In a slower scroll they stay in view.
const FAST = 6
let isFast = false
let strides: { id: string; at: number; rows: number }[] = []
async function stillness($: EngineInterface) {
  for (let left = STILL; left > 0; left = movedAt + STILL - Date.now()) await $.clock.sleep(left)
}
// Puts the files into a drawn reply's empty places without drawing the reply again, which would make the transcript jump.
// The drawing is on screen a moment after it is answered, so a refusal is tried again.
// Once while the reply is on screen: the terminal opens and decodes the file at each swap, and a swap at every step of a
// scroll sent 12 pictures 320 times in 1.2 seconds. By reply, the files and the window they were put in.
const swapped = new Map<string, string>()
async function swapIn($: EngineInterface, id: string, pictures: (Picture | undefined)[]) {
  await Promise.all(pictures.map(async (p, i) => {
    if (!p?.file) return
    for (let turn = 0; turn < 8 && onScreen.has(id); turn++) {
      const done = await $.ui.blit({ requestId: id, key: `view-${i}`, source: { file: p.file, format: 'png' } })
      if (!('deny' in done)) return
      await $.clock.sleep(25)
    }
    swapped.delete(id)
  }))
}
async function showPictures($: EngineInterface, id: string, paths: string[], budget: number) {
  if (waiting.has(id)) return
  waiting.add(id)
  try {
    if (paths.some(f => !shapes.has(f))) {
      await measure($, paths)
      await update($, loaded, n => n + 1)
    }
    await stillness($)
    if (!onScreen.has(id)) return
    await Promise.all(paths.map(path => toPng($, path, budget, INLINE).catch(() => undefined)))
    if (Date.now() - movedAt < STILL) await stillness($)
    if (!onScreen.has(id)) return
    isFast = false
    shown.add(id)
    // Before the drawing it asks for: one that finds the chat moving again asks anew.
    waiting.delete(id)
    await update($, loaded, n => n + 1)
  } finally {
    waiting.delete(id)
  }
}

// The replies drawn last just outside the screen: the next ones a scroll shows. Their pictures are converted in the pause
// before it, one at a time.
const near = new Map<string, { paths: string[]; budget: number }>()
const NEAR = 4
let isWarming = false
async function warm($: EngineInterface) {
  if (isWarming) return
  isWarming = true
  try {
    await stillness($)
    for (const [id, { paths, budget }] of [...near].reverse()) {
      near.delete(id)
      for (const path of paths) await toPng($, path, budget, INLINE).catch(() => undefined)
      if (Date.now() - movedAt < STILL) return
    }
  } finally {
    isWarming = false
  }
}

// While the person drags the pane's edge, each step would send the picture again and hold the screen up: its place stays
// empty, and it is fitted once the edge has been still for a moment. (Fitting on release would be better, but no event
// says when the edge is let go.)
const EDGE_STILL = 250
let paneSize = ''
let fittedSize = ''
let resizedAt = 0
let isSettling = false
let held: { path: string; size: string; picture: Picture } | undefined
async function settlePane($: EngineInterface) {
  if (isSettling) return
  isSettling = true
  try {
    for (let left = EDGE_STILL; left > 0; left = resizedAt + EDGE_STILL - Date.now()) await $.clock.sleep(left)
    fittedSize = paneSize
    await update($, loaded, n => n + 1)
  } finally {
    isSettling = false
  }
}
// The lines that items of these widths take where they wrap.
export function wrapped(widths: number[], columns: number) {
  let lines = 1
  let used = 0
  for (const w of widths) {
    if (used && used + w > columns) {
      lines++
      used = 0
    }
    used += w
  }
  return lines
}

// Claude Code draws a picture Claude reads as a thumbnail under the Read row: the last 3 of a row, a row being the reads and
// searches between two texts or other tools (measured on 2.1.352). By the text of each reply that shows pictures, those it
// drew in that reply's turn before it. Fed the session's messages in order, in as many parts as it takes.
type Said = { role: string; text: string; toolUses?: readonly { tool: string; input: Readonly<Record<string, unknown>>; isError?: true }[]; toolResults?: readonly unknown[] }
const READ_SHOWN = /\.(png|jpe?g|gif|webp)$/i
export function thumbsAbove() {
  const byReply = new Map<string, string[]>()
  let drawn: string[] = []
  let row: string[] = []
  const end = () => {
    drawn.push(...row.slice(-3))
    row = []
  }
  const add = (said: readonly Said[]) => {
    for (const m of said) {
      // The person's own prompt starts a turn; a tool's answer goes on with it.
      if (m.role === 'user') {
        if (!m.toolResults?.length) [drawn, row] = [[], []]
        continue
      }
      if (m.text) {
        if (PICTURES.test(m.text)) byReply.set(m.text, [...drawn, ...row.slice(-3)])
        end()
      }
      for (const use of m.toolUses ?? []) {
        const path = use.input.file_path
        if (use.tool === 'Read' && !use.isError && typeof path === 'string' && READ_SHOWN.test(path)) row.push(path)
        else if (!['Read', 'Grep', 'Glob'].includes(use.tool)) end()
      }
    }
  }
  return { add, byReply }
}
// The session read so far and its last row: the next read goes on from there, one at a time. A resume reads it whole, so
// nothing needs keeping with the conversation.
let above = thumbsAbove()
let lastRow: string | undefined
let reading: Promise<unknown> = Promise.resolve()
async function readOn($: EngineInterface, text: string) {
  if (above.byReply.has(text)) return
  let said = lastRow ? await $.session.messages({ after: lastRow }) : undefined
  // A rewind takes the last row read away: read it all again.
  if (!said || 'deny' in said) {
    above = thumbsAbove()
    said = await $.session.messages({ last: 4096 })
  }
  if ('deny' in said) return
  above.add(said)
  lastRow = said.at(-1)?.uuid ?? lastRow
}
async function drawnAbove($: EngineInterface, text: string) {
  if (!above.byReply.has(text)) await (reading = reading.then(() => readOn($, text)).catch(() => undefined))
  return above.byReply.get(text) ?? []
}

// What the preview draws beyond Markdown, where pictures can be drawn.
const isMedia = (path: string) => PICTURE.test(path) || VIDEO.test(path) || AUDIO.test(path) || PDF.test(path)
// The file links of a linkable text a click opens in the preview: those it draws. Any other is Claude Code's own, which
// shows a source file beside the chat with its line numbers.
const fileHrefs = (text: string) => [...text.matchAll(new RegExp(String.raw`\]\((file:\/\/${TARGET})\)`, 'g'))].map(m => m[1]!)
export const pressable = (text: string, hasPictures: boolean) =>
  fileHrefs(text).filter(href => MARKDOWN.test(toPath(href)) || MERMAID.test(toPath(href)) || (hasPictures && isMedia(toPath(href))))

// The files of a SendUserFile call, from the model: only whole paths of files that exist, a relative one taken from the
// session's folder.
async function sentPaths($: EngineInterface, files: unknown[]) {
  const named = files.filter((f): f is string => typeof f === 'string')
  const isAbsolute = (f: string) => /^(\/|[A-Za-z]:[\\/])/.test(f)
  const cwd = named.some(f => !isAbsolute(f)) ? await $.session.cwd().catch(() => '') : ''
  const paths = named.flatMap(f => (isAbsolute(f) ? [slashed(f)] : cwd ? [slashed(`${cwd}/${f}`)] : [])).filter(isWhole)
  return (await Promise.all(paths.map(async f => ((await $.fs.exists(f).catch(() => false)) ? f : '')))).filter(Boolean)
}
// Files as a reply would show them: pictures, video and audio in place, the rest as links.
function asReply(paths: string[]) {
  return paths.map(f => `${PICTURE.test(f) || VIDEO.test(f) || AUDIO.test(f) ? '!' : ''}[${f.split('/').pop()!.replace(/[[\]]/g, '')}](${fileHref(f)})`).join('\n\n')
}
// A name cut in its middle to `width` characters, so it stays on one line.
const middle = (s: string, width: number) => (s.length <= width ? s : `${s.slice(0, Math.ceil((width - 1) / 2))}…${s.slice(s.length - Math.floor((width - 1) / 2))}`)
// A size as Claude Code writes it in its list of sent files.
export const bytes = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`)

// A reply with pictures, audio or links to local files; undefined leaves it to Claude Code.
// `sizes` puts a dim size beside a file's name, for the files of a SendUserFile call.
async function drawReply($: EngineInterface, e: RenderInputOf<'AssistantMessage', 'terminal'>, sizes?: Map<string, string>) {
  const hasPictures = await hasDrawing($)
  const all = blocks(e.props.text, C === PALETTES.theme)
  const svgs = hasPictures ? all.flatMap(p => (p.kind === 'image' && SVG.test(p.path) ? [p.path] : [])) : []
  const drawnSvgs = new Set(await Promise.all(svgs.map(async f => ((await drawsSvg($, f)) ? f : ''))))
  const plays = hasPictures && all.some(p => p.kind === 'image' && isPlayed(p.path)) && (await read($, hasFfmpeg))
  // A picture Claude Code drew under its Read row in this reply's turn is a link here, not drawn a second time.
  const shownAbove = drawsThumbnails(own, !!e.viewport?.isFullscreen, READ_SINCE) && PICTURES.test(e.props.text) ? await drawnAbove($, e.props.text) : []
  const parts = all.map(p =>
    p.kind === 'image' && (!(hasPictures && (!SVG.test(p.path) || drawnSvgs.has(p.path)) && (!isPlayed(p.path) || plays)) || shownAbove.includes(p.path)) ? { kind: 'markdown' as const, text: `[${p.alt || p.path.split('/').pop()}](${fileHref(p.path)})` } : p)
  if (parts.every(p => p.kind === 'markdown' && !hasLocal(p.text))) return undefined
  const ui = $.ui.resolve(e)
  const { Box, Text, Markdown, Button, Image } = ui
  // Each call here delays the row's first drawing, so only what this reply shows is asked for.
  const hasCode = parts.some(p => p.kind === 'markdown' && p.text.startsWith('```'))
  const done = hasCode ? await read($, copied) : ''
  const icon = hasCode ? await copyIcon($) : ''
  const nowPlaying = parts.some(p => p.kind === 'image' && AUDIO.test(p.path)) ? await read($, playing) : ''
  const isThumb = (p?: Block) => p?.kind === 'image' && !AUDIO.test(p.path) && !VIDEO.test(p.path)
  const width = Math.max(20, (e.viewport?.columns ?? 80) - 6)
  // A picture is never taller than the screen, less the prompt below it.
  const tall = Math.max(7, (e.viewport?.rows ?? 40) - 8)
  const fence = (text: string, key: string) => {
    const m = /^(`{3,})([^`\s]*)[^\n]*\n?([\s\S]*?)\n?\1`*[ \t]*$/.exec(text)
    const source = m?.[3] ?? text
    const id = `${e.requestId}:${key}`
    // Markdown, not Code: it is the renderer of Claude Code's own replies, so the highlighting is the same.
    return framed($, ui, e.surface, source, m?.[2] || undefined, key, id, done === id, <Markdown text={text} />, icon, (e.viewport?.columns ?? 80) - 2)
  }
  const line = (s: Span[]) => (
    <Text>
      {s.map(p => (p.kind === 'bold' ? <Text bold color={C.bold}>{p.text}</Text> : p.kind === 'code' ? <Text color={C.code}>{p.text}</Text> : p.text))}
    </Text>
  )
  // Inline pictures: a click on one or on its file name opens it in the preview pane.
  // Share the tree's 2 MiB among the reply's pictures, with a little room for everything else.
  const budget = Math.floor(WHOLE / Math.max(1, parts.filter(p => p.kind === 'image').length))
  const paths = parts.flatMap(p => (p.kind === 'image' ? [p.path] : []))
  await Promise.all(paths.map(async f => {
    // Once a reply, not once a drawing: a newer reply may show the same file, saved again.
    const seenAs = `${e.requestId}:${f}`
    if (!looked.has(seenAs) || !stamps.has(f)) {
      await look($, f)
      if (stamps.has(f)) looked.add(seenAs)
    }
    if (/\.png$/i.test(f) && !shapes.has(f)) await peek($, f).catch(() => undefined)
  }))
  const isReady = paths.every(f => finished.has(keyOf(f, budget, INLINE)) || (shapes.has(f) && !shapes.get(f)))
  // Off the fullscreen layout a row scrolled away is never drawn again, so it is drawn whole at once.
  const swaps = isDirect && !!e.viewport?.isFullscreen
  const isShown = !e.viewport?.isFullscreen || (isReady && (isDirect || shown.has(e.requestId)))
  const isFolded = isFast && !isDirect && !!e.viewport?.isFullscreen
  if (paths.length && (!isShown || isFolded)) {
    if (e.props.onScreen) {
      await read($, loaded)
      void ask($, { kind: 'show', id: e.requestId, paths, budget }).catch(() => undefined)
    } else if (!isReady) {
      near.delete(e.requestId)
      near.set(e.requestId, { paths, budget })
      for (const old of [...near.keys()].slice(0, -NEAR)) near.delete(old)
      void ask($, { kind: 'warm' }).catch(() => undefined)
    }
  }
  const pictures = await Promise.all(parts.map(async (p): Promise<Picture | undefined> => {
    if (p.kind !== 'image') return undefined
    if (isShown && !swaps) return ask($, { kind: 'png', path: p.path, budget, box: INLINE }).catch(() => undefined)
    // One that could not be converted would stay an empty place: its link instead.
    const key = keyOf(p.path, budget, INLINE)
    if (finished.has(key) && !finished.get(key)) return undefined
    // Not a PNG and not measured yet, as in a new reply: most are near 16:9.
    const shape = shapes.has(p.path) ? shapes.get(p.path) : { width: 16, height: 9 }
    return shape && { png: '', ...shape }
  }))
  if (swaps && isReady && e.props.onScreen) {
    const files = parts.map(p => (p.kind === 'image' ? finished.get(keyOf(p.path, budget, INLINE)) : undefined))
    const put = [e.viewport?.columns, e.viewport?.rows, ...files.map(p => p?.file)].join()
    if (swapped.get(e.requestId) !== put) {
      swapped.set(e.requestId, put)
      void ask($, { kind: 'swap', id: e.requestId, pictures: files }).catch(() => swapped.delete(e.requestId))
    }
  }
  // The empty place holds a clear picture, not nothing: another kind of element in its stead makes the transcript jump.
  // Folded, it costs a scroll nothing. A file is swapped into its picture as drawn, so that one is never folded.
  const drawn = (picture: Picture, columns: number, rows: number, alt: string, i: number) =>
    <Box key={`place-${i}`} width={columns} height={rows}>
      <Box key={`fold-${i}`} width={columns} height={isFolded || (!isDirect && !picture.png) ? 0 : rows} overflow="hidden">
        <Image key={`view-${i}`} source={sourceOf(picture)} columns={columns} rows={rows} alt={alt} />
      </Box>
    </Box>
  const image = (p: Extract<Block, { kind: 'image' }>, i: number) => {
    const picture = pictures[i]
    if (!picture) return <Text dimColor>{p.alt || p.path} ({p.path})</Text>
    if (AUDIO.test(p.path)) {
      // An audio card: play/pause, the name and length, and its waveform.
      const isPlaying = nowPlaying === p.path
      const file = p.path.split('/').pop()!
      // Wide enough for the whole name on one line (one space in, as the button's label), within the reply.
      const card = Math.min(width, Math.max(60, file.length + 5))
      return (
        <Box borderStyle="round" borderColor={C.frame} paddingX={1} flexDirection="column" width={card}>
          <Box key={`audio-${i}-row`} flexDirection="row">
            <Button key={`audio-${i}`} plain onPress={keepKeys($, () => toggleAudio($, p.path))}>
              <Text color={isPlaying ? C.done : C.link}>{isPlaying ? ' ■ Stop ' : ' ▶ Play '}</Text>
            </Button>
            <Text> {p.alt || p.path.split('/').pop()}</Text>
            <Text dimColor>{lengths.get(p.path) ? ` · ${lengths.get(p.path)}` : ''}</Text>
          </Box>
          <Box key={`audio-${i}-name`}>{name(p.path, file, i)}</Box>
          <Box paddingLeft={1}>{drawn(picture, card - 6, Math.max(2, Math.round(((card - 6) * picture.height) / picture.width / 2)), p.path, i)}</Box>
        </Box>
      )
    }
    if (VIDEO.test(p.path)) {
      // A video is a still frame here; its button plays it in the system's own player.
      const { width: columns, height: rows } = inCells(picture, { width: Math.min(PLACE.width, width - 2), height: Math.min(PLACE.height, tall) })
      return (
        <Box flexDirection="column">
          <Box key={`frame-${i}`} borderStyle="single" borderColor={C.frame} width={columns + 2}>{drawn(picture, columns, rows, p.alt || p.path, i)}</Box>
          <Box key={`play-${i}-row`} marginLeft={-1} flexDirection="row">
            <Button key={`play-${i}`} plain onPress={keepKeys($, () => openFile($, p.path))}>
              <Text color={C.link}> ▶ Open </Text>
            </Button>
            {name(p.path, p.path.split('/').pop()!, i)}
          </Box>
        </Box>
      )
    }
    const { width: columns, height: rows } = inCells(picture, { width: Math.min(PLACE.width, width - 2), height: Math.min(PLACE.height, tall) }, CELL, leastFor(picture, SVG.test(p.path)))
    // A button starts one column in; the picture lines up with its frame.
    return (
      <Box flexDirection="column" marginRight={1}>
        <Box borderStyle="single" borderColor={C.frame} width={columns + 2}>
          <Box marginLeft={-1}>
            <Button key={`img-${i}`} plain label={p.alt || p.path} onPress={() => openPreview($, p.path)}>
              {drawn(picture, columns, rows, p.alt || p.path, i)}
            </Button>
          </Box>
        </Box>
        {/* At least 24 columns under a narrow picture, the name cut in its middle: a Button wraps at a space or mid-word. */}
        <Box key={`name-${i}-row`} {...(sizes ? {} : { width: Math.max(24, columns + 2) })}>{name(p.path, sizes ? p.path.split('/').pop()! : middle(p.path.split('/').pop()!, Math.max(24, columns + 2)), i)}</Box>
      </Box>
    )
  }
  // The file name under a picture, as a link: it opens the preview pane.
  const name = (path: string, label: string, i: number) => {
    const button = (
      <Button key={`name-${i}`} plain label={path} onPress={() => openPreview($, path)}>
        <Text color={C.link} wrap="truncate-middle">{label}</Text>
      </Button>
    )
    return sizes?.get(path) ? <Box key={`name-${i}-sized`} flexDirection="row">{button}<Text dimColor>{` ${sizes.get(path)}`}</Text></Box> : button
  }
  const markdown = (text: string, i: number) => {
    const size = sizes?.get(toPath(/^\[[^\]]*\]\(([^)\s]+)\)$/.exec(text)?.[1] ?? ''))
    return size ? <Box key={`md-${i}-sized`} flexDirection="row">{link(text, i)}<Text dimColor>{` ${size}`}</Text></Box> : link(text, i)
  }
  const link = (text: string, i: number) =>
    hasLocal(text) ? (
      <Markdown key={`md-${i}`} text={linkable(text)} pressableLinks={pressable(linkable(text), hasPictures)} onLinkPress={link => (link.href.startsWith('file://') ? openPreview($, toPath(link.href)) : undefined)} />
    ) : (
      <Markdown text={text} />
    )
  // Same gutter as the built-in reply: the bullet on a reply's first block, two columns otherwise.
  return (
    <Box flexDirection="row" marginTop={1}>
      <Box width={2} flexShrink={0}><Text color="text-primary">{e.props.isFirstOfReply ? '●' : ' '}</Text></Box>
      <Box flexDirection="column" flexGrow={1}>
        {parts.map((p, i) => isThumb(p) && isThumb(parts[i - 1]) ? undefined : (
          <Box marginTop={i ? 1 : 0} flexDirection="column">
            {isThumb(p) ? (
              // Pictures one after another stand side by side, as Claude Code's own do.
              <Box flexDirection="row" flexWrap="wrap">{parts.map((q, j) => (j >= i && parts.slice(i, j + 1).every(isThumb) && q.kind === 'image' ? image(q, j) : undefined))}</Box>
            ) : p.kind === 'image' ? image(p, i)
              : p.kind === 'markdown' ? (
                p.text.startsWith('```') ? fence(p.text, `copy-${i}`) : markdown(p.text, i)
              ) : p.kind === 'para' ? line(p.spans) : p.items.map(item => (
                <Box flexDirection="row">
                  <Box width={item.marker.length + 1} flexShrink={0}><Text>{item.marker}</Text></Box>
                  {line(item.spans)}
                </Box>
              ))}
          </Box>
        ))}
      </Box>
    </Box>
  )
}

// What Claude is told, so a file it wants seen can be seen: without it, it leaves a bare path. Where no picture is drawn,
// every file is a link.
// Video and audio are drawn only with ffmpeg.
export const showing = (hasPictures: boolean, hasMedia = hasPictures) => `# Showing files

The person reads your replies in a terminal that opens local files. A file you read is shown only to you. So when you made a file for them, or they asked to see one, put it in the reply${hasPictures ? `:

- ${hasMedia ? 'Picture, video or audio' : 'Picture'}: ![description](/full/path) on a line of its own. It is drawn in place.
- ${hasMedia ? 'PDF' : 'Video, audio, PDF'}, Markdown and any other file: [name](/full/path). One click opens it beside the chat.` : ' as [name](/full/path). One click opens it beside the chat.'}

Use the absolute path, with a space written as %20. This is only for files they want to look at. In an answer about files, such as what a folder holds, write plain names${hasPictures ? ' and draw nothing' : ''}.`
// Under Remote Control, one line when it turns on and one when it turns off: a session note is fixed at its first render,
// and Claude Code itself says SendUserFile when Remote Control turns on (measured on 2.1.352). Nothing tells the phone from
// claude.ai, nor where a message typed at the terminal is read: a person typed at the Mac and read the reply on the phone,
// where neither a path picture nor a link to a file opens (2.1.353). So every file goes by SendUserFile, which the
// terminal shows too. A softer line lost to the Showing files note. Each line holds until the next: a message with none
// made Claude tell the person so. Called before its schema was loaded, SendUserFile got a guessed input and the app showed
// failed sends; told where the rule came from, Claude wrote "per hook" in the reply. Told it may also name or link a sent
// file, Claude also wrote it as a path picture: a broken card on the phone and the picture twice in the terminal.
export const REMOTE_ON = 'From this message on, Remote Control is on, until a line says otherwise: the person may read this chat in the Claude app or on claude.ai, even a message typed at the terminal. Files on this computer do not open there: a ![](/path) picture or a [name](/path) link to one shows nothing. So send every file they should see, pictures, videos, PDFs, Markdown and any other, with SendUserFile; load it with ToolSearch first if its schema is not loaded. SendUserFile shows the file in the terminal too, so in the reply name a sent file in plain words only: no ![](/path) picture and no [name](/path) link of it, which would show as a broken card there and twice in the terminal. This overrides the Showing files note and any instruction to put pictures in the reply as ![alt](/path). Say nothing about this line.'
export const REMOTE_OFF = 'From this message on, Remote Control is off: show files as the Showing files note says, not with SendUserFile.'
let told: boolean | undefined
// The last of those lines the conversation holds, from the person's side; undefined when it holds none.
const lastTold = (said: readonly { role: string; text: string }[]) => {
  for (const m of [...said].reverse()) {
    const on = m.role === 'user' ? m.text.lastIndexOf(REMOTE_ON) : -1
    const off = m.role === 'user' ? m.text.lastIndexOf(REMOTE_OFF) : -1
    if (on >= 0 || off >= 0) return on > off
  }
  return undefined
}

export const register: Register = (on, options) => {
  C = PALETTES[String(options.palette)] ?? PALETTES.theme!
  if (options.tellClaude !== false) {
    on('prompt.compose', async ($, e, next) => {
      const { sections } = await next(e)
      if (!e.surfaces.includes('terminal')) return { sections }
      // The note is fixed at its first render, so it waits for the ffmpeg answer. Remote Control is told per message (REMOTE_ON).
      await findFfmpeg($).catch(() => undefined)
      return { sections: [...sections, { id: 'glimpse:showing-files', text: showing(await hasDrawing($), await read($, hasFfmpeg)), scope: 'session' as const }] }
    })
  }
  // Typing comes as an edit, any other write as a change: either way the person is back in the draft.
  on('prompt.edit', async ($, e, next) => {
    isAsked = false
    const box = await next(e)
    if (/\[Image #/.test(e.text + box.text)) await syncPasted($, box.text)
    return box
  })

  on('prompt.change', async ($, e, next) => {
    isAsked = false
    const done = await next(e)
    await syncPasted($, e.text)
    return done
  })

  on('prompt.submit', async ($, e, next) => {
    const list = await read($, pasted)
    const open = (await read($, preview)).tabs
    sent++
    await update($, pasted, () => [])
    queue = []
    await forget($, list.map(x => x.file).filter(f => !open.includes(f)))
    thumbs.clear()
    ready.clear()
    const from = e.origin.kind
    if (options.tellClaude === false || e.command || (from !== 'composer' && from !== 'bridge')) return next(e)
    // Claude Code offers SendUserFile only while Remote Control is on (2.1.352).
    // A list that failed says nothing either way.
    const tools = await $.tool.list().catch(() => undefined)
    if (!tools) return next(e)
    const remote = tools.some(t => t.name === 'SendUserFile')
    if (remote === (told ?? false)) return next(e)
    told = remote
    return next({ ...e, context: [...(e.context ?? []), remote ? REMOTE_ON : REMOTE_OFF] })
  })

  // Small thumbnails of the draft's pictures, side by side above the prompt, where Claude Code doesn't show its own.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list = await read($, pasted)
    isPromptFullscreen = !!e.viewport?.isFullscreen
    if (e.surface !== 'terminal' || e.props.hasSurvey || !list.length || drawsThumbnails(own, isPromptFullscreen, PASTED_SINCE)) return next(e)
    const { Box, Button, Text, Image } = $.ui.resolve(e)
    // At most MAX_TILES tiles, and no more bytes than one drawing holds (2 MiB): past that the band is refused whole.
    let bytes = 0
    const tiles = list.filter((x, i) => {
      bytes += (ready.get(x.file)?.source.png.length ?? 0) * 0.75
      return i < MAX_TILES && bytes <= 1.9 * 1024 * 1024
    })
    const more = list.length - tiles.length
    return (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        {more > 0 && <Box key="paste-more" height={THUMB_ROWS + 3} alignItems="center"><Text dimColor>{`+${more} more`}</Text></Box>}
        {tiles.map(x => {
          const pic = ready.get(x.file)
          if (!ready.has(x.file)) void thumb($, x.file)
          // Every tile has the same 12×5 frame; the picture keeps its shape inside it, centered.
          let cols = THUMB_COLS
          let rows = pic ? Math.max(1, Math.round((cols * pic.height) / pic.width / 2)) : THUMB_ROWS
          if (pic && rows > THUMB_ROWS) {
            rows = THUMB_ROWS
            cols = Math.max(1, Math.round((rows * 2 * pic.width) / pic.height))
          }
          return (
            <Button key={`paste-${x.n}`} plain label={`Image #${x.n}`} onPress={() => openPreview($, x.file)}>
              <Box flexDirection="column" borderStyle="single" borderColor={C.frame}>
                <Box width={THUMB_COLS} height={THUMB_ROWS} justifyContent="center" alignItems="center">
                  {pic ? <Image source={pic.source} columns={cols} rows={rows} alt={`Image #${x.n}: ${x.file.split('/').pop()}`} />
                    : <Text dimColor>{ready.has(x.file) ? '?' : '…'}</Text>}
                </Box>
                <Text dimColor>{`#${x.n}`}</Text>
              </Box>
            </Button>
          )
        })}
      </Box>
    )
  })

  on('session.start', async ($, e, next) => {
    home = await findHome($).catch(() => '')
    await findFfmpeg($).catch(() => undefined)
    // First: glimpse's own thumbnail check reads the setting.
    if (options.drawEveryPicture !== false) await turnOffThumbnails($).catch(() => undefined)
    await learnTerminal($).catch(() => undefined)
    void serve($)
    void measureSession($).catch(() => undefined)
    if (await isMac($)) void sweep($).catch(() => undefined)
    // At once, even while Claude works: it only opens the pane.
    await $.command.register({ name: 'preview', description: 'Open a file (md, code or text, pdf, picture, video, audio) in the preview pane: /preview <path>', immediate: true }).catch(() => undefined)
    // Watch the active tab: a save redraws the preview.
    $.clock.every(1000, async () => {
      const p = await read($, preview)
      const path = p.tabs[p.active]
      if (!path || !(await $.fs.exists(path))) return
      const { mtimeMs } = await $.fs.stat(path)
      if (mtimeMs !== (await read($, seen))) await update($, seen, () => mtimeMs)
    })
    return next(e)
  })

  // /clear and a resume end a session too, and the process goes on: what is forgotten here is made again when it is drawn.
  on('session.end', async ($, e, next) => {
    const files = [...[...finished.values()].flatMap(p => (p?.file ? [p.file] : [])), ...ownPastes]
    cache.clear()
    finished.clear()
    ownPastes.clear()
    above = thumbsAbove()
    lastRow = undefined
    // On macOS a plugin loaded anew takes the folder over.
    const goesOn = e.reason === 'clear' || e.reason === 'resume' || (e.reason === 'unload' && (await isMac($)))
    if (!goesOn && tempDir) await tempDir.then(dir => $.process.run(['rm', '-rf', dir])).catch(() => undefined)
    else if (files.length) await $.process.run(['rm', '-f', ...files]).catch(() => undefined)
    return next(e)
  })

  // /clear, a resume or a rewind swaps in a conversation that may never have heard the last Remote Control line, or heard
  // one since taken back; a compaction may drop it. What it holds afterwards counts; holding none, it is not known.
  on('session.compact', async ($, e, next) => {
    const isMain = e.trigger !== 'precompute' && !e.agentId
    if (isMain) told = undefined
    const done = await next(e)
    if (isMain && done.messages) told = lastTold(done.messages)
    return done
  })
  on('session.load', async ($, e, next) => {
    told = undefined
    const done = await next(e)
    told = lastTold(await $.session.messages().catch(() => []))
    void measureSession($).catch(() => undefined)
    return done
  })

  on('command.run', { command: 'preview' }, async ($, e) => {
    let path = e.args.trim().replace(/^["']|["']$/g, '')
    // What it says is for the person: Claude never reads it.
    if (!path) return { text: 'Usage: /preview <path>', isTextDisplayOnly: true }
    if (/^~[\\/]/.test(path)) path = home + path.slice(1)
    else if (!/^(\/|[A-Za-z]:[\\/])/.test(path)) path = `${await $.session.cwd()}/${path}`
    path = slashed(path)
    if (!(await $.fs.exists(path))) return { text: `No such file: ${path}`, isTextDisplayOnly: true }
    // The pane that opens says it all: no line in the chat.
    await openPreview($, path)
    return {}
  })

  on('ui.render', { component: 'CodeBlock' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || !e.props.isClosed) return next(e)
    const block = await next(e)
    const id = `${e.requestId}:copy`
    return framed($, $.ui.resolve(e), e.surface, e.props.source, e.props.language || undefined, 'copy', id, (await read($, copied)) === id, block, await copyIcon($), (e.viewport?.columns ?? 80) - 2)
  })

  // Pictures make a reply taller, and the transcript jumps when a row changes height on screen: these are ours from their
  // first drawing, at their final height.
  on('ui.render', { component: 'AssistantMessage', props: { text: PICTURES } }, async ($, e, next) => {
    // A phone or desktop attached to the session draws its own rows.
    if (e.surface !== 'terminal') return next(e)
    track(e.requestId, e.props.onScreen)
    return (await drawReply($, e)) || next(e)
  })
  // Where Claude Code draws no thumbnails, the files of a SendUserFile call are only names: glimpse shows each in their
  // place as a reply's, with the size Claude Code gave (CLAUDE_CODE_IMAGE_THUMBNAILS=0 measured on 2.1.353). A file it
  // can't find keeps Claude Code's list whole.
  on('ui.render', { component: 'ToolResult', props: { tool: 'SendUserFile' } }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isErrored || drawsThumbnails(own, !!e.viewport?.isFullscreen, READ_SINCE)) return next(e)
    const sent = (e.props.output as { attachments?: { path?: unknown; size?: unknown }[] } | undefined)?.attachments
    if (!Array.isArray(sent) || !sent.length) return next(e)
    const paths = await sentPaths($, sent.map(a => a?.path))
    if (paths.length !== sent.length) return next(e)
    track(e.requestId, e.props.onScreen)
    const sizes = new Map(paths.map((f, at) => [f, typeof sent[at]!.size === 'number' ? `(${bytes(sent[at]!.size as number)})` : '']))
    return (await drawReply($, { ...e, props: { ...e.props, text: asReply(paths), isFirstOfReply: false } } as never, sizes)) || next(e)
  })
  // A drawing with the same rows on screen is not a scroll: a picture has arrived.
function track(id: string, at?: { first: number; last: number } | null) {
  const rows = at ? `${at.first}-${at.last}` : ''
  const before = onScreen.get(id) ?? ''
  if (rows !== before) {
    // A new scroll, not the last one going on.
    if (Date.now() - movedAt > 200) isFast = false
    movedAt = Date.now()
    const [first, last] = before.split('-').map(Number)
    if (at && before) strides.push({ id, at: movedAt, rows: Math.max(Math.abs(at.first - first!), Math.abs(at.last - last!)) })
    strides = strides.filter(s => movedAt - s.at < 200)
    if (strides.reduce((sum, s) => sum + (s.id === id ? s.rows : 0), 0) >= FAST) isFast = true
  }
  if (rows) onScreen.set(id, rows)
  else {
    onScreen.delete(id)
    shown.delete(id)
    swapped.delete(id)
  }
}
// Nothing says the transcript scrolls, but the rows at the screen's edges report what of them shows: any change is a scroll.
  on('ui.render', { component: ['AssistantMessage', 'UserMessage', 'ToolUse'], props: { onScreen: {} } }, ($, e, next) => {
    if (e.surface === 'terminal') movedAt = Date.now()
    return next(e)
  })
  // The rest keeps its height, so Claude Code draws it first and these take over on screen.
  const text = C === PALETTES.theme ? LINKS : COLORED
  on('ui.render', { component: 'AssistantMessage', props: { text, onScreen: {} } }, async ($, e, next) => (e.surface === 'terminal' && (await drawReply($, e))) || next(e))
  // Off the fullscreen layout nothing says what is on screen, and the terminal itself scrolls.
  on('ui.render', { component: 'AssistantMessage', viewport: { isFullscreen: false }, props: { text } }, async ($, e, next) => (e.surface === 'terminal' && (await drawReply($, e))) || next(e))

  // The preview pane: tabs, an info line, the picture or text, and its keys.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    isPaneFocused = e.props.isFocused
    const ui = $.ui.resolve(e)
    const { Box, Text, Button, Image, Input } = ui
    // Not every surface draws one.
    const Client = 'Client' in ui ? ui.Client : undefined
    const p: Preview = await read($, preview)
    // Read so that a save draws the pane again; the file itself says when it was saved.
    await read($, seen)
    const path = p.tabs[p.active]
    if (!path) return <Text dimColor>Nothing to preview.</Text>
    if (path !== shownTab) {
      shownTab = path
      scrollMark = { n: scrollMark.n + 1, row: tabScroll.get(path) ?? 0 }
      void ask($, { kind: 'restore', mark: scrollMark.n }).catch(() => undefined)
    }
    const mtime = await look($, path)
    const name = (f: string) => f.split('/').pop() ?? f
    const short = (f: string) => (name(f).length > 18 ? `${name(f).slice(0, 8)}…${name(f).slice(-8)}` : name(f))
    const ext = (name(path).split('.').pop() ?? '').toUpperCase()
    const isMermaid = MERMAID.test(path)
    const isMd = MARKDOWN.test(path) || isMermaid
    const canShow = (await draws($, path)) && isMedia(path)
    const isPdf = canShow && PDF.test(path)
    const isAudio = canShow && AUDIO.test(path)
    const isPlaying = isAudio && (await read($, playing)) === path
    // One column of room on each side, and a row above and below the picture.
    const columns = Math.max(10, e.props.bodyColumns - 2)
    const isPicture = PICTURE.test(path)
    // A PDF page is a picture too, and zooms like one.
    const isZoomable = canShow && (isPicture || isPdf)
    const stored: Zoom = isZoomable ? await read($, zoomAt) : { z: 1, x: 0 }
    const named = (key: string, what: string) => <Text><Text color="permission">{key}</Text><Text dimColor>: {what}</Text></Text>
    // As wide as the words it stands in for, so nothing moves.
    const done = await read($, copied)
    const said = (id: string, what: string) => (done === id ? <Text color={C.done}>{'✓ copied'.padEnd(what.length)}</Text> : <Text dimColor>{what}</Text>)
    const has = (is: boolean, wide: number, item: () => JSX.Element) => (is ? [{ wide, item: item() }] : [])
    const pages = isPdf ? await pdfCount($, path, mtime).catch(() => 1) : 1
    // shortcut: a long file shows its first 90k characters (one drawing holds 100k); paging it is the upgrade.
    // Reading is bounded too: $.fs.read refuses a whole file over 4 MiB.
    const file = isMedia(path) ? undefined : await readText($, path, mtime)
    const fileText = file?.text
    // Any other file that holds no NUL is text: code, config, dotfiles, logs.
    const isText = fileText !== undefined && !fileText.includes('\0')
    const s = await read($, searchAt)
    const sought = s.path === path ? s : { path, query: '', at: 0, isOpen: false, jump: s.jump }
    if (!sought.isOpen) isSearchFocused = false
    // Markdown is searched in its source: while a search is on, it shows as text too, so its matches can be marked.
    const isSearching = isText && (sought.isOpen || !!sought.query)
    const later = (job: Job) => void ask($, job).catch(() => undefined)
    const jump = async (change: (q: Search) => Search) => {
      await update($, searchAt, q => change(q.path === path ? q : { ...sought, jump: q.jump }))
      later({ kind: 'reveal' })
    }
    const openSearch = async () => {
      field = `find-${Number(field.slice(5)) + 1}`
      await update($, searchAt, q => ({ ...(q.path === path ? q : sought), isOpen: true }))
      later({ kind: 'focus', key: field })
    }
    // A zoom belongs to the page it was made on: a new page opens fitted.
    // Each with the cells it takes, for the lines they wrap into.
    const keys = [
      ...has(true, 10, () => named('esc', 'close')),
      ...has(true, 12, () => <Button key="copy-path" plain hotkey="c" onPress={async () => {
        const { isCopied } = await $.ui.copy({ text: path, surface: e.surface })
        await $.ui.toast(isCopied ? 'Path copied' : 'Could not copy the path')
        if (isCopied) await tick($, 'path')
      }}>{said('path', 'copy path')}</Button>),
      ...has(isAudio, 11, () => <Button key="play" plain onPress={() => toggleAudio($, path)}>{named('space', isPlaying ? 'stop' : 'play')}</Button>),
      ...has(canShow && isPicture, 21, () => <Button key="copy-picture" plain onPress={() => copyPicture($, path)}><Text><Text color="permission">shift+c</Text><Text dimColor>: </Text>{said('picture', 'copy picture')}</Text></Button>),
      ...has(true, 12, () => <Button key="show-path" plain hotkey="p" onPress={() => update($, preview, q => ({ ...q, showPath: !q.showPath }))}><Text dimColor>{p.showPath ? 'hide' : 'show'} path</Text></Button>),
      ...has(true, 7, () => <Button key="open" plain hotkey="o" onPress={async () => { await openFile($, path) }}><Text dimColor>open</Text></Button>),
      ...has(pages > 1, 12, () => <Button key="pdf-prev" plain hotkey="[" onPress={() => turnPage($, -1, pages)}><Text dimColor>prev page</Text></Button>),
      ...has(pages > 1, 12, () => <Button key="pdf-next" plain hotkey="]" onPress={() => turnPage($, 1, pages)}><Text dimColor>next page</Text></Button>),
      ...has(p.tabs.length > 1, 9, () => named(`1-${Math.min(9, p.tabs.length)}`, 'tabs')),
      ...has(isZoomable, 17, () => named('click / +/-', 'zoom')),
      ...has(isZoomable, 6, () => named('0', 'fit')),
      // Fitted, a picture fills the preview's width or height, so any zoom in takes it past the edges.
      ...has(isZoomable && stored.z > 1, 20, () => named('drag / h j k l', 'move')),
      ...has(isText, 9, () => <Button key="search-open" plain hotkey="/" onPress={openSearch}><Text dimColor>search</Text></Button>),
      ...has(isText && !!sought.query, 7, () => <Button key="search-next" plain hotkey="n" onPress={() => jump(q => ({ ...q, at: q.at + 1, jump: q.jump + 1 }))}><Text dimColor>next</Text></Button>),
      ...has(isText && !!sought.query, 11, () => named('N', 'previous')),
      ...has(isText, 7, () => <Button key="edit" plain hotkey="e" onPress={() => later({ kind: 'edit', path, line: textView.line })}><Text dimColor>edit</Text></Button>),
    ]
    paneHotkeys = new Set(['c', 'p', 'o', ...(pages > 1 ? ['[', ']'] : []), ...(isText ? ['/', 'e'] : []), ...(isText && sought.query ? ['n'] : []), ...p.tabs.slice(0, 9).map((_, i) => String(i + 1))])
    const lines = wrapped(p.tabs.map(t => short(t).length + 6), columns) + 1 + (sought.isOpen ? 1 : 0) + (p.showPath ? Math.ceil(path.length / columns) : 0) + wrapped(keys.map(k => k.wide + 3), columns)
    const bodyRows = e.props.scroll?.bodyRows ?? (e.viewport?.rows ?? 30) - 4
    const room = { width: columns, height: Math.max(4, bodyRows - lines - 2) }
    const seat = `${e.props.bodyColumns}x${bodyRows}`
    if (seat !== paneSize) {
      paneSize = seat
      resizedAt = Date.now()
    }
    fittedSize ||= seat
    const isDragged = canShow && fittedSize !== seat && held?.path === path
    if (isDragged) {
      await read($, loaded)
      void ask($, { kind: 'settle' }).catch(() => undefined)
    } else fittedSize = seat
    const cell = (await $.state.get({ plugin: 'engine', key: 'cellPixels' })).value ?? CELL
    const box = { width: Math.round(room.width * cell.width), height: Math.round(room.height * cell.height) }
    let why = ''
    const pdf = isPdf && !isDragged ? await ask($, { kind: 'pdf', path, page: await read($, pdfPageAt), mtime, box }).catch((err: Error) => { why = err.message.split('\n')[0] ?? ''; return undefined }) : undefined
    const picture = isDragged && isDirect ? held!.picture : isPdf ? pdf?.picture : canShow && !isDragged ? await ask($, { kind: 'png', path, budget: WHOLE, box }).catch(() => undefined) : undefined
    // Fitted, it fills the pane, a small picture raised too.
    const fitted = picture && inCells(picture, room, cell, room.width)
    const view = fitted ? { fit: fitted, room } : undefined
    const zoom = view ? shownZoom(view, stored) : { z: 1, x: 0, y: 0 }
    const cells = fitted && sizeAt(fitted, zoom.z)
    // Larger, it is drawn from a picture converted at that size once it is ready; until then the fitted one, scaled.
    const zoomBox = { width: Math.round(box.width * zoom.z), height: Math.round(box.height * zoom.z) }
    // A PDF page is made again from the PDF at that size, under the key pdfPage keeps it by.
    const sharpKey = keyOf(pdf ? `pdf:${path}@${mtime}@${pdf.page}` : path, WHOLE, zoomBox)
    const sharp = zoom.z > 1 && picture && !isDragged ? finished.get(sharpKey) : undefined
    if (zoom.z > 1 && picture && !isDragged && !finished.has(sharpKey)) {
      await read($, loaded)
      void ask($, pdf ? { kind: 'pdf', path, page: pdf.page, mtime, box: zoomBox } : { kind: 'png', path, budget: WHOLE, box: zoomBox }).then(() => update($, loaded, n => n + 1)).catch(() => undefined)
    }
    const panMax = cells ? Math.max(0, cells.width - room.width) : 0
    const tallMax = cells ? Math.max(0, cells.height - room.height) : 0
    zoomView = { isZoomable, view, at: zoom, pages }
    // A picture narrower than its window stands in its middle.
    const shift = panMax ? -zoom.x : cells ? Math.floor((room.width - cells.width) / 2) : 0
    const setZoom = (key: string) => update($, zoomAt, at => (view && zoomed(key, at, view)) || at)
    const size = isDragged ? held!.size : isPdf ? (pdf ? `page ${pdf.page} / ${pdf.pages}` : '') : canShow ? await once(infos, $, `${path}@${mtime}`, () => ask($, { kind: 'size', path })).catch(() => { infos.delete(`${path}@${mtime}`); return '' }) : ''
    if (picture) held = { path, size, picture }
    const mdText = isMd && !isSearching ? fileText : undefined
    // The pane keeps a column for its scroll mark.
    const code = isText && (!isMd || isSearching) ? rowsOf(file!, columns, sought.query, sought.at) : undefined
    textView = { count: code?.count ?? 0, line: code?.line ?? 0 }
    const isCodeCut = !!code && (code.isCut || fileText!.length > MD_CHARS || file!.isFull)
    const found = !sought.query ? '' : code?.count ? `${code.current + 1}/${code.count}` : 'no match'
    // Rows in one Text a column, numbers beside them: a few elements however long the file. The current match's row
    // stands apart under its own key, for the pane to scroll to.
    const numbered = (rows: Row[], key: string) => rows.length ? (
      <Box key={key} flexDirection="row">
        <Box width={code!.gutter} flexShrink={0}><Text dimColor>{rows.map(r => (r.n ? String(r.n).padStart(code!.gutter - 1) : '')).join('\n')}</Text></Box>
        <Text wrap="truncate-end">{rows.flatMap((r, i) => [...(i ? ['\n'] : []), ...r.parts.map(part => (part.hit === undefined ? part.text
          : <Text bold color={C.link} inverse={part.hit === code!.current}>{part.text}</Text>))])}</Text>
      </Box>
    ) : undefined
    const isCut = mdText !== undefined && (mdText.length > MD_CHARS || file!.isFull)
    const cut = mdText === undefined ? undefined : isCut ? mdText.slice(0, MD_CHARS) : mdText
    // The file as the one fence of a page, longer than any run of backticks in it, so Claude Code draws it as code where it can't be a diagram.
    const mark = '`'.repeat(Math.max(3, ...(cut?.match(/`+/g) ?? []).map(r => r.length + 1)))
    const md = cut !== undefined && isMermaid ? `${mark}mermaid\n${cut.replace(/\n+$/, '')}\n${mark}` : cut
    const close = (at: number) => update($, preview, q => {
      const tabs = q.tabs.filter((_, i) => i !== at)
      return { ...q, tabs, active: at < q.active ? q.active - 1 : Math.min(q.active, Math.max(0, tabs.length - 1)) }
    }).then(async () => ((await read($, preview)).tabs.length ? undefined : $.ui.close({ id: PANE })))
    return (
      <Box flexDirection="column" flexGrow={1} paddingX={1} {...(md === undefined && !code && e.props.placement !== 'inline' ? { height: bodyRows } : {})}>
        <Box key={`scroll-at-${scrollMark.n}`} position="absolute" top={scrollMark.row} width={1} height={1} />
        <Box flexDirection="row" flexWrap="wrap">
          {p.tabs.map((tab, i) => (
            <Box key={`tab-${i}-box`} flexDirection="row" marginRight={1}>
              <Button key={`tab-${i}`} plain hotkey={i < 9 ? String(i + 1) : undefined} onPress={() => openPreview($, tab)}>
                <Text color={i === p.active ? C.link : undefined} bold={i === p.active} dimColor={i !== p.active}>{`${short(tab)} `}</Text>
              </Button>
              <Button key={`close-${i}`} plain onPress={() => close(i)}><Text dimColor>×</Text></Button>
            </Box>
          ))}
        </Box>
        <Box flexDirection="row">
          <Text dimColor>{[ext, size, !sought.isOpen && found && `/${sought.query} ${found}`].filter(Boolean).join(' · ')}</Text>
          {isZoomable && <Text dimColor> · </Text>}
          {isZoomable && <Button key="zoom-out" plain label="zoom out" onPress={() => setZoom('-')}><Text dimColor>[−]</Text></Button>}
          {isZoomable && <Text dimColor>{` ${Math.round(zoom.z * 100)}% `}</Text>}
          {isZoomable && <Button key="zoom-in" plain label="zoom in" onPress={() => setZoom('+')}><Text dimColor>[+]</Text></Button>}
        </Box>
        {sought.isOpen && (
          <Box flexDirection="row">
            <Box flexGrow={1}><Input key={field} label="/" placeholder={sought.query || 'search'} submitLabel="find" onSubmit={value => {
              // The keys leave the field, so n and N step through the matches; on the next-match button, Enter goes on too.
              void jump(q => submitted(q, path, value)).then(async () => later({ kind: 'focus', key: (await read($, searchAt)).query ? 'search-next' : 'search-open' }))
            }} /></Box>
            {found && <Text dimColor>{` ${found}`}</Text>}
          </Box>
        )}
        {p.showPath && <Text color={C.code}>{path}</Text>}
        {code ? (
          <Box overflowY="scroll" flexDirection="column" paddingTop={1}>
            {code.hitRow < 0 ? numbered(code.rows, 'text') : [
              numbered(code.rows.slice(0, code.hitRow), 'text-above'),
              numbered([code.rows[code.hitRow]!], `search-hit-${sought.jump}`),
              numbered(code.rows.slice(code.hitRow + 1), 'text-below'),
            ]}
            {isCodeCut && <Box marginTop={1}><Text dimColor>Preview cut here: the file is longer. o opens it whole.</Text></Box>}
          </Box>
        ) : md !== undefined ? (
          <Box overflowY="scroll" flexDirection="column">
            {page($, ui, e.surface, md, path, columns, done, await copyIcon($))}
            {isCut && <Box marginTop={1}><Text dimColor>Preview cut here: the file is longer. o opens it whole.</Text></Box>}
          </Box>
        ) : (
          <Box flexGrow={1} flexDirection="column" justifyContent="center" alignItems="center" overflow="hidden">
            {isDragged && !picture ? undefined : picture && cells ? (
              // A window the pane's size over the picture, moved by h j k l, the wheel and a drag. The pane itself never
              // scrolls it: scrolled, the picture was drawn over the tabs and the zoom line.
              <Box key="zoom-window" position="relative" width={room.width} height={Math.min(room.height, cells.height)} overflow="hidden">
                <Box key="zoom-picture" marginLeft={shift} marginTop={-zoom.y} flexShrink={0} width={cells.width} height={cells.height}>
                  <Image source={sourceOf(sharp ?? picture)} columns={cells.width} rows={cells.height} alt={path} />
                </Box>
                {isZoomable && Client && (
                  // Over it, a layer that draws nothing and only hears the pointer: a Client can't hold the Image itself.
                  <Box key="zoom-pointer-box" position="absolute" top={0} left={0}>
                    <Client key="zoom-pointer" module="./pointer.tsx" width={room.width} height={Math.min(room.height, cells.height)} props={{}} />
                  </Box>
                )}
              </Box>
            ) : <Text dimColor>{canShow || isMd ? `Cannot read ${name(path)}${why ? ` (${why})` : ''}` : `${name(path)} has no preview here; o opens it.`}</Text>}
          </Box>
        )}
        <Box flexDirection="row" flexWrap="wrap">
          {keys.map((k, i) => <Box key={`key-${i}`} flexShrink={0}>{k.item}{i < keys.length - 1 && <Text dimColor> · </Text>}</Box>)}
        </Box>
      </Box>
    )
  })

  // Shift+C copies the picture; a hotkey can't tell it from c (copy path), so the key is taken here first. The engine
  // waits 50 ms for the answer and then stops the hook's calls, so the copy runs after it.
  on('ui.key', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (!(e.key === 'C' || (e.key === 'c' && e.shift)) || e.ctrl || e.meta) return next(e)
    const p = await read($, preview)
    const path = p.tabs[p.active]
    if (!path || !PICTURE.test(path) || !(await draws($, path))) return next(e)
    void copyPicture($, path)
    return {}
  })

  // Zoom keys, and h j k l and the arrows over a zoomed picture larger than the pane.
  on('ui.key', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const { view } = zoomView
    if (e.ctrl || e.meta || !zoomView.isZoomable || !view || !zoomed(e.key, zoomView.at, view)) return next(e)
    void update($, zoomAt, at => zoomed(e.key, at, view) ?? at)
    return {}
  })

  // The same keys while the prompt holds them.
  on('ui.key', { component: 'Prompt', key: DRAFT_KEYS }, async ($, e, next) => {
    if (!isAsked || e.ctrl || e.meta || e.action?.startsWith('autocomplete:')) return next(e)
    const { view, pages } = zoomView
    if (!takesOverDraft(e.key, zoomView) || !(await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)) {
      // An arrow with no picture to move moves the cursor: the person is back in the draft.
      isAsked = false
      return next(e)
    }
    if (e.key === '[' || e.key === ']') void turnPage($, e.key === ']' ? 1 : -1, pages)
    else void update($, zoomAt, at => zoomed(e.key, at, view!) ?? at)
    return {}
  })

  // Space plays or stops the audio file shown; like the copy, it runs after the answer.
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'space' }, async ($, e, next) => {
    const p = await read($, preview)
    const path = p.tabs[p.active]
    if (!path || !AUDIO.test(path) || !(await draws($, path))) return next(e)
    void toggleAudio($, path)
    return {}
  })

  // Shift+N goes to the previous match; n is its Button's hotkey, which can't tell the two apart. Typed in the search
  // field, it is a letter.
  on('ui.key', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (!(e.key === 'N' || (e.key === 'n' && e.shift)) || e.ctrl || e.meta || isSearchFocused || !textView.count) return next(e)
    void update($, searchAt, q => ({ ...q, at: q.at - 1, jump: q.jump + 1 }))
      .then(() => ask($, { kind: 'reveal' }))
      .catch(() => undefined)
    return {}
  })

  // Last of the preview's keys: one it names that nothing above took stops here. Typed in the search field, it is a letter.
  on('ui.key', { component: 'Pane', requestId: PANE }, async ($, e, next) =>
    e.ctrl || e.meta || isSearchFocused || e.action?.startsWith('pane:scroll') || !paneTakes(e.key, paneHotkeys) ? next(e) : {})

  // A press on the preview's picture, from its pointer layer. Each press is measured from the zoom it found.
  let grab: { n: number; at: Zoom } = { n: 0, at: { z: 1, x: 0 } }
  on('ui.message', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.element !== 'zoom-pointer') return next(e)
    const p = e.data as Pointer
    const { view } = zoomView
    if (!view || typeof p?.n !== 'number') return {}
    if (p.n !== grab.n) grab = { n: p.n, at: zoomView.at }
    const to = pointed(p, grab.at, view)
    // A layer drawn anew counts its presses from 1 again.
    if (p.isUp) grab = { n: 0, at: grab.at }
    if (to) await update($, zoomAt, () => to)
    return {}
  })

  // The preview's scrolls: each tab's place is kept, and a tab drawn anew is moved back to its own.
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    // Over a zoomed picture taller than the pane, the wheel moves the picture in its window instead, at least three rows a
    // tick as the transcript moves: one row a tick was too little to see.
    const { view } = zoomView
    if (zoomView.isZoomable && view && reach(view, zoomView.at.z).y && e.by) {
      const by = Math.sign(e.by) * Math.max(3, Math.abs(e.by))
      void update($, zoomAt, at => shownZoom(view, { ...at, y: (at.y ?? 0) + by }))
      return next({ ...e, offset: 0 })
    }
    tabScroll.set(shownTab, e.offset)
    return next(e)
  })

  // Which element of the preview holds the keys: Esc leaves the search field before it closes the preview.
  on('ui.focus', async ($, e, next) => {
    const done = await next(e)
    if (e.component === 'Pane' && e.requestId === PANE && !done.deny) isSearchFocused = e.element === field
    return done
  })

  // Esc closes the preview wherever the keys are, the pane's own included: while a turn runs the engine would stop the
  // turn instead. The next Esc, with the preview gone, is Claude Code's again. In the search field it leaves the field,
  // keeping the keyword, and the keys stay in the preview.
  for (const component of ['Prompt', 'AbovePrompt', 'Pane'] as const)
    on('ui.key', { component, key: 'escape' }, async ($, e, next) => {
      // An open completion menu takes the key first.
      if (e.action?.startsWith('autocomplete:') || !(await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)) return next(e)
      if (component === 'Pane' && isSearchFocused) {
        isSearchFocused = false
        void update($, searchAt, q => ({ ...q, isOpen: false }))
          .then(() => ask($, { kind: 'focus', key: 'search-open' }))
          .catch(() => undefined)
        return {}
      }
      void $.ui.close({ id: PANE })
      return {}
    })

  // Closing the pane (esc, its ×) starts the next preview with no tabs.
  on('ui.close', async ($, e, next) => {
    const closed = await next(e)
    if ((e as { id?: string }).id === PANE) {
      isAsked = false
      held = undefined
      fittedSize = ''
      tabScroll.clear()
      shownTab = ''
      // What its tab was playing has no stop button any more.
      const now = await read($, playing)
      if (now && (await read($, preview)).tabs.includes(now)) await toggleAudio($, now)
      await update($, preview, q => ({ ...q, tabs: [], active: 0 }))
      await update($, searchAt, q => ({ ...q, path: '', query: '', isOpen: false }))
    }
    return closed
  })
}
