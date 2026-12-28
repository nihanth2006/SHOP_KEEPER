/** Pure rules for the password recovery journey, shared by every role's sign-in. */

export const RESET_REQUESTED_MESSAGE =
  'If an account exists for this email, a password reset link has been sent.';
export const RESET_COOLDOWN_SECONDS = 60;

export type RecoveryLink =
  | { kind: 'tokens'; accessToken: string; refreshToken: string }
  | { kind: 'tokenHash'; tokenHash: string }
  | { kind: 'code'; code: string }
  | { kind: 'error'; code: string | null; description: string | null }
  | { kind: 'none' };

function params(url: string): URLSearchParams {
  const merged = new URLSearchParams();
  const [beforeHash, hash = ''] = url.split('#');
  const query = beforeHash.includes('?') ? beforeHash.slice(beforeHash.indexOf('?') + 1) : '';
  for (const part of [query, hash]) {
    new URLSearchParams(part).forEach((v, k) => merged.set(k, v));
  }
  return merged;
}

/** Reads a recovery callback URL (web address or app deep link). */
export function parseRecoveryLink(url: string): RecoveryLink {
  const p = params(url || '');
  if (p.get('error') || p.get('error_code') || p.get('error_description')) {
    return { kind: 'error', code: p.get('error_code') ?? p.get('error'), description: p.get('error_description') };
  }
  const type = (p.get('type') ?? '').toLowerCase();
  if (type && type !== 'recovery') return { kind: 'none' };
  const accessToken = p.get('access_token');
  const refreshToken = p.get('refresh_token');
  if (accessToken && refreshToken) return { kind: 'tokens', accessToken, refreshToken };
  const tokenHash = p.get('token_hash');
  if (tokenHash) return { kind: 'tokenHash', tokenHash };
  const code = p.get('code');
  if (code) return { kind: 'code', code };
  return { kind: 'none' };
}

export function isRecoveryUrl(url: string): boolean {
  return (params(url || '').get('type') ?? '').toLowerCase() === 'recovery';
}

/**
 * What to tell the person after asking for a link. Success and "no such account"
 * read the same, so the form cannot be used to discover who has an account.
 */
export function describeResetRequest(error: { message?: string; status?: number; code?: string } | null): {
  ok: boolean;
  message: string;
} {
  if (!error) return { ok: true, message: RESET_REQUESTED_MESSAGE };
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  if (error.status === 429 || text.includes('rate limit') || text.includes('for security purposes')) {
    return { ok: false, message: 'Too many reset requests. Please wait a few minutes and try again.' };
  }
  if (text.includes('fetch') || text.includes('network')) {
    return { ok: false, message: 'Could not reach the server. Check your connection and try again.' };
  }
  if (text.includes('user not found')) return { ok: true, message: RESET_REQUESTED_MESSAGE };
  return { ok: false, message: 'We could not send the reset email right now. Please try again later.' };
}

/** Turns a failed password update into something safe and useful to show. */
export function describeUpdateError(error: { message?: string; code?: string }): {
  expired: boolean;
  message: string;
} {
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  if (/session|expired|jwt|not authenticated/.test(text)) {
    return { expired: true, message: 'This reset session has ended. Request a new link.' };
  }
  if (text.includes('same_password') || text.includes('different from the old')) {
    return { expired: false, message: 'Choose a password different from your current one.' };
  }
  if (text.includes('weak') || text.includes('at least') || text.includes('pwned')) {
    return { expired: false, message: 'That password is too weak. Use a longer, less common one.' };
  }
  if (text.includes('fetch') || text.includes('network')) {
    return { expired: false, message: 'Could not reach the server. Check your connection and try again.' };
  }
  return { expired: false, message: 'Unable to update the password. Please try again.' };
}
