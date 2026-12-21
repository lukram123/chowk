import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapsHref, mapsLinkForPoint, parseMapsLink, photoSrc } from './shopLinks';

describe('parseMapsLink', () => {
  it('finds the link in a pasted share message', () => {
    assert.deepEqual(parseMapsLink('Meera Salon\nhttps://maps.app.goo.gl/AbC123'), { url: 'https://maps.app.goo.gl/AbC123' });
    assert.deepEqual(parseMapsLink('maps.app.goo.gl/AbC123'), { url: 'https://maps.app.goo.gl/AbC123' });
    assert.deepEqual(parseMapsLink('https://www.google.co.in/maps/place/X'), { url: 'https://www.google.co.in/maps/place/X' });
  });

  it('treats an empty box as clearing the link', () => {
    assert.deepEqual(parseMapsLink('  '), { url: null });
  });

  it('refuses links that are not Google Maps', () => {
    for (const bad of ['https://example.com', 'near the temple', 'https://google.com/search?q=x', 'javascript:alert(1)']) {
      assert.equal(parseMapsLink(bad), null, bad);
    }
  });

  it('builds a link for a point that it also accepts', () => {
    const link = mapsLinkForPoint(12.912345678, 77.6412);
    assert.equal(link, 'https://www.google.com/maps/search/?api=1&query=12.912346,77.641200');
    assert.deepEqual(parseMapsLink(link), { url: link });
  });
});

describe('mapsHref and photoSrc', () => {
  it('only passes safe addresses through', () => {
    assert.equal(mapsHref('https://maps.app.goo.gl/X'), 'https://maps.app.goo.gl/X');
    assert.equal(mapsHref('javascript:alert(1)'), null);
    assert.equal(mapsHref(undefined), null);
    assert.equal(photoSrc('https://firebasestorage.googleapis.com/v0/b/x/o/y?alt=media'), 'https://firebasestorage.googleapis.com/v0/b/x/o/y?alt=media');
    assert.equal(photoSrc('http://127.0.0.1:9199/v0/b/x/o/y'), 'http://127.0.0.1:9199/v0/b/x/o/y');
    assert.equal(photoSrc('data:image/jpeg;base64,/9j/4AAQ'), 'data:image/jpeg;base64,/9j/4AAQ');
    assert.equal(photoSrc('data:text/html;base64,PGI+'), null);
    assert.equal(photoSrc('http://example.com/a.jpg'), null);
    assert.equal(photoSrc('javascript:alert(1)'), null);
  });
});
