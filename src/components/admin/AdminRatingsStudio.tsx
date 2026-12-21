import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  Globe,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Scan,
  Search,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioPresetRecord } from '../../firebase/studioStore';
import type { AnimeItem } from '../../types/anime';
import { getDisplayTitle, normalizeSearchText } from '../../utils/animeFilter';
import {
  buildRatingsCaption,
  computeUnifiedAverage,
  getVerdictForScore,
  RATINGS_PLATFORM_META,
  renderRatingsCardCanvas,
  type RatingsCardConfig,
  type RatingsCardLayout,
} from '../../utils/ratingsCardRenderer';
import {
  DEFAULT_STUDIO_STYLE,
  SOCIAL_ASPECT_PRESETS,
  type SocialAspectPreset,
  type StudioStyleConfig,
} from '../../utils/socialStudioTypes';
import type { SeasonOption } from '../../utils/season';
import { createZipBlob, triggerBlobDownload, type ZipEntryInput } from '../../utils/zipBuilder';
import { StudioPresetsQueuePanel } from './StudioPresetsQueuePanel';
import { StudioStyleControls } from './StudioStyleControls';
import { useStudioAnimeCatalog } from './useStudioAnimeCatalog';

interface AdminRatingsStudioProps {
  seasons: SeasonOption[];
  activeSeasonKey: string;
  customLogoUrl?: string | null;
  token: string | null;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const LAYOUT_OPTIONS: ReadonlyArray<{
  id: RatingsCardLayout;
  label: string;
  subtitle: string;
}> = [
  { id: 'scoreboard', label: 'لوحة التقييمات', subtitle: 'بوستر + 3 بطاقات + متوسط' },
  { id: 'hero_overlay', label: 'بوستر كامل', subtitle: 'خلفية سينمائية + أرقام عائمة' },
  { id: 'editorial_split', label: 'انقسام مجلة', subtitle: 'بوستر جانبي + أشرطة أفقية' },
  { id: 'comparison_bars', label: 'مقارنة بالأشرطة', subtitle: 'عداد دائري + أشرطة عريضة' },
];

function formatCompactCount(count: number | null | undefined): string {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return '';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M تقييم`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}K تقييم`;
  return `${count} تقييم`;
}

function parseScoreInput(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num > 10 ? Math.min(10, Math.round((num / 10) * 100) / 100) : Math.min(10, num);
}

async function compressPosterFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ملف الصورة غير صالح أو تالف.'));
    el.src = dataUrl;
  });

  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);

  let out = canvas.toDataURL('image/jpeg', 0.86);
  if (out.length > 1_200_000) out = canvas.toDataURL('image/jpeg', 0.72);
  return out;
}

function triggerPngDownload(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function AdminRatingsStudio({
  seasons,
  activeSeasonKey,
  customLogoUrl,
  token,
  onToast,
}: AdminRatingsStudioProps) {
  const handleCatalogError = useCallback(
    (msg: string) => onToast('error', msg),
    [onToast]
  );

  const {
    seasonMode,
    setSeasonMode,
    seasonKey,
    setSeasonKey,
    items,
    itemMap,
    loading: loadingSeason,
    formatItemOptionLabel,
  } = useStudioAnimeCatalog({
    seasons,
    activeSeasonKey,
    token,
    onError: handleCatalogError,
  });

  const [layout, setLayout] = useState<RatingsCardLayout>('scoreboard');
  const [aspect, setAspect] = useState<SocialAspectPreset>('portrait_4x5');
  const [style, setStyle] = useState<StudioStyleConfig>({ ...DEFAULT_STUDIO_STYLE });
  const [socialHandle, setSocialHandle] = useState('@OtakuFlQma');
  const [focusMode, setFocusMode] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const quickEnqueueRef = useRef<(() => Promise<void>) | null>(null);
  const posterInputRef = useRef<HTMLInputElement | null>(null);
  const initializedRef = useRef(false);

  // Anime metadata fields
  const [selectedAnimeId, setSelectedAnimeId] = useState<number | null>(null);
  const [animeTitle, setAnimeTitle] = useState('');
  const [englishTitle, setEnglishTitle] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [posterUploading, setPosterUploading] = useState(false);
  const [badgeText, setBadgeText] = useState('تقييمات الأنمي الرسمية');
  const [subtitleNote, setSubtitleNote] = useState('');
  const [formatLabel, setFormatLabel] = useState('TV');
  const [yearLabel, setYearLabel] = useState('');
  const [studioName, setStudioName] = useState('');
  const [episodesLabel, setEpisodesLabel] = useState('');
  const [ctaText, setCtaText] = useState('ما تقييمك الشخصي لهذا الأنمي من 10؟ شاركنا بالتعليقات!');
  const [sourceNote, setSourceNote] = useState('المصادر: AniList · MyAnimeList · IMDb');

  // Platform scores
  const [anilistEnabled, setAnilistEnabled] = useState(true);
  const [anilistScoreRaw, setAnilistScoreRaw] = useState('');
  const [anilistAsPercent, setAnilistAsPercent] = useState(true);
  const [anilistVotes, setAnilistVotes] = useState('');
  const [anilistRank, setAnilistRank] = useState('');

  const [malEnabled, setMalEnabled] = useState(true);
  const [malScoreRaw, setMalScoreRaw] = useState('');
  const [malVotes, setMalVotes] = useState('');
  const [malRank, setMalRank] = useState('');

  const [imdbEnabled, setImdbEnabled] = useState(true);
  const [imdbScoreRaw, setImdbScoreRaw] = useState('');
  const [imdbVotes, setImdbVotes] = useState('');
  const [imdbRank, setImdbRank] = useState('');

  // Extra visual options
  const [showAverageCard, setShowAverageCard] = useState(true);
  const [showProgressBars, setShowProgressBars] = useState(true);
  const [showVerdictTag, setShowVerdictTag] = useState(true);
  const [verdictOverride, setVerdictOverride] = useState('');

  // Preview & Export
  const [rendering, setRendering] = useState(false);
  const [batchExporting, setBatchExporting] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);

  const applyAnimeItem = useCallback((anime: AnimeItem) => {
    const titles = getDisplayTitle(anime);
    setSelectedAnimeId(anime.id);
    setAnimeTitle(titles.primary);
    setEnglishTitle(anime.title.english || anime.title.romaji || '');
    setPosterUrl(anime.coverImage || '');
    setBannerUrl(anime.bannerImage || '');
    setFormatLabel(anime.format || 'TV');
    setYearLabel(String(anime.startDate.year || anime.seasonYear || ''));
    setStudioName(anime.studios[0] || '');
    setEpisodesLabel(anime.episodes ? `${anime.episodes} حلقة` : '');

    // AniList score (often out of 100 in crossSource.anilistScore or anime.score)
    const rawAl = anime.crossSource?.anilistScore ?? anime.score ?? null;
    if (typeof rawAl === 'number' && rawAl > 0) {
      const normalizedAl = rawAl > 10 ? rawAl / 10 : rawAl;
      setAnilistScoreRaw(normalizedAl.toFixed(1));
    } else {
      setAnilistScoreRaw('');
    }
    setAnilistVotes(formatCompactCount(anime.crossSource?.anilistPopularity ?? anime.popularity));
    setAnilistRank('');

    // MyAnimeList score
    const rawMal = anime.crossSource?.malScore ?? null;
    setMalScoreRaw(typeof rawMal === 'number' && rawMal > 0 ? rawMal.toFixed(2) : '');
    setMalVotes(formatCompactCount(anime.crossSource?.malScoredBy));
    setMalRank(anime.crossSource?.malRank ? `#${anime.crossSource.malRank}` : '');

    // IMDb is filled manually by user (reset when switching anime so scores never leak)
    setImdbScoreRaw('');
    setImdbVotes('');
    setImdbRank('');
  }, []);

  // Pre-select the top-rated anime on first catalog load
  useEffect(() => {
    if (initializedRef.current || items.length === 0) return;
    initializedRef.current = true;
    const sorted = [...items].sort((a, b) => {
      const sa = a.crossSource?.unifiedScore ?? a.score ?? 0;
      const sb = b.crossSource?.unifiedScore ?? b.score ?? 0;
      return sb - sa;
    });
    applyAnimeItem(sorted[0]);
  }, [items, applyAnimeItem]);

  const filteredSearchItems = useMemo(() => {
    const q = normalizeSearchText(searchTerm);
    if (!q) return items.slice(0, 40);
    return items
      .filter((item) => {
        const hay = normalizeSearchText(
          `${item.arabicTitle || ''} ${item.title.english || ''} ${item.title.romaji || ''} ${item.studios.join(' ')}`
        );
        return hay.includes(q);
      })
      .slice(0, 40);
  }, [items, searchTerm]);

  const buildConfig = useCallback(
    (targetAspect: SocialAspectPreset): RatingsCardConfig => ({
      layout,
      animeTitle: animeTitle.trim() || 'اسم الأنمي',
      englishTitle: englishTitle.trim() || undefined,
      posterImageUrl: posterUrl.trim() || null,
      bannerImageUrl: bannerUrl.trim() || null,
      badgeText: badgeText.trim() || 'تقييمات الأنمي الرسمية',
      subtitleNote: subtitleNote.trim() || undefined,
      formatLabel: formatLabel.trim() || undefined,
      yearLabel: yearLabel.trim() || undefined,
      studioName: studioName.trim() || undefined,
      episodesLabel: episodesLabel.trim() || undefined,
      ctaText: ctaText.trim() || undefined,
      sourceNote: sourceNote.trim() || undefined,
      anilist: {
        enabled: anilistEnabled,
        score: parseScoreInput(anilistScoreRaw),
        displayAsPercent: anilistAsPercent,
        votesText: anilistVotes.trim(),
        rankText: anilistRank.trim(),
      },
      mal: {
        enabled: malEnabled,
        score: parseScoreInput(malScoreRaw),
        votesText: malVotes.trim(),
        rankText: malRank.trim(),
      },
      imdb: {
        enabled: imdbEnabled,
        score: parseScoreInput(imdbScoreRaw),
        votesText: imdbVotes.trim(),
        rankText: imdbRank.trim(),
      },
      showAverageCard,
      showProgressBars,
      showVerdictTag,
      verdictOverride: verdictOverride.trim() || undefined,
      aspect: targetAspect,
      theme: style.theme,
      style,
      brand: {
        customLogoUrl,
        socialHandle,
        socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
      },
    }),
    [
      layout,
      animeTitle,
      englishTitle,
      posterUrl,
      bannerUrl,
      badgeText,
      subtitleNote,
      formatLabel,
      yearLabel,
      studioName,
      episodesLabel,
      ctaText,
      sourceNote,
      anilistEnabled,
      anilistScoreRaw,
      anilistAsPercent,
      anilistVotes,
      anilistRank,
      malEnabled,
      malScoreRaw,
      malVotes,
      malRank,
      imdbEnabled,
      imdbScoreRaw,
      imdbVotes,
      imdbRank,
      showAverageCard,
      showProgressBars,
      showVerdictTag,
      verdictOverride,
      style,
      customLogoUrl,
      socialHandle,
    ]
  );

  const liveAverage = useMemo(() => computeUnifiedAverage(buildConfig(aspect)), [buildConfig, aspect]);
  const liveVerdict = useMemo(() => getVerdictForScore(liveAverage), [liveAverage]);

  const captionText = useMemo(
    () => buildRatingsCaption(buildConfig(aspect), socialHandle),
    [buildConfig, aspect, socialHandle]
  );

  const handleGenerate = useCallback(async () => {
    setRendering(true);
    try {
      const res = await renderRatingsCardCanvas(buildConfig(aspect));
      setPreviewUrl(res.dataUrl);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر توليد صورة التقييمات.');
    } finally {
      setRendering(false);
    }
  }, [aspect, buildConfig, onToast]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void handleGenerate();
    }, 200);
    return () => window.clearTimeout(t);
  }, [handleGenerate]);

  const handleDownloadCurrent = () => {
    if (!previewUrl) return;
    triggerPngDownload(previewUrl, `otakuflqma-ratings-${layout}-${aspect}.png`);
    onToast('success', 'تم تنزيل صورة التقييمات بجودة عالية.');
  };

  const handleBatchExportAllAspects = async () => {
    setBatchExporting(true);
    try {
      const entries: ZipEntryInput[] = [];
      const presets: SocialAspectPreset[] = ['portrait_4x5', 'story_9x16', 'square_1x1'];
      for (const p of presets) {
        const res = await renderRatingsCardCanvas(buildConfig(p));
        entries.push({ name: `otakuflqma-ratings-${layout}-${p}.png`, data: res.blob });
      }
      if (captionText) {
        entries.push({ name: 'caption.txt', data: captionText });
      }
      const zipBlob = await createZipBlob(entries);
      triggerBlobDownload(zipBlob, `otakuflqma-ratings-${layout}-all-sizes.zip`);
      onToast('success', 'تم تصدير المقاسات الثلاثة (4:5 + 9:16 + 1:1) والنص في ملف ZIP.');
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تصدير الحزمة.');
    } finally {
      setBatchExporting(false);
    }
  };

  const handleCopyCaption = async () => {
    if (!captionText) return;
    try {
      await navigator.clipboard.writeText(captionText);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      onToast('error', 'تعذر نسخ النص الترويجي.');
    }
  };

  const handleApplyPreset = (preset: StudioPresetRecord) => {
    setStyle({
      theme: preset.theme,
      accentHex: preset.accentHex,
      customBgStart: preset.customBgStart,
      customBgEnd: preset.customBgEnd,
      gradientAngle: preset.gradientAngle,
      customBgImageUrl: preset.customBgImageUrl,
      overlayOpacity: preset.overlayOpacity,
      fontPreset: preset.fontPreset,
      cardRadius: preset.cardRadius,
      showLogo: preset.showLogo,
      logoPosition: preset.logoPosition,
      showFooter: preset.showFooter,
    });
    setAspect(preset.defaultAspect);
    if (preset.socialHandle) setSocialHandle(preset.socialHandle);
    onToast('success', `تم تطبيق تنسيق "${preset.name}".`);
  };

  const compactConfigJson = useMemo(() => {
    const safePoster =
      posterUrl.trim() && !posterUrl.trim().startsWith('data:') && posterUrl.trim().length <= 400
        ? posterUrl.trim()
        : undefined;
    return JSON.stringify({
      templateTab: 'ratings_card',
      layout,
      aspect,
      animeId: selectedAnimeId,
      animeTitle: animeTitle.trim().slice(0, 80),
      posterUrl: safePoster,
      hasCustomPoster: Boolean(posterUrl.trim()),
      anilist: anilistEnabled ? parseScoreInput(anilistScoreRaw) : null,
      mal: malEnabled ? parseScoreInput(malScoreRaw) : null,
      imdb: imdbEnabled ? parseScoreInput(imdbScoreRaw) : null,
      theme: style.theme,
      fontPreset: style.fontPreset,
    });
  }, [
    layout,
    aspect,
    selectedAnimeId,
    animeTitle,
    posterUrl,
    anilistEnabled,
    anilistScoreRaw,
    malEnabled,
    malScoreRaw,
    imdbEnabled,
    imdbScoreRaw,
    style.theme,
    style.fontPreset,
  ]);

  const imdbSearchHref = `https://www.imdb.com/find/?q=${encodeURIComponent(
    (englishTitle || animeTitle || 'anime').trim()
  )}&s=tt`;

  return (
    <div className="min-w-0 space-y-6 pb-24 md:pb-0">
      {/* Studio Header */}
      <div className="flex flex-col gap-4 border-b border-[#101318]/10 pb-5 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-extrabold text-[#101318] dark:text-white flex items-center gap-2">
              <Star className="h-5 w-5 text-[#F5C518] fill-[#F5C518]" />
              <span>صانع صور تقييمات الأنمي (AniList · MAL · IMDb)</span>
            </h1>
            <p className="mt-1 text-xs text-[#4B5563] dark:text-[#BEBBB5]">
              أنشئ بطاقات مقارنة التقييمات من AniList وMyAnimeList وIMDb مع حساب المتوسط الموحّد تلقائياً وتصدير كل المقاسات.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#101318]/12 bg-[#F6F7F9] p-1 dark:border-white/12 dark:bg-[#101318]">
              <button
                type="button"
                onClick={() => setSeasonMode('single')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  seasonMode === 'single'
                    ? 'bg-[#E60066] text-white'
                    : 'text-[#4B5563] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:text-white'
                }`}
              >
                موسم محدد
              </button>
              <button
                type="button"
                onClick={() => setSeasonMode('all')}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  seasonMode === 'all'
                    ? 'bg-[#E60066] text-white'
                    : 'text-[#4B5563] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:text-white'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>كل المواسم</span>
              </button>
            </div>

            {seasonMode === 'single' && (
              <select
                value={seasonKey}
                onChange={(e) => setSeasonKey(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[#101318]/15 bg-white px-3 py-2 text-xs font-semibold text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
              >
                {seasons.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.labelAr} ({s.year})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Layout Selector Strip */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {LAYOUT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLayout(opt.id)}
              className={`min-h-[44px] shrink-0 rounded-xl border px-3.5 py-2 text-right transition-colors ${
                layout === opt.id
                  ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                  : 'border-[#101318]/12 bg-white text-[#434956] hover:border-[#D4AF37]/60 dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]'
              }`}
            >
              <div className="text-xs font-extrabold whitespace-nowrap">{opt.label}</div>
              <div className="text-[10px] opacity-75 whitespace-nowrap">{opt.subtitle}</div>
            </button>
          ))}
        </div>

        {/* Live Unified Average Pill */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] px-3.5 py-2.5 text-xs dark:border-white/10 dark:bg-[#181B22]">
          <span className="font-bold text-[#101318] dark:text-white">المتوسط الموحّد الحالي:</span>
          <span
            className="font-mono-nums rounded-lg bg-[#101318] px-2.5 py-1 text-sm font-black dark:bg-black/60"
            style={{ color: liveVerdict.color }}
          >
            {liveAverage !== null ? `${liveAverage.toFixed(2)} / 10` : '—'}
          </span>
          <span className="font-semibold" style={{ color: liveVerdict.color }}>
            {verdictOverride.trim() || liveVerdict.label}
          </span>
        </div>
      </div>

      {/* Main Responsive Split: Controls + Sticky Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Controls Column */}
        <div className={`${focusMode ? 'hidden' : 'xl:col-span-5'} order-2 xl:order-1 min-w-0`}>
          <StudioStyleControls
            aspect={aspect}
            onAspectChange={setAspect}
            style={style}
            onStyleChange={setStyle}
            socialHandle={socialHandle}
            onSocialHandleChange={setSocialHandle}
            onError={(msg) => onToast('error', msg)}
            contentSlot={
              <div className="space-y-4">
                {/* Pick Anime from Catalog */}
                <div className="space-y-2 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                  <label className="block text-xs font-bold text-[#101318] dark:text-white">
                    استيراد سريع لبيانات وتقييمات أنمي من الكتالوج
                  </label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#646B7A]" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="ابحث بالاسم العربي أو الإنجليزي..."
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-white pr-8 pl-3 text-xs dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                    />
                  </div>
                  <select
                    value={selectedAnimeId ?? ''}
                    onChange={(e) => {
                      const picked = itemMap.get(Number(e.target.value));
                      if (!picked) return;
                      applyAnimeItem(picked);
                      onToast('success', `تم استيراد "${getDisplayTitle(picked).primary}".`);
                    }}
                    disabled={loadingSeason || items.length === 0}
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-white px-3 text-xs dark:border-white/15 dark:bg-[#181B22] dark:text-white disabled:opacity-60"
                  >
                    <option value="">
                      {loadingSeason ? 'جارٍ تحميل الأنميات...' : '— اختر أنمي لاستيراد تقييماته تلقائياً —'}
                    </option>
                    {filteredSearchItems.map((a) => (
                      <option key={a.id} value={a.id}>
                        {formatItemOptionLabel(a)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3 Platform Rating Cards */}
                <div className="space-y-3">
                  {/* AniList */}
                  <div className="rounded-xl border border-[#02A9FF]/45 bg-[#02A9FF]/6 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
                        <input
                          type="checkbox"
                          checked={anilistEnabled}
                          onChange={(e) => setAnilistEnabled(e.target.checked)}
                          className="h-4 w-4 accent-[#02A9FF]"
                        />
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-black text-white"
                          style={{ backgroundColor: RATINGS_PLATFORM_META.anilist.badgeBg }}
                        >
                          AniList
                        </span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#434956] dark:text-[#BEBBB5]">
                        <input
                          type="checkbox"
                          checked={anilistAsPercent}
                          onChange={(e) => setAnilistAsPercent(e.target.checked)}
                          className="h-3.5 w-3.5 accent-[#02A9FF]"
                        />
                        <span>عرض كنسبة (%)</span>
                      </label>
                    </div>
                    {anilistEnabled && (
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            التقييم (/10 أو %)
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            inputMode="decimal"
                            value={anilistScoreRaw}
                            onChange={(e) => setAnilistScoreRaw(e.target.value)}
                            placeholder="8.6"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            الترتيب
                          </label>
                          <input
                            type="text"
                            value={anilistRank}
                            onChange={(e) => setAnilistRank(e.target.value)}
                            placeholder="#15"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            المصوتون
                          </label>
                          <input
                            type="text"
                            value={anilistVotes}
                            onChange={(e) => setAnilistVotes(e.target.value)}
                            placeholder="120K تقييم"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* MyAnimeList */}
                  <div className="rounded-xl border border-[#4F7DF3]/45 bg-[#2E51A2]/8 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
                        <input
                          type="checkbox"
                          checked={malEnabled}
                          onChange={(e) => setMalEnabled(e.target.checked)}
                          className="h-4 w-4 accent-[#2E51A2]"
                        />
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-black text-white"
                          style={{ backgroundColor: RATINGS_PLATFORM_META.mal.badgeBg }}
                        >
                          MAL
                        </span>
                        <span className="text-[11px] opacity-75">MyAnimeList</span>
                      </label>
                    </div>
                    {malEnabled && (
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            التقييم (/10)
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            inputMode="decimal"
                            value={malScoreRaw}
                            onChange={(e) => setMalScoreRaw(e.target.value)}
                            placeholder="8.85"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            الترتيب
                          </label>
                          <input
                            type="text"
                            value={malRank}
                            onChange={(e) => setMalRank(e.target.value)}
                            placeholder="#28"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            المصوتون
                          </label>
                          <input
                            type="text"
                            value={malVotes}
                            onChange={(e) => setMalVotes(e.target.value)}
                            placeholder="240K تقييم"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* IMDb */}
                  <div className="rounded-xl border border-[#F5C518]/55 bg-[#F5C518]/8 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
                        <input
                          type="checkbox"
                          checked={imdbEnabled}
                          onChange={(e) => setImdbEnabled(e.target.checked)}
                          className="h-4 w-4 accent-[#F5C518]"
                        />
                        <span
                          className="rounded px-2 py-0.5 text-[11px] font-black"
                          style={{
                            backgroundColor: RATINGS_PLATFORM_META.imdb.badgeBg,
                            color: RATINGS_PLATFORM_META.imdb.badgeTextColor,
                          }}
                        >
                          IMDb
                        </span>
                      </label>
                      <a
                        href={imdbSearchHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#F5C518]/60 bg-[#F5C518]/15 px-2 py-1 text-[10px] font-bold text-[#8A6D00] hover:bg-[#F5C518]/25 dark:text-[#F5C518]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>بحث في IMDb</span>
                      </a>
                    </div>
                    {imdbEnabled && (
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            التقييم (/10)
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            inputMode="decimal"
                            value={imdbScoreRaw}
                            onChange={(e) => setImdbScoreRaw(e.target.value)}
                            placeholder="8.9"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            الترتيب / ملاحظة
                          </label>
                          <input
                            type="text"
                            value={imdbRank}
                            onChange={(e) => setImdbRank(e.target.value)}
                            placeholder="Top 250"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5] mb-1">
                            المصوتون
                          </label>
                          <input
                            type="text"
                            value={imdbVotes}
                            onChange={(e) => setImdbVotes(e.target.value)}
                            placeholder="85K تقييم"
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Anime Poster Upload / URL */}
                <div className="space-y-2 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#101318] dark:text-white">
                      بوستر الأنمي
                    </label>
                    {posterUrl && (
                      <button
                        type="button"
                        onClick={() => setPosterUrl('')}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-red-600 hover:bg-red-500/10 dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>إزالة</span>
                      </button>
                    )}
                  </div>
                  <input
                    ref={posterInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setPosterUploading(true);
                      try {
                        const compressed = await compressPosterFile(file);
                        setPosterUrl(compressed);
                        onToast('success', 'تم رفع بوستر الأنمي.');
                      } catch (err) {
                        onToast('error', (err as Error).message || 'تعذر تحميل الصورة.');
                      } finally {
                        setPosterUploading(false);
                      }
                    }}
                  />
                  <div className="flex items-center gap-2.5">
                    <div className="h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-[#101318]/15 bg-[#E5E7EB] dark:border-white/15 dark:bg-[#181B22] flex items-center justify-center">
                      {posterUrl ? (
                        <img src={posterUrl} alt="بوستر" className="h-full w-full object-cover" />
                      ) : (
                        <ImageIcon className="h-4 w-4 text-[#9CA3AF]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => posterInputRef.current?.click()}
                        disabled={posterUploading}
                        className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#E60066]/60 bg-[#E60066]/8 px-3 text-[11px] font-bold text-[#C80058] hover:bg-[#E60066]/14 dark:text-[#FF8AB5]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{posterUploading ? 'جارٍ المعالجة...' : 'رفع بوستر من الجهاز'}</span>
                      </button>
                      <input
                        type="url"
                        dir="ltr"
                        value={posterUrl.startsWith('data:') ? '' : posterUrl}
                        onChange={(e) => setPosterUrl(e.target.value)}
                        placeholder="أو الصق رابط البوستر https://..."
                        className="min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-[11px] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                      />
                    </div>
                  </div>
                </div>

                {/* Titles & Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                      اسم الأنمي
                    </label>
                    <input
                      type="text"
                      value={animeTitle}
                      onChange={(e) => setAnimeTitle(e.target.value)}
                      placeholder="اسم الأنمي..."
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                      الاسم الإنجليزي
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={englishTitle}
                      onChange={(e) => setEnglishTitle(e.target.value)}
                      placeholder="English Title"
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={formatLabel}
                    onChange={(e) => setFormatLabel(e.target.value)}
                    placeholder="TV"
                    className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                  <input
                    type="text"
                    value={yearLabel}
                    onChange={(e) => setYearLabel(e.target.value)}
                    placeholder="السنة"
                    className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                  <input
                    type="text"
                    value={studioName}
                    onChange={(e) => setStudioName(e.target.value)}
                    placeholder="الاستوديو"
                    className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                  <input
                    type="text"
                    value={episodesLabel}
                    onChange={(e) => setEpisodesLabel(e.target.value)}
                    placeholder="12 حلقة"
                    className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                      الشارة العلوية
                    </label>
                    <input
                      type="text"
                      value={badgeText}
                      onChange={(e) => setBadgeText(e.target.value)}
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                      حكم مخصص (اختياري)
                    </label>
                    <input
                      type="text"
                      value={verdictOverride}
                      onChange={(e) => setVerdictOverride(e.target.value)}
                      placeholder="يُحسب تلقائياً إن تُرك فارغاً"
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                    ملاحظة / ملخص قصير (اختياري)
                  </label>
                  <input
                    type="text"
                    value={subtitleNote}
                    onChange={(e) => setSubtitleNote(e.target.value)}
                    placeholder="مثال: أعلى تقييم أنمي هذا الموسم عبر المنصات الثلاث!"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                      سؤال التفاعل (CTA)
                    </label>
                    <input
                      type="text"
                      value={ctaText}
                      onChange={(e) => setCtaText(e.target.value)}
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                      سطر المصادر
                    </label>
                    <input
                      type="text"
                      value={sourceNote}
                      onChange={(e) => setSourceNote(e.target.value)}
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                </div>

                {/* Display Toggles */}
                <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1 text-xs font-semibold text-[#101318] dark:text-[#D4D2CD]">
                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={showAverageCard}
                      onChange={(e) => setShowAverageCard(e.target.checked)}
                      className="h-4 w-4 accent-[#E60066]"
                    />
                    <span>بطاقة المتوسط الموحّد</span>
                  </label>
                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={showProgressBars}
                      onChange={(e) => setShowProgressBars(e.target.checked)}
                      className="h-4 w-4 accent-[#E60066]"
                    />
                    <span>أشرطة التقدم</span>
                  </label>
                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={showVerdictTag}
                      onChange={(e) => setShowVerdictTag(e.target.checked)}
                      className="h-4 w-4 accent-[#E60066]"
                    />
                    <span>الحكم النهائي</span>
                  </label>
                </div>
              </div>
            }
            exportSlot={
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadCurrent}
                    disabled={!previewUrl || rendering}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#E60066] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
                  >
                    <Download className="h-4 w-4 shrink-0" />
                    <span>تحميل المقاس الحالي</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleBatchExportAllAspects}
                    disabled={batchExporting}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/12 px-4 py-2.5 text-xs font-bold text-[#9A721E] hover:bg-[#D4AF37]/20 dark:text-[#F2D27A] disabled:opacity-60 whitespace-nowrap"
                  >
                    <FolderArchive className="h-4 w-4 shrink-0" />
                    <span>{batchExporting ? 'جارٍ الضغط...' : 'تصدير كل المقاسات (ZIP)'}</span>
                  </button>
                </div>

                {captionText && (
                  <div className="rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#9A721E] dark:text-[#F2D27A]">
                        نص المنشور الجاهز (Caption)
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyCaption}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-[#E60066] hover:bg-[#E60066]/10"
                      >
                        {copiedCaption ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedCaption ? 'تم النسخ' : 'نسخ النص'}</span>
                      </button>
                    </div>
                    <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[#434956] dark:text-[#D4D2CD]">
                      {captionText}
                    </pre>
                  </div>
                )}

                <StudioPresetsQueuePanel
                  studioKind="post"
                  templateKind="ratings_card"
                  seasonKey={seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey}
                  aspect={aspect}
                  style={style}
                  socialHandle={socialHandle}
                  suggestedTitle={`تقييمات: ${animeTitle.trim() || 'أنمي'}`}
                  caption={captionText}
                  animeTitles={animeTitle.trim() ? [animeTitle.trim()] : []}
                  configJson={compactConfigJson}
                  onApplyPreset={handleApplyPreset}
                  onToast={onToast}
                  onBatchExportAllAspects={handleBatchExportAllAspects}
                  batchExporting={batchExporting}
                  batchExportLabel="تصدير دفعي للثلاث مقاسات (4:5 · 9:16 · 1:1)"
                  quickEnqueueRef={quickEnqueueRef}
                />
              </div>
            }
          />
        </div>

        {/* Live Preview Stage */}
        <div
          className={`${
            focusMode ? 'xl:col-span-12' : 'xl:col-span-7 xl:sticky xl:top-20'
          } order-1 xl:order-2 min-w-0 max-w-full flex flex-col items-center justify-center rounded-2xl border border-[#101318]/10 bg-[#EBEEF3] p-3.5 sm:p-7 dark:border-white/10 dark:bg-[#14171F]`}
        >
          <div className="mb-3 flex flex-wrap w-full items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#101318] dark:text-white flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-[#E60066]" />
              <span>معاينة صورة التقييمات ({SOCIAL_ASPECT_PRESETS[aspect].ratioLabel})</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSafeZones((p) => !p)}
                aria-pressed={showSafeZones}
                className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold whitespace-nowrap ${
                  showSafeZones
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-[#101318]/15 bg-white text-[#101318] hover:border-emerald-500/50 dark:border-white/15 dark:bg-[#181B22] dark:text-white'
                }`}
              >
                <Scan className="h-3.5 w-3.5" />
                <span>حدود الأمان</span>
              </button>
              <button
                type="button"
                onClick={() => setFocusMode((p) => !p)}
                aria-pressed={focusMode}
                className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold whitespace-nowrap ${
                  focusMode
                    ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                    : 'border-[#101318]/15 bg-white text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white'
                }`}
              >
                {focusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                <span>{focusMode ? 'إظهار الأدوات' : 'وضع التركيز'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={rendering}
                className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white px-3 py-1.5 text-[11px] font-bold text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rendering ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
            </div>
          </div>

          {/* Mobile quick aspect switcher */}
          <div className="mb-3 flex w-full gap-1.5 md:hidden">
            {(['portrait_4x5', 'story_9x16', 'square_1x1'] as SocialAspectPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setAspect(p)}
                className={`min-h-[40px] flex-1 rounded-lg border text-xs font-extrabold ${
                  aspect === p
                    ? 'border-[#E60066] bg-[#E60066] text-white'
                    : 'border-[#101318]/15 bg-white text-[#434956] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                }`}
              >
                {SOCIAL_ASPECT_PRESETS[p].ratioLabel}
              </button>
            ))}
          </div>

          {previewUrl ? (
            <div className="relative inline-block max-w-full overflow-hidden rounded-2xl border border-white/15 shadow-2xl leading-none">
              <img
                src={previewUrl}
                alt="معاينة صورة تقييمات الأنمي"
                className={`${focusMode ? 'max-h-[72vh] md:max-h-[82vh]' : 'max-h-[56vh] md:max-h-[76vh]'} block h-auto max-w-full w-auto object-contain`}
              />
              {showSafeZones && (
                <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0">
                  {aspect === 'story_9x16' ? (
                    <>
                      <div className="absolute inset-x-0 top-0 h-[13.5%] border-b border-dashed border-rose-400/90 bg-rose-500/20 flex items-end justify-center pb-1.5">
                        <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                          واجهة الحساب / العنوان (14%)
                        </span>
                      </div>
                      <div className="absolute inset-x-0 bottom-0 h-[19%] border-t border-dashed border-rose-400/90 bg-rose-500/20 flex items-start justify-center pt-1.5">
                        <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                          منطقة التفاعل والوصف (19%)
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="absolute inset-[5%] rounded-lg border-2 border-dashed border-emerald-400/80" />
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-[320px] sm:h-[480px] w-full max-w-[420px] items-center justify-center rounded-2xl border border-dashed border-[#101318]/20 text-xs text-[#646B7A] dark:border-white/20">
              جارٍ تجهيز معاينة التقييمات...
            </div>
          )}
        </div>
      </div>

      {/* Mobile Sticky Bottom Quick Action Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-[#101318]/12 bg-white/95 px-3 py-2.5 shadow-[0_-6px_24px_rgba(0,0,0,0.12)] backdrop-blur-md dark:border-white/12 dark:bg-[#181B22]/95 md:hidden">
        <button
          type="button"
          onClick={handleDownloadCurrent}
          disabled={!previewUrl || rendering}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#E60066] px-4 text-xs font-extrabold text-white active:scale-[0.99] disabled:opacity-55"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>تصدير / حفظ الصورة</span>
        </button>
        <button
          type="button"
          onClick={() => void quickEnqueueRef.current?.()}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/60 bg-[#D4AF37]/15 px-3 text-xs font-extrabold text-[#9A721E] active:scale-[0.99] dark:text-[#F2D27A]"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>إضافة للطابور</span>
        </button>
      </div>
    </div>
  );
}
