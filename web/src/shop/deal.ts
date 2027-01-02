// Small pure helpers about an offer's state, shared by the shop screens.
import { formatDay, fromIndiaDateInput, toIndiaDateInput } from '../format';
import { t } from '../i18n';
import type { ShopDealDetail, ShopProfile } from './types';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Where an offer stands right now. 'expired' means its end date has passed but
 * nobody ended it, so it can still be extended.
 */
export type DealPhase = 'scheduled' | 'live' | 'paused' | 'expired' | 'ended';

export function dealPhase(deal: Pick<ShopDealDetail, 'status' | 'startsAt' | 'endsAt'>, now: number): DealPhase {
  if (deal.status === 'ended') return 'ended';
  if (deal.endsAt < now) return 'expired';
  if (deal.status === 'paused') return 'paused';
  return deal.startsAt > now ? 'scheduled' : 'live';
}

/** The new end when an offer is extended by `days`: counted from its end date, or from today if that has passed. */
export function extendedEnd(endsAt: number, now: number, days: number): number {
  const base = Math.max(endsAt, now);
  return fromIndiaDateInput(toIndiaDateInput(base + days * DAY), true) as number;
}

/** Offers a customer can see now or soon, or that are paused: the ones the owner is running. */
export function isRunning(phase: DealPhase): boolean {
  return phase === 'live' || phase === 'paused' || phase === 'scheduled';
}

/** The address of a screen about one offer, e.g. offerHash('results', id). */
export function offerHash(screen: 'offer' | 'results', dealId: string): string {
  return `#${screen}/${encodeURIComponent(dealId)}`;
}

/** Ready-to-paste text for a WhatsApp post about the shop's offers, in the order given. */
export function shareText(
  shop: ShopProfile,
  deals: Array<Pick<ShopDealDetail, 'headline' | 'endsAt'>>,
  link: string,
): string {
  const scan = t('share.scan', { link });
  if (deals.length === 1) {
    const [deal] = deals;
    return [
      t('share.oneOffer', { offer: deal.headline, shop: shop.name, pincode: shop.pincode }),
      t('share.validTill', { date: formatDay(deal.endsAt) }),
      scan,
    ].join('\n');
  }
  return [
    t('share.offersAt', { shop: shop.name, pincode: shop.pincode }),
    ...deals.map((deal) => t('share.line', { offer: deal.headline, date: formatDay(deal.endsAt) })),
    scan,
  ].join('\n');
}
