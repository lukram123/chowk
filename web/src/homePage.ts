// The entry page for someone who has no link to follow: find offers by pincode,
// or type the shop code printed under a counter QR.
import { parsePincode } from './feed';
import { normalizeShopCode } from './format';
import { t } from './i18n';
import { h, langToggle, logoMark } from './ui';

function pincodeForm(): HTMLElement {
  const input = h('input', {
    id: 'pincode',
    type: 'text',
    inputmode: 'numeric',
    autocomplete: 'postal-code',
    maxlength: 6,
    placeholder: '560102',
    'aria-describedby': 'pincode-error',
  });
  const error = h('p', { id: 'pincode-error', class: 'field-error', role: 'alert' });
  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h('label', { for: 'pincode' }, t('home.pincodeLabel')),
    input,
    error,
    h('button', { class: 'button accent', type: 'submit' }, t('home.showOffers')),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const pincode = parsePincode(input.value);
    if (!pincode) {
      error.textContent = t('home.pincodeError');
      input.focus();
      return;
    }
    window.location.assign(`/p/${pincode}`);
  });
  return form;
}

function shopCodeForm(): HTMLElement {
  const input = h('input', {
    id: 'shop-code',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'characters',
    placeholder: 'MS 2041',
    'aria-describedby': 'shop-code-error',
  });
  const error = h('p', { id: 'shop-code-error', class: 'field-error', role: 'alert' });
  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h('label', { for: 'shop-code' }, t('home.shopCodeLabel')),
    input,
    error,
    h('button', { class: 'button secondary', type: 'submit' }, t('home.showOffer')),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const code = normalizeShopCode(input.value);
    if (!code) {
      error.textContent = t('home.shopCodeError');
      input.focus();
      return;
    }
    window.location.assign(`/s/${encodeURIComponent(code)}`);
  });
  return form;
}

export function mountHomePage(root: HTMLElement): void {
  document.title = t('home.docTitle');
  root.replaceChildren(
    h(
      'div',
      { class: 'screen home' },
      h('div', { class: 'home-lang' }, langToggle()),
      h(
        'div',
        { class: 'home-brand' },
        logoMark(72, '#7CC4FF', '#0A3A8C'),
        h('p', { class: 'wordmark' }, 'Chowk'),
        h('h1', {}, t('home.headline')),
      ),
      h('div', { class: 'card home-card' }, h('p', {}, t('home.pincodeIntro')), pincodeForm()),
      h(
        'div',
        { class: 'card' },
        h('p', {}, t('home.qrIntro')),
        shopCodeForm(),
      ),
      h('a', { class: 'home-shop-link', href: '/shop' }, t('home.ownShop')),
    ),
  );
}
