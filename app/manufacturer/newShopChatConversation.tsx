import React from 'react';
import { NewShopBizWorkspace } from '@/components/shopbiz/newShopBizWorkspace';

/** Manufacturer side of one shop owner conversation (chat, quotation, payment status, packing and dispatch). */
export default function NewManufacturerShopChatConversationScreen() {
  return <NewShopBizWorkspace role="manufacturer" />;
}
