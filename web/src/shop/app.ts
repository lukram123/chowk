// Chowk for shops: the app a shop owner uses at /shop. Signs in by mobile number,
// then moves between a few screens with the bottom bar; the address hash keeps
// the phone's back button working.
import { t } from '../i18n';
import { loadingView, messageView } from '../ui';
import { checkView } from './check';
import { homeView } from './home';
import { offerView } from './offer';
import { registerView, signInView } from './onboard';
import { qrView } from './qrPage';
import { detailsView } from './details';
import { resultsView } from './results';
import type { ShopContext, View } from './shell';
import { ShopFailed, type Dashboard, type ShopBackend } from './types';

export function mountShopApp(root: HTMLElement, backend: ShopBackend): void {
  let dispose: (() => void) | undefined;
  let dashboard: Dashboard | null = null;

  function show(view: View): void {
    dispose?.();
    dispose = view.dispose;
    root.replaceChildren(view.el);
    window.scrollTo(0, 0);
  }

  function context(current: Dashboard): ShopContext {
    return {
      backend,
      dashboard: current,
      go(hash) {
        if (window.location.hash === hash) route();
        else window.location.hash = hash;
      },
      async reload(hash) {
        await load(hash);
      },
      async refresh() {
        try {
          dashboard = await backend.getDashboard();
        } catch {
          // Keep what is shown; the next full load reports any problem.
        }
      },
      async signOut() {
        await backend.signOut();
        dashboard = null;
        showSignIn();
      },
    };
  }

  function route(): void {
    if (!dashboard) return;
    const ctx = context(dashboard);
    // Screens about one offer carry its id: #offer/<id> edits it, #results/<id> shows its results.
    const [screen, rawId] = window.location.hash.replace(/^#/, '').split('/');
    let dealId: string | null = null;
    try {
      dealId = rawId ? decodeURIComponent(rawId) : null;
    } catch {
      dealId = null;
    }
    switch (screen) {
      case 'offer':
        show(offerView(ctx, dealId));
        break;
      case 'check':
        show(checkView(ctx));
        break;
      case 'results':
        show(resultsView(ctx, dealId));
        break;
      case 'details':
        show(detailsView(ctx));
        break;
      case 'qr':
        show(qrView(ctx));
        break;
      default:
        show(homeView(ctx));
    }
  }

  function showSignIn(): void {
    show(signInView(backend, () => load('#home')));
  }

  /** Loads the dashboard and shows the screen for `hash`; sends the owner to sign-in or listing as needed. */
  async function load(hash?: string): Promise<void> {
    try {
      dashboard = await backend.getDashboard();
    } catch (err) {
      const reason = err instanceof ShopFailed ? err.reason : 'unknown';
      dashboard = null;
      if (reason === 'no-shop') {
        show(registerView(backend, { onListed: () => load('#qr'), onSignOut: () => backend.signOut().then(showSignIn) }));
      } else if (reason === 'not-signed-in') {
        showSignIn();
      } else {
        show({
          el: messageView({
            title: t('shop.loadFailed'),
            body: t('common.checkConnection'),
            action: { label: t('common.tryAgain'), run: () => void load(hash) },
          }),
        });
      }
      return;
    }
    if (hash !== undefined && window.location.hash !== hash) window.location.hash = hash;
    else route();
  }

  window.addEventListener('hashchange', route);

  void (async () => {
    show({ el: loadingView(t('shop.opening')) });
    let signedIn = false;
    try {
      signedIn = await backend.isSignedIn();
    } catch {
      // treat as signed out
    }
    if (signedIn) await load();
    else showSignIn();
  })();
}
