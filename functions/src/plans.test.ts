import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FREE_OPEN_OFFERS,
  MAX_FEATURED_PER_PINCODE,
  PRO_OPEN_OFFERS,
  PlanError,
  activePlan,
  endOfIndiaDayAfter,
  isFeatured,
  openOfferLimit,
  setFeatured,
  setPlan,
  type AdminDeal,
  type AdminShop,
  type AdminStore,
} from './plans';

const DAY = 24 * 60 * 60 * 1000;
// 2 Jan 2027, 12:30 pm in India.
const NOW = Date.UTC(2027, 0, 2, 7, 0);

function makeStore(shops: AdminShop[], deals: AdminDeal[]) {
  const store: AdminStore = {
    async getShop(code) {
      return shops.find((s) => s.code === code) ?? null;
    },
    async setShopPlan(code, plan, planUntil) {
      const shop = shops.find((s) => s.code === code);
      if (shop) Object.assign(shop, { plan, planUntil });
    },
    async getDeal(id) {
      return deals.find((d) => d.id === id) ?? null;
    },
    async listFeatured(pincode, now) {
      return deals.filter((d) => d.pincode === pincode && isFeatured(d, now));
    },
    async setFeatured(id, featuredUntil) {
      const deal = deals.find((d) => d.id === id);
      if (deal) deal.featuredUntil = featuredUntil;
    },
  };
  return store;
}

const shop = (): AdminShop => ({ code: 'MS2041', name: 'Meera Salon', pincode: '560102' });
const deal = (id: string, over: Partial<AdminDeal> = {}): AdminDeal => ({
  id,
  shopCode: 'MS2041',
  pincode: '560102',
  headline: `Offer ${id}`,
  status: 'live',
  endsAt: NOW + 20 * DAY,
  ...over,
});
const rejects = (p: Promise<unknown>, reason: string) =>
  assert.rejects(p, (err: unknown) => err instanceof PlanError && err.reason === reason);

describe('activePlan and limits', () => {
  it('is Free unless Pro has not run out', () => {
    assert.equal(activePlan({}, NOW), 'free');
    assert.equal(activePlan({ plan: 'pro', planUntil: NOW + 1 }, NOW), 'pro');
    assert.equal(activePlan({ plan: 'pro', planUntil: NOW - 1 }, NOW), 'free');
    assert.equal(activePlan({ plan: 'pro', planUntil: null }, NOW), 'pro');
    assert.equal(openOfferLimit({}, NOW), FREE_OPEN_OFFERS);
    assert.equal(openOfferLimit({ plan: 'pro', planUntil: NOW + 1 }, NOW), PRO_OPEN_OFFERS);
  });

  it('ends a period at the end of an India day', () => {
    const end = endOfIndiaDayAfter(NOW, 0);
    // 11:59:59.999 pm on 2 Jan in India = 18:29:59.999 UTC.
    assert.equal(new Date(end).toISOString(), '2027-01-02T18:29:59.999Z');
    assert.equal(endOfIndiaDayAfter(NOW, 30) - end, 30 * DAY);
  });
});

describe('setPlan', () => {
  it('puts a shop on Pro to the end of the last day, and back on Free', async () => {
    const s = shop();
    const store = makeStore([s], []);
    const pro = await setPlan(store, { shopCode: 'MS2041', plan: 'pro', days: '30', now: NOW });
    assert.equal(pro.planUntil, endOfIndiaDayAfter(NOW, 30));
    assert.equal(activePlan(s, NOW + 30 * DAY), 'pro');
    assert.deepEqual(await setPlan(store, { shopCode: 'MS2041', plan: 'free', now: NOW }), { plan: 'free', planUntil: null });
    assert.equal(activePlan(s, NOW), 'free');
  });

  it('refuses unknown shops, plans and day counts', async () => {
    const store = makeStore([shop()], []);
    await rejects(setPlan(store, { shopCode: 'XX0000', plan: 'pro', days: 30, now: NOW }), 'shop-not-found');
    await rejects(setPlan(store, { shopCode: 'MS2041', plan: 'gold', days: 30, now: NOW }), 'invalid-input');
    for (const days of [0, -1, 1.5, 401, 'ten', undefined]) {
      await rejects(setPlan(store, { shopCode: 'MS2041', plan: 'pro', days, now: NOW }), 'invalid-input');
    }
  });
});

describe('setFeatured', () => {
  it('features to the end of the last day, never past the offer end, and stops with 0', async () => {
    const d = deal('a', { endsAt: NOW + 3 * DAY });
    const store = makeStore([shop()], [d]);
    assert.equal(await setFeatured(store, { dealId: 'a', days: 1, now: NOW }), endOfIndiaDayAfter(NOW, 0));
    assert.equal(await setFeatured(store, { dealId: 'a', days: 7, now: NOW }), d.endsAt);
    assert.equal(await setFeatured(store, { dealId: 'a', days: '0', now: NOW }), null);
    assert.equal(d.featuredUntil, null);
  });

  it(`allows at most ${MAX_FEATURED_PER_PINCODE} featured offers in a pincode`, async () => {
    const deals = ['a', 'b', 'c', 'd', 'e'].map((id) => deal(id));
    deals.push(deal('other', { pincode: '560034' }));
    const store = makeStore([shop()], deals);
    for (const id of ['a', 'b', 'c', 'd']) await setFeatured(store, { dealId: id, days: 7, now: NOW });
    await rejects(setFeatured(store, { dealId: 'e', days: 7, now: NOW }), 'featured-full');
    // Re-featuring one already featured, and another pincode, are fine.
    await setFeatured(store, { dealId: 'a', days: 3, now: NOW });
    await setFeatured(store, { dealId: 'other', days: 3, now: NOW });
    // Once one runs out there is room again.
    await setFeatured(store, { dealId: 'e', days: 7, now: NOW + 8 * DAY });
  });

  it('refuses unknown and ended offers and bad day counts', async () => {
    const store = makeStore([shop()], [deal('old', { status: 'ended' }), deal('past', { endsAt: NOW - 1 }), deal('ok')]);
    await rejects(setFeatured(store, { dealId: 'nope', days: 1, now: NOW }), 'deal-not-found');
    await rejects(setFeatured(store, { dealId: 'old', days: 1, now: NOW }), 'deal-ended');
    await rejects(setFeatured(store, { dealId: 'past', days: 1, now: NOW }), 'deal-ended');
    await rejects(setFeatured(store, { dealId: 'ok', days: 32, now: NOW }), 'invalid-input');
  });
});
