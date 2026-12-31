// The pictures of the app's icons for its own pages: the logo in the sidebar, About and the choice in Settings.
import blade from '../../../build/icon.svg';
import comet from '../../../build/icon-comet.svg';
import sunset from '../../../build/icon-sunset.svg';
import type { AppIconState, BuiltInIcon } from '../../shared/icons';

export const ICON_ART: Record<BuiltInIcon, string> = { blade, comet, sunset };

/** The icon in use. */
export const iconArt = (s: AppIconState) => (s.choice === 'custom' ? s.custom ?? blade : ICON_ART[s.choice]);
