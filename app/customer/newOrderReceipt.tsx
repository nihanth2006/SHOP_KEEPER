import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from '@/theme/newThemedReactNative';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NewNoTheme } from '@/theme/newNoTheme';
import NewThermalPrinter, { PAPER_TUCK, type ReceiptPaperState, type ThermalPrinterStatus } from '@/components/customer/newThermalPrinter';
import NewReceiptTearOverlay, { type TearGeometry } from '@/components/customer/newReceiptTearOverlay';
import { fetchReceipt, saveReceipt } from '@/services/newReceiptService';
import { shouldPlayPrintAnimation } from '@/services/newReceiptPrintRules';
import { downloadReceiptPdf, printReceipt } from '@/services/newReceiptActions';
import type { ReceiptData } from '@/services/newReceiptRules';
import NewHeaderBackButton from '@/components/navigation/newHeaderBackButton';

/** Receipts whose print animation already ran in this session: opening one again shows the finished receipt. */
const playedReceipts = new Set<string>();

const BG = '#050807';
const GREEN = '#1F9D4B';
const GREEN_SOFT = '#CDEFD6';

type Busy = 'print' | 'download' | 'save' | null;

export default function NewOrderReceiptScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = typeof params.orderId === 'string' ? params.orderId.trim() : '';

  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const [animate, setAnimate] = useState<boolean | null>(null);
  const [runId, setRunId] = useState(0);
  const [status, setStatus] = useState<ThermalPrinterStatus>('loading');
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [paper, setPaper] = useState<ReceiptPaperState>('ready');
  const [tear, setTear] = useState<TearGeometry | null>(null);

  const alive = useRef(true);
  const scrollRef = useRef<any>(null);
  const rootRef = useRef<any>(null);
  const paperRef = useRef<any>(null);
  const scrollY = useRef(0);
  const tearing = useRef(false);
  const tearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const decided = useRef(false);
  const actionsIn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (navTimer.current) clearTimeout(navTimer.current);
      if (tearTimer.current) clearTimeout(tearTimer.current);
    };
  }, []);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((v: boolean) => alive.current && setReduceMotion(!!v))
      .catch(() => alive.current && setReduceMotion(false));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReceipt(await fetchReceipt(orderId));
    } catch (err: any) {
      if (alive.current) setError(err?.message || 'The receipt could not be loaded.');
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  // Decide once, when both the receipt and the reduced-motion preference are known, whether to play the animation.
  useEffect(() => {
    if (!receipt || reduceMotion === null || decided.current) return;
    decided.current = true; // the printer starts only after this decision, so a seen receipt never flashes through a print
    setAnimate(shouldPlayPrintAnimation({ alreadyPlayed: playedReceipts.has(orderId), reduceMotion }));
  }, [receipt, reduceMotion, orderId]);

  const ready = status === 'done';

  const handleStatus = useCallback(
    (next: ThermalPrinterStatus) => {
      setStatus(next);
      if (next === 'done' && orderId) {
        playedReceipts.add(orderId);
        AccessibilityInfo.announceForAccessibility?.('Your receipt is ready.');
      }
    },
    [orderId]
  );

  // Buttons appear smoothly, only after the receipt has finished printing.
  useEffect(() => {
    if (!ready) {
      actionsIn.setValue(0);
      return;
    }
    Animated.timing(actionsIn, {
      toValue: 1,
      duration: reduceMotion ? 1 : 520,
      delay: reduceMotion ? 0 : 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
    const t = setTimeout(() => scrollRef.current?.scrollToEnd?.({ animated: true }), reduceMotion ? 60 : 520);
    return () => clearTimeout(t);
  }, [ready, reduceMotion, actionsIn]);

  const handleReplay = () => {
    if (!receipt || busy || tearing.current) return;
    setNotice(null);
    setPaper('ready');
    if (reduceMotion) return; // shows the finished receipt again, without printing it
    setAnimate(true);
    setStatus('printing');
    setRunId((n) => n + 1);
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
  };

  const handleTorn = useCallback(() => {
    tearing.current = false;
    setTear(null);
    setPaper('gone');
    AccessibilityInfo.announceForAccessibility?.('The paper was torn off. Your order and receipt are unchanged.');
  }, []);
  const handleFalling = useCallback(() => setPaper('gone'), []);

  // Tapping the paper tears it off. Purely visual: the receipt, the order and the payment are not touched.
  const handleTear = () => {
    if (!receipt || !ready || tearing.current || paper !== 'ready') return;
    tearing.current = true;
    if (reduceMotion) {
      setPaper('fading');
      tearTimer.current = setTimeout(handleTorn, 220);
      return;
    }
    const start = () => {
      if (!alive.current) return;
      rootRef.current?.measureInWindow?.((rx: number, ry: number, _rw: number, rh: number) => {
        paperRef.current?.measureInWindow?.((px: number, py: number, pw: number, ph: number) => {
          if (!alive.current) return;
          if (!(pw > 0 && ph > 0)) {
            tearing.current = false;
            return;
          }
          const y = py - ry;
          setTear({ x: px - rx, y, width: paperW, height: ph, clipTop: y + PAPER_TUCK, screenHeight: rh });
          setPaper('torn');
        });
      });
    };
    // The rip starts at the printer, so bring the printer into view first when the page is scrolled down.
    if (scrollY.current > 4) {
      scrollRef.current?.scrollTo?.({ y: 0, animated: true });
      tearTimer.current = setTimeout(start, 380);
    } else {
      start();
    }
  };

  const handlePrint = async () => {
    if (!receipt || busy) return;
    setBusy('print');
    setNotice(null);
    try {
      await printReceipt(receipt);
    } catch (err: any) {
      if (alive.current) setNotice(err?.message || 'The receipt could not be printed.');
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const handleDownload = async () => {
    if (!receipt || busy) return;
    setBusy('download');
    setNotice(null);
    try {
      const result = await downloadReceiptPdf(receipt);
      if (alive.current && result === 'downloaded') setNotice('Receipt PDF downloaded.');
    } catch (err: any) {
      if (alive.current) setNotice(err?.message || 'The receipt could not be downloaded.');
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const openOrder = (id: string) => router.replace(`/customer/order/${id}`);

  // Saves the receipt against the existing paid order (no new order is created), then opens that order.
  const handleSave = async () => {
    if (!receipt || busy) return;
    if (receipt.saved) {
      openOrder(receipt.orderId);
      return;
    }
    setBusy('save');
    setNotice(null);
    try {
      const saved = await saveReceipt(orderId);
      if (!alive.current) return;
      setReceipt(saved);
      setNotice('Saved to My Orders.');
      navTimer.current = setTimeout(() => alive.current && openOrder(saved.orderId), 700);
    } catch (err: any) {
      if (alive.current) setNotice(err?.message || 'The receipt could not be saved.');
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const printerW = Math.min(300, width - 40);
  const paperW = printerW - 24;
  const topGap = Math.max(14, Math.min(44, Math.round(height * 0.05)));
  const showReplay = ready && !!receipt && (!reduceMotion || paper === 'gone');

  return (
    <NewNoTheme>
      <View ref={rootRef} collapsable={false} style={styles.root} testID="receipt-screen">
        {/* Soft green glow behind the printer. */}
        <View pointerEvents="none" style={[styles.glowOuter, { top: insets.top + topGap - 80, left: width / 2 - 260 }]} />
        <View pointerEvents="none" style={[styles.glowInner, { top: insets.top + topGap - 40, left: width / 2 - 170 }]} />

        <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
          <NewHeaderBackButton testID="receipt-back-btn" />
          {showReplay ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={reduceMotion ? 'Show the receipt again' : 'Replay receipt printing'}
              onPress={handleReplay}
              hitSlop={10}
              style={({ pressed }) => [styles.replay, pressed && styles.pressed]}
              testID="receipt-replay-btn"
            >
              <Ionicons name="refresh" size={14} color={GREEN_SOFT} />
              <Text style={styles.replayText}>{reduceMotion ? 'SHOW RECEIPT' : 'REPLAY'}</Text>
            </Pressable>
          ) : (
            <View style={styles.iconBtn} />
          )}
        </View>

        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.scroll, { paddingTop: topGap, paddingBottom: Math.max(insets.bottom, 12) + 16 }]}
          showsVerticalScrollIndicator={false}
          scrollEnabled={!tear}
          scrollEventThrottle={32}
          onScroll={(e: any) => {
            scrollY.current = e?.nativeEvent?.contentOffset?.y ?? 0;
          }}
        >
          <NewThermalPrinter
            receipt={animate === null ? null : receipt}
            printerWidth={printerW}
            animate={animate !== false}
            runId={runId}
            onStatusChange={handleStatus}
            paperState={paper}
            onPaperPress={handleTear}
            paperRef={paperRef}
          />

          {ready && receipt ? (
            <Animated.View style={[styles.hint, paper === 'gone' && styles.hintGone, { opacity: actionsIn }]} testID="receipt-paper-hint">
              <Ionicons name={paper === 'gone' ? 'checkmark-circle-outline' : 'hand-left-outline'} size={14} color="#B7C9BC" />
              <Text style={styles.hintText}>
                {paper === 'gone' ? 'Only the paper is gone. Your receipt is unchanged.' : 'Tap the receipt to tear it off'}
              </Text>
            </Animated.View>
          ) : null}

          {loading || (!receipt && !error) ? (
            <View style={styles.caption} accessibilityLiveRegion="polite">
              <ActivityIndicator color="#9DFFB5" size="small" />
              <Text style={styles.captionText}>Preparing your receipt...</Text>
            </View>
          ) : null}

          {!loading && error ? (
            <View style={styles.errorBox} testID="receipt-error">
              <Text style={styles.errorTitle}>Receipt not available</Text>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={load}
                style={({ pressed }) => [styles.outlineBtn, { width: printerW }, pressed && styles.pressed]}
                testID="receipt-retry-btn"
              >
                <Text style={styles.outlineText}>TRY AGAIN</Text>
              </Pressable>
            </View>
          ) : null}

          {ready && receipt ? (
            <Animated.View
              style={[
                styles.actions,
                {
                  width: printerW,
                  opacity: actionsIn,
                  transform: [{ translateY: actionsIn.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
                },
              ]}
              testID="receipt-actions"
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Print receipt"
                onPress={handlePrint}
                disabled={busy !== null}
                testID="receipt-print-btn"
                style={({ pressed }) => [styles.primary, pressed && styles.pressed, busy !== null && styles.disabled]}
              >
                {busy === 'print' ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="print-outline" size={18} color="#FFFFFF" />}
                <Text style={styles.primaryText}>PRINT RECEIPT</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Download receipt as PDF"
                onPress={handleDownload}
                disabled={busy !== null}
                testID="receipt-download-btn"
                style={({ pressed }) => [styles.outlineBtn, pressed && styles.pressed, busy !== null && styles.disabled]}
              >
                {busy === 'download' ? <ActivityIndicator color={GREEN_SOFT} size="small" /> : <Ionicons name="download-outline" size={18} color="#F2F7F3" />}
                <Text style={styles.outlineText}>DOWNLOAD RECEIPT</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={receipt.saved ? 'Open the saved order' : 'Save receipt to my orders'}
                onPress={handleSave}
                disabled={busy !== null}
                testID="receipt-save-btn"
                style={({ pressed }) => [styles.saveBtn, pressed && styles.pressed, busy !== null && styles.disabled]}
              >
                {busy === 'save' ? (
                  <ActivityIndicator color={GREEN_SOFT} size="small" />
                ) : (
                  <Ionicons name={receipt.saved ? 'checkmark-circle' : 'bookmark-outline'} size={18} color="#4DFF88" />
                )}
                <Text style={styles.saveText}>{receipt.saved ? 'SAVED \u00B7 VIEW ORDER' : 'SAVE TO MY ORDERS'}</Text>
              </Pressable>

              {notice ? (
                <Text style={styles.notice} accessibilityLiveRegion="polite" testID="receipt-notice">
                  {notice}
                </Text>
              ) : null}
            </Animated.View>
          ) : null}
        </ScrollView>

        {tear && receipt ? <NewReceiptTearOverlay receipt={receipt} geometry={tear} onFalling={handleFalling} onDone={handleTorn} /> : null}
      </View>
    </NewNoTheme>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG, overflow: 'hidden' },
  glowOuter: { position: 'absolute', width: 520, height: 520, borderRadius: 260, backgroundColor: 'rgba(31,157,75,0.05)' },
  glowInner: { position: 'absolute', width: 340, height: 340, borderRadius: 170, backgroundColor: 'rgba(31,157,75,0.06)' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, zIndex: 5 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  replay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(205,239,214,0.28)',
  },
  replayText: { color: GREEN_SOFT, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  scroll: { alignItems: 'center', paddingHorizontal: 20 },
  hint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14 },
  hintGone: { marginTop: 24 },
  hintText: { color: '#B7C9BC', fontSize: 12, letterSpacing: 0.2 },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 30 },
  captionText: { color: '#B7C9BC', fontSize: 13, letterSpacing: 0.4 },
  errorBox: { alignItems: 'center', gap: 10, marginTop: 28 },
  errorTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  errorText: { color: '#FFC9C9', fontSize: 13, textAlign: 'center', maxWidth: 300 },
  actions: { marginTop: 18, gap: 10 },
  primary: {
    minHeight: 48,
    borderRadius: 26,
    backgroundColor: GREEN,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  primaryText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800', letterSpacing: 1.3 },
  outlineBtn: {
    minHeight: 48,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.4)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginTop: 0,
  },
  outlineText: { color: '#F2F7F3', fontSize: 13.5, fontWeight: '800', letterSpacing: 1.3 },
  saveBtn: {
    minHeight: 48,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: 'rgba(77,255,136,0.55)',
    backgroundColor: 'rgba(31,157,75,0.14)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  saveText: { color: GREEN_SOFT, fontSize: 13.5, fontWeight: '800', letterSpacing: 1.3 },
  notice: { color: GREEN_SOFT, fontSize: 12.5, textAlign: 'center', marginTop: 2 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.6 },
});
