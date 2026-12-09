import { useMemo, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { useStore, set, toast } from '../../store/store';
import { nodeCss, selectionHtml, exportSingleHtml } from '../../export/html';
import { useSelNodes } from './common';
import { Section } from '../controls';
import { layoutMap } from '../../doc/geometry';
import { rgba } from '../../doc/model';
import { fontStack } from '../../render/fonts';

function copy(text: string, what: string) {
  navigator.clipboard.writeText(text).then(() => toast(`${what} copied`));
}

export function CodePanel() {
  const nodes = useSelNodes();
  const doc = useStore((s) => s.doc);
  const pageId = useStore((s) => s.pageId);
  useStore((s) => s.layoutVersion);
  const [tab, setTab] = useState<'css' | 'html'>('css');
  const n = nodes[0];
  const css = useMemo(() => (n ? nodeCss(doc, n.id) : ''), [doc, n]);
  const fragment = useMemo(() => (n && tab === 'html' ? selectionHtml(doc, n.id) : null), [doc, n, tab]);
  if (!n) {
    const frames = doc.nodes[pageId].children.filter((c) => ['FRAME', 'COMPONENT', 'INSTANCE'].includes(doc.nodes[c].type));
    return (
      <div className="design-panel">
        <Section title="Code">
          <div className="empty-note">Select a layer to inspect its measurements and CSS, or export a whole frame as a web page.</div>
          {frames.map((f) => (
            <div key={f} className="row between" style={{ marginBottom: 4 }}>
              <span>{doc.nodes[f].name}</span>
              <button
                className="btn ghost small"
                onClick={() => {
                  const html = exportSingleHtml(doc, f);
                  const w = window.open('', '_blank');
                  if (w) {
                    w.document.open();
                    w.document.write(html);
                    w.document.close();
                  }
                }}
              >
                <ExternalLink size={12} /> Preview
              </button>
            </div>
          ))}
          <button className="btn primary full" onClick={() => set({ modal: 'export' })}>
            Export HTML / CSS…
          </button>
        </Section>
      </div>
    );
  }
  const box = layoutMap.get(n.id);
  const parentBox = n.parentId ? layoutMap.get(n.parentId) : undefined;
  const t = n.text;
  const colors = [...n.fills, ...n.strokes].filter((p) => p.type === 'SOLID' && p.visible);
  return (
    <div className="design-panel">
      <Section title="Inspect">
        <div className="inspect-grid">
          <span>Width</span>
          <b>{fmt(box?.w ?? n.width)}px</b>
          <span>Height</span>
          <b>{fmt(box?.h ?? n.height)}px</b>
          <span>Top</span>
          <b>{fmt(box && parentBox ? box.y - parentBox.y : n.y)}px</b>
          <span>Left</span>
          <b>{fmt(box && parentBox ? box.x - parentBox.x : n.x)}px</b>
          {n.rotation ? (
            <>
              <span>Rotation</span>
              <b>{fmt(n.rotation)}°</b>
            </>
          ) : null}
          {n.radius || n.radii ? (
            <>
              <span>Radius</span>
              <b>{n.radii ? n.radii.join(' ') : n.radius}px</b>
            </>
          ) : null}
          {n.opacity < 1 ? (
            <>
              <span>Opacity</span>
              <b>{Math.round(n.opacity * 100)}%</b>
            </>
          ) : null}
        </div>
      </Section>
      {t ? (
        <Section title="Typography">
          <div className="type-sample" style={{ fontFamily: fontStack(t.fontFamily), fontWeight: t.fontWeight, fontStyle: t.italic ? 'italic' : undefined }}>
            Ag
          </div>
          <div className="inspect-grid">
            <span>Font</span>
            <b>{t.fontFamily}</b>
            <span>Weight</span>
            <b>{t.fontWeight}</b>
            <span>Size</span>
            <b>{t.fontSize}px</b>
            <span>Line height</span>
            <b>{t.lineHeight.unit === 'AUTO' ? 'auto' : t.lineHeight.unit === 'PX' ? `${t.lineHeight.value}px` : `${t.lineHeight.value}%`}</b>
            <span>Letter spacing</span>
            <b>{t.letterSpacing.value}{t.letterSpacing.unit === 'PX' ? 'px' : '%'}</b>
          </div>
        </Section>
      ) : null}
      {colors.length ? (
        <Section title="Colors">
          {colors.map((p) => (
            <div key={p.id} className="paint-row" onClick={() => copy(rgba(p.color!, p.opacity), 'Color')} style={{ cursor: 'copy' }}>
              <span className="mini-swatch" style={{ background: rgba(p.color!, p.opacity) }} />
              <span>{p.color}</span>
              <span className="muted">{Math.round(p.opacity * 100)}%</span>
            </div>
          ))}
        </Section>
      ) : null}
      <Section
        title="Code"
        actions={
          <div className="segmented">
            <button className={tab === 'css' ? 'active' : ''} onClick={() => setTab('css')}>
              CSS
            </button>
            <button className={tab === 'html' ? 'active' : ''} onClick={() => setTab('html')}>
              HTML
            </button>
          </div>
        }
      >
        {tab === 'css' ? (
          <>
            <pre className="code-block">{css}</pre>
            <button className="btn full" onClick={() => copy(css, 'CSS')}>
              <Copy size={12} /> Copy CSS
            </button>
          </>
        ) : fragment ? (
          <>
            <pre className="code-block">{fragment.html}</pre>
            <button className="btn full" onClick={() => copy(fragment.html, 'HTML')}>
              <Copy size={12} /> Copy HTML
            </button>
            <pre className="code-block">{fragment.css}</pre>
            <button className="btn full" onClick={() => copy(fragment.css, 'CSS')}>
              <Copy size={12} /> Copy CSS
            </button>
          </>
        ) : null}
      </Section>
    </div>
  );
}

const fmt = (v: number) => String(Math.round(v * 100) / 100);
