// The offer card used in the pincode feed and in a shop's list of offers.
import { t } from './i18n';
import { h, icon } from './ui';

export interface OfferCardContent {
  href: string;
  /** Short badge, e.g. "30% off". May be empty. */
  tag: string;
  /** Small text at the right of the band, e.g. the category. May be empty. */
  bandNote: string;
  /** Line above the headline, e.g. the shop name. May be empty. */
  eyebrow: string;
  headline: string;
  /** e.g. "Ends tomorrow". */
  meta: string;
  /** Optional offer photo, already checked with photoSrc. Replaces the plain band. */
  photo?: string | null;
  /** Marks a paid featured offer with a badge. */
  featured?: boolean;
}

export function offerCard(content: OfferCardContent): HTMLElement {
  return h(
    'a',
    { class: content.featured ? 'offer-card featured' : 'offer-card', href: content.href },
    h(
      'div',
      { class: content.photo ? 'offer-band with-photo' : 'offer-band' },
      content.photo ? h('img', { class: 'offer-photo', src: content.photo, alt: '', loading: 'lazy', decoding: 'async' }) : null,
      content.tag ? h('span', { class: 'pill small' }, content.tag) : h('span', {}),
      content.bandNote ? h('span', { class: 'offer-category' }, content.bandNote) : null,
    ),
    h(
      'div',
      { class: 'offer-body' },
      content.featured ? h('p', { class: 'featured-label' }, icon('star', 14), t('feed.featured')) : null,
      content.eyebrow ? h('p', { class: 'eyebrow' }, content.eyebrow) : null,
      h('h2', { class: 'offer-headline' }, content.headline),
      h('p', { class: 'muted small-text' }, content.meta),
    ),
  );
}

/** The address of one offer at a shop: the shop's QR page, opened on that offer. */
export function offerHref(shopCode: string, dealId: string): string {
  return `/s/${encodeURIComponent(shopCode)}?offer=${encodeURIComponent(dealId)}`;
}
