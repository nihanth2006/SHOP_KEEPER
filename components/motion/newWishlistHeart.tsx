import React from 'react';
import { Animated, View } from '@/theme/newThemedReactNative';
import { Ionicons } from '@expo/vector-icons';
import { useChangeAnimation } from '@/components/motion/newMotionHooks';

/** Heart that fills with one small swell when saved and simply empties when removed. */
export default function NewWishlistHeart({ active, size, activeColor, color }: { active: boolean; size: number; activeColor: string; color: string }) {
  const t = useChangeAnimation(active, 240);
  const scale = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: active ? [0.6, 1.16, 1] : [0.85, 0.95, 1] });
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons name={active ? 'heart' : 'heart-outline'} size={size} color={active ? activeColor : color} />
      </Animated.View>
    </View>
  );
}
