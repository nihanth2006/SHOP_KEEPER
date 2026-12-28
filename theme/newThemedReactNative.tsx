/**
 * Themed drop-in for 'react-native'. Metro redirects every app-source import of 'react-native' here (metro.config.js),
 * so all screens, cards, forms, modals and navigation bars follow the global light / dark mode without being edited.
 * Light mode renders the original component untouched. Dark mode maps the light-palette colours (see
 * services/newThemeColorMapping.ts) at render time. Only components whose mode changes re-render (no remount,
 * navigation and form state are kept).
 */
import React, { useState } from 'react';
import { guardedMaxLength, guardInput } from '@/services/newInputGuardRules';
import * as RN from 'react-native';
import { DisabledProvider, InsideTextProvider, OnAccentProvider, useInsideDisabled, useInsideText, useOnAccent, useThemeMapping } from '@/theme/newNoTheme';
import { DarkTheme, LightTheme } from '@/constants/newThemePalette';
import { LeafLoadingIndicator } from '@/theme/newThemedLeafLoadingIndicator';
import { MotionPressable } from '@/theme/newMotionPressable';
import { fieldTone, focusedFieldStyle, injectFieldFocusCss } from '@/theme/newFieldFocus';
import { legacyLeafSize, pickLeafTone } from '@/services/newLeafLoaderRules';
import {
  disabledLook,
  disabledStyle,
  isAccentSurface,
  mapColor,
  mapStyleProp,
  onAccentColor,
  paintsOpaqueBackground,
  type ColorRole,
} from '@/services/newThemeColorMapping';

export * from 'react-native';

type AnyProps = Record<string, any>;
const WEB = RN.Platform.OS === 'web';

/**
 * Wraps a React Native component so its colours follow the active theme (light OR dark).
 *  - style props are translated from the app's legacy brand colours to the theme tokens,
 *  - colour props (placeholder, spinner, tint ...) likewise,
 *  - a container that paints its own opaque background tells its descendants whether it is a bright-accent
 *    surface (dark-mode buttons), so white labels / icons on it flip to the dark on-accent colour.
 * The provider is rendered whenever the SOURCE style has an opaque background (independent of the mode) so that
 * switching light <-> dark never changes the element tree: no remount, form state and navigation are kept.
 */
function themed(
  Base: any,
  styleProps: string[],
  colorProps: string[] = [],
  name = 'Themed',
  opts: { container?: boolean; pressable?: boolean; colorRole?: ColorRole } = {}
) {
  const colorRole: ColorRole = opts.colorRole ?? 'text';
  const C = React.forwardRef<any, AnyProps>((props, ref) => {
    const mode = useThemeMapping();
    const parentOnAccent = useOnAccent();
    if (!mode) return <Base ref={ref} {...props} />;
    const next: AnyProps = { ...props };
    for (const k of styleProps) if (props[k] != null) next[k] = mapStyleProp(props[k], mode, parentOnAccent);
    for (const k of colorProps) {
      const v = props[k];
      const role: ColorRole = k === 'placeholderTextColor' || k === 'titleColor' ? 'text' : colorRole;
      const one = (c: string) => {
        const m = mapColor(c, role, mode);
        return parentOnAccent && role !== 'text' ? onAccentColor(m, mode) : m;
      };
      if (typeof v === 'string') next[k] = one(v);
      else if (Array.isArray(v)) next[k] = v.map((c) => (typeof c === 'string' ? one(c) : c));
    }
    const look = opts.pressable && props.disabled ? disabledLook(props.style) : null;
    if (look) {
      const mapped = next.style;
      const extra = disabledStyle(look, mode);
      next.style = typeof mapped === 'function' ? (state: unknown) => [mapped(state), extra] : [mapped, extra];
    }
    let node = <Base ref={ref} {...next} />;
    // Always present on pressables, so enabling / disabling a control never remounts its children.
    if (opts.pressable) node = <DisabledProvider value={look === 'fill'}>{node}</DisabledProvider>;
    if (opts.container && paintsOpaqueBackground(props.style)) {
      const surface = <OnAccentProvider value={look !== 'fill' && isAccentSurface(props.style, mode)}>{node}</OnAccentProvider>;
      // A badge or tile with its own background inside a disabled control keeps its own label colours.
      return opts.pressable ? surface : <DisabledProvider value={false}>{surface}</DisabledProvider>;
    }
    return node;
  });
  C.displayName = `${name}(${Base.displayName || Base.name || 'Component'})`;
  return C as any;
}

const LIST_STYLES = ['style', 'contentContainerStyle', 'columnWrapperStyle', 'ListHeaderComponentStyle', 'ListFooterComponentStyle'];

export const View: typeof RN.View = themed(RN.View, ['style'], [], 'Themed', { container: true });
const BaseThemedText: any = themed(RN.Text, ['style']);
/**
 * Text that does not set a colour would render in the platform default (pure black) in both modes. A top-level Text
 * gets the theme's primary text colour as its default; a nested Text keeps inheriting from its parent Text.
 */
export const Text: typeof RN.Text = React.forwardRef<any, AnyProps>((props, ref) => {
  const mode = useThemeMapping();
  const inside = useInsideText();
  const disabled = useInsideDisabled();
  if (!mode) return <BaseThemedText ref={ref} {...props} />;
  const T = mode === 'dark' ? DarkTheme : LightTheme;
  const base = disabled
    ? [props.style, { color: T.disabledText }]
    : inside
    ? props.style
    : [{ color: T.text }, props.style];
  return (
    <InsideTextProvider>
      <BaseThemedText ref={ref} {...props} style={base} />
    </InsideTextProvider>
  );
}) as any;
const BaseThemedTextInput: any = themed(RN.TextInput, ['style'], ['placeholderTextColor']);
/** Inputs that do not set their own colours still get readable typed text and a visible, secondary placeholder. */
export const TextInput: typeof RN.TextInput = React.forwardRef<any, AnyProps>((props, ref) => {
  const mode = useThemeMapping();
  const [focused, setFocused] = useState(false);
  const change = props.onChangeText;
  const guard = {
    maxLength: guardedMaxLength(props),
    onChangeText: change
      ? (next: string) => {
          const text = guardInput(props, next);
          if (text !== null) change(text);
        }
      : undefined,
  };
  if (!mode) return <BaseThemedTextInput ref={ref} {...props} {...guard} />;
  const T = mode === 'dark' ? DarkTheme : LightTheme;
  const tone = fieldTone(props.style, mode);
  if (tone) injectFieldFocusCss();
  const native = tone && !WEB;
  return (
    <BaseThemedTextInput
      ref={ref}
      {...props}
      {...guard}
      {...(tone && WEB ? { dataSet: { ...props.dataSet, motionField: tone } } : null)}
      {...(native
        ? {
            onFocus: (e: unknown) => { setFocused(true); props.onFocus?.(e); },
            onBlur: (e: unknown) => { setFocused(false); props.onBlur?.(e); },
          }
        : null)}
      placeholderTextColor={props.placeholderTextColor ?? T.textSecondary}
      style={[{ color: T.text }, props.style, native && focused ? focusedFieldStyle(tone) : null]}
    />
  );
}) as any;
/** Every Pressable gives press feedback (theme/newMotionPressable.tsx). */
export const Pressable: typeof RN.Pressable = themed(MotionPressable, ['style'], [], 'Themed', { container: true, pressable: true });
/** For cards that only stop a tap from reaching the backdrop behind them: no press feedback. */
export const StillPressable: typeof RN.Pressable = themed(RN.Pressable, ['style'], [], 'Themed', { container: true, pressable: true });
export const TouchableOpacity: typeof RN.TouchableOpacity = themed(RN.TouchableOpacity, ['style'], [], 'Themed', { container: true, pressable: true });
export const TouchableHighlight: typeof RN.TouchableHighlight = themed(RN.TouchableHighlight, ['style'], [], 'Themed', { container: true, pressable: true });
export const ScrollView: typeof RN.ScrollView = themed(RN.ScrollView, ['style', 'contentContainerStyle']);
export const FlatList: typeof RN.FlatList = themed(RN.FlatList, LIST_STYLES);
export const SectionList: typeof RN.SectionList = themed(RN.SectionList, LIST_STYLES);
export const Image: typeof RN.Image = themed(RN.Image, ['style'], ['tintColor'], 'Themed', { colorRole: 'icon' });
export const ImageBackground: typeof RN.ImageBackground = themed(RN.ImageBackground, ['style', 'imageStyle']);
export const KeyboardAvoidingView: typeof RN.KeyboardAvoidingView = themed(RN.KeyboardAvoidingView, ['style', 'contentContainerStyle']);
/**
 * Every ActivityIndicator in the app is the MA INTI PACHALLU leaf-ring loader (components keep using the familiar
 * <ActivityIndicator size color animating />). Size: 'small' -> 30 px, 'large' -> 56 px, a number is used as pixels.
 * The old spinner colour only decides the leaf tone (pale leaves on solid green buttons, deep leaves on dark-mode accent buttons).
 */
export const ActivityIndicator: typeof RN.ActivityIndicator = React.forwardRef<any, AnyProps>((props, _ref) => {
  const mode = useThemeMapping();
  const onAccent = useOnAccent();
  const disabled = useInsideDisabled();
  const { size, color, animating = true, hidesWhenStopped = true, style, testID, accessibilityLabel } = props;
  const mappedStyle = mode && style != null ? mapStyleProp(style, mode, onAccent) : style;
  return (
    <LeafLoadingIndicator
      size={legacyLeafSize(size)}
      tone={pickLeafTone({ legacyColor: disabled ? undefined : color, onAccent })}
      animating={animating}
      hidesWhenStopped={hidesWhenStopped}
      style={mappedStyle}
      testID={testID}
      accessibilityLabel={accessibilityLabel}
    />
  );
}) as any;
(ActivityIndicator as any).displayName = 'LeafActivityIndicator';
export const RefreshControl: typeof RN.RefreshControl = themed(RN.RefreshControl, [], ['tintColor', 'titleColor', 'colors'], 'Themed', { colorRole: 'icon' });

const A = RN.Animated as any;
export const Animated: typeof RN.Animated = {
  ...A,
  View: A.createAnimatedComponent(View),
  Text: A.createAnimatedComponent(Text),
  ScrollView: A.createAnimatedComponent(ScrollView),
  Image: A.createAnimatedComponent(Image),
};
