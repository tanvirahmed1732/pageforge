import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X, RotateCcw, ChevronDown } from 'lucide-react';
import { useStore, set, get } from '../store/store';
import { NodeView, RenderCtx, type PresentRuntime, type RenderContext } from '../render/NodeView';
import type { Reaction, SceneNode, Transition, TriggerType } from '../types';
import { isFrameLike } from '../doc/model';

type Scale = 'width' | 'fit' | 'actual';

interface Overlay {
  frameId: string;
  r: Reaction;
  key: number;
}

const EASE: Record<Transition['easing'], string> = {
  linear: 'linear',
  'ease-in': 'cubic-bezier(0.42, 0, 1, 1)',
  'ease-out': 'cubic-bezier(0, 0, 0.58, 1)',
  'ease-in-out': 'cubic-bezier(0.42, 0, 0.58, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};

function subtreeIds(doc: ReturnType<typeof get>['doc'], id: string): string[] {
  const out: string[] = [];
  const walk = (x: string) => {
    out.push(x);
    doc.nodes[x]?.children.forEach(walk);
  };
  walk(id);
  return out;
}

export function Present() {
  const present = useStore((s) => s.present);
  if (!present) return null;
  return <Player startId={present.frameId} />;
}

function Player({ startId }: { startId: string }) {
  const doc = useStore((s) => s.doc);
  const pageId = useStore((s) => s.pageId);
  const [cur, setCur] = useState(startId);
  const [prev, setPrev] = useState<{ id: string; t: Transition; back: boolean } | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [varOverrides, setVarOverrides] = useState<Record<string, string | number | boolean>>({});
  const [swaps, setSwaps] = useState<Record<string, string>>({});
  const [scale, setScale] = useState<Scale>('width');
  const [menu, setMenu] = useState(false);
  const [vw, setVw] = useState(window.innerWidth);
  const stageRef = useRef<HTMLDivElement>(null);
  const curRef = useRef<HTMLDivElement>(null);
  const prevRef = useRef<HTMLDivElement>(null);
  const overlayKey = useRef(0);

  useEffect(() => {
    // width available inside the stage (excludes the scrollbar)
    const el = stageRef.current;
    if (!el) return;
    const r = () => setVw(el.clientWidth);
    r();
    const ro = new ResizeObserver(r);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const navigate = useCallback(
    (dest: string, t: Transition, back = false) => {
      if (!get().doc.nodes[dest]) return;
      setPrev(t.type === 'INSTANT' ? null : { id: cur, t, back });
      if (!back) setHistory((h) => [...h, cur]);
      setCur(dest);
      setOverlays([]);
      stageRef.current?.scrollTo({ top: 0 });
    },
    [cur],
  );

  const perform = useCallback(
    (r: Reaction, node: SceneNode) => {
      const d = get().doc;
      switch (r.action) {
        case 'NAVIGATE':
          if (r.destinationId) navigate(r.destinationId, r.transition);
          break;
        case 'BACK': {
          if (overlays.length) {
            setOverlays((o) => o.slice(0, -1));
            break;
          }
          const last = history[history.length - 1];
          if (last) {
            setHistory((h) => h.slice(0, -1));
            navigate(last, r.transition, true);
          }
          break;
        }
        case 'OPEN_OVERLAY':
          if (r.destinationId) setOverlays((o) => [...o, { frameId: r.destinationId!, r, key: ++overlayKey.current }]);
          break;
        case 'SWAP_OVERLAY':
          if (r.destinationId) setOverlays((o) => [...o.slice(0, -1), { frameId: r.destinationId!, r, key: ++overlayKey.current }]);
          break;
        case 'CLOSE_OVERLAY':
          setOverlays((o) => o.slice(0, -1));
          break;
        case 'SCROLL_TO':
          if (r.destinationId) document.querySelector(`.present [data-id="${r.destinationId}"]`)?.scrollIntoView({ behavior: r.transition.type === 'INSTANT' ? 'auto' : 'smooth', block: 'start' });
          break;
        case 'URL':
          if (r.url && /^(https?:|mailto:|tel:)/i.test(r.url)) window.open(r.url, r.newTab ? '_blank' : '_self', 'noopener');
          break;
        case 'CHANGE_TO': {
          if (!r.destinationId) break;
          let inst: SceneNode | undefined = node;
          while (inst && inst.type !== 'INSTANCE' && inst.type !== 'COMPONENT') inst = inst.parentId ? d.nodes[inst.parentId] : undefined;
          if (inst) setSwaps((s) => ({ ...s, [inst!.id]: r.destinationId! }));
          break;
        }
        case 'SET_VARIABLE':
          if (r.variableId !== undefined) setVarOverrides((v) => ({ ...v, [r.variableId!]: r.variableValue ?? '' }));
          break;
      }
    },
    [navigate, history, overlays.length],
  );

  const hoverRevert = useRef<Map<string, () => void>>(new Map());
  const trigger = useCallback(
    (node: SceneNode, t: TriggerType, _e: React.SyntheticEvent | null, phase: 'start' | 'end') => {
      for (const r of node.reactions ?? []) {
        if (r.trigger !== t) continue;
        const key = `${node.id}:${r.id}`;
        if (phase === 'end') {
          hoverRevert.current.get(key)?.();
          hoverRevert.current.delete(key);
          continue;
        }
        if (t === 'ON_HOVER' || t === 'ON_PRESS') {
          // remember how to undo "while" interactions
          if (r.action === 'CHANGE_TO') {
            let inst: SceneNode | undefined = node;
            const d = get().doc;
            while (inst && inst.type !== 'INSTANCE' && inst.type !== 'COMPONENT') inst = inst.parentId ? d.nodes[inst.parentId] : undefined;
            if (inst) {
              const id = inst.id;
              hoverRevert.current.set(key, () =>
                setSwaps((s) => {
                  const n = { ...s };
                  delete n[id];
                  return n;
                }),
              );
            }
          } else if (r.action === 'OPEN_OVERLAY') hoverRevert.current.set(key, () => setOverlays((o) => o.slice(0, -1)));
        }
        perform(r, node);
      }
    },
    [perform],
  );

  const runtime = useMemo<PresentRuntime>(() => ({ varOverrides, swaps, trigger, version: 0 }), [varOverrides, swaps, trigger]);
  const ctx = useMemo<RenderContext>(() => ({ mode: 'present', modes: {}, props: {}, rot: 0, runtime }), [runtime]);

  // timers and key presses for the current frame and open overlays
  useEffect(() => {
    const d = get().doc;
    const roots = [cur, ...overlays.map((o) => o.frameId)];
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const root of roots)
      for (const id of subtreeIds(d, root)) {
        const n = d.nodes[id];
        for (const r of n?.reactions ?? []) if (r.trigger === 'AFTER_TIMEOUT') timers.push(setTimeout(() => perform(r, n), r.delay));
      }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (overlays.length) setOverlays((o) => o.slice(0, -1));
        else set({ present: null });
        return;
      }
      for (const root of roots)
        for (const id of subtreeIds(d, root)) {
          const n = d.nodes[id];
          for (const r of n?.reactions ?? []) if (r.trigger === 'ON_KEY' && r.key && r.key.toLowerCase() === e.key.toLowerCase()) perform(r, n);
        }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const page = d.nodes[pageId];
        const frames = page.children.filter((c) => isFrameLike(d.nodes[c]));
        const i = frames.indexOf(cur);
        const next = frames[(i + (e.key === 'ArrowRight' ? 1 : -1) + frames.length) % frames.length];
        if (next && next !== cur && !e.repeat) navigate(next, { type: 'INSTANT', direction: 'LEFT', duration: 0, easing: 'linear' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('keydown', onKey);
    };
  }, [cur, overlays, perform, pageId, navigate]);

  // transitions
  useLayoutEffect(() => {
    if (!prev) return;
    const t = prev.t;
    const el = curRef.current;
    const old = prevRef.current;
    if (!el || !old) return;
    const dur = t.duration;
    const easing = EASE[t.easing];
    const dir = prev.back ? ({ LEFT: 'RIGHT', RIGHT: 'LEFT', TOP: 'BOTTOM', BOTTOM: 'TOP' } as const)[t.direction] : t.direction;
    const off = { LEFT: ['100%', '0'], RIGHT: ['-100%', '0'], TOP: ['0', '100%'], BOTTOM: ['0', '-100%'] }[dir];
    const anims: Animation[] = [];
    const done = () => setPrev(null);
    if (t.type === 'DISSOLVE') anims.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing }));
    else if (t.type === 'MOVE_IN' || t.type === 'SLIDE_IN') anims.push(el.animate([{ transform: `translate(${off[0]}, ${off[1]})`, opacity: t.type === 'SLIDE_IN' ? 0.4 : 1 }, { transform: 'none', opacity: 1 }], { duration: dur, easing }));
    else if (t.type === 'MOVE_OUT' || t.type === 'SLIDE_OUT') {
      old.style.zIndex = '2';
      anims.push(old.animate([{ transform: 'none' }, { transform: `translate(${off[0].startsWith('-') ? off[0].slice(1) : '-' + off[0]}, ${off[1].startsWith('-') ? off[1].slice(1) : off[1] === '0' ? '0' : '-' + off[1]})` }], { duration: dur, easing, fill: 'forwards' }));
    } else if (t.type === 'PUSH') {
      anims.push(el.animate([{ transform: `translate(${off[0]}, ${off[1]})` }, { transform: 'none' }], { duration: dur, easing }));
      const inv = (v: string) => (v === '0' ? '0' : v.startsWith('-') ? v.slice(1) : '-' + v);
      anims.push(old.animate([{ transform: 'none' }, { transform: `translate(${inv(off[0])}, ${inv(off[1])})` }], { duration: dur, easing, fill: 'forwards' }));
    } else if (t.type === 'SMART_ANIMATE') {
      const oldEls = new Map<string, DOMRect>();
      old.querySelectorAll<HTMLElement>('[data-name]').forEach((e) => {
        const name = e.dataset.name!;
        if (!oldEls.has(name)) oldEls.set(name, e.getBoundingClientRect());
      });
      old.style.opacity = '0';
      const seen = new Set<string>();
      el.querySelectorAll<HTMLElement>('[data-name]').forEach((e) => {
        const name = e.dataset.name!;
        if (seen.has(name)) return;
        seen.add(name);
        const from = oldEls.get(name);
        const to = e.getBoundingClientRect();
        if (from && to.width && to.height) {
          const dx = from.left - to.left;
          const dy = from.top - to.top;
          const sx = from.width / to.width;
          const sy = from.height / to.height;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01) {
            const base = getComputedStyle(e).transform;
            const baseT = base === 'none' ? '' : base;
            anims.push(e.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy}) ${baseT}`, transformOrigin: '0 0' }, { transform: baseT || 'none', transformOrigin: '0 0' }], { duration: dur, easing }));
          }
        } else if (!from) anims.push(e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing }));
      });
    }
    if (!anims.length) return done();
    const timer = setTimeout(done, dur + 30);
    return () => {
      clearTimeout(timer);
      anims.forEach((a) => a.cancel());
    };
  }, [prev, cur]);

  const frame = doc.nodes[cur];
  if (!frame) return null;
  const fw = frame.width;
  const fh = frame.height;
  const vh = window.innerHeight - 44;
  const z = scale === 'actual' ? 1 : scale === 'fit' ? Math.min(vw / fw, vh / fh, 1) : Math.min(1, (vw - 0) / fw);
  const page = doc.nodes[pageId];
  const frames = page.children.filter((c) => isFrameLike(doc.nodes[c]));

  const renderFrame = (id: string, ref: React.RefObject<HTMLDivElement | null>, key: string) => {
    const f = doc.nodes[id];
    return (
      <div key={key} ref={ref} className="present-frame" style={{ width: f.width * z, minHeight: f.height * z }}>
        <div className="present-zoom" style={{ zoom: z, width: f.width, height: f.height }}>
          <NodeView id={id} />
        </div>
      </div>
    );
  };

  return (
    <div className="present">
      <div className="present-bar">
        <div className="row" style={{ gap: 8, position: 'relative' }}>
          <button className="present-btn" onClick={() => setMenu(!menu)}>
            {frame.name} <ChevronDown size={12} />
          </button>
          {menu ? (
            <div className="menu" style={{ position: 'absolute', top: 34, left: 0 }} onMouseLeave={() => setMenu(false)}>
              {frames.map((f) => (
                <button key={f} className={`menu-item${f === cur ? ' checked' : ''}`} onClick={() => { navigate(f, { type: 'INSTANT', direction: 'LEFT', duration: 0, easing: 'linear' }); setMenu(false); }}>
                  {doc.nodes[f].name}
                </button>
              ))}
            </div>
          ) : null}
          <button
            className="present-btn"
            title="Restart"
            onClick={() => {
              setCur(startId);
              setHistory([]);
              setOverlays([]);
              setSwaps({});
              setVarOverrides({});
            }}
          >
            <RotateCcw size={14} />
          </button>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <select className="present-select" value={scale} onChange={(e) => setScale(e.target.value as Scale)}>
            <option value="width">Fit width</option>
            <option value="fit">Fit screen</option>
            <option value="actual">Actual size</option>
          </select>
          <button className="present-btn" title="Close (Esc)" onClick={() => set({ present: null })}>
            <X size={16} />
          </button>
        </div>
      </div>
      <RenderCtx.Provider value={ctx}>
        <div className={`present-stage${scale === 'width' ? ' fit-width' : ''}`} ref={stageRef}>
          <div className="present-stack">
            {prev ? <div className="present-layer prev">{renderFrame(prev.id, prevRef, `p-${prev.id}`)}</div> : null}
            <div className="present-layer cur">{renderFrame(cur, curRef, `c-${cur}`)}</div>
          </div>
        </div>
        {overlays.map((o, i) => (
          <OverlayView key={o.key} o={o} z={z} onClose={() => setOverlays((x) => x.filter((_, j) => j !== i))} />
        ))}
      </RenderCtx.Provider>
    </div>
  );
}

function OverlayView({ o, z, onClose }: { o: Overlay; z: number; onClose: () => void }) {
  const f = useStore((s) => s.doc.nodes[o.frameId]);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const t = o.r.transition;
    if (!ref.current || t.type === 'INSTANT') return;
    const from = t.type === 'DISSOLVE' ? { opacity: 0 } : { transform: { LEFT: 'translateX(40px)', RIGHT: 'translateX(-40px)', TOP: 'translateY(40px)', BOTTOM: 'translateY(-40px)' }[t.direction], opacity: 0 };
    ref.current.animate([from, { transform: 'none', opacity: 1 }], { duration: t.duration, easing: EASE[t.easing] });
  }, [o]);
  if (!f) return null;
  const pos = o.r.overlayPosition ?? 'CENTER';
  const align: React.CSSProperties = {
    alignItems: pos === 'TOP' ? 'flex-start' : pos === 'BOTTOM' ? 'flex-end' : 'center',
    justifyContent: pos === 'LEFT' ? 'flex-start' : pos === 'RIGHT' ? 'flex-end' : 'center',
  };
  return (
    <div className="present-overlay" style={{ ...align, background: o.r.overlayBackground ?? 'rgba(0,0,0,0.4)' }} onClick={(e) => e.target === e.currentTarget && o.r.overlayCloseOnOutside !== false && onClose()}>
      <div ref={ref} style={{ zoom: z, width: f.width, height: f.height, position: 'relative' }}>
        <NodeView id={o.frameId} />
      </div>
    </div>
  );
}
