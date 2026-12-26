import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from '@/theme/newThemedReactNative';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  BrandPalette,
  Fonts,
  GLASS_GRADIENTS,
  Radii,
  Shadows,
  UltraGlass,
} from '@/constants/theme';
import NewSwapView from '@/components/motion/newSwapView';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'turmeric' | 'chilli';

interface ButtonProps {
  title?: string;
  children?: React.ReactNode;
  onPress?: () => void;
  variant?: ButtonVariant;
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
  testID?: string;
  /** Set for a moment AFTER the action really succeeded: the label turns into a check mark with this text. */
  doneLabel?: string | null;
}

export function Button({
  title,
  children,
  onPress,
  variant = 'primary',
  fullWidth = false,
  disabled = false,
  loading = false,
  leftIcon,
  rightIcon,
  style,
  compact = false,
  testID,
  doneLabel,
}: ButtonProps) {
  const isPrimary = variant === 'primary';
  const isSecondary = variant === 'secondary';
  const isGhost = variant === 'ghost';
  const isDanger = variant === 'danger';
  const isTurmeric = variant === 'turmeric';
  const isChilli = variant === 'chilli';

  const hasDarkLabel = isSecondary || isGhost || isTurmeric;
  const hasOrangeLabel = isSecondary;
  const isSolidColor = isPrimary || isChilli;
  const labelColor = hasOrangeLabel ? '#075B25' : hasDarkLabel ? BrandPalette.darkText : '#FFFFFF';
  // Icons follow the label, so an icon authored for a green button stays visible on a light one (and vice versa).
  const tint = (icon: React.ReactNode) =>
    React.isValidElement<{ color?: string }>(icon) && icon.props.color ? React.cloneElement(icon, { color: labelColor }) : icon;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      testID={testID}
      style={(state) => {
        const pressed = state.pressed;
        const hovered = Boolean((state as any).hovered);
        return [
        styles.base,
        compact && styles.compact,
        isPrimary && styles.primary,
        isSecondary && styles.secondary,
        isGhost && styles.ghost,
        isDanger && styles.danger,
        isTurmeric && styles.turmeric,
        isChilli && styles.chilli,
        isSolidColor && UltraGlass.buttonPrimary(),
        (isSecondary || isGhost || isTurmeric) && UltraGlass.buttonSecondary(),
        fullWidth && styles.fullWidth,
        (disabled || loading) && styles.disabled,
        hovered && !(disabled || loading) && styles.hovered,
        pressed && styles.pressed,
        style,
      ];
      }}
    >
      {isPrimary && (
        <LinearGradient
          pointerEvents="none"
          colors={GLASS_GRADIENTS.primaryButton}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}

      {isChilli && (
        <LinearGradient
          pointerEvents="none"
          colors={GLASS_GRADIENTS.primaryButton}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}


      {/* The label keeps its place while loading, so the button does not change size. */}
      <NewSwapView
        id={loading ? 'busy' : doneLabel ? 'done' : 'label'}
        style={[styles.content, compact && styles.contentCompact, !title && !doneLabel && styles.contentFree]}
      >
        {loading ? (
          <View style={styles.busy} pointerEvents="none">
            <ActivityIndicator size="small" color={labelColor} />
          </View>
        ) : null}
        <View style={[styles.content, compact && styles.contentCompact, !title && !doneLabel && styles.contentFree, loading && styles.hiddenLabel]}>
          {doneLabel ? <Ionicons name="checkmark-circle" size={compact ? 14 : 18} color={labelColor} /> : tint(leftIcon)}
          {title || doneLabel ? (
            <Text
              numberOfLines={compact ? 1 : undefined}
              style={[
                styles.label,
                compact && styles.labelCompact,
                hasOrangeLabel ? styles.labelOrange : hasDarkLabel ? styles.labelDark : styles.labelLight,
              ]}
            >
              {doneLabel || title}
            </Text>
          ) : (
            children
          )}
          {doneLabel ? null : tint(rightIcon)}
        </View>
      </NewSwapView>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    borderRadius: Radii.pill,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: '#D5EBCB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    flexShrink: 1,
    minWidth: 0,
  },
  contentCompact: { gap: 5 },
  /** Free-form children keep the whole width they had when they sat directly in the button. */
  contentFree: { flexGrow: 1 },
  hiddenLabel: { opacity: 0 },
  busy: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  compact: {
    minHeight: 38,
    paddingHorizontal: 10,
    gap: 5,
    borderRadius: Radii.pill,
  },
  primary: {
    backgroundColor: BrandPalette.emerald,
    borderColor: BrandPalette.emeraldDark,
    ...Shadows.primaryBtn,
  },
  secondary: {
    backgroundColor: '#FFFFFF',
    borderColor: '#087B2E',
  },
  ghost: {
    backgroundColor: '#F1FBEA',
    borderColor: '#D5EBCB',
  },
  danger: {
    backgroundColor: '#173B22',
    borderColor: '#173B22',
  },
  turmeric: {
    backgroundColor: '#F1FBEA',
    borderColor: '#BFE3B2',
  },
  chilli: {
    backgroundColor: '#087B2E',
    borderColor: '#075B25',
  },
  fullWidth: {
    width: '100%',
  },
  disabled: {
    opacity: 0.52,
  },
  hovered: {
    transform: [{ translateY: -1 }],
  },
  pressed: {
    opacity: 0.92,
    transform: [{ scale: 0.98 }],
  },
  label: {
    fontFamily: Fonts.sansBold,
    fontSize: 14,
    color: '#FFFFFF',
  },
  labelCompact: {
    fontSize: 11.5,
  },
  labelLight: {
    color: '#FFFFFF',
  },
  labelDark: {
    color: BrandPalette.darkText,
  },
  labelOrange: {
    color: '#075B25',
  },
});
