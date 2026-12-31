// Create an offer (#offer), or edit one that is running (#offer/<id>).
import { fromIndiaDateInput, toIndiaDateInput } from '../format';
import { photoSrc } from '../shopLinks';
import { h, icon, setBusy } from '../ui';
import { failureMessage, shell, type ShopContext, type View } from './shell';
import { dealPhase, isRunning } from './deal';
import { PhotoUnreadable, shrinkPhoto } from './photo';
import { ShopFailed, type DealInput, type DealPatch } from './types';

const DAY = 24 * 60 * 60 * 1000;

const FIELD_MESSAGES: Record<string, string> = {
  headline: 'Write the offer in 5 to 80 characters.',
  tag: 'Keep the badge to 16 characters.',
  startsAt: 'The start date cannot be in the past.',
  endsAt: 'The end date must be after the start, not in the past, and within 3 months of the start.',
  maxRedemptions: 'Enter a whole number, or leave it empty for no limit.',
  terms: 'Use up to 6 terms, each under 100 characters.',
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
      busy ? 'Preparing photo…' : src ? 'Change photo' : 'Add a photo',
    );
    let remove: HTMLElement | null = null;
    if (src) {
      const button = h('button', { class: 'link-button', type: 'button' }, 'Remove photo');
      button.addEventListener('click', () => {
        change = null;
        render(null);
      });
      remove = button;
    }
    box.replaceChildren(
      src
        ? h('img', { class: 'shop-photo', src, alt: 'Offer photo' })
        : h('div', { class: 'shop-photo empty small' }, icon('camera', 28), h('span', {}, 'No photo')),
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
          err instanceof PhotoUnreadable ? 'That file is not a photo we can use. Pick a JPEG or PNG photo.' : 'That photo could not be used.';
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
        'Edit offer',
        ctx.dashboard.shop.name,
        h('p', { class: 'muted' }, 'This offer has ended, so it can no longer be changed.'),
        h('a', { class: 'button primary', href: '#offer' }, 'Create a new offer'),
        h('a', { class: 'button secondary', href: '#home' }, 'Back to Home'),
      ),
    };
  }

  const headline = h('input', { id: 'offer-headline', type: 'text', maxlength: 80, placeholder: 'Flat 30% off haircut and styling' });
  const tag = h('input', { id: 'offer-tag', type: 'text', maxlength: 16, placeholder: '30% off' });
  const starts = h('input', { id: 'offer-starts', type: 'date' });
  const ends = h('input', { id: 'offer-ends', type: 'date' });
  const oneUse = h('input', { type: 'checkbox' });
  const limit = h('input', { id: 'offer-limit', type: 'text', inputmode: 'numeric', placeholder: 'No limit' });
  const terms = h('textarea', { id: 'offer-terms', rows: 3, placeholder: 'One per line' });
  const error = h('p', { class: 'field-error', role: 'alert' });
  const submit = h('button', { class: 'button primary', type: 'submit' }, editing ? 'Save changes' : 'Publish offer');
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
    error.textContent = FIELD_MESSAGES[field] ?? 'Check the details and try again.';
    fields[field]?.focus();
  }

  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h('label', { for: 'offer-headline' }, 'Offer in one line'),
    headline,
    h('p', { class: 'help' }, 'This is the first thing customers read.'),
    h('label', { for: 'offer-tag' }, 'Badge (optional)'),
    tag,
    h('p', { class: 'help' }, 'A few words shown on the offer, like "30% off" or "Free gift".'),
    h('p', { class: 'label' }, 'Photo (optional)'),
    photo.el,
    h('p', { class: 'help' }, 'Shown on the offer card in the feed. A clear photo of the product or service works best.'),
    h(
      'div',
      { class: 'two-col' },
      h('div', { class: 'form' }, h('label', { for: 'offer-starts' }, 'Starts'), starts),
      h('div', { class: 'form' }, h('label', { for: 'offer-ends' }, 'Ends'), ends),
    ),
    h('label', { class: 'check' }, oneUse, h('span', {}, 'One use per customer')),
    h('label', { for: 'offer-limit' }, 'Stop after this many customers (optional)'),
    limit,
    h('label', { for: 'offer-terms' }, 'Terms (optional)'),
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

      setBusy(submit, true, 'Saving…');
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
        setBusy(submit, true, 'Uploading photo…');
        try {
          await ctx.backend.setDealPhoto(savedId, photoChange);
        } catch {
          // The offer itself is saved, so the form must not be sent again. Say so and offer the
          // two ways on: edit the saved offer to try the photo again, or go back to Home.
          submit.hidden = true;
          error.textContent = editing
            ? 'Your changes are saved, but the photo did not upload.'
            : 'Your offer is published, but the photo did not upload.';
          const retry = h('button', { class: 'button primary', type: 'button' }, 'Try the photo again');
          retry.addEventListener('click', () => void ctx.reload(`#offer/${encodeURIComponent(savedId)}`));
          const home = h('button', { class: 'button secondary', type: 'button' }, 'Back to Home');
          home.addEventListener('click', () => void ctx.reload('#home'));
          form.append(retry, home);
          return;
        }
      }
      await ctx.reload('#home');
    })();
  });

  return {
    el: shell(editing ? 'home' : 'offer', editing ? 'Edit offer' : 'New offer', ctx.dashboard.shop.name, form),
  };
}
