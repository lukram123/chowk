// Cloud Storage security rules tests. Run with `npm run test:rules` in functions/.
// Shop and offer photos are written by Cloud Functions with the admin SDK and shown through
// download-token links, so no client may read, list or write the bucket directly.
import { after, before, beforeEach, describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const EXISTING = ['shops/MS2041/photo.jpg', 'shops/MS2041/deals/live1/photo.jpg'];
let env: RulesTestEnvironment;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-chowk-rules',
    storage: { rules: readFileSync(join(__dirname, '../../storage.rules'), 'utf8') },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const path of EXISTING) {
      await ctx.storage().ref(path).put(JPEG, { contentType: 'image/jpeg' }).then(() => undefined);
    }
  });
});

const actors: [string, () => ReturnType<ReturnType<RulesTestEnvironment['unauthenticatedContext']>['storage']>][] = [
  ['guest', () => env.unauthenticatedContext().storage()],
  ['a customer', () => env.authenticatedContext('alice').storage()],
  ['the shop owner', () => env.authenticatedContext('owner').storage()],
];

describe('storage', () => {
  for (const [who, storage] of actors) {
    test(`${who} cannot read existing photos`, async () => {
      for (const path of EXISTING) {
        await assertFails(storage().ref(path).getDownloadURL());
        await assertFails(storage().ref(path).getMetadata());
      }
    });

    test(`${who} cannot list the bucket`, async () => {
      await assertFails(storage().ref('shops/MS2041').listAll());
      await assertFails(storage().ref('').listAll());
    });

    test(`${who} cannot upload, overwrite or delete`, async () => {
      for (const path of [...EXISTING, 'shops/NEW001/photo.jpg', 'anything.jpg']) {
        await assertFails(
          storage().ref(path).put(JPEG, { contentType: 'image/jpeg' }).then(() => undefined),
        );
      }
      for (const path of EXISTING) {
        await assertFails(storage().ref(path).updateMetadata({ cacheControl: 'no-store' }));
        await assertFails(storage().ref(path).delete());
      }
    });
  }
});
