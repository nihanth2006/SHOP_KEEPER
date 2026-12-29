import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Global dark mode works by routing UI imports through the themed wrappers in /theme.
 * Expo's web transformer rewrites named 'react-native' imports to react-native-web deep imports before Metro can
 * redirect them, so app source must import from '@/theme/newThemedReactNative' explicitly.
 */
const ROOT = path.resolve(__dirname, '..');
const DIRS = ['app', 'components', 'constants', 'store', 'lib', 'utils', 'data', 'services'];

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

describe('themed import guard', () => {
  it("no app source imports 'react-native' directly (use @/theme/newThemedReactNative)", () => {
    const offenders: string[] = [];
    for (const d of DIRS) {
      for (const f of walk(path.join(ROOT, d))) {
        if (!/\.(ts|tsx)$/.test(f) || /\.test\.ts$/.test(f)) continue;
        const src = fs.readFileSync(f, 'utf8');
        if (/from\s+['"]react-native['"]/.test(src)) offenders.push(path.relative(ROOT, f));
      }
    }
    assert.deepEqual(offenders, []);
  });
  it('the themed wrapper never wildcard re-exports react-native (it would load modules Expo Go lacks)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'theme/newThemedReactNative.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(src, /export \* from/);
    assert.doesNotMatch(src, /import \* as \w+ from 'react-native'/);
    assert.doesNotMatch(src, /PushNotificationIOS/);
    assert.match(src, /export type \* from 'react-native'/);
  });
  it('the themed wrapper exports every react-native value the app imports from it', () => {
    const src = fs.readFileSync(path.join(ROOT, 'theme/newThemedReactNative.tsx'), 'utf8');
    const listed = /export \{([^}]*)\} from 'react-native';/.exec(src)?.[1] ?? '';
    const have = new Set([
      ...listed.split(',').map((n) => n.trim()).filter(Boolean),
      ...[...src.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]),
    ]);
    const typeOnly = /^(type )|(Props|Style|StyleProp|Event|SourcePropType|Status|Value)$/;
    const missing: string[] = [];
    for (const d of [...DIRS, 'theme']) {
      for (const f of walk(path.join(ROOT, d))) {
        if (!/\.(ts|tsx)$/.test(f) || /\.test\.ts$/.test(f)) continue;
        const code = fs.readFileSync(f, 'utf8');
        for (const m of code.matchAll(/import\s+(?!type\b)\{([^}]*)\}\s+from\s+'(?:@\/theme|\.)\/newThemedReactNative'/g)) {
          for (const raw of m[1].split(',')) {
            const name = raw.trim().split(/\s+as\s+/)[0];
            if (name && !typeOnly.test(name) && !have.has(name)) missing.push(`${name} (${path.relative(ROOT, f)})`);
          }
        }
      }
    }
    assert.deepEqual(missing, []);
  });
});
