// Shop details (#details): an optional photo of the shop and an optional Google Maps link.
// Both show on the shop's page that customers open from the QR or the feed.
import { mapsHref, mapsLinkForPoint, photoSrc } from '../shopLinks';
import { t } from '../i18n';
import { h, icon, setBusy } from '../ui';
import { failureMessage, shell, type ShopContext, type View } from './shell';
import { PhotoUnreadable, shrinkPhoto } from './photo';
import { ShopFailed } from './types';

function photoMessage(err: unknown): string {
  if (err instanceof PhotoUnreadable) return t('photo.notUsable');
  if (err instanceof ShopFailed && err.reason === 'invalid-input') return t('details.photoTryAnother');
  return failureMessage(err);
}

function mapsMessage(err: unknown): string {
  if (err instanceof ShopFailed && err.reason === 'invalid-input') {
    return t('details.notMaps');
  }
  return failureMessage(err);
}

function locationMessage(err: GeolocationPositionError): string {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return t('details.locDenied');
    case err.TIMEOUT:
      return t('details.locTimeout');
    default:
      return t('details.locFailed');
  }
}

function photoSection(ctx: ShopContext): HTMLElement {
  const { shop } = ctx.dashboard;
  const current = photoSrc(shop.photoUrl);
  const error = h('p', { class: 'field-error', role: 'alert' });
  const status = h('p', { class: 'help', role: 'status' });

  const preview = current
    ? h('img', { class: 'shop-photo', src: current, alt: t('shopPage.photoOf', { shop: shop.name }) })
    : h('div', { class: 'shop-photo empty' }, icon('camera', 32), h('span', {}, t('details.noPhotoYet')));

  // A real file input behind a label, so it works with a keyboard and screen readers too.
  const input = h('input', { id: 'shop-photo-input', class: 'visually-hidden', type: 'file', accept: 'image/*' });
  const pick = h(
    'label',
    { for: 'shop-photo-input', class: 'button secondary' },
    icon('camera', 20),
    current ? t('photo.change') : t('photo.add'),
  );

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    void (async () => {
      error.textContent = '';
      status.textContent = t('details.uploading');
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
    const button = h('button', { class: 'link-button', type: 'button' }, t('photo.remove'));
    button.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        button.textContent = t('details.tapRemovePhoto');
        return;
      }
      void (async () => {
        error.textContent = '';
        setBusy(button, true, t('details.removing'));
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
    h('h2', { class: 'card-title' }, t('details.shopPhoto')),
    h('p', { class: 'muted' }, t('details.shopPhotoHelp')),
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

  const saveButton = h('button', { class: 'button primary', type: 'submit' }, t('details.saveLink'));
  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h('label', { for: 'shop-maps' }, t('details.mapsLabel')),
    field,
    h('p', { id: 'shop-maps-help', class: 'help' }, t('details.mapsHelp')),
    error,
    saveButton,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save(saveButton, field.value, t('me.saving'));
  });

  const here = h('button', { class: 'button secondary', type: 'button' }, icon('locate', 20), t('details.useLocation'));
  here.addEventListener('click', () => {
    error.textContent = '';
    if (!('geolocation' in navigator)) {
      error.textContent = t('details.noGeo');
      return;
    }
    setBusy(here, true, t('details.finding'));
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void save(here, mapsLinkForPoint(position.coords.latitude, position.coords.longitude), t('me.saving'));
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
    const remove = h('button', { class: 'link-button', type: 'button' }, t('details.removeLink'));
    remove.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        remove.textContent = t('details.tapRemoveLink');
        return;
      }
      void save(remove, '', t('details.removing'));
    });
    saved = h(
      'div',
      { class: 'saved-link' },
      h('p', { class: 'muted' }, t('details.customersSee')),
      h('a', { class: 'button secondary', href: current, target: '_blank', rel: 'noopener noreferrer' }, t('details.checkInMaps')),
      remove,
    );
  }

  return h(
    'section',
    { class: 'card' },
    h('h2', { class: 'card-title' }, t('details.locationTitle')),
    h('p', { class: 'muted' }, t('details.locationLead')),
    here,
    form,
    saved,
  );
}

export function detailsView(ctx: ShopContext): View {
  return {
    el: shell(
      'home',
      t('details.title'),
      ctx.dashboard.shop.name,
      h('p', { class: 'muted' }, t('details.lead')),
      photoSection(ctx),
      mapsSection(ctx),
      h('a', { class: 'button secondary', href: '#home' }, t('shop.backHome')),
    ),
  };
}
