// The feed of offers running in one pincode: /p/<pincode>, and the front page
// when a launch pincode is configured.
import type { Backend, FeedItem } from './backend/types';
import { config } from './config';
import { endsLabel, feedCategories, filterFeed, isFeatured, sortFeed } from './feed';
import { offerCard, offerHref } from './offerCard';
import { guestWelcome, profileChip, wishButton, withHeart } from './profile';
import { photoSrc } from './shopLinks';
import { categoryLabel, t } from './i18n';
import { h, langToggle, lockup } from './ui';

function card(backend: Backend, item: FeedItem, now: number): HTMLElement {
  return withHeart(offerCardFor(item, now), wishButton(backend, item.dealId, item.headline));
}

function offerCardFor(item: FeedItem, now: number): HTMLElement {
  return offerCard({
    href: offerHref(item.shopCode, item.dealId),
    tag: item.tag,
    bandNote: categoryLabel(item.category),
    eyebrow: item.shopName,
    headline: item.headline,
    meta: endsLabel(item.endsAt, now),
    photo: photoSrc(item.photoUrl),
    featured: isFeatured(item, now),
  });
}

export function mountFeedPage(root: HTMLElement, pincode: string, backend: Backend): void {
  document.title = t('feed.docTitle', { pincode });

  const grid = h('div', { class: 'offer-grid' });
  const status = h('p', { class: 'lead', role: 'status' }, t('feed.loading'));
  const chips = h('div', { class: 'feed-chips' });
  const search = h('input', {
    id: 'feed-search',
    type: 'search',
    placeholder: t('feed.searchPlaceholder'),
    autocomplete: 'off',
  });
  const tools = h(
    'div',
    { class: 'feed-tools', hidden: true },
    h('div', { class: 'form' }, h('label', { for: 'feed-search' }, t('feed.searchLabel')), search),
    chips,
  );

  let items: FeedItem[] = [];
  let category: string | null = null;

  function draw(): void {
    const now = Date.now();
    const shown = filterFeed(items, category, search.value);
    grid.replaceChildren(...shown.map((item) => card(backend, item, now)));
    if (items.length === 0) {
      status.textContent = t('feed.none', { pincode });
    } else if (shown.length === 0) {
      status.textContent = t('feed.noMatch');
    } else {
      status.textContent = '';
    }
    status.hidden = status.textContent === '';
  }

  function drawChips(): void {
    const chip = (label: string, value: string | null) => {
      const button = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(category === value) }, label);
      button.addEventListener('click', () => {
        category = value;
        drawChips();
        draw();
      });
      return button;
    };
    chips.replaceChildren(chip(t('feed.all'), null), ...feedCategories(items).map((c) => chip(categoryLabel(c), c)));
  }

  search.addEventListener('input', draw);

  async function load(): Promise<void> {
    status.hidden = false;
    status.textContent = t('feed.loading');
    retry.hidden = true;
    try {
      items = sortFeed(await backend.listOffers(pincode));
    } catch {
      status.textContent = t('feed.loadFailed');
      retry.hidden = false;
      return;
    }
    // Search and categories only earn their space once there is something to narrow down.
    tools.hidden = items.length < 2;
    drawChips();
    draw();
  }

  const retry = h('button', { class: 'button primary feed-retry', type: 'button', hidden: true }, t('common.tryAgain'));
  retry.addEventListener('click', () => void load());

  const links = h(
    'div',
    { class: 'feed-links' },
    config.whatsappUrl ? h('a', { href: config.whatsappUrl }, t('feed.whatsapp')) : null,
    config.appUrl ? h('a', { href: config.appUrl }, t('feed.getApp')) : null,
    h('a', { href: '/code' }, t('feed.haveCode')),
    h('a', { href: '/pincode' }, t('feed.changePincode')),
  );

  root.replaceChildren(
    h(
      'div',
      { class: 'screen' },
      h(
        'header',
        { class: 'topbar' },
        lockup(),
        h('div', { class: 'topbar-end' }, h('a', { class: 'topbar-note', href: '/pincode' }, pincode), langToggle(), profileChip(backend)),
      ),
      h(
        'main',
        { class: 'content feed' },
        h(
          'div',
          { class: 'headline' },
          h('h1', {}, t('feed.title', { pincode })),
          h('p', { class: 'lead' }, t('feed.lead')),
        ),
        guestWelcome(backend),
        tools,
        status,
        retry,
        grid,
        h(
          'section',
          { class: 'feed-shop' },
          h('p', {}, t('feed.ownShop', { pincode })),
          h('a', { class: 'button accent', href: '/shop' }, t('feed.listOffer')),
        ),
        links,
      ),
    ),
  );

  void load();
}
