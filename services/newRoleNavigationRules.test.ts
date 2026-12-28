import test from "node:test";
import assert from "node:assert/strict";
import { activeNavKey, isNavHidden, navDefsForRole } from "./newRoleNavigationRules";

test("admin destination is never exposed to non-admins", () => {
  assert.equal(navDefsForRole("manufacturer", { isAdmin: false }).some((d) => d.key === "admin"), false);
  assert.equal(navDefsForRole("manufacturer", { isAdmin: true }).some((d) => d.key === "admin"), true);
  for (const r of ["customer", "supplier", "shop_owner"] as const) {
    assert.equal(navDefsForRole(r, { isAdmin: true }).some((d) => d.adminOnly), false);
  }
});

test("every role has at most 6 icon destinations and unique keys", () => {
  for (const r of ["customer", "supplier", "manufacturer", "shop_owner"] as const) {
    const defs = navDefsForRole(r, { isAdmin: true });
    assert.ok(defs.length >= 4 && defs.length <= 6, r);
    assert.equal(new Set(defs.map((d) => d.key)).size, defs.length);
    for (const d of defs) assert.ok(d.href.startsWith("/" + r.replace("_", "-")), `${r}:${d.href}`);
  }
});

test("active state follows the pathname", () => {
  const c = navDefsForRole("customer");
  assert.equal(activeNavKey(c, "/customer"), "home");
  assert.equal(activeNavKey(c, "/customer/explore"), "explore");
  assert.equal(activeNavKey(c, "/customer/product/prod-magaya"), "explore");
  assert.equal(activeNavKey(c, "/customer/taste-results"), "taste");
  assert.equal(activeNavKey(c, "/customer/order/abc"), "orders");
  assert.equal(activeNavKey(c, "/customer/cart"), undefined);
  const m = navDefsForRole("manufacturer", { isAdmin: true });
  assert.equal(activeNavKey(m, "/manufacturer"), "home");
  assert.equal(activeNavKey(m, "/manufacturer/newAdminRecipeReview"), "admin");
  assert.equal(activeNavKey(m, "/manufacturer/newBusinessChat"), "chat");
});

test("nav is hidden on payment flows and chat composers only", () => {
  assert.equal(isNavHidden("customer", "/customer/checkout"), true);
  assert.equal(isNavHidden("customer", "/customer/newOrderReceipt"), true, "full-screen receipt printer hides the floating menu");
  assert.equal(isNavHidden("customer", "/customer/cart"), false);
  assert.equal(isNavHidden("manufacturer", "/manufacturer/newManufacturerChatConversation"), true);
  assert.equal(isNavHidden("manufacturer", "/manufacturer/newShopChatConversation"), true);
  assert.equal(isNavHidden("shop_owner", "/shop-owner/newShopBusinessChat"), true);
  assert.equal(isNavHidden("shop_owner", "/shop-owner/newShopBusinessInbox"), false);
  assert.equal(isNavHidden("supplier", "/supplier/orders"), false);
});

test("cart lifts the floating button above its pinned checkout bar", async () => {
  const { navLiftFor } = await import("./newRoleNavigationRules");
  assert.ok(navLiftFor("customer", "/customer/cart") > 0);
  assert.equal(navLiftFor("customer", "/customer/explore"), 0);
  assert.equal(navLiftFor("supplier", "/supplier/cart"), 0);
});

test("shop owner reaches the existing Business Chat from the navigation", () => {
  const defs = navDefsForRole("shop_owner");
  assert.equal(defs.find((d) => d.key === "chat")?.href, "/shop-owner/newShopBusinessInbox");
  assert.equal(activeNavKey(defs, "/shop-owner/newShopBusinessInbox"), "chat");
});
