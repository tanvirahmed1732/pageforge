import { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Hexagon, X } from 'lucide-react';
import { useStore, get } from '../../store/store';
import type { SceneNode, VariableType } from '../../types';
import { setProps } from '../../store/actions';
import { Popover } from '../controls';
import { BINDABLE } from '../../render/variables';

export function useSelNodes(): SceneNode[] {
  return useStore(useShallow((s) => s.selection.map((id) => s.doc.nodes[id]).filter(Boolean)));
}

export function common<T>(nodes: SceneNode[], fn: (n: SceneNode) => T): { value: T; mixed: boolean } {
  const value = fn(nodes[0]);
  const v0 = JSON.stringify(value);
  const mixed = nodes.some((n) => JSON.stringify(fn(n)) !== v0);
  return { value, mixed };
}

export function ids(nodes: SceneNode[]) {
  return nodes.map((n) => n.id);
}

/** Small button that binds a property to a variable, or shows the bound variable. */
export function BindButton({ nodes, prop }: { nodes: SceneNode[]; prop: keyof typeof BINDABLE }) {
  const variables = useStore((s) => s.doc.variables);
  const collections = useStore((s) => s.doc.collections);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const types = BINDABLE[prop].types as VariableType[];
  const bound = nodes[0]?.bindings?.[prop];
  const boundVar = bound ? variables.find((v) => v.id === bound) : undefined;
  const options = variables.filter((v) => types.includes(v.type));
  if (boundVar)
    return (
      <span className="var-chip" title={`Bound to ${boundVar.name}`}>
        <Hexagon size={10} />
        <span className="var-chip-name">{boundVar.name.split('/').pop()}</span>
        <button
          title="Detach variable"
          onClick={() =>
            setProps(ids(nodes), (n) => {
              if (n.bindings) {
                delete n.bindings[prop];
                if (!Object.keys(n.bindings).length) delete n.bindings;
              }
            })
          }
        >
          <X size={10} />
        </button>
      </span>
    );
  return (
    <>
      <button ref={ref} className="bind-btn" title={`Apply variable to ${BINDABLE[prop].label.toLowerCase()}`} onClick={() => setOpen(true)}>
        <Hexagon size={11} />
      </button>
      {open ? (
        <Popover anchor={ref.current} onClose={() => setOpen(false)} width={220}>
          <div className="popover-title">{BINDABLE[prop].label} variables</div>
          {!options.length ? <div className="empty-note">No {types.join('/').toLowerCase()} variables yet. Open Local variables to create some.</div> : null}
          <div className="var-options">
            {collections.map((c) => {
              const list = options.filter((v) => v.collectionId === c.id);
              if (!list.length) return null;
              return (
                <div key={c.id}>
                  <div className="asset-group">{c.name}</div>
                  {list.map((v) => {
                    const val = v.values[c.modes[0]?.id];
                    return (
                      <button
                        key={v.id}
                        className="menu-item"
                        onClick={() => {
                          setProps(ids(nodes), (n) => {
                            n.bindings = { ...(n.bindings ?? {}), [prop]: v.id };
                          });
                          setOpen(false);
                        }}
                      >
                        {v.type === 'COLOR' && typeof val === 'string' ? <span className="mini-swatch" style={{ background: val }} /> : <Hexagon size={10} />}
                        <span className="grow">{v.name}</span>
                        <span className="muted small">{typeof val === 'object' ? 'alias' : String(val ?? '')}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </Popover>
      ) : null}
    </>
  );
}

export function docColors(): string[] {
  const s = get();
  const counts = new Map<string, number>();
  for (const n of Object.values(s.doc.nodes)) for (const p of [...n.fills, ...n.strokes]) if (p.type === 'SOLID' && p.color) counts.set(p.color.toUpperCase(), (counts.get(p.color.toUpperCase()) ?? 0) + 1);
  for (const v of s.doc.variables) if (v.type === 'COLOR') for (const val of Object.values(v.values)) if (typeof val === 'string') counts.set(val.toUpperCase(), 99);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
