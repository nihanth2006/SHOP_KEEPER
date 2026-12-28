/**
 * Remembers that this browser tab arrived through a password recovery link.
 * Supabase removes the tokens from the address while it starts, so this has to
 * read the address before the client is created (lib/supabase.ts imports it).
 */
import { isRecoveryUrl } from '@/services/newPasswordRecoveryRules';

const KEY = 'picklepro-password-recovery';
let marked = false;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? (window.sessionStorage ?? null) : null;
  } catch {
    return null;
  }
}

export function markRecovery(): void {
  marked = true;
  storage()?.setItem(KEY, '1');
}

export function clearRecoveryMarker(): void {
  marked = false;
  storage()?.removeItem(KEY);
}

export function hasRecoveryMarker(): boolean {
  return marked || storage()?.getItem(KEY) === '1';
}

if (typeof window !== 'undefined' && window.location?.href && isRecoveryUrl(window.location.href)) {
  markRecovery();
}
