// My QR: the counter standee with the shop's QR code, ready to print, and
// ready-to-paste text for sharing the offer on WhatsApp.
import { config } from '../config';
import { encodeQr, qrPath } from '../qr';
import { t } from '../i18n';
import { h, logoMark } from '../ui';
import { shell, type ShopContext, type View } from './shell';
import { dealPhase, shareText } from './deal';

const SVG_NS = 'http://www.w3.org/2000/svg';

function qrSvg(text: string): SVGSVGElement {
  const { path, viewBoxSize } = qrPath(encodeQr(text));
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${viewBoxSize} ${viewBoxSize}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('qr.aria'));
  svg.setAttribute('shape-rendering', 'crispEdges');
  const background = document.createElementNS(SVG_NS, 'rect');
  background.setAttribute('width', String(viewBoxSize));
  background.setAttribute('height', String(viewBoxSize));
  background.setAttribute('fill', '#ffffff');
  const modules = document.createElementNS(SVG_NS, 'path');
  modules.setAttribute('d', path);
  modules.setAttribute('fill', '#0b1b33');
  svg.append(background, modules);
  return svg;
}

function step(n: number, text: string): HTMLElement {
  return h('div', { class: 'standee-step' }, h('span', {}, String(n)), h('p', {}, text));
}

export function qrView(ctx: ShopContext): View {
  const { shop, deals } = ctx.dashboard;
  const site = config.siteUrl ?? window.location.origin;
  const link = `${site}/s/${shop.code}`;
  const printedCode = `${shop.code.slice(0, 2)} ${shop.code.slice(2)}`;

  const standee = h(
    'section',
    { class: 'standee', 'aria-label': t('qr.standeeAria') },
    h(
      'div',
      { class: 'standee-page' },
      h('div', { class: 'standee-brand' }, logoMark(28), h('span', {}, 'Chowk')),
      h('p', { class: 'standee-title' }, t('qr.scanTitle')),
      h('div', { class: 'standee-qr' }, qrSvg(link)),
      h('div', {}, h('p', { class: 'standee-shop' }, shop.name), h('p', { class: 'standee-code' }, t('qr.shopCode', { code: printedCode }))),
      h(
        'div',
        { class: 'standee-steps' },
        step(1, t('qr.step1')),
        step(2, t('qr.step2')),
        step(3, t('qr.step3')),
      ),
      h('p', { class: 'standee-foot' }, t('qr.foot', { site: site.replace(/^https?:\/\//, '') })),
    ),
  );

  const printButton = h('button', { class: 'button primary no-print', type: 'button' }, t('qr.print'));
  printButton.addEventListener('click', () => window.print());

  let share: HTMLElement | null = null;
  // Live and upcoming offers, newest first; paused ones are left out because customers cannot use them.
  const now = Date.now();
  const shareable = deals.filter((d) => {
    const phase = dealPhase(d, now);
    return phase === 'live' || phase === 'scheduled';
  });
  if (shareable.length > 0) {
    const text = h('textarea', { id: 'share-text', class: 'share-text', readonly: true, rows: Math.max(6, shareable.length * 2 + 3) });
    text.value = shareText(shop, shareable, link);
    const copy = h('button', { class: 'button secondary', type: 'button' }, t('qr.copy'));
    copy.addEventListener('click', () => {
      void (async () => {
        try {
          await navigator.clipboard.writeText(text.value);
        } catch {
          text.select();
          document.execCommand('copy');
        }
        copy.textContent = t('qr.copied');
        setTimeout(() => {
          copy.textContent = t('qr.copy');
        }, 2000);
      })();
    });
    share = h(
      'section',
      { class: 'card no-print' },
      h('h2', { class: 'card-title' }, shareable.length > 1 ? t('qr.shareMany') : t('qr.shareOne')),
      h('label', { for: 'share-text' }, t('qr.pasteWhatsapp')),
      text,
      copy,
    );
  }

  return {
    el: shell(
      'qr',
      t('shop.tab.qr'),
      shop.name,
      h('p', { class: 'muted no-print' }, t('qr.printHelp')),
      standee,
      printButton,
      share,
    ),
  };
}
