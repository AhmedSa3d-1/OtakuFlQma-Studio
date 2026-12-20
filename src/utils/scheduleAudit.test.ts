import assert from 'node:assert/strict';
import test from 'node:test';
import type { AnimeItem } from '../types/anime';
import {
  deriveExpectedWeekdayFromDate,
  detectWeekdayMismatches,
  formatExactArabicDate,
  formatIsoDate,
  formatWeekdayMismatchMessage,
} from './scheduleAudit';

function makeAnime(overrides: Partial<AnimeItem> & { id: number }): AnimeItem {
  return {
    id: overrides.id,
    title: overrides.title ?? {
      romaji: `Anime ${overrides.id}`,
      english: null,
      native: null,
    },
    arabicTitle: overrides.arabicTitle ?? null,
    arabicSynopsis: overrides.arabicSynopsis ?? null,
    description: overrides.description ?? null,
    format: 'TV',
    category: 'new',
    genres: [],
    studios: [],
    startDate: overrides.startDate ?? { year: 2027, month: 1, day: 10 },
    datePrecision: overrides.datePrecision ?? 'exact',
    weekday: overrides.weekday ?? 'saturday',
    episodes: 12,
    episodesEstimated: false,
    season: 'WINTER',
    seasonYear: 2027,
    status: 'NOT_YET_RELEASED',
    coverImage: null,
    bannerImage: null,
    popularity: 1000,
    nextAiringAt: null,
    hidden: false,
    pinned: false,
    broadcastOverride: overrides.broadcastOverride ?? null,
    reviewStatus: overrides.reviewStatus ?? 'published',
  };
}

test('deriveExpectedWeekdayFromDate maps exact calendar dates accurately', () => {
  assert.equal(deriveExpectedWeekdayFromDate({ year: 2027, month: 1, day: 9 }), 'saturday');
  assert.equal(deriveExpectedWeekdayFromDate({ year: 2027, month: 1, day: 10 }), 'sunday');
  assert.equal(deriveExpectedWeekdayFromDate({ year: 2026, month: 12, day: 5 }), 'saturday');
  assert.equal(deriveExpectedWeekdayFromDate({ year: 2024, month: 2, day: 29 }), 'thursday');
});

test('deriveExpectedWeekdayFromDate rejects incomplete or invalid calendar dates', () => {
  assert.equal(deriveExpectedWeekdayFromDate({ year: 2027, month: 2, day: 30 }), null);
  assert.equal(deriveExpectedWeekdayFromDate({ year: 2027, month: 2, day: 29 }), null);
  assert.equal(deriveExpectedWeekdayFromDate({ year: 2027, month: 13, day: 1 }), null);
  assert.equal(deriveExpectedWeekdayFromDate({ year: 2027, month: 1, day: null }), null);
  assert.equal(deriveExpectedWeekdayFromDate({ year: null, month: 1, day: 10 }), null);
});

test('format helpers produce readable Arabic and ISO dates', () => {
  assert.equal(formatIsoDate({ year: 2027, month: 1, day: 9 }), '2027-01-09');
  assert.equal(formatExactArabicDate({ year: 2027, month: 1, day: 10 }), '10 يناير 2027');
});

test('detectWeekdayMismatches flags wrong weekday and tba, skips matches and invalid dates, and sorts by isoDate', () => {
  const items: AnimeItem[] = [
    makeAnime({
      id: 1,
      arabicTitle: 'ذا فيبل - الموسم الثاني',
      startDate: { year: 2027, month: 1, day: 10 },
      weekday: 'saturday',
      broadcastOverride: 'العرض الساعة 1 صباحًا بتوقيت اليابان',
    }),
    makeAnime({
      id: 2,
      arabicTitle: 'مطابق تمامًا',
      startDate: { year: 2027, month: 1, day: 9 },
      weekday: 'saturday',
    }),
    makeAnime({
      id: 3,
      arabicTitle: 'يوم غير محدد',
      startDate: { year: 2026, month: 12, day: 5 },
      weekday: 'tba',
    }),
    makeAnime({
      id: 4,
      arabicTitle: 'تاريخ غير مكتمل',
      startDate: { year: 2027, month: 1, day: null },
      weekday: 'saturday',
    }),
    makeAnime({
      id: 5,
      arabicTitle: 'تاريخ مستحيل',
      startDate: { year: 2027, month: 2, day: 30 },
      weekday: 'tuesday',
    }),
  ];

  const mismatches = detectWeekdayMismatches('winter_2027', items);
  assert.equal(mismatches.length, 2);

  assert.equal(mismatches[0].animeId, 3);
  assert.equal(mismatches[0].isoDate, '2026-12-05');
  assert.equal(mismatches[0].currentWeekday, 'tba');
  assert.equal(mismatches[0].expectedWeekday, 'saturday');

  assert.equal(mismatches[1].animeId, 1);
  assert.equal(mismatches[1].isoDate, '2027-01-10');
  assert.equal(mismatches[1].currentWeekday, 'saturday');
  assert.equal(mismatches[1].expectedWeekday, 'sunday');
  assert.equal(mismatches[1].broadcastOverride, 'العرض الساعة 1 صباحًا بتوقيت اليابان');
});

test('formatWeekdayMismatchMessage generates distinct messages for wrong day and tba', () => {
  const wrongDay = formatWeekdayMismatchMessage({
    formattedDate: '10 يناير 2027',
    currentWeekday: 'saturday',
    expectedWeekday: 'sunday',
  });
  assert.ok(wrongDay.includes('10 يناير 2027'));
  assert.ok(wrongDay.includes('الأحد'));
  assert.ok(wrongDay.includes('السبت'));

  const tbaMsg = formatWeekdayMismatchMessage({
    formattedDate: '5 ديسمبر 2026',
    currentWeekday: 'tba',
    expectedWeekday: 'saturday',
  });
  assert.ok(tbaMsg.includes('غير محدد'));
  assert.ok(tbaMsg.includes('السبت'));
});
