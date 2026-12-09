import type {
  AutoLayout,
  DocData,
  Effect,
  LayoutGrid,
  NodeType,
  Paint,
  Reaction,
  SceneNode,
  TextData,
} from '../types';

let counter = 0;
export function uid(prefix = 'n'): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${counter.toString(36)}`;
}

export const FRAME_TYPES: NodeType[] = ['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION'];
export const CONTAINER_TYPES: NodeType[] = ['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION', 'GROUP', 'BOOLEAN', 'PAGE'];
export const VECTORISH: NodeType[] = ['ELLIPSE', 'POLYGON', 'STAR', 'LINE', 'VECTOR', 'BOOLEAN'];

export const isFrameLike = (n: SceneNode | undefined) => !!n && FRAME_TYPES.includes(n.type);
export const isContainer = (n: SceneNode | undefined) => !!n && CONTAINER_TYPES.includes(n.type);

export function solid(color = '#D9D9D9', opacity = 1): Paint {
  return { id: uid('p'), type: 'SOLID', visible: true, opacity, color };
}

export function defaultEffect(type: Effect['type'] = 'DROP_SHADOW'): Effect {
  const blurOnly = type === 'LAYER_BLUR' || type === 'BACKGROUND_BLUR';
  return {
    id: uid('e'),
    type,
    visible: true,
    color: '#000000',
    opacity: 0.25,
    x: blurOnly ? 0 : 0,
    y: blurOnly ? 0 : 4,
    blur: 4,
    spread: 0,
  };
}

export function defaultGrid(type: LayoutGrid['type'] = 'COLUMNS'): LayoutGrid {
  return {
    id: uid('g'),
    type,
    visible: true,
    count: type === 'GRID' ? 0 : 12,
    gutter: 20,
    margin: type === 'GRID' ? 0 : 40,
    size: 10,
    align: 'STRETCH',
    color: type === 'GRID' ? '#FF0000' : '#FF0000',
    opacity: 0.1,
  };
}

export function defaultLayout(mode: AutoLayout['mode'] = 'VERTICAL'): AutoLayout {
  return {
    mode,
    gap: 10,
    rowGap: 10,
    wrap: false,
    padding: [10, 10, 10, 10],
    alignMain: 'start',
    alignCross: 'start',
    gridCols: 2,
    gridRows: 2,
    reverseZ: false,
  };
}

export function defaultText(characters = 'Text'): TextData {
  return {
    characters,
    fontFamily: 'Inter',
    fontWeight: 400,
    italic: false,
    fontSize: 16,
    lineHeight: { value: 0, unit: 'AUTO' },
    letterSpacing: { value: 0, unit: 'PERCENT' },
    paragraphSpacing: 0,
    align: 'left',
    valign: 'top',
    decoration: 'none',
    textCase: 'none',
    autoResize: 'WIDTH',
    maxLines: 1,
    listType: 'none',
  };
}

export function defaultReaction(): Reaction {
  return {
    id: uid('r'),
    trigger: 'ON_CLICK',
    delay: 800,
    action: 'NAVIGATE',
    transition: { type: 'INSTANT', direction: 'LEFT', duration: 300, easing: 'ease-out' },
    overlayPosition: 'CENTER',
    overlayCloseOnOutside: true,
    overlayBackground: 'rgba(0,0,0,0.4)',
  };
}

const TYPE_NAMES: Record<NodeType, string> = {
  PAGE: 'Page',
  FRAME: 'Frame',
  SECTION: 'Section',
  GROUP: 'Group',
  COMPONENT: 'Component',
  INSTANCE: 'Instance',
  RECTANGLE: 'Rectangle',
  ELLIPSE: 'Ellipse',
  POLYGON: 'Polygon',
  STAR: 'Star',
  LINE: 'Line',
  TEXT: 'Text',
  VECTOR: 'Vector',
  BOOLEAN: 'Union',
  SVG: 'SVG',
};

export function createNode(type: NodeType, props: Partial<SceneNode> = {}): SceneNode {
  const base: SceneNode = {
    id: uid(),
    type,
    name: TYPE_NAMES[type],
    parentId: null,
    children: [],
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    fills: [],
    strokes: [],
    strokeWeight: 1,
    strokeAlign: 'INSIDE',
    strokeStyle: 'solid',
    effects: [],
    radius: 0,
    constraints: { h: 'LEFT', v: 'TOP' },
    sizingH: 'FIXED',
    sizingV: 'FIXED',
    exportSettings: [],
  };
  switch (type) {
    case 'FRAME':
    case 'COMPONENT':
    case 'INSTANCE':
      base.fills = [solid('#FFFFFF')];
      base.clip = true;
      base.layoutGrids = [];
      base.layout = defaultLayout('NONE');
      break;
    case 'SECTION':
      base.fills = [solid('#F5F5F5')];
      base.clip = false;
      base.layout = defaultLayout('NONE');
      base.radius = 2;
      break;
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'POLYGON':
    case 'STAR':
    case 'VECTOR':
    case 'BOOLEAN':
      base.fills = [solid('#D9D9D9')];
      break;
    case 'LINE':
      base.height = 0;
      base.strokes = [solid('#000000')];
      base.strokeAlign = 'CENTER';
      base.strokeCap = 'NONE';
      break;
    case 'TEXT':
      base.fills = [solid('#000000')];
      base.text = defaultText();
      base.sizingH = 'HUG';
      base.sizingV = 'HUG';
      break;
  }
  if (type === 'POLYGON') base.pointCount = 3;
  if (type === 'STAR') {
    base.pointCount = 5;
    base.innerRadius = 0.38;
  }
  if (type === 'VECTOR') {
    base.strokes = [solid('#000000')];
    base.strokeAlign = 'CENTER';
    base.fills = [];
    base.vector = { paths: [] };
  }
  if (type === 'BOOLEAN') base.booleanOp = 'UNION';
  return { ...base, ...props, id: props.id ?? base.id };
}

export function createDoc(name = 'Untitled'): DocData {
  const page = createNode('PAGE', { name: 'Page 1', fills: [solid('#F5F5F5')], guides: [] });
  return {
    version: 1,
    id: uid('d'),
    name,
    pageIds: [page.id],
    nodes: { [page.id]: page },
    images: {},
    styles: [],
    collections: [],
    variables: [],
    comments: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

// ---------- tree helpers (work on plain objects or immer drafts) ----------

export function getPageOf(doc: DocData, id: string): string | null {
  let n: SceneNode | undefined = doc.nodes[id];
  while (n && n.type !== 'PAGE') n = n.parentId ? doc.nodes[n.parentId] : undefined;
  return n ? n.id : null;
}

export function ancestors(doc: DocData, id: string): string[] {
  const out: string[] = [];
  let n = doc.nodes[id];
  while (n && n.parentId) {
    out.push(n.parentId);
    n = doc.nodes[n.parentId];
  }
  return out;
}

export function isAncestor(doc: DocData, maybeAncestor: string, id: string): boolean {
  return ancestors(doc, id).includes(maybeAncestor);
}

export function descendants(doc: DocData, id: string, includeSelf = false): string[] {
  const out: string[] = includeSelf ? [id] : [];
  const stack = [...(doc.nodes[id]?.children ?? [])];
  while (stack.length) {
    const c = stack.shift()!;
    const n = doc.nodes[c];
    if (!n) continue;
    out.push(c);
    stack.push(...n.children);
  }
  return out;
}

export function detach(doc: DocData, id: string) {
  const n = doc.nodes[id];
  if (!n || !n.parentId) return;
  const p = doc.nodes[n.parentId];
  if (p) p.children = p.children.filter((c) => c !== id);
}

export function insertChild(doc: DocData, parentId: string, id: string, index?: number) {
  const p = doc.nodes[parentId];
  const n = doc.nodes[id];
  if (!p || !n) return;
  detach(doc, id);
  n.parentId = parentId;
  const i = index === undefined || index < 0 || index > p.children.length ? p.children.length : index;
  p.children.splice(i, 0, id);
}

export function removeNode(doc: DocData, id: string) {
  const all = descendants(doc, id, true);
  detach(doc, id);
  for (const d of all) delete doc.nodes[d];
}

/** Deep clone a subtree into new ids. Returns the new root id and an old->new id map. */
export function cloneSubtree(
  src: DocData,
  dst: DocData,
  id: string,
  parentId: string | null,
): { rootId: string; map: Record<string, string> } {
  const map: Record<string, string> = {};
  const walk = (oldId: string, newParent: string | null): string => {
    const n = src.nodes[oldId];
    const nid = uid();
    map[oldId] = nid;
    const copy: SceneNode = JSON.parse(JSON.stringify(n));
    copy.id = nid;
    copy.parentId = newParent;
    copy.children = [];
    dst.nodes[nid] = copy;
    copy.children = n.children.filter((c) => src.nodes[c]).map((c) => walk(c, nid));
    return nid;
  };
  const rootId = walk(id, parentId);
  // remap prototype destinations inside the clone
  for (const nid of Object.values(map)) {
    const n = dst.nodes[nid];
    n.reactions?.forEach((r) => {
      if (r.destinationId && map[r.destinationId]) r.destinationId = map[r.destinationId];
    });
  }
  return { rootId, map };
}

// ---------- colour helpers ----------

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length === 8) h = h.slice(0, 6);
  const v = parseInt(h || '000000', 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export function rgba(hex: string, a = 1): string {
  const { r, g, b } = hexToRgb(hex);
  if (a >= 1) return `#${hex.replace('#', '').slice(0, 6).toLowerCase()}`;
  return `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`;
}

export function normalizeHex(input: string): string | null {
  let h = input.replace('#', '').trim();
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  if (/^[0-9a-f]{1,2}$/i.test(h)) h = h.padStart(2, h).repeat(3).slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return `#${h.toUpperCase()}`;
}

export function rgbToHsv(r: number, g: number, b: number) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToRgb(h: number, s: number, v: number) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0,
    g = 0,
    b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'item'
  );
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const round = (v: number, p = 2) => Math.round(v * 10 ** p) / 10 ** p;
