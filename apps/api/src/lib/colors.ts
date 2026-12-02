/** Store-friendly colour names, used to label a photo's dominant colour when AI is not configured. */
const NAMED: [string, string][] = [
  ['Black', '#1C1C1E'], ['Charcoal', '#3B3D42'], ['Slate', '#5D6D7E'], ['Grey', '#9A9DA1'], ['Heather Grey', '#B4B6B8'],
  ['White', '#F4F2EE'], ['Cream', '#EFE6D2'], ['Ecru', '#E8DFCB'], ['Oat', '#D8CDB8'], ['Sand', '#D9C7A7'],
  ['Stone', '#B8AE9C'], ['Khaki', '#C7B48D'], ['Camel', '#B98B5B'], ['Tan', '#9A6A3F'], ['Brown', '#5B4030'],
  ['Olive', '#6B7048'], ['Sage', '#8E9C7C'], ['Forest', '#2F5D46'], ['Mint', '#A9D8B0'], ['Navy', '#243A5E'],
  ['Indigo', '#2E3F66'], ['Cobalt', '#2F5BD3'], ['Sky Blue', '#9EBBDD'], ['Burgundy', '#6E2433'], ['Red', '#B83A30'],
  ['Tomato', '#E2553B'], ['Orange', '#E07A3A'], ['Butter', '#F2D27A'], ['Pink', '#EBC3C4'], ['Lilac', '#B9A7D6'],
  ['Gold', '#C9A961'], ['Silver', '#A8ABB0'],
];

/** sRGB hex → CIE Lab, where straight-line distance roughly matches how different colours look. */
function lab(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)] as const;
}

const NAMED_LAB = NAMED.map(([name, hex]) => [name, lab(hex)] as const);

/* ---------- Colour families (the shop's colour filter) ---------- */

/** Broad families shoppers filter by, in display order, each with a representative swatch. */
export const COLOR_FAMILIES = [
  { key: 'black', label: 'Black', hex: '#1C1C1E' },
  { key: 'grey', label: 'Grey', hex: '#9A9DA1' },
  { key: 'white', label: 'White', hex: '#F4F2EE' },
  { key: 'beige', label: 'Beige', hex: '#D9C7A7' },
  { key: 'brown', label: 'Brown', hex: '#7A5236' },
  { key: 'red', label: 'Red', hex: '#B83A30' },
  { key: 'pink', label: 'Pink', hex: '#EBC3C4' },
  { key: 'orange', label: 'Orange', hex: '#E07A3A' },
  { key: 'yellow', label: 'Yellow', hex: '#F2D27A' },
  { key: 'green', label: 'Green', hex: '#5E7F55' },
  { key: 'blue', label: 'Blue', hex: '#2F5BD3' },
  { key: 'purple', label: 'Purple', hex: '#8E6BBF' },
  { key: 'metallic', label: 'Metallic', hex: '#C9A961' },
] as const;
export type ColorFamilyKey = (typeof COLOR_FAMILIES)[number]['key'];

/** Colour words win over pixels: "Sky Blue" is blue even if its hex is pale. First match wins. */
const NAME_HINTS: [RegExp, ColorFamilyKey][] = [
  [/\b(gold|silver|chrome|metallic|brass)\b/i, 'metallic'],
  [/\b(navy|indigo|cobalt|blue|sky|denim|azure|teal)\b/i, 'blue'],
  [/\b(olive|sage|forest|mint|green|moss|emerald)\b/i, 'green'],
  [/\b(burgundy|wine|maroon|tomato|red|rust|brick)\b/i, 'red'],
  [/\b(pink|rose|blush)\b/i, 'pink'],
  [/\b(lilac|lavender|purple|plum|violet)\b/i, 'purple'],
  [/\b(orange|tangerine|coral)\b/i, 'orange'],
  [/\b(butter|yellow|mustard|lemon)\b/i, 'yellow'],
  [/\b(camel|tan|brown|chocolate|tortoise|cognac|espresso|walnut)\b/i, 'brown'],
  [/\b(sand|stone|oat|khaki|beige|natural|taupe|biscuit)\b/i, 'beige'],
  [/\b(charcoal|grey|gray|heather|slate|ash|graphite|smoke)\b/i, 'grey'],
  [/\b(black|onyx|jet)\b/i, 'black'],
  [/\b(white|cream|ecru|ivory|chalk|clear|off-?white)\b/i, 'white'],
];

/** Which family a colour belongs to: its name first, then its hex (hue, lightness, saturation). */
export function colorFamily(name: string, hex: string): ColorFamilyKey {
  for (const [re, key] of NAME_HINTS) if (re.test(name)) return key;
  const n = parseInt((hex.startsWith('#') ? hex.slice(1) : hex).padEnd(6, '0').slice(0, 6), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.12 || d < 0.06) return l < 0.2 ? 'black' : l > 0.86 ? 'white' : 'grey';
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 50 && l < 0.42) return 'brown';
  if (h < 55 && s < 0.45) return l > 0.82 ? 'white' : 'beige';
  if (h < 14 || h >= 345) return l > 0.72 ? 'pink' : 'red';
  if (h < 40) return 'orange';
  if (h < 68) return 'yellow';
  if (h < 170) return 'green';
  if (h < 255) return 'blue';
  if (h < 300) return 'purple';
  return l > 0.65 ? 'pink' : 'red';
}

/** Nearest named colour by perceptual (CIE76) distance. */
export function nearestColorName(hex: string) {
  const [l, a, b] = lab(hex);
  let best = NAMED_LAB[0]!;
  let bestD = Infinity;
  for (const entry of NAMED_LAB) {
    const [l2, a2, b2] = entry[1];
    const d = (l - l2) ** 2 + (a - a2) ** 2 + (b - b2) ** 2;
    if (d < bestD) {
      bestD = d;
      best = entry;
    }
  }
  return best[0];
}
