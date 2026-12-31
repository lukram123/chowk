// A shop's optional photo and Google Maps link. Both come from the network, so they are checked
// here before they go into an <img src> or an <a href>. The same rules run on the server
// (parseMapsUrl and decodePhoto in functions/src/shop.ts).

const MAPS_HOSTS = /^(?:(?:www\.)?google\.(?:com|co\.in)|maps\.google\.(?:com|co\.in))$/;
export const MAX_MAPS_URL_LENGTH = 500;

function isGoogleMapsUrl(url: URL): boolean {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if (host === 'maps.app.goo.gl') return url.pathname.length > 1;
  if (host === 'goo.gl') return url.pathname.startsWith('/maps');
  if (MAPS_HOSTS.test(host)) return host.startsWith('maps.') || url.pathname.startsWith('/maps');
  return false;
}

/**
 * The Google Maps link in what a shop owner pasted, which is often a whole share message.
 * Returns `{ url: null }` for an empty box (clears the link) and null when there is no
 * Google Maps link in it.
 */
export function parseMapsLink(pasted: string): { url: string | null } | null {
  const text = pasted.trim();
  if (text === '') return { url: null };
  const found = text.match(/https?:\/\/\S+/i)?.[0] ?? (/^[\w.-]+\.[a-z]{2,}\/\S*$/i.test(text) ? `https://${text}` : '');
  try {
    const url = new URL(found.replace(/^http:/i, 'https:'));
    return isGoogleMapsUrl(url) && url.href.length <= MAX_MAPS_URL_LENGTH ? { url: url.href } : null;
  } catch {
    return null;
  }
}

/** A Google Maps search for a point, used when the owner sets the link from where they stand. */
export function mapsLinkForPoint(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}

/** The shop's Maps link if it is safe to link to, else null. */
export function mapsHref(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null;
  try {
    const url = new URL(value);
    return isGoogleMapsUrl(url) ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * The shop's photo address if it is safe to load: https, the local Storage emulator, or a
 * data: image (demo mode keeps photos in the browser).
 */
export function photoSrc(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null;
  if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) return url.href;
  } catch {
    // fall through
  }
  return null;
}
