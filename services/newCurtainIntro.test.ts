import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CURTAIN_LOAD_LIMIT_MS, INTRO_REMOVE_MS, INTRO_TIMES, INTRO_TOTAL_MS, LOGO_ASPECT, clockAfterWaiting, foldCount, foldDistance, foldState,
  frameOpeningPath, frameTrack, frameUnit, introLayout, introParticles, shouldPlayLaunchIntro, softSpring, type CurtainSide,
} from './newCurtainIntroRules';
import { resolveAuthenticatedHomeRoute } from './newAuthSessionRules';

const ROOT = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SIZES = [[320, 568], [360, 800], [390, 844], [430, 932], [820, 1180], [844, 390], [1440, 900], [1920, 1080]] as const;
const SIDES: CurtainSide[] = [-1, 1];

test('the intro lasts exactly 4.5 seconds and every part ends inside it, in scene order', () => {
  assert.equal(INTRO_TOTAL_MS, 4500);
  for (const [name, [from, to]] of Object.entries(INTRO_TIMES)) assert.ok(from >= 0 && from < to && to <= INTRO_TOTAL_MS, name);
  assert.ok(INTRO_TIMES.openLeft[0] === 600 && INTRO_TIMES.openRight[1] === 1700);
  assert.notDeepEqual([...INTRO_TIMES.openLeft], [...INTRO_TIMES.openRight]);
  assert.ok(INTRO_TIMES.logo[1] <= INTRO_TIMES.exit[0]);
  for (const p of introParticles()) assert.ok(p.start + p.life <= INTRO_TOTAL_MS);
  assert.ok(introParticles().length <= 20);
  assert.ok(INTRO_REMOVE_MS >= INTRO_TIMES.exit[1] && INTRO_REMOVE_MS <= INTRO_TOTAL_MS - 50);
});

test('waiting for the fabric pictures uses up scene 1 and never adds time', () => {
  for (const waited of [0, 120, CURTAIN_LOAD_LIMIT_MS, 5000]) assert.ok(waited >= INTRO_TOTAL_MS || clockAfterWaiting(waited) === waited);
  assert.equal(clockAfterWaiting(9999), INTRO_TOTAL_MS);
  assert.ok(CURTAIN_LOAD_LIMIT_MS < INTRO_TIMES.openLeft[0]);
});

test('closed curtains cover the whole screen without gaps, on every size', () => {
  for (const [w, h] of SIZES) for (const side of SIDES) for (let t = 0; t <= 600; t += 20) {
    const panel = w / 2; const n = foldCount(panel); const pitch = panel / n;
    let covered = 0; // from the outer edge inwards
    for (let i = 0; i < n; i++) {
      const f = foldState(i, n, side, t, panel, h);
      // 0.8 of the picture is solid fabric at every height (the drawn fold is wavy).
      const half = (pitch * (i === n - 1 ? 1 : 1.56) * f.squeeze * 0.8) / 2;
      assert.ok(f.distance - half <= covered + 0.01, `gap at fold ${i}, ${w}x${h}, ${t} ms`);
      covered = Math.max(covered, f.distance + half);
    }
    assert.ok(covered + Math.max(26, Math.min(54, w * 0.085)) >= panel, `centre open at ${t} ms on ${w}`);
  }
});

test('the curtain opens from its leading edge, folds keep their order and the fabric leaves the stage', () => {
  for (const [w] of SIZES) for (const side of SIDES) {
    const panel = w / 2; const n = foldCount(panel);
    for (let t = 600; t <= 2300; t += 20) for (let i = 1; i < n; i++) assert.ok(foldDistance(i, n, side, t, panel) > foldDistance(i - 1, n, side, t, panel) - 0.5, `order ${i} at ${t}`);
    const moved = (i: number) => foldDistance(i, n, side, 600, panel) - foldDistance(i, n, side, 950, panel);
    assert.ok(moved(n - 1) > moved(0) + panel * 0.05, 'the leading edge goes first');
    assert.ok(foldDistance(n - 1, n, side, 1700, panel) < panel * 0.26, 'gathered at the side');
    assert.ok(foldDistance(n - 1, n, side, 2240, panel) < 0, 'gone behind the frame');
  }
  const mid = foldState(4, 5, -1, 1150, 195, 844);
  assert.ok(mid.lean > 0.01 && mid.lean < 0.35, 'the hem trails behind the rail');
  assert.ok(foldState(3, 5, -1, 1650, 195, 844).squeeze < 0.5, 'folds are compressed');
});

test('the curtain never jumps between two frames', () => {
  for (const side of SIDES) for (let i = 0; i < 5; i++) for (let t = 0; t < 2300; t += 8) {
    assert.ok(Math.abs(foldDistance(i, 5, side, t + 8, 195) - foldDistance(i, 5, side, t, 195)) < 6, `fold ${i} at ${t}`);
    assert.ok(Math.abs(foldState(i, 5, side, t + 8, 195, 844).lean - foldState(i, 5, side, t, 195, 844).lean) < 0.03, `lean ${i} at ${t}`);
  }
});

test('frame, logo, mascot and tagline fit inside the frame on every size; the logo keeps its proportions', () => {
  assert.ok(Math.abs(LOGO_ASPECT - 2000 / 667) < 1e-9);
  for (const [w, h] of SIZES) {
    const l = introLayout(w, h); const k = frameUnit(w, h);
    assert.ok(l.logo.left > 22 * k && l.logo.left + l.logo.width < w - 22 * k, `${w}x${h} logo`);
    assert.ok(Math.abs(l.logo.width / l.logo.height - LOGO_ASPECT) < 1e-6);
    assert.ok(l.mascot.top > 34 * k, `${w}x${h} mascot`);
    assert.ok(l.tagline.top + l.tagline.height < h - 34 * k, `${w}x${h} tagline`);
    assert.match(frameOpeningPath(w, h), /^M[\d. C-]+Z$/);
    const track = frameTrack(w, h);
    assert.ok(track.x.every((x) => x >= 0 && x <= w / 2 + 0.01) && track.y.every((y, i) => i === 0 || y >= track.y[i - 1] - 2));
  }
  assert.equal(softSpring(0), 0); assert.equal(softSpring(1), 1);
});

test('it plays on an app launch, not on links into a page, sign-in callbacks or password resets', () => {
  assert.equal(shouldPlayLaunchIntro({ web: false }), true);
  assert.equal(shouldPlayLaunchIntro({ web: true, pathname: '/' }), true);
  assert.equal(shouldPlayLaunchIntro({ web: true, pathname: '/', search: '?utm_source=x' }), true);
  for (const pathname of ['/reset-password', '/auth/login', '/customer/orders']) assert.equal(shouldPlayLaunchIntro({ web: true, pathname }), false);
  for (const search of ['?code=1', '?autostart=1', '?type=invite', '?error=x']) assert.equal(shouldPlayLaunchIntro({ web: true, pathname: '/', search }), false);
  assert.equal(shouldPlayLaunchIntro({ web: true, pathname: '/', hash: '#access_token=a&type=recovery' }), false);
});

test('the intro never routes: every role still gets its own start screen from the entry route', () => {
  const src = fs.readdirSync(path.join(ROOT, 'components/intro')).map((f) => read(`components/intro/${f}`)).join('\n');
  assert.doesNotMatch(src, /expo-router|supabase|useAppStore|from 'react-native'/);
  const home = (role: any, status: any = null) => resolveAuthenticatedHomeRoute({ isAuthenticated: true, hasUser: true, role, authorizedRoles: [role], manufacturerApprovalStatus: status });
  assert.equal(home('customer'), '/customer/(tabs)');
  assert.equal(home('supplier'), '/supplier/(tabs)');
  assert.equal(home('manufacturer', 'Approved'), '/manufacturer/(tabs)');
  assert.equal(home('shop_owner'), '/shop-owner/(tabs)');
  const layout = read('app/_layout.tsx');
  assert.match(layout, /introOpen \? <GrandCurtainIntro/);
  assert.match(layout, /launchIntroPending = false/);
  assert.match(read('app/index.tsx'), /restoredDashboard/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'app/newBrandIntro.tsx')), 'the previous intro is gone');
});

test('worklets are defined before the worklets that call them (the compiled app reads them in order)', () => {
  const src = read('services/newCurtainIntroRules.ts');
  const defs = [...src.matchAll(/^(?:export )?function (\w+)\([\s\S]*?\n\}/gm)].filter((m) => m[0].includes("'worklet'")).map((m) => ({ name: m[1], body: m[0].slice(m[0].indexOf("'worklet'")), at: m.index! }));
  assert.ok(defs.length >= 7);
  for (const d of defs) for (const other of defs) if (new RegExp(`\\b${other.name}\\(`).test(d.body)) assert.ok(other.at <= d.at, `${d.name} uses ${other.name} before it is defined`);
});
