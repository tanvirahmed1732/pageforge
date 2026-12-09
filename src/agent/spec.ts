// Friendly layer properties used by the Claude/MCP tools, converted into the PageForge model.
// Pure: no DOM or browser APIs, so it runs in the browser tab and in Node (file mode).
import type { AutoLayout, DocData, Effect, NodeType, Paint, SceneNode, TextData } from '../types';
import { createNode, defaultLayout, defaultText, solid, uid } from '../doc/model';

export type Color = string;

export interface ShadowSpec {
  x?: number;
  y?: number;
  blur?: number;
  spread?: number;
  color?: Color;
  inner?: boolean;
}

export interface NodeProps {
  name?: string;
  x?: number;
  y?: number;
  width?: number | 'hug' | 'fill';
  height?: number | 'hug' | 'fill';
  minWidth?: number | null;
  maxWidth?: number | null;
  minHeight?: number | null;
  maxHeight?: number | null;
  rotation?: number;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  blendMode?: SceneNode['blendMode'];
  fill?: unknown;
  fills?: unknown[];
  stroke?: unknown;
  strokeWidth?: number;
  strokeAlign?: 'inside' | 'center' | 'outside';
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  strokeSides?: [number, number, number, number] | null;
  radius?: number | [number, number, number, number];
  shadow?: ShadowSpec | ShadowSpec[] | null;
  blur?: number;
  backgroundBlur?: number;
  layout?: 'row' | 'column' | 'horizontal' | 'vertical' | 'wrap' | 'grid' | 'none';
  gap?: number | 'auto';
  rowGap?: number;
  padding?: number | number[];
  align?: 'start' | 'center' | 'end' | 'space-between';
  crossAlign?: 'start' | 'center' | 'end' | 'stretch' | 'baseline';
  columns?: number;
  rows?: number;
  absolute?: boolean;
  constraints?: { horizontal?: string; vertical?: string };
  clip?: boolean;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number | string;
  italic?: boolean;
  lineHeight?: number | string;
  letterSpacing?: number | string;
  paragraphSpacing?: number;
  textAlign?: TextData['align'];
  verticalAlign?: 'top' | 'middle' | 'bottom';
  textCase?: TextData['textCase'];
  decoration?: TextData['decoration'];
  list?: 'none' | 'bullet' | 'number';
  maxLines?: number;
  textResize?: 'auto-width' | 'auto-height' | 'fixed' | 'truncate';
  color?: Color;
  image?: string;
  imageFit?: 'fill' | 'fit' | 'stretch' | 'tile';
  svg?: string;
  path?: string;
  pointCount?: number;
  innerRadius?: number;
  htmlTag?: string;
  link?: string;
  alt?: string;
  cssClass?: string;
  overflow?: 'none' | 'vertical' | 'horizontal' | 'both';
  sticky?: boolean;
  description?: string;
  flipX?: boolean;
  flipY?: boolean;
}

export interface NodeSpec extends NodeProps {
  type?: string;
  component?: string; // instance: component id or name
  variant?: Record<string, string>;
  textOverrides?: Record<string, string>;
  children?: NodeSpec[];
}

// ---------- colours and paints ----------

const NAMED: Record<string, string> = {
  white: '#FFFFFF',
  black: '#000000',
  red: '#FF0000',
  green: '#00A000',
  blue: '#0000FF',
  gray: '#808080',
  grey: '#808080',
  yellow: '#FFFF00',
  orange: '#FFA500',
  purple: '#800080',
  pink: '#FFC0CB',
};

/** Parse #rgb, #rrggbb, #rrggbbaa, rgb(), rgba() and a few names into hex + opacity. */
export function parseColor(input: string): { color: string; opacity: number } | null {
  const s = input.trim().toLowerCase();
  if (s === 'transparent' || s === 'none') return { color: '#000000', opacity: 0 };
  if (NAMED[s]) return { color: NAMED[s], opacity: 1 };
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const a = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
    return { color: `#${h.slice(0, 6).toUpperCase()}`, opacity: Math.round(a * 1000) / 1000 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const hx = (v: string) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, '0');
    let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    if (!Number.isFinite(a)) a = 1;
    return { color: `#${hx(m[1])}${hx(m[2])}${hx(m[3])}`.toUpperCase(), opacity: a };
  }
  return null;
}

function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Parse a CSS linear-/radial-/conic-gradient string. */
function parseGradient(s: string): Paint | null {
  const m = /^(linear|radial|conic)-gradient\((.*)\)$/i.exec(s.trim());
  if (!m) return null;
  const kind = m[1].toLowerCase();
  const parts = splitTopLevel(m[2]);
  let angle = kind === 'linear' ? 180 : 0;
  const first = parts[0] ?? '';
  const dirs: Record<string, number> = { 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270, 'to top right': 45, 'to bottom right': 135, 'to bottom left': 225, 'to top left': 315 };
  if (/deg$/.test(first) || /^from /.test(first) || dirs[first] !== undefined || /^(circle|ellipse|closest|farthest)/.test(first) || / at /.test(first)) {
    parts.shift();
    const deg = /(-?[\d.]+)deg/.exec(first);
    if (deg) angle = Number(deg[1]);
    else if (dirs[first] !== undefined) angle = dirs[first];
  }
  const stops = parts
    .map((p, i, arr) => {
      const pm = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(p.trim());
      const col = parseColor(pm?.[1] ?? p);
      if (!col) return null;
      const pos = pm?.[2] !== undefined ? Number(pm[2]) / 100 : arr.length > 1 ? i / (arr.length - 1) : 0;
      return { pos, color: col.color, opacity: col.opacity };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  if (stops.length < 2) return null;
  const type = kind === 'linear' ? 'GRADIENT_LINEAR' : kind === 'radial' ? 'GRADIENT_RADIAL' : 'GRADIENT_ANGULAR';
  return { id: uid('p'), type, visible: true, opacity: 1, angle, stops };
}

export function storeImage(d: DocData, dataUrl: string): string {
  for (const [k, v] of Object.entries(d.images)) if (v === dataUrl) return k;
  const id = uid('img');
  d.images[id] = dataUrl;
  return id;
}

const FIT: Record<string, Paint['scaleMode']> = { fill: 'FILL', fit: 'FIT', stretch: 'STRETCH', tile: 'TILE' };

/**
 * Accepts: "#hex", "rgba(...)", "linear-gradient(...)", {image, fit}, {color, opacity},
 * {type:'linear'|'radial'|'angular', angle, stops:[[color, pos]...]}, or a raw Paint.
 */
export function toPaint(d: DocData, v: unknown): Paint | null {
  if (v === null || v === undefined || v === false) return null;
  if (typeof v === 'string') {
    if (/gradient\(/i.test(v)) return parseGradient(v);
    if (v.startsWith('data:image/')) return { id: uid('p'), type: 'IMAGE', visible: true, opacity: 1, imageId: storeImage(d, v), scaleMode: 'FILL' };
    const c = parseColor(v);
    if (!c) throw new Error(`Unrecognised colour "${v}"`);
    return solid(c.color, c.opacity);
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.image === 'string') {
      if (!o.image.startsWith('data:image/')) throw new Error('Images must be data URLs (the MCP server converts URLs and file paths automatically)');
      return { id: uid('p'), type: 'IMAGE', visible: true, opacity: typeof o.opacity === 'number' ? o.opacity : 1, imageId: storeImage(d, o.image), scaleMode: FIT[String(o.fit ?? 'fill')] ?? 'FILL' };
    }
    if (typeof o.color === 'string' && !o.stops) {
      const c = parseColor(o.color);
      if (!c) throw new Error(`Unrecognised colour "${o.color}"`);
      return solid(c.color, typeof o.opacity === 'number' ? o.opacity : c.opacity);
    }
    if (Array.isArray(o.stops)) {
      const kind = String(o.type ?? 'linear').toLowerCase();
      const type = kind.includes('radial') ? 'GRADIENT_RADIAL' : kind.includes('angular') || kind.includes('conic') ? 'GRADIENT_ANGULAR' : kind.includes('diamond') ? 'GRADIENT_DIAMOND' : 'GRADIENT_LINEAR';
      const stops = (o.stops as unknown[]).map((s, i, arr) => {
        const [col, pos] = Array.isArray(s) ? s : [(s as Record<string, unknown>).color, (s as Record<string, unknown>).position ?? (s as Record<string, unknown>).pos];
        const c = parseColor(String(col)) ?? { color: '#000000', opacity: 1 };
        return { color: c.color, opacity: c.opacity, pos: typeof pos === 'number' ? (pos > 1 ? pos / 100 : pos) : i / Math.max(1, arr.length - 1) };
      });
      return { id: uid('p'), type, visible: true, opacity: typeof o.opacity === 'number' ? o.opacity : 1, angle: typeof o.angle === 'number' ? o.angle : type === 'GRADIENT_LINEAR' ? 180 : 0, stops };
    }
    if (typeof o.type === 'string' && ['SOLID', 'GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND', 'IMAGE'].includes(o.type)) {
      const raw = o as unknown as Paint;
      return { ...raw, visible: raw.visible ?? true, opacity: raw.opacity ?? 1, id: uid('p') };
    }
  }
  throw new Error(`Unrecognised paint ${JSON.stringify(v).slice(0, 80)}`);
}

function paints(d: DocData, v: unknown): Paint[] {
  if (v === null || v === undefined || v === false) return [];
  const list = Array.isArray(v) ? v : [v];
  return list.map((x) => toPaint(d, x)).filter((p): p is Paint => !!p && !(p.type === 'SOLID' && p.opacity === 0));
}

function shadowEffects(v: NodeProps['shadow']): Effect[] {
  if (!v) return [];
  const list = Array.isArray(v) ? v : [v];
  return list.map((s) => {
    const c = parseColor(s.color ?? 'rgba(0,0,0,0.25)') ?? { color: '#000000', opacity: 0.25 };
    return { id: uid('e'), type: s.inner ? 'INNER_SHADOW' : 'DROP_SHADOW', visible: true, color: c.color, opacity: c.opacity, x: s.x ?? 0, y: s.y ?? 4, blur: s.blur ?? 8, spread: s.spread ?? 0 };
  });
}

const WEIGHT_NAMES: Record<string, number> = { thin: 100, extralight: 200, light: 300, regular: 400, normal: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 };

function hconstraint(v?: string): SceneNode['constraints']['h'] | undefined {
  if (!v) return undefined;
  const k = v.toUpperCase().replace(/[\s&-]+/g, '_');
  return ({ LEFT: 'LEFT', RIGHT: 'RIGHT', LEFT_RIGHT: 'LEFT_RIGHT', CENTER: 'CENTER', SCALE: 'SCALE', STRETCH: 'LEFT_RIGHT' } as const)[k as 'LEFT'];
}
function vconstraint(v?: string): SceneNode['constraints']['v'] | undefined {
  if (!v) return undefined;
  const k = v.toUpperCase().replace(/[\s&-]+/g, '_');
  return ({ TOP: 'TOP', BOTTOM: 'BOTTOM', TOP_BOTTOM: 'TOP_BOTTOM', CENTER: 'CENTER', SCALE: 'SCALE', STRETCH: 'TOP_BOTTOM' } as const)[k as 'TOP'];
}

function applySize(n: SceneNode, axis: 'H' | 'V', v: number | 'hug' | 'fill' | undefined) {
  if (v === undefined) return;
  const key = axis === 'H' ? 'sizingH' : 'sizingV';
  if (v === 'hug') n[key] = 'HUG';
  else if (v === 'fill') n[key] = 'FILL';
  else {
    n[key] = 'FIXED';
    if (axis === 'H') n.width = Math.max(0.01, v);
    else n.height = Math.max(n.type === 'LINE' ? 0 : 0.01, v);
  }
}

function syncTextResize(n: SceneNode) {
  if (!n.text) return;
  if (n.sizingH === 'HUG') n.text.autoResize = 'WIDTH';
  else if (n.sizingV === 'HUG') {
    if (n.text.autoResize !== 'TRUNCATE') n.text.autoResize = 'HEIGHT';
  } else if (n.text.autoResize === 'WIDTH' || n.text.autoResize === 'HEIGHT') n.text.autoResize = 'NONE';
}

/** Apply friendly props to a node (in place). Returns the keys changed, for instance overrides. */
export function applyProps(d: DocData, n: SceneNode, p: NodeProps): string[] {
  const changed = new Set<string>();
  const set = <K extends keyof SceneNode>(k: K, v: SceneNode[K]) => {
    n[k] = v;
    changed.add(k as string);
  };
  if (p.name !== undefined) set('name', p.name);
  if (p.x !== undefined) set('x', p.x);
  if (p.y !== undefined) set('y', p.y);
  if (p.rotation !== undefined) set('rotation', p.rotation);
  if (p.opacity !== undefined) set('opacity', p.opacity > 1 ? p.opacity / 100 : p.opacity);
  if (p.visible !== undefined) set('visible', p.visible);
  if (p.locked !== undefined) set('locked', p.locked);
  if (p.blendMode !== undefined) set('blendMode', p.blendMode);
  if (p.flipX !== undefined) set('flipX', p.flipX);
  if (p.flipY !== undefined) set('flipY', p.flipY);
  if (p.width !== undefined) {
    applySize(n, 'H', p.width);
    changed.add('width');
  }
  if (p.height !== undefined) {
    applySize(n, 'V', p.height);
    changed.add('height');
  }
  for (const [k, key] of [['minWidth', 'minW'], ['maxWidth', 'maxW'], ['minHeight', 'minH'], ['maxHeight', 'maxH']] as const) if (p[k] !== undefined) set(key, p[k] || null);

  // text
  if (n.text) {
    const t = n.text;
    const tset = (k: keyof TextData, v: unknown) => {
      (t as unknown as Record<string, unknown>)[k] = v;
      changed.add(`text.${k}`);
    };
    if (p.text !== undefined) tset('characters', String(p.text));
    if (p.fontFamily !== undefined) tset('fontFamily', p.fontFamily);
    if (p.fontSize !== undefined) tset('fontSize', p.fontSize);
    if (p.fontWeight !== undefined) tset('fontWeight', typeof p.fontWeight === 'number' ? p.fontWeight : WEIGHT_NAMES[String(p.fontWeight).toLowerCase().replace(/[\s-]/g, '')] ?? 400);
    if (p.italic !== undefined) tset('italic', p.italic);
    if (p.lineHeight !== undefined) {
      const v = p.lineHeight;
      tset('lineHeight', v === 'auto' ? { value: 0, unit: 'AUTO' } : typeof v === 'string' && v.endsWith('%') ? { value: parseFloat(v), unit: 'PERCENT' } : typeof v === 'number' && v < 4 ? { value: v * 100, unit: 'PERCENT' } : { value: parseFloat(String(v)), unit: 'PX' });
    }
    if (p.letterSpacing !== undefined) {
      const v = p.letterSpacing;
      tset('letterSpacing', typeof v === 'string' && v.endsWith('%') ? { value: parseFloat(v), unit: 'PERCENT' } : typeof v === 'string' && v.endsWith('em') ? { value: parseFloat(v) * 100, unit: 'PERCENT' } : { value: parseFloat(String(v)), unit: 'PX' });
    }
    if (p.paragraphSpacing !== undefined) tset('paragraphSpacing', p.paragraphSpacing);
    if (p.textAlign !== undefined) tset('align', p.textAlign);
    if (p.verticalAlign !== undefined) tset('valign', p.verticalAlign);
    if (p.textCase !== undefined) tset('textCase', p.textCase);
    if (p.decoration !== undefined) tset('decoration', p.decoration);
    if (p.list !== undefined) tset('listType', p.list);
    if (p.maxLines !== undefined) tset('maxLines', p.maxLines);
    if (p.color !== undefined && p.fill === undefined) set('fills', paints(d, p.color));
    if (p.textResize !== undefined) {
      const m = { 'auto-width': 'WIDTH', 'auto-height': 'HEIGHT', fixed: 'NONE', truncate: 'TRUNCATE' } as const;
      tset('autoResize', m[p.textResize]);
      if (t.autoResize === 'WIDTH') {
        n.sizingH = 'HUG';
        n.sizingV = 'HUG';
      } else if (t.autoResize === 'HEIGHT') {
        if (n.sizingH === 'HUG') n.sizingH = 'FIXED';
        n.sizingV = 'HUG';
      } else {
        if (n.sizingH === 'HUG') n.sizingH = 'FIXED';
        if (n.sizingV === 'HUG') n.sizingV = 'FIXED';
      }
    } else if (p.width !== undefined || p.height !== undefined) syncTextResize(n);
  }

  // paints
  if (p.fills !== undefined) set('fills', paints(d, p.fills));
  else if (p.fill !== undefined) set('fills', paints(d, p.fill));
  if (p.image !== undefined) {
    set('fills', [{ id: uid('p'), type: 'IMAGE', visible: true, opacity: 1, imageId: storeImage(d, p.image), scaleMode: FIT[p.imageFit ?? 'fill'] ?? 'FILL' }]);
  } else if (p.imageFit !== undefined) {
    set('fills', n.fills.map((f) => (f.type === 'IMAGE' ? { ...f, scaleMode: FIT[p.imageFit!] ?? 'FILL' } : f)));
  }
  if (p.stroke !== undefined) {
    if (p.stroke && typeof p.stroke === 'object' && !Array.isArray(p.stroke) && ('width' in (p.stroke as object) || 'align' in (p.stroke as object))) {
      const s = p.stroke as { color?: string; width?: number; align?: string; style?: string };
      set('strokes', paints(d, s.color ?? '#000000'));
      if (s.width !== undefined) set('strokeWeight', s.width);
      if (s.align) set('strokeAlign', s.align.toUpperCase() as SceneNode['strokeAlign']);
      if (s.style) set('strokeStyle', s.style as SceneNode['strokeStyle']);
    } else set('strokes', paints(d, p.stroke));
    if (n.strokes.length && !n.strokeWeight) set('strokeWeight', 1);
  }
  if (p.strokeWidth !== undefined) set('strokeWeight', p.strokeWidth);
  if (p.strokeAlign !== undefined) set('strokeAlign', p.strokeAlign.toUpperCase() as SceneNode['strokeAlign']);
  if (p.strokeStyle !== undefined) set('strokeStyle', p.strokeStyle);
  if (p.strokeSides !== undefined) set('strokeSides', p.strokeSides);
  if (p.radius !== undefined) {
    if (Array.isArray(p.radius)) {
      set('radii', p.radius as [number, number, number, number]);
      set('radius', p.radius[0]);
    } else {
      set('radius', p.radius);
      set('radii', null);
    }
  }

  // effects
  if (p.shadow !== undefined || p.blur !== undefined || p.backgroundBlur !== undefined) {
    let effects = n.effects.slice();
    if (p.shadow !== undefined) effects = [...effects.filter((e) => e.type !== 'DROP_SHADOW' && e.type !== 'INNER_SHADOW'), ...shadowEffects(p.shadow)];
    if (p.blur !== undefined) effects = [...effects.filter((e) => e.type !== 'LAYER_BLUR'), ...(p.blur ? [{ id: uid('e'), type: 'LAYER_BLUR' as const, visible: true, color: '#000000', opacity: 1, x: 0, y: 0, blur: p.blur, spread: 0 }] : [])];
    if (p.backgroundBlur !== undefined) effects = [...effects.filter((e) => e.type !== 'BACKGROUND_BLUR'), ...(p.backgroundBlur ? [{ id: uid('e'), type: 'BACKGROUND_BLUR' as const, visible: true, color: '#000000', opacity: 1, x: 0, y: 0, blur: p.backgroundBlur, spread: 0 }] : [])];
    set('effects', effects);
  }

  // auto layout
  const layoutKeys = ['layout', 'gap', 'rowGap', 'padding', 'align', 'crossAlign', 'columns', 'rows'] as const;
  if (layoutKeys.some((k) => p[k] !== undefined) && (n.type === 'FRAME' || n.type === 'COMPONENT' || n.type === 'INSTANCE' || n.type === 'SECTION')) {
    const L: AutoLayout = { ...(n.layout ?? defaultLayout('NONE')) };
    if (p.layout !== undefined) {
      const mode = { row: 'HORIZONTAL', horizontal: 'HORIZONTAL', wrap: 'HORIZONTAL', column: 'VERTICAL', vertical: 'VERTICAL', grid: 'GRID', none: 'NONE' } as const;
      const wasNone = L.mode === 'NONE';
      L.mode = mode[p.layout] ?? 'NONE';
      L.wrap = p.layout === 'wrap';
      if (wasNone && L.mode !== 'NONE' && p.padding === undefined) L.padding = [0, 0, 0, 0];
      if (wasNone && L.mode !== 'NONE' && p.gap === undefined) L.gap = 0;
    }
    if (p.gap !== undefined) {
      if (p.gap === 'auto') {
        L.alignMain = 'space-between';
        L.autoGap = true;
      } else L.gap = p.gap;
    }
    if (p.rowGap !== undefined) L.rowGap = p.rowGap;
    if (p.padding !== undefined) {
      const v = p.padding;
      L.padding = typeof v === 'number' ? [v, v, v, v] : v.length === 2 ? [v[0], v[1], v[0], v[1]] : v.length === 3 ? [v[0], v[1], v[2], v[1]] : [v[0], v[1], v[2], v[3]];
    }
    if (p.align !== undefined) {
      L.alignMain = p.align;
      L.autoGap = p.align === 'space-between' ? true : L.autoGap;
    }
    if (p.crossAlign !== undefined) L.alignCross = p.crossAlign;
    if (p.columns !== undefined) L.gridCols = p.columns;
    if (p.rows !== undefined) L.gridRows = p.rows;
    set('layout', L);
  }
  if (p.absolute !== undefined) set('absolute', p.absolute);
  if (p.constraints) {
    set('constraints', { h: hconstraint(p.constraints.horizontal) ?? n.constraints.h, v: vconstraint(p.constraints.vertical) ?? n.constraints.v });
  }
  if (p.clip !== undefined) set('clip', p.clip);
  if (p.overflow !== undefined) set('overflow', p.overflow.toUpperCase() as SceneNode['overflow']);
  if (p.sticky !== undefined) set('fixedOnScroll', p.sticky);

  // web
  if (p.htmlTag !== undefined) set('htmlTag', p.htmlTag || undefined);
  if (p.link !== undefined) set('link', p.link || undefined);
  if (p.alt !== undefined) set('altText', p.alt || undefined);
  if (p.cssClass !== undefined) set('htmlClass', p.cssClass || undefined);
  if (p.description !== undefined) set('description', p.description);

  // shapes
  if (p.svg !== undefined) set('svg', p.svg);
  if (p.pointCount !== undefined) set('pointCount', p.pointCount);
  if (p.innerRadius !== undefined) set('innerRadius', p.innerRadius);
  return [...changed];
}

// ---------- spec → nodes ----------

const TYPE_ALIASES: Record<string, NodeType> = {
  frame: 'FRAME',
  section: 'SECTION',
  group: 'GROUP',
  rect: 'RECTANGLE',
  rectangle: 'RECTANGLE',
  box: 'RECTANGLE',
  ellipse: 'ELLIPSE',
  circle: 'ELLIPSE',
  line: 'LINE',
  text: 'TEXT',
  image: 'RECTANGLE',
  svg: 'SVG',
  icon: 'SVG',
  vector: 'VECTOR',
  path: 'VECTOR',
  polygon: 'POLYGON',
  triangle: 'POLYGON',
  star: 'STAR',
  component: 'COMPONENT',
  instance: 'INSTANCE',
};

export function resolveType(t: string | undefined, spec: NodeSpec): NodeType {
  if (!t) {
    if (spec.text !== undefined) return 'TEXT';
    if (spec.component) return 'INSTANCE';
    if (spec.svg) return 'SVG';
    if (spec.image && !spec.children?.length) return 'RECTANGLE';
    return 'FRAME';
  }
  const k = TYPE_ALIASES[t.toLowerCase()] ?? (t.toUpperCase() as NodeType);
  if (!Object.values(TYPE_ALIASES).includes(k)) throw new Error(`Unknown layer type "${t}". Use one of: ${Object.keys(TYPE_ALIASES).join(', ')}`);
  return k;
}

/** Defaults applied before user props, by type and context. */
export function baseNode(type: NodeType, spec: NodeSpec, parent: SceneNode | undefined): SceneNode {
  const n = createNode(type);
  const topLevel = !parent || parent.type === 'PAGE' || parent.type === 'SECTION';
  const parentFlow = !!parent?.layout && parent.layout.mode !== 'NONE' && parent.type !== 'PAGE';
  switch (type) {
    case 'FRAME':
    case 'COMPONENT':
      if (!topLevel && spec.fill === undefined && spec.fills === undefined) n.fills = [];
      if (type === 'COMPONENT') n.fills = spec.fill === undefined && spec.fills === undefined ? [] : n.fills;
      n.clip = topLevel;
      if (spec.layout && spec.layout !== 'none') {
        if (spec.width === undefined) n.sizingH = topLevel ? 'FIXED' : 'HUG';
        if (spec.height === undefined) n.sizingV = 'HUG';
        if (topLevel && spec.width === undefined) n.width = 1440;
      }
      break;
    case 'TEXT':
      n.text = defaultText('');
      n.fills = [solid('#000000')];
      if (spec.width === undefined) {
        n.sizingH = 'HUG';
        n.sizingV = 'HUG';
      }
      n.name = (spec.text ?? 'Text').split('\n')[0].slice(0, 40) || 'Text';
      break;
    case 'SVG':
      n.fills = [];
      break;
    case 'VECTOR':
      n.fills = spec.fill === undefined ? [] : n.fills;
      break;
  }
  if ((spec.type ?? '').toLowerCase() === 'image' || (type === 'RECTANGLE' && spec.image)) {
    n.name = 'Image';
    n.htmlTag = 'img';
    if (spec.width === undefined) n.width = 400;
    if (spec.height === undefined) n.height = 300;
  }
  if ((spec.type ?? '').toLowerCase() === 'triangle') n.pointCount = 3;
  if (type === 'LINE') n.height = 0;
  if (parentFlow && type !== 'TEXT' && spec.width === undefined && type !== 'FRAME') n.sizingH = 'FIXED';
  return n;
}

export { uid };
