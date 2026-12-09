import type { DocData, NodeType, Rect, SceneNode, Tool } from '../types';
import { beginGesture, endGesture, get, set, update, cancelGesture } from '../store/store';
import { setUI, ui, type SnapLine } from '../store/ui';
import {
  addNode,
  containerOrigin,
  createShape,
  frameAt,
  reparentKeep,
  screenToCanvas,
  setSelection,
  setZoom,
  topLevel,
  storeImage,
  applyAutoResize,
} from '../store/actions';
import { cloneSubtree, createNode, descendants, insertChild, isFrameLike, uid } from '../doc/model';
import { layoutMap, nodeAABB, nodeBox, rectContains, rectsIntersect, rotatePoint, unionRects } from '../doc/geometry';
import { simplifyStroke, pathBounds, vectorPathD } from '../render/paths';
import { gridBands } from '../render/NodeView';
import { defaultReaction } from '../doc/model';

type Pt = { x: number; y: number };

// ---------- hit testing ----------

function chainFor(doc: DocData, id: string): string[] {
  const out: string[] = [];
  let n = doc.nodes[id];
  while (n && n.type !== 'PAGE') {
    out.push(n.id);
    n = n.parentId ? doc.nodes[n.parentId] : (undefined as unknown as SceneNode);
  }
  return out; // deepest first
}

function isTopFrame(doc: DocData, id: string) {
  const n = doc.nodes[id];
  if (!n || !isFrameLike(n)) return false;
  const p = n.parentId ? doc.nodes[n.parentId] : undefined;
  return !!p && (p.type === 'PAGE' || p.type === 'SECTION');
}

/** Resolve which layer a click on `el` selects, following Figma's nesting rules. */
export function pickTarget(el: Element | null, deep: boolean): string | null {
  const s = get();
  const hit = el?.closest?.('[data-id]') as HTMLElement | null;
  if (!hit) return null;
  const deepest = hit.dataset.id!;
  const doc = s.doc;
  if (!doc.nodes[deepest]) return null;
  const chain = chainFor(doc, deepest);
  if (chain.some((id) => doc.nodes[id].locked)) return null;
  // nodes inside a boolean are picked as the boolean
  const boolIdx = chain.findIndex((id) => doc.nodes[id].type === 'BOOLEAN');
  const usable = boolIdx >= 0 && !deep ? chain.slice(boolIdx) : chain;
  if (deep) {
    // deepest non-container, or the deepest node at all
    return usable[0];
  }
  for (const id of usable) if (s.selection.includes(id)) return id;
  const ctxParents = new Set(s.selection.map((id) => doc.nodes[id]?.parentId));
  for (const id of usable) if (ctxParents.has(doc.nodes[id].parentId) && doc.nodes[id].parentId !== s.pageId) return id;
  // default level: direct children of top-level frames (sections are transparent)
  const outer = [...usable].reverse(); // outermost first
  for (let i = 0; i < outer.length; i++) {
    const id = outer[i];
    const n = doc.nodes[id];
    if (n.type === 'SECTION') {
      if (i === outer.length - 1) return id;
      continue;
    }
    if (isTopFrame(doc, id)) {
      if (i === outer.length - 1) return n.children.length ? null : id;
      return outer[i + 1];
    }
    return id;
  }
  return null;
}

// ---------- gesture state ----------

interface Base {
  ids: string[];
  startScreen: Pt;
  startCanvas: Pt;
  started: boolean;
}

type Gesture =
  | (Base & { kind: 'pan'; pan0: Pt })
  | (Base & {
      kind: 'move';
      boxes: Record<string, Rect>;
      bbox0: Rect;
      clicked: string | null;
      wasSelected: boolean;
      shift: boolean;
      alt: boolean;
      cands: { xs: number[]; ys: number[]; rects: Rect[] };
    })
  | (Base & { kind: 'resize'; handle: string; boxes: Record<string, Rect & { rot: number }>; bbox0: Rect; scaleTool: boolean })
  | (Base & { kind: 'rotate'; center: Pt; a0: number; boxes: Record<string, Rect & { rot: number }> })
  | (Base & { kind: 'marquee'; additive: string[]; container: string })
  | (Base & { kind: 'draw'; tool: Tool; nodeId: string | null; parentId: string })
  | (Base & { kind: 'pencil'; points: Pt[] })
  | (Base & { kind: 'penHandle'; index: number })
  | (Base & { kind: 'vpoint'; nodeId: string; refs: { path: number; point: number; part: 'anchor' | 'in' | 'out' }[]; base: SceneNode })
  | (Base & { kind: 'proto'; fromId: string })
  | (Base & { kind: 'guide'; axis: 'x' | 'y'; id: string | null });

let g: Gesture | null = null;

export function gestureActive() {
  return !!g;
}

function canvasPt(e: { clientX: number; clientY: number }): Pt {
  return screenToCanvas(e.clientX, e.clientY);
}

function attach() {
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}
function detachListeners() {
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onUp);
  window.removeEventListener('pointercancel', onUp);
}

// ---------- snapping ----------

function snapCandidates(doc: DocData, parentId: string, exclude: Set<string>) {
  const s = get();
  const xs: number[] = [];
  const ys: number[] = [];
  const rects: Rect[] = [];
  const parent = doc.nodes[parentId];
  const add = (r: Rect) => {
    rects.push(r);
    xs.push(r.x, r.x + r.w / 2, r.x + r.w);
    ys.push(r.y, r.y + r.h / 2, r.y + r.h);
  };
  for (const c of parent.children) if (!exclude.has(c) && doc.nodes[c]?.visible) add(nodeAABB(doc, c));
  if (parent.type !== 'PAGE') {
    const pb = nodeAABB(doc, parentId);
    add(pb);
    for (const lg of parent.layoutGrids ?? []) {
      if (!lg.visible || lg.type === 'GRID') continue;
      const horizontal = lg.type === 'COLUMNS';
      for (const b of gridBands(lg, horizontal ? parent.width : parent.height)) {
        if (horizontal) xs.push(pb.x + b.start, pb.x + b.start + b.size);
        else ys.push(pb.y + b.start, pb.y + b.start + b.size);
      }
    }
  }
  const page = doc.nodes[s.pageId];
  for (const gd of page.guides ?? []) (gd.axis === 'x' ? xs : ys).push(gd.pos);
  return { xs, ys, rects };
}

function snapValue(values: number[], cands: number[], thr: number): { delta: number; at: number } | null {
  let best: { delta: number; at: number } | null = null;
  for (const v of values)
    for (const c of cands) {
      const d = c - v;
      if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.delta))) best = { delta: d, at: c };
    }
  return best;
}

function snapLinesFor(r: Rect, cands: { rects: Rect[] }, xAt: number | null, yAt: number | null): SnapLine[] {
  const lines: SnapLine[] = [];
  const eps = 0.5;
  if (xAt !== null) {
    let from = r.y,
      to = r.y + r.h;
    for (const c of cands.rects)
      if ([c.x, c.x + c.w / 2, c.x + c.w].some((v) => Math.abs(v - xAt) < eps)) {
        from = Math.min(from, c.y);
        to = Math.max(to, c.y + c.h);
      }
    lines.push({ axis: 'x', pos: xAt, from, to });
  }
  if (yAt !== null) {
    let from = r.x,
      to = r.x + r.w;
    for (const c of cands.rects)
      if ([c.y, c.y + c.h / 2, c.y + c.h].some((v) => Math.abs(v - yAt) < eps)) {
        from = Math.min(from, c.x);
        to = Math.max(to, c.x + c.w);
      }
    lines.push({ axis: 'y', pos: yAt, from, to });
  }
  return lines;
}

const roundPx = (v: number) => (get().snapToPixel ? Math.round(v) : Math.round(v * 100) / 100);

// ---------- pointer down ----------

export function onCanvasPointerDown(e: React.PointerEvent) {
  const s = get();
  if (s.present) return;
  const target = e.target as HTMLElement;
  const startScreen = { x: e.clientX, y: e.clientY };
  const startCanvas = canvasPt(e);
  const base = { startScreen, startCanvas, started: false, ids: [] as string[] };

  // pan: middle button, space held or hand tool
  if (e.button === 1 || ui().spaceDown || s.tool === 'HAND') {
    e.preventDefault();
    g = { ...base, kind: 'pan', pan0: { ...s.pan } };
    setUI({ cursor: 'grabbing' });
    attach();
    return;
  }
  if (e.button !== 0) return;

  // overlay handles
  const handle = target.closest('[data-handle]') as HTMLElement | null;
  if (handle) {
    const h = handle.dataset.handle!;
    if (h.startsWith('proto:')) {
      g = { ...base, kind: 'proto', fromId: h.slice(6) };
      attach();
      return;
    }
    if (h.startsWith('guide:')) {
      const [, axis, id] = h.split(':');
      g = { ...base, kind: 'guide', axis: axis as 'x' | 'y', id: id || null };
      attach();
      return;
    }
    if (h.startsWith('vp:')) {
      startVectorPointDrag(e, h, base);
      return;
    }
    const ids = topLevel(s.doc, s.selection);
    const boxes: Record<string, Rect & { rot: number }> = {};
    for (const id of ids) boxes[id] = { ...nodeBox(s.doc, id) };
    const bbox0 = unionRects(ids.map((id) => nodeAABB(s.doc, id)))!;
    if (h.startsWith('rot')) {
      const single = ids.length === 1 ? boxes[ids[0]] : null;
      const center = single ? { x: single.x + single.w / 2, y: single.y + single.h / 2 } : { x: bbox0.x + bbox0.w / 2, y: bbox0.y + bbox0.h / 2 };
      g = { ...base, ids, kind: 'rotate', center, a0: Math.atan2(startCanvas.y - center.y, startCanvas.x - center.x), boxes };
    } else {
      g = { ...base, ids, kind: 'resize', handle: h, boxes, bbox0, scaleTool: s.tool === 'SCALE' };
    }
    attach();
    return;
  }

  // frame title labels
  const label = target.closest('[data-frame-label]') as HTMLElement | null;
  if (label && s.tool !== 'PEN') {
    const id = label.dataset.frameLabel!;
    if (e.shiftKey) setSelection(s.selection.includes(id) ? s.selection.filter((x) => x !== id) : [...s.selection, id]);
    else if (!s.selection.includes(id)) setSelection([id]);
    startMove(base, id, true, e.shiftKey, e.altKey);
    return;
  }

  // comment pins handle their own clicks
  if (target.closest('[data-comment]')) return;

  if (s.editingVectorId && s.tool !== 'PEN') {
    // click outside vector points leaves vector edit mode
    set({ editingVectorId: null, vectorSel: [] });
  }

  switch (s.tool) {
    case 'MOVE':
    case 'SCALE': {
      const id = pickTarget(target, e.ctrlKey || e.metaKey);
      if (id) {
        const wasSelected = s.selection.includes(id);
        if (e.shiftKey) {
          setSelection(wasSelected ? s.selection.filter((x) => x !== id) : [...s.selection, id]);
          if (wasSelected) return;
        } else if (!wasSelected) setSelection([id]);
        startMove(base, id, wasSelected, e.shiftKey, e.altKey);
      } else {
        const container = marqueeContainer(startCanvas);
        if (!e.shiftKey) setSelection([]);
        g = { ...base, kind: 'marquee', additive: e.shiftKey ? [...s.selection] : [], container };
        attach();
      }
      return;
    }
    case 'TEXT': {
      const parentId = frameAt(s.doc, s.pageId, startCanvas.x, startCanvas.y);
      g = { ...base, kind: 'draw', tool: 'TEXT', nodeId: null, parentId };
      attach();
      return;
    }
    case 'PENCIL':
      g = { ...base, kind: 'pencil', points: [startCanvas] };
      setUI({ pencil: [startCanvas] });
      attach();
      return;
    case 'PEN':
      penDown(e, base);
      return;
    case 'COMMENT':
      setUI({ composer: { x: startCanvas.x, y: startCanvas.y } });
      return;
    default: {
      const parentId = s.tool === 'SECTION' ? sectionParent(startCanvas) : frameAt(s.doc, s.pageId, startCanvas.x, startCanvas.y);
      g = { ...base, kind: 'draw', tool: s.tool, nodeId: null, parentId };
      attach();
    }
  }
}

function sectionParent(p: Pt) {
  const s = get();
  const page = s.doc.nodes[s.pageId];
  for (let i = page.children.length - 1; i >= 0; i--) {
    const n = s.doc.nodes[page.children[i]];
    if (n.type === 'SECTION') {
      const b = nodeAABB(s.doc, n.id);
      if (p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h) return n.id;
    }
  }
  return s.pageId;
}

function marqueeContainer(p: Pt): string {
  const s = get();
  const page = s.doc.nodes[s.pageId];
  const find = (pid: string): string => {
    const node = s.doc.nodes[pid];
    for (let i = node.children.length - 1; i >= 0; i--) {
      const c = s.doc.nodes[node.children[i]];
      if (!c?.visible || !(isFrameLike(c) || c.type === 'SECTION')) continue;
      const b = nodeAABB(s.doc, c.id);
      if (p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h) {
        if (c.type === 'SECTION') return find(c.id);
        return c.children.length ? c.id : pid;
      }
    }
    return pid;
  };
  return find(page.id);
}

function startMove(base: Base, clicked: string, wasSelected: boolean, shift: boolean, alt: boolean) {
  const s = get();
  const ids = topLevel(s.doc, get().selection).filter((id) => !s.doc.nodes[id]?.locked);
  if (!ids.length) return;
  const boxes: Record<string, Rect> = {};
  for (const id of ids) boxes[id] = { ...nodeBox(s.doc, id) };
  const bbox0 = unionRects(ids.map((id) => nodeAABB(s.doc, id)))!;
  const exclude = new Set(ids.flatMap((id) => descendants(s.doc, id, true)));
  const parentId = s.doc.nodes[ids[0]].parentId!;
  g = { ...base, ids, kind: 'move', boxes, bbox0, clicked, wasSelected, shift, alt, cands: snapCandidates(s.doc, parentId, exclude) };
  attach();
}

// ---------- pointer move ----------

function onMove(e: PointerEvent) {
  if (!g) return;
  const s = get();
  const p = canvasPt(e);
  const dxs = e.clientX - g.startScreen.x;
  const dys = e.clientY - g.startScreen.y;
  if (!g.started) {
    if (Math.hypot(dxs, dys) < (g.kind === 'penHandle' ? 2 : 3)) return;
    g.started = true;
    if (g.kind !== 'pan' && g.kind !== 'marquee' && g.kind !== 'proto' && g.kind !== 'guide' && g.kind !== 'pencil') beginGesture();
    if (g.kind === 'move' && g.alt) duplicateForDrag();
  }
  switch (g.kind) {
    case 'pan':
      set({ pan: { x: g.pan0.x + dxs, y: g.pan0.y + dys } });
      return;
    case 'move':
      return moveDrag(g, p, e);
    case 'resize':
      return resizeDrag(g, p, e);
    case 'rotate':
      return rotateDrag(g, p, e);
    case 'marquee': {
      const r = normRect(g.startCanvas, p);
      setUI({ marquee: r });
      const doc = s.doc;
      const cont = doc.nodes[g.container];
      const hits = cont.children.filter((c) => {
        const n = doc.nodes[c];
        if (!n?.visible || n.locked) return false;
        const b = nodeAABB(doc, c);
        if (isTopFrame(doc, c) && cont.type !== 'SECTION') return rectContains(r, b);
        return rectsIntersect(r, b);
      });
      const next = [...new Set([...g.additive, ...hits])];
      if (next.join() !== s.selection.join()) set({ selection: next });
      return;
    }
    case 'draw':
      return drawDrag(g, p, e);
    case 'pencil':
      g.points.push(p);
      setUI({ pencil: [...g.points] });
      return;
    case 'penHandle': {
      const pts = ui().penPoints.slice();
      const a = pts[g.index];
      pts[g.index] = { ...a, out: { x: p.x, y: p.y }, in: e.altKey && a.in ? a.in : { x: 2 * a.x - p.x, y: 2 * a.y - p.y } };
      setUI({ penPoints: pts });
      syncPenNode();
      return;
    }
    case 'vpoint':
      return vectorPointDrag(g, p, e);
    case 'proto': {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      let target = pickTarget(el, false);
      // link to top-level frames
      if (target) {
        let t: string | null = target;
        while (t && !isTopFrame(s.doc, t)) t = s.doc.nodes[t]?.parentId ?? null;
        target = t;
      } else {
        const fid = frameAt(s.doc, s.pageId, p.x, p.y);
        target = fid !== s.pageId ? fid : null;
        while (target && !isTopFrame(s.doc, target)) target = s.doc.nodes[target]?.parentId ?? null;
      }
      if (target === g.fromId) target = null;
      setUI({ protoDrag: { fromId: g.fromId, x: p.x, y: p.y, targetId: target } });
      return;
    }
    case 'guide':
      setUI({ draggingGuide: { axis: g.axis, pos: roundPx(g.axis === 'x' ? p.x : p.y), id: g.id ?? undefined } });
      return;
  }
}

function normRect(a: Pt, b: Pt): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function duplicateForDrag() {
  if (!g || g.kind !== 'move') return;
  const gm = g;
  const newIds: string[] = [];
  update((d) => {
    for (const id of gm.ids) {
      const n = d.nodes[id];
      const p = d.nodes[n.parentId!];
      const { rootId } = cloneSubtree(d, d, id, null);
      insertChild(d, n.parentId!, rootId, p.children.indexOf(id) + 1);
      delete d.nodes[rootId].componentNodeId;
      newIds.push(rootId);
    }
  });
  const boxes: Record<string, Rect> = {};
  gm.ids.forEach((id, i) => (boxes[newIds[i]] = gm.boxes[id]));
  gm.boxes = boxes;
  gm.ids = newIds;
  set({ selection: newIds });
}

function moveDrag(gm: Extract<Gesture, { kind: 'move' }>, p: Pt, e: PointerEvent) {
  const s = get();
  let dx = p.x - gm.startCanvas.x;
  let dy = p.y - gm.startCanvas.y;
  if (e.shiftKey) {
    if (Math.abs(dx) > Math.abs(dy)) dy = 0;
    else dx = 0;
  }
  const doc = s.doc;
  const parentId = doc.nodes[gm.ids[0]]?.parentId;
  if (!parentId) return;
  const exclude = new Set(gm.ids.flatMap((id) => descendants(doc, id, true)));

  // live reparenting
  let target = frameAt(doc, s.pageId, p.x, p.y, exclude);
  const moved: Rect = { x: gm.bbox0.x + dx, y: gm.bbox0.y + dy, w: gm.bbox0.w, h: gm.bbox0.h };
  const tNode = doc.nodes[target];
  const tAuto = !!tNode.layout && tNode.layout.mode !== 'NONE';
  const curNode = doc.nodes[parentId];
  const curBox = curNode.type === 'PAGE' ? null : nodeAABB(doc, parentId);
  const pointerInCur = !curBox || (p.x >= curBox.x && p.y >= curBox.y && p.x <= curBox.x + curBox.w && p.y <= curBox.y + curBox.h);
  const fits = target === s.pageId || tAuto || rectContains(nodeAABB(doc, target), moved);
  if (!fits) target = pointerInCur ? parentId : s.pageId;
  if (pointerInCur && target !== parentId && !tAuto && target !== s.pageId && !rectContains(nodeAABB(doc, target), moved)) target = parentId;
  if (e.ctrlKey || e.metaKey) target = parentId; // hold Ctrl to keep the current parent
  if (target !== parentId) {
    update((d) => {
      for (const id of gm.ids) reparentKeep(d, id, target);
    });
    gm.cands = snapCandidates(get().doc, target, exclude);
  }
  const doc2 = get().doc;
  const parent = doc2.nodes[target];
  const flow = !!parent.layout && parent.layout.mode !== 'NONE' && parent.type !== 'PAGE';
  const allFlow = flow && gm.ids.every((id) => !doc2.nodes[id].absolute);

  if (allFlow) {
    // reorder inside auto layout
    const L = parent.layout!;
    const horizontal = L.mode === 'HORIZONTAL' || (L.mode === 'GRID' && false);
    const siblings = parent.children.filter((c) => !gm.ids.includes(c) && !doc2.nodes[c].absolute);
    let index = siblings.length;
    for (let i = 0; i < siblings.length; i++) {
      const b = nodeAABB(doc2, siblings[i]);
      if (L.mode === 'GRID' || L.wrap) {
        if (p.y < b.y + b.h && (p.y < b.y || p.x < b.x + b.w / 2)) {
          index = i;
          break;
        }
      } else if (horizontal ? p.x < b.x + b.w / 2 : p.y < b.y + b.h / 2) {
        index = i;
        break;
      }
    }
    const order = [...siblings];
    order.splice(index, 0, ...gm.ids);
    const abs = parent.children.filter((c) => doc2.nodes[c].absolute && !gm.ids.includes(c));
    const next = [...order, ...abs];
    if (next.join() !== parent.children.join()) {
      update((d) => {
        d.nodes[target].children = next;
      });
    }
    const pb = nodeAABB(doc2, target);
    const ref = siblings[index] ? nodeAABB(doc2, siblings[index]) : siblings[index - 1] ? nodeAABB(doc2, siblings[index - 1]) : null;
    if (ref) {
      const before = !!siblings[index];
      if (horizontal) {
        const x = before ? ref.x - L.gap / 2 : ref.x + ref.w + L.gap / 2;
        setUI({ dropIndicator: { x1: x, y1: ref.y, x2: x, y2: ref.y + ref.h }, snapLines: [], dropTarget: target });
      } else {
        const y = before ? ref.y - L.gap / 2 : ref.y + ref.h + L.gap / 2;
        setUI({ dropIndicator: { x1: ref.x, y1: y, x2: ref.x + ref.w, y2: y }, snapLines: [], dropTarget: target });
      }
    } else setUI({ dropIndicator: { x1: pb.x, y1: pb.y + pb.h / 2, x2: pb.x + pb.w, y2: pb.y + pb.h / 2 }, dropTarget: target });
    return;
  }

  // snapping
  const thr = 6 / s.zoom;
  const lines: SnapLine[] = [];
  let xAt: number | null = null,
    yAt: number | null = null;
  if (!e.altKey || gm.alt) {
    const sx = snapValue([moved.x, moved.x + moved.w / 2, moved.x + moved.w], gm.cands.xs, thr);
    const sy = snapValue([moved.y, moved.y + moved.h / 2, moved.y + moved.h], gm.cands.ys, thr);
    if (sx && !(e.shiftKey && dx === 0)) {
      dx += sx.delta;
      xAt = sx.at;
    }
    if (sy && !(e.shiftKey && dy === 0)) {
      dy += sy.delta;
      yAt = sy.at;
    }
  }
  const finalRect = { ...moved, x: gm.bbox0.x + dx, y: gm.bbox0.y + dy };
  lines.push(...snapLinesFor(finalRect, gm.cands, xAt, yAt));
  setUI({ snapLines: lines, dropIndicator: null, dropTarget: target !== s.pageId ? target : null });
  const o = containerOrigin(doc2, target);
  update((d) => {
    for (const id of gm.ids) {
      const b = gm.boxes[id];
      const n = d.nodes[id];
      n.x = roundPx(b.x + dx - o.x);
      n.y = roundPx(b.y + dy - o.y);
    }
  });
}

// ---------- resize ----------

function applyConstraints(d: DocData, frameId: string, base: DocData, oldW: number, oldH: number, newW: number, newH: number) {
  const f = d.nodes[frameId];
  if (!f) return;
  const flow = f.layout && f.layout.mode !== 'NONE';
  const dw = newW - oldW;
  const dh = newH - oldH;
  for (const c of f.children) {
    const n = d.nodes[c];
    const b = base.nodes[c];
    if (!n || !b) continue;
    if (flow && !n.absolute) continue;
    switch (n.constraints.h) {
      case 'RIGHT':
        n.x = b.x + dw;
        break;
      case 'LEFT_RIGHT':
        n.width = Math.max(0.01, b.width + dw);
        break;
      case 'CENTER':
        n.x = b.x + dw / 2;
        break;
      case 'SCALE':
        n.x = (b.x * newW) / (oldW || 1);
        n.width = (b.width * newW) / (oldW || 1);
        break;
      default:
        n.x = b.x;
    }
    switch (n.constraints.v) {
      case 'BOTTOM':
        n.y = b.y + dh;
        break;
      case 'TOP_BOTTOM':
        n.height = Math.max(0.01, b.height + dh);
        break;
      case 'CENTER':
        n.y = b.y + dh / 2;
        break;
      case 'SCALE':
        n.y = (b.y * newH) / (oldH || 1);
        n.height = (b.height * newH) / (oldH || 1);
        break;
      default:
        n.y = b.y;
    }
    if (isFrameLike(n) && (n.width !== b.width || n.height !== b.height)) applyConstraints(d, c, base, b.width, b.height, n.width, n.height);
  }
}

function scaleChildren(d: DocData, id: string, base: DocData, sx: number, sy: number, deep: boolean) {
  const node = d.nodes[id];
  for (const c of node.children) {
    const n = d.nodes[c];
    const b = base.nodes[c];
    if (!n || !b) continue;
    n.x = b.x * sx;
    n.y = b.y * sy;
    n.width = Math.max(0.01, b.width * sx);
    n.height = b.type === 'LINE' ? 0 : Math.max(0.01, b.height * sy);
    if (n.vector && b.vector) n.vector = scaleVector(b.vector, sx, sy);
    if (deep) scaleStyle(n, b, Math.min(Math.abs(sx), Math.abs(sy)));
    scaleChildren(d, c, base, sx, sy, deep);
  }
}

function scaleVector(v: NonNullable<SceneNode['vector']>, sx: number, sy: number) {
  const sp = (q?: Pt) => (q ? { x: q.x * sx, y: q.y * sy } : undefined);
  return { ...v, paths: v.paths.map((p) => ({ ...p, points: p.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy, in: sp(pt.in), out: sp(pt.out) })) })) };
}

/** K (scale) tool: scale stroke widths, fonts, radii and effects too. */
function scaleStyle(n: SceneNode, b: SceneNode, k: number) {
  n.strokeWeight = b.strokeWeight * k;
  n.radius = b.radius * k;
  if (b.radii) n.radii = b.radii.map((r) => r * k) as SceneNode['radii'];
  n.effects = b.effects.map((e) => ({ ...e, x: e.x * k, y: e.y * k, blur: e.blur * k, spread: e.spread * k }));
  if (n.text && b.text) {
    n.text.fontSize = b.text.fontSize * k;
    if (b.text.lineHeight.unit === 'PX') n.text.lineHeight = { ...b.text.lineHeight, value: b.text.lineHeight.value * k };
    if (b.text.letterSpacing.unit === 'PX') n.text.letterSpacing = { ...b.text.letterSpacing, value: b.text.letterSpacing.value * k };
  }
  if (n.layout && b.layout) {
    n.layout.gap = b.layout.gap * k;
    n.layout.rowGap = b.layout.rowGap * k;
    n.layout.padding = b.layout.padding.map((p) => p * k) as [number, number, number, number];
  }
}

function resizeDrag(gr: Extract<Gesture, { kind: 'resize' }>, p: Pt, e: PointerEvent) {
  const s = get();
  const base = s.gestureBase ?? s.doc;
  const h = gr.handle;
  const thr = 6 / s.zoom;
  const lines: SnapLine[] = [];

  const edges = (b: Rect, lp: Pt, aspect: boolean, sym: boolean) => {
    let x0 = b.x,
      y0 = b.y,
      x1 = b.x + b.w,
      y1 = b.y + b.h;
    if (h.includes('w')) x0 = lp.x;
    if (h.includes('e')) x1 = lp.x;
    if (h.includes('n')) y0 = lp.y;
    if (h.includes('s')) y1 = lp.y;
    if (sym) {
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      if (h.includes('w')) x1 = 2 * cx - x0;
      if (h.includes('e')) x0 = 2 * cx - x1;
      if (h.includes('n')) y1 = 2 * cy - y0;
      if (h.includes('s')) y0 = 2 * cy - y1;
    }
    if (aspect && b.w && b.h) {
      const ratio = b.w / b.h;
      let w = x1 - x0;
      let hh = y1 - y0;
      const horizontalOnly = h === 'e' || h === 'w';
      const verticalOnly = h === 'n' || h === 's';
      if (horizontalOnly || (!verticalOnly && Math.abs(w / b.w) >= Math.abs(hh / b.h))) hh = w / ratio;
      else w = hh * ratio;
      if (horizontalOnly || verticalOnly) {
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;
        if (horizontalOnly) {
          y0 = cy - hh / 2;
          y1 = cy + hh / 2;
        } else {
          x0 = cx - w / 2;
          x1 = cx + w / 2;
        }
      } else {
        if (h.includes('w')) x0 = x1 - w;
        else x1 = x0 + w;
        if (h.includes('n')) y0 = y1 - hh;
        else y1 = y0 + hh;
      }
    }
    return { x0, y0, x1, y1 };
  };

  if (gr.ids.length === 1) {
    const id = gr.ids[0];
    const b = gr.boxes[id];
    const bn = base.nodes[id];
    if (!bn) return;
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const lp = b.rot ? rotatePoint(p.x, p.y, c.x, c.y, -b.rot) : { ...p };
    // snap the dragged edges when unrotated
    if (!b.rot && !e.altKey) {
      const parentId = s.doc.nodes[id].parentId!;
      const cands = snapCandidates(s.doc, parentId, new Set(descendants(s.doc, id, true)));
      if (h.includes('w') || h.includes('e')) {
        const sx = snapValue([lp.x], cands.xs, thr);
        if (sx) lp.x = sx.at;
      }
      if (h.includes('n') || h.includes('s')) {
        const sy = snapValue([lp.y], cands.ys, thr);
        if (sy) lp.y = sy.at;
      }
    }
    let { x0, y0, x1, y1 } = edges(b, lp, e.shiftKey || gr.scaleTool, e.altKey);
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    let w = roundPx(Math.max(bn.type === 'LINE' ? 0.01 : 1, x1 - x0));
    let hh = bn.type === 'LINE' ? 0 : roundPx(Math.max(1, y1 - y0));
    if (bn.type === 'LINE' && !(h.includes('e') || h.includes('w'))) w = b.w;
    const lc = { x: (x0 + x0 + w) / 2, y: (y0 + y0 + hh) / 2 };
    const ac = b.rot ? rotatePoint(lc.x, lc.y, c.x, c.y, b.rot) : lc;
    const absX = ac.x - w / 2;
    const absY = ac.y - hh / 2;
    if (!b.rot) lines.push(...snapLinesFor({ x: absX, y: absY, w, h: hh }, { rects: [] }, null, null));
    const horiz = h.includes('e') || h.includes('w');
    const vert = h.includes('n') || h.includes('s');
    update((d) => {
      const n = d.nodes[id];
      const parent = d.nodes[n.parentId!];
      const flow = parent.layout && parent.layout.mode !== 'NONE' && !n.absolute && parent.type !== 'PAGE';
      const o = containerOrigin(d, n.parentId!);
      if (!flow) {
        n.x = roundPx(absX - o.x);
        n.y = roundPx(absY - o.y);
      }
      if (horiz) n.width = w;
      if (vert) n.height = hh;
      if (horiz && n.sizingH !== 'FIXED') n.sizingH = 'FIXED';
      if (vert && n.sizingV !== 'FIXED') n.sizingV = 'FIXED';
      if (n.text) {
        if (horiz && !vert && bn.text?.autoResize === 'WIDTH') n.text.autoResize = 'HEIGHT';
        else if (vert) n.text.autoResize = n.text.autoResize === 'TRUNCATE' ? 'TRUNCATE' : 'NONE';
        applyAutoResize(n);
        if (horiz) n.sizingH = 'FIXED';
      }
      if (n.componentNodeId || n.type === 'INSTANCE') n.overrides = [...new Set([...(n.overrides ?? []), 'size', 'width', 'height'])];
      const sx = w / (b.w || 1);
      const sy = hh / (b.h || 1);
      if (n.type === 'VECTOR' && bn.vector) n.vector = scaleVector(bn.vector, sx, bn.height ? sy : 1);
      if (gr.scaleTool) {
        scaleStyle(n, bn, Math.min(sx, sy));
        scaleChildren(d, id, base, sx, sy, true);
      } else if (n.type === 'GROUP' || n.type === 'BOOLEAN') {
        scaleChildren(d, id, base, sx, sy, false);
      } else if (isFrameLike(n) && !(e.ctrlKey || e.metaKey)) {
        applyConstraints(d, id, base, bn.width, bn.height, n.width, n.height);
      }
    });
  } else {
    const b = gr.bbox0;
    let { x0, y0, x1, y1 } = edges(b, p, e.shiftKey || gr.scaleTool, e.altKey);
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    const sx = (x1 - x0) / (b.w || 1);
    const sy = (y1 - y0) / (b.h || 1);
    update((d) => {
      for (const id of gr.ids) {
        const n = d.nodes[id];
        const bn = base.nodes[id];
        const nb = gr.boxes[id];
        const o = containerOrigin(d, n.parentId!);
        n.x = roundPx(x0 + (nb.x - b.x) * sx - o.x);
        n.y = roundPx(y0 + (nb.y - b.y) * sy - o.y);
        n.width = Math.max(1, roundPx(bn.width * sx));
        if (n.type !== 'LINE') n.height = Math.max(1, roundPx(bn.height * sy));
        n.sizingH = n.sizingH === 'HUG' && n.type !== 'TEXT' ? 'FIXED' : n.sizingH;
        if (n.text && n.text.autoResize === 'WIDTH') {
          n.text.autoResize = 'HEIGHT';
          applyAutoResize(n);
        }
        if (gr.scaleTool) {
          scaleStyle(n, bn, Math.min(sx, sy));
          scaleChildren(d, id, base, sx, sy, true);
        } else if (n.type === 'GROUP' || n.type === 'BOOLEAN') scaleChildren(d, id, base, sx, sy, false);
        else if (isFrameLike(n)) applyConstraints(d, id, base, bn.width, bn.height, n.width, n.height);
        if (n.type === 'VECTOR' && bn.vector) n.vector = scaleVector(bn.vector, sx, sy);
      }
    });
  }
  setUI({ snapLines: lines });
}

// ---------- rotate ----------

function rotateDrag(gr: Extract<Gesture, { kind: 'rotate' }>, p: Pt, e: PointerEvent) {
  const s = get();
  const base = s.gestureBase ?? s.doc;
  const a = Math.atan2(p.y - gr.center.y, p.x - gr.center.x);
  let da = ((a - gr.a0) * 180) / Math.PI;
  update((d) => {
    for (const id of gr.ids) {
      const n = d.nodes[id];
      const bn = base.nodes[id];
      let rot = bn.rotation + da;
      if (e.shiftKey) {
        rot = Math.round(rot / 15) * 15;
        if (gr.ids.length > 1) da = rot - bn.rotation;
      }
      rot = ((((rot + 180) % 360) + 360) % 360) - 180;
      n.rotation = Math.round(rot * 100) / 100;
      if (gr.ids.length > 1) {
        const b = gr.boxes[id];
        const c = rotatePoint(b.x + b.w / 2, b.y + b.h / 2, gr.center.x, gr.center.y, da);
        const o = containerOrigin(d, n.parentId!);
        n.x = roundPx(c.x - b.w / 2 - o.x);
        n.y = roundPx(c.y - b.h / 2 - o.y);
      }
    }
  });
}

// ---------- draw ----------

const DRAW_TYPES: Partial<Record<Tool, NodeType>> = {
  FRAME: 'FRAME',
  SECTION: 'SECTION',
  SLICE: 'FRAME',
  RECTANGLE: 'RECTANGLE',
  ELLIPSE: 'ELLIPSE',
  POLYGON: 'POLYGON',
  STAR: 'STAR',
  LINE: 'LINE',
  ARROW: 'LINE',
  TEXT: 'TEXT',
};

function drawRect(gd: Extract<Gesture, { kind: 'draw' }>, p: Pt, e: { shiftKey: boolean; altKey: boolean }): { r: Rect; rot: number } {
  const a = gd.startCanvas;
  if (gd.tool === 'LINE' || gd.tool === 'ARROW') {
    let dx = p.x - a.x;
    let dy = p.y - a.y;
    let ang = Math.atan2(dy, dx);
    if (e.shiftKey) ang = (Math.round((ang * 180) / Math.PI / 45) * 45 * Math.PI) / 180;
    const len = Math.hypot(dx, dy);
    dx = Math.cos(ang) * len;
    dy = Math.sin(ang) * len;
    const cx = a.x + dx / 2;
    const cy = a.y + dy / 2;
    return { r: { x: roundPx(cx - len / 2), y: roundPx(cy), w: roundPx(len), h: 0 }, rot: Math.round(((ang * 180) / Math.PI) * 100) / 100 };
  }
  let w = p.x - a.x;
  let h = p.y - a.y;
  if (e.shiftKey) {
    const m = Math.max(Math.abs(w), Math.abs(h));
    w = Math.sign(w || 1) * m;
    h = Math.sign(h || 1) * m;
  }
  let x = w < 0 ? a.x + w : a.x;
  let y = h < 0 ? a.y + h : a.y;
  w = Math.abs(w);
  h = Math.abs(h);
  if (e.altKey) {
    x = a.x - w;
    y = a.y - h;
    w *= 2;
    h *= 2;
  }
  return { r: { x: roundPx(x), y: roundPx(y), w: Math.max(1, roundPx(w)), h: Math.max(1, roundPx(h)) }, rot: 0 };
}

function drawDrag(gd: Extract<Gesture, { kind: 'draw' }>, p: Pt, e: PointerEvent) {
  const { r, rot } = drawRect(gd, p, e);
  const s = get();
  if (!gd.nodeId) {
    const type = DRAW_TYPES[gd.tool]!;
    const extra: Partial<SceneNode> = { rotation: rot };
    if (gd.tool === 'ARROW') extra.strokeCap = 'ARROW';
    if (gd.tool === 'TEXT') {
      extra.text = { ...createNode('TEXT').text!, characters: '', autoResize: 'HEIGHT' };
      extra.sizingH = 'FIXED';
      extra.sizingV = 'HUG';
    }
    if (gd.tool === 'SLICE') Object.assign(extra, { name: 'Slice', fills: [], clip: false, exportSettings: [{ id: uid('x'), format: 'PNG', scale: 1, suffix: '' }] });
    gd.nodeId = createShape(type, r, gd.parentId, extra);
    const parent = s.doc.nodes[gd.parentId];
    if (parent?.layout && parent.layout.mode !== 'NONE' && gd.tool !== 'TEXT') {
      // drawing inside auto layout places the shape absolutely until released
      update((d) => {
        d.nodes[gd.nodeId!].absolute = true;
      });
    }
    return;
  }
  const o = containerOrigin(s.doc, gd.parentId);
  update((d) => {
    const n = d.nodes[gd.nodeId!];
    n.x = r.x - o.x;
    n.y = r.y - o.y;
    n.width = r.w;
    n.height = r.h;
    n.rotation = rot;
  });
}

function finishDraw(gd: Extract<Gesture, { kind: 'draw' }>) {
  const s = get();
  if (!gd.started) {
    // click: default sized shape or a text cursor
    if (gd.tool === 'TEXT') {
      const o = containerOrigin(s.doc, gd.parentId);
      const n = createNode('TEXT', { x: roundPx(gd.startCanvas.x - o.x), y: roundPx(gd.startCanvas.y - o.y - 10) });
      n.text!.characters = '';
      addNode(n, gd.parentId);
      set({ editingTextId: n.id, tool: 'MOVE' });
      return;
    }
    const type = DRAW_TYPES[gd.tool]!;
    const size = gd.tool === 'FRAME' || gd.tool === 'SECTION' ? 100 : 100;
    const r = { x: roundPx(gd.startCanvas.x - (type === 'LINE' ? 0 : size / 2)), y: roundPx(gd.startCanvas.y - (type === 'LINE' ? 0 : size / 2)), w: size, h: type === 'LINE' ? 0 : size };
    beginGesture();
    gd.nodeId = createShape(type, r, gd.parentId, gd.tool === 'ARROW' ? { strokeCap: 'ARROW' } : {});
  }
  const id = gd.nodeId!;
  update((d) => {
    const n = d.nodes[id];
    if (!n) return;
    const parent = d.nodes[n.parentId!];
    if (n.absolute && parent.layout && parent.layout.mode !== 'NONE') n.absolute = false;
    // a newly drawn frame adopts sibling layers it fully covers
    if ((n.type === 'FRAME' || n.type === 'SECTION') && gd.tool !== 'SLICE') {
      const box = { x: n.x, y: n.y, w: n.width, h: n.height };
      for (const c of [...parent.children]) {
        if (c === id) continue;
        const cn = d.nodes[c];
        if (!cn || cn.locked) continue;
        const cb = { x: cn.x, y: cn.y, w: cn.width, h: cn.height };
        if (rectContains(box, cb) && !(parent.layout && parent.layout.mode !== 'NONE')) {
          insertChild(d, id, c);
          cn.x -= n.x;
          cn.y -= n.y;
        }
      }
    }
  });
  endGesture();
  setSelection([id]);
  if (gd.tool === 'TEXT') set({ editingTextId: id });
  set({ tool: 'MOVE' });
}

// ---------- pen ----------

let penNodeId: string | null = null;
let penParent: string | null = null;

function penDown(e: React.PointerEvent, base: Base) {
  const s = get();
  const p = canvasPt(e);
  const pts = ui().penPoints;
  if (pts.length > 1) {
    const first = pts[0];
    const d = Math.hypot(first.x - p.x, first.y - p.y) * s.zoom;
    if (d < 8) {
      finishPen(true);
      return;
    }
  }
  if (!penNodeId) {
    penParent = frameAt(s.doc, s.pageId, p.x, p.y);
    const o = containerOrigin(s.doc, penParent);
    const n = createNode('VECTOR', { x: p.x - o.x, y: p.y - o.y, width: 0.01, height: 0.01, name: 'Vector' });
    beginGesture();
    addNode(n, penParent);
    penNodeId = n.id;
  }
  setUI({ penPoints: [...pts, { x: roundPx(p.x), y: roundPx(p.y) }] });
  syncPenNode();
  g = { ...base, kind: 'penHandle', index: ui().penPoints.length - 1 };
  attach();
}

function syncPenNode(closed = false) {
  if (!penNodeId) return;
  const pts = ui().penPoints;
  if (!pts.length) return;
  const d = vectorPathD([{ closed, points: pts }]);
  const b = pathBounds(d) ?? { x: pts[0].x, y: pts[0].y, w: 0, h: 0 };
  const id = penNodeId;
  const parent = penParent!;
  update((doc) => {
    const n = doc.nodes[id];
    if (!n) return;
    const o = containerOrigin(doc, parent);
    n.x = b.x - o.x;
    n.y = b.y - o.y;
    n.width = Math.max(0.01, b.w);
    n.height = Math.max(0.01, b.h);
    const rel = (q?: Pt) => (q ? { x: q.x - b.x, y: q.y - b.y } : undefined);
    n.vector = { paths: [{ closed, points: pts.map((q) => ({ x: q.x - b.x, y: q.y - b.y, in: rel(q.in), out: rel(q.out) })) }] };
  });
}

export function finishPen(closed = false) {
  if (!penNodeId) return;
  const pts = ui().penPoints;
  const id = penNodeId;
  if (pts.length < 2) {
    cancelGesture();
  } else {
    syncPenNode(closed);
    if (closed) {
      update((d) => {
        const n = d.nodes[id];
        if (n && !n.fills.length) n.fills = [{ id: uid('p'), type: 'SOLID', visible: true, opacity: 1, color: '#D9D9D9' }];
      });
    }
    endGesture();
    setSelection([id]);
  }
  penNodeId = null;
  penParent = null;
  setUI({ penPoints: [], penCursor: null });
  set({ tool: 'MOVE' });
}

export function penActive() {
  return !!penNodeId;
}

// ---------- vector edit ----------

function startVectorPointDrag(e: React.PointerEvent, h: string, base: Base) {
  const s = get();
  const id = s.editingVectorId;
  if (!id) return;
  const [, path, point, part] = h.split(':');
  const ref = { path: +path, point: +point, part: part as 'anchor' | 'in' | 'out' };
  let sel = s.vectorSel;
  const isSel = sel.some((x) => x.path === ref.path && x.point === ref.point);
  if (ref.part === 'anchor') {
    if (e.shiftKey) sel = isSel ? sel.filter((x) => !(x.path === ref.path && x.point === ref.point)) : [...sel, { path: ref.path, point: ref.point }];
    else if (!isSel) sel = [{ path: ref.path, point: ref.point }];
    set({ vectorSel: sel });
  }
  const refs = ref.part === 'anchor' ? sel.map((x) => ({ ...x, part: 'anchor' as const })) : [ref];
  g = { ...base, kind: 'vpoint', nodeId: id, refs, base: JSON.parse(JSON.stringify(s.doc.nodes[id])) };
  attach();
}

function vectorPointDrag(gv: Extract<Gesture, { kind: 'vpoint' }>, p: Pt, e: PointerEvent) {
  const dx = p.x - gv.startCanvas.x;
  const dy = p.y - gv.startCanvas.y;
  const b = gv.base;
  update((d) => {
    const n = d.nodes[gv.nodeId];
    if (!n?.vector || !b.vector) return;
    const paths = JSON.parse(JSON.stringify(b.vector.paths)) as NonNullable<SceneNode['vector']>['paths'];
    for (const r of gv.refs) {
      const pt = paths[r.path]?.points[r.point];
      if (!pt) continue;
      const sh = (q?: Pt) => (q ? { x: q.x + dx, y: q.y + dy } : undefined);
      if (r.part === 'anchor') {
        pt.x += dx;
        pt.y += dy;
        pt.in = sh(pt.in);
        pt.out = sh(pt.out);
      } else {
        const hp = pt[r.part]!;
        const np = { x: hp.x + dx, y: hp.y + dy };
        pt[r.part] = np;
        const other = r.part === 'in' ? 'out' : 'in';
        if (!e.altKey && pt[other]) pt[other] = { x: 2 * pt.x - np.x, y: 2 * pt.y - np.y };
      }
    }
    n.vector = { ...n.vector, paths };
  });
}

/** Re-fit a vector node's box to its path after point edits. */
export function normalizeVector(id: string) {
  update((d) => {
    const n = d.nodes[id];
    if (!n?.vector) return;
    const b = pathBounds(vectorPathD(n.vector.paths));
    if (!b || (Math.abs(b.x) < 0.01 && Math.abs(b.y) < 0.01 && Math.abs(b.w - n.width) < 0.01 && Math.abs(b.h - n.height) < 0.01)) return;
    const mv = (q?: Pt) => (q ? { x: q.x - b.x, y: q.y - b.y } : undefined);
    n.vector = { ...n.vector, paths: n.vector.paths.map((p) => ({ ...p, points: p.points.map((pt) => ({ x: pt.x - b.x, y: pt.y - b.y, in: mv(pt.in), out: mv(pt.out) })) })) };
    const c0 = rotatePoint(n.x + n.width / 2, n.y + n.height / 2, n.x + n.width / 2, n.y + n.height / 2, 0);
    void c0;
    n.x += b.x;
    n.y += b.y;
    n.width = Math.max(0.01, b.w);
    n.height = Math.max(0.01, b.h);
  });
}

export function deleteVectorPoints() {
  const s = get();
  const id = s.editingVectorId;
  if (!id || !s.vectorSel.length) return false;
  update((d) => {
    const n = d.nodes[id];
    if (!n?.vector) return;
    const sel = s.vectorSel;
    n.vector.paths = n.vector.paths
      .map((p, pi) => ({ ...p, points: p.points.filter((_, i) => !sel.some((x) => x.path === pi && x.point === i)) }))
      .filter((p) => p.points.length > 0);
  });
  set({ vectorSel: [] });
  normalizeVector(id);
  return true;
}

// ---------- pointer up ----------

function onUp(e: PointerEvent) {
  const cur = g;
  g = null;
  detachListeners();
  if (!cur) return;
  const s = get();
  switch (cur.kind) {
    case 'pan':
      setUI({ cursor: null });
      break;
    case 'move':
      if (!cur.started) {
        if (cur.wasSelected && !cur.shift && cur.clicked && s.selection.length > 1) setSelection([cur.clicked]);
      } else endGesture();
      setUI({ snapLines: [], dropIndicator: null, dropTarget: null });
      break;
    case 'resize':
    case 'rotate':
      endGesture();
      setUI({ snapLines: [] });
      break;
    case 'marquee':
      setUI({ marquee: null });
      break;
    case 'draw':
      finishDraw(cur);
      break;
    case 'pencil': {
      setUI({ pencil: [] });
      if (cur.points.length < 2) break;
      const path = simplifyStroke(cur.points);
      const d = vectorPathD([path]);
      const b = pathBounds(d);
      if (!b) break;
      const parentId = frameAt(s.doc, s.pageId, cur.points[0].x, cur.points[0].y);
      const o = containerOrigin(s.doc, parentId);
      const mv = (q?: Pt) => (q ? { x: q.x - b.x, y: q.y - b.y } : undefined);
      const n = createNode('VECTOR', {
        name: 'Pencil',
        x: b.x - o.x,
        y: b.y - o.y,
        width: Math.max(0.01, b.w),
        height: Math.max(0.01, b.h),
        strokeWeight: 2,
        strokeCap: 'ROUND',
        strokeJoin: 'round',
        vector: { paths: [{ closed: false, points: path.points.map((pt) => ({ x: pt.x - b.x, y: pt.y - b.y, in: mv(pt.in), out: mv(pt.out) })) }] },
      });
      addNode(n, parentId);
      break;
    }
    case 'penHandle':
      break;
    case 'vpoint':
      if (cur.started) {
        normalizeVector(cur.nodeId);
        endGesture();
      }
      break;
    case 'proto': {
      const pd = ui().protoDrag;
      setUI({ protoDrag: null });
      if (pd?.targetId) {
        update((d) => {
          const n = d.nodes[cur.fromId];
          const r = defaultReaction();
          r.destinationId = pd.targetId!;
          n.reactions = [...(n.reactions ?? []).filter((x) => !(x.trigger === 'ON_CLICK' && x.action === 'NAVIGATE')), r];
        });
      }
      break;
    }
    case 'guide': {
      const dg = ui().draggingGuide;
      setUI({ draggingGuide: null });
      if (!dg) break;
      const overRuler = cur.axis === 'x' ? e.clientY - document.querySelector('.canvas')!.getBoundingClientRect().top < 20 : e.clientX - document.querySelector('.canvas')!.getBoundingClientRect().left < 20;
      update((d) => {
        const page = d.nodes[s.pageId];
        page.guides = (page.guides ?? []).filter((x) => x.id !== cur.id);
        if (!overRuler) page.guides.push({ id: cur.id ?? uid('gd'), axis: cur.axis, pos: dg.pos });
      });
      break;
    }
  }
}

export function startGuideFromRuler(e: React.PointerEvent, axis: 'x' | 'y') {
  const base = { startScreen: { x: e.clientX, y: e.clientY }, startCanvas: canvasPt(e), started: false, ids: [] };
  g = { ...base, kind: 'guide', axis, id: null };
  attach();
}

// ---------- hover, wheel, dbl click, drop ----------

export function onCanvasHover(e: React.PointerEvent) {
  if (g) return;
  const s = get();
  if (s.tool === 'PEN' && penNodeId) {
    setUI({ penCursor: canvasPt(e) });
  }
  if (s.tool !== 'MOVE' && s.tool !== 'SCALE') {
    if (s.hoverId) set({ hoverId: null });
    return;
  }
  const id = pickTarget(e.target as Element, e.ctrlKey || e.metaKey);
  if (id !== s.hoverId) set({ hoverId: id });
  updateMeasures();
}

/** Alt-hover distance measurement between the selection and the hovered layer. */
export function updateMeasures() {
  const s = get();
  const u = ui();
  if (!u.altDown || !s.selection.length) {
    if (u.measures.length) setUI({ measures: [] });
    return;
  }
  const doc = s.doc;
  const a = unionRects(s.selection.map((id) => nodeAABB(doc, id)))!;
  let bId = s.hoverId && !s.selection.includes(s.hoverId) ? s.hoverId : null;
  if (!bId) {
    const p = doc.nodes[s.selection[0]]?.parentId;
    if (p && doc.nodes[p]?.type !== 'PAGE') bId = p;
  }
  if (!bId) return setUI({ measures: [] });
  const b = nodeAABB(doc, bId);
  const m: { x1: number; y1: number; x2: number; y2: number; label: string }[] = [];
  const inside = rectContains(b, a);
  const cy = a.y + a.h / 2;
  const cx = a.x + a.w / 2;
  const fmt = (v: number) => String(Math.round(v * 100) / 100);
  if (inside) {
    m.push({ x1: b.x, y1: cy, x2: a.x, y2: cy, label: fmt(a.x - b.x) });
    m.push({ x1: a.x + a.w, y1: cy, x2: b.x + b.w, y2: cy, label: fmt(b.x + b.w - a.x - a.w) });
    m.push({ x1: cx, y1: b.y, x2: cx, y2: a.y, label: fmt(a.y - b.y) });
    m.push({ x1: cx, y1: a.y + a.h, x2: cx, y2: b.y + b.h, label: fmt(b.y + b.h - a.y - a.h) });
  } else {
    if (b.x >= a.x + a.w) m.push({ x1: a.x + a.w, y1: cy, x2: b.x, y2: cy, label: fmt(b.x - a.x - a.w) });
    if (b.x + b.w <= a.x) m.push({ x1: b.x + b.w, y1: cy, x2: a.x, y2: cy, label: fmt(a.x - b.x - b.w) });
    if (b.y >= a.y + a.h) m.push({ x1: cx, y1: a.y + a.h, x2: cx, y2: b.y, label: fmt(b.y - a.y - a.h) });
    if (b.y + b.h <= a.y) m.push({ x1: cx, y1: b.y + b.h, x2: cx, y2: a.y, label: fmt(a.y - b.y - b.h) });
  }
  setUI({ measures: m.filter((x) => x.label !== '0') });
}

export function onCanvasWheel(e: WheelEvent) {
  e.preventDefault();
  const s = get();
  if (s.present) return;
  if (e.ctrlKey || e.metaKey) {
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025) * (Math.abs(e.deltaY) < 40 ? 4 : 1));
    setZoom(s.zoom * factor, { x: e.clientX, y: e.clientY });
  } else {
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
    set({ pan: { x: s.pan.x - dx, y: s.pan.y - dy } });
  }
}

export function onCanvasDoubleClick(e: React.MouseEvent) {
  const s = get();
  if (s.tool === 'PEN') {
    finishPen(false);
    return;
  }
  const target = e.target as HTMLElement;
  const label = target.closest('[data-frame-label]') as HTMLElement | null;
  if (label) {
    setUI({ renamingFrame: label.dataset.frameLabel! });
    return;
  }
  const sel = s.selection.length === 1 ? s.doc.nodes[s.selection[0]] : undefined;
  const hit = target.closest('[data-id]') as HTMLElement | null;
  if (sel) {
    if (sel.type === 'TEXT' && hit?.dataset.id === sel.id) {
      set({ editingTextId: sel.id });
      return;
    }
    if (['VECTOR', 'STAR', 'POLYGON', 'ELLIPSE', 'LINE', 'RECTANGLE'].includes(sel.type) && hit && chainFor(s.doc, hit.dataset.id!).includes(sel.id)) {
      enterVectorEdit(sel.id);
      return;
    }
    if (hit) {
      const chain = chainFor(s.doc, hit.dataset.id!);
      const idx = chain.indexOf(sel.id);
      if (idx > 0) {
        const next = chain[idx - 1];
        setSelection([next]);
        if (s.doc.nodes[next].type === 'TEXT' && idx - 1 === 0) set({ editingTextId: next });
        return;
      }
    }
  }
  if (hit) {
    // double-click on a top-level frame background selects the frame itself
    const id = pickTarget(target, false);
    const deepest = hit.dataset.id!;
    if (!id && isTopFrame(s.doc, deepest)) setSelection([deepest]);
    else if (id && s.doc.nodes[id]?.type === 'TEXT') {
      setSelection([id]);
      set({ editingTextId: id });
    }
  }
}

export function enterVectorEdit(id: string) {
  const s = get();
  const n = s.doc.nodes[id];
  if (!n) return;
  if (n.type !== 'VECTOR') {
    // shapes become editable vectors
    import('../store/actions').then(({ flattenSelection }) => {
      setSelection([id]);
      flattenSelection();
      set({ editingVectorId: id, vectorSel: [] });
    });
    return;
  }
  set({ editingVectorId: id, vectorSel: [] });
}

export async function onCanvasDrop(e: React.DragEvent) {
  e.preventDefault();
  const p = canvasPt(e);
  const comp = e.dataTransfer.getData('application/x-pageforge-component');
  if (comp) {
    const { createInstance } = await import('../store/actions');
    createInstance(comp, p);
    return;
  }
  const files = Array.from(e.dataTransfer.files);
  if (files.length) {
    const { placeImages } = await import('../store/actions');
    await placeImages(files, p);
  }
}

export { storeImage };
