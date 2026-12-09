import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import type { DocData } from '../types';

export interface FileMeta {
  id: string;
  name: string;
  updatedAt: number;
  createdAt: number;
  thumb?: string;
}

export interface VersionEntry {
  id: string;
  name: string;
  at: number;
  auto: boolean;
}

const INDEX = 'pf:files';
const fileKey = (id: string) => `pf:file:${id}`;
const versionsKey = (id: string) => `pf:versions:${id}`;
const versionDocKey = (fileId: string, vid: string) => `pf:version:${fileId}:${vid}`;

export async function listFiles(): Promise<FileMeta[]> {
  const list = ((await idbGet(INDEX)) as FileMeta[] | undefined) ?? [];
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadFile(id: string): Promise<DocData | undefined> {
  return (await idbGet(fileKey(id))) as DocData | undefined;
}

export async function saveFile(doc: DocData, fileId: string) {
  await idbSet(fileKey(fileId), doc);
  const list = ((await idbGet(INDEX)) as FileMeta[] | undefined) ?? [];
  const i = list.findIndex((f) => f.id === fileId);
  const meta: FileMeta = { id: fileId, name: doc.name, updatedAt: Date.now(), createdAt: doc.createdAt };
  if (i >= 0) list[i] = { ...list[i], ...meta };
  else list.push(meta);
  await idbSet(INDEX, list);
}

export async function setThumb(fileId: string, thumb: string) {
  const list = ((await idbGet(INDEX)) as FileMeta[] | undefined) ?? [];
  const i = list.findIndex((f) => f.id === fileId);
  if (i >= 0) {
    list[i].thumb = thumb;
    await idbSet(INDEX, list);
  }
}

export async function deleteFile(id: string) {
  await idbDel(fileKey(id));
  const versions = ((await idbGet(versionsKey(id))) as VersionEntry[] | undefined) ?? [];
  for (const v of versions) await idbDel(versionDocKey(id, v.id));
  await idbDel(versionsKey(id));
  const list = ((await idbGet(INDEX)) as FileMeta[] | undefined) ?? [];
  await idbSet(
    INDEX,
    list.filter((f) => f.id !== id),
  );
}

export async function renameFile(id: string, name: string) {
  const doc = await loadFile(id);
  if (!doc) return;
  doc.name = name;
  await saveFile(doc, id);
}

// ---------- version history ----------

export async function listVersions(fileId: string): Promise<VersionEntry[]> {
  return (((await idbGet(versionsKey(fileId))) as VersionEntry[] | undefined) ?? []).sort((a, b) => b.at - a.at);
}

export async function saveVersion(fileId: string, doc: DocData, name: string, auto = false) {
  const id = Math.random().toString(36).slice(2, 10);
  const list = ((await idbGet(versionsKey(fileId))) as VersionEntry[] | undefined) ?? [];
  list.push({ id, name, at: Date.now(), auto });
  // keep at most 30 automatic versions
  const autos = list.filter((v) => v.auto).sort((a, b) => a.at - b.at);
  while (autos.length > 30) {
    const old = autos.shift()!;
    list.splice(list.indexOf(old), 1);
    await idbDel(versionDocKey(fileId, old.id));
  }
  await idbSet(versionDocKey(fileId, id), doc);
  await idbSet(versionsKey(fileId), list);
}

export async function loadVersion(fileId: string, vid: string): Promise<DocData | undefined> {
  return (await idbGet(versionDocKey(fileId, vid))) as DocData | undefined;
}

export async function deleteVersion(fileId: string, vid: string) {
  const list = ((await idbGet(versionsKey(fileId))) as VersionEntry[] | undefined) ?? [];
  await idbSet(
    versionsKey(fileId),
    list.filter((v) => v.id !== vid),
  );
  await idbDel(versionDocKey(fileId, vid));
}

// ---------- autosave ----------

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let lastAutoVersion = 0;
let saving: Promise<void> | null = null;
export const saveState = { status: 'saved' as 'saved' | 'saving' | 'unsaved', listeners: new Set<() => void>() };

function setStatus(s: typeof saveState.status) {
  saveState.status = s;
  saveState.listeners.forEach((l) => l());
}

export function scheduleSave() {
  setStatus('unsaved');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 600);
}

export async function flushSave() {
  clearTimeout(saveTimer);
  // imported lazily to avoid a circular import at module init
  const { useStore } = await import('./store');
  const s = useStore.getState();
  if (!s.fileId) return;
  if (saving) await saving;
  setStatus('saving');
  saving = (async () => {
    await saveFile(s.doc, s.fileId!);
    if (Date.now() - lastAutoVersion > 10 * 60 * 1000) {
      lastAutoVersion = Date.now();
      await saveVersion(s.fileId!, s.doc, 'Autosave', true);
    }
  })();
  await saving;
  saving = null;
  setStatus('saved');
}

window.addEventListener('beforeunload', (e) => {
  if (saveState.status !== 'saved') {
    flushSave();
    e.preventDefault();
  }
});
