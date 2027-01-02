// Admin commands for running Chowk's plans and featured offers, from a laptop.
//
//   npm run admin -- shops                     every shop with its plan and end date
//   npm run admin -- offers MS2041             a shop's offers with their ids
//   npm run admin -- pro MS2041 30             Pro for 30 days (to the end of the 30th day)
//   npm run admin -- free MS2041               back to Free
//   npm run admin -- feature <offer id> 7      featured for 7 days (today counts as day 1)
//   npm run admin -- unfeature <offer id>
//   npm run admin -- featured 560102           offers featured now in a pincode
//
// Production: sign in once with `gcloud auth application-default login`, then run with
// GOOGLE_CLOUD_PROJECT=chowk-prod (or chowk-staging). Emulators: use `npm run admin:emulator`.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { PlanError, activePlan, isFeatured, setFeatured, setPlan, type AdminDeal, type AdminStore, type Plan } from './plans';

initializeApp();
const db = getFirestore();

const istDate = (ms: number) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(ms);

function toDeal(id: string, d: Record<string, unknown>): AdminDeal {
  return {
    id,
    shopCode: String(d.shopCode ?? ''),
    pincode: String(d.pincode ?? ''),
    headline: String(d.headline ?? ''),
    status: d.status === 'paused' || d.status === 'ended' ? d.status : 'live',
    endsAt: Number(d.endsAt ?? 0),
    featuredUntil: typeof d.featuredUntil === 'number' ? d.featuredUntil : null,
  };
}

const store: AdminStore = {
  async getShop(code) {
    const snap = await db.doc(`shops/${code}`).get();
    if (!snap.exists) return null;
    const d = snap.data() ?? {};
    return {
      code: snap.id,
      name: String(d.name ?? ''),
      pincode: String(d.pincode ?? ''),
      plan: d.plan === 'pro' ? 'pro' : 'free',
      planUntil: typeof d.planUntil === 'number' ? d.planUntil : null,
    };
  },
  async setShopPlan(code, plan: Plan, planUntil) {
    await db.doc(`shops/${code}`).update({ plan, planUntil });
  },
  async getDeal(id) {
    const snap = await db.doc(`deals/${id}`).get();
    return snap.exists ? toDeal(snap.id, snap.data() ?? {}) : null;
  },
  async listFeatured(pincode, now) {
    // Equality only, so no extra index is needed; featured offers are few.
    const snap = await db.collection('deals').where('pincode', '==', pincode).get();
    return snap.docs.map((d) => toDeal(d.id, d.data())).filter((d) => isFeatured(d, now));
  },
  async setFeatured(dealId, featuredUntil) {
    await db.doc(`deals/${dealId}`).update({ featuredUntil, updatedAt: Date.now() });
  },
};

async function main(argv: string[]): Promise<void> {
  const [command, a, b] = argv;
  const now = Date.now();
  switch (command) {
    case 'shops': {
      const snap = await db.collection('shops').get();
      for (const doc of snap.docs) {
        const d = doc.data();
        const plan = activePlan({ plan: d.plan === 'pro' ? 'pro' : 'free', planUntil: d.planUntil ?? null }, now);
        const until = plan === 'pro' && typeof d.planUntil === 'number' ? ` until ${istDate(d.planUntil)}` : '';
        console.log(`${doc.id}  ${String(d.name ?? '').padEnd(28)} ${plan.toUpperCase()}${until}`);
      }
      return;
    }
    case 'offers': {
      if (!a) throw new Error('Usage: offers <shop code>');
      const snap = await db.collection('deals').where('shopCode', '==', a.toUpperCase()).get();
      for (const doc of snap.docs) {
        const d = toDeal(doc.id, doc.data());
        const featured = isFeatured(d, now) && d.featuredUntil ? `  FEATURED until ${istDate(d.featuredUntil)}` : '';
        console.log(`${d.id}  ${d.status.padEnd(6)} ends ${istDate(d.endsAt)}  ${d.headline}${featured}`);
      }
      return;
    }
    case 'pro': {
      const result = await setPlan(store, { shopCode: String(a ?? '').toUpperCase(), plan: 'pro', days: b, now });
      console.log(`${a?.toUpperCase()} is on Pro until ${istDate(result.planUntil ?? now)}.`);
      return;
    }
    case 'free':
      await setPlan(store, { shopCode: String(a ?? '').toUpperCase(), plan: 'free', now });
      console.log(`${a?.toUpperCase()} is on Free.`);
      return;
    case 'feature': {
      const until = await setFeatured(store, { dealId: String(a ?? ''), days: b, now });
      console.log(`Featured until ${istDate(until ?? now)}.`);
      return;
    }
    case 'unfeature':
      await setFeatured(store, { dealId: String(a ?? ''), days: 0, now });
      console.log('No longer featured.');
      return;
    case 'featured': {
      if (!a) throw new Error('Usage: featured <pincode>');
      for (const d of await store.listFeatured(a, now)) {
        console.log(`${d.id}  ${d.shopCode}  until ${istDate(d.featuredUntil ?? now)}  ${d.headline}`);
      }
      return;
    }
    default:
      console.log('Commands: shops | offers <shop> | pro <shop> <days> | free <shop> | feature <offer id> <days> | unfeature <offer id> | featured <pincode>');
  }
}

main(process.argv.slice(2)).catch((err: unknown) => {
  console.error(err instanceof PlanError ? `Not done: ${err.message}` : err);
  process.exitCode = 1;
});
