import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from '@/theme/newThemedReactNative';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { NewReceiptPaper, RECEIPT_PAPER_COLOR } from '@/components/customer/newReceiptPaper';
import type { ReceiptData } from '@/services/newReceiptRules';
import {
  ballDetailOpacity,
  ballFall,
  bandTransform,
  buildBallDetail,
  buildCrumpleMesh,
  crumpleNodes,
  edgesPath,
  intactTop,
  plainPaperOpacity,
  TEAR_BANDS,
  TEAR_TIMING,
  tornStrip,
  tornTop,
  trianglesPath,
  wrinkleOpacity,
  type CrumpleMesh,
  type TearSide,
} from '@/services/newReceiptTearRules';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const SHADOW_INK = '#23272E';
/** Room around the sheet so that the opened halves and the ball are never cut off. */
const PAD = 70;

export interface TearGeometry {
  /** Position of the printed paper inside the layer's parent. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Lower edge of the printer: the paper stays behind it. */
  clipTop: number;
  /** Height of the layer's parent: the ball leaves below it. */
  screenHeight: number;
}

interface Props {
  receipt: ReceiptData;
  geometry: TearGeometry;
  /** The ball starts to fall: the space the paper took can close. */
  onFalling: () => void;
  onDone: () => void;
}

interface StripProps {
  receipt: ReceiptData;
  clock: SharedValue<number>;
  band: number;
  side: TearSide;
  width: number;
  height: number;
  bandH: number;
  cut: number;
}

/** One strip of one half of the torn sheet: the real receipt content, cut along the rip, with a torn fibre edge. */
const Strip = React.memo(function Strip({ receipt, clock, band, side, width, height, bandH, cut }: StripProps) {
  const torn = useMemo(() => tornStrip(band, side, bandH, cut), [band, side, bandH, cut]);
  const left = side < 0 ? 0 : torn.cut;
  const right = side < 0 ? torn.cut : width;

  const move = useAnimatedStyle(() => {
    const b = bandTransform(band, side, clock.value, width, height, bandH, cut);
    return {
      opacity: b.visible ? 1 : 0,
      transform: [
        { translateX: b.translateX },
        { translateY: b.translateY },
        { skewX: `${b.skew}rad` },
        { scaleX: b.scaleX },
        { scaleY: b.scaleY },
      ],
    };
  });
  const shade = useAnimatedStyle(() => ({ opacity: bandTransform(band, side, clock.value, width, height, bandH, cut).shade }));

  return (
    <Animated.View style={[styles.strip, { width, height: bandH }, move]}>
      <View style={[styles.stripClip, { left, width: right - left, height: Math.min(bandH, height - band * bandH) + 0.7 }]}>
        <View style={{ position: 'absolute', left: -left, top: -band * bandH, width }}>
          <NewReceiptPaper receipt={receipt} width={width} copy />
        </View>
        <Animated.View style={[StyleSheet.absoluteFill, styles.shade, shade]} />
      </View>
      <Svg style={styles.fibres} width={width} height={bandH + 8} viewBox={`0 -8 ${width} ${bandH + 8}`}>
        <Path d={torn.fibre} fill="#FFFFFF" stroke="#FFFFFF" strokeWidth={0.5} />
        <Path d={torn.shadow} fill="none" stroke={SHADOW_INK} strokeOpacity={0.2} strokeWidth={0.8} />
        {band === 0 ? <Path d={tornTop(left, right)} fill="#FFFFFF" /> : null}
      </Svg>
    </Animated.View>
  );
});

/** Facets of one shade. They follow the folding sheet as wrinkles and end up as the shaded sides of the ball. */
function Facets({ nodes, index, fill, opacity }: { nodes: SharedValue<number[]>; index: number[]; fill: string; opacity: number }) {
  const props = useAnimatedProps(() => ({ d: trianglesPath(nodes.value, index) }));
  return <AnimatedPath animatedProps={props} fill={fill} fillOpacity={opacity} />;
}

function Creases({ nodes, index, stroke, width, opacity }: { nodes: SharedValue<number[]>; index: number[]; stroke: string; width: number; opacity: number }) {
  const props = useAnimatedProps(() => ({ d: edgesPath(nodes.value, index) }));
  return <AnimatedPath animatedProps={props} fill="none" stroke={stroke} strokeWidth={width} strokeOpacity={opacity} strokeLinecap="round" />;
}

/**
 * Tears the printed receipt from its top edge down, folds and crumples it into a paper ball and drops it below the
 * screen. It draws copies of the receipt that is already on screen; it has no access to orders, payments or printing.
 */
export default function NewReceiptTearOverlay({ receipt, geometry, onFalling, onDone }: Props) {
  const { x, y, width, height, clipTop, screenHeight } = geometry;
  const clock = useSharedValue(0);
  const bandH = Math.ceil(height / TEAR_BANDS);
  const cut = Math.round(width * 0.47);
  const radius = Math.max(38, Math.min(50, width * 0.17));
  const mesh = useMemo(() => buildCrumpleMesh(), []);
  const all = useMemo(() => mesh.shades.flat(), [mesh]);
  const fallDistance = screenHeight - (y + height * 0.42) + radius * 2.4;

  useEffect(() => {
    // One frame for the copies to be on screen, then the clock runs once.
    const frame = requestAnimationFrame(() => {
      clock.value = withTiming(TEAR_TIMING.total, { duration: TEAR_TIMING.total, easing: Easing.linear }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(onDone);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimation(clock);
    };
    // The overlay is mounted once per tear.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useAnimatedReaction(
    () => clock.value >= TEAR_TIMING.fall[0],
    (falling, before) => {
      if (falling && before === false) scheduleOnRN(onFalling);
    }
  );

  // The part of the receipt below the rip is untouched until the rip reaches it.
  const intactClip = useAnimatedStyle(() => {
    const top = intactTop(clock.value, height, bandH);
    return { opacity: top < height ? 1 : 0, transform: [{ translateY: top }] };
  });
  const intactInner = useAnimatedStyle(() => ({ transform: [{ translateY: -intactTop(clock.value, height, bandH) }] }));

  const printed = useAnimatedStyle(() => ({ opacity: plainPaperOpacity(clock.value) < 1 ? 1 : 0 }));
  const nodes = useDerivedValue(() => {
    const t = Math.min(clock.value, TEAR_TIMING.crumple[1]);
    return t < TEAR_TIMING.fold[0]
      ? mesh.side.concat(mesh.side).map(() => 0) // nothing to draw yet
      : crumpleNodes(mesh, t, width, height, cut, radius);
  });
  const ball = useAnimatedStyle(() => {
    const f = ballFall(clock.value, fallDistance);
    return { transform: [{ translateX: f.x }, { translateY: f.y }, { rotate: `${f.rotate}deg` }] };
  });
  const plain = useAnimatedStyle(() => ({ opacity: plainPaperOpacity(clock.value) }));
  const detail = useAnimatedStyle(() => ({ opacity: ballDetailOpacity(clock.value) }));
  const wrinkles = useAnimatedStyle(() => ({ opacity: wrinkleOpacity(clock.value) }));

  const viewBox = `${-PAD} ${-PAD} ${width + PAD * 2} ${height + PAD * 2}`;
  const canvas = { width: width + PAD * 2, height: height + PAD * 2 };
  const bands = Array.from({ length: TEAR_BANDS }, (_, i) => i);
  const strip = { receipt, clock, width, height, bandH, cut };

  return (
    <View
      pointerEvents="none"
      style={[styles.layer, { top: clipTop }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      testID="receipt-tear-overlay"
    >
      <View style={{ position: 'absolute', left: x, top: y - clipTop, width, height }}>
        <Animated.View style={[StyleSheet.absoluteFill, printed]}>
          <Animated.View style={[styles.intact, { width, height }, intactClip]}>
            <Animated.View style={intactInner}>
              <NewReceiptPaper receipt={receipt} width={width} copy />
            </Animated.View>
          </Animated.View>
          {bands.map((band) => (
            <Strip key={`r${band}`} {...strip} band={band} side={1} />
          ))}
          {bands.map((band) => (
            <Strip key={`l${band}`} {...strip} band={band} side={-1} />
          ))}
        </Animated.View>

        <Animated.View
          style={[styles.canvas, canvas, { transformOrigin: [PAD + width / 2, PAD + height * 0.42, 0] }, ball]}
          testID="receipt-paper-ball"
        >
          <Animated.View style={[StyleSheet.absoluteFill, plain]}>
            <Svg {...canvas} viewBox={viewBox}>
              <Solid nodes={nodes} index={all} />
            </Svg>
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, wrinkles]}>
            <Svg {...canvas} viewBox={viewBox}>
              {mesh.shades.map((index, i) => (
                <Facets key={i} nodes={nodes} index={index} fill={SHADOW_INK} opacity={0.015 + 0.068 * i} />
              ))}
              <Creases nodes={nodes} index={mesh.creases} stroke={SHADOW_INK} width={1} opacity={0.3} />
              <Creases nodes={nodes} index={mesh.ridges} stroke="#FFFFFF" width={0.9} opacity={0.6} />
            </Svg>
          </Animated.View>
          <Animated.View
            style={[{ position: 'absolute', left: PAD + width / 2 - radius * 1.25, top: PAD + height * 0.42 - radius * 1.25 }, detail]}
          >
            <PaperBall mesh={mesh} radius={radius} />
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}

/** The crumpled paper ball in detail. Static: only its container moves. */
const PaperBall = React.memo(function PaperBall({ mesh, radius }: { mesh: CrumpleMesh; radius: number }) {
  const ball = useMemo(() => buildBallDetail(mesh, radius), [mesh, radius]);
  const s = radius * 1.25;
  return (
    <Svg width={s * 2} height={s * 2} viewBox={`${-s} ${-s} ${s * 2} ${s * 2}`}>
      <Defs>
        {ball.folds.map((f, i) => (
          <LinearGradient key={i} id={`tearFold${i}`} gradientUnits="userSpaceOnUse" x1={f.x1} y1={f.y1} x2={f.x2} y2={f.y2}>
            <Stop offset="0" stopColor={f.from} />
            <Stop offset="1" stopColor={f.to} />
          </LinearGradient>
        ))}
        <RadialGradient id="tearBallShade" gradientUnits="userSpaceOnUse" cx={-radius * 0.35} cy={-radius * 0.45} r={radius * 1.65}>
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.28} />
          <Stop offset="0.45" stopColor="#8B8E94" stopOpacity={0.02} />
          <Stop offset="1" stopColor={SHADOW_INK} stopOpacity={0.55} />
        </RadialGradient>
        <ClipPath id="tearBallClip">
          <Path d={ball.outline} />
        </ClipPath>
      </Defs>
      {ball.folds.map((f, i) => (
        <Path key={i} d={f.d} fill={`url(#tearFold${i})`} stroke={`url(#tearFold${i})`} strokeWidth={0.7} strokeLinejoin="round" />
      ))}
      <G clipPath="url(#tearBallClip)">
        {ball.wrinkles.map((w, i) => (
          <G key={i} fill="none" strokeLinecap="round">
            <Path d={w.d} stroke={SHADOW_INK} strokeOpacity={0.1} strokeWidth={w.width * 3.4} />
            <Path d={w.d} stroke={SHADOW_INK} strokeOpacity={0.28} strokeWidth={w.width} />
            <Path d={w.lit} stroke="#FFFFFF" strokeOpacity={0.75} strokeWidth={0.8} />
          </G>
        ))}
        <Rect x={-s} y={-s} width={s * 2} height={s * 2} fill="url(#tearBallShade)" />
      </G>
    </Svg>
  );
});

/** Plain paper under the shading. The thin outline closes the hairlines between facets. */
function Solid({ nodes, index }: { nodes: SharedValue<number[]>; index: number[] }) {
  const props = useAnimatedProps(() => ({ d: trianglesPath(nodes.value, index) }));
  return <AnimatedPath animatedProps={props} fill={RECEIPT_PAPER_COLOR} stroke={RECEIPT_PAPER_COLOR} strokeWidth={0.8} strokeLinejoin="round" />;
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden', zIndex: 4, elevation: 20 },
  intact: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  strip: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  stripClip: { position: 'absolute', top: 0, overflow: 'hidden' },
  fibres: { position: 'absolute', left: 0, top: -8 },
  shade: { backgroundColor: SHADOW_INK },
  canvas: { position: 'absolute', left: -PAD, top: -PAD },
});
