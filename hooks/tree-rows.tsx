// Adapted from FileTree by Kurt Buhler, MIT, https://github.com/data-goblin/claude-code-filetree, commit a952fb21c30c0a14e0355f984a9fa2004910a72f.
import type { ClientModule } from 'claude-code'

// One row of the tree as drawn: its text (indent, caret, name), the glow on it, whether the preview shows it, whether git
// ignores it, git's letter for it, a dim note after the name (a search hit's folder), and whether the keys act on it.
export type TreeRow = { text: string; tone?: 'read' | 'write'; isShown?: true; isDim?: true; mark?: string; note?: string; isCursor?: true }
// `isMoving`: a glow runs along the name; else it is a still color. `gen` names the drawing, so a press names its row.
export type TreeProps = { rows: TreeRow[]; isMoving: boolean; gen: number }
type Local = { phase: number }

const TICK_MS = 90
// Theme colors, so the glow follows a light or dark theme: the tone at the band's middle, fading toward the text.
// Purple is the theme's `merged`, orange its `claude` (`warning` is gold in some themes).
const TONES = { read: ['merged', 'merged', 'inactive', 'text'], write: ['claude', 'claude', 'inactive', 'text'] }
// Git's letters in the colors editors give them; `•` is a folder holding a change.
const MARKS: Record<string, string> = { M: 'warning', A: 'success', U: 'success', R: 'success', D: 'error', '!': 'error', '•': 'warning' }
const timers = new WeakMap<object, () => void>()

// East Asian wide characters and emoji take two cells.
const isWide = (c: number) => (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) ||
  (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd)
// The start of `text` that fits in `room` cells, and the cells it takes.
export function cut(text: string, room: number) {
  let out = ''
  let cells = 0
  for (const ch of text) {
    const n = isWide(ch.codePointAt(0)!) ? 2 : 1
    if (cells + n > room) break
    out += ch
    cells += n
  }
  return { text: out, cells }
}

function shimmer(i: number, phase: number, len: number, palette: string[]) {
  const band = ((phase * 1.6) % (len + 8)) - 4
  const d = Math.abs(i - band)
  return palette[d < 0.8 ? 3 : d < 1.8 ? 2 : d < 2.8 ? 1 : 0]!
}

const TreeRows: ClientModule<TreeProps, Local> = (props, surface) => {
  const { Box, Button, Text } = surface.elements
  const phase = surface.state?.phase ?? 0
  const isLit = props.isMoving && surface.isWindowFocused && !surface.isMotionReduced && props.rows.some(r => r.tone)
  const stop = timers.get(surface)
  if (isLit && !stop) timers.set(surface, surface.every(TICK_MS, () => surface.setState({ phase: (surface.state?.phase ?? 0) + 1 })))
  else if (!isLit && stop) {
    stop()
    timers.delete(surface)
  }
  // The row's text, cut to its room and then padded to it: a Button wraps at a space rather than cut a name, and as wide
  // as the row it takes a click anywhere on it.
  const name = (r: TreeRow) => {
    const room = Math.max(2, surface.columns - 2 - (r.mark ? 2 : 0))
    const whole = cut(r.text, room)
    const isCut = whole.text.length < r.text.length
    const shown = isCut ? cut(r.text, room - 1) : whole
    const text = isCut ? `${shown.text}…` : r.text
    const note = cut(r.note && !isCut ? `  ${r.note}` : '', room - whole.cells)
    const tail = ' '.repeat(Math.max(0, room - (isCut ? shown.cells + 1 : whole.cells) - note.cells))
    const after = note.text ? <Text dimColor>{note.text}</Text> : ''
    if (!r.tone) return <Text bold={r.isShown} dimColor={r.isDim} inverse={r.isCursor} color={r.isShown ? 'suggestion' : undefined}>{text}{after}{tail}</Text>
    const palette = TONES[r.tone]
    if (!isLit) return <Text bold inverse={r.isCursor} color={palette[0]}>{text}{after}{tail}</Text>
    const lead = text.length - text.trimStart().length
    const chars = [...text.slice(lead)]
    return <Text bold inverse={r.isCursor}>{text.slice(0, lead)}{chars.map((ch, i) => <Text color={shimmer(i, phase, chars.length, palette)}>{ch}</Text>)}{after}{tail}</Text>
  }
  // Rows under the last one keep the line that parts the tree from the preview. A row is a Button as wide as the row,
  // not a pointer listener: it acts on release and not after a drag, and it leaves the terminal's mouse reports in cells,
  // where a pointer listener turns them to pixels while the tree is shown.
  const all = [...props.rows, ...Array<undefined>(Math.max(0, surface.rows - props.rows.length)).fill(undefined)]
  return (
    <Box flexDirection="column">
      {all.map((r, i) => (
        <Box flexDirection="row" height={1}>
          <Box flexGrow={1} flexShrink={1} overflow="hidden">{r ? <Button key={`row-${i}`} plain onPress={() => surface.post({ press: i, gen: props.gen })}>{name(r)}</Button> : <Text> </Text>}</Box>
          {r?.mark ? <Text color={MARKS[r.mark]}>{` ${r.mark}`}</Text> : ''}
          <Text dimColor> │</Text>
        </Box>
      ))}
    </Box>
  )
}

export default TreeRows
