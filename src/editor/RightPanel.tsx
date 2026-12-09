import { useStore, set } from '../store/store';
import { DesignPanel } from './panels/DesignPanel';
import { PrototypePanel } from './panels/PrototypePanel';
import { CodePanel } from './panels/CodePanel';

export function RightPanel() {
  const tab = useStore((s) => s.rightTab);
  return (
    <div className="right-panel">
      <div className="panel-tabs">
        <button className={tab === 'design' ? 'active' : ''} onClick={() => set({ rightTab: 'design' })}>
          Design
        </button>
        <button className={tab === 'prototype' ? 'active' : ''} onClick={() => set({ rightTab: 'prototype' })}>
          Prototype
        </button>
        <button className={tab === 'code' ? 'active' : ''} onClick={() => set({ rightTab: 'code' })}>
          Code
        </button>
      </div>
      <div className="panel-scroll">
        {tab === 'design' ? <DesignPanel /> : tab === 'prototype' ? <PrototypePanel /> : <CodePanel />}
      </div>
    </div>
  );
}
