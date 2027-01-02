// The customer's profile on the page: guest or signed in, and their wish list.
// Customers browse as guests; a profile (mobile number and name) adds a wish list.
import { ProfileFailed, type Backend, type MyProfile } from './backend/types';
import { t } from './i18n';
import { h, icon } from './ui';

// ---------- shared state for the page ----------

let current: Promise<MyProfile | null> | null = null;
const listeners = new Set<(me: MyProfile | null) => void>();

/** The profile, loaded once per page. Guests (and failed loads) are null. */
export function myProfile(backend: Backend): Promise<MyProfile | null> {
  current ??= backend.getMyProfile().catch(() => null);
  return current;
}

/** Tells every heart, chip and list on the page about a changed profile. */
export function setProfile(me: MyProfile | null): void {
  current = Promise.resolve(me);
  for (const listener of listeners) listener(me);
}

export async function reloadProfile(backend: Backend): Promise<MyProfile | null> {
  current = null;
  const me = await myProfile(backend);
  setProfile(me);
  return me;
}

/** Calls `listener` now (once loaded) and on every change, while `el` stays on the page. */
function watch(backend: Backend, el: HTMLElement, listener: (me: MyProfile | null) => void): void {
  const wrapped = (me: MyProfile | null) => {
    if (!el.isConnected && el.dataset.mounted) {
      listeners.delete(wrapped);
      return;
    }
    listener(me);
  };
  listeners.add(wrapped);
  void myProfile(backend).then((me) => {
    el.dataset.mounted = '1';
    wrapped(me);
  });
}

export function firstName(me: MyProfile): string {
  return me.name ? me.name.split(' ')[0] : t('profile.fallbackName');
}

export function formatMobile(mobile: string): string {
  return /^\d{10}$/.test(mobile) ? `+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}` : mobile;
}

// ---------- small messages ----------

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** A short message at the bottom of the screen, read out by screen readers. */
export function toast(text: string): void {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('p', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el?.classList.remove('show'), 2800);
}

function wishMessage(reason: string): string {
  switch (reason) {
    case 'deal-ended':
      return t('wish.ended');
    case 'deal-not-found':
      return t('wish.notFound');
    case 'wishlist-full':
      return t('wish.full');
    case 'not-signed-in':
      return t('wish.signIn');
    default:
      return t('common.didNotWork');
  }
}

// ---------- header chip ----------

/** "Guest" or the customer's first name, linking to their profile. */
export function profileChip(backend: Backend): HTMLElement {
  const label = h('span', {}, t('profile.guest'));
  const chip = h('a', { class: 'profile-chip', href: '/me' }, icon('user', 18), label);
  watch(backend, chip, (me) => {
    label.textContent = me ? firstName(me) : t('profile.guest');
    chip.setAttribute('aria-label', me ? t('profile.chipLabel', { name: firstName(me) }) : t('profile.chipGuest'));
  });
  return chip;
}

// ---------- wish list heart ----------

/**
 * Saves an offer to the wish list, or takes it off. A guest is sent to create a profile first,
 * and the offer is saved once they have. `full` draws a labelled button instead of a heart.
 */
export function wishButton(backend: Backend, dealId: string, headline: string, style: 'heart' | 'full' = 'heart'): HTMLButtonElement {
  const text = h('span', {}, t('wish.save'));
  const button = h(
    'button',
    { class: style === 'heart' ? 'wish-heart' : 'button secondary wish-full', type: 'button', 'aria-pressed': 'false' },
    icon('heart', style === 'heart' ? 22 : 20),
    style === 'full' ? text : null,
  );
  let saved = false;
  let signedIn = false;
  let busy = false;

  function show(): void {
    button.setAttribute('aria-pressed', String(saved));
    if (style === 'heart') button.setAttribute('aria-label', saved ? t('wish.savedAria', { offer: headline }) : t('wish.saveAria', { offer: headline }));
    text.textContent = saved ? t('wish.saved') : t('wish.save');
  }
  show();

  watch(backend, button, (me) => {
    signedIn = me !== null;
    if (!busy) {
      saved = !!me?.wishlist.some((w) => w.dealId === dealId);
      show();
    }
  });

  button.addEventListener('click', (event) => {
    // The heart sits over a card link; keep the click from opening the offer.
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    if (!signedIn) {
      window.location.assign(`/me?save=${encodeURIComponent(dealId)}`);
      return;
    }
    const adding = !saved;
    busy = true;
    saved = adding;
    show();
    void (async () => {
      try {
        if (adding) await backend.addToWishlist(dealId);
        else await backend.removeFromWishlist(dealId);
        toast(adding ? t('wish.toastSaved') : t('wish.toastRemoved'));
        busy = false;
        await reloadProfile(backend);
      } catch (err) {
        busy = false;
        saved = !adding;
        show();
        toast(wishMessage(err instanceof ProfileFailed ? err.reason : ''));
      }
    })();
  });
  return button;
}

/** An offer card with a wish-list heart in its top corner. */
export function withHeart(card: HTMLElement, heart: HTMLElement): HTMLElement {
  return h('div', { class: 'card-wrap' }, card, heart);
}

// ---------- first visit ----------

const INTRO_KEY = 'chowk-guest-intro-seen';

function introSeen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_KEY) === '1';
  } catch {
    return false;
  }
}

function markIntroSeen(): void {
  try {
    window.localStorage.setItem(INTRO_KEY, '1');
  } catch {
    // Private mode: the welcome may show again next time, which is fine.
  }
}

/** On a guest's first visit: they can carry on as a guest, or create a profile. */
export function guestWelcome(backend: Backend): HTMLElement {
  const slot = h('div', { class: 'guest-slot' });
  if (introSeen()) return slot;
  void myProfile(backend).then((me) => {
    if (me) return;
    const later = h('button', { class: 'button secondary', type: 'button' }, t('guest.continue'));
    const card = h(
      'section',
      { class: 'card guest-welcome', 'aria-labelledby': 'guest-welcome-title' },
      h('h2', { id: 'guest-welcome-title', class: 'card-title' }, t('guest.welcomeTitle')),
      h(
        'p',
        { class: 'muted' },
        t('guest.welcomeBody'),
      ),
      h(
        'div',
        { class: 'button-row two' },
        h('a', { class: 'button primary', href: '/me?create=1' }, t('guest.createProfile')),
        later,
      ),
    );
    later.addEventListener('click', () => {
      markIntroSeen();
      card.remove();
      toast(t('guest.anyTime'));
    });
    slot.replaceChildren(card);
  });
  return slot;
}

export { markIntroSeen };
