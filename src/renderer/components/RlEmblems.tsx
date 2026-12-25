// 1.40 (owner's wish): emblems for the Rocket League style of the ranks (Wood, Bronze … Supersonic Legend). Our own
// drawings in the colours of those ranks, not the game's own picture files. A crest per rank: a faceted shield with
// blades for wings, more and longer ones the higher you are, then a crown (Champion) and a halo (Supersonic Legend).
import type { ReactNode } from 'react';

type Colors = [string, string, string];
type Art = (id: string, c: Colors) => ReactNode;

const SHIELD = 'M32 13 L46 18 L44.4 39 L32 56 L19.6 39 L18 18 Z';
const SHIELD_RIGHT = 'M32 13 L46 18 L44.4 39 L32 56 Z';
const PLATE = 'M32 17.6 L42 21.3 L40.7 37.4 L32 49.6 L23.3 37.4 L22 21.3 Z';

/** One wing blade: from (x, y) pointing `deg` degrees (180 = left, 270 = up), cut off at a slant like a fin. */
function blade(x: number, y: number, deg: number, len: number, w: number) {
  const a = (deg * Math.PI) / 180;
  const p = (u: number, v: number) => `${(x + u * Math.cos(a) - v * Math.sin(a)).toFixed(2)} ${(y + u * Math.sin(a) + v * Math.cos(a)).toFixed(2)}`;
  return `M${p(0, -w * 0.5)} L${p(len * 0.72, -w * 0.62)} L${p(len, w * 0.5)} L${p(len * 0.2, w * 0.5)} L${p(0, w * 0.3)} Z`;
}

/** The left wing: `count` blades from the lowest (`degFrom`, `lenFrom`) to the top one (`degTo`, `lenTo`). */
function wing(count: number, degFrom: number, degTo: number, lenFrom: number, lenTo: number, w: number) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 1;
    out.push(blade(23 - 2 * t, 41 - 19 * t, degFrom + (degTo - degFrom) * t, lenFrom + (lenTo - lenFrom) * t, w));
  }
  return out;
}

/** A pointed chevron with its tip at (32, y). */
function chevron(y: number, half: number, thick: number) {
  const drop = half * 0.72;
  return `M32 ${y} L${32 + half} ${y + drop} V${y + drop + thick} L32 ${y + thick} L${32 - half} ${y + drop + thick} V${y + drop} Z`;
}

const stops = (id: string, list: string[]) => (
  <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
    {list.map((s, i) => (
      <stop key={i} offset={i / (list.length - 1)} stopColor={s} />
    ))}
  </linearGradient>
);

const BRONZE = ['#ffd2a6', '#c9793b', '#6d3512'];
const SILVER = ['#ffffff', '#b4bfcc', '#5d6878'];
const GOLD = ['#fff6bf', '#f4bd2a', '#935a00'];
const PLATINUM = ['#e2ffff', '#4ed9dc', '#0d6b78'];
const DIAMOND = ['#e0f1ff', '#3f94ff', '#0c3a9c'];
const CHAMPION = ['#f3dcff', '#a95cf2', '#4a158f'];
const GRAND = ['#ffd3cf', '#f0303f', '#7a0618'];
const LEGEND = ['#ffffff', '#f3dcff', '#b06be0'];

/** A crest: glow, wings, crown, the faceted shield with a dark plate, and `core` on the plate. */
function crest(metal: string[], plate: string[], wings: string[], glow: number, crown: string, trim: string, core: (id: string) => ReactNode): Art {
  return (id, c) => (
    <>
      <defs>
        {stops(`${id}m`, metal)}
        {stops(`${id}t`, [metal[0], trim, metal[2]])}
        {stops(`${id}p`, plate)}
        <radialGradient id={`${id}glow`}>
          <stop offset="0.2" stopColor={c[0]} stopOpacity="0.75" />
          <stop offset="1" stopColor={c[0]} stopOpacity="0" />
        </radialGradient>
        <filter id={`${id}blur`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>
      {glow > 0 && <circle className="rk-pulse" cx="32" cy="29" r="32" fill={`url(#${id}glow)`} opacity={glow} />}
      {wings.length > 0 && (
        <g id={`${id}wing`}>
          {wings.map((d, i) => (
            <path key={i} d={d} fill={`url(#${id}m)`} stroke={metal[2]} strokeWidth="0.7" strokeLinejoin="round" />
          ))}
        </g>
      )}
      {wings.length > 0 && <use href={`#${id}wing`} transform="matrix(-1 0 0 1 64 0)" />}
      {crown !== '' && <path d={crown} fill={`url(#${id}t)`} stroke={metal[2]} strokeWidth="0.8" strokeLinejoin="round" />}
      <path d={SHIELD} fill={`url(#${id}t)`} stroke={metal[2]} strokeWidth="1" strokeLinejoin="round" />
      <path d={SHIELD_RIGHT} fill="#000" opacity="0.16" />
      <path d="M18.9 18.4 L32 13.7 L45.1 18.4" fill="none" stroke="#fff" strokeOpacity="0.8" strokeWidth="0.8" />
      <path d={PLATE} fill={`url(#${id}p)`} stroke={metal[2]} strokeWidth="0.9" strokeLinejoin="round" />
      {core(id)}
    </>
  );
}

const CROWN = 'M20 17.6 L17.5 7.5 L26 12.2 L32 3 L38 12.2 L46.5 7.5 L44 17.6 L32 13.2 Z';
const CROWN_TALL = 'M20 17.6 L15.5 4.5 L23.6 9.6 L26.4 4.4 L32 -1 L37.6 4.4 L40.4 9.6 L48.5 4.5 L44 17.6 L32 13.2 Z';

/** `n` chevrons on the plate, one above the other. */
const chevrons = (n: number) => (id: string) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <path key={i} d={chevron(33 - n * 3.3 + i * 6, 6.6, 3.2)} fill={`url(#${id}m)`} stroke="#000" strokeOpacity="0.35" strokeWidth="0.5" strokeLinejoin="round" />
    ))}
  </>
);

/** A cut gem on the plate, `s` times its size. */
const gem = (s: number) => (id: string) => (
    <g transform={`translate(32 32) scale(${s})`}>
      <path className="rk-pulse" d="M0 -9 L7.5 -2.5 L0 10 L-7.5 -2.5 Z" fill="#fff" opacity="0.5" filter={`url(#${id}blur)`} />
      <path d="M0 -9 L7.5 -2.5 L0 10 L-7.5 -2.5 Z" fill={`url(#${id}m)`} />
      <path d="M0 -9 L-7.5 -2.5 L-2.6 -2.5 Z" fill="#fff" opacity="0.75" />
      <path d="M0 -9 L-2.6 -2.5 H2.6 Z" fill="#fff" opacity="0.45" />
      <path d="M-7.5 -2.5 H-2.6 L0 10 Z" fill="#fff" opacity="0.25" />
      <path d="M2.6 -2.5 H7.5 L0 10 Z" fill="#000" opacity="0.22" />
      <path d="M0 -9 L7.5 -2.5 L0 10 L-7.5 -2.5 Z" fill="none" stroke="#fff" strokeOpacity="0.8" strokeWidth="0.6" strokeLinejoin="round" />
    </g>
);

/** Wood, Bronze, Silver, Gold, Platinum, Diamond, Champion, Grand Champion, Supersonic Legend. */
const RL_ART: Art[] = [
  // Wood: planks nailed together, with a crack.
  (id) => (
    <>
      <defs>
        {stops(`${id}w`, ['#c08a52', '#8a5a2e', '#573417'])}
        <clipPath id={`${id}clip`}>
          <path d={SHIELD} />
        </clipPath>
      </defs>
      <path d={SHIELD} fill={`url(#${id}w)`} />
      <g clipPath={`url(#${id}clip)`} fill="none" strokeLinecap="round">
        <path d="M27.3 10 V58 M36.7 10 V58" stroke="#3a210c" strokeWidth="1.1" />
        <path d="M28.2 10 V58 M37.6 10 V58" stroke="#e0b07a" strokeOpacity="0.45" strokeWidth="0.6" />
        <path d="M21 16 C22.5 24 20.5 30 23 42 M24.6 14 C25.6 22 23.6 32 25.4 46 M30 12 C31.4 22 29.4 28 30.6 54 M33.8 12 C32.8 20 35 30 33.4 54 M39.4 14 C40.6 24 38.6 32 40 46 M43 16 C42 24 43.6 30 41.8 40" stroke="#4a2a10" strokeOpacity="0.6" strokeWidth="0.7" />
        <ellipse cx="32" cy="30" rx="1.7" ry="2.9" stroke="#4a2a10" strokeWidth="0.8" />
        <ellipse cx="32" cy="30" rx="0.6" ry="1.3" fill="#4a2a10" stroke="none" />
      </g>
      <path d="M18.4 22 L45.6 22 L45.2 27 L18.8 27 Z" fill="#a87440" stroke="#3a210c" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M19.8 38 H44.2 L41 43 H23 Z" fill="#a87440" stroke="#3a210c" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M20 23.4 H44 M21.6 39.4 H42.4" stroke="#e8bd88" strokeOpacity="0.6" strokeWidth="0.6" />
      <circle cx="22.6" cy="24.6" r="1.1" fill="#d5dae0" stroke="#33251a" strokeWidth="0.5" />
      <circle cx="41.4" cy="24.6" r="1.1" fill="#d5dae0" stroke="#33251a" strokeWidth="0.5" />
      <circle cx="25" cy="40.6" r="1.1" fill="#d5dae0" stroke="#33251a" strokeWidth="0.5" />
      <circle cx="39" cy="40.6" r="1.1" fill="#d5dae0" stroke="#33251a" strokeWidth="0.5" />
      <path d="M46 18 L41.6 20.4 L43 23.4 L38.6 27.6 L40 30.4" fill="none" stroke="#241304" strokeWidth="1.1" strokeLinejoin="round" />
      <path d={SHIELD} fill="none" stroke="#3a210c" strokeWidth="1.5" strokeLinejoin="round" />
    </>
  ),
  crest(BRONZE, ['#5b2c10', '#2c1306'], [], 0, '', '#d98a4a', chevrons(1)),
  crest(SILVER, ['#4a5565', '#1e2530'], wing(2, 172, 196, 9, 13, 6), 0, '', '#ccd5df', chevrons(2)),
  crest(GOLD, ['#6b4300', '#2e1b00'], wing(3, 170, 212, 10, 18, 6), 0.25, '', '#ffd24a', chevrons(3)),
  crest(PLATINUM, ['#0c4f5c', '#04222a'], wing(3, 168, 222, 12, 23, 7), 0.35, '', '#7becec', gem(0.85)),
  crest(DIAMOND, ['#0c2c72', '#040f30'], wing(4, 165, 230, 12, 26, 7), 0.45, '', '#6fb2ff', gem(1.15)),
  crest(CHAMPION, ['#3b1172', '#160530'], wing(4, 160, 236, 14, 28, 7), 0.5, CROWN, '#c98bff', gem(1.05)),
  crest(GRAND, ['#5e0716', '#200208'], wing(6, 148, 243, 15, 32, 7), 0.7, CROWN_TALL, '#ffc23a', gem(1.1)),
  // Supersonic Legend: white and violet, with a halo behind it.
  (id, c) => (
    <>
      <g fill="none" stroke="#e9c6ff">
        <circle cx="32" cy="23.7" r="31" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="14 4.2" />
        <circle cx="32" cy="23.7" r="28" strokeOpacity="0.35" strokeWidth="0.6" strokeDasharray="2 3" />
      </g>
      {crest(LEGEND, ['#7a35c0', '#2a0a58'], wing(6, 146, 247, 16, 33, 7), 0.9, CROWN_TALL, '#ffffff', (k) => (
        <>
          <path className="rk-pulse" d="M32 20 L34.8 29.2 L41 32 L34.8 34.8 L32 47 L29.2 34.8 L23 32 L29.2 29.2 Z" fill="#ff9cf0" filter={`url(#${k}blur)`} />
          <path d="M32 20.5 L34.4 29.6 L40.4 32 L34.4 34.4 L32 46 L29.6 34.4 L23.6 32 L29.6 29.6 Z" fill="#fff" />
          <circle cx="32" cy="32" r="1.8" fill="#d58bff" />
        </>
      ))(id, c)}
    </>
  ),
];

/** The drawing for a level (1 … 10; the first two are both Wood). Small ones are blown up a bit, tall wings fitted in. */
export function rlArt(level: number, id: string, c: Colors) {
  const i = Math.max(0, level - 2);
  const s = i < 2 ? 1.15 : i > 6 ? 0.93 : 1;
  const down = i < 2 ? 34 * (1 - s) : i > 6 ? 10 : i === 6 ? 4 : 0;
  return (
    <g transform={`translate(${(32 * (1 - s)).toFixed(2)} ${down.toFixed(2)}) scale(${s})`}>{RL_ART[i](id, c)}</g>
  );
}
