'use client';

import { useId, type ReactNode } from 'react';
import { cn, shade, isLight } from '@/lib/utils';

/**
 * Original, shaded SVG product art. Every product in the catalogue has an `art` kind;
 * the art recolours live when a swatch is picked. Swap for real photography via ProductImage.
 */
export type ArtKind =
  | 'tee' | 'ringer' | 'polo' | 'shirt' | 'sweater' | 'hoodie' | 'jacket' | 'coat'
  | 'trousers' | 'jeans' | 'shorts'
  | 'sneaker' | 'runner' | 'boot'
  | 'tote' | 'backpack' | 'crossbody'
  | 'watch' | 'cap' | 'beanie' | 'sunglasses' | 'belt' | 'socks' | 'scarf';

export const HANGABLE: ArtKind[] = ['tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat', 'trousers', 'jeans', 'shorts', 'tote', 'backpack', 'crossbody'];

type Props = {
  kind: string;
  color: string;
  className?: string;
  /** Draws a soft floor shadow under the item */
  shadow?: boolean;
  title?: string;
  /** Garments can be drawn from behind (Rack spotlight "Back" toggle); other kinds ignore it. */
  view?: 'front' | 'back';
};

/** Whether a kind has a dedicated back view. */
export const hasBackView = (kind: string) => kind in BACK;

export function ProductArt({ kind, color, className, shadow = true, title, view = 'front' }: Props) {
  const uid = useId().replace(/:/g, '');
  const light = isLight(color);
  const p: Palette = {
    base: color,
    dark: shade(color, light ? -0.16 : -0.32),
    darker: shade(color, light ? -0.3 : -0.5),
    light: shade(color, 0.22),
    line: light ? 'rgba(20,20,20,0.16)' : 'rgba(0,0,0,0.32)',
    hi: light ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.16)',
    outline: light ? 'rgba(20,20,20,0.14)' : 'rgba(0,0,0,0.0)',
    shadeId: `shade-${uid}`,
    sheenId: `sheen-${uid}`,
    metalId: `metal-${uid}`,
    lensId: `lens-${uid}`,
  };
  const draw = (view === 'back' ? BACK[kind as ArtKind] : undefined) ?? DRAW[kind as ArtKind] ?? DRAW.tee;

  return (
    <svg
      viewBox="0 0 400 440"
      className={cn('block h-full w-full', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        {/* Volume: light from top-left, falling off bottom-right */}
        <linearGradient id={p.shadeId} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={light ? 0.18 : 0.12} />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.75" stopColor="#000" stopOpacity={light ? 0.05 : 0.12} />
          <stop offset="1" stopColor="#000" stopOpacity={light ? 0.14 : 0.3} />
        </linearGradient>
        {/* Cylindrical sheen across the body */}
        <linearGradient id={p.sheenId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity={light ? 0.1 : 0.22} />
          <stop offset="0.22" stopColor="#000" stopOpacity="0" />
          <stop offset="0.42" stopColor="#fff" stopOpacity={light ? 0.2 : 0.1} />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity={light ? 0.12 : 0.26} />
        </linearGradient>
        <linearGradient id={p.metalId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F4F5F7" />
          <stop offset="0.45" stopColor="#B9BDC4" />
          <stop offset="0.55" stopColor="#8F949C" />
          <stop offset="1" stopColor="#D9DCE1" />
        </linearGradient>
        <linearGradient id={p.lensId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2A2D33" />
          <stop offset="1" stopColor="#0E0F12" />
        </linearGradient>
      </defs>
      {shadow && <ellipse cx="200" cy="420" rx="120" ry="9" fill="#000" opacity="0.10" />}
      <g style={{ transition: 'fill 450ms ease' }}>{draw(p)}</g>
    </svg>
  );
}

type Palette = {
  base: string; dark: string; darker: string; light: string; line: string; hi: string; outline: string;
  shadeId: string; sheenId: string; metalId: string; lensId: string;
};

/** Fill a shape with base colour + volume shading layers. */
function Body({ d, p, sheen = true }: { d: string; p: Palette; sheen?: boolean }) {
  return (
    <>
      <path d={d} fill={p.base} stroke={p.outline} strokeWidth="1.5" strokeLinejoin="round" style={{ transition: 'fill 450ms ease' }} />
      {sheen && <path d={d} fill={`url(#${p.sheenId})`} />}
      <path d={d} fill={`url(#${p.shadeId})`} />
    </>
  );
}

const Line = ({ d, p, w = 1.6, dash, color }: { d: string; p: Palette; w?: number; dash?: string; color?: string }) => (
  <path d={d} fill="none" stroke={color ?? p.line} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dash} />
);

const Btn = ({ x, y, r = 4, p }: { x: number; y: number; r?: number; p: Palette }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill={p.light} stroke={p.line} strokeWidth="1" />
    <circle cx={x - r * 0.25} cy={y - r * 0.25} r={r * 0.35} fill={p.hi} />
  </g>
);

/* ---------------------------------- Shapes ---------------------------------- */

const TEE = 'M130 62 L166 48 Q200 80 234 48 L270 62 L348 108 L320 172 L284 150 L287 398 Q200 408 113 398 L116 150 L80 172 L52 108 Z';
const LONG = 'M134 62 L168 48 Q200 74 232 48 L266 62 L308 84 Q330 170 352 304 L314 314 L288 168 L291 402 Q200 412 109 402 L112 168 L86 314 L48 304 Q70 170 92 84 Z';

function teeFolds(p: Palette) {
  return (
    <>
      <Line d="M150 220 Q170 260 160 330" p={p} w={1.2} />
      <Line d="M250 240 Q236 290 248 350" p={p} w={1.2} />
      <Line d="M116 150 Q122 170 118 190" p={p} w={1.2} />
      <Line d="M284 150 Q278 170 282 190" p={p} w={1.2} />
    </>
  );
}

function longFolds(p: Palette) {
  return (
    <>
      <Line d="M98 160 Q110 220 96 280" p={p} w={1.2} />
      <Line d="M302 160 Q290 220 304 280" p={p} w={1.2} />
      <Line d="M160 230 Q176 280 164 350" p={p} w={1.2} />
      <Line d="M244 250 Q232 300 246 360" p={p} w={1.2} />
    </>
  );
}

const DRAW: Record<ArtKind, (p: Palette) => ReactNode> = {
  tee: (p) => (
    <>
      <Body d={TEE} p={p} />
      <path d="M166 48 Q200 80 234 48 Q200 92 166 48 Z" fill={p.dark} />
      <Line d="M166 48 Q200 86 234 48" p={p} w={2} />
      <Line d="M326 160 L298 146" p={p} />
      <Line d="M74 160 L102 146" p={p} />
      <Line d="M118 388 Q200 398 282 388" p={p} dash="3 4" />
      {teeFolds(p)}
    </>
  ),
  ringer: (p) => (
    <>
      <Body d={TEE} p={p} />
      <path d="M166 48 Q200 80 234 48 L238 56 Q200 96 162 56 Z" fill="#1E1E20" />
      <path d="M348 108 L320 172 L310 166 L338 102 Z" fill="#1E1E20" />
      <path d="M52 108 L80 172 L90 166 L62 102 Z" fill="#1E1E20" />
      {teeFolds(p)}
    </>
  ),
  polo: (p) => (
    <>
      <Body d={TEE} p={p} />
      <path d="M190 70 L210 70 L210 150 L190 150 Z" fill={p.dark} opacity="0.55" />
      <Btn x={200} y={98} p={p} />
      <Btn x={200} y={128} p={p} />
      <path d="M166 46 L142 84 L198 80 L200 66 Z" fill={p.base} stroke={p.line} strokeWidth="1.4" />
      <path d="M234 46 L258 84 L202 80 L200 66 Z" fill={p.base} stroke={p.line} strokeWidth="1.4" />
      <path d="M166 46 L142 84 L198 80 L200 66 Z" fill={`url(#${p.shadeId})`} />
      <Line d="M326 160 L298 146" p={p} />
      <Line d="M74 160 L102 146" p={p} />
      {teeFolds(p)}
    </>
  ),
  shirt: (p) => (
    <>
      <Body d={LONG} p={p} />
      <Line d="M200 70 L200 402" p={p} w={1.4} />
      <Line d="M208 70 L208 402" p={p} w={1} />
      {[110, 160, 210, 260, 310, 360].map((y) => <Btn key={y} x={204} y={y} r={3.6} p={p} />)}
      <path d="M228 140 L268 140 L268 186 Q248 194 228 186 Z" fill="none" stroke={p.line} strokeWidth="1.6" />
      <path d="M168 46 L150 92 L200 72 Z" fill={p.base} stroke={p.line} strokeWidth="1.4" />
      <path d="M232 46 L250 92 L200 72 Z" fill={p.base} stroke={p.line} strokeWidth="1.4" />
      <path d="M168 46 L150 92 L200 72 Z" fill={`url(#${p.shadeId})`} />
      <Line d="M316 290 L350 282" p={p} />
      <Line d="M84 290 L50 282" p={p} />
      {longFolds(p)}
    </>
  ),
  sweater: (p) => (
    <>
      <Body d={LONG} p={p} />
      <path d="M168 48 Q200 74 232 48 L236 58 Q200 90 164 58 Z" fill={p.dark} />
      <path d="M109 378 Q200 388 291 378 L291 402 Q200 412 109 402 Z" fill={p.dark} />
      {Array.from({ length: 22 }, (_, i) => 113 + i * 8.2).map((x) => (
        <Line key={x} d={`M${x} ${382} L${x} ${402}`} p={p} w={0.8} />
      ))}
      <path d="M314 314 L352 304 L347 282 L310 290 Z" fill={p.dark} />
      <path d="M86 314 L48 304 L53 282 L90 290 Z" fill={p.dark} />
      {longFolds(p)}
    </>
  ),
  hoodie: (p) => (
    <>
      <path d="M150 64 Q148 10 200 6 Q252 10 250 64 Q226 52 200 52 Q174 52 150 64 Z" fill={p.dark} />
      <Body d={LONG} p={p} />
      <path d="M150 60 Q200 120 250 60 Q236 46 200 44 Q164 46 150 60 Z" fill={p.darker} />
      <path d="M150 60 Q200 112 250 60" fill="none" stroke={p.base} strokeWidth="9" />
      <path d="M140 280 L260 280 L280 352 L120 352 Z" fill={p.base} stroke={p.line} strokeWidth="1.6" />
      <path d="M140 280 L260 280 L280 352 L120 352 Z" fill={`url(#${p.shadeId})`} />
      <path d="M109 380 Q200 390 291 380 L291 402 Q200 412 109 402 Z" fill={p.dark} />
      <path d="M314 314 L352 304 L347 282 L310 290 Z" fill={p.dark} />
      <path d="M86 314 L48 304 L53 282 L90 290 Z" fill={p.dark} />
      {longFolds(p)}
    </>
  ),
  jacket: (p) => (
    <>
      <Body d={LONG} p={p} />
      <path d="M162 46 L134 70 L176 108 L200 64 Z" fill={p.dark} stroke={p.line} strokeWidth="1.2" />
      <path d="M238 46 L266 70 L224 108 L200 64 Z" fill={p.dark} stroke={p.line} strokeWidth="1.2" />
      <path d="M197 64 L203 64 L203 402 L197 402 Z" fill={p.darker} />
      {Array.from({ length: 34 }, (_, i) => 72 + i * 9.6).map((y) => (
        <Line key={y} d={`M196 ${y} L204 ${y}`} p={p} w={1} color="rgba(255,255,255,0.25)" />
      ))}
      {[140, 228].map((x) => (
        <g key={x}>
          <path d={`M${x} 148 L${x + 40} 148 L${x + 40} 196 L${x} 196 Z`} fill="none" stroke={p.line} strokeWidth="1.5" />
          <path d={`M${x - 2} 140 L${x + 42} 140 L${x + 42} 158 L${x - 2} 158 Z`} fill={p.base} stroke={p.line} strokeWidth="1.5" />
          <path d={`M${x - 8} 270 L${x + 48} 270 L${x + 48} 334 L${x - 8} 334 Z`} fill="none" stroke={p.line} strokeWidth="1.5" />
          <path d={`M${x - 10} 262 L${x + 50} 262 L${x + 50} 282 L${x - 10} 282 Z`} fill={p.base} stroke={p.line} strokeWidth="1.5" />
        </g>
      ))}
      <path d="M314 314 L352 304 L348 288 L311 297 Z" fill={p.dark} />
      <path d="M86 314 L48 304 L52 288 L89 297 Z" fill={p.dark} />
      <path d="M109 388 Q200 398 291 388 L291 402 Q200 412 109 402 Z" fill={p.dark} />
      {longFolds(p)}
    </>
  ),
  coat: (p) => (
    <>
      <Body d="M134 62 L168 48 Q200 74 232 48 L266 62 L308 84 Q330 170 352 304 L314 314 L290 176 L300 430 Q200 440 100 430 L110 176 L86 314 L48 304 Q70 170 92 84 Z" p={p} />
      <path d="M168 48 L140 76 L160 120 L148 132 L196 236 L200 76 Z" fill={p.dark} stroke={p.line} strokeWidth="1.3" />
      <path d="M232 48 L260 76 L240 120 L252 132 L204 236 L200 76 Z" fill={p.dark} stroke={p.line} strokeWidth="1.3" />
      <Line d="M200 236 L222 430" p={p} w={1.6} />
      {[262, 310].map((y) => (
        <g key={y}>
          <Btn x={176} y={y} r={5} p={p} />
          <Btn x={236} y={y} r={5} p={p} />
        </g>
      ))}
      <path d="M110 214 Q200 226 290 214 L291 238 Q200 250 109 238 Z" fill={p.base} stroke={p.line} strokeWidth="1.4" />
      <path d="M110 214 Q200 226 290 214 L291 238 Q200 250 109 238 Z" fill={`url(#${p.shadeId})`} />
      <rect x="186" y="214" width="28" height="28" rx="3" fill="none" stroke={p.darker} strokeWidth="3" />
      <path d="M314 314 L352 304 L348 288 L311 297 Z" fill={p.dark} />
      <path d="M86 314 L48 304 L52 288 L89 297 Z" fill={p.dark} />
      {longFolds(p)}
    </>
  ),
  trousers: (p) => (
    <>
      <Body d="M128 34 L272 34 L290 420 L216 424 L200 150 L184 424 L110 420 Z" p={p} />
      <path d="M128 34 L272 34 L273 58 L127 58 Z" fill={p.dark} />
      {[150, 186, 214, 250].map((x) => <rect key={x} x={x} y="32" width="6" height="28" rx="1" fill={p.darker} opacity="0.6" />)}
      <Line d="M200 58 L200 140" p={p} w={1.6} />
      <Line d="M200 58 Q214 100 204 140" p={p} w={1.2} />
      <Line d="M132 60 Q160 70 168 104" p={p} />
      <Line d="M268 60 Q240 70 232 104" p={p} />
      <Line d="M152 70 L148 418" p={p} w={1} />
      <Line d="M248 70 L252 418" p={p} w={1} />
      <Btn x={200} y={46} r={4} p={p} />
    </>
  ),
  jeans: (p) => (
    <>
      <Body d="M128 34 L272 34 L290 420 L216 424 L200 150 L184 424 L110 420 Z" p={p} />
      <path d="M128 34 L272 34 L273 58 L127 58 Z" fill={p.dark} />
      <Line d="M128 56 L272 56" p={p} w={1.4} dash="3 3" color="#D6A24A" />
      <Line d="M200 58 Q216 100 204 146" p={p} w={1.4} dash="3 3" color="#D6A24A" />
      <Line d="M132 60 Q160 72 170 108" p={p} w={1.4} dash="3 3" color="#D6A24A" />
      <Line d="M268 60 Q240 72 230 108" p={p} w={1.4} dash="3 3" color="#D6A24A" />
      <path d="M236 66 L256 66 L256 84 L236 84 Z" fill="none" stroke="#D6A24A" strokeWidth="1.3" strokeDasharray="3 3" />
      <Line d="M112 402 L184 406" p={p} w={1.4} dash="3 3" color="#D6A24A" />
      <Line d="M216 406 L288 402" p={p} w={1.4} dash="3 3" color="#D6A24A" />
      <circle cx="200" cy="46" r="5" fill="#C9A961" />
      <Line d="M150 180 Q160 190 150 200" p={p} w={1} />
      <Line d="M252 200 Q242 210 252 222" p={p} w={1} />
    </>
  ),
  shorts: (p) => (
    <>
      <Body d="M124 90 L276 90 L300 300 L212 310 L200 190 L188 310 L100 300 Z" p={p} />
      <path d="M124 90 L276 90 L277 116 L123 116 Z" fill={p.dark} />
      <Line d="M200 116 L200 182" p={p} w={1.6} />
      <Line d="M128 118 Q156 126 164 160" p={p} />
      <Line d="M272 118 Q244 126 236 160" p={p} />
      <Line d="M104 284 L190 294" p={p} dash="3 4" />
      <Line d="M210 294 L296 284" p={p} dash="3 4" />
      <Btn x={200} y={103} r={4} p={p} />
    </>
  ),
  sneaker: (p) => {
    const sole = isLight(p.base) ? '#EDE7DA' : '#F5F3EF';
    return (
      <>
        <path d="M46 300 Q40 262 70 252 L120 238 Q150 178 214 172 L262 170 Q300 170 316 206 L346 250 Q362 272 356 300 Z" fill={p.base} stroke={p.outline} strokeWidth="1.5" />
        <path d="M46 300 Q40 262 70 252 L120 238 Q150 178 214 172 L262 170 Q300 170 316 206 L346 250 Q362 272 356 300 Z" fill={`url(#${p.shadeId})`} />
        <path d="M262 170 Q300 170 316 206 L330 228 Q300 214 270 214 Z" fill={p.dark} opacity="0.7" />
        <path d="M150 214 Q190 186 236 182" fill="none" stroke={p.darker} strokeWidth="16" strokeLinecap="round" opacity="0.35" />
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} d={`M${152 + i * 18} ${212 - i * 6} l14 -10`} stroke="#F4F2EE" strokeWidth="4" strokeLinecap="round" />
        ))}
        <path d="M90 258 Q170 240 250 254 Q300 262 330 252" fill="none" stroke={p.line} strokeWidth="1.5" strokeDasharray="3 4" />
        {[120, 140, 160, 180].map((x) => <circle key={x} cx={x + 70} cy={232} r="2" fill={p.line} />)}
        <path d="M40 298 L360 298 Q366 312 356 322 L52 322 Q36 314 40 298 Z" fill={sole} stroke="rgba(0,0,0,0.12)" strokeWidth="1.5" />
        <path d="M44 314 L358 314" stroke="rgba(0,0,0,0.12)" strokeWidth="1.5" />
        <path d="M306 186 L322 160 Q330 150 338 160 L334 200 Z" fill={p.dark} />
      </>
    );
  },
  runner: (p) => (
    <>
      <path d="M50 290 Q44 252 78 244 L128 232 Q156 168 220 166 L262 166 Q306 168 320 208 L350 246 Q366 268 358 292 Z" fill={p.base} stroke={p.outline} strokeWidth="1.5" />
      <path d="M50 290 Q44 252 78 244 L128 232 Q156 168 220 166 L262 166 Q306 168 320 208 L350 246 Q366 268 358 292 Z" fill={`url(#${p.shadeId})`} />
      {Array.from({ length: 9 }, (_, i) => (
        <Line key={i} d={`M${110 + i * 22} 286 L${150 + i * 18} 196`} p={p} w={1} />
      ))}
      <path d="M90 268 Q180 210 300 236" fill="none" stroke="#F4F2EE" strokeWidth="10" strokeLinecap="round" />
      <path d="M268 166 Q306 168 320 208 L334 230 Q300 220 262 220 Z" fill={p.darker} opacity="0.55" />
      {[0, 1, 2, 3].map((i) => (
        <path key={i} d={`M${166 + i * 18} ${204 - i * 7} l14 -10`} stroke="#1E1E20" strokeWidth="4" strokeLinecap="round" />
      ))}
      <path d="M44 288 L362 288 Q372 308 360 326 L56 328 Q34 314 44 288 Z" fill="#F2F0EA" stroke="rgba(0,0,0,0.12)" strokeWidth="1.5" />
      <path d="M50 314 Q200 302 362 312" stroke={p.base} strokeWidth="6" fill="none" opacity="0.7" />
      {Array.from({ length: 12 }, (_, i) => <rect key={i} x={60 + i * 25} y={326} width="14" height="7" rx="2" fill="#2A2A2D" />)}
    </>
  ),
  boot: (p) => (
    <>
      <path d="M118 60 L230 60 L236 226 Q300 236 340 262 Q362 278 356 304 L60 304 Q56 270 84 254 L112 232 Z" fill={p.base} stroke={p.outline} strokeWidth="1.5" />
      <path d="M118 60 L230 60 L236 226 Q300 236 340 262 Q362 278 356 304 L60 304 Q56 270 84 254 L112 232 Z" fill={`url(#${p.sheenId})`} />
      <path d="M118 60 L230 60 L236 226 Q300 236 340 262 Q362 278 356 304 L60 304 Q56 270 84 254 L112 232 Z" fill={`url(#${p.shadeId})`} />
      <path d="M154 70 L196 70 Q200 150 192 220 L160 220 Q150 150 154 70 Z" fill="#26262A" opacity="0.85" />
      {Array.from({ length: 9 }, (_, i) => <Line key={i} d={`M${160 + i * 4} 76 L${163 + i * 3.4} 216`} p={p} w={0.6} color="rgba(255,255,255,0.18)" />)}
      <path d="M210 40 Q226 40 226 60 L226 84 L212 84 Z" fill={p.dark} />
      <Line d="M100 262 Q220 248 350 284" p={p} dash="3 4" />
      <path d="M52 302 L362 302 L362 326 Q362 332 354 332 L66 332 Q54 332 52 322 Z" fill="#2A211B" />
      <rect x="66" y="318" width="74" height="14" fill="#1A1512" />
    </>
  ),
  tote: (p) => (
    <>
      <path d="M140 140 Q140 40 200 40 Q260 40 260 140" fill="none" stroke={p.dark} strokeWidth="14" strokeLinecap="round" />
      <path d="M156 140 Q156 62 200 62 Q244 62 244 140" fill="none" stroke={p.darker} strokeWidth="5" opacity="0.4" />
      <Body d="M96 130 L304 130 L328 400 Q200 412 72 400 Z" p={p} />
      <path d="M96 130 L304 130 L306 150 L94 150 Z" fill={p.dark} opacity="0.6" />
      {[140, 260].map((x) => (
        <path key={x} d={`M${x - 12} 130 L${x + 12} 130 L${x + 12} 190 L${x - 12} 190 Z`} fill={p.dark} opacity="0.45" />
      ))}
      <Line d="M100 160 L300 160" p={p} dash="3 4" />
      <Line d="M84 384 Q200 394 316 384" p={p} dash="3 4" />
      <Line d="M160 220 Q170 300 150 370" p={p} w={1.2} />
      <Line d="M250 230 Q238 300 256 370" p={p} w={1.2} />
    </>
  ),
  backpack: (p) => (
    <>
      <path d="M170 70 Q170 34 200 34 Q230 34 230 70" fill="none" stroke={p.darker} strokeWidth="10" strokeLinecap="round" />
      <path d="M112 120 Q92 240 104 380" fill="none" stroke={p.darker} strokeWidth="16" strokeLinecap="round" />
      <path d="M288 120 Q308 240 296 380" fill="none" stroke={p.darker} strokeWidth="16" strokeLinecap="round" />
      <Body d="M120 110 Q120 64 200 64 Q280 64 280 110 L290 384 Q290 404 270 404 L130 404 Q110 404 110 384 Z" p={p} />
      <path d="M140 250 L260 250 L264 372 Q264 384 252 384 L148 384 Q136 384 136 372 Z" fill={p.base} stroke={p.line} strokeWidth="1.6" />
      <path d="M140 250 L260 250 L264 372 Q264 384 252 384 L148 384 Q136 384 136 372 Z" fill={`url(#${p.shadeId})`} />
      <path d="M144 262 L256 262" stroke={p.darker} strokeWidth="3" />
      <rect x="244" y="258" width="10" height="20" rx="3" fill={`url(#${p.metalId})`} />
      <Line d="M128 120 Q200 100 272 120" p={p} dash="3 4" />
      <rect x="180" y="150" width="40" height="10" rx="5" fill={p.darker} opacity="0.5" />
    </>
  ),
  crossbody: (p) => (
    <>
      <path d="M120 200 Q100 40 200 30 Q300 40 280 200" fill="none" stroke={p.darker} strokeWidth="9" strokeLinecap="round" />
      <rect x="112" y="190" width="18" height="18" rx="3" fill="none" stroke="#C9A961" strokeWidth="4" />
      <rect x="270" y="190" width="18" height="18" rx="3" fill="none" stroke="#C9A961" strokeWidth="4" />
      <Body d="M100 210 Q100 196 116 196 L284 196 Q300 196 300 210 L306 362 Q306 380 288 380 L112 380 Q94 380 94 362 Z" p={p} />
      <path d="M100 210 Q100 196 116 196 L284 196 Q300 196 300 210 L302 292 Q200 312 98 292 Z" fill={p.dark} />
      <path d="M100 210 Q100 196 116 196 L284 196 Q300 196 300 210 L302 292 Q200 312 98 292 Z" fill={`url(#${p.shadeId})`} />
      <Line d="M108 284 Q200 302 292 284" p={p} dash="3 4" />
      <rect x="186" y="290" width="28" height="22" rx="4" fill="#C9A961" />
      <rect x="192" y="296" width="16" height="10" rx="2" fill="#A8873F" />
    </>
  ),
  watch: (p) => (
    <>
      <path d="M164 20 L236 20 L232 140 L168 140 Z" fill={p.base} stroke={p.outline} strokeWidth="1.5" />
      <path d="M168 300 L232 300 L236 420 L164 420 Z" fill={p.base} stroke={p.outline} strokeWidth="1.5" />
      <path d="M164 20 L236 20 L232 140 L168 140 Z" fill={`url(#${p.sheenId})`} />
      <path d="M168 300 L232 300 L236 420 L164 420 Z" fill={`url(#${p.sheenId})`} />
      {[60, 90].map((y) => <Line key={y} d={`M170 ${y} L230 ${y}`} p={p} dash="2 3" />)}
      {[340, 370, 400].map((y) => <ellipse key={y} cx="200" cy={y} rx="6" ry="4" fill={p.darker} />)}
      <rect x="144" y="132" width="112" height="176" rx="22" fill={`url(#${p.metalId})`} />
      <circle cx="200" cy="220" r="88" fill={`url(#${p.metalId})`} stroke="rgba(0,0,0,0.25)" strokeWidth="1" />
      <rect x="286" y="206" width="16" height="28" rx="4" fill={`url(#${p.metalId})`} stroke="rgba(0,0,0,0.2)" />
      <circle cx="200" cy="220" r="74" fill={isLight(p.base) ? '#1D1F24' : '#F3F1EC'} />
      <circle cx="200" cy="220" r="74" fill={p.base} opacity="0.18" />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i * Math.PI) / 6;
        const r1 = i % 3 === 0 ? 54 : 60;
        const dial = isLight(p.base) ? '#F3F1EC' : '#1D1F24';
        const r = (n: number) => Math.round(n * 100) / 100;
        return <line key={i} x1={r(200 + Math.sin(a) * r1)} y1={r(220 - Math.cos(a) * r1)} x2={r(200 + Math.sin(a) * 66)} y2={r(220 - Math.cos(a) * 66)} stroke={dial} strokeWidth={i % 3 === 0 ? 4 : 2} strokeLinecap="round" />;
      })}
      <line x1="200" y1="220" x2="236" y2="196" stroke={isLight(p.base) ? '#F3F1EC' : '#1D1F24'} strokeWidth="5" strokeLinecap="round" />
      <line x1="200" y1="220" x2="194" y2="166" stroke={isLight(p.base) ? '#F3F1EC' : '#1D1F24'} strokeWidth="3.5" strokeLinecap="round" />
      <line x1="200" y1="232" x2="200" y2="160" stroke="#E2553B" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="200" cy="220" r="5" fill="#E2553B" />
      <path d="M150 180 Q170 150 214 146" fill="none" stroke="#fff" strokeWidth="5" opacity="0.25" strokeLinecap="round" />
    </>
  ),
  cap: (p) => (
    <>
      <path d="M70 262 Q66 128 196 118 Q300 124 312 236 L300 262 Z" fill={p.base} stroke={p.outline} strokeWidth="1.5" />
      <path d="M70 262 Q66 128 196 118 Q300 124 312 236 L300 262 Z" fill={`url(#${p.sheenId})`} />
      <path d="M70 262 Q66 128 196 118 Q300 124 312 236 L300 262 Z" fill={`url(#${p.shadeId})`} />
      <Line d="M196 120 Q186 190 190 262" p={p} />
      <Line d="M196 120 Q120 150 112 262" p={p} />
      <Line d="M196 120 Q270 150 268 252" p={p} />
      <circle cx="196" cy="120" r="8" fill={p.dark} />
      <path d="M240 246 Q320 236 372 262 Q384 276 366 286 Q300 300 236 280 Z" fill={p.dark} />
      <path d="M240 246 Q320 236 372 262 Q384 276 366 286 Q300 300 236 280 Z" fill={`url(#${p.shadeId})`} />
      <Line d="M252 258 Q316 252 362 270" p={p} dash="3 4" />
      <path d="M70 262 L300 262 Q240 286 70 270 Z" fill={p.darker} opacity="0.5" />
    </>
  ),
  beanie: (p) => (
    <>
      <path d="M90 250 Q86 100 200 90 Q314 100 310 250 Z" fill={p.base} stroke={p.outline} strokeWidth="1.5" />
      <path d="M90 250 Q86 100 200 90 Q314 100 310 250 Z" fill={`url(#${p.sheenId})`} />
      {Array.from({ length: 13 }, (_, i) => 104 + i * 16).map((x) => (
        <Line key={x} d={`M${x} 248 Q${(x + 200) / 2} 150 ${200 + (x - 200) * 0.2} 96`} p={p} w={1.2} />
      ))}
      <path d="M90 250 Q86 100 200 90 Q314 100 310 250 Z" fill={`url(#${p.shadeId})`} />
      <path d="M78 240 L322 240 L326 330 Q200 348 74 330 Z" fill={p.dark} />
      {Array.from({ length: 16 }, (_, i) => 84 + i * 15.5).map((x) => (
        <Line key={x} d={`M${x} 244 L${x} 332`} p={p} w={2.4} color="rgba(0,0,0,0.12)" />
      ))}
      <path d="M78 240 L322 240 L326 330 Q200 348 74 330 Z" fill={`url(#${p.shadeId})`} />
    </>
  ),
  sunglasses: (p) => (
    <>
      <path d="M44 196 Q20 190 14 168" fill="none" stroke={p.base} strokeWidth="9" strokeLinecap="round" />
      <path d="M356 196 Q380 190 386 168" fill="none" stroke={p.base} strokeWidth="9" strokeLinecap="round" />
      <circle cx="124" cy="226" r="78" fill={`url(#${p.lensId})`} />
      <circle cx="276" cy="226" r="78" fill={`url(#${p.lensId})`} />
      <circle cx="124" cy="226" r="78" fill="none" stroke={p.base} strokeWidth="13" />
      <circle cx="276" cy="226" r="78" fill="none" stroke={p.base} strokeWidth="13" />
      <circle cx="124" cy="226" r="78" fill="none" stroke={`url(#${p.shadeId})`} strokeWidth="13" />
      <circle cx="276" cy="226" r="78" fill="none" stroke={`url(#${p.shadeId})`} strokeWidth="13" />
      <path d="M196 208 Q200 186 204 208" fill="none" stroke={p.base} strokeWidth="11" strokeLinecap="round" />
      <path d="M78 190 Q100 164 136 160" fill="none" stroke="#fff" strokeWidth="7" opacity="0.28" strokeLinecap="round" />
      <path d="M230 190 Q252 164 288 160" fill="none" stroke="#fff" strokeWidth="7" opacity="0.28" strokeLinecap="round" />
    </>
  ),
  belt: (p) => (
    <>
      <path d="M200 120 a120 120 0 1 1 -1 0" fill="none" stroke={p.base} strokeWidth="40" />
      <path d="M200 120 a120 120 0 1 1 -1 0" fill="none" stroke={`url(#${p.sheenId})`} strokeWidth="40" />
      <path d="M200 150 a90 90 0 1 1 -1 0" fill="none" stroke={p.dark} strokeWidth="26" />
      <path d="M200 102 a138 138 0 1 1 -1 0" fill="none" stroke={p.line} strokeWidth="1.4" strokeDasharray="3 4" />
      <path d="M200 138 a102 102 0 1 1 -1 0" fill="none" stroke={p.line} strokeWidth="1.4" strokeDasharray="3 4" />
      <rect x="168" y="88" width="64" height="68" rx="10" fill="none" stroke="#C9A961" strokeWidth="9" />
      <line x1="200" y1="92" x2="200" y2="152" stroke="#A8873F" strokeWidth="6" strokeLinecap="round" />
      {[0, 1, 2].map((i) => <circle key={i} cx={262 + i * 22} cy={128 + i * 12} r="4" fill={p.darker} />)}
    </>
  ),
  socks: (p) => {
    // A pair of crew socks side by side: ribbed cuff, heel and toe in a deeper shade.
    const SOCK = 'M116 64 L202 64 L202 262 Q204 290 236 292 L304 294 Q344 296 344 334 Q344 372 302 374 L168 374 Q114 372 114 318 Z';
    const sock = (dx: number, dy: number, back: boolean) => (
      <g transform={`translate(${dx} ${dy})`}>
        <path d={SOCK} fill={back ? p.dark : p.base} stroke={p.outline} strokeWidth="1.5" strokeLinejoin="round" />
        <path d={SOCK} fill={`url(#${p.sheenId})`} />
        <path d="M114 300 Q114 372 168 374 Q148 340 158 300 Z" fill={p.darker} opacity="0.35" />
        <path d="M300 294 Q344 296 344 334 Q344 372 302 374 Q320 334 300 294 Z" fill={p.darker} opacity="0.35" />
        <path d="M116 64 L202 64 L202 116 L116 116 Z" fill={back ? p.darker : p.dark} opacity="0.55" />
        {Array.from({ length: 8 }, (_, i) => 126 + i * 10.5).map((x) => (
          <Line key={x} d={`M${x} 68 L${x} 112`} p={p} w={1.4} />
        ))}
        <path d={SOCK} fill={`url(#${p.shadeId})`} />
      </g>
    );
    return (
      <>
        {sock(42, -26, true)}
        {sock(0, 0, false)}
      </>
    );
  },
  scarf: (p) => (
    <>
      {/* Back tail, the loop around the neck, then the front tail with fringe */}
      <path d="M206 112 L272 98 L306 356 L240 368 Z" fill={p.dark} stroke={p.outline} strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M206 112 L272 98 L306 356 L240 368 Z" fill={`url(#${p.shadeId})`} />
      <Body d="M104 118 Q110 58 200 52 Q290 58 296 118 Q292 132 270 128 Q258 92 200 90 Q142 92 130 128 Q108 132 104 118 Z" p={p} />
      <Body d="M146 104 L222 112 L214 382 L138 382 Z" p={p} />
      {[312, 334].map((y) => (
        <path key={y} d={`M${139 + (y - 104) * 0.01} ${y} L${215 - (y - 104) * 0.03} ${y} L${215 - (y - 104) * 0.03} ${y + 10} L${139} ${y + 10} Z`} fill={p.darker} opacity="0.5" />
      ))}
      {Array.from({ length: 9 }, (_, i) => 144 + i * 8.5).map((x) => (
        <Line key={x} d={`M${x} 384 L${x - 1} 410`} p={p} w={2.4} color={p.dark} />
      ))}
      {Array.from({ length: 8 }, (_, i) => 246 + i * 8).map((x) => (
        <Line key={x} d={`M${x} 368 L${x + 2} 392`} p={p} w={2.2} color={p.darker} />
      ))}
      <Line d="M160 150 Q176 240 166 330" p={p} w={1.2} />
      <Line d="M196 140 Q206 230 198 320" p={p} w={1.2} />
    </>
  ),
};

/* ------------------------------- Back views -------------------------------- */
// Same silhouettes seen from behind: higher neckline, yokes, vents and back pockets; no plackets or buttons.

const cuffs = (p: Palette) => (
  <>
    <path d="M314 314 L352 304 L347 282 L310 290 Z" fill={p.dark} />
    <path d="M86 314 L48 304 L53 282 L90 290 Z" fill={p.dark} />
  </>
);
const hemRib = (p: Palette) => <path d="M109 380 Q200 390 291 380 L291 402 Q200 412 109 402 Z" fill={p.dark} />;
const backCollar = (p: Palette) => (
  <>
    <path d="M166 46 Q200 58 234 46 L236 62 Q200 76 164 62 Z" fill={p.base} stroke={p.line} strokeWidth="1.4" />
    <path d="M166 46 Q200 58 234 46 L236 62 Q200 76 164 62 Z" fill={`url(#${p.shadeId})`} />
  </>
);
const backPockets = (p: Palette, y: number, stitch?: string) =>
  [134, 222].map((x) => (
    <path key={x} d={`M${x} ${y} L${x + 44} ${y} L${x + 44} ${y + 46} L${x + 22} ${y + 56} L${x} ${y + 46} Z`} fill="none" stroke={stitch ?? p.line} strokeWidth="1.5" strokeDasharray={stitch ? '3 3' : undefined} />
  ));

const BACK: Partial<Record<ArtKind, (p: Palette) => ReactNode>> = {
  tee: (p) => (
    <>
      <Body d={TEE} p={p} />
      <Line d="M166 48 Q200 62 234 48" p={p} w={2.4} />
      <rect x="190" y="58" width="20" height="10" rx="1.5" fill={p.dark} opacity="0.5" />
      <Line d="M326 160 L298 146" p={p} />
      <Line d="M74 160 L102 146" p={p} />
      <Line d="M118 388 Q200 398 282 388" p={p} dash="3 4" />
      {teeFolds(p)}
    </>
  ),
  ringer: (p) => (
    <>
      <Body d={TEE} p={p} />
      <path d="M166 48 Q200 62 234 48 L236 58 Q200 74 164 58 Z" fill="#1E1E20" />
      <path d="M348 108 L320 172 L310 166 L338 102 Z" fill="#1E1E20" />
      <path d="M52 108 L80 172 L90 166 L62 102 Z" fill="#1E1E20" />
      {teeFolds(p)}
    </>
  ),
  polo: (p) => (
    <>
      <Body d={TEE} p={p} />
      {backCollar(p)}
      <Line d="M326 160 L298 146" p={p} />
      <Line d="M74 160 L102 146" p={p} />
      <Line d="M118 388 Q200 398 282 388" p={p} dash="3 4" />
      {teeFolds(p)}
    </>
  ),
  shirt: (p) => (
    <>
      <Body d={LONG} p={p} />
      {backCollar(p)}
      <Line d="M104 112 Q200 128 296 112" p={p} w={1.6} />
      <Line d="M192 120 L190 176" p={p} w={1.2} />
      <Line d="M208 120 L210 176" p={p} w={1.2} />
      <Line d="M316 290 L350 282" p={p} />
      <Line d="M84 290 L50 282" p={p} />
      {longFolds(p)}
    </>
  ),
  sweater: (p) => (
    <>
      <Body d={LONG} p={p} />
      <path d="M168 48 Q200 62 232 48 L234 58 Q200 74 166 58 Z" fill={p.dark} />
      {hemRib(p)}
      {Array.from({ length: 22 }, (_, i) => 113 + i * 8.2).map((x) => (
        <Line key={x} d={`M${x} ${382} L${x} ${402}`} p={p} w={0.8} />
      ))}
      {cuffs(p)}
      {longFolds(p)}
    </>
  ),
  hoodie: (p) => (
    <>
      <Body d={LONG} p={p} />
      {/* Hood lying flat down the back */}
      <path d="M146 58 Q128 170 200 196 Q272 170 254 58 Q228 44 200 44 Q172 44 146 58 Z" fill={p.base} stroke={p.line} strokeWidth="1.6" />
      <path d="M146 58 Q128 170 200 196 Q272 170 254 58 Q228 44 200 44 Q172 44 146 58 Z" fill={`url(#${p.shadeId})`} />
      <Line d="M200 46 L200 194" p={p} w={1.4} />
      <path d="M150 74 Q200 64 250 74" fill="none" stroke={p.darker} strokeWidth="5" opacity="0.35" />
      {hemRib(p)}
      {cuffs(p)}
      {longFolds(p)}
    </>
  ),
  jacket: (p) => (
    <>
      <Body d={LONG} p={p} />
      {backCollar(p)}
      <Line d="M100 120 Q200 138 300 120" p={p} w={1.6} />
      <path d="M109 388 Q200 398 291 388 L291 402 Q200 412 109 402 Z" fill={p.dark} />
      <path d="M314 314 L352 304 L348 288 L311 297 Z" fill={p.dark} />
      <path d="M86 314 L48 304 L52 288 L89 297 Z" fill={p.dark} />
      {longFolds(p)}
    </>
  ),
  coat: (p) => (
    <>
      <Body d="M134 62 L168 48 Q200 74 232 48 L266 62 L308 84 Q330 170 352 304 L314 314 L290 176 L300 430 Q200 440 100 430 L110 176 L86 314 L48 304 Q70 170 92 84 Z" p={p} />
      {backCollar(p)}
      <Line d="M98 118 Q200 136 302 118" p={p} w={1.6} />
      <path d="M110 214 Q200 226 290 214 L291 238 Q200 250 109 238 Z" fill={p.base} stroke={p.line} strokeWidth="1.4" />
      <path d="M110 214 Q200 226 290 214 L291 238 Q200 250 109 238 Z" fill={`url(#${p.shadeId})`} />
      <Line d="M200 248 L200 432" p={p} w={1.6} />
      <Line d="M206 330 L206 432" p={p} w={1} />
      <path d="M314 314 L352 304 L348 288 L311 297 Z" fill={p.dark} />
      <path d="M86 314 L48 304 L52 288 L89 297 Z" fill={p.dark} />
      {longFolds(p)}
    </>
  ),
  trousers: (p) => (
    <>
      <Body d="M128 34 L272 34 L290 420 L216 424 L200 150 L184 424 L110 420 Z" p={p} />
      <path d="M128 34 L272 34 L273 58 L127 58 Z" fill={p.dark} />
      {[150, 196, 250].map((x) => <rect key={x} x={x} y="32" width="6" height="28" rx="1" fill={p.darker} opacity="0.6" />)}
      <Line d="M200 58 L200 150" p={p} w={1.6} />
      {[140, 222].map((x) => (
        <g key={x}>
          <Line d={`M${x} 92 L${x + 40} 92`} p={p} w={2.4} />
          <Btn x={x + 20} y={84} r={3.4} p={p} />
        </g>
      ))}
      <Line d="M152 110 L148 418" p={p} w={1} />
      <Line d="M248 110 L252 418" p={p} w={1} />
    </>
  ),
  jeans: (p) => (
    <>
      <Body d="M128 34 L272 34 L290 420 L216 424 L200 150 L184 424 L110 420 Z" p={p} />
      <path d="M128 34 L272 34 L273 58 L127 58 Z" fill={p.dark} />
      <path d="M128 58 L200 92 L272 58" fill="none" stroke="#D6A24A" strokeWidth="1.4" strokeDasharray="3 3" />
      <Line d="M200 92 L200 150" p={p} w={1.4} dash="3 3" color="#D6A24A" />
      {backPockets(p, 100, '#D6A24A')}
      <rect x="226" y="38" width="30" height="16" rx="2" fill="#8B5E3C" />
      <Line d="M112 402 L184 406" p={p} w={1.4} dash="3 3" color="#D6A24A" />
      <Line d="M216 406 L288 402" p={p} w={1.4} dash="3 3" color="#D6A24A" />
    </>
  ),
  shorts: (p) => (
    <>
      <Body d="M124 90 L276 90 L300 300 L212 310 L200 190 L188 310 L100 300 Z" p={p} />
      <path d="M124 90 L276 90 L277 116 L123 116 Z" fill={p.dark} />
      <Line d="M200 116 L200 188" p={p} w={1.6} />
      {[140, 222].map((x) => <Line key={x} d={`M${x} 146 L${x + 38} 146`} p={p} w={2.2} />)}
      <Line d="M104 284 L190 294" p={p} dash="3 4" />
      <Line d="M210 294 L296 284" p={p} dash="3 4" />
    </>
  ),
};

/* ------------------------------ Rack hardware ------------------------------ */
//
// Everything that hangs on a Rack is drawn in "item units": 400 across the item's width (the same units as the
// 400×440 product drawings, so a drawing's y maps straight onto the hardware's y). Every hook curls over the rail
// at the same point, so one rail position works for all of them.

/**
 * Where the hook's curl wraps the rail, below the hanger's top edge, as a share of the hanger's width.
 * Racks place their rail (and the swing pivot) at this point so the hanger really hangs on it.
 */
export const HANGER_HOOK = 14 / 200;
/** The inside top of the curl, where it rests on a rail (same units as HANGER_HOOK). */
export const HANGER_REST = 7.3 / 200;
/** The hook is drawn at this share of the item's width. */
export const HANGER_WIDTH = 0.58;
/** CSS length from a garment's width to the point where its hanger rests on the rail. */
export const hangerRest = (garmentWidth: string, extra = '0px') => `calc(${garmentWidth} * ${(HANGER_WIDTH * HANGER_REST).toFixed(5)} + ${extra})`;

/** How a kind of product hangs: suit hanger inside tops, clip hanger on bottoms, S-hook through bag handles, S-hook and peg for small things. */
export type Mount = 'suit' | 'clip' | 'hook' | 'peg';
export function mountFor(art: string): Mount {
  if (['tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat'].includes(art)) return 'suit';
  if (['trousers', 'jeans', 'shorts'].includes(art)) return 'clip';
  if (['tote', 'backpack', 'crossbody'].includes(art)) return 'hook';
  return 'peg';
}

/** y (in the 400×440 drawing) of the edge that hangs: the collar, the waistband, the handle, or the top the peg grips. */
export const HANG_TOP: Record<string, number> = {
  tee: 48, ringer: 48, polo: 46, shirt: 46, sweater: 48, hoodie: 44, jacket: 46, coat: 48,
  trousers: 34, jeans: 34, shorts: 90,
  tote: 33, backpack: 29, crossbody: 26,
  watch: 20, cap: 113, beanie: 91, sunglasses: 186, belt: 84, sneaker: 172, runner: 166, boot: 60, socks: 40, scarf: 52,
};

/** y (item units) where each mount meets the item's top edge. */
export const MOUNT_ANCHOR: Record<Mount, number> = {
  /** Just under the hook's brass collar: the garment's collar sits here, the wood is inside it. */
  suit: 38,
  /** Between the clip jaws: the waistband is gripped 6 units deep. */
  clip: 64,
  /** The inside bottom of the S-hook's lower curl: the handle rests on it. */
  hook: 48,
  /** Between the peg's jaws. */
  peg: 70,
};

/** Half the suit hanger's span (item units): wider for tees, narrower for long-sleeved cuts, so the wood stays inside. */
export const suitSpan = (art: string) => (['tee', 'ringer', 'polo'].includes(art) ? 110 : 100);

/** A gently curved chevron with even thickness and slightly flared, rounded shoulder ends; centre (200, y0). */
function suitPath(S: number, y0 = 35, th = 11) {
  const L = (x: number) => (200 - x).toFixed(1);
  const R = (x: number) => (200 + x).toFixed(1);
  const ey = y0 + 0.4 * S;
  return [
    `M200 ${y0}`,
    `C${L(0.35 * S)} ${y0 + 0.06 * S} ${L(0.72 * S)} ${y0 + 0.24 * S} ${L(S)} ${ey}`,
    `C${L(S + 9)} ${ey + 4} ${L(S + 7)} ${ey + th + 4} ${L(S - 3)} ${ey + th + 1}`,
    `C${L(0.72 * S)} ${y0 + 0.24 * S + th} ${L(0.35 * S)} ${y0 + 0.06 * S + th} 200 ${y0 + th}`,
    `C${R(0.35 * S)} ${y0 + 0.06 * S + th} ${R(0.72 * S)} ${y0 + 0.24 * S + th} ${R(S - 3)} ${ey + th + 1}`,
    `C${R(S + 7)} ${ey + th + 4} ${R(S + 9)} ${ey + 4} ${R(S)} ${ey}`,
    `C${R(0.72 * S)} ${y0 + 0.24 * S} ${R(0.35 * S)} ${y0 + 0.06 * S} 200 ${y0}Z`,
  ].join(' ');
}

/** The light along the hanger's top edge. */
function suitHighlight(S: number, y0 = 35) {
  const p = (fx: number, fy: number) => `${(200 + fx * S).toFixed(1)} ${(y0 + fy * S + 1.4).toFixed(1)}`;
  return `M${p(-0.95, 0.37)} C${p(-0.7, 0.23)} ${p(-0.35, 0.06)} 200 ${y0 + 1.4} C${p(0.35, 0.06)} ${p(0.7, 0.23)} ${p(0.95, 0.37)}`;
}

/** The hook, in 200-wide hanger units (placed with HOOK_TRANSFORM): the curl rests on the rail. */
const HOOK_PATH = 'M100 31 L100 30 C100 25.5 91 24 91 14 A9 9 0 0 1 109 14 L109 19 Q109 22.5 112.5 22.5';
/** S-hook: the same curl over the rail, a stem down the left, and a lower curl whose inside bottom is MOUNT_ANCHOR.hook. */
const S_HOOK_PATH = 'M112.5 22.5 Q109 22.5 109 19 L109 14 A9 9 0 0 0 91 14 L91 34 A9 9 0 0 0 109 34 L109 29.5';
/** Hanger units → item units: the hook keeps the size and rail point it always had. */
const HOOK_TRANSFORM = `translate(${200 - 100 * HANGER_WIDTH * 2} 0) scale(${HANGER_WIDTH * 2})`;

function Chrome({ d, uid, transform, width = 3.4 }: { d: string; uid: string; transform?: string; width?: number }) {
  return (
    <g transform={transform}>
      <path d={d} fill="none" stroke="#2E3135" strokeWidth={width + 1.2} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" stroke={`url(#rack-chrome-${uid})`} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

/**
 * The metal and wood that hold an item on the Rack, drawn across the item's width. Render the "back" layer behind
 * the item (the suit hanger's wood, which sits inside a top) and the "front" layer over it (hooks, clips, pegs).
 * `visibleHanger`: the whole suit hanger in front, for a framed photo card hung below it.
 */
export function RackMount({
  mount,
  layer,
  art = 'tee',
  visibleHanger,
  className,
}: {
  mount: Mount;
  layer: 'back' | 'front';
  art?: string;
  visibleHanger?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const S = visibleHanger ? 150 : suitSpan(art);
  const wood = (
    <g>
      <path d={suitPath(S)} fill={`url(#rack-wood-${uid})`} stroke="#7E5229" strokeOpacity="0.45" strokeWidth="0.8" />
      <path d={suitHighlight(S)} fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="1.3" strokeLinecap="round" />
    </g>
  );
  const hook = (
    <>
      <Chrome d={HOOK_PATH} uid={uid} transform={HOOK_TRANSFORM} />
      <path d="M93.2 10.5 A9 9 0 0 1 105.5 7.2" transform={HOOK_TRANSFORM} fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="1" strokeLinecap="round" />
    </>
  );
  const brass = (
    <g>
      <rect x="195.5" y="30.5" width="9" height="7" rx="2" fill="#C9A961" />
      <rect x="195.5" y="30.5" width="9" height="2.4" rx="1.2" fill="#fff" opacity="0.4" />
    </g>
  );
  const clip = (cx: number) => (
    <g key={cx}>
      <rect x={cx - 3} y="42" width="6" height="7" rx="2" fill={`url(#rack-metal-${uid})`} />
      <path d={`M${cx - 8} 48 h16 l-1.5 16 q-6.5 3 -13 0 Z`} fill={`url(#rack-metal-${uid})`} stroke="#3A3D42" strokeOpacity="0.6" strokeWidth="0.8" />
      <path d={`M${cx - 5} 52 h10`} stroke="#fff" strokeOpacity="0.55" strokeWidth="1" strokeLinecap="round" />
      <path d={`M${cx - 6.5} 64 l1 6 h11 l1 -6 Z`} fill="#2E3135" />
    </g>
  );

  let body: ReactNode = null;
  if (mount === 'suit') {
    // The wood sits inside the garment (back layer); the hook and its brass collar show above the collar (front).
    if (visibleHanger) body = layer === 'front' ? <>{hook}{wood}{brass}</> : null;
    else body = layer === 'back' ? wood : <>{hook}{brass}</>;
  } else if (layer === 'front') {
    if (mount === 'clip') {
      // A chrome bar with two spring clips gripping the waistband.
      body = (
        <>
          <Chrome d={HOOK_PATH} uid={uid} transform={HOOK_TRANSFORM} />
          <path d="M200 35 V41" stroke="#3A3D42" strokeWidth="3.4" strokeLinecap="round" />
          <rect x="118" y="39.5" width="164" height="5" rx="2.5" fill={`url(#rack-metal-${uid})`} stroke="#2E3135" strokeOpacity="0.55" strokeWidth="0.8" />
          {clip(146)}
          {clip(254)}
        </>
      );
    } else if (mount === 'hook') {
      // An S-hook: one curl over the rail, the other through the bag's handle.
      body = <Chrome d={S_HOOK_PATH} uid={uid} transform={HOOK_TRANSFORM} />;
    } else {
      // An S-hook with a small peg clip gripping the item's top edge.
      body = (
        <>
          <Chrome d={S_HOOK_PATH} uid={uid} transform={HOOK_TRANSFORM} />
          <circle cx="200" cy="49.5" r="3.6" fill="none" stroke="#5C6067" strokeWidth="1.6" />
          <path d="M191 53 h18 l-1.5 14 q-7.5 3 -15 0 Z" fill={`url(#rack-metal-${uid})`} stroke="#3A3D42" strokeOpacity="0.6" strokeWidth="0.8" />
          <path d="M194 57 h12" stroke="#fff" strokeOpacity="0.55" strokeWidth="1" strokeLinecap="round" />
          <path d="M192.5 67 l1 7 h13 l1 -7 Z" fill="#2E3135" />
        </>
      );
    }
  }
  if (!body) return null;
  return (
    <svg viewBox="0 0 400 120" className={cn('pointer-events-none block h-auto w-full', className)} aria-hidden overflow="visible">
      <defs>
        <linearGradient id={`rack-chrome-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7D828A" />
          <stop offset="0.35" stopColor="#F4F5F7" />
          <stop offset="0.6" stopColor="#B4B8BF" />
          <stop offset="1" stopColor="#6E737B" />
        </linearGradient>
        <linearGradient id={`rack-metal-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F2F3F5" />
          <stop offset="0.5" stopColor="#A9ADB4" />
          <stop offset="1" stopColor="#5C6067" />
        </linearGradient>
        <linearGradient id={`rack-wood-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#EFC898" />
          <stop offset="0.55" stopColor="#D6A266" />
          <stop offset="1" stopColor="#B07A44" />
        </linearGradient>
      </defs>
      {body}
    </svg>
  );
}
