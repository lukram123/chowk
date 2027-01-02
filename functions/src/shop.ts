// Shop-side rules: listing a shop, running a deal, and checking customer codes.
// Pure and independent of Firestore, like redeem.ts. All times are epoch milliseconds.
import { PRO_OPEN_OFFERS, activePlan, openOfferLimit, type Plan } from './plans';
import type { DealStatus, RedemptionDoc } from './redeem';

export const CATEGORIES = ['Food', 'Grocery', 'Fashion', 'Salon', 'Electronics', 'Fitness', 'Other'] as const;

const DAY = 24 * 60 * 60 * 1000;
const INDIA_OFFSET = 5.5 * 60 * 60 * 1000;
/** A deal can run for at most this long from its start. */
export const MAX_DEAL_DAYS = 92;
/**
 * The most offers a shop can have running or paused at once, on Pro (Free runs FREE_OPEN_OFFERS).
 * Offers past their end date do not count.
 */
export const MAX_OPEN_OFFERS = PRO_OPEN_OFFERS;
/** How many ended offers the dashboard lists, newest first. */
export const ENDED_OFFERS_SHOWN = 10;

export type ShopFailure =
  | 'invalid-input'
  | 'already-registered'
  | 'no-shop'
  | 'too-many-offers'
  | 'plan-limit'
  | 'deal-not-found'
  | 'deal-ended'
  | 'code-not-found'
  | 'code-expired'
  | 'code-used';

export class ShopError extends Error {
  /** `field` names the offending input for 'invalid-input'. */
  constructor(
    public readonly reason: ShopFailure,
    public readonly field?: string,
  ) {
    super(field ? `${reason}: ${field}` : reason);
    this.name = 'ShopError';
  }
}

export interface ShopRecord {
  code: string;
  name: string;
  category: string;
  pincode: string;
  address: string;
  ownerUid: string;
  createdAt: number;
  /** Public address of the shop's photo, and its path in Cloud Storage. Optional. */
  photoUrl?: string | null;
  photoPath?: string | null;
  /** A Google Maps link to the shop. Optional. */
  mapsUrl?: string | null;
  /** Pro until planUntil; anything else is Free. Set only by the admin script (plans.ts). */
  plan?: Plan | null;
  planUntil?: number | null;
}

export interface DealRecord {
  id: string;
  shopCode: string;
  /** Copied from the shop when the deal is created, so the pincode feed needs only the deals. */
  shopName: string;
  shopCategory: string;
  pincode: string;
  headline: string;
  /** Short badge, e.g. "30% off". May be empty. */
  tag: string;
  terms: string[];
  status: DealStatus;
  startsAt: number;
  endsAt: number;
  oneUsePerCustomer: boolean;
  maxRedemptions: number | null;
  /** Customers who unlocked a code. */
  unlockedCount: number;
  /** Codes the shop marked as used. */
  usedCount: number;
  /** Of those, customers with no earlier used offer at this shop. */
  firstVisitCount: number;
  /** Shown first in the feed, with a badge, until this time. Set only by the admin script. */
  featuredUntil?: number | null;
  /** Optional photo of the offer, and its path in Cloud Storage. Set by setDealPhoto. */
  photoUrl?: string | null;
  photoPath?: string | null;
  /** Sum of the bill amounts the shop entered, in rupees. */
  billTotal: number;
  createdAt: number;
  updatedAt: number;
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

/** Reads and writes used inside one transaction. Every read must come before any write. */
export interface ShopStore {
  getShopByOwner(uid: string): Promise<ShopRecord | null>;
  shopExists(code: string): Promise<boolean>;
  listDeals(shopCode: string): Promise<DealRecord[]>;
  getDeal(id: string): Promise<DealRecord | null>;
  findRedemptionsByCode(shopCode: string, code: string): Promise<RedemptionDoc[]>;
  newDealId(): string;
  putShop(shop: ShopRecord): void;
  putDeal(deal: DealRecord): void;
  patchDeal(id: string, patch: Partial<DealRecord>): void;
  markUsed(redemption: RedemptionDoc, used: { usedAt: number; billAmount: number | null }): void;
}

// ---------- validation ----------

function text(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== 'string') throw new ShopError('invalid-input', field);
  const clean = value.trim().replace(/\s+/g, ' ');
  if (clean.length < min || clean.length > max) throw new ShopError('invalid-input', field);
  return clean;
}

function record(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new ShopError('invalid-input', 'input');
  return raw as Record<string, unknown>;
}

export function validateShopInput(raw: unknown): ShopInput {
  const input = record(raw);
  const category = text(input.category, 'category', 1, 30);
  if (!(CATEGORIES as readonly string[]).includes(category)) throw new ShopError('invalid-input', 'category');
  const pincode = text(input.pincode, 'pincode', 6, 6);
  if (!/^[1-9]\d{5}$/.test(pincode)) throw new ShopError('invalid-input', 'pincode');
  return {
    name: text(input.name, 'name', 2, 60),
    category,
    pincode,
    address: text(input.address, 'address', 5, 160),
  };
}

function headline(value: unknown): string {
  return text(value, 'headline', 5, 80);
}

function tag(value: unknown): string {
  return value === undefined || value === null ? '' : text(value, 'tag', 0, 16);
}

function terms(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ShopError('invalid-input', 'terms');
  const lines = value.map((line) => (typeof line === 'string' ? line.trim() : line)).filter((line) => line !== '');
  if (lines.length > 6) throw new ShopError('invalid-input', 'terms');
  return lines.map((line) => text(line, 'terms', 1, 100));
}

function timestamp(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ShopError('invalid-input', field);
  return Math.floor(value);
}

function maxRedemptions(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100_000) {
    throw new ShopError('invalid-input', 'maxRedemptions');
  }
  return value;
}

function flag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new ShopError('invalid-input', field);
  return value;
}

function checkDates(startsAt: number, endsAt: number, now: number): void {
  if (endsAt <= now || endsAt <= startsAt) throw new ShopError('invalid-input', 'endsAt');
  if (endsAt - startsAt > MAX_DEAL_DAYS * DAY) throw new ShopError('invalid-input', 'endsAt');
}

export function validateDealInput(raw: unknown, now: number): DealInput {
  const input = record(raw);
  const startsAt = timestamp(input.startsAt, 'startsAt');
  const endsAt = timestamp(input.endsAt, 'endsAt');
  // "Today" is sent as the start of the day, so allow a start up to a day in the past.
  if (startsAt < now - DAY) throw new ShopError('invalid-input', 'startsAt');
  checkDates(startsAt, endsAt, now);
  return {
    headline: headline(input.headline),
    tag: tag(input.tag),
    terms: terms(input.terms),
    startsAt,
    endsAt,
    oneUsePerCustomer: input.oneUsePerCustomer === undefined ? true : flag(input.oneUsePerCustomer, 'oneUsePerCustomer'),
    maxRedemptions: maxRedemptions(input.maxRedemptions),
  };
}

function validateDealPatch(raw: unknown, current: DealRecord, now: number): Partial<DealRecord> {
  const input = record(raw);
  const patch: Partial<DealRecord> = {};
  if (input.headline !== undefined) patch.headline = headline(input.headline);
  if (input.tag !== undefined) patch.tag = tag(input.tag);
  if (input.terms !== undefined) patch.terms = terms(input.terms);
  if (input.oneUsePerCustomer !== undefined) patch.oneUsePerCustomer = flag(input.oneUsePerCustomer, 'oneUsePerCustomer');
  if (input.maxRedemptions !== undefined) patch.maxRedemptions = maxRedemptions(input.maxRedemptions);
  if (input.endsAt !== undefined) {
    patch.endsAt = timestamp(input.endsAt, 'endsAt');
    checkDates(current.startsAt, patch.endsAt, now);
  }
  if (input.status !== undefined) {
    if (input.status !== 'live' && input.status !== 'paused' && input.status !== 'ended') {
      throw new ShopError('invalid-input', 'status');
    }
    patch.status = input.status;
  }
  return patch;
}

// ---------- shops ----------

/** Two letters from the shop name: initials of the first two words, or the first two letters. */
export function shopCodePrefix(name: string): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .split(' ')
    .filter(Boolean);
  const letters = words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? '').slice(0, 2);
  return (letters + 'SH').slice(0, 2);
}

export async function registerShop(
  store: ShopStore,
  args: { uid: string; input: unknown; now: number; randomDigits: () => string },
): Promise<ShopRecord> {
  const input = validateShopInput(args.input);
  if (await store.getShopByOwner(args.uid)) throw new ShopError('already-registered');

  const prefix = shopCodePrefix(input.name);
  let code = '';
  for (let attempt = 0; attempt < 25 && !code; attempt++) {
    const digits = args.randomDigits();
    if (!/^\d{4}$/.test(digits)) throw new Error(`randomDigits returned "${digits}", expected 4 digits`);
    if (!(await store.shopExists(prefix + digits))) code = prefix + digits;
  }
  if (!code) throw new Error(`Could not find a free shop code with prefix ${prefix}`);

  const shop: ShopRecord = { code, ...input, ownerUid: args.uid, createdAt: args.now };
  store.putShop(shop);
  return shop;
}

async function requireShop(store: Pick<ShopStore, 'getShopByOwner'>, uid: string): Promise<ShopRecord> {
  const shop = await store.getShopByOwner(uid);
  if (!shop) throw new ShopError('no-shop');
  return shop;
}

// ---------- deals ----------

/** Offers that are running, paused or yet to start: not ended, and not past their end date. */
export function openDeals(deals: DealRecord[], now: number): DealRecord[] {
  return deals.filter((d) => d.status !== 'ended' && d.endsAt >= now);
}

export async function createDeal(
  store: ShopStore,
  args: { uid: string; input: unknown; now: number },
): Promise<DealRecord> {
  const { now } = args;
  const input = validateDealInput(args.input, now);
  const shop = await requireShop(store, args.uid);

  // Free shops run one offer at a time, Pro shops up to MAX_OPEN_OFFERS.
  const limit = openOfferLimit(shop, now);
  if (openDeals(await store.listDeals(shop.code), now).length >= limit) {
    throw new ShopError(limit >= MAX_OPEN_OFFERS ? 'too-many-offers' : 'plan-limit');
  }

  const deal: DealRecord = {
    id: store.newDealId(),
    shopCode: shop.code,
    shopName: shop.name,
    shopCategory: shop.category,
    pincode: shop.pincode,
    ...input,
    status: 'live',
    unlockedCount: 0,
    usedCount: 0,
    firstVisitCount: 0,
    billTotal: 0,
    createdAt: now,
    updatedAt: now,
  };
  store.putDeal(deal);
  return deal;
}

export async function updateDeal(
  store: ShopStore,
  args: { uid: string; dealId: unknown; patch: unknown; now: number },
): Promise<void> {
  if (typeof args.dealId !== 'string' || !args.dealId || args.dealId.includes('/')) {
    throw new ShopError('deal-not-found');
  }
  const shop = await requireShop(store, args.uid);
  const deal = await store.getDeal(args.dealId);
  if (!deal || deal.shopCode !== shop.code) throw new ShopError('deal-not-found');
  if (deal.status === 'ended') throw new ShopError('deal-ended');

  const patch = validateDealPatch(args.patch, deal, args.now);
  store.patchDeal(deal.id, { ...patch, updatedAt: args.now });
}

// ---------- codes ----------

export interface CodeCheck {
  code: string;
  headline: string;
  firstVisit: boolean;
  expiresAt: number;
}

async function findUsableCode(
  store: ShopStore,
  shopCode: string,
  rawCode: unknown,
  now: number,
): Promise<RedemptionDoc> {
  const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : '';
  if (code.length !== 4) throw new ShopError('code-not-found');

  const matches = await store.findRedemptionsByCode(shopCode, code);
  const usable = matches.find((r) => r.status === 'unlocked' && r.expiresAt > now);
  if (usable) return usable;

  const latest = [...matches].sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!latest) throw new ShopError('code-not-found');
  throw new ShopError(latest.status === 'used' ? 'code-used' : 'code-expired');
}

export async function checkCode(
  store: ShopStore,
  args: { uid: string; code: unknown; now: number },
): Promise<CodeCheck> {
  const shop = await requireShop(store, args.uid);
  const redemption = await findUsableCode(store, shop.code, args.code, args.now);
  const deal = await store.getDeal(redemption.dealId);
  return {
    code: redemption.code,
    headline: deal?.headline ?? '',
    firstVisit: redemption.firstVisit,
    expiresAt: redemption.expiresAt,
  };
}

export async function markCodeUsed(
  store: ShopStore,
  args: { uid: string; code: unknown; billAmount: unknown; now: number },
): Promise<void> {
  let billAmount: number | null = null;
  if (args.billAmount !== undefined && args.billAmount !== null) {
    const amount = args.billAmount;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
      throw new ShopError('invalid-input', 'billAmount');
    }
    billAmount = Math.round(amount);
  }
  const shop = await requireShop(store, args.uid);
  const redemption = await findUsableCode(store, shop.code, args.code, args.now);
  store.markUsed(redemption, { usedAt: args.now, billAmount });
}

// ---------- dashboard ----------

/** Midnight in India at or before `now`. India has no daylight saving, so a fixed offset is exact. */
export function startOfIndiaDay(now: number): number {
  return Math.floor((now + INDIA_OFFSET) / DAY) * DAY - INDIA_OFFSET;
}

export interface DashboardReader {
  getShopByOwner(uid: string): Promise<ShopRecord | null>;
  listDeals(shopCode: string): Promise<DealRecord[]>;
  countUnlockedSince(shopCode: string, since: number): Promise<number>;
  /** Codes marked used since `since`, newest first. */
  listUsedSince(shopCode: string, since: number): Promise<RedemptionDoc[]>;
}

export interface Dashboard {
  shop: Omit<ShopRecord, 'ownerUid' | 'createdAt' | 'photoPath' | 'photoUrl' | 'mapsUrl' | 'plan' | 'planUntil'> & {
    photoUrl: string | null;
    mapsUrl: string | null;
    /** The plan in force now, its end (Pro only) and how many offers it can run at once. */
    plan: Plan;
    planUntil: number | null;
    maxOpenOffers: number;
  };
  /**
   * Every offer not yet ended (running, paused, upcoming, or past its end date but extendable),
   * then the most recent ended ones. Newest first within each group.
   */
  deals: DealRecord[];
  today: { unlocked: number; used: number; firstVisits: number };
  todaysRedemptions: Array<{
    code: string;
    dealId: string;
    usedAt: number;
    firstVisit: boolean;
    billAmount: number | null;
  }>;
}

export async function getDashboard(reader: DashboardReader, args: { uid: string; now: number }): Promise<Dashboard> {
  const shop = await requireShop(reader, args.uid);
  const since = startOfIndiaDay(args.now);
  const [deals, unlocked, used] = await Promise.all([
    reader.listDeals(shop.code),
    reader.countUnlockedSince(shop.code, since),
    reader.listUsedSince(shop.code, since),
  ]);
  const newestFirst = [...deals].sort((a, b) => b.createdAt - a.createdAt);
  const notEnded = newestFirst.filter((d) => d.status !== 'ended');
  const ended = newestFirst.filter((d) => d.status === 'ended').slice(0, ENDED_OFFERS_SHOWN);

  return {
    shop: {
      code: shop.code,
      name: shop.name,
      category: shop.category,
      pincode: shop.pincode,
      address: shop.address,
      photoUrl: shop.photoUrl ?? null,
      mapsUrl: shop.mapsUrl ?? null,
      plan: activePlan(shop, args.now),
      planUntil: activePlan(shop, args.now) === 'pro' ? (shop.planUntil ?? null) : null,
      maxOpenOffers: openOfferLimit(shop, args.now),
    },
    deals: [...notEnded, ...ended],
    today: { unlocked, used: used.length, firstVisits: used.filter((r) => r.firstVisit).length },
    todaysRedemptions: used.map((r) => ({
      code: r.code,
      dealId: r.dealId,
      usedAt: r.usedAt ?? 0,
      firstVisit: r.firstVisit,
      billAmount: r.billAmount ?? null,
    })),
  };
}

// ---------- shop photo and map link (both optional) ----------

/** Largest photo accepted, after the shop app has shrunk it. */
export const MAX_PHOTO_BYTES = 1_500_000;
export const MAX_MAPS_URL_LENGTH = 500;

const MAPS_HOSTS = /^(?:(?:www\.)?google\.(?:com|co\.in)|maps\.google\.(?:com|co\.in))$/;

/** True for a Google Maps address: a maps.app.goo.gl share link, or a /maps page on google.com or google.co.in. */
export function isGoogleMapsUrl(url: URL): boolean {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if (host === 'maps.app.goo.gl') return url.pathname.length > 1;
  if (host === 'goo.gl') return url.pathname.startsWith('/maps');
  if (MAPS_HOSTS.test(host)) return host.startsWith('maps.') || url.pathname.startsWith('/maps');
  return false;
}

/**
 * The Google Maps link in what the owner pasted, which is often a whole share message
 * ("Meera Salon https://maps.app.goo.gl/..."). Empty or null clears the link.
 */
export function parseMapsUrl(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') throw new ShopError('invalid-input', 'mapsUrl');
  const pasted = raw.trim();
  if (pasted === '') return null;
  const found = pasted.match(/https?:\/\/\S+/i)?.[0] ?? (/^[\w.-]+\.[a-z]{2,}\/\S*$/i.test(pasted) ? `https://${pasted}` : '');
  let url: URL;
  try {
    url = new URL(found.replace(/^http:/i, 'https:'));
  } catch {
    throw new ShopError('invalid-input', 'mapsUrl');
  }
  if (!isGoogleMapsUrl(url) || url.href.length > MAX_MAPS_URL_LENGTH) throw new ShopError('invalid-input', 'mapsUrl');
  return url.href;
}

export type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp';

/** Recognises a photo by its first bytes rather than trusting what the client says it is. */
export function photoType(bytes: Uint8Array): PhotoType | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (bytes.length > 3 && starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (bytes.length > 8 && starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (bytes.length > 12 && starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

/** Decodes the base64 photo the shop app sends, with or without a data: prefix. */
export function decodePhoto(raw: unknown): { bytes: Uint8Array; type: PhotoType } {
  if (typeof raw !== 'string') throw new ShopError('invalid-input', 'photo');
  const base64 = raw.replace(/^data:image\/[a-z]+;base64,/i, '').replace(/\s+/g, '');
  if (base64.length === 0 || base64.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
    throw new ShopError('invalid-input', 'photo');
  }
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
  const type = photoType(bytes);
  if (!type || bytes.length > MAX_PHOTO_BYTES) throw new ShopError('invalid-input', 'photo');
  return { bytes, type };
}

/** Saves and deletes photo files. `save` returns the address customers load the photo from. */
export interface PhotoStore {
  save(path: string, bytes: Uint8Array, type: PhotoType): Promise<string>;
  remove(path: string): Promise<void>;
}

export interface ProfileStore {
  getShopByOwner(uid: string): Promise<ShopRecord | null>;
  patchShop(code: string, patch: Pick<ShopRecord, 'photoUrl' | 'photoPath'> | Pick<ShopRecord, 'mapsUrl'>): Promise<void>;
}

/** Sets or clears the shop's Google Maps link. Returns the link as saved. */
export async function setShopMapsUrl(
  store: ProfileStore,
  args: { uid: string; mapsUrl: unknown },
): Promise<string | null> {
  const mapsUrl = parseMapsUrl(args.mapsUrl);
  const shop = await requireShop(store, args.uid);
  await store.patchShop(shop.code, { mapsUrl });
  return mapsUrl;
}

/**
 * Replaces the shop's photo, or removes it when `image` is null. The new file is saved under a
 * new name before the shop points at it, and the old file is deleted last, so customers never
 * see a broken photo. Returns the new photo's address.
 */
export async function setShopPhoto(
  store: ProfileStore,
  photos: PhotoStore,
  args: { uid: string; image: unknown; now: number },
): Promise<string | null> {
  const photo = args.image === null ? null : decodePhoto(args.image);
  const shop = await requireShop(store, args.uid);
  return replacePhoto(photos, photo, `shops/${shop.code}/photo-${args.now}`, shop.photoPath, (patch) =>
    store.patchShop(shop.code, patch),
  );
}

/** Saves the new photo (if any), points the record at it, then deletes the old file. */
async function replacePhoto(
  photos: PhotoStore,
  photo: { bytes: Uint8Array; type: PhotoType } | null,
  pathWithoutExt: string,
  oldPath: string | null | undefined,
  point: (patch: { photoUrl: string | null; photoPath: string | null }) => Promise<void>,
): Promise<string | null> {
  let photoUrl: string | null = null;
  let photoPath: string | null = null;
  if (photo) {
    const ext = photo.type === 'image/jpeg' ? 'jpg' : photo.type.slice('image/'.length);
    photoPath = `${pathWithoutExt}.${ext}`;
    photoUrl = await photos.save(photoPath, photo.bytes, photo.type);
  }
  await point({ photoUrl, photoPath });
  if (oldPath && oldPath !== photoPath) {
    try {
      await photos.remove(oldPath);
    } catch {
      // A leftover file costs a little storage and is not shown anywhere.
    }
  }
  return photoUrl;
}

export interface DealPhotoStore {
  getShopByOwner(uid: string): Promise<ShopRecord | null>;
  getDeal(id: string): Promise<DealRecord | null>;
  patchDealPhoto(id: string, patch: { photoUrl: string | null; photoPath: string | null }): Promise<void>;
}

/**
 * Adds, replaces or removes (image null) the photo of one of the owner's offers. Ended offers
 * cannot be changed. Returns the new photo's address.
 */
export async function setDealPhoto(
  store: DealPhotoStore,
  photos: PhotoStore,
  args: { uid: string; dealId: unknown; image: unknown; now: number },
): Promise<string | null> {
  const dealId = args.dealId;
  if (typeof dealId !== 'string' || dealId.length === 0 || dealId.length > 100 || dealId.includes('/')) {
    throw new ShopError('deal-not-found');
  }
  const photo = args.image === null ? null : decodePhoto(args.image);
  const shop = await requireShop(store, args.uid);
  const deal = await store.getDeal(dealId);
  if (!deal || deal.shopCode !== shop.code) throw new ShopError('deal-not-found');
  if (deal.status === 'ended') throw new ShopError('deal-ended');
  return replacePhoto(photos, photo, `shops/${shop.code}/deals/${deal.id}/photo-${args.now}`, deal.photoPath, (patch) =>
    store.patchDealPhoto(deal.id, patch),
  );
}
