import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useStore, set } from '../../store/store';
import { isFrameLike } from '../../doc/model';
import { downloadHtmlZip, exportSingleHtml, DEFAULT_OPTIONS, type HtmlExportOptions } from '../../export/html';
import type { ExportSetting } from '../../types';
import { Modal } from './Modal';

export function ExportDialog() {
  const doc = useStore((s) => s.doc);
  const pageId = useStore((s) => s.pageId);
  const selection = useStore((s) => s.selection);
  const allFrames = useMemo(
    () => doc.pageIds.flatMap((p) => doc.nodes[p].children.filter((c) => isFrameLike(doc.nodes[c])).map((c) => ({ id: c, page: doc.nodes[p].name, pageId: p }))),
    [doc],
  );
  const initial = selection.filter((id) => allFrames.some((f) => f.id === id));
  const [picked, setPicked] = useState<string[]>(initial.length ? initial : allFrames.filter((f) => f.pageId === pageId).map((f) => f.id));
  const [format, setFormat] = useState<'HTML' | ExportSetting['format']>('HTML');
  const [scale, setScale] = useState(2);
  const [opts, setOpts] = useState<HtmlExportOptions>(DEFAULT_OPTIONS);
  const [busy, setBusy] = useState(false);
  const close = () => set({ modal: null });

  const run = async () => {
    if (!picked.length) return;
    setBusy(true);
    try {
      if (format === 'HTML') await downloadHtmlZip(picked, opts);
      else {
        const { exportNodes } = await import('../../export/image');
        await exportNodes(picked, [{ id: 'x', format, scale: format === 'SVG' ? 1 : scale, suffix: '' }]);
      }
      close();
    } finally {
      setBusy(false);
    }
  };

  const preview = () => {
    const id = picked[0];
    if (!id) return;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.open();
    w.document.write(exportSingleHtml(doc, id, opts));
    w.document.close();
  };

  return (
    <Modal title="Export" onClose={close} width={560}>
      <div className="export-grid">
        <div>
          <div className="field-label">Frames</div>
          <div className="export-list">
            {doc.pageIds.map((p) => {
              const list = allFrames.filter((f) => f.pageId === p);
              if (!list.length) return null;
              return (
                <div key={p}>
                  <div className="asset-group">{doc.nodes[p].name}</div>
                  {list.map((f) => (
                    <label key={f.id} className="checkbox-row">
                      <input type="checkbox" checked={picked.includes(f.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, f.id] : picked.filter((x) => x !== f.id))} />
                      {doc.nodes[f.id].name}
                      <span className="muted small">
                        {Math.round(doc.nodes[f.id].width)}×{Math.round(doc.nodes[f.id].height)}
                      </span>
                    </label>
                  ))}
                </div>
              );
            })}
            {!allFrames.length ? <div className="empty-note">Draw a frame (F) first. Each frame exports as one web page.</div> : null}
          </div>
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            <button className="btn ghost small" onClick={() => setPicked(allFrames.map((f) => f.id))}>
              All
            </button>
            <button className="btn ghost small" onClick={() => setPicked([])}>
              None
            </button>
          </div>
        </div>
        <div>
          <div className="field-label">Format</div>
          <div className="format-grid">
            {(['HTML', 'PNG', 'JPG', 'WEBP', 'SVG', 'PDF'] as const).map((f) => (
              <button key={f} className={`format-btn${format === f ? ' active' : ''}`} onClick={() => setFormat(f)}>
                {f === 'HTML' ? 'HTML + CSS' : f}
              </button>
            ))}
          </div>
          {format === 'HTML' ? (
            <div className="export-options">
              <label className="checkbox-row">
                <input type="radio" checked={opts.rootWidth === 'fluid'} onChange={() => setOpts({ ...opts, rootWidth: 'fluid' })} /> Fluid width (page stretches to the browser)
              </label>
              <label className="checkbox-row">
                <input type="radio" checked={opts.rootWidth === 'fixed'} onChange={() => setOpts({ ...opts, rootWidth: 'fixed' })} /> Fixed width, centered
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={opts.semanticGuess} onChange={(e) => setOpts({ ...opts, semanticGuess: e.target.checked })} /> Guess headings (h1/h2/h3) from text size
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={opts.inlineImages} onChange={(e) => setOpts({ ...opts, inlineImages: e.target.checked })} /> Embed images in the HTML (no images folder)
              </label>
              <p className="muted small">
                You get a .zip with one .html and .css file per frame. The first frame becomes index.html. Prototype "navigate" links become real links between pages. Use auto layout for pages that reflow on any screen.
              </p>
              <button className="btn ghost" onClick={preview} disabled={!picked.length}>
                <ExternalLink size={13} /> Preview first frame in a new tab
              </button>
            </div>
          ) : format !== 'SVG' ? (
            <div className="export-options">
              <div className="field-label">Scale</div>
              <div className="format-grid">
                {[1, 2, 3, 4].map((s) => (
                  <button key={s} className={`format-btn${scale === s ? ' active' : ''}`} onClick={() => setScale(s)}>
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn ghost" onClick={close}>
          Cancel
        </button>
        <button className="btn primary" disabled={busy || !picked.length} onClick={run}>
          {busy ? 'Exporting…' : `Export ${picked.length} frame${picked.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </Modal>
  );
}
