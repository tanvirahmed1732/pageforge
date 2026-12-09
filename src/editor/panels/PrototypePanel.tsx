import { Minus, Plus, Play } from 'lucide-react';
import type { Reaction, SceneNode } from '../../types';
import { useStore } from '../../store/store';
import { setProps, variantOptions } from '../../store/actions';
import { defaultReaction, isFrameLike } from '../../doc/model';
import { IconButton, NumberField, Section, Select, TextField } from '../controls';
import { ids, useSelNodes } from './common';
import { startPresent } from '../Toolbar';

const TRIGGERS: { value: Reaction['trigger']; label: string }[] = [
  { value: 'ON_CLICK', label: 'On click' },
  { value: 'ON_HOVER', label: 'While hovering' },
  { value: 'ON_PRESS', label: 'While pressing' },
  { value: 'MOUSE_ENTER', label: 'Mouse enter' },
  { value: 'MOUSE_LEAVE', label: 'Mouse leave' },
  { value: 'AFTER_TIMEOUT', label: 'After delay' },
  { value: 'ON_KEY', label: 'Key press' },
];

const ACTIONS: { value: Reaction['action']; label: string }[] = [
  { value: 'NAVIGATE', label: 'Navigate to' },
  { value: 'CHANGE_TO', label: 'Change to (variant)' },
  { value: 'OPEN_OVERLAY', label: 'Open overlay' },
  { value: 'SWAP_OVERLAY', label: 'Swap overlay' },
  { value: 'CLOSE_OVERLAY', label: 'Close overlay' },
  { value: 'BACK', label: 'Back' },
  { value: 'SCROLL_TO', label: 'Scroll to' },
  { value: 'URL', label: 'Open link' },
  { value: 'SET_VARIABLE', label: 'Set variable' },
];

const TRANSITIONS: { value: Reaction['transition']['type']; label: string }[] = [
  { value: 'INSTANT', label: 'Instant' },
  { value: 'DISSOLVE', label: 'Dissolve' },
  { value: 'SMART_ANIMATE', label: 'Smart animate' },
  { value: 'MOVE_IN', label: 'Move in' },
  { value: 'MOVE_OUT', label: 'Move out' },
  { value: 'PUSH', label: 'Push' },
  { value: 'SLIDE_IN', label: 'Slide in' },
  { value: 'SLIDE_OUT', label: 'Slide out' },
];

export function PrototypePanel() {
  const nodes = useSelNodes();
  const page = useStore((s) => s.doc.nodes[s.pageId]);
  const doc = useStore((s) => s.doc);
  const topFrames = page.children.filter((c) => isFrameLike(doc.nodes[c]));
  if (!nodes.length) {
    return (
      <div className="design-panel">
        <Section title="Flow starting point">
          <Select value={page.flowStartId ?? ''} options={[{ value: '', label: 'First frame' }, ...topFrames.map((id) => ({ value: id, label: doc.nodes[id].name }))]} onChange={(v) => setProps([page.id], { flowStartId: v || null })} />
          <button className="btn primary full" style={{ marginTop: 8 }} onClick={startPresent}>
            <Play size={13} /> Present
          </button>
        </Section>
        <div className="empty-note">Select a layer and drag the blue circle onto a frame to link them, or add an interaction here.</div>
      </div>
    );
  }
  if (nodes.length > 1) return <div className="empty-note">Select a single layer to edit its interactions.</div>;
  const n = nodes[0];
  const reactions = n.reactions ?? [];
  const set = (fn: (r: Reaction[]) => Reaction[]) => setProps(ids(nodes), (x) => (x.reactions = fn(JSON.parse(JSON.stringify(x.reactions ?? [])))));
  const isTop = n.parentId === page.id && isFrameLike(n);
  return (
    <div className="design-panel">
      <Section title="Interactions" actions={<IconButton small icon={<Plus size={14} />} title="Add interaction" onClick={() => set((r) => [...r, defaultReaction()])} />}>
        {!reactions.length ? <div className="empty-note">No interactions. Click + or drag the blue handle on the canvas onto a frame.</div> : null}
        {reactions.map((r, i) => (
          <ReactionEditor key={r.id} node={n} r={r} topFrames={topFrames} onChange={(nr) => set((rs) => rs.map((x, j) => (j === i ? nr : x)))} onRemove={() => set((rs) => rs.filter((_, j) => j !== i))} />
        ))}
      </Section>
      {isTop ? (
        <Section title="Frame">
          <label className="checkbox-row">
            <input type="checkbox" checked={page.flowStartId === n.id} onChange={(e) => setProps([page.id], { flowStartId: e.target.checked ? n.id : null })} /> Starting frame of the flow
          </label>
          <Select
            value={n.overflow ?? 'NONE'}
            options={[
              { value: 'NONE', label: 'No scrolling' },
              { value: 'VERTICAL', label: 'Vertical scrolling' },
              { value: 'HORIZONTAL', label: 'Horizontal scrolling' },
              { value: 'BOTH', label: 'Both directions' },
            ]}
            onChange={(v) => setProps([n.id], { overflow: v })}
          />
        </Section>
      ) : (
        <Section title="Scroll behavior">
          <label className="checkbox-row">
            <input type="checkbox" checked={!!n.fixedOnScroll} onChange={(e) => setProps([n.id], { fixedOnScroll: e.target.checked })} /> Fix position when scrolling
          </label>
          {isFrameLike(n) ? (
            <Select
              value={n.overflow ?? 'NONE'}
              options={[
                { value: 'NONE', label: 'No scrolling' },
                { value: 'VERTICAL', label: 'Vertical scrolling' },
                { value: 'HORIZONTAL', label: 'Horizontal scrolling' },
                { value: 'BOTH', label: 'Both directions' },
              ]}
              onChange={(v) => setProps([n.id], { overflow: v })}
            />
          ) : null}
        </Section>
      )}
    </div>
  );
}

function ReactionEditor({ node, r, topFrames, onChange, onRemove }: { node: SceneNode; r: Reaction; topFrames: string[]; onChange: (r: Reaction) => void; onRemove: () => void }) {
  const doc = useStore((s) => s.doc);
  const needsDest = ['NAVIGATE', 'OPEN_OVERLAY', 'SWAP_OVERLAY', 'SCROLL_TO', 'CHANGE_TO'].includes(r.action);
  let destOptions: { value: string; label: string }[] = topFrames.map((id) => ({ value: id, label: doc.nodes[id].name }));
  if (r.action === 'SCROLL_TO') {
    const all: string[] = [];
    let top = node.id;
    while (doc.nodes[top]?.parentId && doc.nodes[doc.nodes[top].parentId!]?.type !== 'PAGE') top = doc.nodes[top].parentId!;
    const walk = (id: string) => doc.nodes[id]?.children.forEach((c) => (all.push(c), walk(c)));
    walk(top);
    destOptions = all.map((id) => ({ value: id, label: doc.nodes[id].name }));
  }
  if (r.action === 'CHANGE_TO') {
    // variants of the component this layer is (or is inside)
    let inst: SceneNode | undefined = node;
    while (inst && inst.type !== 'INSTANCE' && inst.type !== 'COMPONENT') inst = inst.parentId ? doc.nodes[inst.parentId] : undefined;
    const compId = inst?.type === 'INSTANCE' ? inst.componentId : inst?.id;
    const opts = compId ? variantOptions(doc, compId) : null;
    destOptions = opts ? doc.nodes[opts.setId].children.map((id) => ({ value: id, label: doc.nodes[id].name })) : [];
  }
  const vars = doc.variables;
  const showTransition = ['NAVIGATE', 'OPEN_OVERLAY', 'SWAP_OVERLAY', 'BACK', 'CHANGE_TO', 'SCROLL_TO', 'CLOSE_OVERLAY'].includes(r.action);
  return (
    <div className="reaction">
      <div className="row between">
        <Select value={r.trigger} options={TRIGGERS} onChange={(v) => onChange({ ...r, trigger: v })} width="85%" />
        <IconButton small icon={<Minus size={13} />} onClick={onRemove} />
      </div>
      {r.trigger === 'AFTER_TIMEOUT' ? <NumberField label="Delay" value={r.delay} suffix="ms" min={0} onChange={(v) => onChange({ ...r, delay: v })} /> : null}
      {r.trigger === 'ON_KEY' ? (
        <input className="text-field" placeholder="Press a key" value={r.key ?? ''} readOnly onKeyDown={(e) => { e.preventDefault(); e.stopPropagation(); onChange({ ...r, key: e.key }); }} />
      ) : null}
      <Select value={r.action} options={ACTIONS} onChange={(v) => onChange({ ...r, action: v })} />
      {needsDest ? <Select value={r.destinationId ?? ''} options={[{ value: '', label: 'Choose destination…' }, ...destOptions]} onChange={(v) => onChange({ ...r, destinationId: v || undefined })} /> : null}
      {r.action === 'URL' ? (
        <>
          <TextField value={r.url ?? ''} placeholder="https://" onChange={(v) => onChange({ ...r, url: v })} />
          <label className="checkbox-row">
            <input type="checkbox" checked={!!r.newTab} onChange={(e) => onChange({ ...r, newTab: e.target.checked })} /> Open in new tab
          </label>
        </>
      ) : null}
      {r.action === 'OPEN_OVERLAY' || r.action === 'SWAP_OVERLAY' ? (
        <>
          <Select
            value={r.overlayPosition ?? 'CENTER'}
            options={['CENTER', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT'].map((p) => ({ value: p as NonNullable<Reaction['overlayPosition']>, label: `Position: ${p.toLowerCase()}` }))}
            onChange={(v) => onChange({ ...r, overlayPosition: v })}
          />
          <label className="checkbox-row">
            <input type="checkbox" checked={r.overlayCloseOnOutside !== false} onChange={(e) => onChange({ ...r, overlayCloseOnOutside: e.target.checked })} /> Close when clicking outside
          </label>
        </>
      ) : null}
      {r.action === 'SET_VARIABLE' ? (
        <>
          <Select value={r.variableId ?? ''} options={[{ value: '', label: 'Choose variable…' }, ...vars.map((v) => ({ value: v.id, label: v.name }))]} onChange={(v) => onChange({ ...r, variableId: v || undefined })} />
          <TextField
            value={String(r.variableValue ?? '')}
            placeholder="Value (true / false / number / text / #hex)"
            onChange={(v) => {
              const vv: string | number | boolean = v === 'true' ? true : v === 'false' ? false : v.trim() !== '' && !isNaN(Number(v)) ? Number(v) : v;
              onChange({ ...r, variableValue: vv });
            }}
          />
        </>
      ) : null}
      {showTransition ? (
        <div className="transition-box">
          <Select value={r.transition.type} options={TRANSITIONS} onChange={(v) => onChange({ ...r, transition: { ...r.transition, type: v } })} />
          {['MOVE_IN', 'MOVE_OUT', 'PUSH', 'SLIDE_IN', 'SLIDE_OUT'].includes(r.transition.type) ? (
            <div className="segmented">
              {(['LEFT', 'RIGHT', 'TOP', 'BOTTOM'] as const).map((d) => (
                <button key={d} className={r.transition.direction === d ? 'active' : ''} onClick={() => onChange({ ...r, transition: { ...r.transition, direction: d } })}>
                  {{ LEFT: '←', RIGHT: '→', TOP: '↑', BOTTOM: '↓' }[d]}
                </button>
              ))}
            </div>
          ) : null}
          {r.transition.type !== 'INSTANT' ? (
            <div className="grid2">
              <Select
                value={r.transition.easing}
                options={[
                  { value: 'linear', label: 'Linear' },
                  { value: 'ease-in', label: 'Ease in' },
                  { value: 'ease-out', label: 'Ease out' },
                  { value: 'ease-in-out', label: 'Ease in and out' },
                  { value: 'spring', label: 'Spring' },
                ]}
                onChange={(v) => onChange({ ...r, transition: { ...r.transition, easing: v } })}
              />
              <NumberField value={r.transition.duration} suffix="ms" min={0} step={10} onChange={(v) => onChange({ ...r, transition: { ...r.transition, duration: v } })} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
