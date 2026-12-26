import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { BackAccount, isRoleRoot, NavLevel, normalizePath, previousLevel, resolveBack, resolveParentRoute, roleHomeRoute, SCREEN_PARENTS } from './newBackNavigationRules';

const APP = path.resolve(__dirname, '../app');
const files = (function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.tsx') && e.name !== '_layout.tsx' ? [path.join(dir, e.name)] : []));
})(APP);
const toRoute = (f: string) => normalizePath('/' + path.relative(APP, f).replace(/\.tsx$/, ''));
const routes = [...new Set(files.map(toRoute))];

const acc = (role: string, extra: Partial<BackAccount> = {}): BackAccount => ({ isAuthenticated: true, role, supplierStatus: 'APPROVED', manufacturerStatus: 'Approved', ...extra });
const ACCOUNTS: Record<string, BackAccount> = {
  '/customer': acc('customer'),
  '/supplier': acc('supplier'),
  '/manufacturer': acc('manufacturer'),
  '/shop-owner': acc('shop_owner'),
};
const ADMIN = acc('manufacturer', { isAdmin: true, manufacturerStatus: null });
const stack = (...names: string[]): NavLevel => ({ type: 'stack', index: names.length - 1, routes: names.map((name) => ({ name })) });
const ENTRY = /^\/(auth|onboarding|reset-password|newBrandIntro)|^\/$/;

test('every listed screen and every listed parent is a real route', () => {
  const exists = (r: string) => routes.some((x) => x === normalizePath(r) || x.startsWith(`${normalizePath(r)}/[`));
  for (const [screen, parent] of Object.entries(SCREEN_PARENTS)) {
    assert.ok(exists(screen), `screen ${screen}`);
    assert.ok(routes.includes(normalizePath(parent)), `parent ${parent} of ${screen}`);
  }
});

test('opened directly, every inner screen of every role reaches its own dashboard by pressing Back, never login or another role', () => {
  let checked = 0;
  for (const [prefix, account] of Object.entries(ACCOUNTS)) {
    const home = normalizePath(roleHomeRoute(account));
    assert.equal(home, prefix);
    for (const route of routes.filter((r) => r.startsWith(prefix + '/'))) {
      let at = route.replace('[id]', '42');
      for (let steps = 0; at !== home; steps++) {
        assert.ok(steps < 6, `${route} does not reach ${home}`);
        const d = resolveBack({ pathname: at, account, levels: [stack('screen'), stack('role')] });
        assert.equal(d.action, 'navigate');
        const next = normalizePath((d as { href: string }).href);
        assert.notEqual(next, at, route);
        assert.doesNotMatch(next, ENTRY, route);
        assert.ok(next === prefix || next.startsWith(prefix + '/'), `${route} -> ${next}`);
        at = next;
      }
      checked++;
    }
  }
  assert.ok(checked > 120, String(checked));
});

test('Super Admin: admin screens go to Admin Approvals, which is the admin root; the chain always ends there', () => {
  assert.equal(roleHomeRoute(ADMIN), '/manufacturer/admin-approvals');
  assert.equal(isRoleRoot('/manufacturer/admin-approvals', ADMIN), true);
  assert.equal(isRoleRoot('/manufacturer/admin-approvals', ACCOUNTS['/manufacturer']), false);
  for (const r of ['/manufacturer/newAdminOrderRouting', '/manufacturer/newAdminSupplierApprovals', '/manufacturer/taste-approvals', '/shared/notifications']) {
    assert.equal(resolveParentRoute(r, ADMIN), '/manufacturer/admin-approvals', r);
  }
});

test('shared screens return to the dashboard of whichever role is signed in', () => {
  for (const [prefix, account] of Object.entries(ACCOUNTS)) assert.equal(normalizePath(resolveParentRoute('/shared/notifications', account)), prefix);
});

test('real history wins: three nested screens go back one at a time', () => {
  const customer = ACCOUNTS['/customer'];
  const s = ['(tabs)', 'orders', 'order/[id]', 'tracking/[id]'];
  for (let n = s.length; n > 1; n--) {
    assert.deepEqual(resolveBack({ pathname: '/customer/x', account: customer, levels: [stack(...s.slice(0, n)), stack('customer')] }), { action: 'back', level: 0 });
  }
  assert.equal(previousLevel([stack('orders'), stack('shared/notifications', 'customer')], customer), 1);
  assert.equal(previousLevel([stack('orders'), stack('customer')], customer), null);
});

test('a tab goes back inside its tabs, or to the dashboard', () => {
  const tab = (h: number): NavLevel => ({ type: 'tab', index: 2, routes: [{ name: 'index' }, { name: 'a' }, { name: 'more' }], history: Array(h).fill({}) });
  assert.equal(resolveBack({ pathname: '/supplier/more', account: ACCOUNTS['/supplier'], levels: [tab(2), stack('(tabs)')] }).action, 'back');
  assert.deepEqual(resolveBack({ pathname: '/supplier/more', account: ACCOUNTS['/supplier'], levels: [tab(1), stack('(tabs)')] }), { action: 'navigate', href: '/supplier/(tabs)' });
});

test('a tab opened from another screen returns to that screen (Super Admin: Admin Approvals)', () => {
  const tab: NavLevel = { type: 'tab', index: 4, routes: [{ name: 'index' }, { name: 'more' }], history: [{}, {}] };
  assert.deepEqual(resolveBack({ pathname: '/manufacturer/more', account: ADMIN, levels: [tab, stack('admin-approvals', '(tabs)'), stack('manufacturer')] }), { action: 'back', level: 1 });
  // Sign-in screens behind the role never count: the tab goes to its dashboard.
  assert.deepEqual(resolveBack({ pathname: '/manufacturer/more', account: ADMIN, levels: [tab, stack('(tabs)'), stack('auth/login', 'manufacturer')] }), { action: 'back', level: 0 });
});

test('signed in, Back never reveals login, registration, onboarding or the intro even if they are behind the screen', () => {
  for (const entry of ['auth/login', 'auth/register', 'onboarding/index', 'onboarding/language', 'index', 'newBrandIntro', 'reset-password']) {
    const d = resolveBack({ pathname: '/shop-owner/newShopRequestDetails', account: ACCOUNTS['/shop-owner'], levels: [stack('newShopRequestDetails'), stack(entry, 'shop-owner')] });
    assert.deepEqual(d, { action: 'navigate', href: '/shop-owner/(tabs)/newShopMyRequests' }, entry);
  }
  assert.equal(resolveBack({ pathname: '/customer', account: ACCOUNTS['/customer'], levels: [stack('newSplashAnimation', '(tabs)')] }).action, 'navigate');
});

test('signed out, registration and language go back to where they came from or to sign in', () => {
  const out: BackAccount = { isAuthenticated: false };
  assert.deepEqual(resolveBack({ pathname: '/auth/register', account: out, levels: [stack('auth/login', 'auth/register')] }), { action: 'back', level: 0 });
  assert.deepEqual(resolveBack({ pathname: '/auth/register', account: out, levels: [stack('auth/register')] }), { action: 'navigate', href: '/auth/login' });
  assert.equal(resolveParentRoute('/onboarding/language', ACCOUNTS['/supplier']), '/supplier/(tabs)');
  assert.equal(resolveParentRoute('/onboarding/language', ACCOUNTS['/customer']), '/customer/settings');
});

test('accounts awaiting verification stay on their verification screen', () => {
  assert.equal(resolveParentRoute('/manufacturer/profile', acc('manufacturer', { manufacturerStatus: 'Pending' })), '/manufacturer/onboarding-status');
  assert.equal(resolveParentRoute('/supplier/profile', acc('supplier', { supplierStatus: 'PENDING' })), '/supplier/newVerificationStatus');
});

// ---- the shared component is really the only Back in the app ------------------------------------------------------
const SRC = [...files, ...(function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []));
})(path.resolve(APP, '../components'))];

test('no screen bypasses the shared Back behaviour with its own router.back()', () => {
  const bad = SRC.filter((f) => !f.endsWith('newHeaderBackButton.tsx') && /router\.(back|canGoBack)\(/.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(bad.map((f) => path.relative(APP, f)), []);
});

test('only dashboards hide Back; every other TopBar asks for it', () => {
  const bad: string[] = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const rel = path.relative(APP, f);
    if (/\(tabs\)\/index\.tsx$/.test(rel)) continue;
    if (/showBack=\{false\}/.test(src)) bad.push(rel);
    for (const m of src.matchAll(/<TopBar\b[\s\S]*?\/>/g)) if (!/showBack/.test(m[0])) bad.push(rel);
  }
  assert.deepEqual(bad, []);
});
