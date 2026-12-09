import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Check } from 'lucide-react';
import { commands, MAIN_MENU, CONTEXT_MENU, type MenuEntry } from './commands';
import { useStore, set } from '../store/store';

function MenuList({ entries, onClose, sub }: { entries: MenuEntry[]; onClose: () => void; sub?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className={`menu${sub ? ' submenu' : ''}`}>
      {entries.map((e, i) => {
        if (e === '-') return <div key={i} className="menu-sep" />;
        if (typeof e === 'object') {
          return (
            <div key={e.label} className="menu-sub-wrap" onMouseEnter={() => setOpen(e.label)} onMouseLeave={() => setOpen(null)}>
              <button className="menu-item">
                <span className="grow">{e.label}</span>
                <ChevronRight size={12} />
              </button>
              {open === e.label ? <MenuList entries={e.items} onClose={onClose} sub /> : null}
            </div>
          );
        }
        const c = commands[e];
        if (!c) return null;
        const enabled = c.enabled ? c.enabled() : true;
        const checked = c.checked?.();
        return (
          <button
            key={e}
            className="menu-item"
            disabled={!enabled}
            onClick={() => {
              onClose();
              c.run();
            }}
          >
            <span className="menu-check">{checked ? <Check size={12} /> : null}</span>
            <span className="grow">{c.label}</span>
            {c.shortcut ? <span className="shortcut">{c.shortcut}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function MainMenu({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    setTimeout(() => window.addEventListener('pointerdown', down), 0);
    return () => window.removeEventListener('pointerdown', down);
  }, [onClose]);
  return (
    <div ref={ref} className="main-menu">
      <MenuList entries={MAIN_MENU} onClose={onClose} />
    </div>
  );
}

export function ContextMenu() {
  const cm = useStore((s) => s.contextMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (!cm) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && set({ contextMenu: null });
    setTimeout(() => window.addEventListener('pointerdown', close), 0);
    const h = ref.current?.offsetHeight ?? 400;
    setPos({ x: Math.min(cm.x, window.innerWidth - 240), y: Math.max(8, Math.min(cm.y, window.innerHeight - h - 8)) });
    return () => window.removeEventListener('pointerdown', close);
  }, [cm]);
  if (!cm) return null;
  return createPortal(
    <div ref={ref} className="context-menu" style={{ left: pos.x, top: pos.y }}>
      <MenuList entries={CONTEXT_MENU} onClose={() => set({ contextMenu: null })} />
    </div>,
    document.body,
  );
}
