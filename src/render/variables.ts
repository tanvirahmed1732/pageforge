import type { DocData, SceneNode, Variable } from '../types';
import { slug } from '../doc/model';

export type Modes = Record<string, string>;
export type VarOverrides = Record<string, string | number | boolean>;

export function findVar(doc: DocData, id: string): Variable | undefined {
  return doc.variables.find((v) => v.id === id);
}

export function resolveVar(
  doc: DocData,
  id: string,
  modes: Modes,
  overrides?: VarOverrides,
  depth = 0,
): string | number | boolean | undefined {
  if (overrides && id in overrides) return overrides[id];
  const v = findVar(doc, id);
  if (!v || depth > 10) return undefined;
  const col = doc.collections.find((c) => c.id === v.collectionId);
  if (!col) return undefined;
  const modeId = modes[col.id] && col.modes.some((m) => m.id === modes[col.id]) ? modes[col.id] : col.modes[0]?.id;
  const raw = v.values[modeId] ?? v.values[col.modes[0]?.id];
  if (raw && typeof raw === 'object' && 'alias' in raw) return resolveVar(doc, raw.alias, modes, overrides, depth + 1);
  return raw as string | number | boolean | undefined;
}

export function cssVarName(doc: DocData, v: Variable): string {
  const col = doc.collections.find((c) => c.id === v.collectionId);
  const prefix = col && doc.collections.length > 1 ? slug(col.name) + '-' : '';
  return `--${prefix}${slug(v.name.replace(/\//g, '-'))}`;
}

/** Binding keys that may be bound to variables and the variable types they accept. */
export const BINDABLE: Record<string, { label: string; types: Variable['type'][] }> = {
  fill: { label: 'Fill', types: ['COLOR'] },
  stroke: { label: 'Stroke', types: ['COLOR'] },
  radius: { label: 'Corner radius', types: ['NUMBER'] },
  gap: { label: 'Gap', types: ['NUMBER'] },
  padding: { label: 'Padding', types: ['NUMBER'] },
  width: { label: 'Width', types: ['NUMBER'] },
  height: { label: 'Height', types: ['NUMBER'] },
  opacity: { label: 'Opacity', types: ['NUMBER'] },
  strokeWeight: { label: 'Stroke weight', types: ['NUMBER'] },
  fontSize: { label: 'Font size', types: ['NUMBER'] },
  characters: { label: 'Text', types: ['STRING', 'NUMBER'] },
  visible: { label: 'Visibility', types: ['BOOLEAN'] },
};

/** Return a copy of the node with variable bindings and component properties applied. */
export function resolveNode(
  doc: DocData,
  n: SceneNode,
  modes: Modes,
  props: Record<string, string | boolean>,
  overrides?: VarOverrides,
): SceneNode {
  if (!n.bindings && !n.propRefs) return n;
  const r: SceneNode = { ...n };
  if (n.bindings) {
    for (const [key, varId] of Object.entries(n.bindings)) {
      const val = resolveVar(doc, varId, modes, overrides);
      if (val === undefined) continue;
      switch (key) {
        case 'fill': {
          const i = r.fills.findIndex((p) => p.type === 'SOLID');
          if (i >= 0) r.fills = r.fills.map((p, j) => (j === i ? { ...p, color: String(val) } : p));
          else r.fills = [...r.fills, { id: 'bound', type: 'SOLID', visible: true, opacity: 1, color: String(val) }];
          break;
        }
        case 'stroke': {
          const i = r.strokes.findIndex((p) => p.type === 'SOLID');
          if (i >= 0) r.strokes = r.strokes.map((p, j) => (j === i ? { ...p, color: String(val) } : p));
          break;
        }
        case 'radius':
          r.radius = Number(val);
          r.radii = null;
          break;
        case 'gap':
          if (r.layout) r.layout = { ...r.layout, gap: Number(val) };
          break;
        case 'padding':
          if (r.layout) {
            const p = Number(val);
            r.layout = { ...r.layout, padding: [p, p, p, p] };
          }
          break;
        case 'width':
          r.width = Number(val);
          break;
        case 'height':
          r.height = Number(val);
          break;
        case 'opacity':
          r.opacity = Math.max(0, Math.min(1, Number(val) > 1 ? Number(val) / 100 : Number(val)));
          break;
        case 'strokeWeight':
          r.strokeWeight = Number(val);
          break;
        case 'fontSize':
          if (r.text) r.text = { ...r.text, fontSize: Number(val) };
          break;
        case 'characters':
          if (r.text) r.text = { ...r.text, characters: String(val) };
          break;
        case 'visible':
          r.visible = Boolean(val);
          break;
      }
    }
  }
  if (n.propRefs) {
    if (n.propRefs.visible && n.propRefs.visible in props) r.visible = Boolean(props[n.propRefs.visible]);
    if (n.propRefs.characters && n.propRefs.characters in props && r.text)
      r.text = { ...r.text, characters: String(props[n.propRefs.characters]) };
  }
  return r;
}
