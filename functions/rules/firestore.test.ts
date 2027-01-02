// Firestore security rules tests. Run with `npm run test:rules` in functions/, which starts the
// Firestore and Storage emulators, runs these files and stops the emulators again.
// Clients only ever read; every write goes through Cloud Functions with the admin SDK.
import { after, before, beforeEach, describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';

const NOW = Date.now();
let env: RulesTestEnvironment;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-chowk-rules',
    firestore: { rules: readFileSync(join(__dirname, '../../firestore.rules'), 'utf8') },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('shops/MS2041').set({
      name: 'Meera Salon',
      category: 'Salon',
      pincode: '560102',
      address: 'HSR Layout',
      ownerUid: 'owner',
      createdAt: NOW,
    });
    await db.doc('deals/live1').set({ shopCode: 'MS2041', pincode: '560102', status: 'live', createdAt: NOW });
    await db.doc('deals/paused1').set({ shopCode: 'MS2041', pincode: '560102', status: 'paused', createdAt: NOW });
    await db.doc('deals/ended1').set({ shopCode: 'MS2041', pincode: '560102', status: 'ended', createdAt: NOW });
    await db.doc('redemptions/live1_alice').set({ dealId: 'live1', shopCode: 'MS2041', uid: 'alice', code: '4827' });
    await db.doc('users/alice').set({ phone: '+919876543210', name: 'Alice', whatsappOptIn: false });
    await db.doc('users/bob').set({ phone: '+919876500000', name: 'Bob', whatsappOptIn: false });
    await db.doc('users/alice/wishlist/live1').set({ dealId: 'live1', addedAt: NOW });
  });
});

const guest = () => env.unauthenticatedContext().firestore();
const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe('shops', () => {
  test('anyone can read a shop', async () => {
    await assertSucceeds(guest().doc('shops/MS2041').get());
    await assertSucceeds(as('alice').doc('shops/MS2041').get());
  });

  test('anyone can list shops', async () => {
    await assertSucceeds(guest().collection('shops').get());
  });
});

describe('deals', () => {
  test('anyone can read a live deal', async () => {
    await assertSucceeds(guest().doc('deals/live1').get());
    await assertSucceeds(as('alice').doc('deals/live1').get());
  });

  test('anyone can query live deals in a pincode', async () => {
    await assertSucceeds(
      guest().collection('deals').where('status', '==', 'live').where('pincode', '==', '560102').get(),
    );
  });

  test('paused and ended deals are not readable', async () => {
    await assertFails(guest().doc('deals/paused1').get());
    await assertFails(guest().doc('deals/ended1').get());
    await assertFails(as('owner').doc('deals/paused1').get());
  });

  test('a query that is not limited to live deals is refused', async () => {
    await assertFails(guest().collection('deals').get());
    await assertFails(guest().collection('deals').where('shopCode', '==', 'MS2041').get());
  });
});

describe('users', () => {
  test('a signed-in user can read their own document', async () => {
    await assertSucceeds(as('alice').doc('users/alice').get());
  });

  test("nobody can read another user's document", async () => {
    await assertFails(as('bob').doc('users/alice').get());
    await assertFails(guest().doc('users/alice').get());
  });

  test('nobody can list users', async () => {
    await assertFails(as('alice').collection('users').get());
    await assertFails(guest().collection('users').get());
  });

  test('wish lists are not readable by anyone, the owner included', async () => {
    await assertFails(as('alice').doc('users/alice/wishlist/live1').get());
    await assertFails(as('alice').collection('users/alice/wishlist').get());
    await assertFails(as('bob').doc('users/alice/wishlist/live1').get());
    await assertFails(guest().collection('users/alice/wishlist').get());
    await assertFails(as('alice').collectionGroup('wishlist').get());
  });
});

describe('redemptions', () => {
  test('a customer can read their own redemption', async () => {
    await assertSucceeds(as('alice').doc('redemptions/live1_alice').get());
  });

  test("other users and guests cannot read someone's redemption", async () => {
    await assertFails(as('bob').doc('redemptions/live1_alice').get());
    await assertFails(as('owner').doc('redemptions/live1_alice').get());
    await assertFails(guest().doc('redemptions/live1_alice').get());
  });

  test('redemptions cannot be listed across customers', async () => {
    await assertFails(as('bob').collection('redemptions').get());
    await assertFails(as('owner').collection('redemptions').where('shopCode', '==', 'MS2041').get());
  });
});

describe('no client writes', () => {
  const paths = [
    'shops/MS2041',
    'shops/NEW001',
    'deals/live1',
    'deals/new1',
    'redemptions/live1_alice',
    'redemptions/live1_bob',
    'users/alice',
    'users/bob',
    'users/alice/wishlist/live1',
    'users/alice/wishlist/new1',
    'anything/else',
  ];
  const actors: [string, () => ReturnType<typeof guest>][] = [
    ['guest', guest],
    ['alice', () => as('alice')],
    ['bob', () => as('bob')],
    ['shop owner', () => as('owner')],
  ];

  for (const [who, db] of actors) {
    test(`${who} cannot create, update or delete any document`, async () => {
      for (const path of paths) {
        const ref = db().doc(path);
        await assertFails(ref.set({ status: 'live', uid: 'alice', hacked: true }));
        await assertFails(ref.set({ hacked: true }, { merge: true }));
        await assertFails(ref.update({ hacked: true }));
        await assertFails(ref.delete());
      }
      await assertFails(db().collection('deals').add({ status: 'live' }));
    });
  }
});
