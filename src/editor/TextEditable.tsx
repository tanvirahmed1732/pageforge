import { useLayoutEffect, useRef } from 'react';
import type { SceneNode } from '../types';
import { beginGesture, endGesture, get, set, update } from '../store/store';
import { removeNode } from '../doc/model';

/** In-place editor for a text layer. The DOM text is not managed by React while editing. */
export function TextEditable({ n, contentStyle }: { n: SceneNode; contentStyle?: Record<string, string> }) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const id = n.id;
  const initialChars = useRef(n.text?.characters ?? '');

  useLayoutEffect(() => {
    const el = ref.current!;
    el.innerText = n.text?.characters ?? '';
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    beginGesture();
    return () => finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function read() {
    return (ref.current?.innerText ?? '').replace(/\n$/, '');
  }

  function finish() {
    if (done.current) return;
    done.current = true;
    const chars = read();
    update((d) => {
      const node = d.nodes[id];
      if (!node?.text) return;
      node.text.characters = chars;
      if (!chars.trim() && !node.componentNodeId) {
        removeNode(d, id);
        return;
      }
      const prev = initialChars.current;
      if (node.name === 'Text' || node.name === prev.slice(0, 40) || !node.name) node.name = chars.split('\n')[0].slice(0, 40) || 'Text';
      if (node.componentNodeId && chars !== prev) node.overrides = [...new Set([...(node.overrides ?? []), 'text.characters'])];
    });
    endGesture();
    const s = get();
    if (s.editingTextId === id) set({ editingTextId: null });
    if (!s.doc.nodes[id]) set({ selection: s.selection.filter((x) => x !== id) });
  }

  return (
    <div
      ref={ref}
      className="pf-text-editing"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      style={{ ...(contentStyle as React.CSSProperties), outline: 'none', minWidth: 2, cursor: 'text', caretColor: 'auto' }}
      onInput={() => {
        const chars = read();
        update((d) => {
          const node = d.nodes[id];
          if (node?.text) node.text.characters = chars;
        });
      }}
      onBlur={finish}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          ref.current?.blur();
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        const text = e.clipboardData.getData('text/plain');
        document.execCommand('insertText', false, text);
      }}
    />
  );
}
