import { useState } from 'react';
import { useStore, update, set, get } from '../store/store';
import { useUI, setUI } from '../store/ui';
import { uid } from '../doc/model';

function timeAgo(t: number) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(t).toLocaleDateString();
}

export function CommentsLayer() {
  const comments = useStore((s) => s.doc.comments);
  const pageId = useStore((s) => s.pageId);
  const show = useStore((s) => s.showComments);
  const tool = useStore((s) => s.tool);
  const active = useStore((s) => s.activeCommentId);
  const zoom = useStore((s) => s.zoom);
  const pan = useStore((s) => s.pan);
  const composer = useUI((s) => s.composer);
  if (!show && tool !== 'COMMENT') return null;
  const list = comments.filter((c) => c.pageId === pageId && (!c.resolved || active === c.id));
  return (
    <>
      {list.map((c, i) => (
        <div
          key={c.id}
          data-comment={c.id}
          className={`comment-pin${active === c.id ? ' active' : ''}${c.resolved ? ' resolved' : ''}`}
          style={{ left: pan.x + c.x * zoom, top: pan.y + c.y * zoom - 32 }}
          onPointerDown={(e) => {
            e.stopPropagation();
            set({ activeCommentId: active === c.id ? null : c.id });
          }}
        >
          {i + 1}
        </div>
      ))}
      {active && list.some((c) => c.id === active) ? <Thread id={active} /> : null}
      {composer ? <Composer x={composer.x} y={composer.y} /> : null}
    </>
  );
}

function Composer({ x, y }: { x: number; y: number }) {
  const [text, setText] = useState('');
  const zoom = useStore((s) => s.zoom);
  const pan = useStore((s) => s.pan);
  const submit = () => {
    if (!text.trim()) return setUI({ composer: null });
    const s = get();
    const id = uid('c');
    update((d) => {
      d.comments.push({ id, pageId: s.pageId, x, y, author: s.userName, text: text.trim(), at: Date.now(), resolved: false, replies: [] });
    });
    setUI({ composer: null });
    set({ activeCommentId: id });
  };
  return (
    <div className="comment-pop" style={{ left: pan.x + x * zoom + 18, top: pan.y + y * zoom - 20 }} onPointerDown={(e) => e.stopPropagation()}>
      <textarea
        autoFocus
        placeholder="Add a comment"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
          if (e.key === 'Escape') setUI({ composer: null });
        }}
      />
      <div className="row end">
        <button className="btn ghost" onClick={() => setUI({ composer: null })}>
          Cancel
        </button>
        <button className="btn primary" onClick={submit}>
          Post
        </button>
      </div>
    </div>
  );
}

function Thread({ id }: { id: string }) {
  const c = useStore((s) => s.doc.comments.find((x) => x.id === id));
  const zoom = useStore((s) => s.zoom);
  const pan = useStore((s) => s.pan);
  const user = useStore((s) => s.userName);
  const [reply, setReply] = useState('');
  if (!c) return null;
  const send = () => {
    if (!reply.trim()) return;
    update((d) => {
      d.comments.find((x) => x.id === id)?.replies.push({ id: uid('cr'), author: user, text: reply.trim(), at: Date.now() });
    });
    setReply('');
  };
  return (
    <div className="comment-pop" style={{ left: pan.x + c.x * zoom + 18, top: pan.y + c.y * zoom - 20 }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="row between">
        <strong>Comment</strong>
        <div className="row">
          <button
            className="btn ghost small"
            title={c.resolved ? 'Reopen' : 'Resolve'}
            onClick={() =>
              update((d) => {
                const x = d.comments.find((q) => q.id === id);
                if (x) x.resolved = !x.resolved;
              })
            }
          >
            {c.resolved ? 'Reopen' : '✓ Resolve'}
          </button>
          <button
            className="btn ghost small"
            title="Delete"
            onClick={() => {
              update((d) => {
                d.comments = d.comments.filter((q) => q.id !== id);
              });
              set({ activeCommentId: null });
            }}
          >
            Delete
          </button>
          <button className="btn ghost small" onClick={() => set({ activeCommentId: null })}>
            ✕
          </button>
        </div>
      </div>
      {[{ id: c.id, author: c.author, text: c.text, at: c.at }, ...c.replies].map((m) => (
        <div key={m.id} className="comment-msg">
          <div className="comment-meta">
            <span className="avatar">{m.author.slice(0, 1).toUpperCase()}</span>
            <b>{m.author}</b> <span className="muted">{timeAgo(m.at)}</span>
          </div>
          <div className="comment-text">{m.text}</div>
        </div>
      ))}
      <textarea
        placeholder="Reply"
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      />
    </div>
  );
}
