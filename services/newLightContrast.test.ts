import assert from 'node:assert/strict';
import test from 'node:test';
import { DarkTheme, HeaderGradients, LightTheme } from '../constants/newThemePalette';
import { contrastRatio, disabledLook, disabledStyle, mapColor, mapGradientColors, mapStyle } from './newThemeColorMapping';

const SURFACES = { page: LightTheme.page, cream: LightTheme.pageAlt, card: LightTheme.card };

test('light: every text colour reads on white, cream and light-green cards (AA)', () => {
  for (const [name, bg] of Object.entries(SURFACES)) {
    for (const legacy of ['#173B22', '#4F6A57', '#087B2E', '#075B25', '#148A3A', '#000000', '#0B7A2C', '#5B7262']) {
      const c = mapColor(legacy, 'text', 'light');
      assert.ok(contrastRatio(c, bg) >= 4.5, `${legacy} -> ${c} on ${name}: ${contrastRatio(c, bg).toFixed(2)}`);
    }
    for (const legacy of ['#173B22', '#4F6A57', '#087B2E', '#075B25']) assert.ok(contrastRatio(mapColor(legacy, 'icon', 'light'), bg) >= 3, `icon ${legacy} on ${name}`);
  }
});

test('light: white and mint labels are pure white on green, and readable on every header / hero gradient stop', () => {
  for (const legacy of ['#FFFFFF', '#F1FBEA', '#E8F7DE', '#DDF5D0']) assert.equal(mapColor(legacy, 'text', 'light').toLowerCase(), '#ffffff');
  const stops = [...HeaderGradients.light, ...mapGradientColors(['#075B25', '#087B2E'], 'light'), ...mapGradientColors(['#0E8330', '#087B2E'], 'light')];
  for (const s of stops) assert.ok(contrastRatio('#FFFFFF', s) >= 4.3, `${s} ${contrastRatio('#FFFFFF', s)}`);
  for (const s of HeaderGradients.dark) assert.ok(contrastRatio('#FFFFFF', s) >= 7, s);
});

test('disabled controls: neutral and readable in both modes, clearly different from the active button', () => {
  for (const T of [LightTheme, DarkTheme]) {
    assert.ok(contrastRatio(T.disabledText, T.disabledFill) >= 4.5);
    assert.notEqual(T.disabledFill, T.accent);
  }
  const btn = [{ backgroundColor: '#087B2E' }, { opacity: 0.45 }];
  assert.equal(disabledLook(btn), 'fill');
  assert.equal(disabledLook(() => btn), 'fill');
  assert.equal(disabledLook({ opacity: 0.4 }), 'dim');
  assert.equal(disabledLook({ backgroundColor: '#087B2E' }), null, 'a screen that does not fade it keeps its look');
  assert.equal(disabledLook({ backgroundColor: '#087B2E', opacity: 0.92 }), null, 'press feedback is not a disabled look');
  assert.equal(disabledStyle('fill', 'light')!.backgroundColor, LightTheme.disabledFill);
  assert.equal(disabledStyle('fill', 'light')!.opacity, 1);
  assert.equal(disabledStyle(null, 'light'), null);
});

test('the approved palettes are unchanged', () => {
  const pick = (o: any, ...k: string[]) => k.map((x) => o[x]);
  assert.deepEqual(pick(LightTheme, 'page', 'pageAlt', 'accent', 'text', 'card', 'cardShadow'), ['#FFFFFF', '#FFF8E6', '#148A3A', '#0D0D0D', '#E6F6E9', '#DBF1DE']);
  assert.deepEqual(pick(DarkTheme, 'page', 'pageAlt', 'card', 'accent', 'text', 'highlight'), ['#0B0F0C', '#12281A', '#1F3F2A', '#22C55E', '#F5F5F5', '#FFF8E6']);
  assert.equal((mapStyle({ color: '#173B22' }, 'dark') as any).color.toUpperCase(), DarkTheme.text);
});
