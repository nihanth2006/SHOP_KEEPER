/** Pure rules for customer returns and replacements. The database enforces the same transitions. */
export type ReturnResolution = 'REFUND' | 'REPLACEMENT';
export type ReplacementStatus = 'PREPARING' | 'DISPATCHED' | 'DELIVERED';

export interface ReturnRecord {
  id: string;
  status: string;
  resolution?: ReturnResolution | null;
  replacementStatus?: ReplacementStatus | null;
  refundId?: string | null;
}

/** "Andhra Avakaya · 500 g" -> "Andhra Avakaya": the database stores and matches the product name without the pack size. */
export function productNameFromLabel(label: string): string {
  return String(label ?? '').split(' · ')[0].trim();
}

/** Only a photo the customer uploaded to their own storage may be attached; catalogue images and local previews may not. */
export function uploadedReturnImage(url: string | null | undefined): string | null {
  const value = String(url ?? '').trim();
  return /^https:\/\/[^/]+\/storage\/v1\/object\/(sign|public|authenticated)\/customer-uploads\//.test(value) ? value : null;
}

export function returnStatusLabel(r: ReturnRecord): string {
  if (r.status === 'UNDER REVIEW') return 'Under review';
  if (r.status === 'REJECTED') return 'Rejected';
  if (r.resolution === 'REPLACEMENT') {
    if (r.replacementStatus === 'DELIVERED') return 'Replacement delivered';
    if (r.replacementStatus === 'DISPATCHED') return 'Replacement dispatched';
    return 'Replacement being prepared';
  }
  if (r.status === 'COMPLETED') return 'Refund completed';
  return r.refundId ? 'Approved · refund in progress' : 'Approved · refund to be settled';
}

export function returnStatusTone(r: ReturnRecord): 'green' | 'amber' | 'red' {
  if (r.status === 'REJECTED') return 'red';
  return r.status === 'COMPLETED' ? 'green' : 'amber';
}

/** The one step a manufacturer can take next on a replacement, or null. */
export function nextReplacementStep(r: ReturnRecord): 'DISPATCHED' | 'DELIVERED' | null {
  if (r.status !== 'APPROVED' || r.resolution !== 'REPLACEMENT') return null;
  if (r.replacementStatus === 'PREPARING') return 'DISPATCHED';
  return r.replacementStatus === 'DISPATCHED' ? 'DELIVERED' : null;
}
