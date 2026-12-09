// Google Fonts loading. Each (family, weight, italic) is requested on its own so a
// missing weight never breaks the rest.

export const GOOGLE_FONTS = [
  'Inter', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Raleway', 'Nunito', 'Nunito Sans',
  'Work Sans', 'Source Sans 3', 'Rubik', 'DM Sans', 'Manrope', 'Plus Jakarta Sans', 'Outfit', 'Urbanist',
  'Figtree', 'Sora', 'Space Grotesk', 'Lexend', 'Mulish', 'Karla', 'Barlow', 'Josefin Sans', 'Quicksand',
  'Ubuntu', 'Fira Sans', 'IBM Plex Sans', 'Noto Sans', 'PT Sans', 'Oswald', 'Archivo', 'Hind', 'Cabin',
  'Kanit', 'Heebo', 'Assistant', 'Red Hat Display', 'Be Vietnam Pro', 'Albert Sans', 'Onest', 'Geist',
  'Instrument Serif', 'Instrument Sans', 'Playfair Display', 'Merriweather', 'Lora', 'PT Serif', 'Libre Baskerville', 'Crimson Text', 'EB Garamond',
  'Cormorant Garamond', 'DM Serif Display', 'Fraunces', 'Noto Serif', 'Source Serif 4', 'Bitter', 'Roboto Slab',
  'Zilla Slab', 'Abril Fatface', 'Bebas Neue', 'Anton', 'Archivo Black', 'Righteous', 'Lobster', 'Pacifico',
  'Dancing Script', 'Caveat', 'Satisfy', 'Great Vibes', 'Permanent Marker', 'Shadows Into Light', 'Indie Flower',
  'Roboto Mono', 'JetBrains Mono', 'Fira Code', 'Source Code Pro', 'IBM Plex Mono', 'Space Mono', 'DM Mono',
  'Noto Sans Bengali', 'Hind Siliguri', 'Tiro Bangla', 'Baloo Da 2', 'Anek Bangla',
];

export const SYSTEM_FONTS = ['Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Courier New', 'system-ui'];

const loaded = new Set<string>();
const localFamilies = new Set<string>();

/** Any family that is not a system or locally installed font is fetched from Google Fonts. */
export function isGoogleFont(family: string) {
  if (!family || SYSTEM_FONTS.includes(family) || localFamilies.has(family) || /^(serif|sans-serif|monospace|cursive)$/i.test(family)) return false;
  return true;
}

export function googleFontUrl(family: string, weight: number, italic: boolean) {
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:ital,wght@${italic ? 1 : 0},${weight}&display=swap`;
}

export function ensureFont(family: string, weight = 400, italic = false) {
  if (!isGoogleFont(family) || localFamilies.has(family)) return;
  // the plain family request always succeeds, even for single-weight fonts
  if (!loaded.has(family)) {
    loaded.add(family);
    const base = document.createElement('link');
    base.rel = 'stylesheet';
    base.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}&display=swap`;
    base.crossOrigin = 'anonymous';
    document.head.appendChild(base);
  }
  if (weight === 400 && !italic) return;
  const key = `${family}|${weight}|${italic}`;
  if (loaded.has(key)) return;
  loaded.add(key);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = googleFontUrl(family, weight, italic);
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}

export function fontStack(family: string) {
  const generic = /mono|code/i.test(family) ? 'monospace' : /serif|garamond|baskerville|playfair|merriweather|lora|fraunces|bitter|slab/i.test(family) && !/sans/i.test(family) ? 'serif' : 'sans-serif';
  return `'${family}', ${generic}`;
}

/** Local fonts via the Local Font Access API (Chrome/Edge). */
export async function queryLocalFonts(): Promise<string[]> {
  const w = window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> };
  if (!w.queryLocalFonts) return [];
  try {
    const fonts = await w.queryLocalFonts();
    const fams = [...new Set(fonts.map((f) => f.family))].sort();
    fams.forEach((f) => localFamilies.add(f));
    return fams;
  } catch {
    return [];
  }
}

export const WEIGHTS: [number, string][] = [
  [100, 'Thin'],
  [200, 'Extra Light'],
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [600, 'Semi Bold'],
  [700, 'Bold'],
  [800, 'Extra Bold'],
  [900, 'Black'],
];
