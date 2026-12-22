import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Loader2,
  Newspaper,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AI_TEMPLATE_OPTIONS,
  renderAiDraftToTemplateImage,
  requestDailyAiSuggestions,
  requestNewsToTemplateAi,
  type AiSupportedTemplateKind,
  type AiTemplateDraft,
} from '../../utils/aiStudioHub';
import { fetchFreeAnimeNews, type LiveAnimeNewsItem } from '../../utils/freeAnimeNews';
import { type SeasonOption } from '../../utils/season';
import {
  SOCIAL_ASPECT_PRESETS,
  STUDIO_THEME_PALETTES,
  type RenderedImageResult,
  type SocialAspectPreset,
  type StudioThemeId,
} from '../../utils/socialStudioTypes';
import { lookupAniListPosterByTitle } from '../../utils/studioSmartFill';
import { triggerBlobDownload } from '../../utils/zipBuilder';
import { MultiPlatformCaptionBox } from './MultiPlatformCaptionBox';
import { useStudioAnimeCatalog } from './useStudioAnimeCatalog';

interface AdminAiHomeStudioProps {
  seasons: SeasonOption[];
  activeSeasonKey: string;
  customLogoUrl?: string | null;
  token: string | null;
  onOpenInPostStudio: (configJson: string) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type HomeMode = 'daily' | 'news';

const QUICK_THEMES: Array<{ id: StudioThemeId; label: string; hex: string }> = [
  { id: 'crimson', label: 'قرمزي', hex: '#E60066' },
  { id: 'gold', label: 'ذهبي', hex: '#D4AF37' },
  { id: 'cyber', label: 'سايبر', hex: '#06B6D4' },
  { id: 'royal_violet', label: 'بنفسجي', hex: '#8B5CF6' },
  { id: 'emerald', label: 'زمردي', hex: '#10B981' },
  { id: 'sunset', label: 'غروب', hex: '#F97316' },
  { id: 'obsidian', label: 'داكن', hex: '#64748B' },
];

export function AdminAiHomeStudio({
  seasons,
  activeSeasonKey,
  customLogoUrl,
  token,
  onOpenInPostStudio,
  onToast,
}: AdminAiHomeStudioProps) {
  const {
    seasonKey,
    setSeasonKey,
    items: catalog,
    selectedSeason,
    loading: catalogLoading,
  } = useStudioAnimeCatalog({
    seasons,
    activeSeasonKey,
    token,
  });

  const seasonMeta = selectedSeason ?? {
    key: seasonKey,
    labelAr: seasonKey || 'الموسم الحالي',
    labelEn: seasonKey || 'Current Season',
  };

  const [mode, setMode] = useState<HomeMode>('daily');

  // Daily AI Suggestions state
  const [focusTopic, setFocusTopic] = useState('');
  const [dailyLoading, setDailyLoading] = useState(false);
  const [dailyAngleAr, setDailyAngleAr] = useState('');
  const [modelUsedLabel, setModelUsedLabel] = useState('gemini-helium');
  const [suggestions, setSuggestions] = useState<AiTemplateDraft[]>([]);

  // News-to-Template state
  const [newsTextInput, setNewsTextInput] = useState('');
  const [newsUrlInput, setNewsUrlInput] = useState('');
  const [preferredTemplate, setPreferredTemplate] = useState<'auto' | AiSupportedTemplateKind>('auto');
  const [convertingNews, setConvertingNews] = useState(false);
  const [liveNews, setLiveNews] = useState<LiveAnimeNewsItem[]>([]);
  const [loadingLiveNews, setLoadingLiveNews] = useState(false);
  const [posterQuery, setPosterQuery] = useState('');
  const [searchingPoster, setSearchingPoster] = useState(false);

  // Active selected draft + visual customization + live canvas preview
  const [activeDraft, setActiveDraft] = useState<AiTemplateDraft | null>(null);
  const [aspect, setAspect] = useState<SocialAspectPreset>('portrait_4x5');
  const [themeOverride, setThemeOverride] = useState<StudioThemeId | null>(null);
  const [imageOverride, setImageOverride] = useState<string>('');
  const [renderingPreview, setRenderingPreview] = useState(false);
  const [renderedResult, setRenderedResult] = useState<RenderedImageResult | null>(null);
  const [studioConfigJson, setStudioConfigJson] = useState<string | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [sharing, setSharing] = useState(false);

  const initialAutoTriggeredRef = useRef(false);
  const renderCounterRef = useRef(0);

  const [socialHandle, setSocialHandle] = useState('@OtakuFlQma');
  const [socialPlatformsText, setSocialPlatformsText] = useState('Facebook, Instagram, Threads');

  const brand = useMemo(
    () => ({
      customLogoUrl: customLogoUrl || null,
      socialHandle: socialHandle.trim() || '@OtakuFlQma',
      socialPlatforms: socialPlatformsText
        .split(/[,،·•|]+/)
        .map((p) => p.trim())
        .filter(Boolean),
    }),
    [customLogoUrl, socialHandle, socialPlatformsText]
  );

  const todayFormattedAr = useMemo(
    () =>
      new Date().toLocaleDateString('ar-EG', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    []
  );

  // Fetch live RSS anime news headlines once in background (non-blocking)
  const loadLiveNews = useCallback(
    async (notify = false) => {
      setLoadingLiveNews(true);
      try {
        const res = await fetchFreeAnimeNews(10);
        setLiveNews(res.items);
        if (notify) {
          onToast('success', `تم تحديث ${res.items.length} خبراً مباشراً من ${res.sourceLabel}.`);
        }
        return res.items;
      } catch (err) {
        if (notify) {
          onToast('error', (err as Error).message || 'تعذر جلب الأخبار المباشرة.');
        }
        return [] as LiveAnimeNewsItem[];
      } finally {
        setLoadingLiveNews(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    void loadLiveNews(false);
  }, [loadLiveNews]);

  const handleGenerateDailyPosts = useCallback(
    async (opts?: { silentToast?: boolean }) => {
      setDailyLoading(true);
      try {
        let newsPool = liveNews;
        if (newsPool.length === 0) {
          newsPool = await loadLiveNews(false);
        }
        const res = await requestDailyAiSuggestions({
          token,
          seasonLabel: seasonMeta.labelAr || 'الموسم الحالي',
          catalog,
          newsItems: newsPool,
          focusTopic: focusTopic.trim() || undefined,
        });
        setSuggestions(res.suggestions);
        setDailyAngleAr(res.dailyAngleAr);
        setModelUsedLabel(res.modelUsed);
        if (res.suggestions.length > 0) {
          const first = res.suggestions[0];
          setActiveDraft(first);
          setThemeOverride(first.suggestedTheme);
          setImageOverride(first.imageUrl || '');
        }
        if (!opts?.silentToast) {
          onToast('success', `تم توليد ${res.suggestions.length} أفكار بوست لليوم.`);
        }
      } catch (err) {
        onToast('error', (err as Error).message || 'تعذر توليد اقتراحات بوست اليوم.');
      } finally {
        setDailyLoading(false);
      }
    },
    [catalog, focusTopic, liveNews, loadLiveNews, onToast, seasonMeta.labelAr, token]
  );

  // Auto-generate initial Daily Suggestions once catalog settles on landing
  useEffect(() => {
    if (initialAutoTriggeredRef.current || catalogLoading) return;
    initialAutoTriggeredRef.current = true;
    void handleGenerateDailyPosts({ silentToast: true });
  }, [catalogLoading, handleGenerateDailyPosts]);

  const handleConvertNews = useCallback(
    async (overrideText?: string, overrideImageUrl?: string) => {
      const textVal = (overrideText ?? newsTextInput).trim();
      const urlVal = newsUrlInput.trim();
      if (!textVal && !urlVal) {
        onToast('error', 'أدخل نص الخبر أو الصق رابطاً من موقع أخبار أنمي أولاً.');
        return;
      }
      setConvertingNews(true);
      try {
        const res = await requestNewsToTemplateAi({
          token,
          newsText: textVal || undefined,
          newsUrl: urlVal || undefined,
          preferredTemplate,
          seasonLabel: seasonMeta.labelAr || 'الموسم الحالي',
        });
        const nextDraft: AiTemplateDraft = {
          ...res.draft,
          ...(overrideImageUrl && !res.draft.imageUrl ? { imageUrl: overrideImageUrl } : {}),
        };
        setActiveDraft(nextDraft);
        setThemeOverride(nextDraft.suggestedTheme);
        setImageOverride(nextDraft.imageUrl || '');
        setModelUsedLabel(res.modelUsed);
        setMode('news');
        onToast('success', `تم تحويل الخبر إلى قالب "${nextDraft.templateLabelAr}" بنجاح.`);
      } catch (err) {
        onToast('error', (err as Error).message || 'تعذر تحويل الخبر إلى قالب.');
      } finally {
        setConvertingNews(false);
      }
    },
    [newsTextInput, newsUrlInput, onToast, preferredTemplate, seasonMeta.labelAr, token]
  );

  // Auto-render canvas image whenever activeDraft, aspect, themeOverride, imageOverride, or catalog updates
  useEffect(() => {
    if (!activeDraft) return;
    const renderId = ++renderCounterRef.current;
    setRenderingPreview(true);

    const timer = window.setTimeout(() => {
      renderAiDraftToTemplateImage({
        draft: activeDraft,
        catalog,
        aspect,
        themeOverride: themeOverride ?? activeDraft.suggestedTheme,
        imageOverride: imageOverride.trim() || null,
        seasonLabelAr: seasonMeta.labelAr || 'الموسم الحالي',
        seasonLabelEn: seasonMeta.labelEn || 'Current Season',
        brand,
      })
        .then((res) => {
          if (renderId !== renderCounterRef.current) return;
          setRenderedResult(res.image);
          setStudioConfigJson(res.studioConfigJson);
          if (!imageOverride && res.resolvedImageUrl) {
            setImageOverride(res.resolvedImageUrl);
          }
        })
        .catch(() => {
          if (renderId === renderCounterRef.current) {
            onToast('error', 'تعذر رسم معاينة القالب. تأكد من الحقول ثم أعد المحاولة.');
          }
        })
        .finally(() => {
          if (renderId === renderCounterRef.current) {
            setRenderingPreview(false);
          }
        });
    }, 220);

    return () => window.clearTimeout(timer);
  }, [activeDraft, aspect, brand, catalog, imageOverride, onToast, seasonMeta.labelAr, seasonMeta.labelEn, themeOverride]);

  const handleSelectSuggestion = (draft: AiTemplateDraft) => {
    setActiveDraft(draft);
    setThemeOverride(draft.suggestedTheme);
    setImageOverride(draft.imageUrl || '');
  };

  const handleSearchPoster = async () => {
    const q = (posterQuery || activeDraft?.animeQuery || activeDraft?.animeTitleAr || '').trim();
    if (!q) {
      onToast('error', 'اكتب اسم الأنمي بالإنجليزية للبحث عن بوستر من AniList.');
      return;
    }
    setSearchingPoster(true);
    try {
      const lookup = await lookupAniListPosterByTitle(q, catalog);
      if (lookup.imageUrl) {
        setImageOverride(lookup.imageUrl);
        onToast('success', `تم جلب بوستر "${lookup.titleArOrEn}".`);
      } else {
        onToast('error', 'لم يتم العثور على بوستر مطابق. جرّب كتابة الاسم الإنجليزي.');
      }
    } catch {
      onToast('error', 'تعذر الاتصال بـ AniList لجلب البوستر.');
    } finally {
      setSearchingPoster(false);
    }
  };

  const handleDownloadPng = () => {
    if (!renderedResult) return;
    const safeSlug = (activeDraft?.templateKind || 'ai-post').replace(/[^a-z0-9_-]/gi, '-');
    triggerBlobDownload(renderedResult.blob, `otakuflqma-${safeSlug}-${Date.now()}.png`);
    onToast('success', 'تم تنزيل صورة القالب بدقة كاملة (PNG).');
  };

  const handleNativeShare = async () => {
    if (!renderedResult) return;
    if (typeof navigator === 'undefined' || !navigator.share) {
      onToast('error', 'المشاركة المباشرة غير مدعومة على هذا المتصفح — استخدم زر التنزيل.');
      return;
    }
    setSharing(true);
    try {
      const file = new File([renderedResult.blob], 'otakuflqma-post.png', { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
      await navigator.share({
        title: activeDraft?.headline || 'OtakuFlQma',
        text: activeDraft?.socialCaption || '',
        ...(canShareFiles ? { files: [file] } : {}),
      });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        onToast('error', 'تعذر فتح نافذة المشاركة.');
      }
    } finally {
      setSharing(false);
    }
  };

  const handleCopyCaption = async () => {
    if (!activeDraft?.socialCaption) return;
    try {
      await navigator.clipboard.writeText(activeDraft.socialCaption);
      setCopiedCaption(true);
      onToast('success', 'تم نسخ وصف النشر (Caption).');
      window.setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      onToast('error', 'تعذر النسخ التلقائي — حدد النص وانسخه يدوياً.');
    }
  };

  const updateActiveDraftField = <K extends keyof AiTemplateDraft>(
    key: K,
    value: AiTemplateDraft[K]
  ) => {
    setActiveDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const activeThemeId = themeOverride ?? activeDraft?.suggestedTheme ?? 'crimson';
  const activeAspectMeta = SOCIAL_ASPECT_PRESETS[aspect];

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6 pb-4 md:pb-0">
      {/* Top Workspace Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#101318]/10 pb-4 dark:border-white/10">
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-[#9A721E] dark:text-[#D4AF65]">
            {todayFormattedAr} · {seasonMeta.labelAr || seasonKey} · المحرك المجاني ({modelUsedLabel})
          </p>
          <h1 className="mt-0.5 font-display text-lg sm:text-xl font-extrabold text-[#101318] dark:text-white">
            الصفحة الرئيسية — مساعد بوست اليوم وتحويل الأخبار
          </h1>
          <p className="mt-1 text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            اقترح أفكار بوستات جاهزة لليوم من أحدث أخبار وموسم الأنمي، أو أرسل أي خبر لتحويله فوراً إلى صورة قالب احترافية.
          </p>
        </div>

        {/* Season selector + Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="الموسم المرجعي"
            value={seasonKey}
            onChange={(e) => setSeasonKey(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[#101318]/15 bg-white px-3 py-2 text-base sm:text-xs font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
          >
            {seasons.map((s) => (
              <option key={s.key} value={s.key}>
                {s.labelAr} ({s.key})
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* Primary Two-Workflow Mode Bar */}
      <div
        role="tablist"
        aria-label="وضع الصفحة الرئيسية"
        className="grid grid-cols-2 gap-2 rounded-2xl border border-[#101318]/12 bg-white p-1.5 dark:border-white/10 dark:bg-[#181B22]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'daily'}
          onClick={() => setMode('daily')}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
            mode === 'daily'
              ? 'bg-[#E60066] text-white'
              : 'text-[#374151] hover:bg-[#F6F7F9] dark:text-[#BEBBB5] dark:hover:bg-white/[0.06]'
          }`}
        >
          <Sparkles className="h-4 w-4 shrink-0" />
          <span>اقتراح بوست اليوم</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'news'}
          onClick={() => setMode('news')}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
            mode === 'news'
              ? 'bg-[#E60066] text-white'
              : 'text-[#374151] hover:bg-[#F6F7F9] dark:text-[#BEBBB5] dark:hover:bg-white/[0.06]'
          }`}
        >
          <Newspaper className="h-4 w-4 shrink-0" />
          <span>تحويل خبر إلى صورة</span>
        </button>
      </div>

      {/* Main Split Workspace: Controls & Drafts (Left 7 cols in RTL -> Right visually) + Live Canvas Preview (5 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left/Start Control Column */}
        <div className="min-w-0 space-y-5 lg:col-span-7">
          {mode === 'daily' ? (
            <section className="rounded-2xl border border-[#101318]/12 bg-white p-4 sm:p-5 dark:border-white/10 dark:bg-[#181B22] space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor="ai-daily-focus"
                    className="mb-1.5 block text-xs font-bold text-[#374151] dark:text-[#E5E7EB]"
                  >
                    موضوع أو زاوية مقترحة لليوم (اختياري)
                  </label>
                  <input
                    id="ai-daily-focus"
                    type="text"
                    value={focusTopic}
                    onChange={(e) => setFocusTopic(e.target.value)}
                    placeholder="مثال: حلقات اليوم، أنميات أكشن، خبر عاجل، مقارنة..."
                    className="min-h-[46px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3.5 py-2.5 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleGenerateDailyPosts()}
                  disabled={dailyLoading}
                  className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#E60066] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
                >
                  {dailyLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  <span>{dailyLoading ? 'جارٍ التوليد...' : 'اقتراح أفكار جديدة'}</span>
                </button>
              </div>

              {dailyAngleAr && (
                <p className="border-t border-[#101318]/8 pt-3 text-xs font-semibold text-[#4B5563] dark:border-white/8 dark:text-[#BEBBB5]">
                  {dailyAngleAr}
                </p>
              )}

              {/* Suggestions List */}
              {dailyLoading && suggestions.length === 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="h-36 animate-pulse rounded-xl border border-[#101318]/10 bg-[#F6F7F9] dark:border-white/10 dark:bg-[#101318]"
                    />
                  ))}
                </div>
              ) : suggestions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#101318]/18 p-6 text-center dark:border-white/15">
                  <p className="text-sm font-bold text-[#101318] dark:text-white">
                    اضغط على «اقتراح أفكار جديدة» لتوليد بوستات اليوم بالذكاء الاصطناعي المجاني
                  </p>
                  <p className="mt-1 text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                    يتم اختيار القوالب الأنسب بناءً على موسم {seasonMeta.labelAr} وآخر أخبار الأنمي المباشرة.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {suggestions.map((item) => {
                    const selected = activeDraft?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectSuggestion(item)}
                        className={`flex flex-col items-start justify-between gap-2.5 rounded-xl border p-3.5 text-right transition-colors min-h-[120px] ${
                          selected
                            ? 'border-[#E60066] bg-[#E60066]/[0.06] dark:bg-[#E60066]/[0.12]'
                            : 'border-[#101318]/12 bg-[#F6F7F9]/75 hover:border-[#E60066]/45 dark:border-white/10 dark:bg-[#101318]/75'
                        }`}
                      >
                        <div className="w-full space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                            <span className="text-[#9A721E] dark:text-[#D4AF65] truncate">
                              {item.templateLabelAr} · {STUDIO_THEME_PALETTES[item.suggestedTheme]?.label || 'قرمزي'}
                            </span>
                            {selected && (
                              <span className="text-[#E60066] shrink-0">نشط الآن</span>
                            )}
                          </div>
                          <h2 className="font-display text-sm font-extrabold text-[#101318] dark:text-white line-clamp-2">
                            {item.hookTitle}
                          </h2>
                          <p className="text-xs leading-relaxed text-[#4B5563] dark:text-[#BEBBB5] line-clamp-2">
                            {item.reasonAr}
                          </p>
                        </div>
                        <span className="text-[11px] font-bold text-[#E60066]">
                          معاينة القالب جاهزة ←
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <section className="rounded-2xl border border-[#101318]/12 bg-white p-4 sm:p-5 dark:border-white/10 dark:bg-[#181B22] space-y-4">
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="ai-news-textarea"
                    className="mb-1.5 block text-xs font-bold text-[#374151] dark:text-[#E5E7EB]"
                  >
                    نص الخبر أو الإعلان (بالعربية أو الإنجليزية)
                  </label>
                  <textarea
                    id="ai-news-textarea"
                    rows={4}
                    value={newsTextInput}
                    onChange={(e) => setNewsTextInput(e.target.value)}
                    placeholder="الصق نص خبر الأنمي هنا (مثلاً: تأجيل الحلقة 12 من أنمي ... أو الكشف عن بوستر الموسم الثاني من ...)"
                    className="w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="ai-news-url"
                      className="mb-1.5 block text-xs font-bold text-[#374151] dark:text-[#E5E7EB]"
                    >
                      أو رابط الخبر المباشر (اختياري)
                    </label>
                    <input
                      id="ai-news-url"
                      type="url"
                      dir="ltr"
                      value={newsUrlInput}
                      onChange={(e) => setNewsUrlInput(e.target.value)}
                      placeholder="https://myanimelist.net/news/..."
                      className="min-h-[46px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3.5 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="ai-preferred-template"
                      className="mb-1.5 block text-xs font-bold text-[#374151] dark:text-[#E5E7EB]"
                    >
                      القالب المستهدف للصورة
                    </label>
                    <select
                      id="ai-preferred-template"
                      value={preferredTemplate}
                      onChange={(e) =>
                        setPreferredTemplate(e.target.value as 'auto' | AiSupportedTemplateKind)
                      }
                      className="min-h-[46px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm font-semibold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    >
                      {AI_TEMPLATE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleConvertNews()}
                  disabled={convertingNews}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E60066] px-5 py-3 text-sm font-extrabold text-white hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
                >
                  {convertingNews ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wand2 className="h-4 w-4" />
                  )}
                  <span>
                    {convertingNews
                      ? 'جارٍ التحليل والترجمة وبناء الصورة...'
                      : 'تحويل الخبر إلى صورة قالب جاهزة'}
                  </span>
                </button>
              </div>

              {/* Quick Live News Picker */}
              <div className="border-t border-[#101318]/10 pt-4 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#101318] dark:text-white">
                    أو اختر خبراً مباشراً من آخر مستجدات الأنمي
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadLiveNews(true)}
                    disabled={loadingLiveNews}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#101318]/15 px-3 py-1.5 text-xs font-bold text-[#374151] hover:border-[#E60066] dark:border-white/15 dark:text-[#BEBBB5] whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingLiveNews ? 'animate-spin' : ''}`} />
                    <span>تحديث الأخبار</span>
                  </button>
                </div>

                {liveNews.length === 0 ? (
                  <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                    {loadingLiveNews ? 'جارٍ جلب أحدث الأخبار...' : 'اضغط «تحديث الأخبار» لجلب العناوين المباشرة.'}
                  </p>
                ) : (
                  <div className="max-h-60 space-y-2 overflow-y-auto pl-1">
                    {liveNews.slice(0, 6).map((item, idx) => (
                      <div
                        key={`${item.link}-${idx}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#101318]/10 bg-[#F6F7F9]/80 p-2.5 dark:border-white/10 dark:bg-[#101318]/80"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#101318] dark:text-white line-clamp-1">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                            {item.source} · {item.category}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={convertingNews}
                          onClick={() => {
                            const combined = `${item.title}\n${item.summary || ''}`.trim();
                            setNewsTextInput(combined);
                            void handleConvertNews(combined, item.imageUrl);
                          }}
                          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-[#101318] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#E60066] dark:bg-white/10 dark:hover:bg-[#E60066] whitespace-nowrap"
                        >
                          <Wand2 className="h-3.5 w-3.5" />
                          <span>حوّل لصورة</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Quick Live Adjustments for Active Draft */}
          {activeDraft && (
            <section className="rounded-2xl border border-[#101318]/12 bg-white p-4 sm:p-5 dark:border-white/10 dark:bg-[#181B22] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#101318]/10 pb-3 dark:border-white/10">
                <div>
                  <h2 className="font-display text-sm sm:text-base font-extrabold text-[#101318] dark:text-white">
                    ضبط سريع للنص والبوستر قبل التصدير
                  </h2>
                  <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                    القالب: {activeDraft.templateLabelAr} · أي تعديل ينعكس تلقائياً في المعاينة
                  </p>
                </div>

                {studioConfigJson && (
                  <button
                    type="button"
                    onClick={() => onOpenInPostStudio(studioConfigJson)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E60066]/45 bg-[#E60066]/10 px-3.5 py-2 text-xs font-extrabold text-[#E60066] hover:bg-[#E60066] hover:text-white transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    <span>فتح في الاستوديو الكامل</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                    {activeDraft.templateKind === 'episode_alert' ? 'شارة رقم الحلقة / البطاقة' : 'الشارة العلوية (Badge)'}
                  </label>
                  <input
                    type="text"
                    value={
                      activeDraft.templateKind === 'episode_alert'
                        ? activeDraft.episodeNumber || ''
                        : activeDraft.badgeText
                    }
                    onChange={(e) =>
                      updateActiveDraftField(
                        activeDraft.templateKind === 'episode_alert' ? 'episodeNumber' : 'badgeText',
                        e.target.value
                      )
                    }
                    placeholder={activeDraft.templateKind === 'episode_alert' ? 'مثال: الحلقة 13' : 'خبر عاجل'}
                    className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                    اسم الأنمي (العنوان الأساسي)
                  </label>
                  <input
                    type="text"
                    value={activeDraft.animeTitleAr}
                    onChange={(e) => updateActiveDraftField('animeTitleAr', e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                  العنوان التوضيحي فوق اسم الأنمي
                </label>
                <input
                  type="text"
                  value={activeDraft.headline}
                  onChange={(e) => updateActiveDraftField('headline', e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>

              {activeDraft.templateKind === 'episode_alert' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                      {activeDraft.alertMode === 'delay' ? 'الموعد السابق' : 'توقيت العرض / الحالة'}
                    </label>
                    <input
                      type="text"
                      value={
                        activeDraft.alertMode === 'delay'
                          ? activeDraft.previousDateText || ''
                          : activeDraft.airTimeLabel || ''
                      }
                      onChange={(e) =>
                        updateActiveDraftField(
                          activeDraft.alertMode === 'delay' ? 'previousDateText' : 'airTimeLabel',
                          e.target.value
                        )
                      }
                      placeholder={activeDraft.alertMode === 'delay' ? 'مثال: 29 ديسمبر' : 'مثال: 6:00 مساءً'}
                      className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                      {activeDraft.alertMode === 'delay' ? 'الموعد الجديد' : 'يوم وتاريخ العرض'}
                    </label>
                    <input
                      type="text"
                      value={activeDraft.releaseDateText || ''}
                      onChange={(e) => updateActiveDraftField('releaseDateText', e.target.value)}
                      placeholder="مثال: 5 يناير"
                      className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                </div>
              )}

              {activeDraft.templateKind === 'anime_announcement' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                        الاسم الإنجليزي (للبحث والترجمة)
                      </label>
                      <input
                        type="text"
                        value={activeDraft.englishTitle || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateActiveDraftField('englishTitle', val);
                          if (!activeDraft.animeQuery || activeDraft.animeQuery === activeDraft.englishTitle) {
                            updateActiveDraftField('animeQuery', val);
                          }
                        }}
                        placeholder="مثال: TANK CHAIR"
                        dir="ltr"
                        className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                        موعد العرض / السنة
                      </label>
                      <input
                        type="text"
                        value={activeDraft.releaseDateText || ''}
                        onChange={(e) => updateActiveDraftField('releaseDateText', e.target.value)}
                        placeholder="مثال: 2027 أو يبدأ البث في 2027"
                        className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                        استوديو الإنتاج
                      </label>
                      <input
                        type="text"
                        value={activeDraft.studioName || ''}
                        onChange={(e) => updateActiveDraftField('studioName', e.target.value)}
                        placeholder="مثال: Polygon Pictures أو MAPPA"
                        className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                        التصنيف / النوع
                      </label>
                      <input
                        type="text"
                        value={activeDraft.formatLabel || ''}
                        onChange={(e) => updateActiveDraftField('formatLabel', e.target.value)}
                        placeholder="مثال: TV أنمي أو الموسم الثاني"
                        className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                  التفاصيل / الملاحظة الموجزة
                </label>
                <textarea
                  rows={2}
                  value={activeDraft.details}
                  onChange={(e) => updateActiveDraftField('details', e.target.value)}
                  placeholder="اتركه فارغاً لإخفاء سطر الملاحظة"
                  className="w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                    السؤال التفاعلي (CTA)
                  </label>
                  <input
                    type="text"
                    value={activeDraft.ctaText}
                    onChange={(e) => updateActiveDraftField('ctaText', e.target.value)}
                    placeholder="مثال: ما رأيك بهذا الخبر؟"
                    className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                    المصدر (اختياري)
                  </label>
                  <input
                    type="text"
                    value={activeDraft.sourceNote || ''}
                    onChange={(e) => updateActiveDraftField('sourceNote', e.target.value)}
                    placeholder="مثال: الحساب الرسمي للأنمي"
                    className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-[#101318]/10 pt-3 dark:border-white/10">
                {activeDraft.templateKind === 'episode_alert' && (
                  <div>
                    <span className="mb-1.5 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                      محاذاة ومكان النصوص على الصورة
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        { id: 'right', label: 'يمين' },
                        { id: 'center', label: 'منتصف' },
                        { id: 'left', label: 'يسار' },
                      ] as const).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateActiveDraftField('textAlign', opt.id)}
                          className={`min-h-[44px] rounded-xl border text-xs font-extrabold transition-colors ${
                            (activeDraft.textAlign || 'right') === opt.id
                              ? 'border-[#E60066] bg-[#E60066] text-white'
                              : 'border-[#101318]/15 bg-[#F6F7F9] text-[#374151] dark:border-white/15 dark:bg-[#101318] dark:text-[#BEBBB5]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <details className="rounded-xl border border-[#101318]/12 bg-[#F6F7F9]/70 p-3 dark:border-white/12 dark:bg-[#101318]/60">
                  <summary className="flex min-h-[32px] cursor-pointer select-none items-center text-xs font-extrabold text-[#101318] dark:text-white">
                    تحكم كامل بكل عناصر البطاقة وإخفائها وإعدادات الفوتر
                  </summary>
                  <div className="mt-3 space-y-3">
                    {activeDraft.templateKind === 'episode_alert' && (
                      <>
                        <input
                          type="text"
                          value={activeDraft.ribbonText || ''}
                          onChange={(e) => updateActiveDraftField('ribbonText', e.target.value)}
                          placeholder="نص الشريط العلوي"
                          className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-white px-3 text-base sm:text-xs text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                        />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            value={activeDraft.previousDateLabel || ''}
                            onChange={(e) => updateActiveDraftField('previousDateLabel', e.target.value)}
                            placeholder={activeDraft.alertMode === 'delay' ? 'تسمية الموعد السابق' : 'تسمية الخانة اليمنى'}
                            className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-white px-3 text-base sm:text-xs text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                          />
                          <input
                            type="text"
                            value={activeDraft.primaryDateLabel || ''}
                            onChange={(e) => updateActiveDraftField('primaryDateLabel', e.target.value)}
                            placeholder={activeDraft.alertMode === 'delay' ? 'تسمية الموعد الجديد' : 'تسمية الخانة اليسرى'}
                            className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-white px-3 text-base sm:text-xs text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                          />
                        </div>
                      </>
                    )}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        dir="ltr"
                        value={socialHandle}
                        onChange={(e) => setSocialHandle(e.target.value)}
                        placeholder="@OtakuFlQma"
                        className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-white px-3 text-base sm:text-xs text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={socialPlatformsText}
                        onChange={(e) => setSocialPlatformsText(e.target.value)}
                        placeholder="Facebook, Instagram, Threads"
                        className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-white px-3 text-base sm:text-xs text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateActiveDraftField('footerVariant', 'compact')}
                        className={`min-h-[44px] rounded-xl border text-xs font-bold ${
                          (activeDraft.footerVariant || 'compact') === 'compact'
                            ? 'border-[#E60066] bg-[#E60066] text-white'
                            : 'border-[#101318]/15 bg-white text-[#374151] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                        }`}
                      >
                        فوتر موحد (سطر واحد)
                      </button>
                      <button
                        type="button"
                        onClick={() => updateActiveDraftField('footerVariant', 'classic')}
                        className={`min-h-[44px] rounded-xl border text-xs font-bold ${
                          activeDraft.footerVariant === 'classic'
                            ? 'border-[#E60066] bg-[#E60066] text-white'
                            : 'border-[#101318]/15 bg-white text-[#374151] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                        }`}
                      >
                        فوتر كلاسيكي بشعار نصي
                      </button>
                    </div>

                    {activeDraft.footerVariant === 'classic' && (
                      <input
                        type="text"
                        value={activeDraft.footerTagline || ''}
                        onChange={(e) => updateActiveDraftField('footerTagline', e.target.value)}
                        placeholder="الجملة السفلية في الفوتر"
                        className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-white px-3 text-base sm:text-xs text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                      />
                    )}

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {activeDraft.templateKind === 'episode_alert' && (
                        <>
                          {([
                            { label: 'الشريط العلوي', key: 'showRibbon' as const, val: activeDraft.showRibbon !== false },
                            { label: 'شارة الحلقة', key: 'showEpisodeBadge' as const, val: activeDraft.showEpisodeBadge !== false },
                            { label: 'العنوان الفرعي', key: 'showEnglishTitle' as const, val: activeDraft.showEnglishTitle !== false },
                            { label: 'صندوق المواعيد', key: 'showDateBox' as const, val: activeDraft.showDateBox !== false },
                            { label: 'الملاحظة', key: 'showNote' as const, val: activeDraft.showNote !== false },
                            { label: 'السؤال التفاعلي', key: 'showCta' as const, val: activeDraft.showCta !== false },
                            { label: 'سطر المصدر', key: 'showSource' as const, val: activeDraft.showSource !== false },
                            { label: 'الفوتر', key: 'showFooter' as const, val: activeDraft.showFooter !== false },
                          ]).map((toggle) => (
                            <label
                              key={toggle.key}
                              className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-[#101318]/10 bg-white px-2.5 text-xs font-bold text-[#101318] dark:border-white/10 dark:bg-[#181B22] dark:text-white"
                            >
                              <input
                                type="checkbox"
                                checked={toggle.val}
                                onChange={(e) => updateActiveDraftField(toggle.key, e.target.checked)}
                                className="h-4 w-4 accent-[#E60066]"
                              />
                              <span>{toggle.label}</span>
                            </label>
                          ))}
                        </>
                      )}

                      {activeDraft.templateKind === 'anime_announcement' && (
                        <>
                          {([
                            { label: 'الشريط الإخباري العلوي', key: 'showAccentStrip' as const, val: activeDraft.showAccentStrip !== false },
                            { label: 'خانة موعد العرض', key: 'showDateChip' as const, val: activeDraft.showDateChip !== false },
                            { label: 'خانة الاستوديو', key: 'showStudioChip' as const, val: activeDraft.showStudioChip !== false },
                            { label: 'السؤال التفاعلي', key: 'showCta' as const, val: activeDraft.showCta !== false },
                            { label: 'سطر المصدر', key: 'showSource' as const, val: activeDraft.showSource !== false },
                            { label: 'الفوتر', key: 'showFooter' as const, val: activeDraft.showFooter !== false },
                          ]).map((toggle) => (
                            <label
                              key={toggle.key}
                              className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-[#101318]/10 bg-white px-2.5 text-xs font-bold text-[#101318] dark:border-white/10 dark:bg-[#181B22] dark:text-white"
                            >
                              <input
                                type="checkbox"
                                checked={toggle.val}
                                onChange={(e) => updateActiveDraftField(toggle.key, e.target.checked)}
                                className="h-4 w-4 accent-[#E60066]"
                              />
                              <span>{toggle.label}</span>
                            </label>
                          ))}
                        </>
                      )}

                      {activeDraft.templateKind !== 'episode_alert' && activeDraft.templateKind !== 'anime_announcement' && (
                        <>
                          {([
                            { label: 'السؤال التفاعلي', key: 'showCta' as const, val: activeDraft.showCta !== false },
                            { label: 'سطر المصدر', key: 'showSource' as const, val: activeDraft.showSource !== false },
                            { label: 'الفوتر', key: 'showFooter' as const, val: activeDraft.showFooter !== false },
                          ]).map((toggle) => (
                            <label
                              key={toggle.key}
                              className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-[#101318]/10 bg-white px-2.5 text-xs font-bold text-[#101318] dark:border-white/10 dark:bg-[#181B22] dark:text-white"
                            >
                              <input
                                type="checkbox"
                                checked={toggle.val}
                                onChange={(e) => updateActiveDraftField(toggle.key, e.target.checked)}
                                className="h-4 w-4 accent-[#E60066]"
                              />
                              <span>{toggle.label}</span>
                            </label>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                </details>
              </div>

              {/* Poster Matcher / Custom Image Override */}
              <div className="space-y-2 border-t border-[#101318]/10 pt-3 dark:border-white/10">
                <label className="block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                  صورة البوستر في الخلفية (تُجلب تلقائياً أو ابحث بالاسم الإنجليزي)
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    dir="ltr"
                    value={posterQuery}
                    onChange={(e) => setPosterQuery(e.target.value)}
                    placeholder={activeDraft.animeQuery || 'Solo Leveling'}
                    className="min-h-[44px] flex-1 rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-sm text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSearchPoster()}
                    disabled={searchingPoster}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-4 py-2 text-xs font-bold text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white whitespace-nowrap"
                  >
                    {searchingPoster ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    <span>جلب بوستر AniList</span>
                  </button>
                </div>
                <input
                  type="url"
                  dir="ltr"
                  value={imageOverride}
                  onChange={(e) => setImageOverride(e.target.value)}
                  placeholder="أو الصق رابط صورة مباشر https://..."
                  className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base sm:text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>

              {/* Aspect & Theme Selector */}
              <div className="grid grid-cols-1 gap-3 border-t border-[#101318]/10 pt-3 dark:border-white/10 sm:grid-cols-2">
                <div>
                  <span className="mb-1.5 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                    المقاس ({activeAspectMeta.ratioLabel})
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['portrait_4x5', 'story_9x16', 'square_1x1'] as SocialAspectPreset[]).map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => setAspect(a)}
                        className={`min-h-[44px] rounded-xl border px-2 py-2 text-xs font-bold whitespace-nowrap transition-colors ${
                          aspect === a
                            ? 'border-[#E60066] bg-[#E60066] text-white'
                            : 'border-[#101318]/15 bg-[#F6F7F9] text-[#374151] dark:border-white/15 dark:bg-[#101318] dark:text-[#BEBBB5]'
                        }`}
                      >
                        {SOCIAL_ASPECT_PRESETS[a].shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-xs font-bold text-[#374151] dark:text-[#BEBBB5]">
                    الثيم اللوني
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_THEMES.map((t) => {
                      const active = activeThemeId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setThemeOverride(t.id)}
                          className={`inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                            active
                              ? 'border-[#E60066] bg-[#E60066]/12 text-[#E60066] dark:text-white'
                              : 'border-[#101318]/12 bg-[#F6F7F9] text-[#374151] dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="h-3 w-3 rounded-sm shrink-0"
                            style={{ backgroundColor: t.hex }}
                          />
                          <span>{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Right/End Live Preview & Export Column */}
        <div className="min-w-0 space-y-4 lg:col-span-5 lg:sticky lg:top-20">
          <div className="rounded-2xl border border-[#101318]/12 bg-white p-3.5 sm:p-4 dark:border-white/10 dark:bg-[#181B22] space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ImageIcon className="h-4 w-4 text-[#E60066] shrink-0" />
                <span className="font-display text-sm font-extrabold text-[#101318] dark:text-white truncate">
                  معاينة الصورة الجاهزة للنشر
                </span>
              </div>
              <span className="font-mono-nums text-[11px] font-bold text-[#4B5563] dark:text-[#BEBBB5] shrink-0">
                {activeAspectMeta.ratioLabel}
              </span>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-[#101318]/12 bg-[#101318] flex items-center justify-center min-h-[300px]">
              {renderedResult ? (
                <img
                  src={renderedResult.dataUrl}
                  alt={activeDraft?.headline || 'معاينة بوست اليوم'}
                  className="max-h-[540px] w-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 py-16 px-4 text-center text-white/75">
                  <Layers className="h-8 w-8 text-[#E60066]" />
                  <p className="text-xs font-semibold">
                    {dailyLoading || convertingNews || renderingPreview
                      ? 'جارٍ رسم القالب بدقة عالية...'
                      : 'اختر مقترحاً أو أرسل خبراً لتوليد الصورة فوراً'}
                  </p>
                </div>
              )}

              {renderingPreview && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
                  <span className="inline-flex items-center gap-2 rounded-xl bg-[#101318]/90 px-4 py-2 text-xs font-bold text-white border border-white/15">
                    <Loader2 className="h-4 w-4 animate-spin text-[#E60066]" />
                    جارٍ تحديث الصورة...
                  </span>
                </div>
              )}
            </div>

            {/* Export Action Buttons */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={!renderedResult || renderingPreview}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#E60066] px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-[#FF1A75] disabled:opacity-55 whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>تحميل الصورة PNG</span>
              </button>

              <button
                type="button"
                onClick={() => void handleNativeShare()}
                disabled={!renderedResult || renderingPreview || sharing}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#101318] hover:border-[#E60066] disabled:opacity-55 dark:border-white/15 dark:bg-[#101318] dark:text-white whitespace-nowrap"
              >
                <Share2 className="h-4 w-4 shrink-0" />
                <span>مشاركة سريعة</span>
              </button>
            </div>

            {studioConfigJson && (
              <button
                type="button"
                onClick={() => onOpenInPostStudio(studioConfigJson)}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#D4AF65]/45 bg-[#D4AF65]/10 px-4 py-2 text-xs font-extrabold text-[#9A721E] hover:bg-[#D4AF65]/20 dark:text-[#F2D27A] whitespace-nowrap"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span>متابعة التعديل التفصيلي في صانع البوستات</span>
              </button>
            )}
          </div>

          {/* Caption & Multi-Platform Copy Box */}
          {activeDraft && (
            <div className="rounded-2xl border border-[#101318]/12 bg-white p-3.5 sm:p-4 dark:border-white/10 dark:bg-[#181B22] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#101318] dark:text-white">
                  نص المنشور المقترح (Caption)
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCaption()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#101318]/15 px-3 py-1.5 text-xs font-bold text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:text-white whitespace-nowrap"
                >
                  {copiedCaption ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedCaption ? 'تم النسخ' : 'نسخ النص'}</span>
                </button>
              </div>
              <MultiPlatformCaptionBox
                baseCaption={activeDraft.socialCaption}
                headline={activeDraft.headline}
                kindLabel={activeDraft.templateLabelAr}
                socialHandle="@OtakuFlQma"
                onToast={(k, m) => onToast(k === 'error' ? 'error' : 'success', m)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
