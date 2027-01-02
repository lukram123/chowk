// Home: the code-check shortcut, today's numbers, the shop's offers and today's redemptions.
import { daysLeft, formatCode, formatDay, formatRupees, formatTime } from '../format';
import { categoryLabel, t } from '../i18n';
import { h, icon, setBusy } from '../ui';
import { failureMessage, shell, type ShopContext, type View } from './shell';
import { mapsHref, photoSrc } from '../shopLinks';
import { dealPhase, isRunning, offerHash, type DealPhase } from './deal';
import { config } from '../config';
import { FREE_OPEN_OFFERS, MAX_OPEN_OFFERS, type DealStatus, type ShopDealDetail } from './types';

function tile(label: string, value: number): HTMLElement {
  return h('div', { class: 'tile' }, h('p', { class: 'tile-label' }, label), h('p', { class: 'tile-value' }, String(value)));
}

export function phasePill(deal: ShopDealDetail, phase: DealPhase): HTMLElement {
  switch (phase) {
    case 'live':
      return h('span', { class: 'status is-live' }, h('span', { class: 'dot' }), t('shop.status.live'));
    case 'paused':
      return h('span', { class: 'status' }, t('shop.status.paused'));
    case 'scheduled':
      return h('span', { class: 'status' }, t('shop.status.starts', { date: formatDay(deal.startsAt) }));
    case 'expired':
      return h('span', { class: 'status' }, t('shop.status.endedOn', { date: formatDay(deal.endsAt) }));
    default:
      return h('span', { class: 'status' }, t('shop.status.ended'));
  }
}

export function endsLine(deal: ShopDealDetail, now: number): string {
  const days = daysLeft(deal.endsAt, now);
  const date = formatDay(deal.endsAt);
  return days === 1 ? t('shop.endsLastDay', { date }) : t('shop.endsDaysLeft', { date, days });
}

/** One running offer, with its own Results, Edit and Pause or Resume. */
function runningCard(ctx: ShopContext, deal: ShopDealDetail, phase: DealPhase, now: number): HTMLElement {
  const error = h('p', { class: 'field-error', role: 'alert' });
  const actions: HTMLElement[] = [
    h('a', { class: 'button small tint', href: offerHash('results', deal.id) }, t('shop.results')),
    h('a', { class: 'button small secondary', href: offerHash('offer', deal.id) }, t('shop.edit')),
  ];
  if (phase !== 'scheduled') {
    const next: DealStatus = phase === 'paused' ? 'live' : 'paused';
    const toggle = h('button', { class: 'button small secondary', type: 'button' }, phase === 'paused' ? t('shop.resume') : t('shop.pause'));
    toggle.addEventListener('click', () => {
      void (async () => {
        error.textContent = '';
        setBusy(toggle, true, '…');
        try {
          await ctx.backend.updateDeal(deal.id, { status: next });
          await ctx.reload();
        } catch (err) {
          setBusy(toggle, false);
          error.textContent = failureMessage(err);
        }
      })();
    });
    actions.push(toggle);
  }

  return h(
    'section',
    { class: 'card offer-row' },
    h('div', { class: 'card-row' }, phasePill(deal, phase), h('span', { class: 'muted small-text' }, endsLine(deal, now))),
    typeof deal.featuredUntil === 'number' && deal.featuredUntil >= now
      ? h('p', { class: 'featured-label' }, icon('star', 14), t('shop.featuredUntil', { date: formatDay(deal.featuredUntil) }))
      : null,
    h('p', { class: 'ticket-offer' }, deal.headline),
    h('div', { class: 'button-row' }, ...actions),
    error,
  );
}

/** An offer that has ended, or whose end date has passed: a line with a link to its results. */
function endedRow(deal: ShopDealDetail, phase: DealPhase): HTMLElement {
  return h(
    'li',
    {},
    h('span', { class: 'ended-headline' }, deal.headline),
    h(
      'a',
      { href: offerHash('results', deal.id), class: 'ended-link' },
      phase === 'expired' ? t('shop.endedExtend', { date: formatDay(deal.endsAt) }) : t('shop.endedResults', { date: formatDay(deal.endsAt) }),
    ),
  );
}

/** The shop's plan, and on Free a way to ask about Pro when a support number is set. */
function planLine(ctx: ShopContext): HTMLElement {
  const { shop } = ctx.dashboard;
  const max = shop.maxOpenOffers ?? MAX_OPEN_OFFERS;
  const pro = shop.plan === 'pro';
  const text = pro
    ? shop.planUntil
      ? t('shop.plan.pro', { date: formatDay(shop.planUntil), max })
      : t('shop.plan.proNoEnd', { max })
    : t('shop.plan.free');
  const number = config.supportWhatsapp;
  const ask =
    !pro && number
      ? h(
          'a',
          {
            class: 'link-button',
            href: `https://wa.me/${number}?text=${encodeURIComponent(t('shop.plan.askMessage', { shop: shop.name, code: shop.code }))}`,
            target: '_blank',
            rel: 'noopener noreferrer',
          },
          t('shop.plan.ask'),
        )
      : null;
  return h('div', { class: pro ? 'plan-line pro' : 'plan-line' }, h('span', {}, text), ask);
}

function offersSection(ctx: ShopContext): HTMLElement {
  const now = Date.now();
  const phased = ctx.dashboard.deals.map((deal) => ({ deal, phase: dealPhase(deal, now) }));
  const running = phased.filter(({ phase }) => isRunning(phase));
  const ended = phased.filter(({ phase }) => !isRunning(phase));
  const { shop } = ctx.dashboard;
  const max = shop.maxOpenOffers ?? MAX_OPEN_OFFERS;
  const onFree = (shop.plan ?? 'free') === 'free' && max <= FREE_OPEN_OFFERS;
  const full = running.length >= max;

  const head = h(
    'div',
    { class: 'card-row' },
    h('h2', { class: 'section-title' }, running.length > 1 ? t('shop.yourOffersCount', { count: running.length }) : t('shop.yourOffers')),
    full ? null : h('a', { class: 'button small tint inline', href: '#offer' }, icon('plus', 18), t('shop.tab.newOffer')),
  );

  const body: Array<HTMLElement | null> = [];
  if (running.length === 0) {
    body.push(
      h(
        'section',
        { class: 'card' },
        h('h2', { class: 'card-title' }, ended.length > 0 ? t('shop.noOfferRunning') : t('shop.noOfferYet')),
        h('p', { class: 'muted' }, t('shop.createLead')),
        h('a', { class: 'button primary', href: '#offer' }, t('shop.createOffer')),
      ),
    );
  } else {
    body.push(...running.map(({ deal, phase }) => runningCard(ctx, deal, phase, now)));
  }
  if (full) {
    body.push(
      h('p', { class: 'muted small-text' }, onFree ? t('shop.freeLimit', { max: MAX_OPEN_OFFERS }) : t('shop.atLimit', { max })),
    );
  }
  if (ended.length > 0) {
    body.push(
      h(
        'details',
        { class: 'ended' },
        h('summary', {}, t('shop.endedOffers', { count: ended.length })),
        h('ul', { class: 'rows' }, ...ended.map(({ deal, phase }) => endedRow(deal, phase))),
      ),
    );
  }

  return h('section', { class: 'block' }, head, planLine(ctx), ...body);
}

function missingDetails(ctx: ShopContext): string[] {
  const { shop } = ctx.dashboard;
  return [photoSrc(shop.photoUrl) ? null : 'photo', mapsHref(shop.mapsUrl) ? null : 'map'].filter(
    (x): x is string => x !== null,
  );
}

/** Asks for the optional photo and map link until both are there. */
function detailsPrompt(ctx: ShopContext): HTMLElement | null {
  const missing = missingDetails(ctx);
  if (missing.length === 0) return null;
  return h(
    'section',
    { class: 'card' },
    h('h2', { class: 'card-title' }, t('shop.helpFind')),
    h('p', { class: 'muted' }, missing.length === 2 ? t('shop.addBoth') : missing[0] === 'photo' ? t('shop.addPhoto') : t('shop.addMap')),
    h('a', { class: 'button tint', href: '#details' }, t('shop.addDetails')),
  );
}

/** Once both are there, a quiet link to change them. */
function detailsDone(ctx: ShopContext): HTMLElement | null {
  if (missingDetails(ctx).length > 0) return null;
  return h('a', { class: 'link-button center', href: '#details' }, t('shop.photoAndLocation'));
}

export function homeView(ctx: ShopContext): View {
  const { shop, today, todaysRedemptions, deals } = ctx.dashboard;
  // With several offers, each redemption names the offer it was for.
  const headlines = new Map(deals.map((d) => [d.id, d.headline]));
  const showOffer = new Set(todaysRedemptions.map((r) => r.dealId)).size > 1 || deals.length > 1;

  const redemptions =
    todaysRedemptions.length > 0
      ? h(
          'ul',
          { class: 'rows' },
          ...todaysRedemptions.map((r) =>
            h(
              'li',
              {},
              h(
                'span',
                { class: 'row-main' },
                h('span', { class: 'row-code' }, formatCode(r.code)),
                showOffer && headlines.has(r.dealId) ? h('span', { class: 'row-offer' }, headlines.get(r.dealId) ?? '') : null,
              ),
              h(
                'span',
                { class: 'muted' },
                [formatTime(r.usedAt), r.firstVisit ? t('shop.firstVisit') : t('shop.returning'), r.billAmount ? formatRupees(r.billAmount) : null]
                  .filter(Boolean)
                  .join(' · '),
              ),
            ),
          ),
        )
      : h('p', { class: 'muted' }, t('shop.noCodesToday'));

  const signOut = h('button', { class: 'link-button center', type: 'button' }, t('me.signOut'));
  signOut.addEventListener('click', () => void ctx.signOut());

  return {
    el: shell(
      'home',
      shop.name,
      `${categoryLabel(shop.category)} · ${shop.pincode}`,
      h('a', { class: 'button primary', href: '#check' }, icon('check', 22, 2.5), t('shop.checkCustomerCode')),
      h(
        'section',
        { class: 'block' },
        h('h2', { class: 'section-title' }, t('shop.today')),
        h(
          'div',
          { class: 'tiles three' },
          tile(t('shop.tileUnlocked'), today.unlocked),
          tile(t('shop.tileRedeemed'), today.used),
          tile(t('shop.tileFirst'), today.firstVisits),
        ),
      ),
      offersSection(ctx),
      detailsPrompt(ctx),
      h('section', { class: 'block' }, h('h2', { class: 'section-title' }, t('shop.todaysRedemptions')), redemptions),
      detailsDone(ctx),
      signOut,
    ),
  };
}
