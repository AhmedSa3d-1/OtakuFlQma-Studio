import {
  AlertTriangle,
  CalendarCheck2,
  CalendarX2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  StopCircle,
  Wrench,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AdminRole,
  AnimeItem,
  ContentReviewStatus,
  DataQualityIssue,
  WeekdayKey,
} from '../../types/anime';
import {
  fetchQualityIssues,
  fetchSeasonData,
  fixWeekdayMismatches,
  translateAnimeMetadataWithGemini,
  updateAdminAnime,
} from '../../utils/api';
import { getDisplayTitle } from '../../utils/animeFilter';
import {
  deriveExpectedWeekdayFromDate,
  detectWeekdayMismatches,
  type WeekdayMismatchRecord,
} from '../../utils/scheduleAudit';
import { WEEKDAY_LABELS_AR, type SeasonOption } from '../../utils/season';
import {
  canEditContent,
  REVIEW_STATUS_BADGE_CLASSES,
  REVIEW_STATUS_LABELS,
} from './adminTypes';

interface AdminReviewQualityProps {
  token: string;
  role: AdminRole;
  seasons: SeasonOption[];
  activeSeasonKey: string;
  onJumpToAnime: (seasonKey: string, animeId: number) => void;
  onDataUpdated: () => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const ALL_SEASONS_KEY = '__all__';

const ISSUE_TYPE_LABELS: Record<DataQualityIssue['issueType'], string> = {
  missing_arabic_title: 'عنوان عربي ناقص',
  missing_synopsis: 'نبذة عربية ناقصة',
  missing_image: 'صورة غلاف مفقودة',
  missing_studio: 'الاستوديو غير محدد',
  invalid_url: 'رابط غير صالح',
  duplicate_title: 'تشابه أو تكرار اسم',
  imminent_premiere: 'موعد عرض قريب',
  schedule_conflict: 'تضارب جدول بث',
  weekday_mismatch: 'تاريخ صحيح / يوم خطأ',
};

export const TRANSLATE_MODEL_OPTIONS = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite (الأخف والأسرع - موصى به)',
    badge: 'الأخف والأسرع',
    desc: 'استجابة فائقة السرعة بأقل استهلاك وبدون تأخير تفكير، مثالي للترجمة الجماعية.',
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium (خفيف وسريع)',
    badge: 'خفيف واقتصادي',
    desc: 'نموذج أساسي متوازن وسريع للمهام النصية البسيطة والترجمة المباشرة.',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (دقة صياغة متقدمة)',
    badge: 'دقة متقدمة',
    desc: 'ذكاء متقدم مع تفكير أعمق للسياقات الأدبية والدرامية المعقدة.',
  },
];

export function AdminReviewQuality({
  token,
  role,
  seasons,
  activeSeasonKey,
  onJumpToAnime,
  onDataUpdated,
  onToast,
}: AdminReviewQualityProps) {
  const [tab, setTab] = useState<'issues' | 'weekdays' | 'queue'>('issues');
  const [issues, setIssues] = useState<DataQualityIssue[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(true);
  const [issuesSeasonKey, setIssuesSeasonKey] = useState<string>(ALL_SEASONS_KEY);
  const [issueSeverityFilter, setIssueSeverityFilter] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [issueTypeFilter, setIssueTypeFilter] = useState<string>('all');

  const [auditSeasonKey, setAuditSeasonKey] = useState<string>(ALL_SEASONS_KEY);
  const [auditResults, setAuditResults] = useState<WeekdayMismatchRecord[]>([]);
  const [auditTotalChecked, setAuditTotalChecked] = useState(0);
  const [auditValidDateCount, setAuditValidDateCount] = useState(0);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditLoadedOnce, setAuditLoadedOnce] = useState(false);
  const [fixingKey, setFixingKey] = useState<string | null>(null);

  const [queueSeasonKey, setQueueSeasonKey] = useState<string>(ALL_SEASONS_KEY);
  const [queueStatusFilter, setQueueStatusFilter] = useState<ContentReviewStatus | 'all'>('in_review');
  const [seasonItems, setSeasonItems] = useState<Array<AnimeItem & { seasonKey?: string }>>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);

  // AI Automatic Translation State
  const [selectedModel, setSelectedModel] = useState<string>('gemini-3.5-flash-lite');
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);
  const [showBulkTranslateModal, setShowBulkTranslateModal] = useState(false);
  const [isBulkTranslating, setIsBulkTranslating] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{
    current: number;
    total: number;
    currentTitle: string;
    successCount: number;
    failCount: number;
  } | null>(null);
  const bulkAbortRef = useRef<AbortController | null>(null);

  // Local cache for season items to prevent duplicate fetches during bulk operations
  const seasonCacheRef = useRef<Map<string, AnimeItem[]>>(new Map());

  const canEdit = canEditContent(role);

  const getAnimeSourceData = useCallback(
    async (seasonKey: string, animeId: number): Promise<AnimeItem | null> => {
      let items = seasonCacheRef.current.get(seasonKey);
      if (!items) {
        try {
          const res = await fetchSeasonData(seasonKey, { includeHidden: true, token });
          items = res.items;
          seasonCacheRef.current.set(seasonKey, items);
        } catch {
          return null;
        }
      }
      return items?.find((i) => i.id === animeId) ?? null;
    },
    [token]
  );

  const loadIssues = useCallback(async () => {
    setLoadingIssues(true);
    try {
      const res = await fetchQualityIssues(token, issuesSeasonKey);
      setIssues(res.issues);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تشغيل فحص جودة البيانات.');
    } finally {
      setLoadingIssues(false);
    }
  }, [token, issuesSeasonKey, onToast]);

  const loadWeekdayAudit = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const targetSeasons =
        auditSeasonKey === ALL_SEASONS_KEY
          ? seasons
          : seasons.filter((s) => s.key === auditSeasonKey);

      const responses = await Promise.allSettled(
        targetSeasons.map(async (s) => ({
          seasonKey: s.key,
          data: await fetchSeasonData(s.key, { includeHidden: true, token }),
        }))
      );

      let totalChecked = 0;
      let validDates = 0;
      const allMismatches: WeekdayMismatchRecord[] = [];
      let failedCount = 0;

      for (const result of responses) {
        if (result.status !== 'fulfilled') {
          failedCount++;
          continue;
        }
        const { seasonKey, data } = result.value;
        totalChecked += data.items.length;
        for (const item of data.items) {
          if (deriveExpectedWeekdayFromDate(item.startDate)) {
            validDates++;
          }
        }
        allMismatches.push(...detectWeekdayMismatches(seasonKey, data.items));
      }

      allMismatches.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
      setAuditTotalChecked(totalChecked);
      setAuditValidDateCount(validDates);
      setAuditResults(allMismatches);
      setAuditLoadedOnce(true);

      if (failedCount > 0 && failedCount === targetSeasons.length) {
        onToast('error', 'تعذر تحميل بيانات المواسم لفحص التواريخ.');
      } else if (failedCount > 0) {
        onToast('error', `تعذر فحص ${failedCount} من المواسم أثناء التحقق من أيام العرض.`);
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر فحص تطابق التواريخ مع أيام العرض.');
    } finally {
      setLoadingAudit(false);
    }
  }, [auditSeasonKey, seasons, token, onToast]);

  const loadQueue = useCallback(async () => {
    setLoadingQueue(true);
    try {
      if (queueSeasonKey === ALL_SEASONS_KEY) {
        const responses = await Promise.allSettled(
          seasons.map(async (s) => {
            const res = await fetchSeasonData(s.key, { includeHidden: true, token });
            return res.items.map((it) => ({ ...it, seasonKey: s.key }));
          })
        );
        const collected: Array<AnimeItem & { seasonKey?: string }> = [];
        for (const r of responses) {
          if (r.status === 'fulfilled') {
            collected.push(...r.value);
          }
        }
        setSeasonItems(collected);
      } else {
        const res = await fetchSeasonData(queueSeasonKey, { includeHidden: true, token });
        setSeasonItems(res.items.map((it) => ({ ...it, seasonKey: queueSeasonKey })));
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحميل قائمة المراجعة.');
    } finally {
      setLoadingQueue(false);
    }
  }, [queueSeasonKey, seasons, token, onToast]);

  useEffect(() => {
    loadIssues();
  }, [loadIssues]);

  useEffect(() => {
    if (tab === 'weekdays') {
      loadWeekdayAudit();
    } else if (tab === 'queue') {
      loadQueue();
    }
  }, [tab, loadWeekdayAudit, loadQueue]);

  // Translatable items in currently loaded issues (unique anime items missing title or synopsis)
  const translatableItems = useMemo(() => {
    const map = new Map<
      string,
      {
        seasonKey: string;
        animeId: number;
        title: string;
        missingTitle: boolean;
        missingSynopsis: boolean;
      }
    >();

    for (const issue of issues) {
      if (issue.issueType === 'missing_arabic_title' || issue.issueType === 'missing_synopsis') {
        const key = `${issue.seasonKey}:${issue.animeId}`;
        const existing = map.get(key) ?? {
          seasonKey: issue.seasonKey,
          animeId: issue.animeId,
          title: issue.title,
          missingTitle: false,
          missingSynopsis: false,
        };
        if (issue.issueType === 'missing_arabic_title') existing.missingTitle = true;
        if (issue.issueType === 'missing_synopsis') existing.missingSynopsis = true;
        map.set(key, existing);
      }
    }

    return Array.from(map.values());
  }, [issues]);

  const filteredIssues = useMemo(() => {
    return issues.filter((i) => {
      if (issueSeverityFilter !== 'all' && i.severity !== issueSeverityFilter) return false;
      if (issueTypeFilter !== 'all' && i.issueType !== issueTypeFilter) return false;
      return true;
    });
  }, [issues, issueSeverityFilter, issueTypeFilter]);

  const filteredQueueItems = useMemo(() => {
    if (queueStatusFilter === 'all') return seasonItems;
    return seasonItems.filter((item) => (item.reviewStatus ?? 'published') === queueStatusFilter);
  }, [seasonItems, queueStatusFilter]);

  const mismatchBadgeCount = useMemo(() => {
    if (auditLoadedOnce) return auditResults.length;
    return issues.filter((i) => i.issueType === 'weekday_mismatch').length;
  }, [auditLoadedOnce, auditResults.length, issues]);

  const auditMatchingCount = Math.max(0, auditValidDateCount - auditResults.length);

  const handleQuickReviewStatus = async (
    seasonKey: string,
    animeId: number,
    nextStatus: ContentReviewStatus
  ) => {
    if (!canEdit) return;
    try {
      await updateAdminAnime(token, seasonKey, animeId, { reviewStatus: nextStatus });
      onToast('success', `تم تغيير حالة المراجعة إلى "${REVIEW_STATUS_LABELS[nextStatus]}".`);
      await Promise.all([loadIssues(), tab === 'queue' ? loadQueue() : Promise.resolve()]);
      onDataUpdated();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحديث حالة المراجعة.');
    }
  };

  const handleFixSingleWeekday = async (
    seasonKey: string,
    animeId: number,
    expectedWeekday: WeekdayKey,
    title?: string
  ) => {
    if (!canEdit || expectedWeekday === 'tba') return;
    const key = `${seasonKey}:${animeId}`;
    setFixingKey(key);
    try {
      const res = await fixWeekdayMismatches(token, [{ seasonKey, animeId, expectedWeekday }]);
      if (res.fixedCount > 0) {
        const dayLabel = WEEKDAY_LABELS_AR[expectedWeekday];
        onToast(
          'success',
          title
            ? `تم تصحيح يوم عرض "${title}" إلى ${dayLabel} دون تعديل التاريخ أو بقية البيانات.`
            : `تم تصحيح يوم العرض إلى ${dayLabel} بنجاح.`
        );
      }
      await Promise.all([
        loadIssues(),
        auditLoadedOnce || tab === 'weekdays' ? loadWeekdayAudit() : Promise.resolve(),
      ]);
      onDataUpdated();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تصحيح يوم العرض.');
    } finally {
      setFixingKey(null);
    }
  };

  const handleFixAllWeekdays = async () => {
    if (!canEdit || auditResults.length === 0) return;
    setFixingKey('__bulk__');
    try {
      const payload = auditResults.map((record) => ({
        seasonKey: record.seasonKey,
        animeId: record.animeId,
        expectedWeekday: record.expectedWeekday,
      }));
      const res = await fixWeekdayMismatches(token, payload);
      onToast(
        'success',
        `تم تصحيح يوم العرض لعدد ${res.fixedCount} أنمي وفقًا لتواريخ العرض الصحيحة.`
      );
      await Promise.all([loadIssues(), loadWeekdayAudit()]);
      onDataUpdated();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تنفيذ الإصلاح الجماعي لأيام العرض.');
    } finally {
      setFixingKey(null);
    }
  };

  // Translate a single item directly and save to database
  const handleTranslateSingleItem = async (
    seasonKey: string,
    animeId: number,
    fallbackTitle: string
  ) => {
    if (!canEdit) return;
    const rowKey = `${seasonKey}:${animeId}`;
    setTranslatingKey(rowKey);
    try {
      const source = await getAnimeSourceData(seasonKey, animeId);
      const englishTitle = source?.title.english || source?.title.romaji || fallbackTitle;
      const nativeTitle = source?.title.native || null;
      const description = source?.description || '';
      const genres = source?.genres || [];

      const target = source?.arabicTitle && !source?.arabicSynopsis
        ? 'synopsis'
        : !source?.arabicTitle && source?.arabicSynopsis
          ? 'title'
          : 'both';

      const res = await translateAnimeMetadataWithGemini(token, {
        animeId,
        seasonKey,
        title: englishTitle,
        nativeTitle,
        description,
        genres,
        target,
        model: selectedModel,
        saveDirectly: true,
      });

      // Invalidate cache for this season so fresh values appear
      seasonCacheRef.current.delete(seasonKey);

      onToast(
        'success',
        `تمت ترجمة وحفظ "${res.arabicTitle || englishTitle}" بنجاح باستخدام ${res.model || selectedModel}.`
      );
      await loadIssues();
      onDataUpdated();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر إتمام الترجمة الذكية.');
    } finally {
      setTranslatingKey(null);
    }
  };

  // Run Bulk Automatic Translation across all translatable items
  const handleStartBulkTranslation = async () => {
    if (!canEdit || translatableItems.length === 0) return;
    setIsBulkTranslating(true);
    const controller = new AbortController();
    bulkAbortRef.current = controller;

    let successCount = 0;
    let failCount = 0;
    const total = translatableItems.length;

    for (let i = 0; i < total; i++) {
      if (controller.signal.aborted) break;
      const item = translatableItems[i];

      setBulkProgress({
        current: i + 1,
        total,
        currentTitle: item.title,
        successCount,
        failCount,
      });

      try {
        const source = await getAnimeSourceData(item.seasonKey, item.animeId);
        const englishTitle = source?.title.english || source?.title.romaji || item.title;
        const nativeTitle = source?.title.native || null;
        const description = source?.description || '';
        const genres = source?.genres || [];

        const target = item.missingTitle && item.missingSynopsis
          ? 'both'
          : item.missingTitle
            ? 'title'
            : 'synopsis';

        await translateAnimeMetadataWithGemini(
          token,
          {
            animeId: item.animeId,
            seasonKey: item.seasonKey,
            title: englishTitle,
            nativeTitle,
            description,
            genres,
            target,
            model: selectedModel,
            saveDirectly: true,
          },
          { signal: controller.signal }
        );

        successCount++;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') break;
        failCount++;
      }

      // Small 300ms pause to ensure polite rate pacing
      await new Promise((r) => setTimeout(r, 300));
    }

    // Invalidate local season cache
    seasonCacheRef.current.clear();
    setIsBulkTranslating(false);
    bulkAbortRef.current = null;
    setShowBulkTranslateModal(false);
    setBulkProgress(null);

    await Promise.all([loadIssues(), tab === 'queue' ? loadQueue() : Promise.resolve()]);
    onDataUpdated();

    if (successCount > 0) {
      onToast(
        'success',
        `اكتملت الترجمة التلقائية: تم بنجاح تعريب وحفظ ${successCount} عملًا${
          failCount > 0 ? ` (وتعذر ${failCount})` : ''
        } بأخف نموذج (${selectedModel}).`
      );
    } else if (failCount > 0) {
      onToast('error', `تعذر إتمام الترجمة لعدد ${failCount} عملًا.`);
    }
  };

  const handleStopBulkTranslation = () => {
    if (bulkAbortRef.current) {
      bulkAbortRef.current.abort();
      onToast('success', 'تم إيقاف عملية الترجمة التلقائية.');
    }
  };

  const handleRefreshActive = () => {
    seasonCacheRef.current.clear();
    if (tab === 'weekdays') {
      loadWeekdayAudit();
      loadIssues();
    } else if (tab === 'queue') {
      loadQueue();
    } else {
      loadIssues();
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            مركز المراجعة والتحقق من جودة البيانات
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            فحص شامل لجميع المواسم لكشف النواقص وترجمة العناوين والنبذات تلقائيًا بأخف نموذج ذكاء اصطناعي.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg border border-[#101318]/12 bg-white p-1 dark:border-white/10 dark:bg-[#181B22]">
            <button
              type="button"
              onClick={() => setTab('issues')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'issues'
                  ? 'bg-[#E60066] text-white'
                  : 'text-[#4B5563] dark:text-[#BEBBB5]'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              تنبيهات الجودة ({issues.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('weekdays')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'weekdays'
                  ? 'bg-[#E60066] text-white'
                  : 'text-[#4B5563] dark:text-[#BEBBB5]'
              }`}
            >
              <CalendarX2 className="h-3.5 w-3.5" />
              تصحيح أيام العرض ({mismatchBadgeCount})
            </button>
            <button
              type="button"
              onClick={() => setTab('queue')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'queue'
                  ? 'bg-[#E60066] text-white'
                  : 'text-[#4B5563] dark:text-[#BEBBB5]'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              طابور المراجعة والاعتماد
            </button>
          </div>

          <button
            type="button"
            onClick={handleRefreshActive}
            className="inline-flex items-center gap-1 rounded-lg border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] px-3 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                loadingIssues || loadingAudit || loadingQueue ? 'animate-spin' : ''
              }`}
            />
            إعادة فحص
          </button>
        </div>
      </div>

      {/* Bulk AI Translation Banner */}
      {canEdit && translatableItems.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[#E60066]/30 bg-[#E60066]/5 p-4 text-[#101318] dark:text-[#F5F5F5]">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E60066] text-white shadow-sm">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm">الترجمة التلقائية الذكية للبيانات الناقصة</span>
                <span className="rounded-full bg-[#E60066]/15 px-2 py-0.5 text-[11px] font-bold text-[#C80058] dark:text-[#FF4D94]">
                  {translatableItems.length} عمل بحاجة لتعريب الاسم أو الوصف
                </span>
              </div>
              <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                ترجمة الاسم العربي والنبذة تلقائياً بأقل نموذج ممكن لتوفير الوقت واستهلاك الموارد مع حفظ مباشر في قاعدة البيانات.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="rounded-lg border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] px-3 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]"
              title="اختيار نموذج الذكاء الاصطناعي للترجمة"
            >
              {TRANSLATE_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.badge} – {m.id}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowBulkTranslateModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#FF1A75]"
            >
              <Zap className="h-4 w-4" />
              ترجمة تلقائية للكل ({translatableItems.length})
            </button>
          </div>
        </div>
      )}

      {/* Tab 1: Issues View */}
      {tab === 'issues' && (
        <div className="space-y-4">
          {/* Season Filter & Severity Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">الموسم:</span>
              <select
                value={issuesSeasonKey}
                onChange={(e) => setIssuesSeasonKey(e.target.value)}
                className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-1.5 text-xs font-bold text-[#101318] dark:text-[#F5F5F5]"
              >
                <option value={ALL_SEASONS_KEY}>جميع المواسم (شامل)</option>
                {seasons.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.labelAr} ({s.key})
                  </option>
                ))}
              </select>

              <span className="mr-2 text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">نوع التنبيه:</span>
              <select
                value={issueTypeFilter}
                onChange={(e) => setIssueTypeFilter(e.target.value)}
                className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-1.5 text-xs text-[#101318] dark:text-[#F5F5F5]"
              >
                <option value="all">كل الأنواع</option>
                <option value="missing_arabic_title">عناوين عربية ناقصة</option>
                <option value="missing_synopsis">نبذات عربية ناقصة</option>
                <option value="weekday_mismatch">تضارب يوم وتاريخ العرض</option>
                <option value="missing_image">صور مفقودة</option>
                <option value="missing_studio">استوديوهات ناقصة</option>
                <option value="invalid_url">روابط غير صالحة</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `الكل (${issues.length})` },
                  {
                    id: 'critical',
                    label: `حرجة (${issues.filter((i) => i.severity === 'critical').length})`,
                  },
                  {
                    id: 'warning',
                    label: `تحذيرات (${issues.filter((i) => i.severity === 'warning').length})`,
                  },
                  {
                    id: 'info',
                    label: `تنبيهات (${issues.filter((i) => i.severity === 'info').length})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setIssueSeverityFilter(f.id)}
                  className={`rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                    issueSeverityFilter === f.id
                      ? 'border-[#E60066] bg-[#E60066]/10 text-[#C80058] dark:text-[#FF4D94]'
                      : 'border-[#101318]/12 bg-white text-[#4B5563] dark:border-white/10 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Issues List Container */}
          <div className="overflow-hidden rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22]">
            {loadingIssues ? (
              <div className="p-8 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                جارٍ فحص جودة البيانات عبر المواسم المحددة...
              </div>
            ) : filteredIssues.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
                <p className="text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                  لا توجد مشاكل في هذه الفئة
                </p>
                <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                  البيانات في النطاق المحدد مكتملة ومطابقة لمعايير الجودة والنشر.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#101318]/8 dark:divide-white/[0.06]">
                {filteredIssues.map((issue, idx) => {
                  const fixKey = `${issue.seasonKey}:${issue.animeId}`;
                  const isTranslatingThis = translatingKey === fixKey;
                  const canQuickTranslate =
                    canEdit &&
                    (issue.issueType === 'missing_arabic_title' || issue.issueType === 'missing_synopsis');
                  const canQuickFixWeekday =
                    canEdit &&
                    issue.issueType === 'weekday_mismatch' &&
                    issue.expectedWeekday &&
                    issue.expectedWeekday !== 'tba';

                  return (
                    <div
                      key={`${issue.seasonKey}-${issue.animeId}-${issue.issueType}-${idx}`}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                              issue.severity === 'critical'
                                ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : issue.severity === 'warning'
                                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                  : 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            <AlertTriangle className="h-3 w-3" />
                            {ISSUE_TYPE_LABELS[issue.issueType] || issue.issueType}
                          </span>
                          <span className="font-mono-nums text-[11px] font-semibold text-[#101318] dark:text-[#F5F5F5] bg-black/5 dark:bg-white/5 rounded px-1.5 py-0.5">
                            {issue.seasonKey}
                          </span>
                          <span className="font-mono-nums text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                            #{issue.animeId}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                              REVIEW_STATUS_BADGE_CLASSES[issue.reviewStatus]
                            }`}
                          >
                            {REVIEW_STATUS_LABELS[issue.reviewStatus]}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-[#101318] dark:text-[#F5F5F5] truncate">
                          {issue.title}
                        </p>
                        <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">{issue.message}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canQuickTranslate && (
                          <button
                            type="button"
                            disabled={isTranslatingThis || isBulkTranslating}
                            onClick={() =>
                              handleTranslateSingleItem(issue.seasonKey, issue.animeId, issue.title)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E60066]/10 border border-[#E60066]/30 px-3 py-1.5 text-xs font-bold text-[#C80058] dark:text-[#FF4D94] hover:bg-[#E60066] hover:text-white transition-colors disabled:opacity-50"
                            title="ترجمة الاسم والنبذة وحفظهما فورياً بأخف نموذج"
                          >
                            {isTranslatingThis ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                <span>جارٍ الترجمة...</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-3.5 w-3.5" />
                                <span>ترجمة وحفظ فورياً</span>
                              </>
                            )}
                          </button>
                        )}

                        {canQuickFixWeekday && issue.expectedWeekday && (
                          <button
                            type="button"
                            disabled={fixingKey !== null}
                            onClick={() =>
                              handleFixSingleWeekday(
                                issue.seasonKey,
                                issue.animeId,
                                issue.expectedWeekday!,
                                issue.title
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            {fixingKey === fixKey ? 'جارٍ الإصلاح...' : 'تصحيح اليوم'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onJumpToAnime(issue.seasonKey, issue.animeId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#101318]/15 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] hover:border-[#E60066]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          فتح المحرر
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Weekdays Audit */}
      {tab === 'weekdays' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">الموسم:</span>
              <select
                value={auditSeasonKey}
                onChange={(e) => setAuditSeasonKey(e.target.value)}
                className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]"
              >
                <option value={ALL_SEASONS_KEY}>جميع المواسم (فحص شامل)</option>
                {seasons.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.labelAr}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={loadingAudit || fixingKey !== null}
                onClick={loadWeekdayAudit}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] hover:border-[#E60066] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
                إعادة فحص التواريخ
              </button>
            </div>

            {canEdit && (
              <button
                type="button"
                disabled={loadingAudit || fixingKey !== null || auditResults.length === 0}
                onClick={handleFixAllWeekdays}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-45"
              >
                <Wrench className="h-3.5 w-3.5" />
                {fixingKey === '__bulk__'
                  ? 'جارٍ إصلاح جميع الأيام...'
                  : `إصلاح جميع الأيام الخاطئة (${auditResults.length})`}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4">
              <p className="text-[11px] font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                إجمالي الأعمال المفحوصة
              </p>
              <p className="mt-1 font-mono-nums text-2xl font-bold text-[#101318] dark:text-[#F5F5F5]">
                {loadingAudit ? '…' : auditTotalChecked}
              </p>
            </div>

            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                <CalendarCheck2 className="h-3.5 w-3.5" />
                أعمال بتاريخ صحيح مطابق لليوم
              </div>
              <p className="mt-1 font-mono-nums text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                {loadingAudit ? '…' : auditMatchingCount}
              </p>
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                <CalendarX2 className="h-3.5 w-3.5" />
                أخطاء يوم العرض المكتشفة
              </div>
              <p className="mt-1 font-mono-nums text-2xl font-bold text-amber-800 dark:text-amber-300">
                {loadingAudit ? '…' : auditResults.length}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-sky-500/25 bg-sky-500/8 px-4 py-3 text-xs text-sky-900 dark:text-sky-200">
            يعتمد هذا الفحص على التاريخ الميلادي الدقيق لكل أنمي (اليوم / الشهر / السنة) لتحديد اليوم الصحيح في التقويم. عند الإصلاح، يتم تحديث يوم العرض فقط دون تغيير التاريخ أو العنوان العربي أو النبذة أو ملاحظة العرض المخصصة.
          </div>

          <div className="overflow-hidden rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22]">
            {loadingAudit ? (
              <div className="p-8 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                جارٍ مطابقة تواريخ العرض مع أيام الأسبوع عبر المواسم...
              </div>
            ) : auditResults.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
                <p className="text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                  جميع أيام العرض مطابقة لتواريخها الصحيحة
                </p>
                <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                  لم يتم العثور على أي أنمي بتاريخ صحيح مسجل في يوم أسبوع خاطئ.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#101318]/8 dark:divide-white/[0.06]">
                {auditResults.map((record) => {
                  const rowKey = `${record.seasonKey}:${record.animeId}`;
                  const isFixingThis = fixingKey === rowKey || fixingKey === '__bulk__';

                  return (
                    <div
                      key={rowKey}
                      className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {record.coverImage ? (
                          <img
                            src={record.coverImage}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-14 w-10 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <div className="h-14 w-10 shrink-0 rounded-md bg-[#101318]/10 dark:bg-white/10" />
                        )}

                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm text-[#101318] dark:text-[#F5F5F5] truncate">
                              {record.title}
                            </span>
                            <span className="font-mono-nums text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                              {record.seasonKey} · #{record.animeId}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="rounded-md border border-[#101318]/12 bg-[#F6F7F9] dark:border-white/10 dark:bg-[#101318] px-2 py-0.5 font-semibold text-[#101318] dark:text-[#F5F5F5]">
                              {record.formattedDate}
                              <span dir="ltr" className="mr-1.5 font-mono-nums text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                                ({record.isoDate})
                              </span>
                            </span>

                            <span className="text-[#4B5563] dark:text-[#BEBBB5]">اليوم المسجل:</span>
                            <span className="rounded bg-rose-500/10 px-2 py-0.5 font-bold text-rose-700 dark:text-rose-300">
                              {WEEKDAY_LABELS_AR[record.currentWeekday] || record.currentWeekday}
                            </span>

                            <span className="text-[#4B5563] dark:text-[#BEBBB5]">← الصحيح في التقويم:</span>
                            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                              {WEEKDAY_LABELS_AR[record.expectedWeekday] || record.expectedWeekday}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canEdit && (
                          <button
                            type="button"
                            disabled={isFixingThis}
                            onClick={() =>
                              handleFixSingleWeekday(
                                record.seasonKey,
                                record.animeId,
                                record.expectedWeekday,
                                record.title
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            {isFixingThis ? 'جارٍ الإصلاح...' : 'إصلاح اليوم'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onJumpToAnime(record.seasonKey, record.animeId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#101318]/15 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] hover:border-[#E60066]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          فتح المحرر
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Review Queue */}
      {tab === 'queue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4">
            <span className="text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">الموسم:</span>
            <select
              value={queueSeasonKey}
              onChange={(e) => setQueueSeasonKey(e.target.value)}
              className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]"
            >
              <option value={ALL_SEASONS_KEY}>جميع المواسم (شامل)</option>
              {seasons.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.labelAr}
                </option>
              ))}
            </select>

            <span className="mr-2 text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">حالة الاعتماد:</span>
            <select
              value={queueStatusFilter}
              onChange={(e) => setQueueStatusFilter(e.target.value as ContentReviewStatus | 'all')}
              className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
            >
              <option value="all">كل الحالات</option>
              <option value="in_review">قيد المراجعة</option>
              <option value="needs_update">يحتاج إلى تحديث</option>
              <option value="draft">مسودة</option>
              <option value="published">منشور</option>
              <option value="archived">مؤرشف</option>
            </select>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22]">
            {loadingQueue ? (
              <div className="p-8 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                جارٍ تحميل أعمال طابور المراجعة...
              </div>
            ) : filteredQueueItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                لا توجد أعمال مطابقة لهذا الفلتر في المواسم المحددة.
              </div>
            ) : (
              <div className="divide-y divide-[#101318]/8 dark:divide-white/[0.06]">
                {filteredQueueItems.map((item) => {
                  const status = item.reviewStatus ?? 'published';
                  const effectiveSeason = item.seasonKey || queueSeasonKey;

                  return (
                    <div
                      key={`${effectiveSeason}-${item.id}`}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.coverImage && (
                          <img
                            src={item.coverImage}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-12 w-9 shrink-0 rounded object-cover"
                          />
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm text-[#101318] dark:text-[#F5F5F5] truncate">
                              {getDisplayTitle(item).primary}
                            </span>
                            <span className="font-mono-nums text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                              {effectiveSeason} · #{item.id}
                            </span>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                                REVIEW_STATUS_BADGE_CLASSES[status]
                              }`}
                            >
                              {REVIEW_STATUS_LABELS[status]}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                            المصدر: {item.dataSource || 'anilist'} · آخر تحقق:{' '}
                            {item.lastVerifiedAt
                              ? new Date(item.lastVerifiedAt).toLocaleDateString('ar-EG')
                              : 'غير موثق'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onJumpToAnime(effectiveSeason, item.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#101318]/15 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          فتح المحرر
                        </button>
                        {canEdit && status !== 'published' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleQuickReviewStatus(effectiveSeason, item.id, 'published')
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            اعتماد ونشر
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bulk Translation Confirmation / Progress Modal */}
      {showBulkTranslateModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#101318]/15 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#181B22] space-y-5">
            <div className="flex items-center justify-between border-b border-[#101318]/10 pb-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-[#E60066]" />
                <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
                  الترجمة التلقائية الذكية (Gemini)
                </h3>
              </div>
              {!isBulkTranslating && (
                <button
                  type="button"
                  onClick={() => setShowBulkTranslateModal(false)}
                  className="rounded-lg p-1 text-[#4B5563] hover:bg-black/5 dark:text-[#BEBBB5] dark:hover:bg-white/5"
                >
                  ✕
                </button>
              )}
            </div>

            {isBulkTranslating ? (
              <div className="space-y-4 py-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#101318] dark:text-[#F5F5F5]">
                    جارٍ ترجمة البيانات وحفظها...
                  </span>
                  <span className="font-mono-nums font-bold text-[#E60066]">
                    {bulkProgress ? `${bulkProgress.current} / ${bulkProgress.total}` : '0 / 0'}
                  </span>
                </div>

                <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                  <div
                    className="h-full bg-[#E60066] transition-all duration-300"
                    style={{
                      width: `${
                        bulkProgress ? Math.round((bulkProgress.current / bulkProgress.total) * 100) : 0
                      }%`,
                    }}
                  />
                </div>

                {bulkProgress && (
                  <div className="rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 text-xs dark:border-white/10 dark:bg-[#101318] space-y-1">
                    <p className="font-semibold text-[#101318] dark:text-[#F5F5F5] truncate">
                      العمل الحالي: {bulkProgress.currentTitle}
                    </p>
                    <div className="flex items-center gap-4 text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                        ✓ مكتمل: {bulkProgress.successCount}
                      </span>
                      {bulkProgress.failCount > 0 && (
                        <span className="text-rose-600 dark:text-rose-400 font-bold">
                          ✕ فشل: {bulkProgress.failCount}
                        </span>
                      )}
                      <span>النموذج: {selectedModel}</span>
                    </div>
                  </div>
                )}

                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={handleStopBulkTranslation}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                  >
                    <StopCircle className="h-4 w-4" />
                    إيقاف مؤقت / إنهاء
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-[#D4AF65]/30 bg-[#D4AF65]/10 p-3.5 text-xs text-[#101318] dark:text-[#F5F5F5] space-y-1.5">
                  <p className="font-bold text-[#D4AF65]">معلومات نطاق الترجمة التلقائية:</p>
                  <p className="text-[11px] leading-relaxed text-[#4B5563] dark:text-[#BEBBB5]">
                    الموسم المحدد:{' '}
                    <span className="font-bold text-[#101318] dark:text-[#F5F5F5]">
                      {issuesSeasonKey === ALL_SEASONS_KEY ? 'جميع المواسم' : issuesSeasonKey}
                    </span>
                    <br />
                    عدد الأعمال المرشحة:{' '}
                    <span className="font-bold text-[#E60066]">{translatableItems.length} أنمي</span>
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-[#101318] dark:text-[#F5F5F5]">
                    اختيار نموذج الذكاء الاصطناعي:
                  </label>
                  <div className="space-y-2">
                    {TRANSLATE_MODEL_OPTIONS.map((opt) => (
                      <label
                        key={opt.id}
                        className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                          selectedModel === opt.id
                            ? 'border-[#E60066] bg-[#E60066]/5 text-[#101318] dark:text-[#F5F5F5]'
                            : 'border-[#101318]/10 bg-white hover:bg-black/[0.02] dark:border-white/10 dark:bg-[#101318] dark:text-[#BEBBB5]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="modelChoice"
                          value={opt.id}
                          checked={selectedModel === opt.id}
                          onChange={(e) => setSelectedModel(e.target.value)}
                          className="mt-1 accent-[#E60066]"
                        />
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-[#101318] dark:text-[#F5F5F5]">
                              {opt.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">{opt.desc}</p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#101318]/10 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setShowBulkTranslateModal(false)}
                    className="rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#101318] hover:bg-black/5 dark:border-white/15 dark:text-[#F5F5F5] dark:hover:bg-white/5"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handleStartBulkTranslation}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#E60066] px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#FF1A75]"
                  >
                    <Zap className="h-4 w-4" />
                    بدء الترجمة والحفظ التلقائي
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
