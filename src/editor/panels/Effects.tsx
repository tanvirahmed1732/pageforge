import { useRef, useState } from 'react';
import { Eye, EyeOff, Minus, Plus, Grip, SlidersHorizontal } from 'lucide-react';
import type { Effect, ExportSetting, LayoutGrid, SceneNode } from '../../types';
import { useStore } from '../../store/store';
import { setProps, createStyle, applyStyle, detachStyle } from '../../store/actions';
import { defaultEffect, defaultGrid, rgba, uid } from '../../doc/model';
import { ColorPicker, IconButton, NumberField, Popover, Section, Select, Swatch } from '../controls';
import { common, docColors, ids } from './common';
import { StylePreview } from '../LeftPanel';

const EFFECT_TYPES: { value: Effect['type']; label: string }[] = [
  { value: 'DROP_SHADOW', label: 'Drop shadow' },
  { value: 'INNER_SHADOW', label: 'Inner shadow' },
  { value: 'LAYER_BLUR', label: 'Layer blur' },
  { value: 'BACKGROUND_BLUR', label: 'Background blur' },
];

export function EffectsSection({ nodes }: { nodes: SceneNode[] }) {
  const effects = common(nodes, (n) => n.effects);
  const styles = useStore((s) => s.doc.styles).filter((x) => x.type === 'EFFECT');
  const styleId = common(nodes, (n) => n.styleRefs?.effect);
  const style = styleId.value ? styles.find((s) => s.id === styleId.value) : undefined;
  const [picker, setPicker] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const list = effects.mixed ? [] : effects.value;
  const set = (fn: (e: Effect[]) => Effect[]) => setProps(ids(nodes), (n) => (n.effects = fn(JSON.parse(JSON.stringify(n.effects)))));
  return (
    <Section
      title="Effects"
      actions={
        <>
          <button ref={btn} className="icon-btn small" title="Effect styles" onClick={() => setPicker(true)}>
            <Grip size={13} />
          </button>
          <IconButton small icon={<Plus size={14} />} title="Add effect" onClick={() => setProps(ids(nodes), (n) => (n.effects = [...n.effects, defaultEffect()]))} />
        </>
      }
    >
      {style ? (
        <div className="style-applied">
          <StylePreview style={style} />
          <span className="grow">{style.name}</span>
          <button className="btn ghost small" onClick={() => detachStyle(ids(nodes), 'effect')}>
            Detach
          </button>
        </div>
      ) : (
        list.map((e, i) => <EffectRow key={e.id} effect={e} onChange={(ne) => set((es) => es.map((x, j) => (j === i ? ne : x)))} onRemove={() => set((es) => es.filter((_, j) => j !== i))} />)
      )}
      {picker ? (
        <Popover anchor={btn.current} onClose={() => setPicker(false)}>
          <div className="popover-title">Effect styles</div>
          {styles.map((s) => (
            <div key={s.id} className="style-row" onClick={() => { applyStyle(ids(nodes), s.id); setPicker(false); }}>
              <StylePreview style={s} />
              <span>{s.name}</span>
            </div>
          ))}
          <button className="btn primary full" onClick={() => {
            const name = prompt('Style name', 'Shadow/Medium');
            if (name) createStyle('EFFECT', nodes[0].id, name);
            setPicker(false);
          }}>
            + Create style from selection
          </button>
        </Popover>
      ) : null}
    </Section>
  );
}

function EffectRow({ effect, onChange, onRemove }: { effect: Effect; onChange: (e: Effect) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const blurOnly = effect.type === 'LAYER_BLUR' || effect.type === 'BACKGROUND_BLUR';
  return (
    <div className={`paint-row${effect.visible ? '' : ' off'}`}>
      <button ref={ref} className="icon-btn small" title="Effect settings" onClick={() => setOpen(true)}>
        <SlidersHorizontal size={13} />
      </button>
      <Select value={effect.type} options={EFFECT_TYPES} onChange={(t) => onChange({ ...effect, type: t })} width="100%" />
      <IconButton small icon={effect.visible ? <Eye size={13} /> : <EyeOff size={13} />} onClick={() => onChange({ ...effect, visible: !effect.visible })} />
      <IconButton small icon={<Minus size={13} />} onClick={onRemove} />
      {open ? (
        <Popover anchor={ref.current} onClose={() => setOpen(false)} width={250}>
          <div className="popover-title">{EFFECT_TYPES.find((t) => t.value === effect.type)?.label}</div>
          {!blurOnly ? (
            <div className="grid2">
              <NumberField label="X" value={effect.x} onChange={(v) => onChange({ ...effect, x: v })} />
              <NumberField label="Y" value={effect.y} onChange={(v) => onChange({ ...effect, y: v })} />
              <NumberField label="Blur" value={effect.blur} min={0} onChange={(v) => onChange({ ...effect, blur: v })} />
              <NumberField label="Spread" value={effect.spread} onChange={(v) => onChange({ ...effect, spread: v })} />
            </div>
          ) : (
            <NumberField label="Blur" value={effect.blur} min={0} onChange={(v) => onChange({ ...effect, blur: v })} />
          )}
          {!blurOnly ? <ColorPicker color={effect.color} opacity={effect.opacity} docColors={docColors()} onChange={(hex, a) => onChange({ ...effect, color: hex, opacity: a })} /> : null}
        </Popover>
      ) : null}
    </div>
  );
}

export function LayoutGridSection({ nodes }: { nodes: SceneNode[] }) {
  const grids = common(nodes, (n) => n.layoutGrids ?? []);
  const list = grids.mixed ? [] : grids.value;
  const set = (fn: (g: LayoutGrid[]) => LayoutGrid[]) => setProps(ids(nodes), (n) => (n.layoutGrids = fn(JSON.parse(JSON.stringify(n.layoutGrids ?? [])))));
  return (
    <Section title="Layout grid" actions={<IconButton small icon={<Plus size={14} />} title="Add layout grid" onClick={() => set((g) => [...g, defaultGrid(g.length ? 'COLUMNS' : 'GRID')])} />}>
      {list.map((g, i) => (
        <GridRow key={g.id} grid={g} onChange={(ng) => set((gs) => gs.map((x, j) => (j === i ? ng : x)))} onRemove={() => set((gs) => gs.filter((_, j) => j !== i))} />
      ))}
    </Section>
  );
}

function GridRow({ grid, onChange, onRemove }: { grid: LayoutGrid; onChange: (g: LayoutGrid) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const label = grid.type === 'GRID' ? `Grid (${grid.size}px)` : `${grid.count} ${grid.type === 'COLUMNS' ? 'columns' : 'rows'} (${grid.align === 'STRETCH' ? 'auto' : grid.size})`;
  return (
    <div className={`paint-row${grid.visible ? '' : ' off'}`}>
      <button ref={ref} className="icon-btn small" onClick={() => setOpen(true)} title="Grid settings">
        <SlidersHorizontal size={13} />
      </button>
      <span className="grow paint-label" onClick={() => setOpen(true)}>
        {label}
      </span>
      <IconButton small icon={grid.visible ? <Eye size={13} /> : <EyeOff size={13} />} onClick={() => onChange({ ...grid, visible: !grid.visible })} />
      <IconButton small icon={<Minus size={13} />} onClick={onRemove} />
      {open ? (
        <Popover anchor={ref.current} onClose={() => setOpen(false)} width={250}>
          <Select
            value={grid.type}
            options={[
              { value: 'GRID', label: 'Grid' },
              { value: 'COLUMNS', label: 'Columns' },
              { value: 'ROWS', label: 'Rows' },
            ]}
            onChange={(t) => onChange({ ...grid, type: t, count: t === 'GRID' ? 0 : grid.count || 12 })}
          />
          {grid.type === 'GRID' ? (
            <NumberField label="Size" value={grid.size} min={1} onChange={(v) => onChange({ ...grid, size: v })} />
          ) : (
            <div className="grid2" style={{ marginTop: 6 }}>
              <NumberField label="Count" value={grid.count} min={1} onChange={(v) => onChange({ ...grid, count: Math.round(v) })} />
              <Select
                value={grid.align}
                options={[
                  { value: 'STRETCH', label: 'Stretch' },
                  { value: 'MIN', label: grid.type === 'COLUMNS' ? 'Left' : 'Top' },
                  { value: 'CENTER', label: 'Center' },
                  { value: 'MAX', label: grid.type === 'COLUMNS' ? 'Right' : 'Bottom' },
                ]}
                onChange={(a) => onChange({ ...grid, align: a })}
              />
              {grid.align !== 'STRETCH' ? <NumberField label="Width" value={grid.size} min={1} onChange={(v) => onChange({ ...grid, size: v })} /> : null}
              <NumberField label="Gutter" value={grid.gutter} min={0} onChange={(v) => onChange({ ...grid, gutter: v })} />
              {grid.align !== 'CENTER' ? <NumberField label={grid.align === 'STRETCH' ? 'Margin' : 'Offset'} value={grid.margin} min={0} onChange={(v) => onChange({ ...grid, margin: v })} /> : null}
            </div>
          )}
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            <Swatch css={rgba(grid.color, grid.opacity)} />
            <ColorPicker color={grid.color} opacity={grid.opacity} onChange={(hex, a) => onChange({ ...grid, color: hex, opacity: a })} />
          </div>
        </Popover>
      ) : null}
    </div>
  );
}

export function ExportSection({ nodes }: { nodes: SceneNode[] }) {
  const settings = common(nodes, (n) => n.exportSettings);
  const list = settings.mixed ? [] : settings.value;
  const set = (fn: (e: ExportSetting[]) => ExportSetting[]) => setProps(ids(nodes), (n) => (n.exportSettings = fn(JSON.parse(JSON.stringify(n.exportSettings)))));
  const [busy, setBusy] = useState(false);
  return (
    <Section title="Export" actions={<IconButton small icon={<Plus size={14} />} title="Add export setting" onClick={() => set((e) => [...e, { id: uid('x'), format: 'PNG', scale: e.length ? e.length + 1 : 1, suffix: e.length ? `@${e.length + 1}x` : '' }])} />}>
      {list.map((e, i) => (
        <div key={e.id} className="paint-row">
          <Select
            value={e.scale}
            options={[0.5, 0.75, 1, 1.5, 2, 3, 4].map((s) => ({ value: s, label: `${s}x` }))}
            onChange={(v) => set((es) => es.map((x, j) => (j === i ? { ...x, scale: v } : x)))}
            width={64}
          />
          <input
            className="text-field"
            placeholder="Suffix"
            value={e.suffix}
            onKeyDown={(ev) => ev.stopPropagation()}
            onChange={(ev) => set((es) => es.map((x, j) => (j === i ? { ...x, suffix: ev.target.value } : x)))}
            style={{ width: 70 }}
          />
          <Select
            value={e.format}
            options={(['PNG', 'JPG', 'WEBP', 'SVG', 'PDF'] as const).map((f) => ({ value: f, label: f }))}
            onChange={(v) => set((es) => es.map((x, j) => (j === i ? { ...x, format: v } : x)))}
            width={70}
          />
          <IconButton small icon={<Minus size={13} />} onClick={() => set((es) => es.filter((_, j) => j !== i))} />
        </div>
      ))}
      {list.length ? (
        <button
          className="btn full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const { exportNodes } = await import('../../export/image');
            await exportNodes(ids(nodes));
            setBusy(false);
          }}
        >
          {busy ? 'Exporting…' : `Export ${nodes.length === 1 ? nodes[0].name : `${nodes.length} layers`}`}
        </button>
      ) : null}
    </Section>
  );
}
