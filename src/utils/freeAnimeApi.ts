import type { AnimeItem } from '../types/anime';
import { getDisplayTitle, normalizeSearchText } from './animeFilter';

export interface UnifiedAnimeSearchResult {
  id: number;
  idMal: number | null;
  titlePrimary: string;
  titleEnglish: string;
  titleRomaji: string;
  coverImage: string;
  bannerImage: string;
  format: string;
  episodes: number | null;
  year: number | null;
  studio: string;
  anilistScore: number | null;
  anilistPopularity: number | null;
  malScore: number | null;
  malScoredBy: number | null;
  malRank: number | null;
  source: 'internal' | 'anilist';
  rawInternal?: AnimeItem;
}

export interface UnifiedFreeRatingsResult {
  title: string;
  year: number | null;
  anilist: {
    score: number | null;
    popularity: number | null;
    votesFormatted: string;
  };
  mal: {
    malId: number | null;
    score: number | null;
    scoredBy: number | null;
    rank: number | null;
    votesFormatted: string;
    url: string | null;
  };
  imdb: {
    found: boolean;
    imdbId: string | null;
    rating: number | null;
    votesCount: number | null;
    votesFormatted: string;
    imdbUrl: string | null;
  };
}

export function formatVotesCompactAr(count: number | null | undefined): string {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return '';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M تقييم`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}K تقييم`;
  return `${count} تقييم`;
}

function internalToSearchResult(anime: AnimeItem): UnifiedAnimeSearchResult {
  const titles = getDisplayTitle(anime);
  const rawAl = anime.crossSource?.anilistScore ?? anime.score ?? null;
  const alScore =
    typeof rawAl === 'number' && rawAl > 0
      ? rawAl > 10
        ? Math.round((rawAl / 10) * 10) / 10
        : Math.round(rawAl * 10) / 10
      : null;
  return {
    id: anime.id,
    idMal: anime.malId ?? null,
    titlePrimary: titles.primary,
    titleEnglish: anime.title.english || anime.title.romaji || '',
    titleRomaji: anime.title.romaji || '',
    coverImage: anime.coverImage || '',
    bannerImage: anime.bannerImage || '',
    format: anime.format || 'TV',
    episodes: anime.episodes ?? null,
    year: anime.startDate.year || anime.seasonYear || null,
    studio: anime.studios[0] || '',
    anilistScore: alScore,
    anilistPopularity: anime.crossSource?.anilistPopularity ?? anime.popularity ?? null,
    malScore: anime.crossSource?.malScore ?? null,
    malScoredBy: anime.crossSource?.malScoredBy ?? null,
    malRank: anime.crossSource?.malRank ?? null,
    source: 'internal',
    rawInternal: anime,
  };
}

export function searchInternalCatalog(
  query: string,
  catalog: AnimeItem[],
  limit = 10
): UnifiedAnimeSearchResult[] {
  const q = normalizeSearchText(query);
  if (!q) return catalog.slice(0, limit).map(internalToSearchResult);
  return catalog
    .filter((item) => {
      const hay = normalizeSearchText(
        `${item.arabicTitle || ''} ${item.title.english || ''} ${item.title.romaji || ''} ${item.studios.join(' ')}`
      );
      return hay.includes(q);
    })
    .slice(0, limit)
    .map(internalToSearchResult);
}

async function searchAniListDirect(query: string, limit = 12): Promise<UnifiedAnimeSearchResult[]> {
  const gql = `
    query ($search: String, $perPage: Int) {
      Page(page: 1, perPage: $perPage) {
        media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
          id
          idMal
          title { romaji english native }
          coverImage { extraLarge large }
          bannerImage
          format
          episodes
          seasonYear
          startDate { year }
          studios(isMain: true) { nodes { name } }
          averageScore
          popularity
        }
      }
    }
  `;
  const resp = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: gql, variables: { search: query, perPage: limit } }),
  });
  if (!resp.ok) return [];
  const json = (await resp.json()) as {
    data?: {
      Page?: {
        media?: Array<{
          id: number;
          idMal?: number | null;
          title?: { romaji?: string | null; english?: string | null };
          coverImage?: { extraLarge?: string | null; large?: string | null };
          bannerImage?: string | null;
          format?: string | null;
          episodes?: number | null;
          seasonYear?: number | null;
          startDate?: { year?: number | null };
          studios?: { nodes?: Array<{ name?: string | null }> };
          averageScore?: number | null;
          popularity?: number | null;
        }>;
      };
    };
  };
  return (json.data?.Page?.media || []).map((m) => {
    const eng = m.title?.english || '';
    const rom = m.title?.romaji || '';
    return {
      id: m.id,
      idMal: m.idMal ?? null,
      titlePrimary: eng || rom || `Anime #${m.id}`,
      titleEnglish: eng || rom,
      titleRomaji: rom,
      coverImage: m.coverImage?.extraLarge || m.coverImage?.large || '',
      bannerImage: m.bannerImage || '',
      format: m.format || 'TV',
      episodes: m.episodes ?? null,
      year: m.startDate?.year || m.seasonYear || null,
      studio: m.studios?.nodes?.[0]?.name || '',
      anilistScore:
        typeof m.averageScore === 'number' && m.averageScore > 0
          ? Math.round((m.averageScore / 10) * 10) / 10
          : null,
      anilistPopularity: m.popularity ?? null,
      malScore: null,
      malScoredBy: null,
      malRank: null,
      source: 'anilist',
    };
  });
}

/**
 * Combined search: returns matching internal catalog anime first,
 * followed by deduplicated live results from the free AniList GraphQL API.
 */
export async function searchAnimeUnified(
  query: string,
  internalCatalog: AnimeItem[],
  options?: { scope?: 'both' | 'internal' | 'anilist'; limit?: number }
): Promise<UnifiedAnimeSearchResult[]> {
  const scope = options?.scope ?? 'both';
  const limit = options?.limit ?? 12;
  const trimmed = query.trim();

  const internalMatches =
    scope === 'anilist' ? [] : searchInternalCatalog(trimmed, internalCatalog, limit);

  if (scope === 'internal' || trimmed.length < 2) {
    return internalMatches;
  }

  let remoteMatches: UnifiedAnimeSearchResult[] = [];
  try {
    const resp = await fetch(
      `./api/anime-search?q=${encodeURIComponent(trimmed)}&limit=${limit}`
    );
    if (resp.ok) {
      const json = (await resp.json()) as {
        items?: Array<{
          id: number;
          idMal?: number | null;
          titleEnglish?: string;
          titleRomaji?: string;
          coverImage?: string;
          bannerImage?: string;
          format?: string;
          episodes?: number | null;
          year?: number | null;
          studio?: string;
          anilistScore?: number | null;
          anilistPopularity?: number | null;
        }>;
      };
      if (Array.isArray(json.items)) {
        remoteMatches = json.items.map((m) => ({
          id: m.id,
          idMal: m.idMal ?? null,
          titlePrimary: m.titleEnglish || m.titleRomaji || `Anime #${m.id}`,
          titleEnglish: m.titleEnglish || m.titleRomaji || '',
          titleRomaji: m.titleRomaji || '',
          coverImage: m.coverImage || '',
          bannerImage: m.bannerImage || '',
          format: m.format || 'TV',
          episodes: m.episodes ?? null,
          year: m.year ?? null,
          studio: m.studio || '',
          anilistScore: m.anilistScore ?? null,
          anilistPopularity: m.anilistPopularity ?? null,
          malScore: null,
          malScoredBy: null,
          malRank: null,
          source: 'anilist',
        }));
      }
    } else {
      remoteMatches = await searchAniListDirect(trimmed, limit);
    }
  } catch {
    // Static host (e.g. GitHub Pages) fallback: call AniList GraphQL directly (CORS enabled)
    try {
      remoteMatches = await searchAniListDirect(trimmed, limit);
    } catch {
      remoteMatches = [];
    }
  }

  // Deduplicate keeping internal Arabic metadata when present
  const seenIds = new Set(internalMatches.map((i) => i.id));
  const merged = [...internalMatches];
  for (const r of remoteMatches) {
    if (!seenIds.has(r.id)) {
      seenIds.add(r.id);
      merged.push(r);
    }
  }
  return merged.slice(0, limit + 4);
}

/**
 * Fetches live ratings from FREE public APIs:
 *   - Server path: /api/anime-ratings (AniList + Jikan v4 MAL + Cinemeta/IMDb)
 *   - Browser fallback (static host): direct AniList GraphQL + direct Jikan v4 API
 */
export async function fetchFreeAnimeRatings(params: {
  anilistId?: number | null;
  malId?: number | null;
  title?: string;
  year?: string | number | null;
}): Promise<UnifiedFreeRatingsResult> {
  const qs = new URLSearchParams();
  if (params.anilistId && params.anilistId > 0) qs.set('anilistId', String(params.anilistId));
  if (params.malId && params.malId > 0) qs.set('malId', String(params.malId));
  if (params.title?.trim()) qs.set('title', params.title.trim());
  if (params.year) qs.set('year', String(params.year).trim());

  try {
    const resp = await fetch(`./api/anime-ratings?${qs.toString()}`);
    if (resp.ok) {
      return (await resp.json()) as UnifiedFreeRatingsResult;
    }
  } catch {
    // fall through to direct browser APIs
  }

  // Direct CORS-enabled browser fallback (AniList GraphQL + Jikan v4 MAL)
  let resolvedMalId: number | null = params.malId ?? null;
  let resolvedTitle = (params.title || '').trim();
  const resolvedYear = params.year ? Number(params.year) || null : null;

  const result: UnifiedFreeRatingsResult = {
    title: resolvedTitle,
    year: resolvedYear,
    anilist: { score: null, popularity: null, votesFormatted: '' },
    mal: { malId: resolvedMalId, score: null, scoredBy: null, rank: null, votesFormatted: '', url: null },
    imdb: { found: false, imdbId: null, rating: null, votesCount: null, votesFormatted: '', imdbUrl: null },
  };

  try {
    const query = params.anilistId
      ? `query ($id: Int) { Media(id: $id, type: ANIME) { id idMal averageScore popularity title { english romaji } } }`
      : `query ($search: String) { Media(search: $search, type: ANIME) { id idMal averageScore popularity title { english romaji } } }`;
    const variables = params.anilistId ? { id: params.anilistId } : { search: resolvedTitle };
    const alRes = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (alRes.ok) {
      const json = (await alRes.json()) as {
        data?: {
          Media?: {
            idMal?: number | null;
            averageScore?: number | null;
            popularity?: number | null;
            title?: { english?: string | null; romaji?: string | null };
          };
        };
      };
      const m = json.data?.Media;
      if (m) {
        if (typeof m.averageScore === 'number' && m.averageScore > 0) {
          result.anilist.score = Math.round((m.averageScore / 10) * 10) / 10;
        }
        if (typeof m.popularity === 'number' && m.popularity > 0) {
          result.anilist.popularity = m.popularity;
          result.anilist.votesFormatted = formatVotesCompactAr(m.popularity);
        }
        if (!resolvedMalId && m.idMal) resolvedMalId = m.idMal;
        if (!resolvedTitle) resolvedTitle = m.title?.english || m.title?.romaji || '';
      }
    }
  } catch {
    // ignore
  }

  try {
    const jikanUrl = resolvedMalId
      ? `https://api.jikan.moe/v4/anime/${resolvedMalId}`
      : `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(resolvedTitle)}&limit=1&sfw=true`;
    const jRes = await fetch(jikanUrl);
    if (jRes.ok) {
      const jJson = (await jRes.json()) as { data?: any };
      const entry = Array.isArray(jJson.data) ? jJson.data[0] : jJson.data;
      if (entry) {
        const s = Number(entry.score);
        const sb = Number(entry.scored_by);
        const rk = Number(entry.rank);
        result.mal = {
          malId: Number(entry.mal_id) || resolvedMalId,
          score: Number.isFinite(s) && s > 0 ? Math.round(s * 100) / 100 : null,
          scoredBy: Number.isFinite(sb) && sb > 0 ? Math.round(sb) : null,
          rank: Number.isFinite(rk) && rk > 0 ? Math.round(rk) : null,
          votesFormatted: formatVotesCompactAr(sb),
          url: typeof entry.url === 'string' ? entry.url : null,
        };
      }
    }
  } catch {
    // ignore
  }

  return result;
}
