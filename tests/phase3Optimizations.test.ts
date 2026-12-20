import test from 'node:test';
import assert from 'node:assert';
import { normalizeSearchText } from '../src/utils/animeFilter';
import { FIRESTORE_CACHE_TTL, getOrLoadCached, invalidateFirestoreCache } from '../src/firebase/firestoreCache';
import { parseAppUrlState, buildViewSeoMetadata } from '../src/utils/seo';
import { formatSeasonOption } from '../src/utils/season';

test('normalizeSearchText handles Arabic Alef variants, diacritics and tatweel', () => {
  const normalized = normalizeSearchText('إِيزُومِيْ  الْعَظِيمُــ ة');
  assert.strictEqual(normalized, 'ايزومي العظيم ه');
});

test('firestoreCache TTL and invalidation work correctly', async () => {
  let callCount = 0;
  const loader = async () => {
    callCount++;
    return `data-${callCount}`;
  };

  const key = 'test:cache:key';
  invalidateFirestoreCache(key);

  const res1 = await getOrLoadCached(key, 5000, loader);
  const res2 = await getOrLoadCached(key, 5000, loader);

  assert.strictEqual(res1, 'data-1');
  assert.strictEqual(res2, 'data-1'); // cached
  assert.strictEqual(callCount, 1);

  invalidateFirestoreCache(key);
  const res3 = await getOrLoadCached(key, 5000, loader);
  assert.strictEqual(res3, 'data-2');
  assert.strictEqual(callCount, 2);
});

test('parseAppUrlState parses view, season and anime id correctly', () => {
  const state = parseAppUrlState('?view=explore&season=WINTER_2027&anime=210157');
  assert.strictEqual(state.view, 'explore');
  assert.strictEqual(state.seasonKey, 'WINTER_2027');
  assert.strictEqual(state.animeId, 210157);
});

test('buildViewSeoMetadata generates valid title and jsonld', () => {
  const seasonOpt = formatSeasonOption('WINTER', 2027);
  const seo = buildViewSeoMetadata({
    view: 'home',
    seasonOption: seasonOpt,
    origin: 'https://otakuflqma.app',
    pathname: '/',
  });

  assert.ok(seo.title.length > 0);
  assert.strictEqual(seo.canonicalUrl, 'https://otakuflqma.app/');
  assert.strictEqual(seo.jsonLd['@type'], 'WebApplication');
});

test('SEO metadata builder handles quotes and special characters safely', () => {
  const mockAnime = {
    id: 210157,
    title: { english: 'Test "Anime" & <Tag>', romaji: 'Test', native: 'テスト' },
    arabicTitle: 'أنمي "اختبار" & <تجربة>',
    arabicSynopsis: 'قصة تحتوي على علامات "اقتباس" وحروف خاصة & رموز.',
    coverImage: 'https://img.anilist.co/test.jpg',
    format: 'TV',
    status: 'NOT_YET_RELEASED',
    season: 'WINTER',
    seasonYear: 2027,
    genres: ['Action'],
    studios: ['Wit Studio'],
    startDate: { year: 2027, month: 1, day: 1 },
  };
  const seasonOpt = formatSeasonOption('WINTER', 2027);
  const seo = buildViewSeoMetadata({
    view: 'explore',
    seasonOption: seasonOpt,
    inspectedAnime: mockAnime as any,
    origin: 'https://otakuflqma.app',
    pathname: '/',
  });

  assert.ok(seo.title.includes('أنمي'));
  assert.ok(seo.description.includes('اقتباس'));
  assert.strictEqual(seo.jsonLd['@type'], 'TVSeries');
});

test('parseAppUrlState and buildViewSeoMetadata support schedule view', () => {
  const state = parseAppUrlState('?view=schedule&season=WINTER_2027');
  assert.strictEqual(state.view, 'schedule');
  assert.strictEqual(state.seasonKey, 'WINTER_2027');

  const seasonOpt = formatSeasonOption('WINTER', 2027);
  const seo = buildViewSeoMetadata({
    view: 'schedule',
    seasonOption: seasonOpt,
    origin: 'https://otakuflqma.app',
    pathname: '/',
  });
  assert.ok(seo.title.includes('جدول بث'));
  assert.ok(seo.canonicalUrl.includes('view=schedule'));
});

test('buildViewSeoMetadata resolves default OG image under GitHub Pages repo subpath', () => {
  const seasonOpt = formatSeasonOption('WINTER', 2027);
  const seo = buildViewSeoMetadata({
    view: 'home',
    seasonOption: seasonOpt,
    origin: 'https://otakuflqma.github.io',
    pathname: '/OtakuFlQma-Seasons/',
  });
  assert.strictEqual(
    seo.ogImage,
    'https://otakuflqma.github.io/OtakuFlQma-Seasons/assets/aistudio/file_000000009c288246bfcd7daae0e8cb8e_372f86d9.png'
  );
  assert.strictEqual(seo.canonicalUrl, 'https://otakuflqma.github.io/OtakuFlQma-Seasons/');
});

