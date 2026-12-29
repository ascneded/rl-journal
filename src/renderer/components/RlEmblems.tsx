// 1.40 (owner's wish): emblems for the Rocket League style of the ranks (Bronze, Silver … Supersonic Legend).
// 1.41 (owner's wish): closer to the game's: glowing chrome outlines, one simple shape per rank (ring, hexagon, cut
// triangle, star, gem), then a rhombus crest (Champion) and winged crests (Grand Champion, Supersonic Legend). Drawn by
// us in that style, not the game's own picture files.
// 1.42 (owner's wish): in the style of the game's III ranks (plates on the frame, three bars inside, full wings); Supersonic
// Legend has only one version.
// 1.61 (owner's wish): no Wood any more, and Grand Champion I, II and III. Redrawn and glossy versions of the others were
// tried and turned down: the owner likes these.
import type { ReactNode } from 'react';


type Art = (id: string) => ReactNode;

/** A top-to-bottom gradient over the whole picture, from [offset, colour] stops. */
const metal = (id: string, list: [number, string][]) => (
  <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="4" x2="0" y2="60">
    {list.map((s, i) => (
      <stop key={i} offset={s[0]} stopColor={s[1]} />
    ))}
  </linearGradient>
);

/** The glow round a drawing: tight and strong, then wide and soft. */
const glow = (id: string, color: string) => (
  <filter id={id} x="-30%" y="-30%" width="160%" height="160%">
    <feDropShadow dx="0" dy="0" stdDeviation="0.9" floodColor={color} floodOpacity="0.9" />
    <feDropShadow dx="0" dy="0" stdDeviation="2.4" floodColor={color} floodOpacity="0.55" />
  </filter>
);

/** An outlined shape in chrome with armour `plates` on its frame and a `mark` inside it that never leaves the shape. */
function outline(shape: string, plates: string, light: string, stops: [number, string][], halo: string, mark: string): Art {
  return (id) => (
    <>
      <defs>
        {metal(`${id}m`, stops)}
        {glow(`${id}g`, halo)}
        <clipPath id={`${id}c`}>
          <path d={shape} />
        </clipPath>
      </defs>
      <g filter={`url(#${id}g)`}>
        <path d={shape} fill={halo} fillOpacity="0.1" />
        <g clipPath={`url(#${id}c)`} fill={`url(#${id}m)`} stroke={light} strokeWidth="0.6" strokeLinejoin="round">
          <path d={mark} />
        </g>
        <path d={shape} fill="none" stroke={light} strokeWidth="5.2" strokeLinejoin="miter" />
        <path d={plates} fill={light} stroke={light} strokeWidth="1" strokeLinejoin="miter" />
        <path d={shape} fill="none" stroke={`url(#${id}m)`} strokeWidth="4.2" strokeLinejoin="miter" />
        <path d={plates} fill={`url(#${id}m)`} />
      </g>
    </>
  );
}

const RING = 'M32 9 A23 23 0 1 1 31.99 9 Z';
const HEXAGON = 'M20 11.5 H44 L57 32 L44 52.5 H20 L7 32 Z';
const TRIANGLE = 'M27 9.5 H37 L56.5 42 L49 53.5 H15 L7.5 42 Z';
const STAR = 'M29.6 7.5 H34.4 L39.6 23.4 H56.4 L57.6 27.6 L44.4 37.4 L49.6 52.8 L45.8 55.6 L32 45.8 L18.2 55.6 L14.4 52.8 L19.6 37.4 L6.4 27.6 L7.6 23.4 H24.4 Z';
const GEM = 'M18.5 11.5 H45.5 L56.5 26 L32 55.5 L7.5 26 Z';

/** A piece of a ring round (32, 32), between radius `r0` and `r1`, from `a0` to `a1` degrees (0 = right, 90 = down). */
function arc(r0: number, r1: number, a0: number, a1: number) {
  const p = (r: number, a: number) => `${(32 + r * Math.cos((a * Math.PI) / 180)).toFixed(2)} ${(32 + r * Math.sin((a * Math.PI) / 180)).toFixed(2)}`;
  return `M${p(r1, a0)} A${r1} ${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0} ${r0} 0 0 0 ${p(r0, a0)} Z `;
}

const RING_PLATES = arc(20.9, 27.6, -128, -52) + arc(20.9, 26.8, 62, 118) + arc(20.9, 26.8, -14, 22) + arc(20.9, 26.8, 158, 194);
const HEXAGON_PLATES =
  'M17.6 7 H46.4 L51.4 15 L47.8 17.4 L43.4 13.6 H20.6 L16.2 17.4 L12.6 15 Z M17.6 57 H46.4 L51.4 49 L47.8 46.6 L43.4 50.4 H20.6 L16.2 46.6 L12.6 49 Z M3.4 32 L7.4 25.6 L10.6 30 V34 L7.4 38.4 Z M60.6 32 L56.6 25.6 L53.4 30 V34 L56.6 38.4 Z';
const TRIANGLE_PLATES =
  'M25 5.4 H39 L44.4 15 L40.6 18.4 L35.8 11.6 H28.2 L23.4 18.4 L19.6 15 Z M3.6 42 L9.6 31.6 L14.2 34 L10 41.8 L16.2 51.4 H23 V57.4 H13 Z M60.4 42 L54.4 31.6 L49.8 34 L54 41.8 L47.8 51.4 H41 V57.4 H51 Z';
const STAR_PLATES =
  'M20.6 18.4 H27.6 L25.6 25.4 H17.6 Z M43.4 18.4 H36.4 L38.4 25.4 H46.4 Z M12.4 35.4 L18.4 33.4 L21.6 38.2 L18.4 43.4 L14.4 42 Z M51.6 35.4 L45.6 33.4 L42.4 38.2 L45.6 43.4 L49.6 42 Z';
const GEM_PLATES =
  'M20.4 6.8 H43.6 L46.4 10 V13.6 H17.6 V10 Z M3 26 L9.4 16.8 L13.8 19.6 L10.2 25.8 L16.6 33.6 L13.6 37.8 Z M61 26 L54.6 16.8 L50.2 19.6 L53.8 25.8 L47.4 33.6 L50.4 37.8 Z';

/** The marks: three bars each. */
const FAN = 'M29.7 10 H34.3 L36.8 58 H27.2 Z M22.4 13 L26.6 11.4 L23.4 58 L9.6 54 Z M41.6 13 L37.4 11.4 L40.6 58 L54.4 54 Z';
const HEXAGON_BARS = 'M9 46 L25.6 17.2 L30 20.4 L15 50 Z M21.4 56 L38.6 17.6 L43.2 21 L28 56 Z M34.4 56 L47.6 26.6 L52 30.4 L41 56 Z';
const TRIANGLE_BARS =
  'M20 17.6 L23.8 15.6 L32 24.6 L40.2 15.6 L44 17.6 L32 30.6 Z M14.6 26.6 L18.6 24.8 L32 38.6 L45.4 24.8 L49.4 26.6 L32 44.6 Z M9.6 36.2 L13.4 34.2 L32 50.4 L50.6 34.2 L54.4 36.2 L32 56 Z';
const STAR_BARS = 'M32 13.6 L35.4 52 H28.6 Z M24 22 L28.4 26 L23.4 58 L12 58 Z M40 22 L35.6 26 L40.6 58 L52 58 Z';
const GEM_BARS = 'M12 36 L27.4 16.2 L32 19.4 L17 40 Z M20.4 46 L39.4 18.6 L44 22 L25.4 50 Z M29 56 L47.6 28 L52.6 30 L34.6 57 Z';

/** Champion's left wing. */
const CHAMPION_WING = 'M1.6 10.4 C9 15.8 17 18.2 27 18.2 V56 H21.4 L18.8 48.4 L10.8 43 L8 32.6 L2.2 26.8 Z';
const SSL_WING = 'M1 9 C7 14.6 13 17.4 21 18.6 L14.8 29.6 L16.4 37 L10.8 35 L8.4 26.4 L1.6 21.6 Z';
const SSL_FIN = 'M9.4 38.4 L13.6 38.2 L15.8 42.4 L8 46.4 Z M16.6 38.6 L20.8 39.8 L23.2 44 L18.8 43.8 Z';

/** Grand Champion, left side: I and II have a solid red wing with a white blade under it, III separate feathers; II and
 *  III also have a shard above and below. */
const GC_WING = 'M1 12 L9 17.2 L19.6 20.6 L13.4 29.6 L5.8 27.4 L3.2 20.6 Z';
const GC_BLADE = 'M7.4 29.4 L12.4 31.2 L18.4 41 L16 43.4 L10.6 38.8 Z';
const GC_SHARDS = 'M22.4 11.4 L25.8 17 L22.8 20.4 L20.8 18.6 L18 18.4 Z M16.6 48.8 L18.4 45 L21.8 43.8 L25.8 48.8 Z';
const GC_FEATHERS =
  'M1.4 11.4 L12 18.2 L20.4 21.6 L18 24.8 L2.2 18.8 Z M1.6 23.2 L17 26.2 L14.8 29.4 L2.8 28.2 Z M6.6 32 L12.6 31.4 L14 34.4 L8 35.8 Z M10.8 39.4 L15.2 36.8 L18 40.8 L13.6 43.6 Z';

/** Grand Champion I, II and III: a white band with a tall red rhombus, a cut ruby and a spark. */
function grandChampion(n: 1 | 2 | 3): Art {
  return (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0.13, '#ffd3cf'], [0.33, '#ff5b5b'], [0.42, '#ff8d8a']])}
        {metal(`${id}n`, [[0.13, '#ffffff'], [0.42, '#ffd9d6'], [0.71, '#ff9d99']])}
        {metal(`${id}r`, [[0.09, '#ff8f8b'], [0.38, '#ffc9c5'], [0.62, '#ffb3af'], [0.91, '#ff9b97']])}
        {metal(`${id}h`, [[0, '#ffffff'], [0.5, '#ffffff'], [0.51, '#ffbdb9'], [0.68, '#ff9f9b']])}
        {glow(`${id}g`, '#ff2f3c')}
      </defs>
      {/* A little smaller, so the glow isn't cut off at the wing tips. */}
      <g transform="translate(1.3 1.3) scale(0.96)">
        <g filter={`url(#${id}g)`} strokeLinejoin="round">
          <g id={`${id}w`}>
            {n === 3 ? (
              <path d={GC_FEATHERS} fill={`url(#${id}n)`} stroke="#fff" strokeWidth="0.4" />
            ) : (
              <>
                <path d={GC_WING} fill={`url(#${id}m)`} stroke="#ffe3e1" strokeWidth="0.6" />
                <path d={GC_BLADE} fill="#fff4f3" />
              </>
            )}
            {n > 1 && <path d={GC_SHARDS} fill={n === 2 ? '#fff1f0' : '#ffb7b3'} />}
          </g>
          <use href={`#${id}w`} transform="matrix(-1 0 0 1 64 0)" />
          <path d="M32 8.6 L47.4 32 L32 55.4 L16.6 32 Z M20.6 22.4 H43.4 L50.2 32 L43.4 41.6 H20.6 L13.8 32 Z" fill="#4a0d18" stroke="#4a0d18" strokeWidth="2" />
          <path d="M32 8.6 L47.4 32 L32 55.4 L16.6 32 Z" fill={`url(#${id}r)`} />
          <path d="M20.6 22.4 H43.4 L50.2 32 L43.4 41.6 H20.6 L13.8 32 Z" fill={`url(#${id}h)`} />
          <path d="M32 8.6 L47.4 32 L32 55.4 L16.6 32 Z" fill={`url(#${id}r)`} opacity="0.3" />
          <path d="M32 11.6 L45.4 32 L32 52.4 L18.6 32 Z" fill="none" stroke="#ff8f8b" strokeWidth="0.7" />
          <path d="M32 16 L42.6 32 L32 48 L21.4 32 Z" fill="#3a0a16" />
        </g>
        <path d="M32 19.4 L40.2 32 L32 44.6 L23.8 32 Z" fill="#f0123c" />
        <path d="M32 19.4 L23.8 32 H32 Z" fill="#ff8f90" />
        <path d="M32 19.4 L40.2 32 H32 Z" fill="#ff5c66" />
        <path d="M32 44.6 L40.2 32 H32 Z" fill="#cf0032" />
        <path className="rk-pulse" d="M32 24.4 L33.2 30.8 L38 32 L33.2 33.2 L32 39.6 L30.8 33.2 L26 32 L30.8 30.8 Z" fill="#fff" opacity="0.85" />
      </g>
    </>
  );
}

/** Bronze, Silver, Gold, Platinum, Diamond, Champion, Grand Champion I, II, III, Supersonic Legend. */
const RL_ART: Art[] = [
  outline(RING, RING_PLATES, '#ffcf9a', [[0, '#ffe0c2'], [0.35, '#c67a35'], [0.52, '#5e2f0a'], [0.66, '#a85c1c'], [1, '#f0a24e']], '#ff8a1e', FAN),
  outline(HEXAGON, HEXAGON_PLATES, '#ffffff', [[0, '#ffffff'], [0.4, '#a9adb3'], [0.55, '#4d5157'], [0.7, '#9da1a7'], [1, '#f1f3f5']], '#c9d3de', HEXAGON_BARS),
  outline(TRIANGLE, TRIANGLE_PLATES, '#fff08a', [[0, '#fffbe0'], [0.3, '#ffd92e'], [0.55, '#8a6200'], [0.75, '#d9a514'], [1, '#ffd93b']], '#ffb400', TRIANGLE_BARS),
  outline(STAR, STAR_PLATES, '#e6ffff', [[0, '#ffffff'], [0.35, '#d5fbff'], [0.52, '#27b4f0'], [0.7, '#7fe6ff'], [1, '#d8fbff']], '#35c9f5', STAR_BARS),
  outline(GEM, GEM_PLATES, '#9fe4ff', [[0, '#ffffff'], [0.25, '#7fe9ff'], [0.5, '#1187ee'], [0.68, '#0a4fc4'], [1, '#8fd0ff']], '#0a62ff', GEM_BARS),
  // Champion: violet wings, a pale rhombus and a white crest with a dark stone.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0.15, '#ffffff'], [0.42, '#b98cff'], [0.56, '#4a2596'], [0.66, '#8d5be0'], [0.9, '#efe2ff']])}
        {glow(`${id}g`, '#8a4bff')}
      </defs>
      <g filter={`url(#${id}g)`}>
        <g id={`${id}w`}>
          <path d={CHAMPION_WING} fill={`url(#${id}m)`} stroke="#efe2ff" strokeWidth="0.8" strokeLinejoin="round" />
          <path d="M2.2 26.8 L8 32.6 L10.8 43 L18.8 48.4 L18 34 L9 24 Z" fill="#fff" opacity="0.14" />
        </g>
        <use href={`#${id}w`} transform="matrix(-1 0 0 1 64 0)" />
        <path d="M32 3 L47.4 32 L32 61 L16.6 32 Z" fill="#d9c4ff" stroke="#fff" strokeWidth="1" strokeLinejoin="round" />
        <path d="M32 3 L47.4 32 L32 61 Z" fill="#8d5be0" opacity="0.4" />
        <path d="M32 12.6 L38.4 21.6 H44.4 L42 32 L44.4 42.4 H38.4 L32 51.4 L25.6 42.4 H19.6 L22 32 L19.6 21.6 H25.6 Z" fill="#fff" />
        <path d="M32 20.6 L38.6 32 L32 43.4 L25.4 32 Z" fill="#5a2fb5" />
        <path d="M32 25 L36.2 32 L32 39 L27.8 32 Z" fill="#2c1366" />
      </g>
    </>
  ),
  grandChampion(1),
  grandChampion(2),
  grandChampion(3),
  // Supersonic Legend: silver wings and fins, a pointed crest and a glowing magenta stone.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0.05, '#ffffff'], [0.3, '#f4f6f8'], [0.45, '#b3b8bf'], [0.62, '#ffffff'], [1, '#c4c8ce']])}
        {glow(`${id}g`, '#ffffff')}
        <radialGradient id={`${id}s`} gradientUnits="userSpaceOnUse" cx="32" cy="30" r="10">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.3" stopColor="#ff7df5" />
          <stop offset="0.65" stopColor="#c000c8" />
          <stop offset="1" stopColor="#4a0060" />
        </radialGradient>
        <filter id={`${id}b`} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
      </defs>
      <g filter={`url(#${id}g)`}>
        <g id={`${id}w`} fill={`url(#${id}m)`} stroke="#8f959d" strokeWidth="0.4" strokeLinejoin="round">
          <path d={SSL_WING} />
          <path d={SSL_FIN} />
          <path d="M21 18.6 L14.8 29.6 L12 28 L13.4 17 Z" fill="#9ba1a9" opacity="0.45" stroke="none" />
        </g>
        <use href={`#${id}w`} transform="matrix(-1 0 0 1 64 0)" />
        <path d="M22.6 19.4 H41.4 L48 29.6 L42.4 37.6 L32 53 L21.6 37.6 L16 29.6 Z" fill={`url(#${id}m)`} stroke="#7d838b" strokeWidth="0.6" strokeLinejoin="round" />
        <path d="M22.6 19.4 H41.4 L38.8 23.4 H25.2 Z" fill="#fff" />
        <path d="M16 29.6 L22.6 19.4 L25.2 23.4 L21 29.6 L32 46 V53 Z" fill="#fff" opacity="0.6" />
        <path d="M42.4 37.6 L48 29.6 L43 29.6 L32 46 V53 Z" fill="#858b94" opacity="0.4" />
      </g>
      <path d="M23.4 25 H40.6 L41.6 28.4 L32 43 L22.4 28.4 Z" fill="#1c0626" />
      <path d="M25 26.4 H39 L39.8 28.8 L32 40.4 L24.2 28.8 Z" fill={`url(#${id}s)`} />
      <path className="rk-pulse" d="M32 20 L33.2 28.6 L42 30.4 L33.2 32 L32 42 L30.8 32 L22 30.4 L30.8 28.6 Z" fill="#ff8cf8" filter={`url(#${id}b)`} />
      <path d="M32 22 L32.8 29.4 L40 30.4 L32.8 31.3 L32 39 L31.2 31.3 L24 30.4 L31.2 29.4 Z" fill="#fff" />
    </>
  ),
];

/** The drawing for a level (1 … 10). */
export function rlArt(level: number, id: string) {
  return RL_ART[level - 1](id);
}
