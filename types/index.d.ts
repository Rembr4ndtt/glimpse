export type Pasted = { n: number; file: string }
export type Preview = { tabs: string[]; active: number; showPath: boolean }
export type Tone = 'read' | 'write'
// The file tree beside the preview: its folder ('' when not shown), the folders open, those opened only to show a touch
// (each with when it closes), the rows that glow (each with when it stops), the first row shown, in a pane too narrow for
// both whether the tree is shown rather than the file, the preview tab its clicks reuse, the search typed, and the row
// the keys act on ('' before the first key or click).
export type FileTree = { root: string; open: string[]; auto: Record<string, number>; glow: Record<string, { tone: Tone; until: number }>; top: number; showFiles: boolean; tab: string; query: string; cursor: string }

declare module 'claude-code' {
  interface PluginState {
    'glimpse': { copied: string; playing: string; loaded: number; preview: Shaped<Preview>; pdfPage: number; seen: number; pasted: Pasted[]; enlarged: string; hasFfmpeg: boolean; hasRsvg: boolean; tree: Shaped<FileTree>; treeSeen: number }
  }
}
