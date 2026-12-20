import type { AnimeItem, WeekdayKey } from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import { getReleaseStatusMeta, WEEKDAY_LABELS_AR } from './season';

export type ScheduleGraphicFormat =
  | 'post_1080x1350'
  | 'story_1080x1920'
  | 'square_1080x1080';
export type ScheduleGraphicLayout = 'list' | 'grid';

export interface ScheduleCardBox {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  compact: boolean;
}

export interface ScheduleCardLayoutSpec {
  columns: number;
  rows: number;
  boxes: ScheduleCardBox[];
  displayCount: number;
  hiddenOverflowCount: number;
  titleFontSize: number;
  subFontSize: number;
  timeFontSize: number;
}

export function formatScheduleAiringClock(nextAiringAt: number | null): string | null {
  if (!nextAiringAt || nextAiringAt <= 0) return null;
  try {
    const d = new Date(nextAiringAt * 1000);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return null;
  }
}

export function getScheduleTimeLabel(anime: AnimeItem): string {
  const clockStr = formatScheduleAiringClock(anime.nextAiringAt);
  if (clockStr) return clockStr;
  const releaseMeta = getReleaseStatusMeta(
    anime.startDate,
    anime.datePrecision,
    anime.broadcastOverride
  );
  return releaseMeta.dateText;
}

export function getScheduleAirDateSortKey(item: Pick<AnimeItem, 'startDate' | 'nextAiringAt'>): {
  dateKey: number;
  hasDate: boolean;
} {
  const year = item.startDate?.year;
  if (typeof year === 'number' && Number.isFinite(year) && year > 0) {
    const rawMonth = item.startDate?.month;
    const rawDay = item.startDate?.day;
    const month =
      typeof rawMonth === 'number' && Number.isFinite(rawMonth) && rawMonth >= 1 && rawMonth <= 12
        ? rawMonth
        : 13;
    const day =
      month <= 12 && typeof rawDay === 'number' && Number.isFinite(rawDay) && rawDay >= 1 && rawDay <= 31
        ? rawDay
        : 32;
    return {
      dateKey: year * 10000 + month * 100 + day,
      hasDate: true,
    };
  }

  if (item.nextAiringAt && item.nextAiringAt > 0) {
    const d = new Date(item.nextAiringAt * 1000);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const day = d.getUTCDate();
      return {
        dateKey: y * 10000 + m * 100 + day,
        hasDate: true,
      };
    }
  }

  return {
    dateKey: Number.MAX_SAFE_INTEGER,
    hasDate: false,
  };
}

function getAiringMinuteOfDay(nextAiringAt: number | null): number {
  if (nextAiringAt && nextAiringAt > 0) {
    const d = new Date(nextAiringAt * 1000);
    if (!Number.isNaN(d.getTime())) {
      return d.getHours() * 60 + d.getMinutes();
    }
  }
  return 24 * 60 + 1;
}

export function compareScheduleByAirDate(
  a: Pick<AnimeItem, 'id' | 'startDate' | 'nextAiringAt' | 'popularity'>,
  b: Pick<AnimeItem, 'id' | 'startDate' | 'nextAiringAt' | 'popularity'>
): number {
  const keyA = getScheduleAirDateSortKey(a);
  const keyB = getScheduleAirDateSortKey(b);
  if (keyA.dateKey !== keyB.dateKey) {
    return keyA.dateKey - keyB.dateKey;
  }

  const timeDiff = getAiringMinuteOfDay(a.nextAiringAt) - getAiringMinuteOfDay(b.nextAiringAt);
  if (timeDiff !== 0) return timeDiff;

  const popDiff = (b.popularity ?? 0) - (a.popularity ?? 0);
  if (popDiff !== 0) return popDiff;

  return a.id - b.id;
}

export function getScheduleDayHeading(dayKey: WeekdayKey): string {
  if (dayKey === 'tba') {
    return 'أنميات غير محددة الموعد';
  }
  return `جدول أنميات يوم ${WEEKDAY_LABELS_AR[dayKey]}`;
}

export function getScheduleDayShortLabel(dayKey: WeekdayKey): string {
  if (dayKey === 'tba') {
    return 'غير محدد الموعد';
  }
  return `يوم ${WEEKDAY_LABELS_AR[dayKey]}`;
}

export function computeScheduleCanvasHeight(params: {
  totalCount: number;
  maxDisplay?: number;
  format: ScheduleGraphicFormat;
  layoutMode: ScheduleGraphicLayout;
  canvasWidth?: number;
  topSafeArea: number;
  bottomSafeArea: number;
  horizontalPadding: number;
}): number {
  const baseHeight =
    params.format === 'story_1080x1920'
      ? 1920
      : params.format === 'square_1080x1080'
        ? 1080
        : 1350;
  const totalCount = Math.max(0, params.totalCount);
  const displayCount =
    params.maxDisplay !== undefined
      ? Math.min(totalCount, Math.max(1, params.maxDisplay))
      : totalCount;

  if (displayCount === 0) return baseHeight;

  const canvasWidth = params.canvasWidth ?? 1080;
  const availW = canvasWidth - params.horizontalPadding * 2;
  const baseAvailH = Math.max(120, baseHeight - params.topSafeArea - params.bottomSafeArea);

  if (params.layoutMode === 'grid') {
    let columns = 2;
    if (displayCount === 1) columns = 1;
    else if (displayCount <= 4) columns = 2;
    else if (displayCount <= 9) columns = 3;
    else columns = 4;

    const rows = Math.ceil(displayCount / columns);
    const gapX = columns >= 4 ? 16 : 22;
    const gapY = rows >= 4 ? 16 : 22;
    const cellW = (availW - gapX * (columns - 1)) / columns;
    const targetRatio = 0.7;
    const minCellH = Math.min(cellW / targetRatio, columns >= 4 ? 275 : 310);
    const requiredH = rows * minCellH + (rows - 1) * gapY;

    if (requiredH <= baseAvailH) return baseHeight;
    return Math.ceil(params.topSafeArea + requiredH + params.bottomSafeArea);
  }

  // List mode: 1 column for up to 8 items, 2 columns for 9+ items
  const columns = displayCount >= 9 ? 2 : 1;
  const rows = Math.ceil(displayCount / columns);
  const gapY = rows >= 6 ? 12 : rows >= 5 ? 15 : 18;
  const minRowH = columns === 2 ? 104 : 112;
  const requiredH = rows * minRowH + (rows - 1) * gapY;

  if (requiredH <= baseAvailH) return baseHeight;
  return Math.ceil(params.topSafeArea + requiredH + params.bottomSafeArea);
}

export function computeScheduleCardLayout(params: {
  totalCount: number;
  maxDisplay?: number;
  canvasWidth: number;
  canvasHeight: number;
  topSafeArea: number;
  bottomSafeArea: number;
  horizontalPadding: number;
  layoutMode: ScheduleGraphicLayout;
}): ScheduleCardLayoutSpec {
  const totalCount = Math.max(0, params.totalCount);
  const hasExplicitCap = params.maxDisplay !== undefined;
  const displayCount = hasExplicitCap
    ? Math.min(totalCount, Math.max(1, params.maxDisplay!))
    : totalCount;
  const hiddenOverflowCount = Math.max(0, totalCount - displayCount);

  if (displayCount === 0) {
    return {
      columns: 1,
      rows: 0,
      boxes: [],
      displayCount: 0,
      hiddenOverflowCount: 0,
      titleFontSize: 24,
      subFontSize: 16,
      timeFontSize: 20,
    };
  }

  const availW = params.canvasWidth - params.horizontalPadding * 2;
  const availH = Math.max(120, params.canvasHeight - params.topSafeArea - params.bottomSafeArea);

  if (params.layoutMode === 'grid') {
    let columns = 2;
    if (displayCount === 1) columns = 1;
    else if (displayCount === 2) columns = 2;
    else if (displayCount <= 4) columns = 2;
    else if (displayCount <= 9) columns = 3;
    else columns = 4;

    const rows = Math.ceil(displayCount / columns);
    const gapX = columns >= 4 ? 16 : 22;
    const gapY = rows >= 4 ? 16 : 22;

    const maxCellW = (availW - gapX * (columns - 1)) / columns;
    const maxCellH = (availH - gapY * (rows - 1)) / rows;

    // Anime portrait poster aspect ratio (~0.70 width / height)
    const targetRatio = 0.7;
    let cellW = maxCellW;
    let cellH = cellW / targetRatio;

    if (cellH > maxCellH) {
      cellH = maxCellH;
      cellW = cellH * targetRatio;
    }

    if (displayCount === 1) {
      cellW = Math.min(cellW, 520);
      cellH = cellW / targetRatio;
    } else if (displayCount === 2) {
      cellW = Math.min(cellW, 410);
      cellH = cellW / targetRatio;
    }

    const totalH = rows * cellH + (rows - 1) * gapY;
    const startY = params.topSafeArea + Math.max(0, (availH - totalH) / 2);

    const boxes: ScheduleCardBox[] = [];
    for (let i = 0; i < displayCount; i++) {
      const row = Math.floor(i / columns);
      const colInRow = i % columns;
      const itemsInRow = row === rows - 1 ? displayCount - row * columns : columns;
      const rowW = itemsInRow * cellW + (itemsInRow - 1) * gapX;
      const rowStartX = (params.canvasWidth - rowW) / 2;
      // RTL order: first item on the right
      const visualCol = itemsInRow - 1 - colInRow;
      boxes.push({
        index: i,
        x: Math.round(rowStartX + visualCol * (cellW + gapX)),
        y: Math.round(startY + row * (cellH + gapY)),
        width: Math.round(cellW),
        height: Math.round(cellH),
        radius: columns >= 4 ? 14 : 18,
        compact: columns >= 4 || rows >= 4,
      });
    }

    return {
      columns,
      rows,
      boxes,
      displayCount,
      hiddenOverflowCount,
      titleFontSize: columns === 1 ? 30 : columns === 2 ? 22 : columns === 3 ? 18 : 15,
      subFontSize: columns === 1 ? 20 : columns === 2 ? 16 : 13,
      timeFontSize: columns === 1 ? 24 : columns === 2 ? 18 : columns === 3 ? 15 : 13,
    };
  }

  // List mode: 1 column for up to 8 items, 2 columns when 9+ items so every card stays legible
  const columns = displayCount >= 9 ? 2 : 1;
  const rows = Math.ceil(displayCount / columns);
  const gapX = columns === 2 ? 18 : 0;
  const gapY = rows >= 6 ? 12 : rows >= 5 ? 15 : 18;

  const cellW = (availW - gapX * (columns - 1)) / columns;
  const maxRowH = (availH - gapY * (rows - 1)) / rows;
  const idealRowH = columns === 2 ? 148 : rows <= 3 ? 196 : rows <= 5 ? 164 : 134;
  const cellH = Math.max(48, Math.min(idealRowH, maxRowH));

  const totalH = rows * cellH + (rows - 1) * gapY;
  const startY = params.topSafeArea + Math.max(0, (availH - totalH) / 2);

  const boxes: ScheduleCardBox[] = [];
  for (let i = 0; i < displayCount; i++) {
    const row = Math.floor(i / columns);
    const colInRow = i % columns;
    const itemsInRow = row === rows - 1 ? displayCount - row * columns : columns;
    const rowW = itemsInRow * cellW + (itemsInRow - 1) * gapX;
    const rowStartX = (params.canvasWidth - rowW) / 2;
    // RTL order: first item on the right
    const visualCol = itemsInRow - 1 - colInRow;
    boxes.push({
      index: i,
      x: Math.round(rowStartX + visualCol * (cellW + gapX)),
      y: Math.round(startY + row * (cellH + gapY)),
      width: Math.round(cellW),
      height: Math.round(cellH),
      radius: cellH < 110 ? 12 : 16,
      compact: columns === 2 || cellH < 120,
    });
  }

  return {
    columns,
    rows,
    boxes,
    displayCount,
    hiddenOverflowCount,
    titleFontSize: columns === 2 ? 19 : cellH >= 165 ? 27 : cellH >= 130 ? 24 : 20,
    subFontSize: columns === 2 ? 14 : cellH >= 165 ? 19 : 16,
    timeFontSize: columns === 2 ? 16 : cellH >= 165 ? 22 : 18,
  };
}

export function buildDayScheduleShareText(params: {
  dayKey: WeekdayKey;
  seasonLabelAr: string;
  items: AnimeItem[];
  socialHandle?: string;
}): string {
  const heading = getScheduleDayHeading(params.dayKey);
  const handle = params.socialHandle || '@OtakuFlQma';
  const lines = [
    `${heading} — ${params.seasonLabelAr} 📺✨`,
    `إجمالي الأعمال: ${params.items.length} أنمي`,
    '',
  ];

  params.items.slice(0, 15).forEach((item, idx) => {
    const { primary } = getDisplayTitle(item);
    const timeStr = getScheduleTimeLabel(item);
    lines.push(`${idx + 1}. ${primary} — ${timeStr}`);
  });

  if (params.items.length > 15) {
    lines.push(`+ ${params.items.length - 15} أعمال أخرى في جدول البث على الموقع`);
  }

  lines.push('', `تابع جدول البث الأسبوعي كاملًا عبر ${handle}`);
  return lines.join('\n');
}
