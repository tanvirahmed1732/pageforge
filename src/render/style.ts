import type { DocData, Effect, Paint, SceneNode } from '../types';
import { rgba } from '../doc/model';
import { fontStack } from './fonts';
import { cssVarName, findVar } from './variables';

export type CSS = Record<string, string>;

export interface StyleEnv {
  doc: DocData;
  mode: 'editor' | 'present' | 'export';
  imageUrl: (id: string) => string;
  /** Export only: emit var(--token) for bound properties. */
  useCssVars?: boolean;
}

export type NodeKind = 'box' | 'svg' | 'text' | 'svgraw' | 'group';

export interface NodeStyles {
  kind: NodeKind;
  box: CSS;
  fillLayers: CSS[];
  content?: CSS;
}

const px = (v: number) => `${+v.toFixed(2)}px`;

export function nodeKind(n: SceneNode): NodeKind {
  switch (n.type) {
    case 'TEXT':
      return 'text';
    case 'SVG':
      return 'svgraw';
    case 'GROUP':
      return 'group';
    case 'POLYGON':
    case 'STAR':
    case 'LINE':
    case 'VECTOR':
    case 'BOOLEAN':
      return 'svg';
    case 'ELLIPSE':
      return n.arc && (n.arc.sweep < 360 || n.arc.inner > 0) ? 'svg' : 'box';
    default:
      return 'box';
  }
}

export function isInFlow(n: SceneNode, parent: SceneNode | undefined) {
  return !!parent && parent.type !== 'PAGE' && !!parent.layout && parent.layout.mode !== 'NONE' && !n.absolute;
}

function stopList(p: Paint) {
  return (p.stops ?? [])
    .slice()
    .sort((a, b) => a.pos - b.pos)
    .map((s) => `${rgba(s.color, s.opacity * p.opacity)} ${+(s.pos * 100).toFixed(2)}%`)
    .join(', ');
}

export function paintToCssImage(p: Paint, env: StyleEnv): string | null {
  switch (p.type) {
    case 'SOLID': {
      const c = rgba(p.color ?? '#000000', p.opacity);
      return `linear-gradient(${c}, ${c})`;
    }
    case 'GRADIENT_LINEAR':
      return `linear-gradient(${p.angle ?? 180}deg, ${stopList(p)})`;
    case 'GRADIENT_RADIAL':
      return `radial-gradient(50% 50% at 50% 50%, ${stopList(p)})`;
    case 'GRADIENT_DIAMOND':
      return `radial-gradient(closest-side at 50% 50%, ${stopList(p)})`;
    case 'GRADIENT_ANGULAR':
      return `conic-gradient(from ${p.angle ?? 0}deg at 50% 50%, ${stopList(p)})`;
    case 'IMAGE':
      return p.imageId ? `url("${env.imageUrl(p.imageId)}")` : null;
  }
}

export function imageSize(p: Paint): { size: string; repeat: string } {
  switch (p.scaleMode) {
    case 'FIT':
      return { size: 'contain', repeat: 'no-repeat' };
    case 'STRETCH':
      return { size: '100% 100%', repeat: 'no-repeat' };
    case 'TILE':
      return { size: `${p.tileScale ?? 100}% auto`, repeat: 'repeat' };
    default:
      return { size: 'cover', repeat: 'no-repeat' };
  }
}

export function imageFilterCss(p: Paint): string {
  const f = p.filters;
  if (!f) return '';
  const parts: string[] = [];
  if (f.exposure) parts.push(`brightness(${1 + f.exposure / 100})`);
  if (f.contrast) parts.push(`contrast(${1 + f.contrast / 100})`);
  if (f.saturation) parts.push(`saturate(${1 + f.saturation / 100})`);
  if (f.temperature) parts.push(`sepia(${Math.max(0, f.temperature) / 200}) hue-rotate(${-f.temperature / 10}deg)`);
  if (f.tint) parts.push(`hue-rotate(${f.tint / 4}deg)`);
  if (f.highlights) parts.push(`brightness(${1 + f.highlights / 300})`);
  if (f.shadows) parts.push(`contrast(${1 - f.shadows / 300})`);
  return parts.join(' ');
}

function needsLayer(p: Paint) {
  return (p.type === 'IMAGE' && (p.opacity < 1 || !!imageFilterCss(p))) || (p.blendMode && p.blendMode !== 'normal');
}

function bound(n: SceneNode, key: string, value: string, env: StyleEnv): string {
  if (!env.useCssVars || !n.bindings?.[key]) return value;
  const v = findVar(env.doc, n.bindings[key]);
  if (!v) return value;
  return `var(${cssVarName(env.doc, v)}, ${value})`;
}

/** Fills of a box as CSS background properties, plus extra layers for paints CSS can't express inline. */
function boxFills(n: SceneNode, env: StyleEnv, css: CSS, layers: CSS[]) {
  const visible = n.fills.filter((p) => p.visible);
  if (!visible.length) return;
  if (visible.length === 1 && visible[0].type === 'SOLID' && !visible[0].blendMode) {
    css.backgroundColor = bound(n, 'fill', rgba(visible[0].color ?? '#000', visible[0].opacity), env);
    return;
  }
  // Paints are stored bottom -> top; CSS lists top -> bottom.
  const simple: Paint[] = [];
  for (const p of visible) {
    if (needsLayer(p)) {
      const img = paintToCssImage(p, env);
      if (!img) continue;
      const layer: CSS = {
        position: 'absolute',
        inset: '0',
        borderRadius: 'inherit',
        pointerEvents: 'none',
        backgroundImage: img,
        opacity: String(p.type === 'IMAGE' ? p.opacity : 1),
      };
      if (p.type === 'IMAGE') {
        const { size, repeat } = imageSize(p);
        layer.backgroundSize = size;
        layer.backgroundRepeat = repeat;
        layer.backgroundPosition = 'center';
        const f = imageFilterCss(p);
        if (f) layer.filter = f;
      }
      if (p.blendMode && p.blendMode !== 'normal') layer.mixBlendMode = p.blendMode;
      layers.push(layer);
    } else simple.push(p);
  }
  if (!simple.length) return;
  const imgs: string[] = [];
  const sizes: string[] = [];
  const repeats: string[] = [];
  for (const p of simple.slice().reverse()) {
    const img = paintToCssImage(p, env);
    if (!img) continue;
    imgs.push(img);
    if (p.type === 'IMAGE') {
      const s = imageSize(p);
      sizes.push(s.size);
      repeats.push(s.repeat);
    } else {
      sizes.push('auto');
      repeats.push('no-repeat');
    }
  }
  if (!imgs.length) return;
  css.backgroundImage = imgs.join(', ');
  if (sizes.some((s) => s !== 'auto')) {
    css.backgroundSize = sizes.join(', ');
    css.backgroundPosition = 'center';
  }
  css.backgroundRepeat = repeats.join(', ');
}

function shadowList(effects: Effect[], inset: boolean, forText = false): string[] {
  return effects
    .filter((e) => e.visible && (inset ? e.type === 'INNER_SHADOW' : e.type === 'DROP_SHADOW'))
    .slice()
    .reverse()
    .map((e) =>
      forText
        ? `${px(e.x)} ${px(e.y)} ${px(e.blur)} ${rgba(e.color, e.opacity)}`
        : `${inset ? 'inset ' : ''}${px(e.x)} ${px(e.y)} ${px(e.blur)} ${px(e.spread)} ${rgba(e.color, e.opacity)}`,
    );
}

function blurFilters(effects: Effect[], css: CSS) {
  const layer = effects.find((e) => e.visible && e.type === 'LAYER_BLUR');
  const bg = effects.find((e) => e.visible && e.type === 'BACKGROUND_BLUR');
  const filters: string[] = [];
  if (layer) filters.push(`blur(${px(layer.blur / 2)})`);
  if (filters.length) css.filter = [css.filter, ...filters].filter(Boolean).join(' ');
  if (bg) {
    css.backdropFilter = `blur(${px(bg.blur / 2)})`;
    css.WebkitBackdropFilter = css.backdropFilter;
  }
}

export function firstSolidColor(paints: Paint[]): string | null {
  const p = paints.find((q) => q.visible);
  if (!p) return null;
  if (p.type === 'SOLID') return rgba(p.color ?? '#000', p.opacity);
  if (p.stops?.length) return rgba(p.stops[0].color, p.stops[0].opacity * p.opacity);
  return null;
}

export function radiusCss(n: SceneNode): string | null {
  if (n.radii && n.radii.some((r) => r)) return n.radii.map(px).join(' ');
  if (n.radius) return px(n.radius);
  return null;
}

/** Position, size and flex-item rules shared by every node kind. */
function placement(n: SceneNode, parent: SceneNode | undefined, env: StyleEnv, css: CSS) {
  const flow = isInFlow(n, parent);
  const transforms: string[] = [];

  if (flow && parent?.layout) {
    css.position = 'relative';
    const L = parent.layout;
    const flexDir = L.mode;
    css.flexShrink = '0';
    const axis = (which: 'H' | 'V') => {
      const sizing = which === 'H' ? n.sizingH : n.sizingV;
      const dim = which === 'H' ? 'width' : 'height';
      const minKey = which === 'H' ? 'minWidth' : 'minHeight';
      const value = which === 'H' ? n.width : n.height;
      if (flexDir === 'GRID') {
        if (sizing === 'FILL') {
          css[which === 'H' ? 'justifySelf' : 'alignSelf'] = 'stretch';
          css[minKey] = '0';
        } else if (sizing === 'FIXED') css[dim] = bound(n, dim, px(value), env);
        return;
      }
      const isMain = (flexDir === 'HORIZONTAL') === (which === 'H');
      if (isMain) {
        if (sizing === 'FILL') {
          css.flex = '1 1 0px';
          css.flexShrink = '1';
          css[minKey] = '0';
        } else if (sizing === 'FIXED') css[dim] = bound(n, dim, px(value), env);
      } else {
        if (sizing === 'FILL') css.alignSelf = 'stretch';
        else if (sizing === 'FIXED') css[dim] = bound(n, dim, px(value), env);
      }
    };
    axis('H');
    axis('V');
  } else {
    css.position = 'absolute';
    const pw = parent?.width ?? 0;
    const ph = parent?.height ?? 0;
    const useConstraints = env.mode === 'export' && parent && parent.type !== 'PAGE' && parent.type !== 'GROUP' && parent.type !== 'BOOLEAN';
    const w = n.sizingH === 'HUG' ? null : n.width;
    const h = n.sizingV === 'HUG' ? null : n.height;
    if (!useConstraints) {
      css.left = px(n.x);
      css.top = px(n.y);
      if (w !== null) css.width = bound(n, 'width', px(w), env);
      else css.width = 'max-content';
      if (h !== null) css.height = bound(n, 'height', px(h), env);
    } else {
      switch (n.constraints.h) {
        case 'RIGHT':
          css.right = px(pw - n.x - n.width);
          if (w !== null) css.width = px(w);
          break;
        case 'LEFT_RIGHT':
          css.left = px(n.x);
          css.right = px(pw - n.x - n.width);
          break;
        case 'CENTER':
          css.left = `calc(50% + ${px(n.x + n.width / 2 - pw / 2)})`;
          transforms.push('translateX(-50%)');
          if (w !== null) css.width = px(w);
          break;
        case 'SCALE':
          css.left = `${+((n.x / (pw || 1)) * 100).toFixed(3)}%`;
          css.width = `${+((n.width / (pw || 1)) * 100).toFixed(3)}%`;
          break;
        default:
          css.left = px(n.x);
          if (w !== null) css.width = px(w);
      }
      if (w === null && n.constraints.h !== 'LEFT_RIGHT') css.width = 'max-content';
      switch (n.constraints.v) {
        case 'BOTTOM':
          css.bottom = px(ph - n.y - n.height);
          if (h !== null) css.height = px(h);
          break;
        case 'TOP_BOTTOM':
          css.top = px(n.y);
          css.bottom = px(ph - n.y - n.height);
          break;
        case 'CENTER':
          css.top = `calc(50% + ${px(n.y + n.height / 2 - ph / 2)})`;
          transforms.push('translateY(-50%)');
          if (h !== null) css.height = px(h);
          break;
        case 'SCALE':
          css.top = `${+((n.y / (ph || 1)) * 100).toFixed(3)}%`;
          css.height = `${+((n.height / (ph || 1)) * 100).toFixed(3)}%`;
          break;
        default:
          css.top = px(n.y);
          if (h !== null) css.height = px(h);
      }
    }
  }
  if (n.minW) css.minWidth = px(n.minW);
  if (n.maxW) css.maxWidth = px(n.maxW);
  if (n.minH) css.minHeight = px(n.minH);
  if (n.maxH) css.maxHeight = px(n.maxH);
  if (n.rotation) transforms.push(`rotate(${+n.rotation.toFixed(3)}deg)`);
  if (n.flipX || n.flipY) transforms.push(`scale(${n.flipX ? -1 : 1}, ${n.flipY ? -1 : 1})`);
  if (transforms.length) css.transform = transforms.join(' ');
  if (n.fixedOnScroll && env.mode !== 'editor') {
    css.position = 'sticky';
    css.top = css.top ?? '0px';
    css.zIndex = '10';
  }
}

function autoLayoutCss(n: SceneNode, env: StyleEnv, css: CSS) {
  const L = n.layout;
  if (!L || L.mode === 'NONE') return;
  const [pt, pr, pb, pl] = L.padding;
  const p = n.bindings?.padding ? bound(n, 'padding', px(pt), env) : null;
  if (p) css.padding = p;
  else if (pt || pr || pb || pl) css.padding = [pt, pr, pb, pl].map(px).join(' ');
  const gap = bound(n, 'gap', px(L.gap), env);
  if (L.mode === 'GRID') {
    css.display = 'grid';
    css.gridTemplateColumns = `repeat(${Math.max(1, L.gridCols)}, minmax(0, 1fr))`;
    css.gridTemplateRows = n.sizingV === 'HUG' ? `repeat(${Math.max(1, L.gridRows)}, auto)` : `repeat(${Math.max(1, L.gridRows)}, minmax(0, 1fr))`;
    css.gap = `${px(L.rowGap)} ${gap}`;
    css.alignItems = { start: 'start', center: 'center', end: 'end', stretch: 'stretch', baseline: 'baseline' }[L.alignCross];
    css.justifyItems = { start: 'start', center: 'center', end: 'end', 'space-between': 'stretch' }[L.alignMain];
    return;
  }
  css.display = 'flex';
  css.flexDirection = L.mode === 'HORIZONTAL' ? 'row' : 'column';
  if (L.wrap && L.mode === 'HORIZONTAL') {
    css.flexWrap = 'wrap';
    css.rowGap = px(L.rowGap);
    css.columnGap = L.autoGap ? '0px' : gap;
    css.alignContent = 'flex-start';
  } else if (!(L.alignMain === 'space-between' && L.autoGap)) css.gap = gap;
  css.justifyContent = { start: 'flex-start', center: 'center', end: 'flex-end', 'space-between': 'space-between' }[L.alignMain];
  css.alignItems = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' }[L.alignCross];
}

function strokeCss(n: SceneNode, env: StyleEnv, css: CSS, shadows: string[]) {
  const color = firstSolidColor(n.strokes);
  if (!color) return;
  const c = bound(n, 'stroke', color, env);
  if (n.strokeSides) {
    const [t, r, b, l] = n.strokeSides;
    if (t) shadows.push(`inset 0 ${px(t)} 0 0 ${c}`);
    if (r) shadows.push(`inset ${px(-r)} 0 0 0 ${c}`);
    if (b) shadows.push(`inset 0 ${px(-b)} 0 0 ${c}`);
    if (l) shadows.push(`inset ${px(l)} 0 0 0 ${c}`);
    return;
  }
  const w = n.strokeWeight;
  if (!w) return;
  css.outline = `${px(w)} ${n.strokeStyle} ${c}`;
  css.outlineOffset = n.strokeAlign === 'INSIDE' ? px(-w) : n.strokeAlign === 'CENTER' ? px(-w / 2) : '0px';
}

export function textCss(n: SceneNode, env: StyleEnv, css: CSS): CSS | undefined {
  const t = n.text!;
  css.fontFamily = fontStack(t.fontFamily);
  css.fontWeight = String(t.fontWeight);
  if (t.italic) css.fontStyle = 'italic';
  css.fontSize = bound(n, 'fontSize', px(t.fontSize), env);
  css.lineHeight = t.lineHeight.unit === 'AUTO' ? 'normal' : t.lineHeight.unit === 'PX' ? px(t.lineHeight.value) : String(+(t.lineHeight.value / 100).toFixed(4));
  if (t.letterSpacing.value) css.letterSpacing = t.letterSpacing.unit === 'PX' ? px(t.letterSpacing.value) : `${+(t.letterSpacing.value / 100).toFixed(4)}em`;
  if (t.align !== 'left') css.textAlign = t.align;
  if (t.decoration !== 'none') css.textDecoration = t.decoration;
  if (t.textCase !== 'none') css.textTransform = t.textCase;
  css.whiteSpace = n.sizingH === 'HUG' ? 'pre' : 'pre-wrap';
  css.overflowWrap = 'break-word';
  const visible = n.fills.filter((p) => p.visible);
  if (visible.length === 1 && visible[0].type === 'SOLID') css.color = bound(n, 'fill', rgba(visible[0].color ?? '#000', visible[0].opacity), env);
  else if (visible.length) {
    css.backgroundImage = visible
      .slice()
      .reverse()
      .map((p) => paintToCssImage(p, env))
      .filter(Boolean)
      .join(', ');
    css.WebkitBackgroundClip = 'text';
    css.backgroundClip = 'text';
    css.color = 'transparent';
  } else css.color = 'transparent';
  const ts = shadowList(n.effects, false, true);
  if (ts.length) css.textShadow = ts.join(', ');
  if (t.autoResize === 'TRUNCATE') {
    css.overflow = 'hidden';
    css.display = '-webkit-box';
    css.WebkitLineClamp = String(Math.max(1, t.maxLines));
    css.WebkitBoxOrient = 'vertical';
    css.textOverflow = 'ellipsis';
    css.whiteSpace = 'pre-wrap';
    return undefined;
  }
  if (n.sizingV !== 'HUG' && t.valign !== 'top') {
    css.display = 'flex';
    css.flexDirection = 'column';
    css.justifyContent = t.valign === 'middle' ? 'center' : 'flex-end';
    return { width: '100%' };
  }
  return undefined;
}

export function computeStyles(n: SceneNode, parent: SceneNode | undefined, env: StyleEnv): NodeStyles {
  const kind = nodeKind(n);
  const css: CSS = { boxSizing: 'border-box' };
  const layers: CSS[] = [];
  let content: CSS | undefined;

  placement(n, parent, env, css);

  if (n.opacity < 1) css.opacity = bound(n, 'opacity', String(+n.opacity.toFixed(3)), env);
  if (n.blendMode && n.blendMode !== 'normal') css.mixBlendMode = n.blendMode;
  if (!n.visible) css.display = 'none';

  const shadows: string[] = [];
  if (kind === 'box') {
    boxFills(n, env, css, layers);
    const r = n.type === 'ELLIPSE' ? '50%' : radiusCss(n);
    if (r) css.borderRadius = n.bindings?.radius ? bound(n, 'radius', r, env) : r;
    strokeCss(n, env, css, shadows);
    shadows.unshift(...shadowList(n.effects, true));
    shadows.unshift(...shadowList(n.effects, false));
    autoLayoutCss(n, env, css);
    if ((n.clip && n.type !== 'SECTION') || n.overflow) {
      if (env.mode !== 'editor' && n.overflow && n.overflow !== 'NONE') {
        css.overflowX = n.overflow === 'HORIZONTAL' || n.overflow === 'BOTH' ? 'auto' : 'hidden';
        css.overflowY = n.overflow === 'VERTICAL' || n.overflow === 'BOTH' ? 'auto' : 'hidden';
      } else if (n.clip) css.overflow = 'clip';
    }
    if (n.layout?.reverseZ) css.isolation = 'isolate';
  } else if (kind === 'text') {
    content = textCss(n, env, css);
  } else if (kind === 'svg' || kind === 'svgraw') {
    const drops = n.effects.filter((e) => e.visible && e.type === 'DROP_SHADOW');
    if (drops.length) css.filter = drops.map((e) => `drop-shadow(${px(e.x)} ${px(e.y)} ${px(e.blur / 2)} ${rgba(e.color, e.opacity)})`).join(' ');
  } else if (kind === 'group') {
    const drops = n.effects.filter((e) => e.visible && e.type === 'DROP_SHADOW');
    if (drops.length) css.filter = drops.map((e) => `drop-shadow(${px(e.x)} ${px(e.y)} ${px(e.blur / 2)} ${rgba(e.color, e.opacity)})`).join(' ');
  }
  if (shadows.length) css.boxShadow = shadows.join(', ');
  blurFilters(n.effects, css);
  return { kind, box: css, fillLayers: layers, content };
}

const UNITLESS = new Set(['opacity', 'z-index', 'flex-shrink', 'flex-grow', 'font-weight', 'line-height', '-webkit-line-clamp', 'order']);

export function kebab(k: string): string {
  if (k.startsWith('Webkit')) return '-webkit-' + kebab(k.slice(6).replace(/^./, (c) => c.toLowerCase()));
  return k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}

export function cssText(css: CSS, indent = '  '): string {
  return Object.entries(css)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${indent}${kebab(k)}: ${v};`)
    .join('\n');
}

export { UNITLESS };
