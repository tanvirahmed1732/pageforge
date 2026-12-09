// Strip active content from SVG markup before it is placed in the page.
// Files are shared between teammates, so imported SVG is treated as untrusted.

const cache = new Map<string, string>();

export function sanitizeSvg(markup: string): string {
  if (!markup) return '';
  const hit = cache.get(markup);
  if (hit !== undefined) return hit;
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
    cache.set(markup, '');
    return '';
  }
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const tag = child.nodeName.toLowerCase();
      if (tag === 'script' || tag === 'foreignobject' || tag === 'iframe' || tag === 'embed' || tag === 'object') {
        child.remove();
        continue;
      }
      walk(child);
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith('on')) el.removeAttribute(attr.name);
      else if ((name === 'href' || name === 'xlink:href') && (value.startsWith('javascript:') || (value.startsWith('data:') && !value.startsWith('data:image/'))))
        el.removeAttribute(attr.name);
    }
  };
  walk(svg);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  if (!svg.getAttribute('preserveAspectRatio')) svg.setAttribute('preserveAspectRatio', 'none');
  const out = new XMLSerializer().serializeToString(svg);
  cache.set(markup, out);
  return out;
}
