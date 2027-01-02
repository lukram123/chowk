// Create an offer (#offer), or edit one that is running (#offer/<id>).
import { fromIndiaDateInput, toIndiaDateInput } from '../format';
import { photoSrc } from '../shopLinks';
import { t, type MessageKey } from '../i18n';
import { h, icon, setBusy } from '../ui';
import { failureMessage, shell, type ShopContext, type View } from './shell';
import { dealPhase, isRunning } from './deal';
import { PhotoUnreadable, shrinkPhoto } from './photo';
import { ShopFailed, type DealInput, type DealPatch } from './types';

const DAY = 24 * 60 * 60 * 1000;

const FIELD_MESSAGES: Record<string, MessageKey> = {
  headline: 'offer.err.headline',
  tag: 'offer.err.tag',
  startsAt: 'offer.err.startsAt',
  endsAt: 'offer.err.endsAt',
  maxRedemptions: 'offer.err.max',
  terms: 'offer.err.terms',
};

/**
 * The optional offer photo. It is shrunk on the phone as soon as it is picked and uploaded only
 * when the offer is saved. `change()` says what to do then: undefined keeps the photo as it is,
 * null removes it, and a string is the new JPEG in base64.
 */
function photoField(existing: string | null): { el: HTMLElement; change: () => string | null | undefined } {
  let change: string | null | undefined;
  const box = h('div', { class: 'offer-photo-field' });
  const error = h('p', { class: 'field-error', role: 'alert' });
  const input = h('input', { id: 'offer-photo-input', class: 'visually-hidden', type: 'file', accept: 'image/*' });

  function render(src: string | null, busy = false): void {
    const pick = h(
      'label',
      { for: 'offer-photo-input', class: busy ? 'button secondary busy' : 'button secondary' },
      icon('camera', 20),
      busy ? t('photo.preparing') : src ? t('photo.change') : t('photo.add'),
    );
    let remove: HTMLElement | null = null;
    if (src) {
      const button = h('button', { class: 'link-button', type: 'button' }, t('photo.remove'));
      button.addEventListener('click', () => {
        change = null;
        render(null);
      });
      remove = button;
    }
    box.replaceChildren(
      src
        ? h('img', { class: 'shop-photo', src, alt: t('offer.photoAlt') })
        : h('div', { class: 'shop-photo empty small' }, icon('camera', 28), h('span', {}, t('photo.none'))),
      input,
      pick,
      remove ?? '',
      error,
    );
  }

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const before = change;
    error.textContent = '';
    render(null, true);
    void (async () => {
      try {
        const jpeg = await shrinkPhoto(file);
        change = jpeg;
        render(`data:image/jpeg;base64,${jpeg}`);
      } catch (err) {
        change = before;
        render(before === undefined ? existing : before === null ? null : `data:image/jpeg;base64,${before}`);
        error.textContent =
          err instanceof PhotoUnreadable ? t('photo.notUsable') : t('photo.couldNotUse');
      }
    })();
  });

  render(existing);
  return { el: box, change: () => change };
}

export function offerView(ctx: ShopContext, dealId: string | null): View {
  const now = Date.now();
  const current = dealId ? ctx.dashboard.deals.find((d) => d.id === dealId) : undefined;
  // Only a running, paused or upcoming offer can be edited.
  const editing = current && isRunning(dealPhase(current, now)) ? current : null;
  if (dealId && !editing) {
    return {
      el: shell(
        'home',
        t('offer.editTitle'),
        ctx.dashboard.shop.name,
        h('p', { class: 'muted' }, t('offer.endedNoChange')),
        h('a', { class: 'button primary', href: '#offer' }, t('offer.createNew')),
        h('a', { class: 'button secondary', href: '#home' }, t('shop.backHome')),
      ),
    };
  }

  const headline = h('input', { id: 'offer-headline', type: 'text', maxlength: 80, placeholder: t('offer.headlinePlaceholder') });
  const tag = h('input', { id: 'offer-tag', type: 'text', maxlength: 16, placeholder: '30% off' });
  const starts = h('input', { id: 'offer-starts', type: 'date' });
  const ends = h('input', { id: 'offer-ends', type: 'date' });
  const oneUse = h('input', { type: 'checkbox' });
  const limit = h('input', { id: 'offer-limit', type: 'text', inputmode: 'numeric', placeholder: t('offer.noLimit') });
  const terms = h('textarea', { id: 'offer-terms', rows: 3, placeholder: t('offer.onePerLine') });
  const error = h('p', { class: 'field-error', role: 'alert' });
  const submit = h('button', { class: 'button primary', type: 'submit' }, editing ? t('offer.saveChanges') : t('offer.publish'));
  const photo = photoField(editing ? photoSrc(editing.photoUrl) : null);
  const fields: Record<string, HTMLElement> = { headline, tag, startsAt: starts, endsAt: ends, maxRedemptions: limit, terms };

  if (editing) {
    headline.value = editing.headline;
    tag.value = editing.tag;
    starts.value = toIndiaDateInput(editing.startsAt);
    starts.disabled = true;
    ends.value = toIndiaDateInput(editing.endsAt);
    oneUse.checked = editing.oneUsePerCustomer;
    limit.value = editing.maxRedemptions === null ? '' : String(editing.maxRedemptions);
    terms.value = editing.terms.join('\n');
  } else {
    starts.value = toIndiaDateInput(now);
    ends.value = toIndiaDateInput(now + 7 * DAY);
    oneUse.checked = true;
  }

  function fail(field: string): void {
    const key = FIELD_MESSAGES[field];
    error.textContent = key ? t(key) : t('shop.checkDetails');
    fields[field]?.focus();
  }

  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h('label', { for: 'offer-headline' }, t('offer.headlineLabel')),
    headline,
    h('p', { class: 'help' }, t('offer.headlineHelp')),
    h('label', { for: 'offer-tag' }, t('offer.tagLabel')),
    tag,
    h('p', { class: 'help' }, t('offer.tagHelp')),
    h('p', { class: 'label' }, t('offer.photoLabel')),
    photo.el,
    h('p', { class: 'help' }, t('offer.photoHelp')),
    h(
      'div',
      { class: 'two-col' },
      h('div', { class: 'form' }, h('label', { for: 'offer-starts' }, t('offer.starts')), starts),
      h('div', { class: 'form' }, h('label', { for: 'offer-ends' }, t('offer.ends')), ends),
    ),
    h('label', { class: 'check' }, oneUse, h('span', {}, t('shopPage.oneUse'))),
    h('label', { for: 'offer-limit' }, t('offer.limitLabel')),
    limit,
    h('label', { for: 'offer-terms' }, t('offer.termsLabel')),
    terms,
    error,
    submit,
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      error.textContent = '';
      const headlineText = headline.value.trim();
      if (headlineText.length < 5) return fail('headline');

      const startsAt = editing ? editing.startsAt : fromIndiaDateInput(starts.value, false);
      if (startsAt === null) return fail('startsAt');
      const endsAt = fromIndiaDateInput(ends.value, true);
      if (endsAt === null || endsAt <= startsAt || endsAt <= Date.now()) return fail('endsAt');

      const limitText = limit.value.trim();
      const maxRedemptions = limitText === '' ? null : Number(limitText);
      if (maxRedemptions !== null && (!Number.isInteger(maxRedemptions) || maxRedemptions < 1)) {
        return fail('maxRedemptions');
      }

      const details = {
        headline: headlineText,
        tag: tag.value.trim(),
        terms: terms.value
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        endsAt,
        oneUsePerCustomer: oneUse.checked,
        maxRedemptions,
      };

      setBusy(submit, true, t('me.saving'));
      let savedId: string;
      try {
        if (editing) {
          await ctx.backend.updateDeal(editing.id, details satisfies DealPatch);
          savedId = editing.id;
        } else {
          savedId = await ctx.backend.createDeal({ ...details, startsAt } satisfies DealInput);
        }
      } catch (err) {
        setBusy(submit, false);
        if (err instanceof ShopFailed && err.reason === 'invalid-input' && err.field) fail(err.field);
        else error.textContent = failureMessage(err);
        return;
      }

      const photoChange = photo.change();
      if (photoChange !== undefined) {
        setBusy(submit, true, t('offer.uploadingPhoto'));
        try {
          await ctx.backend.setDealPhoto(savedId, photoChange);
        } catch {
          // The offer itself is saved, so the form must not be sent again. Say so and offer the
          // two ways on: edit the saved offer to try the photo again, or go back to Home.
          submit.hidden = true;
          error.textContent = editing
            ? t('offer.savedNoPhoto')
            : t('offer.publishedNoPhoto');
          const retry = h('button', { class: 'button primary', type: 'button' }, t('offer.tryPhotoAgain'));
          retry.addEventListener('click', () => void ctx.reload(`#offer/${encodeURIComponent(savedId)}`));
          const home = h('button', { class: 'button secondary', type: 'button' }, t('shop.backHome'));
          home.addEventListener('click', () => void ctx.reload('#home'));
          form.append(retry, home);
          return;
        }
      }
      await ctx.reload('#home');
    })();
  });

  return {
    el: shell(editing ? 'home' : 'offer', editing ? t('offer.editTitle') : t('shop.tab.newOffer'), ctx.dashboard.shop.name, form),
  };
}
