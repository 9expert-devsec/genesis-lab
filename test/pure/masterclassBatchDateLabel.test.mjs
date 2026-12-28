import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  batchDays,
  formatBatchDays,
  isWeekendOnly,
  batchDateText,
} from '@/lib/masterclass/batchDateLabel';
import { withTZ } from '../withTZ.mjs';

/**
 * Every training day of a Masterclass batch, in one label.
 *
 * Each `dates` entry is stored as a Bangkok midnight (17:00Z the day before),
 * so a formatter that reads the runtime zone instead of Asia/Bangkok names the
 * previous day under TZ=UTC / Los Angeles. Every row runs under all three.
 */

const ZONES = ['UTC', 'Asia/Bangkok', 'America/Los_Angeles'];

/** 'YYYY-MM-DD' → a batch `dates` entry at Bangkok midnight. */
const day = (ymd, day_label) => ({ date: `${ymd}T00:00:00+07:00`, ...(day_label ? { day_label } : {}) });
const days = (...ymds) => ymds.map((d) => day(d));

const ROWS = [
  [['2027-01-23', '2027-01-24'], '23 - 24 Jan 2027', '23 - 24 มกราคม 2570'],
  [['2027-01-22', '2027-01-23', '2027-01-24'], '22 - 24 Jan 2027', '22 - 24 มกราคม 2570'],
  [['2027-01-30', '2027-01-31', '2027-02-01'], '30 Jan - 1 Feb 2027', '30 มกราคม - 1 กุมภาพันธ์ 2570'],
  [['2026-12-31', '2027-01-01'], '31 Dec 2026 - 1 Jan 2027', '31 ธันวาคม 2569 - 1 มกราคม 2570'],
  [['2027-01-23', '2027-01-30'], '23, 30 Jan 2027', '23, 30 มกราคม 2570'],
  [['2027-01-30', '2027-02-06'], '30 Jan, 6 Feb 2027', '30 มกราคม, 6 กุมภาพันธ์ 2570'],
  [['2027-01-23', '2027-01-24', '2027-01-30', '2027-01-31'], '23 - 24, 30 - 31 Jan 2027', '23 - 24, 30 - 31 มกราคม 2570'],
  [['2027-01-31', '2027-02-01', '2027-02-06'], '31 Jan - 1 Feb, 6 Feb 2027', '31 มกราคม - 1 กุมภาพันธ์, 6 กุมภาพันธ์ 2570'],
  [['2026-12-26', '2027-01-02'], '26 Dec 2026, 2 Jan 2027', '26 ธันวาคม 2569, 2 มกราคม 2570'],
];

for (const tz of ZONES) {
  test(`[TZ=${tz}] one day: English card label carries the weekday`, () => {
    withTZ(tz, () => {
      assert.equal(formatBatchDays(days('2027-01-23'), { weekday: true }), 'Sat, 23 Jan 2027');
      assert.equal(formatBatchDays(days('2027-01-23')), '23 Jan 2027');
      assert.equal(formatBatchDays(days('2027-01-23'), { locale: 'th' }), '23 มกราคม 2570');
    });
  });

  test(`[TZ=${tz}] every multi-day row, both languages`, () => {
    withTZ(tz, () => {
      for (const [ymds, en, th] of ROWS) {
        assert.equal(formatBatchDays(days(...ymds)), en, ymds.join(','));
        // weekday is ignored when there is more than one day
        assert.equal(formatBatchDays(days(...ymds), { weekday: true }), en, ymds.join(','));
        assert.equal(formatBatchDays(days(...ymds), { locale: 'th' }), th, ymds.join(','));
        assert.equal(batchDateText(days(...ymds)), th, ymds.join(','));
      }
    });
  });

  test(`[TZ=${tz}] a UTC-midnight store names the same Bangkok day`, () => {
    withTZ(tz, () => {
      const dates = [{ date: '2027-01-23T00:00:00.000Z' }, { date: new Date('2027-01-24T00:00:00.000Z') }];
      assert.equal(formatBatchDays(dates), '23 - 24 Jan 2027');
    });
  });
}

test('order does not depend on the order the admin typed the days', () => {
  assert.equal(formatBatchDays(days('2027-02-01', '2027-01-30', '2027-01-31')), '30 Jan - 1 Feb 2027');
  assert.equal(formatBatchDays(days('2027-01-30', '2027-01-23')), '23, 30 Jan 2027');
  assert.deepEqual(batchDays(days('2027-01-24', '2027-01-23')).map((d) => d.d), [23, 24]);
});

test('duplicate days collapse, including the same day at two instants', () => {
  const dates = [day('2027-01-23'), day('2027-01-23'), { date: '2027-01-23T10:00:00+07:00' }, day('2027-01-24')];
  assert.equal(batchDays(dates).length, 2);
  assert.equal(formatBatchDays(dates), '23 - 24 Jan 2027');
  assert.equal(formatBatchDays([day('2027-01-23'), day('2027-01-23')], { weekday: true }), 'Sat, 23 Jan 2027');
});

test('null / invalid / empty dates give no day and an empty label', () => {
  for (const dates of [undefined, null, [], [null], [{}], [{ date: null }], [{ date: '' }], [{ date: 'not a date' }]]) {
    assert.deepEqual(batchDays(dates), [], JSON.stringify(dates));
    assert.equal(formatBatchDays(dates), '', JSON.stringify(dates));
    assert.equal(formatBatchDays(dates, { locale: 'th' }), '', JSON.stringify(dates));
    assert.equal(batchDateText(dates), '', JSON.stringify(dates));
  }
  // unusable entries beside a real one are skipped, not fatal
  assert.equal(formatBatchDays([{ date: null }, { date: 'x' }, day('2027-01-23')]), '23 Jan 2027');
});

test('isWeekendOnly: Sat+Sun true, Fri+Sat false, empty false', () => {
  assert.equal(isWeekendOnly(days('2027-01-23', '2027-01-24')), true);
  assert.equal(isWeekendOnly(days('2027-01-23')), true);
  assert.equal(isWeekendOnly(days('2027-01-22', '2027-01-23')), false);
  assert.equal(isWeekendOnly([]), false);
  assert.equal(isWeekendOnly(undefined), false);
});

test('batchDateText: one day keeps the admin day_label', () => {
  assert.equal(batchDateText([day('2027-01-23', 'เสาร์ที่ 23 มกราคม 2570')]), 'เสาร์ที่ 23 มกราคม 2570');
});

test('batchDateText: several days use the Thai pattern, not any day_label', () => {
  const dates = [day('2027-01-23', 'เสาร์ที่ 23 มกราคม 2570'), day('2027-01-24', 'อาทิตย์ที่ 24 มกราคม 2570')];
  assert.equal(batchDateText(dates), '23 - 24 มกราคม 2570');
});

test('batchDateText: a one-day batch with no day_label falls back to the Thai pattern', () => {
  assert.equal(batchDateText(days('2027-01-23')), '23 มกราคม 2570');
});
