import React, { useRef } from 'react';
import { View } from '@/theme/newThemedReactNative';
import { Button } from '@/components/common/Button';
import { useAddToCart } from '@/components/motion/newFlyToCart';

/** The shared Button as an add-to-cart control: it shows "Added" only when the cart really grew. */
export default function NewAddToCartButton({ title, disabled, image, onAdd, testID }: { title: string; disabled?: boolean; image?: any; onAdd: () => void; testID?: string }) {
  const { add, added } = useAddToCart();
  const from = useRef<any>(null);
  return (
    <View ref={from}>
      <Button title={title} compact disabled={disabled} testID={testID} doneLabel={added ? 'Added' : null} onPress={() => { add(onAdd, from, image); }} />
    </View>
  );
}
