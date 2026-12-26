import React from 'react';
import { useFreshIds } from '@/components/motion/newMotionHooks';

/**
 * Tells a list which of its rows arrived after it was opened. Pass every loaded id (not the filtered ones), so changing
 * a filter or searching never counts as an arrival.
 */
export default function NewArrivals({ ids, ready, children }: { ids: readonly string[]; ready: boolean; children: (fresh: ReadonlySet<string>) => React.ReactNode }) {
  return <>{children(useFreshIds(ids, ready))}</>;
}
