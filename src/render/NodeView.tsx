import React, { createContext, memo, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import type { DocData, Paint, Reaction, SceneNode, TriggerType } from '../types';
import { useStore } from '../store/store';
import { computeStyles, imageFilterCss, type StyleEnv } from './style';
import { resolveNode, type Modes, type VarOverrides } from './variables';
import { shapePath, transformPath } from './paths';
import { ensureFont } from './fonts';
import { rgba } from '../doc/model';
import { elementMap } from '../doc/geometry';
import { sanitizeSvg } from './sanitize';
import { TextEditable } from '../editor/TextEditable';

export interface PresentRuntime {
  varOverrides: VarOverrides;
  swaps: Record<string, string>; // instance id -> component id
  trigger: (node: SceneNode, trigger: TriggerType, e: React.SyntheticEvent | null, phase: 'start' | 'end') => void;
  version: number;
}

export interface RenderContext {
  mode: 'editor' | 'present' | 'export';
  modes: Modes;
  props: Record<string, string | boolean>;
  rot: number;
  runtime?: PresentRuntime;
}

export const RenderCtx = createContext<RenderContext>({ mode: 'editor', modes: {}, props: {}, rot: 0 });

function useImageUrl() {
  const images = useStore((s) => s.doc.images);
  return useMemo(() => (id: string) => images[id] ?? '', [images]);
}

/** Variables and collections, subscribed separately so bound nodes re-render on token edits. */
function useVarDoc(): DocData {
  useStore((s) => s.doc.variables);
  useStore((s) => s.doc.collections);
  return useStore.getState().doc;
}

const SVG_TYPES = new Set(['BOOLEAN', 'VECTOR', 'STAR', 'POLYGON', 'LINE', 'ELLIPSE']);

export const NodeView = memo(function NodeView({ id, placeAs, z }: { id: string; placeAs?: string; z?: number }) {
  const ctx = useContext(RenderCtx);
  const raw = useStore((s) => s.doc.nodes[id]);
  const placeNode = useStore((s) => (placeAs ? s.doc.nodes[placeAs] : undefined));
  const parent = useStore((s) => {
    const p = placeNode ?? raw;
    return p?.parentId ? s.doc.nodes[p.parentId] : undefined;
  });
  const editingText = useStore((s) => (ctx.mode === 'editor' ? s.editingTextId === id : false));
  const showGrids = useStore((s) => ctx.mode === 'editor' && s.showLayoutGrids);
  const showOutlines = useStore((s) => ctx.mode === 'editor' && s.showOutlines);
  const doc = useVarDoc();
  const imageUrl = useImageUrl();
  const pathD = useStore((s) => {
    const r = s.doc.nodes[id];
    return r && SVG_TYPES.has(r.type) ? shapePath(s.doc, r) : '';
  });
  const elRef = useRef<HTMLDivElement>(null);

  // runtime variant swap for interactive components in presentation
  const swapTo = ctx.runtime?.swaps[id];

  // component props and variable modes inherited by descendants
  const childCtx = useMemo<RenderContext>(() => {
    if (!raw) return ctx;
    let props = ctx.props;
    if (raw.type === 'COMPONENT' && raw.componentProps?.length) {
      props = { ...props };
      for (const p of raw.componentProps) props[p.id] = p.defaultValue;
    }
    if (raw.type === 'INSTANCE' && raw.componentId) {
      const comp = doc.nodes[raw.componentId];
      props = { ...props };
      comp?.componentProps?.forEach((p) => (props[p.id] = p.defaultValue));
      Object.assign(props, raw.propValues ?? {});
    }
    const modes = raw.modes ? { ...ctx.modes, ...raw.modes } : ctx.modes;
    return { ...ctx, props, modes, rot: ctx.rot + (raw.rotation || 0) };
  }, [ctx, raw, doc]);

  useLayoutEffect(() => {
    if (ctx.mode !== 'editor' || !elRef.current) return;
    elementMap.set(id, elRef.current);
    return () => {
      if (elementMap.get(id) === elRef.current) elementMap.delete(id);
    };
  });

  const n0 = raw && placeNode ? ({ ...raw, x: placeNode.x, y: placeNode.y, absolute: placeNode.absolute, sizingH: placeNode.sizingH, sizingV: placeNode.sizingV, constraints: placeNode.constraints, parentId: placeNode.parentId, reactions: placeNode.reactions ?? raw.reactions } as SceneNode) : raw;
  // a frame's own variable mode applies to its own properties as well as its children
  const n = n0 ? resolveNode(doc, n0, n0.modes ? { ...ctx.modes, ...n0.modes } : ctx.modes, ctx.props, ctx.runtime?.varOverrides) : undefined;

  useEffect(() => {
    if (n?.text) ensureFont(n.text.fontFamily, n.text.fontWeight, n.text.italic);
  }, [n?.text?.fontFamily, n?.text?.fontWeight, n?.text?.italic]);

  if (!n) return null;
  if (swapTo && swapTo !== n.componentId && doc.nodes[swapTo]) {
    return <NodeView id={swapTo} placeAs={id} />;
  }

  const env: StyleEnv = { doc, mode: ctx.mode, imageUrl };
  const st = computeStyles(n, parent, env);
  const style = st.box as React.CSSProperties;
  if (z !== undefined) style.zIndex = z;
  if (ctx.mode === 'editor' && !n.visible) return null;
  if (showOutlines) {
    Object.assign(style, { background: 'transparent', boxShadow: 'none', outline: '1px solid rgba(0,0,0,0.6)', outlineOffset: '-1px', color: 'transparent', filter: 'none' });
  }

  const handlers = ctx.mode === 'present' && ctx.runtime && n.reactions?.length ? reactionHandlers(n, ctx.runtime) : {};
  if (ctx.mode === 'present' && n.reactions?.some((r) => r.trigger === 'ON_CLICK' || r.trigger === 'ON_PRESS')) style.cursor = 'pointer';

  const common = {
    ref: elRef,
    style,
    'data-id': id,
    'data-rot': ctx.rot + (n.rotation || 0) || undefined,
    'data-prot': ctx.rot || undefined,
    'data-name': n.name,
    ...handlers,
  };

  const layers = st.fillLayers.map((l, i) => <div key={i} style={l as React.CSSProperties} />);

  switch (st.kind) {
    case 'text':
      return (
        <div {...common}>
          {editingText ? <TextEditable n={n} contentStyle={st.content} /> : <TextContent n={n} contentStyle={st.content} />}
        </div>
      );
    case 'svgraw':
      return <div {...common} dangerouslySetInnerHTML={{ __html: sanitizeSvg(n.svg ?? '') }} className="pf-svgraw" />;
    case 'svg':
      return (
        <div {...common}>
          <SvgShape n={n} d={pathD} imageUrl={imageUrl} />
        </div>
      );
    case 'group':
      return (
        <div {...common}>
          <RenderCtx.Provider value={childCtx}>
            <Children n={n} doc={doc} />
          </RenderCtx.Provider>
        </div>
      );
    default:
      return (
        <div {...common}>
          {layers}
          <RenderCtx.Provider value={childCtx}>
            <Children n={n} doc={doc} />
          </RenderCtx.Provider>
          {showGrids && n.layoutGrids?.length ? <LayoutGridOverlay n={n} /> : null}
        </div>
      );
  }
});

function Children({ n, doc }: { n: SceneNode; doc: DocData }) {
  const kids = n.children;
  // re-render only when a child's mask flag or visibility changes
  const maskKey = useStore((s) => kids.map((k) => (s.doc.nodes[k]?.isMask && s.doc.nodes[k]?.visible ? '1' : '0')).join(''));
  if (!kids.length) return null;
  const flow = !!n.layout && n.layout.mode !== 'NONE';
  const reverse = !!n.layout?.reverseZ;
  const maskAt = flow ? -1 : maskKey.indexOf('1');
  const out: React.ReactNode[] = [];
  const upto = maskAt >= 0 ? maskAt : kids.length;
  for (let i = 0; i < upto; i++) out.push(<NodeView key={kids[i]} id={kids[i]} z={reverse ? kids.length - i : undefined} />);
  if (maskAt >= 0) {
    const live = useStore.getState().doc;
    const k = live.nodes[kids[maskAt]] ?? doc.nodes[kids[maskAt]];
    const d = k ? transformPath(shapePath(live, k), k) : '';
    out.push(
      <div key={`mask-${kids[maskAt]}`} className="pf-mask" style={{ position: 'absolute', inset: 0, clipPath: `path('${d}')`, pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'auto' }}>
          {kids.slice(maskAt + 1).map((c) => (
            <NodeView key={c} id={c} />
          ))}
        </div>
      </div>,
    );
    out.push(<MaskStub key={kids[maskAt]} id={kids[maskAt]} />);
  }
  return <>{out}</>;
}

function MaskStub({ id }: { id: string }) {
  const ctx = useContext(RenderCtx);
  const n = useStore((s) => s.doc.nodes[id]);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ctx.mode !== 'editor' || !ref.current) return;
    elementMap.set(id, ref.current);
  });
  if (!n || ctx.mode !== 'editor') return null;
  return (
    <div
      ref={ref}
      data-id={id}
      data-rot={n.rotation || undefined}
      style={{ position: 'absolute', left: n.x, top: n.y, width: n.width, height: n.height, transform: n.rotation ? `rotate(${n.rotation}deg)` : undefined, pointerEvents: 'none' }}
    />
  );
}

function TextContent({ n, contentStyle }: { n: SceneNode; contentStyle?: Record<string, string> }) {
  const t = n.text!;
  let body: React.ReactNode;
  if (t.listType !== 'none') {
    const items = t.characters.split('\n');
    const List = t.listType === 'number' ? 'ol' : 'ul';
    body = (
      <List style={{ margin: 0, paddingLeft: '1.4em' }}>
        {items.map((it, i) => (
          <li key={i} style={{ marginBottom: t.paragraphSpacing || undefined }}>
            {it || '​'}
          </li>
        ))}
      </List>
    );
  } else if (t.paragraphSpacing) {
    body = t.characters.split('\n').map((p, i, arr) => (
      <div key={i} style={{ marginBottom: i < arr.length - 1 ? t.paragraphSpacing : 0 }}>
        {p || '​'}
      </div>
    ));
  } else body = t.characters || '​';
  if (contentStyle) return <div style={contentStyle as React.CSSProperties}>{body}</div>;
  return <>{body}</>;
}

// ---------- SVG shapes ----------

function gradientDef(p: Paint, id: string) {
  const stops = (p.stops ?? []).slice().sort((a, b) => a.pos - b.pos);
  const st = stops.map((s, i) => <stop key={i} offset={s.pos} stopColor={s.color} stopOpacity={s.opacity * p.opacity} />);
  if (p.type === 'GRADIENT_LINEAR') {
    const a = (((p.angle ?? 180) % 360) * Math.PI) / 180;
    const sx = Math.sin(a);
    const cy = Math.cos(a);
    return (
      <linearGradient key={id} id={id} x1={0.5 - 0.5 * sx} y1={0.5 + 0.5 * cy} x2={0.5 + 0.5 * sx} y2={0.5 - 0.5 * cy}>
        {st}
      </linearGradient>
    );
  }
  return (
    <radialGradient key={id} id={id} cx="0.5" cy="0.5" r="0.5">
      {st}
    </radialGradient>
  );
}

function SvgShape({ n, d, imageUrl }: { n: SceneNode; d: string; imageUrl: (id: string) => string }) {
  const uidBase = useId().replace(/:/g, '');
  const w = Math.max(n.width, 0.01);
  const h = Math.max(n.height, 0.01);
  const closed = n.type !== 'LINE' && !(n.type === 'VECTOR' && n.vector?.paths.every((p) => !p.closed));
  const fills = n.fills.filter((p) => p.visible);
  const defs: React.ReactNode[] = [];
  const fillEls: React.ReactNode[] = [];
  const rule = n.vector?.windingRule ?? 'nonzero';
  if (closed || n.type === 'VECTOR') {
    fills.forEach((p, i) => {
      const gid = `${uidBase}f${i}`;
      let fill = 'none';
      let fillOpacity = 1;
      let filter: string | undefined;
      if (p.type === 'SOLID') {
        fill = p.color ?? '#000';
        fillOpacity = p.opacity;
      } else if (p.type === 'IMAGE' && p.imageId) {
        defs.push(
          <pattern key={gid} id={gid} patternContentUnits="objectBoundingBox" width="1" height="1">
            <image href={imageUrl(p.imageId)} width="1" height="1" preserveAspectRatio={p.scaleMode === 'FIT' ? 'xMidYMid meet' : p.scaleMode === 'STRETCH' ? 'none' : 'xMidYMid slice'} />
          </pattern>,
        );
        fill = `url(#${gid})`;
        fillOpacity = p.opacity;
        filter = imageFilterCss(p) || undefined;
      } else {
        defs.push(gradientDef(p, gid));
        fill = `url(#${gid})`;
      }
      fillEls.push(<path key={gid} d={d} fill={fill} fillOpacity={fillOpacity} fillRule={rule} style={{ filter, mixBlendMode: p.blendMode as React.CSSProperties['mixBlendMode'] }} />);
    });
  }
  const stroke = n.strokes.find((p) => p.visible);
  let strokeEl: React.ReactNode = null;
  if (stroke && n.strokeWeight > 0) {
    const color = stroke.type === 'SOLID' ? stroke.color ?? '#000' : stroke.stops?.[0]?.color ?? '#000';
    const sw = n.strokeWeight;
    const dash = n.strokeStyle === 'dashed' ? `${sw * 3} ${sw * 2}` : n.strokeStyle === 'dotted' ? `0 ${sw * 2}` : undefined;
    const cap = n.strokeStyle === 'dotted' ? 'round' : n.strokeCap === 'ROUND' ? 'round' : n.strokeCap === 'SQUARE' ? 'square' : 'butt';
    const markerEnd = markerFor(n.strokeCap, `${uidBase}me`, color, defs, false);
    const markerStart = markerFor(n.strokeCapStart, `${uidBase}ms`, color, defs, true);
    const common = {
      d,
      fill: 'none',
      stroke: color,
      strokeOpacity: stroke.opacity,
      strokeLinejoin: n.strokeJoin ?? 'miter',
      strokeLinecap: cap as 'round' | 'square' | 'butt',
      strokeDasharray: dash,
      markerEnd,
      markerStart,
    } as const;
    if (closed && n.strokeAlign === 'INSIDE') {
      const cid = `${uidBase}clip`;
      defs.push(
        <clipPath key={cid} id={cid}>
          <path d={d} clipRule={rule} />
        </clipPath>,
      );
      strokeEl = <path {...common} strokeWidth={sw * 2} clipPath={`url(#${cid})`} />;
    } else if (closed && n.strokeAlign === 'OUTSIDE') {
      const mid = `${uidBase}mask`;
      defs.push(
        <mask key={mid} id={mid} maskUnits="userSpaceOnUse" x={-sw * 2} y={-sw * 2} width={w + sw * 4} height={h + sw * 4}>
          <rect x={-sw * 2} y={-sw * 2} width={w + sw * 4} height={h + sw * 4} fill="white" />
          <path d={d} fill="black" />
        </mask>,
      );
      strokeEl = <path {...common} strokeWidth={sw * 2} mask={`url(#${mid})`} />;
    } else strokeEl = <path {...common} strokeWidth={sw} />;
  }
  return (
    <svg width={w} height={Math.max(h, 1)} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', display: 'block' }}>
      {defs.length ? <defs>{defs}</defs> : null}
      {fillEls}
      {strokeEl}
    </svg>
  );
}

function markerFor(cap: SceneNode['strokeCap'], id: string, color: string, defs: React.ReactNode[], start: boolean): string | undefined {
  if (!cap || cap === 'NONE' || cap === 'ROUND' || cap === 'SQUARE') return undefined;
  const orient = start ? 'auto-start-reverse' : 'auto';
  let shape: React.ReactNode;
  if (cap === 'ARROW') shape = <path d="M1 1 L6 4 L1 7" fill="none" stroke={color} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />;
  else if (cap === 'TRIANGLE') shape = <path d="M0 0 L8 4 L0 8 Z" fill={color} />;
  else shape = <circle cx="4" cy="4" r="3" fill={color} />;
  defs.push(
    <marker key={id} id={id} viewBox="0 0 8 8" refX={cap === 'ARROW' ? 5 : 4} refY="4" markerWidth="4" markerHeight="4" orient={orient} markerUnits="strokeWidth">
      {shape}
    </marker>,
  );
  return `url(#${id})`;
}

// ---------- layout grid overlay (editor only) ----------

function LayoutGridOverlay({ n }: { n: SceneNode }) {
  const out: React.ReactNode[] = [];
  n.layoutGrids!.forEach((g, gi) => {
    if (!g.visible) return;
    const color = rgba(g.color, g.opacity);
    if (g.type === 'GRID') {
      out.push(
        <div
          key={gi}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            backgroundImage: `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`,
            backgroundSize: `${g.size}px ${g.size}px`,
          }}
        />,
      );
      return;
    }
    const horizontal = g.type === 'COLUMNS';
    const total = horizontal ? n.width : n.height;
    for (const band of gridBands(g, total)) {
      out.push(
        <div
          key={`${gi}-${band.start}`}
          style={{
            position: 'absolute',
            pointerEvents: 'none',
            background: color,
            ...(horizontal ? { left: band.start, width: band.size, top: 0, bottom: 0 } : { top: band.start, height: band.size, left: 0, right: 0 }),
          }}
        />,
      );
    }
  });
  return <div className="pf-editor-only" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 9999 }}>{out}</div>;
}

export function gridBands(g: { count: number; gutter: number; margin: number; size: number; align: string }, total: number) {
  const count = Math.max(1, g.count);
  let size: number;
  let start: number;
  if (g.align === 'STRETCH') {
    size = (total - g.margin * 2 - g.gutter * (count - 1)) / count;
    start = g.margin;
  } else {
    size = g.size;
    const span = size * count + g.gutter * (count - 1);
    start = g.align === 'CENTER' ? (total - span) / 2 : g.align === 'MAX' ? total - g.margin - span : g.margin;
  }
  return Array.from({ length: count }, (_, i) => ({ start: start + i * (size + g.gutter), size: Math.max(0, size) }));
}

// ---------- presentation handlers ----------

function reactionHandlers(n: SceneNode, rt: PresentRuntime) {
  const has = (t: TriggerType) => n.reactions!.some((r: Reaction) => r.trigger === t);
  const h: Record<string, (e: React.SyntheticEvent) => void> = {};
  if (has('ON_CLICK'))
    h.onClick = (e) => {
      e.stopPropagation();
      rt.trigger(n, 'ON_CLICK', e, 'start');
    };
  if (has('ON_HOVER') || has('MOUSE_ENTER') || has('MOUSE_LEAVE')) {
    h.onMouseEnter = (e) => {
      rt.trigger(n, 'ON_HOVER', e, 'start');
      rt.trigger(n, 'MOUSE_ENTER', e, 'start');
    };
    h.onMouseLeave = (e) => {
      rt.trigger(n, 'ON_HOVER', e, 'end');
      rt.trigger(n, 'MOUSE_LEAVE', e, 'start');
    };
  }
  if (has('ON_PRESS')) {
    h.onMouseDown = (e) => rt.trigger(n, 'ON_PRESS', e, 'start');
    h.onMouseUp = (e) => rt.trigger(n, 'ON_PRESS', e, 'end');
  }
  return h;
}
