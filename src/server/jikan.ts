import type { AnimeItem, SeasonName } from '../types/anime';

interface JikanAnimeRaw {
  mal_id: number;
  title: string;
  title_english: string | null;
  title_japanese: string | null;
  synopsis: string | null;
  type: string | null;
  episodes: number | null;
  score: number | null;
  status: string | null;
  genres: Array<{ name: string }>;
  studios: Array<{ name: string }>;
  images?: {
    jpg?: {
      image_url?: string;
      large_image_url?: string;
      extra_large_image_url?: string;
    };
  };
  url?: string;
}

export async function fetchJikanSeasonMedia(season: SeasonName, year: number): Promise<JikanAnimeRaw[]> {
  const seasonLower = season.toLowerCase();
  const url = `https://api.jikan.moe/v4/seasons/${year}/${seasonLower}`;

  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      if (res.status === 404) {
        const upRes = await fetch('https://api.jikan.moe/v4/seasons/upcoming', {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(10000),
        });
        if (upRes.ok) {
          const upJson = (await upRes.json()) as { data?: JikanAnimeRaw[] };
          return upJson.data ?? [];
        }
      }
      return [];
    }

    const json = (await res.json()) as { data?: JikanAnimeRaw[] };
    return json.data ?? [];
  } catch (err) {
    console.warn('Jikan API fetch warning:', (err as Error).message);
    return [];
  }
}

function normalizeTitleString(str: string | null | undefined): string {
  if (!str) return '';
  return str.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
}

export function mergeAniListAndJikan(anilistItems: AnimeItem[], jikanItems: JikanAnimeRaw[]): { items: AnimeItem[]; mergedCount: number } {
  let mergedCount = 0;
  const jikanMap = new Map<string, JikanAnimeRaw>();

  for (const j of jikanItems) {
    if (j.title) jikanMap.set(normalizeTitleString(j.title), j);
    if (j.title_english) jikanMap.set(normalizeTitleString(j.title_english), j);
  }

  const updatedItems = anilistItems.map((item) => {
    const romajiKey = normalizeTitleString(item.title.romaji);
    const englishKey = normalizeTitleString(item.title.english);
    const arabicKey = normalizeTitleString(item.arabicTitle);

    let match = jikanMap.get(romajiKey) || (englishKey ? jikanMap.get(englishKey) : undefined) || (arabicKey ? jikanMap.get(arabicKey) : undefined);

    if (!match) {
      for (const [k, j] of jikanMap.entries()) {
        if (romajiKey && (romajiKey.includes(k) || k.includes(romajiKey))) {
          match = j;
          break;
        }
      }
    }

    if (!match) {
      return item;
    }

    let itemChanged = false;
    const cloned = { ...item, title: { ...item.title }, externalLinks: [...(item.externalLinks ?? [])] };

    if ((!cloned.description || cloned.description.length < 15) && match.synopsis) {
      cloned.description = match.synopsis;
      itemChanged = true;
    }

    if ((cloned.episodes === null || cloned.episodes === 0) && match.episodes) {
      cloned.episodes = match.episodes;
      cloned.episodesEstimated = false;
      itemChanged = true;
    }

    if ((!cloned.studios || cloned.studios.length === 0) && match.studios && match.studios.length > 0) {
      cloned.studios = match.studios.map((s) => s.name).filter(Boolean);
      itemChanged = true;
    }

    if (!cloned.coverImage && match.images?.jpg) {
      cloned.coverImage =
        match.images.jpg.extra_large_image_url ||
        match.images.jpg.large_image_url ||
        match.images.jpg.image_url ||
        null;
      if (cloned.coverImage) itemChanged = true;
    }

    if ((cloned.score === null || cloned.score === undefined) && match.score) {
      cloned.score = match.score * 10;
      itemChanged = true;
    }

    if (match.url) {
      const hasMalLink = cloned.externalLinks.some((l) => l.url.includes('myanimelist.net'));
      if (!hasMalLink) {
        cloned.externalLinks.push({ label: 'MyAnimeList', url: match.url });
        itemChanged = true;
      }
    }

    if (itemChanged) {
      mergedCount++;
      cloned.dataSource = 'anilist';
      cloned.lastVerifiedAt = new Date().toISOString();
    }

    return cloned;
  });

  return { items: updatedItems, mergedCount };
}
