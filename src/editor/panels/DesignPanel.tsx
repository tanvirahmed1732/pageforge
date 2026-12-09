import { useEffect, useMemo, useState } from 'react';
import {
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, RotateCw, FlipHorizontal2, FlipVertical2, ArrowDown, ArrowRight, WrapText,
  Grid2x2, Plus, Minus, Link, Unlink, Maximize2, AlignLeft, AlignCenter, AlignRight, AlignJustify, Italic, Underline, Strikethrough, List,
  ListOrdered, Component, Diamond, RefreshCw, Target, Scissors, Square, LayoutGrid,
} from 'lucide-react';
import type { SceneNode, Sizing, TextData } from '../../types';
import { useStore, get, set } from '../../store/store';
import * as A from '../../store/actions';
import { setProps, setText, applyAutoResize } from '../../store/actions';
import { defaultLayout, isFrameLike, solid, uid } from '../../doc/model';
import { NumberField, Section, Select, Segmented, IconButton, TextField } from '../controls';
import { BindButton, common, ids, useSelNodes } from './common';
import { PaintsSection, SelectionColors } from './Paints';
import { EffectsSection, ExportSection, LayoutGridSection } from './Effects';
import { GOOGLE_FONTS, SYSTEM_FONTS, WEIGHTS, queryLocalFonts, ensureFont } from '../../render/fonts';
import { StylePreview } from '../LeftPanel';
import { layoutMap } from '../../doc/geometry';

export function DesignPanel() {
  const nodes = useSelNodes();
  if (!nodes.length) return <PagePanel />;
  const n0 = nodes[0];
  const allFrames = nodes.every((n) => isFrameLike(n));
  const allText = nodes.every((n) => n.type === 'TEXT');
  return (
    <div className="design-panel">
      <ComponentSection nodes={nodes} />
      <AlignRow nodes={nodes} />
      {allFrames && nodes.length === 1 && n0.parentId === get().pageId ? <FramePresets node={n0} /> : null}
      <LayoutSection nodes={nodes} />
      {allFrames ? <AutoLayoutSection nodes={nodes} /> : null}
      <LayerSection nodes={nodes} />
      {allText ? <TextSection nodes={nodes} /> : null}
      {n0.type !== 'GROUP' && n0.type !== 'SVG' ? <PaintsSection nodes={nodes} kind="fills" /> : null}
      {n0.type !== 'GROUP' && n0.type !== 'SVG' ? <PaintsSection nodes={nodes} kind="strokes" /> : null}
      <SelectionColors nodes={nodes} />
      <EffectsSection nodes={nodes} />
      {allFrames ? <LayoutGridSection nodes={nodes} /> : null}
      <WebSection nodes={nodes} />
      <ExportSection nodes={nodes} />
    </div>
  );
}

// ---------- page (nothing selected) ----------

function PagePanel() {
  const page = useStore((s) => s.doc.nodes[s.pageId]);
  const styles = useStore((s) => s.doc.styles);
  const color = page?.fills[0]?.color ?? '#F5F5F5';
  return (
    <div className="design-panel">
      <Section title="Page">
        <div className="paint-row">
          <input type="color" value={color.slice(0, 7)} onChange={(e) => setProps([page.id], { fills: [solid(e.target.value.toUpperCase())] })} className="native-color" />
          <span>{color}</span>
        </div>
      </Section>
      <Section title="Local variables">
        <button className="btn full" onClick={() => set({ modal: 'variables' })}>
          Open variables
        </button>
      </Section>
      <Section title="Local styles" actions={<button className="btn ghost small" onClick={() => set({ modal: 'styles' })}>Manage</button>}>
        {styles.length ? (
          styles.map((s) => (
            <div key={s.id} className="style-row">
              <StylePreview style={s} />
              <span>{s.name}</span>
            </div>
          ))
        ) : (
          <div className="empty-note">Styles you create appear here.</div>
        )}
      </Section>
      <Section title="Export">
        <button className="btn full" onClick={() => set({ modal: 'export' })}>
          Export frames…
        </button>
      </Section>
    </div>
  );
}

// ---------- components ----------

function ComponentSection({ nodes }: { nodes: SceneNode[] }) {
  const doc = useStore((s) => s.doc);
  if (nodes.length !== 1) return null;
  const n = nodes[0];
  if (n.type === 'INSTANCE' && n.componentId) {
    const comp = doc.nodes[n.componentId];
    const variants = A.variantOptions(doc, n.componentId);
    const current = comp ? A.parseVariant(comp.name) : {};
    const comps = Object.values(doc.nodes).filter((x) => x.type === 'COMPONENT');
    return (
      <Section
        title="Instance"
        actions={
          <>
            <IconButton small icon={<Target size={13} />} title="Go to main component" onClick={() => A.goToMainComponent(n.id)} />
            <IconButton small icon={<RefreshCw size={13} />} title="Reset all changes" onClick={() => A.resetOverrides([n.id])} />
            <IconButton small icon={<Scissors size={13} />} title="Detach instance (Ctrl+Alt+B)" onClick={A.detachInstance} />
          </>
        }
      >
        <div className="row" style={{ gap: 6 }}>
          <Diamond size={13} color="#9747ff" />
          <Select
            value={n.componentId}
            options={comps.map((c) => ({ value: c.id, label: c.parentId && doc.nodes[c.parentId]?.variantSet ? `${doc.nodes[c.parentId].name} / ${c.name}` : c.name }))}
            onChange={(v) => A.swapInstance(n.id, v)}
            width="100%"
          />
        </div>
        {variants
          ? Object.entries(variants.props).map(([prop, values]) => (
              <div key={prop} className="prop-row">
                <span className="prop-label">{prop}</span>
                <Select value={current[prop] ?? values[0]} options={values.map((v) => ({ value: v, label: v }))} onChange={(v) => A.setInstanceVariant(n.id, prop, v)} width="60%" />
              </div>
            ))
          : null}
        {comp?.componentProps?.map((p) => {
          const val = n.propValues?.[p.id] ?? p.defaultValue;
          return (
            <div key={p.id} className="prop-row">
              <span className="prop-label">{p.name}</span>
              {p.type === 'BOOLEAN' ? (
                <input type="checkbox" checked={!!val} onChange={(e) => setProps([n.id], (x) => (x.propValues = { ...(x.propValues ?? {}), [p.id]: e.target.checked }))} />
              ) : (
                <TextField value={String(val)} onChange={(v) => setProps([n.id], (x) => (x.propValues = { ...(x.propValues ?? {}), [p.id]: v }))} />
              )}
            </div>
          );
        })}
      </Section>
    );
  }
  if (n.type === 'COMPONENT') {
    return (
      <Section
        title="Component"
        actions={
          <IconButton
            small
            icon={<Plus size={14} />}
            title="Add component property"
            onClick={() => {
              const name = prompt('Property name', 'Show icon');
              if (!name) return;
              const type = confirm('Is this a true/false property? (Cancel = text property)') ? 'BOOLEAN' : 'TEXT';
              setProps([n.id], (x) => (x.componentProps = [...(x.componentProps ?? []), { id: uid('cp'), name, type, defaultValue: type === 'BOOLEAN' ? true : 'Text' }]));
            }}
          />
        }
      >
        <div className="row" style={{ gap: 6 }}>
          <Component size={13} color="#9747ff" />
          <span className="grow">{n.name}</span>
        </div>
        <TextField multiline placeholder="Description" value={n.description ?? ''} onChange={(v) => setProps([n.id], { description: v })} />
        {n.componentProps?.map((p) => (
          <div key={p.id} className="prop-row">
            <span className="prop-label">{p.name}</span>
            <span className="muted small">{p.type === 'BOOLEAN' ? 'boolean' : 'text'}</span>
            {p.type === 'BOOLEAN' ? (
              <input type="checkbox" checked={!!p.defaultValue} onChange={(e) => setProps([n.id], (x) => (x.componentProps = x.componentProps!.map((q) => (q.id === p.id ? { ...q, defaultValue: e.target.checked } : q))))} />
            ) : (
              <TextField value={String(p.defaultValue)} onChange={(v) => setProps([n.id], (x) => (x.componentProps = x.componentProps!.map((q) => (q.id === p.id ? { ...q, defaultValue: v } : q))))} />
            )}
            <IconButton small icon={<Minus size={12} />} onClick={() => setProps([n.id], (x) => (x.componentProps = x.componentProps!.filter((q) => q.id !== p.id)))} />
          </div>
        ))}
        {n.componentProps?.length ? <div className="muted small">Link a layer inside this component to a property from that layer's Layer section.</div> : null}
        {n.parentId && doc.nodes[n.parentId]?.variantSet ? (
          <button className="btn full" onClick={() => A.addVariant(n.parentId!)}>
            + Add variant
          </button>
        ) : (
          <button className="btn full" onClick={A.combineAsVariants}>
            Combine as variants
          </button>
        )}
      </Section>
    );
  }
  if (n.variantSet) {
    return (
      <Section title="Component set">
        <button className="btn full" onClick={() => A.addVariant(n.id)}>
          + Add variant
        </button>
      </Section>
    );
  }
  return null;
}

// ---------- alignment ----------

function AlignRow({ nodes }: { nodes: SceneNode[] }) {
  return (
    <div className="align-row">
      <IconButton icon={<AlignStartVertical size={14} />} title="Align left (Alt+A)" onClick={() => A.alignSelection('left')} />
      <IconButton icon={<AlignCenterVertical size={14} />} title="Align horizontal centers (Alt+H)" onClick={() => A.alignSelection('hcenter')} />
      <IconButton icon={<AlignEndVertical size={14} />} title="Align right (Alt+D)" onClick={() => A.alignSelection('right')} />
      <IconButton icon={<AlignStartHorizontal size={14} />} title="Align top (Alt+W)" onClick={() => A.alignSelection('top')} />
      <IconButton icon={<AlignCenterHorizontal size={14} />} title="Align vertical centers (Alt+V)" onClick={() => A.alignSelection('vcenter')} />
      <IconButton icon={<AlignEndHorizontal size={14} />} title="Align bottom (Alt+S)" onClick={() => A.alignSelection('bottom')} />
      <IconButton icon={<AlignHorizontalDistributeCenter size={14} />} title="Distribute horizontally" disabled={nodes.length < 3} onClick={() => A.distributeSelection('h')} />
      <IconButton icon={<AlignVerticalDistributeCenter size={14} />} title="Distribute vertically" disabled={nodes.length < 3} onClick={() => A.distributeSelection('v')} />
      <IconButton icon={<LayoutGrid size={14} />} title="Tidy up" disabled={nodes.length < 2} onClick={A.tidyUp} />
    </div>
  );
}

// ---------- frame presets ----------

const PRESETS: { group: string; items: [string, number, number][] }[] = [
  { group: 'Desktop', items: [['Desktop', 1440, 1024], ['MacBook Air', 1280, 832], ['Desktop HD', 1920, 1080], ['Wireframe', 1440, 1024]] },
  { group: 'Tablet', items: [['iPad mini', 744, 1133], ['iPad Pro 11"', 834, 1194], ['iPad Pro 12.9"', 1024, 1366], ['Surface Pro 8', 1440, 960]] },
  { group: 'Phone', items: [['iPhone 16', 393, 852], ['iPhone 16 Pro Max', 440, 956], ['iPhone SE', 320, 568], ['Android Compact', 412, 917], ['Android Medium', 700, 840]] },
  { group: 'Social', items: [['Instagram post', 1080, 1350], ['Instagram story', 1080, 1920], ['Facebook post', 1200, 630], ['X post', 1200, 675], ['LinkedIn post', 1200, 627], ['YouTube thumbnail', 1280, 720]] },
  { group: 'Paper', items: [['A4', 595, 842], ['Letter', 612, 792]] },
];

function FramePresets({ node }: { node: SceneNode }) {
  const options = PRESETS.flatMap((g) => g.items.map(([name, w, h]) => ({ value: `${name}|${w}|${h}`, label: `${g.group} · ${name} (${w}×${h})` })));
  return (
    <div className="preset-row">
      <Select
        value={'' as string}
        options={[{ value: '', label: 'Frame presets…' }, ...options]}
        onChange={(v) => {
          if (!v) return;
          const [, w, h] = v.split('|');
          setProps([node.id], { width: +w, height: +h, sizingH: 'FIXED', sizingV: 'FIXED' });
        }}
        width="100%"
      />
      <IconButton
        icon={<RotateCw size={13} />}
        title="Swap orientation"
        onClick={() => setProps([node.id], (n) => {
          [n.width, n.height] = [n.height, n.width];
        })}
      />
    </div>
  );
}

// ---------- layout (position, size, constraints) ----------

function LayoutSection({ nodes }: { nodes: SceneNode[] }) {
  const doc = useStore((s) => s.doc);
  useStore((s) => s.layoutVersion);
  const [lockRatio, setLockRatio] = useState(false);
  const [indep, setIndep] = useState(false);
  const n0 = nodes[0];
  const parent = n0.parentId ? doc.nodes[n0.parentId] : undefined;
  const inAuto = !!parent?.layout && parent.layout.mode !== 'NONE' && parent.type !== 'PAGE';
  const flowChildren = inAuto && nodes.every((n) => !n.absolute);
  const x = common(nodes, (n) => Math.round(n.x * 100) / 100);
  const y = common(nodes, (n) => Math.round(n.y * 100) / 100);
  const w = common(nodes, (n) => Math.round((layoutMap.get(n.id)?.w ?? n.width) * 100) / 100);
  const h = common(nodes, (n) => Math.round((layoutMap.get(n.id)?.h ?? n.height) * 100) / 100);
  const rot = common(nodes, (n) => n.rotation);
  const radius = common(nodes, (n) => n.radius);
  const radii = common(nodes, (n) => n.radii ?? null);
  const sizingH = common(nodes, (n) => n.sizingH);
  const sizingV = common(nodes, (n) => n.sizingV);
  const clip = common(nodes, (n) => !!n.clip);
  const hasRadius = nodes.every((n) => ['RECTANGLE', 'FRAME', 'COMPONENT', 'INSTANCE', 'SECTION'].includes(n.type));
  const hasArc = nodes.every((n) => n.type === 'ELLIPSE');
  const hasPoints = nodes.every((n) => n.type === 'POLYGON' || n.type === 'STAR');
  const isFrame = nodes.every((n) => isFrameLike(n));
  const canHug = nodes.every((n) => n.type === 'TEXT' || (isFrameLike(n) && n.layout && n.layout.mode !== 'NONE'));
  const showConstraints = parent && parent.type !== 'PAGE' && parent.type !== 'GROUP' && parent.type !== 'BOOLEAN' && (!inAuto || nodes.every((n) => n.absolute));

  const setSize = (axis: 'w' | 'h', v: number) =>
    setProps(ids(nodes), (n) => {
      const ow = n.width;
      const oh = n.height;
      if (axis === 'w') {
        n.width = Math.max(0.01, v);
        if (lockRatio && ow) n.height = (oh * n.width) / ow;
        if (n.sizingH !== 'FIXED') n.sizingH = 'FIXED';
        if (n.text?.autoResize === 'WIDTH') {
          n.text.autoResize = 'HEIGHT';
          applyAutoResize(n);
          n.sizingH = 'FIXED';
        }
      } else {
        n.height = Math.max(n.type === 'LINE' ? 0 : 0.01, v);
        if (lockRatio && oh) n.width = (ow * n.height) / oh;
        if (n.sizingV !== 'FIXED') n.sizingV = 'FIXED';
        if (n.text && n.text.autoResize !== 'TRUNCATE') {
          n.text.autoResize = 'NONE';
          applyAutoResize(n);
        }
      }
    });

  const sizingOptions = (axis: 'H' | 'V') => {
    const o: { value: Sizing; label: string }[] = [{ value: 'FIXED', label: 'Fixed' }];
    if (canHug) o.push({ value: 'HUG', label: 'Hug' });
    if (inAuto) o.push({ value: 'FILL', label: 'Fill' });
    void axis;
    return o;
  };
  const setSizing = (axis: 'H' | 'V', v: Sizing) =>
    setProps(ids(nodes), (n) => {
      const box = layoutMap.get(n.id);
      if (axis === 'H') {
        n.sizingH = v;
        if (v === 'FIXED' && box) n.width = box.w;
        if (n.text) n.text.autoResize = v === 'HUG' ? 'WIDTH' : n.text.autoResize === 'WIDTH' ? 'HEIGHT' : n.text.autoResize;
      } else {
        n.sizingV = v;
        if (v === 'FIXED' && box) n.height = box.h;
        if (n.text) n.text.autoResize = v === 'HUG' ? (n.sizingH === 'HUG' ? 'WIDTH' : 'HEIGHT') : 'NONE';
      }
    });

  return (
    <Section title={isFrame ? 'Frame' : 'Layout'}>
      {!flowChildren ? (
        <div className="grid2">
          <NumberField label="X" value={x.value} mixed={x.mixed} onChange={(v) => setProps(ids(nodes), { x: v })} />
          <NumberField label="Y" value={y.value} mixed={y.mixed} onChange={(v) => setProps(ids(nodes), { y: v })} />
        </div>
      ) : null}
      <div className="grid2 with-lock">
        <NumberField label="W" value={w.value} mixed={w.mixed} min={0} onChange={(v) => setSize('w', v)} />
        <NumberField label="H" value={h.value} mixed={h.mixed} min={0} onChange={(v) => setSize('h', v)} disabled={nodes.every((n) => n.type === 'LINE')} />
        <IconButton small active={lockRatio} icon={lockRatio ? <Link size={12} /> : <Unlink size={12} />} title="Constrain proportions" onClick={() => setLockRatio(!lockRatio)} />
      </div>
      {(inAuto || canHug) && !nodes.every((n) => n.absolute) ? (
        <div className="grid2">
          <Select title="Horizontal resizing" value={sizingH.value} mixed={sizingH.mixed} options={sizingOptions('H')} onChange={(v) => setSizing('H', v)} />
          <Select title="Vertical resizing" value={sizingV.value} mixed={sizingV.mixed} options={sizingOptions('V')} onChange={(v) => setSizing('V', v)} />
        </div>
      ) : null}
      <MinMax nodes={nodes} />
      <div className="grid2">
        <NumberField icon={<RotateCw size={11} />} value={rot.value} mixed={rot.mixed} suffix="°" onChange={(v) => setProps(ids(nodes), { rotation: ((((v + 180) % 360) + 360) % 360) - 180 })} />
        <div className="row" style={{ gap: 2 }}>
          <IconButton small icon={<FlipHorizontal2 size={13} />} title="Flip horizontal (Shift+H)" onClick={() => A.flip('x')} />
          <IconButton small icon={<FlipVertical2 size={13} />} title="Flip vertical (Shift+V)" onClick={() => A.flip('y')} />
        </div>
      </div>
      {hasRadius ? (
        <>
          <div className="row" style={{ gap: 4 }}>
            <NumberField icon={<span className="radius-icon">◜</span>} value={radius.value} mixed={radius.mixed || !!radii.value} min={0} onChange={(v) => setProps(ids(nodes), { radius: v, radii: null })} />
            <BindButton nodes={nodes} prop="radius" />
            <IconButton small active={indep || !!radii.value} icon={<Maximize2 size={12} />} title="Independent corners" onClick={() => {
              if (radii.value) setProps(ids(nodes), { radii: null });
              else setProps(ids(nodes), (n) => (n.radii = [n.radius, n.radius, n.radius, n.radius]));
              setIndep(!indep);
            }} />
          </div>
          {radii.value && !radii.mixed ? (
            <div className="grid4">
              {['↖', '↗', '↘', '↙'].map((l, i) => (
                <NumberField key={i} label={l} value={radii.value![i]} min={0} onChange={(v) => setProps(ids(nodes), (n) => {
                  const r = [...(n.radii ?? [n.radius, n.radius, n.radius, n.radius])] as [number, number, number, number];
                  r[i] = v;
                  n.radii = r;
                })} />
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      {hasArc ? <ArcControls nodes={nodes} /> : null}
      {hasPoints ? (
        <div className="grid2">
          <NumberField label="Count" value={nodes[0].pointCount ?? 3} min={3} max={60} onChange={(v) => setProps(ids(nodes), { pointCount: Math.round(v) })} />
          {nodes.every((n) => n.type === 'STAR') ? <NumberField label="Ratio" value={Math.round((nodes[0].innerRadius ?? 0.38) * 100)} min={1} max={100} suffix="%" onChange={(v) => setProps(ids(nodes), { innerRadius: v / 100 })} /> : null}
        </div>
      ) : null}
      {isFrame ? (
        <label className="checkbox-row">
          <input type="checkbox" checked={clip.value} onChange={(e) => setProps(ids(nodes), { clip: e.target.checked })} /> Clip content
        </label>
      ) : null}
      {inAuto ? (
        <label className="checkbox-row" title="Ignore auto layout and position freely">
          <input type="checkbox" checked={nodes.every((n) => !!n.absolute)} onChange={(e) => setProps(ids(nodes), { absolute: e.target.checked })} /> Absolute position
        </label>
      ) : null}
      {showConstraints ? <Constraints nodes={nodes} /> : null}
    </Section>
  );
}

function MinMax({ nodes }: { nodes: SceneNode[] }) {
  const [open, setOpen] = useState(nodes.some((n) => n.minW || n.maxW || n.minH || n.maxH));
  if (!open)
    return (
      <button className="link-btn" onClick={() => setOpen(true)}>
        + Min / max size
      </button>
    );
  const field = (key: 'minW' | 'maxW' | 'minH' | 'maxH', label: string) => {
    const v = common(nodes, (n) => n[key] ?? 0);
    return <NumberField label={label} value={v.value} mixed={v.mixed} min={0} onChange={(val) => setProps(ids(nodes), { [key]: val || null } as Partial<SceneNode>)} />;
  };
  return (
    <div className="grid4 minmax">
      {field('minW', 'mW')}
      {field('maxW', 'MW')}
      {field('minH', 'mH')}
      {field('maxH', 'MH')}
    </div>
  );
}

function ArcControls({ nodes }: { nodes: SceneNode[] }) {
  const arc = nodes[0].arc ?? { start: 0, sweep: 360, inner: 0 };
  const setArc = (p: Partial<typeof arc>) => setProps(ids(nodes), (n) => (n.arc = { ...(n.arc ?? { start: 0, sweep: 360, inner: 0 }), ...p }));
  return (
    <div className="grid3" title="Arc: start angle, sweep and inner ratio (for rings and pie shapes)">
      <NumberField icon={<span className="gap-icon" title="Start angle">∠</span>} value={arc.start} suffix="°" onChange={(v) => setArc({ start: v })} />
      <NumberField icon={<span className="gap-icon" title="Sweep">◔</span>} value={Math.round((arc.sweep / 360) * 100)} min={0} max={100} suffix="%" onChange={(v) => setArc({ sweep: (v / 100) * 360 })} />
      <NumberField icon={<span className="gap-icon" title="Inner ratio">◎</span>} value={Math.round(arc.inner * 100)} min={0} max={99} suffix="%" onChange={(v) => setArc({ inner: v / 100 })} />
    </div>
  );
}

function Constraints({ nodes }: { nodes: SceneNode[] }) {
  const h = common(nodes, (n) => n.constraints.h);
  const v = common(nodes, (n) => n.constraints.v);
  const setC = (key: 'h' | 'v', val: string) => setProps(ids(nodes), (n) => (n.constraints = { ...n.constraints, [key]: val } as SceneNode['constraints']));
  return (
    <div className="constraints">
      <div className="constraint-box">
        <div className={`c-line top${v.value === 'TOP' || v.value === 'TOP_BOTTOM' ? ' on' : ''}`} onClick={() => setC('v', v.value === 'TOP' ? 'TOP_BOTTOM' : 'TOP')} />
        <div className={`c-line bottom${v.value === 'BOTTOM' || v.value === 'TOP_BOTTOM' ? ' on' : ''}`} onClick={() => setC('v', v.value === 'BOTTOM' ? 'TOP_BOTTOM' : 'BOTTOM')} />
        <div className={`c-line left${h.value === 'LEFT' || h.value === 'LEFT_RIGHT' ? ' on' : ''}`} onClick={() => setC('h', h.value === 'LEFT' ? 'LEFT_RIGHT' : 'LEFT')} />
        <div className={`c-line right${h.value === 'RIGHT' || h.value === 'LEFT_RIGHT' ? ' on' : ''}`} onClick={() => setC('h', h.value === 'RIGHT' ? 'LEFT_RIGHT' : 'RIGHT')} />
        <div className={`c-center${h.value === 'CENTER' || v.value === 'CENTER' ? ' on' : ''}`} onClick={() => { setC('h', 'CENTER'); setC('v', 'CENTER'); }} />
      </div>
      <div className="constraint-selects">
        <Select
          value={h.value}
          mixed={h.mixed}
          options={[
            { value: 'LEFT', label: 'Left' },
            { value: 'RIGHT', label: 'Right' },
            { value: 'LEFT_RIGHT', label: 'Left & Right' },
            { value: 'CENTER', label: 'Center' },
            { value: 'SCALE', label: 'Scale' },
          ]}
          onChange={(val) => setC('h', val)}
        />
        <Select
          value={v.value}
          mixed={v.mixed}
          options={[
            { value: 'TOP', label: 'Top' },
            { value: 'BOTTOM', label: 'Bottom' },
            { value: 'TOP_BOTTOM', label: 'Top & Bottom' },
            { value: 'CENTER', label: 'Center' },
            { value: 'SCALE', label: 'Scale' },
          ]}
          onChange={(val) => setC('v', val)}
        />
      </div>
    </div>
  );
}

// ---------- auto layout ----------

function AutoLayoutSection({ nodes }: { nodes: SceneNode[] }) {
  const layout = common(nodes, (n) => n.layout ?? defaultLayout('NONE'));
  const L = layout.value;
  const active = !layout.mixed && L.mode !== 'NONE';
  const [padMode, setPadMode] = useState<'hv' | 'all'>(L.padding[0] === L.padding[2] && L.padding[1] === L.padding[3] ? 'hv' : 'all');
  const setL = (p: Partial<typeof L>) => setProps(ids(nodes), (n) => (n.layout = { ...(n.layout ?? defaultLayout('NONE')), ...p }));
  if (!active)
    return (
      <Section title="Auto layout" actions={<IconButton small icon={<Plus size={14} />} title="Add auto layout (Shift+A)" onClick={() => {
        if (nodes.length === 1) A.addAutoLayout();
        else setL({ mode: 'VERTICAL' });
      }} />} />
    );
  const mainOpts: typeof L.alignMain[] = ['start', 'center', 'end'];
  const crossOpts: typeof L.alignCross[] = ['start', 'center', 'end'];
  const horizontal = L.mode === 'HORIZONTAL';
  return (
    <Section title="Auto layout" actions={<IconButton small icon={<Minus size={14} />} title="Remove auto layout (Alt+Shift+A)" onClick={() => A.removeAutoLayout(ids(nodes))} />}>
      <div className="row" style={{ gap: 6 }}>
        <Segmented
          value={L.mode === 'HORIZONTAL' && L.wrap ? ('WRAP' as const) : (L.mode as 'VERTICAL' | 'HORIZONTAL' | 'GRID')}
          options={[
            { value: 'VERTICAL', icon: <ArrowDown size={13} />, title: 'Vertical layout' },
            { value: 'HORIZONTAL', icon: <ArrowRight size={13} />, title: 'Horizontal layout' },
            { value: 'WRAP', icon: <WrapText size={13} />, title: 'Wrap' },
            { value: 'GRID', icon: <Grid2x2 size={13} />, title: 'Grid' },
          ]}
          onChange={(m) => (m === 'WRAP' ? setL({ mode: 'HORIZONTAL', wrap: true }) : setL({ mode: m, wrap: false }))}
        />
      </div>
      <div className="al-body">
        <div className="al-grid" title="Alignment">
          {crossOpts.map((c) =>
            mainOpts.map((m) => {
              const row = horizontal ? c : m;
              const col = horizontal ? m : c;
              const on = (L.alignMain === m || (L.alignMain === 'space-between' && m === 'start')) && L.alignCross === c;
              return <button key={`${row}-${col}`} className={`al-dot${on ? ' on' : ''}`} style={{ gridRow: ['start', 'center', 'end'].indexOf(row) + 1, gridColumn: ['start', 'center', 'end'].indexOf(col) + 1 }} onClick={() => setL({ alignMain: L.alignMain === 'space-between' ? 'space-between' : m, alignCross: c })} />;
            }),
          )}
        </div>
        <div className="al-fields">
          {L.mode === 'GRID' ? (
            <div className="grid2">
              <NumberField label="Cols" value={L.gridCols} min={1} onChange={(v) => setL({ gridCols: Math.round(v) })} />
              <NumberField label="Rows" value={L.gridRows} min={1} onChange={(v) => setL({ gridRows: Math.round(v) })} />
            </div>
          ) : null}
          <div className="row" style={{ gap: 4 }}>
            {L.alignMain === 'space-between' && L.autoGap ? (
              <span className="auto-gap">Auto</span>
            ) : (
              <NumberField icon={<span className="gap-icon">{horizontal ? '⇿' : '⇕'}</span>} value={L.gap} title="Gap between items" onChange={(v) => setL({ gap: v })} />
            )}
            <BindButton nodes={nodes} prop="gap" />
            {L.mode !== 'GRID' ? (
              <IconButton small active={L.alignMain === 'space-between'} icon={<span style={{ fontSize: 10 }}>↔</span>} title="Auto gap (space between)" onClick={() => setL(L.alignMain === 'space-between' ? { alignMain: 'start', autoGap: false } : { alignMain: 'space-between', autoGap: true })} />
            ) : null}
          </div>
          {L.wrap || L.mode === 'GRID' ? <NumberField icon={<span className="gap-icon">⇕</span>} value={L.rowGap} title="Row gap" onChange={(v) => setL({ rowGap: v })} /> : null}
        </div>
      </div>
      {padMode === 'hv' ? (
        <div className="grid2 with-lock">
          <NumberField icon={<span className="gap-icon">⇹</span>} title="Horizontal padding" value={L.padding[1]} onChange={(v) => setL({ padding: [L.padding[0], v, L.padding[2], v] })} />
          <NumberField icon={<span className="gap-icon">⤒</span>} title="Vertical padding" value={L.padding[0]} onChange={(v) => setL({ padding: [v, L.padding[1], v, L.padding[3]] })} />
          <IconButton small icon={<Square size={11} />} title="Individual padding" onClick={() => setPadMode('all')} />
        </div>
      ) : (
        <div className="grid4 with-lock">
          {['T', 'R', 'B', 'L'].map((l, i) => (
            <NumberField key={l} label={l} value={L.padding[i]} onChange={(v) => {
              const p = [...L.padding] as typeof L.padding;
              p[i] = v;
              setL({ padding: p });
            }} />
          ))}
          <IconButton small icon={<Square size={11} />} title="Horizontal & vertical padding" onClick={() => setPadMode('hv')} />
        </div>
      )}
      <div className="row between" style={{ marginTop: 4 }}>
        <BindButton nodes={nodes} prop="padding" />
        {L.mode !== 'GRID' ? (
          <Select
            title="Align text baseline"
            value={L.alignCross === 'baseline' ? 'baseline' : L.alignCross === 'stretch' ? 'stretch' : 'normal'}
            options={[
              { value: 'normal', label: 'Cross-axis: normal' },
              { value: 'stretch', label: 'Cross-axis: stretch' },
              { value: 'baseline', label: 'Cross-axis: baseline' },
            ]}
            onChange={(v) => setL({ alignCross: v === 'normal' ? 'start' : (v as 'stretch' | 'baseline') })}
            width="60%"
          />
        ) : null}
        <label className="checkbox-row" title="Canvas stacking: first item on top">
          <input type="checkbox" checked={L.reverseZ} onChange={(e) => setL({ reverseZ: e.target.checked })} /> First on top
        </label>
      </div>
    </Section>
  );
}

// ---------- layer ----------

function LayerSection({ nodes }: { nodes: SceneNode[] }) {
  const opacity = common(nodes, (n) => n.opacity);
  const blend = common(nodes, (n) => n.blendMode);
  const collections = useStore((s) => s.doc.collections);
  const doc = useStore((s) => s.doc);
  const n0 = nodes[0];
  // component properties available to layers inside a component
  let comp: SceneNode | undefined;
  for (let p = n0.parentId ? doc.nodes[n0.parentId] : undefined; p; p = p.parentId ? doc.nodes[p.parentId] : undefined) {
    if (p.type === 'COMPONENT') {
      comp = p;
      break;
    }
  }
  const props = comp?.componentProps ?? [];
  return (
    <Section title="Layer">
      <div className="grid2 with-lock">
        <Select
          value={blend.value}
          mixed={blend.mixed}
          options={['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'].map((m) => ({ value: m as SceneNode['blendMode'], label: m === 'normal' ? 'Pass through' : m }))}
          onChange={(v) => setProps(ids(nodes), { blendMode: v })}
        />
        <NumberField icon={<span className="gap-icon">◐</span>} value={Math.round(opacity.value * 100)} mixed={opacity.mixed} min={0} max={100} suffix="%" onChange={(v) => setProps(ids(nodes), { opacity: v / 100 })} />
        <BindButton nodes={nodes} prop="opacity" />
      </div>
      {collections.filter((c) => c.modes.length > 1).map((c) => (
        <div key={c.id} className="prop-row">
          <span className="prop-label">{c.name} mode</span>
          <Select
            value={n0.modes?.[c.id] ?? ''}
            options={[{ value: '', label: 'Auto (inherit)' }, ...c.modes.map((m) => ({ value: m.id, label: m.name }))]}
            onChange={(v) => setProps(ids(nodes), (n) => {
              const m = { ...(n.modes ?? {}) };
              if (v) m[c.id] = v;
              else delete m[c.id];
              n.modes = Object.keys(m).length ? m : undefined;
            })}
            width="55%"
          />
        </div>
      ))}
      <div className="row" style={{ gap: 6 }}>
        <BindButton nodes={nodes} prop="visible" />
        <span className="muted small">Visibility variable</span>
      </div>
      {props.length ? (
        <div className="prop-row">
          <span className="prop-label">Visible when</span>
          <Select
            value={n0.propRefs?.visible ?? ''}
            options={[{ value: '', label: 'Always' }, ...props.filter((p) => p.type === 'BOOLEAN').map((p) => ({ value: p.id, label: p.name }))]}
            onChange={(v) => setProps(ids(nodes), (n) => (n.propRefs = { ...(n.propRefs ?? {}), visible: v || undefined }))}
            width="55%"
          />
        </div>
      ) : null}
      {props.length && nodes.every((n) => n.type === 'TEXT') ? (
        <div className="prop-row">
          <span className="prop-label">Text from</span>
          <Select
            value={n0.propRefs?.characters ?? ''}
            options={[{ value: '', label: 'Layer text' }, ...props.filter((p) => p.type === 'TEXT').map((p) => ({ value: p.id, label: p.name }))]}
            onChange={(v) => setProps(ids(nodes), (n) => (n.propRefs = { ...(n.propRefs ?? {}), characters: v || undefined }))}
            width="55%"
          />
        </div>
      ) : null}
      {n0.isMask ? (
        <button className="btn ghost small" onClick={() => setProps(ids(nodes), { isMask: false })}>
          Release mask
        </button>
      ) : null}
    </Section>
  );
}

// ---------- text ----------

function TextSection({ nodes }: { nodes: SceneNode[] }) {
  const t = (fn: (x: TextData) => unknown) => common(nodes, (n) => fn(n.text!));
  const family = t((x) => x.fontFamily);
  const weight = t((x) => x.fontWeight);
  const size = t((x) => x.fontSize);
  const lh = t((x) => x.lineHeight);
  const ls = t((x) => x.letterSpacing);
  const ps = t((x) => x.paragraphSpacing);
  const align = t((x) => x.align);
  const valign = t((x) => x.valign);
  const auto = t((x) => x.autoResize);
  const italic = t((x) => x.italic);
  const deco = t((x) => x.decoration);
  const tcase = t((x) => x.textCase);
  const list = t((x) => x.listType);
  const styles = useStore((s) => s.doc.styles).filter((x) => x.type === 'TEXT');
  const styleRef = common(nodes, (n) => n.styleRefs?.text);
  const [localFonts, setLocalFonts] = useState<string[]>([]);
  const [fontQuery, setFontQuery] = useState('');
  const [fontOpen, setFontOpen] = useState(false);
  const allFonts = useMemo(() => [...GOOGLE_FONTS, ...SYSTEM_FONTS, ...localFonts], [localFonts]);
  const filteredFonts = allFonts.filter((f) => f.toLowerCase().includes(fontQuery.toLowerCase())).slice(0, 80);
  useEffect(() => {
    if (fontOpen) filteredFonts.slice(0, 20).forEach((f) => ensureFont(f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontOpen, fontQuery]);
  const st = (p: Partial<TextData>) => setText(ids(nodes), p);
  return (
    <Section
      title="Text"
      actions={
        <Select
          value={styleRef.value ?? ''}
          options={[{ value: '', label: styleRef.value ? 'Detach style' : 'Text styles…' }, ...styles.map((s) => ({ value: s.id, label: s.name })), { value: '__new', label: '+ Create text style' }]}
          onChange={(v) => {
            if (v === '__new') {
              const name = prompt('Text style name', 'Heading/H1');
              if (name) A.createStyle('TEXT', nodes[0].id, name);
            } else if (v) A.applyStyle(ids(nodes), v);
            else A.detachStyle(ids(nodes), 'text');
          }}
          width={110}
        />
      }
    >
      <div className="font-picker">
        <input
          className="text-field"
          value={fontOpen ? fontQuery : family.mixed ? 'Mixed' : String(family.value)}
          onFocus={() => {
            setFontOpen(true);
            setFontQuery('');
          }}
          onBlur={() => setTimeout(() => setFontOpen(false), 150)}
          onChange={(e) => setFontQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && filteredFonts[0]) {
              st({ fontFamily: filteredFonts[0] });
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        {fontOpen ? (
          <div className="font-list">
            {filteredFonts.map((f) => (
              <button key={f} className="menu-item" style={{ fontFamily: `'${f}'` }} onMouseDown={() => st({ fontFamily: f })}>
                {f}
              </button>
            ))}
            {!localFonts.length && 'queryLocalFonts' in window ? (
              <button className="menu-item muted" onMouseDown={async () => setLocalFonts(await queryLocalFonts())}>
                + Load fonts installed on this computer
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="grid2">
        <Select value={weight.value as number} mixed={weight.mixed} options={WEIGHTS.map(([w, l]) => ({ value: w, label: l }))} onChange={(v) => st({ fontWeight: v })} />
        <div className="row" style={{ gap: 4 }}>
          <NumberField value={size.value as number} mixed={size.mixed} min={1} onChange={(v) => st({ fontSize: v })} />
          <BindButton nodes={nodes} prop="fontSize" />
        </div>
      </div>
      <div className="grid3">
        <NumberField
          label="LH"
          title="Line height (type 'auto', a px value, or a % like 150%)"
          value={(lh.value as TextData['lineHeight']).unit === 'AUTO' ? 0 : (lh.value as TextData['lineHeight']).value}
          mixed={lh.mixed}
          suffix={(lh.value as TextData['lineHeight']).unit === 'PERCENT' ? '%' : (lh.value as TextData['lineHeight']).unit === 'AUTO' ? 'auto' : ''}
          onChange={(v) => st({ lineHeight: v <= 0 ? { value: 0, unit: 'AUTO' } : { value: v, unit: (lh.value as TextData['lineHeight']).unit === 'PERCENT' ? 'PERCENT' : 'PX' } })}
        />
        <NumberField label="LS" title="Letter spacing (%)" value={(ls.value as TextData['letterSpacing']).value} mixed={ls.mixed} suffix={(ls.value as TextData['letterSpacing']).unit === 'PX' ? 'px' : '%'} onChange={(v) => st({ letterSpacing: { value: v, unit: (ls.value as TextData['letterSpacing']).unit } })} />
        <NumberField label="PS" title="Paragraph spacing" value={ps.value as number} mixed={ps.mixed} min={0} onChange={(v) => st({ paragraphSpacing: v })} />
      </div>
      <div className="row" style={{ gap: 4 }}>
        <Select
          value={(lh.value as TextData['lineHeight']).unit}
          options={[
            { value: 'AUTO', label: 'LH auto' },
            { value: 'PX', label: 'LH px' },
            { value: 'PERCENT', label: 'LH %' },
          ]}
          onChange={(u) => st({ lineHeight: { value: u === 'AUTO' ? 0 : u === 'PERCENT' ? 120 : Math.round((size.value as number) * 1.2), unit: u } })}
          width="50%"
        />
        <Select
          value={(ls.value as TextData['letterSpacing']).unit}
          options={[
            { value: 'PERCENT', label: 'LS %' },
            { value: 'PX', label: 'LS px' },
          ]}
          onChange={(u) => st({ letterSpacing: { value: 0, unit: u } })}
          width="50%"
        />
      </div>
      <div className="row between">
        <Segmented
          value={align.mixed ? null : (align.value as TextData['align'])}
          options={[
            { value: 'left', icon: <AlignLeft size={13} />, title: 'Align left' },
            { value: 'center', icon: <AlignCenter size={13} />, title: 'Align center' },
            { value: 'right', icon: <AlignRight size={13} />, title: 'Align right' },
            { value: 'justify', icon: <AlignJustify size={13} />, title: 'Justify' },
          ]}
          onChange={(v) => st({ align: v })}
        />
        <Segmented
          value={valign.mixed ? null : (valign.value as TextData['valign'])}
          options={[
            { value: 'top', icon: <AlignStartHorizontal size={13} />, title: 'Align top' },
            { value: 'middle', icon: <AlignCenterHorizontal size={13} />, title: 'Align middle' },
            { value: 'bottom', icon: <AlignEndHorizontal size={13} />, title: 'Align bottom' },
          ]}
          onChange={(v) => st({ valign: v })}
        />
      </div>
      <div className="row between">
        <div className="segmented">
          <button className={italic.value ? 'active' : ''} title="Italic" onClick={() => st({ italic: !italic.value })}>
            <Italic size={13} />
          </button>
          <button className={deco.value === 'underline' ? 'active' : ''} title="Underline" onClick={() => st({ decoration: deco.value === 'underline' ? 'none' : 'underline' })}>
            <Underline size={13} />
          </button>
          <button className={deco.value === 'line-through' ? 'active' : ''} title="Strikethrough" onClick={() => st({ decoration: deco.value === 'line-through' ? 'none' : 'line-through' })}>
            <Strikethrough size={13} />
          </button>
          <button className={list.value === 'bullet' ? 'active' : ''} title="Bulleted list" onClick={() => st({ listType: list.value === 'bullet' ? 'none' : 'bullet' })}>
            <List size={13} />
          </button>
          <button className={list.value === 'number' ? 'active' : ''} title="Numbered list" onClick={() => st({ listType: list.value === 'number' ? 'none' : 'number' })}>
            <ListOrdered size={13} />
          </button>
        </div>
        <Select
          value={tcase.value as TextData['textCase']}
          options={[
            { value: 'none', label: 'Aa as typed' },
            { value: 'uppercase', label: 'AA upper' },
            { value: 'lowercase', label: 'aa lower' },
            { value: 'capitalize', label: 'Aa title' },
          ]}
          onChange={(v) => st({ textCase: v })}
          width={96}
        />
      </div>
      <div className="row" style={{ gap: 6 }}>
        <Select
          title="Resizing"
          value={auto.value as TextData['autoResize']}
          mixed={auto.mixed}
          options={[
            { value: 'WIDTH', label: 'Auto width' },
            { value: 'HEIGHT', label: 'Auto height' },
            { value: 'NONE', label: 'Fixed size' },
            { value: 'TRUNCATE', label: 'Truncate text' },
          ]}
          onChange={(v) => st({ autoResize: v })}
          width="60%"
        />
        {auto.value === 'TRUNCATE' ? <NumberField label="Lines" value={nodes[0].text!.maxLines} min={1} onChange={(v) => st({ maxLines: Math.round(v) })} width="40%" /> : null}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <BindButton nodes={nodes} prop="characters" />
        <span className="muted small">Text content variable</span>
      </div>
    </Section>
  );
}

// ---------- web / HTML ----------

const TAGS = ['auto', 'div', 'section', 'header', 'nav', 'main', 'footer', 'article', 'aside', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'a', 'button', 'img', 'ul', 'li', 'form', 'label', 'input', 'figure'];

function WebSection({ nodes }: { nodes: SceneNode[] }) {
  const tag = common(nodes, (n) => n.htmlTag ?? 'auto');
  const link = common(nodes, (n) => n.link ?? '');
  const cls = common(nodes, (n) => n.htmlClass ?? '');
  const alt = common(nodes, (n) => n.altText ?? '');
  const overflow = common(nodes, (n) => n.overflow ?? 'NONE');
  const fixed = common(nodes, (n) => !!n.fixedOnScroll);
  const isFrame = nodes.every((n) => isFrameLike(n));
  return (
    <Section title="Web (HTML export)" collapsible defaultOpen={false}>
      <div className="prop-row">
        <span className="prop-label">HTML tag</span>
        <Select value={tag.value} mixed={tag.mixed} options={TAGS.map((t) => ({ value: t, label: t === 'auto' ? 'Auto' : `<${t}>` }))} onChange={(v) => setProps(ids(nodes), { htmlTag: v === 'auto' ? undefined : v })} width="55%" />
      </div>
      <div className="prop-row">
        <span className="prop-label">Link URL</span>
        <TextField value={link.mixed ? '' : link.value} placeholder="https://… or page.html" onChange={(v) => setProps(ids(nodes), { link: v || undefined })} />
      </div>
      <div className="prop-row">
        <span className="prop-label">CSS class</span>
        <TextField value={cls.mixed ? '' : cls.value} placeholder="optional" onChange={(v) => setProps(ids(nodes), { htmlClass: v || undefined })} />
      </div>
      {nodes.some((n) => n.fills.some((f) => f.type === 'IMAGE')) ? (
        <div className="prop-row">
          <span className="prop-label">Alt text</span>
          <TextField value={alt.mixed ? '' : alt.value} placeholder="Describe the image" onChange={(v) => setProps(ids(nodes), { altText: v || undefined })} />
        </div>
      ) : null}
      {isFrame ? (
        <div className="prop-row">
          <span className="prop-label">Overflow scroll</span>
          <Select
            value={overflow.value}
            mixed={overflow.mixed}
            options={[
              { value: 'NONE', label: 'No scrolling' },
              { value: 'VERTICAL', label: 'Vertical' },
              { value: 'HORIZONTAL', label: 'Horizontal' },
              { value: 'BOTH', label: 'Both' },
            ]}
            onChange={(v) => setProps(ids(nodes), { overflow: v })}
            width="55%"
          />
        </div>
      ) : null}
      <label className="checkbox-row" title="Stays in place when the page scrolls (sticky header)">
        <input type="checkbox" checked={fixed.value} onChange={(e) => setProps(ids(nodes), { fixedOnScroll: e.target.checked })} /> Fix position when scrolling
      </label>
    </Section>
  );
}
