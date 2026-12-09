import { produce } from 'immer';
import type { DocData, SceneNode } from '../types';
import { ancestors, removeNode, uid } from '../doc/model';
import { rotatedBounds } from '../doc/geometry';

/** Keys never copied from a main component node into its instance copies. */
const NEVER_COPY = new Set(['id', 'parentId', 'children', 'componentNodeId', 'overrides']);
/** Extra keys kept per-instance on the instance root. */
const ROOT_KEEP = new Set([
  'x',
  'y',
  'rotation',
  'constraints',
  'absolute',
  'sizingH',
  'sizingV',
  'minW',
  'maxW',
  'minH',
  'maxH',
  'propValues',
  'componentProps',
  'componentId',
  'description',
  'type',
  'exportSettings',
  'reactions',
  'locked',
  'modes',
  'flipX',
  'flipY',
]);

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const copy = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

function copyProps(src: SceneNode, dst: SceneNode, isRoot: boolean) {
  const ov = new Set(dst.overrides ?? []);
  const keys = new Set([...Object.keys(src), ...Object.keys(dst)]);
  const d = dst as unknown as Record<string, unknown>;
  const s = src as unknown as Record<string, unknown>;
  for (const k of keys) {
    if (NEVER_COPY.has(k)) continue;
    if (isRoot && ROOT_KEEP.has(k)) continue;
    if (ov.has(k)) continue;
    if (k === 'text' && src.text && dst.text) {
      const dt = dst.text as unknown as Record<string, unknown>;
      const st = src.text as unknown as Record<string, unknown>;
      for (const tk of Object.keys(st)) {
        if (ov.has(`text.${tk}`)) continue;
        if (!same(dt[tk], st[tk])) dt[tk] = copy(st[tk]);
      }
      continue;
    }
    if (k === 'width' || k === 'height') {
      if (isRoot && (ov.has('size') || ov.has(k))) continue;
    }
    if (k === 'name' && isRoot && ov.has('name')) continue;
    if (!same(d[k], s[k])) {
      if (s[k] === undefined) delete d[k];
      else d[k] = copy(s[k]);
    }
  }
  if (!isRoot && dst.type !== src.type) dst.type = src.type;
}

function cloneAsInstanceChild(d: DocData, mainId: string, parentId: string): string {
  const m = d.nodes[mainId];
  const id = uid();
  const n: SceneNode = copy(m);
  n.id = id;
  n.parentId = parentId;
  n.componentNodeId = mainId;
  n.overrides = [];
  n.children = [];
  if (n.type === 'COMPONENT') n.type = 'INSTANCE';
  d.nodes[id] = n;
  n.children = m.children.filter((c) => d.nodes[c]).map((c) => cloneAsInstanceChild(d, c, id));
  return id;
}

function syncChildren(d: DocData, main: SceneNode, target: SceneNode, depth = 0) {
  if (depth > 30) return;
  const existing = new Map<string, string>();
  for (const c of target.children) {
    const cn = d.nodes[c];
    if (cn?.componentNodeId) existing.set(cn.componentNodeId, c);
  }
  const next: string[] = [];
  for (const mc of main.children) {
    const mn = d.nodes[mc];
    if (!mn) continue;
    let tc = existing.get(mc);
    if (tc) existing.delete(mc);
    else tc = cloneAsInstanceChild(d, mc, target.id);
    const tn = d.nodes[tc];
    copyProps(mn, tn, false);
    if (tn.type === 'INSTANCE' && tn.overrides?.includes('componentId')) {
      syncInstance(d, tc, depth + 1);
    } else {
      syncChildren(d, mn, tn, depth + 1);
    }
    next.push(tc);
  }
  for (const [, tc] of existing) removeNode(d, tc);
  // keep children that are not linked to the main component (should not happen, but be safe)
  if (!same(target.children, next)) target.children = next;
}

export function syncInstance(d: DocData, instId: string, depth = 0) {
  const inst = d.nodes[instId];
  if (!inst || inst.type !== 'INSTANCE' || !inst.componentId) return;
  const comp = d.nodes[inst.componentId];
  if (!comp || comp.type !== 'COMPONENT') return;
  if (ancestors(d, instId).includes(comp.id)) return; // never nest a component inside itself
  copyProps(comp, inst, true);
  if (!inst.overrides?.includes('name') && !inst.componentNodeId) {
    const setNode = comp.parentId ? d.nodes[comp.parentId] : undefined;
    const want = setNode?.variantSet ? setNode.name : comp.name;
    if (inst.name !== want) inst.name = want;
  }
  syncChildren(d, comp, inst, depth);
}

export function isVariantSet(d: DocData, id: string | null | undefined): boolean {
  return !!id && !!d.nodes[id]?.variantSet;
}

function changedIds(prev: DocData, next: DocData): Set<string> {
  const out = new Set<string>();
  for (const id in next.nodes) if (next.nodes[id] !== prev.nodes[id]) out.add(id);
  return out;
}

/** Fit a GROUP / BOOLEAN to the bounds of its children. */
function fitGroup(d: DocData, id: string) {
  const g = d.nodes[id];
  if (!g) return;
  const kids = g.children.map((c) => d.nodes[c]).filter(Boolean);
  if (!kids.length) {
    removeNode(d, id);
    return;
  }
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const k of kids) {
    const b = rotatedBounds(k);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  const eps = 0.001;
  if (Math.abs(x0) > eps || Math.abs(y0) > eps) {
    for (const k of kids) {
      k.x -= x0;
      k.y -= y0;
    }
    g.x += x0;
    g.y += y0;
  }
  const w = Math.max(0.01, x1 - x0);
  const h = Math.max(0.01, y1 - y0);
  if (Math.abs(g.width - w) > eps) g.width = w;
  if (Math.abs(g.height - h) > eps) g.height = h;
}

function depth(d: DocData, id: string) {
  return ancestors(d, id).length;
}

export function postProcess(prev: DocData, next: DocData): DocData {
  let changed = changedIds(prev, next);
  if (!changed.size) return next;

  // 1. groups & booleans whose subtree changed
  const groups = new Set<string>();
  for (const id of changed) {
    const n = next.nodes[id];
    if (n && (n.type === 'GROUP' || n.type === 'BOOLEAN')) groups.add(id);
    for (const a of ancestors(next, id)) {
      const an = next.nodes[a];
      if (an && (an.type === 'GROUP' || an.type === 'BOOLEAN')) groups.add(a);
    }
  }
  // parents that lost children (deleted node) are changed too, already included

  // 2. components whose subtree changed, and instances that are new / swapped
  const comps = new Set<string>();
  const insts = new Set<string>();
  for (const id of changed) {
    const n = next.nodes[id];
    if (!n) continue;
    if (n.type === 'INSTANCE' && n.componentId) {
      const p = prev.nodes[id];
      if (!p || p.componentId !== n.componentId || !same(p.propValues, n.propValues)) insts.add(id);
    }
    if (n.type === 'COMPONENT') comps.add(id);
    for (const a of ancestors(next, id)) if (next.nodes[a]?.type === 'COMPONENT') comps.add(a);
  }

  if (!groups.size && !comps.size && !insts.size) return next;

  return produce(next, (d) => {
    [...groups]
      .filter((g) => d.nodes[g])
      .sort((a, b) => depth(d, b) - depth(d, a))
      .forEach((g) => fitGroup(d, g));

    let pendingComps = comps;
    for (const i of insts) syncInstance(d, i);
    for (let pass = 0; pass < 6 && pendingComps.size; pass++) {
      const nextComps = new Set<string>();
      const allInstances = Object.values(d.nodes).filter((n) => n.type === 'INSTANCE' && n.componentId && pendingComps.has(n.componentId));
      for (const inst of allInstances) {
        syncInstance(d, inst.id);
        for (const a of ancestors(d, inst.id)) if (d.nodes[a]?.type === 'COMPONENT') nextComps.add(a);
      }
      pendingComps = nextComps;
    }
    changed = new Set();
  });
}
