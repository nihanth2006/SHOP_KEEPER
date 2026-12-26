import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, useWindowDimensions, View } from '@/theme/newThemedReactNative';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { NewNoTheme } from '@/theme/newNoTheme';
import AnimatedCurtain, { curtainPictureCount } from '@/components/intro/AnimatedCurtain';
import AnimatedBrandLogo from '@/components/intro/AnimatedBrandLogo';
import GoldenParticles from '@/components/intro/GoldenParticles';
import OrnateFrame from '@/components/intro/OrnateFrame';
import { CurtainLight, StageLight } from '@/components/intro/GoldenLight';
import { clockAfterWaiting, CURTAIN_LOAD_LIMIT_MS, easeInOut, INTRO_REMOVE_MS, INTRO_TIMES, INTRO_TOTAL_MS, introStageWidth, span } from '@/services/newCurtainIntroRules';

const REDUCED_HOLD_MS = 1200;

interface Props {
  /** The intro is really visible (the native splash screen is gone). The 4.5 seconds count from here. */
  visible: boolean;
  /** Called once. The parent removes the intro; the app underneath is already on its proper screen. */
  onFinished: () => void;
}

/**
 * Launch intro: velvet curtains open on a golden stage, the royal frame closes around it and the brand logo enters.
 * It is a layer on top of the running app. It never navigates and knows nothing about sign-in or roles: session
 * restore and role routing happen underneath, and the last scene simply fades to whatever screen they chose.
 */
export default function GrandCurtainIntro({ visible, onFinished }: Props) {
  const { width: windowWidth, height } = useWindowDimensions();
  const width = introStageWidth(windowWidth);
  const clock = useSharedValue(0);
  const [curtainReady, setCurtainReady] = useState(false);
  const loaded = useRef(0);
  const visibleSince = useRef(0);
  const running = useRef(false);
  const done = useRef(false);
  const reduceMotion = useRef(false);
  const reducedEnd = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((v: boolean) => {
        reduceMotion.current = !!v;
      })
      .catch(() => {});
  }, []);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    finished.current();
  }, []);

  const run = useCallback(() => {
    if (running.current || !visibleSince.current) return;
    running.current = true;
    if (reduceMotion.current) {
      // Reduced motion: no curtains or bounces, just the finished picture for a moment and a fade.
      const still = INTRO_TIMES.exit[0] - 60;
      clock.value = still;
      clock.value = withDelay(REDUCED_HOLD_MS, withTiming(INTRO_TOTAL_MS, { duration: INTRO_TOTAL_MS - still, easing: Easing.linear, reduceMotion: ReduceMotion.Never }), ReduceMotion.Never);
      reducedEnd.current = setTimeout(finish, REDUCED_HOLD_MS + INTRO_REMOVE_MS - still);
      return;
    }
    const from = clockAfterWaiting(Date.now() - visibleSince.current);
    clock.value = from;
    clock.value = withTiming(INTRO_TOTAL_MS, { duration: INTRO_TOTAL_MS - from, easing: Easing.linear, reduceMotion: ReduceMotion.Never });
  }, [clock, finish]);

  useEffect(() => {
    if (!visible) return;
    visibleSince.current = Date.now();
    const start = setTimeout(run, loaded.current >= curtainPictureCount(width) ? 0 : CURTAIN_LOAD_LIMIT_MS);
    // A plain timer ends the intro, so it can never run long, even when a hidden browser tab pauses the animation.
    const end = setTimeout(finish, INTRO_REMOVE_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(end);
      clearTimeout(reducedEnd.current);
      cancelAnimation(clock);
    };
    // Starts once; later size changes only change the layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const onPictureLoaded = useCallback(() => {
    loaded.current += 1;
    if (loaded.current < curtainPictureCount(width)) return;
    setCurtainReady(true);
    run();
  }, [run, width]);

  const leave = useAnimatedStyle(() => ({ opacity: 1 - easeInOut(span(clock.value, INTRO_TIMES.exit)) }));
  const walkIn = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.14 * easeInOut(span(clock.value, [INTRO_TIMES.exit[0] - 60, INTRO_TOTAL_MS])) }] }));
  const curtains = useAnimatedStyle(() => ({ opacity: clock.value > INTRO_TIMES.gatherOut[1] ? 0 : 1 }));

  const size = { clock, width, height };
  return (
    <NewNoTheme>
      <Animated.View style={[styles.root, { width, left: (windowWidth - width) / 2 }, leave]} testID="grand-curtain-intro" accessibilityViewIsModal accessibilityLabel="Ma Inti Pachallu">
        <Animated.View style={[StyleSheet.absoluteFill, walkIn]}>
          <LinearGradient colors={['#04250F', '#0B4A22', '#04250F']} style={StyleSheet.absoluteFill} />
          <StageLight {...size} />
          {/* Behind the curtains, so the gathering fabric uncovers it. */}
          <OrnateFrame {...size} />
          <Animated.View style={[StyleSheet.absoluteFill, curtains]}>
            {/* Plain velvet green for the moment before the fabric pictures are decoded. */}
            {curtainReady ? null : <View style={[StyleSheet.absoluteFill, styles.fabric]} />}
            <AnimatedCurtain {...size} side={-1} onPictureLoaded={onPictureLoaded} />
            <AnimatedCurtain {...size} side={1} onPictureLoaded={onPictureLoaded} />
            <CurtainLight {...size} />
          </Animated.View>
          <GoldenParticles {...size} />
          <AnimatedBrandLogo {...size} />
        </Animated.View>
      </Animated.View>
    </NewNoTheme>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, bottom: 0, zIndex: 1000, elevation: 1000, overflow: 'hidden', backgroundColor: '#04250F' },
  fabric: { backgroundColor: '#07401F' },
});
