import type { AnimeItem, SeasonDataResponse, SeasonName } from '../types/anime';
import {
  classifyAnimeCategory,
  deriveWeekday,
  getDatePrecision,
  parseSeasonKey,
} from './season';
import { sanitizeExternalLinkUrl } from './urlSanitize';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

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
  }>;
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
  } | null;
  relations: {
    edges: Array<{
      relationType: string;
      node: { type: string } | null;
    }>;
  };
}

const SEASON_QUERY = `
query ($page: Int!, $perPage: Int!, $season: MediaSeason!, $seasonYear: Int!) {
  Page(page: $page, perPage: $perPage) {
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
      }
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
      }
      relations {
        edges {
          relationType
          node {
            type
          }
        }
      }
    }
  }
}
`;

function cleanDescription(desc: string | null): string | null {
  if (!desc) return null;
  return desc
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeClientMedia(raw: AniListMediaRaw, season: SeasonName, year: number): AnimeItem {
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

  return {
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
}

export async function fetchSeasonFromAniListDirect(seasonKey: string): Promise<SeasonDataResponse> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const seen = new Map<number, AnimeItem>();

  let page = 1;
  let hasNextPage = true;

  while (hasNextPage && page <= 5) {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: SEASON_QUERY,
        variables: { page, perPage: 50, season, seasonYear: year },
      }),
    });

    if (!res.ok) {
      throw new Error(`تعذر جلب مواعيد الموسم من AniList (HTTP ${res.status}).`);
    }

    const json = (await res.json()) as {
      data?: {
        Page?: {
          pageInfo?: { hasNextPage?: boolean };
          media?: AniListMediaRaw[];
        };
      };
    };

    const pageData = json.data?.Page;
    for (const raw of pageData?.media ?? []) {
      if (!seen.has(raw.id)) {
        seen.set(raw.id, normalizeClientMedia(raw, season, year));
      }
    }

    hasNextPage = Boolean(pageData?.pageInfo?.hasNextPage);
    page += 1;
  }

  const items = Array.from(seen.values());
  return {
    seasonKey: normalizedKey,
    season,
    year,
    fetchedAt: new Date().toISOString(),
    items,
    isLive: true,
    totalBeforeOverrides: items.length,
  };
}
