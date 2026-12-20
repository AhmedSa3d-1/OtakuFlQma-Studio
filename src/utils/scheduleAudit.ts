import type { AnimeItem, ContentReviewStatus, WeekdayKey } from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import { MONTHS_AR, WEEKDAY_LABELS_AR } from './season';

export type ExactWeekdayKey = Exclude<WeekdayKey, 'tba'>;

const JS_DAY_TO_WEEKDAY: ExactWeekdayKey[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export interface WeekdayMismatchRecord {
  seasonKey: string;
  animeId: number;
  title: string;
  coverImage: string | null;
  formattedDate: string;
  isoDate: string;
  currentWeekday: WeekdayKey;
  expectedWeekday: ExactWeekdayKey;
  reviewStatus: ContentReviewStatus;
  broadcastOverride: string | null;
}

/**
 * Strictly derives the calendar weekday from an exact (year, month, day) date.
 * Returns null if the date is incomplete or invalid (e.g., Feb 30 or month 13).
 */
export function deriveExpectedWeekdayFromDate(startDate: {
  year: number | null | undefined;
  month: number | null | undefined;
  day: number | null | undefined;
}): ExactWeekdayKey | null {
  const y = Number(startDate.year);
  const m = Number(startDate.month);
  const d = Number(startDate.day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;

  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }

  return JS_DAY_TO_WEEKDAY[dt.getUTCDay()] ?? null;
}

export function formatExactArabicDate(startDate: {
  year: number;
  month: number;
  day: number;
}): string {
  const monthName = MONTHS_AR[startDate.month - 1] ?? '';
  return `${startDate.day} ${monthName} ${startDate.year}`.trim();
}

export function formatIsoDate(startDate: {
  year: number;
  month: number;
  day: number;
}): string {
  const mm = String(startDate.month).padStart(2, '0');
  const dd = String(startDate.day).padStart(2, '0');
  return `${startDate.year}-${mm}-${dd}`;
}

export function formatWeekdayMismatchMessage(record: {
  formattedDate: string;
  currentWeekday: WeekdayKey;
  expectedWeekday: ExactWeekdayKey;
}): string {
  const expectedLabel = WEEKDAY_LABELS_AR[record.expectedWeekday];
  if (record.currentWeekday === 'tba') {
    return `التاريخ ${record.formattedDate} يوافق يوم ${expectedLabel}، لكن يوم العرض غير محدد.`;
  }
  const currentLabel = WEEKDAY_LABELS_AR[record.currentWeekday] ?? record.currentWeekday;
  return `التاريخ ${record.formattedDate} يوافق يوم ${expectedLabel}، لكنه مسجل حاليًا في يوم ${currentLabel}.`;
}

/**
 * Finds all anime whose exact startDate is valid but stored weekday does not match it.
 */
export function detectWeekdayMismatches(
  seasonKey: string,
  items: AnimeItem[]
): WeekdayMismatchRecord[] {
  const mismatches: WeekdayMismatchRecord[] = [];
  for (const item of items) {
    const expectedWeekday = deriveExpectedWeekdayFromDate(item.startDate);
    if (!expectedWeekday) continue;
    const currentWeekday: WeekdayKey = item.weekday || 'tba';
    if (currentWeekday === expectedWeekday) continue;

    const year = item.startDate.year!;
    const month = item.startDate.month!;
    const day = item.startDate.day!;

    mismatches.push({
      seasonKey,
      animeId: item.id,
      title: getDisplayTitle(item).primary,
      coverImage: item.coverImage ?? null,
      formattedDate: formatExactArabicDate({ year, month, day }),
      isoDate: formatIsoDate({ year, month, day }),
      currentWeekday,
      expectedWeekday,
      reviewStatus: item.reviewStatus || 'published',
      broadcastOverride: item.broadcastOverride ?? null,
    });
  }

  return mismatches.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
}
