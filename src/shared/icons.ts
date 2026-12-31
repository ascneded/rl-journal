// 1.64: the app's icons, picked in Settings → Appearance. The app shows the SVG files (src/renderer/lib/appIcons.ts); the
// window, tray, shortcuts and notifications use the PNGs in assets/ (made by `npm run icon`).

export type BuiltInIcon = 'blade' | 'comet' | 'sunset';
/** 'custom' = the player's own picture. */
export type AppIconChoice = BuiltInIcon | 'custom';

/** The first one is the app's own icon: the one the installer and the program file have. */
export const APP_ICONS: { id: BuiltInIcon; name: string; desc: string; png: string }[] = [
  { id: 'blade', name: 'Red blade', desc: 'A katana in red lightning. The app’s own icon.', png: 'icon.png' },
  { id: 'comet', name: 'Comet', desc: 'The first RL Journal icon: the ball shooting off with a boost trail.', png: 'icon-comet.png' },
  { id: 'sunset', name: 'Sunset', desc: 'A car boosting past a ball that glows like the evening sun.', png: 'icon-sunset.png' },
];
export const DEFAULT_ICON: BuiltInIcon = APP_ICONS[0].id;

export const isIconChoice = (v: unknown): v is AppIconChoice => v === 'custom' || APP_ICONS.some((i) => i.id === v);

export interface AppIconState {
  choice: AppIconChoice;
  /** The player's own picture (data URL). It's kept when another icon is chosen. */
  custom: string | null;
}
