import { useStore } from '../store/store';
import { nodeAABB, unionRects } from '../doc/geometry';
import { startGuideFromRuler } from './interactions';
import { viewport } from '../store/actions';

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];

export function Rulers() {
  const zoom = useStore((s) => s.zoom);
  const pan = useStore((s) => s.pan);
  const selection = useStore((s) => s.selection);
  const doc = useStore((s) => s.doc);
  useStore((s) => s.layoutVersion);
  const step = STEPS.find((s) => s * zoom >= 60) ?? 10000;
  const sel = selection.length ? unionRects(selection.filter((id) => doc.nodes[id]).map((id) => nodeAABB(doc, id))) : null;

  const ticks = (len: number, offset: number) => {
    const start = Math.floor(-offset / zoom / step) * step;
    const end = (len - offset) / zoom;
    const out: number[] = [];
    for (let v = start; v <= end; v += step) out.push(v);
    return out;
  };

  return (
    <>
      <div className="ruler top" onPointerDown={(e) => startGuideFromRuler(e, 'y')}>
        {sel ? <div className="ruler-sel" style={{ left: pan.x - 20 + sel.x * zoom, width: sel.w * zoom }} /> : null}
        {ticks(viewport.w, pan.x).map((v) => (
          <div key={v} className="tick" style={{ left: pan.x - 20 + v * zoom }}>
            <span>{v}</span>
          </div>
        ))}
        {sel ? (
          <>
            <span className="ruler-num" style={{ left: pan.x - 20 + sel.x * zoom }}>
              {Math.round(sel.x)}
            </span>
            <span className="ruler-num" style={{ left: pan.x - 20 + (sel.x + sel.w) * zoom }}>
              {Math.round(sel.x + sel.w)}
            </span>
          </>
        ) : null}
      </div>
      <div className="ruler left" onPointerDown={(e) => startGuideFromRuler(e, 'x')}>
        {sel ? <div className="ruler-sel" style={{ top: pan.y - 20 + sel.y * zoom, height: sel.h * zoom }} /> : null}
        {ticks(viewport.h, pan.y).map((v) => (
          <div key={v} className="tick" style={{ top: pan.y - 20 + v * zoom }}>
            <span>{v}</span>
          </div>
        ))}
        {sel ? (
          <>
            <span className="ruler-num" style={{ top: pan.y - 20 + sel.y * zoom }}>
              {Math.round(sel.y)}
            </span>
            <span className="ruler-num" style={{ top: pan.y - 20 + (sel.y + sel.h) * zoom }}>
              {Math.round(sel.y + sel.h)}
            </span>
          </>
        ) : null}
      </div>
      <div className="ruler-corner" />
    </>
  );
}
