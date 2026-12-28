/**
 * Pure rules behind the shared header Back button (components/common/ScreenHeader).
 *
 * 1. If the current stack has a real previous screen, go back to it (its state is preserved).
 * 2. Otherwise (deep link, browser refresh, notification, replaced route) open the screen's logical parent.
 * 3. A signed-in user is never sent to login, registration, onboarding or another role's dashboard.
 */
import {
  MANUFACTURER_VERIFICATION_ROUTE,
  SUPPLIER_VERIFICATION_ROUTE,
  homeRouteForRoles,
  isApprovedVerificationStatus,
} from '@/services/newVerificationStatusRules';

export type BackSection = 'customer' | 'supplier' | 'manufacturer' | 'shop_owner';

export interface BackAccount {
  isAuthenticated: boolean;
  /** Role the account is currently using. */
  role?: string | null;
  isAdmin?: boolean;
  supplierStatus?: string | null;
  manufacturerStatus?: string | null;
}

/** The slice of a React Navigation state the rules need, ordered from the current screen's navigator outwards. */
export interface NavLevel {
  type?: string;
  index: number;
  routes: ReadonlyArray<{ name: string }>;
  history?: ReadonlyArray<unknown>;
}

/** 'back' names the navigator level that has the previous screen (0 = the current screen's own navigator). */
export type BackDecision = { action: 'back'; level: number } | { action: 'navigate'; href: string };

const LOGIN = '/auth/login';

const SECTION_HOME: Record<BackSection, string> = {
  customer: '/customer/(tabs)',
  supplier: '/supplier/(tabs)',
  manufacturer: '/manufacturer/(tabs)',
  shop_owner: '/shop-owner/(tabs)',
};

const SECTION_PREFIX: ReadonlyArray<[string, BackSection]> = [
  ['/customer', 'customer'],
  ['/supplier', 'supplier'],
  ['/manufacturer', 'manufacturer'],
  ['/shop-owner', 'shop_owner'],
];

const childrenOf = (parent: string, ...screens: string[]): Array<[string, string]> => screens.map((s) => [s, parent]);

/**
 * Logical parent of every inner screen that does not sit directly under its role's home. Screens that are not listed
 * fall back to the role home. A key also covers its dynamic children ("/customer/order" covers "/customer/order/123").
 */
export const SCREEN_PARENTS: Readonly<Record<string, string>> = Object.fromEntries([
  // Customer
  ...childrenOf('/customer/(tabs)/explore', '/customer/product', '/customer/cart'),
  ...childrenOf('/customer/(tabs)', '/customer/newComboOffers'),
  ...childrenOf('/customer/newComboOffers', '/customer/newComboDetail'),
  ...childrenOf('/customer/cart', '/customer/checkout', '/customer/payment'),
  ...childrenOf('/customer/(tabs)/taste', '/customer/taste-results'),
  ...childrenOf(
    '/customer/orders',
    '/customer/order', '/customer/tracking', '/customer/returns', '/customer/taste-feedback',
    '/customer/newPaymentSuccess', '/customer/order-confirmation', '/customer/newOrderReceipt',
  ),
  ...childrenOf(
    '/customer/(tabs)/profile',
    '/customer/orders', '/customer/addresses', '/customer/settings', '/customer/support', '/customer/wishlist',
    '/customer/newStockNotifications',
  ),
  ...childrenOf('/customer/support', '/customer/complaints'),

  // Supplier
  ...childrenOf('/supplier/(tabs)/orders', '/supplier/order', '/supplier/newSupplierOrderDetail'),
  ...childrenOf('/supplier/(tabs)/deliveries', '/supplier/dispatch', '/supplier/newDeliveryDetails', '/supplier/newManageDelivery'),
  ...childrenOf('/supplier/newSupplierChatInbox', '/supplier/newDirectManufacturerChat'),
  ...childrenOf('/supplier/newIncomingRequests', '/supplier/newIncomingRequestDetails'),
  ...childrenOf('/supplier/quotations', '/supplier/quotation'),
  ...childrenOf('/supplier/quality', '/supplier/quality-certificates'),
  ...childrenOf('/supplier/newGodowns', '/supplier/newGodownDetail'),
  ...childrenOf('/supplier/newSupplierHubDashboard', '/supplier/newAddIngredient', '/supplier/publish-raw-material'),
  ...childrenOf(
    '/supplier/(tabs)/more',
    '/supplier/analytics', '/supplier/invoices', '/supplier/newSupplierInvoices', '/supplier/newFpoProfile',
    '/supplier/newSupplierProfile', '/supplier/profile', '/supplier/newSupplierSettings', '/supplier/newSupplierAuditLogs',
    '/supplier/newSupplierQuality', '/supplier/quality', '/supplier/newSupplierQuotations', '/supplier/quotations',
    '/supplier/newVerificationStatus', '/supplier/newGodowns',
  ),

  // Manufacturer
  ...childrenOf(
    '/manufacturer/(tabs)/newManufacturerSections',
    '/manufacturer/newSupplierHub', '/manufacturer/newDeliveries', '/manufacturer/newMaterialReceiving',
    '/manufacturer/newRawMaterialInventory', '/manufacturer/newRecipeTemplates', '/manufacturer/newRecipeManagement',
    '/manufacturer/newProductionManagement', '/manufacturer/newPreservationManagement', '/manufacturer/newJarPackaging',
    '/manufacturer/newQualityFinishedStock', '/manufacturer/newMakeAvailable', '/manufacturer/newManufacturerReports', '/manufacturer/newHistory',
    '/manufacturer/newMrpPlanner', '/manufacturer/newMonthlySalesPlanner', '/manufacturer/newPurchaseOrders',
    '/manufacturer/newOpenRequests', '/manufacturer/newVerifiedBatches', '/manufacturer/newCustomerExploreStock',
  ),
  ...childrenOf('/manufacturer/newSupplierHub', '/manufacturer/newMyIngredientRequests', '/manufacturer/newSupplierIngredientDetails'),
  ...childrenOf('/manufacturer/newOpenRequests', '/manufacturer/newOpenRequestDetails', '/manufacturer/newCreateOpenRequest'),
  ...childrenOf('/manufacturer/newPurchaseOrders', '/manufacturer/newPurchaseOrderDetails'),
  ...childrenOf('/manufacturer/newDeliveries', '/manufacturer/newDeliveryDetails'),
  ...childrenOf('/manufacturer/newRecipeManagement', '/manufacturer/newRecipeDetails', '/manufacturer/newRecipeForm'),
  ...childrenOf('/manufacturer/newRecipeTemplates', '/manufacturer/newRecipeTemplateDetails'),
  ...childrenOf('/manufacturer/newProductionManagement', '/manufacturer/newStartProduction'),
  ...childrenOf('/manufacturer/newVerifiedBatches', '/manufacturer/newBatchDetails'),
  ...childrenOf('/manufacturer/(tabs)/newInventory', '/manufacturer/newOpeningStock'),
  ...childrenOf('/manufacturer/(tabs)/newBusinessChat', '/manufacturer/newManufacturerChatInbox', '/manufacturer/newManufacturerChatConversation'),
  ...childrenOf('/manufacturer/newShopRequests', '/manufacturer/newShopChatConversation', '/manufacturer/newShopOrderFulfilment'),
  ...childrenOf('/manufacturer/newCustomerOrders', '/manufacturer/newCustomerOrderDetails'),
  ...childrenOf('/manufacturer/newCustomerHomeManagement', '/manufacturer/newOutStockManagement'),
  ...childrenOf('/manufacturer/newPricePublish', '/manufacturer/newProductCostInputs'),
  ...childrenOf('/manufacturer/newCustomerExploreStock', '/manufacturer/newProductPricing'),
  ...childrenOf('/manufacturer/newShopOutletStock', '/manufacturer/newPacketCalculator'),
  ...childrenOf(
    '/manufacturer/newPickleOutletSales',
    '/manufacturer/newIncomingShopRequests', '/manufacturer/newLeftoverStock', '/manufacturer/newOutletAnalytics',
    '/manufacturer/newOutletDispatch', '/manufacturer/newOutletInvoices', '/manufacturer/newOutletOffers',
    '/manufacturer/newOutletOrders', '/manufacturer/newRegisteredShops',
  ),
  ...childrenOf(
    '/manufacturer/(tabs)/more',
    '/manufacturer/profile', '/manufacturer/settings', '/manufacturer/complaints', '/manufacturer/newReturnRequests', '/manufacturer/demand-forecasting',
    '/manufacturer/newComboOffers',
    '/manufacturer/tools/cost-simulator', '/manufacturer/tools/notebook-digitization', '/manufacturer/notebook-digitization',
    '/manufacturer/newSalesVerification', '/manufacturer/newPricePublish', '/manufacturer/newProcurementRecords',
    '/manufacturer/newSupplierPayments', '/manufacturer/newOutletSalesHistory', '/manufacturer/newShopOutletStock',
    '/manufacturer/newShopRequests', '/manufacturer/newCustomerOrders', '/manufacturer/newCustomerHomeManagement',
    '/manufacturer/newPickleOutletSales', '/manufacturer/taste-submissions', '/manufacturer/taste-complaint-classification',
  ),

  // Shop owner
  ...childrenOf('/shop-owner/(tabs)/newShopMarketplace', '/shop-owner/newShopPickleDetails', '/shop-owner/newRequestPickles', '/shop-owner/newShopRequestBasket'),
  ...childrenOf(
    '/shop-owner/(tabs)/newShopMyRequests',
    '/shop-owner/newShopRequestDetails', '/shop-owner/newShopReceiveStock', '/shop-owner/newIncomingRequests',
  ),
  ...childrenOf('/shop-owner/newShopBusinessInbox', '/shop-owner/newShopBusinessChat'),
  ...childrenOf('/shop-owner/newMyOrders', '/shop-owner/newShopOrderTracking'),
  ...childrenOf('/shop-owner/(tabs)/newShopStock', '/shop-owner/newShopDeliveryHistory', '/shop-owner/newPurchaseBills'),
  ...childrenOf(
    '/shop-owner/(tabs)/newShopMore',
    '/shop-owner/newMyShop', '/shop-owner/newShopSettings', '/shop-owner/newShopHelp', '/shop-owner/newShopNotifications',
    '/shop-owner/newShopBusinessInbox', '/shop-owner/newMyOrders', '/shop-owner/newShopQuotations', '/shop-owner/newShopDeliveries',
  ),

  // Shared
  ...childrenOf('/shared/conversations', '/shared/chat', '/shared/chat-attachment'),
]);

/** Screens that belong to signing in or first launch. A signed-in user must never land on them by pressing Back. */
const ENTRY_ROUTE = /^(index$|onboarding|auth|reset-password|newSplashAnimation|newLocationPermission)/;

export function normalizePath(pathname: string): string {
  const p = (pathname || '/').split(/[?#]/)[0].replace(/\/\([^)]*\)/g, '').replace(/\/index$/, '').replace(/\/+$/, '');
  return p || '/';
}

function sectionOf(path: string): BackSection | null {
  return SECTION_PREFIX.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] ?? null;
}

/** Main dashboard of the signed-in account (the end of every Back chain). */
export function roleHomeRoute(account: BackAccount): string {
  if (!account.isAuthenticated) return LOGIN;
  return homeRouteForRoles({
    roles: account.role ? [account.role] : [],
    isAdmin: Boolean(account.isAdmin) || account.role === 'verification_admin' || account.role === 'admin',
    // Only a known, unapproved status holds the account on its verification screen.
    supplierStatus: account.supplierStatus ?? 'Approved',
    manufacturerStatus: account.manufacturerStatus ?? 'Approved',
  });
}

/** Logical parent of a screen for this account. Never an entry screen while signed in, never the screen itself. */
export function resolveParentRoute(pathname: string, account: BackAccount): string {
  const path = normalizePath(pathname);
  const home = roleHomeRoute(account);

  if (path === '/onboarding/language') {
    if (!account.isAuthenticated) return LOGIN;
    return account.role === 'customer' ? '/customer/settings' : home;
  }
  if (!account.isAuthenticated) return LOGIN;

  // Accounts still being verified may only open these screens, so their parent is always the verification screen.
  if (home === MANUFACTURER_VERIFICATION_ROUTE || home === SUPPLIER_VERIFICATION_ROUTE) return home;

  const section = sectionOf(path);
  if (section === 'manufacturer' && account.isAdmin && /^\/manufacturer\/(newAdmin|taste-approvals)/.test(path)) return home;
  if (path === normalizePath(home)) return home;

  let key = path;
  while (key.length > 1) {
    const parent = SCREEN_PARENTS[key];
    if (parent) return parent;
    key = key.slice(0, key.lastIndexOf('/')) || '/';
  }
  if (!section) return home;
  // A section's own home, unless the account's dashboard lives elsewhere in the same section (Super Admin).
  return path === normalizePath(SECTION_HOME[section]) ? home : SECTION_HOME[section];
}

/** True when the account's home is this screen, so the header must not offer Back. */
export function isRoleRoot(pathname: string, account: BackAccount): boolean {
  const path = normalizePath(pathname);
  return SECTION_PREFIX.some(([prefix]) => prefix === path) || (account.isAuthenticated && path === normalizePath(roleHomeRoute(account)));
}

/**
 * Navigator level that really has a previous screen, or null. A stack entry wins over the tab history, so a tab opened
 * from another screen returns to that screen; otherwise a tab returns to its dashboard tab.
 */
export function previousLevel(levels: ReadonlyArray<NavLevel>, account: BackAccount): number | null {
  for (let i = 0; i < levels.length; i++) {
    const { type, index, routes } = levels[i];
    if (type === 'tab' || index <= 0) continue;
    if (account.isAuthenticated && ENTRY_ROUTE.test(routes[index - 1]?.name ?? '')) break; // everything behind is sign-in
    return i;
  }
  const tab = levels.findIndex((l) => l.type === 'tab' && (l.history?.length ?? 0) > 1);
  return tab === -1 ? null : tab;
}

export function resolveBack(input: { pathname: string; account: BackAccount; levels: ReadonlyArray<NavLevel> }): BackDecision {
  const level = previousLevel(input.levels, input.account);
  if (level !== null) return { action: 'back', level };
  return { action: 'navigate', href: resolveParentRoute(input.pathname, input.account) };
}
