import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AdminRole,
  AnimeCategory,
  AnimeItem,
  ContentReviewStatus,
  ExternalLinkItem,
  WeekdayKey,
} from '../../types/anime';
import {
  formatFirestoreWriteErrorMessage,
  updateAnimeSynopsisFields,
} from '../../firebase/firestoreStore';
import {
  bulkAnimeAction,
  createAdminAnime,
  deleteAdminAnime,
  fetchCombinedSeasonData,
  fetchSeasonData,
  resetAnimeOverrideApi,
  translateAnimeSynopsisWithGemini,
  updateAdminAnime,
  updateSeasonSchedules,
  type AnimeUpsertPayload,
} from '../../utils/api';
import { isSafeRasterDataImage } from '../../utils/urlSanitize';
import { getDisplayTitle } from '../../utils/animeFilter';
import {
  CATEGORY_LABELS_AR,
  getReleaseStatusMeta,
  WEEKDAY_LABELS_AR,
  type SeasonOption,
} from '../../utils/season';
import { AnimeDetailModal } from '../AnimeDetailModal';
import {
  canEditContent,
  canManageAdmin,
  downloadTextFile,
  escapeCsvCell,
  PRODUCTION_STATUS_LABELS,
  REVIEW_STATUS_BADGE_CLASSES,
  REVIEW_STATUS_LABELS,
  SOURCE_MATERIAL_LABELS,
} from './adminTypes';

interface AdminAnimeManagerProps {
  token: string;
  role: AdminRole;
  seasons: SeasonOption[];
  initialSeasonKey: string;
  initialFocusAnimeId?: number | null;
  onDataChanged: () => void;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

interface AnimeFormState {
  mode: 'create' | 'edit' | 'clone';
  animeId?: number;
  targetSeasonKey: string;
  titleEnglish: string;
  titleRomaji: string;
  titleNative: string;
  arabicTitle: string;
  coverImage: string;
  bannerImage: string;
  arabicSynopsis: string;
  description: string;
  category: AnimeCategory;
  format: string;
  genresText: string;
  studiosText: string;
  episodes: string;
  startYear: string;
  startMonth: string;
  startDay: string;
  weekday: WeekdayKey;
  broadcastOverride: string;
  sourceMaterial: string;
  productionStatus: string;
  officialSiteUrl: string;
  externalLinks: ExternalLinkItem[];
  score: string;
  reviewStatus: ContentReviewStatus;
  pinned: boolean;
  hidden: boolean;
}

function createEmptyForm(seasonKey: string): AnimeFormState {
  return {
    mode: 'create',
    targetSeasonKey: seasonKey,
    titleEnglish: '',
    titleRomaji: '',
    titleNative: '',
    arabicTitle: '',
    coverImage: '',
    bannerImage: '',
    arabicSynopsis: '',
    description: '',
    category: 'new',
    format: 'TV',
    genresText: '',
    studiosText: '',
    episodes: '',
    startYear: seasonKey.split('_')[1] || '2027',
    startMonth: '',
    startDay: '',
    weekday: 'tba',
    broadcastOverride: '',
    sourceMaterial: 'MANGA',
    productionStatus: 'NOT_YET_RELEASED',
    officialSiteUrl: '',
    externalLinks: [],
    score: '',
    reviewStatus: 'published',
    pinned: false,
    hidden: false,
  };
}

function itemToForm(
  item: AnimeItem,
  seasonKey: string,
  mode: 'edit' | 'clone'
): AnimeFormState {
  return {
    mode,
    animeId: mode === 'edit' ? item.id : undefined,
    targetSeasonKey: seasonKey,
    titleEnglish: item.title.english || '',
    titleRomaji:
      mode === 'clone' ? `${item.title.romaji} (نسخة)` : item.title.romaji || '',
    titleNative: item.title.native || '',
    arabicTitle:
      mode === 'clone' && item.arabicTitle
        ? `${item.arabicTitle} (نسخة)`
        : item.arabicTitle || '',
    coverImage: item.coverImage || '',
    bannerImage: item.bannerImage || '',
    arabicSynopsis: item.arabicSynopsis || '',
    description: item.description || '',
    category: item.category,
    format: item.format || 'TV',
    genresText: item.genres.join(', '),
    studiosText: item.studios.join(', '),
    episodes: item.episodes !== null ? String(item.episodes) : '',
    startYear: item.startDate.year !== null ? String(item.startDate.year) : '',
    startMonth: item.startDate.month !== null ? String(item.startDate.month) : '',
    startDay: item.startDate.day !== null ? String(item.startDate.day) : '',
    weekday: item.weekday || 'tba',
    broadcastOverride: item.broadcastOverride || '',
    sourceMaterial: String(item.sourceMaterial || 'MANGA'),
    productionStatus: String(item.productionStatus || item.status || 'NOT_YET_RELEASED'),
    officialSiteUrl: item.officialSiteUrl || '',
    externalLinks: item.externalLinks ? [...item.externalLinks] : [],
    score: item.score !== null && item.score !== undefined ? String(item.score) : '',
    reviewStatus: item.reviewStatus || 'published',
    pinned: mode === 'edit' ? item.pinned : false,
    hidden: mode === 'edit' ? item.hidden : false,
  };
}

function normalizeOptionalUrl(
  raw: string,
  options: { allowRelative?: boolean; fieldLabel: string }
): { value: string | null; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null };
  if (trimmed.toLowerCase().startsWith('data:image/')) {
    if (!options.allowRelative) {
      return { value: null, error: `${options.fieldLabel}: يجب أن يكون رابطًا يبدأ بـ https:// أو http://` };
    }
    return isSafeRasterDataImage(trimmed, 750_000)
      ? { value: trimmed }
      : { value: null, error: `${options.fieldLabel}: صيغة الصورة غير مدعومة (يُسمح بـ PNG أو JPEG أو WebP فقط).` };
  }
  if (
    options.allowRelative &&
    ((trimmed.startsWith('/') && !trimmed.startsWith('//')) || trimmed.startsWith('./')) &&
    !trimmed.includes('..')
  ) {
    return { value: trimmed };
  }
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate =
    !hasScheme && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        value: null,
        error: `${options.fieldLabel}: يجب أن يبدأ الرابط بـ https:// أو http://`,
      };
    }
    return { value: parsed.toString() };
  } catch {
    return {
      value: null,
      error: `${options.fieldLabel}: صيغة الرابط غير صحيحة (مثال: https://example.com)`,
    };
  }
}

const PAGE_SIZE = 15;

export interface TranslationReviewState {
  sourceDescription: string;
  draftArabicSynopsis: string;
  model?: string;
  replaceConfirmed: boolean;
}

export function isTranslationSourceStale(
  currentDescription: string,
  capturedSourceDescription: string
): boolean {
  return currentDescription.trim() !== capturedSourceDescription.trim();
}

export function validateReviewedArabicSynopsis(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return 'النبذة العربية المترجمة فارغة. يرجى كتابة نص عربي واضح أو إعادة التوليد.';
  }
  const arabicChars = trimmed.match(/[\u0600-\u06FF]/g) ?? [];
  if (arabicChars.length < 4) {
    return 'النص لا يحتوي على محتوى عربي كافٍ للحفظ. يرجى المراجعة أو إعادة التوليد.';
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || /```/.test(trimmed)) {
    return 'لا يمكن حفظ مخرجات بصيغة JSON أو Markdown في النبذة العربية.';
  }
  return null;
}

export function AdminAnimeManager({
  token,
  role,
  seasons,
  initialSeasonKey,
  initialFocusAnimeId,
  onDataChanged,
  onNotify,
}: AdminAnimeManagerProps) {
  const [seasonKey, setSeasonKey] = useState(initialSeasonKey);
  const [items, setItems] = useState<AnimeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState<'all' | AnimeCategory>('all');
  const [filterReview, setFilterReview] = useState<'all' | ContentReviewStatus>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'popularity' | 'title' | 'date' | 'status' | 'updated'>(
    'popularity'
  );
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkMoveTarget, setBulkMoveTarget] = useState(initialSeasonKey);

  const [formState, setFormState] = useState<AnimeFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [savingSynopsisOnly, setSavingSynopsisOnly] = useState(false);

  const [translatingSynopsis, setTranslatingSynopsis] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translateNotice, setTranslateNotice] = useState<string | null>(null);
  const [translationReview, setTranslationReview] = useState<TranslationReviewState | null>(null);
  const [appliedTranslationSource, setAppliedTranslationSource] = useState<{
    sourceDescription: string;
    appliedSynopsis: string;
  } | null>(null);
  const translateAbortRef = useRef<AbortController | null>(null);

  const [inspectedItem, setInspectedItem] = useState<AnimeItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    ids: number[];
    label: string;
  } | null>(null);

  const allowEdit = canEditContent(role);
  const allowAdmin = canManageAdmin(role);

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const lastFocusedRef = useRef<string | null>(null);

  const resetTranslationWorkflow = useCallback(() => {
    translateAbortRef.current?.abort();
    translateAbortRef.current = null;
    setTranslatingSynopsis(false);
    setTranslateError(null);
    setTranslateNotice(null);
    setTranslationReview(null);
    setAppliedTranslationSource(null);
  }, []);

  const formModalIdentity = formState ? `${formState.mode}:${formState.animeId ?? 'new'}` : 'closed';
  useEffect(() => {
    resetTranslationWorkflow();
  }, [formModalIdentity, resetTranslationWorkflow]);

  const loadSeason = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchSeasonData(seasonKey, { includeHidden: true, token });
      setItems(res.items);
      setSelectedIds([]);
      setPage(1);
    } catch (err) {
      const msg = (err as Error).message || 'تعذر تحميل بيانات الموسم من قاعدة البيانات.';
      setItems([]);
      setLoadError(msg);
      onNotifyRef.current(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [seasonKey, token]);

  const [isMergingMal, setIsMergingMal] = useState(false);
  const [isUpdatingSchedules, setIsUpdatingSchedules] = useState(false);

  const handleUpdateSchedules = async () => {
    if (!token) {
      onNotify('يرجى تسجيل الدخول كمسؤول أولاً لتحديث مواعيد العرض.', 'error');
      return;
    }
    try {
      setIsUpdatingSchedules(true);
      const res = await updateSeasonSchedules(seasonKey, { includeHidden: true, token });
      const summaryMsg = res.persistedToCloud
        ? res.updatedCount > 0
          ? `تم تحديث وحفظ مواعيد عرض ${res.updatedCount} أنمي في قاعدة البيانات (${res.unchangedCount} دون تغيير).`
          : `جميع مواعيد عرض الموسم محدثة بالفعل (${res.unchangedCount} عمل).`
        : `تم جلب مواعيد العرض لـ ${res.totalFetched} أنمي.`;
      onNotify(summaryMsg, 'success');
      await loadSeason();
      onDataChanged();
    } catch (err) {
      onNotify((err as Error).message || 'تعذر تحديث مواعيد العرض من AniList.', 'error');
    } finally {
      setIsUpdatingSchedules(false);
    }
  };

  const handleFetchCombined = async () => {
    if (!token) {
      onNotify('يرجى تسجيل الدخول كمسؤول أولاً لتنفيذ الجلب والدمج.', 'error');
      return;
    }
    try {
      setIsMergingMal(true);
      const res = await fetchCombinedSeasonData(seasonKey, token);
      if (res.success) {
        onNotify(`تم جلب ودمج بيانات AniList و MyAnimeList بنجاح. تم تحديث وتكملة ${res.mergedCount} عمل.`, 'success');
        await loadSeason();
        onDataChanged();
      }
    } catch (err) {
      onNotify((err as Error).message || 'تعذر جلب ودمج البيانات من AniList و MAL.', 'error');
    } finally {
      setIsMergingMal(false);
    }
  };

  useEffect(() => {
    setSeasonKey(initialSeasonKey);
  }, [initialSeasonKey]);

  useEffect(() => {
    loadSeason();
  }, [loadSeason]);

  useEffect(() => {
    if (!initialFocusAnimeId) {
      lastFocusedRef.current = null;
      return;
    }
    const focusKey = `${seasonKey}:${initialFocusAnimeId}`;
    if (lastFocusedRef.current === focusKey || items.length === 0) return;
    const target = items.find((i) => i.id === initialFocusAnimeId);
    if (target) {
      lastFocusedRef.current = focusKey;
      setFormError(null);
      setFormState(itemToForm(target, seasonKey, 'edit'));
    }
  }, [initialFocusAnimeId, items, seasonKey]);

  const filteredSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (filterCategory !== 'all' && item.category !== filterCategory) return false;
      const rev = item.reviewStatus || 'published';
      if (filterReview !== 'all' && rev !== filterReview) return false;
      const prod = String(item.productionStatus || item.status || 'NOT_YET_RELEASED');
      if (filterStatus !== 'all' && prod !== filterStatus) return false;
      if (q) {
        const hay = [
          item.arabicTitle ?? '',
          item.title.english ?? '',
          item.title.romaji,
          item.title.native ?? '',
          ...item.studios,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === 'title') {
        return getDisplayTitle(a).primary.localeCompare(getDisplayTitle(b).primary, 'ar');
      }
      if (sortBy === 'date') {
        const ad =
          (a.startDate.year ?? 9999) * 10000 +
          (a.startDate.month ?? 99) * 100 +
          (a.startDate.day ?? 99);
        const bd =
          (b.startDate.year ?? 9999) * 10000 +
          (b.startDate.month ?? 99) * 100 +
          (b.startDate.day ?? 99);
        return ad - bd;
      }
      if (sortBy === 'status') {
        return String(a.reviewStatus || 'published').localeCompare(
          String(b.reviewStatus || 'published')
        );
      }
      if (sortBy === 'updated') {
        const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return tb - ta;
      }
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.popularity - a.popularity;
    });
  }, [items, search, filterCategory, filterReview, filterStatus, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredSorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredSorted.slice(start, start + PAGE_SIZE);
  }, [filteredSorted, currentPage]);

  const toggleSelectRow = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectPage = () => {
    const pageIds = pagedItems.map((i) => i.id);
    const allSelected = pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState || !allowEdit) return;
    setFormError(null);

    if (
      appliedTranslationSource &&
      formState.arabicSynopsis.trim() === appliedTranslationSource.appliedSynopsis.trim() &&
      isTranslationSourceStale(formState.description, appliedTranslationSource.sourceDescription)
    ) {
      const staleMsg =
        'تغير الوصف الإنجليزي المصدري بعد توليد الترجمة. يرجى إعادة توليد الترجمة أو تعديل النبذة يدويًا قبل الحفظ.';
      setFormError(staleMsg);
      setTranslateError(staleMsg);
      onNotify(staleMsg, 'error');
      return;
    }

    const hasAnyTitle = Boolean(
      formState.arabicTitle.trim() ||
        formState.titleEnglish.trim() ||
        formState.titleRomaji.trim()
    );
    if (!hasAnyTitle) {
      const msg = 'يرجى إدخال اسم الأنمي (بالعربية أو الإنجليزية أو الروماجي) قبل الحفظ.';
      setFormError(msg);
      onNotify(msg, 'error');
      return;
    }

    const coverCheck = normalizeOptionalUrl(formState.coverImage, {
      allowRelative: true,
      fieldLabel: 'رابط الصورة الرئيسية',
    });
    if (coverCheck.error) {
      setFormError(coverCheck.error);
      onNotify(coverCheck.error, 'error');
      return;
    }

    const bannerCheck = normalizeOptionalUrl(formState.bannerImage, {
      allowRelative: true,
      fieldLabel: 'رابط صورة الخلفية',
    });
    if (bannerCheck.error) {
      setFormError(bannerCheck.error);
      onNotify(bannerCheck.error, 'error');
      return;
    }

    const siteCheck = normalizeOptionalUrl(formState.officialSiteUrl, {
      allowRelative: false,
      fieldLabel: 'رابط الموقع الرسمي',
    });
    if (siteCheck.error) {
      setFormError(siteCheck.error);
      onNotify(siteCheck.error, 'error');
      return;
    }

    const cleanedExternalLinks: ExternalLinkItem[] = [];
    for (let i = 0; i < formState.externalLinks.length; i++) {
      const lnk = formState.externalLinks[i];
      const lbl = lnk.label.trim();
      const rawUrl = lnk.url.trim();
      if (!lbl && !rawUrl) continue;
      if (!lbl || !rawUrl) {
        const msg = `الرابط الخارجي رقم ${i + 1}: يجب إدخال اسم المصدر والرابط معًا أو حذفه.`;
        setFormError(msg);
        onNotify(msg, 'error');
        return;
      }
      const checked = normalizeOptionalUrl(rawUrl, {
        allowRelative: false,
        fieldLabel: `الرابط الخارجي (${lbl})`,
      });
      if (checked.error || !checked.value) {
        const msg = checked.error || `الرابط الخارجي (${lbl}) غير صالح.`;
        setFormError(msg);
        onNotify(msg, 'error');
        return;
      }
      cleanedExternalLinks.push({ label: lbl, url: checked.value });
    }

    let parsedEpisodes: number | null = null;
    if (formState.episodes.trim() !== '') {
      const epNum = Number(formState.episodes.trim());
      if (!Number.isInteger(epNum) || epNum < 1) {
        const msg = 'عدد الحلقات يجب أن يكون رقمًا صحيحًا (1 فأكثر).';
        setFormError(msg);
        onNotify(msg, 'error');
        return;
      }
      parsedEpisodes = epNum;
    }

    let parsedScore: number | null = null;
    if (formState.score.trim() !== '') {
      const scNum = Number(formState.score.trim());
      if (!Number.isFinite(scNum) || scNum < 0 || scNum > 100) {
        const msg = 'التقييم يجب أن يكون رقمًا بين 0 و 100.';
        setFormError(msg);
        onNotify(msg, 'error');
        return;
      }
      parsedScore = scNum;
    }

    let parsedYear: number | null = null;
    if (formState.startYear.trim() !== '') {
      const yNum = Number(formState.startYear.trim());
      if (!Number.isInteger(yNum) || yNum < 1970 || yNum > 2040) {
        const msg = 'سنة العرض يجب أن تكون بين 1970 و 2040.';
        setFormError(msg);
        onNotify(msg, 'error');
        return;
      }
      parsedYear = yNum;
    }

    let parsedMonth: number | null = null;
    if (formState.startMonth.trim() !== '') {
      const mNum = Number(formState.startMonth.trim());
      if (!Number.isInteger(mNum) || mNum < 1 || mNum > 12) {
        const msg = 'الشهر يجب أن يكون رقمًا بين 1 و 12.';
        setFormError(msg);
        onNotify(msg, 'error');
        return;
      }
      parsedMonth = mNum;
    }

    let parsedDay: number | null = null;
    if (formState.startDay.trim() !== '') {
      const dNum = Number(formState.startDay.trim());
      if (!Number.isInteger(dNum) || dNum < 1 || dNum > 31) {
        const msg = 'اليوم يجب أن يكون رقمًا بين 1 و 31.';
        setFormError(msg);
        onNotify(msg, 'error');
        return;
      }
      parsedDay = dNum;
    }

    setSavingForm(true);

    const payload: AnimeUpsertPayload = {
      titleEnglish: formState.titleEnglish.trim() || null,
      titleRomaji:
        formState.titleRomaji.trim() ||
        formState.titleEnglish.trim() ||
        formState.arabicTitle.trim(),
      titleNative: formState.titleNative.trim() || null,
      arabicTitle: formState.arabicTitle.trim() || null,
      coverImage: coverCheck.value,
      bannerImage: bannerCheck.value,
      arabicSynopsis: formState.arabicSynopsis.trim() || null,
      description: formState.description.trim() || null,
      category: formState.category,
      format: formState.format || 'TV',
      genres: formState.genresText
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean),
      studios: formState.studiosText
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean),
      episodes: parsedEpisodes,
      episodesEstimated: parsedEpisodes === null,
      startYear: parsedYear,
      startMonth: parsedMonth,
      startDay: parsedDay,
      weekday: formState.weekday,
      broadcastOverride: formState.broadcastOverride.trim() || null,
      sourceMaterial: formState.sourceMaterial,
      productionStatus: formState.productionStatus,
      officialSiteUrl: siteCheck.value,
      externalLinks: cleanedExternalLinks,
      score: parsedScore,
      reviewStatus: formState.reviewStatus,
      pinned: formState.pinned,
      hidden: formState.hidden,
      targetSeasonKey: formState.targetSeasonKey,
    };

    try {
      const targetSeason = formState.targetSeasonKey || seasonKey;
      if (formState.mode === 'create' || formState.mode === 'clone') {
        await createAdminAnime(token, targetSeason, {
          ...payload,
          clonedFromId: formState.mode === 'clone' ? 1 : undefined,
        });
        onNotify(
          formState.mode === 'clone'
            ? 'تم استنساخ الأنمي وإنشاء سجل جديد بنجاح.'
            : 'تمت إضافة الأنمي الجديد وحفظه بنجاح.',
          'success'
        );
      } else if (formState.animeId) {
        await updateAdminAnime(token, seasonKey, formState.animeId, payload);
        onNotify('تم حفظ تعديلات الأنمي بنجاح.', 'success');
      }
      setFormError(null);
      setFormState(null);
      if (targetSeason !== seasonKey) {
        setSeasonKey(targetSeason);
      } else {
        await loadSeason();
      }
      onDataChanged();
    } catch (err) {
      const msg = (err as Error).message || 'تعذر حفظ البيانات. حاول مرة أخرى.';
      setFormError(msg);
      onNotify(msg, 'error');
    } finally {
      setSavingForm(false);
    }
  };

  const persistSynopsisFields = async (
    arabicSynopsisValue: string,
    descriptionValue: string
  ): Promise<boolean> => {
    if (!formState || formState.mode !== 'edit' || !formState.animeId || !allowEdit) return false;
    setFormError(null);
    setSavingSynopsisOnly(true);
    try {
      const verified = await updateAnimeSynopsisFields(seasonKey, formState.animeId, {
        arabicSynopsis: arabicSynopsisValue,
        description: descriptionValue,
      });
      setItems((prev) =>
        prev.map((item) =>
          item.id === verified.animeId
            ? {
                ...item,
                arabicSynopsis: verified.arabicSynopsis,
                description: verified.description,
                updatedAt: verified.updatedAt,
              }
            : item
        )
      );
      setFormState((prev) =>
        prev && prev.animeId === verified.animeId
          ? {
              ...prev,
              arabicSynopsis: verified.arabicSynopsis ?? '',
              description: verified.description ?? '',
            }
          : prev
      );
      setAppliedTranslationSource(null);
      setTranslationReview(null);
      setTranslateError(null);
      onNotify(
        'تم حفظ النبذة فقط (arabicSynopsis و description و updatedAt) والتحقق منها مباشرة من Firestore.',
        'success'
      );
      onDataChanged();
      return true;
    } catch (err) {
      const msg = formatFirestoreWriteErrorMessage(err);
      setFormError(msg);
      onNotify(msg, 'error');
      return false;
    } finally {
      setSavingSynopsisOnly(false);
    }
  };

  const handleSaveSynopsisOnly = async () => {
    if (!formState || formState.mode !== 'edit' || !formState.animeId || !allowEdit) return;
    if (
      appliedTranslationSource &&
      formState.arabicSynopsis.trim() === appliedTranslationSource.appliedSynopsis.trim() &&
      isTranslationSourceStale(formState.description, appliedTranslationSource.sourceDescription)
    ) {
      const staleMsg =
        'تغير الوصف الإنجليزي المصدري بعد توليد الترجمة. يرجى إعادة توليد الترجمة أو تعديل النبذة يدويًا قبل الحفظ.';
      setFormError(staleMsg);
      setTranslateError(staleMsg);
      onNotify(staleMsg, 'error');
      return;
    }
    await persistSynopsisFields(formState.arabicSynopsis, formState.description);
  };

  const handleTranslateSynopsisWithGemini = async (options?: { isRegenerate?: boolean }) => {
    if (!formState || !allowEdit) return;
    const sourceDescription = formState.description.trim();
    if (!sourceDescription) {
      const msg = 'لا توجد نبذة إنجليزية مصدرية للترجمة. يرجى إدخال الوصف الإنجليزي أولاً.';
      setTranslateError(msg);
      setTranslateNotice(null);
      onNotify(msg, 'error');
      return;
    }

    translateAbortRef.current?.abort();
    const controller = new AbortController();
    translateAbortRef.current = controller;

    setTranslatingSynopsis(true);
    setTranslateError(null);
    setTranslateNotice(null);

    try {
      const parsedGenres = formState.genresText
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await translateAnimeSynopsisWithGemini(
        token,
        {
          animeId: formState.animeId,
          title:
            formState.titleEnglish.trim() ||
            formState.titleRomaji.trim() ||
            formState.arabicTitle.trim() ||
            null,
          nativeTitle: formState.titleNative.trim() || null,
          description: sourceDescription,
          genres: parsedGenres,
        },
        { signal: controller.signal }
      );

      if (controller.signal.aborted) return;

      const validationMsg = validateReviewedArabicSynopsis(res.arabicSynopsis);
      if (validationMsg) {
        setTranslateError(validationMsg);
        onNotify(validationMsg, 'error');
        return;
      }

      setTranslationReview({
        sourceDescription: res.sourceDescription || sourceDescription,
        draftArabicSynopsis: res.arabicSynopsis,
        model: res.model,
        replaceConfirmed: false,
      });
      setTranslateNotice(
        options?.isRegenerate
          ? 'تمت إعادة توليد الترجمة العربية. يرجى مراجعتها قبل الاعتماد أو الحفظ.'
          : 'تم توليد مسودة الترجمة العربية بنجاح. يرجى مراجعتها قبل الاعتماد أو الحفظ (لم يتم الحفظ تلقائيًا).'
      );
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        setTranslateNotice('تم إلغاء طلب الترجمة.');
        return;
      }
      const msg =
        (err as Error).message || 'تعذر إتمام الترجمة عبر Gemini حاليًا. يرجى المحاولة مرة أخرى.';
      setTranslateError(msg);
      onNotify(msg, 'error');
    } finally {
      if (translateAbortRef.current === controller) {
        translateAbortRef.current = null;
      }
      setTranslatingSynopsis(false);
    }
  };

  const handleCancelActiveTranslation = () => {
    translateAbortRef.current?.abort();
    translateAbortRef.current = null;
    setTranslatingSynopsis(false);
    setTranslateError(null);
    setTranslateNotice('تم إلغاء طلب الترجمة دون تعديل النبذة الحالية.');
  };

  const validateAndPrepareReviewedDraft = (): string | null => {
    if (!formState || !translationReview) return null;
    if (isTranslationSourceStale(formState.description, translationReview.sourceDescription)) {
      const msg =
        'تغير الوصف الإنجليزي المصدري بعد توليد الترجمة. يرجى الضغط على "إعادة التوليد" لمطابقة النص الجديد قبل الاعتماد أو الحفظ.';
      setTranslateError(msg);
      onNotify(msg, 'error');
      return null;
    }

    const validationError = validateReviewedArabicSynopsis(translationReview.draftArabicSynopsis);
    if (validationError) {
      setTranslateError(validationError);
      onNotify(validationError, 'error');
      return null;
    }

    const hasExistingArabicSynopsis = formState.arabicSynopsis.trim().length > 0;
    if (hasExistingArabicSynopsis && !translationReview.replaceConfirmed) {
      const msg =
        'توجد نبذة عربية حالية. يرجى تأكيد خيار الاستبدال أولاً قبل استبدال النبذة الموجودة.';
      setTranslateError(msg);
      onNotify(msg, 'error');
      return null;
    }

    return translationReview.draftArabicSynopsis.trim();
  };

  const handleApplyTranslationToField = () => {
    if (!formState || !translationReview || !allowEdit) return;
    const cleanDraft = validateAndPrepareReviewedDraft();
    if (!cleanDraft) return;

    const capturedSource = translationReview.sourceDescription;
    setFormState((prev) => (prev ? { ...prev, arabicSynopsis: cleanDraft } : prev));
    setAppliedTranslationSource({
      sourceDescription: capturedSource,
      appliedSynopsis: cleanDraft,
    });
    setTranslationReview(null);
    setTranslateError(null);
    setTranslateNotice(
      'تم اعتماد الترجمة المراجعة في حقل النبذة العربية. اضغط "حفظ النبذة فقط" أو "حفظ البيانات" لحفظها في Firestore.'
    );
  };

  const handleApproveAndSaveReviewedSynopsis = async () => {
    if (!formState || !translationReview || formState.mode !== 'edit' || !formState.animeId || !allowEdit) {
      return;
    }
    const cleanDraft = validateAndPrepareReviewedDraft();
    if (!cleanDraft) return;

    const saved = await persistSynopsisFields(cleanDraft, formState.description);
    if (saved) {
      setTranslateNotice('تم اعتماد الترجمة المراجعة وحفظها في Firestore بنجاح.');
    }
  };

  const handleCancelTranslationReview = () => {
    setTranslationReview(null);
    setTranslateError(null);
    setTranslateNotice('تم إلغاء مراجعة الترجمة دون تعديل النبذة الحالية.');
  };

  const handleQuickToggle = async (
    item: AnimeItem,
    field: 'pinned' | 'hidden'
  ) => {
    if (!allowEdit) return;
    try {
      await updateAdminAnime(token, seasonKey, item.id, {
        [field]: !item[field],
      });
      await loadSeason();
      onDataChanged();
      onNotify(
        field === 'pinned'
          ? !item.pinned
            ? 'تم تثبيت العمل في المقدمة.'
            : 'تم إلغاء التثبيت.'
          : !item.hidden
            ? 'تم إخفاء العمل عن الزوار.'
            : 'تم إظهار العمل للزوار.',
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleBulkRun = async (
    action:
      | 'publish'
      | 'in_review'
      | 'needs_update'
      | 'pin'
      | 'unpin'
      | 'hide'
      | 'show'
      | 'move'
  ) => {
    if (selectedIds.length === 0) return;
    try {
      await bulkAnimeAction(
        token,
        seasonKey,
        selectedIds,
        action,
        action === 'move' ? bulkMoveTarget : undefined
      );
      onNotify(`تم تنفيذ العملية الجماعية على ${selectedIds.length} أنمي.`, 'success');
      await loadSeason();
      onDataChanged();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      if (confirmDelete.ids.length === 1) {
        await deleteAdminAnime(token, seasonKey, confirmDelete.ids[0]);
      } else {
        await bulkAnimeAction(token, seasonKey, confirmDelete.ids, 'delete');
      }
      onNotify(`تم حذف ${confirmDelete.ids.length} سجل بنجاح.`, 'success');
      setConfirmDelete(null);
      await loadSeason();
      onDataChanged();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleExportJson = () => {
    downloadTextFile(
      `otakuflqma-${seasonKey.toLowerCase()}-anime.json`,
      JSON.stringify(filteredSorted, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify('تم تصدير قائمة الأنميات بصيغة JSON.', 'success');
  };

  const handleExportCsv = () => {
    const headers = [
      'id',
      'arabicTitle',
      'titleEnglish',
      'titleRomaji',
      'category',
      'format',
      'episodes',
      'studios',
      'season',
      'seasonYear',
      'productionStatus',
      'reviewStatus',
      'pinned',
      'hidden',
    ];
    const rows = filteredSorted.map((item) =>
      [
        item.id,
        item.arabicTitle ?? '',
        item.title.english ?? '',
        item.title.romaji,
        item.category,
        item.format ?? '',
        item.episodes ?? '',
        item.studios.join(' | '),
        item.season,
        item.seasonYear,
        item.productionStatus ?? item.status ?? '',
        item.reviewStatus ?? 'published',
        item.pinned,
        item.hidden,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    downloadTextFile(
      `otakuflqma-${seasonKey.toLowerCase()}-anime.csv`,
      '\uFEFF' + [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8'
    );
    onNotify('تم تصدير الجدول بصيغة CSV.', 'success');
  };

  return (
    <div className="space-y-5">
      {/* Header + Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            إدارة الأنميات ({filteredSorted.length})
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            إضافة وتعديل وحذف واستنساخ أعمال المواسم، مع التحكم بحالات المراجعة والعمليات الجماعية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white px-3 py-2 text-xs font-semibold text-[#101318] hover:border-[#9A721E] dark:border-white/15 dark:bg-[#181B22] dark:text-[#F5F5F5] min-h-[42px] sm:min-h-[38px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white px-3 py-2 text-xs font-semibold text-[#101318] hover:border-[#9A721E] dark:border-white/15 dark:bg-[#181B22] dark:text-[#F5F5F5] min-h-[42px] sm:min-h-[38px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>JSON</span>
          </button>

          {allowEdit && (
            <button
              type="button"
              disabled={isUpdatingSchedules || isMergingMal}
              onClick={() => void handleUpdateSchedules()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#9A721E]/45 bg-[#9A721E]/10 px-3 py-2 text-xs font-bold text-[#8A6B22] hover:bg-[#9A721E]/20 disabled:opacity-50 dark:border-[#D4AF37]/45 dark:bg-[#D4AF37]/10 dark:text-[#F2D27A] min-h-[42px] sm:min-h-[38px]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isUpdatingSchedules ? 'animate-spin' : ''}`} />
              <span>{isUpdatingSchedules ? 'جاري تحديث المواعيد...' : 'تحديث مواعيد العرض'}</span>
            </button>
          )}

          {allowEdit && (
            <button
              type="button"
              disabled={isMergingMal || isUpdatingSchedules}
              onClick={() => void handleFetchCombined()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E60066]/40 bg-[#E60066]/10 px-3 py-2 text-xs font-bold text-[#E60066] hover:bg-[#E60066]/20 disabled:opacity-50 dark:text-[#FF4D94] min-h-[42px] sm:min-h-[38px]"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${isMergingMal ? 'animate-spin' : ''}`} />
              <span>{isMergingMal ? 'جاري الجلب والدمج...' : 'جلب ودمج (AniList + MAL)'}</span>
            </button>
          )}

          {allowEdit && (
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setFormState(createEmptyForm(seasonKey));
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E60066] px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#FF1A75] min-h-[44px] sm:min-h-[38px] w-full sm:w-auto justify-center"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة أنمي جديد</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-3.5 sm:p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4B5563] dark:text-[#BEBBB5]" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="ابحث بالاسم العربي أو الإنجليزي أو الاستوديو..."
            className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] py-2 pr-9 pl-3 text-xs sm:text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5] min-h-[44px] sm:min-h-[40px]"
          />
        </div>

        <select
          aria-label="اختيار الموسم"
          value={seasonKey}
          onChange={(e) => setSeasonKey(e.target.value)}
          className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs sm:text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5] min-h-[44px] sm:min-h-[40px]"
        >
          {seasons.map((s) => (
            <option key={s.key} value={s.key}>
              {s.fullLabel}
            </option>
          ))}
        </select>

        <select
          aria-label="تصفية حسب النوع"
          value={filterCategory}
          onChange={(e) => {
            setFilterCategory(e.target.value as 'all' | AnimeCategory);
            setPage(1);
          }}
          className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs sm:text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5] min-h-[44px] sm:min-h-[40px]"
        >
          <option value="all">كل الأنواع</option>
          {(Object.keys(CATEGORY_LABELS_AR) as AnimeCategory[]).map((cat) => (
            <option key={cat} value={cat}>
              {CATEGORY_LABELS_AR[cat]}
            </option>
          ))}
        </select>

        <select
          aria-label="تصفية حسب حالة المراجعة"
          value={filterReview}
          onChange={(e) => {
            setFilterReview(e.target.value as 'all' | ContentReviewStatus);
            setPage(1);
          }}
          className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs sm:text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5] min-h-[44px] sm:min-h-[40px]"
        >
          <option value="all">كل حالات المراجعة</option>
          {(Object.keys(REVIEW_STATUS_LABELS) as ContentReviewStatus[]).map((st) => (
            <option key={st} value={st}>
              {REVIEW_STATUS_LABELS[st]}
            </option>
          ))}
        </select>

        <select
          aria-label="ترتيب النتائج"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs sm:text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5] min-h-[44px] sm:min-h-[40px]"
        >
          <option value="popularity">الشعبية والمثبت</option>
          <option value="title">الاسم (أبجديًا)</option>
          <option value="date">تاريخ العرض</option>
          <option value="status">حالة المراجعة</option>
          <option value="updated">آخر تحديث</option>
        </select>
      </div>

      {/* Bulk Actions Bar */}
      {selectedIds.length > 0 && allowEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E60066]/45 bg-[#E60066]/8 dark:bg-[#E60066]/14 px-4 py-3">
          <span className="font-mono-nums text-xs font-bold text-[#101318] dark:text-[#F5F5F5]">
            تم تحديد {selectedIds.length} أنمي
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleBulkRun('publish')}
              className="min-h-[38px] sm:min-h-0 rounded-md bg-emerald-600 px-3 sm:px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              نشر
            </button>
            <button
              type="button"
              onClick={() => handleBulkRun('needs_update')}
              className="min-h-[38px] sm:min-h-0 rounded-md bg-amber-600 px-3 sm:px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
            >
              يحتاج تحديث
            </button>
            <button
              type="button"
              onClick={() => handleBulkRun('pin')}
              className="min-h-[38px] sm:min-h-0 rounded-md border border-[#9A721E]/50 bg-white dark:bg-[#181B22] px-3 sm:px-2.5 py-1.5 text-xs font-semibold text-[#9A721E] dark:text-[#D4AF65]"
            >
              تثبيت
            </button>
            <button
              type="button"
              onClick={() => handleBulkRun('hide')}
              className="min-h-[38px] sm:min-h-0 rounded-md border border-[#101318]/15 bg-white dark:bg-[#181B22] px-3 sm:px-2.5 py-1.5 text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]"
            >
              إخفاء
            </button>
            {allowAdmin && (
              <>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="نقل المحدد إلى موسم"
                    value={bulkMoveTarget}
                    onChange={(e) => setBulkMoveTarget(e.target.value)}
                    className="min-h-[38px] sm:min-h-0 rounded-md border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#101318] px-2 py-1 text-xs"
                  >
                    {seasons.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.labelAr}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleBulkRun('move')}
                    className="min-h-[38px] sm:min-h-0 rounded-md bg-[#181B22] px-3 sm:px-2.5 py-1.5 text-xs font-semibold text-[#D4AF65] border border-[#D4AF65]/40"
                  >
                    نقل
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setConfirmDelete({
                      ids: selectedIds,
                      label: `${selectedIds.length} أنمي محدد`,
                    })
                  }
                  className="min-h-[38px] sm:min-h-0 rounded-md bg-rose-600 px-3 sm:px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  حذف المحدد
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* High-Density Data Table */}
      <div className="overflow-hidden rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22]">
        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded-lg bg-[#EFF1F5] dark:bg-[#101318]"
              />
            ))}
          </div>
        ) : loadError ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => void loadSeason()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white hover:bg-[#FF1A75]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        ) : filteredSorted.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-[#101318] dark:text-[#F5F5F5]">
              لا توجد أنميات مطابقة للتصفية الحالية في هذا الموسم.
            </p>
            {allowEdit && (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setFormState(createEmptyForm(seasonKey));
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة أنمي جديد</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[#101318]/10 bg-[#F6F7F9] text-[#4B5563] dark:border-white/10 dark:bg-[#101318]/70 dark:text-[#BEBBB5]">
                <tr>
                  <th className="w-10 px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      aria-label="تحديد كل الصفوف"
                      checked={
                        pagedItems.length > 0 &&
                        pagedItems.every((i) => selectedIds.includes(i.id))
                      }
                      onChange={toggleSelectPage}
                      className="h-4 w-4 accent-[#E60066]"
                    />
                  </th>
                  <th className="px-3 py-3 font-semibold">الأنمي</th>
                  <th className="px-3 py-3 font-semibold">النوع / الاستوديو</th>
                  <th className="px-3 py-3 font-semibold">موعد العرض</th>
                  <th className="px-3 py-3 font-semibold">حالة المراجعة</th>
                  <th className="px-3 py-3 font-semibold">الشعبية</th>
                  <th className="px-3 py-3 font-semibold text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#101318]/8 dark:divide-white/[0.07]">
                {pagedItems.map((item) => {
                  const { primary, secondary } = getDisplayTitle(item);
                  const releaseMeta = getReleaseStatusMeta(
                    item.startDate,
                    item.datePrecision,
                    item.broadcastOverride
                  );
                  const rev = item.reviewStatus || 'published';
                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-[#F6F7F9]/80 dark:hover:bg-white/[0.03] transition-colors ${
                        item.hidden ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          aria-label={`تحديد ${primary}`}
                          checked={selectedIds.includes(item.id)}
                          onChange={() => toggleSelectRow(item.id)}
                          className="h-4 w-4 accent-[#E60066]"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-3 min-w-[200px] max-w-[300px]">
                          <div className="h-12 w-9 shrink-0 overflow-hidden rounded bg-[#EFF1F5] dark:bg-[#101318]">
                            {item.coverImage && (
                              <img
                                src={item.coverImage}
                                alt={primary}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover object-top"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-display font-bold text-[#101318] dark:text-[#F5F5F5] truncate">
                              {primary}
                            </p>
                            <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5] truncate" dir="ltr">
                              {secondary || item.title.romaji}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="font-semibold text-[#101318] dark:text-[#F5F5F5]">
                          {CATEGORY_LABELS_AR[item.category]}
                        </p>
                        <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5] truncate max-w-[140px]">
                          {item.studios[0] || 'غير معلن'}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="font-medium text-[#101318] dark:text-[#F5F5F5]">
                          {releaseMeta.dateText}
                        </p>
                        <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                          {releaseMeta.statusLabel}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            REVIEW_STATUS_BADGE_CLASSES[rev]
                          }`}
                        >
                          {REVIEW_STATUS_LABELS[rev]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono-nums text-[#101318] dark:text-[#F5F5F5] tabular-nums whitespace-nowrap">
                        {item.popularity.toLocaleString('en-US')}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectedItem(item)}
                            title="عرض التفاصيل"
                            aria-label={`عرض تفاصيل ${primary}`}
                            className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md sm:p-1.5 text-[#4B5563] hover:bg-[#EFF1F5] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:bg-white/10 dark:hover:text-[#F5F5F5]"
                          >
                            <Eye className="h-4 w-4" />
                          </button>

                          {allowEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleQuickToggle(item, 'pinned')}
                                title={item.pinned ? 'إلغاء التثبيت' : 'تثبيت'}
                                aria-label={`تثبيت ${primary}`}
                                className={`inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md sm:p-1.5 ${
                                  item.pinned
                                    ? 'text-[#D4AF65] bg-[#D4AF65]/15'
                                    : 'text-[#4B5563] hover:bg-[#EFF1F5] dark:text-[#BEBBB5] dark:hover:bg-white/10'
                                }`}
                              >
                                <Pin className="h-4 w-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleQuickToggle(item, 'hidden')}
                                title={item.hidden ? 'إظهار' : 'إخفاء'}
                                aria-label={`إخفاء ${primary}`}
                                className={`inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md sm:p-1.5 ${
                                  item.hidden
                                    ? 'text-[#FF1A75] bg-[#E60066]/15'
                                    : 'text-[#4B5563] hover:bg-[#EFF1F5] dark:text-[#BEBBB5] dark:hover:bg-white/10'
                                }`}
                              >
                                {item.hidden ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <CheckCircle2 className="h-4 w-4" />
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setFormError(null);
                                  setFormState(itemToForm(item, seasonKey, 'edit'));
                                }}
                                title="تعديل كامل"
                                aria-label={`تعديل ${primary}`}
                                className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md sm:p-1.5 text-[#4B5563] hover:bg-[#EFF1F5] hover:text-[#9A721E] dark:text-[#BEBBB5] dark:hover:bg-white/10 dark:hover:text-[#D4AF65]"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setFormError(null);
                                  setFormState(itemToForm(item, seasonKey, 'clone'));
                                }}
                                title="استنساخ سجل مشابه"
                                aria-label={`استنساخ ${primary}`}
                                className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md sm:p-1.5 text-[#4B5563] hover:bg-[#EFF1F5] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:bg-white/10 dark:hover:text-[#F5F5F5]"
                              >
                                <Copy className="h-4 w-4" />
                              </button>
                            </>
                          )}

                          {allowAdmin && (
                            <>
                              {!item.isCustom && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await resetAnimeOverrideApi(token, seasonKey, item.id);
                                      await loadSeason();
                                      onDataChanged();
                                      onNotify('تمت استعادة البيانات الأصلية.', 'success');
                                    } catch (err) {
                                      onNotify((err as Error).message || 'تعذر استعادة البيانات الأصلية.', 'error');
                                    }
                                  }}
                                  title="استعادة الأصل"
                                  aria-label={`استعادة الأصل ${primary}`}
                                  className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md sm:p-1.5 text-[#4B5563] hover:bg-[#EFF1F5] dark:text-[#BEBBB5] dark:hover:bg-white/10"
                                >
                                  <RotateCcw className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({ ids: [item.id], label: primary })
                                }
                                title="حذف الأنمي"
                                aria-label={`حذف ${primary}`}
                                className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md sm:p-1.5 text-rose-600 hover:bg-rose-500/15 dark:text-rose-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#101318]/10 dark:border-white/10 px-4 py-3 text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            <span className="font-mono-nums tabular-nums">
              صفحة {currentPage} من {totalPages} · {filteredSorted.length} سجل
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-md border border-[#101318]/15 dark:border-white/15 disabled:opacity-40"
                aria-label="الصفحة السابقة"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-md border border-[#101318]/15 dark:border-white/15 disabled:opacity-40"
                aria-label="الصفحة التالية"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit / Clone Anime Modal */}
      {formState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="anime-cms-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 sm:p-5 backdrop-blur-sm"
        >
          <form
            noValidate
            onSubmit={handleSaveForm}
            className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] p-4 sm:p-6 space-y-4 sm:space-y-5"
          >
            <div className="flex items-center justify-between border-b border-[#101318]/10 dark:border-white/10 pb-3">
              <h3
                id="anime-cms-modal-title"
                className="font-display text-base sm:text-lg font-bold text-[#101318] dark:text-[#F5F5F5]"
              >
                {formState.mode === 'create'
                  ? 'إضافة أنمي جديد'
                  : formState.mode === 'clone'
                    ? 'استنساخ سجل أنمي جديد'
                    : `تعديل بيانات: ${formState.arabicTitle || formState.titleEnglish || formState.titleRomaji}`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setFormState(null);
                }}
                aria-label="إغلاق النافذة"
                className="inline-flex h-10 w-10 sm:h-auto sm:w-auto items-center justify-center rounded-lg sm:p-1.5 text-[#4B5563] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:text-[#F5F5F5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/45 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                <span>{formError}</span>
              </div>
            )}

            {/* Titles & Images */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  الاسم العربي *
                </label>
                <input
                  type="text"
                  value={formState.arabicTitle}
                  onChange={(e) =>
                    setFormState({ ...formState, arabicTitle: e.target.value })
                  }
                  placeholder="الاسم العربي الرسمي للأنمي"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  الاسم الإنجليزي *
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={formState.titleEnglish}
                  onChange={(e) =>
                    setFormState({ ...formState, titleEnglish: e.target.value })
                  }
                  placeholder="Official English Title"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  الاسم بالروماجي (Romaji)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={formState.titleRomaji}
                  onChange={(e) =>
                    setFormState({ ...formState, titleRomaji: e.target.value })
                  }
                  placeholder="Romaji Title"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  الاسم الياباني الأصلي (Native)
                </label>
                <input
                  type="text"
                  dir="auto"
                  value={formState.titleNative}
                  onChange={(e) =>
                    setFormState({ ...formState, titleNative: e.target.value })
                  }
                  placeholder="日本語タイトル"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  رابط الصورة الرئيسية (Cover URL)
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={formState.coverImage}
                  onChange={(e) =>
                    setFormState({ ...formState, coverImage: e.target.value })
                  }
                  placeholder="https://..."
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  رابط صورة الخلفية (Banner URL)
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={formState.bannerImage}
                  onChange={(e) =>
                    setFormState({ ...formState, bannerImage: e.target.value })
                  }
                  placeholder="https://..."
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  الموسم والسنة
                </label>
                <select
                  value={formState.targetSeasonKey}
                  onChange={(e) =>
                    setFormState({ ...formState, targetSeasonKey: e.target.value })
                  }
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                >
                  {seasons.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.labelAr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  التصنيف التحريري
                </label>
                <select
                  value={formState.category}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      category: e.target.value as AnimeCategory,
                    })
                  }
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                >
                  {(Object.keys(CATEGORY_LABELS_AR) as AnimeCategory[]).map((k) => (
                    <option key={k} value={k}>
                      {CATEGORY_LABELS_AR[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  الصيغة (Format)
                </label>
                <select
                  value={formState.format}
                  onChange={(e) => setFormState({ ...formState, format: e.target.value })}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                >
                  <option value="TV">TV</option>
                  <option value="MOVIE">MOVIE</option>
                  <option value="ONA">ONA</option>
                  <option value="OVA">OVA</option>
                  <option value="TV_SHORT">TV_SHORT</option>
                  <option value="SPECIAL">SPECIAL</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  عدد الحلقات
                </label>
                <input
                  type="number"
                  min={1}
                  value={formState.episodes}
                  onChange={(e) => setFormState({ ...formState, episodes: e.target.value })}
                  placeholder="غير معلن"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  المصدر الأصلي
                </label>
                <select
                  value={formState.sourceMaterial}
                  onChange={(e) =>
                    setFormState({ ...formState, sourceMaterial: e.target.value })
                  }
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                >
                  {Object.entries(SOURCE_MATERIAL_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  حالة الإنتاج
                </label>
                <select
                  value={formState.productionStatus}
                  onChange={(e) =>
                    setFormState({ ...formState, productionStatus: e.target.value })
                  }
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                >
                  {Object.entries(PRODUCTION_STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  حالة المراجعة
                </label>
                <select
                  value={formState.reviewStatus}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      reviewStatus: e.target.value as ContentReviewStatus,
                    })
                  }
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                >
                  {(Object.keys(REVIEW_STATUS_LABELS) as ContentReviewStatus[]).map((k) => (
                    <option key={k} value={k}>
                      {REVIEW_STATUS_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  التقييم (0 - 100)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={formState.score}
                  onChange={(e) => setFormState({ ...formState, score: e.target.value })}
                  placeholder="مثال: 84"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            {/* Schedule, Studios, Genres */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-5">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  سنة العرض
                </label>
                <input
                  type="number"
                  value={formState.startYear}
                  onChange={(e) => setFormState({ ...formState, startYear: e.target.value })}
                  placeholder="2027"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  الشهر
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={formState.startMonth}
                  onChange={(e) => setFormState({ ...formState, startMonth: e.target.value })}
                  placeholder="1-12"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  اليوم
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={formState.startDay}
                  onChange={(e) => setFormState({ ...formState, startDay: e.target.value })}
                  placeholder="1-31"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  يوم البث الأسبوعي
                </label>
                <select
                  value={formState.weekday}
                  onChange={(e) =>
                    setFormState({ ...formState, weekday: e.target.value as WeekdayKey })
                  }
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                >
                  {(Object.keys(WEEKDAY_LABELS_AR) as WeekdayKey[]).map((d) => (
                    <option key={d} value={d}>
                      {WEEKDAY_LABELS_AR[d]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  موعد عرض مخصص
                </label>
                <input
                  type="text"
                  value={formState.broadcastOverride}
                  onChange={(e) =>
                    setFormState({ ...formState, broadcastOverride: e.target.value })
                  }
                  placeholder="مثال: 9 يناير 2027"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  الاستوديو (مفصول بفاصلة)
                </label>
                <input
                  type="text"
                  value={formState.studiosText}
                  onChange={(e) => setFormState({ ...formState, studiosText: e.target.value })}
                  placeholder="A-1 Pictures, MAPPA"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  التصنيفات (Genres مفصولة بفاصلة)
                </label>
                <input
                  type="text"
                  value={formState.genresText}
                  onChange={(e) => setFormState({ ...formState, genresText: e.target.value })}
                  placeholder="Action, Fantasy, Drama"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  رابط الموقع الرسمي
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={formState.officialSiteUrl}
                  onChange={(e) =>
                    setFormState({ ...formState, officialSiteUrl: e.target.value })
                  }
                  placeholder="https://example.com"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            {/* External Links */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                  روابط المصادر الخارجية
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setFormState({
                      ...formState,
                      externalLinks: [...formState.externalLinks, { label: '', url: '' }],
                    })
                  }
                  className="text-xs font-semibold text-[#9A721E] dark:text-[#D4AF65] hover:underline"
                >
                  + إضافة رابط
                </button>
              </div>
              {formState.externalLinks.map((lnk, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    type="text"
                    value={lnk.label}
                    onChange={(e) => {
                      const next = [...formState.externalLinks];
                      next[idx] = { ...next[idx], label: e.target.value };
                      setFormState({ ...formState, externalLinks: next });
                    }}
                    placeholder="اسم المصدر (مثال: AniList)"
                    className="sm:col-span-4 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                  />
                  <input
                    type="url"
                    dir="ltr"
                    value={lnk.url}
                    onChange={(e) => {
                      const next = [...formState.externalLinks];
                      next[idx] = { ...next[idx], url: e.target.value };
                      setFormState({ ...formState, externalLinks: next });
                    }}
                    placeholder="https://..."
                    className="sm:col-span-7 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setFormState({
                        ...formState,
                        externalLinks: formState.externalLinks.filter((_, i) => i !== idx),
                      })
                    }
                    className="rounded-lg border border-rose-500/30 px-2 py-1 text-xs text-rose-500"
                  >
                    حذف
                  </button>
                </div>
              ))}
            </div>

            {/* Synopsis & Gemini Translation Workflow */}
            <div className="space-y-3">
              {allowEdit && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4AF65]/30 bg-[#D4AF65]/8 px-3.5 py-2.5">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-[#101318] dark:text-[#F5F5F5]">
                      ترجمة النبذة بالعربية بالذكاء الاصطناعي (Gemini)
                    </p>
                    <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                      تُعرض النتيجة للمراجعة والتعديل أولاً ولا تُحفظ أو تستبدل النبذة الحالية تلقائيًا.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="translate-synopsis-gemini-btn"
                      disabled={translatingSynopsis || savingSynopsisOnly || savingForm}
                      onClick={() => handleTranslateSynopsisWithGemini()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E60066] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#FF1A75] disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {translatingSynopsis
                          ? 'جاري الترجمة عبر Gemini...'
                          : 'ترجمة النبذة للعربية باستخدام Gemini'}
                      </span>
                    </button>
                    {translatingSynopsis && (
                      <button
                        type="button"
                        data-testid="cancel-translate-request-btn"
                        onClick={handleCancelActiveTranslation}
                        className="rounded-lg border border-[#101318]/20 px-3 py-1.5 text-xs font-semibold text-[#101318] hover:bg-black/5 dark:border-white/20 dark:text-[#F5F5F5] dark:hover:bg-white/10"
                      >
                        إلغاء الطلب
                      </button>
                    )}
                  </div>
                </div>
              )}

              {translateError && (
                <div
                  role="alert"
                  data-testid="gemini-translate-error"
                  className="flex items-start gap-2 rounded-xl border border-rose-500/45 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <span>{translateError}</span>
                </div>
              )}

              {translateNotice && !translateError && (
                <div
                  role="status"
                  data-testid="gemini-translate-notice"
                  className="flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                  <span>{translateNotice}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                    الوصف والنبذة بالعربية
                  </label>
                  <textarea
                    rows={4}
                    value={formState.arabicSynopsis}
                    onChange={(e) => {
                      setFormState({ ...formState, arabicSynopsis: e.target.value });
                      if (appliedTranslationSource) {
                        setAppliedTranslationSource(null);
                      }
                    }}
                    placeholder="نبذة القصة بالعربية..."
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs sm:text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5]">
                    الوصف الإنجليزي / المصدري
                  </label>
                  <textarea
                    rows={4}
                    dir="ltr"
                    value={formState.description}
                    onChange={(e) =>
                      setFormState({ ...formState, description: e.target.value })
                    }
                    placeholder="Original synopsis..."
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs sm:text-sm text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                  />
                </div>
              </div>

              {translationReview && allowEdit && (() => {
                const isReviewSourceStale = isTranslationSourceStale(
                  formState.description,
                  translationReview.sourceDescription
                );
                const hasExistingArabicSynopsis = formState.arabicSynopsis.trim().length > 0;
                const needsConfirmBlock = hasExistingArabicSynopsis && !translationReview.replaceConfirmed;

                return (
                  <div
                    data-testid="gemini-translation-review"
                    className="space-y-3 rounded-xl border border-[#D4AF65]/50 bg-[#1E222B]/5 p-4 dark:bg-[#101318]/85"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-[#D4AF65]" />
                        <h4 className="text-xs sm:text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                          مراجعة النبذة العربية المولدة قبل الحفظ
                        </h4>
                      </div>
                      {translationReview.model && (
                        <span className="text-[11px] font-medium text-[#4B5563] dark:text-[#9297A2]">
                          النموذج: {translationReview.model}
                        </span>
                      )}
                    </div>

                    {isReviewSourceStale && (
                      <div
                        role="alert"
                        data-testid="gemini-stale-source-warning"
                        className="flex items-start gap-2 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200"
                      >
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        <span>
                          تم تعديل الوصف الإنجليزي المصدري بعد توليد هذه الترجمة. يرجى الضغط على «إعادة التوليد» لتحديث الترجمة قبل الاعتماد أو الحفظ.
                        </span>
                      </div>
                    )}

                    <div className="space-y-1">
                      <label
                        htmlFor="gemini-translation-draft-textarea"
                        className="block text-xs font-medium text-[#4B5563] dark:text-[#D4D2CD]"
                      >
                        مسودة الترجمة العربية (قابلة للتعديل اليدوي قبل الاعتماد)
                      </label>
                      <textarea
                        id="gemini-translation-draft-textarea"
                        data-testid="gemini-translation-draft"
                        rows={4}
                        value={translationReview.draftArabicSynopsis}
                        onChange={(e) => {
                          setTranslateError(null);
                          setTranslationReview((prev) =>
                            prev ? { ...prev, draftArabicSynopsis: e.target.value } : prev
                          );
                        }}
                        className="w-full rounded-lg border border-[#D4AF65]/40 bg-white px-3 py-2 text-xs sm:text-sm text-[#101318] dark:bg-[#181B22] dark:text-[#F5F5F5]"
                      />
                    </div>

                    {hasExistingArabicSynopsis && (
                      <label className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
                        <input
                          type="checkbox"
                          data-testid="confirm-replace-arabic-synopsis"
                          checked={translationReview.replaceConfirmed}
                          onChange={(e) => {
                            setTranslateError(null);
                            setTranslationReview((prev) =>
                              prev ? { ...prev, replaceConfirmed: e.target.checked } : prev
                            );
                          }}
                          className="mt-0.5 h-4 w-4 accent-[#E60066]"
                        />
                        <span>
                          توجد نبذة عربية حالية محفوظة في الحقل أعلاه — أؤكد رغبتي في استبدالها بهذه الترجمة المراجعة.
                        </span>
                      </label>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="regenerate-gemini-translation-btn"
                          disabled={translatingSynopsis || savingSynopsisOnly || savingForm}
                          onClick={() => handleTranslateSynopsisWithGemini({ isRegenerate: true })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#101318]/20 px-3 py-1.5 text-xs font-semibold text-[#101318] hover:bg-black/5 disabled:opacity-50 dark:border-white/20 dark:text-[#F5F5F5] dark:hover:bg-white/10"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>إعادة التوليد</span>
                        </button>
                        <button
                          type="button"
                          data-testid="cancel-gemini-translation-btn"
                          disabled={savingSynopsisOnly || savingForm}
                          onClick={handleCancelTranslationReview}
                          className="rounded-lg border border-[#101318]/20 px-3 py-1.5 text-xs font-semibold text-[#4B5563] hover:bg-black/5 disabled:opacity-50 dark:border-white/20 dark:text-[#BEBBB5] dark:hover:bg-white/10"
                        >
                          إلغاء
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="apply-gemini-translation-btn"
                          disabled={
                            translatingSynopsis ||
                            savingSynopsisOnly ||
                            savingForm ||
                            isReviewSourceStale ||
                            needsConfirmBlock
                          }
                          onClick={handleApplyTranslationToField}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4AF65]/60 bg-[#D4AF65]/20 px-3.5 py-1.5 text-xs font-bold text-[#8A6B22] hover:bg-[#D4AF65]/30 disabled:opacity-50 dark:text-[#F2D27A]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>اعتماد في حقل النبذة</span>
                        </button>
                        {formState.mode === 'edit' && formState.animeId && (
                          <button
                            type="button"
                            data-testid="save-reviewed-synopsis-btn"
                            disabled={
                              translatingSynopsis ||
                              savingSynopsisOnly ||
                              savingForm ||
                              isReviewSourceStale ||
                              needsConfirmBlock
                            }
                            onClick={handleApproveAndSaveReviewedSynopsis}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E60066] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {savingSynopsisOnly
                                ? 'جاري الحفظ...'
                                : 'اعتماد وحفظ في Firestore الآن'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {formState.mode === 'edit' && formState.animeId && allowEdit && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#101318]/10 bg-[#F6F7F9]/70 px-3 py-2 dark:border-white/10 dark:bg-[#101318]/60">
                <span className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                  تحديث جزئي يحفظ النبذة العربية والإنجليزية ووقت التحديث فقط دون تعديل clearedFields أو أي حقل آخر.
                </span>
                <button
                  type="button"
                  data-testid="save-synopsis-only-btn"
                  disabled={savingSynopsisOnly || savingForm}
                  onClick={handleSaveSynopsisOnly}
                  className="rounded-lg border border-[#D4AF65]/50 bg-[#D4AF65]/15 px-3.5 py-1.5 text-xs font-semibold text-[#8A6B22] hover:bg-[#D4AF65]/25 disabled:opacity-50 dark:text-[#F0D391]"
                >
                  {savingSynopsisOnly ? 'جاري حفظ النبذة...' : 'حفظ النبذة فقط (تحديث جزئي)'}
                </button>
              </div>
            )}

            {/* Flags */}
            <div className="flex flex-wrap items-center gap-4 sm:gap-6 border-t border-[#101318]/10 dark:border-white/10 pt-3">
              <label className="inline-flex min-h-[42px] sm:min-h-0 cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={formState.pinned}
                  onChange={(e) => setFormState({ ...formState, pinned: e.target.checked })}
                  className="h-4 w-4 accent-[#D4AF65]"
                />
                <span>تثبيت في أعلى القائمة (Pinned)</span>
              </label>

              <label className="inline-flex min-h-[42px] sm:min-h-0 cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={formState.hidden}
                  onChange={(e) => setFormState({ ...formState, hidden: e.target.checked })}
                  className="h-4 w-4 accent-[#E60066]"
                />
                <span>إخفاء عن الزوار (Hidden)</span>
              </label>
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/45 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setFormState(null);
                }}
                className="min-h-[44px] sm:min-h-0 rounded-lg border border-[#101318]/15 px-4 py-2 text-xs sm:text-sm text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingForm}
                className="min-h-[44px] sm:min-h-0 rounded-lg bg-[#E60066] px-6 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#FF1A75] disabled:opacity-50"
              >
                {savingForm ? 'جاري الحفظ...' : 'حفظ البيانات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/35 bg-white dark:bg-[#181B22] p-6 space-y-4">
            <h4 className="font-display text-lg font-bold text-[#101318] dark:text-[#F5F5F5]">
              تأكيد حذف السجل
            </h4>
            <p className="text-sm text-[#4B5563] dark:text-[#BEBBB5]">
              هل أنت متأكد من حذف <strong>{confirmDelete.label}</strong> من كتالوج الموسم؟ سيتم إخفاؤه وأرشفته بشكل دائم.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold dark:border-white/15"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded-lg bg-rose-600 px-5 py-2 text-xs font-bold text-white hover:bg-rose-500"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inspect Detail Modal */}
      {inspectedItem && (
        <AnimeDetailModal
          anime={inspectedItem}
          selected={false}
          onToggle={() => {}}
          onClose={() => setInspectedItem(null)}
        />
      )}
    </div>
  );
}
