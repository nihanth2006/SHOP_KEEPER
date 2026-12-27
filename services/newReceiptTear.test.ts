import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  ballDetailOpacity, ballFall, bandTransform, buildBallDetail, buildCrumpleMesh, crumpleNodes, foldAmount, intactTop, plainPaperOpacity,
  sheetPoint, TEAR_BANDS, TEAR_TIMING, tearFront, tornStrip, trianglesPath, type TearSide,
} from './newReceiptTearRules';

const W = 276;
const H = 430;
const BAND = Math.ceil(H / TEAR_BANDS);
const CUT = 130;
const SIDES: TearSide[] = [-1, 1];
const times = Array.from({ length: Math.floor(TEAR_TIMING.total / 10) + 1 }, (_, i) => i * 10);

test('phases follow each other within the requested durations and the whole effect stays short', () => {
  const len = (k: 'tear' | 'fold' | 'crumple' | 'fall') => TEAR_TIMING[k][1] - TEAR_TIMING[k][0];
  assert.ok(len('tear') >= 300 && len('tear') <= 500);
  assert.ok(len('fold') >= 300 && len('fold') <= 500);
  assert.ok(len('crumple') >= 250 && len('crumple') <= 400);
  assert.ok(len('fall') >= 400 && len('fall') <= 600);
  assert.ok(TEAR_TIMING.tear[0] < TEAR_TIMING.fold[0] && TEAR_TIMING.fold[0] < TEAR_TIMING.crumple[0] && TEAR_TIMING.crumple[0] < TEAR_TIMING.fall[0]);
  assert.ok(TEAR_TIMING.total <= 2000);
});

test('before the tap nothing has moved: the copies lie exactly on the receipt', () => {
  assert.equal(tearFront(0), 0);
  assert.equal(intactTop(0, H, BAND), 0);
  for (const side of SIDES) for (const v of [0, 0.5, 1]) assert.deepEqual(sheetPoint(v, side, 0, W, H).y, v * H);
});

test('the rip runs from the top edge to the bottom, never back, and what is below it stays intact', () => {
  let before = -1;
  for (const t of times) {
    const f = tearFront(t);
    assert.ok(f >= before - 1e-9, `rip went back at ${t}`);
    before = f;
    for (const v of [0.1, 0.5, 0.9]) if (f < v && t < TEAR_TIMING.fold[0]) for (const side of SIDES) assert.ok(Math.abs(sheetPoint(v, side, t, W, H).x) < 1e-9);
  }
  assert.ok(tearFront(TEAR_TIMING.tear[1]) > 1);
  // Halfway through, the top is open while the bottom is still in one piece.
  const mid = 250;
  assert.ok(sheetPoint(0, 1, mid, W, H).x - sheetPoint(0, -1, mid, W, H).x > 15);
  assert.equal(sheetPoint(1, 1, mid, W, H).x, 0);
});

test('neighbouring strips always share their edge, so the bent sheet has no gaps', () => {
  for (const t of times) for (const side of SIDES) for (let b = 0; b < TEAR_BANDS - 1; b++) {
    const a = bandTransform(b, side, t, W, H, BAND, CUT);
    const n = bandTransform(b + 1, side, t, W, H, BAND, CUT);
    const bottomX = a.translateX + Math.tan(a.skew) * a.scaleY * BAND;
    assert.ok(Math.abs(bottomX - n.translateX) < 0.01 && Math.abs(a.translateY + a.scaleY * BAND - n.translateY) < 0.6, `gap at ${t} band ${b}`);
  }
});

test('at every moment each strip is shown exactly once: intact or torn', () => {
  for (const t of times) for (let b = 0; b < TEAR_BANDS; b++) assert.equal(bandTransform(b, 1, t, W, H, BAND, CUT).visible, intactTop(t, H, BAND) > b * BAND);
});

test('the torn edge is irregular, the halves differ, and the white fibre covers the cut', () => {
  const left = tornStrip(2, -1, BAND, CUT);
  const right = tornStrip(2, 1, BAND, CUT);
  assert.notEqual(left.fibre, right.fibre);
  assert.ok(new Set(left.fibre.match(/[\d.]+ [\d.]+/g)!.map((p) => p.split(' ')[0])).size > 10);
  assert.ok(Math.abs(left.cut - CUT) < 14 && Math.abs(right.cut - CUT) < 14);
});

test('the ball is an uneven, shaded, wrinkled shape, not a circle', () => {
  const m = buildCrumpleMesh();
  const ball = buildBallDetail(m, 46);
  const radii = ball.outline.match(/-?[\d.]+ -?[\d.]+/g)!.map((p) => Math.hypot(...(p.split(' ').map(Number) as [number, number])));
  assert.ok(Math.max(...radii) - Math.min(...radii) > 6);
  assert.ok(Math.max(...radii) < 46 * 1.25, 'fits its drawing area');
  assert.ok(ball.folds.length > 120 && ball.wrinkles.length > 20);
  assert.ok(m.shades.filter((s) => s.length > 0).length >= 6);
  for (const f of ball.folds) assert.match(f.from + f.to, /^(#[0-9a-f]{6}){2}$/);
});

test('crumpling ends as a small ball in one place; every frame is drawable', () => {
  const m = buildCrumpleMesh();
  const spread = (t: number) => {
    const n = crumpleNodes(m, t, W, H, CUT, 46);
    assert.ok(n.every(Number.isFinite));
    assert.doesNotMatch(trianglesPath(n, m.shades.flat()), /NaN|undefined/);
    const xs = n.filter((_, i) => i % 2 === 0);
    const ys = n.filter((_, i) => i % 2 === 1);
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  };
  for (const t of times.filter((x) => x >= TEAR_TIMING.fold[0])) spread(t);
  assert.ok(spread(TEAR_TIMING.crumple[0])[1] > 180);
  for (const s of spread(TEAR_TIMING.crumple[1])) assert.ok(s > 70 && s < 120, String(s));
  assert.equal(foldAmount(TEAR_TIMING.crumple[1]), 1);
  assert.equal(plainPaperOpacity(TEAR_TIMING.crumple[1]), 1);
  assert.equal(ballDetailOpacity(TEAR_TIMING.crumple[1]), 1);
});

test('the ball accelerates like a falling object, turns a little and ends below the screen', () => {
  const d = 600;
  const [a, b] = TEAR_TIMING.fall;
  const at = (u: number) => ballFall(a + (b - a) * u, d).y;
  assert.equal(at(0), 0);
  assert.ok(at(1) >= d - 1e-6);
  assert.ok(at(1) - at(0.75) > at(0.75) - at(0.5) && at(0.75) - at(0.5) > at(0.5) - at(0.25));
  const turn = ballFall(b, d).rotate;
  assert.ok(turn > 20 && turn < 180);
});

// ---- wiring -------------------------------------------------------------------------------------------------------
const read = (rel: string) => fs.readFileSync(path.join(path.resolve(__dirname, '..'), rel), 'utf8');

test('only the finished paper reacts, once at a time, and tearing touches no data, printing or download', () => {
  const screen = read('app/customer/newOrderReceipt.tsx');
  const printer = read('components/customer/newThermalPrinter.tsx');
  const overlay = read('components/customer/newReceiptTearOverlay.tsx');
  assert.equal((printer.match(/onPress=\{/g) || []).length, 1);
  assert.match(printer, /canTear = status === 'done' && paperState === 'ready'/);
  assert.equal((screen.match(/handleTear\b/g) || []).length, 2, 'defined once, used only by the paper');
  const tear = screen.match(/const handleTear = \(\) => \{[\s\S]*?\n  \};/)![0];
  assert.match(tear, /tearing\.current \|\| paper !== 'ready'\) return/);
  assert.match(tear, /reduceMotion/);
  assert.doesNotMatch(tear, /saveReceipt|printReceipt|downloadReceiptPdf|setReceipt|supabase|fetch/);
  assert.doesNotMatch(overlay, /supabase|newReceiptService|newReceiptActions|useAppStore/);
  assert.match(overlay, /pointerEvents="none"/);
  assert.match(overlay, /<NewReceiptPaper receipt=\{receipt\}/);
});

test('worklets are defined before the worklets that call them (the compiled app reads them in order)', () => {
  const src = read('services/newReceiptTearRules.ts');
  const defs = [...src.matchAll(/^(?:export )?function (\w+)\([\s\S]*?\n\}/gm)].filter((m) => m[0].includes("'worklet'")).map((m) => ({ name: m[1], body: m[0].slice(m[0].indexOf("'worklet'")), at: m.index! }));
  assert.ok(defs.length > 12);
  for (const d of defs) for (const other of defs) if (new RegExp(`\\b${other.name}\\(`).test(d.body)) assert.ok(other.at <= d.at, `${d.name} uses ${other.name} before it is defined`);
});
