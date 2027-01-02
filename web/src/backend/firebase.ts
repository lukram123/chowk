// Customer-side Firebase backend: Firestore for the shop and deal, and the
// redeemDeal Cloud Function to issue the redemption code.
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  where,
} from 'firebase/firestore/lite';
import { config, type FirebaseConfig } from '../config';
import { callFailure, firebaseHandle } from './firebaseApp';
import {
  ProfileFailed,
  RedeemFailed,
  type Backend,
  type MyProfile,
  type ProfileFailure,
  type Deal,
  type FeedItem,
  type RedeemFailure,
  type Shop,
  type Unlocked,
} from './types';

const KNOWN_FAILURES: readonly string[] = ['shop-not-found', 'no-live-deal', 'deal-ended', 'sold-out', 'already-used'];
const PROFILE_FAILURES: readonly string[] = ['invalid-input', 'deal-not-found', 'deal-ended', 'wishlist-full'];

function profileFailure(err: unknown): ProfileFailed {
  const failure = callFailure(err);
  if (failure.unauthenticated) return new ProfileFailed('not-signed-in');
  const known = failure.reason !== null && PROFILE_FAILURES.includes(failure.reason);
  return new ProfileFailed(known ? (failure.reason as ProfileFailure) : 'unknown', failure.field);
}

export function createFirebaseBackend(firebaseConfig: FirebaseConfig, functionsRegion: string): Backend {
  const firebase = firebaseHandle(firebaseConfig, functionsRegion);
  const db = getFirestore(firebase.app);
  if (config.emulators) connectFirestoreEmulator(db, config.emulators.host, 8080);

  return {
    isDemo: false,
    isSignedIn: firebase.isSignedIn,
    sendOtp: firebase.sendOtp,
    signOut: firebase.signOut,

    async getShopOffers(shopCode) {
      const shopSnap = await getDoc(doc(db, 'shops', shopCode));
      if (!shopSnap.exists()) return null;
      const s = shopSnap.data();
      const shop: Shop = {
        code: shopCode,
        name: String(s.name ?? ''),
        category: String(s.category ?? ''),
        pincode: String(s.pincode ?? ''),
        address: String(s.address ?? ''),
        photoUrl: typeof s.photoUrl === 'string' ? s.photoUrl : null,
        mapsUrl: typeof s.mapsUrl === 'string' ? s.mapsUrl : null,
      };

      const dealSnap = await getDocs(
        query(collection(db, 'deals'), where('shopCode', '==', shopCode), where('status', '==', 'live'), limit(50)),
      );
      const now = Date.now();
      const deals: Deal[] = [];
      for (const dealDoc of dealSnap.docs) {
        const d = dealDoc.data();
        if (now < Number(d.startsAt ?? 0) || now > Number(d.endsAt ?? 0)) continue;
        deals.push({
          id: dealDoc.id,
          shopCode,
          headline: String(d.headline ?? ''),
          tag: String(d.tag ?? ''),
          terms: Array.isArray(d.terms) ? d.terms.map(String) : [],
          endsAt: Number(d.endsAt),
          oneUsePerCustomer: d.oneUsePerCustomer !== false,
          createdAt: Number(d.createdAt ?? 0),
          photoUrl: typeof d.photoUrl === 'string' ? d.photoUrl : null,
        });
      }
      deals.sort((a, b) => b.createdAt - a.createdAt);
      return { shop, deals };
    },

    async listOffers(pincode) {
      // Each deal carries its shop's pincode, name and category, so this is one query.
      const snap = await getDocs(
        query(collection(db, 'deals'), where('pincode', '==', pincode), where('status', '==', 'live'), limit(200)),
      );
      const now = Date.now();
      const items: FeedItem[] = [];
      for (const dealDoc of snap.docs) {
        const d = dealDoc.data();
        if (now < Number(d.startsAt ?? 0) || now > Number(d.endsAt ?? 0)) continue;
        items.push({
          shopCode: String(d.shopCode ?? ''),
          dealId: dealDoc.id,
          shopName: String(d.shopName ?? ''),
          category: String(d.shopCategory ?? ''),
          headline: String(d.headline ?? ''),
          tag: String(d.tag ?? ''),
          endsAt: Number(d.endsAt),
          createdAt: Number(d.createdAt ?? 0),
          photoUrl: typeof d.photoUrl === 'string' ? d.photoUrl : null,
          featuredUntil: typeof d.featuredUntil === 'number' ? d.featuredUntil : null,
        });
      }
      return items;
    },

    async redeem(shopCode, dealId, whatsappOptIn) {
      if (!(await firebase.isSignedIn())) throw new RedeemFailed('not-signed-in');
      try {
        const result = await firebase.call<{ shopCode: string; dealId: string; whatsappOptIn?: boolean }, Unlocked>(
          'redeemDeal',
          whatsappOptIn === null ? { shopCode, dealId } : { shopCode, dealId, whatsappOptIn },
        );
        return { code: String(result.code), expiresAt: Number(result.expiresAt) };
      } catch (err) {
        const failure = callFailure(err);
        if (failure.unauthenticated) throw new RedeemFailed('not-signed-in');
        const known = failure.reason !== null && KNOWN_FAILURES.includes(failure.reason);
        throw new RedeemFailed(known ? (failure.reason as RedeemFailure) : 'unknown');
      }
    },

    async getMyProfile() {
      if (!(await firebase.isSignedIn())) return null;
      try {
        const result = await firebase.call<Record<string, never>, MyProfile & { mobile: string }>('getMyProfile', {});
        return {
          name: typeof result.name === 'string' ? result.name : null,
          mobile: String(result.mobile ?? '').replace(/^\+91/, ''),
          wishlist: Array.isArray(result.wishlist) ? result.wishlist : [],
        };
      } catch (err) {
        const failed = profileFailure(err);
        if (failed.reason === 'not-signed-in') return null;
        throw failed;
      }
    },

    async saveProfile(name) {
      try {
        return (await firebase.call<{ name: string }, { name: string }>('saveProfile', { name })).name;
      } catch (err) {
        throw profileFailure(err);
      }
    },

    async addToWishlist(dealId) {
      try {
        await firebase.call('addToWishlist', { dealId });
      } catch (err) {
        throw profileFailure(err);
      }
    },

    async removeFromWishlist(dealId) {
      try {
        await firebase.call('removeFromWishlist', { dealId });
      } catch (err) {
        throw profileFailure(err);
      }
    },
  };
}
