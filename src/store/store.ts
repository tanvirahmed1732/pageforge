import { create } from 'zustand';
import { produce, enableMapSet, setAutoFreeze } from 'immer';
import type { DocData, Tool } from '../types';
import { createDoc } from '../doc/model';
import { postProcess } from './postprocess';
import { scheduleSave } from './persistence';

enableMapSet();
setAutoFreeze(false);

export type RightTab = 'design' | 'prototype' | 'code';
export type LeftTab = 'layers' | 'assets';
export type Modal = null | 'variables' | 'export' | 'shortcuts' | 'history' | 'styles' | 'settings';

export interface PresentState {
  frameId: string;
}

export interface ContextMenuState {
  x: number;
  y: number;
  kind: 'canvas' | 'layer';
}

export interface EditorState {
  fileId: string | null;
  doc: DocData;
  past: DocData[];
  future: DocData[];
  gestureBase: DocData | null;

  pageId: string;
  selection: string[];
  hoverId: string | null;
  tool: Tool;
  zoom: number;
  pan: { x: number; y: number };
  editingTextId: string | null;
  editingVectorId: string | null;
  vectorSel: { path: number; point: number }[];

  rightTab: RightTab;
  leftTab: LeftTab;
  showRulers: boolean;
  showLayoutGrids: boolean;
  showOutlines: boolean;
  showPixelGrid: boolean;
  snapToPixel: boolean;
  showComments: boolean;
  uiHidden: boolean;
  leftWidth: number;
  rightWidth: number;

  present: PresentState | null;
  modal: Modal;
  contextMenu: ContextMenuState | null;
  toast: string | null;
  layoutVersion: number;
  userName: string;
  activeCommentId: string | null;
}

const initialDoc = createDoc();

export const useStore = create<EditorState>(() => ({
  fileId: null,
  doc: initialDoc,
  past: [],
  future: [],
  gestureBase: null,

  pageId: initialDoc.pageIds[0],
  selection: [],
  hoverId: null,
  tool: 'MOVE',
  zoom: 1,
  pan: { x: 300, y: 120 },
  editingTextId: null,
  editingVectorId: null,
  vectorSel: [],

  rightTab: 'design',
  leftTab: 'layers',
  showRulers: true,
  showLayoutGrids: true,
  showOutlines: false,
  showPixelGrid: true,
  snapToPixel: true,
  showComments: true,
  uiHidden: false,
  leftWidth: 260,
  rightWidth: 280,

  present: null,
  modal: null,
  contextMenu: null,
  toast: null,
  layoutVersion: 0,
  userName: localStorage.getItem('pf:userName') || 'You',
  activeCommentId: null,
}));

export const get = () => useStore.getState();
export const set = (p: Partial<EditorState>) => useStore.setState(p);

const HISTORY_LIMIT = 200;

/**
 * Apply a change to the document. Every edit goes through here so undo/redo,
 * group bounds, component instances and autosave all stay consistent.
 */
export function update(recipe: (d: DocData) => void, opts: { history?: boolean } = {}) {
  const s = get();
  const prev = s.doc;
  let next = produce(prev, (d) => {
    recipe(d);
  });
  if (next === prev) return;
  next = postProcess(prev, next);
  next = { ...next, updatedAt: Date.now() };
  const record = opts.history !== false && !s.gestureBase;
  set({
    doc: next,
    ...(record ? { past: [...s.past, prev].slice(-HISTORY_LIMIT), future: [] } : {}),
  });
  scheduleSave();
}

/** Start a continuous interaction (drag/resize). Intermediate updates are not recorded. */
export function beginGesture() {
  const s = get();
  if (!s.gestureBase) set({ gestureBase: s.doc });
}

export function endGesture() {
  const s = get();
  if (!s.gestureBase) return;
  const base = s.gestureBase;
  if (base !== s.doc) set({ past: [...s.past, base].slice(-HISTORY_LIMIT), future: [], gestureBase: null });
  else set({ gestureBase: null });
}

export function cancelGesture() {
  const s = get();
  if (!s.gestureBase) return;
  set({ doc: s.gestureBase, gestureBase: null });
}

function sanitizeSelection(doc: DocData, sel: string[]) {
  return sel.filter((id) => doc.nodes[id]);
}

export function undo() {
  const s = get();
  if (!s.past.length) return;
  const prev = s.past[s.past.length - 1];
  const pageId = prev.nodes[s.pageId] ? s.pageId : prev.pageIds[0];
  set({
    doc: prev,
    past: s.past.slice(0, -1),
    future: [s.doc, ...s.future],
    selection: sanitizeSelection(prev, s.selection),
    pageId,
    editingTextId: null,
  });
  scheduleSave();
}

export function redo() {
  const s = get();
  if (!s.future.length) return;
  const next = s.future[0];
  const pageId = next.nodes[s.pageId] ? s.pageId : next.pageIds[0];
  set({
    doc: next,
    past: [...s.past, s.doc],
    future: s.future.slice(1),
    selection: sanitizeSelection(next, s.selection),
    pageId,
    editingTextId: null,
  });
  scheduleSave();
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string) {
  set({ toast: msg });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => set({ toast: null }), 2200);
}

export function loadDocument(doc: DocData, fileId: string) {
  set({
    doc,
    fileId,
    past: [],
    future: [],
    gestureBase: null,
    pageId: doc.pageIds[0],
    selection: [],
    editingTextId: null,
    editingVectorId: null,
    present: null,
    modal: null,
  });
}
