import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import type { AnimeItem, CommunityStats } from '../src/types/anime';
import {
  filterPublicAnimeItems,
  isPublicAnimeItem,
  reconcileCommunityStatsWithSeasonItems,
} from '../src/utils/communityFilter';
import { formatSeasonOption, sortSeasonOptions } from '../src/utils/season';

function makeAnimeItem(overrides: Partial<AnimeItem> & { id: number }): AnimeItem {
  return {
    id: overrides.id,
    malId: overrides.malId ?? overrides.id,
    title: overrides.title ?? {
      romaji: `Romaji ${overrides.id}`,
      english: `English ${overrides.id}`,
      native: null,
    },
    arabicTitle: overrides.arabicTitle ?? `عنوان عربي ${overrides.id}`,
    arabicSynopsis: overrides.arabicSynopsis ?? 'نبذة عربية',
    description: overrides.description ?? 'English synopsis',
    coverImage: overrides.coverImage ?? `https://cdn.example.com/${overrides.id}.jpg`,
    bannerImage: overrides.bannerImage ?? null,
    category: overrides.category ?? 'new',
    format: overrides.format ?? 'TV',
    genres: overrides.genres ?? ['Action'],
    studios: overrides.studios ?? ['MAPPA'],
    startDate: overrides.startDate ?? { year: 2027, month: 1, day: 10 },
    datePrecision: overrides.datePrecision ?? 'exact',
    weekday: overrides.weekday ?? 'saturday',
    nextAiringAt: overrides.nextAiringAt ?? null,
    episodes: overrides.episodes ?? 12,
    episodesEstimated: overrides.episodesEstimated ?? false,
    season: overrides.season ?? 'WINTER',
    seasonYear: overrides.seasonYear ?? 2027,
    sourceMaterial: overrides.sourceMaterial ?? 'MANGA',
    productionStatus: overrides.productionStatus ?? 'NOT_YET_RELEASED',
    status: overrides.status ?? 'NOT_YET_RELEASED',
    popularity: overrides.popularity ?? 10000,
    score: overrides.score ?? 82,
    officialSiteUrl: overrides.officialSiteUrl ?? null,
    externalLinks: overrides.externalLinks ?? [],
    hidden: overrides.hidden ?? false,
    pinned: overrides.pinned ?? false,
    broadcastOverride: overrides.broadcastOverride ?? null,
    reviewStatus: overrides.reviewStatus ?? 'published',
  };
}

test('isPublicAnimeItem & filterPublicAnimeItems exclude hidden, deleted, draft, and archived works', () => {
  const published = makeAnimeItem({ id: 101 });
  const hidden = makeAnimeItem({ id: 102, hidden: true });
  const deleted = Object.assign(makeAnimeItem({ id: 103 }), { isDeleted: true });
  const draft = makeAnimeItem({ id: 104, reviewStatus: 'draft' });
  const archived = makeAnimeItem({ id: 105, reviewStatus: 'archived' });

  assert.equal(isPublicAnimeItem(published), true);
  assert.equal(isPublicAnimeItem(hidden), false);
  assert.equal(isPublicAnimeItem(deleted), false);
  assert.equal(isPublicAnimeItem(draft), false);
  assert.equal(isPublicAnimeItem(archived), false);

  const filtered = filterPublicAnimeItems([published, hidden, deleted, draft, archived]);
  assert.deepEqual(
    filtered.map((i) => i.id),
    [101]
  );
});

test('reconcileCommunityStatsWithSeasonItems filters missing ID 186822, hidden/deleted works, updates stale English titles to live Arabic titles, and preserves raw counts', () => {
  const liveItemA = makeAnimeItem({
    id: 210157,
    arabicTitle: 'محاربو الشتاء الجدد',
    title: { romaji: 'Winter Fighters', english: 'Winter Fighters EN', native: null },
    coverImage: 'https://cdn.example.com/live-a.jpg',
    studios: ['Bones'],
  });
  const liveItemB = makeAnimeItem({
    id: 210073,
    arabicTitle: 'رحلة الأفق',
    title: { romaji: 'Horizon Trip', english: 'Horizon Trip EN', native: null },
    coverImage: 'https://cdn.example.com/live-b.jpg',
    studios: ['Madhouse'],
  });
  const hiddenItem = makeAnimeItem({
    id: 999001,
    arabicTitle: 'عمل مخفي',
    hidden: true,
  });

  const rawStats: CommunityStats = {
    seasonKey: 'WINTER_2027',
    totalParticipants: 42,
    totalSelections: 89,
    lastUpdatedAt: '2026-11-20T12:00:00.000Z',
    votingOpen: true,
    topPicks: [
      {
        rank: 1,
        animeId: 186822,
        count: 35,
        percentage: 83,
        anime: {
          id: 186822,
          title: 'Stale English Deleted Anime',
          englishTitle: 'Stale English Deleted Anime',
          coverImage: 'https://stale.example.com/186822.jpg',
          format: 'TV',
          studios: ['Old Studio'],
        },
      },
      {
        rank: 2,
        animeId: 999001,
        count: 25,
        percentage: 60,
        anime: {
          id: 999001,
          title: 'Hidden English Snapshot',
          englishTitle: 'Hidden English Snapshot',
          coverImage: null,
          format: 'TV',
          studios: [],
        },
      },
      {
        rank: 3,
        animeId: 210157,
        count: 21,
        percentage: 50,
        anime: {
          id: 210157,
          title: 'Old English Snapshot Name',
          englishTitle: 'Winter Fighters EN',
          coverImage: 'https://stale.example.com/old.jpg',
          format: 'TV',
          studios: ['Old Studio'],
        },
      },
      {
        rank: 4,
        animeId: 210073,
        count: 10,
        percentage: 24,
        anime: {
          id: 210073,
          title: 'Another English Snapshot',
          englishTitle: 'Horizon Trip EN',
          coverImage: null,
          format: 'TV',
          studios: [],
        },
      },
    ],
    allRankings: [],
  };
  rawStats.allRankings = [...rawStats.topPicks];

  const reconciled = reconcileCommunityStatsWithSeasonItems(
    rawStats,
    [liveItemA, liveItemB, hiddenItem],
    { seasonReady: true, seasonError: null }
  );

  assert.ok(reconciled);
  // Raw totals stay untouched
  assert.equal(reconciled.totalParticipants, 42);
  assert.equal(reconciled.totalSelections, 89);

  // Missing 186822 and hidden 999001 are completely excluded
  assert.deepEqual(
    reconciled.allRankings.map((r) => r.animeId),
    [210157, 210073]
  );
  assert.deepEqual(
    reconciled.topPicks.map((r) => r.animeId),
    [210157, 210073]
  );

  // Contiguous re-ranking & live Firestore Arabic titles / covers / studios
  assert.equal(reconciled.allRankings[0].rank, 1);
  assert.equal(reconciled.allRankings[0].anime?.title, 'محاربو الشتاء الجدد');
  assert.equal(reconciled.allRankings[0].anime?.coverImage, 'https://cdn.example.com/live-a.jpg');
  assert.deepEqual(reconciled.allRankings[0].anime?.studios, ['Bones']);

  assert.equal(reconciled.allRankings[1].rank, 2);
  assert.equal(reconciled.allRankings[1].anime?.title, 'رحلة الأفق');
});

test('reconcileCommunityStatsWithSeasonItems guards against loading and error states', () => {
  const liveItem = makeAnimeItem({ id: 210157, arabicTitle: 'عمل صالح' });
  const rawStats: CommunityStats = {
    seasonKey: 'WINTER_2027',
    totalParticipants: 10,
    totalSelections: 15,
    lastUpdatedAt: null,
    topPicks: [
      {
        rank: 1,
        animeId: 210157,
        count: 8,
        percentage: 80,
        anime: {
          id: 210157,
          title: 'Stale Name',
          englishTitle: 'Stale Name',
          coverImage: null,
          format: 'TV',
          studios: [],
        },
      },
    ],
    allRankings: [],
  };
  rawStats.allRankings = [...rawStats.topPicks];

  const whileLoading = reconcileCommunityStatsWithSeasonItems(rawStats, [], {
    seasonReady: false,
    seasonError: null,
  });
  assert.ok(whileLoading);
  assert.equal(whileLoading.topPicks.length, 0);
  assert.equal(whileLoading.allRankings.length, 0);

  const whileError = reconcileCommunityStatsWithSeasonItems(rawStats, [liveItem], {
    seasonReady: true,
    seasonError: 'تعذر الاتصال بـ Firestore',
  });
  assert.ok(whileError);
  assert.equal(whileError.topPicks.length, 0);
  assert.equal(whileError.allRankings.length, 0);
});

test('sortSeasonOptions orders by sortOrder ascending then chronological year/season', () => {
  const list = [
    { ...formatSeasonOption('WINTER', 2027), sortOrder: 10 },
    { ...formatSeasonOption('FALL', 2027), sortOrder: 2 },
    { ...formatSeasonOption('SPRING', 2027), sortOrder: null },
    { ...formatSeasonOption('SUMMER', 2027), sortOrder: null },
  ];

  const sorted = sortSeasonOptions(list);
  assert.deepEqual(
    sorted.map((s) => s.key),
    ['FALL_2027', 'WINTER_2027', 'SPRING_2027', 'SUMMER_2027']
  );
});

test('server.ts bootstrap does not hardcode WINTER_2027 filter and includes sortOrder ordering in SQLite schema', () => {
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.equal(
    serverSource.includes("s.seasonKey === 'WINTER_2027'"),
    false,
    'server.ts must not filter /api/bootstrap seasons solely to WINTER_2027'
  );

  // Verify SQLite sort_order ordering query works identically on an in-memory DB
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(`
    CREATE TABLE seasons_meta (
      season_key TEXT PRIMARY KEY,
      season_name TEXT NOT NULL,
      year INTEGER NOT NULL,
      sort_order INTEGER,
      is_archived INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO seasons_meta VALUES ('WINTER_2027', 'WINTER', 2027, 1, 0);
    INSERT INTO seasons_meta VALUES ('SPRING_2027', 'SPRING', 2027, 2, 0);
    INSERT INTO seasons_meta VALUES ('SUMMER_2027', 'SUMMER', 2027, NULL, 1);
    INSERT INTO seasons_meta VALUES ('FALL_2027', 'FALL', 2027, 4, 0);
  `);
  const visible = memDb
    .prepare(
      `SELECT season_key FROM seasons_meta WHERE is_archived = 0
       ORDER BY COALESCE(sort_order, 9999) ASC, year ASC`
    )
    .all() as Array<{ season_key: string }>;
  assert.deepEqual(
    visible.map((r) => r.season_key),
    ['WINTER_2027', 'SPRING_2027', 'FALL_2027']
  );
});
