import { useRef, useState } from 'react';
import { Eye, EyeOff, Minus, Plus, Grip, Upload } from 'lucide-react';
import type { ImageFilters, Paint, PaintType, SceneNode } from '../../types';
import { get, useStore, update } from '../../store/store';
import { setProps, createStyle, applyStyle, detachStyle, fileToDataUrl, storeImage, updateStyle } from '../../store/actions';
import { rgba, solid, uid } from '../../doc/model';
import { ColorPicker, HexInput, IconButton, NumberField, Popover, Section, Select, Swatch } from '../controls';
import { BindButton, common, docColors, ids } from './common';
import { paintToCssImage } from '../../render/style';
import { StylePreview } from '../LeftPanel';

export function paintCss(p: Paint): string {
  const images = get().doc.images;
  if (p.type === 'SOLID') return rgba(p.color ?? '#000', p.opacity);
  return paintToCssImage(p, { doc: get().doc, mode: 'editor', imageUrl: (i) => images[i] ?? '' }) ?? 'transparent';
}

const PAINT_TYPES: { value: PaintType; label: string }[] = [
  { value: 'SOLID', label: 'Solid' },
  { value: 'GRADIENT_LINEAR', label: 'Linear' },
  { value: 'GRADIENT_RADIAL', label: 'Radial' },
  { value: 'GRADIENT_ANGULAR', label: 'Angular' },
  { value: 'GRADIENT_DIAMOND', label: 'Diamond' },
  { value: 'IMAGE', label: 'Image' },
];

function convertPaint(p: Paint, type: PaintType): Paint {
  if (type === p.type) return p;
  const base = p.type === 'SOLID' ? p.color ?? '#D9D9D9' : p.stops?.[0]?.color ?? '#D9D9D9';
  if (type === 'SOLID') return { id: p.id, type, visible: p.visible, opacity: 1, color: base };
  if (type === 'IMAGE') return { id: p.id, type, visible: p.visible, opacity: 1, scaleMode: 'FILL', imageId: p.imageId };
  return {
    id: p.id,
    type,
    visible: p.visible,
    opacity: 1,
    angle: type === 'GRADIENT_LINEAR' ? 180 : 0,
    stops: p.stops ?? [
      { pos: 0, color: base, opacity: 1 },
      { pos: 1, color: base, opacity: 0 },
    ],
  };
}

export function PaintsSection({ nodes, kind }: { nodes: SceneNode[]; kind: 'fills' | 'strokes' }) {
  const paints = common(nodes, (n) => n[kind]);
  const styles = useStore((s) => s.doc.styles).filter((x) => x.type === 'FILL');
  const styleId = kind === 'fills' ? common(nodes, (n) => n.styleRefs?.fill) : { value: undefined, mixed: false };
  const style = styleId.value ? styles.find((s) => s.id === styleId.value) : undefined;
  const [stylePicker, setStylePicker] = useState(false);
  const styleBtn = useRef<HTMLButtonElement>(null);
  const list = paints.mixed ? [] : paints.value;
  const setPaints = (fn: (p: Paint[]) => Paint[]) =>
    setProps(ids(nodes), (n) => {
      n[kind] = fn(JSON.parse(JSON.stringify(n[kind])));
    });
  const add = () =>
    setProps(ids(nodes), (n) => {
      if (kind === 'strokes' && !n.strokes.length && !n.strokeWeight) n.strokeWeight = 1;
      n[kind] = [...n[kind], solid(kind === 'fills' ? (n[kind].length ? '#D9D9D9' : n.type === 'TEXT' ? '#000000' : '#D9D9D9') : '#000000')];
    });
  const title = kind === 'fills' ? 'Fill' : 'Stroke';
  return (
    <Section
      title={title}
      actions={
        <>
          {kind === 'fills' ? (
            <button ref={styleBtn} className="icon-btn small" title="Styles" onClick={() => setStylePicker(true)}>
              <Grip size={13} />
            </button>
          ) : null}
          <IconButton small icon={<Plus size={14} />} title={`Add ${title.toLowerCase()}`} onClick={add} />
        </>
      }
    >
      {paints.mixed ? (
        <div className="row between">
          <span className="muted">Click + to replace mixed {kind}</span>
          <button className="btn ghost small" onClick={() => setProps(ids(nodes), { [kind]: JSON.parse(JSON.stringify(nodes[0][kind])) } as Partial<SceneNode>)}>
            Use first
          </button>
        </div>
      ) : null}
      {style ? (
        <div className="style-applied">
          <StylePreview style={style} />
          <span className="grow">{style.name}</span>
          <button className="btn ghost small" title="Detach style" onClick={() => detachStyle(ids(nodes), 'fill')}>
            Detach
          </button>
        </div>
      ) : (
        [...list]
          .map((p, i) => ({ p, i }))
          .reverse()
          .map(({ p, i }) => (
            <PaintRow
              key={p.id}
              paint={p}
              nodes={nodes}
              bindKey={kind === 'fills' && i === list.findIndex((q) => q.type === 'SOLID') ? 'fill' : kind === 'strokes' && i === 0 ? 'stroke' : undefined}
              onChange={(np) => setPaints((ps) => ps.map((q, j) => (j === i ? np : q)))}
              onRemove={() => setPaints((ps) => ps.filter((_, j) => j !== i))}
            />
          ))
      )}
      {kind === 'strokes' && list.length ? <StrokeSettings nodes={nodes} /> : null}
      {stylePicker ? (
        <Popover anchor={styleBtn.current} onClose={() => setStylePicker(false)} width={240}>
          <div className="popover-title">Color styles</div>
          {styles.map((s) => (
            <div key={s.id} className="style-row" onClick={() => { applyStyle(ids(nodes), s.id); setStylePicker(false); }}>
              <StylePreview style={s} />
              <span className="grow">{s.name}</span>
              <button className="btn ghost small" title="Update style from selection" onClick={(e) => { e.stopPropagation(); updateStyle(s.id, { fills: JSON.parse(JSON.stringify(nodes[0].fills)) }); }}>
                Update
              </button>
            </div>
          ))}
          {!styles.length ? <div className="empty-note">No color styles yet.</div> : null}
          <button
            className="btn primary full"
            onClick={() => {
              const name = prompt('Style name', 'Color/Primary');
              if (name) createStyle('FILL', nodes[0].id, name);
              setStylePicker(false);
            }}
          >
            + Create style from selection
          </button>
        </Popover>
      ) : null}
    </Section>
  );
}

function PaintRow({ paint, nodes, onChange, onRemove, bindKey }: { paint: Paint; nodes: SceneNode[]; onChange: (p: Paint) => void; onRemove: () => void; bindKey?: 'fill' | 'stroke' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const bound = bindKey && nodes[0].bindings?.[bindKey];
  return (
    <div className={`paint-row${paint.visible ? '' : ' off'}`}>
      <Swatch css={paintCss(paint)} onClick={(e) => { ref.current = e.currentTarget; setOpen(true); }} />
      {bound ? (
        <BindButton nodes={nodes} prop={bindKey!} />
      ) : paint.type === 'SOLID' ? (
        <>
          <HexInput value={paint.color ?? '#000000'} onChange={(hex) => onChange({ ...paint, color: hex })} />
          <NumberField value={Math.round(paint.opacity * 100)} min={0} max={100} suffix="%" width={58} onChange={(v, live) => {
            void live;
            onChange({ ...paint, opacity: v / 100 });
          }} />
          {bindKey ? <BindButton nodes={nodes} prop={bindKey} /> : null}
        </>
      ) : (
        <span className="paint-label" onClick={() => setOpen(true)}>
          {PAINT_TYPES.find((t) => t.value === paint.type)?.label}
        </span>
      )}
      <span className="grow" />
      <IconButton small icon={paint.visible ? <Eye size={13} /> : <EyeOff size={13} />} title={paint.visible ? 'Hide' : 'Show'} onClick={() => onChange({ ...paint, visible: !paint.visible })} />
      <IconButton small icon={<Minus size={13} />} title="Remove" onClick={onRemove} />
      {open ? (
        <Popover anchor={ref.current} onClose={() => setOpen(false)} width={260}>
          <PaintEditor paint={paint} onChange={onChange} />
        </Popover>
      ) : null}
    </div>
  );
}

export function PaintEditor({ paint, onChange }: { paint: Paint; onChange: (p: Paint) => void }) {
  const [stop, setStop] = useState(0);
  return (
    <div className="paint-editor">
      <div className="row" style={{ gap: 6, marginBottom: 8 }}>
        <Select value={paint.type} options={PAINT_TYPES} onChange={(t) => onChange(convertPaint(paint, t))} width="60%" />
        <Select
          value={paint.blendMode ?? 'normal'}
          options={['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'].map((m) => ({ value: m as Paint['blendMode'] & string, label: m }))}
          onChange={(m) => onChange({ ...paint, blendMode: m === 'normal' ? undefined : m })}
          width="40%"
        />
      </div>
      {paint.type === 'SOLID' ? (
        <ColorPicker color={paint.color ?? '#000000'} opacity={paint.opacity} docColors={docColors()} onChange={(hex, a) => onChange({ ...paint, color: hex, opacity: a })} />
      ) : paint.type === 'IMAGE' ? (
        <ImageEditor paint={paint} onChange={onChange} />
      ) : (
        <GradientEditor paint={paint} onChange={onChange} stop={stop} setStop={setStop} />
      )}
    </div>
  );
}

function GradientEditor({ paint, onChange, stop, setStop }: { paint: Paint; onChange: (p: Paint) => void; stop: number; setStop: (i: number) => void }) {
  const stops = paint.stops ?? [];
  const barRef = useRef<HTMLDivElement>(null);
  const cur = stops[Math.min(stop, stops.length - 1)];
  const css = `linear-gradient(90deg, ${stops
    .slice()
    .sort((a, b) => a.pos - b.pos)
    .map((s) => `${rgba(s.color, s.opacity)} ${s.pos * 100}%`)
    .join(', ')})`;
  const setStops = (ns: typeof stops) => onChange({ ...paint, stops: ns });
  const dragStop = (e: React.PointerEvent, i: number) => {
    e.stopPropagation();
    setStop(i);
    const r = barRef.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const pos = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      setStops(stops.map((s, j) => (j === i ? { ...s, pos: Math.round(pos * 1000) / 1000 } : s)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div>
      <div
        className="gradient-bar"
        ref={barRef}
        style={{ backgroundImage: `${css}, var(--checker)` }}
        onPointerDown={(e) => {
          // click on the bar adds a stop
          const r = barRef.current!.getBoundingClientRect();
          const pos = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
          const ns = [...stops, { pos, color: cur?.color ?? '#888888', opacity: 1 }];
          setStops(ns);
          setStop(ns.length - 1);
        }}
      >
        {stops.map((s, i) => (
          <div key={i} className={`gradient-stop${i === stop ? ' active' : ''}`} style={{ left: `${s.pos * 100}%`, background: s.color }} onPointerDown={(e) => dragStop(e, i)} />
        ))}
      </div>
      <div className="row" style={{ gap: 6, margin: '8px 0' }}>
        {paint.type === 'GRADIENT_LINEAR' || paint.type === 'GRADIENT_ANGULAR' ? (
          <NumberField label="∠" value={paint.angle ?? 0} suffix="°" onChange={(v) => onChange({ ...paint, angle: ((v % 360) + 360) % 360 })} width={80} />
        ) : null}
        <NumberField label="Pos" value={Math.round((cur?.pos ?? 0) * 100)} min={0} max={100} suffix="%" width={86} onChange={(v) => setStops(stops.map((s, j) => (j === stop ? { ...s, pos: v / 100 } : s)))} />
        <button className="btn ghost small" disabled={stops.length <= 2} onClick={() => { setStops(stops.filter((_, j) => j !== stop)); setStop(0); }}>
          Remove stop
        </button>
      </div>
      {cur ? <ColorPicker color={cur.color} opacity={cur.opacity} docColors={docColors()} onChange={(hex, a) => setStops(stops.map((s, j) => (j === stop ? { ...s, color: hex, opacity: a } : s)))} /> : null}
      <NumberField label="Opacity" value={Math.round(paint.opacity * 100)} min={0} max={100} suffix="%" onChange={(v) => onChange({ ...paint, opacity: v / 100 })} />
    </div>
  );
}

const FILTERS: (keyof ImageFilters)[] = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows'];

function ImageEditor({ paint, onChange }: { paint: Paint; onChange: (p: Paint) => void }) {
  const url = useStore((s) => (paint.imageId ? s.doc.images[paint.imageId] : undefined));
  const filters: ImageFilters = paint.filters ?? { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 };
  const choose = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const data = await fileToDataUrl(f);
      let imageId = '';
      update((d) => {
        imageId = storeImage(d, data);
      });
      onChange({ ...paint, imageId });
    };
    input.click();
  };
  return (
    <div>
      <Select
        value={paint.scaleMode ?? 'FILL'}
        options={[
          { value: 'FILL', label: 'Fill' },
          { value: 'FIT', label: 'Fit' },
          { value: 'STRETCH', label: 'Stretch' },
          { value: 'TILE', label: 'Tile' },
        ]}
        onChange={(m) => onChange({ ...paint, scaleMode: m })}
      />
      <div className="image-preview" onClick={choose} style={{ backgroundImage: url ? `url("${url}")` : undefined }}>
        {!url ? (
          <span>
            <Upload size={14} /> Choose image
          </span>
        ) : (
          <span className="image-preview-hover">Replace image</span>
        )}
      </div>
      {paint.scaleMode === 'TILE' ? <NumberField label="Scale" value={paint.tileScale ?? 100} suffix="%" onChange={(v) => onChange({ ...paint, tileScale: Math.max(1, v) })} /> : null}
      {FILTERS.map((k) => (
        <div key={k} className="slider-row">
          <span className="capitalize">{k}</span>
          <input type="range" min={-100} max={100} value={filters[k]} onChange={(e) => onChange({ ...paint, filters: { ...filters, [k]: Number(e.target.value) } })} />
          <span className="muted small">{filters[k]}</span>
        </div>
      ))}
      <NumberField label="Opacity" value={Math.round(paint.opacity * 100)} min={0} max={100} suffix="%" onChange={(v) => onChange({ ...paint, opacity: v / 100 })} />
    </div>
  );
}

function StrokeSettings({ nodes }: { nodes: SceneNode[] }) {
  const weight = common(nodes, (n) => n.strokeWeight);
  const align = common(nodes, (n) => n.strokeAlign);
  const style = common(nodes, (n) => n.strokeStyle);
  const sides = common(nodes, (n) => n.strokeSides ?? null);
  const isPath = nodes.every((n) => n.type === 'LINE' || n.type === 'VECTOR');
  const isBox = nodes.every((n) => ['RECTANGLE', 'FRAME', 'COMPONENT', 'INSTANCE', 'SECTION'].includes(n.type));
  const capStart = common(nodes, (n) => n.strokeCapStart ?? 'NONE');
  const capEnd = common(nodes, (n) => n.strokeCap ?? 'NONE');
  const join = common(nodes, (n) => n.strokeJoin ?? 'miter');
  const capOpts = ['NONE', 'ROUND', 'SQUARE', 'ARROW', 'TRIANGLE', 'CIRCLE'].map((c) => ({ value: c as NonNullable<SceneNode['strokeCap']>, label: c.charAt(0) + c.slice(1).toLowerCase() }));
  return (
    <div className="stroke-settings">
      <div className="row" style={{ gap: 6 }}>
        {!isPath ? (
          <Select
            value={align.value}
            mixed={align.mixed}
            options={[
              { value: 'INSIDE', label: 'Inside' },
              { value: 'CENTER', label: 'Center' },
              { value: 'OUTSIDE', label: 'Outside' },
            ]}
            onChange={(v) => setProps(ids(nodes), { strokeAlign: v })}
            width="50%"
          />
        ) : null}
        <NumberField icon={<span className="stroke-icon">≡</span>} value={weight.value} mixed={weight.mixed} min={0} step={0.5} onChange={(v) => setProps(ids(nodes), { strokeWeight: v, strokeSides: null })} width="50%" />
        <BindButton nodes={nodes} prop="strokeWeight" />
      </div>
      <div className="row" style={{ gap: 6, marginTop: 6 }}>
        <Select
          value={style.value}
          mixed={style.mixed}
          options={[
            { value: 'solid', label: 'Solid' },
            { value: 'dashed', label: 'Dashed' },
            { value: 'dotted', label: 'Dotted' },
          ]}
          onChange={(v) => setProps(ids(nodes), { strokeStyle: v })}
          width="50%"
        />
        {isBox ? (
          <Select
            value={sides.value ? 'CUSTOM' : 'ALL'}
            options={[
              { value: 'ALL', label: 'All sides' },
              { value: 'CUSTOM', label: 'Per side' },
            ]}
            onChange={(v) => setProps(ids(nodes), (n) => (n.strokeSides = v === 'CUSTOM' ? [n.strokeWeight, n.strokeWeight, n.strokeWeight, n.strokeWeight] : null))}
            width="50%"
          />
        ) : null}
      </div>
      {sides.value && !sides.mixed ? (
        <div className="grid4" style={{ marginTop: 6 }}>
          {(['T', 'R', 'B', 'L'] as const).map((l, i) => (
            <NumberField key={l} label={l} value={sides.value![i]} min={0} onChange={(v) => setProps(ids(nodes), (n) => {
              const s = [...(n.strokeSides ?? [0, 0, 0, 0])] as [number, number, number, number];
              s[i] = v;
              n.strokeSides = s;
            })} />
          ))}
        </div>
      ) : null}
      {isPath ? (
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          <Select title="Start cap" value={capStart.value} mixed={capStart.mixed} options={capOpts} onChange={(v) => setProps(ids(nodes), { strokeCapStart: v })} width="33%" />
          <Select title="End cap" value={capEnd.value} mixed={capEnd.mixed} options={capOpts} onChange={(v) => setProps(ids(nodes), { strokeCap: v })} width="33%" />
          <Select
            title="Join"
            value={join.value}
            mixed={join.mixed}
            options={[
              { value: 'miter', label: 'Miter' },
              { value: 'round', label: 'Round' },
              { value: 'bevel', label: 'Bevel' },
            ]}
            onChange={(v) => setProps(ids(nodes), { strokeJoin: v })}
            width="33%"
          />
        </div>
      ) : null}
    </div>
  );
}

/** Every colour used in the selection; editing one replaces it everywhere in the selection. */
export function SelectionColors({ nodes }: { nodes: SceneNode[] }) {
  const doc = useStore((s) => s.doc);
  const all = new Map<string, number>();
  const walk = (id: string) => {
    const n = doc.nodes[id];
    if (!n) return;
    for (const p of [...n.fills, ...n.strokes]) if (p.type === 'SOLID' && p.color) all.set(p.color.toUpperCase(), (all.get(p.color.toUpperCase()) ?? 0) + 1);
    n.children.forEach(walk);
  };
  nodes.forEach((n) => walk(n.id));
  const [edit, setEdit] = useState<{ color: string; el: HTMLElement } | null>(null);
  if (all.size < 2) return null;
  const replace = (from: string, to: string) => {
    const targets: string[] = [];
    const collect = (id: string) => {
      targets.push(id);
      doc.nodes[id]?.children.forEach(collect);
    };
    nodes.forEach((n) => collect(n.id));
    setProps(targets, (n) => {
      for (const key of ['fills', 'strokes'] as const) n[key] = n[key].map((p) => (p.type === 'SOLID' && p.color?.toUpperCase() === from ? { ...p, color: to } : p));
    });
  };
  return (
    <Section title="Selection colors" collapsible defaultOpen={all.size <= 8}>
      {[...all.keys()].slice(0, 16).map((c) => (
        <div key={c} className="paint-row">
          <Swatch css={c} onClick={(e) => setEdit({ color: c, el: e.currentTarget })} />
          <HexInput value={c} onChange={(hex) => replace(c, hex)} />
        </div>
      ))}
      {edit ? (
        <Popover anchor={edit.el} onClose={() => setEdit(null)} width={260}>
          <ColorPicker color={edit.color} opacity={1} onChange={(hex) => {
            replace(edit.color, hex);
            setEdit({ ...edit, color: hex });
          }} />
        </Popover>
      ) : null}
    </Section>
  );
}

export { uid };
