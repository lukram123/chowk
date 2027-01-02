// Before the dashboard: signing in, and listing the shop the first time.
import { otpForm } from '../otpForm';
import { categoryLabel, t, type MessageKey } from '../i18n';
import { h, langToggle, lockup, setBusy } from '../ui';
import { failureMessage, type View } from './shell';
import { CATEGORIES, ShopFailed, type ShopBackend } from './types';

function head(): HTMLElement {
  return h(
    'header',
    { class: 'topbar' },
    lockup(),
    h('div', { class: 'topbar-end' }, h('span', { class: 'pill small' }, t('shop.forShops')), langToggle()),
  );
}

export function signInView(backend: ShopBackend, onSignedIn: () => Promise<void>): View {
  const form = otpForm(backend, { submitLabel: t('shop.verifyContinue'), onVerified: onSignedIn });
  return {
    el: h(
      'div',
      { class: 'screen' },
      head(),
      h(
        'main',
        { class: 'content' },
        h(
          'div',
          { class: 'headline' },
          h('h1', {}, t('shop.signInTitle')),
          h('p', { class: 'lead' }, t('shop.signInLead')),
        ),
        form.el,
      ),
    ),
    dispose: form.dispose,
  };
}

const FIELD_MESSAGES: Record<string, MessageKey> = {
  name: 'shop.reg.nameErr',
  category: 'shop.reg.categoryErr',
  pincode: 'shop.reg.pincodeErr',
  address: 'shop.reg.addressErr',
};

export function registerView(
  backend: ShopBackend,
  handlers: { onListed: () => Promise<void>; onSignOut: () => void },
): View {
  const name = h('input', { id: 'shop-name', type: 'text', autocomplete: 'organization', maxlength: 60 });
  const category = h(
    'select',
    { id: 'shop-category' },
    h('option', { value: '' }, t('shop.reg.chooseOne')),
    ...CATEGORIES.map((c) => h('option', { value: c }, categoryLabel(c))),
  );
  const pincode = h('input', { id: 'shop-pincode', type: 'text', inputmode: 'numeric', maxlength: 6, autocomplete: 'postal-code' });
  const address = h('input', { id: 'shop-address', type: 'text', autocomplete: 'street-address', maxlength: 160 });
  const error = h('p', { class: 'field-error', role: 'alert' });
  const submit = h('button', { class: 'button primary', type: 'submit' }, t('shop.reg.submit'));
  const fields: Record<string, HTMLElement> = { name, category, pincode, address };

  function fail(field: string): void {
    const key = FIELD_MESSAGES[field];
    error.textContent = key ? t(key) : t('shop.checkDetails');
    fields[field]?.focus();
  }

  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h('label', { for: 'shop-name' }, t('shop.reg.name')),
    name,
    h('label', { for: 'shop-category' }, t('shop.reg.category')),
    category,
    h('label', { for: 'shop-pincode' }, t('shop.reg.pincode')),
    pincode,
    h('label', { for: 'shop-address' }, t('shop.reg.address')),
    address,
    error,
    submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      error.textContent = '';
      const input = {
        name: name.value.trim(),
        category: category.value,
        pincode: pincode.value.trim(),
        address: address.value.trim(),
      };
      if (input.name.length < 2) return fail('name');
      if (!input.category) return fail('category');
      if (!/^[1-9]\d{5}$/.test(input.pincode)) return fail('pincode');
      if (input.address.length < 5) return fail('address');

      setBusy(submit, true, t('shop.reg.listing'));
      try {
        await backend.registerShop(input);
      } catch (err) {
        setBusy(submit, false);
        if (err instanceof ShopFailed && err.reason === 'invalid-input' && err.field) fail(err.field);
        else if (err instanceof ShopFailed && err.reason === 'already-registered') await handlers.onListed();
        else error.textContent = failureMessage(err);
        return;
      }
      await handlers.onListed();
    })();
  });

  const signOut = h('button', { class: 'link-button center', type: 'button' }, t('shop.reg.notYou'));
  signOut.addEventListener('click', handlers.onSignOut);

  return {
    el: h(
      'div',
      { class: 'screen' },
      head(),
      h(
        'main',
        { class: 'content' },
        h(
          'div',
          { class: 'headline' },
          h('h1', {}, t('shop.reg.title')),
          h('p', { class: 'lead' }, t('shop.reg.lead')),
        ),
        form,
        signOut,
      ),
    ),
  };
}
