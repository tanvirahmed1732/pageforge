import { useState, useSyncExternalStore } from 'react';
import { Plug } from 'lucide-react';
import { bridgeState, connectBridge, disconnectBridge, loadSettings, type BridgeStatus } from './bridge';
import { Modal } from '../editor/modals/Modal';

function useBridgeStatus(): { status: BridgeStatus; message: string } {
  const status = useSyncExternalStore(
    (cb) => {
      bridgeState.listeners.add(cb);
      return () => bridgeState.listeners.delete(cb);
    },
    () => bridgeState.status,
  );
  return { status, message: bridgeState.message };
}

const LABEL: Record<BridgeStatus, string> = {
  off: 'Connect to Claude',
  connecting: 'Connecting to Claude…',
  connected: 'Connected to Claude',
  error: 'Claude connection error',
};

export function BridgeButton({ dark }: { dark?: boolean }) {
  const { status } = useBridgeStatus();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`bridge-btn ${dark ? 'dark' : ''} ${status}`} title={LABEL[status]} onClick={() => setOpen(true)}>
        <Plug size={14} />
        <span className="bridge-dot" />
        {status === 'connected' ? 'Claude' : null}
      </button>
      {open ? <BridgeDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function BridgeDialog({ onClose }: { onClose: () => void }) {
  const { status, message } = useBridgeStatus();
  const saved = loadSettings();
  const [code, setCode] = useState(saved.code);
  const [port, setPort] = useState(String(saved.port));
  return (
    <Modal title="Connect to Claude" onClose={onClose} width={460}>
      <p className="bridge-help">
        Lets Claude (Claude Code or Claude Desktop) edit the open file through the PageForge MCP server running on this computer. Everything stays on your machine. Each change appears live and can be undone.
      </p>
      <div className={`bridge-status ${status}`}>
        <span className="bridge-dot" /> {LABEL[status]}
        {message ? <span className="muted"> · {message}</span> : null}
      </div>
      <div className="field-label">Pairing code</div>
      <input
        className="text-field bridge-code"
        placeholder="e.g. K7Q-2MX"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && code.trim()) connectBridge(Number(port) || 7337, code);
        }}
      />
      <p className="muted small">Ask Claude to run the pageforge_status tool and it will tell you the code. The code is also saved in .pageforge/bridge.json in your user folder.</p>
      <details>
        <summary className="muted small">Advanced</summary>
        <div className="field-label">Port</div>
        <input className="text-field" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.stopPropagation()} />
      </details>
      <div className="modal-actions">
        {status !== 'off' ? (
          <button className="btn ghost" onClick={disconnectBridge}>
            Disconnect
          </button>
        ) : null}
        <button className="btn primary" disabled={!code.trim()} onClick={() => connectBridge(Number(port) || 7337, code)}>
          {status === 'connected' ? 'Reconnect' : 'Connect'}
        </button>
      </div>
    </Modal>
  );
}
