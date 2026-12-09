import JSZip from 'jszip';
import type { DocData, Paint, SceneNode } from '../types';
import { computeStyles, cssText, imageFilterCss, type CSS, type StyleEnv } from '../render/style';
import { resolveNode, resolveVar, cssVarName, type Modes } from '../render/variables';
import { shapePath, transformPath } from '../render/paths';
import { sanitizeSvg } from '../render/sanitize';
import { googleFontUrl, isGoogleFont } from '../render/fonts';
import { rgba, slug } from '../doc/model';
import { get, toast } from '../store/store';

export interface HtmlExportOptions {
  rootWidth: 'fluid' | 'fixed';
  inlineImages: boolean;
  semanticGuess: boolean;
}

export const DEFAULT_OPTIONS: HtmlExportOptions = { rootWidth: 'fluid', inlineImages: false, semanticGuess: true };

interface Ctx {
  doc: DocData;
  opts: HtmlExportOptions;
  classes: Map<string, number>;
  rules: string[];
  fonts: Map<string, Set<string>>;
  images: Map<string, string>; // imageId -> path
  modeRules: Map<string, string>;
  pageFiles: Record<string, string>; // frame id -> html filename
}

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function extFor(dataUrl: string) {
  const m = /^data:image\/([a-z0-9+.-]+)/i.exec(dataUrl);
  const t = (m?.[1] ?? 'png').toLowerCase();
  return t === 'jpeg' ? 'jpg' : t === 'svg+xml' ? 'svg' : t;
}

function className(ctx: Ctx, n: SceneNode) {
  const base = slug(n.name) || n.type.toLowerCase();
  const count = (ctx.classes.get(base) ?? 0) + 1;
  ctx.classes.set(base, count);
  return count === 1 ? base : `${base}-${count}`;
}

function guessTag(n: SceneNode, ctx: Ctx): string {
  if (n.htmlTag) return n.htmlTag;
  if (n.link) return 'a';
  if (n.type === 'TEXT') {
    if (!ctx.opts.semanticGuess) return 'p';
    const fs = n.text!.fontSize;
    if (n.text!.listType !== 'none') return 'div';
    if (fs >= 40) return 'h1';
    if (fs >= 30) return 'h2';
    if (fs >= 22) return 'h3';
    return 'p';
  }
  if (n.type === 'RECTANGLE' && n.fills.length === 1 && n.fills[0].type === 'IMAGE' && !n.children.length) return 'img';
  return 'div';
}

function collectFonts(ctx: Ctx, n: SceneNode) {
  if (!n.text || !isGoogleFont(n.text.fontFamily)) return;
  const set = ctx.fonts.get(n.text.fontFamily) ?? new Set<string>();
  set.add(`${n.text.italic ? 1 : 0},${n.text.fontWeight}`);
  ctx.fonts.set(n.text.fontFamily, set);
}

function imagePath(ctx: Ctx, id: string) {
  const url = ctx.doc.images[id];
  if (!url) return '';
  if (ctx.opts.inlineImages) return url;
  const p = ctx.images.get(id) ?? `images/${id}.${extFor(url)}`;
  ctx.images.set(id, p);
  return p;
}

function modeClass(ctx: Ctx, collectionId: string, modeId: string): string {
  const col = ctx.doc.collections.find((c) => c.id === collectionId);
  const mode = col?.modes.find((m) => m.id === modeId);
  if (!col || !mode) return '';
  const cls = `mode-${slug(col.name)}-${slug(mode.name)}`;
  if (!ctx.modeRules.has(cls)) {
    const lines = ctx.doc.variables
      .filter((v) => v.collectionId === col.id)
      .map((v) => {
        const val = resolveVar(ctx.doc, v.id, { [col.id]: mode.id });
        return val === undefined ? '' : `  ${cssVarName(ctx.doc, v)}: ${varCssValue(v.type, val)};`;
      })
      .filter(Boolean);
    ctx.modeRules.set(cls, `.${cls} {\n${lines.join('\n')}\n}`);
  }
  return cls;
}

function varCssValue(type: string, val: string | number | boolean) {
  if (type === 'NUMBER') return `${val}px`;
  if (type === 'COLOR') return String(val);
  if (type === 'BOOLEAN') return val ? '1' : '0';
  return `"${String(val).replace(/"/g, '\\"')}"`;
}

function rootVars(ctx: Ctx): string {
  if (!ctx.doc.variables.length) return '';
  const lines = ctx.doc.variables
    .map((v) => {
      const val = resolveVar(ctx.doc, v.id, {});
      return val === undefined ? '' : `  ${cssVarName(ctx.doc, v)}: ${varCssValue(v.type, val)};`;
    })
    .filter(Boolean);
  return `:root {\n${lines.join('\n')}\n}`;
}

function svgGradient(p: Paint, id: string): string {
  const stops = (p.stops ?? [])
    .slice()
    .sort((a, b) => a.pos - b.pos)
    .map((s) => `<stop offset="${s.pos}" stop-color="${s.color}" stop-opacity="${+(s.opacity * p.opacity).toFixed(3)}"/>`)
    .join('');
  if (p.type === 'GRADIENT_LINEAR') {
    const a = (((p.angle ?? 180) % 360) * Math.PI) / 180;
    const sx = Math.sin(a);
    const cy = Math.cos(a);
    return `<linearGradient id="${id}" x1="${+(0.5 - 0.5 * sx).toFixed(4)}" y1="${+(0.5 + 0.5 * cy).toFixed(4)}" x2="${+(0.5 + 0.5 * sx).toFixed(4)}" y2="${+(0.5 - 0.5 * cy).toFixed(4)}">${stops}</linearGradient>`;
  }
  return `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">${stops}</radialGradient>`;
}

function svgMarkup(ctx: Ctx, n: SceneNode, cls: string): string {
  const d = shapePath(ctx.doc, n);
  const w = Math.max(n.width, 0.01);
  const h = Math.max(n.height, 1);
  const defs: string[] = [];
  const parts: string[] = [];
  const rule = n.vector?.windingRule ?? 'nonzero';
  const closed = n.type !== 'LINE';
  if (closed)
    n.fills
      .filter((p) => p.visible)
      .forEach((p, i) => {
        const gid = `${cls}-f${i}`;
        if (p.type === 'SOLID') parts.push(`<path d="${d}" fill="${rgba(p.color ?? '#000', p.opacity)}" fill-rule="${rule}"/>`);
        else if (p.type === 'IMAGE' && p.imageId) {
          defs.push(`<pattern id="${gid}" patternContentUnits="objectBoundingBox" width="1" height="1"><image href="${esc(imagePath(ctx, p.imageId))}" width="1" height="1" preserveAspectRatio="xMidYMid slice"/></pattern>`);
          parts.push(`<path d="${d}" fill="url(#${gid})" fill-opacity="${p.opacity}" fill-rule="${rule}"/>`);
        } else {
          defs.push(svgGradient(p, gid));
          parts.push(`<path d="${d}" fill="url(#${gid})" fill-rule="${rule}"/>`);
        }
      });
  const stroke = n.strokes.find((p) => p.visible);
  if (stroke && n.strokeWeight > 0) {
    const color = stroke.type === 'SOLID' ? rgba(stroke.color ?? '#000', stroke.opacity) : stroke.stops?.[0]?.color ?? '#000';
    const sw = n.strokeWeight;
    const dash = n.strokeStyle === 'dashed' ? ` stroke-dasharray="${sw * 3} ${sw * 2}"` : n.strokeStyle === 'dotted' ? ` stroke-dasharray="0 ${sw * 2}"` : '';
    const cap = n.strokeStyle === 'dotted' || n.strokeCap === 'ROUND' ? 'round' : n.strokeCap === 'SQUARE' ? 'square' : 'butt';
    let marker = '';
    if (n.strokeCap === 'ARROW' || n.strokeCap === 'TRIANGLE') {
      defs.push(`<marker id="${cls}-me" viewBox="0 0 8 8" refX="5" refY="4" markerWidth="4" markerHeight="4" orient="auto" markerUnits="strokeWidth">${n.strokeCap === 'ARROW' ? `<path d="M1 1 L6 4 L1 7" fill="none" stroke="${color}" stroke-width="1"/>` : `<path d="M0 0 L8 4 L0 8 Z" fill="${color}"/>`}</marker>`);
      marker = ` marker-end="url(#${cls}-me)"`;
    }
    parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="${cap}" stroke-linejoin="${n.strokeJoin ?? 'miter'}"${dash}${marker}/>`);
  }
  return `<svg width="100%" height="100%" viewBox="0 0 ${+w.toFixed(2)} ${+h.toFixed(2)}" preserveAspectRatio="none" overflow="visible" aria-hidden="true">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${parts.join('')}</svg>`;
}

function linkTarget(ctx: Ctx, n: SceneNode): { href: string; newTab: boolean } | null {
  if (n.link) return { href: n.link, newTab: /^https?:/i.test(n.link) };
  const r = n.reactions?.find((x) => x.trigger === 'ON_CLICK' && (x.action === 'NAVIGATE' || x.action === 'URL' || x.action === 'SCROLL_TO'));
  if (!r) return null;
  if (r.action === 'URL' && r.url) return { href: r.url, newTab: !!r.newTab };
  if (r.action === 'NAVIGATE' && r.destinationId && ctx.pageFiles[r.destinationId]) return { href: ctx.pageFiles[r.destinationId], newTab: false };
  if (r.action === 'SCROLL_TO' && r.destinationId) return { href: `#${slug(ctx.doc.nodes[r.destinationId]?.name ?? 'section')}`, newTab: false };
  return null;
}

function renderNode(ctx: Ctx, id: string, parent: SceneNode | undefined, modes: Modes, props: Record<string, string | boolean>, depth: number, isRoot = false): string {
  const raw = ctx.doc.nodes[id];
  if (!raw) return '';
  let localProps = props;
  if (raw.type === 'INSTANCE' && raw.componentId) {
    localProps = { ...props };
    ctx.doc.nodes[raw.componentId]?.componentProps?.forEach((p) => (localProps[p.id] = p.defaultValue));
    Object.assign(localProps, raw.propValues ?? {});
  }
  if (raw.type === 'COMPONENT' && raw.componentProps) {
    localProps = { ...props };
    raw.componentProps.forEach((p) => (localProps[p.id] = p.defaultValue));
  }
  const localModes = raw.modes ? { ...modes, ...raw.modes } : modes;
  const n = resolveNode(ctx.doc, raw, localModes, localProps);
  if (!n.visible) return '';
  collectFonts(ctx, n);
  const env: StyleEnv = { doc: ctx.doc, mode: 'export', imageUrl: (img) => imagePath(ctx, img), useCssVars: true };
  const st = computeStyles(n, parent, env);
  const css: CSS = { ...st.box };
  delete css.boxSizing; // covered by the reset
  if (parent?.layout?.reverseZ && parent.layout.mode !== 'NONE' && !n.absolute) css.zIndex = String(parent.children.length - parent.children.indexOf(id));
  if (isRoot) {
    delete css.left;
    delete css.top;
    delete css.right;
    delete css.bottom;
    delete css.transform;
    css.position = 'relative';
    if (ctx.opts.rootWidth === 'fluid') {
      css.width = '100%';
      css.maxWidth = '100%';
    } else {
      css.width = `${n.width}px`;
      css.margin = '0 auto';
    }
    css.minHeight = `${n.height}px`;
    if (!n.layout || n.layout.mode === 'NONE') css.height = `${n.height}px`;
    else delete css.height;
    css.overflow = 'hidden';
  }
  const cls = n.htmlClass ? `${className(ctx, n)} ${n.htmlClass}` : className(ctx, n);
  const mainCls = cls.split(' ')[0];
  let tag = guessTag(n, ctx);
  const pad = '  '.repeat(depth);
  const extraClasses: string[] = [];
  if (raw.modes) for (const [c, m] of Object.entries(raw.modes)) {
    const mc = modeClass(ctx, c, m);
    if (mc) extraClasses.push(mc);
  }
  const link = linkTarget(ctx, n);
  if (link && tag !== 'img') tag = tag === 'div' || tag === 'p' || tag === 'span' ? 'a' : tag;
  if (tag === 'a') {
    css.textDecoration = css.textDecoration ?? 'none';
    css.color = css.color ?? 'inherit';
    if (!css.display) css.display = 'block';
  }
  const attrs: string[] = [`class="${[cls, ...extraClasses].join(' ')}"`];
  if (tag === 'a' && link) {
    attrs.push(`href="${esc(link.href)}"`);
    if (link.newTab) attrs.push('target="_blank" rel="noopener"');
  }
  if (n.type === 'SECTION' || (parent?.type === 'PAGE' && !isRoot)) attrs.push(`id="${slug(n.name)}"`);
  else if (ctx.doc.nodes[id] && Object.values(ctx.doc.nodes).some((x) => x.reactions?.some((r) => r.action === 'SCROLL_TO' && r.destinationId === id))) attrs.push(`id="${slug(n.name)}"`);

  // <img>: the image becomes the element itself
  if (tag === 'img') {
    const p = n.fills.find((f) => f.type === 'IMAGE' && f.visible);
    delete css.backgroundImage;
    delete css.backgroundSize;
    delete css.backgroundPosition;
    delete css.backgroundRepeat;
    css.objectFit = p?.scaleMode === 'FIT' ? 'contain' : p?.scaleMode === 'STRETCH' ? 'fill' : 'cover';
    css.display = 'block';
    if (p && p.opacity < 1) css.opacity = String(+(p.opacity * n.opacity).toFixed(3));
    const f = p ? imageFilterCss(p) : '';
    if (f) css.filter = [css.filter, f].filter(Boolean).join(' ');
    ctx.rules.push(`.${mainCls} {\n${cssText(css)}\n}`);
    const src = p?.imageId ? imagePath(ctx, p.imageId) : '';
    const img = `${pad}<img ${attrs.join(' ')} src="${esc(src)}" alt="${esc(n.altText ?? n.name)}" loading="lazy">`;
    return link ? `${pad}<a href="${esc(link.href)}"${link.newTab ? ' target="_blank" rel="noopener"' : ''}>\n${img}\n${pad}</a>` : img;
  }

  let inner = '';
  if (st.kind === 'text') {
    const t = n.text!;
    let body: string;
    if (t.listType !== 'none') {
      const lt = t.listType === 'number' ? 'ol' : 'ul';
      body = `<${lt} style="margin:0;padding-left:1.4em">${t.characters
        .split('\n')
        .map((l) => `<li${t.paragraphSpacing ? ` style="margin-bottom:${t.paragraphSpacing}px"` : ''}>${esc(l)}</li>`)
        .join('')}</${lt}>`;
    } else if (t.paragraphSpacing) {
      body = t.characters
        .split('\n')
        .map((l, i, a) => `<span style="display:block${i < a.length - 1 ? `;margin-bottom:${t.paragraphSpacing}px` : ''}">${esc(l) || '&nbsp;'}</span>`)
        .join('');
    } else body = esc(t.characters);
    if (st.content) body = `<span style="${cssText(st.content, '').replace(/\n/g, ' ')}">${body}</span>`;
    inner = body;
    if (t.listType !== 'none' && tag === 'p') tag = 'div';
  } else if (st.kind === 'svg') {
    inner = svgMarkup(ctx, n, mainCls);
  } else if (st.kind === 'svgraw') {
    inner = sanitizeSvg(n.svg ?? '');
  } else {
    const parts: string[] = [];
    st.fillLayers.forEach((l, i) => {
      const lc = `${mainCls}-fill${i + 1}`;
      ctx.rules.push(`.${lc} {\n${cssText(l)}\n}`);
      parts.push(`${pad}  <div class="${lc}" aria-hidden="true"></div>`);
    });
    const kids = n.children;
    const flow = !!n.layout && n.layout.mode !== 'NONE';
    const maskIdx = flow ? -1 : kids.findIndex((k) => ctx.doc.nodes[k]?.isMask && ctx.doc.nodes[k]?.visible);
    const upto = maskIdx >= 0 ? maskIdx : kids.length;
    for (let i = 0; i < upto; i++) {
      const out = renderNode(ctx, kids[i], n, localModes, localProps, depth + 1);
      if (out) parts.push(out);
    }
    if (maskIdx >= 0) {
      const m = ctx.doc.nodes[kids[maskIdx]];
      const dd = transformPath(shapePath(ctx.doc, m), m);
      const rest = kids
        .slice(maskIdx + 1)
        .map((k) => renderNode(ctx, k, n, localModes, localProps, depth + 2))
        .filter(Boolean)
        .join('\n');
      parts.push(`${pad}  <div style="position:absolute;inset:0;clip-path:path('${dd}')">\n${rest}\n${pad}  </div>`);
    }
    inner = parts.length ? `\n${parts.join('\n')}\n${pad}` : '';
  }
  ctx.rules.push(`.${mainCls} {\n${cssText(css)}\n}`);
  if (st.kind === 'svgraw' || st.kind === 'svg') ctx.rules.push(`.${mainCls} > svg {\n  display: block;\n  width: 100%;\n  height: 100%;\n  overflow: visible;\n}`);
  return `${pad}<${tag} ${attrs.join(' ')}>${inner}</${tag}>`;
}

const RESET = `*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
h1, h2, h3, h4, h5, h6, p, ul, ol, figure { margin: 0; }
img, svg { display: block; max-width: 100%; }
a { color: inherit; }
button { font: inherit; border: 0; background: none; padding: 0; cursor: pointer; }`;

function fontLinks(ctx: Ctx) {
  return [...ctx.fonts.entries()].flatMap(([family, set]) => {
    const variants = [...set].sort().join(';');
    const fam = encodeURIComponent(family).replace(/%20/g, '+');
    void googleFontUrl;
    // the plain family link always loads, even if a requested weight doesn't exist for this font
    return [`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${fam}&display=swap">`, `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${fam}:ital,wght@${variants}&display=swap">`];
  });
}

export interface ExportedPage {
  file: string;
  title: string;
  html: string;
  css: string;
}

function newCtx(doc: DocData, opts: HtmlExportOptions, frameIds: string[]): Ctx {
  const pageFiles: Record<string, string> = {};
  const used = new Set<string>();
  // the first exported frame becomes index.html
  frameIds.forEach((id, i) => {
    let name = i === 0 ? 'index' : slug(doc.nodes[id]?.name ?? 'page');
    while (used.has(name)) name += '-2';
    used.add(name);
    pageFiles[id] = `${name}.html`;
  });
  return { doc, opts, classes: new Map(), rules: [], fonts: new Map(), images: new Map(), modeRules: new Map(), pageFiles };
}

export function exportFrames(doc: DocData, frameIds: string[], opts: HtmlExportOptions = DEFAULT_OPTIONS): { pages: ExportedPage[]; images: Map<string, string> } {
  const shared = newCtx(doc, opts, frameIds);
  const pages: ExportedPage[] = [];
  for (const id of frameIds) {
    const n = doc.nodes[id];
    if (!n) continue;
    const ctx: Ctx = { ...shared, classes: new Map(), rules: [], fonts: new Map(), modeRules: new Map() };
    const body = renderNode(ctx, id, doc.nodes[n.parentId!], {}, {}, 1, true);
    const cssFile = shared.pageFiles[id].replace(/\.html$/, '.css');
    const css = [RESET, rootVars(ctx), ...ctx.modeRules.values(), ...ctx.rules].filter(Boolean).join('\n\n') + '\n';
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(n.name)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  ${fontLinks(ctx).join('\n  ')}
  <link rel="stylesheet" href="${cssFile}">
</head>
<body>
${body}
</body>
</html>
`;
    pages.push({ file: shared.pageFiles[id], title: n.name, html, css });
  }
  return { pages, images: shared.images };
}

/** Single self-contained HTML (CSS inlined) for previews and copying. */
export function exportSingleHtml(doc: DocData, frameId: string, opts: HtmlExportOptions = DEFAULT_OPTIONS): string {
  const { pages } = exportFrames(doc, [frameId], { ...opts, inlineImages: true });
  const p = pages[0];
  if (!p) return '';
  return p.html.replace(/<link rel="stylesheet" href="[^"]+\.css">/, `<style>\n${p.css}</style>`);
}

export async function downloadHtmlZip(frameIds: string[], opts: HtmlExportOptions) {
  const doc = get().doc;
  const { pages, images } = exportFrames(doc, frameIds, opts);
  const zip = new JSZip();
  for (const p of pages) {
    zip.file(p.file, p.html);
    zip.file(p.file.replace(/\.html$/, '.css'), p.css);
  }
  for (const [id, path] of images) {
    const url = doc.images[id];
    const b64 = url.split(',')[1] ?? '';
    zip.file(path, b64, { base64: true });
  }
  zip.file(
    'README.txt',
    `Exported from PageForge on ${new Date().toLocaleString()}.\n\nOpen index.html in a browser. Each frame is its own page with a matching .css file.\nImages are in the images/ folder. Fonts load from Google Fonts.\n`,
  );
  const blob = await zip.generateAsync({ type: 'blob' });
  const { downloadBlob, safeName } = await import('../editor/fileio');
  downloadBlob(blob, `${safeName(doc.name)}-html.zip`);
}

/** CSS for one layer, as shown in the code panel. */
export function nodeCss(doc: DocData, id: string): string {
  const raw = doc.nodes[id];
  if (!raw) return '';
  const parent = raw.parentId ? doc.nodes[raw.parentId] : undefined;
  const n = resolveNode(doc, raw, {}, {});
  const st = computeStyles(n, parent, { doc, mode: 'export', imageUrl: (i) => `images/${i}.png`, useCssVars: true });
  const css: CSS = { ...st.box };
  if (parent?.type === 'PAGE') {
    delete css.left;
    delete css.top;
    css.position = 'relative';
  }
  return `.${slug(n.name)} {\n${cssText(css)}\n}`;
}

export function copySelectionCss() {
  const s = get();
  const text = s.selection.map((id) => nodeCss(s.doc, id)).join('\n\n');
  navigator.clipboard.writeText(text).then(() => toast('CSS copied'));
}

/** HTML + CSS for the current selection (each selected layer as a fragment). */
export function selectionHtml(doc: DocData, id: string): { html: string; css: string } {
  const ctx = newCtx(doc, { ...DEFAULT_OPTIONS, inlineImages: true }, []);
  const n = doc.nodes[id];
  if (!n) return { html: '', css: '' };
  const html = renderNode(ctx, id, doc.nodes[n.parentId!], {}, {}, 0, n.parentId ? doc.nodes[n.parentId]?.type === 'PAGE' : true);
  const css = [rootVars(ctx), ...ctx.modeRules.values(), ...ctx.rules].filter(Boolean).join('\n\n');
  return { html, css };
}
