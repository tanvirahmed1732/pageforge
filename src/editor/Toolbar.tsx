import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  MousePointer2, Scaling, Hash, SquareDashed, Slice, Square, Circle, Minus, MoveUpRight, Triangle, Star, PenTool, Pencil, Type, Hand,
  MessageCircle, Image, ChevronDown, Play, Share2, Menu, Code2, Workflow, Variable,
} from 'lucide-react';
import { useStore, set, get, update } from '../store/store';
import type { Tool } from '../types';
import { setZoom, zoomToFit, zoomToSelection, zoomIn, zoomOut, placeImages } from '../store/actions';
import { saveState } from '../store/persistence';
import { MainMenu } from './MainMenu';
import { finishPen } from './interactions';
import { BridgeButton } from '../agent/BridgeButton';

interface ToolDef {
  tool: Tool;
  icon: React.ReactNode;
  label: string;
  key: string;
}

const MOVE_TOOLS: ToolDef[] = [
  { tool: 'MOVE', icon: <MousePointer2 size={16} />, label: 'Move', key: 'V' },
  { tool: 'SCALE', icon: <Scaling size={16} />, label: 'Scale', key: 'K' },
];
const FRAME_TOOLS: ToolDef[] = [
  { tool: 'FRAME', icon: <Hash size={16} />, label: 'Frame', key: 'F' },
  { tool: 'SECTION', icon: <SquareDashed size={16} />, label: 'Section', key: 'Shift+S' },
  { tool: 'SLICE', icon: <Slice size={16} />, label: 'Slice', key: 'S' },
];
const SHAPE_TOOLS: ToolDef[] = [
  { tool: 'RECTANGLE', icon: <Square size={16} />, label: 'Rectangle', key: 'R' },
  { tool: 'LINE', icon: <Minus size={16} />, label: 'Line', key: 'L' },
  { tool: 'ARROW', icon: <MoveUpRight size={16} />, label: 'Arrow', key: 'Shift+L' },
  { tool: 'ELLIPSE', icon: <Circle size={16} />, label: 'Ellipse', key: 'O' },
  { tool: 'POLYGON', icon: <Triangle size={16} />, label: 'Polygon', key: '' },
  { tool: 'STAR', icon: <Star size={16} />, label: 'Star', key: '' },
];
const PEN_TOOLS: ToolDef[] = [
  { tool: 'PEN', icon: <PenTool size={16} />, label: 'Pen', key: 'P' },
  { tool: 'PENCIL', icon: <Pencil size={16} />, label: 'Pencil', key: 'Shift+P' },
];

export function selectTool(tool: Tool) {
  if (get().tool === 'PEN' && tool !== 'PEN') finishPen(false);
  set({ tool, editingTextId: null });
}

function ToolGroup({ tools, current }: { tools: ToolDef[]; current: Tool }) {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState(tools[0].tool);
  const activeDef = tools.find((t) => t.tool === current);
  const shown = activeDef ?? tools.find((t) => t.tool === last) ?? tools[0];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeDef) setLast(activeDef.tool);
  }, [activeDef]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <div className="tool-group" ref={ref}>
      <button className={`tool-btn${activeDef ? ' active' : ''}`} title={`${shown.label}${shown.key ? ` (${shown.key})` : ''}`} onClick={() => selectTool(shown.tool)}>
        {shown.icon}
      </button>
      {tools.length > 1 ? (
        <button className={`tool-caret${activeDef ? ' active' : ''}`} onClick={() => setOpen(!open)} title="More tools">
          <ChevronDown size={10} />
        </button>
      ) : null}
      {open ? (
        <div className="menu tool-menu">
          {tools.map((t) => (
            <button
              key={t.tool}
              className={`menu-item${t.tool === current ? ' checked' : ''}`}
              onClick={() => {
                selectTool(t.tool);
                setOpen(false);
              }}
            >
              <span className="menu-icon">{t.icon}</span>
              <span className="grow">{t.label}</span>
              <span className="shortcut">{t.key}</span>
            </button>
          ))}
          {tools === SHAPE_TOOLS ? (
            <button
              className="menu-item"
              onClick={() => {
                setOpen(false);
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = 'image/*,.svg';
                input.multiple = true;
                input.onchange = () => input.files && placeImages(Array.from(input.files));
                input.click();
              }}
            >
              <span className="menu-icon">
                <Image size={16} />
              </span>
              <span className="grow">Place image…</span>
              <span className="shortcut">Ctrl+Shift+K</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function useSaveStatus() {
  return useSyncExternalStore(
    (cb) => {
      saveState.listeners.add(cb);
      return () => saveState.listeners.delete(cb);
    },
    () => saveState.status,
  );
}

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const zoom = useStore((s) => s.zoom);
  const name = useStore((s) => s.doc.name);
  const pageName = useStore((s) => s.doc.nodes[s.pageId]?.name);
  const rightTab = useStore((s) => s.rightTab);
  const status = useSaveStatus();
  const [menu, setMenu] = useState(false);
  const [zoomMenu, setZoomMenu] = useState(false);
  const [editingName, setEditingName] = useState(false);

  return (
    <div className="toolbar">
      <div className="toolbar-left">
        <div style={{ position: 'relative' }}>
          <button className="logo-btn" onClick={() => setMenu(!menu)} title="Main menu">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} width={22} height={22} alt="" />
            <Menu size={14} />
          </button>
          {menu ? <MainMenu onClose={() => setMenu(false)} /> : null}
        </div>
        <ToolGroup tools={MOVE_TOOLS} current={tool} />
        <ToolGroup tools={FRAME_TOOLS} current={tool} />
        <ToolGroup tools={SHAPE_TOOLS} current={tool} />
        <ToolGroup tools={PEN_TOOLS} current={tool} />
        <ToolGroup tools={[{ tool: 'TEXT', icon: <Type size={16} />, label: 'Text', key: 'T' }]} current={tool} />
        <ToolGroup tools={[{ tool: 'HAND', icon: <Hand size={16} />, label: 'Hand', key: 'H' }]} current={tool} />
        <ToolGroup tools={[{ tool: 'COMMENT', icon: <MessageCircle size={16} />, label: 'Comment', key: 'C' }]} current={tool} />
      </div>
      <div className="toolbar-center">
        {editingName ? (
          <input
            autoFocus
            className="file-name-input"
            defaultValue={name}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== name) update((d) => void (d.name = v));
              setEditingName(false);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setEditingName(false);
            }}
          />
        ) : (
          <span className="file-name" onDoubleClick={() => setEditingName(true)} title="Double-click to rename">
            <span className="muted">{pageName} /</span> {name}
          </span>
        )}
        <span className={`save-dot ${status}`} title={status === 'saved' ? 'Saved in this browser' : 'Saving…'} />
      </div>
      <div className="toolbar-right">
        <BridgeButton dark />
        <button className={`icon-btn${rightTab === 'code' ? ' active' : ''}`} title="Code / inspect (Shift+D)" onClick={() => set({ rightTab: rightTab === 'code' ? 'design' : 'code' })}>
          <Code2 size={16} />
        </button>
        <button className="icon-btn" title="Local variables" onClick={() => set({ modal: 'variables' })}>
          <Variable size={16} />
        </button>
        <button className={`icon-btn${rightTab === 'prototype' ? ' active' : ''}`} title="Prototype" onClick={() => set({ rightTab: rightTab === 'prototype' ? 'design' : 'prototype' })}>
          <Workflow size={16} />
        </button>
        <button className="icon-btn" title="Present (Ctrl+Alt+Enter)" onClick={startPresent}>
          <Play size={16} />
        </button>
        <button className="btn primary" onClick={() => set({ modal: 'export' })} title="Export (Ctrl+Shift+E)">
          <Share2 size={14} /> Export
        </button>
        <div style={{ position: 'relative' }}>
          <button className="zoom-btn" onClick={() => setZoomMenu(!zoomMenu)}>
            {Math.round(zoom * 100)}% <ChevronDown size={12} />
          </button>
          {zoomMenu ? (
            <div className="menu zoom-menu" onMouseLeave={() => setZoomMenu(false)}>
              {[
                ['Zoom in', 'Ctrl++', zoomIn],
                ['Zoom out', 'Ctrl+-', zoomOut],
                ['Zoom to fit', 'Shift+1', zoomToFit],
                ['Zoom to selection', 'Shift+2', zoomToSelection],
                ['Zoom to 50%', '', () => setZoom(0.5)],
                ['Zoom to 100%', 'Shift+0', () => setZoom(1)],
                ['Zoom to 200%', '', () => setZoom(2)],
              ].map(([label, key, fn]) => (
                <button
                  key={label as string}
                  className="menu-item"
                  onClick={() => {
                    (fn as () => void)();
                    setZoomMenu(false);
                  }}
                >
                  <span className="grow">{label as string}</span>
                  <span className="shortcut">{key as string}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function startPresent() {
  const s = get();
  const page = s.doc.nodes[s.pageId];
  let start: string | undefined = page.flowStartId ?? undefined;
  const sel = s.selection[0];
  if (sel) {
    let n = s.doc.nodes[sel];
    while (n && n.parentId && s.doc.nodes[n.parentId]?.type !== 'PAGE') n = s.doc.nodes[n.parentId];
    if (n && n.parentId === s.pageId) start = n.id;
  }
  if (!start || !s.doc.nodes[start]) start = page.children.find((c) => ['FRAME', 'COMPONENT', 'INSTANCE'].includes(s.doc.nodes[c].type));
  if (!start) return;
  set({ present: { frameId: start }, editingTextId: null });
}
