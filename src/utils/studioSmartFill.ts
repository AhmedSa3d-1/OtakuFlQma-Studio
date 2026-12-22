import type { AnimeItem } from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import { translateTextToArabicFree } from './freeTranslate';
import { translateGenre } from './season';

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';

function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 5500): Promise<Response> {
  const controller = new AbortController();
  const safeSetTimeout = typeof window !== 'undefined' ? window.setTimeout : setTimeout;
  const safeClearTimeout = typeof window !== 'undefined' ? window.clearTimeout : clearTimeout;
  const timer = safeSetTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => {
    safeClearTimeout(timer);
  });
}

export function pickRandomItems<T>(
  arr: T[],
  count: number,
  exclude?: (item: T) => boolean
): T[] {
  const filtered = exclude ? arr.filter((x) => !exclude(x)) : [...arr];
  const pool = filtered.length >= Math.min(count, arr.length) ? filtered : [...arr];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

export interface AniListRandomMedia {
  id: number;
  idMal: number | null;
  titlePrimary: string;
  titleEnglish: string;
  titleRomaji: string;
  description: string;
  coverImage: string;
  bannerImage: string;
  format: string;
  episodes: number | null;
  year: number | null;
  genres: string[];
  studio: string;
  averageScore: number | null; // 0..10 scale
  popularity: number | null;
  nextAiringEpisode: {
    episode: number;
    airingAt: number;
  } | null;
  relatedCover?: string | null;
  relatedTitle?: string | null;
}

export async function fetchRandomAniListAnime(options?: {
  filter?: 'popular' | 'top_rated' | 'airing';
  excludeIds?: number[];
  count?: number;
}): Promise<AniListRandomMedia[]> {
  const filter = options?.filter ?? 'popular';
  const count = Math.max(1, Math.min(12, options?.count ?? 6));
  const excludeSet = new Set(options?.excludeIds ?? []);

  const maxPage = filter === 'airing' ? 2 : 7;
  const page = 1 + Math.floor(Math.random() * maxPage);
  const sort =
    filter === 'top_rated'
      ? 'SCORE_DESC'
      : 'POPULARITY_DESC';
  const statusClause = filter === 'airing' ? ', status: RELEASING' : '';

  const query = `
    query ($page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        media(type: ANIME, sort: [${sort}], isAdult: false${statusClause}) {
          id
          idMal
          title { romaji english }
          description(asHtml: false)
          coverImage { extraLarge large }
          bannerImage
          format
          episodes
          seasonYear
          startDate { year }
          genres
          studios(isMain: true) { nodes { name } }
          averageScore
          popularity
          nextAiringEpisode { episode airingAt }
          relations {
            edges {
              relationType
              node {
                id
                type
                title { romaji english }
                coverImage { extraLarge large }
                bannerImage
              }
            }
          }
        }
      }
    }
  `;

  try {
    const resp = await fetchWithTimeout(
      ANILIST_GRAPHQL_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables: { page, perPage: 16 } }),
      },
      6000
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      data?: { Page?: { media?: Array<Record<string, any>> } };
    };
    const rawList = json.data?.Page?.media ?? [];
    const mapped: AniListRandomMedia[] = rawList
      .filter((m) => m && m.id && !excludeSet.has(Number(m.id)))
      .map((m) => {
        const titleEnglish = String(m.title?.english || '').trim();
        const titleRomaji = String(m.title?.romaji || '').trim();
        const prequelEdge = Array.isArray(m.relations?.edges)
          ? m.relations.edges.find(
              (e: any) =>
                e?.node?.type === 'ANIME' &&
                (e?.relationType === 'PREQUEL' || e?.relationType === 'PARENT')
            )
          : null;
        return {
          id: Number(m.id),
          idMal: m.idMal ? Number(m.idMal) : null,
          titlePrimary: titleEnglish || titleRomaji || `Anime #${m.id}`,
          titleEnglish: titleEnglish || titleRomaji,
          titleRomaji,
          description: String(m.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
          coverImage: String(m.coverImage?.extraLarge || m.coverImage?.large || ''),
          bannerImage: String(m.bannerImage || ''),
          format: String(m.format || 'TV'),
          episodes: typeof m.episodes === 'number' ? m.episodes : null,
          year: Number(m.startDate?.year || m.seasonYear || 0) || null,
          genres: Array.isArray(m.genres) ? m.genres.map(String) : [],
          studio: String(m.studios?.nodes?.[0]?.name || ''),
          averageScore:
            typeof m.averageScore === 'number' && m.averageScore > 0
              ? Math.round((m.averageScore / 10) * 10) / 10
              : null,
          popularity: typeof m.popularity === 'number' ? m.popularity : null,
          nextAiringEpisode:
            m.nextAiringEpisode && typeof m.nextAiringEpisode.episode === 'number'
              ? {
                  episode: Number(m.nextAiringEpisode.episode),
                  airingAt: Number(m.nextAiringEpisode.airingAt),
                }
              : null,
          relatedCover:
            prequelEdge?.node?.coverImage?.extraLarge ||
            prequelEdge?.node?.coverImage?.large ||
            prequelEdge?.node?.bannerImage ||
            null,
          relatedTitle:
            prequelEdge?.node?.title?.english || prequelEdge?.node?.title?.romaji || null,
        };
      });

    return pickRandomItems(mapped, count);
  } catch {
    return [];
  }
}

export async function lookupAniListPosterByTitle(
  title: string,
  catalog: AnimeItem[] = []
): Promise<{ titleArOrEn: string; imageUrl: string; bannerUrl: string }> {
  const cleanTitle = title
    .replace(/\s*(?:production committee|committee|لجنة الإنتاج|official|teaser).*/i, '')
    .replace(/^[\s:.,\-–—!«»"']+|[\s:.,\-–—!«»"']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const searchTarget = cleanTitle || title.trim();
  const norm = searchTarget.toLowerCase();

  const local = catalog.find((item) => {
    const tEn = (item.title.english || '').toLowerCase();
    const tRom = (item.title.romaji || '').toLowerCase();
    const tAr = (item.arabicTitle || '').toLowerCase();
    return (
      (tEn && (tEn.includes(norm) || norm.includes(tEn))) ||
      (tRom && (tRom.includes(norm) || norm.includes(tRom))) ||
      (tAr && (tAr.includes(norm) || norm.includes(tAr)))
    );
  });
  if (local) {
    return {
      titleArOrEn: getDisplayTitle(local).primary,
      imageUrl: local.bannerImage || local.coverImage || '',
      bannerUrl: local.bannerImage || local.coverImage || '',
    };
  }

  try {
    const query = `
      query ($search: String) {
        anime: Media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
          title { romaji english }
          coverImage { extraLarge large }
          bannerImage
        }
        any: Media(search: $search, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
          title { romaji english }
          coverImage { extraLarge large }
          bannerImage
        }
      }
    `;
    const resp = await fetchWithTimeout(
      ANILIST_GRAPHQL_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables: { search: searchTarget } }),
      },
      5000
    );
    if (resp.ok) {
      const json = (await resp.json()) as { data?: { anime?: any; any?: any } };
      const m = json.data?.anime || json.data?.any;
      if (m) {
        return {
          titleArOrEn: String(m.title?.english || m.title?.romaji || searchTarget),
          imageUrl: String(m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || ''),
          bannerUrl: String(m.bannerImage || m.coverImage?.extraLarge || ''),
        };
      }
    }
  } catch {
    // ignore
  }
  return { titleArOrEn: searchTarget, imageUrl: '', bannerUrl: '' };
}

export interface LiveAiringAlertData {
  animeTitle: string;
  englishTitle: string;
  episodeNumberText: string;
  primaryDateText: string;
  prevDateText: string;
  airTimeText: string;
  studioName: string;
  imageUrl: string;
  sourceName: string;
  fromLiveApi: boolean;
}

const AR_WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function formatUnixToArabicSchedule(unixSeconds: number): {
  dateLabel: string;
  prevWeekLabel: string;
  timeLabel: string;
} {
  const date = new Date(unixSeconds * 1000);
  const weekday = AR_WEEKDAYS[date.getDay()] ?? 'الأحد';
  const day = date.getDate();
  const month = AR_MONTHS[date.getMonth()] ?? 'ديسمبر';
  const prev = new Date((unixSeconds - 7 * 86400) * 1000);
  const prevWeekday = AR_WEEKDAYS[prev.getDay()] ?? weekday;
  const prevMonth = AR_MONTHS[prev.getMonth()] ?? month;

  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const period = hours >= 12 ? 'مساءً' : 'صباحاً';
  hours = hours % 12 || 12;

  return {
    dateLabel: `${weekday} ${day} ${month}`,
    prevWeekLabel: `${prevWeekday} ${prev.getDate()} ${prevMonth}`,
    timeLabel: `الساعة ${hours}:${minutes} ${period}`,
  };
}

export async function fetchRandomLiveAiringEpisode(
  catalog: AnimeItem[],
  excludeTitle?: string
): Promise<LiveAiringAlertData> {
  const liveCandidates = await fetchRandomAniListAnime({ filter: 'airing', count: 12 });
  const withNextEp = liveCandidates.filter(
    (m) => m.nextAiringEpisode && m.titlePrimary !== excludeTitle
  );
  const chosenLive =
    withNextEp[0] ?? liveCandidates.find((m) => Boolean(m.nextAiringEpisode)) ?? liveCandidates[0];

  if (chosenLive) {
    // Match Arabic title from local catalog if present
    const localMatch = catalog.find((c) => c.id === chosenLive.id);
    const titlePrimary = localMatch
      ? getDisplayTitle(localMatch).primary
      : chosenLive.titlePrimary;
    const timing = chosenLive.nextAiringEpisode
      ? formatUnixToArabicSchedule(chosenLive.nextAiringEpisode.airingAt)
      : {
          dateLabel: 'الأحد القادم',
          prevWeekLabel: 'الأسبوع الماضي',
          timeLabel: 'الساعة 6:00 مساءً',
        };
    return {
      animeTitle: titlePrimary,
      englishTitle: chosenLive.titleEnglish || chosenLive.titleRomaji,
      episodeNumberText: chosenLive.nextAiringEpisode
        ? `الحلقة ${chosenLive.nextAiringEpisode.episode}`
        : 'الحلقة القادمة',
      primaryDateText: timing.dateLabel,
      prevDateText: timing.prevWeekLabel,
      airTimeText: timing.timeLabel,
      studioName: chosenLive.studio || localMatch?.studios[0] || '',
      imageUrl: chosenLive.bannerImage || chosenLive.coverImage || localMatch?.coverImage || '',
      sourceName: 'AniList Live Schedule',
      fromLiveApi: true,
    };
  }

  // Fallback to internal catalog
  const localPool = catalog.filter(
    (c) => (Boolean(c.nextAiringAt) || c.status === 'RELEASING') && getDisplayTitle(c).primary !== excludeTitle
  );
  const pick =
    pickRandomItems(localPool.length > 0 ? localPool : catalog, 1)[0] ?? catalog[0];

  const timing = pick?.nextAiringAt
    ? formatUnixToArabicSchedule(pick.nextAiringAt)
    : {
        dateLabel: 'الأحد القادم',
        prevWeekLabel: 'الأسبوع الماضي',
        timeLabel: 'الساعة 6:00 مساءً',
      };

  return {
    animeTitle: pick ? getDisplayTitle(pick).primary : 'أنمي الموسم',
    englishTitle: pick ? pick.title.english || pick.title.romaji || '' : '',
    episodeNumberText: 'الحلقة القادمة',
    primaryDateText: timing.dateLabel,
    prevDateText: timing.prevWeekLabel,
    airTimeText: timing.timeLabel,
    studioName: pick?.studios[0] || '',
    imageUrl: pick ? pick.bannerImage || pick.coverImage || '' : '',
    sourceName: 'الحساب الرسمي للأنمي',
    fromLiveApi: false,
  };
}

export interface FetchedAnimeQuote {
  quoteAr: string;
  quoteEn: string;
  characterName: string;
  animeTitle: string;
  searchTitle: string;
  episodeLabel: string;
  imageUrl: string;
  sourceLabel: string;
}

const CURATED_ARABIC_QUOTES: Array<{
  quoteAr: string;
  quoteEn: string;
  characterName: string;
  animeTitle: string;
  searchTitle: string;
  episodeLabel: string;
}> = [
  {
    quoteAr: 'الألم يعلّمنا كيف ننمو، ومن لا يعرف معنى الألم لن يعرف معنى السلام الحقيقي.',
    quoteEn: 'Those who do not understand true pain can never understand true peace.',
    characterName: 'باين (ناغاتو)',
    animeTitle: 'Naruto Shippuden',
    searchTitle: 'Naruto: Shippuden',
    episodeLabel: 'آرك غزو باين',
  },
  {
    quoteAr: 'اختر الخيار الذي لن تندم عليه أبداً، لأنك لن تعرف النتيجة إلا بعد أن تقاتل.',
    quoteEn: 'The only thing we are allowed to do is believe that we won’t regret the choice we made.',
    characterName: 'ليفاي أكرمان',
    animeTitle: 'Attack on Titan',
    searchTitle: 'Attack on Titan',
    episodeLabel: 'الحلقة 21',
  },
  {
    quoteAr: 'إن لم تغامر بحياتك، فلن تستطيع أن تصنع مستقبلاً تغيّر به العالم.',
    quoteEn: 'If you don’t take risks, you can’t create a future.',
    characterName: 'مونكي دي لوفي',
    animeTitle: 'One Piece',
    searchTitle: 'One Piece',
    episodeLabel: 'مغامرة القراصنة',
  },
  {
    quoteAr: 'الضعيف يموت والبقاء للأقوى؟ لا، القوة الحقيقية هي أن تحمي من لا يملك قوة.',
    quoteEn: 'True strength is protecting those who cannot protect themselves.',
    characterName: 'إيتادوري يوجي',
    animeTitle: 'Jujutsu Kaisen',
    searchTitle: 'Jujutsu Kaisen',
    episodeLabel: 'الموسم الأول',
  },
  {
    quoteAr: 'الندم الحقيقي هو أن تتوقف عن المحاولة قبل أن تصل إلى نهاية الطريق.',
    quoteEn: 'Giving up kills people faster than any sword.',
    characterName: 'إدوارد إلريك',
    animeTitle: 'Fullmetal Alchemist: Brotherhood',
    searchTitle: 'Fullmetal Alchemist: Brotherhood',
    episodeLabel: 'رحلة الخيميائي',
  },
  {
    quoteAr: 'عندما يثق بك الجميع، تتحول كل جراحك إلى دافع للاستمرار.',
    quoteEn: 'When people are protecting something truly special to them, they truly can become as strong as they need to be.',
    characterName: 'أوزوماكي ناروتو',
    animeTitle: 'Naruto',
    searchTitle: 'Naruto',
    episodeLabel: 'بداية النينجا',
  },
  {
    quoteAr: 'الوقت لا ينتظر أحداً، لكن الذكريات التي نصنعها مع الرفاق تبقى حية للأبد.',
    quoteEn: 'Even a short journey can change an entire lifetime.',
    characterName: 'فريرن',
    animeTitle: 'Frieren: Beyond Journey’s End',
    searchTitle: 'Sousou no Frieren',
    episodeLabel: 'رحلة ما بعد النهاية',
  },
  {
    quoteAr: 'في ساحة المعركة، التفوق لا يُقاس بعدد الضربات بل بمدى هدوئك في أصعب لحظة.',
    quoteEn: 'Stay calm even when the sky falls.',
    characterName: 'غوجو ساتورو',
    animeTitle: 'Jujutsu Kaisen',
    searchTitle: 'Jujutsu Kaisen',
    episodeLabel: 'آرك شيبويا',
  },
  {
    quoteAr: 'أنا لا أهرب من الماضي، أنا أقاتل لأستحق الغد.',
    quoteEn: 'I fight so that my tomorrow is worth living.',
    characterName: 'إيرين ييغر',
    animeTitle: 'Attack on Titan',
    searchTitle: 'Attack on Titan',
    episodeLabel: 'الموسم النهائي',
  },
  {
    quoteAr: 'الذكاء الحقيقي هو أن تقرأ خطوة خصمك قبل أن يفكر بها أصلاً.',
    quoteEn: 'I am Justice!',
    characterName: 'إل (L Lawliet)',
    animeTitle: 'Death Note',
    searchTitle: 'Death Note',
    episodeLabel: 'صراع العقول',
  },
];

export async function fetchRandomAnimeQuote(options?: {
  preferArabic?: boolean;
  excludeText?: string;
  catalog?: AnimeItem[];
}): Promise<FetchedAnimeQuote> {
  const preferArabic = options?.preferArabic ?? true;
  const catalog = options?.catalog ?? [];
  let rawQuote = '';
  let character = '';
  let anime = '';
  let sourceLabel = '';

  // 1) Try Animechan v1 free CORS endpoint
  try {
    const res = await fetchWithTimeout('https://api.animechan.io/v1/quotes/random', {}, 4500);
    if (res.ok) {
      const json = (await res.json()) as {
        status?: string;
        data?: {
          content?: string;
          anime?: { name?: string; altName?: string };
          character?: { name?: string };
        };
      };
      if (json?.data?.content && json.data.content !== options?.excludeText) {
        rawQuote = json.data.content.trim();
        character = json.data.character?.name?.trim() || 'شخصية أنمي';
        anime = json.data.anime?.name?.trim() || json.data.anime?.altName?.trim() || 'أنمي';
        sourceLabel = 'Animechan Live API';
      }
    }
  } catch {
    // fallback to Yurippe
  }

  // 2) Try Yurippe free CORS endpoint
  if (!rawQuote) {
    try {
      const res = await fetchWithTimeout('https://yurippe.vercel.app/api/quotes?random=1', {}, 4500);
      if (res.ok) {
        const arr = (await res.json()) as Array<{ character?: string; show?: string; quote?: string }>;
        const first = Array.isArray(arr) ? arr[0] : null;
        if (first?.quote && first.quote !== options?.excludeText) {
          rawQuote = first.quote.trim();
          character = first.character?.trim() || 'شخصية أنمي';
          anime = first.show?.trim() || 'أنمي';
          sourceLabel = 'Yurippe Quotes API';
        }
      }
    } catch {
      // fallback to curated bank
    }
  }

  // 3) Curated bank fallback
  if (!rawQuote) {
    const picked =
      pickRandomItems(
        CURATED_ARABIC_QUOTES,
        1,
        (q) => Boolean(options?.excludeText && q.quoteAr === options.excludeText)
      )[0] ?? CURATED_ARABIC_QUOTES[0];
    const media = await lookupAniListPosterByTitle(picked.searchTitle, catalog);
    return {
      quoteAr: picked.quoteAr,
      quoteEn: picked.quoteEn,
      characterName: picked.characterName,
      animeTitle: picked.animeTitle,
      searchTitle: picked.searchTitle,
      episodeLabel: picked.episodeLabel,
      imageUrl: media.imageUrl,
      sourceLabel: 'أرشيف اقتباسات الاستوديو',
    };
  }

  let translatedAr = rawQuote;
  if (preferArabic) {
    try {
      const tr = await translateTextToArabicFree(rawQuote, { requireMinimumArabic: false });
      if (tr.translated.trim()) {
        translatedAr = tr.translated.trim();
      }
    } catch {
      translatedAr = rawQuote;
    }
  }

  const media = await lookupAniListPosterByTitle(anime, catalog);
  return {
    quoteAr: translatedAr,
    quoteEn: rawQuote,
    characterName: character,
    animeTitle: anime,
    searchTitle: anime,
    episodeLabel: 'اقتباس مميز',
    imageUrl: media.imageUrl,
    sourceLabel,
  };
}

export async function fetchAnimeEpisodeScoresFree(params: {
  malId?: number | null;
  title?: string;
  anilistScore?: number | null;
  episodesCount?: number | null;
}): Promise<{
  episodes: Array<{ episode: number; score: number }>;
  fromLiveApi: boolean;
}> {
  let resolvedMalId = params.malId ?? null;

  // Resolve MAL id via Jikan search if missing
  if (!resolvedMalId && params.title?.trim()) {
    try {
      const searchRes = await fetchWithTimeout(
        `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(params.title.trim())}&limit=1&sfw=true`,
        {},
        4500
      );
      if (searchRes.ok) {
        const sj = (await searchRes.json()) as { data?: Array<{ mal_id?: number }> };
        if (sj.data?.[0]?.mal_id) resolvedMalId = Number(sj.data[0].mal_id);
      }
    } catch {
      // ignore timeout
    }
  }

  if (resolvedMalId) {
    try {
      const epRes = await fetchWithTimeout(
        `https://api.jikan.moe/v4/anime/${resolvedMalId}/episodes`,
        {},
        5000
      );
      if (epRes.ok) {
        const json = (await epRes.json()) as {
          data?: Array<{ mal_id?: number; score?: number | null }>;
        };
        const list = Array.isArray(json.data) ? json.data : [];
        const scored = list
          .filter((ep) => typeof ep.score === 'number' && ep.score > 0)
          .slice(0, 24)
          .map((ep, idx) => {
            const raw = Number(ep.score);
            // Jikan episode scores are commonly 1..5 stars; scale up to /10 if <= 5
            const normalized = raw <= 5 ? Math.min(9.9, raw * 2) : Math.min(9.9, raw);
            return {
              episode: Number(ep.mal_id || idx + 1),
              score: Number(normalized.toFixed(1)),
            };
          });
        if (scored.length >= 3) {
          return { episodes: scored, fromLiveApi: true };
        }
      }
    } catch {
      // fallback to anchored curve
    }
  }

  const totalEps = Math.max(
    6,
    Math.min(13, params.episodesCount && params.episodesCount >= 4 ? params.episodesCount : 12)
  );
  const base =
    typeof params.anilistScore === 'number' && params.anilistScore > 0
      ? Math.max(6.2, Math.min(9.3, params.anilistScore))
      : 8.3;
  const pattern = [-0.2, 0.0, 0.1, 0.3, 0.2, 0.5, 0.1, 0.4, 0.6, 0.3, 0.7, 0.9, 0.8];
  const generated = Array.from({ length: totalEps }, (_, idx) => {
    const jitter = (Math.random() - 0.5) * 0.24;
    const raw = base + (pattern[idx % pattern.length] ?? 0) + jitter;
    return {
      episode: idx + 1,
      score: Math.max(5.2, Math.min(9.9, Number(raw.toFixed(1)))),
    };
  });
  return { episodes: generated, fromLiveApi: false };
}

export function buildSmartForecastPointsForAnime(
  genres: string[],
  nextEp?: number | null
): [string, string, string] {
  const gText = genres.join(' ').toLowerCase();
  const epRef = nextEp ? `الحلقة ${nextEp}` : 'الحلقة القادمة';

  if (gText.includes('action') || gText.includes('adventure') || gText.includes('fantasy')) {
    return [
      `مواجهة مفصلية في ${epRef} قد تغيّر موازين القوى تماماً.`,
      'تلميح لإطلاق قدرة أو تحول بصري مرتقب من الاستوديو.',
      'تطور حاسم في مسار القصة يمهد لذروة الآرك الحالي.',
    ];
  }
  if (gText.includes('mystery') || gText.includes('thriller') || gText.includes('psychological')) {
    return [
      `انكشاف خيط جديد في لغز ${epRef} يقلب الشكوك رأساً على عقب.`,
      'حوار مشحون بالتوتر قد يكشف الدافع الخفي لإحدى الشخصيات.',
      'نهاية صادمة تفتح الباب لتفسير الأحداث السابقة.',
    ];
  }
  if (gText.includes('romance') || gText.includes('drama') || gText.includes('slice')) {
    return [
      `لحظة صراحة ومشاعر متصاعدة في ${epRef} تقرّب الشخصيات أكثر.`,
      'موقف مؤثر يعيد ترتيب أولويات البطل وقراراته.',
      'تطور دافئ في العلاقات ينتظره المتابعون منذ بداية الموسم.',
    ];
  }
  return [
    `تصاعد كبير في إيقاع الأحداث خلال ${epRef} مع تحولات غير متوقعة.`,
    'مشهد محوري يسلط الضوء على إحدى أهم شخصيات العمل.',
    'ختام تشويقي يرفع سقف الحماس للحلقة التي تليها.',
  ];
}

export interface PerkVsCurseDilemmaData {
  perkText: string;
  curseText: string;
  pressPct: number;
  verdictNote: string;
  matchedAnime: AnimeItem | null;
}

const CURATED_PERK_CURSE_BANK: Array<{
  perkText: string;
  curseText: string;
  pressPct: number;
  verdictNote: string;
  searchHint: string;
}> = [
  {
    perkText: 'تُمحى ذاكرتك تماماً لمشاهدة أنميك المفضل لأول مرة من جديد بنفس الحماس والانبهار!',
    curseText: 'لكنك ممنوع نهائياً من قراءة أي تقييمات أو تعليقات عن الحلقات لمدّة سنة كاملة.',
    pressPct: 84,
    verdictNote: 'أغلبية الأوتاكو يضغطون فوراً! تجربة المشاهدة الأولى لا تُعوض بأي تعليقات.',
    searchHint: 'Attack on Titan',
  },
  {
    perkText: 'تنتقل للعيش داخل عالم الأنمي المفضل لديك مع قوة خارقة تجعلك من أقوى 5 شخصيات!',
    curseText: 'لكن عدوك الرئيسي يتذكر كل خططك القادمة ويلاحقك في كل آرك جديد.',
    pressPct: 62,
    verdictNote: 'خيار شجاع! نصف الأوتاكو يعشقون التحدي والنصف الآخر يخاف من غدر المانغاكا.',
    searchHint: 'Jujutsu Kaisen',
  },
  {
    perkText: 'ينزل الجزء القادم من أنميك المنتظر كاملاً غداً بجودة سينمائية وإنتاج استوديو Ufotable!',
    curseText: 'لكن كل حلقة مدتها 10 دقائق فقط وتنتهي عند أكثر لقطة حماسية (Cliffhanger).',
    pressPct: 58,
    verdictNote: 'المضاعفة البصرية مغرية لكن الانتظار على حافة كل حلقة قاسٍ جداً!',
    searchHint: 'Demon Slayer',
  },
  {
    perkText: 'تحصل على قدرة فهم اللغة اليابانية بطلاقة فورية لمشاهدة أي أنمي أو مانغا فور صدورها!',
    curseText: 'لكن كل شارات البداية (Opening) تتحول تلقائياً لمقطع سبويلر يكشف أحداث الحلقة.',
    pressPct: 71,
    verdictNote: 'تجاوز شارة البداية بالـ Skip يحل نصف المشكلة — صفقة رابحة!',
    searchHint: 'Frieren',
  },
  {
    perkText: 'يمكنك إنقاذ شخصية واحدة ماتت في أنميك المفضل وإعادتها للحياة في القصة الرسمية!',
    curseText: 'لكن بالمقابل يضطر المؤلف لحذف أفضل قتال في العمل بالكامل.',
    pressPct: 47,
    verdictNote: 'انقسام حاد! العاطفة تصوّت لنعم، ومحبو القتالات الأسطورية يرفضون.',
    searchHint: 'Chainsaw Man',
  },
  {
    perkText: 'تحصل على ميزانية لا محدودة لإعادة إنتاج أي أنمي قديم برسوم حديثة فائقة الروعة!',
    curseText: 'لكن يُمنع استخدام الموسيقى التصويرية (OST) الأصلية الأسطورية للعمل.',
    pressPct: 39,
    verdictNote: 'الموسيقى نصف روح الأنمي — أغلبية المتابعين رفضوا التفريط بالـ OST الأصلي!',
    searchHint: 'Bleach',
  },
  {
    perkText: 'تملك دفتر ملاحظات أو قدرة استراتيجية بذكاء لايت وإل معاً في حياتك اليومية!',
    curseText: 'لكن أي شخص ينظر في عينيك لأكثر من 5 ثوانٍ يسمع أفكارك بصوت عالٍ.',
    pressPct: 53,
    verdictNote: 'نظارات شمسية سوداء وتنتهي المشكلة! أغلبية طفيفة تضغط الزر.',
    searchHint: 'Death Note',
  },
  {
    perkText: 'تشاهد كل حلقات الأنمي الأسبوعية قبل موعدها العالمي بأسبوع كامل وبترجمة مثالية!',
    curseText: 'لكن يُمنع عليك مناقشة الأحداث أو نشر أي ميمز عنها لمدة شهر كامل.',
    pressPct: 65,
    verdictNote: 'مشاهدة مبكرة بلا حرق مغرية حتى مع صعوبة الصمت على السوشيال ميديا.',
    searchHint: 'One Piece',
  },
  {
    perkText: 'تحصل على رحلة مجانية لمدة شهر في اليابان تشمل زيارة 5 استوديوهات أنمي كبرى!',
    curseText: 'لكن يُشترط ألا تشاهد أي حلقة أنمي واحدة طوال مدة الرحلة وبعدها بشهر.',
    pressPct: 79,
    verdictNote: 'رحلة لليابان واستوديوهات الأنمي تستحق صيام شهرين عن الحلقات!',
    searchHint: 'Solo Leveling',
  },
  {
    perkText: 'يصبح أنميك المفضل بلا أي حلقات فلر وبإيقاع سريع متماسك من البداية للنهاية!',
    curseText: 'لكن تتغيّر نهاية القصة الرسمية لنهاية مفتوحة غامضة دون جزء إضافي.',
    pressPct: 34,
    verdictNote: 'النهاية المفتوحة الغامضة تخيف الأوتاكو أكثر من الفلر نفسه!',
    searchHint: 'Naruto',
  },
];

export function fetchRandomPerkVsCurseDilemma(
  catalog: AnimeItem[],
  excludePerk?: string
): PerkVsCurseDilemmaData {
  const picked =
    pickRandomItems(
      CURATED_PERK_CURSE_BANK,
      1,
      (d) => Boolean(excludePerk && d.perkText === excludePerk)
    )[0] ?? CURATED_PERK_CURSE_BANK[0];

  const normHint = picked.searchHint.toLowerCase();
  const matched =
    catalog.find((item) => {
      const en = (item.title.english || '').toLowerCase();
      const rom = (item.title.romaji || '').toLowerCase();
      return en.includes(normHint) || rom.includes(normHint);
    }) ??
    pickRandomItems(catalog, 1)[0] ??
    null;

  return {
    perkText: picked.perkText,
    curseText: picked.curseText,
    pressPct: picked.pressPct,
    verdictNote: picked.verdictNote,
    matchedAnime: matched,
  };
}

export interface HotTakeTrialData {
  hotTake: string;
  meterScore: number; // 1..10
  defenseNote: string;
  prosecutionNote: string;
  verdictLabel: string;
}

export function buildHotTakeTrialForAnime(anime: AnimeItem): HotTakeTrialData {
  const title = getDisplayTitle(anime).primary;
  const studio = anime.studios?.[0]?.trim() || 'الاستوديو المُنتج';
  const rawScore = anime.crossSource?.unifiedScore ?? anime.score ?? 8.0;
  const normalizedScore = rawScore > 10 ? rawScore / 10 : rawScore;
  const gText = (anime.genres || []).join(' ').toLowerCase();

  const templates: HotTakeTrialData[] = [
    {
      hotTake: `أنمي "${title}" يعتمد على الإخراج والأنيميشن من ${studio} أكثر بكثير من قوة كتابة القصة نفسه!`,
      meterScore: normalizedScore >= 8.5 ? 6 : 7,
      defenseNote: 'بعض الآركات بطيئة أو متوقعة، لكن مستوى التحريك والموسيقى يرفع العمل للقمة.',
      prosecutionNote: 'بناء الشخصيات والدوافع الدرامية في العمل أعمق بكثير مما يظهر على السطح.',
      verdictLabel: normalizedScore >= 8.5 ? 'جدل مشتعل 6/10 🔥' : 'أغلبية متفقة 7/10 ⚖️',
    },
    {
      hotTake: `التقييم الحقيقي لـ "${title}" مبالغ فيه بسبب الضجة الأسبوعية، ولن يصمد في الذاكرة بعد 5 سنوات!`,
      meterScore: normalizedScore >= 8.7 ? 3 : 5,
      defenseNote: 'الهايب واللقطات القصيرة على المنصات تصنع تضخيماً مؤقتاً لعديد الأعمال الموسمية.',
      prosecutionNote: `تقييمه (${normalizedScore.toFixed(1)}) وإجماع النقاد والجمهور يثبتان مكانته كأيقونة حقيقية.`,
      verdictLabel: normalizedScore >= 8.7 ? 'رفض دفاعي قوي 3/10 🛡️' : 'انقسام متوازن 5/10 ⚖️',
    },
    {
      hotTake: gText.includes('action') || gText.includes('fantasy')
        ? `البطل الرئيسي في "${title}" أقل جاذبية وتأثيراً من الشخصيات الجانبية والخصوم!`
        : `إيقاع الحلقات في "${title}" كان يمكن اختصاره لنصف العدد ليصبح تحفة متكاملة بلا ملل!`,
      meterScore: 7,
      defenseNote: 'الخصوم والشخصيات المساندة تخطف الأضواء بتعقيدها وتطورها المفاجئ في كل مواجهة.',
      prosecutionNote: 'رحلة البطل نفسها هي العمود الفقري الذي يمنح بقية الشخصيات معناها الحقيقي.',
      verdictLabel: 'قريب من الإجماع 7/10 🔥',
    },
    {
      hotTake: `أول 3 حلقات من "${title}" أفضل من بقية الموسم كاملاً، والبداية وضعت سقف توقعات لم يتحقق!`,
      meterScore: 4,
      defenseNote: 'الحلقة الافتتاحية كانت صدمة فنية قوية جعلت المقارنة صعبة مع الحلقات الوسطى.',
      prosecutionNote: 'الذروة الحقيقية للعمل تظهر في النصف الثاني والحلقة الأخيرة التي تربط كل الخيوط.',
      verdictLabel: 'اعتراض جماهيري 4/10 ⚖️',
    },
  ];

  return templates[Math.floor(Math.random() * templates.length)];
}

export interface BudgetSquadTier {
  price: 5 | 4 | 3 | 2 | 1;
  items: [AnimeItem, AnimeItem, AnimeItem];
}

export interface BudgetSquadAutoSetup {
  headline: string;
  tiers: [BudgetSquadTier, BudgetSquadTier, BudgetSquadTier, BudgetSquadTier, BudgetSquadTier];
  pickedSlots: Array<{ tierIndex: number; colIndex: number }>;
  synergyNote: string;
}

const BUDGET_HEADLINES = [
  'كوّن أقوى قائمة مشاهدة بميزانية 15$ فقط!',
  'أنقذ عالم الأنمي من الغزو — معك 15$ لتشكيل فريقك!',
  'تحدي السهرة الأسطورية: اختَر تشكيلة متكاملة بـ 15$!',
  'لو مُسحت كل الأنميات وبقي معك 15$ — ماذا تحفظ؟',
];

export function buildAutoBudgetSquadPool(pool: AnimeItem[]): BudgetSquadAutoSetup | null {
  if (pool.length < 5) return null;

  const sorted = [...pool].sort((a, b) => {
    const sa = a.crossSource?.unifiedScore ?? a.score ?? 0;
    const sb = b.crossSource?.unifiedScore ?? b.score ?? 0;
    return sb - sa;
  });

  // Ensure 15 items by sampling cleanly and wrapping only if catalog is small
  const distinct = pickRandomItems(sorted.slice(0, Math.min(sorted.length, 48)), Math.min(15, sorted.length));
  const padded: AnimeItem[] = [];
  for (let i = 0; i < 15; i += 1) {
    padded.push(distinct[i % distinct.length]);
  }
  // Re-sort the 15 chosen items so $5 tier gets the highest rated ones
  padded.sort((a, b) => {
    const sa = a.crossSource?.unifiedScore ?? a.score ?? 0;
    const sb = b.crossSource?.unifiedScore ?? b.score ?? 0;
    return sb - sa;
  });

  const prices: Array<5 | 4 | 3 | 2 | 1> = [5, 4, 3, 2, 1];
  const tiers = prices.map((price, tIdx) => ({
    price,
    items: [padded[tIdx * 3], padded[tIdx * 3 + 1], padded[tIdx * 3 + 2]] as [
      AnimeItem,
      AnimeItem,
      AnimeItem,
    ],
  })) as [BudgetSquadTier, BudgetSquadTier, BudgetSquadTier, BudgetSquadTier, BudgetSquadTier];

  // Classic balanced $15 combo: one from each tier ($5 + $4 + $3 + $2 + $1 = $15) or ($5 + $5 + $3 + $2)
  const useVarietyAllTiers = Math.random() > 0.35;
  const pickedSlots = useVarietyAllTiers
    ? [
        { tierIndex: 0, colIndex: Math.floor(Math.random() * 3) },
        { tierIndex: 1, colIndex: Math.floor(Math.random() * 3) },
        { tierIndex: 2, colIndex: Math.floor(Math.random() * 3) },
        { tierIndex: 3, colIndex: Math.floor(Math.random() * 3) },
        { tierIndex: 4, colIndex: Math.floor(Math.random() * 3) },
      ]
    : [
        { tierIndex: 0, colIndex: 0 },
        { tierIndex: 0, colIndex: 1 },
        { tierIndex: 2, colIndex: Math.floor(Math.random() * 3) },
        { tierIndex: 3, colIndex: Math.floor(Math.random() * 3) },
      ];

  const pickedNames = pickedSlots
    .map((s) => getDisplayTitle(tiers[s.tierIndex].items[s.colIndex]).primary)
    .slice(0, 3)
    .join(' + ');

  return {
    headline: BUDGET_HEADLINES[Math.floor(Math.random() * BUDGET_HEADLINES.length)],
    tiers,
    pickedSlots,
    synergyNote: useVarietyAllTiers
      ? `تشكيلة متوازنة من كل الفئات (5$+4$+3$+2$+1$ = 15$): ${pickedNames}...`
      : `تشكيلة الضربة القاضية بعملاقين من فئة 5$ + دعم ذكي = 15$!`,
  };
}

export function buildProgressiveCluesForAnime(
  anime: AnimeItem
): [string, string, string, string, string] {
  const year = anime.startDate?.year;
  const fmt = anime.format === 'MOVIE' ? 'فيلم أنمي' : anime.format === 'OVA' ? 'أوفا (OVA)' : 'مسلسل تلفزيوني';
  const epCount = anime.episodes ? `${anime.episodes} حلقة` : 'موسم مستمر';
  const rawScore = anime.crossSource?.unifiedScore ?? anime.score ?? 0;
  const normScore = rawScore > 10 ? rawScore / 10 : rawScore;
  const scoreTier =
    normScore >= 8.5
      ? 'تقييمه الجماهيري مرتفع (+8.5)'
      : normScore >= 7.5
        ? 'تقييمه فوق 7.5 من النقاد'
        : 'عمل موسمي معروف لدى المتابعين';
  const genresAr =
    (anime.genres || []).slice(0, 3).map((g) => translateGenre(g)).join(' · ') ||
    'أكشن · دراما';
  const studio = anime.studios?.[0]?.trim() || 'استوديو ياباني بارز';
  const enTitle = (anime.title.english || anime.title.romaji || '').trim();
  const initialHint = enTitle
    ? `اسمه الإنجليزي يبدأ بحرف "${enTitle.charAt(0).toUpperCase()}" (${enTitle.length} حرفاً تقريباً).`
    : 'عمل حقق ضجة واسعة في موسمه.';

  const clue1 = year ? `صدر لأول مرة عام ${year} كـ ${fmt}.` : `ينتمي إلى فئة ${fmt}.`;
  const clue2 = `يتألف من ${epCount} و${scoreTier}.`;
  const clue3 = `التصنيفات الأساسية للعمل: ${genresAr}.`;
  const clue4 = `من إنتاج استوديو التحريك: ${studio}.`;
  const clue5 = initialHint;

  return [clue1, clue2, clue3, clue4, clue5];
}

