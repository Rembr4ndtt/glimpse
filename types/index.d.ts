export type Pasted = { n: number; file: string }
export type Preview = { tabs: string[]; active: number; showPath: boolean }
// The preview's search: the file and keyword, which match is shown, whether the field is drawn, and a count of jumps.
export type Search = { path: string; query: string; at: number; isOpen: boolean; jump: number }

declare module 'claude-code' {
  interface PluginState {
    'glimpse': { copied: string; playing: string; loaded: number; preview: Shaped<Preview>; pdfPage: number; zoom: { z: number; x: number }; seen: number; pasted: Pasted[]; enlarged: string; hasFfmpeg: boolean; hasRsvg: boolean; search: Search }
  }
}
