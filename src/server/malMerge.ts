import type {
  AnimeItem,
  DatePrecision,
  ExternalLinkItem,
  SeasonName,
  SourcePlatformRatings,
  WeekdayKey,
} from '../types/anime';
import { deriveWeekday, getDatePrecision } from '../utils/season';
import { sanitizeExternalLinkUrl, sanitizeMediaUrl } from '../utils/urlSanitize';
import { getMalCache, saveMalCache } from './db';

const JIKAN_BASE = 'https://api.jikan.moe/v4';
const MAL_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface JikanAnimeRaw {
  mal_id: number;
  url?: string | null;
  images?: {
    webp?: { large_image_url?: string | null; image_url?: string | null };
    jpg?: { large_image_url?: string | null; image_url?: string | null };
  };
  title?: string | null;
  title_english?: string | null;
  title_japanese?: string | null;
  titles?: Array<{ type?: string; title?: string }>;
  type?: string | null;
  source?: string | null;
  episodes?: number | null;
  status?: string | null;
  aired?: {
    prop?: {
      from?: { day?: number | null; month?: number | null; year?: number | null };
    };
  };
  duration?: string | null;
  rating?: string | null;
  score?: number | null;
  scored_by?: number | null;
  rank?: number | null;
  popularity?: number | null;
  members?: number | null;
  favorites?: number | null;
  synopsis?: string | null;
  season?: string | null;
  year?: number | null;
  broadcast?: {
    day?: string | null;
    time?: string | null;
    string?: string | null;
  } | null;
  studios?: Array<{ name?: string }>;
  genres?: Array<{ name?: string }>;
  themes?: Array<{ name?: string }>;
  demographics?: Array<{ name?: string }>;
  external?: Array<{ name?: string; url?: string }>;
  streaming?: Array<{ name?: string; url?: string }>;
}

const MAL_SOURCE_MAP: Record<string, string> = {
  manga: 'MANGA',
  'web manga': 'MANGA',
  '4-koma manga': 'MANGA',
  'light novel': 'LIGHT_NOVEL',
  novel: 'LIGHT_NOVEL',
  'web novel': 'WEB_NOVEL',
  'visual novel': 'VISUAL_NOVEL',
  game: 'VIDEO_GAME',
  original: 'ORIGINAL',
  other: 'OTHER',
};

const MAL_DAY_MAP: Record<string, WeekdayKey> = {
  saturdays: 'saturday',
  saturday: 'saturday',
  sundays: 'sunday',
  sunday: 'sunday',
  mondays: 'monday',
  monday: 'monday',
  tuesdays: 'tuesday',
  tuesday: 'tuesday',
  wednesdays: 'wednesday',
  wednesday: 'wednesday',
  thursdays: 'thursday',
  thursday: 'thursday',
  fridays: 'friday',
  friday: 'friday',
};

const PRECISION_RANK: Record<DatePrecision, number> = {
  tba: 0,
  year: 1,
  month: 2,
  exact: 3,
};

export function normalizeAnimeTitle(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[:\-–—_.,!?;:/\\()[\]{}"~+*]+/g, ' ')
    .replace(/\b(\d+)(?:st|nd|rd|th)\s+season\b/g, 'season $1')
    .replace(/\bpart\s+(\d+)\b/g, 'part $1')
    .replace(/\s+/g, ' ')
    .trim();
}

function getBigrams(str: string): Map<string, number> {
  const map = new Map<string, number>();
  if (str.length < 2) {
    if (str) map.set(str, 1);
    return map;
  }
  for (let i = 0; i < str.length - 1; i++) {
    const bg = str.slice(i, i + 2);
    map.set(bg, (map.get(bg) ?? 0) + 1);
  }
  return map;
}

export function computeTitleSimilarity(rawA: string, rawB: string): number {
  const a = normalizeAnimeTitle(rawA);
  const b = normalizeAnimeTitle(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;

  // Bigram Dice coefficient
  const bgA = getBigrams(a);
  const bgB = getBigrams(b);
  let totalA = 0;
  let totalB = 0;
  let intersection = 0;
  for (const count of bgA.values()) totalA += count;
  for (const count of bgB.values()) totalB += count;
  for (const [bg, countA] of bgA.entries()) {
    const countB = bgB.get(bg) ?? 0;
    if (countB > 0) intersection += Math.min(countA, countB);
  }
  const dice = totalA + totalB > 0 ? (2 * intersection) / (totalA + totalB) : 0;

  // Token Jaccard overlap
  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  let tokenMatch = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) tokenMatch++;
  }
  const unionSize = tokensA.size + tokensB.size - tokenMatch;
  const jaccard = unionSize > 0 ? tokenMatch / unionSize : 0;

  return dice * 0.65 + jaccard * 0.35;
}

function getFormatFamily(format: string | null | undefined): 'series' | 'movie' | 'ova' | 'other' {
  const f = (format || '').trim().toUpperCase();
  if (f === 'TV' || f === 'TV_SHORT' || f === 'ONA') return 'series';
  if (f === 'MOVIE') return 'movie';
  if (f === 'OVA' || f === 'SPECIAL') return 'ova';
  return 'other';
}

function extractMalTitles(mal: JikanAnimeRaw): string[] {
  const set = new Set<string>();
  if (mal.title) set.add(mal.title);
  if (mal.title_english) set.add(mal.title_english);
  if (mal.title_japanese) set.add(mal.title_japanese);
  if (Array.isArray(mal.titles)) {
    for (const t of mal.titles) {
      if (t?.title) set.add(t.title);
    }
  }
  return Array.from(set);
}

function extractAniListTitles(item: AnimeItem): string[] {
  const set = new Set<string>();
  if (item.title.romaji) set.add(item.title.romaji);
  if (item.title.english) set.add(item.title.english);
  if (item.title.native) set.add(item.title.native);
  return Array.from(set);
}

export function matchAniListToMal(
  item: AnimeItem,
  candidates: JikanAnimeRaw[]
): {
  mal: JikanAnimeRaw;
  method: 'id_mal' | 'title_exact' | 'title_fuzzy';
  confidence: number;
} | null {
  if (!candidates.length) return null;

  // Stage 1: Deterministic idMal link
  if (item.malId && Number.isInteger(item.malId) && item.malId > 0) {
    const exactIdMatch = candidates.find((c) => c.mal_id === item.malId);
    if (exactIdMatch) {
      return { mal: exactIdMatch, method: 'id_mal', confidence: 100 };
    }
  }

  const alTitles = extractAniListTitles(item);
  const alNormSet = new Set(alTitles.map(normalizeAnimeTitle).filter(Boolean));
  const alFamily = getFormatFamily(item.format);
  const alStudios = new Set(item.studios.map((s) => s.trim().toLowerCase()).filter(Boolean));

  let bestCandidate: JikanAnimeRaw | null = null;
  let bestScore = 0;
  let bestExact = false;

  for (const cand of candidates) {
    const malTitles = extractMalTitles(cand);
    const malNorms = malTitles.map(normalizeAnimeTitle).filter(Boolean);

    let titleSim = 0;
    let isExactTitle = false;
    for (const alN of alNormSet) {
      for (const malN of malNorms) {
        if (alN === malN) {
          titleSim = 1;
          isExactTitle = true;
          break;
        }
      }
      if (isExactTitle) break;
    }

    if (!isExactTitle) {
      for (const alT of alTitles) {
        for (const malT of malTitles) {
          const s = computeTitleSimilarity(alT, malT);
          if (s > titleSim) titleSim = s;
        }
      }
    }

    if (titleSim < 0.6) continue;

    // Format family check
    const malFamily = getFormatFamily(cand.type);
    let score = titleSim;
    if (alFamily !== 'other' && malFamily !== 'other') {
      if (alFamily === malFamily) score += 0.05;
      else score -= 0.25;
    }

    // Release year compatibility
    const malYear = cand.year ?? cand.aired?.prop?.from?.year ?? null;
    if (malYear && item.seasonYear) {
      const diff = Math.abs(malYear - item.seasonYear);
      if (diff === 0) score += 0.08;
      else if (diff === 1) score += 0.02;
      else score -= 0.35;
    }

    // Studio confirmation bonus
    const candStudios = (cand.studios ?? [])
      .map((s) => (s.name || '').trim().toLowerCase())
      .filter(Boolean);
    if (alStudios.size > 0 && candStudios.some((s) => alStudios.has(s))) {
      score += 0.1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestCandidate = cand;
      bestExact = isExactTitle;
    }
  }

  if (!bestCandidate) return null;
  const confidence = Math.min(99, Math.max(0, Math.round(bestScore * 100)));
  if (confidence < 78) return null;

  return {
    mal: bestCandidate,
    method: bestExact && confidence >= 92 ? 'title_exact' : 'title_fuzzy',
    confidence,
  };
}

export function computeUnifiedScore(
  anilistScore: number | null | undefined,
  malScore: number | null | undefined,
  malScoredBy: number | null | undefined
): number | null {
  const validAl = typeof anilistScore === 'number' && anilistScore > 0 ? anilistScore : null;
  const validMal100 =
    typeof malScore === 'number' && malScore > 0 ? Math.round(malScore * 10) : null;

  if (validAl !== null && validMal100 !== null) {
    const voters = typeof malScoredBy === 'number' && malScoredBy > 0 ? malScoredBy : 1000;
    const malWeight = Math.min(0.65, Math.max(0.35, Math.log10(voters + 10) / 7));
    return Math.round(validAl * (1 - malWeight) + validMal100 * malWeight);
  }
  return validAl ?? validMal100 ?? null;
}

function cleanMalSynopsis(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/\[Written by MAL Rewrite\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned || null;
}

function mapMalSource(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  return MAL_SOURCE_MAP[key] ?? raw.trim().toUpperCase().replace(/\s+/g, '_');
}

function mergeDedupLinks(
  animeId: number,
  existingLinks: ExternalLinkItem[] | undefined,
  mal: JikanAnimeRaw
): { links: ExternalLinkItem[]; addedAny: boolean } {
  const seenUrls = new Set<string>();
  const result: ExternalLinkItem[] = [];
  let addedAny = false;

  const pushSafe = (label: string, rawUrl: string | null | undefined, isFromMal = false) => {
    const safeUrl = sanitizeExternalLinkUrl(rawUrl, 500);
    if (!safeUrl) return;
    const norm = safeUrl.replace(/\/+$/, '').toLowerCase();
    if (seenUrls.has(norm)) return;
    seenUrls.add(norm);
    result.push({ label: label.trim().slice(0, 50) || 'رابط', url: safeUrl });
    if (isFromMal) addedAny = true;
  };

  for (const link of existingLinks ?? []) {
    pushSafe(link.label, link.url, false);
  }

  pushSafe('AniList', `https://anilist.co/anime/${animeId}`, false);
  if (mal.mal_id > 0) {
    pushSafe('MyAnimeList', mal.url || `https://myanimelist.net/anime/${mal.mal_id}`, true);
  }
  for (const ext of mal.external ?? []) {
    if (ext?.name && ext?.url) pushSafe(ext.name, ext.url, true);
  }
  for (const stream of (mal.streaming ?? []).slice(0, 4)) {
    if (stream?.name && stream?.url) pushSafe(stream.name, stream.url, true);
  }

  return { links: result.slice(0, 15), addedAny };
}

export function buildBaseCrossSource(item: AnimeItem): SourcePlatformRatings {
  const alScore = typeof item.score === 'number' && item.score > 0 ? item.score : null;
  const alPop = typeof item.popularity === 'number' ? item.popularity : 0;
  return {
    anilistScore: alScore,
    anilistPopularity: alPop,
    malId: item.malId ?? null,
    malUrl: item.malId ? `https://myanimelist.net/anime/${item.malId}` : null,
    malScore: null,
    malScoredBy: null,
    malRank: null,
    malMembers: null,
    malFavorites: null,
    unifiedScore: alScore,
    unifiedPopularity: alPop,
    matchMethod: 'anilist_only',
    matchConfidence: item.malId ? 100 : 0,
    mergedFields: [],
    lastSyncedAt: null,
  };
}

export function reconcileAniListAndMal(
  item: AnimeItem,
  mal: JikanAnimeRaw,
  matchInfo: { method: 'id_mal' | 'title_exact' | 'title_fuzzy'; confidence: number }
): AnimeItem {
  const mergedFields: string[] = [];

  // 1. Episodes reconciliation
  let episodes = item.episodes;
  let episodesEstimated = item.episodesEstimated;
  if (episodes === null && typeof mal.episodes === 'number' && mal.episodes > 0) {
    episodes = mal.episodes;
    episodesEstimated = false;
    mergedFields.push('episodes');
  }

  // 2. Studios gap-fill
  let studios = item.studios;
  if (studios.length === 0 && Array.isArray(mal.studios)) {
    const malStudios = mal.studios.map((s) => (s.name || '').trim()).filter(Boolean);
    if (malStudios.length > 0) {
      studios = malStudios;
      mergedFields.push('studios');
    }
  }

  // 3. Genres deduplicated merge
  const existingGenreKeys = new Set(item.genres.map((g) => g.toLowerCase()));
  const genres = [...item.genres];
  for (const gObj of [...(mal.genres ?? []), ...(mal.themes ?? [])]) {
    const name = gObj?.name?.trim();
    if (name && !existingGenreKeys.has(name.toLowerCase())) {
      existingGenreKeys.add(name.toLowerCase());
      genres.push(name);
    }
  }
  if (genres.length > item.genres.length) {
    mergedFields.push('genres');
  }

  // 4. Start date & precision upgrade (MAL wins only if strictly more precise)
  let startDate = item.startDate;
  let datePrecision = item.datePrecision;
  let weekday = item.weekday;
  const malFrom = mal.aired?.prop?.from;
  if (malFrom && (malFrom.year || malFrom.month || malFrom.day)) {
    const malDate = {
      year: malFrom.year ?? null,
      month: malFrom.month ?? null,
      day: malFrom.day ?? null,
    };
    const malPrecision = getDatePrecision(malDate);
    if (PRECISION_RANK[malPrecision] > PRECISION_RANK[datePrecision]) {
      startDate = malDate;
      datePrecision = malPrecision;
      weekday = deriveWeekday(startDate, item.nextAiringAt);
      mergedFields.push('startDate');
    }
  }

  // 5. Broadcast weekday fallback from MAL
  if (weekday === 'tba' && mal.broadcast?.day) {
    const mappedDay = MAL_DAY_MAP[mal.broadcast.day.trim().toLowerCase()];
    if (mappedDay) {
      weekday = mappedDay;
      mergedFields.push('weekday');
    }
  }

  // 6. Synopsis fallback
  let description = item.description;
  if (!description || !description.trim()) {
    const malSynopsis = cleanMalSynopsis(mal.synopsis);
    if (malSynopsis) {
      description = malSynopsis;
      mergedFields.push('description');
    }
  }

  // 7. Cover image fallback (only if AniList cover missing)
  let coverImage = item.coverImage;
  if (!coverImage) {
    const malCover = sanitizeMediaUrl(
      mal.images?.webp?.large_image_url ||
        mal.images?.jpg?.large_image_url ||
        mal.images?.webp?.image_url ||
        mal.images?.jpg?.image_url,
      1000
    );
    if (malCover) {
      coverImage = malCover;
      mergedFields.push('coverImage');
    }
  }

  // 8. Source material fallback
  const sourceMaterial = item.sourceMaterial || mapMalSource(mal.source);

  // 9. External links merge
  const { links: externalLinks, addedAny: linksMerged } = mergeDedupLinks(
    item.id,
    item.externalLinks,
    mal
  );
  if (linksMerged) mergedFields.push('externalLinks');

  // 10. Unified ratings & popularity
  const alScore =
    item.crossSource?.anilistScore ??
    (typeof item.score === 'number' && item.score > 0 ? item.score : null);
  const alPop = item.crossSource?.anilistPopularity ?? item.popularity;
  const malScore = typeof mal.score === 'number' && mal.score > 0 ? mal.score : null;
  const malScoredBy = typeof mal.scored_by === 'number' && mal.scored_by > 0 ? mal.scored_by : null;
  const malMembers = typeof mal.members === 'number' && mal.members > 0 ? mal.members : null;
  const unifiedScore = computeUnifiedScore(alScore, malScore, malScoredBy);
  const unifiedPopularity = Math.round(alPop + (malMembers ? malMembers * 0.45 : 0));

  const malUrl =
    sanitizeExternalLinkUrl(mal.url || `https://myanimelist.net/anime/${mal.mal_id}`, 300) ??
    `https://myanimelist.net/anime/${mal.mal_id}`;

  const crossSource: SourcePlatformRatings = {
    anilistScore: alScore,
    anilistPopularity: alPop,
    malId: mal.mal_id,
    malUrl,
    malScore,
    malScoredBy,
    malRank: typeof mal.rank === 'number' && mal.rank > 0 ? mal.rank : null,
    malMembers,
    malFavorites: typeof mal.favorites === 'number' && mal.favorites > 0 ? mal.favorites : null,
    malBroadcast: mal.broadcast?.string || null,
    malDuration: mal.duration || null,
    malRating: mal.rating || null,
    unifiedScore,
    unifiedPopularity,
    matchMethod: matchInfo.method,
    matchConfidence: matchInfo.confidence,
    mergedFields,
    lastSyncedAt: new Date().toISOString(),
  };

  return {
    ...item,
    malId: mal.mal_id,
    description,
    coverImage,
    studios,
    genres,
    episodes,
    episodesEstimated,
    startDate,
    datePrecision,
    weekday,
    sourceMaterial,
    externalLinks,
    score: unifiedScore ?? item.score ?? null,
    crossSource,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJikanJson<T>(url: string, timeoutMs = 7000): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'OtakuFlQma/1.0',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchMalSeasonIndex(
  season: SeasonName,
  year: number,
  forceRefresh = false
): Promise<JikanAnimeRaw[]> {
  const cacheKey = `season:${year}_${season}`;
  const cached = getMalCache(cacheKey);
  if (!forceRefresh && cached) {
    const age = Date.now() - new Date(cached.fetchedAt).getTime();
    if (age < MAL_CACHE_TTL_MS) {
      try {
        const parsed = JSON.parse(cached.dataJson);
        if (Array.isArray(parsed)) return parsed as JikanAnimeRaw[];
      } catch {
        // Re-fetch on corrupt cache
      }
    }
  }

  const collected: JikanAnimeRaw[] = [];
  const seenMalIds = new Set<number>();
  const seasonLower = season.toLowerCase();

  for (let page = 1; page <= 2; page++) {
    const json = await fetchJikanJson<{
      data?: JikanAnimeRaw[];
      pagination?: { has_next_page?: boolean };
    }>(`${JIKAN_BASE}/seasons/${year}/${seasonLower}?limit=25&page=${page}&sfw=true`, 6500);

    if (!json?.data?.length) break;
    for (const entry of json.data) {
      if (!entry?.mal_id || seenMalIds.has(entry.mal_id)) continue;
      seenMalIds.add(entry.mal_id);
      collected.push(entry);
    }
    if (!json.pagination?.has_next_page) break;
    await sleep(380);
  }

  // Upcoming fallback if seasonal endpoint has sparse results
  if (collected.length < 8) {
    await sleep(380);
    const upcoming = await fetchJikanJson<{ data?: JikanAnimeRaw[] }>(
      `${JIKAN_BASE}/seasons/upcoming?limit=25&page=1&sfw=true`,
      6500
    );
    for (const entry of upcoming?.data ?? []) {
      if (!entry?.mal_id || seenMalIds.has(entry.mal_id)) continue;
      seenMalIds.add(entry.mal_id);
      collected.push(entry);
    }
  }

  if (collected.length > 0) {
    saveMalCache(cacheKey, JSON.stringify(collected), new Date().toISOString());
    for (const entry of collected) {
      saveMalCache(`anime:${entry.mal_id}`, JSON.stringify(entry), new Date().toISOString());
    }
    return collected;
  }

  if (cached) {
    try {
      const parsed = JSON.parse(cached.dataJson);
      if (Array.isArray(parsed)) return parsed as JikanAnimeRaw[];
    } catch {
      // Ignore
    }
  }
  return [];
}

export async function fetchMalAnimeDetail(
  item: AnimeItem,
  forceRefresh = false
): Promise<{ mal: JikanAnimeRaw; method: 'id_mal' | 'title_exact' | 'title_fuzzy'; confidence: number } | null> {
  // 1. Direct idMal lookup
  if (item.malId && Number.isInteger(item.malId) && item.malId > 0) {
    const cacheKey = `anime_full:${item.malId}`;
    const cached = getMalCache(cacheKey);
    if (!forceRefresh && cached) {
      const age = Date.now() - new Date(cached.fetchedAt).getTime();
      if (age < MAL_CACHE_TTL_MS) {
        try {
          return {
            mal: JSON.parse(cached.dataJson) as JikanAnimeRaw,
            method: 'id_mal',
            confidence: 100,
          };
        } catch {
          // Continue
        }
      }
    }

    const res = await fetchJikanJson<{ data?: JikanAnimeRaw }>(
      `${JIKAN_BASE}/anime/${item.malId}/full`,
      7500
    );
    if (res?.data?.mal_id) {
      saveMalCache(cacheKey, JSON.stringify(res.data), new Date().toISOString());
      saveMalCache(`anime:${res.data.mal_id}`, JSON.stringify(res.data), new Date().toISOString());
      return { mal: res.data, method: 'id_mal', confidence: 100 };
    }

    // Fallback to non-full cached seasonal record if /full failed
    const liteCached = getMalCache(`anime:${item.malId}`);
    if (liteCached) {
      try {
        return {
          mal: JSON.parse(liteCached.dataJson) as JikanAnimeRaw,
          method: 'id_mal',
          confidence: 100,
        };
      } catch {
        // Continue
      }
    }
  }

  // 2. Smart title search fallback via Jikan
  const queryTitle = (item.title.english || item.title.romaji || '').trim();
  if (!queryTitle) return null;

  const searchKey = `search_al:${item.id}`;
  const cachedSearch = getMalCache(searchKey);
  if (!forceRefresh && cachedSearch) {
    const age = Date.now() - new Date(cachedSearch.fetchedAt).getTime();
    if (age < MAL_CACHE_TTL_MS) {
      try {
        const mal = JSON.parse(cachedSearch.dataJson) as JikanAnimeRaw;
        return matchAniListToMal(item, [mal]) ?? { mal, method: 'title_fuzzy', confidence: 82 };
      } catch {
        // Continue
      }
    }
  }

  const searchRes = await fetchJikanJson<{ data?: JikanAnimeRaw[] }>(
    `${JIKAN_BASE}/anime?q=${encodeURIComponent(queryTitle)}&limit=6&sfw=true`,
    7500
  );
  const match = matchAniListToMal(item, searchRes?.data ?? []);
  if (!match) return null;

  saveMalCache(searchKey, JSON.stringify(match.mal), new Date().toISOString());
  saveMalCache(`anime:${match.mal.mal_id}`, JSON.stringify(match.mal), new Date().toISOString());
  return match;
}

export async function enrichSeasonItemsWithMal(
  items: AnimeItem[],
  season: SeasonName,
  year: number,
  forceRefresh = false
): Promise<{ items: AnimeItem[]; matchedCount: number }> {
  const candidates = await fetchMalSeasonIndex(season, year, forceRefresh);
  const byMalId = new Map<number, JikanAnimeRaw>();
  for (const c of candidates) {
    if (c.mal_id) byMalId.set(c.mal_id, c);
  }

  let matchedCount = 0;
  const enriched = items.map((item) => {
    // Check seasonal index first
    let match = matchAniListToMal(item, candidates);

    // Check individual SQLite MAL cache if seasonal index missed this idMal
    if (!match && item.malId) {
      const cachedFull =
        getMalCache(`anime_full:${item.malId}`) ?? getMalCache(`anime:${item.malId}`);
      if (cachedFull) {
        try {
          const parsed = JSON.parse(cachedFull.dataJson) as JikanAnimeRaw;
          if (parsed?.mal_id) {
            match = { mal: parsed, method: 'id_mal', confidence: 100 };
          }
        } catch {
          // Ignore
        }
      }
    }

    if (match) {
      matchedCount++;
      return reconcileAniListAndMal(item, match.mal, {
        method: match.method,
        confidence: match.confidence,
      });
    }

    return {
      ...item,
      crossSource: item.crossSource ?? buildBaseCrossSource(item),
    };
  });

  return { items: enriched, matchedCount };
}
