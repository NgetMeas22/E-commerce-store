/**
 * Clean-up applied to every AI draft, whatever the model returned: short, scannable text and colour names
 * that match the store's own, so listings look consistent and the shop's colour filter stays tidy.
 */

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Cut at the last word boundary at or before `max` characters. */
export function clip(s: string, max: number) {
  const t = clean(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.5 ? cut.slice(0, space) : t.slice(0, max)).replace(/[\s,;:–-]+$/, '');
}

/** One sentence (two only when the first is very short), at most `max` characters, ending with a full stop. */
export function shortDescription(s: string, max = 180) {
  const t = clean(s);
  if (!t) return '';
  const sentences = t.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map(clean).filter(Boolean) ?? [t];
  let out = sentences[0]!;
  if (out.length < 60 && sentences[1] && out.length + 1 + sentences[1].length <= max) out = `${out} ${sentences[1]}`;
  const clipped = clip(out, max);
  // Leave room for the full stop when the cut lands mid-sentence.
  return /[.!?]$/.test(clipped) ? clipped : `${clip(out, max - 1)}.`;
}

/** Up to `count` short facts: no full stops, no duplicates, each at most `max` characters. */
export function shortDetails(details: string[], count = 4, max = 36) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const d of details) {
    const t = clip(d.replace(/^[-•*\d.)\s]+/, '').replace(/[.;]+$/, ''), max);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t.charAt(0).toUpperCase() + t.slice(1));
    if (out.length >= count) break;
  }
  return out;
}

/** Product names name the item, not its colour: "Navy Oxford Shirt" → "Oxford Shirt". */
export function stripLeadingColour(name: string, colours: string[]) {
  let n = clean(name);
  for (const c of [...colours].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`^${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+`, 'i');
    if (re.test(n) && n.replace(re, '').length >= 3) {
      n = n.replace(re, '');
      break;
    }
  }
  return n.charAt(0).toUpperCase() + n.slice(1);
}

const normalise = (s: string) =>
  clean(s)
    .toLowerCase()
    .replace(/\bgray\b/g, 'grey')
    .replace(/\boff[\s-]?white\b/g, 'ecru')
    .replace(/\bnavy blue\b/g, 'navy');

/** The store's spelling of a colour if it already sells it ("navy blue" → "Navy", "Heather gray" → "Heather Grey"). */
export function snapColourName(name: string, palette: { name: string }[]) {
  const want = normalise(name);
  const hit = palette.find((p) => normalise(p.name) === want);
  if (hit) return hit.name;
  const t = clean(name);
  // Title case for new names: "dusty rose" → "Dusty Rose".
  return t.replace(/\b([a-z])/g, (m) => m.toUpperCase());
}
