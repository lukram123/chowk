import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { categoryLabel, lang, setLangForTests, t } from './i18n';
import { en } from './messages/en';
import { kn } from './messages/kn';

describe('i18n', () => {
  it('defaults to English where there is no browser', () => {
    assert.equal(lang(), 'en');
    assert.equal(t('feed.title', { pincode: '560102' }), 'Offers in 560102');
  });

  it('gives Kannada text with the same placeholders filled', () => {
    setLangForTests('kn');
    try {
      assert.equal(t('feed.title', { pincode: '560102' }), '560102 ನಲ್ಲಿ ಆಫರ್‌ಗಳು');
      assert.equal(categoryLabel('Salon'), 'ಸಲೂನ್');
      assert.equal(categoryLabel('Bakery'), 'Bakery');
    } finally {
      setLangForTests('en');
    }
  });

  it('has every Kannada entry filled, with the same placeholders as English', () => {
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      assert.ok(kn[key] && kn[key].trim().length > 0, `kn is missing ${key}`);
      const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
      assert.equal(names(kn[key]), names(en[key]), `placeholders differ for ${key}`);
    }
  });
});
