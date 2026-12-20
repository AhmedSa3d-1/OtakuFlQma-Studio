import assert from 'node:assert/strict';
import test from 'node:test';
import type { AnimeItem } from '../types/anime';
import {
  buildAutoClueBulletsForAnime,
  buildAutoTournamentWinners,
  buildAutoTriviaForAnime,
  buildSocialCaptionForPost,
  buildSocialCaptionForPuzzle,
  getAnimeScoreLabel,
  getCanvasDimensions,
  pickSmartOddOneOutSet,
  redactTitleWordsFromSynopsis,
  resolveStudioStyle,
  STUDIO_THEME_PALETTES,
  suggestEmojiCluesForAnime,
} from './socialStudioTypes';

function makeAnime(id: number, overrides: Partial<AnimeItem> = {}): AnimeItem {
  return {
    id,
    title: {
      romaji: `Sample Hero ${id}`,
      english: `Sample Hero ${id}`,
      native: null,
    },
    arabicTitle: `بطل تجريبي ${id}`,
    arabicSynopsis: `تدور قصة بطل تجريبي ${id} في عالم خيالي مليء بالمغامرات.`,
    description: 'An epic adventure.',
    format: 'TV',
    category: 'new',
    genres: ['Action', 'Fantasy'],
    studios: ['MAPPA'],
    startDate: { year: 2027, month: 1, day: 12 },
    datePrecision: 'exact',
    weekday: 'saturday',
    episodes: 12,
    episodesEstimated: false,
    season: 'WINTER',
    seasonYear: 2027,
    status: 'NOT_YET_RELEASED',
    coverImage: `https://cdn.example.com/${id}.jpg`,
    bannerImage: null,
    popularity: 15000 - id * 100,
    score: 84,
    nextAiringAt: null,
    hidden: false,
    pinned: false,
    broadcastOverride: null,
    ...overrides,
  };
}

test('getCanvasDimensions returns exact dimensions for all 3 social aspect presets', () => {
  const p45 = getCanvasDimensions('portrait_4x5');
  assert.equal(p45.width, 1080);
  assert.equal(p45.height, 1350);

  const p916 = getCanvasDimensions('story_9x16');
  assert.equal(p916.width, 1080);
  assert.equal(p916.height, 1920);

  const p11 = getCanvasDimensions('square_1x1');
  assert.equal(p11.width, 1080);
  assert.equal(p11.height, 1080);
});

test('getAnimeScoreLabel normalizes 100-scale and 10-scale ratings cleanly', () => {
  const hundredScale = makeAnime(1, { score: 87 });
  assert.equal(getAnimeScoreLabel(hundredScale), '8.7/10');

  const tenScale = makeAnime(2, {
    score: 70,
    crossSource: {
      anilistScore: 70,
      anilistPopularity: 1200,
      malId: 2,
      malUrl: 'https://myanimelist.net/anime/2',
      malScore: 9.1,
      malScoredBy: 500,
      malRank: 10,
      malMembers: 1000,
      malFavorites: 150,
      unifiedScore: 9.1,
      unifiedPopularity: 1200,
      matchMethod: 'id_mal',
      matchConfidence: 1,
      mergedFields: ['score'],
      lastSyncedAt: '2026-12-01T00:00:00Z',
    },
  });
  assert.equal(getAnimeScoreLabel(tenScale), '9.1/10');

  const noScore = makeAnime(3, { score: null });
  assert.equal(getAnimeScoreLabel(noScore), null);
});

test('suggestEmojiCluesForAnime returns 4-5 distinct emojis mapped from genres and metadata', () => {
  const emojis = suggestEmojiCluesForAnime(
    makeAnime(1, { genres: ['Action', 'Mystery'], format: 'MOVIE', category: 'sequel' })
  );
  assert.ok(emojis.length >= 4 && emojis.length <= 5);
  assert.equal(new Set(emojis).size, emojis.length);
  assert.ok(emojis.includes('⚔️'));
  assert.ok(emojis.includes('🔍'));
});

test('redactTitleWordsFromSynopsis masks anime Arabic and English titles without crashing on regex chars', () => {
  const anime = makeAnime(1, {
    arabicTitle: 'صياد (الظلال)',
    title: { romaji: 'Shadow [Hunter]', english: 'Shadow Hunter', native: null },
    arabicSynopsis: 'يحاول صياد (الظلال) أو Shadow Hunter إنقاذ المدينة من الظلام.',
  });

  const redacted = redactTitleWordsFromSynopsis(anime.arabicSynopsis, anime);
  assert.ok(!redacted.includes('Shadow Hunter'));
  assert.ok(!redacted.includes('صياد (الظلال)'));
  assert.ok(redacted.includes('••••'));
});

test('buildAutoClueBulletsForAnime builds Arabic clues with genre, studio, and episodes', () => {
  const bullets = buildAutoClueBulletsForAnime(
    makeAnime(1, { genres: ['Sports'], studios: ['Production I.G'], episodes: 24 })
  );
  assert.equal(bullets.length, 3);
  assert.ok(bullets[0].includes('رياضة'));
  assert.ok(bullets[1].includes('Production I.G'));
  assert.ok(bullets[2].includes('24 حلقة'));
});

test('pickSmartOddOneOutSet selects 3 matching studio items plus 1 distinct odd item', () => {
  const pool = [
    makeAnime(1, { studios: ['MAPPA'] }),
    makeAnime(2, { studios: ['MAPPA'] }),
    makeAnime(3, { studios: ['MAPPA'] }),
    makeAnime(4, { studios: ['Wit Studio'], arabicTitle: 'العمل الغريب' }),
  ];

  const suggestion = pickSmartOddOneOutSet(pool);
  assert.ok(suggestion);
  assert.equal(suggestion.items.length, 4);
  const odd = suggestion.items[suggestion.oddIndex];
  assert.equal(odd.id, 4);
  assert.ok(suggestion.answerReason.includes('العمل الغريب'));
  assert.ok(suggestion.answerReason.includes('MAPPA'));
});

test('pickSmartOddOneOutSet returns null when fewer than 4 visible items have cover images', () => {
  const smallPool = [makeAnime(1), makeAnime(2), makeAnime(3), makeAnime(4, { hidden: true })];
  assert.equal(pickSmartOddOneOutSet(smallPool), null);
});

test('buildSocialCaptionForPost and buildSocialCaptionForPuzzle format Arabic captions with handle', () => {
  const animeA = makeAnime(10, { arabicTitle: 'العمل الأول' });
  const animeB = makeAnime(11, { arabicTitle: 'العمل الثاني' });

  const versusCaption = buildSocialCaptionForPost({
    kind: 'versus',
    animeA,
    animeB,
    headerBadge: 'مواجهة الأسبوع',
    promptQuestion: 'أي أنمي تختار؟',
    labelA: 'الاختيار أ',
    labelB: 'الاختيار ب',
    showSpecs: true,
    seasonLabelAr: 'شتاء 2027',
    seasonLabelEn: 'Winter 2027',
    aspect: 'portrait_4x5',
    theme: 'crimson',
    brand: {},
  });
  assert.ok(versusCaption.includes('العمل الأول'));
  assert.ok(versusCaption.includes('العمل الثاني'));
  assert.ok(versusCaption.includes('@OtakuFlQma'));

  const riddleCaption = buildSocialCaptionForPuzzle({
    kind: 'clue_riddle',
    anime: animeA,
    emojis: ['⚔️', '🔥', '🎭', '⭐'],
    clueBullets: ['التصنيف: أكشن'],
    redactedSynopsis: 'قصة غامضة',
    difficultyLabel: 'متوسط',
    promptQuestion: 'خمن الأنمي من التلميحات',
    seasonLabelAr: 'شتاء 2027',
    aspect: 'square_1x1',
    theme: 'gold',
    brand: {},
  });
  assert.ok(riddleCaption.includes('العمل الأول'));
  assert.ok(riddleCaption.includes('⚔️'));
  assert.ok(riddleCaption.includes('@OtakuFlQma'));
});

test('resolveStudioStyle merges palette defaults and overrides cleanly across all 10 themes', () => {
  assert.equal(Object.keys(STUDIO_THEME_PALETTES).length, 10);
  const cyber = resolveStudioStyle('cyber', { fontPreset: 'alexandria', cardRadius: 24 });
  assert.equal(cyber.theme, 'cyber');
  assert.equal(cyber.accentHex, STUDIO_THEME_PALETTES.cyber.accentHex);
  assert.equal(cyber.fontPreset, 'alexandria');
  assert.equal(cyber.cardRadius, 24);
});

test('buildAutoTriviaForAnime generates valid MCQ (4 options) and True/False (2 options)', () => {
  const target = makeAnime(50, { arabicTitle: 'أكاديمية الأبطال', studios: ['Bones'] });
  const pool = [target, makeAnime(51, { studios: ['MAPPA'] }), makeAnime(52, { studios: ['Ufotable'] })];

  const mcq = buildAutoTriviaForAnime(target, 'mcq', pool);
  assert.equal(mcq.options.length, 4);
  assert.ok(mcq.correctIndex >= 0 && mcq.correctIndex < 4);
  assert.equal(mcq.options[mcq.correctIndex], 'Bones');

  const tf = buildAutoTriviaForAnime(target, 'true_false', pool);
  assert.equal(tf.options.length, 2);
  assert.ok(tf.correctIndex === 0 || tf.correctIndex === 1);
  assert.ok(tf.explanation.includes('Bones'));
});

test('buildAutoTournamentWinners advances highest-scoring anime to champion for 8 and 16 brackets', () => {
  const pool8 = Array.from({ length: 8 }, (_, idx) =>
    makeAnime(idx + 1, { score: idx === 5 ? 98 : 70 + idx, popularity: 1000 })
  );
  const res8 = buildAutoTournamentWinners(pool8, 8);
  assert.equal(res8.round1Winners.length, 4);
  assert.equal(res8.round2Winners.length, 2);
  assert.equal(res8.round3Winners.length, 0);
  assert.equal(res8.championSlot, 5);

  const pool16 = Array.from({ length: 16 }, (_, idx) =>
    makeAnime(idx + 1, { score: idx === 11 ? 99 : 65 + idx, popularity: 1000 })
  );
  const res16 = buildAutoTournamentWinners(pool16, 16);
  assert.equal(res16.round1Winners.length, 8);
  assert.equal(res16.round2Winners.length, 4);
  assert.equal(res16.round3Winners.length, 2);
  assert.equal(res16.championSlot, 11);
});

test('v2 captions format tier_list, carousel_top, tournament_bracket, and trivia_quiz accurately', () => {
  const a1 = makeAnime(1, { arabicTitle: 'العمل الذهبي' });
  const a2 = makeAnime(2, { arabicTitle: 'العمل الفضي' });

  const tierCap = buildSocialCaptionForPost({
    kind: 'tier_list',
    title: 'ترتيب الشتاء',
    subtitle: 'تصنيف الجمهور',
    tiers: [
      { rank: 'S', label: 'أسطوري', colorHex: '#EF4444', items: [a1] },
      { rank: 'A', label: 'ممتاز', colorHex: '#F97316', items: [a2] },
    ],
    showTitles: true,
    seasonLabelAr: 'شتاء 2027',
    seasonLabelEn: 'Winter 2027',
    aspect: 'portrait_4x5',
    theme: 'sakura',
    brand: {},
  });
  assert.ok(tierCap.includes('العمل الذهبي'));
  assert.ok(tierCap.includes('S (أسطوري)'));

  const carouselCap = buildSocialCaptionForPost({
    kind: 'carousel_top',
    items: [a1, a2],
    title: 'أفضل 5 أنميات',
    subtitle: 'شتاء 2027',
    countdownOrder: true,
    showScore: true,
    showSynopsis: true,
    seasonLabelAr: 'شتاء 2027',
    seasonLabelEn: 'Winter 2027',
    aspect: 'portrait_4x5',
    theme: 'cyber',
    brand: {},
  });
  assert.ok(carouselCap.includes('#1 العمل الذهبي'));

  const bracketPool = Array.from({ length: 8 }, (_, idx) =>
    makeAnime(idx + 1, { arabicTitle: `منافس ${idx + 1}` })
  );
  const bracketCap = buildSocialCaptionForPuzzle({
    kind: 'tournament_bracket',
    size: 8,
    items: bracketPool,
    round1Winners: [0, 2, 4, 6],
    round2Winners: [0, 4],
    round3Winners: [],
    championSlot: 0,
    title: 'كأس الأنمي',
    subtitle: 'توقع البطل',
    seasonLabelAr: 'شتاء 2027',
    aspect: 'square_1x1',
    theme: 'royal_violet',
    brand: {},
  });
  assert.ok(bracketCap.includes('كأس الأنمي'));
  assert.ok(bracketCap.includes('منافس 1'));

  const triviaCap = buildSocialCaptionForPuzzle({
    kind: 'trivia_quiz',
    mode: 'mcq',
    anime: a1,
    showPosterOnQuestion: true,
    question: 'ما اسم الاستوديو؟',
    options: ['Bones', 'MAPPA', 'Madhouse', 'CloverWorks'],
    correctIndex: 1,
    explanation: 'استوديو MAPPA.',
    difficultyLabel: 'سهل',
    seasonLabelAr: 'شتاء 2027',
    aspect: 'portrait_4x5',
    theme: 'emerald',
    brand: {},
  });
  assert.ok(triviaCap.includes('B: MAPPA'));
});
