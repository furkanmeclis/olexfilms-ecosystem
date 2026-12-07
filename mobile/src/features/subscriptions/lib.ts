import type { components } from '@/core/api/schema';
import type { StatusTone } from '@/ui/status-pill';

type S = components['schemas'];
export type Subscription = S['ServiceSubscription'];
export type SubscriptionStatus = S['ServiceSubscriptionStatus'];
export type CancelQueueItem = S['ServiceSubscriptionCancelQueueItem'];
export type CancelRequestStatus = CancelQueueItem['status'];

export const SUBSCRIPTION_STATUSES: SubscriptionStatus[] = ['scheduled', 'active', 'cancel_requested', 'cancelled', 'expired'];
export const CANCEL_REQUEST_STATUSES: CancelRequestStatus[] = ['pending', 'approved', 'rejected'];

export function subscriptionTone(status: SubscriptionStatus): StatusTone {
  if (status === 'active') return 'done';
  if (status === 'cancel_requested') return 'progress';
  if (status === 'cancelled') return 'problem';
  return 'neutral';
}

export function cancelRequestTone(status: CancelRequestStatus): StatusTone {
  if (status === 'pending') return 'progress';
  if (status === 'approved') return 'done';
  return 'problem';
}

export function contractTone(status: NonNullable<Subscription['contract']>['status']): StatusTone {
  if (status === 'executed') return 'done';
  if (status === 'voided') return 'problem';
  if (status === 'pending') return 'progress';
  return 'neutral';
}

/** Elapsed share of the term in percent (0–100), for the term bar; display only. */
export function termProgress(startsOn: string, endsOn: string, now = Date.now()) {
  const start = new Date(startsOn).getTime();
  const end = new Date(endsOn).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return now >= end ? 100 : 0;
  return Math.round(Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100)));
}

/**
 * Early cancellation is requested by the subscriber organization for its own
 * active subscription (web: canRequestCancel; the API answers 404 / 409 otherwise).
 */
export function canRequestCancel(
  sub: Pick<Subscription, 'organization_uuid' | 'status'>,
  activeOrgUuid: string | undefined,
  hasPermission: boolean,
) {
  return hasPermission && !!activeOrgUuid && sub.organization_uuid === activeOrgUuid && sub.status === 'active';
}

/** A cancellation reason is required (1–5000 characters); a rejection needs a note. */
export function validReason(reason: string) {
  const r = reason.trim();
  return r.length > 0 && r.length <= 5000;
}

/** Decision body: an approval note is optional (null when empty). */
export function decisionBody(note: string) {
  return { note: note.trim() || null };
}
