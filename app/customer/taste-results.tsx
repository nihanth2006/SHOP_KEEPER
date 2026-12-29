import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from '@/theme/newThemedReactNative';
import NewAddToCartButton from '@/components/motion/newAddToCartButton';
import { NewWishlistButton } from '@/components/motion/newFlyHeart';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  CustomerThemePalette,
  NewCustomerThemeCanvas,
} from '@/components/common/newCustomerThemeCanvas';
import { Button } from '@/components/common/Button';
import { TopBar } from '@/components/common/TopBar';
import { Burgundy, Fonts, Radii, WebGlassStyle } from '@/constants/theme';
import { getProductImageSourceFor } from '@/data/mock/images';
import { customerSupabaseRepository } from '@/data/repositories/customerSupabaseRepository';
import {
  rankTasteProducts,
  TasteRecommendation,
  TasteRecommendationResults,
} from '@/services/tasteMatcher';
import { isSizeSoldOut } from '@/services/newSizeStockRules';
import { CustomerProduct } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { useScreenBack } from '@/components/navigation/newHeaderBackButton';

/** The front label photo bundled for this product id (falls back to the catalogue image). */
function RecommendationImage({ product }: { product: CustomerProduct }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={[styles.imageFrame, failed && styles.imagePlaceholder]}>
      {failed ? (
        <Ionicons name="image-outline" size={26} color={Burgundy.goldLight} />
      ) : (
        <Image
          source={getProductImageSourceFor(product)}
          style={styles.image}
          // The card photos are wide with the jar centred, so "cover" trims only the backdrop at the sides.
          resizeMode="cover"
          onError={() => setFailed(true)}
          accessibilityLabel={`${product.name} jar, front label`}
        />
      )}
    </View>
  );
}

function RecommendationCard({
  recommendation,
  onBuyNow,
  onDetails,
}: {
  recommendation: TasteRecommendation;
  onBuyNow: (recommendation: TasteRecommendation) => void;
  onDetails: (id: string) => void;
}) {
  const addToCart = useAppStore((state) => state.addToCart);
  const [chosen, setChosen] = useState<string | null>(null);
  const { product, tier, matched, differences, matchPercentage, isAvailable, sizes, attributes } = recommendation;
  const size = sizes.find((s) => s.label === chosen) ?? recommendation.selectedSize;
  const soldOut = !isAvailable || isSizeSoldOut(product.sizeStockMap, size.label);

  return (
    <View
      style={[styles.card, tier === 'good' && styles.cardGood, tier === 'strong' && styles.cardStrong]}
      testID={`taste-card-${tier}-${product.id}`}
    >
      <View style={styles.cardTop}>
        <View>
          <RecommendationImage product={product} />
          <NewWishlistButton productId={product.id} productName={product.name} style={styles.cardHeart} testID={`taste-wishlist-${product.id}`} size={15} activeColor="#C62828" color="#173B22" />
        </View>
        <View style={styles.productCopy}>
          <Text style={styles.productName} numberOfLines={2}>{product.name}</Text>
          <Text style={styles.category}>
            {product.category}
            {attributes.nonVegetarian ? ' · Non-vegetarian' : ''}
          </Text>
          <View style={styles.badgeRow}>
            <View style={[styles.matchBadge, tier !== 'normal' && styles.matchBadgeGold]}>
              <Ionicons name="sparkles" size={11} color={tier !== 'normal' ? '#C9A227' : '#173B22'} />
              <Text style={styles.matchText}>{matchPercentage}% match</Text>
            </View>
            <View style={styles.stockBadge}>
              <Text style={styles.stockBadgeText}>{soldOut ? 'Out of stock' : 'In stock'}</Text>
            </View>
          </View>
          <Text style={styles.price}>₹{size.price} · {size.label}</Text>
        </View>
      </View>

      <View style={styles.sizeRow}>
        {sizes.map((s) => {
          const gone = isSizeSoldOut(product.sizeStockMap, s.label);
          const selected = s.label === size.label;
          return (
            <Pressable
              key={s.label}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: gone }}
              disabled={gone}
              onPress={() => setChosen(s.label)}
              style={[styles.sizeChip, selected && styles.sizeChipSelected, gone && styles.sizeChipGone]}
            >
              <Text style={styles.sizeChipText}>{s.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.reasons}>
        {matched.length > 0 ? `Matches: ${matched.join(' · ')}` : 'None of your five preferences match'}
      </Text>
      {differences.length > 0 && <Text style={styles.differences}>Differs: {differences.join(' · ')}</Text>}

      <View style={styles.actions}>
        <View style={styles.actionButton}>
          <NewAddToCartButton
            title={soldOut ? 'Out of stock' : 'Add to Cart'}
            disabled={soldOut}
            image={getProductImageSourceFor(product)}
            onAdd={() => addToCart(product, size.label, size.price)}
          />
        </View>
        <View style={styles.actionButton}>
          <Button
            title="Buy Now"
            variant="secondary"
            compact
            disabled={soldOut}
            onPress={() => onBuyNow({ ...recommendation, selectedSize: size, isAvailable: !soldOut })}
          />
        </View>
        <Pressable accessibilityRole="button" style={styles.detailsButton} onPress={() => onDetails(product.id)}>
          <Text style={styles.detailsText}>Details</Text>
          <Ionicons name="chevron-forward" size={14} color="#173B22" />
        </Pressable>
      </View>
    </View>
  );
}

export default function CustomerTasteResultsScreen() {
  const router = useRouter();
  const tasteProfile = useAppStore((state) => state.tasteProfile);
  const startBuyNow = useAppStore((state) => state.startBuyNow);
  const [results, setResults] = useState<TasteRecommendationResults | null>(null);
  const [schemaWarning, setSchemaWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadRecommendations = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setSchemaWarning(null);
    const response = await customerSupabaseRepository.fetchTasteMatcherProducts();
    if (!mountedRef.current) return;

    if (response.error || !response.products) {
      setLoadError(response.error ?? 'Unable to load pickle recommendations.');
      setResults(null);
      setLoading(false);
      return;
    }

    setSchemaWarning(response.schemaWarning ?? null);
    try {
      setResults(rankTasteProducts(response.products, tasteProfile));
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Unable to analyse your taste preferences right now.'
      );
      setResults(null);
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [tasteProfile]);

  useEffect(() => {
    void loadRecommendations();
  }, [loadRecommendations]);

  const { goBack: handleEditPreferences } = useScreenBack();

  const handleBuyNow = (recommendation: TasteRecommendation) => {
    if (!recommendation.isAvailable) return;
    // Buy Now purchases ONLY this product; the saved cart is neither used nor changed.
    if (!startBuyNow(recommendation.product, recommendation.selectedSize.label, recommendation.selectedSize.price, 1)) return;
    router.push({ pathname: '/customer/checkout', params: { intent: 'buy_now' } });
  };

  const hasRecommendations = Boolean(results && results.recommendations.length > 0);
  const noEligibleExplanation =
    results && results.consideredCount === 0
      ? 'No active pickle products are currently available in the catalogue. Please try again shortly.'
      : results && results.excludedReasons.garlicExcluded + results.excludedReasons.unverifiableGarlic > 0
        ? 'No pickles met your current No garlic / Jain filter. Try updating your preferences to see more options.'
        : 'No eligible pickle products matched your current preferences. Try editing your preferences to explore more pickles.';

  return (
    <NewCustomerThemeCanvas variant="taste" style={styles.root}>
      <TopBar title="Your taste matches" showBack />
      {loading ? (
        <View style={styles.center}>
          <View style={styles.stateCard}>
            <ActivityIndicator size="large" color={Burgundy.goldLight} />
            <Text style={styles.loadingText}>Finding pickles that match your taste...</Text>
          </View>
        </View>
      ) : loadError ? (
        <View style={styles.center}>
          <View style={styles.stateCard}>
            <Ionicons name="alert-circle-outline" size={34} color={Burgundy.redText} />
            <Text style={styles.errorTitle}>Recommendations unavailable</Text>
            <Text style={styles.errorText}>{loadError}</Text>
            <View style={styles.centerActions}>
              <Button title="Retry" fullWidth onPress={() => void loadRecommendations()} />
              <Button
                title="Edit my preferences"
                variant="secondary"
                fullWidth
                onPress={handleEditPreferences}
              />
            </View>
          </View>
        </View>
      ) : !hasRecommendations ? (
        <View style={styles.center}>
          <View style={styles.stateCard}>
            <Ionicons name="search-outline" size={34} color={Burgundy.goldLight} />
            <Text style={styles.errorTitle}>No matching pickles found</Text>
            <Text style={styles.errorText}>{noEligibleExplanation}</Text>
            <View style={styles.centerActions}>
              <Button title="Edit my preferences" fullWidth onPress={handleEditPreferences} />
              <Button
                title="Retry"
                variant="secondary"
                fullWidth
                onPress={() => void loadRecommendations()}
              />
            </View>
          </View>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.headerBar}>
            <View style={styles.headerCopy}>
              <Text style={styles.heading}>Made for your taste</Text>
              <Text style={styles.countText}>
                {results?.eligibleCount}{' '}
                {results?.eligibleCount === 1 ? 'pickle' : 'pickles'} ranked for you
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={handleEditPreferences}
              style={styles.editChip}
            >
              <Ionicons name="options-outline" size={14} color={CustomerThemePalette.ink} />
              <Text style={styles.editChipText}>Edit</Text>
            </Pressable>
          </View>

          {results && results.excludedCount > 0 && (
            <View style={styles.slimNoticeNeutral}>
              <Ionicons name="leaf-outline" size={15} color={CustomerThemePalette.inkMuted} />
              <Text style={styles.slimNoticeNeutralText}>
                {results.consideredCount} pickles checked.
                {results.excludedReasons.garlicExcluded > 0 ? ` ${results.excludedReasons.garlicExcluded} with garlic left out.` : ''}
                {results.excludedReasons.unverifiableGarlic > 0 ? ` ${results.excludedReasons.unverifiableGarlic} left out because garlic is not confirmed.` : ''}
                {results.excludedReasons.missingPrice > 0 ? ` ${results.excludedReasons.missingPrice} left out without a price.` : ''}
              </Text>
            </View>
          )}

          {results?.recommendations.map((recommendation) => (
            <RecommendationCard
              key={recommendation.product.id}
              recommendation={recommendation}
              onBuyNow={handleBuyNow}
              onDetails={(id) => router.push({ pathname: '/customer/product/[id]', params: { id } })}
            />
          ))}

          {(schemaWarning || results?.recommendations.some((r) => !r.attributes.verified)) && (
            <Text style={styles.footerNote}>
              {schemaWarning ? `${schemaWarning} ` : ''}
              Scores come from catalogue heat and tang labels and listed ingredients, not yet verified by the maker.
              Check the label for allergies and dietary needs.
            </Text>
          )}
        </ScrollView>
      )}
    </NewCustomerThemeCanvas>
  );
}

const styles = StyleSheet.create({
  cardHeart: { position: 'absolute', top: 4, right: 4, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  root: { flex: 1 },
  scroll: { padding: 14, paddingBottom: 32 },
  center: {
    flex: 1,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderWidth: 1,
    borderColor: CustomerThemePalette.warmBorder,
    borderRadius: Radii.xl,
    paddingHorizontal: 22,
    paddingVertical: 26,
    alignItems: 'center',
    gap: 12,
    ...WebGlassStyle.elevated(Radii.xl),
  },
  centerActions: {
    gap: 10,
    width: '100%',
    marginTop: 4,
  },
  loadingText: { fontFamily: Fonts.sans, fontSize: 13, color: CustomerThemePalette.inkMuted, textAlign: 'center' },
  errorTitle: { fontFamily: Fonts.serif, fontSize: 22, color: CustomerThemePalette.ink, textAlign: 'center' },
  errorText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: CustomerThemePalette.inkMuted,
    textAlign: 'center',
    marginBottom: 8,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderWidth: 1,
    borderColor: CustomerThemePalette.warmBorder,
    borderRadius: Radii.lg,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 8,
    ...WebGlassStyle.card(Radii.lg),
  },
  headerCopy: { flex: 1 },
  heading: { fontFamily: Fonts.serif, fontSize: 20, lineHeight: 24, color: CustomerThemePalette.ink },
  countText: {
    marginTop: 2,
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: CustomerThemePalette.inkMuted,
  },
  editChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: CustomerThemePalette.warmBorder,
    backgroundColor: '#F1FBEA',
  },
  editChipText: {
    fontFamily: Fonts.sansBold,
    fontSize: 11.5,
    color: CustomerThemePalette.ink,
  },
  slimNoticeNeutral: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: CustomerThemePalette.warmBorder,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    paddingHorizontal: 11,
    paddingVertical: 7,
    marginBottom: 10,
  },
  slimNoticeNeutralText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 11.5,
    color: CustomerThemePalette.inkMuted,
  },
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderWidth: 1,
    borderColor: CustomerThemePalette.warmBorder,
    borderRadius: Radii.xl,
    padding: 12,
    marginBottom: 10,
    ...WebGlassStyle.card(Radii.xl),
  },
  // Gold highlight by match score (TASTE_HIGHLIGHT_THRESHOLDS). Same size and corners as a normal card.
  cardGood: {
    borderColor: 'rgba(212, 175, 55, 0.55)',
    boxShadow: '0px 0px 10px 0px rgba(212, 175, 55, 0.38)',
  },
  cardStrong: {
    borderColor: '#D4AF37',
    borderWidth: 1.5,
    boxShadow: '0px 0px 18px 2px rgba(212, 175, 55, 0.62)',
  },
  matchBadgeGold: { borderColor: '#D4AF37' },
  sizeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  sizeChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: CustomerThemePalette.warmBorder,
  },
  sizeChipSelected: { borderColor: '#087B2E', borderWidth: 1.5, backgroundColor: '#F1FBEA' },
  sizeChipGone: { opacity: 0.4 },
  sizeChipText: { fontFamily: Fonts.sansBold, fontSize: 11, color: CustomerThemePalette.ink },
  differences: { marginTop: 3, fontFamily: Fonts.sans, fontSize: 10.5, lineHeight: 15, color: CustomerThemePalette.inkMuted },
  cardTop: { flexDirection: 'row', gap: 12 },
  imageFrame: {
    width: 82,
    height: 94,
    borderRadius: Radii.md,
    backgroundColor: '#F1FBEA',
    borderWidth: 1,
    borderColor: 'rgba(191, 227, 178, 0.35)',
    overflow: 'hidden',
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: { width: '100%', height: '100%' },
  productCopy: { flex: 1, justifyContent: 'center' },
  productName: { fontFamily: Fonts.serif, fontSize: 17, lineHeight: 21, color: CustomerThemePalette.ink },
  category: { marginTop: 2, fontFamily: Fonts.sans, fontSize: 11, color: CustomerThemePalette.inkMuted },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  matchBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: '#F1FBEA',
    borderWidth: 1,
    borderColor: '#BFE3B2',
    borderRadius: Radii.pill,
  },
  matchText: { fontFamily: Fonts.sansBold, fontSize: 10.5, color: '#173B22' },
  stockBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    backgroundColor: '#F1FBEA',
    borderWidth: 1,
    borderColor: '#BFE3B2',
  },
  stockBadgeText: { fontFamily: Fonts.sansBold, fontSize: 10, color: '#075B25' },
  price: { marginTop: 6, fontFamily: Fonts.sansBold, fontSize: 14, color: CustomerThemePalette.ink },
  reasons: {
    marginTop: 9,
    fontFamily: Fonts.sans,
    fontSize: 11.5,
    lineHeight: 16,
    color: CustomerThemePalette.inkMuted,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  actionButton: { flex: 1 },
  detailsButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 6,
  },
  detailsText: { fontFamily: Fonts.sansBold, fontSize: 11.5, color: '#173B22' },
  footerNote: {
    marginTop: 6,
    fontFamily: Fonts.sans,
    fontSize: 10.5,
    lineHeight: 15,
    color: CustomerThemePalette.inkMuted,
    textAlign: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radii.md,
  },
});
