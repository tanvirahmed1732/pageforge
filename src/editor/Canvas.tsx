import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useStore, get, set, update } from '../store/store';
import { useUI, setUI } from '../store/ui';
import { NodeView, RenderCtx, type RenderContext } from '../render/NodeView';
import { layoutMap, measureLayout } from '../doc/geometry';
import { viewport } from '../store/actions';
import { onCanvasDoubleClick, onCanvasDrop, onCanvasHover, onCanvasPointerDown, onCanvasWheel, gestureActive } from './interactions';
import { Overlay } from './Overlay';
import { Rulers } from './Rulers';
import type { DocData } from '../types';

const TOOL_CURSORS: Record<string, string> = {
  HAND: 'grab',
  TEXT: 'text',
  PEN: 'crosshair',
  PENCIL: 'crosshair',
  COMMENT: 'crosshair',
  FRAME: 'crosshair',
  SECTION: 'crosshair',
  SLICE: 'crosshair',
  RECTANGLE: 'crosshair',
  ELLIPSE: 'crosshair',
  POLYGON: 'crosshair',
  STAR: 'crosshair',
  LINE: 'crosshair',
  ARROW: 'crosshair',
};

/** Write browser-computed layout (auto layout positions, hug sizes) back into the document. */
function writeBack(doc: DocData) {
  const patches: { id: string; x?: number; y?: number; w?: number; h?: number }[] = [];
  for (const [id, box] of layoutMap) {
    const n = doc.nodes[id];
    if (!n || box.rot) continue;
    const parent = n.parentId ? doc.nodes[n.parentId] : undefined;
    if (!parent) continue;
    const flow = parent.type !== 'PAGE' && !!parent.layout && parent.layout.mode !== 'NONE' && !n.absolute;
    const patch: (typeof patches)[0] = { id };
    let dirty = false;
    if (flow) {
      const pb = layoutMap.get(parent.id);
      if (pb && !pb.rot) {
        const x = Math.round((box.x - pb.x) * 100) / 100;
        const y = Math.round((box.y - pb.y) * 100) / 100;
        if (Math.abs(x - n.x) > 0.5) ((patch.x = x), (dirty = true));
        if (Math.abs(y - n.y) > 0.5) ((patch.y = y), (dirty = true));
      }
    }
    const autoW = n.sizingH === 'HUG' || (flow && n.sizingH === 'FILL');
    const autoH = n.sizingV === 'HUG' || (flow && n.sizingV === 'FILL');
    const w = Math.round(box.w * 100) / 100;
    const h = Math.round(box.h * 100) / 100;
    if (autoW && Math.abs(w - n.width) > 0.5) ((patch.w = w), (dirty = true));
    if (autoH && n.type !== 'LINE' && Math.abs(h - n.height) > 0.5) ((patch.h = h), (dirty = true));
    if (dirty) patches.push(patch);
  }
  if (!patches.length) return false;
  update(
    (d) => {
      for (const p of patches) {
        const n = d.nodes[p.id];
        if (!n) continue;
        if (p.x !== undefined) n.x = p.x;
        if (p.y !== undefined) n.y = p.y;
        if (p.w !== undefined) n.width = p.w;
        if (p.h !== undefined) n.height = p.h;
      }
    },
    { history: false },
  );
  return true;
}

export function Canvas() {
  const vpRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const pageId = useStore((s) => s.pageId);
  const children = useStore((s) => s.doc.nodes[s.pageId]?.children ?? []);
  const pageBg = useStore((s) => s.doc.nodes[s.pageId]?.fills[0]?.color ?? '#F5F5F5');
  const doc = useStore((s) => s.doc);
  const zoom = useStore((s) => s.zoom);
  const pan = useStore((s) => s.pan);
  const tool = useStore((s) => s.tool);
  const showRulers = useStore((s) => s.showRulers);
  const showPixelGrid = useStore((s) => s.showPixelGrid);
  const showOutlines = useStore((s) => s.showOutlines);
  const cursor = useUI((s) => s.cursor);
  const spaceDown = useUI((s) => s.spaceDown);
  const ctx = useMemo<RenderContext>(() => ({ mode: 'editor', modes: {}, props: {}, rot: 0 }), []);

  // viewport size
  useEffect(() => {
    const el = vpRef.current!;
    const update = () => {
      const r = el.getBoundingClientRect();
      Object.assign(viewport, { w: r.width, h: r.height, left: r.left, top: r.top });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  // non-passive wheel for zoom/pan
  useEffect(() => {
    const el = vpRef.current!;
    const h = (e: WheelEvent) => onCanvasWheel(e);
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, []);

  // measure layout after every document change
  useLayoutEffect(() => {
    measureLayout(worldRef.current, get().zoom, get().doc);
    const changed = writeBack(get().doc);
    if (!changed) set({ layoutVersion: get().layoutVersion + 1 });
  }, [doc, zoom, pageId]);

  // re-measure when web fonts finish loading
  useEffect(() => {
    const remeasure = () => {
      measureLayout(worldRef.current, get().zoom, get().doc);
      if (!writeBack(get().doc)) set({ layoutVersion: get().layoutVersion + 1 });
    };
    document.fonts?.addEventListener?.('loadingdone', remeasure);
    const t = setInterval(() => {
      if (!gestureActive()) remeasure();
    }, 3000);
    return () => {
      document.fonts?.removeEventListener?.('loadingdone', remeasure);
      clearInterval(t);
    };
  }, []);

  const cur = cursor ?? (spaceDown ? 'grab' : TOOL_CURSORS[tool] ?? 'default');
  const gridOn = showPixelGrid && zoom >= 8;

  return (
    <div
      ref={vpRef}
      className="canvas"
      style={{ background: pageBg, cursor: cur }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.ruler, .ruler-corner, .comment-pop')) return;
        setUI({ composer: null });
        onCanvasPointerDown(e);
      }}
      onPointerMove={onCanvasHover}
      onPointerLeave={() => set({ hoverId: null })}
      onDoubleClick={onCanvasDoubleClick}
      onContextMenu={(e) => {
        e.preventDefault();
        if ((e.target as HTMLElement).closest('.ruler')) return;
        set({ contextMenu: { x: e.clientX, y: e.clientY, kind: 'canvas' } });
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onCanvasDrop}
    >
      <div ref={worldRef} className="world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
        <RenderCtx.Provider value={ctx}>
          {children.map((id) => (
            <NodeView key={id} id={id} />
          ))}
        </RenderCtx.Provider>
      </div>
      {gridOn ? (
        <div
          className="pixel-grid"
          style={{
            backgroundSize: `${zoom}px ${zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
        />
      ) : null}
      <Overlay />
      {showRulers ? <Rulers /> : null}
      {showOutlines ? (
        <button className="outline-badge" title="Turn off outline mode (Ctrl+Shift+Y)" onPointerDown={(e) => e.stopPropagation()} onClick={() => set({ showOutlines: false })}>
          Outline mode is on · click to show the full design
        </button>
      ) : null}
    </div>
  );
}
