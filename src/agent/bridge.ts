// Browser side of the Claude bridge: connects to the local PageForge MCP server over a
// WebSocket and runs the requested operations on the open document.
import { DOC_OPS, READ_OPS, OpError } from './ops';
import { get, set, update, undo, redo } from '../store/store';
import { flushSave, saveFile } from '../store/persistence';
import { zoomToSelection } from '../store/actions';
import { templateDoc, type Template } from '../editor/fileio';
import { uid } from '../doc/model';
import type { DocData } from '../types';

export type BridgeStatus = 'off' | 'connecting' | 'connected' | 'error';

interface Settings {
  port: number;
  code: string;
  enabled: boolean;
}

const KEY = 'pf:bridge';

export const UNREACHABLE = "Can't reach the PageForge MCP server on this computer. Start (or restart) Claude Code or Claude Desktop with PageForge set up; this tab keeps retrying and connects as soon as it's running.";

/** Pairing codes are 6 letters/digits, shown as ABC-123. */
export function normalizeCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(raw)) return null;
  return `${raw.slice(0, 3)}-${raw.slice(3)}`;
}

export const bridgeState = {
  status: 'off' as BridgeStatus,
  message: '',
  listeners: new Set<() => void>(),
};

function emit(status: BridgeStatus, message = '') {
  bridgeState.status = status;
  bridgeState.message = message;
  bridgeState.listeners.forEach((l) => l());
}

export function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { port: Number(s.port) || 7337, code: String(s.code || ''), enabled: !!s.enabled };
  } catch {
    return { port: 7337, code: '', enabled: false };
  }
}

function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

let ws: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;

export function connectBridge(port: number, code: string) {
  saveSettings({ port, code: code.trim().toUpperCase(), enabled: true });
  open();
}

export function disconnectBridge() {
  const s = loadSettings();
  saveSettings({ ...s, enabled: false });
  clearTimeout(retry);
  ws?.close();
  ws = null;
  emit('off');
}

/** Reconnect automatically on load if the user connected before. */
export function initBridge() {
  if (loadSettings().enabled) open();
}

function open() {
  clearTimeout(retry);
  const s = loadSettings();
  if (!s.enabled) return;
  ws?.close();
  emit('connecting');
  let socket: WebSocket;
  try {
    socket = new WebSocket(`ws://127.0.0.1:${s.port}`);
  } catch (e) {
    emit('error', (e as Error).message);
    return;
  }
  ws = socket;
  socket.onopen = () => socket.send(JSON.stringify({ type: 'hello', role: 'tab', code: s.code, client: clientInfo() }));
  socket.onmessage = async (ev) => {
    let msg: { type: string; id?: string; op?: string; args?: Record<string, unknown>; message?: string };
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (msg.type === 'welcome') emit('connected');
    else if (msg.type === 'error') {
      emit('error', msg.message ?? 'Connection refused');
      if (/code/i.test(msg.message ?? '')) saveSettings({ ...loadSettings(), enabled: false });
    } else if (msg.type === 'replaced') {
      emit('off', 'Another PageForge tab took over the connection');
      saveSettings({ ...loadSettings(), enabled: false });
    } else if (msg.type === 'request' && msg.id && msg.op) {
      try {
        const result = await handle(msg.op, msg.args ?? {});
        socket.send(JSON.stringify({ type: 'response', id: msg.id, ok: true, result }));
      } catch (e) {
        socket.send(JSON.stringify({ type: 'response', id: msg.id, ok: false, error: (e as Error).message }));
      }
    }
  };
  let opened = false;
  socket.addEventListener('open', () => (opened = true));
  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    if (loadSettings().enabled) {
      if (bridgeState.status !== 'error' || !opened) emit('connecting', UNREACHABLE);
      retry = setTimeout(open, 3000);
    }
  };
  socket.onerror = () => {
    /* onclose handles retry */
  };
}

function clientInfo() {
  const s = get();
  return { fileId: s.fileId, fileName: s.fileId ? s.doc.name : null, page: s.fileId ? s.doc.nodes[s.pageId]?.name : null };
}

function requireFile() {
  if (!get().fileId) throw new OpError('No file is open in PageForge. Open one in the browser, or call new_file / open_file first.');
}

async function waitForFile(id: string) {
  for (let i = 0; i < 60; i++) {
    if (get().fileId === id) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new OpError('The file did not open in time');
}

async function openDoc(doc: DocData) {
  await flushSave();
  const fileId = uid('f');
  doc.id = fileId;
  await saveFile(doc, fileId);
  location.hash = `#/file/${fileId}`;
  await waitForFile(fileId);
  return { fileId, name: doc.name };
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] ?? '');
    r.onerror = rej;
    r.readAsDataURL(b);
  });
}

function defaultTarget(): string {
  const s = get();
  if (s.selection[0]) {
    // screenshot the top-level frame that contains the selection
    let n = s.doc.nodes[s.selection[0]];
    while (n?.parentId && s.doc.nodes[n.parentId]?.type !== 'PAGE') n = s.doc.nodes[n.parentId];
    if (n) return n.id;
  }
  const first = s.doc.nodes[s.pageId].children[0];
  if (!first) throw new OpError('The current page is empty');
  return first;
}

async function handle(op: string, args: Record<string, unknown>): Promise<unknown> {
  const s = get();
  switch (op) {
    case 'status':
      return { ...clientInfo(), selection: s.selection.map((id) => ({ id, name: s.doc.nodes[id]?.name })), pages: s.fileId ? s.doc.pageIds.map((p) => ({ id: p, name: s.doc.nodes[p].name })) : [] };
    case 'get_selection':
      requireFile();
      return s.selection.map((id) => ({ id, type: s.doc.nodes[id]?.type, name: s.doc.nodes[id]?.name }));
    case 'select': {
      requireFile();
      const ids = (Array.isArray(args.ids) ? args.ids : args.ids ? [args.ids] : []).map(String).filter((id) => s.doc.nodes[id]);
      if (typeof args.pageId === 'string' && s.doc.nodes[args.pageId]?.type === 'PAGE') set({ pageId: args.pageId });
      else if (ids[0]) {
        let p = s.doc.nodes[ids[0]];
        while (p && p.type !== 'PAGE') p = s.doc.nodes[p.parentId!];
        if (p && p.id !== s.pageId) set({ pageId: p.id });
      }
      set({ selection: ids, editingTextId: null });
      if (args.zoom !== false) requestAnimationFrame(() => requestAnimationFrame(() => zoomToSelection()));
      return { selected: ids.length };
    }
    case 'history': {
      requireFile();
      const steps = Math.max(1, Math.min(50, Number(args.steps) || 1));
      for (let i = 0; i < steps; i++) (args.action === 'redo' ? redo : undo)();
      return { ok: true, canUndo: get().past.length, canRedo: get().future.length };
    }
    case 'screenshot': {
      requireFile();
      const id = typeof args.nodeId === 'string' ? args.nodeId : defaultTarget();
      const n = get().doc.nodes[id];
      if (!n) throw new OpError(`No layer "${id}"`);
      const max = Number(args.maxSize) || 1600;
      const scale = Math.min(Number(args.scale) || 1, max / Math.max(n.width, n.height, 1));
      const { renderNodeToBlob } = await import('../export/image');
      const blob = await renderNodeToBlob(id, 'PNG', Math.max(0.05, scale));
      return { name: n.name, mimeType: 'image/png', data: await blobToBase64(blob) };
    }
    case 'export_html': {
      requireFile();
      const { exportFrames, DEFAULT_OPTIONS } = await import('../export/html');
      const d = get().doc;
      const ids = Array.isArray(args.frameIds) && args.frameIds.length ? (args.frameIds as string[]) : d.nodes[get().pageId].children.filter((c) => ['FRAME', 'COMPONENT', 'INSTANCE'].includes(d.nodes[c].type));
      if (!ids.length) throw new OpError('No frames to export');
      const { pages, images } = exportFrames(d, ids, { ...DEFAULT_OPTIONS, rootWidth: args.fixedWidth ? 'fixed' : 'fluid', inlineImages: !!args.inlineImages });
      const imgs: Record<string, string> = {};
      for (const [imgId, path] of images) imgs[path] = d.images[imgId];
      return { pages, images: imgs };
    }
    case 'export_image': {
      requireFile();
      const { renderNodeToBlob } = await import('../export/image');
      const d = get().doc;
      const ids = Array.isArray(args.nodeIds) && args.nodeIds.length ? (args.nodeIds as string[]) : [defaultTarget()];
      const format = String(args.format ?? 'PNG').toUpperCase() as 'PNG';
      const out = [];
      for (const id of ids) {
        if (!d.nodes[id]) throw new OpError(`No layer "${id}"`);
        const blob = await renderNodeToBlob(id, format, Number(args.scale) || 1);
        out.push({ name: d.nodes[id].name, format, data: await blobToBase64(blob) });
      }
      return out;
    }
    case 'get_doc_json':
      requireFile();
      await flushSave();
      return get().doc;
    case 'load_doc': {
      const doc = args.doc as DocData;
      if (!doc || doc.version !== 1) throw new OpError('Not a PageForge document');
      if (typeof args.name === 'string') doc.name = args.name;
      return openDoc(doc);
    }
    case 'new_file': {
      const doc = templateDoc((String(args.template ?? 'blank') as Template) || 'blank', String(args.name ?? 'Untitled'));
      return openDoc(doc);
    }
  }
  if (!DOC_OPS[op]) throw new OpError(`Unknown operation "${op}"`);
  requireFile();
  const ctx = { pageId: get().pageId };
  if (READ_OPS.has(op)) return DOC_OPS[op](get().doc, args, ctx);
  let result: unknown;
  // if the op throws, immer discards the draft, so a failed op changes nothing
  update((d) => {
    result = DOC_OPS[op](d, args, ctx);
  });
  // show what Claude changed
  const createdIds = collectCreated(result);
  if (createdIds.length) set({ selection: createdIds.filter((id) => get().doc.nodes[id]) });
  return result;
}

function collectCreated(r: unknown): string[] {
  if (!r || typeof r !== 'object') return [];
  const c = (r as { created?: unknown }).created;
  if (Array.isArray(c)) return c.map((x) => (x as { id: string }).id).filter(Boolean);
  if (c && typeof c === 'object' && 'id' in c) return [(c as { id: string }).id];
  return [];
}
