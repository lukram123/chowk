// The page a customer lands on after scanning a shop's QR: /s/<shop code>.
// A shop may run several offers: the page lists them, or opens one directly
// (/s/<shop code>?offer=<id>, or when there is only one).
// Offer -> verify mobile number (first time only) -> code to show the shopkeeper.
import {
  RedeemFailed,
  type Backend,
  type Deal,
  type RedeemFailure,
  type Shop,
  type ShopOffers,
  type Unlocked,
} from './backend/types';
import { config } from './config';
import { endsLabel } from './feed';
import { formatCode, formatCountdown, formatDay } from './format';
import { offerCard, offerHref } from './offerCard';
import { otpForm } from './otpForm';
import { profileChip, wishButton, withHeart } from './profile';
import { mapsHref, photoSrc } from './shopLinks';
import { categoryLabel, t } from './i18n';
import { h, icon, langToggle, loadingView, lockup, messageView, setBusy } from './ui';

interface View {
  el: HTMLElement;
  /** Stops timers when the view is replaced. */
  dispose?: () => void;
}

export function mountRedeemPage(
  root: HTMLElement,
  shopCode: string,
  backend: Backend,
  chosenDealId: string | null,
): void {
  let dispose: (() => void) | undefined;

  function show(view: View): void {
    dispose?.();
    dispose = view.dispose;
    root.replaceChildren(view.el);
    window.scrollTo(0, 0);
  }

  async function load(): Promise<void> {
    show({ el: loadingView() });
    let data: ShopOffers | null;
    try {
      data = await backend.getShopOffers(shopCode);
    } catch {
      show({
        el: messageView({
          title: t('shopPage.loadFailed'),
          body: t('common.checkConnection'),
          action: { label: t('common.tryAgain'), run: () => void load() },
        }),
      });
      return;
    }
    if (!data) {
      show({ el: failureView('shop-not-found') });
      return;
    }
    const { shop, deals } = data;
    if (deals.length === 0) {
      show({ el: failureView('no-live-deal', shop) });
      return;
    }
    offerCount = deals.length;
    // A link to one offer opens it; if that offer has ended, the shop's other offers show instead.
    const chosen = chosenDealId ? deals.find((d) => d.id === chosenDealId) : undefined;
    if (chosen) showDeal(shop, chosen);
    else if (deals.length === 1) showDeal(shop, deals[0]);
    else show({ el: listView(shop, deals, backend) });
  }

  let offerCount = 0;

  function showDeal(shop: Shop, deal: Deal): void {
    show({
      el: dealView(shop, deal, offerCount, async (button) => {
        setBusy(button, true);
        let signedIn = false;
        try {
          signedIn = await backend.isSignedIn();
        } catch {
          // Treat as signed out; verifying again is always safe.
        }
        if (signedIn) await unlock(shop, deal, null);
        else showVerify(shop, deal);
      }, backend),
    });
  }

  function showVerify(shop: Shop, deal: Deal): void {
    show(
      verifyView(shop, backend, {
        onBack: () => showDeal(shop, deal),
        onVerified: (whatsappOptIn) => unlock(shop, deal, whatsappOptIn),
      }),
    );
  }

  async function unlock(shop: Shop, deal: Deal, whatsappOptIn: boolean | null): Promise<void> {
    try {
      const unlocked = await backend.redeem(shop.code, deal.id, whatsappOptIn);
      show(unlockedView(shop, deal, unlocked, () => unlock(shop, deal, null)));
    } catch (err) {
      const reason: RedeemFailure = err instanceof RedeemFailed ? err.reason : 'unknown';
      if (reason === 'not-signed-in') showVerify(shop, deal);
      else show({ el: failureView(reason, shop, () => showDeal(shop, deal)) });
    }
  }

  void load();
}

function topbar(shop: Shop, backend: Backend): HTMLElement {
  return h(
    'header',
    { class: 'topbar' },
    lockup(),
    h(
      'div',
      { class: 'topbar-end' },
      shop.pincode ? h('a', { class: 'topbar-note', href: `/p/${shop.pincode}`, 'aria-label': t('shopPage.allOffersIn', { pincode: shop.pincode }) }, shop.pincode) : null,
      langToggle(),
      profileChip(backend),
    ),
  );
}

/** The shop's photo, full size, in a dialog. Esc, the close button or a tap outside closes it. */
function openShopPhoto(shop: Shop, src: string, opener: HTMLElement): void {
  const close = h('button', { class: 'photo-dialog-close', type: 'button', 'aria-label': t('shopPage.close') }, icon('close', 22));
  const img = h('img', { class: 'photo-dialog-img', src, alt: t('shopPage.shopFront', { shop: shop.name }) });
  const failed = h('p', { class: 'muted', hidden: true }, t('shopPage.photoFailed'));
  img.addEventListener('error', () => {
    img.hidden = true;
    failed.hidden = false;
  });
  const dialog = h(
    'dialog',
    { class: 'photo-dialog', 'aria-label': t('shopPage.photoOf', { shop: shop.name }) },
    h('div', { class: 'photo-dialog-head' }, h('p', { class: 'photo-dialog-title' }, shop.name), close),
    img,
    failed,
    shop.address ? h('p', { class: 'muted small-text' }, shop.address) : null,
  );
  const done = () => dialog.close();
  close.addEventListener('click', done);
  // A tap on the dimmed area outside the box lands on the dialog element itself.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) done();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    opener.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
}

/**
 * Where the shop is and what it looks like: the address (or the shop's name), then a
 * Directions button if the shop added a Google Maps link and a See the shop button if it
 * added a photo.
 */
function whereLine(shop: Shop): HTMLElement | null {
  const maps = mapsHref(shop.mapsUrl);
  const photo = photoSrc(shop.photoUrl);
  if (!shop.address && !maps && !photo) return null;

  let seeShop: HTMLButtonElement | null = null;
  if (photo) {
    const button = h('button', { class: 'button small tint', type: 'button' }, icon('image', 18), t('shopPage.seeShop'));
    button.addEventListener('click', () => openShopPhoto(shop, photo, button));
    seeShop = button;
  }
  return h(
    'li',
    { class: 'where' },
    icon('pin'),
    h(
      'div',
      { class: 'where-body' },
      h('span', { class: 'where-text' }, shop.address || shop.name),
      maps || seeShop
        ? h(
            'div',
            { class: 'where-actions' },
            maps
              ? h(
                  'a',
                  { class: 'button small tint directions', href: maps, target: '_blank', rel: 'noopener noreferrer' },
                  icon('directions', 18),
                  t('shopPage.directions'),
                )
              : null,
            seeShop,
          )
        : null,
    ),
  );
}

function shopPhoto(shop: Shop, className: string): HTMLElement | null {
  const src = photoSrc(shop.photoUrl);
  if (!src) return null;
  const img = h('img', { class: className, src, alt: t('shopPage.shopFront', { shop: shop.name }), decoding: 'async' });
  // A photo that fails to load is hidden rather than shown as a broken image.
  img.addEventListener('error', () => img.remove());
  return img;
}

function listView(shop: Shop, deals: Deal[], backend: Backend): HTMLElement {
  document.title = t('shopPage.listDocTitle', { shop: shop.name });
  const now = Date.now();
  return h(
    'div',
    { class: 'screen' },
    topbar(shop, backend),
    h(
      'main',
      { class: 'content' },
      shopPhoto(shop, 'shop-banner'),
      h(
        'div',
        { class: 'headline' },
        h('p', { class: 'eyebrow' }, [shop.name, categoryLabel(shop.category)].filter(Boolean).join(' · ')),
        h('h1', {}, t('shopPage.offersHere', { count: deals.length })),
        h('p', { class: 'lead' }, t('shopPage.pickOne')),
      ),
      whereLine(shop) ? h('ul', { class: 'facts' }, whereLine(shop)) : null,
      h(
        'div',
        { class: 'offer-grid' },
        ...deals.map((deal) =>
          withHeart(
            offerCard({
              href: offerHref(shop.code, deal.id),
              tag: deal.tag,
              bandNote: '',
              eyebrow: '',
              headline: deal.headline,
              meta: endsLabel(deal.endsAt, now),
              photo: photoSrc(deal.photoUrl),
            }),
            wishButton(backend, deal.id, deal.headline),
          ),
        ),
      ),
    ),
  );
}

function dealView(
  shop: Shop,
  deal: Deal,
  offerCount: number,
  onRedeem: (button: HTMLButtonElement) => void,
  backend: Backend,
): HTMLElement {
  document.title = t('shopPage.dealDocTitle', { offer: deal.headline, shop: shop.name });
  const redeemButton = h('button', { class: 'button primary', type: 'button' }, t('shopPage.redeemNow'));
  redeemButton.addEventListener('click', () => onRedeem(redeemButton));

  const facts = h(
    'ul',
    { class: 'facts' },
    h('li', {}, icon('clock'), h('span', {}, t('feed.validTill', { date: formatDay(deal.endsAt) }))),
    deal.oneUsePerCustomer ? h('li', {}, icon('tag'), h('span', {}, t('shopPage.oneUse'))) : null,
    whereLine(shop),
  );

  const terms =
    deal.terms.length > 0
      ? h('section', { class: 'terms' }, h('h2', {}, t('shopPage.terms')), h('ul', {}, ...deal.terms.map((term) => h('li', {}, term))))
      : null;

  return h(
    'div',
    { class: 'screen' },
    topbar(shop, backend),
    h(
      'div',
      // The offer's own photo if it has one, else the shop's.
      { class: photoSrc(deal.photoUrl) || photoSrc(shop.photoUrl) ? 'hero with-photo' : 'hero' },
      photoSrc(deal.photoUrl)
        ? h('img', { class: 'hero-photo', src: photoSrc(deal.photoUrl) ?? '', alt: deal.headline, decoding: 'async' })
        : shopPhoto(shop, 'hero-photo'),
      deal.tag ? h('span', { class: 'pill' }, deal.tag) : null,
    ),
    h(
      'main',
      { class: 'content' },
      h(
        'div',
        { class: 'headline' },
        h('p', { class: 'eyebrow' }, [shop.name, categoryLabel(shop.category)].filter(Boolean).join(' · ')),
        h('h1', {}, deal.headline),
      ),
      facts,
      terms,
      h(
        'div',
        { class: 'actions' },
        redeemButton,
        h('p', { class: 'hint' }, t('shopPage.firstTime')),
        wishButton(backend, deal.id, deal.headline, 'full'),
        offerCount > 1
          ? h('a', { class: 'button secondary', href: `/s/${encodeURIComponent(shop.code)}` }, t('shopPage.seeAll', { count: offerCount }))
          : null,
      ),
    ),
  );
}

function verifyView(
  shop: Shop,
  backend: Backend,
  handlers: { onBack: () => void; onVerified: (whatsappOptIn: boolean) => Promise<void> },
): View {
  const optIn = h('input', { type: 'checkbox' });
  const form = otpForm(backend, {
    submitLabel: t('shopPage.verifyUnlock'),
    beforeSubmit: h(
      'label',
      { class: 'check' },
      optIn,
      h('span', {}, t('shopPage.whatsappOptIn', { area: shop.pincode || t('shopPage.myArea') })),
    ),
    onVerified: () => handlers.onVerified(optIn.checked),
  });

  const legal =
    config.termsUrl && config.privacyUrl
      ? h(
          'p',
          { class: 'hint' },
          t('shopPage.agreePrefix'),
          h('a', { href: config.termsUrl }, t('shopPage.termsLink')),
          t('shopPage.and'),
          h('a', { href: config.privacyUrl }, t('shopPage.privacyLink')),
          t('shopPage.agreeSuffix'),
        )
      : null;

  const backButton = h('button', { class: 'icon-button', type: 'button', 'aria-label': t('shopPage.backToOffer') }, icon('back', 22));
  backButton.addEventListener('click', handlers.onBack);

  const el = h(
    'div',
    { class: 'screen' },
    h('header', { class: 'topbar compact' }, backButton, h('span', { class: 'topbar-note' }, t('shopPage.step1'))),
    h(
      'main',
      { class: 'content' },
      h(
        'div',
        { class: 'headline' },
        h('h1', {}, t('shopPage.verifyTitle')),
        h('p', { class: 'lead' }, t('shopPage.verifyLead')),
      ),
      form.el,
      legal,
    ),
  );

  return { el, dispose: form.dispose };
}

function unlockedView(shop: Shop, deal: Deal, unlocked: Unlocked, onRenew: () => Promise<void>): View {
  const countdown = h('span', {}, '');
  const timer = h('div', { class: 'timer', role: 'timer' }, icon('clock'), countdown);
  const renewButton = h('button', { class: 'button primary', type: 'button' }, t('shopPage.newCode'));
  renewButton.addEventListener('click', () => {
    setBusy(renewButton, true);
    void onRenew();
  });
  const expired = h(
    'div',
    { class: 'expired', hidden: true },
    h('p', { class: 'expired-note', role: 'status' }, t('shopPage.expired')),
    renewButton,
  );
  const code = h('p', { class: 'code' }, formatCode(unlocked.code));

  let interval: ReturnType<typeof setInterval> | undefined;
  const tick = () => {
    const left = unlocked.expiresAt - Date.now();
    if (left <= 0) {
      clearInterval(interval);
      timer.hidden = true;
      expired.hidden = false;
      code.classList.add('is-expired');
      return;
    }
    countdown.textContent = t('shopPage.expiresIn', { time: formatCountdown(left) });
  };
  tick();
  interval = setInterval(tick, 500);

  const next = h(
    'section',
    { class: 'card next' },
    h('h2', {}, t('shopPage.moreNear')),
    h('p', {}, t('shopPage.seeOtherShops', { area: shop.pincode || t('shopPage.yourArea') })),
    config.appUrl ? h('a', { class: 'button primary', href: config.appUrl }, t('feed.getApp')) : null,
    config.whatsappUrl ? h('a', { class: 'button secondary', href: config.whatsappUrl }, t('shopPage.followWhatsapp')) : null,
    shop.pincode ? h('a', { class: 'button secondary', href: `/p/${shop.pincode}` }, t('shopPage.seeAllIn', { pincode: shop.pincode })) : null,
  );

  const el = h(
    'div',
    { class: 'screen' },
    h(
      'div',
      { class: 'banner' },
      h('div', { class: 'banner-check' }, icon('check', 30, 3)),
      h('h1', {}, t('shopPage.unlocked')),
      h('p', {}, t('shopPage.showShopkeeper')),
    ),
    h(
      'main',
      { class: 'content' },
      h(
        'section',
        { class: 'card ticket' },
        h('p', { class: 'eyebrow' }, shop.name),
        h('p', { class: 'ticket-offer' }, deal.headline),
        h('hr', {}),
        h('p', { class: 'code-label' }, t('shopPage.yourCode')),
        code,
        timer,
        expired,
      ),
      next,
    ),
  );

  return { el, dispose: () => clearInterval(interval) };
}

function failureView(reason: RedeemFailure, shop?: Shop, retry?: () => void): HTMLElement {
  switch (reason) {
    case 'shop-not-found':
      return messageView({
        title: t('shopPage.notFoundTitle'),
        body: t('shopPage.notFoundBody'),
        action: { label: t('shopPage.enterCode'), href: '/code' },
      });
    case 'no-live-deal':
      return messageView({
        title: t('shopPage.noOfferTitle'),
        body: shop ? t('shopPage.noOfferBody', { shop: shop.name }) : t('shopPage.checkBack'),
        action: shop?.pincode ? { label: t('shopPage.otherOffersIn', { pincode: shop.pincode }), href: `/p/${shop.pincode}` } : undefined,
      });
    case 'deal-ended':
      return messageView({ title: t('shopPage.endedTitle'), body: t('shopPage.endedBody') });
    case 'sold-out':
      return messageView({
        title: t('shopPage.soldOutTitle'),
        body: t('shopPage.soldOutBody'),
      });
    case 'already-used':
      return messageView({
        title: t('shopPage.usedTitle'),
        body: t('shopPage.usedBody'),
      });
    default:
      return messageView({
        title: t('shopPage.unlockFailed'),
        body: t('common.checkConnection'),
        action: retry ? { label: t('common.tryAgain'), run: retry } : undefined,
      });
  }
}
