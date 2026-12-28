import React from 'react';
import NewSignOutButton from '@/components/common/newSignOutButton';
import { OpsCard, OpsMuted, OpsRow, OpsScreen } from '@/components/common/newSupplierOpsUi';
import { useAppStore } from '@/store/useAppStore';

/** Account settings: identity as signed in, and sign out. */
export default function NewSupplierSettings() {
  const user = useAppStore((s) => s.customerUser);
  return (
    <OpsScreen title="Settings">
      <OpsCard>
        <OpsRow label="Name" value={user?.fullName} />
        <OpsRow label="Email" value={(user as any)?.email} />
        <OpsMuted>Role and verification status can only be changed by an administrator.</OpsMuted>
      </OpsCard>
      <NewSignOutButton />
    </OpsScreen>
  );
}
