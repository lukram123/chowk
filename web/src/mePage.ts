// The customer's profile at /me. Guests see what a profile adds and can create one (mobile
// number, then name). Signed-in customers see their name, their wish list and Sign out.
//   /me?create=1      opens straight on "Create your profile"
//   /me?save=<dealId> came from a heart while a guest: the offer is saved once they sign in
import { ProfileFailed, type Backend, type MyProfile, type WishItem } from './backend/types';
import { config } from './config';
import { endsLabel } from './feed';
import { offerCard, offerHref } from './offerCard';
import { otpForm } from './otpForm';
import { firstName, formatMobile, markIntroSeen, reloadProfile, setProfile, toast, withHeart } from './profile';
import { photoSrc } from './shopLinks';
import { t } from './i18n';
import { h, icon, langToggle, lockup, messageView, setBusy } from './ui';



function feedHref(): string {
  return config.defaultPincode ? '/' : '/pincode';
}

function topbar(): HTMLElement {
  return h(
    'header',
    { class: 'topbar' },
    lockup(),
    h('div', { class: 'topbar-end' }, h('a', { class: 'topbar-note', href: feedHref() }, t('me.offersLink')), langToggle()),
  );
}

function cleanName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, ' ');
  return name.length >= 2 && name.length <= 40 && !/[<>]/.test(name) ? name : null;
}

/** Name field with its label and error; `read()` returns the tidy name or shows the error. */
function nameField(initial = ''): { el: HTMLElement[]; input: HTMLInputElement; read: () => string | null; error: HTMLElement } {
  const input = h('input', {
    id: 'profile-name',
    type: 'text',
    autocomplete: 'name',
    maxlength: 40,
    placeholder: t('me.yourName'),
    'aria-describedby': 'profile-name-error',
  });
  input.value = initial;
  const error = h('p', { id: 'profile-name-error', class: 'field-error', role: 'alert' });
  return {
    el: [h('label', { for: 'profile-name' }, t('me.yourName')), input, error],
    input,
    error,
    read() {
      const name = cleanName(input.value);
      error.textContent = name ? '' : t('me.nameRule');
      if (!name) input.focus();
      return name;
    },
  };
}

async function saveWished(backend: Backend, dealId: string | null): Promise<string | null> {
  if (!dealId) return null;
  try {
    await backend.addToWishlist(dealId);
    return t('me.savedToList');
  } catch (err) {
    if (err instanceof ProfileFailed && err.reason === 'deal-ended') return t('me.endedNotSaved');
    if (err instanceof ProfileFailed && err.reason === 'wishlist-full') return t('me.fullNotSaved');
    return t('me.couldNotSave');
  }
}

// ---------- guest ----------

function guestView(backend: Backend, pendingSave: string | null, openCreate: boolean, done: (note: string | null) => void): HTMLElement {
  const body = h('div', { class: 'stack' });

  function intro(): void {
    const create = h('button', { class: 'button primary', type: 'button' }, t('me.createYourProfile'));
    const signIn = h('button', { class: 'link-button center', type: 'button' }, t('me.haveProfile'));
    create.addEventListener('click', () => createStep());
    signIn.addEventListener('click', () => verifyStep(null));
    body.replaceChildren(
      h(
        'ul',
        { class: 'facts' },
        h('li', {}, icon('check'), h('span', {}, t('me.benefitGuest'))),
        h('li', {}, icon('heart'), h('span', {}, t('me.benefitWish'))),
        h('li', {}, icon('user'), h('span', {}, t('me.benefitSimple'))),
      ),
      create,
      signIn,
      h('a', { class: 'button secondary', href: feedHref() }, t('guest.continue')),
    );
  }

  function createStep(): void {
    const name = nameField();
    const next = h('button', { class: 'button primary', type: 'submit' }, t('me.continue'));
    const form = h('form', { class: 'form', novalidate: true }, ...name.el, h('p', { class: 'help' }, t('me.shownOnlyToYou')), next);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = name.read();
      if (value) verifyStep(value);
    });
    const back = h('button', { class: 'link-button center', type: 'button' }, t('me.back'));
    back.addEventListener('click', intro);
    body.replaceChildren(h('h2', { class: 'section-title' }, t('me.createYourProfile')), form, back);
    name.input.focus();
  }

  /** Mobile number and code. With a name this creates the profile; without, it signs in. */
  function verifyStep(name: string | null): void {
    const otp = otpForm(backend, {
      submitLabel: name ? t('me.verifyCreate') : t('me.verifySignIn'),
      onVerified: async () => {
        markIntroSeen();
        let note: string | null = null;
        if (name) {
          try {
            await backend.saveProfile(name);
          } catch {
            note = t('me.nameNotSaved');
          }
        }
        note = (await saveWished(backend, pendingSave)) ?? note ?? (name ? t('me.welcomeReady', { name: name.split(' ')[0] }) : null);
        otp.dispose();
        done(note);
      },
    });
    const back = h('button', { class: 'link-button center', type: 'button' }, t('me.back'));
    back.addEventListener('click', () => {
      otp.dispose();
      if (name) createStep();
      else intro();
    });
    body.replaceChildren(
      h('h2', { class: 'section-title' }, name ? t('me.hiVerify', { name: name.split(' ')[0] }) : t('me.signInWithMobile')),
      h('p', { class: 'muted' }, t('me.smsNote')),
      otp.el,
      back,
    );
  }

  if (openCreate) createStep();
  else intro();

  return h(
    'div',
    { class: 'screen' },
    topbar(),
    h(
      'main',
      { class: 'content' },
      h(
        'div',
        { class: 'headline' },
        h('p', { class: 'eyebrow' }, t('me.yourProfile')),
        h('h1', {}, t('me.browsingGuest')),
        pendingSave
          ? h('p', { class: 'notice' }, t('me.toSave'))
          : h('p', { class: 'lead' }, t('me.guestLead')),
      ),
      body,
    ),
  );
}

// ---------- signed in ----------

function wishMeta(item: WishItem, now: number): string {
  switch (item.state) {
    case 'ended':
      return t('me.stateEnded');
    case 'paused':
      return t('me.statePaused');
    case 'soon':
      return t('me.stateSoon');
    default:
      return endsLabel(item.endsAt, now);
  }
}

function wishCard(backend: Backend, item: WishItem, now: number, onRemoved: () => void): HTMLElement {
  const card = offerCard({
    href: offerHref(item.shopCode, item.dealId),
    tag: item.tag,
    bandNote: '',
    eyebrow: item.shopName,
    headline: item.headline,
    meta: wishMeta(item, now),
    photo: photoSrc(item.photoUrl),
  });
  if (item.state !== 'live') card.classList.add('faded');

  const remove = h(
    'button',
    { class: 'wish-heart', type: 'button', 'aria-pressed': 'true', 'aria-label': t('me.removeAria', { offer: item.headline }) },
    icon('heart', 22),
  );
  remove.addEventListener('click', (event) => {
    event.preventDefault();
    remove.disabled = true;
    void (async () => {
      try {
        await backend.removeFromWishlist(item.dealId);
        toast(t('wish.toastRemoved'));
        onRemoved();
      } catch {
        remove.disabled = false;
        toast(t('common.didNotWork'));
      }
    })();
  });
  return withHeart(card, remove);
}

function signedInView(backend: Backend, me: MyProfile, note: string | null, rerender: (note: string | null) => void): HTMLElement {
  const now = Date.now();

  // Name: asked for when missing (e.g. signed in to redeem), else editable on request.
  const nameBox = h('div', { class: 'stack' });
  function nameForm(): void {
    const name = nameField(me.name ?? '');
    const save = h('button', { class: 'button primary', type: 'submit' }, t('me.saveName'));
    const form = h('form', { class: 'form', novalidate: true }, ...name.el, save);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = name.read();
      if (!value) return;
      void (async () => {
        setBusy(save, true, t('me.saving'));
        try {
          await backend.saveProfile(value);
          rerender(t('me.nameSaved'));
        } catch (err) {
          setBusy(save, false);
          name.error.textContent =
            err instanceof ProfileFailed && err.reason === 'invalid-input' ? t('me.nameRule') : t('me.didNotSave');
        }
      })();
    });
    nameBox.replaceChildren(
      h('section', { class: 'card' }, h('h2', { class: 'card-title' }, me.name ? t('me.changeYourName') : t('me.addYourName')), form),
    );
  }
  if (me.name) {
    const edit = h('button', { class: 'link-button', type: 'button' }, t('me.changeName'));
    edit.addEventListener('click', nameForm);
    nameBox.replaceChildren(edit);
  } else {
    nameForm();
  }

  const list =
    me.wishlist.length === 0
      ? h(
          'section',
          { class: 'card empty-wish' },
          icon('heart', 28),
          h('p', {}, t('me.nothingSaved')),
          h('a', { class: 'button tint', href: feedHref() }, t('me.browse')),
        )
      : h('div', { class: 'offer-grid' }, ...me.wishlist.map((item) => wishCard(backend, item, now, () => rerender(null))));

  const signOut = h('button', { class: 'link-button center', type: 'button' }, t('me.signOut'));
  signOut.addEventListener('click', () => {
    void (async () => {
      setBusy(signOut, true, t('me.signingOut'));
      await backend.signOut();
      setProfile(null);
      rerender(null);
    })();
  });

  return h(
    'div',
    { class: 'screen' },
    topbar(),
    h(
      'main',
      { class: 'content' },
      h(
        'div',
        { class: 'headline' },
        h('p', { class: 'eyebrow' }, t('me.yourProfile')),
        h('h1', {}, me.name ? t('me.hi', { name: firstName(me) }) : t('me.yourProfile')),
        h('p', { class: 'lead' }, formatMobile(me.mobile)),
        note ? h('p', { class: 'notice', role: 'status' }, note) : null,
      ),
      nameBox,
      h(
        'section',
        { class: 'block' },
        h('h2', { class: 'section-title' }, me.wishlist.length > 0 ? t('me.wishCount', { count: me.wishlist.length }) : t('me.wishTitle')),
        list,
      ),
      signOut,
    ),
  );
}

// ---------- page ----------

export function mountMePage(root: HTMLElement, backend: Backend): void {
  document.title = t('me.docTitle');
  const params = new URLSearchParams(window.location.search);
  let pendingSave = params.get('save');
  const openCreate = params.get('create') === '1';
  // The query has done its job once read; a reload should not repeat it.
  if (pendingSave || openCreate) window.history.replaceState(null, '', '/me');

  async function render(note: string | null): Promise<void> {
    let me: MyProfile | null;
    try {
      me = await reloadProfile(backend);
    } catch {
      root.replaceChildren(
        messageView({ title: t('me.loadFailed'), body: t('common.checkConnection'), action: { label: t('common.tryAgain'), run: () => void render(null) } }),
      );
      return;
    }
    if (!me) {
      root.replaceChildren(guestView(backend, pendingSave, openCreate, (n) => void render(n)));
      return;
    }
    // Already signed in when a guest heart sent them here: save it now.
    if (pendingSave) {
      note = (await saveWished(backend, pendingSave)) ?? note;
      pendingSave = null;
      me = (await reloadProfile(backend)) ?? me;
    }
    root.replaceChildren(signedInView(backend, me, note, (n) => void render(n)));
  }

  void render(null);
}
