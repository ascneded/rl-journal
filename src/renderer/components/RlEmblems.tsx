// 1.40 (owner's wish): emblems for the Rocket League style of the ranks (Wood, Bronze … Supersonic Legend).
// 1.41 (owner's wish): closer to the game's: glowing chrome outlines, one simple shape per rank (ring, hexagon, cut
// triangle, star, gem), then a rhombus crest (Champion) and winged crests (Grand Champion, Supersonic Legend). Drawn by
// us in that style, not the game's own picture files. Wood is ours: a frame of nailed planks.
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

/** An outlined shape in chrome with a mark inside it that never leaves the shape. */
function outline(shape: string, light: string, stops: [number, string][], halo: string, mark: ReactNode): Art {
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
          {mark}
        </g>
        <path d={shape} fill="none" stroke={light} strokeWidth="5.2" strokeLinejoin="miter" />
        <path d={shape} fill="none" stroke={`url(#${id}m)`} strokeWidth="4.2" strokeLinejoin="miter" />
      </g>
    </>
  );
}

const RING = 'M32 9 A23 23 0 1 1 31.99 9 Z';
const HEXAGON = 'M20 11.5 H44 L57 32 L44 52.5 H20 L7 32 Z';
const TRIANGLE = 'M27 9.5 H37 L56.5 42 L49 53.5 H15 L7.5 42 Z';
const STAR = 'M29.6 7.5 H34.4 L39.6 23.4 H56.4 L57.6 27.6 L44.4 37.4 L49.6 52.8 L45.8 55.6 L32 45.8 L18.2 55.6 L14.4 52.8 L19.6 37.4 L6.4 27.6 L7.6 23.4 H24.4 Z';
const GEM = 'M18.5 11.5 H45.5 L56.5 26 L32 55.5 L7.5 26 Z';

/** The left wing of the two winged crests. */
const GC_WING = 'M2 12 C8 17 14 19.6 21.5 20.6 L15 31 L20 40.5 L18.6 43.6 L11.6 40.6 L9 29.6 L2.6 25 Z';
const SSL_WING = 'M1 9 C7 14.6 13 17.4 21 18.6 L14.8 29.6 L16.4 37 L10.8 35 L8.4 26.4 L1.6 21.6 Z';
const SSL_FIN = 'M9.4 38.4 L13.6 38.2 L15.8 42.4 L8 46.4 Z M16.6 38.6 L20.8 39.8 L23.2 44 L18.8 43.8 Z';

/** Wood, Bronze, Silver, Gold, Platinum, Diamond, Champion, Grand Champion, Supersonic Legend. */
const RL_ART: Art[] = [
  // Wood: four planks and a cross plank, held by nails.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0, '#d9a469'], [0.5, '#9a6433'], [1, '#6e4320']])}
        {glow(`${id}g`, '#7a4a20')}
      </defs>
      <g filter={`url(#${id}g)`} fill={`url(#${id}m)`} stroke="#3d220d" strokeWidth="0.9" strokeLinejoin="round">
        <path d="M17.2 43.4 L42 14.6 L47.6 19.4 L22.8 48.4 Z" />
        <path d="M10.5 9 H17.5 V55 H10.5 Z" />
        <path d="M46.5 9 H53.5 V55 H46.5 Z" />
        <path d="M7.5 11.5 L56.5 10.5 V18 L7.5 18.6 Z" />
        <path d="M7.5 45.6 L56.5 46 V53.4 L7.5 52.8 Z" />
      </g>
      <path d="M12.8 20 V44 M15.4 21 V40 M48.8 21 V43 M51.2 20 V38 M20 13.4 H44 M24 16 H40 M20 48.4 H45 M22 50.6 H38 M24.4 42.6 L43 21" fill="none" stroke="#3d220d" strokeOpacity="0.5" strokeWidth="0.7" strokeLinecap="round" />
      <path d="M8.4 12.3 L55.6 11.4 M8.4 46.5 L55.6 46.9" fill="none" stroke="#f3cd9b" strokeOpacity="0.7" strokeWidth="0.7" />
      <g fill="#dfe4ea" stroke="#33251a" strokeWidth="0.5">
        <circle cx="14" cy="14.8" r="1.4" />
        <circle cx="50" cy="14.4" r="1.4" />
        <circle cx="14" cy="49.2" r="1.4" />
        <circle cx="50" cy="49.6" r="1.4" />
      </g>
    </>
  ),
  outline(RING, '#ffcf9a', [[0, '#ffe0c2'], [0.35, '#c67a35'], [0.52, '#5e2f0a'], [0.66, '#a85c1c'], [1, '#f0a24e']], '#ff8a1e', <path d="M14 56 L41 12 L46 20 L27 58 Z" />),
  outline(HEXAGON, '#ffffff', [[0, '#ffffff'], [0.4, '#a9adb3'], [0.55, '#4d5157'], [0.7, '#9da1a7'], [1, '#f1f3f5']], '#c9d3de', (
    <>
      <path d="M17 58 L38 20 L43 25 L25 58 Z" />
      <path d="M30 58 L47 28 L51 34 L38 58 Z" />
    </>
  )),
  outline(TRIANGLE, '#fff08a', [[0, '#fffbe0'], [0.3, '#ffd92e'], [0.55, '#8a6200'], [0.75, '#d9a514'], [1, '#ffd93b']], '#ffb400', <path d="M12 24 L18.6 21 L32 35.6 L45.4 21 L52 24 L32 45 Z" />),
  outline(STAR, '#e6ffff', [[0, '#ffffff'], [0.35, '#d5fbff'], [0.52, '#27b4f0'], [0.7, '#7fe6ff'], [1, '#d8fbff']], '#35c9f5', <path d="M10 60 L20 36 L27 38 L40 25 L30 44 L20 60 Z" />),
  outline(GEM, '#9fe4ff', [[0, '#ffffff'], [0.25, '#7fe9ff'], [0.5, '#1187ee'], [0.68, '#0a4fc4'], [1, '#8fd0ff']], '#0a62ff', (
    <>
      <path d="M22 44 L43 17 L48 22 L28 49 Z" />
      <path d="M31 53 L49.5 28 L55 28 L35 56 Z" />
    </>
  )),
  // Champion: a white rhombus in front of a violet hexagon.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0.15, '#ffffff'], [0.42, '#b98cff'], [0.56, '#4a2596'], [0.66, '#8d5be0'], [0.9, '#efe2ff']])}
        {glow(`${id}g`, '#8a4bff')}
      </defs>
      <g filter={`url(#${id}g)`}>
        <path d="M13.5 13.5 L25 16.5 H39 L50.5 13.5 L61 32 L50.5 50.5 L39 47.5 H25 L13.5 50.5 L3 32 Z" fill={`url(#${id}m)`} stroke="#efe2ff" strokeWidth="0.8" strokeLinejoin="round" />
        <path d="M32 2.5 L51 32 L32 61.5 L13 32 Z" fill="#fff" />
        <path d="M32 2.5 L51 32 L32 61.5 Z" fill="#c9b2f5" opacity="0.4" />
        <path d="M32 18.5 L40.5 32 L32 45.5 L23.5 32 Z" fill="#5a2fb5" />
        <path d="M32 23.5 L37.4 32 L32 40.5 L26.6 32 Z" fill="#2c1366" />
      </g>
    </>
  ),
  // Grand Champion: red wings, a white band and a cut ruby.
  (id) => (
    <>
      <defs>
        {metal(`${id}m`, [[0.1, '#ffb3b0'], [0.35, '#ff4a4f'], [0.6, '#ff9a98'], [0.75, '#ffffff']])}
        {glow(`${id}g`, '#ff2a3a')}
      </defs>
      <g filter={`url(#${id}g)`}>
        <g id={`${id}w`}>
          <path d={GC_WING} fill={`url(#${id}m)`} stroke="#ffe3e1" strokeWidth="0.9" strokeLinejoin="round" />
        </g>
        <use href={`#${id}w`} transform="matrix(-1 0 0 1 64 0)" />
        <path d="M24 21.4 H40 L47.4 32 L40 42.6 H24 L16.6 32 Z" fill="#fff" stroke="#ffb0ae" strokeWidth="0.6" />
        <path d="M16.6 32 H47.4 L40 42.6 H24 Z" fill="#ff8e8c" opacity="0.45" />
        <path d="M32 9.5 L46 32 L32 54.5 L18 32 Z" fill="#ff8f8d" stroke="#ffffff" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M32 15 L42.6 32 L32 49 L21.4 32 Z" fill="#4a0f1c" />
      </g>
      <path d="M32 18.6 L40.4 32 L32 45.4 L23.6 32 Z" fill="#f0123c" />
      <path d="M32 18.6 L23.6 32 H32 Z" fill="#ff8c92" />
      <path d="M32 18.6 L40.4 32 H32 Z" fill="#ff5361" />
      <path d="M32 45.4 L40.4 32 H32 Z" fill="#c4002c" />
      <path className="rk-pulse" d="M32 25 L33.4 30.6 L38 32 L33.4 33.4 L32 39 L30.6 33.4 L26 32 L30.6 30.6 Z" fill="#fff" opacity="0.8" />
    </>
  ),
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

/** The drawing for a level (1 … 10; the first two are both Wood). */
export function rlArt(level: number, id: string) {
  return RL_ART[Math.max(0, level - 2)](id);
}
