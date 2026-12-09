import type { DocData, Rect, SceneNode } from '../types';

export function rotatePoint(px: number, py: number, cx: number, cy: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const dx = px - cx;
  const dy = py - cy;
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}

/** Axis-aligned bounds of a node (rotated about its centre) in its parent's space. */
export function rotatedBounds(n: Pick<SceneNode, 'x' | 'y' | 'width' | 'height' | 'rotation'>): Rect {
  if (!n.rotation) return { x: n.x, y: n.y, w: n.width, h: n.height };
  const cx = n.x + n.width / 2;
  const cy = n.y + n.height / 2;
  const pts = [
    rotatePoint(n.x, n.y, cx, cy, n.rotation),
    rotatePoint(n.x + n.width, n.y, cx, cy, n.rotation),
    rotatePoint(n.x + n.width, n.y + n.height, cx, cy, n.rotation),
    rotatePoint(n.x, n.y + n.height, cx, cy, n.rotation),
  ];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function unionRects(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function rectsIntersect(a: Rect, b: Rect) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function rectContains(a: Rect, b: Rect) {
  return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
}

export function pointInRect(px: number, py: number, r: Rect) {
  return px >= r.x && py >= r.y && px <= r.x + r.w && py <= r.y + r.h;
}

/** Data-based absolute position (canvas space) of a node's unrotated top-left corner. */
export function dataAbsPos(doc: DocData, id: string): { x: number; y: number } {
  let x = 0,
    y = 0;
  let n: SceneNode | undefined = doc.nodes[id];
  while (n && n.type !== 'PAGE') {
    x += n.x;
    y += n.y;
    n = n.parentId ? doc.nodes[n.parentId] : undefined;
  }
  return { x, y };
}

// ---------- layout readback ----------

/** Absolute (canvas-space) unrotated boxes of rendered nodes, measured from the DOM. */
export const layoutMap = new Map<string, Rect & { rot: number }>();
/** Rendered elements by node id (editor canvas only). */
export const elementMap = new Map<string, HTMLElement>();

export function nodeBox(doc: DocData, id: string): Rect & { rot: number } {
  const m = layoutMap.get(id);
  if (m) return m;
  const n = doc.nodes[id];
  if (!n) return { x: 0, y: 0, w: 0, h: 0, rot: 0 };
  // fall back to parent's measured box + data offset
  const parentBox = n.parentId && doc.nodes[n.parentId]?.type !== 'PAGE' ? nodeBox(doc, n.parentId) : { x: 0, y: 0, rot: 0 };
  return { x: parentBox.x + n.x, y: parentBox.y + n.y, w: n.width, h: n.height, rot: n.rotation + (parentBox.rot || 0) };
}

/** Axis-aligned bounds in canvas space, accounting for rotation. */
export function nodeAABB(doc: DocData, id: string): Rect {
  const b = nodeBox(doc, id);
  return rotatedBounds({ x: b.x, y: b.y, width: b.w, height: b.h, rotation: b.rot });
}

export function measureLayout(worldEl: HTMLElement | null, zoom: number, doc: DocData) {
  layoutMap.clear();
  if (!worldEl) return;
  const origin = worldEl.getBoundingClientRect();
  // parents first so rotated children can fall back to their parent's box
  const ids = [...elementMap.keys()].sort((a, b) => depthOf(doc, a) - depthOf(doc, b));
  for (const id of ids) {
    const el = elementMap.get(id)!;
    if (!el.isConnected || !doc.nodes[id]) {
      elementMap.delete(id);
      continue;
    }
    const rot = Number(el.dataset.rot || 0);
    const parentRot = Number(el.dataset.prot || 0);
    if (!rot && !parentRot) {
      const r = el.getBoundingClientRect();
      layoutMap.set(id, { x: (r.left - origin.left) / zoom, y: (r.top - origin.top) / zoom, w: r.width / zoom, h: r.height / zoom, rot: 0 });
    } else {
      const n = doc.nodes[id];
      const pb = n.parentId ? layoutMap.get(n.parentId) : undefined;
      const px = pb ? pb.x : 0;
      const py = pb ? pb.y : 0;
      const parent = n.parentId ? doc.nodes[n.parentId] : undefined;
      const inFlow = !!parent?.layout && parent.layout.mode !== 'NONE' && !n.absolute;
      layoutMap.set(id, {
        x: px + (inFlow ? el.offsetLeft : n.x),
        y: py + (inFlow ? el.offsetTop : n.y),
        w: n.sizingH === 'FIXED' ? n.width : el.offsetWidth,
        h: n.sizingV === 'FIXED' ? n.height : el.offsetHeight,
        rot,
      });
    }
  }
}

function depthOf(doc: DocData, id: string) {
  let d = 0;
  let n = doc.nodes[id];
  while (n && n.parentId) {
    d++;
    n = doc.nodes[n.parentId];
  }
  return d;
}
