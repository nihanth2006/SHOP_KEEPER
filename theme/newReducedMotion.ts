/** One app-wide answer to "does this device ask for reduced motion?", kept live while the app runs. */
import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

let reduced = false;
let started = false;
const listeners = new Set<() => void>();

function set(v: boolean) {
  if (v === reduced) return;
  reduced = v;
  listeners.forEach((l) => l());
}

function start() {
  if (started) return;
  started = true;
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const q = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduced = q.matches;
    q.addEventListener?.('change', (e) => set(e.matches));
    return;
  }
  AccessibilityInfo.isReduceMotionEnabled?.().then(set).catch(() => {});
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', set);
}

export function prefersReducedMotion(): boolean {
  start();
  return reduced;
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (l) => { start(); listeners.add(l); return () => { listeners.delete(l); }; },
    prefersReducedMotion,
    () => false,
  );
}
