import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import { getProductCardImage } from '@/constants/newProductCardImages';
import { getProductImageSourceFor } from '@/data/mock/images';

interface Props {
  product: { id?: string | null; name?: string | null; image?: string | null };
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A pickle photograph in a card frame. The display copies are wide canvases with every jar at one size, so filling
 * the frame only trims background. A photograph without a copy (a new upload) is shown whole, never cropped or
 * stretched, over a blurred copy of itself.
 */
export default function NewProductPhoto({ product, style, testID }: Props) {
  const source = getProductImageSourceFor(product);
  const framed = getProductCardImage(product) !== undefined;
  const label = `${product.name ?? 'Pickle'} jar`;
  return (
    <View style={[styles.frame, style]} testID={testID ?? 'product-photo'}>
      {!framed && <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={28} />}
      <Image source={source} style={StyleSheet.absoluteFill} contentFit={framed ? 'cover' : 'contain'} accessibilityLabel={label} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: '#F1FBEA' },
});
