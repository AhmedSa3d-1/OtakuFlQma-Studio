import type { AnimeCategory, DatePrecision, SeasonName, WeekdayKey } from '../types/anime';

export interface SeasonOption {
  key: string;
  season: SeasonName;
  year: number;
  labelAr: string;
  labelEn: string;
  fullLabel: string;
  sortOrder?: number | null;
  isHidden?: boolean;
}

const SEASON_AR: Record<SeasonName, string> = {
  WINTER: 'شتاء',
  SPRING: 'ربيع',
  SUMMER: 'صيف',
  FALL: 'خريف',
};

const SEASON_EN: Record<SeasonName, string> = {
  WINTER: 'Winter',
  SPRING: 'Spring',
  SUMMER: 'Summer',
  FALL: 'Fall',
};

export const SEASON_ORDER: SeasonName[] = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];

export function sortSeasonOptions<T extends { year: number; season: SeasonName; sortOrder?: number | null }>(
  seasons: T[]
): T[] {
  return [...seasons].sort((a, b) => {
    const aOrder = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder) ? a.sortOrder : 9999;
    const bOrder = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder) ? b.sortOrder : 9999;
    if (aOrder !== bOrder) return aOrder - bOrder;
    if (a.year !== b.year) return a.year - b.year;
    return SEASON_ORDER.indexOf(a.season) - SEASON_ORDER.indexOf(b.season);
  });
}

export function parseSeasonKey(key: string): { season: SeasonName; year: number } {
  const match = /^(WINTER|SPRING|SUMMER|FALL)_(\d{4})$/.exec(key.trim().toUpperCase());
  if (!match) {
    return { season: 'WINTER', year: 2027 };
  }
  return {
    season: match[1] as SeasonName,
    year: Number(match[2]),
  };
}

export function formatSeasonOption(season: SeasonName, year: number): SeasonOption {
  const labelAr = `${SEASON_AR[season]} ${year}`;
  const labelEn = `${SEASON_EN[season]} ${year}`;
  return {
    key: `${season}_${year}`,
    season,
    year,
    labelAr,
    labelEn,
    fullLabel: `${labelEn} – ${labelAr}`,
  };
}

export function buildAvailableSeasons(startYear = 2027, yearCount = 3): SeasonOption[] {
  const list: SeasonOption[] = [];
  for (let y = startYear; y < startYear + yearCount; y++) {
    for (const s of SEASON_ORDER) {
      list.push(formatSeasonOption(s, y));
    }
  }
  return list;
}

const SEASON_START_MONTH_INDEX: Record<SeasonName, number> = {
  WINTER: 0,
  SPRING: 3,
  SUMMER: 6,
  FALL: 9,
};

export interface CountdownParts {
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isLive: boolean;
}

export function getSeasonReleaseDate(seasonKey: string): Date {
  const { season, year } = parseSeasonKey(seasonKey);
  const monthIndex = SEASON_START_MONTH_INDEX[season];
  return new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
}

export function formatSeasonReleaseDateAr(seasonKey: string): string {
  const { season, year } = parseSeasonKey(seasonKey);
  const monthIndex = SEASON_START_MONTH_INDEX[season];
  const monthName = MONTHS_AR[monthIndex] ?? '';
  return `1 ${monthName} ${year}`;
}

export function getCountdownParts(targetDate: Date, nowMs: number = Date.now()): CountdownParts {
  const diff = targetDate.getTime() - nowMs;
  if (diff <= 0 || Number.isNaN(diff)) {
    return {
      totalMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      isLive: true,
    };
  }
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    totalMs: diff,
    days,
    hours,
    minutes,
    seconds,
    isLive: false,
  };
}

export function getDatePrecision(startDate: {
  year: number | null;
  month: number | null;
  day: number | null;
}): DatePrecision {
  if (startDate.year && startDate.month && startDate.day) return 'exact';
  if (startDate.year && startDate.month) return 'month';
  if (startDate.year) return 'year';
  return 'tba';
}

export const MONTHS_AR = [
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

export function formatReleaseDateAr(
  startDate: { year: number | null; month: number | null; day: number | null },
  precision: DatePrecision,
  broadcastOverride?: string | null
): { label: string; isConfirmed: boolean } {
  if (broadcastOverride && broadcastOverride.trim().length > 0) {
    return { label: broadcastOverride.trim(), isConfirmed: true };
  }
  if (precision === 'exact' && startDate.year && startDate.month && startDate.day) {
    const monthName = MONTHS_AR[startDate.month - 1] ?? '';
    return {
      label: `${startDate.day} ${monthName} ${startDate.year} (رسمي)`,
      isConfirmed: true,
    };
  }
  if (precision === 'month' && startDate.year && startDate.month) {
    const monthName = MONTHS_AR[startDate.month - 1] ?? '';
    return {
      label: `${monthName} ${startDate.year} (تقديري)`,
      isConfirmed: false,
    };
  }
  if (precision === 'year' && startDate.year) {
    return {
      label: `${startDate.year} (تقديري)`,
      isConfirmed: false,
    };
  }
  return {
    label: 'موعد العرض غير مؤكد بعد',
    isConfirmed: false,
  };
}

export interface ReleaseStatusMeta {
  dateText: string;
  statusLabel: string;
  statusKind: 'official' | 'estimated' | 'tba';
  isConfirmed: boolean;
}

export function getReleaseStatusMeta(
  startDate: { year: number | null; month: number | null; day: number | null },
  precision: DatePrecision,
  broadcastOverride?: string | null
): ReleaseStatusMeta {
  if (broadcastOverride && broadcastOverride.trim().length > 0) {
    return {
      dateText: broadcastOverride.trim(),
      statusLabel: 'موعد رسمي',
      statusKind: 'official',
      isConfirmed: true,
    };
  }
  if (precision === 'exact' && startDate.year && startDate.month && startDate.day) {
    const monthName = MONTHS_AR[startDate.month - 1] ?? '';
    return {
      dateText: `${startDate.day} ${monthName} ${startDate.year}`,
      statusLabel: 'موعد رسمي',
      statusKind: 'official',
      isConfirmed: true,
    };
  }
  if (precision === 'month' && startDate.year && startDate.month) {
    const monthName = MONTHS_AR[startDate.month - 1] ?? '';
    return {
      dateText: `${monthName} ${startDate.year}`,
      statusLabel: 'موعد تقديري',
      statusKind: 'estimated',
      isConfirmed: false,
    };
  }
  if (precision === 'year' && startDate.year) {
    return {
      dateText: `${startDate.year}`,
      statusLabel: 'موعد تقديري',
      statusKind: 'estimated',
      isConfirmed: false,
    };
  }
  return {
    dateText: 'لم يُعلن بعد',
    statusLabel: 'غير مؤكد',
    statusKind: 'tba',
    isConfirmed: false,
  };
}

const WEEKDAY_BY_JS_DAY: WeekdayKey[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export function deriveWeekday(
  startDate: { year: number | null; month: number | null; day: number | null },
  nextAiringAt: number | null
): WeekdayKey {
  if (nextAiringAt && nextAiringAt > 0) {
    const d = new Date(nextAiringAt * 1000);
    return WEEKDAY_BY_JS_DAY[d.getUTCDay()] ?? 'tba';
  }
  if (startDate.year && startDate.month && startDate.day) {
    const d = new Date(Date.UTC(startDate.year, startDate.month - 1, startDate.day));
    return WEEKDAY_BY_JS_DAY[d.getUTCDay()] ?? 'tba';
  }
  return 'tba';
}

export const WEEKDAY_LABELS_AR: Record<WeekdayKey, string> = {
  saturday: 'السبت',
  sunday: 'الأحد',
  monday: 'الإثنين',
  tuesday: 'الثلاثاء',
  wednesday: 'الأربعاء',
  thursday: 'الخميس',
  friday: 'الجمعة',
  tba: 'غير محدد',
};

export const CATEGORY_LABELS_AR: Record<AnimeCategory, string> = {
  new: 'أنمي جديد',
  new_season: 'موسم جديد',
  sequel: 'تكملة أحداث',
  movie: 'فيلم أنمي',
};

export const FORMAT_LABELS_AR: Record<string, string> = {
  TV: 'مسلسل تلفزيوني',
  TV_SHORT: 'حلقات قصيرة',
  MOVIE: 'فيلم أنمي',
  OVA: 'حلقة خاصة OVA',
  ONA: 'عرض رقمي ONA',
  SPECIAL: 'حلقة خاصة',
};

export const GENRE_LABELS_AR: Record<string, string> = {
  Action: 'أكشن',
  Adventure: 'مغامرات',
  Comedy: 'كوميديا',
  Drama: 'دراما',
  Fantasy: 'فانتازيا',
  Horror: 'رعب',
  Mystery: 'غموض',
  Psychological: 'نفسي',
  Romance: 'رومانسية',
  'Sci-Fi': 'خيال علمي',
  'Slice of Life': 'شريحة من الحياة',
  Sports: 'رياضة',
  Supernatural: 'خارق للطبيعة',
  Thriller: 'إثارة',
  Mecha: 'ميكا',
  Music: 'موسيقى',
  Ecchi: 'إيتشي',
  'Mahou Shoujo': 'سحر الفتيات',
};

export function translateGenre(genre: string): string {
  return GENRE_LABELS_AR[genre] ?? genre;
}

export function classifyAnimeCategory(params: {
  format: string | null;
  titleRomaji: string;
  titleEnglish: string | null;
  relationTypes: string[];
}): AnimeCategory {
  if (params.format === 'MOVIE') {
    return 'movie';
  }
  const combinedTitle = `${params.titleRomaji} ${params.titleEnglish ?? ''}`.toLowerCase();
  const hasPrequel = params.relationTypes.includes('PREQUEL');
  const hasSequelHint =
    /\b(season\s*\d+|2nd\s*season|3rd\s*season|4th\s*season|part\s*\d+|cour\s*\d+|final\s*(season|arc)|ii|iii|iv)\b/i.test(
      combinedTitle
    );

  if (params.format === 'OVA' || params.format === 'SPECIAL') {
    return 'sequel';
  }
  if (hasPrequel || hasSequelHint) {
    if (params.relationTypes.includes('SIDE_STORY') || params.relationTypes.includes('SPIN_OFF')) {
      return 'sequel';
    }
    return 'new_season';
  }
  if (
    params.relationTypes.includes('PARENT') ||
    params.relationTypes.includes('SIDE_STORY') ||
    params.relationTypes.includes('SPIN_OFF') ||
    params.relationTypes.includes('ALTERNATIVE')
  ) {
    return 'sequel';
  }
  return 'new';
}
