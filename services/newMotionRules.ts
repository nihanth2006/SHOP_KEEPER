/**
 * Pure rules behind the app's micro-interactions (no React, unit tested).
 * The components in components/motion and theme/newMotionPressable.tsx only draw what these functions decide,
 * so an animation can never be the source of a business result.
 */

/** Durations in ms. Everything the user waits for or taps stays under a third of a second. */
export const MOTION = {
  press: 90,
  release: 150,
  colour: 160,
  quick: 140,
  base: 200,
  reveal: 210,
  page: 170,
  count: 320,
  fly: 430,
  /** How long an "Added" confirmation stays before the button returns to normal. */
  confirm: 1200,
  /** Repeated taps on the same Add button inside this window count once. */
  addLock: 650,
  /** The shortest time a press stays visible, so a very fast tap is still felt. */
  minPressHold: 80,
} as const;

export const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * How far a pressed element shrinks. Each edge moves about 3 px whatever the size: an icon button dips clearly, a wide
 * card only slightly. 1 means "do not scale" (backdrops and full-screen touch areas).
 */
export function pressScaleFor(width: number, height: number, screenWidth: number, screenHeight: number): number {
  if (!(width > 0) || !(height > 0)) return 1;
  if (screenWidth > 0 && screenHeight > 0 && (width * height) / (screenWidth * screenHeight) > 0.45) return 1;
  const s = 1 - 6 / Math.max(width, height);
  return Math.round(Math.min(0.985, Math.max(0.92, s)) * 1000) / 1000;
}

// ---------------------------------------------------------------- numbers
export interface NumberParts { prefix: string; value: number; suffix: string; decimals: number; grouped: boolean }

/** Splits "₹1,240.50 / kg" into its number and the text around it. Null when there is not exactly one number. */
export function splitNumberText(text: string): NumberParts | null {
  const m = /^([^\d]*?)(-?\d[\d,]*(?:\.\d+)?)([^\d]*)$/.exec(text);
  if (!m) return null;
  const raw = m[2].replace(/,/g, '');
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  const dot = raw.indexOf('.');
  return { prefix: m[1], value, suffix: m[3], decimals: dot < 0 ? 0 : raw.length - dot - 1, grouped: m[2].includes(',') };
}

/** The text to show while counting from one value to the next. At progress >= 1 it is exactly the real text. */
export function tweenNumberText(from: string, to: string, progress: number): string {
  if (progress >= 1 || from === to) return to;
  const a = splitNumberText(from);
  const b = splitNumberText(to);
  if (!canTweenNumber(from, to) || !a || !b) return to;
  const v = a.value + (b.value - a.value) * Math.max(0, progress);
  const body = b.grouped || a.grouped
    ? v.toLocaleString('en-IN', { minimumFractionDigits: b.decimals, maximumFractionDigits: b.decimals })
    : v.toFixed(b.decimals);
  return `${b.prefix}${body}${b.suffix}`;
}

/** Only the same kind of figure counts up or down ("₹120" to "₹240"); anything else simply changes. */
export function canTweenNumber(from: string, to: string): boolean {
  const a = splitNumberText(from);
  const b = splitNumberText(to);
  return Boolean(a && b && a.prefix === b.prefix && a.suffix === b.suffix && a.value !== b.value);
}

// ---------------------------------------------------------------- what is new
/**
 * Which ids arrived since the last look. The first look (seen === null) is history: nothing in it is new.
 * tailOnly: only ids after the last one already known count (a chat that loads OLDER messages adds them at the top).
 */
export function freshIds(seen: ReadonlySet<string> | null, ids: readonly string[], tailOnly = false): string[] {
  if (!seen) return [];
  let start = 0;
  if (tailOnly) for (let i = ids.length - 1; i >= 0; i--) if (seen.has(ids[i])) { start = i + 1; break; }
  return ids.slice(start).filter((id) => !seen.has(id));
}

/** A counter badge pops only when it goes up, never on its first value or when it goes down. */
export function badgeShouldPop(previous: number | null, next: number): boolean {
  return previous !== null && next > previous;
}

// ---------------------------------------------------------------- cart
/** One tap = one add: a second tap on the same button inside the lock window is ignored. */
export function addIsLocked(lastAddAt: number, now: number, lockMs: number = MOTION.addLock): boolean {
  return lastAddAt > 0 && now - lastAddAt < lockMs;
}

/** "Added" is only shown when the cart really holds more than before (not when stock rules refused the add). */
export function cartGrew(before: number, after: number): boolean {
  return after > before;
}

// ---------------------------------------------------------------- toast tone
const FAILED = /\b(unable|failed|fail|could ?n[o']t|couldn't|cannot|can't|invalid|error|denied|not (?:verified|charged|marked|stored|available|supported|sent|valid|allowed|enabled|authori[sz]ed|configured|found|saved|completed|permitted|active|open)|out of stock|no published|exceed|must|too (?:large|long|short|many)|missing|unavailable|no longer|expired|not only|did not work|went wrong|please try again)\b/i;
const NEUTRAL = /\b(cancelled|canceled|please|pending|awaiting|waiting|already|demo|offline mode|removed|rejected|only \d+)\b/i;
const DONE = /\b(added|saved|sent|shared|updated|verified|confirmed|created|approved|accepted|submitted|uploaded|published|recorded|attached|completed|restored|downloaded|dispatched|delivered|loaded|transferred|allocated|welcome|signed (?:in|out)|deleted|closed|applied|selected|refreshed|archived|routed|received|successful|successfully|success|paid|set to|done|scheduled|started|ready)\b/i;

/**
 * Tone of a message whose caller did not name one. A failure never gets the green tick, and a tick is only shown for
 * words that report something finished.
 */
export function toastToneFor(message: string): 'success' | 'error' | 'info' {
  if (/\bcancelled\b/i.test(message) && !/\bunable|could not|cannot|failed\b/i.test(message)) return 'info';
  if (FAILED.test(message)) return 'error';
  if (NEUTRAL.test(message) && !DONE.test(message)) return 'info';
  return DONE.test(message) ? 'success' : 'info';
}

// ---------------------------------------------------------------- form fields
/** A red border already reports an error: focusing the field must not hide it. */
export function isAlertColour(colour: unknown): boolean {
  if (typeof colour !== 'string') return false;
  const h = /^#([0-9a-f]{6})/i.exec(colour);
  const c = h
    ? [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16))
    : (/^rgba?\(([^)]+)\)/i.exec(colour)?.[1].split(/[ ,/]+/).slice(0, 3).map(Number) ?? null);
  return Boolean(c && c[0] > 130 && c[0] - c[1] > 60 && c[0] - c[2] > 60);
}

/** True while the reader is at (or close to) the newest message, so a new one may scroll into view by itself. */
export function isNearEnd(offsetY: number, viewportHeight: number, contentHeight: number, slack = 160): boolean {
  return contentHeight - (offsetY + viewportHeight) <= slack;
}
