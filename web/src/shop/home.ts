// Home: the code-check shortcut, today's numbers, the shop's offers and today's redemptions.
import { daysLeft, formatCode, formatDay, formatRupees, formatTime } from '../format';
import { h, icon, setBusy } from '../ui';
import { failureMessage, shell, type ShopContext, type View } from './shell';
import { mapsHref, photoSrc } from '../shopLinks';
import { dealPhase, isRunning, offerHash, type DealPhase } from './deal';
import { MAX_OPEN_OFFERS, type DealStatus, type ShopDealDetail } from './types';

function tile(label: string, value: number): HTMLElement {
  return h('div', { class: 'tile' }, h('p', { class: 'tile-label' }, label), h('p', { class: 'tile-value' }, String(value)));
}

export function phasePill(deal: ShopDealDetail, phase: DealPhase): HTMLElement {
  switch (phase) {
    case 'live':
      return h('span', { class: 'status is-live' }, h('span', { class: 'dot' }), 'Live');
    case 'paused':
      return h('span', { class: 'status' }, 'Paused');
    case 'scheduled':
      return h('span', { class: 'status' }, `Starts ${formatDay(deal.startsAt)}`);
    case 'expired':
      return h('span', { class: 'status' }, `Ended ${formatDay(deal.endsAt)}`);
    default:
      return h('span', { class: 'status' }, 'Ended');
  }
}

export function endsLine(deal: ShopDealDetail, now: number): string {
  const days = daysLeft(deal.endsAt, now);
  return `Ends ${formatDay(deal.endsAt)} · ${days === 1 ? 'last day' : `${days} days left`}`;
}

/** One running offer, with its own Results, Edit and Pause or Resume. */
function runningCard(ctx: ShopContext, deal: ShopDealDetail, phase: DealPhase, now: number): HTMLElement {
  const error = h('p', { class: 'field-error', role: 'alert' });
  const actions: HTMLElement[] = [
    h('a', { class: 'button small tint', href: offerHash('results', deal.id) }, 'Results'),
    h('a', { class: 'button small secondary', href: offerHash('offer', deal.id) }, 'Edit'),
  ];
  if (phase !== 'scheduled') {
    const next: DealStatus = phase === 'paused' ? 'live' : 'paused';
    const toggle = h('button', { class: 'button small secondary', type: 'button' }, phase === 'paused' ? 'Resume' : 'Pause');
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
      phase === 'expired' ? `Ended ${formatDay(deal.endsAt)} · Extend` : `Ended ${formatDay(deal.endsAt)} · Results`,
    ),
  );
}

function offersSection(ctx: ShopContext): HTMLElement {
  const now = Date.now();
  const phased = ctx.dashboard.deals.map((deal) => ({ deal, phase: dealPhase(deal, now) }));
  const running = phased.filter(({ phase }) => isRunning(phase));
  const ended = phased.filter(({ phase }) => !isRunning(phase));
  const full = running.length >= MAX_OPEN_OFFERS;

  const head = h(
    'div',
    { class: 'card-row' },
    h('h2', { class: 'section-title' }, running.length > 1 ? `Your offers (${running.length})` : 'Your offers'),
    full ? null : h('a', { class: 'button small tint inline', href: '#offer' }, icon('plus', 18), 'New offer'),
  );

  const body: Array<HTMLElement | null> = [];
  if (running.length === 0) {
    body.push(
      h(
        'section',
        { class: 'card' },
        h('h2', { class: 'card-title' }, ended.length > 0 ? 'No offer running' : 'No offer yet'),
        h('p', { class: 'muted' }, 'Create an offer. Customers can redeem it as soon as you publish.'),
        h('a', { class: 'button primary', href: '#offer' }, 'Create an offer'),
      ),
    );
  } else {
    body.push(...running.map(({ deal, phase }) => runningCard(ctx, deal, phase, now)));
  }
  if (full) {
    body.push(h('p', { class: 'muted small-text' }, `You are running ${MAX_OPEN_OFFERS} offers, the most at once. End one to add another.`));
  }
  if (ended.length > 0) {
    body.push(
      h(
        'details',
        { class: 'ended' },
        h('summary', {}, `Ended offers (${ended.length})`),
        h('ul', { class: 'rows' }, ...ended.map(({ deal, phase }) => endedRow(deal, phase))),
      ),
    );
  }

  return h('section', { class: 'block' }, head, ...body);
}

function missingDetails(ctx: ShopContext): string[] {
  const { shop } = ctx.dashboard;
  return [photoSrc(shop.photoUrl) ? null : 'a photo', mapsHref(shop.mapsUrl) ? null : 'a Google Maps link'].filter(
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
    h('h2', { class: 'card-title' }, 'Help customers find you'),
    h('p', { class: 'muted' }, `Add ${missing.join(' and ')} to your shop's page. Optional, and takes a minute.`),
    h('a', { class: 'button tint', href: '#details' }, 'Add shop details'),
  );
}

/** Once both are there, a quiet link to change them. */
function detailsDone(ctx: ShopContext): HTMLElement | null {
  if (missingDetails(ctx).length > 0) return null;
  return h('a', { class: 'link-button center', href: '#details' }, 'Shop photo and location');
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
                [formatTime(r.usedAt), r.firstVisit ? 'First visit' : 'Returning', r.billAmount ? formatRupees(r.billAmount) : null]
                  .filter(Boolean)
                  .join(' · '),
              ),
            ),
          ),
        )
      : h('p', { class: 'muted' }, 'No codes used yet today.');

  const signOut = h('button', { class: 'link-button center', type: 'button' }, 'Sign out');
  signOut.addEventListener('click', () => void ctx.signOut());

  return {
    el: shell(
      'home',
      shop.name,
      `${shop.category} · ${shop.pincode}`,
      h('a', { class: 'button primary', href: '#check' }, icon('check', 22, 2.5), 'Check a customer\'s code'),
      h(
        'section',
        { class: 'block' },
        h('h2', { class: 'section-title' }, 'Today'),
        h(
          'div',
          { class: 'tiles three' },
          tile('Codes unlocked', today.unlocked),
          tile('Redeemed', today.used),
          tile('First visits', today.firstVisits),
        ),
      ),
      offersSection(ctx),
      detailsPrompt(ctx),
      h('section', { class: 'block' }, h('h2', { class: 'section-title' }, 'Today\'s redemptions'), redemptions),
      detailsDone(ctx),
      signOut,
    ),
  };
}
