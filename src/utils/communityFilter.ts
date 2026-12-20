import type { AnimeItem, CommunityPickRank, CommunityStats } from '../types/anime';
import { getDisplayTitle } from './animeFilter';

export interface ReconcileCommunityOptions {
  /** Whether the season catalog from Firestore has completed loading cleanly. */
  seasonReady?: boolean;
  /** Non-empty error message if loading the season catalog failed. */
  seasonError?: string | null;
}

export function isPublicAnimeItem(item: AnimeItem): boolean {
  if (!item || typeof item.id !== 'number' || item.id <= 0) return false;
  if (item.hidden) return false;
  if ((item as AnimeItem & { isDeleted?: boolean }).isDeleted === true) return false;
  if (item.reviewStatus === 'draft' || item.reviewStatus === 'archived') return false;
  return true;
}

export function filterPublicAnimeItems(items: AnimeItem[]): AnimeItem[] {
  return items.filter(isPublicAnimeItem);
}

/**
 * Reconciles community_stats rankings against live Firestore seasonItems so:
 * - Only currently published/visible season items appear in public Top Picks & Rankings.
 * - Titles, cover images, formats, and studios always reflect current Firestore metadata
 *   (e.g. Arabic titles), never stale snapshots inside community_stats.
 * - Hidden, deleted, draft, archived, or missing anime IDs (e.g. 186822) are excluded.
 * - Raw aggregate counters (totalParticipants, totalSelections, counts) stay untouched in DB.
 */
export function reconcileCommunityStatsWithSeasonItems(
  stats: CommunityStats | null,
  seasonItems: AnimeItem[],
  options: ReconcileCommunityOptions = {}
): CommunityStats | null {
  if (!stats) return null;

  const { seasonReady = true, seasonError = null } = options;

  // Never render unverified community entries while season failed or is still loading.
  if (seasonError || !seasonReady) {
    return {
      ...stats,
      topPicks: [],
      allRankings: [],
    };
  }

  const publicMap = new Map<number, AnimeItem>();
  for (const item of seasonItems) {
    if (isPublicAnimeItem(item)) {
      publicMap.set(item.id, item);
    }
  }

  const sourceList: CommunityPickRank[] =
    stats.allRankings && stats.allRankings.length > 0
      ? stats.allRankings
      : stats.topPicks || [];

  const matched = sourceList
    .filter((entry) => publicMap.has(entry.animeId))
    .sort((a, b) => b.count - a.count)
    .map((entry, idx): CommunityPickRank => {
      const liveItem = publicMap.get(entry.animeId)!;
      const display = getDisplayTitle(liveItem);
      const pct =
        stats.totalParticipants > 0
          ? Math.min(100, Math.round((entry.count / stats.totalParticipants) * 100))
          : entry.percentage;

      return {
        rank: idx + 1,
        animeId: liveItem.id,
        count: entry.count,
        percentage: pct,
        anime: {
          id: liveItem.id,
          title: display.primary,
          englishTitle: liveItem.title.english || liveItem.title.romaji || '',
          coverImage: liveItem.coverImage,
          format: liveItem.format,
          studios: liveItem.studios,
          genres: liveItem.genres || [],
        },
      };
    });

  return {
    ...stats,
    topPicks: matched.slice(0, 10),
    allRankings: matched,
  };
}
