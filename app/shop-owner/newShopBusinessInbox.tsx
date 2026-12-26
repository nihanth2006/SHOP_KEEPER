import React from 'react';
import { Hero, MfgPage } from '@/components/manufacturer/newMfgUi';
import { ShopBizInboxPanel } from '@/components/shopbiz/newShopConversationList';

/** Shop owner Business Chat: quotation dashboard plus every manufacturer conversation. */
export default function NewShopOwnerBusinessInboxScreen() {
  return (
    <MfgPage title="Business Chat" testID="shop-business-inbox">
      <Hero kicker="SHOP OWNER ↔ MANUFACTURER" title="Business Chat" sub="Negotiate price, accept a quotation and pay securely. Every stock request has its own conversation." />
      <ShopBizInboxPanel role="shop_owner" />
    </MfgPage>
  );
}
