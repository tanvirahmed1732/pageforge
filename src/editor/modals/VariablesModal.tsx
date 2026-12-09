import { useState } from 'react';
import { Plus, Trash2, Palette, Hash, Type, ToggleLeft, Link2 } from 'lucide-react';
import { useStore, set, update } from '../../store/store';
import type { Variable, VariableType } from '../../types';
import { uid, normalizeHex } from '../../doc/model';
import { Modal } from './Modal';

const TYPE_ICON: Record<VariableType, React.ReactNode> = {
  COLOR: <Palette size={12} />,
  NUMBER: <Hash size={12} />,
  STRING: <Type size={12} />,
  BOOLEAN: <ToggleLeft size={12} />,
};

const DEFAULTS: Record<VariableType, string | number | boolean> = { COLOR: '#0D99FF', NUMBER: 16, STRING: 'Text', BOOLEAN: true };

export function VariablesModal() {
  const collections = useStore((s) => s.doc.collections);
  const variables = useStore((s) => s.doc.variables);
  const [colId, setColId] = useState<string | null>(collections[0]?.id ?? null);
  const col = collections.find((c) => c.id === colId) ?? collections[0];
  const close = () => set({ modal: null });

  const addCollection = () => {
    const id = uid('vc');
    update((d) => {
      d.collections.push({ id, name: d.collections.length ? `Collection ${d.collections.length + 1}` : 'Tokens', modes: [{ id: uid('m'), name: 'Light' }] });
    });
    setColId(id);
  };
  const addVar = (type: VariableType) => {
    if (!col) return;
    update((d) => {
      const c = d.collections.find((x) => x.id === col.id)!;
      const values: Variable['values'] = {};
      for (const m of c.modes) values[m.id] = DEFAULTS[type];
      const base = { COLOR: 'color', NUMBER: 'number', STRING: 'string', BOOLEAN: 'boolean' }[type];
      d.variables.push({ id: uid('v'), name: `${base}-${d.variables.filter((v) => v.type === type).length + 1}`, collectionId: c.id, type, values });
    });
  };
  const list = variables.filter((v) => v.collectionId === col?.id);

  return (
    <Modal title="Local variables" onClose={close} width={860}>
      <div className="vars-layout">
        <div className="vars-collections">
          <div className="field-label">Collections</div>
          {collections.map((c) => (
            <div key={c.id} className={`page-row${c.id === col?.id ? ' active' : ''}`} onClick={() => setColId(c.id)}>
              <input
                className="inline-rename"
                value={c.name}
                onChange={(e) =>
                  update((d) => {
                    const x = d.collections.find((q) => q.id === c.id);
                    if (x) x.name = e.target.value;
                  })
                }
              />
              <button
                className="icon-btn small"
                title="Delete collection"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!confirm(`Delete "${c.name}" and its variables?`)) return;
                  update((d) => {
                    const gone = new Set(d.variables.filter((v) => v.collectionId === c.id).map((v) => v.id));
                    d.variables = d.variables.filter((v) => v.collectionId !== c.id);
                    d.collections = d.collections.filter((x) => x.id !== c.id);
                    for (const n of Object.values(d.nodes)) if (n.bindings) for (const k of Object.keys(n.bindings)) if (gone.has(n.bindings[k])) delete n.bindings[k];
                  });
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          <button className="btn ghost full" onClick={addCollection}>
            <Plus size={12} /> New collection
          </button>
        </div>
        <div className="vars-table-wrap">
          {!col ? (
            <div className="empty-state">
              <p>Variables are reusable values (colors, sizes, text, true/false) you can apply to any layer. Modes let one design switch between themes such as light and dark.</p>
              <button className="btn primary" onClick={addCollection}>
                Create a collection
              </button>
            </div>
          ) : (
            <>
              <table className="vars-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    {col.modes.map((m) => (
                      <th key={m.id}>
                        <input
                          className="inline-rename"
                          value={m.name}
                          onChange={(e) =>
                            update((d) => {
                              const mm = d.collections.find((x) => x.id === col.id)?.modes.find((x) => x.id === m.id);
                              if (mm) mm.name = e.target.value;
                            })
                          }
                        />
                        {col.modes.length > 1 ? (
                          <button
                            className="icon-btn small"
                            title="Delete mode"
                            onClick={() =>
                              update((d) => {
                                const c = d.collections.find((x) => x.id === col.id)!;
                                c.modes = c.modes.filter((x) => x.id !== m.id);
                                for (const v of d.variables) if (v.collectionId === col.id) delete v.values[m.id];
                              })
                            }
                          >
                            <Trash2 size={11} />
                          </button>
                        ) : null}
                      </th>
                    ))}
                    <th className="add-col">
                      <button
                        className="icon-btn small"
                        title="Add mode"
                        onClick={() =>
                          update((d) => {
                            const c = d.collections.find((x) => x.id === col.id)!;
                            const id = uid('m');
                            const first = c.modes[0].id;
                            c.modes.push({ id, name: c.modes.length === 1 ? 'Dark' : `Mode ${c.modes.length + 1}` });
                            for (const v of d.variables) if (v.collectionId === col.id) v.values[id] = JSON.parse(JSON.stringify(v.values[first]));
                          })
                        }
                      >
                        <Plus size={12} />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <div className="row" style={{ gap: 6 }}>
                          <span className="muted">{TYPE_ICON[v.type]}</span>
                          <input
                            className="inline-rename"
                            value={v.name}
                            title="Use / to group, e.g. color/brand/primary"
                            onChange={(e) =>
                              update((d) => {
                                const x = d.variables.find((q) => q.id === v.id);
                                if (x) x.name = e.target.value;
                              })
                            }
                          />
                        </div>
                      </td>
                      {col.modes.map((m) => (
                        <td key={m.id}>
                          <ValueEditor v={v} modeId={m.id} all={variables} />
                        </td>
                      ))}
                      <td>
                        <button
                          className="icon-btn small"
                          title="Delete variable"
                          onClick={() =>
                            update((d) => {
                              d.variables = d.variables.filter((x) => x.id !== v.id);
                              for (const n of Object.values(d.nodes)) if (n.bindings) for (const k of Object.keys(n.bindings)) if (n.bindings[k] === v.id) delete n.bindings[k];
                            })
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="row" style={{ gap: 6, marginTop: 10 }}>
                <span className="muted">Create variable:</span>
                {(['COLOR', 'NUMBER', 'STRING', 'BOOLEAN'] as VariableType[]).map((t) => (
                  <button key={t} className="btn ghost small" onClick={() => addVar(t)}>
                    {TYPE_ICON[t]} {t.charAt(0) + t.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
              <p className="muted small" style={{ marginTop: 10 }}>
                Apply a variable from the hexagon button next to fills, radius, gap, padding, opacity, font size and text. Pick a mode for a frame in its Layer section. HTML export turns variables into CSS custom properties.
              </p>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ValueEditor({ v, modeId, all }: { v: Variable; modeId: string; all: Variable[] }) {
  const val = v.values[modeId];
  const setVal = (nv: Variable['values'][string]) =>
    update((d) => {
      const x = d.variables.find((q) => q.id === v.id);
      if (x) x.values[modeId] = nv;
    });
  const [aliasOpen, setAliasOpen] = useState(false);
  if (val && typeof val === 'object' && 'alias' in val) {
    const target = all.find((x) => x.id === val.alias);
    return (
      <span className="var-chip">
        <Link2 size={10} /> {target?.name ?? 'missing'}
        <button onClick={() => setVal(DEFAULTS[v.type])}>×</button>
      </span>
    );
  }
  const aliasBtn = (
    <>
      <button className="icon-btn small" title="Alias to another variable" onClick={() => setAliasOpen(!aliasOpen)}>
        <Link2 size={11} />
      </button>
      {aliasOpen ? (
        <select
          className="select"
          autoFocus
          onBlur={() => setAliasOpen(false)}
          onChange={(e) => {
            if (e.target.value) setVal({ alias: e.target.value });
            setAliasOpen(false);
          }}
        >
          <option value="">Choose…</option>
          {all
            .filter((x) => x.type === v.type && x.id !== v.id)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </select>
      ) : null}
    </>
  );
  switch (v.type) {
    case 'COLOR':
      return (
        <div className="row" style={{ gap: 4 }}>
          <input type="color" className="native-color" value={String(val ?? '#000000').slice(0, 7)} onChange={(e) => setVal(e.target.value.toUpperCase())} />
          <input
            className="text-field"
            defaultValue={String(val ?? '')}
            key={String(val)}
            onBlur={(e) => {
              const h = normalizeHex(e.target.value);
              if (h) setVal(h);
            }}
            style={{ width: 80 }}
          />
          {aliasBtn}
        </div>
      );
    case 'NUMBER':
      return (
        <div className="row" style={{ gap: 4 }}>
          <input className="text-field" type="number" value={Number(val ?? 0)} onChange={(e) => setVal(Number(e.target.value))} style={{ width: 80 }} />
          {aliasBtn}
        </div>
      );
    case 'BOOLEAN':
      return (
        <div className="row" style={{ gap: 4 }}>
          <input type="checkbox" checked={!!val} onChange={(e) => setVal(e.target.checked)} />
          {aliasBtn}
        </div>
      );
    default:
      return (
        <div className="row" style={{ gap: 4 }}>
          <input className="text-field" value={String(val ?? '')} onChange={(e) => setVal(e.target.value)} />
          {aliasBtn}
        </div>
      );
  }
}
