import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { Button } from '@/components/common/Button';
import { NewSignOutConfirmation } from '@/components/common/newSignOutConfirmation';
import { performConfirmedSignOut } from '@/services/newAuthSessionHelper';
import { useAppStore } from '@/store/useAppStore';

/** "Sign Out" button that always asks first. Signing out goes through the shared Supabase Auth helper. */
export default function NewSignOutButton({ testID }: { testID?: string }) {
  const router = useRouter();
  const showToast = useAppStore((s) => s.showToast);
  const clearLocalAuthSession = useAppStore((s) => s.clearLocalAuthSession);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await performConfirmedSignOut({ router, clearLocalSession: clearLocalAuthSession, showToast });
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };
  return (
    <>
      <Button title="Sign Out" variant="danger" fullWidth onPress={() => setOpen(true)} testID={testID} />
      <NewSignOutConfirmation visible={open} signingOut={busy} onCancel={() => setOpen(false)} onConfirm={confirm} />
    </>
  );
}
