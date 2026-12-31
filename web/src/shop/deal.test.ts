import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dealPhase, extendedEnd, isRunning, offerHash, shareText } from './deal';

const NOW = Date.UTC(2026, 9, 4, 10, 0); // 4 Oct 2026, 3:30 pm in India
const DAY = 24 * 60 * 60 * 1000;
const endOf = (day: number) => Date.UTC(2026, 9, day, 18, 30) - 1; // end of that October day in India

describe('dealPhase', () => {
  const base = { startsAt: NOW - DAY, endsAt: NOW + DAY };

  it('follows status and dates', () => {
    assert.equal(dealPhase({ ...base, status: 'live' }, NOW), 'live');
    assert.equal(dealPhase({ ...base, status: 'paused' }, NOW), 'paused');
    assert.equal(dealPhase({ ...base, status: 'live', startsAt: NOW + 1 }, NOW), 'scheduled');
    assert.equal(dealPhase({ ...base, status: 'live', endsAt: NOW - 1 }, NOW), 'expired');
    assert.equal(dealPhase({ ...base, status: 'paused', endsAt: NOW - 1 }, NOW), 'expired');
    assert.equal(dealPhase({ ...base, status: 'ended' }, NOW), 'ended');
  });
});

describe('extendedEnd', () => {
  it('adds days to the current end date', () => {
    assert.equal(extendedEnd(endOf(12), NOW, 7), endOf(19));
    assert.equal(extendedEnd(endOf(12), NOW, 14), endOf(26));
  });

  it('counts from today when the end date has passed', () => {
    assert.equal(extendedEnd(endOf(1), NOW, 7), endOf(11));
  });
});

describe('isRunning and offerHash', () => {
  it('counts live, paused and upcoming offers as running', () => {
    assert.deepEqual(
      (['live', 'paused', 'scheduled', 'expired', 'ended'] as const).map(isRunning),
      [true, true, true, false, false],
    );
  });

  it('puts the offer id in the screen address', () => {
    assert.equal(offerHash('results', 'abc'), '#results/abc');
    assert.equal(offerHash('offer', 'a/b c'), '#offer/a%2Fb%20c');
  });
});

describe('shareText', () => {
  const shop = { code: 'MS2041', name: 'Meera Salon', category: 'Salon', pincode: '560102', address: '' };
  const link = 'https://chowk.example/s/MS2041';

  it('builds a post for one offer with its validity and the link', () => {
    assert.equal(
      shareText(shop, [{ headline: 'Flat 30% off haircut and styling', endsAt: endOf(12) }], link),
      'Flat 30% off haircut and styling at Meera Salon, 560102.\n' +
        'Valid till 12 Oct.\n' +
        'Scan the Chowk QR at the shop counter, or open https://chowk.example/s/MS2041',
    );
  });

  it('lists several offers, each with its own end date', () => {
    assert.equal(
      shareText(
        shop,
        [
          { headline: 'Flat 30% off haircut and styling', endsAt: endOf(12) },
          { headline: 'Free head massage with any haircut', endsAt: endOf(9) },
        ],
        link,
      ),
      'Offers at Meera Salon, 560102:\n' +
        '• Flat 30% off haircut and styling (till 12 Oct)\n' +
        '• Free head massage with any haircut (till 9 Oct)\n' +
        'Scan the Chowk QR at the shop counter, or open https://chowk.example/s/MS2041',
    );
  });
});
