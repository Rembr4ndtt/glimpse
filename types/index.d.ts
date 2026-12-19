export type Pasted = { n: number; file: string }
export type Preview = { tabs: string[]; active: number; showPath: boolean }

declare module 'claude-code' {
  interface PluginState {
    'glimpse': { copied: string; playing: string; loaded: number; preview: Shaped<Preview>; pdfPage: number; zoom: { z: number; x: number }; seen: number; pasted: Pasted[]; enlarged: string; hasFfmpeg: boolean; hasRsvg: boolean }
  }
}
