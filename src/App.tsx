import { useEffect, useState } from 'react';
import { Home } from './Home';
import { Editor } from './editor/Editor';
import { loadFile, flushSave, setThumb } from './store/persistence';
import { loadDocument, get } from './store/store';
import { initBridge } from './agent/bridge';

function parseHash() {
  const m = /^#\/file\/([\w-]+)/.exec(location.hash);
  return m ? m[1] : null;
}

async function saveThumbnail() {
  const s = get();
  if (!s.fileId) return;
  const page = s.doc.nodes[s.doc.pageIds[0]];
  const first = page?.children.find((c) => ['FRAME', 'COMPONENT', 'SECTION'].includes(s.doc.nodes[c]?.type));
  if (!first) return;
  const { thumbnail } = await import('./export/image');
  const t = await thumbnail(first);
  if (t) await setThumb(s.fileId, t);
}

export function App() {
  const [fileId, setFileId] = useState<string | null>(parseHash());
  const [loaded, setLoaded] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => initBridge(), []);

  useEffect(() => {
    const onHash = async () => {
      if (get().fileId) {
        await flushSave();
        await saveThumbnail().catch(() => {});
      }
      setFileId(parseHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!fileId) {
      setLoaded(null);
      return;
    }
    setMissing(false);
    loadFile(fileId).then((doc) => {
      if (!doc) {
        setMissing(true);
        return;
      }
      loadDocument(doc, fileId);
      document.title = `${doc.name} – PageForge`;
      setLoaded(fileId);
    });
  }, [fileId]);

  useEffect(() => {
    if (!fileId) document.title = 'PageForge';
  }, [fileId]);

  if (!fileId) return <Home />;
  if (missing)
    return (
      <div className="home">
        <main className="home-main">
          <h2>File not found in this browser</h2>
          <p className="muted">Files are stored in the browser they were made in. Ask the owner to send you the .pageforge file and open it from the home screen.</p>
          <button className="btn primary" onClick={() => (location.hash = '#/')}>
            Go to files
          </button>
        </main>
      </div>
    );
  if (loaded !== fileId) return <div className="loading">Loading…</div>;
  return <Editor key={fileId} />;
}
