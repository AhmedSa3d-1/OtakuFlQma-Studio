import assert from 'node:assert/strict';
import test from 'node:test';
import type { AnimeItem } from '../types/anime';
import { filterAndSortAnime } from '../utils/animeFilter';
import {
  computeTitleSimilarity,
  computeUnifiedScore,
  matchAniListToMal,
  reconcileAniListAndMal,
  type JikanAnimeRaw,
} from './malMerge';

function makeBaseAnime(overrides: Partial<AnimeItem> = {}): AnimeItem {
  return {
    id: 1001,
    malId: null,
    title: {
      romaji: 'Sousou no Frieren 2nd Season',
      english: 'Frieren: Beyond Journey’s End Season 2',
      native: '葬送のフリーレン 第2期',
    },
    arabicTitle: null,
    arabicSynopsis: null,
    description: null,
    format: 'TV',
    category: 'new_season',
    genres: ['Adventure', 'Drama'],
    studios: [],
    startDate: { year: 2027, month: 1, day: null },
    datePrecision: 'month',
    weekday: 'tba',
    episodes: null,
    episodesEstimated: true,
    season: 'WINTER',
    seasonYear: 2027,
    status: 'NOT_YET_RELEASED',
    coverImage: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/frieren.jpg',
    bannerImage: null,
    popularity: 85000,
    nextAiringAt: null,
    hidden: false,
    pinned: false,
    broadcastOverride: null,
    score: 88,
    externalLinks: [],
    ...overrides,
  };
}

test('computeTitleSimilarity scores exact normalized variants and ordinal seasons high and distinct titles low', () => {
  assert.equal(
    computeTitleSimilarity('Frieren: Beyond Journey’s End', 'Frieren - Beyond Journeys End'),
    1
  );
  assert.equal(computeTitleSimilarity('Solo Leveling 2nd Season', 'Solo Leveling Season 2'), 1);
  assert.ok(computeTitleSimilarity('Solo Leveling Season 2', 'Solo Leveling') > 0.55);
  assert.ok(computeTitleSimilarity('Attack on Titan', 'Bocchi the Rock') < 0.35);
});

test('matchAniListToMal prefers idMal, falls back to title/year/format, and rejects wrong-format collisions', () => {
  const itemById = makeBaseAnime({ malId: 55555 });
  const candidates: JikanAnimeRaw[] = [
    {
      mal_id: 99999,
      title: 'Frieren: Beyond Journey’s End Season 2',
      type: 'Movie',
      year: 2024,
    },
    {
      mal_id: 55555,
      title: 'Sousou no Frieren 2nd Season',
      type: 'TV',
      year: 2027,
    },
  ];
  const exactId = matchAniListToMal(itemById, candidates);
  assert.equal(exactId?.mal.mal_id, 55555);
  assert.equal(exactId?.method, 'id_mal');
  assert.equal(exactId?.confidence, 100);

  // Without idMal: matches TV 2027, not Movie 2024
  const itemNoId = makeBaseAnime({ malId: null, studios: ['Madhouse'] });
  const titleMatch = matchAniListToMal(itemNoId, [
    {
      mal_id: 77777,
      title: 'Sousou no Frieren 2nd Season',
      type: 'Movie',
      year: 2020,
    },
    {
      mal_id: 55555,
      title: 'Sousou no Frieren 2nd Season',
      title_english: "Frieren: Beyond Journey's End Season 2",
      type: 'TV',
      year: 2027,
      studios: [{ name: 'Madhouse' }],
    },
  ]);
  assert.equal(titleMatch?.mal.mal_id, 55555);
  assert.equal(titleMatch?.method, 'title_exact');
});

test('reconcileAniListAndMal fills missing fields from MAL while keeping AniList cover & blocking unsafe URLs', () => {
  const base = makeBaseAnime();
  const mal: JikanAnimeRaw = {
    mal_id: 55555,
    url: 'https://myanimelist.net/anime/55555/Frieren_2',
    images: {
      webp: {
        large_image_url: 'https://cdn.myanimelist.net/images/anime/mal_cover.webp',
      },
    },
    title: 'Sousou no Frieren 2nd Season',
    episodes: 24,
    studios: [{ name: 'Madhouse' }],
    genres: [{ name: 'Adventure' }, { name: 'Fantasy' }],
    aired: {
      prop: {
        from: { year: 2027, month: 1, day: 15 },
      },
    },
    broadcast: { day: 'Fridays', time: '23:00', string: 'Fridays at 23:00 (JST)' },
    synopsis: 'Journey continues.\n\n[Written by MAL Rewrite]',
    score: 9.1,
    scored_by: 120000,
    rank: 2,
    members: 450000,
    source: 'Manga',
    external: [
      { name: 'Official Site', url: 'https://frieren-anime.jp/' },
      { name: 'Bad Link', url: 'javascript:alert(1)' },
    ],
  };

  const merged = reconcileAniListAndMal(base, mal, { method: 'title_exact', confidence: 96 });

  // Keeps AniList high-res cover
  assert.equal(merged.coverImage, base.coverImage);
  // Fills missing episodes, studios, date precision, weekday, synopsis, genres
  assert.equal(merged.episodes, 24);
  assert.equal(merged.episodesEstimated, false);
  assert.deepEqual(merged.studios, ['Madhouse']);
  assert.equal(merged.datePrecision, 'exact');
  assert.deepEqual(merged.startDate, { year: 2027, month: 1, day: 15 });
  assert.equal(merged.weekday, 'friday');
  assert.equal(merged.description, 'Journey continues.');
  assert.ok(merged.genres.includes('Fantasy'));
  assert.equal(merged.genres.filter((g) => g === 'Adventure').length, 1);
  assert.equal(merged.sourceMaterial, 'MANGA');

  // External links include AniList, MAL, Official Site, and block javascript:
  assert.ok(merged.externalLinks?.some((l) => l.label === 'AniList'));
  assert.ok(merged.externalLinks?.some((l) => l.label === 'MyAnimeList'));
  assert.ok(merged.externalLinks?.some((l) => l.url === 'https://frieren-anime.jp/'));
  assert.equal(merged.externalLinks?.some((l) => l.url.includes('javascript:')), false);

  // Unified score combines AniList (88) + MAL (91) cleanly
  const expectedUnified = computeUnifiedScore(88, 9.1, 120000);
  assert.equal(merged.crossSource?.unifiedScore, expectedUnified);
  assert.equal(merged.score, expectedUnified);
  assert.ok(merged.crossSource?.mergedFields.includes('episodes'));
  assert.ok(merged.crossSource?.mergedFields.includes('studios'));
});

test('filterAndSortAnime sorts by unified score when sortBy is score', () => {
  const low = makeBaseAnime({ id: 1, popularity: 99000, score: 71 });
  const high = makeBaseAnime({ id: 2, popularity: 10000, score: 92 });
  const sorted = filterAndSortAnime([low, high], {
    category: 'all',
    genre: 'all',
    weekday: 'all',
    search: '',
    sortBy: 'score',
  });
  assert.deepEqual(
    sorted.map((s) => s.id),
    [2, 1]
  );
});
