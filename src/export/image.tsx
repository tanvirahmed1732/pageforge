import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { toCanvas, toSvg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import type { ExportSetting } from '../types';
import { NodeView, RenderCtx } from '../render/NodeView';
import { get, toast } from '../store/store';
import { downloadBlob, safeName } from '../editor/fileio';

async function renderOffscreen(id: string): Promise<{ el: HTMLElement; cleanup: () => void }> {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-200000px;top:0;pointer-events:none;';
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      <RenderCtx.Provider value={{ mode: 'present', modes: {}, props: {}, rot: 0 }}>
        <div style={{ position: 'relative' }}>
          <NodeView id={id} />
        </div>
      </RenderCtx.Provider>,
    ),
  );
  await document.fonts.ready;
  const imgs = Array.from(host.querySelectorAll('img, image')) as HTMLImageElement[];
  await Promise.all(imgs.map((i) => (i.decode ? i.decode().catch(() => {}) : Promise.resolve())));
  await new Promise((r) => setTimeout(r, 60));
  const el = host.querySelector(`[data-id="${id}"]`) as HTMLElement;
  return {
    el,
    cleanup: () => {
      root.unmount();
      host.remove();
    },
  };
}

function captureOptions(el: HTMLElement, scale: number, bg?: string) {
  return {
    width: el.offsetWidth,
    height: el.offsetHeight,
    pixelRatio: scale,
    backgroundColor: bg,
    style: { left: '0px', top: '0px', right: 'auto', bottom: 'auto', margin: '0', position: 'relative', transform: 'none' },
    filter: (node: HTMLElement) => !node.classList?.contains('pf-editor-only'),
  };
}

export async function renderNodeToBlob(id: string, format: ExportSetting['format'], scale: number): Promise<Blob> {
  const { el, cleanup } = await renderOffscreen(id);
  try {
    if (!el) throw new Error('Layer could not be rendered');
    if (format === 'SVG') {
      const url = await toSvg(el, captureOptions(el, 1));
      const text = decodeURIComponent(url.split(',')[1] ?? '');
      return new Blob([text], { type: 'image/svg+xml' });
    }
    const canvas = await toCanvas(el, captureOptions(el, scale, format === 'JPG' || format === 'PDF' ? '#ffffff' : undefined));
    if (format === 'PDF') {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const pdf = new jsPDF({ orientation: w > h ? 'landscape' : 'portrait', unit: 'px', format: [w, h], hotfixes: ['px_scaling'] });
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h);
      return pdf.output('blob');
    }
    const mime = format === 'JPG' ? 'image/jpeg' : format === 'WEBP' ? 'image/webp' : 'image/png';
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Export failed'))), mime, 0.92));
  } finally {
    cleanup();
  }
}

const EXT: Record<ExportSetting['format'], string> = { PNG: 'png', JPG: 'jpg', WEBP: 'webp', SVG: 'svg', PDF: 'pdf' };

export async function exportNodes(ids: string[], override?: ExportSetting[]) {
  const doc = get().doc;
  const files: { name: string; blob: Blob }[] = [];
  const used = new Set<string>();
  try {
    for (const id of ids) {
      const n = doc.nodes[id];
      if (!n) continue;
      const settings = override ?? (n.exportSettings.length ? n.exportSettings : [{ id: 'd', format: 'PNG', scale: 1, suffix: '' } as ExportSetting]);
      for (const s of settings) {
        const blob = await renderNodeToBlob(id, s.format, s.scale);
        let name = `${safeName(n.name)}${s.suffix}.${EXT[s.format]}`;
        let k = 2;
        while (used.has(name)) name = `${safeName(n.name)}${s.suffix}-${k++}.${EXT[s.format]}`;
        used.add(name);
        files.push({ name, blob });
      }
    }
  } catch (e) {
    toast(`Export failed: ${(e as Error).message}`);
    return;
  }
  if (!files.length) return;
  if (files.length === 1) downloadBlob(files[0].blob, files[0].name);
  else {
    const zip = new JSZip();
    files.forEach((f) => zip.file(f.name, f.blob));
    downloadBlob(await zip.generateAsync({ type: 'blob' }), `${safeName(doc.name)}-export.zip`);
  }
  toast(`Exported ${files.length} file${files.length > 1 ? 's' : ''}`);
}

export async function copySelectionPng() {
  const id = get().selection[0];
  if (!id) return;
  try {
    const blob = await renderNodeToBlob(id, 'PNG', 2);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Copied as PNG');
  } catch (e) {
    toast(`Copy failed: ${(e as Error).message}`);
  }
}

export async function copySelectionSvg() {
  const id = get().selection[0];
  if (!id) return;
  const blob = await renderNodeToBlob(id, 'SVG', 1);
  await navigator.clipboard.writeText(await blob.text());
  toast('Copied as SVG');
}

/** Small preview image of a frame (for the file browser). */
export async function thumbnail(id: string, maxW = 320): Promise<string | null> {
  const n = get().doc.nodes[id];
  if (!n) return null;
  try {
    const { el, cleanup } = await renderOffscreen(id);
    try {
      const scale = Math.min(1, maxW / Math.max(1, el.offsetWidth));
      const canvas = await toCanvas(el, captureOptions(el, scale, '#ffffff'));
      return canvas.toDataURL('image/jpeg', 0.7);
    } finally {
      cleanup();
    }
  } catch {
    return null;
  }
}
