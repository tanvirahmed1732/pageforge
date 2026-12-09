import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { beginGesture, endGesture } from '../store/store';
import { hexToRgb, hsvToRgb, normalizeHex, rgbToHex, rgbToHsv } from '../doc/model';

/** Evaluate simple arithmetic typed into a number field ("100+20", "50%2"). */
function evalExpr(s: string, current: number): number | null {
  const t = s.trim();
  if (!t) return null;
  if (/^[-+*/]/.test(t) && !/^-\d/.test(t)) return evalExpr(`${current}${t}`, current);
  if (!/^[\d\s.+\-*/()]+$/.test(t)) return null;
  try {
    const v = Function(`"use strict";return (${t})`)() as number;
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

export function NumberField({
  value,
  onChange,
  label,
  icon,
  min,
  max,
  step = 1,
  suffix,
  mixed,
  title,
  width,
  precision = 2,
  disabled,
}: {
  value: number;
  onChange: (v: number, live?: boolean) => void;
  label?: string;
  icon?: React.ReactNode;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  mixed?: boolean;
  title?: string;
  width?: number | string;
  precision?: number;
  disabled?: boolean;
}) {
  const fmt = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 10 ** precision) / 10 ** precision) : '');
  const [text, setText] = useState(mixed ? 'Mixed' : fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(mixed ? 'Mixed' : fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, mixed]);
  const clampV = (v: number) => Math.max(min ?? -Infinity, Math.min(max ?? Infinity, v));
  const commit = () => {
    const v = evalExpr(text.replace(suffix ?? '', ''), value);
    if (v !== null) onChange(clampV(v));
    else setText(mixed ? 'Mixed' : fmt(value));
  };
  const scrub = (e: React.PointerEvent) => {
    if (disabled) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = mixed ? 0 : value;
    let moved = false;
    beginGesture();
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (Math.abs(dx) > 1) moved = true;
      const mult = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
      onChange(clampV(Math.round((start + dx * step * mult) * 100) / 100), true);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      endGesture();
      void moved;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <label className={`num-field${disabled ? ' disabled' : ''}`} style={{ width, flex: width !== undefined && typeof width === 'number' ? '0 0 auto' : undefined }} title={title}>
      {(label || icon) && (
        <span className="num-label" onPointerDown={scrub}>
          {icon ?? label}
        </span>
      )}
      <input
        value={text}
        disabled={disabled}
        onFocus={(e) => {
          focused.current = true;
          e.target.select();
        }}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            commit();
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'Escape') {
            setText(fmt(value));
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            const nv = clampV((mixed ? 0 : value) + d);
            onChange(nv);
            setText(fmt(nv));
          }
        }}
      />
      {suffix ? <span className="num-suffix">{suffix}</span> : null}
    </label>
  );
}

export function TextField({ value, onChange, placeholder, multiline, className }: { value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; className?: string }) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value);
  }, [value]);
  const props = {
    value: text,
    placeholder,
    className: `text-field ${className ?? ''}`,
    onFocus: () => (focused.current = true),
    onBlur: () => {
      focused.current = false;
      if (text !== value) onChange(text);
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText(e.target.value),
    onKeyDown: (e: React.KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !multiline) (e.target as HTMLInputElement).blur();
      if (e.key === 'Escape') {
        setText(value);
        (e.target as HTMLInputElement).blur();
      }
    },
  };
  return multiline ? <textarea rows={3} {...props} /> : <input {...props} />;
}

export function Select<T extends string | number>({ value, options, onChange, title, width, mixed }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; title?: string; width?: number | string; mixed?: boolean }) {
  return (
    <select
      className="select"
      title={title}
      style={{ width }}
      value={mixed ? '__mixed' : String(value)}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {mixed ? <option value="__mixed">Mixed</option> : null}
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function IconButton({ icon, onClick, title, active, disabled, className, small }: { icon: React.ReactNode; onClick?: (e: React.MouseEvent) => void; title?: string; active?: boolean; disabled?: boolean; className?: string; small?: boolean }) {
  return (
    <button className={`icon-btn${active ? ' active' : ''}${small ? ' small' : ''} ${className ?? ''}`} title={title} onClick={onClick} disabled={disabled} type="button">
      {icon}
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T | null; options: { value: T; icon: React.ReactNode; title: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.value} type="button" className={value === o.value ? 'active' : ''} title={o.title} onClick={() => onChange(o.value)}>
          {o.icon}
        </button>
      ))}
    </div>
  );
}

export function Section({ title, children, actions, collapsible, defaultOpen = true }: { title: string; children?: React.ReactNode; actions?: React.ReactNode; collapsible?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="panel-section">
      <div className="section-head">
        <span className={collapsible ? 'clickable' : ''} onClick={() => collapsible && setOpen(!open)}>
          {collapsible ? (open ? '▾ ' : '▸ ') : ''}
          {title}
        </span>
        <div className="section-actions">{actions}</div>
      </div>
      {open && children ? <div className="section-body">{children}</div> : null}
    </div>
  );
}

// ---------- popover ----------

export function Popover({ anchor, onClose, children, width = 240, placement = 'left' }: { anchor: HTMLElement | null; onClose: () => void; children: React.ReactNode; width?: number; placement?: 'left' | 'below' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const h = ref.current?.offsetHeight ?? 300;
    let x = placement === 'left' ? r.left - width - 12 : r.left;
    let y = placement === 'left' ? r.top - 20 : r.bottom + 6;
    x = Math.max(8, Math.min(window.innerWidth - width - 8, x));
    y = Math.max(8, Math.min(window.innerHeight - h - 8, y));
    setPos({ x, y });
  }, [anchor, width, placement]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    setTimeout(() => window.addEventListener('pointerdown', down), 0);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
    };
  }, [onClose, anchor]);
  return createPortal(
    <div ref={ref} className="popover" style={{ left: pos.x, top: pos.y, width }} onKeyDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  );
}

// ---------- colour picker ----------

export function ColorPicker({ color, opacity, onChange, docColors }: { color: string; opacity: number; onChange: (hex: string, opacity: number, live?: boolean) => void; docColors?: string[] }) {
  const rgb = hexToRgb(color);
  const [hsv, setHsv] = useState(() => rgbToHsv(rgb.r, rgb.g, rgb.b));
  const lastHex = useRef(color);
  useEffect(() => {
    if (color.toUpperCase() !== lastHex.current.toUpperCase()) {
      const c = hexToRgb(color);
      setHsv(rgbToHsv(c.r, c.g, c.b));
      lastHex.current = color;
    }
  }, [color]);
  const emit = (h: number, s: number, v: number, a = opacity, live = true) => {
    const c = hsvToRgb(h, s, v);
    const hex = rgbToHex(c.r, c.g, c.b);
    lastHex.current = hex;
    setHsv({ h, s, v });
    onChange(hex, a, live);
  };
  const drag = (e: React.PointerEvent, fn: (x: number, y: number) => void) => {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    beginGesture();
    const apply = (ev: { clientX: number; clientY: number }) => fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
    apply(e);
    const move = (ev: PointerEvent) => apply(ev);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      endGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const pure = hsvToRgb(hsv.h, 1, 1);
  const eye = async () => {
    const W = window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } };
    if (!W.EyeDropper) return;
    try {
      const res = await new W.EyeDropper().open();
      const hex = normalizeHex(res.sRGBHex);
      if (hex) {
        const c = hexToRgb(hex);
        const h2 = rgbToHsv(c.r, c.g, c.b);
        emit(h2.h, h2.s, h2.v, opacity, false);
      }
    } catch {
      /* cancelled */
    }
  };
  return (
    <div className="color-picker">
      <div className="sv-box" style={{ background: `rgb(${pure.r},${pure.g},${pure.b})` }} onPointerDown={(e) => drag(e, (x, y) => emit(hsv.h, x, 1 - y))}>
        <div className="sv-white" />
        <div className="sv-black" />
        <div className="sv-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        {'EyeDropper' in window ? (
          <button className="icon-btn" title="Pick a colour from the screen" onClick={eye}>
            ⌖
          </button>
        ) : null}
        <div style={{ flex: 1 }}>
          <div className="hue-bar" onPointerDown={(e) => drag(e, (x) => emit(x * 359.9, hsv.s, hsv.v))}>
            <div className="bar-knob" style={{ left: `${(hsv.h / 360) * 100}%` }} />
          </div>
          <div className="alpha-bar" style={{ ['--c' as string]: color }} onPointerDown={(e) => drag(e, (x) => onChange(lastHex.current, Math.round(x * 100) / 100, true))}>
            <div className="bar-knob" style={{ left: `${opacity * 100}%` }} />
          </div>
        </div>
      </div>
      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <HexInput value={color} onChange={(hex) => {
          const c = hexToRgb(hex);
          const h2 = rgbToHsv(c.r, c.g, c.b);
          emit(h2.h, h2.s, h2.v, opacity, false);
        }} />
        <NumberField value={Math.round(opacity * 100)} min={0} max={100} suffix="%" width={64} onChange={(v, live) => onChange(lastHex.current, v / 100, live)} />
      </div>
      {docColors?.length ? (
        <div className="doc-colors">
          {docColors.slice(0, 24).map((c) => (
            <button key={c} className="swatch-btn" style={{ background: c }} title={c} onClick={() => {
              const x = hexToRgb(c);
              const h2 = rgbToHsv(x.r, x.g, x.b);
              emit(h2.h, h2.s, h2.v, opacity, false);
            }} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function HexInput({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const [text, setText] = useState(value.replace('#', ''));
  useEffect(() => setText(value.replace('#', '').toUpperCase()), [value]);
  return (
    <input
      className="hex-input"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const h = normalizeHex(text);
        if (h) onChange(h);
        else setText(value.replace('#', ''));
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      onFocus={(e) => e.target.select()}
    />
  );
}

export function Swatch({ css, onClick, title }: { css: string; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; title?: string }) {
  return <button type="button" className="swatch" title={title} onClick={onClick} style={{ ['--sw' as string]: css }} />;
}
