import type { AnimeCategory, AnimeItem, WeekdayKey } from '../types/anime';
import { getReleaseStatusMeta, translateGenre } from './season';

export type AnimeSortBy = 'popularity' | 'releaseDate' | 'title' | 'score';
export type ReleaseStatusFilter = 'all' | 'official' | 'estimated' | 'tba';

export function normalizeSearchText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

export interface AnimeFilterCriteria {
  category: 'all' | AnimeCategory;
  genre: string;
  weekday: 'all' | WeekdayKey;
  studio?: string;
  format?: string;
  releaseStatus?: ReleaseStatusFilter;
  search: string;
  includeHidden?: boolean;
  sortBy?: AnimeSortBy;
}

export function getDisplayTitle(item: AnimeItem): { primary: string; secondary: string } {
  const englishOrRomaji = item.title.english || item.title.romaji;
  const primary = item.arabicTitle && item.arabicTitle.trim().length > 0
    ? item.arabicTitle.trim()
    : englishOrRomaji;
  const secondary = primary === englishOrRomaji
    ? (item.title.romaji !== englishOrRomaji ? item.title.romaji : item.title.native || '')
    : englishOrRomaji;
  return { primary, secondary };
}

export function filterAndSortAnime(
  items: AnimeItem[],
  criteria: AnimeFilterCriteria
): AnimeItem[] {
  const q = normalizeSearchText(criteria.search);
  const studioFilter = criteria.studio ?? 'all';
  const formatFilter = criteria.format ?? 'all';
  const releaseStatusFilter = criteria.releaseStatus ?? 'all';

  const filtered = items.filter((item) => {
    if (!criteria.includeHidden && item.hidden) {
      return false;
    }
    if (criteria.category !== 'all' && item.category !== criteria.category) {
      return false;
    }
    if (criteria.genre !== 'all' && !item.genres.includes(criteria.genre)) {
      return false;
    }
    if (criteria.weekday !== 'all' && item.weekday !== criteria.weekday) {
      return false;
    }
    if (studioFilter !== 'all' && !item.studios.includes(studioFilter)) {
      return false;
    }
    if (formatFilter !== 'all' && (item.format || '') !== formatFilter) {
      return false;
    }
    if (releaseStatusFilter !== 'all') {
      const meta = getReleaseStatusMeta(
        item.startDate,
        item.datePrecision,
        item.broadcastOverride
      );
      if (meta.statusKind !== releaseStatusFilter) {
        return false;
      }
    }
    if (q.length > 0) {
      const haystacks = [
        item.arabicTitle ?? '',
        item.title.english ?? '',
        item.title.romaji,
        item.title.native ?? '',
        ...item.studios,
        ...item.genres,
        ...item.genres.map((g) => translateGenre(g)),
      ].map((s) => normalizeSearchText(s));
      if (!haystacks.some((h) => h.includes(q))) {
        return false;
      }
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    if (criteria.sortBy === 'releaseDate') {
      const aDate =
        (a.startDate.year ?? 9999) * 10000 +
        (a.startDate.month ?? 99) * 100 +
        (a.startDate.day ?? 99);
      const bDate =
        (b.startDate.year ?? 9999) * 10000 +
        (b.startDate.month ?? 99) * 100 +
        (b.startDate.day ?? 99);
      if (aDate !== bDate) return aDate - bDate;
    } else if (criteria.sortBy === 'title') {
      const aTitle = getDisplayTitle(a).primary;
      const bTitle = getDisplayTitle(b).primary;
      return aTitle.localeCompare(bTitle, 'ar');
    } else if (criteria.sortBy === 'score') {
      const aScore = a.crossSource?.unifiedScore ?? a.score ?? 0;
      const bScore = b.crossSource?.unifiedScore ?? b.score ?? 0;
      if (aScore !== bScore) return bScore - aScore;
    }
    return b.popularity - a.popularity;
  });
}

export function extractUniqueGenres(items: AnimeItem[]): string[] {
  const set = new Set<string>();
  for (const item of items) {
    if (item.hidden) continue;
    for (const g of item.genres) {
      set.add(g);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function extractUniqueStudios(items: AnimeItem[]): string[] {
  const set = new Set<string>();
  for (const item of items) {
    if (item.hidden) continue;
    for (const s of item.studios) {
      const trimmed = s.trim();
      if (trimmed) set.add(trimmed);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function extractUniqueFormats(items: AnimeItem[]): string[] {
  const set = new Set<string>();
  for (const item of items) {
    if (item.hidden) continue;
    if (item.format) set.add(item.format);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function toggleWishlistId(currentIds: number[], animeId: number): number[] {
  if (currentIds.includes(animeId)) {
    return currentIds.filter((id) => id !== animeId);
  }
  return [...currentIds, animeId];
}

export function moveWishlistItem(
  currentIds: number[],
  index: number,
  direction: 'up' | 'down'
): number[] {
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (
    index < 0 ||
    index >= currentIds.length ||
    targetIndex < 0 ||
    targetIndex >= currentIds.length
  ) {
    return currentIds;
  }
  const next = [...currentIds];
  const temp = next[index];
  next[index] = next[targetIndex];
  next[targetIndex] = temp;
  return next;
}
