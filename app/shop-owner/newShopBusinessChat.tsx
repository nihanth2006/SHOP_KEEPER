import React from 'react';
import { NewShopBizWorkspace } from '@/components/shopbiz/newShopBizWorkspace';

/** Shop owner side of one manufacturer conversation (chat, quotation, Razorpay payment, receipt). */
export default function NewShopOwnerBusinessChatScreen() {
  return <NewShopBizWorkspace role="shop_owner" />;
}
