// Shop details (#details): an optional photo of the shop and an optional Google Maps link.
// Both show on the shop's page that customers open from the QR or the feed.
import { mapsHref, mapsLinkForPoint, photoSrc } from '../shopLinks';
import { h, icon, setBusy } from '../ui';
import { failureMessage, shell, type ShopContext, type View } from './shell';
import { PhotoUnreadable, shrinkPhoto } from './photo';
import { ShopFailed } from './types';

function photoMessage(err: unknown): string {
  if (err instanceof PhotoUnreadable) return 'That file is not a photo we can use. Pick a JPEG or PNG photo.';
  if (err instanceof ShopFailed && err.reason === 'invalid-input') return 'That photo could not be used. Try another one.';
  return failureMessage(err);
}

function mapsMessage(err: unknown): string {
  if (err instanceof ShopFailed && err.reason === 'invalid-input') {
    return 'That is not a Google Maps link. In Google Maps, open your shop, tap Share, then Copy link, and paste it here.';
  }
  return failureMessage(err);
}

function locationMessage(err: GeolocationPositionError): string {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return 'Your phone did not share its location. Allow location for this site, or paste a Google Maps link instead.';
    case err.TIMEOUT:
      return 'Finding your location took too long. Try again near a window, or paste a Google Maps link.';
    default:
      return 'Your location could not be found. Paste a Google Maps link instead.';
  }
}

function photoSection(ctx: ShopContext): HTMLElement {
  const { shop } = ctx.dashboard;
  const current = photoSrc(shop.photoUrl);
  const error = h('p', { class: 'field-error', role: 'alert' });
  const status = h('p', { class: 'help', role: 'status' });

  const preview = current
    ? h('img', { class: 'shop-photo', src: current, alt: `Photo of ${shop.name}` })
    : h('div', { class: 'shop-photo empty' }, icon('camera', 32), h('span', {}, 'No photo yet'));

  // A real file input behind a label, so it works with a keyboard and screen readers too.
  const input = h('input', { id: 'shop-photo-input', class: 'visually-hidden', type: 'file', accept: 'image/*' });
  const pick = h(
    'label',
    { for: 'shop-photo-input', class: 'button secondary' },
    icon('camera', 20),
    current ? 'Change photo' : 'Add a photo',
  );

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    void (async () => {
      error.textContent = '';
      status.textContent = 'Uploading your photo…';
      pick.classList.add('busy');
      try {
        const jpeg = await shrinkPhoto(file);
        await ctx.backend.setShopPhoto(jpeg);
        await ctx.reload();
      } catch (err) {
        pick.classList.remove('busy');
        status.textContent = '';
        error.textContent = photoMessage(err);
      }
    })();
  });

  let remove: HTMLButtonElement | null = null;
  if (current) {
    let armed = false;
    const button = h('button', { class: 'link-button', type: 'button' }, 'Remove photo');
    button.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        button.textContent = 'Tap again to remove the photo';
        return;
      }
      void (async () => {
        error.textContent = '';
        setBusy(button, true, 'Removing…');
        try {
          await ctx.backend.setShopPhoto(null);
          await ctx.reload();
        } catch (err) {
          setBusy(button, false);
          error.textContent = photoMessage(err);
        }
      })();
    });
    remove = button;
  }

  return h(
    'section',
    { class: 'card' },
    h('h2', { class: 'card-title' }, 'Shop photo'),
    h('p', { class: 'muted' }, 'Shown at the top of your shop\'s page. A clear photo of your shop front helps customers find you.'),
    preview,
    input,
    pick,
    remove,
    status,
    error,
  );
}

function mapsSection(ctx: ShopContext): HTMLElement {
  const { shop } = ctx.dashboard;
  const current = mapsHref(shop.mapsUrl);
  const error = h('p', { id: 'shop-maps-error', class: 'field-error', role: 'alert' });

  const field = h('input', {
    id: 'shop-maps',
    type: 'text',
    inputmode: 'url',
    autocomplete: 'off',
    placeholder: 'https://maps.app.goo.gl/…',
    'aria-describedby': 'shop-maps-help shop-maps-error',
  });
  field.value = current ?? '';

  async function save(button: HTMLButtonElement, text: string, busyLabel: string): Promise<void> {
    error.textContent = '';
    setBusy(button, true, busyLabel);
    try {
      await ctx.backend.setShopMapsUrl(text);
      await ctx.reload();
    } catch (err) {
      setBusy(button, false);
      error.textContent = mapsMessage(err);
      field.focus();
    }
  }

  const saveButton = h('button', { class: 'button primary', type: 'submit' }, 'Save link');
  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h('label', { for: 'shop-maps' }, 'Google Maps link'),
    field,
    h('p', { id: 'shop-maps-help', class: 'help' }, 'In Google Maps, find your shop, tap Share, then Copy link, and paste it here.'),
    error,
    saveButton,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save(saveButton, field.value, 'Saving…');
  });

  const here = h('button', { class: 'button secondary', type: 'button' }, icon('locate', 20), 'Use my current location');
  here.addEventListener('click', () => {
    error.textContent = '';
    if (!('geolocation' in navigator)) {
      error.textContent = 'This phone cannot share its location here. Paste a Google Maps link instead.';
      return;
    }
    setBusy(here, true, 'Finding you…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void save(here, mapsLinkForPoint(position.coords.latitude, position.coords.longitude), 'Saving…');
      },
      (err) => {
        setBusy(here, false);
        error.textContent = locationMessage(err);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });

  let saved: HTMLElement | null = null;
  if (current) {
    let armed = false;
    const remove = h('button', { class: 'link-button', type: 'button' }, 'Remove link');
    remove.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        remove.textContent = 'Tap again to remove the link';
        return;
      }
      void save(remove, '', 'Removing…');
    });
    saved = h(
      'div',
      { class: 'saved-link' },
      h('p', { class: 'muted' }, 'Customers see a Directions button on your shop\'s page.'),
      h('a', { class: 'button secondary', href: current, target: '_blank', rel: 'noopener noreferrer' }, 'Check it in Google Maps'),
      remove,
    );
  }

  return h(
    'section',
    { class: 'card' },
    h('h2', { class: 'card-title' }, 'Location on Google Maps'),
    h('p', { class: 'muted' }, 'Standing in your shop? Use your current location. Or paste your shop\'s Google Maps link.'),
    here,
    form,
    saved,
  );
}

export function detailsView(ctx: ShopContext): View {
  return {
    el: shell(
      'home',
      'Shop details',
      ctx.dashboard.shop.name,
      h('p', { class: 'muted' }, 'Both are optional. Add them to help new customers find your shop.'),
      photoSection(ctx),
      mapsSection(ctx),
      h('a', { class: 'button secondary', href: '#home' }, 'Back to Home'),
    ),
  };
}
