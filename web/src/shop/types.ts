// What the shop app needs from a backend. Implemented by firebase.ts and demo.ts.
import type { AuthBackend } from '../backend/types';

/** How many offers a shop can have running or paused at once on Pro (MAX_OPEN_OFFERS on the server). */
export const MAX_OPEN_OFFERS = 10;
/** On Free (FREE_OPEN_OFFERS in functions/src/plans.ts). */
export const FREE_OPEN_OFFERS = 1;

export type Plan = 'free' | 'pro';

/** Same rule as activePlan in functions/src/plans.ts; used by the demo backend. */
export function activePlan(plan: Plan | null | undefined, planUntil: number | null | undefined, now: number): Plan {
  if (plan !== 'pro') return 'free';
  return planUntil === null || planUntil === undefined || planUntil >= now ? 'pro' : 'free';
}

export const CATEGORIES = ['Food', 'Grocery', 'Fashion', 'Salon', 'Electronics', 'Fitness', 'Other'] as const;

export interface ShopProfile {
  code: string;
  name: string;
  category: string;
  pincode: string;
  address: string;
  /** Optional photo shown on the shop's page, and an optional Google Maps link. */
  photoUrl?: string | null;
  mapsUrl?: string | null;
  /** The plan in force now, when Pro ends, and how many offers it can run at once. */
  plan?: Plan;
  planUntil?: number | null;
  maxOpenOffers?: number;
}

export type DealStatus = 'live' | 'paused' | 'ended';

export interface ShopDealDetail {
  id: string;
  /** Featured in the feed until this time, when a shop has paid for it. */
  featuredUntil?: number | null;
  /** Optional photo of the offer. */
  photoUrl?: string | null;
  headline: string;
  tag: string;
  terms: string[];
  status: DealStatus;
  startsAt: number;
  endsAt: number;
  oneUsePerCustomer: boolean;
  maxRedemptions: number | null;
  /** Customers who unlocked a code. */
  unlockedCount: number;
  /** Codes marked as used. */
  usedCount: number;
  /** Of those, customers visiting for the first time. */
  firstVisitCount: number;
  /** Sum of bill amounts entered, in rupees. */
  billTotal: number;
  createdAt: number;
}

export interface RedemptionRow {
  code: string;
  /** The offer the code was for. */
  dealId: string;
  usedAt: number;
  firstVisit: boolean;
  billAmount: number | null;
}

export interface Dashboard {
  shop: ShopProfile;
  /**
   * Every offer not yet ended (running, paused, upcoming, or past its end date), newest first,
   * then the most recent ended ones. Empty if there has never been one.
   */
  deals: ShopDealDetail[];
  today: { unlocked: number; used: number; firstVisits: number };
  todaysRedemptions: RedemptionRow[];
}

export interface ShopInput {
  name: string;
  category: string;
  pincode: string;
  address: string;
}

export interface DealInput {
  headline: string;
  tag: string;
  terms: string[];
  startsAt: number;
  endsAt: number;
  oneUsePerCustomer: boolean;
  maxRedemptions: number | null;
}

export type DealPatch = Partial<Omit<DealInput, 'startsAt'>> & { status?: DealStatus };

export interface CodeCheck {
  code: string;
  headline: string;
  firstVisit: boolean;
  expiresAt: number;
}

export type ShopFailure =
  | 'not-signed-in'
  | 'no-shop'
  | 'already-registered'
  | 'invalid-input'
  | 'too-many-offers'
  | 'plan-limit'
  | 'deal-not-found'
  | 'deal-ended'
  | 'code-not-found'
  | 'code-expired'
  | 'code-used'
  | 'unknown';

export const SHOP_FAILURES: readonly ShopFailure[] = [
  'no-shop',
  'already-registered',
  'invalid-input',
  'too-many-offers',
  'plan-limit',
  'deal-not-found',
  'deal-ended',
  'code-not-found',
  'code-expired',
  'code-used',
];

export class ShopFailed extends Error {
  /** `field` names the input at fault for 'invalid-input'. */
  constructor(
    public readonly reason: ShopFailure,
    public readonly field: string | null = null,
  ) {
    super(field ? `${reason}: ${field}` : reason);
    this.name = 'ShopFailed';
  }
}

/** Every method except the sign-in ones throws ShopFailed. */
export interface ShopBackend extends AuthBackend {
  /** Throws 'no-shop' when the signed-in person has not listed a shop yet. */
  getDashboard(): Promise<Dashboard>;
  registerShop(input: ShopInput): Promise<void>;
  /** Publishes an offer and returns its id. */
  createDeal(input: DealInput): Promise<string>;
  updateDeal(dealId: string, patch: DealPatch): Promise<void>;
  checkCode(code: string): Promise<CodeCheck>;
  markCodeUsed(code: string, billAmount: number | null): Promise<void>;
  /** Sets or clears (null) the shop photo: a JPEG as base64, already shrunk by photo.ts. Returns its address. */
  setShopPhoto(jpegBase64: string | null): Promise<string | null>;
  /** Sets or clears (null) an offer's photo, a JPEG as base64 shrunk by photo.ts. Returns its address. */
  setDealPhoto(dealId: string, jpegBase64: string | null): Promise<string | null>;
  /** Sets the Google Maps link from what the owner pasted; empty text clears it. Returns the saved link. */
  setShopMapsUrl(pasted: string): Promise<string | null>;
}
