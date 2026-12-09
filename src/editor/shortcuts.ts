import { get, set, undo, redo } from '../store/store';
import { setUI, ui } from '../store/ui';
import * as A from '../store/actions';
import { commands } from './commands';
import { selectTool } from './Toolbar';
import { finishPen, penActive, deleteVectorPoints, normalizeVector, updateMeasures, enterVectorEdit } from './interactions';

function isEditable(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

function run(id: string) {
  const c = commands[id];
  if (c && (!c.enabled || c.enabled())) c.run();
}

function textSelection() {
  const s = get();
  return s.selection.filter((id) => s.doc.nodes[id]?.type === 'TEXT');
}

function onKeyDown(e: KeyboardEvent) {
  const s = get();
  if (e.key === 'Alt') {
    setUI({ altDown: true });
    updateMeasures();
    e.preventDefault();
  }
  if (isEditable(e.target)) return;
  if (s.present || s.modal) return;
  const mod = e.ctrlKey || e.metaKey;
  // Use the letter printed on the key (works on QWERTZ/AZERTY); fall back to the physical key
  // when the layout produces a non-Latin character or Alt changes it (macOS Option, Bangla layouts).
  const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.code.startsWith('Digit') ? e.code.slice(5) : e.key;

  if (e.code === 'Space' && !mod) {
    if (!ui().spaceDown) setUI({ spaceDown: true });
    e.preventDefault();
    return;
  }

  const handled = () => e.preventDefault();

  // ---- with Ctrl / Cmd ----
  if (mod) {
    const shift = e.shiftKey;
    const alt = e.altKey;
    switch (letter) {
      case 'z':
        handled();
        return shift ? redo() : undo();
      case 'd':
        handled();
        return run('duplicate');
      case 'g':
        handled();
        return run(alt ? 'frameSel' : shift ? 'ungroup' : 'group');
      case 'a':
        handled();
        return run(alt ? 'selectMatching' : 'selectAll');
      case 'k':
        handled();
        return run(shift ? 'placeImage' : alt ? 'createComponent' : 'createComponent');
      case 'b':
        handled();
        if (alt) return run('detach');
        if (textSelection().length) {
          const bold = s.doc.nodes[textSelection()[0]].text!.fontWeight >= 600;
          return A.setText(textSelection(), { fontWeight: bold ? 400 : 700 });
        }
        return;
      case 'i':
        if (textSelection().length) {
          handled();
          return A.setText(textSelection(), { italic: !s.doc.nodes[textSelection()[0]].text!.italic });
        }
        return;
      case 'u':
        if (textSelection().length) {
          handled();
          const u = s.doc.nodes[textSelection()[0]].text!.decoration === 'underline';
          return A.setText(textSelection(), { decoration: u ? 'none' : 'underline' });
        }
        return;
      case 'e':
        handled();
        return run(shift ? 'export' : 'flatten');
      case 'm':
        if (alt) {
          handled();
          return run('mask');
        }
        return;
      case 'r':
        handled();
        return run('rename');
      case 's':
        handled();
        return run('saveFile');
      case 'o':
        handled();
        return run('openFile');
      case 'y':
        handled();
        // Ctrl+Y is redo on Windows; outline mode lives on Ctrl+Shift+Y
        return shift ? run('outlines') : redo();
      case 'h':
        if (shift) {
          handled();
          return run('hide');
        }
        return;
      case 'l':
        if (shift) {
          handled();
          return run('lock');
        }
        return;
      case 'c':
        if (shift) {
          handled();
          return run('copyPng');
        }
        return; // plain copy goes through the native copy event
      case 'v':
        if (shift) {
          handled();
          return run('pasteInPlace');
        }
        return;
      case '4':
        if (shift) {
          handled();
          return run('layoutGrids');
        }
        return;
      case '0':
        handled();
        return A.setZoom(1);
      case '1':
        handled();
        return A.zoomToFit();
      case '2':
        handled();
        return A.zoomToSelection();
    }
    switch (e.key) {
      case ']':
        handled();
        return run('bringForward');
      case '[':
        handled();
        return run('sendBackward');
      case '\\':
        handled();
        return run('hideUi');
      case "'":
        handled();
        return run(shift ? 'snapPixel' : 'pixelGrid');
      case '+':
      case '=':
        handled();
        return A.zoomIn();
      case '-':
        handled();
        return A.zoomOut();
      case 'Enter':
        if (alt) {
          handled();
          return run('present');
        }
        return;
      case '?':
      case '/':
        if (shift) {
          handled();
          return run('shortcuts');
        }
        return;
      case '>':
      case '.':
        if (shift && textSelection().length) {
          handled();
          return A.setText(textSelection(), { fontSize: s.doc.nodes[textSelection()[0]].text!.fontSize + 1 });
        }
        return;
      case '<':
      case ',':
        if (shift && textSelection().length) {
          handled();
          return A.setText(textSelection(), { fontSize: Math.max(1, s.doc.nodes[textSelection()[0]].text!.fontSize - 1) });
        }
        return;
    }
    return;
  }

  // ---- Alt combos (alignment) ----
  if (e.altKey) {
    const map: Record<string, string> = e.shiftKey ? { h: 'distH', v: 'distV', a: 'removeAutoLayout' } : { a: 'alignLeft', h: 'alignHCenter', d: 'alignRight', w: 'alignTop', v: 'alignVCenter', s: 'alignBottom' };
    if (map[letter]) {
      handled();
      return run(map[letter]);
    }
    return;
  }

  // ---- single keys ----
  switch (e.key) {
    case 'Escape':
      handled();
      if (penActive()) return finishPen(false);
      if (s.editingVectorId) {
        normalizeVector(s.editingVectorId);
        return set({ editingVectorId: null, vectorSel: [] });
      }
      if (s.contextMenu) return set({ contextMenu: null });
      if (s.tool !== 'MOVE') return selectTool('MOVE');
      if (s.selection.length) {
        const p = s.doc.nodes[s.selection[0]]?.parentId;
        if (p && s.doc.nodes[p]?.type !== 'PAGE') return A.setSelection([p]);
        return A.setSelection([]);
      }
      return;
    case 'Delete':
    case 'Backspace':
      handled();
      if (s.editingVectorId && deleteVectorPoints()) return;
      return run('delete');
    case 'Enter':
      handled();
      if (penActive()) return finishPen(false);
      if (s.editingVectorId) {
        normalizeVector(s.editingVectorId);
        return set({ editingVectorId: null, vectorSel: [] });
      }
      if (e.shiftKey) return run('selectParent');
      return run('selectChildren');
    case 'Tab': {
      handled();
      const id = s.selection[0];
      const n = id ? s.doc.nodes[id] : undefined;
      if (!n?.parentId) return;
      const sibs = s.doc.nodes[n.parentId].children;
      const i = sibs.indexOf(id);
      const next = sibs[(i + (e.shiftKey ? -1 : 1) + sibs.length) % sibs.length];
      return A.setSelection([next]);
    }
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'ArrowUp':
    case 'ArrowDown': {
      handled();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      return A.nudge(dx, dy);
    }
    case ']':
      handled();
      return run('bringFront');
    case '[':
      handled();
      return run('sendBack');
  }

  if (e.shiftKey) {
    switch (letter) {
      case '1':
        handled();
        return A.zoomToFit();
      case '2':
        handled();
        return A.zoomToSelection();
      case '0':
        handled();
        return A.setZoom(1);
      case 'r':
        handled();
        return run('rulers');
      case 'a':
        handled();
        return run('autoLayout');
      case 'h':
        handled();
        return run('flipH');
      case 'v':
        handled();
        return run('flipV');
      case 'c':
        handled();
        return run('comments');
      case 's':
        handled();
        return selectTool('SECTION');
      case 'l':
        handled();
        return selectTool('ARROW');
      case 'p':
        handled();
        return selectTool('PENCIL');
    }
    return;
  }

  // opacity with number keys: 1 = 10% ... 0 = 100%
  if (/^[0-9]$/.test(letter) && s.selection.length) {
    handled();
    const v = letter === '0' ? 1 : Number(letter) / 10;
    return A.setProps(s.selection, { opacity: v });
  }

  const tools: Record<string, Parameters<typeof selectTool>[0]> = {
    v: 'MOVE',
    k: 'SCALE',
    f: 'FRAME',
    a: 'FRAME',
    s: 'SLICE',
    r: 'RECTANGLE',
    o: 'ELLIPSE',
    l: 'LINE',
    p: 'PEN',
    t: 'TEXT',
    h: 'HAND',
    c: 'COMMENT',
  };
  if (tools[letter]) {
    handled();
    if (letter === 'p' && s.selection.length === 1 && s.doc.nodes[s.selection[0]]?.type === 'VECTOR' && s.editingVectorId) return enterVectorEdit(s.selection[0]);
    return selectTool(tools[letter]);
  }
}

function onKeyUp(e: KeyboardEvent) {
  if (e.code === 'Space') setUI({ spaceDown: false });
  if (e.key === 'Alt') {
    setUI({ altDown: false, measures: [] });
  }
}

function onCopy(e: ClipboardEvent) {
  if (isEditable(e.target) || get().present) return;
  const text = A.copySelection();
  if (text) {
    e.clipboardData?.setData('text/plain', text);
    e.preventDefault();
  }
}

function onCut(e: ClipboardEvent) {
  if (isEditable(e.target) || get().present) return;
  const text = A.copySelection();
  if (text) {
    e.clipboardData?.setData('text/plain', text);
    e.preventDefault();
    A.deleteSelection();
  }
}

function onPaste(e: ClipboardEvent) {
  if (isEditable(e.target) || get().present || get().modal) return;
  A.handlePasteEvent(e);
}

export function installShortcuts() {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => setUI({ spaceDown: false, altDown: false, measures: [] }));
  document.addEventListener('copy', onCopy);
  document.addEventListener('cut', onCut);
  document.addEventListener('paste', onPaste);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('copy', onCopy);
    document.removeEventListener('cut', onCut);
    document.removeEventListener('paste', onPaste);
  };
}
