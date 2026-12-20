import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAnimeCategory,
  deriveWeekday,
  formatReleaseDateAr,
  getDatePrecision,
  getReleaseStatusMeta,
  parseSeasonKey,
} from './season';
import {
  extractUniqueFormats,
  extractUniqueStudios,
  filterAndSortAnime,
  getDisplayTitle,
  moveWishlistItem,
  toggleWishlistId,
} from './animeFilter';
import { getPosterMood } from './posterTheme';
import type { AnimeItem } from '../types/anime';

function makeAnime(overrides: Partial<AnimeItem> = {}): AnimeItem {
  return {
    id: 1,
    title: {
      romaji: 'Frieren: Beyond Journey’s End',
      english: 'Frieren: Beyond Journey’s End',
      native: '葬送のフリーレン',
    },
    arabicTitle: null,
    arabicSynopsis: null,
    description: 'Fantasy adventure.',
    format: 'TV',
    category: 'new',
    genres: ['Adventure', 'Fantasy'],
    studios: ['Madhouse'],
    startDate: { year: 2027, month: 1, day: 10 },
    datePrecision: 'exact',
    weekday: 'sunday',
    episodes: 12,
    episodesEstimated: false,
    season: 'WINTER',
    seasonYear: 2027,
    status: 'NOT_YET_RELEASED',
    coverImage: null,
    bannerImage: null,
    popularity: 50000,
    nextAiringAt: null,
    hidden: false,
    pinned: false,
    broadcastOverride: null,
    ...overrides,
  };
}

test('parseSeasonKey parses valid keys and falls back safely', () => {
  assert.deepEqual(parseSeasonKey('SPRING_2028'), { season: 'SPRING', year: 2028 });
  assert.deepEqual(parseSeasonKey('invalid'), { season: 'WINTER', year: 2027 });
});

test('formatReleaseDateAr distinguishes official vs estimated vs tba dates', () => {
  const exact = formatReleaseDateAr({ year: 2027, month: 1, day: 9 }, 'exact');
  assert.equal(exact.isConfirmed, true);
  assert.match(exact.label, /رسمي/);

  const monthOnly = formatReleaseDateAr({ year: 2027, month: 1, day: null }, 'month');
  assert.equal(monthOnly.isConfirmed, false);
  assert.match(monthOnly.label, /تقديري/);

  const tba = formatReleaseDateAr({ year: null, month: null, day: null }, 'tba');
  assert.equal(tba.isConfirmed, false);
  assert.equal(getDatePrecision({ year: 2027, month: null, day: null }), 'year');
});

test('getReleaseStatusMeta returns structured official, estimated, and unannounced statuses', () => {
  const official = getReleaseStatusMeta({ year: 2027, month: 1, day: 9 }, 'exact');
  assert.equal(official.statusKind, 'official');
  assert.equal(official.statusLabel, 'موعد رسمي');

  const estimated = getReleaseStatusMeta({ year: 2027, month: 4, day: null }, 'month');
  assert.equal(estimated.statusKind, 'estimated');
  assert.equal(estimated.statusLabel, 'موعد تقديري');

  const tba = getReleaseStatusMeta({ year: null, month: null, day: null }, 'tba');
  assert.equal(tba.statusKind, 'tba');
  assert.equal(tba.dateText, 'لم يُعلن بعد');
});

test('getPosterMood maps anime genres deterministically to editorial moods', () => {
  assert.equal(getPosterMood({ id: 10, genres: ['Action', 'Fantasy'], category: 'new' }).mood, 'action');
  assert.equal(getPosterMood({ id: 11, genres: ['Mystery', 'Drama'], category: 'new' }).mood, 'mystery');
  assert.equal(getPosterMood({ id: 12, genres: ['Romance'], category: 'new' }).mood, 'romance');
  assert.equal(getPosterMood({ id: 13, genres: ['Comedy'], category: 'new' }).mood, 'comedy');
});

test('deriveWeekday computes UTC weekday when exact date exists and tba otherwise', () => {
  // 2027-01-09 is a Saturday
  assert.equal(deriveWeekday({ year: 2027, month: 1, day: 9 }, null), 'saturday');
  assert.equal(deriveWeekday({ year: 2027, month: 1, day: null }, null), 'tba');
});

test('classifyAnimeCategory identifies movies, new seasons, sequels, and new titles', () => {
  assert.equal(
    classifyAnimeCategory({ format: 'MOVIE', titleRomaji: 'Film', titleEnglish: null, relationTypes: [] }),
    'movie'
  );
  assert.equal(
    classifyAnimeCategory({ format: 'TV', titleRomaji: 'Mashle', titleEnglish: null, relationTypes: ['PREQUEL'] }),
    'new_season'
  );
  assert.equal(
    classifyAnimeCategory({ format: 'OVA', titleRomaji: 'Special', titleEnglish: null, relationTypes: [] }),
    'sequel'
  );
  assert.equal(
    classifyAnimeCategory({ format: 'TV', titleRomaji: 'Original Show', titleEnglish: null, relationTypes: [] }),
    'new'
  );
});

test('filterAndSortAnime excludes hidden items, places pinned first, and matches Arabic/English search', () => {
  const items = [
    makeAnime({ id: 1, popularity: 100, arabicTitle: 'فريرين' }),
    makeAnime({ id: 2, popularity: 999, hidden: true }),
    makeAnime({ id: 3, popularity: 10, pinned: true, title: { romaji: 'Mashle S3', english: 'Mashle Season 3', native: null } }),
  ];
  const visible = filterAndSortAnime(items, {
    category: 'all',
    genre: 'all',
    weekday: 'all',
    search: '',
  });
  assert.deepEqual(visible.map((i) => i.id), [3, 1]);

  const searched = filterAndSortAnime(items, {
    category: 'all',
    genre: 'all',
    weekday: 'all',
    search: 'فرير',
  });
  assert.deepEqual(searched.map((i) => i.id), [1]);
  assert.equal(getDisplayTitle(items[0]).primary, 'فريرين');
});

test('toggleWishlistId and moveWishlistItem update order cleanly', () => {
  let ids = toggleWishlistId([], 10);
  ids = toggleWishlistId(ids, 20);
  ids = toggleWishlistId(ids, 30);
  assert.deepEqual(ids, [10, 20, 30]);

  ids = moveWishlistItem(ids, 2, 'up');
  assert.deepEqual(ids, [10, 30, 20]);

  ids = toggleWishlistId(ids, 30);
  assert.deepEqual(ids, [10, 20]);
});

test('filterAndSortAnime supports releaseDate and title sorting while preserving pinned priority', () => {
  const items = [
    makeAnime({ id: 1, startDate: { year: 2027, month: 1, day: 20 }, arabicTitle: 'زهرة' }),
    makeAnime({ id: 2, startDate: { year: 2027, month: 1, day: 5 }, arabicTitle: 'أمل' }),
    makeAnime({ id: 3, startDate: { year: 2027, month: 2, day: 1 }, pinned: true, arabicTitle: 'مغامرة' }),
  ];

  const byDate = filterAndSortAnime(items, {
    category: 'all',
    genre: 'all',
    weekday: 'all',
    search: '',
    sortBy: 'releaseDate',
  });
  assert.deepEqual(byDate.map((i) => i.id), [3, 2, 1]);

  const byTitle = filterAndSortAnime(items, {
    category: 'all',
    genre: 'all',
    weekday: 'all',
    search: '',
    sortBy: 'title',
  });
  assert.deepEqual(byTitle.map((i) => i.id), [3, 2, 1]);
});

test('filterAndSortAnime filters by studio, format, and releaseStatus and extracts unique lists', () => {
  const items = [
    makeAnime({ id: 1, studios: ['Madhouse'], format: 'TV', datePrecision: 'exact' }),
    makeAnime({
      id: 2,
      studios: ['MAPPA'],
      format: 'MOVIE',
      startDate: { year: 2027, month: 4, day: null },
      datePrecision: 'month',
    }),
    makeAnime({
      id: 3,
      studios: ['Bones'],
      format: 'ONA',
      startDate: { year: null, month: null, day: null },
      datePrecision: 'tba',
    }),
    makeAnime({ id: 4, studios: ['Hidden Studio'], format: 'OVA', hidden: true }),
  ];

  assert.deepEqual(extractUniqueStudios(items), ['Bones', 'Madhouse', 'MAPPA']);
  assert.deepEqual(extractUniqueFormats(items), ['MOVIE', 'ONA', 'TV']);

  assert.deepEqual(
    filterAndSortAnime(items, {
      category: 'all',
      genre: 'all',
      weekday: 'all',
      studio: 'MAPPA',
      search: '',
    }).map((i) => i.id),
    [2]
  );

  assert.deepEqual(
    filterAndSortAnime(items, {
      category: 'all',
      genre: 'all',
      weekday: 'all',
      format: 'ONA',
      search: '',
    }).map((i) => i.id),
    [3]
  );

  assert.deepEqual(
    filterAndSortAnime(items, {
      category: 'all',
      genre: 'all',
      weekday: 'all',
      releaseStatus: 'estimated',
      search: '',
    }).map((i) => i.id),
    [2]
  );
});

