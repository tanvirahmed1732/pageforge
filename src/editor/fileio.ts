import type { DocData } from '../types';
import { createDoc, createNode, solid, uid } from '../doc/model';
import { saveFile, flushSave } from '../store/persistence';
import { get, toast } from '../store/store';

export const FILE_EXT = '.pageforge';

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function safeName(s: string) {
  return s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Untitled';
}

export function downloadDocFile() {
  const doc = get().doc;
  downloadBlob(new Blob([JSON.stringify(doc)], { type: 'application/json' }), `${safeName(doc.name)}${FILE_EXT}`);
  toast('Saved to your computer');
}

/** Validate a document loaded from a file the user picked. */
export function parseDoc(text: string): DocData {
  const d = JSON.parse(text) as DocData;
  if (!d || typeof d !== 'object' || d.version !== 1 || !Array.isArray(d.pageIds) || typeof d.nodes !== 'object') throw new Error('Not a PageForge file');
  for (const p of d.pageIds) if (!d.nodes[p] || d.nodes[p].type !== 'PAGE') throw new Error('The file has a broken page list');
  d.images = d.images ?? {};
  d.styles = d.styles ?? [];
  d.collections = d.collections ?? [];
  d.variables = d.variables ?? [];
  d.comments = d.comments ?? [];
  return d;
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((res) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => res(input.files?.[0] ?? null);
    input.click();
  });
}

export async function importDocFromFile(file: File): Promise<string> {
  const doc = parseDoc(await file.text());
  const fileId = uid('f');
  doc.id = fileId;
  doc.name = doc.name || file.name.replace(/\.[^.]+$/, '');
  await saveFile(doc, fileId);
  return fileId;
}

export async function openDocFile() {
  const file = await pickFile(`${FILE_EXT},.json`);
  if (!file) return;
  try {
    await flushSave();
    const id = await importDocFromFile(file);
    location.hash = `#/file/${id}`;
  } catch (e) {
    toast(`Could not open that file: ${(e as Error).message}`);
  }
}

export type Template = 'blank' | 'desktop' | 'mobile' | 'responsive';

export function templateDoc(t: Template, name: string): DocData {
  const doc = createDoc(name);
  const page = doc.nodes[doc.pageIds[0]];
  const add = (n: ReturnType<typeof createNode>) => {
    n.parentId = page.id;
    doc.nodes[n.id] = n;
    page.children.push(n.id);
  };
  if (t === 'desktop' || t === 'responsive') add(createNode('FRAME', { name: 'Desktop', x: 0, y: 0, width: 1440, height: 1024, fills: [solid('#FFFFFF')] }));
  if (t === 'responsive') add(createNode('FRAME', { name: 'Tablet', x: 1540, y: 0, width: 768, height: 1024, fills: [solid('#FFFFFF')] }));
  if (t === 'mobile' || t === 'responsive') add(createNode('FRAME', { name: 'Mobile', x: t === 'responsive' ? 2408 : 0, y: 0, width: 390, height: 844, fills: [solid('#FFFFFF')] }));
  return doc;
}

export async function newFileAndOpen(t: Template = 'blank', name = 'Untitled') {
  await flushSave();
  const doc = templateDoc(t, name);
  const fileId = uid('f');
  doc.id = fileId;
  await saveFile(doc, fileId);
  location.hash = `#/file/${fileId}`;
}
