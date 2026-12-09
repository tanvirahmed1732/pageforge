// Document operations shared by the live browser bridge and the MCP server's file mode.
// Every op receives a document (an immer draft for writes) and plain JSON arguments.
import type { DocData, Reaction, SceneNode, VariableType } from '../types';
import { cloneSubtree, createNode, defaultLayout, defaultReaction, descendants, detach, insertChild, isFrameLike, removeNode, solid, uid } from '../doc/model';
import { rotatedBounds, unionRects } from '../doc/geometry';
import { syncInstance } from '../store/postprocess';
import { applyProps, baseNode, resolveType, type NodeProps, type NodeSpec, parseColor } from './spec';

export interface OpContext {
  pageId: string;
}

type Args = Record<string, unknown>;
type Op = (d: DocData, a: Args, ctx: OpContext) => unknown;

export class OpError extends Error {}
const fail = (msg: string): never => {
  throw new OpError(msg);
};

// ---------- lookup helpers ----------

function node(d: DocData, id: unknown): SceneNode {
  const n = typeof id === 'string' ? d.nodes[id] : undefined;
  if (!n) fail(`No layer with id "${String(id)}". Use get_tree or find_nodes to look up ids.`);
  return n!;
}

function idList(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.map(String);
  return fail('ids must be a string or an array of strings');
}

function pageOf(d: DocData, id: string): string {
  let n: SceneNode | undefined = d.nodes[id];
  while (n && n.type !== 'PAGE') n = n.parentId ? d.nodes[n.parentId] : undefined;
  return n?.id ?? d.pageIds[0];
}

function resolvePage(d: DocData, a: Args, ctx: OpContext): string {
  if (typeof a.pageId === 'string') {
    if (d.nodes[a.pageId]?.type === 'PAGE') return a.pageId;
    const byName = d.pageIds.find((p) => d.nodes[p].name.toLowerCase() === String(a.pageId).toLowerCase());
    if (byName) return byName;
    fail(`No page "${a.pageId}"`);
  }
  return d.nodes[ctx.pageId] ? ctx.pageId : d.pageIds[0];
}

function findComponent(d: DocData, ref: string): SceneNode {
  if (d.nodes[ref]?.type === 'COMPONENT') return d.nodes[ref];
  const comps = Object.values(d.nodes).filter((n) => n.type === 'COMPONENT');
  const lower = ref.toLowerCase();
  // "Set name" picks the first variant, "Set name/Prop=Value" or "Prop=Value" matches a variant
  const match =
    comps.find((c) => c.name.toLowerCase() === lower) ??
    comps.find((c) => {
      const set = c.parentId ? d.nodes[c.parentId] : undefined;
      return set?.variantSet && (set.name.toLowerCase() === lower || `${set.name}/${c.name}`.toLowerCase() === lower);
    });
  if (!match) fail(`No component "${ref}". Components: ${comps.map((c) => c.name).slice(0, 30).join(', ') || 'none'}`);
  return match!;
}

function findVariable(d: DocData, ref: string) {
  const v = d.variables.find((x) => x.id === ref) ?? d.variables.find((x) => x.name.toLowerCase() === ref.toLowerCase());
  if (!v) fail(`No variable "${ref}". Variables: ${d.variables.map((x) => x.name).slice(0, 40).join(', ') || 'none'}`);
  return v!;
}

function parseVariant(name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of name.split(',')) {
    const [k, v] = part.split('=').map((x) => x?.trim());
    if (k && v !== undefined) out[k] = v;
  }
  return out;
}

function pickVariant(d: DocData, comp: SceneNode, want?: Record<string, string>): SceneNode {
  if (!want || !Object.keys(want).length) return comp;
  const set = comp.parentId ? d.nodes[comp.parentId] : undefined;
  if (!set?.variantSet) return comp;
  const base = { ...parseVariant(comp.name), ...want };
  let best = comp;
  let bestScore = -1;
  for (const id of set.children) {
    const v = parseVariant(d.nodes[id].name);
    const score = Object.entries(base).filter(([k, val]) => v[k]?.toLowerCase() === val.toLowerCase()).length;
    if (score > bestScore) {
      bestScore = score;
      best = d.nodes[id];
    }
  }
  return best;
}

function markOverride(n: SceneNode, keys: string[]) {
  if (!n.componentNodeId && n.type !== 'INSTANCE') return;
  const ov = new Set(n.overrides ?? []);
  for (const k of keys) {
    if (k === 'width' || k === 'height') ov.add('size');
    ov.add(k);
  }
  n.overrides = [...ov];
}

function applyTextOverrides(d: DocData, instId: string, overrides?: Record<string, string>) {
  if (!overrides) return;
  for (const [layerName, text] of Object.entries(overrides)) {
    const target = descendants(d, instId).map((id) => d.nodes[id]).find((n) => n.type === 'TEXT' && n.name.toLowerCase() === layerName.toLowerCase());
    if (!target?.text) fail(`No text layer named "${layerName}" inside the instance`);
    target!.text!.characters = text;
    markOverride(target!, ['text.characters']);
  }
}

// ---------- summaries ----------

function colorOf(n: SceneNode): string | undefined {
  const p = n.fills.find((f) => f.visible);
  if (!p) return undefined;
  if (p.type === 'SOLID') return p.opacity < 1 ? `${p.color}@${Math.round(p.opacity * 100)}%` : p.color;
  if (p.type === 'IMAGE') return 'image';
  return p.type.replace('GRADIENT_', '').toLowerCase() + '-gradient';
}

export function summarize(d: DocData, id: string, depth: number): Record<string, unknown> {
  const n = d.nodes[id];
  const out: Record<string, unknown> = { id, type: n.type, name: n.name };
  if (n.type !== 'PAGE') {
    out.x = Math.round(n.x * 100) / 100;
    out.y = Math.round(n.y * 100) / 100;
    out.w = Math.round(n.width * 100) / 100;
    out.h = Math.round(n.height * 100) / 100;
  }
  if (n.sizingH !== 'FIXED' || n.sizingV !== 'FIXED') out.sizing = `${n.sizingH.toLowerCase()}/${n.sizingV.toLowerCase()}`;
  if (n.layout && n.layout.mode !== 'NONE') out.layout = `${n.layout.mode.toLowerCase()}${n.layout.wrap ? ' wrap' : ''} gap ${n.layout.gap} pad ${n.layout.padding.join(' ')}`;
  if (n.text) out.text = n.text.characters.length > 80 ? n.text.characters.slice(0, 80) + '…' : n.text.characters;
  const c = colorOf(n);
  if (c) out.fill = c;
  if (!n.visible) out.hidden = true;
  if (n.absolute) out.absolute = true;
  if (n.componentId) out.component = d.nodes[n.componentId]?.name;
  if (n.reactions?.length) out.interactions = n.reactions.length;
  if (n.children.length) {
    if (depth > 0) out.children = n.children.map((c2) => summarize(d, c2, depth - 1));
    else out.childCount = n.children.length;
  }
  return out;
}

function created(d: DocData, id: string): Record<string, unknown> {
  const n = d.nodes[id];
  const o: Record<string, unknown> = { id, name: n.name, type: n.type };
  if (n.children.length) o.children = n.children.map((c) => created(d, c));
  return o;
}

// ---------- building from specs ----------

function svgFromPath(spec: NodeSpec & { viewBox?: string }, w: number, h: number): string {
  const fill = typeof spec.fill === 'string' ? spec.fill : spec.stroke ? 'none' : '#000000';
  const stroke = typeof spec.stroke === 'string' ? ` stroke="${spec.stroke}" stroke-width="${spec.strokeWidth ?? 2}" stroke-linecap="round" stroke-linejoin="round"` : '';
  const vb = spec.viewBox ?? `0 0 ${w} ${h}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}"><path d="${String(spec.path).replace(/"/g, '')}" fill="${fill}"${stroke}/></svg>`;
}

function nextFreeX(d: DocData, pageId: string): number {
  const page = d.nodes[pageId];
  const b = unionRects(page.children.map((c) => rotatedBounds(d.nodes[c])));
  return b ? Math.round(b.x + b.w + 100) : 0;
}

function buildNode(d: DocData, spec: NodeSpec, parentId: string, index?: number): string {
  if (!spec || typeof spec !== 'object') fail('Each layer spec must be an object');
  const parent = d.nodes[parentId];
  const type = resolveType(spec.type, spec);

  if (type === 'INSTANCE') {
    if (!spec.component) fail('An instance needs "component" (a component id or name)');
    const comp = pickVariant(d, findComponent(d, spec.component!), spec.variant);
    const inst = createNode('INSTANCE', { componentId: comp.id, width: comp.width, height: comp.height, sizingH: comp.sizingH === 'FILL' ? 'FIXED' : comp.sizingH, sizingV: comp.sizingV === 'FILL' ? 'FIXED' : comp.sizingV });
    d.nodes[inst.id] = inst;
    insertChild(d, parentId, inst.id, index);
    syncInstance(d, inst.id);
    const { component: _c, variant: _v, textOverrides, children: _ch, type: _t, ...props } = spec;
    void _c;
    void _v;
    void _ch;
    void _t;
    const keys = applyProps(d, inst, props);
    markOverride(inst, keys.filter((k) => k !== 'x' && k !== 'y'));
    applyTextOverrides(d, inst.id, textOverrides);
    return inst.id;
  }

  const n = baseNode(type, spec, parent);
  if ((spec.type ?? '').toLowerCase() === 'vector' || (spec.type ?? '').toLowerCase() === 'path' || (type === 'VECTOR' && spec.path)) {
    // paths are stored as SVG so they work without a browser
    n.type = 'SVG';
    n.name = spec.name ?? 'Vector';
    const w = typeof spec.width === 'number' ? spec.width : 24;
    const h = typeof spec.height === 'number' ? spec.height : 24;
    n.width = w;
    n.height = h;
    n.svg = svgFromPath(spec as NodeSpec & { viewBox?: string }, w, h);
    n.fills = [];
  }
  if (type === 'SVG' && spec.svg) {
    const vb = /viewBox="([^"]+)"/.exec(spec.svg)?.[1]?.split(/[\s,]+/).map(Number);
    if (vb?.length === 4) {
      if (spec.width === undefined) n.width = vb[2];
      if (spec.height === undefined) n.height = vb[3];
    }
  }
  d.nodes[n.id] = n;
  insertChild(d, parentId, n.id, index);
  const { children, type: _t, component: _c, variant: _v, textOverrides: _to, ...props } = spec;
  void _t;
  void _c;
  void _v;
  void _to;
  const forShape = n.type === 'SVG' && spec.path ? { ...props, fill: undefined, stroke: undefined } : props;
  applyProps(d, n, forShape as NodeProps);
  if (type === 'TEXT' && spec.text === undefined) n.text!.characters = 'Text';
  if (type === 'GROUP') {
    for (const c of children ?? []) buildNode(d, c, n.id);
    if (!n.children.length) fail('A group needs children');
    return n.id;
  }
  for (const c of children ?? []) buildNode(d, c, n.id);
  return n.id;
}

// ---------- ops ----------

export const DOC_OPS: Record<string, Op> = {
  get_document(d, _a, ctx) {
    const comps = Object.values(d.nodes).filter((n) => n.type === 'COMPONENT');
    return {
      name: d.name,
      currentPage: ctx.pageId,
      pages: d.pageIds.map((p) => ({
        id: p,
        name: d.nodes[p].name,
        topLevel: d.nodes[p].children.map((c) => ({ id: c, type: d.nodes[c].type, name: d.nodes[c].name, w: Math.round(d.nodes[c].width), h: Math.round(d.nodes[c].height) })),
      })),
      components: comps.map((c) => {
        const set = c.parentId ? d.nodes[c.parentId] : undefined;
        return { id: c.id, name: set?.variantSet ? `${set.name}/${c.name}` : c.name, props: c.componentProps?.map((p) => p.name) };
      }),
      styles: d.styles.map((s) => ({ id: s.id, name: s.name, type: s.type })),
      variables: d.collections.map((c) => ({
        collection: c.name,
        modes: c.modes.map((m) => m.name),
        variables: d.variables.filter((v) => v.collectionId === c.id).map((v) => ({ id: v.id, name: v.name, type: v.type, value: v.values[c.modes[0]?.id] })),
      })),
    };
  },

  get_tree(d, a, ctx) {
    const depth = typeof a.depth === 'number' ? a.depth : 4;
    const id = typeof a.nodeId === 'string' ? node(d, a.nodeId).id : resolvePage(d, a, ctx);
    return summarize(d, id, depth);
  },

  get_node(d, a) {
    const n = node(d, a.id);
    const copy = JSON.parse(JSON.stringify(n)) as SceneNode;
    for (const f of copy.fills) if (f.imageId) (f as { imageId: string }).imageId = `${f.imageId} (image data omitted)`;
    if (copy.svg && copy.svg.length > 2000) copy.svg = copy.svg.slice(0, 2000) + '…';
    return copy;
  },

  find_nodes(d, a) {
    const name = typeof a.name === 'string' ? a.name.toLowerCase() : null;
    const type = typeof a.type === 'string' ? a.type.toUpperCase() : null;
    const text = typeof a.text === 'string' ? a.text.toLowerCase() : null;
    const scope = typeof a.pageId === 'string' ? descendants(d, a.pageId) : Object.keys(d.nodes);
    return scope
      .map((id) => d.nodes[id])
      .filter((n) => n.type !== 'PAGE' && (!name || n.name.toLowerCase().includes(name)) && (!type || n.type === type) && (!text || n.text?.characters.toLowerCase().includes(text)))
      .slice(0, 200)
      .map((n) => ({ id: n.id, type: n.type, name: n.name, page: d.nodes[pageOf(d, n.id)].name, parent: n.parentId ? d.nodes[n.parentId]?.name : null, text: n.text?.characters.slice(0, 60) }));
  },

  build(d, a, ctx) {
    const specs = (Array.isArray(a.nodes) ? a.nodes : a.node ? [a.node] : fail('Pass "nodes": an array of layer specs')) as NodeSpec[];
    const parentId = typeof a.parentId === 'string' ? node(d, a.parentId).id : resolvePage(d, a, ctx);
    if (d.nodes[parentId].type === 'INSTANCE') fail('Cannot add layers inside an instance; edit its main component instead');
    const ids: string[] = [];
    let index = typeof a.index === 'number' ? a.index : undefined;
    for (const spec of specs) {
      const isTop = d.nodes[parentId].type === 'PAGE';
      const s = { ...spec };
      if (isTop && s.x === undefined) s.x = nextFreeX(d, parentId);
      if (isTop && s.y === undefined) s.y = 0;
      ids.push(buildNode(d, s, parentId, index));
      if (index !== undefined) index++;
    }
    return { created: ids.map((id) => created(d, id)) };
  },

  update_nodes(d, a) {
    const props = (a.props ?? fail('Pass "props"')) as NodeProps;
    const ids = idList(a.ids);
    for (const id of ids) {
      const n = node(d, id);
      const keys = applyProps(d, n, props);
      markOverride(n, keys);
    }
    return { updated: ids.length };
  },

  delete_nodes(d, a) {
    const ids = idList(a.ids);
    let hidden = 0;
    for (const id of ids) {
      const n = d.nodes[id];
      if (!n || n.type === 'PAGE') continue;
      if (n.componentNodeId) {
        n.visible = false;
        markOverride(n, ['visible']);
        hidden++;
      } else removeNode(d, id);
    }
    return { deleted: ids.length - hidden, hiddenInsideInstances: hidden };
  },

  move_nodes(d, a) {
    const ids = idList(a.ids);
    const parent = node(d, a.parentId);
    if (!(isFrameLike(parent) || parent.type === 'GROUP' || parent.type === 'PAGE') || parent.type === 'INSTANCE') fail('The new parent must be a page, frame, section, component or group');
    let index = typeof a.index === 'number' ? a.index : undefined;
    for (const id of ids) {
      const n = node(d, id);
      if (id === parent.id || descendants(d, id).includes(parent.id)) fail('Cannot move a layer inside itself');
      insertChild(d, parent.id, id, index);
      if (index !== undefined) index++;
      if (typeof a.x === 'number') n.x = a.x;
      if (typeof a.y === 'number') n.y = a.y;
    }
    return { moved: ids.length };
  },

  duplicate_nodes(d, a) {
    const ids = idList(a.ids);
    const out: string[] = [];
    for (const id of ids) {
      const n = node(d, id);
      if (!n.parentId) continue;
      const { rootId } = cloneSubtree(d, d, id, null);
      insertChild(d, n.parentId, rootId, d.nodes[n.parentId].children.indexOf(id) + 1);
      const c = d.nodes[rootId];
      if (c.componentNodeId) {
        delete c.componentNodeId;
        delete c.overrides;
      }
      c.x += typeof a.offsetX === 'number' ? a.offsetX : d.nodes[n.parentId].type === 'PAGE' ? n.width + 100 : 0;
      c.y += typeof a.offsetY === 'number' ? a.offsetY : 0;
      if (typeof a.name === 'string') c.name = a.name;
      out.push(rootId);
    }
    return { created: out.map((id) => created(d, id)) };
  },

  wrap_nodes(d, a) {
    const ids = idList(a.ids);
    const kind = String(a.kind ?? 'group');
    const nodes = ids.map((id) => node(d, id));
    const parentId = nodes[0].parentId!;
    if (nodes.some((n) => n.parentId !== parentId)) fail('All layers must share the same parent');
    const parent = d.nodes[parentId];
    const order = ids.slice().sort((x, y) => parent.children.indexOf(x) - parent.children.indexOf(y));
    const idx = Math.max(...order.map((id) => parent.children.indexOf(id)));
    const b = unionRects(order.map((id) => rotatedBounds(d.nodes[id])))!;
    const type = kind === 'group' ? 'GROUP' : kind === 'boolean' ? 'BOOLEAN' : kind === 'component' ? 'COMPONENT' : 'FRAME';
    const w = createNode(type, { x: b.x, y: b.y, width: b.w, height: b.h, fills: [] });
    if (type === 'BOOLEAN') {
      w.booleanOp = (String(a.booleanOp ?? 'UNION').toUpperCase() as SceneNode['booleanOp']) ?? 'UNION';
      w.fills = nodes[0].fills.length ? JSON.parse(JSON.stringify(nodes[0].fills)) : [solid()];
    }
    w.name = typeof a.name === 'string' ? a.name : kind === 'component' && nodes.length === 1 ? nodes[0].name : w.name;
    d.nodes[w.id] = w;
    insertChild(d, parentId, w.id, idx + 1);
    const flow = parent.layout && parent.layout.mode !== 'NONE';
    for (const id of order) {
      insertChild(d, w.id, id);
      d.nodes[id].x -= b.x;
      d.nodes[id].y -= b.y;
      d.nodes[id].absolute = false;
    }
    if (kind === 'autolayout' || (kind === 'component' && a.layout)) {
      const horizontal = b.w > b.h * 1.5 && order.length > 1;
      w.layout = { ...defaultLayout(horizontal ? 'HORIZONTAL' : 'VERTICAL'), gap: 10, padding: [0, 0, 0, 0] };
      w.children = order.slice().sort((x, y) => (horizontal ? d.nodes[x].x - d.nodes[y].x : d.nodes[x].y - d.nodes[y].y));
      w.sizingH = 'HUG';
      w.sizingV = 'HUG';
    }
    if (flow && type !== 'GROUP' && type !== 'BOOLEAN') {
      w.sizingH = w.sizingH === 'HUG' ? 'HUG' : 'FIXED';
    }
    if (a.props) applyProps(d, w, a.props as NodeProps);
    return { created: created(d, w.id) };
  },

  ungroup(d, a) {
    const ids = idList(a.ids);
    const freed: string[] = [];
    for (const id of ids) {
      const g = node(d, id);
      if (!['GROUP', 'BOOLEAN', 'FRAME', 'SECTION'].includes(g.type)) fail(`"${g.name}" is a ${g.type} and cannot be ungrouped`);
      const parentId = g.parentId!;
      let idx = d.nodes[parentId].children.indexOf(id);
      for (const c of [...g.children]) {
        insertChild(d, parentId, c, idx++);
        d.nodes[c].x += g.x;
        d.nodes[c].y += g.y;
        freed.push(c);
      }
      detach(d, id);
      delete d.nodes[id];
    }
    return { freed };
  },

  make_component(d, a) {
    const n = node(d, a.id);
    if (n.type === 'FRAME') {
      n.type = 'COMPONENT';
      if (typeof a.name === 'string') n.name = a.name;
      if (typeof a.description === 'string') n.description = a.description;
      return { componentId: n.id };
    }
    if (n.type === 'COMPONENT') return { componentId: n.id };
    if (n.type === 'INSTANCE') fail('Detach the instance first');
    return { componentId: (DOC_OPS.wrap_nodes(d, { ids: [n.id], kind: 'component', name: a.name ?? n.name }, { pageId: '' }) as { created: { id: string } }).created.id };
  },

  combine_as_variants(d, a) {
    const ids = idList(a.ids);
    for (const id of ids) if (node(d, id).type !== 'COMPONENT') fail(`"${d.nodes[id].name}" is not a component`);
    const r = DOC_OPS.wrap_nodes(d, { ids, kind: 'frame', name: a.name ?? 'Component set' }, { pageId: '' }) as { created: { id: string } };
    const set = d.nodes[r.created.id];
    set.variantSet = true;
    set.strokes = [solid('#9747FF')];
    set.strokeStyle = 'dashed';
    set.radius = 5;
    set.layout = { ...defaultLayout('HORIZONTAL'), gap: 20, padding: [20, 20, 20, 20], wrap: true };
    set.sizingH = 'HUG';
    set.sizingV = 'HUG';
    set.children.forEach((c, i) => {
      if (!d.nodes[c].name.includes('=')) d.nodes[c].name = `Variant=${i === 0 ? 'Default' : `Variant ${i + 1}`}`;
    });
    return { setId: set.id, variants: set.children.map((c) => ({ id: c, name: d.nodes[c].name })) };
  },

  create_instance(d, a, ctx) {
    const parentId = typeof a.parentId === 'string' ? node(d, a.parentId).id : resolvePage(d, a, ctx);
    const spec: NodeSpec = { type: 'instance', component: String(a.component ?? fail('Pass "component"')), variant: a.variant as Record<string, string>, textOverrides: a.textOverrides as Record<string, string>, ...((a.props as NodeProps) ?? {}) };
    if (typeof a.x === 'number') spec.x = a.x;
    if (typeof a.y === 'number') spec.y = a.y;
    if (d.nodes[parentId].type === 'PAGE' && spec.x === undefined) spec.x = nextFreeX(d, parentId);
    const id = buildNode(d, spec, parentId, typeof a.index === 'number' ? a.index : undefined);
    if (a.componentProps) setComponentProps(d, d.nodes[id], a.componentProps as Record<string, string | boolean>);
    return { created: created(d, id) };
  },

  set_instance(d, a) {
    const inst = node(d, a.id);
    if (inst.type !== 'INSTANCE') fail(`"${inst.name}" is not an instance`);
    if (a.detach) {
      inst.type = 'FRAME';
      delete inst.componentId;
      const strip = (id: string) => {
        for (const c of d.nodes[id].children) {
          delete d.nodes[c].componentNodeId;
          delete d.nodes[c].overrides;
          if (d.nodes[c].type !== 'INSTANCE') strip(c);
        }
      };
      strip(inst.id);
      return { detached: true };
    }
    if (a.reset) {
      for (const c of descendants(d, inst.id, true)) d.nodes[c].overrides = [];
      syncInstance(d, inst.id);
    }
    if (typeof a.component === 'string' || a.variant) {
      const base = typeof a.component === 'string' ? findComponent(d, a.component) : d.nodes[inst.componentId!];
      const target = pickVariant(d, base, a.variant as Record<string, string>);
      inst.componentId = target.id;
      if (inst.componentNodeId) markOverride(inst, ['componentId']);
      syncInstance(d, inst.id);
    }
    if (a.componentProps) setComponentProps(d, inst, a.componentProps as Record<string, string | boolean>);
    applyTextOverrides(d, inst.id, a.textOverrides as Record<string, string>);
    return { id: inst.id, component: d.nodes[inst.componentId!]?.name };
  },

  manage_pages(d, a) {
    const action = String(a.action ?? 'list');
    if (action === 'list') return d.pageIds.map((p) => ({ id: p, name: d.nodes[p].name, layers: d.nodes[p].children.length }));
    if (action === 'create') {
      const p = createNode('PAGE', { name: typeof a.name === 'string' ? a.name : `Page ${d.pageIds.length + 1}`, fills: [solid('#F5F5F5')], guides: [] });
      d.nodes[p.id] = p;
      d.pageIds.push(p.id);
      return { pageId: p.id };
    }
    const pid = String(a.pageId ?? fail('Pass "pageId"'));
    const page = d.nodes[pid]?.type === 'PAGE' ? d.nodes[pid] : d.nodes[d.pageIds.find((x) => d.nodes[x].name.toLowerCase() === pid.toLowerCase()) ?? ''];
    if (!page) fail(`No page "${pid}"`);
    if (action === 'rename') page.name = String(a.name ?? page.name);
    else if (action === 'delete') {
      if (d.pageIds.length <= 1) fail('A file needs at least one page');
      removeNode(d, page.id);
      d.pageIds = d.pageIds.filter((x) => x !== page.id);
    } else if (action === 'duplicate') {
      const { rootId } = cloneSubtree(d, d, page.id, null);
      d.nodes[rootId].name = typeof a.name === 'string' ? a.name : `${page.name} copy`;
      d.pageIds.splice(d.pageIds.indexOf(page.id) + 1, 0, rootId);
      return { pageId: rootId };
    } else if (action === 'background') {
      const c = parseColor(String(a.color ?? '#F5F5F5'));
      page.fills = [solid(c?.color ?? '#F5F5F5')];
    } else fail(`Unknown action "${action}"`);
    return { ok: true, pageId: page.id };
  },

  define_variables(d, a) {
    const colName = String(a.collection ?? 'Tokens');
    let col = d.collections.find((c) => c.name.toLowerCase() === colName.toLowerCase());
    const modeNames = Array.isArray(a.modes) && a.modes.length ? (a.modes as string[]) : null;
    if (!col) {
      col = { id: uid('vc'), name: colName, modes: (modeNames ?? ['Default']).map((m) => ({ id: uid('m'), name: m })) };
      d.collections.push(col);
    } else if (modeNames) {
      for (const m of modeNames) if (!col.modes.some((x) => x.name.toLowerCase() === m.toLowerCase())) col.modes.push({ id: uid('m'), name: m });
    }
    const out: { id: string; name: string }[] = [];
    for (const raw of (a.variables ?? []) as { name: string; type?: string; value?: unknown; values?: Record<string, unknown> }[]) {
      if (!raw.name) fail('Each variable needs a name');
      const sample = raw.values ? Object.values(raw.values)[0] : raw.value;
      const type = (raw.type?.toUpperCase() ?? (typeof sample === 'number' ? 'NUMBER' : typeof sample === 'boolean' ? 'BOOLEAN' : typeof sample === 'string' && parseColor(sample) && /^(#|rgb)/i.test(sample) ? 'COLOR' : 'STRING')) as VariableType;
      const norm = (v: unknown): string | number | boolean | { alias: string } => {
        if (typeof v === 'string' && v.startsWith('{') && v.endsWith('}')) return { alias: findVariable(d, v.slice(1, -1)).id };
        if (type === 'COLOR') return parseColor(String(v))?.color ?? '#000000';
        if (type === 'NUMBER') return Number(v);
        if (type === 'BOOLEAN') return Boolean(v);
        return String(v);
      };
      let v = d.variables.find((x) => x.collectionId === col!.id && x.name.toLowerCase() === raw.name.toLowerCase());
      if (!v) {
        v = { id: uid('v'), name: raw.name, collectionId: col.id, type, values: {} };
        d.variables.push(v);
      }
      for (const m of col.modes) {
        const given = raw.values ? (raw.values[m.name] ?? Object.entries(raw.values).find(([k]) => k.toLowerCase() === m.name.toLowerCase())?.[1]) : raw.value;
        if (given !== undefined) v.values[m.id] = norm(given);
        else if (v.values[m.id] === undefined) v.values[m.id] = norm(raw.value ?? (raw.values ? Object.values(raw.values)[0] : type === 'COLOR' ? '#000000' : type === 'NUMBER' ? 0 : ''));
      }
      out.push({ id: v.id, name: v.name });
    }
    return { collectionId: col.id, modes: col.modes.map((m) => m.name), variables: out };
  },

  bind_variable(d, a) {
    const ids = idList(a.ids);
    const prop = String(a.property ?? fail('Pass "property"'));
    const allowed = ['fill', 'stroke', 'radius', 'gap', 'padding', 'width', 'height', 'opacity', 'strokeWeight', 'fontSize', 'characters', 'visible'];
    if (!allowed.includes(prop)) fail(`property must be one of ${allowed.join(', ')}`);
    if (a.variable === null) {
      for (const id of ids) {
        const n = node(d, id);
        if (n.bindings) delete n.bindings[prop];
      }
      return { unbound: ids.length };
    }
    const v = findVariable(d, String(a.variable));
    for (const id of ids) {
      const n = node(d, id);
      n.bindings = { ...(n.bindings ?? {}), [prop]: v.id };
      if (prop === 'fill' && !n.fills.some((f) => f.type === 'SOLID')) n.fills = [...n.fills, solid('#000000')];
      if (prop === 'stroke' && !n.strokes.some((f) => f.type === 'SOLID')) n.strokes = [solid('#000000')];
    }
    return { bound: ids.length, variable: v.name };
  },

  set_variable_mode(d, a) {
    const ids = idList(a.ids);
    const col = d.collections.find((c) => c.id === a.collection || c.name.toLowerCase() === String(a.collection).toLowerCase()) ?? fail(`No collection "${a.collection}"`);
    const mode = a.mode === null ? null : col.modes.find((m) => m.id === a.mode || m.name.toLowerCase() === String(a.mode).toLowerCase()) ?? fail(`No mode "${a.mode}" in ${col.name}`);
    for (const id of ids) {
      const n = node(d, id);
      const m = { ...(n.modes ?? {}) };
      if (mode) m[col.id] = mode.id;
      else delete m[col.id];
      n.modes = Object.keys(m).length ? m : undefined;
    }
    return { ok: true };
  },

  create_style(d, a) {
    const type = String(a.type ?? 'FILL').toUpperCase() as 'FILL' | 'TEXT' | 'EFFECT' | 'GRID';
    const name = String(a.name ?? fail('Pass "name"'));
    const src = typeof a.fromNodeId === 'string' ? node(d, a.fromNodeId) : null;
    let st = d.styles.find((s) => s.name.toLowerCase() === name.toLowerCase() && s.type === type);
    if (!st) {
      st = { id: uid('s'), name, type };
      d.styles.push(st);
    }
    const tmp = createNode(type === 'TEXT' ? 'TEXT' : 'RECTANGLE');
    if (src) Object.assign(tmp, JSON.parse(JSON.stringify(src)));
    if (a.props) applyProps(d, tmp, a.props as NodeProps);
    if (type === 'FILL') st.fills = JSON.parse(JSON.stringify(tmp.fills));
    if (type === 'EFFECT') st.effects = JSON.parse(JSON.stringify(tmp.effects));
    if (type === 'GRID') st.grids = JSON.parse(JSON.stringify(tmp.layoutGrids ?? []));
    if (type === 'TEXT' && tmp.text) {
      const { characters: _c, autoResize: _a, maxLines: _m, ...rest } = tmp.text;
      void _c;
      void _a;
      void _m;
      st.text = rest;
    }
    if (src) applyStyleTo(src, st);
    if (a.applyTo) for (const id of idList(a.applyTo)) applyStyleTo(node(d, id), st);
    return { styleId: st.id };
  },

  apply_style(d, a) {
    const ref = String(a.style ?? fail('Pass "style"'));
    const st = d.styles.find((s) => s.id === ref) ?? d.styles.find((s) => s.name.toLowerCase() === ref.toLowerCase()) ?? fail(`No style "${ref}"`);
    const ids = idList(a.ids);
    for (const id of ids) applyStyleTo(node(d, id), st);
    return { applied: ids.length };
  },

  add_interaction(d, a) {
    const n = node(d, a.id);
    const r: Reaction = defaultReaction();
    const trig = String(a.trigger ?? 'click').toUpperCase().replace(/[\s-]/g, '_');
    r.trigger = ({ CLICK: 'ON_CLICK', ON_CLICK: 'ON_CLICK', HOVER: 'ON_HOVER', WHILE_HOVERING: 'ON_HOVER', ON_HOVER: 'ON_HOVER', PRESS: 'ON_PRESS', WHILE_PRESSING: 'ON_PRESS', MOUSE_ENTER: 'MOUSE_ENTER', MOUSE_LEAVE: 'MOUSE_LEAVE', AFTER_DELAY: 'AFTER_TIMEOUT', DELAY: 'AFTER_TIMEOUT', AFTER_TIMEOUT: 'AFTER_TIMEOUT', KEY: 'ON_KEY', ON_KEY: 'ON_KEY' } as Record<string, Reaction['trigger']>)[trig] ?? fail(`Unknown trigger "${a.trigger}"`);
    const act = String(a.action ?? 'navigate').toUpperCase().replace(/[\s-]/g, '_');
    r.action = ({ NAVIGATE: 'NAVIGATE', NAVIGATE_TO: 'NAVIGATE', CHANGE_TO: 'CHANGE_TO', OPEN_OVERLAY: 'OPEN_OVERLAY', OVERLAY: 'OPEN_OVERLAY', SWAP_OVERLAY: 'SWAP_OVERLAY', CLOSE_OVERLAY: 'CLOSE_OVERLAY', BACK: 'BACK', SCROLL_TO: 'SCROLL_TO', URL: 'URL', OPEN_LINK: 'URL', LINK: 'URL', SET_VARIABLE: 'SET_VARIABLE' } as Record<string, Reaction['action']>)[act] ?? fail(`Unknown action "${a.action}"`);
    if (typeof a.destination === 'string') {
      const dest = d.nodes[a.destination] ?? Object.values(d.nodes).find((x) => x.name.toLowerCase() === String(a.destination).toLowerCase() && x.type !== 'PAGE');
      if (!dest) fail(`No destination "${a.destination}"`);
      r.destinationId = dest!.id;
    }
    if (['NAVIGATE', 'OPEN_OVERLAY', 'SWAP_OVERLAY', 'SCROLL_TO', 'CHANGE_TO'].includes(r.action) && !r.destinationId) fail(`The ${r.action} action needs a "destination"`);
    if (typeof a.url === 'string') r.url = a.url;
    if (typeof a.newTab === 'boolean') r.newTab = a.newTab;
    if (typeof a.delay === 'number') r.delay = a.delay;
    if (typeof a.key === 'string') r.key = a.key;
    if (typeof a.variable === 'string') r.variableId = findVariable(d, a.variable).id;
    if (a.value !== undefined) r.variableValue = a.value as string | number | boolean;
    if (typeof a.overlayPosition === 'string') r.overlayPosition = a.overlayPosition.toUpperCase() as Reaction['overlayPosition'];
    const t = String(a.transition ?? 'instant').toUpperCase().replace(/[\s-]/g, '_');
    r.transition = {
      type: (['INSTANT', 'DISSOLVE', 'SMART_ANIMATE', 'MOVE_IN', 'MOVE_OUT', 'PUSH', 'SLIDE_IN', 'SLIDE_OUT'].includes(t) ? t : 'INSTANT') as Reaction['transition']['type'],
      direction: (String(a.direction ?? 'left').toUpperCase() as Reaction['transition']['direction']) ?? 'LEFT',
      duration: typeof a.duration === 'number' ? a.duration : 300,
      easing: (typeof a.easing === 'string' ? a.easing : 'ease-out') as Reaction['transition']['easing'],
    };
    n.reactions = [...(a.replace ? [] : (n.reactions ?? []).filter((x) => x.trigger !== r.trigger)), r];
    return { reactions: n.reactions.length };
  },

  clear_interactions(d, a) {
    for (const id of idList(a.ids)) node(d, id).reactions = [];
    return { ok: true };
  },

  set_flow_start(d, a) {
    const f = node(d, a.id);
    const page = d.nodes[pageOf(d, f.id)];
    page.flowStartId = f.id;
    return { ok: true };
  },
};

function applyStyleTo(n: SceneNode, st: DocData['styles'][0]) {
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
}

function setComponentProps(d: DocData, inst: SceneNode, values: Record<string, string | boolean>) {
  const comp = d.nodes[inst.componentId!];
  for (const [k, v] of Object.entries(values)) {
    const p = comp?.componentProps?.find((x) => x.id === k || x.name.toLowerCase() === k.toLowerCase());
    if (!p) fail(`Component "${comp?.name}" has no property "${k}"`);
    inst.propValues = { ...(inst.propValues ?? {}), [p!.id]: v };
  }
}

/** Ops that only read; they never need a write lock or history entry. */
export const READ_OPS = new Set(['get_document', 'get_tree', 'get_node', 'find_nodes']);

/** Basic validation for documents loaded from disk. */
export function validateDoc(raw: unknown): DocData {
  const d = raw as DocData;
  if (!d || typeof d !== 'object' || d.version !== 1 || !Array.isArray(d.pageIds) || typeof d.nodes !== 'object') throw new OpError('Not a PageForge file');
  for (const p of d.pageIds) if (d.nodes[p]?.type !== 'PAGE') throw new OpError('The file has a broken page list');
  d.images = d.images ?? {};
  d.styles = d.styles ?? [];
  d.collections = d.collections ?? [];
  d.variables = d.variables ?? [];
  d.comments = d.comments ?? [];
  return d;
}
