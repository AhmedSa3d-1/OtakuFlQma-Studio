import type {
  AnimeCategory,
  AnimeItem,
  ContentReviewStatus,
  DatePrecision,
  SeasonName,
  WeekdayKey,
} from '../types/anime';
import {
  classifyAnimeCategory,
  deriveWeekday,
  getDatePrecision,
  parseSeasonKey,
} from '../utils/season';
import { sanitizeExternalLinkUrl } from '../utils/urlSanitize';
import {
  getAnimeRecordsForSeason,
  getOverridesForSeason,
  getSeasonCache,
  saveSeasonCache,
  storedRowToAnimeItem,
} from './db';
import {
  buildBaseCrossSource,
  enrichSeasonItemsWithMal,
  fetchMalAnimeDetail,
  reconcileAniListAndMal,
} from './malMerge';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

interface AniListMediaRaw {
  id: number;
  idMal?: number | null;
  title: {
    romaji: string;
    english: string | null;
    native: string | null;
  };
  description: string | null;
  format: string | null;
  genres: string[];
  startDate: {
    year: number | null;
    month: number | null;
    day: number | null;
  };
  episodes: number | null;
  season: SeasonName;
  seasonYear: number;
  status: string | null;
  source?: string | null;
  averageScore?: number | null;
  siteUrl?: string | null;
  externalLinks?: Array<{
    url?: string | null;
    site?: string | null;
    type?: string | null;
  }>;
  isAdult: boolean;
  popularity: number | null;
  studios: {
    nodes: Array<{ name: string }>;
  };
  coverImage: {
    extraLarge: string | null;
    large: string | null;
  };
  bannerImage: string | null;
  nextAiringEpisode: {
    airingAt: number;
    episode: number;
  } | null;
  relations: {
    edges: Array<{
      relationType: string;
      node: { id: number; type: string } | null;
    }>;
  };
}

const SEASON_QUERY = `
query ($page: Int!, $perPage: Int!, $season: MediaSeason!, $seasonYear: Int!) {
  Page(page: page, perPage: $perPage) {
    pageInfo {
      hasNextPage
      currentPage
    }
    media(
      season: $season
      seasonYear: $seasonYear
      type: ANIME
      isAdult: false
      sort: [POPULARITY_DESC, ID]
    ) {
      id
      idMal
      title {
        romaji
        english
        native
      }
      description(asHtml: false)
      format
      genres
      startDate {
        year
        month
        day
      }
      episodes
      season
      seasonYear
      status
      source
      averageScore
      siteUrl
      externalLinks {
        url
        site
        type
      }
      isAdult
      popularity
      studios(isMain: true) {
        nodes {
          name
        }
      }
      coverImage {
        extraLarge
        large
      }
      bannerImage
      nextAiringEpisode {
        airingAt
        episode
      }
      relations {
        edges {
          relationType
          node {
            id
            type
          }
        }
      }
    }
  }
}
`.replace('page: page', 'page: $page');

function cleanDescription(desc: string | null): string | null {
  if (!desc) return null;
  return desc
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeMedia(raw: AniListMediaRaw, season: SeasonName, year: number): AnimeItem {
  const relationTypes = (raw.relations?.edges ?? [])
    .filter((edge) => edge.node?.type === 'ANIME')
    .map((edge) => edge.relationType);

  const startDate = {
    year: raw.startDate?.year ?? null,
    month: raw.startDate?.month ?? null,
    day: raw.startDate?.day ?? null,
  };
  const datePrecision = getDatePrecision(startDate);
  const nextAiringAt = raw.nextAiringEpisode?.airingAt ?? null;
  const weekday = deriveWeekday(startDate, nextAiringAt);

  const sanitizedLinks = (raw.externalLinks ?? [])
    .map((ext) => {
      const safeUrl = sanitizeExternalLinkUrl(ext?.url, 500);
      if (!safeUrl || !ext?.site) return null;
      return { label: ext.site.trim().slice(0, 50), url: safeUrl };
    })
    .filter((x): x is { label: string; url: string } => Boolean(x))
    .slice(0, 10);

  const baseItem: AnimeItem = {
    id: raw.id,
    malId: raw.idMal ?? null,
    title: {
      romaji: raw.title.romaji || raw.title.english || 'Untitled Anime',
      english: raw.title.english ?? null,
      native: raw.title.native ?? null,
    },
    arabicTitle: null,
    arabicSynopsis: null,
    description: cleanDescription(raw.description),
    format: raw.format ?? null,
    category: classifyAnimeCategory({
      format: raw.format ?? null,
      titleRomaji: raw.title.romaji || '',
      titleEnglish: raw.title.english ?? null,
      relationTypes,
    }),
    genres: Array.isArray(raw.genres) ? raw.genres : [],
    studios: (raw.studios?.nodes ?? []).map((n) => n.name).filter(Boolean),
    startDate,
    datePrecision,
    weekday,
    episodes: raw.episodes ?? null,
    episodesEstimated: raw.episodes === null,
    season: raw.season || season,
    seasonYear: raw.seasonYear || year,
    status: raw.status ?? null,
    coverImage: raw.coverImage?.extraLarge ?? raw.coverImage?.large ?? null,
    bannerImage: raw.bannerImage ?? null,
    popularity: raw.popularity ?? 0,
    nextAiringAt,
    hidden: false,
    pinned: false,
    broadcastOverride: null,
    sourceMaterial: raw.source ?? null,
    productionStatus: raw.status ?? null,
    officialSiteUrl: sanitizeExternalLinkUrl(raw.siteUrl, 500),
    externalLinks: sanitizedLinks,
    score: raw.averageScore ?? null,
    reviewStatus: 'published',
    dataSource: 'anilist',
    lastVerifiedAt: null,
    isCustom: false,
  };

  baseItem.crossSource = buildBaseCrossSource(baseItem);
  return baseItem;
}

async function fetchPageFromAniList(
  season: SeasonName,
  seasonYear: number,
  page: number
): Promise<{ media: AniListMediaRaw[]; hasNextPage: boolean }> {
  const res = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      query: SEASON_QUERY,
      variables: { page, perPage: 50, season, seasonYear },
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`AniList responded with status ${res.status}`);
  }

  const json = (await res.json()) as {
    data?: {
      Page?: {
        pageInfo?: { hasNextPage: boolean };
        media?: AniListMediaRaw[];
      };
    };
    errors?: Array<{ message: string }>;
  };

  if (json.errors?.length) {
    throw new Error(json.errors[0].message);
  }

  const pageData = json.data?.Page;
  return {
    media: pageData?.media ?? [],
    hasNextPage: Boolean(pageData?.pageInfo?.hasNextPage),
  };
}

async function fetchAllSeasonMedia(seasonKey: string): Promise<AnimeItem[]> {
  const { season, year } = parseSeasonKey(seasonKey);
  const seenIds = new Set<number>();
  const items: AnimeItem[] = [];

  for (let page = 1; page <= 3; page++) {
    const { media, hasNextPage } = await fetchPageFromAniList(season, year, page);
    for (const raw of media) {
      if (raw.isAdult) continue;
      if (raw.season !== season || raw.seasonYear !== year) continue;
      if (seenIds.has(raw.id)) continue;
      seenIds.add(raw.id);
      items.push(normalizeMedia(raw, season, year));
    }
    if (!hasNextPage) break;
  }

  try {
    const merged = await enrichSeasonItemsWithMal(items, season, year, false);
    return merged.items;
  } catch {
    return items;
  }
}

export function applyOverrides(items: AnimeItem[], seasonKey: string, includeHidden: boolean): AnimeItem[] {
  const { season, year } = parseSeasonKey(seasonKey);
  const overrides = getOverridesForSeason(seasonKey);
  const records = getAnimeRecordsForSeason(seasonKey);
  const seenIds = new Set<number>();
  const merged: AnimeItem[] = [];

  for (const item of items) {
    seenIds.add(item.id);
    const baseArabicTitle = item.arabicTitle ?? null;
    const baseArabicSynopsis = item.arabicSynopsis ?? null;
    const ov = overrides.get(item.id);
    const rec = records.get(item.id);

    if (rec?.is_deleted) {
      continue;
    }

    let nextItem: AnimeItem = {
      ...item,
      arabicTitle: ov?.arabicTitle ?? baseArabicTitle,
      arabicSynopsis: ov?.arabicSynopsis ?? baseArabicSynopsis,
      hidden: ov?.hidden ?? item.hidden,
      pinned: ov?.pinned ?? item.pinned,
      broadcastOverride: ov?.broadcastOverride ?? item.broadcastOverride,
      reviewStatus: item.reviewStatus ?? 'published',
      dataSource: item.dataSource ?? 'anilist',
      productionStatus: item.productionStatus ?? item.status ?? null,
    };

    if (rec) {
      const converted = storedRowToAnimeItem(rec, season, year);
      let cleared = new Set<string>();
      if (rec.cleared_fields_json) {
        try {
          const parsed = JSON.parse(rec.cleared_fields_json);
          if (Array.isArray(parsed)) {
            cleared = new Set(parsed.filter((v): v is string => typeof v === 'string'));
          }
        } catch {
          cleared = new Set();
        }
      }

      const startDate =
        rec.start_year !== null || rec.start_month !== null || rec.start_day !== null
          ? converted.startDate
          : nextItem.startDate;
      const datePrecision: DatePrecision =
        (rec.date_precision as DatePrecision) || getDatePrecision(startDate);
      const weekday: WeekdayKey =
        (rec.weekday as WeekdayKey) || nextItem.weekday;

      nextItem = {
        ...nextItem,
        title: {
          romaji: rec.title_romaji ?? nextItem.title.romaji,
          english: cleared.has('titleEnglish')
            ? null
            : rec.title_english !== null
              ? rec.title_english
              : nextItem.title.english,
          native: cleared.has('titleNative')
            ? null
            : rec.title_native !== null
              ? rec.title_native
              : nextItem.title.native,
        },
        arabicTitle: cleared.has('arabicTitle')
          ? null
          : rec.arabic_title !== null
            ? rec.arabic_title
            : nextItem.arabicTitle,
        arabicSynopsis: cleared.has('arabicSynopsis')
          ? null
          : rec.arabic_synopsis !== null
            ? rec.arabic_synopsis
            : nextItem.arabicSynopsis,
        description: cleared.has('description')
          ? null
          : rec.description !== null
            ? rec.description
            : nextItem.description,
        coverImage: cleared.has('coverImage')
          ? null
          : rec.cover_image !== null
            ? rec.cover_image
            : nextItem.coverImage,
        bannerImage: cleared.has('bannerImage')
          ? null
          : rec.banner_image !== null
            ? rec.banner_image
            : nextItem.bannerImage,
        format: rec.format ?? nextItem.format,
        category: (rec.category as AnimeCategory) || nextItem.category,
        genres: rec.genres_json !== null ? converted.genres : nextItem.genres,
        studios: rec.studios_json !== null ? converted.studios : nextItem.studios,
        startDate,
        datePrecision,
        weekday,
        episodes: cleared.has('episodes')
          ? null
          : rec.episodes !== null
            ? rec.episodes
            : nextItem.episodes,
        episodesEstimated:
          rec.episodes_estimated !== null
            ? Boolean(rec.episodes_estimated)
            : nextItem.episodesEstimated,
        sourceMaterial: rec.source_material ?? nextItem.sourceMaterial,
        productionStatus: rec.production_status ?? nextItem.productionStatus,
        status: rec.production_status ?? nextItem.status,
        popularity: rec.popularity ?? nextItem.popularity,
        score: cleared.has('score')
          ? null
          : rec.score !== null
            ? rec.score
            : nextItem.score,
        officialSiteUrl: cleared.has('officialSiteUrl')
          ? null
          : rec.official_site_url !== null
            ? rec.official_site_url
            : nextItem.officialSiteUrl,
        externalLinks:
          rec.external_links_json !== null ? converted.externalLinks : nextItem.externalLinks,
        broadcastOverride: cleared.has('broadcastOverride')
          ? null
          : rec.broadcast_override !== null
            ? rec.broadcast_override
            : nextItem.broadcastOverride,
        hidden: Boolean(rec.hidden),
        pinned: Boolean(rec.pinned),
        reviewStatus: (rec.review_status as ContentReviewStatus) || 'published',
        dataSource: (rec.data_source as 'anilist' | 'manual' | 'imported') || nextItem.dataSource,
        lastVerifiedAt: rec.last_verified_at ?? nextItem.lastVerifiedAt,
        isCustom: Boolean(rec.is_custom),
        updatedAt: rec.updated_at,
      };
    }

    merged.push(nextItem);
  }

  // Append custom/moved/imported records belonging to this season not present in base snapshot
  for (const [animeId, rec] of records.entries()) {
    if (seenIds.has(animeId) || rec.is_deleted) continue;
    merged.push(storedRowToAnimeItem(rec, season, year));
  }

  if (includeHidden) {
    return merged;
  }

  return merged.filter(
    (item) => !item.hidden && item.reviewStatus !== 'draft' && item.reviewStatus !== 'archived'
  );
}

export function getLocalSeasonSnapshot(
  seasonKey: string,
  includeHidden = true
): { items: AnimeItem[]; fetchedAt: string | null } {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const cached = getSeasonCache(normalizedKey);

  const baseItems = cached ? (JSON.parse(cached.dataJson) as AnimeItem[]) : [];

  return {
    items: applyOverrides(baseItems, normalizedKey, includeHidden),
    fetchedAt: cached?.fetchedAt ?? null,
  };
}

export async function getSeasonAnime(
  seasonKey: string,
  options: { forceRefresh?: boolean; includeHidden?: boolean } = {}
): Promise<{
  seasonKey: string;
  season: SeasonName;
  year: number;
  items: AnimeItem[];
  fetchedAt: string;
  isLive: boolean;
  totalBeforeOverrides: number;
}> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const cached = getSeasonCache(normalizedKey);
  const now = Date.now();
  const isCacheFresh =
    cached !== null && now - new Date(cached.fetchedAt).getTime() < CACHE_TTL_MS;

  if (!options.forceRefresh) {
    if (isCacheFresh && cached) {
      const parsed = JSON.parse(cached.dataJson) as AnimeItem[];
      return {
        seasonKey: normalizedKey,
        season,
        year,
        items: applyOverrides(parsed, normalizedKey, Boolean(options.includeHidden)),
        fetchedAt: cached.fetchedAt,
        isLive: false,
        totalBeforeOverrides: parsed.length,
      };
    }

    const sqliteOnly = applyOverrides([], normalizedKey, Boolean(options.includeHidden));
    if (sqliteOnly.length > 0) {
      return {
        seasonKey: normalizedKey,
        season,
        year,
        items: sqliteOnly,
        fetchedAt: cached?.fetchedAt ?? new Date().toISOString(),
        isLive: false,
        totalBeforeOverrides: sqliteOnly.length,
      };
    }

    return {
      seasonKey: normalizedKey,
      season,
      year,
      items: [],
      fetchedAt: '',
      isLive: false,
      totalBeforeOverrides: 0,
    };
  }

  try {
    const liveItems = await fetchAllSeasonMedia(normalizedKey);
    const fetchedAt = new Date().toISOString();
    saveSeasonCache(normalizedKey, JSON.stringify(liveItems), fetchedAt);
    return {
      seasonKey: normalizedKey,
      season,
      year,
      items: applyOverrides(liveItems, normalizedKey, Boolean(options.includeHidden)),
      fetchedAt,
      isLive: true,
      totalBeforeOverrides: liveItems.length,
    };
  } catch (err) {
    if (cached) {
      const parsed = JSON.parse(cached.dataJson) as AnimeItem[];
      return {
        seasonKey: normalizedKey,
        season,
        year,
        items: applyOverrides(parsed, normalizedKey, Boolean(options.includeHidden)),
        fetchedAt: cached.fetchedAt,
        isLive: false,
        totalBeforeOverrides: parsed.length,
      };
    }
    // If custom records exist for a newly created season that isn't on AniList yet, return those cleanly!
    const customOnly = applyOverrides([], normalizedKey, Boolean(options.includeHidden));
    if (customOnly.length > 0) {
      return {
        seasonKey: normalizedKey,
        season,
        year,
        items: customOnly,
        fetchedAt: new Date().toISOString(),
        isLive: false,
        totalBeforeOverrides: customOnly.length,
      };
    }
    throw err;
  }
}

export function getCachedAnimeLookup(seasonKey: string): Map<number, AnimeItem> {
  const map = new Map<number, AnimeItem>();
  const { items } = getLocalSeasonSnapshot(seasonKey, false);
  for (const item of items) {
    map.set(item.id, item);
  }
  return map;
}

export async function mergeSeasonWithMyAnimeList(
  seasonKey: string,
  options: { forceRefresh?: boolean; includeHidden?: boolean } = {}
): Promise<{
  seasonKey: string;
  season: SeasonName;
  year: number;
  items: AnimeItem[];
  fetchedAt: string;
  matchedCount: number;
  totalBeforeOverrides: number;
}> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const baseSnap = await getSeasonAnime(normalizedKey, {
    forceRefresh: false,
    includeHidden: true,
  });

  const cached = getSeasonCache(normalizedKey);
  const rawBaseItems: AnimeItem[] = cached
    ? (JSON.parse(cached.dataJson) as AnimeItem[])
    : baseSnap.items;

  const { items: enrichedBase, matchedCount } = await enrichSeasonItemsWithMal(
    rawBaseItems,
    season,
    year,
    Boolean(options.forceRefresh)
  );

  const fetchedAt = new Date().toISOString();
  if (enrichedBase.length > 0) {
    saveSeasonCache(normalizedKey, JSON.stringify(enrichedBase), fetchedAt);
  }

  return {
    seasonKey: normalizedKey,
    season,
    year,
    items: applyOverrides(enrichedBase, normalizedKey, Boolean(options.includeHidden)),
    fetchedAt,
    matchedCount,
    totalBeforeOverrides: enrichedBase.length,
  };
}

export async function enrichSingleAnimeWithMal(
  seasonKey: string,
  animeId: number,
  includeHidden = false
): Promise<AnimeItem | null> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const snapshot = getLocalSeasonSnapshot(normalizedKey, includeHidden);
  const target = snapshot.items.find((i) => i.id === animeId);
  if (!target) return null;

  const match = await fetchMalAnimeDetail(target, false);
  if (!match) {
    return {
      ...target,
      crossSource: target.crossSource ?? buildBaseCrossSource(target),
    };
  }

  const reconciled = reconcileAniListAndMal(target, match.mal, {
    method: match.method,
    confidence: match.confidence,
  });

  // Persist enriched cross-source snapshot into seasons_cache if cached
  const cached = getSeasonCache(normalizedKey);
  if (cached) {
    try {
      const parsed = JSON.parse(cached.dataJson) as AnimeItem[];
      const updated = parsed.map((entry) =>
        entry.id === animeId ? reconcileAniListAndMal(entry, match.mal, match) : entry
      );
      saveSeasonCache(normalizedKey, JSON.stringify(updated), cached.fetchedAt);
    } catch {
      // Ignore cache update error
    }
  }

  // Re-apply admin overrides so admin Arabic titles/synopses/dates remain authoritative
  const finalMerged = applyOverrides([reconciled], normalizedKey, includeHidden);
  return finalMerged[0] ?? reconciled;
}

