// The pages talk to these interfaces only, so the Firebase backend and the demo
// backend are interchangeable. All times are epoch milliseconds.

export interface Shop {
  code: string;
  name: string;
  category: string;
  pincode: string;
  address: string;
  /** Optional photo of the shop, and an optional Google Maps link. Check with shopLinks.ts before use. */
  photoUrl?: string | null;
  mapsUrl?: string | null;
}

export interface Deal {
  id: string;
  shopCode: string;
  /** "Flat 30% off haircut and styling" */
  headline: string;
  /** Short badge text, e.g. "30% off". */
  tag: string;
  terms: string[];
  endsAt: number;
  oneUsePerCustomer: boolean;
  createdAt: number;
  /** Optional photo of the offer. Check with photoSrc before use. */
  photoUrl?: string | null;
}

export interface ShopOffers {
  shop: Shop;
  /** The offers running right now, newest first. Empty when there are none. */
  deals: Deal[];
}

/** One live offer in a pincode's feed. */
export interface FeedItem {
  shopCode: string;
  dealId: string;
  shopName: string;
  category: string;
  headline: string;
  tag: string;
  endsAt: number;
  createdAt: number;
  photoUrl?: string | null;
  /** Shown first in the feed, with a badge, until this time (set by Chowk when a shop pays). */
  featuredUntil?: number | null;
}

export interface Unlocked {
  /** Four digits; shown as "CH 4827". */
  code: string;
  expiresAt: number;
}

export type RedeemFailure =
  | 'shop-not-found'
  | 'no-live-deal'
  | 'deal-ended'
  | 'sold-out'
  | 'already-used'
  | 'not-signed-in'
  | 'unknown';

export class RedeemFailed extends Error {
  constructor(public readonly reason: RedeemFailure) {
    super(reason);
    this.name = 'RedeemFailed';
  }
}

export type OtpFailure = 'invalid-number' | 'wrong-code' | 'too-many' | 'unknown';

export class OtpFailed extends Error {
  constructor(public readonly reason: OtpFailure) {
    super(reason);
    this.name = 'OtpFailed';
  }
}

export interface OtpChallenge {
  /** Resolves once the person is signed in; throws OtpFailed otherwise. */
  confirm(code: string): Promise<void>;
}

/** Sign-in by mobile number, shared by the customer page and the shop app. */
export interface AuthBackend {
  /** True for the built-in sample data, so the page can say so. */
  readonly isDemo: boolean;
  isSignedIn(): Promise<boolean>;
  /** `mobile` is a 10-digit Indian number. `recaptchaContainerId` must be an element on the page. */
  sendOtp(mobile: string, recaptchaContainerId: string): Promise<OtpChallenge>;
  signOut(): Promise<void>;
}

/** One offer on a customer's wish list. */
export interface WishItem {
  dealId: string;
  shopCode: string;
  shopName: string;
  headline: string;
  tag: string;
  photoUrl: string | null;
  endsAt: number;
  addedAt: number;
  /** 'live': can be used now. 'soon': starts later. 'paused' or 'ended': cannot be used now. */
  state: 'live' | 'soon' | 'paused' | 'ended';
}

/** A signed-in customer. Guests have no profile (null). */
export interface MyProfile {
  /** null until they add their name. */
  name: string | null;
  /** 10 digits. */
  mobile: string;
  /** Newest first. */
  wishlist: WishItem[];
}

export type ProfileFailure = 'invalid-input' | 'deal-not-found' | 'deal-ended' | 'wishlist-full' | 'not-signed-in' | 'unknown';

export class ProfileFailed extends Error {
  constructor(
    public readonly reason: ProfileFailure,
    public readonly field: string | null = null,
  ) {
    super(reason);
    this.name = 'ProfileFailed';
  }
}

/** Most offers on a wish list (MAX_WISHLIST in functions/src/customer.ts). */
export const MAX_WISHLIST = 50;

export interface Backend extends AuthBackend {
  /** null when no shop has this code. */
  getShopOffers(shopCode: string): Promise<ShopOffers | null>;
  /** Offers running right now at shops in the pincode, in no particular order. */
  listOffers(pincode: string): Promise<FeedItem[]>;
  /** Unlocks one offer. Throws RedeemFailed. `whatsappOptIn` is null when the customer was not asked. */
  redeem(shopCode: string, dealId: string, whatsappOptIn: boolean | null): Promise<Unlocked>;
  /** The signed-in customer's profile and wish list; null for a guest. Throws ProfileFailed. */
  getMyProfile(): Promise<MyProfile | null>;
  /** Sets the customer's name; returns it as saved. Throws ProfileFailed. */
  saveProfile(name: string): Promise<string>;
  /** Adding one already there, or removing one that is not, changes nothing. Throw ProfileFailed. */
  addToWishlist(dealId: string): Promise<void>;
  removeFromWishlist(dealId: string): Promise<void>;
}
