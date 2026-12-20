import type { ClientModule } from 'claude-code'

// What the preview's picture hears from the pointer: `n` counts presses, `x` `y` is the cell pressed, `dx` `dy` how far
// the pointer has moved since, `isMoved` whether it ever moved, `isUp` whether the button came up. Each post says it all,
// since a later post in the same frame replaces one not yet delivered.
export type Pointer = { n: number; x: number; y: number; dx: number; dy: number; isMoved: boolean; isUp: boolean }
const held = new WeakMap<object, Pointer>()

// Draws nothing over the picture: it only listens.
const PicturePointer: ClientModule = (_props, surface) => {
  surface.onPointer(e => {
    const at = held.get(surface)
    if (e.type === 'down' && e.button === 'left') {
      const p = { n: (at?.n ?? 0) + 1, x: e.x, y: e.y, dx: 0, dy: 0, isMoved: false, isUp: false }
      held.set(surface, p)
      surface.post(p)
    } else if (at && !at.isUp && (e.type === 'move' || e.type === 'up')) {
      const dx = e.x - at.x
      const dy = e.y - at.y
      const p = { ...at, dx, dy, isMoved: at.isMoved || dx !== 0 || dy !== 0, isUp: e.type === 'up' }
      held.set(surface, p)
      surface.post(p)
    }
  })
  return surface.elements.Box({ width: surface.columns, height: surface.rows })
}
export default PicturePointer
