import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_PHOTO_BYTES,
  ShopError,
  decodePhoto,
  parseMapsUrl,
  photoType,
  setDealPhoto,
  setShopMapsUrl,
  setShopPhoto,
  type DealPhotoStore,
  type DealRecord,
  type PhotoStore,
  type ProfileStore,
  type ShopRecord,
} from './shop';

const NOW = Date.UTC(2026, 11, 21, 5, 0);

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50];

const base64 = (bytes: number[]) => Buffer.from(bytes).toString('base64');

function rejects(fn: () => unknown, field: string) {
  assert.throws(fn, (err: unknown) => err instanceof ShopError && err.reason === 'invalid-input' && err.field === field);
}

describe('parseMapsUrl', () => {
  it('accepts Google Maps share links and pages', () => {
    for (const url of [
      'https://maps.app.goo.gl/AbC123xyz',
      'https://goo.gl/maps/AbC123',
      'https://www.google.com/maps/place/Meera+Salon/@12.91,77.64,17z',
      'https://www.google.co.in/maps/search/?api=1&query=12.9123,77.6412',
      'https://maps.google.com/?q=12.9,77.6',
    ]) {
      assert.equal(parseMapsUrl(url), new URL(url).href, url);
    }
  });

  it('pulls the link out of a pasted share message and upgrades http', () => {
    assert.equal(parseMapsUrl('Meera Salon\nhttps://maps.app.goo.gl/AbC123 '), 'https://maps.app.goo.gl/AbC123');
    assert.equal(parseMapsUrl('http://maps.app.goo.gl/AbC123'), 'https://maps.app.goo.gl/AbC123');
    assert.equal(parseMapsUrl('maps.app.goo.gl/AbC123'), 'https://maps.app.goo.gl/AbC123');
  });

  it('clears the link when empty', () => {
    assert.equal(parseMapsUrl(''), null);
    assert.equal(parseMapsUrl('   '), null);
    assert.equal(parseMapsUrl(null), null);
  });

  it('refuses anything that is not Google Maps', () => {
    for (const bad of [
      'https://example.com/maps',
      'https://www.google.com/search?q=salon',
      'https://maps.app.goo.gl/',
      'https://google.com.evil.example/maps',
      'https://user@maps.app.goo.gl/x',
      'javascript:alert(1)',
      'near the bus stop',
      `https://maps.app.goo.gl/${'a'.repeat(600)}`,
      42,
    ]) {
      rejects(() => parseMapsUrl(bad), 'mapsUrl');
    }
  });
});

describe('photoType and decodePhoto', () => {
  it('recognises JPEG, PNG and WebP by their first bytes', () => {
    assert.equal(photoType(Uint8Array.from(JPEG)), 'image/jpeg');
    assert.equal(photoType(Uint8Array.from(PNG)), 'image/png');
    assert.equal(photoType(Uint8Array.from(WEBP)), 'image/webp');
    assert.equal(photoType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  });

  it('decodes base64 with or without a data: prefix', () => {
    assert.equal(decodePhoto(base64(JPEG)).type, 'image/jpeg');
    assert.equal(decodePhoto(`data:image/jpeg;base64,${base64(JPEG)}`).bytes.length, JPEG.length);
  });

  it('refuses other files, bad base64 and photos that are too large', () => {
    rejects(() => decodePhoto(Buffer.from('GIF89a....').toString('base64')), 'photo');
    rejects(() => decodePhoto('not base64!'), 'photo');
    rejects(() => decodePhoto(''), 'photo');
    rejects(() => decodePhoto(123), 'photo');
    const big = Buffer.alloc(MAX_PHOTO_BYTES + 1);
    Buffer.from(JPEG).copy(big);
    rejects(() => decodePhoto(big.toString('base64')), 'photo');
  });
});

function makeStores(shop: ShopRecord | null) {
  const patches: unknown[] = [];
  const saved: string[] = [];
  const removed: string[] = [];
  let current = shop;
  const store: ProfileStore = {
    async getShopByOwner(uid) {
      return current && current.ownerUid === uid ? current : null;
    },
    async patchShop(code, patch) {
      assert.equal(code, 'MS2041');
      patches.push(patch);
      if (current) current = { ...current, ...patch };
    },
  };
  const photos: PhotoStore = {
    async save(path) {
      saved.push(path);
      return `https://photos.example/${path}`;
    },
    async remove(path) {
      removed.push(path);
    },
  };
  return { store, photos, patches, saved, removed, shop: () => current };
}

const meera: ShopRecord = {
  code: 'MS2041',
  name: 'Meera Salon',
  category: 'Salon',
  pincode: '560102',
  address: '',
  ownerUid: 'owner1',
  createdAt: NOW,
};

describe('setShopMapsUrl', () => {
  it('saves and clears the link for the owner shop', async () => {
    const s = makeStores(meera);
    assert.equal(await setShopMapsUrl(s.store, { uid: 'owner1', mapsUrl: 'https://maps.app.goo.gl/X1' }), 'https://maps.app.goo.gl/X1');
    assert.equal(s.shop()?.mapsUrl, 'https://maps.app.goo.gl/X1');
    assert.equal(await setShopMapsUrl(s.store, { uid: 'owner1', mapsUrl: '' }), null);
    assert.equal(s.shop()?.mapsUrl, null);
  });

  it('needs a shop and a valid link', async () => {
    await assert.rejects(setShopMapsUrl(makeStores(null).store, { uid: 'owner1', mapsUrl: '' }), { reason: 'no-shop' });
    const s = makeStores(meera);
    await assert.rejects(setShopMapsUrl(s.store, { uid: 'owner1', mapsUrl: 'https://example.com' }), { field: 'mapsUrl' });
    assert.equal(s.patches.length, 0);
  });
});

describe('setShopPhoto', () => {
  it('saves a new photo under a new name, then deletes the old one', async () => {
    const s = makeStores({ ...meera, photoUrl: 'https://photos.example/old', photoPath: 'shops/MS2041/photo-1.jpg' });
    const url = await setShopPhoto(s.store, s.photos, { uid: 'owner1', image: base64(PNG), now: NOW });
    assert.equal(url, `https://photos.example/shops/MS2041/photo-${NOW}.png`);
    assert.deepEqual(s.saved, [`shops/MS2041/photo-${NOW}.png`]);
    assert.equal(s.shop()?.photoPath, `shops/MS2041/photo-${NOW}.png`);
    assert.deepEqual(s.removed, ['shops/MS2041/photo-1.jpg']);
  });

  it('removes the photo when given null', async () => {
    const s = makeStores({ ...meera, photoUrl: 'https://photos.example/old', photoPath: 'shops/MS2041/photo-1.jpg' });
    assert.equal(await setShopPhoto(s.store, s.photos, { uid: 'owner1', image: null, now: NOW }), null);
    assert.deepEqual(s.patches, [{ photoUrl: null, photoPath: null }]);
    assert.deepEqual(s.saved, []);
    assert.deepEqual(s.removed, ['shops/MS2041/photo-1.jpg']);
  });

  it('keeps the shop as it was when the photo is refused', async () => {
    const s = makeStores(meera);
    await assert.rejects(setShopPhoto(s.store, s.photos, { uid: 'owner1', image: 'nope', now: NOW }), { field: 'photo' });
    assert.deepEqual([s.saved, s.patches], [[], []]);
  });

  it('still succeeds when the old file cannot be deleted', async () => {
    const s = makeStores({ ...meera, photoPath: 'shops/MS2041/photo-1.jpg' });
    s.photos.remove = async () => {
      throw new Error('storage down');
    };
    assert.ok(await setShopPhoto(s.store, s.photos, { uid: 'owner1', image: base64(JPEG), now: NOW }));
  });
});

describe('setDealPhoto', () => {
  const deal = (over: Partial<DealRecord> = {}): DealRecord => ({
    id: 'deal1',
    shopCode: 'MS2041',
    shopName: 'Meera Salon',
    shopCategory: 'Salon',
    pincode: '560102',
    headline: 'Flat 30% off',
    tag: '30% off',
    terms: [],
    status: 'live',
    startsAt: NOW,
    endsAt: NOW + 86_400_000,
    oneUsePerCustomer: true,
    maxRedemptions: null,
    unlockedCount: 0,
    usedCount: 0,
    firstVisitCount: 0,
    billTotal: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  });

  function dealStores(d: DealRecord | null) {
    const s = makeStores(meera);
    const patches: unknown[] = [];
    const store: DealPhotoStore = {
      getShopByOwner: s.store.getShopByOwner,
      async getDeal(id) {
        return d && d.id === id ? d : null;
      },
      async patchDealPhoto(id, patch) {
        assert.equal(id, 'deal1');
        patches.push(patch);
      },
    };
    return { store, photos: s.photos, saved: s.saved, removed: s.removed, patches };
  }

  it('saves the photo under the offer and replaces the old one', async () => {
    const s = dealStores(deal({ photoPath: 'shops/MS2041/deals/deal1/photo-1.jpg' }));
    const url = await setDealPhoto(s.store, s.photos, { uid: 'owner1', dealId: 'deal1', image: base64(JPEG), now: NOW });
    assert.equal(url, `https://photos.example/shops/MS2041/deals/deal1/photo-${NOW}.jpg`);
    assert.deepEqual(s.patches, [{ photoUrl: url, photoPath: `shops/MS2041/deals/deal1/photo-${NOW}.jpg` }]);
    assert.deepEqual(s.removed, ['shops/MS2041/deals/deal1/photo-1.jpg']);
  });

  it('removes the photo when given null', async () => {
    const s = dealStores(deal({ photoPath: 'shops/MS2041/deals/deal1/photo-1.jpg' }));
    assert.equal(await setDealPhoto(s.store, s.photos, { uid: 'owner1', dealId: 'deal1', image: null, now: NOW }), null);
    assert.deepEqual(s.patches, [{ photoUrl: null, photoPath: null }]);
  });

  it("refuses other shops' offers, ended offers and bad ids", async () => {
    const other = dealStores(deal({ shopCode: 'AB1007' }));
    await assert.rejects(setDealPhoto(other.store, other.photos, { uid: 'owner1', dealId: 'deal1', image: null, now: NOW }), { reason: 'deal-not-found' });
    const ended = dealStores(deal({ status: 'ended' }));
    await assert.rejects(setDealPhoto(ended.store, ended.photos, { uid: 'owner1', dealId: 'deal1', image: base64(JPEG), now: NOW }), { reason: 'deal-ended' });
    assert.deepEqual(ended.saved, []);
    for (const dealId of ['', 'a/b', 42]) {
      const s = dealStores(deal());
      await assert.rejects(setDealPhoto(s.store, s.photos, { uid: 'owner1', dealId, image: null, now: NOW }), { reason: 'deal-not-found' });
    }
  });
});
