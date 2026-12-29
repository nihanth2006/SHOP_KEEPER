/** Home's pickle category card: a rendered 3D food picture above the category name. */
import React, { memo, useCallback } from 'react';
import { Pressable, StyleSheet, Text } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { BrandPalette, Fonts, Shadows } from '@/constants/theme';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import type { CategoryArt } from '@/services/newCategoryRules';

const ART: Record<CategoryArt, number> = {
  all: require('../../assets/newbrand/categories/categoryAll.webp'),
  mango: require('../../assets/newbrand/categories/categoryMango.webp'),
  chilli: require('../../assets/newbrand/categories/categoryChilli.webp'),
  lemon: require('../../assets/newbrand/categories/categoryLemon.webp'),
  gongura: require('../../assets/newbrand/categories/categoryGongura.webp'),
  nonveg: require('../../assets/newbrand/categories/categoryNonveg.webp'),
  special: require('../../assets/newbrand/categories/categorySpecial.webp'),
  vegetable: require('../../assets/newbrand/categories/categoryVegetable.webp'),
  fruit: require('../../assets/newbrand/categories/categoryFruit.webp'),
};

/** The picture alone, always in a box of a fixed size, so nothing moves while it loads. */
export const NewCategoryIllustration = memo(function NewCategoryIllustration({ art }: { art: CategoryArt }) {
  return <Image source={ART[art]} style={styles.art} contentFit="contain" cachePolicy="memory-disk" accessible={false} />;
});

interface Props {
  art: CategoryArt;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  testID?: string;
}

const NewCategoryCard = memo(function NewCategoryCard({ art, label, accessibilityLabel, onPress, testID }: Props) {
  const scale = useSharedValue(1);
  const tilt = useSharedValue(0);
  const move = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }, { rotate: `${tilt.value}deg` }] }));

  // The tap itself pops the picture; it plays while Explore opens and never delays it. A scroll does not trigger it.
  const press = useCallback(() => {
    if (!prefersReducedMotion()) {
      scale.value = withSequence(withTiming(1.16, { duration: 110 }), withSpring(1, { damping: 9, stiffness: 190, mass: 0.7 }));
      tilt.value = withSequence(withTiming(-6, { duration: 110 }), withSpring(0, { damping: 8, stiffness: 170, mass: 0.7 }));
    }
    onPress();
  }, [onPress, scale, tilt]);

  return (
    <Pressable onPress={press} style={styles.card} accessibilityRole="button" accessibilityLabel={accessibilityLabel} testID={testID}>
      <Animated.View style={move}>
        <NewCategoryIllustration art={art} />
      </Animated.View>
      <Text style={styles.label} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
});

export default NewCategoryCard;

const styles = StyleSheet.create({
  card: {
    width: 86,
    paddingTop: 8,
    paddingBottom: 9,
    paddingHorizontal: 5,
    borderRadius: 18,
    backgroundColor: '#E4F5E1',
    borderWidth: 1,
    borderColor: 'rgba(191, 227, 178, 0.55)',
    alignItems: 'center',
    gap: 5,
    ...Shadows.soft,
  },
  art: { width: 68, height: 52 },
  label: { fontFamily: Fonts.sansBold, fontSize: 11, color: BrandPalette.darkText, textAlign: 'center' },
});
