// Shared pieces of the shop screens: the frame with the bottom bar, and common types.
import { t, type MessageKey } from '../i18n';
import { h, icon, langToggle, lockup } from '../ui';
import { ShopFailed, type Dashboard, type ShopBackend } from './types';

export interface View {
  el: HTMLElement;
  /** Stops timers when the view is replaced. */
  dispose?: () => void;
}

export type Tab = 'home' | 'offer' | 'check' | 'qr';

export interface ShopContext {
  backend: ShopBackend;
  dashboard: Dashboard;
  /** Shows another screen, e.g. go('#check'). */
  go(hash: string): void;
  /** Fetches fresh data, then shows `hash` (or redraws the current screen). */
  reload(hash?: string): Promise<void>;
  /** Fetches the dashboard again without changing the screen, so the next screen shown is current. */
  refresh(): Promise<void>;
  signOut(): Promise<void>;
}

/** What to tell the owner when a backend call fails for a reason no screen handles itself. */
export function failureMessage(err: unknown): string {
  const reason = err instanceof ShopFailed ? err.reason : 'unknown';
  switch (reason) {
    case 'not-signed-in':
      return t('shop.err.signedOut');
    case 'plan-limit':
      return t('shop.err.planLimit');
    case 'too-many-offers':
      return t('shop.err.tooMany');
    case 'deal-ended':
      return t('shop.err.ended');
    case 'deal-not-found':
      return t('shop.err.notFound');
    default:
      return t('common.somethingWrong');
  }
}

const TABS: Array<{ tab: Tab; hash: string; label: MessageKey; iconName: 'home' | 'plus' | 'check' | 'qr' }> = [
  { tab: 'home', hash: '#home', label: 'shop.tab.home', iconName: 'home' },
  { tab: 'offer', hash: '#offer', label: 'shop.tab.newOffer', iconName: 'plus' },
  { tab: 'check', hash: '#check', label: 'shop.tab.check', iconName: 'check' },
  { tab: 'qr', hash: '#qr', label: 'shop.tab.qr', iconName: 'qr' },
];

/** The frame every signed-in screen sits in: title bar, content, bottom bar. */
export function shell(active: Tab, title: string, subtitle: string | null, ...content: Array<Node | null>): HTMLElement {
  return h(
    'div',
    { class: 'screen shop' },
    h(
      'header',
      { class: 'topbar shop-head' },
      h('div', {}, h('p', { class: 'shop-title' }, title), subtitle ? h('p', { class: 'topbar-note' }, subtitle) : null),
      h('div', { class: 'topbar-end' }, langToggle(), lockup('#home', t('shop.homeLink'))),
    ),
    h('main', { class: 'content' }, ...content),
    h(
      'nav',
      { class: 'shop-nav', 'aria-label': t('shop.navLabel') },
      ...TABS.map(({ tab, hash, label, iconName }) =>
        h(
          'a',
          { href: hash, class: tab === active ? 'is-active' : undefined, 'aria-current': tab === active ? 'page' : undefined },
          icon(iconName, 24),
          t(label),
        ),
      ),
    ),
  );
}
