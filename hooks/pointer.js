const held = new WeakMap();
// Draws nothing over the picture: it only listens.
const PicturePointer = (_props, surface) => {
    surface.onPointer(e => {
        const at = held.get(surface);
        if (e.type === 'down' && e.button === 'left') {
            const p = { n: (at?.n ?? 0) + 1, x: e.x, y: e.y, dx: 0, dy: 0, isMoved: false, isUp: false };
            held.set(surface, p);
            surface.post(p);
        }
        else if (at && !at.isUp && (e.type === 'move' || e.type === 'up')) {
            const dx = e.x - at.x;
            const dy = e.y - at.y;
            const p = { ...at, dx, dy, isMoved: at.isMoved || dx !== 0 || dy !== 0, isUp: e.type === 'up' };
            held.set(surface, p);
            surface.post(p);
        }
    });
    return surface.elements.Box({ width: surface.columns, height: surface.rows });
};
export default PicturePointer;
