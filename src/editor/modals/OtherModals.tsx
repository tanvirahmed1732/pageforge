import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useStore, set, get, loadDocument, toast } from '../../store/store';
import { deleteStyle, updateStyle } from '../../store/actions';
import { listVersions, loadVersion, saveVersion, deleteVersion, flushSave, type VersionEntry } from '../../store/persistence';
import { Modal } from './Modal';
import { StylePreview } from '../LeftPanel';
import { commands } from '../commands';

export function StylesModal() {
  const styles = useStore((s) => s.doc.styles);
  const close = () => set({ modal: null });
  const groups: [string, typeof styles][] = [
    ['Color styles', styles.filter((s) => s.type === 'FILL')],
    ['Text styles', styles.filter((s) => s.type === 'TEXT')],
    ['Effect styles', styles.filter((s) => s.type === 'EFFECT')],
    ['Grid styles', styles.filter((s) => s.type === 'GRID')],
  ];
  return (
    <Modal title="Local styles" onClose={close} width={520}>
      {!styles.length ? <div className="empty-note">No styles yet. Create them from the style buttons in the Fill, Text and Effects sections.</div> : null}
      {groups.map(([title, list]) =>
        list.length ? (
          <div key={title} style={{ marginBottom: 12 }}>
            <div className="field-label">{title}</div>
            {list.map((s) => (
              <div key={s.id} className="style-row">
                <StylePreview style={s} />
                <input className="inline-rename grow" value={s.name} onChange={(e) => updateStyle(s.id, { name: e.target.value })} />
                <input className="text-field" placeholder="Description" value={s.description ?? ''} onChange={(e) => updateStyle(s.id, { description: e.target.value })} />
                <button className="icon-btn small" title="Delete style" onClick={() => deleteStyle(s.id)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        ) : null,
      )}
    </Modal>
  );
}

export function HistoryModal() {
  const fileId = useStore((s) => s.fileId);
  const [list, setList] = useState<VersionEntry[]>([]);
  const [name, setName] = useState('');
  const refresh = () => fileId && listVersions(fileId).then(setList);
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId]);
  const close = () => set({ modal: null });
  if (!fileId) return null;
  return (
    <Modal title="Version history" onClose={close} width={480}>
      <div className="row" style={{ gap: 6, marginBottom: 12 }}>
        <input className="text-field grow" placeholder="Name this version, e.g. Homepage v2" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          className="btn primary"
          onClick={async () => {
            await saveVersion(fileId, get().doc, name.trim() || `Version ${new Date().toLocaleString()}`);
            setName('');
            refresh();
            toast('Version saved');
          }}
        >
          Save version
        </button>
      </div>
      <div className="version-list">
        <div className="version-row current">
          <b>Current version</b>
          <span className="muted small">Autosaved</span>
        </div>
        {list.map((v) => (
          <div key={v.id} className="version-row">
            <div>
              <b>{v.name}</b>
              <div className="muted small">{new Date(v.at).toLocaleString()}</div>
            </div>
            <div className="row" style={{ gap: 4 }}>
              <button
                className="btn ghost small"
                onClick={async () => {
                  if (!confirm(`Restore "${v.name}"? The current state is saved as a version first.`)) return;
                  await saveVersion(fileId, get().doc, 'Before restore', false);
                  const doc = await loadVersion(fileId, v.id);
                  if (doc) {
                    loadDocument({ ...doc, id: get().doc.id }, fileId);
                    await flushSave();
                    toast('Version restored');
                  }
                  close();
                }}
              >
                Restore
              </button>
              <button
                className="icon-btn small"
                title="Delete version"
                onClick={async () => {
                  await deleteVersion(fileId, v.id);
                  refresh();
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

const SHORTCUT_GROUPS: [string, [string, string][]][] = [
  ['Tools', [['Move', 'V'], ['Scale', 'K'], ['Frame', 'F / A'], ['Section', 'Shift+S'], ['Slice', 'S'], ['Rectangle', 'R'], ['Ellipse', 'O'], ['Line', 'L'], ['Arrow', 'Shift+L'], ['Pen', 'P'], ['Pencil', 'Shift+P'], ['Text', 'T'], ['Hand', 'H / hold Space'], ['Comment', 'C'], ['Place image', 'Ctrl+Shift+K']]],
  ['Selection', [['Select all', 'Ctrl+A'], ['Deep select', 'Ctrl+click'], ['Select children', 'Enter'], ['Select parent', 'Shift+Enter'], ['Next / previous sibling', 'Tab / Shift+Tab'], ['Measure distance', 'hold Alt'], ['Duplicate while dragging', 'Alt+drag'], ['Keep parent while dragging', 'Ctrl+drag'], ['Resize from centre', 'Alt+drag handle'], ['Keep proportions', 'Shift+drag handle'], ['Ignore constraints', 'Ctrl+drag handle']]],
  ['Canvas', [['Zoom in / out', 'Ctrl + / Ctrl -'], ['Zoom to fit', 'Shift+1'], ['Zoom to selection', 'Shift+2'], ['Zoom to 100%', 'Shift+0'], ['Pan', 'Space+drag, middle mouse, scroll'], ['Rulers', 'Shift+R'], ['Layout grids', 'Ctrl+Shift+4'], ['Outline mode', 'Ctrl+Shift+Y'], ['Hide UI', 'Ctrl+\\'], ['Present', 'Ctrl+Alt+Enter']]],
  ['Text', [['Edit text', 'Enter or double-click'], ['Finish editing', 'Esc'], ['Bold', 'Ctrl+B'], ['Italic', 'Ctrl+I'], ['Underline', 'Ctrl+U'], ['Font size up / down', 'Ctrl+Shift+> / <']]],
];

export function ShortcutsModal() {
  const close = () => set({ modal: null });
  const objectCmds = ['copy', 'paste', 'duplicate', 'delete', 'undo', 'redo', 'group', 'ungroup', 'frameSel', 'autoLayout', 'removeAutoLayout', 'createComponent', 'detach', 'mask', 'flatten', 'bringForward', 'sendBackward', 'bringFront', 'sendBack', 'flipH', 'flipV', 'hide', 'lock', 'rename', 'alignLeft', 'alignHCenter', 'alignRight', 'alignTop', 'alignVCenter', 'alignBottom', 'distH', 'distV', 'tidy', 'saveFile', 'openFile', 'export', 'copyPng'];
  return (
    <Modal title="Keyboard shortcuts" onClose={close} width={820}>
      <div className="shortcut-grid">
        {SHORTCUT_GROUPS.map(([title, items]) => (
          <div key={title}>
            <div className="field-label">{title}</div>
            {items.map(([l, k]) => (
              <div key={l} className="shortcut-row">
                <span>{l}</span>
                <kbd>{k}</kbd>
              </div>
            ))}
          </div>
        ))}
        <div>
          <div className="field-label">Edit and arrange</div>
          {objectCmds.map((c) =>
            commands[c]?.shortcut ? (
              <div key={c} className="shortcut-row">
                <span>{commands[c].label}</span>
                <kbd>{commands[c].shortcut}</kbd>
              </div>
            ) : null,
          )}
        </div>
      </div>
    </Modal>
  );
}

export function SettingsModal() {
  const userName = useStore((s) => s.userName);
  const close = () => set({ modal: null });
  return (
    <Modal title="Settings" onClose={close} width={420}>
      <div className="field-label">Your name (shown on comments)</div>
      <input
        className="text-field"
        value={userName}
        onChange={(e) => {
          set({ userName: e.target.value });
          localStorage.setItem('pf:userName', e.target.value);
        }}
      />
      <p className="muted small" style={{ marginTop: 12 }}>
        Files are saved automatically in this browser. Use File → Save to computer to share a .pageforge file with a teammate, and File → Open to load one.
      </p>
    </Modal>
  );
}
