import test from 'node:test';
import assert from 'node:assert/strict';
import type { AnimeItem, WeekdayKey } from '../types/anime';
import {
  buildDayScheduleShareText,
  compareScheduleByAirDate,
  computeScheduleCanvasHeight,
  computeScheduleCardLayout,
  formatScheduleAiringClock,
  getScheduleDayHeading,
  getScheduleDayShortLabel,
  type ScheduleGraphicFormat,
  type ScheduleGraphicLayout,
} from './scheduleImage';

function makeAnime(id: number, overrides: Partial<AnimeItem> = {}): AnimeItem {
  return {
    id,
    title: {
      romaji: `Anime Title ${id}`,
      english: `Anime English ${id}`,
      native: null,
    },
    arabicTitle: `أنمي تجريبي ${id}`,
    arabicSynopsis: null,
    description: null,
    format: 'TV',
    category: 'new',
    genres: ['Action'],
    studios: ['MAPPA'],
    startDate: { year: 2026, month: 4, day: 12 },
    datePrecision: 'exact',
    weekday: 'sunday',
    episodes: 12,
    episodesEstimated: false,
    season: 'SPRING',
    seasonYear: 2026,
    status: 'RELEASING',
    coverImage: null,
    bannerImage: null,
    popularity: 1000 - id,
    nextAiringAt: 1776000000 + id * 3600,
    hidden: false,
    pinned: false,
    broadcastOverride: null,
    ...overrides,
  };
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

test('computeScheduleCardLayout renders all items with no default cap inside safe bounds without overlap', () => {
  const counts = [0, 1, 3, 6, 10, 14, 20, 32, 48];
  const formats: Array<{ format: ScheduleGraphicFormat; width: number; baseHeight: number; top: number; bottom: number }> = [
    { format: 'post_1080x1350', width: 1080, baseHeight: 1350, top: 230, bottom: 130 },
    { format: 'story_1080x1920', width: 1080, baseHeight: 1920, top: 300, bottom: 200 },
    { format: 'square_1080x1080', width: 1080, baseHeight: 1080, top: 220, bottom: 110 },
  ];
  const layouts: ScheduleGraphicLayout[] = ['list', 'grid'];
  const horizontalPadding = 56;

  for (const { format, width, baseHeight, top, bottom } of formats) {
    for (const layoutMode of layouts) {
      for (const count of counts) {
        const height = computeScheduleCanvasHeight({
          totalCount: count,
          format,
          layoutMode,
          canvasWidth: width,
          topSafeArea: top,
          bottomSafeArea: bottom,
          horizontalPadding,
        });
        assert.ok(height >= baseHeight, `height shrank below base for ${format}/${layoutMode}/${count}`);

        const spec = computeScheduleCardLayout({
          totalCount: count,
          canvasWidth: width,
          canvasHeight: height,
          topSafeArea: top,
          bottomSafeArea: bottom,
          horizontalPadding,
          layoutMode,
        });

        assert.equal(spec.displayCount, count, `displayCount should equal totalCount for ${format}/${layoutMode}/${count}`);
        assert.equal(spec.hiddenOverflowCount, 0, `overflow should be 0 for ${format}/${layoutMode}/${count}`);
        assert.equal(spec.boxes.length, count);

        if (count === 0) {
          assert.equal(spec.rows, 0);
          assert.equal(height, baseHeight);
          continue;
        }

        for (let i = 0; i < spec.boxes.length; i++) {
          const box = spec.boxes[i];
          assert.ok(box.width > 0 && box.height >= 96, `box too small (${box.width}x${box.height}) for ${format}/${layoutMode}/${count}#${i}`);
          assert.ok(
            box.x >= horizontalPadding - 2,
            `left bound violated (${box.x}) for ${format}/${layoutMode}/${count}#${i}`
          );
          assert.ok(
            box.x + box.width <= width - horizontalPadding + 2,
            `right bound violated (${box.x + box.width}) for ${format}/${layoutMode}/${count}#${i}`
          );
          assert.ok(
            box.y >= top - 2,
            `top bound violated (${box.y}) for ${format}/${layoutMode}/${count}#${i}`
          );
          assert.ok(
            box.y + box.height <= height - bottom + 2,
            `bottom bound violated (${box.y + box.height} > ${height - bottom}) for ${format}/${layoutMode}/${count}#${i}`
          );

          for (let j = i + 1; j < spec.boxes.length; j++) {
            assert.equal(
              boxesOverlap(box, spec.boxes[j]),
              false,
              `boxes ${i} and ${j} overlap for ${format}/${layoutMode}/${count}`
            );
          }
        }
      }
    }
  }
});

test('computeScheduleCanvasHeight preserves base height for small counts and expands for large days', () => {
  const smallList = computeScheduleCanvasHeight({
    totalCount: 6,
    format: 'post_1080x1350',
    layoutMode: 'list',
    topSafeArea: 304,
    bottomSafeArea: 148,
    horizontalPadding: 58,
  });
  const hugeList = computeScheduleCanvasHeight({
    totalCount: 30,
    format: 'post_1080x1350',
    layoutMode: 'list',
    topSafeArea: 304,
    bottomSafeArea: 148,
    horizontalPadding: 58,
  });
  assert.equal(smallList, 1350);
  assert.ok(hugeList > 1350);

  const smallGrid = computeScheduleCanvasHeight({
    totalCount: 8,
    format: 'story_1080x1920',
    layoutMode: 'grid',
    topSafeArea: 328,
    bottomSafeArea: 200,
    horizontalPadding: 58,
  });
  const hugeGrid = computeScheduleCanvasHeight({
    totalCount: 36,
    format: 'story_1080x1920',
    layoutMode: 'grid',
    topSafeArea: 328,
    bottomSafeArea: 200,
    horizontalPadding: 58,
  });
  assert.equal(smallGrid, 1920);
  assert.ok(hugeGrid > 1920);
});

test('computeScheduleCardLayout uses 2 columns for 9+ list items and orders rows RTL', () => {
  const listSmall = computeScheduleCardLayout({
    totalCount: 6,
    canvasWidth: 1080,
    canvasHeight: 1350,
    topSafeArea: 220,
    bottomSafeArea: 120,
    horizontalPadding: 56,
    layoutMode: 'list',
  });
  assert.equal(listSmall.columns, 1);

  const listDense = computeScheduleCardLayout({
    totalCount: 10,
    canvasWidth: 1080,
    canvasHeight: 1350,
    topSafeArea: 220,
    bottomSafeArea: 120,
    horizontalPadding: 56,
    layoutMode: 'list',
  });
  assert.equal(listDense.columns, 2);
  // RTL: index 0 appears to the right of index 1
  assert.ok(listDense.boxes[0].x > listDense.boxes[1].x);

  const gridPair = computeScheduleCardLayout({
    totalCount: 2,
    canvasWidth: 1080,
    canvasHeight: 1350,
    topSafeArea: 220,
    bottomSafeArea: 120,
    horizontalPadding: 56,
    layoutMode: 'grid',
  });
  assert.equal(gridPair.columns, 2);
  assert.ok(gridPair.boxes[0].x > gridPair.boxes[1].x);
});

test('computeScheduleCardLayout respects explicit maxDisplay cap', () => {
  const capped = computeScheduleCardLayout({
    totalCount: 20,
    maxDisplay: 8,
    canvasWidth: 1080,
    canvasHeight: 1350,
    topSafeArea: 220,
    bottomSafeArea: 120,
    horizontalPadding: 56,
    layoutMode: 'grid',
  });
  assert.equal(capped.displayCount, 8);
  assert.equal(capped.hiddenOverflowCount, 12);
  assert.equal(capped.boxes.length, 8);
});

test('getScheduleDayHeading and getScheduleDayShortLabel format weekdays and tba', () => {
  const weekdays: WeekdayKey[] = [
    'saturday',
    'sunday',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
  ];
  for (const day of weekdays) {
    assert.ok(getScheduleDayHeading(day).startsWith('جدول أنميات يوم '));
    assert.ok(getScheduleDayShortLabel(day).startsWith('يوم '));
  }
  assert.equal(getScheduleDayHeading('tba'), 'أنميات غير محددة الموعد');
  assert.equal(getScheduleDayShortLabel('tba'), 'غير محدد الموعد');
});

test('formatScheduleAiringClock handles valid and invalid timestamps safely', () => {
  assert.equal(formatScheduleAiringClock(null), null);
  assert.equal(formatScheduleAiringClock(0), null);
  assert.equal(formatScheduleAiringClock(-100), null);
  assert.equal(formatScheduleAiringClock(Number.NaN), null);

  const formatted = formatScheduleAiringClock(1776000000);
  assert.equal(typeof formatted, 'string');
  assert.ok((formatted ?? '').length > 0);
});

test('buildDayScheduleShareText formats Arabic caption with handle and overflow notice', () => {
  const items = Array.from({ length: 18 }, (_, i) => makeAnime(i + 1));
  const text = buildDayScheduleShareText({
    dayKey: 'sunday',
    seasonLabelAr: 'ربيع 2026',
    items,
  });

  assert.ok(text.includes(getScheduleDayHeading('sunday')));
  assert.ok(text.includes('ربيع 2026'));
  assert.ok(text.includes('18 أنمي'));
  assert.ok(text.includes('1. '));
  assert.ok(text.includes('15. '));
  assert.ok(!text.includes('16. '));
  assert.ok(text.includes('+ 3 أعمال أخرى'));
  assert.ok(text.includes('@OtakuFlQma'));

  const customHandleText = buildDayScheduleShareText({
    dayKey: 'tba',
    seasonLabelAr: 'ربيع 2026',
    items: [makeAnime(1, { nextAiringAt: null, broadcastOverride: 'مساءً بتوقيت مكة' })],
    socialHandle: '@CustomHandle',
  });
  assert.ok(customHandleText.includes('أنميات غير محددة الموعد'));
  assert.ok(customHandleText.includes('مساءً بتوقيت مكة'));
  assert.ok(customHandleText.includes('@CustomHandle'));
  assert.ok(!customHandleText.includes('أعمال أخرى'));
});

test('compareScheduleByAirDate sorts ascending by exact date, then month-only, year-only, and TBA last', () => {
  const items: AnimeItem[] = [
    makeAnime(1, { startDate: { year: null, month: null, day: null }, nextAiringAt: null, popularity: 9999 }),
    makeAnime(2, { startDate: { year: 2027, month: null, day: null }, nextAiringAt: null }),
    makeAnime(3, { startDate: { year: 2027, month: 1, day: null }, nextAiringAt: null }),
    makeAnime(4, { startDate: { year: 2027, month: 2, day: 1 }, nextAiringAt: null }),
    makeAnime(5, { startDate: { year: 2027, month: 1, day: 10 }, nextAiringAt: null }),
    makeAnime(6, { startDate: { year: 2027, month: 1, day: 9 }, nextAiringAt: null }),
    makeAnime(7, { startDate: { year: 2026, month: 12, day: 5 }, nextAiringAt: null }),
  ];

  const sortedIds = [...items].sort(compareScheduleByAirDate).map((i) => i.id);
  assert.deepEqual(sortedIds, [7, 6, 5, 3, 4, 2, 1]);
});

test('compareScheduleByAirDate breaks same-date ties by airing time then popularity and falls back to nextAiringAt', () => {
  const early = Math.floor(Date.UTC(2027, 0, 9, 10, 0, 0) / 1000);
  const late = Math.floor(Date.UTC(2027, 0, 9, 18, 0, 0) / 1000);
  const fallbackDec = Math.floor(Date.UTC(2026, 11, 20, 12, 0, 0) / 1000);

  const items: AnimeItem[] = [
    makeAnime(1, { startDate: { year: 2027, month: 1, day: 9 }, nextAiringAt: late, popularity: 5000 }),
    makeAnime(2, { startDate: { year: 2027, month: 1, day: 9 }, nextAiringAt: early, popularity: 1000 }),
    makeAnime(3, { startDate: { year: 2027, month: 1, day: 9 }, nextAiringAt: null, popularity: 9000 }),
    makeAnime(4, { startDate: { year: 2027, month: 1, day: 9 }, nextAiringAt: null, popularity: 2000 }),
    makeAnime(5, { startDate: { year: null, month: null, day: null }, nextAiringAt: fallbackDec, popularity: 100 }),
  ];

  const sortedIds = [...items].sort(compareScheduleByAirDate).map((i) => i.id);
  assert.deepEqual(sortedIds, [5, 2, 1, 3, 4]);
});
