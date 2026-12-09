import { get, set, undo, redo, toast } from '../store/store';
import * as A from '../store/actions';
import { flushSave } from '../store/persistence';
import { downloadDocFile, openDocFile, newFileAndOpen } from './fileio';
import { startPresent } from './Toolbar';
import { enterVectorEdit } from './interactions';

export interface Command {
  label: string;
  shortcut?: string;
  run: () => void;
  enabled?: () => boolean;
  checked?: () => boolean;
}

const hasSel = () => get().selection.length > 0;
const multiSel = () => get().selection.length > 1;
const selNode = () => {
  const s = get();
  return s.selection.length === 1 ? s.doc.nodes[s.selection[0]] : undefined;
};
const isInstance = () => selNode()?.type === 'INSTANCE';
const toggle = (key: 'showRulers' | 'showLayoutGrids' | 'showOutlines' | 'showPixelGrid' | 'snapToPixel' | 'showComments' | 'uiHidden') => () => set({ [key]: !get()[key] } as never);

export const commands: Record<string, Command> = {
  // file
  newFile: { label: 'New design file', run: () => newFileAndOpen() },
  openFile: { label: 'Open file…', shortcut: 'Ctrl+O', run: () => openDocFile() },
  saveFile: { label: 'Save to computer…', shortcut: 'Ctrl+S', run: () => downloadDocFile() },
  goHome: { label: 'Back to files', run: () => flushSave().then(() => (location.hash = '#/')) },
  placeImage: {
    label: 'Place image…',
    shortcut: 'Ctrl+Shift+K',
    run: () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*,.svg';
      input.multiple = true;
      input.onchange = () => input.files && A.placeImages(Array.from(input.files));
      input.click();
    },
  },
  export: { label: 'Export…', shortcut: 'Ctrl+Shift+E', run: () => set({ modal: 'export' }) },
  versionHistory: { label: 'Version history', run: () => set({ modal: 'history' }) },
  variables: { label: 'Local variables', run: () => set({ modal: 'variables' }) },
  styles: { label: 'Local styles', run: () => set({ modal: 'styles' }) },
  shortcuts: { label: 'Keyboard shortcuts', shortcut: 'Ctrl+Shift+?', run: () => set({ modal: 'shortcuts' }) },
  settings: { label: 'Settings', run: () => set({ modal: 'settings' }) },
  present: { label: 'Present', shortcut: 'Ctrl+Alt+Enter', run: () => startPresent() },

  // edit
  undo: { label: 'Undo', shortcut: 'Ctrl+Z', run: undo, enabled: () => get().past.length > 0 },
  redo: { label: 'Redo', shortcut: 'Ctrl+Shift+Z / Ctrl+Y', run: redo, enabled: () => get().future.length > 0 },
  copy: { label: 'Copy', shortcut: 'Ctrl+C', run: () => A.copySelection(), enabled: hasSel },
  cut: { label: 'Cut', shortcut: 'Ctrl+X', run: A.cutSelection, enabled: hasSel },
  paste: { label: 'Paste', shortcut: 'Ctrl+V', run: () => pasteFromClipboard(false) },
  pasteInPlace: { label: 'Paste to replace / in place', shortcut: 'Ctrl+Shift+V', run: () => pasteFromClipboard(true) },
  copyCss: { label: 'Copy as CSS', run: () => import('../export/html').then((m) => m.copySelectionCss()), enabled: hasSel },
  copySvg: { label: 'Copy as SVG', run: () => import('../export/image').then((m) => m.copySelectionSvg()), enabled: hasSel },
  copyPng: { label: 'Copy as PNG', shortcut: 'Ctrl+Shift+C', run: () => import('../export/image').then((m) => m.copySelectionPng()), enabled: hasSel },
  duplicate: { label: 'Duplicate', shortcut: 'Ctrl+D', run: A.duplicateSelection, enabled: hasSel },
  delete: { label: 'Delete', shortcut: 'Delete', run: A.deleteSelection, enabled: hasSel },
  selectAll: { label: 'Select all', shortcut: 'Ctrl+A', run: A.selectAll },
  selectNone: { label: 'Select none', shortcut: 'Esc', run: () => A.setSelection([]) },
  selectMatching: { label: 'Select all matching layers', shortcut: 'Ctrl+Alt+A', run: A.selectMatching, enabled: hasSel },
  selectParent: {
    label: 'Select parent',
    shortcut: 'Shift+Enter',
    run: () => {
      const n = selNode();
      if (n?.parentId && get().doc.nodes[n.parentId]?.type !== 'PAGE') A.setSelection([n.parentId]);
    },
  },
  selectChildren: {
    label: 'Select children',
    shortcut: 'Enter',
    run: () => {
      const n = selNode();
      if (!n) return;
      if (n.type === 'TEXT') return set({ editingTextId: n.id });
      if (n.type === 'VECTOR') return enterVectorEdit(n.id);
      if (n.children.length) A.setSelection([...n.children]);
    },
  },

  // view
  rulers: { label: 'Rulers', shortcut: 'Shift+R', run: toggle('showRulers'), checked: () => get().showRulers },
  layoutGrids: { label: 'Layout grids', shortcut: 'Ctrl+Shift+4', run: toggle('showLayoutGrids'), checked: () => get().showLayoutGrids },
  outlines: { label: 'Outline mode', shortcut: 'Ctrl+Shift+Y', run: toggle('showOutlines'), checked: () => get().showOutlines },
  pixelGrid: { label: 'Pixel grid', shortcut: "Ctrl+'", run: toggle('showPixelGrid'), checked: () => get().showPixelGrid },
  snapPixel: { label: 'Snap to pixel grid', shortcut: "Ctrl+Shift+'", run: toggle('snapToPixel'), checked: () => get().snapToPixel },
  comments: { label: 'Show comments', shortcut: 'Shift+C', run: toggle('showComments'), checked: () => get().showComments },
  hideUi: { label: 'Show / hide UI', shortcut: 'Ctrl+\\', run: toggle('uiHidden'), checked: () => !get().uiHidden },
  zoomIn: { label: 'Zoom in', shortcut: 'Ctrl++', run: A.zoomIn },
  zoomOut: { label: 'Zoom out', shortcut: 'Ctrl+-', run: A.zoomOut },
  zoomFit: { label: 'Zoom to fit', shortcut: 'Shift+1', run: A.zoomToFit },
  zoomSel: { label: 'Zoom to selection', shortcut: 'Shift+2', run: A.zoomToSelection },
  zoom100: { label: 'Zoom to 100%', shortcut: 'Shift+0', run: () => A.setZoom(1) },

  // object
  group: { label: 'Group selection', shortcut: 'Ctrl+G', run: () => A.groupSelection(), enabled: hasSel },
  ungroup: { label: 'Ungroup', shortcut: 'Ctrl+Shift+G', run: A.ungroupSelection, enabled: hasSel },
  frameSel: { label: 'Frame selection', shortcut: 'Ctrl+Alt+G', run: () => A.frameSelection(), enabled: hasSel },
  autoLayout: { label: 'Add auto layout', shortcut: 'Shift+A', run: A.addAutoLayout, enabled: hasSel },
  removeAutoLayout: {
    label: 'Remove auto layout',
    shortcut: 'Alt+Shift+A',
    run: () => A.removeAutoLayout(get().selection),
    enabled: () => !!selNode()?.layout && selNode()!.layout!.mode !== 'NONE',
  },
  createComponent: { label: 'Create component', shortcut: 'Ctrl+Alt+K', run: A.createComponent, enabled: hasSel },
  createMultiple: { label: 'Create multiple components', run: A.createMultipleComponents, enabled: multiSel },
  combineVariants: { label: 'Combine as variants', run: A.combineAsVariants, enabled: () => get().selection.some((id) => get().doc.nodes[id]?.type === 'COMPONENT') },
  detach: { label: 'Detach instance', shortcut: 'Ctrl+Alt+B', run: A.detachInstance, enabled: isInstance },
  resetOverrides: { label: 'Reset all changes', run: () => A.resetOverrides(get().selection), enabled: hasSel },
  mainComponent: { label: 'Go to main component', run: () => selNode() && A.goToMainComponent(selNode()!.id), enabled: isInstance },
  union: { label: 'Union selection', run: () => A.booleanOp('UNION'), enabled: hasSel },
  subtract: { label: 'Subtract selection', run: () => A.booleanOp('SUBTRACT'), enabled: hasSel },
  intersect: { label: 'Intersect selection', run: () => A.booleanOp('INTERSECT'), enabled: hasSel },
  exclude: { label: 'Exclude selection', run: () => A.booleanOp('EXCLUDE'), enabled: hasSel },
  flatten: { label: 'Flatten', shortcut: 'Ctrl+E', run: A.flattenSelection, enabled: hasSel },
  mask: { label: 'Use as mask', shortcut: 'Ctrl+Alt+M', run: A.useAsMask, enabled: hasSel },
  svgToVector: { label: 'Convert SVG to vector', run: () => selNode() && A.svgToVector(selNode()!.id), enabled: () => selNode()?.type === 'SVG' },
  editVector: { label: 'Edit vector points', run: () => selNode() && enterVectorEdit(selNode()!.id), enabled: () => !!selNode() && ['VECTOR', 'STAR', 'POLYGON', 'ELLIPSE', 'RECTANGLE', 'LINE'].includes(selNode()!.type) },
  bringForward: { label: 'Bring forward', shortcut: 'Ctrl+]', run: () => A.reorder('forward'), enabled: hasSel },
  sendBackward: { label: 'Send backward', shortcut: 'Ctrl+[', run: () => A.reorder('backward'), enabled: hasSel },
  bringFront: { label: 'Bring to front', shortcut: ']', run: () => A.reorder('front'), enabled: hasSel },
  sendBack: { label: 'Send to back', shortcut: '[', run: () => A.reorder('back'), enabled: hasSel },
  flipH: { label: 'Flip horizontal', shortcut: 'Shift+H', run: () => A.flip('x'), enabled: hasSel },
  flipV: { label: 'Flip vertical', shortcut: 'Shift+V', run: () => A.flip('y'), enabled: hasSel },
  hide: { label: 'Show / hide', shortcut: 'Ctrl+Shift+H', run: () => A.toggleVisible(), enabled: hasSel },
  lock: { label: 'Lock / unlock', shortcut: 'Ctrl+Shift+L', run: () => A.toggleLock(), enabled: hasSel },
  rename: {
    label: 'Rename',
    shortcut: 'Ctrl+R',
    run: () => {
      const id = get().selection[0];
      if (id) window.dispatchEvent(new CustomEvent('pf-rename', { detail: id }));
    },
    enabled: hasSel,
  },
  alignLeft: { label: 'Align left', shortcut: 'Alt+A', run: () => A.alignSelection('left'), enabled: hasSel },
  alignHCenter: { label: 'Align horizontal centers', shortcut: 'Alt+H', run: () => A.alignSelection('hcenter'), enabled: hasSel },
  alignRight: { label: 'Align right', shortcut: 'Alt+D', run: () => A.alignSelection('right'), enabled: hasSel },
  alignTop: { label: 'Align top', shortcut: 'Alt+W', run: () => A.alignSelection('top'), enabled: hasSel },
  alignVCenter: { label: 'Align vertical centers', shortcut: 'Alt+V', run: () => A.alignSelection('vcenter'), enabled: hasSel },
  alignBottom: { label: 'Align bottom', shortcut: 'Alt+S', run: () => A.alignSelection('bottom'), enabled: hasSel },
  distH: { label: 'Distribute horizontal spacing', shortcut: 'Alt+Shift+H', run: () => A.distributeSelection('h'), enabled: multiSel },
  distV: { label: 'Distribute vertical spacing', shortcut: 'Alt+Shift+V', run: () => A.distributeSelection('v'), enabled: multiSel },
  tidy: { label: 'Tidy up', shortcut: 'Ctrl+Alt+Shift+T', run: A.tidyUp, enabled: multiSel },
  setFlowStart: {
    label: 'Set as prototype starting frame',
    run: () => {
      const n = selNode();
      const s = get();
      if (n && n.parentId === s.pageId) A.setProps([s.pageId], { flowStartId: n.id });
      else toast('Select a top-level frame');
    },
    enabled: () => !!selNode(),
  },
};

export async function pasteFromClipboard(inPlace: boolean) {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const img = item.types.find((t) => t.startsWith('image/'));
      if (img) {
        const blob = await item.getType(img);
        await A.placeImages([new File([blob], 'Pasted image', { type: img })]);
        return;
      }
    }
    const text = await navigator.clipboard.readText();
    if (text.startsWith('pageforge-clipboard:')) return A.pasteClip(JSON.parse(text.slice('pageforge-clipboard:'.length)), inPlace);
    if (/^\s*<svg[\s>]/i.test(text)) return A.importSvg(text);
  } catch {
    /* clipboard permission denied: fall back to the internal clipboard */
  }
  A.pasteClip(undefined, inPlace);
}

export type MenuEntry = string | '-' | { label: string; items: MenuEntry[] };

export const MAIN_MENU: MenuEntry[] = [
  { label: 'File', items: ['newFile', 'openFile', 'saveFile', '-', 'placeImage', 'export', '-', 'versionHistory', '-', 'goHome'] },
  { label: 'Edit', items: ['undo', 'redo', '-', 'copy', 'cut', 'paste', 'pasteInPlace', 'duplicate', 'delete', '-', 'copyCss', 'copySvg', 'copyPng', '-', 'selectAll', 'selectMatching', 'selectNone'] },
  { label: 'View', items: ['rulers', 'layoutGrids', 'pixelGrid', 'snapPixel', 'outlines', 'comments', 'hideUi', '-', 'zoomIn', 'zoomOut', 'zoomFit', 'zoomSel', 'zoom100'] },
  {
    label: 'Object',
    items: [
      'group', 'ungroup', 'frameSel', '-', 'autoLayout', 'removeAutoLayout', '-', 'createComponent', 'createMultiple', 'combineVariants', 'detach', 'resetOverrides', 'mainComponent', '-',
      'mask', '-', 'bringForward', 'sendBackward', 'bringFront', 'sendBack', '-', 'flipH', 'flipV', '-', 'hide', 'lock', 'rename',
    ],
  },
  { label: 'Vector', items: ['union', 'subtract', 'intersect', 'exclude', '-', 'flatten', 'editVector', 'svgToVector'] },
  { label: 'Arrange', items: ['alignLeft', 'alignHCenter', 'alignRight', 'alignTop', 'alignVCenter', 'alignBottom', '-', 'distH', 'distV', 'tidy'] },
  { label: 'Prototype', items: ['present', 'setFlowStart'] },
  { label: 'Libraries', items: ['variables', 'styles'] },
  { label: 'Help', items: ['shortcuts', 'settings'] },
];

export const CONTEXT_MENU: MenuEntry[] = [
  'copy', 'paste', 'pasteInPlace', 'duplicate', 'delete', '-',
  { label: 'Copy/Paste as', items: ['copyCss', 'copySvg', 'copyPng'] },
  '-', 'selectMatching', 'selectParent', '-', 'bringFront', 'bringForward', 'sendBackward', 'sendBack', '-',
  'group', 'ungroup', 'frameSel', 'autoLayout', '-', 'createComponent', 'detach', 'mainComponent', 'resetOverrides', '-', 'mask',
  { label: 'Boolean', items: ['union', 'subtract', 'intersect', 'exclude', 'flatten'] },
  '-', 'flipH', 'flipV', 'hide', 'lock', 'rename', '-', 'setFlowStart',
];
