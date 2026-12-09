import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Hash, Group, Component, Diamond, Square, Circle, Type, PenTool, Minus, Triangle, Star, Image as ImageIcon, SquareDashed, Combine,
  Eye, EyeOff, Lock, LockOpen, ChevronRight, ChevronDown, Plus, Search, Code2, Trash2, Copy,
} from 'lucide-react';
import { useStore, set, get } from '../store/store';
import type { SceneNode } from '../types';
import { addPage, deletePage, duplicatePage, moveNodes, renameNode, setPage, setSelection, toggleLock, toggleVisible, canHaveChildren, createInstance, applyStyle, zoomToSelection } from '../store/actions';
import { ancestors } from '../doc/model';
import { screenToCanvas, viewport } from '../store/actions';
import { paintToCssImage } from '../render/style';

export function typeIcon(n: SceneNode, size = 12) {
  if (n.type === 'RECTANGLE' && n.fills.some((f) => f.type === 'IMAGE')) return <ImageIcon size={size} />;
  switch (n.type) {
    case 'FRAME':
      return n.layout && n.layout.mode !== 'NONE' ? <span className="al-icon">{n.layout.mode === 'HORIZONTAL' ? '⫼' : n.layout.mode === 'GRID' ? '⊞' : '≡'}</span> : <Hash size={size} />;
    case 'GROUP':
      return <Group size={size} />;
    case 'COMPONENT':
      return <Component size={size} />;
    case 'INSTANCE':
      return <Diamond size={size} />;
    case 'SECTION':
      return <SquareDashed size={size} />;
    case 'RECTANGLE':
      return <Square size={size} />;
    case 'ELLIPSE':
      return <Circle size={size} />;
    case 'TEXT':
      return <Type size={size} />;
    case 'LINE':
      return <Minus size={size} />;
    case 'POLYGON':
      return <Triangle size={size} />;
    case 'STAR':
      return <Star size={size} />;
    case 'BOOLEAN':
      return <Combine size={size} />;
    case 'SVG':
      return <Code2 size={size} />;
    default:
      return <PenTool size={size} />;
  }
}

export function LeftPanel() {
  const tab = useStore((s) => s.leftTab);
  return (
    <div className="left-panel">
      <div className="panel-tabs">
        <button className={tab === 'layers' ? 'active' : ''} onClick={() => set({ leftTab: 'layers' })}>
          Layers
        </button>
        <button className={tab === 'assets' ? 'active' : ''} onClick={() => set({ leftTab: 'assets' })}>
          Assets
        </button>
      </div>
      {tab === 'layers' ? (
        <>
          <Pages />
          <Layers />
        </>
      ) : (
        <Assets />
      )}
    </div>
  );
}

// ---------- pages ----------

function Pages() {
  const pageIds = useStore((s) => s.doc.pageIds);
  const nodes = useStore((s) => s.doc.nodes);
  const pageId = useStore((s) => s.pageId);
  const [open, setOpen] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const dragId = useRef<string | null>(null);
  return (
    <div className="pages">
      <div className="section-head">
        <span className="clickable" onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} Pages
        </span>
        <button className="icon-btn small" title="Add page" onClick={addPage}>
          <Plus size={14} />
        </button>
      </div>
      {open
        ? pageIds.map((id) => (
            <div
              key={id}
              className={`page-row${id === pageId ? ' active' : ''}`}
              onClick={() => id !== pageId && setPage(id)}
              onDoubleClick={() => setRenaming(id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id, x: e.clientX, y: e.clientY });
              }}
              draggable
              onDragStart={() => (dragId.current = id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                const from = dragId.current;
                if (!from || from === id) return;
                import('../store/store').then(({ update }) =>
                  update((d) => {
                    d.pageIds = d.pageIds.filter((p) => p !== from);
                    d.pageIds.splice(d.pageIds.indexOf(id), 0, from);
                  }),
                );
              }}
            >
              {renaming === id ? (
                <InlineRename value={nodes[id].name} onDone={(v) => {
                  if (v) renameNode(id, v);
                  setRenaming(null);
                }} />
              ) : (
                <span>{nodes[id].name}</span>
              )}
              {id === pageId ? <span className="check">✓</span> : null}
            </div>
          ))
        : null}
      {menu ? (
        <div className="menu context-menu" style={{ position: 'fixed', left: menu.x, top: menu.y }} onMouseLeave={() => setMenu(null)}>
          <button className="menu-item" onClick={() => { setRenaming(menu.id); setMenu(null); }}>Rename</button>
          <button className="menu-item" onClick={() => { duplicatePage(menu.id); setMenu(null); }}><Copy size={12} /> Duplicate</button>
          <button className="menu-item" onClick={() => { deletePage(menu.id); setMenu(null); }}><Trash2 size={12} /> Delete</button>
        </div>
      ) : null}
    </div>
  );
}

function InlineRename({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      className="inline-rename"
      defaultValue={value}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => onDone(e.target.value.trim() || null)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') onDone(null);
      }}
    />
  );
}

// ---------- layers ----------

type DropPos = 'before' | 'after' | 'inside';
const drag: { ids: string[] } = { ids: [] };

function Layers() {
  const pageId = useStore((s) => s.pageId);
  const children = useStore((s) => s.doc.nodes[s.pageId]?.children ?? []);
  const selection = useStore((s) => s.selection);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const lastClicked = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // reveal selected layers
  useEffect(() => {
    const doc = get().doc;
    const need = new Set(expanded);
    let changed = false;
    for (const id of selection) for (const a of ancestors(doc, id)) if (!need.has(a) && doc.nodes[a]?.type !== 'PAGE') {
      need.add(a);
      changed = true;
    }
    if (changed) setExpanded(need);
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector(`[data-layer="${selection[0]}"]`);
      (el as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  useEffect(() => {
    const h = (e: Event) => setRenaming((e as CustomEvent).detail as string);
    window.addEventListener('pf-rename', h);
    return () => window.removeEventListener('pf-rename', h);
  }, []);

  const toggle = (id: string) => {
    const n = new Set(expanded);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setExpanded(n);
  };

  const onRowClick = (id: string, e: React.MouseEvent) => {
    const s = get();
    if (e.shiftKey && lastClicked.current) {
      // range select among visible rows
      const rows = Array.from(listRef.current?.querySelectorAll('[data-layer]') ?? []).map((el) => (el as HTMLElement).dataset.layer!);
      const a = rows.indexOf(lastClicked.current);
      const b = rows.indexOf(id);
      if (a >= 0 && b >= 0) {
        const range = rows.slice(Math.min(a, b), Math.max(a, b) + 1);
        setSelection([...new Set([...s.selection, ...range])]);
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) setSelection(s.selection.includes(id) ? s.selection.filter((x) => x !== id) : [...s.selection, id]);
    else setSelection([id]);
    lastClicked.current = id;
  };

  const filtered = useMemo(() => {
    if (!filter.trim()) return null;
    const doc = get().doc;
    const q = filter.toLowerCase();
    const all: string[] = [];
    const walk = (id: string) => {
      for (const c of doc.nodes[id].children) {
        if (doc.nodes[c]?.name.toLowerCase().includes(q)) all.push(c);
        walk(c);
      }
    };
    walk(pageId);
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, pageId, children]);

  return (
    <div className="layers">
      <div className="layers-search">
        <Search size={12} />
        <input placeholder="Find layers" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      </div>
      <div className="layer-list" ref={listRef} onDragOver={(e) => e.preventDefault()}>
        {filtered
          ? filtered.map((id) => <LayerRow key={id} id={id} depth={0} expanded={expanded} toggle={toggle} onClick={onRowClick} renaming={renaming} setRenaming={setRenaming} flat />)
          : [...children].reverse().map((id) => <LayerRow key={id} id={id} depth={0} expanded={expanded} toggle={toggle} onClick={onRowClick} renaming={renaming} setRenaming={setRenaming} />)}
        <div
          className="layer-tail"
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (drag.ids.length) moveNodes(drag.ids, pageId, 0);
          }}
        />
      </div>
    </div>
  );
}

const LayerRow = memo(function LayerRow({
  id,
  depth,
  expanded,
  toggle,
  onClick,
  renaming,
  setRenaming,
  flat,
}: {
  id: string;
  depth: number;
  expanded: Set<string>;
  toggle: (id: string) => void;
  onClick: (id: string, e: React.MouseEvent) => void;
  renaming: string | null;
  setRenaming: (id: string | null) => void;
  flat?: boolean;
}) {
  const n = useStore((s) => s.doc.nodes[id]);
  const selected = useStore((s) => s.selection.includes(id));
  const hovered = useStore((s) => s.hoverId === id);
  const parentSelected = useStore((s) => {
    const nn = s.doc.nodes[id];
    return !!nn && ancestors(s.doc, id).some((a) => s.selection.includes(a));
  });
  const [drop, setDrop] = useState<DropPos | null>(null);
  if (!n) return null;
  const hasKids = n.children.length > 0 && n.type !== 'BOOLEAN' ? true : n.type === 'BOOLEAN' && n.children.length > 0;
  const isOpen = expanded.has(id);
  const comp = n.type === 'COMPONENT' || n.type === 'INSTANCE' || n.variantSet || !!n.componentNodeId;
  return (
    <>
      <div
        data-layer={id}
        className={`layer-row${selected ? ' selected' : ''}${parentSelected ? ' parent-selected' : ''}${hovered ? ' hovered' : ''}${!n.visible ? ' hidden' : ''}${comp ? ' comp' : ''}${drop ? ` drop-${drop}` : ''}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={(e) => onClick(id, e)}
        onDoubleClick={() => setRenaming(id)}
        onMouseEnter={() => set({ hoverId: id })}
        onMouseLeave={() => get().hoverId === id && set({ hoverId: null })}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!get().selection.includes(id)) setSelection([id]);
          set({ contextMenu: { x: e.clientX, y: e.clientY, kind: 'layer' } });
        }}
        draggable={!flat}
        onDragStart={(e) => {
          const s = get();
          drag.ids = s.selection.includes(id) ? s.selection : [id];
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const y = (e.clientY - r.top) / r.height;
          const container = canHaveChildren(n);
          setDrop(container && y > 0.25 && y < 0.75 ? 'inside' : y < 0.5 ? 'before' : 'after');
        }}
        onDragLeave={() => setDrop(null)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const pos = drop;
          setDrop(null);
          if (!drag.ids.length || drag.ids.includes(id)) return;
          const doc = get().doc;
          if (pos === 'inside') {
            moveNodes(drag.ids, id, doc.nodes[id].children.length);
          } else {
            const parent = doc.nodes[n.parentId!];
            const idx = parent.children.indexOf(id);
            // the panel lists children top-first, so "before" in the list is after in z-order
            moveNodes(drag.ids, parent.id, pos === 'before' ? idx + 1 : idx);
          }
          drag.ids = [];
        }}
      >
        <span
          className="caret"
          onClick={(e) => {
            e.stopPropagation();
            if (hasKids) toggle(id);
          }}
        >
          {hasKids && !flat ? isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} /> : null}
        </span>
        <span className={`layer-icon${n.isMask ? ' mask' : ''}`}>{typeIcon(n)}</span>
        {renaming === id ? (
          <InlineRename value={n.name} onDone={(v) => {
            if (v) renameNode(id, v);
            setRenaming(null);
          }} />
        ) : (
          <span className="layer-name">
            {n.name}
            {n.isMask ? <span className="muted"> (mask)</span> : null}
          </span>
        )}
        <span className="layer-actions">
          <button
            className={`icon-btn small${n.locked ? ' on' : ''}`}
            title={n.locked ? 'Unlock' : 'Lock'}
            onClick={(e) => {
              e.stopPropagation();
              toggleLock([id]);
            }}
          >
            {n.locked ? <Lock size={11} /> : <LockOpen size={11} />}
          </button>
          <button
            className={`icon-btn small${!n.visible ? ' on' : ''}`}
            title={n.visible ? 'Hide' : 'Show'}
            onClick={(e) => {
              e.stopPropagation();
              toggleVisible([id]);
            }}
          >
            {n.visible ? <Eye size={11} /> : <EyeOff size={11} />}
          </button>
        </span>
      </div>
      {!flat && hasKids && isOpen
        ? [...n.children].reverse().map((c) => <LayerRow key={c} id={c} depth={depth + 1} expanded={expanded} toggle={toggle} onClick={onClick} renaming={renaming} setRenaming={setRenaming} />)
        : null}
    </>
  );
});

// ---------- assets ----------

function Assets() {
  const nodes = useStore((s) => s.doc.nodes);
  const styles = useStore((s) => s.doc.styles);
  const pageIds = useStore((s) => s.doc.pageIds);
  const [q, setQ] = useState('');
  const comps = Object.values(nodes).filter((n) => n.type === 'COMPONENT' && n.name.toLowerCase().includes(q.toLowerCase()));
  const pageOf = (id: string) => {
    let n = nodes[id];
    while (n && n.type !== 'PAGE') n = nodes[n.parentId!];
    return n;
  };
  const byPage = pageIds.map((p) => ({ page: nodes[p], items: comps.filter((c) => pageOf(c.id)?.id === p) })).filter((x) => x.items.length);
  const filteredStyles = styles.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()));
  const insert = (id: string) => {
    const c = screenToCanvas(viewport.left + viewport.w / 2, viewport.top + viewport.h / 2);
    createInstance(id, c);
    zoomToSelection;
  };
  return (
    <div className="assets">
      <div className="layers-search">
        <Search size={12} />
        <input placeholder="Search assets" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      </div>
      <div className="assets-scroll">
        <div className="section-head">
          <span>Components</span>
        </div>
        {!byPage.length ? <div className="empty-note">No components yet. Select layers and press Ctrl+Alt+K to make one.</div> : null}
        {byPage.map(({ page, items }) => (
          <div key={page.id}>
            <div className="asset-group">{page.name}</div>
            <div className="asset-grid">
              {items.map((c) => {
                const setNode = c.parentId ? nodes[c.parentId] : undefined;
                const label = setNode?.variantSet ? `${setNode.name} / ${c.name}` : c.name;
                return (
                  <div
                    key={c.id}
                    className="asset-tile"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('application/x-pageforge-component', c.id)}
                    onDoubleClick={() => insert(c.id)}
                    title={`${label}\nDrag onto the canvas or double-click to insert`}
                  >
                    <div className="asset-thumb">
                      <Component size={18} />
                    </div>
                    <div className="asset-name">{label}</div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        <div className="section-head">
          <span>Styles</span>
        </div>
        {!filteredStyles.length ? <div className="empty-note">No styles yet. Create one from the fill, text or effect sections.</div> : null}
        {filteredStyles.map((st) => (
          <div
            key={st.id}
            className="style-row"
            title="Click to apply to the selection"
            onClick={() => applyStyle(get().selection, st.id)}
          >
            <StylePreview style={st} />
            <span>{st.name}</span>
            <span className="muted small">{st.type.toLowerCase()}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function StylePreview({ style }: { style: ReturnType<typeof get>['doc']['styles'][0] }) {
  const images = useStore((s) => s.doc.images);
  if (style.type === 'FILL') {
    const bg = (style.fills ?? []).filter((f) => f.visible).reverse().map((f) => paintToCssImage(f, { doc: get().doc, mode: 'editor', imageUrl: (i) => images[i] })).filter(Boolean).join(', ');
    return <span className="style-chip" style={{ backgroundImage: bg }} />;
  }
  if (style.type === 'TEXT') return <span className="style-chip text">Ag</span>;
  if (style.type === 'EFFECT') return <span className="style-chip effect" />;
  return <span className="style-chip grid">#</span>;
}
