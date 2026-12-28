import React from 'react';
import { Hero, MfgPage } from '@/components/manufacturer/newMfgUi';
import NewReturnRequestsPanel from '@/components/manufacturer/newReturnRequestsPanel';

export default function NewManufacturerReturnRequestsScreen() {
  return (
    <MfgPage title="Returns & Replacements" testID="mfg-returns-screen">
      <Hero kicker="MANUFACTURER" title="Returns & replacements" sub="Review each request, then send the replacement or approve a refund." />
      <NewReturnRequestsPanel />
    </MfgPage>
  );
}
