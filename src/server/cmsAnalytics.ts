import type {
  AdminNotificationItem,
  AdminOverviewAnalytics,
  AnimeItem,
  ContentReviewStatus,
  DataQualityIssue,
} from '../types/anime';
import { getDisplayTitle } from '../utils/animeFilter';
import {
  deriveExpectedWeekdayFromDate,
  formatExactArabicDate,
  formatWeekdayMismatchMessage,
} from '../utils/scheduleAudit';
import { CATEGORY_LABELS_AR, getDatePrecision, translateGenre } from '../utils/season';
import { sanitizeExternalLinkUrl, sanitizeMediaUrl } from '../utils/urlSanitize';
import { getLocalSeasonSnapshot } from './anilist';
import {
  getAdminSettings,
  getNotificationStates,
  getSiteConfig,
  getSiteContent,
  listSeasonsMeta,
  queryActivityLogs,
  queryCommunityAggregates,
  queryVotingTimeline,
} from './db';

export function sanitizeHttpUrl(raw: unknown): string | null {
  return sanitizeMediaUrl(raw, 750_000);
}

export function sanitizeLinkUrl(raw: unknown): string | null {
  return sanitizeExternalLinkUrl(raw, 1000);
}

export function isValidHttpLink(raw: string | null | undefined): boolean {
  if (!raw || !raw.trim()) return true;
  return sanitizeExternalLinkUrl(raw, 2000) !== null;
}

export function collectAllManagedAnime(): Array<{ seasonKey: string; item: AnimeItem }> {
  const seasons = listSeasonsMeta();
  const collected: Array<{ seasonKey: string; item: AnimeItem }> = [];
  for (const s of seasons) {
    const snap = getLocalSeasonSnapshot(s.seasonKey, true);
    for (const item of snap.items) {
      collected.push({ seasonKey: s.seasonKey, item });
    }
  }
  return collected;
}

export function buildAdminOverview(
  timeframe: '7d' | '30d' | '90d' | 'all' = '30d'
): AdminOverviewAnalytics {
  const settings = getAdminSettings();
  const seasons = listSeasonsMeta();
  const allEntries = collectAllManagedAnime();

  const currentSeasonEntries = allEntries.filter(
    (e) => e.seasonKey === settings.activeSeason && !e.item.hidden
  );

  let upcomingAnime = 0;
  let completedAnime = 0;
  let postponedOrCancelledAnime = 0;
  let pendingReviewCount = 0;
  let needsUpdateCount = 0;

  const catCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();

  for (const { item } of allEntries) {
    const prod = (item.productionStatus || item.status || 'NOT_YET_RELEASED').toUpperCase();
    const rev: ContentReviewStatus = item.reviewStatus || 'published';

    if (prod === 'NOT_YET_RELEASED' || prod === 'RELEASING') upcomingAnime++;
    else if (prod === 'FINISHED') completedAnime++;
    else if (prod === 'CANCELLED' || prod === 'HIATUS') postponedOrCancelledAnime++;

    if (rev === 'in_review' || rev === 'draft') pendingReviewCount++;
    if (rev === 'needs_update') needsUpdateCount++;

    catCounts.set(item.category, (catCounts.get(item.category) ?? 0) + 1);
    statusCounts.set(prod, (statusCounts.get(prod) ?? 0) + 1);
  }

  let totalCommunityVotes = 0;
  let totalParticipants = 0;
  const seasonComparison: AdminOverviewAnalytics['charts']['seasonComparison'] = [];

  for (const s of seasons.slice(0, 8)) {
    const snap = getLocalSeasonSnapshot(s.seasonKey, true);
    const agg = queryCommunityAggregates(s.seasonKey);
    totalCommunityVotes += agg.totalSelections;
    totalParticipants += agg.totalParticipants;
    if (snap.items.length > 0 || agg.totalSelections > 0 || s.seasonKey === settings.activeSeason) {
      seasonComparison.push({
        seasonKey: s.seasonKey,
        label: s.labelAr,
        animeCount: snap.items.length,
        votesCount: agg.totalSelections,
        participantsCount: agg.totalParticipants,
      });
    }
  }

  const days = timeframe === '7d' ? 7 : timeframe === '30d' ? 30 : timeframe === '90d' ? 90 : 365;
  const votingTimeline = queryVotingTimeline(days);

  const activeAgg = queryCommunityAggregates(settings.activeSeason);
  const activeLookup = new Map<number, AnimeItem>();
  for (const e of currentSeasonEntries) {
    activeLookup.set(e.item.id, e.item);
  }
  const mostWishlistedAnime = activeAgg.counts.slice(0, 6).map((c, idx) => {
    const found = activeLookup.get(c.animeId);
    return {
      rank: idx + 1,
      animeId: c.animeId,
      count: c.count,
      percentage:
        activeAgg.totalParticipants > 0
          ? Math.round((c.count / activeAgg.totalParticipants) * 1000) / 10
          : 0,
      anime: found
        ? {
            id: found.id,
            title: getDisplayTitle(found).primary,
            englishTitle: found.title.english || found.title.romaji,
            coverImage: found.coverImage,
            format: found.format,
            studios: found.studios,
          }
        : null,
    };
  });

  const sortedByNewest = [...allEntries]
    .sort((a, b) => {
      const ta = a.item.updatedAt ? new Date(a.item.updatedAt).getTime() : 0;
      const tb = b.item.updatedAt ? new Date(b.item.updatedAt).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return b.item.id - a.item.id;
    })
    .slice(0, 6)
    .map((e) => e.item);

  const mostPopularAnime = [...allEntries]
    .sort((a, b) => b.item.popularity - a.item.popularity)
    .slice(0, 6)
    .map((e) => e.item);

  const latestEdits = queryActivityLogs({ limit: 8 }).items;

  const STATUS_LABELS: Record<string, string> = {
    NOT_YET_RELEASED: 'قادم',
    RELEASING: 'يُعرض حاليًا',
    FINISHED: 'مكتمل',
    HIATUS: 'متوقف / مؤجل',
    CANCELLED: 'ملغى',
  };

  return {
    timeframe,
    kpis: {
      totalAnime: allEntries.length,
      currentSeasonAnime: currentSeasonEntries.length,
      upcomingAnime,
      completedAnime,
      postponedOrCancelledAnime,
      totalCommunityVotes,
      totalParticipants,
      pendingReviewCount,
      needsUpdateCount,
    },
    charts: {
      categoryDistribution: Array.from(catCounts.entries()).map(([key, count]) => ({
        key,
        label: CATEGORY_LABELS_AR[key as keyof typeof CATEGORY_LABELS_AR] || key,
        count,
      })),
      statusDistribution: Array.from(statusCounts.entries()).map(([key, count]) => ({
        key,
        label: STATUS_LABELS[key] || key,
        count,
      })),
      seasonComparison,
      votingTimeline,
      databaseGrowth: seasonComparison.map((s) => ({
        label: s.label,
        count: s.animeCount,
      })),
    },
    latestAnime: sortedByNewest,
    latestEdits,
    mostPopularAnime,
    mostWishlistedAnime,
  };
}

export function scanDataQualityIssues(seasonKeyFilter?: string): DataQualityIssue[] {
  const config = getSiteConfig();
  let entries = collectAllManagedAnime();
  if (seasonKeyFilter && seasonKeyFilter !== '__all__') {
    entries = entries.filter((e) => e.seasonKey === seasonKeyFilter);
  }
  const issues: DataQualityIssue[] = [];
  const seenTitles = new Map<string, { seasonKey: string; animeId: number }>();
  const nowMs = Date.now();
  const imminentWindowMs = (config.notifyUpcomingDays || 45) * 24 * 60 * 60 * 1000;

  for (const { seasonKey, item } of entries) {
    const title = getDisplayTitle(item).primary;
    const rev = item.reviewStatus || 'published';

    if (config.notifyIncompleteArabic && (!item.arabicTitle || !item.arabicTitle.trim())) {
      issues.push({
        animeId: item.id,
        seasonKey,
        title,
        reviewStatus: rev,
        issueType: 'missing_arabic_title',
        severity: 'info',
        message: 'الاسم العربي غير مضاف بعد.',
      });
    }

    if (!item.arabicSynopsis || !item.arabicSynopsis.trim()) {
      const hasEnglishDesc = Boolean(item.description && item.description.trim());
      issues.push({
        animeId: item.id,
        seasonKey,
        title,
        reviewStatus: rev,
        issueType: 'missing_synopsis',
        severity: 'warning',
        message: hasEnglishDesc
          ? 'النبذة العربية غير مضافة بعد (يتوفر وصف بالإنجليزية يمكن ترجمته).'
          : 'لا يوجد وصف أو نبذة قصة للعمل.',
      });
    }

    if (!item.coverImage) {
      issues.push({
        animeId: item.id,
        seasonKey,
        title,
        reviewStatus: rev,
        issueType: 'missing_image',
        severity: 'critical',
        message: 'صورة الغلاف الرئيسية مفقودة.',
      });
    }

    if (!item.studios || item.studios.length === 0) {
      issues.push({
        animeId: item.id,
        seasonKey,
        title,
        reviewStatus: rev,
        issueType: 'missing_studio',
        severity: 'warning',
        message: 'استوديو الإنتاج غير محدد.',
      });
    }

    if (
      !isValidHttpLink(item.officialSiteUrl) ||
      (item.externalLinks ?? []).some((l) => !isValidHttpLink(l.url))
    ) {
      issues.push({
        animeId: item.id,
        seasonKey,
        title,
        reviewStatus: rev,
        issueType: 'invalid_url',
        severity: 'critical',
        message: 'يحتوي السجل على رابط خارجي غير صالح.',
      });
    }

    const normKey = `${seasonKey}:${(item.title.english || item.title.romaji).trim().toLowerCase()}`;
    const prev = seenTitles.get(normKey);
    if (prev && prev.animeId !== item.id) {
      issues.push({
        animeId: item.id,
        seasonKey,
        title,
        reviewStatus: rev,
        issueType: 'duplicate_title',
        severity: 'warning',
        message: `عنوان مكرر محتمل داخل نفس الموسم (مع #${prev.animeId}).`,
      });
    } else {
      seenTitles.set(normKey, { seasonKey, animeId: item.id });
    }

    if (item.startDate.year && item.startDate.month && item.startDate.day) {
      const startMs = Date.UTC(item.startDate.year, item.startDate.month - 1, item.startDate.day);
      if (startMs > nowMs && startMs - nowMs <= imminentWindowMs) {
        issues.push({
          animeId: item.id,
          seasonKey,
          title,
          reviewStatus: rev,
          issueType: 'imminent_premiere',
          severity: 'info',
          message: 'موعد العرض يقترب — تأكد من اكتمال النبذة والاسم العربي.',
        });
      }
      const expectedWeekday = deriveExpectedWeekdayFromDate(item.startDate);
      if (expectedWeekday && item.weekday !== expectedWeekday) {
        const formattedDate = formatExactArabicDate({
          year: item.startDate.year,
          month: item.startDate.month,
          day: item.startDate.day,
        });
        issues.push({
          animeId: item.id,
          seasonKey,
          title,
          reviewStatus: rev,
          issueType: 'weekday_mismatch',
          severity: 'warning',
          message: formatWeekdayMismatchMessage({
            formattedDate,
            currentWeekday: item.weekday,
            expectedWeekday,
          }),
          currentWeekday: item.weekday,
          expectedWeekday,
          formattedDate,
        });
      }
    }
  }

  return issues;
}

export function buildAdminNotifications(): AdminNotificationItem[] {
  const states = getNotificationStates();
  const seasons = listSeasonsMeta();
  const entries = collectAllManagedAnime();
  const issues = scanDataQualityIssues();
  const list: AdminNotificationItem[] = [];
  const nowIso = new Date().toISOString();

  // 1. Items needing update or pending review
  const needsUpdate = entries.filter((e) => e.item.reviewStatus === 'needs_update');
  if (needsUpdate.length > 0) {
    const key = `needs_update_batch_${needsUpdate.length}`;
    const state = states.get(key) ?? 'unread';
    list.push({
      key,
      type: 'needs_update',
      severity: 'warning',
      title: `${needsUpdate.length} أعمال تحتاج إلى تحديث`,
      message: `توجد أعمال موسومة بحالة "يحتاج إلى تحديث" في كتالوج الأنمي.`,
      seasonKey: needsUpdate[0].seasonKey,
      animeId: needsUpdate[0].item.id,
      state,
      createdAt: nowIso,
    });
  }

  const pendingReview = entries.filter(
    (e) => e.item.reviewStatus === 'in_review' || e.item.reviewStatus === 'draft'
  );
  if (pendingReview.length > 0) {
    const key = `pending_review_batch_${pendingReview.length}`;
    const state = states.get(key) ?? 'unread';
    list.push({
      key,
      type: 'pending_review',
      severity: 'info',
      title: `${pendingReview.length} سجلات بانتظار المراجعة`,
      message: `محتوى في المسودة أو قيد المراجعة بانتظار الاعتماد والنشر.`,
      seasonKey: pendingReview[0].seasonKey,
      animeId: pendingReview[0].item.id,
      state,
      createdAt: nowIso,
    });
  }

  // 2. Critical missing data or URL issues
  const criticalIssues = issues.filter((i) => i.severity === 'critical');
  for (const iss of criticalIssues.slice(0, 8)) {
    const key = `quality_${iss.issueType}_${iss.seasonKey}_${iss.animeId}`;
    list.push({
      key,
      type: 'data_quality',
      severity: 'critical',
      title: `نقص حرج: ${iss.title}`,
      message: iss.message,
      seasonKey: iss.seasonKey,
      animeId: iss.animeId,
      state: states.get(key) ?? 'unread',
      createdAt: nowIso,
    });
  }

  // 3. Seasons with empty catalog
  const activeSeason = seasons.find((s) => s.status === 'active');
  if (activeSeason) {
    const snap = getLocalSeasonSnapshot(activeSeason.seasonKey, true);
    if (snap.items.length === 0) {
      const key = `empty_active_season_${activeSeason.seasonKey}`;
      list.push({
        key,
        type: 'upcoming_season',
        severity: 'critical',
        title: `الموسم الحالي (${activeSeason.labelAr}) بلا بيانات`,
        message: 'الموسم المعيّن حاليًا لا يحتوي على أنميات محملة. قم بتحديث بيانات AniList أو إضافة أعمال.',
        seasonKey: activeSeason.seasonKey,
        state: states.get(key) ?? 'unread',
        createdAt: nowIso,
      });
    }
  }

  // 4. Imminent premieres summary
  const imminent = issues.filter((i) => i.issueType === 'imminent_premiere');
  if (imminent.length > 0) {
    const key = `imminent_premieres_${imminent.length}`;
    list.push({
      key,
      type: 'upcoming_season',
      severity: 'info',
      title: `${imminent.length} أعمال يقترب موعد عرضها`,
      message: 'تأكد من مراجعة البوسترات والمواعيد والنبذات العربية للأعمال القريبة.',
      seasonKey: imminent[0].seasonKey,
      state: states.get(key) ?? 'unread',
      createdAt: nowIso,
    });
  }

  // 5. Recent failed import or system event from activity logs
  const sysLogs = queryActivityLogs({ limit: 10 }).items.filter((l) =>
    l.actionType.includes('error') || l.actionType.includes('fail')
  );
  for (const l of sysLogs) {
    const key = `log_alert_${l.id}`;
    list.push({
      key,
      type: 'system',
      severity: 'warning',
      title: 'تنبيه تقني من السجل',
      message: l.summary,
      state: states.get(key) ?? 'unread',
      createdAt: l.createdAt,
    });
  }

  // Always include a helpful readiness notification if zero issues exist
  if (list.length === 0) {
    const key = 'system_healthy_status';
    list.push({
      key,
      type: 'system',
      severity: 'info',
      title: 'حالة المنصة ممتازة',
      message: 'لا توجد أخطاء بيانات حرجة أو محتوى معلق حاليًا.',
      state: states.get(key) ?? 'read',
      createdAt: nowIso,
    });
  }

  return list;
}

export function runGlobalAdminSearch(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) {
    return {
      anime: [],
      seasons: [],
      pages: [],
      genres: [],
      logs: [],
    };
  }

  const allAnime = collectAllManagedAnime()
    .filter(({ item }) =>
      [
        item.arabicTitle ?? '',
        item.title.english ?? '',
        item.title.romaji,
        item.title.native ?? '',
        ...item.studios,
      ].some((s) => s.toLowerCase().includes(q))
    )
    .slice(0, 10)
    .map(({ seasonKey, item }) => ({
      id: item.id,
      seasonKey,
      title: getDisplayTitle(item).primary,
      subtitle: item.title.english || item.title.romaji,
      coverImage: item.coverImage,
      reviewStatus: item.reviewStatus || 'published',
    }));

  const seasons = listSeasonsMeta()
    .filter(
      (s) =>
        s.labelAr.toLowerCase().includes(q) ||
        s.labelEn.toLowerCase().includes(q) ||
        s.seasonKey.toLowerCase().includes(q)
    )
    .slice(0, 6);

  const content = getSiteContent();
  const socialSnippet = (content.socialLinks || []).map((s) => s.label).join(' ');
  const cmsPages = [
    { id: 'brand', title: 'هوية واستوديو أوتاكو فليما', snippet: `${content.footerBrandTitle} - ${content.footerTagline}` },
    { id: 'social', title: 'قنوات وشبكات النشر الرسمية', snippet: socialSnippet },
    { id: 'copyright', title: 'حقوق النشر والعلامة', snippet: content.footerCopyright },
  ].filter(
    (p) => p.title.toLowerCase().includes(q) || p.snippet.toLowerCase().includes(q)
  );

  const genreSet = new Set<string>();
  for (const { item } of collectAllManagedAnime()) {
    for (const g of item.genres) {
      if (g.toLowerCase().includes(q) || translateGenre(g).toLowerCase().includes(q)) {
        genreSet.add(g);
      }
    }
  }
  const genres = Array.from(genreSet)
    .slice(0, 8)
    .map((g) => ({ key: g, labelAr: translateGenre(g) }));

  const logs = queryActivityLogs({ search: query, limit: 6 }).items;

  return {
    anime: allAnime,
    seasons,
    pages: cmsPages,
    genres,
    logs,
  };
}

export function normalizeStartDateAndPrecision(input: {
  year?: number | null;
  month?: number | null;
  day?: number | null;
}) {
  const year = input.year && Number.isInteger(Number(input.year)) ? Number(input.year) : null;
  const month = input.month && Number.isInteger(Number(input.month)) ? Number(input.month) : null;
  const day = input.day && Number.isInteger(Number(input.day)) ? Number(input.day) : null;
  return {
    startDate: { year, month, day },
    datePrecision: getDatePrecision({ year, month, day }),
  };
}

export { CATEGORY_LABELS_AR };
