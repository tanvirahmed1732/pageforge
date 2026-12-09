import { useEffect, useState } from 'react';
import { Plus, Upload, Trash2, Copy, Monitor, Smartphone, LayoutTemplate, MoreHorizontal, Pencil } from 'lucide-react';
import { listFiles, deleteFile, loadFile, saveFile, renameFile, type FileMeta } from './store/persistence';
import { newFileAndOpen, importDocFromFile, pickFile, FILE_EXT, type Template } from './editor/fileio';
import { uid } from './doc/model';
import { BridgeButton } from './agent/BridgeButton';

function ago(t: number) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'Edited just now';
  if (s < 3600) return `Edited ${Math.round(s / 60)} minutes ago`;
  if (s < 86400) return `Edited ${Math.round(s / 3600)} hours ago`;
  return `Edited ${new Date(t).toLocaleDateString()}`;
}

const TEMPLATES: { t: Template; label: string; desc: string; icon: React.ReactNode }[] = [
  { t: 'blank', label: 'Blank file', desc: 'Empty canvas', icon: <Plus size={22} /> },
  { t: 'desktop', label: 'Desktop page', desc: '1440 × 1024 frame', icon: <Monitor size={22} /> },
  { t: 'mobile', label: 'Mobile page', desc: '390 × 844 frame', icon: <Smartphone size={22} /> },
  { t: 'responsive', label: 'Responsive set', desc: 'Desktop, tablet and mobile frames', icon: <LayoutTemplate size={22} /> },
];

export function Home() {
  const [files, setFiles] = useState<FileMeta[]>([]);
  const [menu, setMenu] = useState<string | null>(null);
  const [error, setError] = useState('');
  const refresh = () => listFiles().then(setFiles);
  useEffect(() => {
    refresh();
  }, []);

  const importFile = async () => {
    const f = await pickFile(`${FILE_EXT},.json`);
    if (!f) return;
    try {
      const id = await importDocFromFile(f);
      location.hash = `#/file/${id}`;
    } catch (e) {
      setError(`Could not open that file: ${(e as Error).message}`);
    }
  };

  return (
    <div
      className="home"
      onDragOver={(e) => e.preventDefault()}
      onDrop={async (e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (!f) return;
        try {
          const id = await importDocFromFile(f);
          location.hash = `#/file/${id}`;
        } catch (err) {
          setError(`Could not open that file: ${(err as Error).message}`);
        }
      }}
    >
      <header className="home-header">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} width={28} height={28} alt="" />
          <span>PageForge</span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <BridgeButton />
          <button className="btn" onClick={importFile}>
            <Upload size={14} /> Open .pageforge file
          </button>
          <button className="btn primary" onClick={() => newFileAndOpen('blank')}>
            <Plus size={14} /> New design
          </button>
        </div>
      </header>
      <main className="home-main">
        {error ? <div className="error-banner" onClick={() => setError('')}>{error}</div> : null}
        <h2>Start something new</h2>
        <div className="template-grid">
          {TEMPLATES.map((t) => (
            <button key={t.t} className="template-card" onClick={() => newFileAndOpen(t.t, t.t === 'blank' ? 'Untitled' : t.label)}>
              <div className="template-icon">{t.icon}</div>
              <div>
                <b>{t.label}</b>
                <div className="muted small">{t.desc}</div>
              </div>
            </button>
          ))}
        </div>
        <h2>Recent files</h2>
        {!files.length ? (
          <div className="empty-state">
            <p>No files yet. Designs are saved automatically in this browser. To share with a teammate, use File → Save to computer and send them the .pageforge file. They open it here with "Open .pageforge file", or by dropping it on this page.</p>
          </div>
        ) : (
          <div className="file-grid">
            {files.map((f) => (
              <div key={f.id} className="file-card" onClick={() => (location.hash = `#/file/${f.id}`)}>
                <div className="file-thumb" style={f.thumb ? { backgroundImage: `url(${f.thumb})` } : undefined}>
                  {!f.thumb ? <span className="file-thumb-letter">{f.name.slice(0, 1).toUpperCase()}</span> : null}
                </div>
                <div className="file-meta">
                  <div>
                    <b>{f.name}</b>
                    <div className="muted small">{ago(f.updatedAt)}</div>
                  </div>
                  <button
                    className="icon-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenu(menu === f.id ? null : f.id);
                    }}
                  >
                    <MoreHorizontal size={16} />
                  </button>
                </div>
                {menu === f.id ? (
                  <div className="menu file-menu" onClick={(e) => e.stopPropagation()} onMouseLeave={() => setMenu(null)}>
                    <button
                      className="menu-item"
                      onClick={async () => {
                        const name = prompt('Rename file', f.name);
                        if (name?.trim()) await renameFile(f.id, name.trim());
                        setMenu(null);
                        refresh();
                      }}
                    >
                      <Pencil size={12} /> Rename
                    </button>
                    <button
                      className="menu-item"
                      onClick={async () => {
                        const doc = await loadFile(f.id);
                        if (doc) {
                          const id = uid('f');
                          await saveFile({ ...doc, id, name: `${doc.name} (copy)`, createdAt: Date.now() }, id);
                        }
                        setMenu(null);
                        refresh();
                      }}
                    >
                      <Copy size={12} /> Duplicate
                    </button>
                    <button
                      className="menu-item danger"
                      onClick={async () => {
                        if (!confirm(`Delete "${f.name}"? This cannot be undone.`)) return;
                        await deleteFile(f.id);
                        setMenu(null);
                        refresh();
                      }}
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
