export type Pasted = { n: number; file: string }
export type Preview = { tabs: string[]; active: number; showPath: boolean }

declare module 'claude-code' {
  interface PluginState {
    'pretty-chat': { copied: string; playing: string; loaded: number; preview: Shaped<Preview>; pdfPage: number; seen: number; pasted: Pasted[]; hasFfmpeg: boolean; hasRsvg: boolean }
  }
}
