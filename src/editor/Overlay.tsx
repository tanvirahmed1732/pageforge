import React, { useEffect, useRef, useState } from 'react';
import { useStore, get, set } from '../store/store';
import { useUI, setUI } from '../store/ui';
import { nodeAABB, nodeBox, unionRects } from '../doc/geometry';
import { isFrameLike } from '../doc/model';
import { renameNode, topLevel } from '../store/actions';
import type { DocData, Rect } from '../types';
import { vectorPathD } from '../render/paths';
import { CommentsLayer } from './Comments';

const BLUE = '#0d99ff';
const PURPLE = '#9747ff';
const RED = '#f24822';

function useView() {
  const zoom = useStore((s) => s.zoom);
  const pan = useStore((s) => s.pan);
  const toS = (x: number, y: number) => ({ x: pan.x + x * zoom, y: pan.y + y * zoom });
  return { zoom, pan, toS };
}

export function Overlay() {
  useStore((s) => s.layoutVersion);
  const doc = useStore((s) => s.doc);
  const selection = useStore((s) => s.selection);
  const hoverId = useStore((s) => s.hoverId);
  const pageId = useStore((s) => s.pageId);
  const editingText = useStore((s) => s.editingTextId);
  const editingVector = useStore((s) => s.editingVectorId);
  const rightTab = useStore((s) => s.rightTab);
  const tool = useStore((s) => s.tool);
  const { zoom, toS } = useView();
  const u = useUI();
  const page = doc.nodes[pageId];
  if (!page) return null;

  const sel = topLevel(doc, selection).filter((id) => doc.nodes[id]);
  const isComponentish = (id: string) => {
    let n = doc.nodes[id];
    while (n) {
      if (n.type === 'COMPONENT' || n.type === 'INSTANCE' || n.variantSet) return true;
      n = n.parentId ? doc.nodes[n.parentId] : (undefined as never);
    }
    return false;
  };
  const colorFor = (id: string) => (isComponentish(id) ? PURPLE : BLUE);

  const rotRect = (id: string, color: string, width = 1, key?: string) => {
    const b = nodeBox(doc, id);
    const p = toS(b.x, b.y);
    return (
      <div
        key={key ?? id}
        style={{
          position: 'absolute',
          left: p.x,
          top: p.y,
          width: Math.max(b.w * zoom, 1),
          height: Math.max(b.h * zoom, 1),
          transform: b.rot ? `rotate(${b.rot}deg)` : undefined,
          outline: `${width}px solid ${color}`,
          pointerEvents: 'none',
        }}
      />
    );
  };

  // frame labels for top-level frames
  const labels: React.ReactNode[] = [];
  const labelFor = (id: string) => {
    const n = doc.nodes[id];
    if (!n?.visible) return;
    const b = nodeBox(doc, id);
    if (b.rot) return;
    const p = toS(b.x, b.y);
    const selected = selection.includes(id);
    const color = selected ? colorFor(id) : n.type === 'COMPONENT' || n.variantSet ? PURPLE : '#7a7a7a';
    const isStart = page.flowStartId === id;
    labels.push(
      u.renamingFrame === id ? (
        <RenameInput key={id} id={id} x={p.x} y={p.y - 20} />
      ) : (
        <div key={id} className="frame-label" data-frame-label={id} style={{ left: p.x, top: p.y - 18, color, maxWidth: Math.max(40, b.w * zoom) }}>
          {rightTab === 'prototype' && isStart ? <span className="flow-badge">▶ Flow</span> : null}
          {n.type === 'COMPONENT' ? '◆ ' : n.type === 'INSTANCE' ? '◇ ' : ''}
          {n.name}
        </div>
      ),
    );
  };
  for (const c of page.children) {
    const n = doc.nodes[c];
    if (!n) continue;
    if (isFrameLike(n) || n.variantSet) labelFor(c);
    if (n.type === 'SECTION') for (const cc of n.children) if (isFrameLike(doc.nodes[cc])) labelFor(cc);
  }

  // selection
  let selectionUI: React.ReactNode = null;
  if (sel.length && !editingVector) {
    const outlines = sel.map((id) => rotRect(id, colorFor(id)));
    let frame: { x: number; y: number; w: number; h: number; rot: number };
    if (sel.length === 1) frame = nodeBox(doc, sel[0]);
    else {
      const u2 = unionRects(sel.map((id) => nodeAABB(doc, id)))!;
      frame = { ...u2, rot: 0 };
    }
    const p = toS(frame.x, frame.y);
    const w = frame.w * zoom;
    const h = frame.h * zoom;
    const isLine = sel.length === 1 && doc.nodes[sel[0]].type === 'LINE';
    const color = colorFor(sel[0]);
    const showHandles = !editingText && (tool === 'MOVE' || tool === 'SCALE');
    const n0 = doc.nodes[sel[0]];
    const sizeLabel =
      sel.length === 1
        ? `${fmt(n0.sizingH === 'HUG' || n0.sizingH === 'FILL' ? frame.w : n0.width)} × ${fmt(n0.sizingV === 'HUG' || n0.sizingV === 'FILL' ? frame.h : n0.height)}`
        : `${fmt(frame.w)} × ${fmt(frame.h)}`;
    selectionUI = (
      <>
        {outlines}
        <div className="sel-frame" style={{ left: p.x, top: p.y, width: w, height: h, transform: frame.rot ? `rotate(${frame.rot}deg)` : undefined }}>
          {sel.length > 1 ? <div style={{ position: 'absolute', inset: 0, outline: `1px solid ${color}` }} /> : null}
          {showHandles ? (
            <>
              {!isLine && (
                <>
                  <div className="edge" data-handle="n" style={{ left: 0, right: 0, top: -4, height: 8, cursor: 'ns-resize' }} />
                  <div className="edge" data-handle="s" style={{ left: 0, right: 0, bottom: -4, height: 8, cursor: 'ns-resize' }} />
                </>
              )}
              <div className="edge" data-handle="w" style={{ top: 0, bottom: 0, left: -4, width: 8, cursor: 'ew-resize' }} />
              <div className="edge" data-handle="e" style={{ top: 0, bottom: 0, right: -4, width: 8, cursor: 'ew-resize' }} />
              {(isLine ? ['w', 'e'] : ['nw', 'ne', 'sw', 'se']).map((hd) => (
                <React.Fragment key={hd}>
                  {!isLine && <div className="rot-zone" data-handle={`rot-${hd}`} style={cornerPos(hd, 14, 10)} />}
                  <div className="handle" data-handle={hd} style={{ ...cornerPos(hd, 8, 0, isLine), borderColor: color, cursor: cursorFor(hd) }} />
                </React.Fragment>
              ))}
            </>
          ) : null}
          {!editingText && (
            <div className="size-badge" style={{ background: color, top: h + 6, transform: frame.rot ? `translateX(-50%) rotate(${-frame.rot}deg)` : 'translateX(-50%)' }}>
              {sizeLabel}
            </div>
          )}
        </div>
      </>
    );
  }

  const hover = hoverId && !selection.includes(hoverId) && doc.nodes[hoverId] && !u.marquee ? rotRect(hoverId, colorFor(hoverId), 1.5, 'hover') : null;
  const dropTarget = u.dropTarget && doc.nodes[u.dropTarget] ? rotRect(u.dropTarget, BLUE, 2, 'drop') : null;

  return (
    <div className="overlay">
      {labels}
      {hover}
      {dropTarget}
      {selectionUI}
      {rightTab === 'prototype' ? <ProtoLayer doc={doc} pageId={pageId} /> : null}
      <svg className="overlay-svg">
        {u.snapLines.map((l, i) => {
          const a = l.axis === 'x' ? toS(l.pos, l.from) : toS(l.from, l.pos);
          const b = l.axis === 'x' ? toS(l.pos, l.to) : toS(l.to, l.pos);
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={RED} strokeWidth={1} />;
        })}
        {u.dropIndicator ? (() => {
          const a = toS(u.dropIndicator.x1, u.dropIndicator.y1);
          const b = toS(u.dropIndicator.x2, u.dropIndicator.y2);
          return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={BLUE} strokeWidth={2.5} />;
        })() : null}
        {u.measures.map((m, i) => {
          const a = toS(m.x1, m.y1);
          const b = toS(m.x2, m.y2);
          return (
            <g key={i}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={RED} strokeWidth={1} />
              <rect x={(a.x + b.x) / 2 - 16} y={(a.y + b.y) / 2 - 9} width={32} height={18} rx={3} fill={RED} />
              <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 + 4} fill="#fff" fontSize={11} textAnchor="middle" fontFamily="Inter, sans-serif">
                {m.label}
              </text>
            </g>
          );
        })}
        {u.pencil.length > 1 ? <polyline points={u.pencil.map((q) => { const s = toS(q.x, q.y); return `${s.x},${s.y}`; }).join(' ')} fill="none" stroke="#000" strokeWidth={2} /> : null}
        <PenPreview />
      </svg>
      {u.marquee ? (() => {
        const p = toS(u.marquee.x, u.marquee.y);
        return <div className="marquee" style={{ left: p.x, top: p.y, width: u.marquee.w * zoom, height: u.marquee.h * zoom }} />;
      })() : null}
      {editingVector ? <VectorPoints id={editingVector} /> : null}
      <GuidesLayer />
      <CommentsLayer />
    </div>
  );
}

const fmt = (v: number) => String(Math.round(v * 100) / 100);

function cornerPos(h: string, size: number, out: number, line = false): React.CSSProperties {
  const half = size / 2;
  const s: React.CSSProperties = { width: size, height: size };
  if (line) {
    s.top = -half;
    if (h === 'w') s.left = -half;
    else s.right = -half;
    return s;
  }
  if (h.includes('n')) s.top = -half - out;
  else s.bottom = -half - out;
  if (h.includes('w')) s.left = -half - out;
  else s.right = -half - out;
  return s;
}

function cursorFor(h: string) {
  return { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' }[h] ?? 'default';
}

function RenameInput({ id, x, y }: { id: string; x: number; y: number }) {
  const name = useStore((s) => s.doc.nodes[id]?.name ?? '');
  const [v, setV] = useState(name);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.select();
  }, []);
  const commit = () => {
    if (v.trim() && v !== name) renameNode(id, v.trim());
    setUI({ renamingFrame: null });
  };
  return (
    <input
      ref={ref}
      className="frame-rename"
      style={{ left: x, top: y }}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setUI({ renamingFrame: null });
      }}
      onPointerDown={(e) => e.stopPropagation()}
    />
  );
}

function PenPreview() {
  const pts = useUI((s) => s.penPoints);
  const cursor = useUI((s) => s.penCursor);
  const { toS } = useView();
  if (!pts.length) return null;
  const sp = pts.map((q) => ({ ...toS(q.x, q.y), in: q.in ? toS(q.in.x, q.in.y) : undefined, out: q.out ? toS(q.out.x, q.out.y) : undefined }));
  const d = vectorPathD([{ closed: false, points: sp }]);
  const last = sp[sp.length - 1];
  return (
    <g>
      <path d={d} fill="none" stroke={BLUE} strokeWidth={1.5} />
      {cursor ? (() => {
        const c = toS(cursor.x, cursor.y);
        const c1 = last.out ?? last;
        return <path d={`M${last.x} ${last.y} Q${c1.x} ${c1.y} ${c.x} ${c.y}`} fill="none" stroke={BLUE} strokeWidth={1} strokeDasharray="4 3" />;
      })() : null}
      {sp.map((q, i) => (
        <g key={i}>
          {q.out ? <line x1={q.x} y1={q.y} x2={q.out.x} y2={q.out.y} stroke={BLUE} /> : null}
          {q.in ? <line x1={q.x} y1={q.y} x2={q.in.x} y2={q.in.y} stroke={BLUE} /> : null}
          {q.out ? <circle cx={q.out.x} cy={q.out.y} r={3} fill="#fff" stroke={BLUE} /> : null}
          {q.in ? <circle cx={q.in.x} cy={q.in.y} r={3} fill="#fff" stroke={BLUE} /> : null}
          <rect x={q.x - 3.5} y={q.y - 3.5} width={7} height={7} fill={i === 0 ? BLUE : '#fff'} stroke={BLUE} />
        </g>
      ))}
    </g>
  );
}

function VectorPoints({ id }: { id: string }) {
  const n = useStore((s) => s.doc.nodes[id]);
  const doc = useStore((s) => s.doc);
  const vsel = useStore((s) => s.vectorSel);
  const { toS } = useView();
  if (!n?.vector) return null;
  const b = nodeBox(doc, id);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const rad = ((b.rot || 0) * Math.PI) / 180;
  const map = (q: { x: number; y: number }) => {
    const x = b.x + q.x;
    const y = b.y + q.y;
    const rx = cx + (x - cx) * Math.cos(rad) - (y - cy) * Math.sin(rad);
    const ry = cy + (x - cx) * Math.sin(rad) + (y - cy) * Math.cos(rad);
    return toS(rx, ry);
  };
  const out: React.ReactNode[] = [];
  const lines: React.ReactNode[] = [];
  n.vector.paths.forEach((p, pi) =>
    p.points.forEach((pt, i) => {
      const a = map(pt);
      const selected = vsel.some((x) => x.path === pi && x.point === i);
      for (const part of ['in', 'out'] as const) {
        const hq = pt[part];
        if (!hq) continue;
        const hp = map(hq);
        lines.push(<line key={`l${pi}-${i}-${part}`} x1={a.x} y1={a.y} x2={hp.x} y2={hp.y} stroke={BLUE} />);
        out.push(<div key={`h${pi}-${i}-${part}`} className="vp-handle" data-handle={`vp:${pi}:${i}:${part}`} style={{ left: hp.x - 4, top: hp.y - 4 }} />);
      }
      out.push(<div key={`a${pi}-${i}`} className={`vp-anchor${selected ? ' sel' : ''}`} data-handle={`vp:${pi}:${i}:anchor`} style={{ left: a.x - 4.5, top: a.y - 4.5 }} />);
    }),
  );
  const outline = n.vector.paths.map((p) => ({ ...p, points: p.points.map((pt) => ({ ...map(pt), in: pt.in ? map(pt.in) : undefined, out: pt.out ? map(pt.out) : undefined })) }));
  return (
    <>
      <svg className="overlay-svg">
        <path d={vectorPathD(outline)} fill="none" stroke={BLUE} strokeWidth={1} />
        {lines}
      </svg>
      {out}
    </>
  );
}

function GuidesLayer() {
  const guides = useStore((s) => s.doc.nodes[s.pageId]?.guides);
  const showRulers = useStore((s) => s.showRulers);
  const dragging = useUI((s) => s.draggingGuide);
  const { toS } = useView();
  if (!showRulers) return null;
  const list = (guides ?? []).filter((g) => g.id !== dragging?.id);
  const all = dragging ? [...list, { id: '__drag', axis: dragging.axis, pos: dragging.pos }] : list;
  return (
    <>
      {all.map((g) => {
        const p = toS(g.pos, g.pos);
        return g.axis === 'x' ? (
          <div key={g.id} className="guide v" data-handle={`guide:x:${g.id}`} style={{ left: p.x - 3 }}>
            {g.id === '__drag' ? <span className="guide-label">{fmt(g.pos)}</span> : null}
          </div>
        ) : (
          <div key={g.id} className="guide h" data-handle={`guide:y:${g.id}`} style={{ top: p.y - 3 }}>
            {g.id === '__drag' ? <span className="guide-label">{fmt(g.pos)}</span> : null}
          </div>
        );
      })}
    </>
  );
}

function ProtoLayer({ doc, pageId }: { doc: DocData; pageId: string }) {
  const selection = useStore((s) => s.selection);
  const protoDrag = useUI((s) => s.protoDrag);
  const { toS } = useView();
  const ids = Object.keys(doc.nodes).filter((id) => doc.nodes[id].reactions?.length);
  const pageNodes = new Set<string>();
  const walk = (id: string) => {
    pageNodes.add(id);
    doc.nodes[id]?.children.forEach(walk);
  };
  walk(pageId);
  const curves: React.ReactNode[] = [];
  const box = (id: string): Rect => nodeAABB(doc, id);
  const curve = (a: { x: number; y: number }, b: { x: number; y: number }, key: string, active: boolean) => {
    const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
    const d = `M${a.x} ${a.y} C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`;
    return (
      <g key={key}>
        <path d={d} fill="none" stroke={active ? BLUE : '#0d99ff88'} strokeWidth={active ? 2 : 1.5} />
        <path d={`M${b.x - 7} ${b.y - 5} L${b.x} ${b.y} L${b.x - 7} ${b.y + 5}`} fill="none" stroke={active ? BLUE : '#0d99ff88'} strokeWidth={2} />
      </g>
    );
  };
  for (const id of ids) {
    if (!pageNodes.has(id)) continue;
    for (const r of doc.nodes[id].reactions ?? []) {
      if (!r.destinationId || !doc.nodes[r.destinationId] || !pageNodes.has(r.destinationId)) continue;
      if (r.action === 'SET_VARIABLE' || r.action === 'URL') continue;
      const a = box(id);
      const b = box(r.destinationId);
      const sa = toS(a.x + a.w, a.y + a.h / 2);
      const sb = toS(b.x, b.y + Math.min(b.h / 2, 40));
      curves.push(curve(sa, sb, `${id}-${r.id}`, selection.includes(id)));
    }
  }
  let dragCurve: React.ReactNode = null;
  if (protoDrag) {
    const a = box(protoDrag.fromId);
    const sa = toS(a.x + a.w, a.y + a.h / 2);
    const target = protoDrag.targetId ? box(protoDrag.targetId) : null;
    const sb = target ? toS(target.x, target.y + Math.min(target.h / 2, 40)) : toS(protoDrag.x, protoDrag.y);
    dragCurve = curve(sa, sb, 'drag', true);
  }
  const handles = selection
    .filter((id) => doc.nodes[id] && !protoDrag)
    .map((id) => {
      const a = box(id);
      const p = toS(a.x + a.w, a.y + a.h / 2);
      return <div key={id} className="proto-handle" data-handle={`proto:${id}`} style={{ left: p.x - 7, top: p.y - 7 }} title="Drag to a frame to link" />;
    });
  const target = protoDrag?.targetId ? (() => {
    const b = box(protoDrag.targetId);
    const p = toS(b.x, b.y);
    const z = get().zoom;
    return <div style={{ position: 'absolute', left: p.x, top: p.y, width: b.w * z, height: b.h * z, outline: `2px solid ${BLUE}`, pointerEvents: 'none' }} />;
  })() : null;
  return (
    <>
      <svg className="overlay-svg">
        {curves}
        {dragCurve}
      </svg>
      {target}
      {handles}
    </>
  );
}

export function clearHover() {
  set({ hoverId: null });
}
