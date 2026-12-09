import type { DocData, NodeType, Paint, Rect, SceneNode, TextData } from '../types';
import { get, set, toast, update } from './store';
import {
  cloneSubtree,
  createNode,
  defaultLayout,
  descendants,
  detach,
  getPageOf,
  insertChild,
  isAncestor,
  isContainer,
  isFrameLike,
  removeNode,
  solid,
  uid,
} from '../doc/model';
import { layoutMap, nodeAABB, nodeBox, rotatedBounds, unionRects } from '../doc/geometry';
import { pathBounds, pathToVPaths, shapePath, transformPath, translatePath } from '../render/paths';
import { syncInstance } from './postprocess';

// ---------- viewport (set by the canvas) ----------

export const viewport = { w: 1200, h: 800, left: 0, top: 0 };

export function screenToCanvas(sx: number, sy: number) {
  const { zoom, pan } = get();
  return { x: (sx - viewport.left - pan.x) / zoom, y: (sy - viewport.top - pan.y) / zoom };
}

export function setZoom(z: number, anchor?: { x: number; y: number }) {
  const { zoom, pan } = get();
  const nz = Math.max(0.02, Math.min(256, z));
  const ax = anchor ? anchor.x - viewport.left : viewport.w / 2;
  const ay = anchor ? anchor.y - viewport.top : viewport.h / 2;
  const cx = (ax - pan.x) / zoom;
  const cy = (ay - pan.y) / zoom;
  set({ zoom: nz, pan: { x: ax - cx * nz, y: ay - cy * nz } });
}

export function zoomToRect(r: Rect | null, maxZoom = 1) {
  if (!r) return;
  const pad = 80;
  const z = Math.max(0.02, Math.min(maxZoom, (viewport.w - pad * 2) / Math.max(r.w, 1), (viewport.h - pad * 2) / Math.max(r.h, 1)));
  set({ zoom: z, pan: { x: viewport.w / 2 - (r.x + r.w / 2) * z, y: viewport.h / 2 - (r.y + r.h / 2) * z } });
}

export function pageBounds(): Rect | null {
  const s = get();
  const page = s.doc.nodes[s.pageId];
  return unionRects(page.children.map((c) => nodeAABB(s.doc, c)));
}

export function zoomToFit() {
  zoomToRect(pageBounds(), 1);
}

export function zoomToSelection() {
  const s = get();
  if (!s.selection.length) return zoomToFit();
  zoomToRect(unionRects(s.selection.map((id) => nodeAABB(s.doc, id))), 8);
}

export function zoomIn() {
  setZoom(get().zoom * 2);
}
export function zoomOut() {
  setZoom(get().zoom / 2);
}

// ---------- selection ----------

export function setSelection(ids: string[]) {
  set({ selection: ids, editingTextId: null, editingVectorId: null });
}

/** Remove ids whose ancestor is also in the list. */
export function topLevel(doc: DocData, ids: string[]) {
  const s = new Set(ids);
  return ids.filter((id) => doc.nodes[id] && !ancestorsOf(doc, id).some((a) => s.has(a)));
}

function ancestorsOf(doc: DocData, id: string) {
  const out: string[] = [];
  let n = doc.nodes[id];
  while (n?.parentId) {
    out.push(n.parentId);
    n = doc.nodes[n.parentId];
  }
  return out;
}

export function selectAll() {
  const s = get();
  const first = s.selection[0] ? s.doc.nodes[s.selection[0]] : undefined;
  const parentId = first?.parentId ?? s.pageId;
  const p = s.doc.nodes[parentId];
  setSelection(p.children.filter((c) => !s.doc.nodes[c].locked && s.doc.nodes[c].visible));
}

export function selectMatching() {
  const s = get();
  const first = s.selection[0] ? s.doc.nodes[s.selection[0]] : undefined;
  if (!first) return;
  const key = (n: SceneNode) => JSON.stringify([n.type, n.fills.map((f) => f.color ?? f.type), n.strokes.map((f) => f.color), n.text?.fontSize, n.text?.fontFamily, n.radius, n.componentId]);
  const k = key(first);
  const ids = descendants(s.doc, s.pageId).filter((id) => key(s.doc.nodes[id]) === k);
  setSelection(ids);
}

// ---------- coordinates ----------

/** Absolute canvas position of a container's content origin. */
export function containerOrigin(doc: DocData, id: string): { x: number; y: number } {
  const n = doc.nodes[id];
  if (!n || n.type === 'PAGE') return { x: 0, y: 0 };
  const b = nodeBox(doc, id);
  return { x: b.x, y: b.y };
}

/** Move a node to a new parent keeping its on-canvas position. */
export function reparentKeep(d: DocData, id: string, parentId: string, index?: number) {
  const n = d.nodes[id];
  if (!n || n.parentId === parentId) {
    if (n && index !== undefined) insertChild(d, parentId, id, index);
    return;
  }
  const abs = layoutMap.get(id) ?? nodeBox(d, id);
  const o = containerOrigin(d, parentId);
  insertChild(d, parentId, id, index);
  n.x = abs.x - o.x;
  n.y = abs.y - o.y;
}

/** Topmost frame-like container under a canvas point (used as the drop / draw target). */
export function frameAt(doc: DocData, pageId: string, x: number, y: number, exclude: Set<string> = new Set()): string {
  let best = pageId;
  const visit = (pid: string) => {
    const p = doc.nodes[pid];
    for (let i = p.children.length - 1; i >= 0; i--) {
      const c = p.children[i];
      const n = doc.nodes[c];
      if (!n || !n.visible || exclude.has(c)) continue;
      if (!(isFrameLike(n) || n.type === 'GROUP')) continue;
      const b = nodeAABB(doc, c);
      if (x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) {
        if (isFrameLike(n) && !n.locked && n.type !== 'INSTANCE') best = c;
        if (n.type !== 'INSTANCE') visit(c);
        return;
      }
    }
  };
  visit(pageId);
  return best;
}

// ---------- property edits ----------

function markOverride(n: SceneNode, keys: string[]) {
  const isInstanceNode = !!n.componentNodeId || n.type === 'INSTANCE';
  if (!isInstanceNode) return;
  const ov = new Set(n.overrides ?? []);
  for (const k of keys) {
    if (k === 'width' || k === 'height') ov.add('size');
    ov.add(k);
  }
  n.overrides = [...ov];
}

/** Set properties on nodes; marks instance overrides automatically. */
export function setProps(ids: string[], patch: Partial<SceneNode> | ((n: SceneNode, d: DocData) => void), opts: { history?: boolean } = {}) {
  update((d) => {
    for (const id of ids) {
      const n = d.nodes[id];
      if (!n) continue;
      if (typeof patch === 'function') {
        const before = JSON.stringify(n);
        patch(n, d);
        if (before !== JSON.stringify(n)) {
          const b = JSON.parse(before) as Record<string, unknown>;
          const changed = Object.keys({ ...b, ...n }).filter((k) => JSON.stringify(b[k]) !== JSON.stringify((n as unknown as Record<string, unknown>)[k]));
          const keys = changed.flatMap((k) => {
            if (k === 'text' && n.text && b.text) {
              const bt = b.text as Record<string, unknown>;
              return Object.keys(n.text).filter((tk) => JSON.stringify(bt[tk]) !== JSON.stringify((n.text as unknown as Record<string, unknown>)[tk])).map((tk) => `text.${tk}`);
            }
            return k === 'overrides' ? [] : [k];
          });
          markOverride(n, keys);
          if (changed.includes('fills') && n.styleRefs?.fill && !changed.includes('styleRefs')) delete n.styleRefs.fill;
          if (changed.includes('effects') && n.styleRefs?.effect && !changed.includes('styleRefs')) delete n.styleRefs.effect;
        }
      } else {
        Object.assign(n, JSON.parse(JSON.stringify(patch)));
        markOverride(n, Object.keys(patch));
        if ('fills' in patch && n.styleRefs?.fill) delete n.styleRefs.fill;
        if ('effects' in patch && n.styleRefs?.effect) delete n.styleRefs.effect;
      }
    }
  }, opts);
}

export function setText(ids: string[], patch: Partial<TextData>, opts: { history?: boolean } = {}) {
  setProps(
    ids,
    (n) => {
      if (!n.text) return;
      Object.assign(n.text, patch);
      if (patch.autoResize) applyAutoResize(n);
      if (n.styleRefs?.text && Object.keys(patch).some((k) => k !== 'characters')) delete n.styleRefs.text;
    },
    opts,
  );
}

export function applyAutoResize(n: SceneNode) {
  if (!n.text) return;
  switch (n.text.autoResize) {
    case 'WIDTH':
      n.sizingH = 'HUG';
      n.sizingV = 'HUG';
      break;
    case 'HEIGHT':
      if (n.sizingH === 'HUG') n.sizingH = 'FIXED';
      n.sizingV = 'HUG';
      break;
    default:
      if (n.sizingH === 'HUG') n.sizingH = 'FIXED';
      if (n.sizingV === 'HUG') n.sizingV = 'FIXED';
  }
}

// ---------- creation ----------

export function addNode(node: SceneNode, parentId: string, index?: number, select = true) {
  update((d) => {
    d.nodes[node.id] = node;
    node.parentId = null;
    insertChild(d, parentId, node.id, index);
  });
  if (select) setSelection([node.id]);
  return node.id;
}

export function createShape(type: NodeType, r: Rect, parentId: string, extra: Partial<SceneNode> = {}) {
  const s = get();
  const o = containerOrigin(s.doc, parentId);
  const n = createNode(type, { x: r.x - o.x, y: r.y - o.y, width: r.w, height: r.h, ...extra });
  const count = Object.values(s.doc.nodes).filter((x) => x.type === type).length + 1;
  if (type !== 'TEXT') n.name = `${n.name} ${count}`;
  return addNode(n, parentId);
}

export async function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export function imageSizeOf(url: string): Promise<{ w: number; h: number }> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res({ w: img.naturalWidth || 100, h: img.naturalHeight || 100 });
    img.onerror = () => res({ w: 200, h: 200 });
    img.src = url;
  });
}

/** Store an image in the document, de-duplicated by content. */
export function storeImage(d: DocData, dataUrl: string): string {
  for (const [k, v] of Object.entries(d.images)) if (v === dataUrl) return k;
  const id = uid('img');
  d.images[id] = dataUrl;
  return id;
}

export async function placeImages(files: File[], at?: { x: number; y: number }) {
  const s = get();
  let offset = 0;
  const ids: string[] = [];
  for (const file of files) {
    if (file.type === 'image/svg+xml') {
      importSvg(await file.text(), at ? { x: at.x + offset, y: at.y + offset } : undefined);
      offset += 20;
      continue;
    }
    if (!file.type.startsWith('image/')) continue;
    const url = await fileToDataUrl(file);
    const { w, h } = await imageSizeOf(url);
    const scale = Math.min(1, 1200 / Math.max(w, h));
    const center = at ?? screenToCanvas(viewport.left + viewport.w / 2, viewport.top + viewport.h / 2);
    const cx = center.x + offset;
    const cy = center.y + offset;
    offset += 20;
    const selected = s.selection.length === 1 ? s.doc.nodes[s.selection[0]] : undefined;
    // replace the fill of a selected shape, like Figma's "place image" into a shape
    if (selected && files.length === 1 && !at && (selected.type === 'RECTANGLE' || isFrameLike(selected) || selected.type === 'ELLIPSE')) {
      update((d) => {
        const imageId = storeImage(d, url);
        d.nodes[selected.id].fills = [{ id: uid('p'), type: 'IMAGE', visible: true, opacity: 1, imageId, scaleMode: 'FILL' }];
      });
      return;
    }
    const parentId = frameAt(get().doc, get().pageId, cx, cy);
    const node = createNode('RECTANGLE', { name: file.name.replace(/\.[^.]+$/, '') || 'Image', width: Math.round(w * scale), height: Math.round(h * scale) });
    update((d) => {
      const imageId = storeImage(d, url);
      node.fills = [{ id: uid('p'), type: 'IMAGE', visible: true, opacity: 1, imageId, scaleMode: 'FILL' }];
      node.htmlTag = 'img';
      const o = containerOrigin(d, parentId);
      node.x = Math.round(cx - o.x - node.width / 2);
      node.y = Math.round(cy - o.y - node.height / 2);
      d.nodes[node.id] = node;
      insertChild(d, parentId, node.id);
    });
    ids.push(node.id);
  }
  if (ids.length) setSelection(ids);
}

export function importSvg(markup: string, at?: { x: number; y: number }) {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== 'svg') return toast('That SVG could not be read');
  let w = parseFloat(svg.getAttribute('width') || '');
  let h = parseFloat(svg.getAttribute('height') || '');
  const vb = svg.getAttribute('viewBox')?.split(/[\s,]+/).map(Number);
  if ((!w || !h) && vb && vb.length === 4) {
    w = vb[2];
    h = vb[3];
  }
  if (!vb && w && h) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  w = w || 100;
  h = h || 100;
  const center = at ?? screenToCanvas(viewport.left + viewport.w / 2, viewport.top + viewport.h / 2);
  const parentId = frameAt(get().doc, get().pageId, center.x, center.y);
  const o = containerOrigin(get().doc, parentId);
  const node = createNode('SVG', {
    name: 'SVG',
    svg: new XMLSerializer().serializeToString(svg),
    width: w,
    height: h,
    x: Math.round(center.x - o.x - w / 2),
    y: Math.round(center.y - o.y - h / 2),
    fills: [],
  });
  addNode(node, parentId);
}

/** Convert an imported SVG node into editable vector paths. */
export function svgToVector(id: string) {
  const n = get().doc.nodes[id];
  if (!n?.svg) return;
  const doc = new DOMParser().parseFromString(n.svg, 'image/svg+xml');
  const paths = Array.from(doc.querySelectorAll('path')).map((p) => p.getAttribute('d') || '');
  if (!paths.length) return toast('No paths found in this SVG');
  const vb = doc.documentElement.getAttribute('viewBox')?.split(/[\s,]+/).map(Number) ?? [0, 0, n.width, n.height];
  const sx = n.width / (vb[2] || n.width);
  const sy = n.height / (vb[3] || n.height);
  const fillColor = doc.querySelector('path')?.getAttribute('fill') || '#000000';
  const vpaths = paths.flatMap((d) => pathToVPaths(d)).map((p) => ({
    ...p,
    points: p.points.map((pt) => ({
      x: (pt.x - vb[0]) * sx,
      y: (pt.y - vb[1]) * sy,
      in: pt.in ? { x: (pt.in.x - vb[0]) * sx, y: (pt.in.y - vb[1]) * sy } : undefined,
      out: pt.out ? { x: (pt.out.x - vb[0]) * sx, y: (pt.out.y - vb[1]) * sy } : undefined,
    })),
  }));
  setProps([id], (node) => {
    node.type = 'VECTOR';
    node.vector = { paths: vpaths, windingRule: 'evenodd' };
    delete node.svg;
    node.fills = fillColor === 'none' ? [] : [solid(/^#/.test(fillColor) ? fillColor.toUpperCase() : '#000000')];
    node.strokes = [];
  });
}

// ---------- delete / duplicate ----------

export function deleteSelection() {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (!ids.length) return;
  update((d) => {
    for (const id of ids) {
      const n = d.nodes[id];
      if (!n) continue;
      if (n.componentNodeId) {
        n.visible = false;
        markOverride(n, ['visible']);
      } else removeNode(d, id);
    }
  });
  setSelection([]);
}

export function duplicateSelection() {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (!ids.length) return;
  const newIds: string[] = [];
  update((d) => {
    for (const id of ids) {
      const n = d.nodes[id];
      if (!n?.parentId) continue;
      const p = d.nodes[n.parentId];
      const idx = p.children.indexOf(id);
      const { rootId } = cloneSubtree(d, d, id, null);
      insertChild(d, n.parentId, rootId, idx + 1);
      const c = d.nodes[rootId];
      stripInstanceLinks(d, rootId);
      if (p.type === 'PAGE' && isFrameLike(n)) c.x = n.x + n.width + 40;
      newIds.push(rootId);
    }
  });
  setSelection(newIds);
}

/** A copy of an instance descendant pasted elsewhere is no longer linked. */
function stripInstanceLinks(d: DocData, rootId: string) {
  const r = d.nodes[rootId];
  if (r.componentNodeId) {
    delete r.componentNodeId;
    delete r.overrides;
    if (r.type !== 'INSTANCE') for (const c of descendants(d, rootId)) {
      // children stay linked only through a real instance root
      const cn = d.nodes[c];
      if (!ancestorsOf(d, c).some((a) => d.nodes[a]?.type === 'INSTANCE')) {
        delete cn.componentNodeId;
        delete cn.overrides;
      }
    }
  }
  if (r.type === 'COMPONENT' && d.nodes[rootId].parentId) {
    // duplicating a main component makes a new component (like Figma)
  }
}

// ---------- clipboard ----------

interface ClipData {
  doc: Pick<DocData, 'nodes' | 'images'>;
  roots: string[];
  absPos: Record<string, { x: number; y: number }>;
  sourceParents: Record<string, string>;
}

let internalClip: ClipData | null = null;
const CLIP_PREFIX = 'pageforge-clipboard:';

export function copySelection(): string | null {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (!ids.length) return null;
  const nodes: Record<string, SceneNode> = {};
  const images: Record<string, string> = {};
  const absPos: ClipData['absPos'] = {};
  const sourceParents: ClipData['sourceParents'] = {};
  for (const id of ids) {
    for (const c of descendants(s.doc, id, true)) {
      nodes[c] = s.doc.nodes[c];
      for (const f of s.doc.nodes[c].fills) if (f.imageId && s.doc.images[f.imageId]) images[f.imageId] = s.doc.images[f.imageId];
    }
    const b = nodeBox(s.doc, id);
    absPos[id] = { x: b.x, y: b.y };
    sourceParents[id] = s.doc.nodes[id].parentId!;
  }
  // include main components so pasted instances keep working in another file
  internalClip = JSON.parse(JSON.stringify({ doc: { nodes, images }, roots: ids, absPos, sourceParents }));
  const text = CLIP_PREFIX + JSON.stringify(internalClip);
  navigator.clipboard?.writeText(text).catch(() => {});
  return text;
}

export function cutSelection() {
  copySelection();
  deleteSelection();
}

export function pasteClip(clip: ClipData | null = internalClip, inPlace = false) {
  if (!clip) return;
  const s = get();
  const selected = s.selection.length === 1 ? s.doc.nodes[s.selection[0]] : undefined;
  const newIds: string[] = [];
  update((d) => {
    for (const [k, v] of Object.entries(clip.doc.images)) if (!d.images[k]) d.images[k] = v;
    const src = { ...d, nodes: clip.doc.nodes } as DocData;
    for (const root of clip.roots) {
      let parentId: string = s.pageId;
      if (selected && isFrameLike(selected) && !clip.roots.includes(selected.id)) parentId = selected.id;
      else if (selected?.parentId && d.nodes[selected.parentId] && !clip.roots.includes(selected.id)) parentId = selected.parentId;
      else if (d.nodes[clip.sourceParents[root]] && getPageOf(d, clip.sourceParents[root]) === s.pageId) parentId = clip.sourceParents[root];
      const { rootId } = cloneSubtree(src, d, root, null);
      insertChild(d, parentId, rootId);
      stripInstanceLinks(d, rootId);
      const n = d.nodes[rootId];
      const o = containerOrigin(d, parentId);
      const abs = clip.absPos[root];
      if (inPlace || parentId === clip.sourceParents[root]) {
        n.x = abs.x - o.x;
        n.y = abs.y - o.y;
      } else if (parentId === s.pageId) {
        const c = screenToCanvas(viewport.left + viewport.w / 2, viewport.top + viewport.h / 2);
        const visible = abs.x > c.x - viewport.w / 2 / s.zoom && abs.x < c.x + viewport.w / 2 / s.zoom && abs.y > c.y - viewport.h / 2 / s.zoom && abs.y < c.y + viewport.h / 2 / s.zoom;
        n.x = visible ? abs.x : Math.round(c.x - n.width / 2);
        n.y = visible ? abs.y : Math.round(c.y - n.height / 2);
      } else {
        const p = d.nodes[parentId];
        n.x = Math.round((p.width - n.width) / 2);
        n.y = Math.round((p.height - n.height) / 2);
      }
      // drop dangling component references
      for (const id of descendants(d, rootId, true)) {
        const x = d.nodes[id];
        if (x.type === 'INSTANCE' && x.componentId && !d.nodes[x.componentId]) {
          x.type = 'FRAME';
          delete x.componentId;
        }
      }
      newIds.push(rootId);
    }
  });
  setSelection(newIds);
}

export async function handlePasteEvent(e: ClipboardEvent) {
  const dt = e.clipboardData;
  if (!dt) return;
  const files = Array.from(dt.files);
  if (files.length) {
    e.preventDefault();
    await placeImages(files);
    return;
  }
  const text = dt.getData('text/plain');
  if (text.startsWith(CLIP_PREFIX)) {
    e.preventDefault();
    try {
      pasteClip(JSON.parse(text.slice(CLIP_PREFIX.length)));
    } catch {
      pasteClip();
    }
    return;
  }
  if (/^\s*<svg[\s>]/i.test(text)) {
    e.preventDefault();
    importSvg(text);
    return;
  }
  if (text && !internalClip) {
    e.preventDefault();
    const c = screenToCanvas(viewport.left + viewport.w / 2, viewport.top + viewport.h / 2);
    const s = get();
    const parentId = frameAt(s.doc, s.pageId, c.x, c.y);
    const o = containerOrigin(s.doc, parentId);
    const n = createNode('TEXT', { x: Math.round(c.x - o.x), y: Math.round(c.y - o.y) });
    n.text!.characters = text;
    n.name = text.slice(0, 40);
    addNode(n, parentId);
    return;
  }
  if (internalClip) {
    e.preventDefault();
    pasteClip();
  }
}

// ---------- grouping ----------

function commonParent(doc: DocData, ids: string[]): string | null {
  const parents = new Set(ids.map((id) => doc.nodes[id]?.parentId));
  return parents.size === 1 ? [...parents][0]! : null;
}

/** Bring selected nodes under one parent (the first one's) keeping positions. */
function unifyParent(d: DocData, ids: string[]): string {
  const target = d.nodes[ids[0]].parentId!;
  for (const id of ids) if (d.nodes[id].parentId !== target) reparentKeep(d, id, target);
  return target;
}

function sortByIndex(d: DocData, ids: string[]) {
  return ids.slice().sort((a, b) => {
    const pa = d.nodes[d.nodes[a].parentId!];
    return pa.children.indexOf(a) - pa.children.indexOf(b);
  });
}

export function groupSelection(type: 'GROUP' | 'BOOLEAN' = 'GROUP', op?: SceneNode['booleanOp']) {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (!ids.length) return;
  const g = createNode(type, { name: type === 'GROUP' ? 'Group' : (op ?? 'UNION').charAt(0) + (op ?? 'UNION').slice(1).toLowerCase(), fills: type === 'BOOLEAN' ? s.doc.nodes[ids[0]].fills.map((f) => ({ ...f, id: uid('p') })) : [] });
  if (op) g.booleanOp = op;
  update((d) => {
    const parentId = unifyParent(d, ids);
    const ordered = sortByIndex(d, ids);
    const p = d.nodes[parentId];
    const idx = Math.max(...ordered.map((id) => p.children.indexOf(id)));
    d.nodes[g.id] = g;
    insertChild(d, parentId, g.id, idx + 1);
    const bounds = unionRects(ordered.map((id) => rotatedBounds(d.nodes[id])))!;
    g.x = bounds.x;
    g.y = bounds.y;
    g.width = bounds.w;
    g.height = bounds.h;
    const inFlow = p.layout && p.layout.mode !== 'NONE';
    for (const id of ordered) {
      const n = d.nodes[id];
      insertChild(d, g.id, id);
      n.x -= bounds.x;
      n.y -= bounds.y;
      n.absolute = false;
    }
    if (inFlow) {
      g.sizingH = 'FIXED';
      g.sizingV = 'FIXED';
    }
    if (type === 'BOOLEAN') for (const id of ordered) d.nodes[id].fills = d.nodes[id].fills.length ? d.nodes[id].fills : [solid()];
  });
  setSelection([g.id]);
}

export function ungroupSelection() {
  const s = get();
  const ids = topLevel(s.doc, s.selection).filter((id) => {
    const t = s.doc.nodes[id].type;
    return t === 'GROUP' || t === 'BOOLEAN' || t === 'FRAME' || t === 'SECTION';
  });
  if (!ids.length) return;
  const freed: string[] = [];
  update((d) => {
    for (const id of ids) {
      const g = d.nodes[id];
      const parentId = g.parentId!;
      const p = d.nodes[parentId];
      let idx = p.children.indexOf(id);
      for (const c of [...g.children]) {
        const cn = d.nodes[c];
        const abs = layoutMap.get(c);
        insertChild(d, parentId, c, idx++);
        if (abs) {
          const o = containerOrigin(d, parentId);
          cn.x = abs.x - o.x;
          cn.y = abs.y - o.y;
        } else {
          cn.x += g.x;
          cn.y += g.y;
        }
        if (g.rotation) cn.rotation += g.rotation;
        if (g.opacity < 1) cn.opacity *= g.opacity;
        freed.push(c);
      }
      detach(d, id);
      delete d.nodes[id];
    }
  });
  setSelection(freed);
}

export function frameSelection() {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (!ids.length) return;
  const f = createNode('FRAME', { fills: [] });
  update((d) => {
    const parentId = unifyParent(d, ids);
    const ordered = sortByIndex(d, ids);
    const p = d.nodes[parentId];
    const idx = Math.max(...ordered.map((id) => p.children.indexOf(id)));
    const b = unionRects(ordered.map((id) => rotatedBounds(d.nodes[id])))!;
    Object.assign(f, { x: b.x, y: b.y, width: b.w, height: b.h });
    d.nodes[f.id] = f;
    insertChild(d, parentId, f.id, idx + 1);
    for (const id of ordered) {
      insertChild(d, f.id, id);
      d.nodes[id].x -= b.x;
      d.nodes[id].y -= b.y;
    }
  });
  setSelection([f.id]);
  return f.id;
}

/** Shift+A: add auto layout to a frame, or wrap the selection in an auto layout frame. */
export function addAutoLayout() {
  const s = get();
  let ids = topLevel(s.doc, s.selection);
  if (!ids.length) return;
  let frameId: string;
  const single = ids.length === 1 ? s.doc.nodes[ids[0]] : undefined;
  if (single && isFrameLike(single) && (!single.layout || single.layout.mode === 'NONE')) frameId = single.id;
  else if (single && isFrameLike(single)) return;
  else {
    frameId = frameSelection()!;
    ids = get().doc.nodes[frameId].children;
  }
  update((d) => {
    const f = d.nodes[frameId];
    const kids = f.children.map((c) => d.nodes[c]).filter((k) => !k.absolute);
    let mode: 'HORIZONTAL' | 'VERTICAL' = 'VERTICAL';
    let gap = 10;
    const pad: [number, number, number, number] = [10, 10, 10, 10];
    if (kids.length) {
      const bs = kids.map((k) => ({ id: k.id, ...rotatedBounds(k) }));
      const xs = bs.map((b) => b.x);
      const ys = bs.map((b) => b.y);
      const spreadX = Math.max(...xs) - Math.min(...xs);
      const spreadY = Math.max(...ys) - Math.min(...ys);
      mode = spreadX > spreadY ? 'HORIZONTAL' : 'VERTICAL';
      bs.sort((a, b) => (mode === 'HORIZONTAL' ? a.x - b.x : a.y - b.y));
      if (bs.length > 1) {
        const gaps = bs.slice(1).map((b, i) => (mode === 'HORIZONTAL' ? b.x - (bs[i].x + bs[i].w) : b.y - (bs[i].y + bs[i].h)));
        gap = Math.max(0, Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length));
      }
      const minX = Math.min(...bs.map((b) => b.x));
      const minY = Math.min(...bs.map((b) => b.y));
      const maxX = Math.max(...bs.map((b) => b.x + b.w));
      const maxY = Math.max(...bs.map((b) => b.y + b.h));
      if (single) {
        pad[0] = Math.max(0, Math.round(minY));
        pad[3] = Math.max(0, Math.round(minX));
        pad[1] = Math.max(0, Math.round(f.width - maxX));
        pad[2] = Math.max(0, Math.round(f.height - maxY));
      }
      const absKids = f.children.filter((c) => d.nodes[c].absolute);
      f.children = [...bs.map((b) => b.id), ...absKids];
    }
    f.layout = { ...defaultLayout(mode), gap, padding: pad };
    if (!single) {
      f.layout.padding = [0, 0, 0, 0];
    }
    f.sizingH = 'HUG';
    f.sizingV = 'HUG';
    if (!single || !kids.length) {
      f.layout.padding = single ? [10, 10, 10, 10] : [0, 0, 0, 0];
    }
  });
  setSelection([frameId]);
}

export function removeAutoLayout(ids: string[]) {
  update((d) => {
    for (const id of ids) {
      const f = d.nodes[id];
      if (!f.layout) continue;
      const box = layoutMap.get(id);
      for (const c of f.children) {
        const b = layoutMap.get(c);
        if (b && box) {
          d.nodes[c].x = b.x - box.x;
          d.nodes[c].y = b.y - box.y;
          d.nodes[c].width = b.w;
          d.nodes[c].height = b.h;
        }
        if (d.nodes[c].sizingH === 'FILL') d.nodes[c].sizingH = 'FIXED';
        if (d.nodes[c].sizingV === 'FILL') d.nodes[c].sizingV = 'FIXED';
        d.nodes[c].absolute = false;
      }
      if (box) {
        f.width = box.w;
        f.height = box.h;
      }
      f.layout.mode = 'NONE';
      f.sizingH = 'FIXED';
      f.sizingV = 'FIXED';
    }
  });
}

// ---------- booleans, flatten, masks ----------

export function booleanOp(op: NonNullable<SceneNode['booleanOp']>) {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (ids.length === 1 && s.doc.nodes[ids[0]].type === 'BOOLEAN') {
    setProps(ids, { booleanOp: op, name: op.charAt(0) + op.slice(1).toLowerCase() });
    return;
  }
  if (ids.length < 2) return toast('Select two or more shapes');
  groupSelection('BOOLEAN', op);
}

export function flattenSelection() {
  const s = get();
  const ids = topLevel(s.doc, s.selection).filter((id) => s.doc.nodes[id].type !== 'TEXT');
  if (!ids.length) return;
  let target = ids;
  if (ids.length > 1) {
    groupSelection('BOOLEAN', 'UNION');
    target = get().selection;
  }
  update((d) => {
    for (const id of target) {
      const n = d.nodes[id];
      let dPath = shapePath(d, n);
      if (n.type === 'GROUP') dPath = n.children.map((c) => transformPath(shapePath(d, d.nodes[c]), d.nodes[c])).join(' ');
      if (!dPath) continue;
      const b = pathBounds(dPath);
      if (b && (Math.abs(b.x) > 0.01 || Math.abs(b.y) > 0.01) && n.type !== 'LINE') {
        dPath = translatePath(dPath, -b.x, -b.y);
        n.x += b.x;
        n.y += b.y;
        n.width = Math.max(0.01, b.w);
        n.height = Math.max(0.01, b.h);
      }
      for (const c of descendants(d, id)) delete d.nodes[c];
      n.children = [];
      n.type = 'VECTOR';
      n.vector = { paths: pathToVPaths(dPath), windingRule: 'evenodd' };
      n.name = 'Vector';
      delete n.booleanOp;
      n.radius = 0;
      n.radii = null;
    }
  });
}

export function useAsMask() {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (!ids.length) return;
  if (ids.length === 1 && s.doc.nodes[ids[0]].isMask) {
    setProps(ids, { isMask: false });
    return;
  }
  groupSelection('GROUP');
  const gid = get().selection[0];
  update((d) => {
    const g = d.nodes[gid];
    g.name = 'Mask group';
    const first = d.nodes[g.children[0]];
    first.isMask = true;
  });
}

export function outlineStroke() {
  toast('Outline stroke is not supported yet');
}

// ---------- components ----------

export function parseVariant(name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of name.split(',')) {
    const [k, v] = part.split('=').map((x) => x?.trim());
    if (k && v !== undefined) out[k] = v;
  }
  return out;
}

export function createComponent() {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (!ids.length) return;
  if (ids.length === 1 && s.doc.nodes[ids[0]].type === 'FRAME') {
    setProps(ids, (n) => {
      n.type = 'COMPONENT';
    });
    toast('Component created');
    return;
  }
  if (ids.length === 1 && s.doc.nodes[ids[0]].type === 'INSTANCE') return toast('Detach the instance first');
  const fid = frameSelection();
  if (!fid) return;
  update((d) => {
    const f = d.nodes[fid];
    f.type = 'COMPONENT';
    f.name = ids.length === 1 ? s.doc.nodes[ids[0]].name : 'Component';
    f.fills = [];
  });
  toast('Component created');
}

export function createMultipleComponents() {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  for (const id of ids) {
    setSelection([id]);
    createComponent();
  }
}

export function combineAsVariants() {
  const s = get();
  const ids = topLevel(s.doc, s.selection).filter((id) => s.doc.nodes[id].type === 'COMPONENT');
  if (ids.length < 1) return toast('Select main components to combine');
  const setId = frameSelection();
  if (!setId) return;
  update((d) => {
    const f = d.nodes[setId];
    f.variantSet = true;
    f.name = d.nodes[ids[0]].name.split('=')[0].includes(',') ? 'Component set' : d.nodes[ids[0]].name.replace(/=.*/, '') || 'Component set';
    f.strokes = [solid('#9747FF')];
    f.strokeStyle = 'dashed';
    f.strokeWeight = 1;
    f.radius = 5;
    f.layout = { ...defaultLayout('HORIZONTAL'), gap: 20, padding: [20, 20, 20, 20], wrap: true };
    f.sizingH = 'HUG';
    f.sizingV = 'HUG';
    f.children.forEach((c, i) => {
      const n = d.nodes[c];
      if (!n.name.includes('=')) n.name = `Property 1=${i === 0 ? 'Default' : `Variant${i + 1}`}`;
    });
  });
}

export function addVariant(setId: string) {
  const s = get();
  const setNode = s.doc.nodes[setId];
  const last = setNode.children[setNode.children.length - 1];
  if (!last) return;
  update((d) => {
    const { rootId } = cloneSubtree(d, d, last, null);
    insertChild(d, setId, rootId);
    const props = parseVariant(d.nodes[last].name);
    const keys = Object.keys(props);
    if (keys.length) {
      props[keys[0]] = `Variant${d.nodes[setId].children.length}`;
      d.nodes[rootId].name = Object.entries(props)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');
    }
  });
}

export function variantOptions(doc: DocData, componentId: string): { setId: string; props: Record<string, string[]> } | null {
  const c = doc.nodes[componentId];
  const setNode = c?.parentId ? doc.nodes[c.parentId] : undefined;
  if (!setNode?.variantSet) return null;
  const props: Record<string, string[]> = {};
  for (const id of setNode.children) {
    const v = parseVariant(doc.nodes[id]?.name ?? '');
    for (const [k, val] of Object.entries(v)) {
      props[k] = props[k] ?? [];
      if (!props[k].includes(val)) props[k].push(val);
    }
  }
  return { setId: setNode.id, props };
}

export function findVariant(doc: DocData, setId: string, want: Record<string, string>): string | null {
  const setNode = doc.nodes[setId];
  let best: string | null = null;
  let bestScore = -1;
  for (const id of setNode.children) {
    const v = parseVariant(doc.nodes[id].name);
    let score = 0;
    for (const [k, val] of Object.entries(want)) if (v[k] === val) score++;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

export function setInstanceVariant(instId: string, prop: string, value: string) {
  const s = get();
  const inst = s.doc.nodes[instId];
  if (!inst?.componentId) return;
  const opts = variantOptions(s.doc, inst.componentId);
  if (!opts) return;
  const want = { ...parseVariant(s.doc.nodes[inst.componentId].name), [prop]: value };
  const target = findVariant(s.doc, opts.setId, want);
  if (target) swapInstance(instId, target);
}

export function swapInstance(instId: string, componentId: string) {
  update((d) => {
    const inst = d.nodes[instId];
    inst.componentId = componentId;
    if (inst.componentNodeId) markOverride(inst, ['componentId']);
    // drop child overrides that no longer apply
    for (const c of descendants(d, instId)) {
      const n = d.nodes[c];
      n.overrides = (n.overrides ?? []).filter((o) => o.startsWith('text.characters') || o === 'visible');
    }
    syncInstance(d, instId);
  });
}

export function createInstance(componentId: string, at: { x: number; y: number }, parentId?: string) {
  const s = get();
  const comp = s.doc.nodes[componentId];
  if (!comp) return;
  const pid = parentId ?? frameAt(s.doc, s.pageId, at.x, at.y);
  const o = containerOrigin(s.doc, pid);
  const inst = createNode('INSTANCE', { componentId, x: Math.round(at.x - o.x - comp.width / 2), y: Math.round(at.y - o.y - comp.height / 2), width: comp.width, height: comp.height, sizingH: comp.sizingH === 'FILL' ? 'FIXED' : comp.sizingH, sizingV: comp.sizingV === 'FILL' ? 'FIXED' : comp.sizingV });
  update((d) => {
    d.nodes[inst.id] = inst;
    insertChild(d, pid, inst.id);
    syncInstance(d, inst.id);
  });
  setSelection([inst.id]);
}

export function detachInstance() {
  const s = get();
  const ids = s.selection.filter((id) => s.doc.nodes[id]?.type === 'INSTANCE');
  if (!ids.length) return;
  update((d) => {
    for (const id of ids) {
      const inst = d.nodes[id];
      inst.type = 'FRAME';
      delete inst.componentId;
      delete inst.propValues;
      const strip = (nid: string) => {
        for (const c of d.nodes[nid].children) {
          const n = d.nodes[c];
          delete n.componentNodeId;
          delete n.overrides;
          if (n.type !== 'INSTANCE') strip(c);
        }
      };
      strip(id);
      if (!inst.componentNodeId) delete inst.overrides;
    }
  });
}

export function resetOverrides(ids: string[]) {
  update((d) => {
    for (const id of ids) {
      for (const c of descendants(d, id, true)) {
        const n = d.nodes[c];
        if (c === id && n.type === 'INSTANCE' && !n.componentNodeId) n.overrides = [];
        else if (n.componentNodeId) n.overrides = [];
      }
      let inst: string | null = id;
      while (inst && d.nodes[inst]?.type !== 'INSTANCE') inst = d.nodes[inst]?.parentId ?? null;
      if (inst) syncInstance(d, inst);
    }
  });
}

export function goToMainComponent(instId: string) {
  const s = get();
  const compId = s.doc.nodes[instId]?.componentId;
  if (!compId || !s.doc.nodes[compId]) return toast('Main component not found');
  const page = getPageOf(s.doc, compId);
  if (page && page !== s.pageId) set({ pageId: page });
  setSelection([compId]);
  requestAnimationFrame(() => requestAnimationFrame(() => zoomToSelection()));
}

// ---------- arrangement ----------

export function alignSelection(how: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (!ids.length) return;
  const boxes = ids.map((id) => ({ id, b: nodeAABB(s.doc, id) }));
  let ref: Rect;
  if (ids.length === 1) {
    const p = s.doc.nodes[s.doc.nodes[ids[0]].parentId!];
    if (!p || p.type === 'PAGE') return;
    ref = nodeBox(s.doc, p.id);
  } else ref = unionRects(boxes.map((x) => x.b))!;
  update((d) => {
    for (const { id, b } of boxes) {
      const n = d.nodes[id];
      let dx = 0,
        dy = 0;
      if (how === 'left') dx = ref.x - b.x;
      if (how === 'right') dx = ref.x + ref.w - (b.x + b.w);
      if (how === 'hcenter') dx = ref.x + ref.w / 2 - (b.x + b.w / 2);
      if (how === 'top') dy = ref.y - b.y;
      if (how === 'bottom') dy = ref.y + ref.h - (b.y + b.h);
      if (how === 'vcenter') dy = ref.y + ref.h / 2 - (b.y + b.h / 2);
      n.x = Math.round((n.x + dx) * 100) / 100;
      n.y = Math.round((n.y + dy) * 100) / 100;
    }
  });
}

export function distributeSelection(axis: 'h' | 'v') {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (ids.length < 3) return toast('Select three or more layers');
  const boxes = ids.map((id) => ({ id, b: nodeAABB(s.doc, id) })).sort((a, b) => (axis === 'h' ? a.b.x - b.b.x : a.b.y - b.b.y));
  const total = boxes.reduce((acc, x) => acc + (axis === 'h' ? x.b.w : x.b.h), 0);
  const first = boxes[0].b;
  const last = boxes[boxes.length - 1].b;
  const span = axis === 'h' ? last.x + last.w - first.x : last.y + last.h - first.y;
  const gap = (span - total) / (boxes.length - 1);
  update((d) => {
    let cursor = axis === 'h' ? first.x : first.y;
    for (const { id, b } of boxes) {
      const n = d.nodes[id];
      if (axis === 'h') {
        n.x += cursor - b.x;
        cursor += b.w + gap;
      } else {
        n.y += cursor - b.y;
        cursor += b.h + gap;
      }
    }
  });
}

/** Arrange the selection in a tidy grid with even spacing. */
export function tidyUp() {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  if (ids.length < 2) return;
  const boxes = ids.map((id) => ({ id, b: nodeAABB(s.doc, id) }));
  const all = unionRects(boxes.map((x) => x.b))!;
  const cols = Math.max(1, Math.round(Math.sqrt(ids.length * (all.w / Math.max(all.h, 1)))));
  boxes.sort((a, b) => a.b.y - b.b.y || a.b.x - b.b.x);
  const rows: (typeof boxes)[] = [];
  for (let i = 0; i < boxes.length; i += cols) rows.push(boxes.slice(i, i + cols).sort((a, b) => a.b.x - b.b.x));
  const gap = 20;
  update((d) => {
    let y = all.y;
    for (const row of rows) {
      let x = all.x;
      const h = Math.max(...row.map((r) => r.b.h));
      for (const { id, b } of row) {
        d.nodes[id].x += x - b.x;
        d.nodes[id].y += y - b.y;
        x += b.w + gap;
      }
      y += h + gap;
    }
  });
}

export function reorder(how: 'forward' | 'backward' | 'front' | 'back') {
  const s = get();
  const ids = topLevel(s.doc, s.selection);
  update((d) => {
    for (const id of how === 'forward' || how === 'front' ? [...ids].reverse() : ids) {
      const p = d.nodes[d.nodes[id].parentId!];
      const i = p.children.indexOf(id);
      p.children.splice(i, 1);
      let j = i;
      if (how === 'forward') j = Math.min(p.children.length, i + 1);
      if (how === 'backward') j = Math.max(0, i - 1);
      if (how === 'front') j = p.children.length;
      if (how === 'back') j = 0;
      p.children.splice(j, 0, id);
    }
  });
}

export function toggleVisible(ids = get().selection) {
  const s = get();
  const anyVisible = ids.some((id) => s.doc.nodes[id]?.visible);
  setProps(ids, { visible: !anyVisible });
}

export function toggleLock(ids = get().selection) {
  const s = get();
  const anyUnlocked = ids.some((id) => !s.doc.nodes[id]?.locked);
  setProps(ids, { locked: anyUnlocked });
  if (anyUnlocked) setSelection([]);
}

export function flip(axis: 'x' | 'y') {
  const s = get();
  setProps(topLevel(s.doc, s.selection), (n) => {
    if (axis === 'x') n.flipX = !n.flipX;
    else n.flipY = !n.flipY;
  });
}

export function nudge(dx: number, dy: number) {
  const s = get();
  const ids = topLevel(s.doc, s.selection).filter((id) => {
    const n = s.doc.nodes[id];
    const p = n.parentId ? s.doc.nodes[n.parentId] : undefined;
    return !(p?.layout && p.layout.mode !== 'NONE' && !n.absolute);
  });
  if (!ids.length) {
    // inside auto layout, arrow keys reorder
    const id = s.selection[0];
    const n = id ? s.doc.nodes[id] : undefined;
    if (!n?.parentId) return;
    const p = s.doc.nodes[n.parentId];
    const horizontal = p.layout?.mode === 'HORIZONTAL';
    const delta = horizontal ? Math.sign(dx) : Math.sign(dy);
    if (!delta) return;
    update((d) => {
      const pp = d.nodes[n.parentId!];
      const i = pp.children.indexOf(id);
      const j = Math.max(0, Math.min(pp.children.length - 1, i + delta));
      pp.children.splice(i, 1);
      pp.children.splice(j, 0, id);
    });
    return;
  }
  update((d) => {
    for (const id of ids) {
      d.nodes[id].x += dx;
      d.nodes[id].y += dy;
    }
  });
}

export function renameNode(id: string, name: string) {
  setProps([id], { name });
}

// ---------- pages ----------

export function addPage() {
  const page = createNode('PAGE', { name: `Page ${get().doc.pageIds.length + 1}`, fills: [solid('#F5F5F5')], guides: [] });
  update((d) => {
    d.nodes[page.id] = page;
    d.pageIds.push(page.id);
  });
  set({ pageId: page.id, selection: [] });
}

export function deletePage(id: string) {
  const s = get();
  if (s.doc.pageIds.length <= 1) return toast('A file needs at least one page');
  update((d) => {
    removeNode(d, id);
    d.pageIds = d.pageIds.filter((p) => p !== id);
  });
  if (s.pageId === id) set({ pageId: get().doc.pageIds[0], selection: [] });
}

export function duplicatePage(id: string) {
  let newId = '';
  update((d) => {
    const { rootId } = cloneSubtree(d, d, id, null);
    d.nodes[rootId].name = `${d.nodes[id].name} copy`;
    d.pageIds.splice(d.pageIds.indexOf(id) + 1, 0, rootId);
    newId = rootId;
  });
  set({ pageId: newId, selection: [] });
}

export function setPage(id: string) {
  set({ pageId: id, selection: [], editingTextId: null, editingVectorId: null });
  requestAnimationFrame(() => requestAnimationFrame(() => zoomToFit()));
}

// ---------- styles ----------

export function createStyle(type: 'FILL' | 'TEXT' | 'EFFECT' | 'GRID', fromId: string, name: string) {
  const n = get().doc.nodes[fromId];
  if (!n) return;
  const id = uid('s');
  update((d) => {
    const style = { id, name, type } as DocData['styles'][0];
    if (type === 'FILL') style.fills = JSON.parse(JSON.stringify(n.fills));
    if (type === 'EFFECT') style.effects = JSON.parse(JSON.stringify(n.effects));
    if (type === 'GRID') style.grids = JSON.parse(JSON.stringify(n.layoutGrids ?? []));
    if (type === 'TEXT' && n.text) {
      const { characters: _c, autoResize: _a, maxLines: _m, ...rest } = n.text;
      void _c;
      void _a;
      void _m;
      style.text = JSON.parse(JSON.stringify(rest));
    }
    d.styles.push(style);
    const node = d.nodes[fromId];
    node.styleRefs = { ...(node.styleRefs ?? {}), [type === 'FILL' ? 'fill' : type === 'TEXT' ? 'text' : type === 'EFFECT' ? 'effect' : 'grid']: id };
  });
  return id;
}

export function applyStyle(ids: string[], styleId: string) {
  const st = get().doc.styles.find((x) => x.id === styleId);
  if (!st) return;
  update((d) => {
    for (const id of ids) applyStyleTo(d, d.nodes[id], st);
  });
}

function applyStyleTo(d: DocData, n: SceneNode, st: DocData['styles'][0]) {
  if (!n) return;
  const refs = { ...(n.styleRefs ?? {}) } as Record<string, string>;
  if (st.type === 'FILL' && st.fills) {
    n.fills = JSON.parse(JSON.stringify(st.fills));
    refs.fill = st.id;
  }
  if (st.type === 'EFFECT' && st.effects) {
    n.effects = JSON.parse(JSON.stringify(st.effects));
    refs.effect = st.id;
  }
  if (st.type === 'GRID' && st.grids) {
    n.layoutGrids = JSON.parse(JSON.stringify(st.grids));
    refs.grid = st.id;
  }
  if (st.type === 'TEXT' && st.text && n.text) {
    Object.assign(n.text, JSON.parse(JSON.stringify(st.text)));
    refs.text = st.id;
  }
  n.styleRefs = refs;
  markOverride(n, st.type === 'FILL' ? ['fills'] : st.type === 'EFFECT' ? ['effects'] : st.type === 'TEXT' ? Object.keys(st.text ?? {}).map((k) => `text.${k}`) : ['layoutGrids']);
  void d;
}

/** Edit a style and push the change to every layer that uses it. */
export function updateStyle(styleId: string, patch: Partial<DocData['styles'][0]>) {
  update((d) => {
    const st = d.styles.find((x) => x.id === styleId);
    if (!st) return;
    Object.assign(st, JSON.parse(JSON.stringify(patch)));
    const key = st.type === 'FILL' ? 'fill' : st.type === 'TEXT' ? 'text' : st.type === 'EFFECT' ? 'effect' : 'grid';
    for (const n of Object.values(d.nodes)) {
      if ((n.styleRefs as Record<string, string> | undefined)?.[key] === styleId) applyStyleTo(d, n, st);
    }
  });
}

export function deleteStyle(styleId: string) {
  update((d) => {
    d.styles = d.styles.filter((s) => s.id !== styleId);
    for (const n of Object.values(d.nodes)) {
      if (!n.styleRefs) continue;
      for (const k of Object.keys(n.styleRefs) as (keyof NonNullable<SceneNode['styleRefs']>)[]) if (n.styleRefs[k] === styleId) delete n.styleRefs[k];
    }
  });
}

export function detachStyle(ids: string[], key: 'fill' | 'text' | 'effect' | 'grid') {
  setProps(ids, (n) => {
    if (n.styleRefs) delete (n.styleRefs as Record<string, string>)[key];
  });
}

// ---------- misc ----------

export function paintsEqual(a: Paint[], b: Paint[]) {
  return JSON.stringify(a.map(({ id: _i, ...r }) => r)) === JSON.stringify(b.map(({ id: _i, ...r }) => r));
}

export function canHaveChildren(n: SceneNode | undefined) {
  return !!n && (isFrameLike(n) || n.type === 'GROUP' || n.type === 'PAGE') && n.type !== 'INSTANCE';
}

/** Move nodes into a new parent at an index (used by the layers panel). */
export function moveNodes(ids: string[], parentId: string, index: number) {
  const s = get();
  const valid = topLevel(s.doc, ids).filter((id) => id !== parentId && !isAncestor(s.doc, id, parentId));
  if (!valid.length) return;
  update((d) => {
    let i = index;
    for (const id of valid) {
      const n = d.nodes[id];
      const sameParent = n.parentId === parentId;
      if (sameParent) {
        const cur = d.nodes[parentId].children.indexOf(id);
        if (cur < i) i--;
      }
      reparentKeep(d, id, parentId, i);
      i++;
    }
  });
}

export function isContainerNode(n: SceneNode | undefined) {
  return isContainer(n);
}
