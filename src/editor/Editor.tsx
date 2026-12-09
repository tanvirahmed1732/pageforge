import { useEffect } from 'react';
import { useStore, set } from '../store/store';
import { Toolbar } from './Toolbar';
import { LeftPanel } from './LeftPanel';
import { RightPanel } from './RightPanel';
import { Canvas } from './Canvas';
import { ContextMenu } from './MainMenu';
import { Present } from './Present';
import { installShortcuts } from './shortcuts';
import { ExportDialog } from './modals/ExportDialog';
import { VariablesModal } from './modals/VariablesModal';
import { HistoryModal, SettingsModal, ShortcutsModal, StylesModal } from './modals/OtherModals';
import { zoomToFit } from '../store/actions';

function Resizer({ side }: { side: 'left' | 'right' }) {
  return (
    <div
      className={`panel-resizer ${side}`}
      onPointerDown={(e) => {
        const startX = e.clientX;
        const s = useStore.getState();
        const start = side === 'left' ? s.leftWidth : s.rightWidth;
        const move = (ev: PointerEvent) => {
          const dx = ev.clientX - startX;
          const w = Math.max(200, Math.min(480, start + (side === 'left' ? dx : -dx)));
          set(side === 'left' ? { leftWidth: w } : { rightWidth: w });
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}

export function Editor() {
  const uiHidden = useStore((s) => s.uiHidden);
  const modal = useStore((s) => s.modal);
  const present = useStore((s) => s.present);
  const toast = useStore((s) => s.toast);
  const leftWidth = useStore((s) => s.leftWidth);
  const rightWidth = useStore((s) => s.rightWidth);

  useEffect(() => installShortcuts(), []);
  useEffect(() => {
    // fit the content once the canvas has measured itself
    const t = setTimeout(() => zoomToFit(), 80);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className={`editor${uiHidden ? ' ui-hidden' : ''}`} style={{ gridTemplateColumns: uiHidden ? '0 1fr 0' : `${leftWidth}px 1fr ${rightWidth}px` }}>
      {!uiHidden ? <Toolbar /> : null}
      {!uiHidden ? (
        <div className="left-wrap">
          <LeftPanel />
          <Resizer side="left" />
        </div>
      ) : (
        <div />
      )}
      <Canvas />
      {!uiHidden ? (
        <div className="right-wrap">
          <Resizer side="right" />
          <RightPanel />
        </div>
      ) : (
        <div />
      )}
      <ContextMenu />
      {modal === 'export' ? <ExportDialog /> : null}
      {modal === 'variables' ? <VariablesModal /> : null}
      {modal === 'styles' ? <StylesModal /> : null}
      {modal === 'history' ? <HistoryModal /> : null}
      {modal === 'shortcuts' ? <ShortcutsModal /> : null}
      {modal === 'settings' ? <SettingsModal /> : null}
      {present ? <Present /> : null}
      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
