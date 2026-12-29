import { pickPurchasableSize } from '@/services/newSizeStockRules';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from '@/theme/newThemedReactNative';
import { getProductImageSource } from '@/data/mock/images';
import NewSwapView from '@/components/motion/newSwapView';
import { softColour } from '@/components/motion/newMotionHooks';
import { useAddToCart } from '@/components/motion/newFlyToCart';
import { NewWishlistButton } from '@/components/motion/newFlyHeart';
import { useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  BrandPalette,
  Fonts,
  Radii,
  Shadows,
  WebGlassStyle,
  ZoneGradients,
} from '@/constants/theme';
import {
  NewCustomerThemeCanvas,
} from '@/components/common/newCustomerThemeCanvas';
import { TopBar } from '@/components/common/TopBar';
import { SearchBar } from '@/components/common/SearchBar';

const EXPLORE_PALETTE = {
  emerald: '#087B2E',
  emeraldDark: '#087B2E',
  blue: BrandPalette.blue,
  darkText: BrandPalette.darkText,
  textMuted: BrandPalette.textMuted,
  lightMint: '#F1FBEA',
  mintBorder: '#087B2E',
  cream: '#FFFFFF',
  white: '#FFFFFF',
  headerGradient: ['#FFFFFF', '#F1FBEA'] as const,
  goldBorder: '#087B2E',
} as const;
import { HangingRopeCarousel, type JarPose } from '@/components/explore/HangingRopeCarousel';
import { HangingPickleJar, JAR_BASE_HEIGHT, JAR_BASE_WIDTH } from '@/components/explore/HangingPickleJar';
import PickleJarSelectionAnimation, { type JarOrigin } from '@/components/explore/PickleJarSelectionAnimation';
import { getJarIngredients } from '@/services/newJarIngredients';
import { heroPlace, JAR_SHOW, type HeroPlace, type Rect } from '@/services/newJarShowRules';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import { useIsDark } from '@/store/newThemeStore';
import {
  orderCatalogToExact56,
  searchCarouselProducts,
} from '@/services/exploreCarouselEngine';
import { projectCustomerProductAvailability } from '@/services/productionBatchEngine';
import { useAppStore } from '@/store/useAppStore';
import { formatINR } from '@/utils/format';
import {
  translateProductName,
  translateSpiceLevel,
  useTranslation,
} from '@/lib/i18n';
import { newOutOfStockService } from '@/services/newOutOfStockService';
import { CustomerProduct } from '@/types';

const PROGRESS_DOT_COUNT = 7;
const noop = () => {};

interface JarShow {
  product: CustomerProduct;
  index: number;
  pose: JarPose;
  origin: JarOrigin;
  hero: HeroPlace;
  readPose: () => JarPose | null;
}

const measure = (node: any) =>
  new Promise<Rect | null>((resolve) => {
    if (!node?.measureInWindow) { resolve(null); return; }
    node.measureInWindow((x: number, y: number, w: number, h: number) => resolve(w > 0 && Number.isFinite(x + y) ? { x, y, w, h } : null));
  });

export default function CustomerExploreScreen() {
  const params = useLocalSearchParams<{ category?: string; query?: string }>();
  const router = useRouter();
  const { t } = useTranslation();

  const language = useAppStore((s) => s.language);
  const rawProducts = useAppStore((s) => s.customerProducts);
  const finishedInventoryLots = useAppStore((s) => s.finishedInventoryLots);
  const savedCarouselIndex = useAppStore((s) => s.exploreCarouselIndex);
  const setSavedCarouselIndex = useAppStore((s) => s.setExploreCarouselIndex);
  const stockAlertProductIds = useAppStore((s) => s.stockAlertProductIds);
  const syncLiveProductAvailability = useAppStore((s) => s.syncLiveProductAvailability);
  const addStockAlertProductId = useAppStore((s) => s.addStockAlertProductId);
  const showToast = useAppStore((s) => s.showToast);
  const addToCart = useAppStore((s) => s.addToCart);
  const startBuyNow = useAppStore((s) => s.startBuyNow);

  // Align live Supabase customer_products to the exact 56 canonical pickle varieties
  // while preserving real database IDs, prices, weight variants, descriptions, and FEFO stock.
  const orderedProducts = useMemo(() => {
    const projected = projectCustomerProductAvailability(rawProducts, finishedInventoryLots);
    return orderCatalogToExact56(projected);
  }, [rawProducts, finishedInventoryLots]);

  const totalProducts = orderedProducts.length;
  const safeInitialIndex =
    totalProducts > 0
      ? Math.max(0, Math.min(savedCarouselIndex, totalProducts - 1))
      : 0;

  const [query, setQuery] = useState(typeof params.query === 'string' ? params.query : '');
  const [activeIndex, setActiveIndex] = useState(safeInitialIndex);
  const [isPaused, setIsPaused] = useState(false);
  const [isFocusedZoom, setIsFocusedZoom] = useState(false);
  const [isNavigatingOut, setIsNavigatingOut] = useState(false);

  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queryRef = useRef(query);
  queryRef.current = query;
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;

  const showRef = useRef<{ busy: boolean; endedAt: number }>({ busy: false, endedAt: 0 });
  const savedIndexRef = useRef(savedCarouselIndex);
  savedIndexRef.current = savedCarouselIndex;

  // On arriving at the page: restore the saved carousel position & smoothly resume continuous rotation
  useFocusEffect(
    useCallback(() => {
      setIsNavigatingOut(false);
      if (totalProducts > 0) {
        const clamped = Math.max(0, Math.min(savedIndexRef.current, totalProducts - 1));
        setActiveIndex(clamped);
      }
      if (!queryRef.current.trim()) {
        setIsFocusedZoom(false);
        setIsPaused(false);
      }
      return () => {
        if (navTimerRef.current) clearTimeout(navTimerRef.current);
        if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
      };
    }, [totalProducts])
  );

  // Sync live availability from the backend; while a jar is out of the carousel it waits, so the animation stays smooth.
  useFocusEffect(
    useCallback(() => {
      const refresh = () => {
        newOutOfStockService.fetchLiveProducts().then((res) => {
          if (res.ok && res.products.length > 0) {
            syncLiveProductAvailability(
              res.products.map((p) => ({
                id: p.id,
                isAvailable: p.isAvailable,
                manualOutOfStock: p.manualOutOfStock,
              }))
            );
          }
        });
      };
      if (!showRef.current.busy) {
        refresh();
        return;
      }
      const timer = setTimeout(refresh, 4500);
      return () => clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedCarouselIndex, totalProducts, syncLiveProductAvailability])
  );

  useEffect(() => {
    if (typeof params.query === 'string' && params.query.trim()) {
      setQuery(params.query.trim());
    }
  }, [params.query]);

  // Handle deep links from Home category shortcuts (e.g. /customer/(tabs)/explore?category=Mango)
  useEffect(() => {
    if (!params.category || totalProducts === 0) return;
    const cat = params.category.toLowerCase();
    const matchedIdx = orderedProducts.findIndex((p) => {
      if (cat === 'spicy' || cat === 'chilli') {
        return (
          p.category.toLowerCase().includes('chilli') ||
          p.name.toLowerCase().includes('chilli') ||
          p.spiceLevel === 'Spicy' ||
          p.spiceLevel === 'Extra spicy'
        );
      }
      if (cat === 'special') {
        return (
          p.rating >= 4.7 ||
          p.category.toLowerCase().includes('special') ||
          p.category.toLowerCase().includes('heritage')
        );
      }
      if (cat === 'under ₹200') return p.price < 200;
      return (
        p.category.toLowerCase() === cat ||
        p.category.toLowerCase().includes(cat) ||
        p.name.toLowerCase().includes(cat)
      );
    });
    if (matchedIdx >= 0) {
      setActiveIndex(matchedIdx);
      setSavedCarouselIndex(matchedIdx);
      setIsFocusedZoom(true);
      setIsPaused(true);
    }
  }, [params.category, orderedProducts, totalProducts, setSavedCarouselIndex]);

  const getDisplayName = useCallback(
    (product: CustomerProduct) => translateProductName(product.name, language),
    [language]
  );

  // Live partial, case-insensitive search across all 56 varieties
  const searchResult = useMemo(
    () =>
      searchCarouselProducts(orderedProducts, query, (name) =>
        translateProductName(name, language)
      ),
    [orderedProducts, query, language]
  );

  // When search finds a matching pickle, pause carousel, smoothly center & highlight that jar
  useEffect(() => {
    if (!searchResult.hasQuery) {
      setIsFocusedZoom(false);
      setIsPaused(false);
      return;
    }
    if (searchResult.bestIndex !== null) {
      setIsPaused(true);
      setIsFocusedZoom(true);
      setActiveIndex(searchResult.bestIndex);
      setSavedCarouselIndex(searchResult.bestIndex);
    } else {
      setIsPaused(true);
      setIsFocusedZoom(false);
    }
  }, [searchResult.hasQuery, searchResult.bestIndex, setSavedCarouselIndex]);

  const handleActiveIndexChange = useCallback(
    (idx: number) => {
      setActiveIndex(idx);
      setSavedCarouselIndex(idx);
    },
    [setSavedCarouselIndex]
  );

  // ---- The jar show: the tapped jar leaves the red box, bursts its ingredients and returns (PickleJarSelectionAnimation).
  const isFocusedScreen = useIsFocused();
  const isDark = useIsDark();
  const [jarShow, setJarShow] = useState<JarShow | null>(null);
  const [jarLocked, setJarLocked] = useState(false);
  const [jarOut, setJarOut] = useState(false);
  /** After the show the chosen jar rests in the centre for a moment, then the carousel turns again. */
  const [isResting, setIsResting] = useState(false);
  const [shownJarId, setShownJarId] = useState<string | null>(null);
  const beforeTouchRef = useRef({ paused: false, at: 0 });
  const boxRef = useRef<any>(null);
  const stageRef = useRef<any>(null);
  const layerRef = useRef<any>(null);
  const viewRef = useRef<Rect | null>(null);

  useEffect(() => {
    if (!isResting) return;
    const timer = setTimeout(() => setIsResting(false), JAR_SHOW.rest);
    return () => clearTimeout(timer);
  }, [isResting]);

  const endJarShow = useCallback((completed: boolean) => {
    if (!showRef.current.busy) return;
    showRef.current = { busy: false, endedAt: Date.now() };
    setJarShow(null);
    setJarOut(false);
    setJarLocked(false);
    if (!completed) return;
    // A search (or a stopped carousel) stays stopped; a turning one rests on the chosen jar and turns again.
    if (queryRef.current.trim() || beforeTouchRef.current.paused) {
      setIsPaused(true);
      setIsFocusedZoom(true);
    } else {
      setIsResting(true);
    }
  }, []);

  // Leaving the page ends the show at once, so it can never reappear over another screen.
  useEffect(() => {
    if (!isFocusedScreen) {
      endJarShow(false);
      setIsResting(false);
    }
  }, [isFocusedScreen, endJarShow]);

  const handlePresentJar = useCallback(
    (index: number, readPose: () => JarPose | null): 'show' | 'ignore' | 'plain' => {
      const product = orderedProducts[index];
      if (!product || showRef.current.busy || Date.now() - showRef.current.endedAt < 700) return 'ignore';
      if (prefersReducedMotion() || !viewRef.current) {
        setShownJarId(product.id);
        setActiveIndex(index);
        return 'plain';
      }
      showRef.current.busy = true;
      if (Date.now() - beforeTouchRef.current.at > 1500) beforeTouchRef.current = { paused: false, at: 0 };
      setJarLocked(true);
      setIsResting(false);
      setShownJarId(product.id);
      setActiveIndex(index);
      setSavedCarouselIndex(index);
      void Promise.all([measure(boxRef.current), measure(stageRef.current), measure(layerRef.current)]).then(([box, stage, layer]) => {
        if (!showRef.current.busy) return;
        const pose = readPose();
        if (!box || !stage || !layer || !pose || !viewRef.current) { setTimeout(() => endJarShow(true), 50); return; }
        const local = { ...box, x: box.x - layer.x, y: box.y - layer.y };
        setJarShow({
          product, index, pose, readPose,
          origin: { ...pose, left: stage.x - layer.x + pose.left, top: stage.y - layer.y + pose.top },
          hero: heroPlace(local, viewRef.current, JAR_BASE_WIDTH, JAR_BASE_HEIGHT, pose.scale),
        });
      });
      return 'show';
    },
    [orderedProducts, setSavedCarouselIndex, endJarShow]
  );

  const readShowOrigin = useCallback(async (): Promise<JarOrigin | null> => {
    const [stage, layer] = await Promise.all([measure(stageRef.current), measure(layerRef.current)]);
    const pose = jarShow?.readPose();
    return stage && layer && pose ? { ...pose, left: stage.x - layer.x + pose.left, top: stage.y - layer.y + pose.top } : null;
  }, [jarShow]);
  const liftJar = useCallback(() => setJarOut(true), []);
  const completeJarShow = useCallback(() => endJarShow(true), [endJarShow]);
  const showIngredients = useMemo(() => (jarShow ? getJarIngredients(jarShow.product) : []), [jarShow]);

  const handleUserInteractStart = useCallback(() => {
    beforeTouchRef.current = { paused: pausedRef.current, at: Date.now() };
    setIsResting(false);
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    setIsFocusedZoom(false);
    setIsPaused(false);
  }, []);

  const handleSelectJar = useCallback(
    (index: number) => {
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
      setActiveIndex(index);
      setSavedCarouselIndex(index);
      setIsPaused(true);
      setIsFocusedZoom(true);
    },
    [setSavedCarouselIndex]
  );

  const handleOpenProduct = useCallback(
    (product: CustomerProduct) => {
      if (isNavigatingOut) return;
      const idx = orderedProducts.findIndex((p) => p.id === product.id);
      if (idx >= 0) {
        setActiveIndex(idx);
        setSavedCarouselIndex(idx);
      }
      setIsPaused(true);
      setIsFocusedZoom(true);
      setIsNavigatingOut(true);

      if (navTimerRef.current) clearTimeout(navTimerRef.current);
      // Brief smooth zoom-forward transition before opening the exact Product Details screen
      navTimerRef.current = setTimeout(() => {
        router.push(`/customer/product/${product.id}` as any);
      }, 170);
    },
    [isNavigatingOut, orderedProducts, router, setSavedCarouselIndex]
  );

  const activeProduct = orderedProducts[activeIndex] ?? orderedProducts[0];

  // Once another jar is in the middle, a tap on the shown one plays its show again.
  useEffect(() => {
    if (shownJarId && activeProduct && activeProduct.id !== shownJarId) setShownJarId(null);
  }, [shownJarId, activeProduct]);
  const activeDisplayName = activeProduct ? getDisplayName(activeProduct) : '';
  const isActiveOutOfStock = Boolean(
    activeProduct &&
      (activeProduct.isAvailable === false || activeProduct.manualOutOfStock === true)
  );
  // Sell the default size when it has jars; otherwise the smallest size that does (e.g. only 1 kg jars were pushed).
  const activeSale = activeProduct ? pickPurchasableSize(activeProduct) : null;
  const canPurchaseActive = Boolean(activeProduct && !isActiveOutOfStock && activeSale);
  const isActiveSubscribed = Boolean(
    activeProduct && stockAlertProductIds.includes(activeProduct.id)
  );

  const addButton = useRef<any>(null);
  const addedId = useRef<string | null>(null);
  const { add, added } = useAddToCart();
  const showAdded = added && addedId.current === activeProduct?.id;

  // Same cart action and size/price the product screen uses for the default size.
  const handleAddActiveToCart = useCallback(() => {
    if (!activeProduct || !canPurchaseActive || !activeSale) return;
    // The store decides: when it refuses (no jars left) its own message is shown and nothing claims success.
    if (!add(() => addToCart(activeProduct, activeSale.label, activeSale.cartPrice, 1), addButton, getProductImageSource(activeProduct.image))) return;
    addedId.current = activeProduct.id;
    showToast(`${getDisplayName(activeProduct)} added to cart`);
  }, [activeProduct, activeSale, canPurchaseActive, add, addToCart, showToast, getDisplayName]);

  const handleBuyActiveNow = useCallback(() => {
    if (!activeProduct || !canPurchaseActive || isNavigatingOut || !activeSale) return;
    // Buy Now purchases ONLY this product; the saved cart is neither used nor changed.
    if (!startBuyNow(activeProduct, activeSale.label, activeSale.cartPrice, 1)) return;
    router.push({ pathname: '/customer/checkout', params: { intent: 'buy_now' } });
  }, [activeProduct, activeSale, canPurchaseActive, isNavigatingOut, startBuyNow, router]);

  const handleNotifyActiveProduct = useCallback(async () => {
    if (!activeProduct) return;
    const res = await newOutOfStockService.subscribeNotifyMe(activeProduct);
    if (res.requiresAuth) {
      showToast(res.message);
      router.push('/auth/login');
      return;
    }
    if (res.ok) {
      addStockAlertProductId(activeProduct.id);
    }
    showToast(res.message);
  }, [activeProduct, addStockAlertProductId, router, showToast]);

  const activeDotIndex =
    totalProducts > 0
      ? Math.min(
          PROGRESS_DOT_COUNT - 1,
          Math.floor((activeIndex / totalProducts) * PROGRESS_DOT_COUNT)
        )
      : 0;

  return (
    <NewCustomerThemeCanvas variant="explore">
      {/* Brand Header: MA INTI PACHALLU + Notifications + Live Cart Count (Seamless Emerald Header) */}
      <TopBar showBack showCart />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        bounces={false}
        onLayout={(e) => {
          const { x, y, width: w, height: h } = e.nativeEvent.layout;
          viewRef.current = { x, y, w, h };
        }}
      >
        {/* TOP SECTION — SEAMLESS EMERALD HEADER */}
        <LinearGradient
          colors={EXPLORE_PALETTE.headerGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.emeraldTopZone}
        >
          <View style={styles.headerBlock}>
            <Text style={styles.heroHeading} testID="explore-hero-heading">
              {t('customer.explore.heroHeading', 'Explore Our 56 Pickle Varieties')}
            </Text>
          </View>

          <View style={styles.searchWrap}>
            <SearchBar
              value={query}
              onChangeText={setQuery}
              placeholder={t(
                'customer.explore.searchPlaceholder',
                'Search pickles (e.g. Chicken, Mango, Gongura...)'
              )}
            />

            {searchResult.hasQuery && searchResult.matches.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.matchStrip}
              >
                {searchResult.matches.slice(0, 8).map(({ product, index }) => {
                  const isCurrent = index === activeIndex;
                  return (
                    <Pressable
                      key={product.id}
                      onPress={() => handleSelectJar(index)}
                      style={[
                        styles.matchChip,
                        isCurrent && styles.matchChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.matchChipText,
                          isCurrent && styles.matchChipTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {getDisplayName(product)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>

          {!searchResult.noMatch && (
            <Text style={styles.swipeSubtitle}>
              {t(
                'customer.explore.swipeHint',
                'Swipe to rotate and discover your favorite pickles'
              )}
            </Text>
          )}
        </LinearGradient>

        {/* MIDDLE SECTION — RED PICKLE JAR CAROUSEL STAGE (100% PRESERVED ORIGINAL RED BACKGROUND) */}
        {searchResult.noMatch ? (
          <View
            style={[styles.noMatchCard, WebGlassStyle.elevated(24)]}
            testID="explore-no-products"
          >
            <View style={styles.noMatchIconWrap}>
              <Ionicons name="search-outline" size={28} color={EXPLORE_PALETTE.emerald} />
            </View>
            <Text style={styles.noMatchTitle}>
              {t('customer.explore.noProductsFound', 'No Products Found')}
            </Text>
            <Text style={styles.noMatchDesc}>
              {t(
                'customer.explore.noProductsDesc',
                'No pickle variety matched your search. Try Chicken, Mango, Gongura, Garlic, or Lemon.'
              )}
            </Text>
            <Pressable
              onPress={() => setQuery('')}
              style={({ pressed }) => [
                styles.clearSearchBtn,
                pressed && styles.btnPressed,
              ]}
              testID="explore-clear-search-btn"
            >
              <Text style={styles.clearSearchText}>
                {t('customer.explore.clearSearch', 'Clear search')}
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View ref={boxRef} collapsable={false} style={styles.carouselStageZone} testID="explore-carousel-stage">
              {/* Stage backdrop: the supplied red artwork, cropped to fill (never stretched). */}
              <Image
                source={require('@/assets/newbrand/newCarouselRedBackground.webp')}
                style={styles.carouselStageBgImage}
                contentFit="cover"
                pointerEvents="none"
                accessible={false}
                testID="explore-carousel-background"
              />
              {activeProduct ? (
                <NewWishlistButton key={activeProduct.id} productId={activeProduct.id} productName={activeProduct.name} style={styles.stageHeart} testID="explore-wishlist-btn" size={20} activeColor="#C62828" color="#173B22" />
              ) : null}
              <HangingRopeCarousel
                products={orderedProducts}
                activeIndex={activeIndex}
                isPaused={isPaused || isResting}
                isFocusedZoom={isFocusedZoom || isResting}
                stageRef={stageRef}
                onPresentJar={handlePresentJar}
                locked={jarLocked}
                hiddenProductId={jarOut && jarShow ? jarShow.product.id : null}
                shownProductId={shownJarId}
                getDisplayName={getDisplayName}
                onActiveIndexChange={handleActiveIndexChange}
                onSelectJar={handleSelectJar}
                onOpenProduct={handleOpenProduct}
                onUserInteractStart={handleUserInteractStart}
                previousLabel={t('customer.explore.previousJar', 'Previous pickle')}
                nextLabel={t('customer.explore.nextJar', 'Next pickle')}
              />
            </View>

            {/* SELECTED PICKLE DETAILS & CTA — FROSTED WHITE CARD */}
            {activeProduct && (
              <View
                style={[styles.selectedPanel, WebGlassStyle.elevated(24)]}
                testID="explore-selected-panel"
              >
                <View style={styles.positionRow}>
                  <View style={styles.positionBadge}>
                    <Text style={styles.positionText} testID="explore-position-indicator">
                      {t('customer.explore.positionOf', '{{current}} of {{total}}', {
                        current: activeIndex + 1,
                        total: totalProducts,
                      })}
                    </Text>
                  </View>

                  <View style={styles.ratingRow}>
                    <Ionicons name="star" size={13} color="#075B25" />
                    <Text style={styles.ratingText}>
                      {activeProduct.rating.toFixed(1)} (
                      {t('customer.product.reviewsCount', '{{count}} reviews', {
                        count: activeProduct.reviewsCount,
                      })}
                      )
                    </Text>
                  </View>
                </View>

                <Text
                  style={styles.selectedTitle}
                  numberOfLines={1}
                  testID="explore-selected-name"
                >
                  {activeDisplayName}
                </Text>

                {isActiveOutOfStock && (
                  <View style={styles.outOfStockPill} testID="explore-out-of-stock-badge">
                    <Ionicons name="ban-outline" size={12} color="#FFFFFF" />
                    <Text style={styles.outOfStockPillText}>OUT OF STOCK</Text>
                  </View>
                )}

                <View style={styles.metaRow}>
                  <Text style={styles.metaText}>
                    {translateSpiceLevel(t, activeProduct.spiceLevel)}
                  </Text>
                  <View style={styles.metaDot} />
                  <Text style={styles.metaPrice}>
                    {formatINR(activeSale?.price ?? activeProduct.price)} · {activeSale?.label ?? activeProduct.weightLabel}
                  </Text>
                </View>

                <View style={styles.purchaseRow}>
                  <Pressable
                    ref={addButton}
                    onPress={handleAddActiveToCart}
                    disabled={!canPurchaseActive}
                    testID="explore-add-to-cart-btn"
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canPurchaseActive }}
                    accessibilityLabel={`${t('customer.product.addToCart', 'Add to Cart')} ${activeDisplayName}`}
                    style={({ pressed }) => [
                      styles.addCartBtn,
                      !canPurchaseActive && styles.purchaseBtnDisabled,
                      pressed && styles.btnPressed,
                    ]}
                  >
                    <NewSwapView id={showAdded ? 'added' : 'add'} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name={showAdded ? 'checkmark-circle' : 'cart-outline'} size={16} color={EXPLORE_PALETTE.emerald} />
                      <Text style={styles.addCartText}>{showAdded ? 'Added' : t('customer.product.addToCart', 'Add to Cart')}</Text>
                    </NewSwapView>
                  </Pressable>
                  <Pressable
                    onPress={handleBuyActiveNow}
                    disabled={!canPurchaseActive}
                    testID="explore-buy-now-btn"
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canPurchaseActive }}
                    accessibilityLabel={`${t('customer.product.buyNow', 'Buy Now')} ${activeDisplayName}`}
                    style={({ pressed }) => [
                      styles.buyNowBtn,
                      !canPurchaseActive && styles.purchaseBtnDisabled,
                      pressed && styles.btnPressed,
                    ]}
                  >
                    <Ionicons name="flash" size={15} color="#FFFFFF" />
                    <Text style={styles.buyNowText}>{t('customer.product.buyNow', 'Buy Now')}</Text>
                  </Pressable>
                </View>

                <View style={styles.ctaRow}>
                  {isActiveOutOfStock && (
                    <Pressable
                      onPress={handleNotifyActiveProduct}
                      testID="explore-notify-me-btn"
                      accessibilityRole="button"
                      accessibilityLabel={`Notify me when ${activeDisplayName} is available`}
                      style={({ pressed }) => [
                        styles.notifyMeBtn,
                        isActiveSubscribed && styles.notifyMeBtnSubscribed,
                        pressed && styles.btnPressed,
                      ]}
                    >
                      <Ionicons
                        name={isActiveSubscribed ? 'checkmark-circle' : 'notifications-outline'}
                        size={16}
                        color={isActiveSubscribed ? EXPLORE_PALETTE.emerald : EXPLORE_PALETTE.white}
                      />
                      <Text
                        style={[
                          styles.notifyMeText,
                          isActiveSubscribed && styles.notifyMeTextSubscribed,
                        ]}
                      >
                        {isActiveSubscribed ? 'SUBSCRIBED' : 'NOTIFY ME'}
                      </Text>
                    </Pressable>
                  )}

                  <Pressable
                    onPress={() => handleOpenProduct(activeProduct)}
                    testID="explore-view-details-btn"
                    accessibilityRole="button"
                    accessibilityLabel={`${t('customer.explore.viewDetails', 'View Details')} ${activeDisplayName}`}
                    style={({ pressed }) => [
                      styles.viewDetailsBtn,
                      pressed && styles.btnPressed,
                    ]}
                  >
                    <Text style={styles.viewDetailsText}>
                      {t('customer.explore.viewDetails', 'View Details')}
                    </Text>
                    <Ionicons name="arrow-forward" size={16} color={EXPLORE_PALETTE.white} />
                  </Pressable>

                  {isPaused && !query.trim() && (
                    <Pressable
                      onPress={() => {
                        setIsFocusedZoom(false);
                        setIsPaused(false);
                      }}
                      testID="explore-resume-btn"
                      accessibilityRole="button"
                      accessibilityLabel={t(
                        'customer.explore.resumeRotation',
                        'Resume'
                      )}
                      style={({ pressed }) => [
                        styles.resumeBtn,
                        pressed && styles.btnPressed,
                      ]}
                    >
                      <Ionicons name="play" size={14} color={EXPLORE_PALETTE.emerald} />
                    </Pressable>
                  )}
                </View>

                <View style={styles.footerHintRow}>
                  <Ionicons
                    name="hand-left-outline"
                    size={13}
                    color={EXPLORE_PALETTE.textMuted}
                  />
                  <Text style={styles.footerHintText}>
                    {t(
                      'customer.explore.swipeFooterHint',
                      'Swipe Left / Right to Explore All 56 Pickles'
                    )}
                  </Text>
                </View>

                <View style={styles.dotsRow}>
                  {Array.from({ length: PROGRESS_DOT_COUNT }).map((_, i) => (
                    <View
                      key={`dot-${i}`}
                      style={[
                        styles.progressDot,
                        softColour(),
                        i === activeDotIndex && styles.progressDotActive,
                      ]}
                    />
                  ))}
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Over the whole page and outside the red box's clipping; takes no touches and is empty unless a jar is out. */}
      <View ref={layerRef} collapsable={false} style={StyleSheet.absoluteFill} pointerEvents="none" testID="explore-jar-layer">
        {jarShow ? (
          <PickleJarSelectionAnimation
            key={`${jarShow.product.id}-${jarShow.index}`}
            productId={jarShow.product.id}
            productName={jarShow.product.name}
            jar={
              <HangingPickleJar
                product={jarShow.product}
                displayName={getDisplayName(jarShow.product)}
                positionNumber={jarShow.index + 1}
                totalCount={totalProducts}
                isCenter={jarShow.pose.isCenter}
                isHighlighted={jarShow.pose.isHighlighted}
                onPress={noop}
              />
            }
            jarWidth={JAR_BASE_WIDTH}
            jarHeight={JAR_BASE_HEIGHT}
            origin={jarShow.origin}
            hero={jarShow.hero}
            ingredients={showIngredients}
            dark={isDark}
            visible={jarOut}
            onReady={liftJar}
            readOrigin={readShowOrigin}
            onComplete={completeJarShow}
          />
        ) : null}
      </View>
    </NewCustomerThemeCanvas>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 136,
    flexGrow: 1,
  },
  emeraldTopZone: {
    backgroundColor: '#FFFFFF',
    paddingBottom: 18,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    borderBottomWidth: 1,
    borderBottomColor: '#BFE3B2',
  },
  headerBlock: {
    paddingHorizontal: 22,
    paddingTop: 10,
    alignItems: 'center',
  },
  heroHeading: {
    fontFamily: Fonts.serif,
    fontSize: 25,
    lineHeight: 30,
    textAlign: 'center',
    color: '#173B22',
    letterSpacing: 0.2,
  },
  searchWrap: {
    paddingHorizontal: 18,
    marginTop: 6,
  },
  matchStrip: {
    gap: 8,
    paddingBottom: 4,
    paddingTop: 4,
  },
  matchChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D5EBCB',
  },
  matchChipActive: {
    backgroundColor: '#F1FBEA',
    borderColor: '#087B2E',
  },
  matchChipText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 11,
    color: '#173B22',
    maxWidth: 140,
  },
  matchChipTextActive: {
    fontFamily: Fonts.sansBold,
    color: '#075B25',
  },
  swipeSubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: '#4F6A57',
    textAlign: 'center',
    paddingHorizontal: 28,
    marginTop: 2,
  },
  stageHeart: { position: 'absolute', top: 10, right: 10, zIndex: 20, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#BFE3B2' },
  carouselStageZone: {
    marginHorizontal: 14,
    marginTop: 12,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BFE3B2',
    paddingVertical: 8,
    overflow: 'hidden',
    position: 'relative',
    ...Shadows.card,
  },
  carouselStageBgImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  selectedPanel: {
    marginHorizontal: 14,
    marginTop: 12,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(234, 234, 234, 0.92)',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 18,
    overflow: 'hidden',
    position: 'relative',
  },
  positionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 4,
  },
  positionBadge: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    backgroundColor: '#F1FBEA',
    borderWidth: 1,
    borderColor: '#BFE3B2',
  },
  positionText: {
    fontFamily: Fonts.sansBold,
    fontSize: 11,
    color: '#075B25',
    letterSpacing: 0.3,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
    color: EXPLORE_PALETTE.textMuted,
  },
  selectedTitle: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    lineHeight: 29,
    color: EXPLORE_PALETTE.darkText,
    textAlign: 'center',
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 4,
    marginBottom: 14,
  },
  metaText: {
    fontFamily: Fonts.sansBold,
    fontSize: 12,
    color: '#075B25',
  },
  metaDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D5EBCB',
  },
  metaPrice: {
    fontFamily: Fonts.sansBold,
    fontSize: 13,
    color: EXPLORE_PALETTE.darkText,
  },
  outOfStockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    backgroundColor: '#087B2E',
    borderWidth: 1,
    borderColor: '#BFE3B2',
  },
  outOfStockPillText: {
    fontFamily: Fonts.sansBold,
    fontSize: 10.5,
    letterSpacing: 0.7,
    color: '#FFFFFF',
  },
  purchaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
    width: '100%',
  },
  addCartBtn: {
    flex: 1,
    height: 44,
    borderRadius: Radii.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#087B2E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addCartText: {
    fontFamily: Fonts.sansBold,
    fontSize: 13,
    color: '#087B2E',
  },
  buyNowBtn: {
    flex: 1,
    height: 44,
    borderRadius: Radii.pill,
    backgroundColor: '#087B2E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    ...Shadows.card,
  },
  buyNowText: {
    fontFamily: Fonts.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  purchaseBtnDisabled: {
    opacity: 0.45,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 12,
  },
  notifyMeBtn: {
    height: 44,
    borderRadius: Radii.pill,
    backgroundColor: '#087B2E',
    borderWidth: 1,
    borderColor: '#BFE3B2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 18,
  },
  notifyMeBtnSubscribed: {
    backgroundColor: '#F1FBEA',
    borderColor: '#BFE3B2',
  },
  notifyMeText: {
    fontFamily: Fonts.sansBold,
    fontSize: 13,
    letterSpacing: 0.4,
    color: '#FFFFFF',
  },
  notifyMeTextSubscribed: {
    color: '#075B25',
  },
  viewDetailsBtn: {
    minWidth: 196,
    height: 44,
    borderRadius: Radii.pill,
    backgroundColor: EXPLORE_PALETTE.emerald,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 24,
    ...Shadows.card,
  },
  viewDetailsText: {
    fontFamily: Fonts.sansBold,
    fontSize: 14,
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  resumeBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#F1FBEA',
    borderWidth: 1,
    borderColor: '#BFE3B2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPressed: {
    transform: [{ scale: 0.96 }],
    opacity: 0.9,
  },
  footerHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
  },
  footerHintText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    color: EXPLORE_PALETTE.textMuted,
    textAlign: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
  },
  progressDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D5EBCB',
  },
  progressDotActive: {
    width: 18,
    borderRadius: 3,
    backgroundColor: EXPLORE_PALETTE.emerald,
  },
  noMatchCard: {
    marginHorizontal: 18,
    marginTop: 22,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#D5EBCB',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingVertical: 30,
    paddingHorizontal: 22,
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  noMatchIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#F1FBEA',
    borderWidth: 1,
    borderColor: '#BFE3B2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  noMatchTitle: {
    fontFamily: Fonts.serif,
    fontSize: 21,
    color: EXPLORE_PALETTE.darkText,
    textAlign: 'center',
  },
  noMatchDesc: {
    fontFamily: Fonts.sans,
    fontSize: 12.5,
    lineHeight: 19,
    color: EXPLORE_PALETTE.textMuted,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 18,
  },
  clearSearchBtn: {
    paddingHorizontal: 22,
    height: 40,
    borderRadius: Radii.pill,
    backgroundColor: EXPLORE_PALETTE.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearSearchText: {
    fontFamily: Fonts.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
});
