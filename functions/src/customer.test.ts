import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CustomerError,
  MAX_WISHLIST,
  addToWishlist,
  getMyProfile,
  parseName,
  removeFromWishlist,
  saveProfile,
  type CustomerStore,
  type WishDeal,
  type WishEntry,
} from './customer';

const NOW = Date.UTC(2026, 11, 21, 6, 0);
const DAY = 86_400_000;

function deal(id: string, over: Partial<WishDeal> = {}): WishDeal {
  return {
    id,
    shopCode: 'MS2041',
    shopName: 'Meera Salon',
    headline: `Offer ${id}`,
    tag: '',
    photoUrl: null,
    status: 'live',
    startsAt: NOW - DAY,
    endsAt: NOW + DAY,
    ...over,
  };
}

function makeStore(deals: WishDeal[]) {
  const names = new Map<string, string>();
  const lists = new Map<string, WishEntry[]>();
  const store: CustomerStore = {
    async getCustomer(uid) {
      return names.has(uid) ? { name: names.get(uid) ?? null } : null;
    },
    async setName(uid, name) {
      names.set(uid, name);
    },
    async getWishlist(uid) {
      return [...(lists.get(uid) ?? [])];
    },
    async addWish(uid, entry) {
      lists.set(uid, [...(lists.get(uid) ?? []), entry]);
    },
    async removeWish(uid, dealId) {
      lists.set(uid, (lists.get(uid) ?? []).filter((e) => e.dealId !== dealId));
    },
    async getDeals(ids) {
      return deals.filter((d) => ids.includes(d.id));
    },
  };
  return { store, lists, names };
}

const rejectsWith = (p: Promise<unknown>, reason: string) =>
  assert.rejects(p, (err: unknown) => err instanceof CustomerError && err.reason === reason);

describe('parseName', () => {
  it('tidies spaces and accepts names in any script', () => {
    assert.equal(parseName('  Ram   Ganapathy '), 'Ram Ganapathy');
    assert.equal(parseName('ರಾಮ್'), 'ರಾಮ್');
  });

  it('refuses names that are too short, too long or not text', () => {
    for (const bad of ['', 'R', 'x'.repeat(41), '<b>Ram</b>', 'Ram\u0000', 42, null]) {
      assert.throws(() => parseName(bad), (err: unknown) => err instanceof CustomerError && err.field === 'name');
    }
  });
});

describe('profile', () => {
  it('saves the name and returns it with an empty wish list', async () => {
    const s = makeStore([]);
    assert.deepEqual(await getMyProfile(s.store, { uid: 'u1', now: NOW }), { name: null, wishlist: [] });
    assert.equal(await saveProfile(s.store, { uid: 'u1', name: ' Ram ', now: NOW }), 'Ram');
    assert.deepEqual(await getMyProfile(s.store, { uid: 'u1', now: NOW }), { name: 'Ram', wishlist: [] });
  });
});

describe('wish list', () => {
  it('adds offers once, newest first, with their current state', async () => {
    const s = makeStore([deal('a'), deal('b', { status: 'paused' }), deal('c', { startsAt: NOW + DAY, endsAt: NOW + 3 * DAY })]);
    await addToWishlist(s.store, { uid: 'u1', dealId: 'a', now: NOW });
    await addToWishlist(s.store, { uid: 'u1', dealId: 'b', now: NOW + 1 });
    await addToWishlist(s.store, { uid: 'u1', dealId: 'c', now: NOW + 2 });
    await addToWishlist(s.store, { uid: 'u1', dealId: 'a', now: NOW + 3 });
    const me = await getMyProfile(s.store, { uid: 'u1', now: NOW + 10 });
    assert.deepEqual(
      me.wishlist.map((w) => [w.dealId, w.state]),
      [
        ['c', 'soon'],
        ['b', 'paused'],
        ['a', 'live'],
      ],
    );
    assert.equal(me.wishlist[2].shopName, 'Meera Salon');
  });

  it('marks offers that have ended since, and drops ones that were deleted', async () => {
    const deals = [deal('a'), deal('b')];
    const s = makeStore(deals);
    await addToWishlist(s.store, { uid: 'u1', dealId: 'a', now: NOW });
    await addToWishlist(s.store, { uid: 'u1', dealId: 'b', now: NOW });
    deals[0].status = 'ended';
    deals.pop();
    const me = await getMyProfile(s.store, { uid: 'u1', now: NOW });
    assert.deepEqual(me.wishlist.map((w) => [w.dealId, w.state]), [['a', 'ended']]);
    assert.equal((await getMyProfile(s.store, { uid: 'u1', now: NOW + 2 * DAY })).wishlist[0].state, 'ended');
  });

  it('refuses unknown, ended and badly named offers', async () => {
    const s = makeStore([deal('old', { endsAt: NOW - 1 }), deal('gone', { status: 'ended' })]);
    await rejectsWith(addToWishlist(s.store, { uid: 'u1', dealId: 'nope', now: NOW }), 'deal-not-found');
    await rejectsWith(addToWishlist(s.store, { uid: 'u1', dealId: 'old', now: NOW }), 'deal-ended');
    await rejectsWith(addToWishlist(s.store, { uid: 'u1', dealId: 'gone', now: NOW }), 'deal-ended');
    await rejectsWith(addToWishlist(s.store, { uid: 'u1', dealId: 'a/b', now: NOW }), 'deal-not-found');
    await rejectsWith(addToWishlist(s.store, { uid: 'u1', dealId: 7, now: NOW }), 'deal-not-found');
  });

  it(`holds at most ${MAX_WISHLIST} offers`, async () => {
    const deals = Array.from({ length: MAX_WISHLIST + 1 }, (_, i) => deal(`d${i}`));
    const s = makeStore(deals);
    for (let i = 0; i < MAX_WISHLIST; i++) await addToWishlist(s.store, { uid: 'u1', dealId: `d${i}`, now: NOW + i });
    await rejectsWith(addToWishlist(s.store, { uid: 'u1', dealId: `d${MAX_WISHLIST}`, now: NOW }), 'wishlist-full');
    await addToWishlist(s.store, { uid: 'u1', dealId: 'd0', now: NOW });
  });

  it('removes offers, and each customer has their own list', async () => {
    const s = makeStore([deal('a')]);
    await addToWishlist(s.store, { uid: 'u1', dealId: 'a', now: NOW });
    await addToWishlist(s.store, { uid: 'u2', dealId: 'a', now: NOW });
    await removeFromWishlist(s.store, { uid: 'u1', dealId: 'a' });
    await removeFromWishlist(s.store, { uid: 'u1', dealId: 'a' });
    assert.equal((await getMyProfile(s.store, { uid: 'u1', now: NOW })).wishlist.length, 0);
    assert.equal((await getMyProfile(s.store, { uid: 'u2', now: NOW })).wishlist.length, 1);
  });
});
