// Plans and featured offers. Pure rules with an injected store, tested without Firebase.
//
// Every shop is on Free unless it has a Pro plan that has not run out. Free runs 1 offer at a
// time, Pro up to 10. A featured offer shows first in its pincode's feed, with a badge, until
// its featuredUntil time. Plans and featuring are set by the admin script (admin.ts) for now,
// after a shop pays; nothing a shop or customer does can set them.

export type Plan = 'free' | 'pro';

export const FREE_OPEN_OFFERS = 1;
export const PRO_OPEN_OFFERS = 10;
/** At most this many featured offers in one pincode at a time, so the badge keeps its value. */
export const MAX_FEATURED_PER_PINCODE = 4;
export const MAX_PLAN_DAYS = 400;
export const MAX_FEATURED_DAYS = 31;

const DAY = 24 * 60 * 60 * 1000;
const IST = 5.5 * 60 * 60 * 1000;

export type PlanFailure = 'shop-not-found' | 'deal-not-found' | 'deal-ended' | 'featured-full' | 'invalid-input';

export class PlanError extends Error {
  constructor(public readonly reason: PlanFailure, detail?: string) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = 'PlanError';
  }
}

export interface PlanFields {
  plan?: Plan | null;
  planUntil?: number | null;
}

/** The plan in force now. A Pro plan without an end date never runs out. */
export function activePlan(shop: PlanFields, now: number): Plan {
  if (shop.plan !== 'pro') return 'free';
  return shop.planUntil === null || shop.planUntil === undefined || shop.planUntil >= now ? 'pro' : 'free';
}

export function openOfferLimit(shop: PlanFields, now: number): number {
  return activePlan(shop, now) === 'pro' ? PRO_OPEN_OFFERS : FREE_OPEN_OFFERS;
}

export function isFeatured(deal: { featuredUntil?: number | null }, now: number): boolean {
  return typeof deal.featuredUntil === 'number' && deal.featuredUntil >= now;
}

/** The last millisecond of the India day `days` days from now, so a plan bought today runs to the end of its last day. */
export function endOfIndiaDayAfter(now: number, days: number): number {
  const startOfToday = Math.floor((now + IST) / DAY) * DAY - IST;
  return startOfToday + (days + 1) * DAY - 1;
}

export interface AdminShop extends PlanFields {
  code: string;
  name: string;
  pincode: string;
}

export interface AdminDeal {
  id: string;
  shopCode: string;
  pincode: string;
  headline: string;
  status: 'live' | 'paused' | 'ended';
  endsAt: number;
  featuredUntil?: number | null;
}

export interface AdminStore {
  getShop(code: string): Promise<AdminShop | null>;
  setShopPlan(code: string, plan: Plan, planUntil: number | null): Promise<void>;
  getDeal(id: string): Promise<AdminDeal | null>;
  /** Deals in the pincode whose featuredUntil is at or after `now`. */
  listFeatured(pincode: string, now: number): Promise<AdminDeal[]>;
  setFeatured(dealId: string, featuredUntil: number | null): Promise<void>;
}

function wholeDays(raw: unknown, max: number): number {
  const days = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > max) {
    throw new PlanError('invalid-input', `days must be a whole number from 1 to ${max}`);
  }
  return days;
}

/** Puts a shop on Pro for `days` days, to the end of the last day, or back on Free. */
export async function setPlan(
  store: AdminStore,
  args: { shopCode: string; plan: unknown; days?: unknown; now: number },
): Promise<{ plan: Plan; planUntil: number | null }> {
  const shop = await store.getShop(args.shopCode);
  if (!shop) throw new PlanError('shop-not-found', args.shopCode);
  if (args.plan === 'free') {
    await store.setShopPlan(shop.code, 'free', null);
    return { plan: 'free', planUntil: null };
  }
  if (args.plan !== 'pro') throw new PlanError('invalid-input', 'plan must be pro or free');
  const planUntil = endOfIndiaDayAfter(args.now, wholeDays(args.days, MAX_PLAN_DAYS));
  await store.setShopPlan(shop.code, 'pro', planUntil);
  return { plan: 'pro', planUntil };
}

/**
 * Features an offer for `days` days (to the end of the last day, and never past the offer's own
 * end), or stops featuring it when `days` is 0. Refuses ended offers and a pincode that already
 * has MAX_FEATURED_PER_PINCODE featured offers.
 */
export async function setFeatured(
  store: AdminStore,
  args: { dealId: string; days: unknown; now: number },
): Promise<number | null> {
  const deal = await store.getDeal(args.dealId);
  if (!deal) throw new PlanError('deal-not-found', args.dealId);
  if (args.days === 0 || args.days === '0') {
    await store.setFeatured(deal.id, null);
    return null;
  }
  const days = wholeDays(args.days, MAX_FEATURED_DAYS);
  if (deal.status === 'ended' || deal.endsAt < args.now) throw new PlanError('deal-ended', args.dealId);
  const others = (await store.listFeatured(deal.pincode, args.now)).filter((d) => d.id !== deal.id);
  if (others.length >= MAX_FEATURED_PER_PINCODE) {
    throw new PlanError('featured-full', `${deal.pincode} already has ${others.length} featured offers`);
  }
  const until = Math.min(endOfIndiaDayAfter(args.now, days - 1), deal.endsAt);
  await store.setFeatured(deal.id, until);
  return until;
}
