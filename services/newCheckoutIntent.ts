// Purchase intents for the customer checkout. "Buy Now" and "Cart checkout" are two separate intents:
//  - cart    : checkout everything currently in the saved cart (existing multi-item flow).
//  - buy_now : checkout ONLY the one product the customer tapped Buy Now on. The saved cart is never read, changed or cleared.
// The intent travels in the route (?intent=buy_now) so a stale Buy Now selection can never leak into a normal cart checkout.
import type { CartItem } from '@/types';

export type CheckoutIntent = 'cart' | 'buy_now';
export const BUY_NOW_INTENT: CheckoutIntent = 'buy_now';

/** Only the exact value "buy_now" selects Buy Now; anything else (missing, array, unknown) is a normal cart checkout. */
export function parseCheckoutIntent(param: string | string[] | undefined | null): CheckoutIntent {
  const v = Array.isArray(param) ? param[0] : param;
  return v === BUY_NOW_INTENT ? 'buy_now' : 'cart';
}

/** The lines this checkout will purchase. Buy Now never falls back to the cart. */
export function resolveCheckoutItems(intent: CheckoutIntent, cart: CartItem[], buyNowItem: CartItem | null): CartItem[] {
  if (intent === 'buy_now') return buyNowItem ? [buyNowItem] : [];
  return cart;
}

export interface BuyNowInput {
  productId: string;
  name: string;
  maker: string;
  image: string;
  sizeLabel: string;
  unitPrice: number;
  quantity: number;
}

export function buildBuyNowItem(i: BuyNowInput): CartItem {
  return {
    productId: i.productId,
    name: i.name,
    maker: i.maker,
    image: i.image,
    sizeLabel: i.sizeLabel,
    unitPrice: i.unitPrice,
    quantity: Math.max(1, Math.round(Number(i.quantity) || 1)),
  };
}

/** Quantity change for the Buy Now line only; never goes below 1 (cancel instead of removing). */
export function changeBuyNowQuantity(item: CartItem, delta: number): CartItem {
  return { ...item, quantity: Math.max(1, item.quantity + Math.round(delta)) };
}

/**
 * The database consumes any saved cart line that matches a purchased product + size after an order is placed/paid.
 * For a Buy Now purchase the saved cart must stay exactly as it was, so these are the saved lines that have to be put back.
 */
export function cartLinesToRestoreAfterBuyNow(cart: CartItem[], purchased: CartItem | null): CartItem[] {
  if (!purchased) return [];
  return cart.filter((l) => l.productId === purchased.productId && l.sizeLabel === purchased.sizeLabel);
}
