/** Focus feedback for text fields that draw their own border. On web it is one CSS rule, so focusing and typing cost no React render. */
import { Platform, StyleSheet } from 'react-native';
import { isAlertColour, MOTION } from '@/services/newMotionRules';
import type { ThemeMode } from '@/constants/newThemePalette';

export type FieldTone = 'light' | 'dark' | 'alert' | null;
const RING: Record<'light' | 'dark', string> = { light: '#148A3A', dark: '#22C55E' };

/** null: the field has no border of its own (its wrapper draws one and handles focus itself). */
export function fieldTone(style: unknown, mode: ThemeMode): FieldTone {
  const s = (StyleSheet.flatten(style as any) as Record<string, any>) ?? {};
  if (!(Number(s.borderWidth) > 0)) return null;
  return isAlertColour(s.borderColor) ? 'alert' : mode;
}

export const focusedFieldStyle = (tone: FieldTone) => (tone === 'light' || tone === 'dark' ? { borderColor: RING[tone] } : null);

let injected = false;
export function injectFieldFocusCss(): void {
  if (injected || Platform.OS !== 'web' || typeof document === 'undefined') return;
  injected = true;
  const el = document.createElement('style');
  el.setAttribute('data-motion', 'fields');
  el.textContent = `
[data-motion-field]{transition:border-color ${MOTION.colour}ms ease-out,box-shadow ${MOTION.colour}ms ease-out,background-color ${MOTION.colour}ms ease-out}
[data-motion-field]:focus{outline:none!important}
[data-motion-field="light"]:focus{border-color:${RING.light}!important;box-shadow:0 0 0 3px rgba(20,138,58,.16)!important}
[data-motion-field="dark"]:focus{border-color:${RING.dark}!important;box-shadow:0 0 0 3px rgba(34,197,94,.2)!important}
[data-motion-field="alert"]:focus{box-shadow:0 0 0 3px rgba(179,58,36,.18)!important}
@media (prefers-reduced-motion:reduce){[data-motion-field]{transition:none}}`;
  document.head.appendChild(el);
}
