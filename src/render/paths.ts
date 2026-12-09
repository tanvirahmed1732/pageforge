import paper from 'paper';
import type { DocData, SceneNode, VPath } from '../types';

let paperReady = false;
function ensurePaper() {
  if (paperReady) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  paper.setup(canvas);
  paperReady = true;
}

const f = (n: number) => +n.toFixed(3);

export function rectPath(w: number, h: number, radii: [number, number, number, number]): string {
  const max = Math.min(w, h) / 2;
  const [tl, tr, br, bl] = radii.map((r) => Math.max(0, Math.min(r, max)));
  return [
    `M${f(tl)} 0`,
    `H${f(w - tr)}`,
    tr ? `A${f(tr)} ${f(tr)} 0 0 1 ${f(w)} ${f(tr)}` : '',
    `V${f(h - br)}`,
    br ? `A${f(br)} ${f(br)} 0 0 1 ${f(w - br)} ${f(h)}` : '',
    `H${f(bl)}`,
    bl ? `A${f(bl)} ${f(bl)} 0 0 1 0 ${f(h - bl)}` : '',
    `V${f(tl)}`,
    tl ? `A${f(tl)} ${f(tl)} 0 0 1 ${f(tl)} 0` : '',
    'Z',
  ]
    .filter(Boolean)
    .join(' ');
}

export function ellipsePath(w: number, h: number, arc?: SceneNode['arc']): string {
  const rx = w / 2;
  const ry = h / 2;
  const cx = rx;
  const cy = ry;
  if (!arc || (arc.sweep >= 360 && !arc.inner)) {
    return `M${f(cx - rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)} Z`;
  }
  const sweep = Math.max(0.01, Math.min(360, arc.sweep));
  const a0 = (arc.start * Math.PI) / 180;
  const a1 = ((arc.start + sweep) * Math.PI) / 180;
  const pt = (a: number, k: number) => [cx + rx * k * Math.cos(a), cy + ry * k * Math.sin(a)];
  const large = sweep > 180 ? 1 : 0;
  if (sweep >= 360) {
    // ring
    const k = arc.inner;
    return (
      ellipsePath(w, h) +
      ` M${f(cx - rx * k)} ${f(cy)} A${f(rx * k)} ${f(ry * k)} 0 1 1 ${f(cx + rx * k)} ${f(cy)} A${f(rx * k)} ${f(ry * k)} 0 1 1 ${f(cx - rx * k)} ${f(cy)} Z`
    );
  }
  const [x0, y0] = pt(a0, 1);
  const [x1, y1] = pt(a1, 1);
  if (!arc.inner) {
    return `M${f(cx)} ${f(cy)} L${f(x0)} ${f(y0)} A${f(rx)} ${f(ry)} 0 ${large} 1 ${f(x1)} ${f(y1)} Z`;
  }
  const k = arc.inner;
  const [ix1, iy1] = pt(a1, k);
  const [ix0, iy0] = pt(a0, k);
  return `M${f(x0)} ${f(y0)} A${f(rx)} ${f(ry)} 0 ${large} 1 ${f(x1)} ${f(y1)} L${f(ix1)} ${f(iy1)} A${f(rx * k)} ${f(ry * k)} 0 ${large} 0 ${f(ix0)} ${f(iy0)} Z`;
}

export function polygonPoints(w: number, h: number, count: number, inner?: number): [number, number][] {
  const n = Math.max(3, Math.round(count));
  const pts: [number, number][] = [];
  const steps = inner !== undefined ? n * 2 : n;
  for (let i = 0; i < steps; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / steps;
    const k = inner !== undefined && i % 2 === 1 ? inner : 1;
    pts.push([w / 2 + (w / 2) * k * Math.cos(a), h / 2 + (h / 2) * k * Math.sin(a)]);
  }
  return pts;
}

export function pointsPath(pts: [number, number][]): string {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join(' ') + ' Z';
}

export function vectorPathD(paths: VPath[]): string {
  const out: string[] = [];
  for (const p of paths) {
    if (!p.points.length) continue;
    const pts = p.points;
    out.push(`M${f(pts[0].x)} ${f(pts[0].y)}`);
    const seg = (a: (typeof pts)[0], b: (typeof pts)[0]) => {
      if (a.out || b.in) {
        const c1 = a.out ?? a;
        const c2 = b.in ?? b;
        out.push(`C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(b.x)} ${f(b.y)}`);
      } else out.push(`L${f(b.x)} ${f(b.y)}`);
    };
    for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]);
    if (p.closed && pts.length > 1) {
      seg(pts[pts.length - 1], pts[0]);
      out.push('Z');
    }
  }
  return out.join(' ');
}

export function nodeRadii(n: SceneNode): [number, number, number, number] {
  return n.radii ?? [n.radius, n.radius, n.radius, n.radius];
}

/** Path of a node in its own local space (0..w, 0..h). */
export function shapePath(doc: DocData, n: SceneNode): string {
  switch (n.type) {
    case 'RECTANGLE':
    case 'FRAME':
    case 'COMPONENT':
    case 'INSTANCE':
    case 'SECTION':
      return rectPath(n.width, n.height, nodeRadii(n));
    case 'ELLIPSE':
      return ellipsePath(n.width, n.height, n.arc);
    case 'POLYGON':
      return pointsPath(polygonPoints(n.width, n.height, n.pointCount ?? 3));
    case 'STAR':
      return pointsPath(polygonPoints(n.width, n.height, n.pointCount ?? 5, n.innerRadius ?? 0.38));
    case 'LINE':
      return `M0 0 L${f(n.width)} 0`;
    case 'VECTOR':
      return vectorPathD(n.vector?.paths ?? []);
    case 'BOOLEAN':
      return booleanPath(doc, n);
    case 'GROUP': {
      // union-less concatenation of children (used for masks)
      return n.children
        .map((c) => doc.nodes[c])
        .filter(Boolean)
        .map((c) => transformPath(shapePath(doc, c), c))
        .join(' ');
    }
    default:
      return rectPath(n.width, n.height, [0, 0, 0, 0]);
  }
}

/** Transform a child's local path into its parent's space (translate + rotate about centre). */
export function transformPath(d: string, n: SceneNode): string {
  if (!d) return '';
  ensurePaper();
  const item = paper.PathItem.create(d);
  const center = new paper.Point(n.width / 2, n.height / 2);
  if (n.flipX || n.flipY) item.scale(n.flipX ? -1 : 1, n.flipY ? -1 : 1, center);
  if (n.rotation) item.rotate(n.rotation, center);
  item.translate(new paper.Point(n.x, n.y));
  const out = item.pathData;
  item.remove();
  return out;
}

const boolCache = new Map<string, { key: string; d: string }>();

function geometryKey(doc: DocData, id: string): string {
  const k = doc.nodes[id];
  if (!k) return '';
  return (
    JSON.stringify([k.type, k.visible, k.x, k.y, k.width, k.height, k.rotation, k.flipX, k.flipY, k.radius, k.radii, k.vector, k.pointCount, k.innerRadius, k.arc, k.booleanOp]) +
    '[' + k.children.map((c) => geometryKey(doc, c)).join(',') + ']'
  );
}

export function booleanPath(doc: DocData, n: SceneNode): string {
  const kids = n.children.map((c) => doc.nodes[c]).filter((c) => c && c.visible && c.type !== 'TEXT');
  const key = geometryKey(doc, n.id) + n.booleanOp;
  const cached = boolCache.get(n.id);
  if (cached && cached.key === key) return cached.d;
  if (!kids.length) return '';
  ensurePaper();
  let acc: paper.PathItem | null = null;
  for (const k of kids) {
    const d = transformPath(shapePath(doc, k), k);
    if (!d) continue;
    const item = paper.PathItem.create(d);
    if (!acc) {
      acc = item;
      continue;
    }
    let next: paper.PathItem;
    switch (n.booleanOp) {
      case 'SUBTRACT':
        next = acc.subtract(item);
        break;
      case 'INTERSECT':
        next = acc.intersect(item);
        break;
      case 'EXCLUDE':
        next = acc.exclude(item);
        break;
      default:
        next = acc.unite(item);
    }
    acc.remove();
    item.remove();
    acc = next;
  }
  const d = acc ? acc.pathData : '';
  acc?.remove();
  boolCache.set(n.id, { key, d });
  return d;
}

export function pathBounds(d: string): { x: number; y: number; w: number; h: number } | null {
  if (!d) return null;
  ensurePaper();
  const item = paper.PathItem.create(d);
  const b = item.bounds;
  item.remove();
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

export function translatePath(d: string, dx: number, dy: number): string {
  ensurePaper();
  const item = paper.PathItem.create(d);
  item.translate(new paper.Point(dx, dy));
  const out = item.pathData;
  item.remove();
  return out;
}

/** Convert an SVG path string into editable VPaths. */
export function pathToVPaths(d: string): VPath[] {
  ensurePaper();
  const item = paper.PathItem.create(d);
  const paths: paper.Path[] = item instanceof paper.CompoundPath ? (item.children as paper.Path[]) : [item as paper.Path];
  const out: VPath[] = paths.map((p) => ({
    closed: p.closed,
    points: p.segments.map((s) => {
      const pt: VPath['points'][0] = { x: f(s.point.x), y: f(s.point.y) };
      if (!s.handleIn.isZero()) pt.in = { x: f(s.point.x + s.handleIn.x), y: f(s.point.y + s.handleIn.y) };
      if (!s.handleOut.isZero()) pt.out = { x: f(s.point.x + s.handleOut.x), y: f(s.point.y + s.handleOut.y) };
      return pt;
    }),
  }));
  item.remove();
  return out;
}

/** Simplify a freehand stroke into a smooth path using paper's simplify. */
export function simplifyStroke(points: { x: number; y: number }[]): VPath {
  ensurePaper();
  const p = new paper.Path(points.map((q) => new paper.Point(q.x, q.y)));
  p.simplify(2.5);
  const d = p.pathData;
  p.remove();
  return pathToVPaths(d)[0] ?? { closed: false, points: [] };
}
