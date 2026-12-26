/**
 * MA INTI PACHALLU: central colour tokens for the Light and Dark themes (single source of truth).
 *
 * Every colour the user sees in either theme comes from this file:
 *  - the themed wrappers (theme/newThemed*.tsx) translate the app's legacy brand colours to these tokens
 *    at render time (services/newThemeColorMapping.ts), so no screen has to be edited and no screen can
 *    drift from the palette;
 *  - code that needs a colour directly (web document, header gradient, theme veil) reads the tokens below.
 *
 * Light  : white page, warm-cream secondary surfaces, light-green cards, fresh-green actions, black text.
 * Dark   : deep black-green page, dark-green surfaces, card green, bright-green actions, soft-white text.
 */
export type ThemeMode = 'light' | 'dark';

export const LightTheme = {
  page: '#FFFFFF', // main background
  pageAlt: '#FFF8E6', // secondary background (warm cream)
  card: '#E6F6E9', // cards (light green)
  cardShadow: '#DBF1DE', // card shadows (soft green)
  border: '#E5E5E0', // borders / dividers (soft neutral)
  text: '#0D0D0D', // primary text (black)
  textSecondary: '#444444', // secondary text (dark grey)
  accent: '#148A3A', // primary buttons and interactive fills (fresh green)
  highlight: '#FFF8E6', // secondary highlights (cream)
  // Derived from the fresh green, only where a flat #148A3A cannot meet contrast or needs depth:
  accentText: '#0F7A32', // green TEXT on white / cream / light-green cards (>= 4.5:1)
  accentDeep: '#0F6B2D', // hero cards and header gradient base (white text >= 6:1)
  accentLight: '#148A3A', // header / hero gradient end (white text on a lighter green drops below 4:1)
  onAccent: '#FFFFFF', // text and icons on accent fills
  disabledFill: '#E5E5E0', // disabled buttons: neutral, clearly not tappable ...
  disabledText: '#595959', // ... with a label that can still be read (5.6:1)
} as const;

export const DarkTheme = {
  page: '#0B0F0C', // main background (deep black-green)
  pageAlt: '#12281A', // secondary background (dark green)
  card: '#1F3F2A', // primary cards (card green)
  cardShadow: '#061008', // card shadows (subtle dark)
  border: '#31543A', // borders / dividers (muted green)
  text: '#F5F5F5', // primary text (soft white)
  textSecondary: '#C5CEC7', // secondary text (muted light grey)
  accent: '#22C55E', // primary buttons, selected states (accent green)
  highlight: '#FFF8E6', // highlights (warm cream, used sparingly)
  onAccent: '#0B0F0C', // text and icons on the bright accent (9:1 contrast)
  disabledFill: '#26352B', // disabled buttons
  disabledText: '#B4C0B8', // label of a disabled button (6.8:1)
  // Kept for existing consumers:
  cardRaised: '#1F3F2A',
  textMuted: '#C5CEC7',
  emeraldButton: '#22C55E',
} as const;

/** Header / hero gradient per mode (white / soft-white title and icons stay readable in both). */
export const HeaderGradients: Record<ThemeMode, readonly [string, string, string]> = {
  light: [LightTheme.accentDeep, LightTheme.accent, LightTheme.accentLight],
  dark: [DarkTheme.page, DarkTheme.pageAlt, DarkTheme.card],
};

export const ThemeStorageKey = 'picklepro-theme-mode-v1';
