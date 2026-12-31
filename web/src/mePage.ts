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
import { h, icon, lockup, messageView, setBusy } from './ui';

const NAME_MESSAGE = 'Enter your name in 2 to 40 characters.';

function feedHref(): string {
  return config.defaultPincode ? '/' : '/pincode';
}

function topbar(): HTMLElement {
  return h('header', { class: 'topbar' }, lockup(), h('a', { class: 'topbar-note', href: feedHref() }, 'Offers'));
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
    placeholder: 'Your name',
    'aria-describedby': 'profile-name-error',
  });
  input.value = initial;
  const error = h('p', { id: 'profile-name-error', class: 'field-error', role: 'alert' });
  return {
    el: [h('label', { for: 'profile-name' }, 'Your name'), input, error],
    input,
    error,
    read() {
      const name = cleanName(input.value);
      error.textContent = name ? '' : NAME_MESSAGE;
      if (!name) input.focus();
      return name;
    },
  };
}

async function saveWished(backend: Backend, dealId: string | null): Promise<string | null> {
  if (!dealId) return null;
  try {
    await backend.addToWishlist(dealId);
    return 'Saved to your wish list.';
  } catch (err) {
    if (err instanceof ProfileFailed && err.reason === 'deal-ended') return 'That offer has ended, so it was not saved.';
    if (err instanceof ProfileFailed && err.reason === 'wishlist-full') return 'Your wish list is full, so that offer was not saved.';
    return 'That offer could not be saved. Try the heart on it again.';
  }
}

// ---------- guest ----------

function guestView(backend: Backend, pendingSave: string | null, openCreate: boolean, done: (note: string | null) => void): HTMLElement {
  const body = h('div', { class: 'stack' });

  function intro(): void {
    const create = h('button', { class: 'button primary', type: 'button' }, 'Create your profile');
    const signIn = h('button', { class: 'link-button center', type: 'button' }, 'Already have a profile? Sign in');
    create.addEventListener('click', () => createStep());
    signIn.addEventListener('click', () => verifyStep(null));
    body.replaceChildren(
      h(
        'ul',
        { class: 'facts' },
        h('li', {}, icon('check'), h('span', {}, 'See and use every offer as a guest. No sign-up needed.')),
        h('li', {}, icon('heart'), h('span', {}, 'With a profile, save offers you like to a wish list and find them later.')),
        h('li', {}, icon('user'), h('span', {}, 'Your profile is just your name and mobile number.')),
      ),
      create,
      signIn,
      h('a', { class: 'button secondary', href: feedHref() }, 'Continue as guest'),
    );
  }

  function createStep(): void {
    const name = nameField();
    const next = h('button', { class: 'button primary', type: 'submit' }, 'Continue');
    const form = h('form', { class: 'form', novalidate: true }, ...name.el, h('p', { class: 'help' }, 'Shown only to you.'), next);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = name.read();
      if (value) verifyStep(value);
    });
    const back = h('button', { class: 'link-button center', type: 'button' }, 'Back');
    back.addEventListener('click', intro);
    body.replaceChildren(h('h2', { class: 'section-title' }, 'Create your profile'), form, back);
    name.input.focus();
  }

  /** Mobile number and code. With a name this creates the profile; without, it signs in. */
  function verifyStep(name: string | null): void {
    const otp = otpForm(backend, {
      submitLabel: name ? 'Verify and create profile' : 'Verify and sign in',
      onVerified: async () => {
        markIntroSeen();
        let note: string | null = null;
        if (name) {
          try {
            await backend.saveProfile(name);
          } catch {
            note = 'You are signed in, but your name was not saved. Add it below.';
          }
        }
        note = (await saveWished(backend, pendingSave)) ?? note ?? (name ? `Welcome, ${name.split(' ')[0]}! Your profile is ready.` : null);
        otp.dispose();
        done(note);
      },
    });
    const back = h('button', { class: 'link-button center', type: 'button' }, 'Back');
    back.addEventListener('click', () => {
      otp.dispose();
      if (name) createStep();
      else intro();
    });
    body.replaceChildren(
      h('h2', { class: 'section-title' }, name ? `Hi ${name.split(' ')[0]}, verify your mobile number` : 'Sign in with your mobile number'),
      h('p', { class: 'muted' }, 'We send a 6-digit code by SMS. Your number is not shown to shops.'),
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
        h('p', { class: 'eyebrow' }, 'Your profile'),
        h('h1', {}, 'You are browsing as a guest'),
        pendingSave
          ? h('p', { class: 'notice' }, 'Create your profile, or sign in, to save that offer to your wish list.')
          : h('p', { class: 'lead' }, 'Create a profile to keep a wish list of offers.'),
      ),
      body,
    ),
  );
}

// ---------- signed in ----------

function wishMeta(item: WishItem, now: number): string {
  switch (item.state) {
    case 'ended':
      return 'This offer has ended';
    case 'paused':
      return 'Paused by the shop for now';
    case 'soon':
      return 'Starts soon';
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
    { class: 'wish-heart', type: 'button', 'aria-pressed': 'true', 'aria-label': `Remove from wish list: ${item.headline}` },
    icon('heart', 22),
  );
  remove.addEventListener('click', (event) => {
    event.preventDefault();
    remove.disabled = true;
    void (async () => {
      try {
        await backend.removeFromWishlist(item.dealId);
        toast('Removed from your wish list');
        onRemoved();
      } catch {
        remove.disabled = false;
        toast('That did not work. Check your connection and try again.');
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
    const save = h('button', { class: 'button primary', type: 'submit' }, 'Save name');
    const form = h('form', { class: 'form', novalidate: true }, ...name.el, save);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = name.read();
      if (!value) return;
      void (async () => {
        setBusy(save, true, 'Saving…');
        try {
          await backend.saveProfile(value);
          rerender('Your name is saved.');
        } catch (err) {
          setBusy(save, false);
          name.error.textContent =
            err instanceof ProfileFailed && err.reason === 'invalid-input' ? NAME_MESSAGE : 'That did not save. Try again.';
        }
      })();
    });
    nameBox.replaceChildren(
      h('section', { class: 'card' }, h('h2', { class: 'card-title' }, me.name ? 'Change your name' : 'Add your name'), form),
    );
  }
  if (me.name) {
    const edit = h('button', { class: 'link-button', type: 'button' }, 'Change name');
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
          h('p', {}, 'Nothing saved yet. Tap the heart on any offer to keep it here.'),
          h('a', { class: 'button tint', href: feedHref() }, 'Browse offers'),
        )
      : h('div', { class: 'offer-grid' }, ...me.wishlist.map((item) => wishCard(backend, item, now, () => rerender(null))));

  const signOut = h('button', { class: 'link-button center', type: 'button' }, 'Sign out');
  signOut.addEventListener('click', () => {
    void (async () => {
      setBusy(signOut, true, 'Signing out…');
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
        h('p', { class: 'eyebrow' }, 'Your profile'),
        h('h1', {}, me.name ? `Hi, ${firstName(me)}` : 'Your profile'),
        h('p', { class: 'lead' }, formatMobile(me.mobile)),
        note ? h('p', { class: 'notice', role: 'status' }, note) : null,
      ),
      nameBox,
      h(
        'section',
        { class: 'block' },
        h('h2', { class: 'section-title' }, me.wishlist.length > 0 ? `Your wish list (${me.wishlist.length})` : 'Your wish list'),
        list,
      ),
      signOut,
    ),
  );
}

// ---------- page ----------

export function mountMePage(root: HTMLElement, backend: Backend): void {
  document.title = 'Your profile · Chowk';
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
        messageView({ title: 'Your profile did not load', body: 'Check your connection and try again.', action: { label: 'Try again', run: () => void render(null) } }),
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
