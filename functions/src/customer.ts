// Customer profile and wish list. Pure rules with an injected store, so they can be tested
// without Firebase; index.ts wires them to Firestore.
//
// Customers browse as guests. Signing in with a mobile number (to redeem, or to create a
// profile) makes them a signed-in customer; the profile adds a name. Signed-in customers can
// keep a wish list of offers.

export type CustomerFailure = 'invalid-input' | 'deal-not-found' | 'deal-ended' | 'wishlist-full';

export class CustomerError extends Error {
  constructor(
    public readonly reason: CustomerFailure,
    public readonly field?: string,
  ) {
    super(field ? `${reason}: ${field}` : reason);
    this.name = 'CustomerError';
  }
}

/** Most offers a customer can keep on their wish list. */
export const MAX_WISHLIST = 50;
export const NAME_MIN = 2;
export const NAME_MAX = 40;

export interface CustomerRecord {
  name: string | null;
}

export interface WishEntry {
  dealId: string;
  addedAt: number;
}

/** The parts of a deal the wish list needs. */
export interface WishDeal {
  id: string;
  shopCode: string;
  shopName: string;
  headline: string;
  tag: string;
  photoUrl: string | null;
  status: 'live' | 'paused' | 'ended';
  startsAt: number;
  endsAt: number;
}

export interface CustomerStore {
  getCustomer(uid: string): Promise<CustomerRecord | null>;
  setName(uid: string, name: string, now: number): Promise<void>;
  getWishlist(uid: string): Promise<WishEntry[]>;
  addWish(uid: string, entry: WishEntry): Promise<void>;
  removeWish(uid: string, dealId: string): Promise<void>;
  /** The deals with these ids that still exist, in any order. */
  getDeals(ids: string[]): Promise<WishDeal[]>;
}

/** One offer on the wish list, as the customer sees it. */
export interface WishItem {
  dealId: string;
  shopCode: string;
  shopName: string;
  headline: string;
  tag: string;
  photoUrl: string | null;
  endsAt: number;
  addedAt: number;
  /** 'live': can be redeemed now. 'soon': starts later. 'paused' or 'ended': cannot be used now. */
  state: 'live' | 'soon' | 'paused' | 'ended';
}

export interface MyProfile {
  name: string | null;
  wishlist: WishItem[];
}

/** A name as typed: trimmed, inner spaces collapsed, 2 to 40 characters, no angle brackets or control characters. */
export function parseName(raw: unknown): string {
  if (typeof raw !== 'string') throw new CustomerError('invalid-input', 'name');
  const name = raw.trim().replace(/\s+/g, ' ');
  // eslint-disable-next-line no-control-regex
  if (name.length < NAME_MIN || name.length > NAME_MAX || /[<>\u0000-\u001f\u007f]/.test(name)) {
    throw new CustomerError('invalid-input', 'name');
  }
  return name;
}

function parseDealId(raw: unknown): string {
  // Firestore ids never contain "/"; refusing one keeps the id from naming another path.
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 100 || raw.includes('/')) {
    throw new CustomerError('deal-not-found');
  }
  return raw;
}

function wishState(deal: WishDeal, now: number): WishItem['state'] {
  if (deal.status === 'ended' || deal.endsAt < now) return 'ended';
  if (deal.status === 'paused') return 'paused';
  return now < deal.startsAt ? 'soon' : 'live';
}

export async function saveProfile(store: CustomerStore, args: { uid: string; name: unknown; now: number }): Promise<string> {
  const name = parseName(args.name);
  await store.setName(args.uid, name, args.now);
  return name;
}

/** The customer's name and wish list, newest first. Offers that no longer exist are left out. */
export async function getMyProfile(store: CustomerStore, args: { uid: string; now: number }): Promise<MyProfile> {
  const [customer, entries] = await Promise.all([store.getCustomer(args.uid), store.getWishlist(args.uid)]);
  const deals = entries.length > 0 ? await store.getDeals(entries.map((e) => e.dealId)) : [];
  const byId = new Map(deals.map((d) => [d.id, d]));
  const wishlist = entries
    .flatMap((entry): WishItem[] => {
      const deal = byId.get(entry.dealId);
      if (!deal) return [];
      return [
        {
          dealId: deal.id,
          shopCode: deal.shopCode,
          shopName: deal.shopName,
          headline: deal.headline,
          tag: deal.tag,
          photoUrl: deal.photoUrl,
          endsAt: deal.endsAt,
          addedAt: entry.addedAt,
          state: wishState(deal, args.now),
        },
      ];
    })
    .sort((a, b) => b.addedAt - a.addedAt);
  return { name: customer?.name ?? null, wishlist };
}

/** Adds an offer that is running or coming up. Adding one already there changes nothing. */
export async function addToWishlist(
  store: CustomerStore,
  args: { uid: string; dealId: unknown; now: number },
): Promise<void> {
  const dealId = parseDealId(args.dealId);
  const [deal] = await store.getDeals([dealId]);
  if (!deal) throw new CustomerError('deal-not-found');
  if (wishState(deal, args.now) === 'ended') throw new CustomerError('deal-ended');
  const entries = await store.getWishlist(args.uid);
  if (entries.some((e) => e.dealId === dealId)) return;
  if (entries.length >= MAX_WISHLIST) throw new CustomerError('wishlist-full');
  await store.addWish(args.uid, { dealId, addedAt: args.now });
}

/** Removing one that is not there changes nothing. */
export async function removeFromWishlist(store: CustomerStore, args: { uid: string; dealId: unknown }): Promise<void> {
  await store.removeWish(args.uid, parseDealId(args.dealId));
}
