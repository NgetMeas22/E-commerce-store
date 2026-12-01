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
