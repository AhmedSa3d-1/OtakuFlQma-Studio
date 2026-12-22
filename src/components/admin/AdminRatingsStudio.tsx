import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  Globe,
  Image as ImageIcon,
  Images,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Scan,
  Share2,
  ArrowDown,
  ArrowUp,
  ListOrdered,
  Shuffle,
  Sparkles,
  Star,
  Swords,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioPresetRecord, StudioQueueItemRecord } from '../../firebase/studioStore';
import type { AnimeItem } from '../../types/anime';
import { getDisplayTitle } from '../../utils/animeFilter';
import {
  buildRatingsCaption,
  buildRatingsVersusCaption,
  buildStackedRatingsListCaption,
  buildTop5RatingsCaption,
  computeUnifiedAverage,
  getVerdictForScore,
  RATINGS_PLATFORM_META,
  renderRatingsCardCanvas,
  renderRatingsVersusCanvas,
  renderStackedRatingsListCanvas,
  renderTop5RatingsCarouselSlide,
  type RatingsCardConfig,
  type RatingsCardLayout,
  type RatingsPlatformKey,
  type RatingsVersusConfig,
  type StackedListValueMode,
  type StackedListVisualPreset,
  type StackedRatingsListConfig,
  type StackedRatingsRowItem,
  type Top5RatingsCarouselConfig,
  type Top5RatingsItemInput,
  type VersusAnimeEntry,
} from '../../utils/ratingsCardRenderer';
import {
  DEFAULT_STUDIO_STYLE,
  SOCIAL_ASPECT_PRESETS,
  type SocialAspectPreset,
  type StudioStyleConfig,
} from '../../utils/socialStudioTypes';
import type { SeasonOption } from '../../utils/season';
import { createZipBlob, triggerBlobDownload, type ZipEntryInput } from '../../utils/zipBuilder';
import {
  fetchFreeAnimeRatings,
  type UnifiedAnimeSearchResult,
} from '../../utils/freeAnimeApi';
import { GlobalAnimeSearchBox } from './GlobalAnimeSearchBox';
import { MultiPlatformCaptionBox } from './MultiPlatformCaptionBox';
import { StudioPresetsQueuePanel } from './StudioPresetsQueuePanel';
import { StudioStyleControls } from './StudioStyleControls';
import { useStudioAnimeCatalog } from './useStudioAnimeCatalog';
import { useStudioUndoHistory } from '../../hooks/useStudioUndoHistory';
import {
  buildSeasonEpisodesCaption,
  renderSeasonEpisodesChartCanvas,
  type EpisodeScorePoint,
  type SeasonEpisodesChartConfig,
} from '../../utils/seasonEpisodesChartRenderer';
import {
  fetchAnimeEpisodeScoresFree,
  fetchRandomAniListAnime,
  pickRandomItems,
} from '../../utils/studioSmartFill';

interface AdminRatingsStudioProps {
  seasons: SeasonOption[];
  activeSeasonKey: string;
  customLogoUrl?: string | null;
  token: string | null;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type RatingsStudioMode =
  | 'single'
  | 'stacked_list'
  | 'versus'
  | 'top5_carousel'
  | 'season_episodes_chart';

interface ImdbApiResponse {
  found: boolean;
  imdbId?: string;
  title?: string;
  year?: string;
  rating?: number | null;
  votesCount?: number | null;
  votesFormatted?: string;
  imdbUrl?: string;
  error?: string;
}

interface RatingsStudioSavedPrefs {
  mode?: RatingsStudioMode;
  layout?: RatingsCardLayout;
  aspect?: SocialAspectPreset;
  style?: StudioStyleConfig;
  socialHandle?: string;
  showAverageCard?: boolean;
  showProgressBars?: boolean;
  showVerdictTag?: boolean;
  autoFetchImdb?: boolean;
  top5Countdown?: boolean;
  multiAspectPreview?: boolean;
}

const PREFS_STORAGE_KEY = 'otakuflqma_ratings_studio_prefs_v1';

const MODE_OPTIONS: ReadonlyArray<{
  id: RatingsStudioMode;
  label: string;
  subtitle: string;
  Icon: typeof Star;
}> = [
  { id: 'stacked_list', label: 'قائمة متراصة (إنفوجرافيك)', subtitle: 'شرائط · توب 10 · سنة وأصوات', Icon: ListOrdered },
  { id: 'season_episodes_chart', label: 'تقييمات حلقات الموسم', subtitle: 'منحنى حلقة بحلقة', Icon: TrendingUp },
  { id: 'single', label: 'تقييم أنمي / حلقة', subtitle: '9.8 عملاق · إكليل غار · بطاقات', Icon: Star },
  { id: 'versus', label: 'مقارنة أنميين VS', subtitle: 'مواجهة تقييمات وجهاً لوجه', Icon: Swords },
  { id: 'top5_carousel', label: 'كاروسيل توب 5 تلقائي', subtitle: 'غلاف + أعلى 5 أنميات بالموسم', Icon: Images },
];

const STACKED_PRESET_OPTIONS: ReadonlyArray<{
  id: StackedListVisualPreset;
  label: string;
  subtitle: string;
}> = [
  { id: 'cinematic_strips', label: 'شرائط سينمائية', subtitle: 'حتى 5 أنميات / حلقات' },
  { id: 'top10_capsules', label: 'كبسولات توب 10', subtitle: 'حتى 10 صفوف ملوّنة' },
  { id: 'year_votes_stack', label: 'الترتيب + السنة والأصوات', subtitle: 'حتى 4 بطاقات درامية' },
];

const LAYOUT_OPTIONS: ReadonlyArray<{
  id: RatingsCardLayout;
  label: string;
  subtitle: string;
}> = [
  { id: 'hero_score_spotlight', label: 'الرقم العملاق (9.8)', subtitle: 'خلفية كاملة + نجمة ذهبية' },
  { id: 'laurel_record', label: 'إكليل الغار (إنجاز)', subtitle: 'تقييم قياسي بإطار ذهبي' },
  { id: 'scoreboard', label: 'لوحة التقييمات', subtitle: 'بوستر + بطاقات + متوسط' },
  { id: 'hero_overlay', label: 'بوستر كامل', subtitle: 'خلفية سينمائية + أرقام عائمة' },
  { id: 'editorial_split', label: 'انقسام مجلة', subtitle: 'بوستر جانبي + أشرطة أفقية' },
  { id: 'comparison_bars', label: 'مقارنة بالأشرطة', subtitle: 'عداد دائري + أشرطة عريضة' },
];

function loadSavedPrefs(): RatingsStudioSavedPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as RatingsStudioSavedPrefs) : {};
  } catch {
    return {};
  }
}

function savePrefs(prefs: RatingsStudioSavedPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

function formatCompactCount(count: number | null | undefined): string {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return '';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M تقييم`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}K تقييم`;
  return `${count} تقييم`;
}

function parseScoreInput(raw: string): number | null {
  const cleaned = raw.trim().replace('%', '').replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num > 10 ? Math.min(10, Math.round((num / 10) * 100) / 100) : Math.min(10, num);
}

function safeNonDataUrl(url: string): string | undefined {
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.length > 400) return undefined;
  return trimmed;
}

function normalizeAnimeAniListScore(anime: AnimeItem): number | null {
  const rawAl = anime.crossSource?.anilistScore ?? anime.score ?? null;
  if (typeof rawAl !== 'number' || !Number.isFinite(rawAl) || rawAl <= 0) return null;
  return rawAl > 10 ? Math.round((rawAl / 10) * 100) / 100 : Math.round(rawAl * 100) / 100;
}

function computeAnimeSortScore(anime: AnimeItem): number {
  const unified = anime.crossSource?.unifiedScore;
  if (typeof unified === 'number' && unified > 0) return unified > 10 ? unified / 10 : unified;
  const al = normalizeAnimeAniListScore(anime);
  const mal = anime.crossSource?.malScore ?? null;
  const vals = [al, mal].filter((v): v is number => typeof v === 'number' && v > 0);
  if (vals.length === 0) return 0;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function animeToTop5Input(anime: AnimeItem): Top5RatingsItemInput {
  const titles = getDisplayTitle(anime);
  return {
    title: titles.primary,
    englishTitle: anime.title.english || anime.title.romaji || undefined,
    posterImageUrl: anime.coverImage || null,
    bannerImageUrl: anime.bannerImage || null,
    studioName: anime.studios[0] || undefined,
    yearLabel: String(anime.startDate.year || anime.seasonYear || '') || undefined,
    formatLabel: anime.format || 'TV',
    episodesLabel: anime.episodes ? `${anime.episodes} حلقة` : undefined,
    anilistScore: normalizeAnimeAniListScore(anime),
    malScore: anime.crossSource?.malScore ?? null,
    imdbScore: null,
    malVotesText: formatCompactCount(anime.crossSource?.malScoredBy) || undefined,
    malRankText: anime.crossSource?.malRank ? `#${anime.crossSource.malRank}` : undefined,
  };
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

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = /data:([^;]+);/.exec(header || '');
  const mime = mimeMatch?.[1] || 'image/png';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function fetchLiveImdbRating(title: string, year?: string): Promise<ImdbApiResponse> {
  const params = new URLSearchParams({ title: title.trim() });
  if (year && /^\d{4}$/.test(year.trim())) {
    params.set('year', year.trim());
  }
  const resp = await fetch(`./api/imdb-rating?${params.toString()}`);
  if (!resp.ok) {
    throw new Error(`تعذر الاتصال بخدمة IMDb (رمز ${resp.status}).`);
  }
  return (await resp.json()) as ImdbApiResponse;
}

export function AdminRatingsStudio({
  seasons,
  activeSeasonKey,
  customLogoUrl,
  token,
  onToast,
}: AdminRatingsStudioProps) {
  const initialPrefs = useMemo(() => loadSavedPrefs(), []);

  const handleCatalogError = useCallback((msg: string) => onToast('error', msg), [onToast]);

  const {
    seasonMode,
    setSeasonMode,
    seasonKey,
    setSeasonKey,
    selectedSeason,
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

  // Top-level studio mode & prefs
  const [studioMode, setStudioMode] = useState<RatingsStudioMode>(initialPrefs.mode || 'single');
  const [layout, setLayout] = useState<RatingsCardLayout>(initialPrefs.layout || 'scoreboard');
  const [aspect, setAspect] = useState<SocialAspectPreset>(initialPrefs.aspect || 'portrait_4x5');
  const [style, setStyle] = useState<StudioStyleConfig>(
    initialPrefs.style ? { ...DEFAULT_STUDIO_STYLE, ...initialPrefs.style } : { ...DEFAULT_STUDIO_STYLE }
  );
  const [socialHandle, setSocialHandle] = useState(initialPrefs.socialHandle || '@OtakuFlQma');
  const [focusMode, setFocusMode] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [multiAspectPreview, setMultiAspectPreview] = useState(Boolean(initialPrefs.multiAspectPreview));
  const [autoFetchImdb, setAutoFetchImdb] = useState(initialPrefs.autoFetchImdb !== false);
  const quickEnqueueRef = useRef<(() => Promise<void>) | null>(null);
  const posterInputRef = useRef<HTMLInputElement | null>(null);
  const initializedRef = useRef(false);

  // Single anime metadata fields
  const [selectedAnimeId, setSelectedAnimeId] = useState<number | null>(null);
  const [selectedMalId, setSelectedMalId] = useState<number | null>(null);
  const [allRatingsLoading, setAllRatingsLoading] = useState(false);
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

  // Platform scores (Single mode)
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
  const [imdbFoundUrl, setImdbFoundUrl] = useState<string | null>(null);

  // Optional Extra Platforms: Crunchyroll & Rotten Tomatoes
  const [crEnabled, setCrEnabled] = useState(false);
  const [crScoreRaw, setCrScoreRaw] = useState('');
  const [crVotes, setCrVotes] = useState('');
  const [crRank, setCrRank] = useState('');

  const [rtEnabled, setRtEnabled] = useState(false);
  const [rtScoreRaw, setRtScoreRaw] = useState('');
  const [rtVotes, setRtVotes] = useState('');
  const [rtRank, setRtRank] = useState('');

  // Extra visual options
  const [showAverageCard, setShowAverageCard] = useState(initialPrefs.showAverageCard !== false);
  const [showProgressBars, setShowProgressBars] = useState(initialPrefs.showProgressBars !== false);
  const [showVerdictTag, setShowVerdictTag] = useState(initialPrefs.showVerdictTag !== false);
  const [verdictOverride, setVerdictOverride] = useState('');

  // VERSUS Mode state
  const [vsBadge, setVsBadge] = useState('مقارنة التقييمات وجهاً لوجه');
  const [vsHeadline, setVsHeadline] = useState('مواجهة التقييمات العالمية');
  const [vsCta, setVsCta] = useState('أيهما يستحق التقييم الأعلى برأيك؟ شاركنا بالتعليقات!');
  const [vsIncludeCr, setVsIncludeCr] = useState(false);
  const [vsIncludeRt, setVsIncludeRt] = useState(false);
  const [vsIdA, setVsIdA] = useState<number | null>(null);
  const [vsIdB, setVsIdB] = useState<number | null>(null);
  const [vsLoadingImdbA, setVsLoadingImdbA] = useState(false);
  const [vsLoadingImdbB, setVsLoadingImdbB] = useState(false);
  const [vsEntryA, setVsEntryA] = useState<VersusAnimeEntry>({
    title: 'أنمي 1',
    posterImageUrl: null,
    anilist: null,
    mal: null,
    imdb: null,
  });
  const [vsEntryB, setVsEntryB] = useState<VersusAnimeEntry>({
    title: 'أنمي 2',
    posterImageUrl: null,
    anilist: null,
    mal: null,
    imdb: null,
  });

  // Top-5 Auto Carousel Mode state
  const [top5Title, setTop5Title] = useState('أعلى 5 أنميات تقييماً في الموسم');
  const [top5Subtitle, setTop5Subtitle] = useState('مرتبة حسب متوسط تقييمات AniList وMyAnimeList وIMDb');
  const [top5Countdown, setTop5Countdown] = useState(initialPrefs.top5Countdown !== false);
  const [top5SlideIdx, setTop5SlideIdx] = useState(0);
  const [top5CustomIds, setTop5CustomIds] = useState<number[]>([]);
  const [top5ImdbMap, setTop5ImdbMap] = useState<Record<number, number>>({});
  const [top5FetchingImdb, setTop5FetchingImdb] = useState(false);

  // Stacked Ratings List Infographic Mode state
  const [stackedPreset, setStackedPreset] = useState<StackedListVisualPreset>('cinematic_strips');
  const [stackedPlatform, setStackedPlatform] = useState<RatingsPlatformKey>('imdb');
  const [stackedValueMode, setStackedValueMode] = useState<StackedListValueMode>('score');
  const [stackedHeaderTitle, setStackedHeaderTitle] = useState('أعلى الأنميات تقييماً');
  const [stackedHeaderSubtitle, setStackedHeaderSubtitle] = useState('تقييمات حقيقية عبر المنصات العالمية');
  const [stackedBadge, setStackedBadge] = useState('');
  const [stackedStartRank, setStackedStartRank] = useState(1);
  const [stackedRows, setStackedRows] = useState<StackedRatingsRowItem[]>([]);
  const [stackedFetchingAll, setStackedFetchingAll] = useState(false);
  const stackedSeededRef = useRef(false);

  // Season Episodes Rating Chart state
  const [chartAnimeTitle, setChartAnimeTitle] = useState('أنمي الموسم');
  const [chartSubtitle, setChartSubtitle] = useState('منحنى تقييم الحلقات حلقة بحلقة');
  const [chartPlatform, setChartPlatform] = useState('IMDb');
  const [chartImageUrl, setChartImageUrl] = useState('');
  const [chartEpisodes, setChartEpisodes] = useState<EpisodeScorePoint[]>([
    { episode: 1, score: 8.4 },
    { episode: 2, score: 8.1 },
    { episode: 3, score: 8.6 },
    { episode: 4, score: 8.9 },
    { episode: 5, score: 8.3 },
    { episode: 6, score: 9.1 },
    { episode: 7, score: 8.7 },
    { episode: 8, score: 9.4 },
    { episode: 9, score: 9.0 },
    { episode: 10, score: 9.2 },
    { episode: 11, score: 9.6 },
    { episode: 12, score: 9.5 },
  ]);

  const styleHistory = useStudioUndoHistory(style, setStyle, { limit: 25 });
  const [smartFillLoading, setSmartFillLoading] = useState(false);

  // Preview & Export
  const [rendering, setRendering] = useState(false);
  const [batchExporting, setBatchExporting] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [multiPreviews, setMultiPreviews] = useState<Partial<Record<SocialAspectPreset, string>>>({});
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [sharing, setSharing] = useState(false);

  // Persist user prefs to localStorage
  useEffect(() => {
    savePrefs({
      mode: studioMode,
      layout,
      aspect,
      style,
      socialHandle,
      showAverageCard,
      showProgressBars,
      showVerdictTag,
      autoFetchImdb,
      top5Countdown,
      multiAspectPreview,
    });
  }, [
    studioMode,
    layout,
    aspect,
    style,
    socialHandle,
    showAverageCard,
    showProgressBars,
    showVerdictTag,
    autoFetchImdb,
    top5Countdown,
    multiAspectPreview,
  ]);

  // Keep source note synced with enabled extra platforms
  const updateDefaultSourceNote = useCallback(
    (hasCr: boolean, hasRt: boolean) => {
      const parts = ['AniList', 'MyAnimeList', 'IMDb'];
      if (hasCr) parts.push('Crunchyroll');
      if (hasRt) parts.push('Rotten Tomatoes');
      setSourceNote(`المصادر: ${parts.join(' · ')}`);
    },
    []
  );

  // Unified FREE Ratings Fetch (AniList GraphQL + Jikan v4 MAL + IMDb Cinemeta)
  const handleFetchAllFreeRatings = useCallback(
    async (
      opts?: {
        anilistId?: number | null;
        malId?: number | null;
        title?: string;
        year?: string | number | null;
      },
      silent = false
    ) => {
      const targetTitle = (opts?.title ?? (englishTitle || animeTitle)).trim();
      const targetYear = opts?.year ?? (yearLabel.trim() || null);
      const targetAlId = opts?.anilistId ?? selectedAnimeId;
      const targetMalId = opts?.malId ?? selectedMalId;

      if (!targetTitle && !targetAlId && !targetMalId) {
        if (!silent) onToast('error', 'اختر أنمي أو اكتب اسمه أولاً.');
        return;
      }

      setAllRatingsLoading(true);
      try {
        const res = await fetchFreeAnimeRatings({
          anilistId: targetAlId,
          malId: targetMalId,
          title: targetTitle,
          year: targetYear,
        });

        let updatedCount = 0;

        if (res.anilist.score !== null && res.anilist.score > 0) {
          setAnilistEnabled(true);
          setAnilistScoreRaw(res.anilist.score.toFixed(1));
          if (res.anilist.votesFormatted) setAnilistVotes(res.anilist.votesFormatted);
          updatedCount += 1;
        }

        if (res.mal.score !== null && res.mal.score > 0) {
          setMalEnabled(true);
          setMalScoreRaw(res.mal.score.toFixed(2));
          if (res.mal.votesFormatted) setMalVotes(res.mal.votesFormatted);
          if (res.mal.rank) setMalRank(`#${res.mal.rank}`);
          if (res.mal.malId) setSelectedMalId(res.mal.malId);
          updatedCount += 1;
        }

        if (res.imdb.found && res.imdb.rating !== null && res.imdb.rating > 0) {
          setImdbEnabled(true);
          setImdbScoreRaw(res.imdb.rating.toFixed(1));
          if (res.imdb.votesFormatted) setImdbVotes(res.imdb.votesFormatted);
          setImdbFoundUrl(res.imdb.imdbUrl || null);
          updatedCount += 1;
        } else if (res.imdb.imdbUrl) {
          setImdbFoundUrl(res.imdb.imdbUrl);
        }

        if (!silent) {
          if (updatedCount > 0) {
            onToast(
              'success',
              `تم جلب تقييمات ${updatedCount} من أصل 3 منصات مجاناً (AniList · MAL · IMDb).`
            );
          } else {
            onToast('error', 'لم يتم العثور على تقييمات إضافية — يمكنك إدخالها يدوياً.');
          }
        }
      } catch (err) {
        if (!silent) {
          onToast('error', (err as Error).message || 'تعذر جلب التقييمات المجانية.');
        }
      } finally {
        setAllRatingsLoading(false);
      }
    },
    [englishTitle, animeTitle, yearLabel, selectedAnimeId, selectedMalId, onToast]
  );

  const applyAnimeItem = useCallback(
    (anime: AnimeItem, shouldFetchAll = autoFetchImdb) => {
      const titles = getDisplayTitle(anime);
      const eng = anime.title.english || anime.title.romaji || '';
      const yr = String(anime.startDate.year || anime.seasonYear || '');

      setSelectedAnimeId(anime.id);
      setSelectedMalId(anime.malId ?? null);
      setAnimeTitle(titles.primary);
      setEnglishTitle(eng);
      setPosterUrl(anime.coverImage || '');
      setBannerUrl(anime.bannerImage || '');
      setFormatLabel(anime.format || 'TV');
      setYearLabel(yr);
      setStudioName(anime.studios[0] || '');
      setEpisodesLabel(anime.episodes ? `${anime.episodes} حلقة` : '');

      const alScore = normalizeAnimeAniListScore(anime);
      setAnilistScoreRaw(alScore !== null ? alScore.toFixed(1) : '');
      setAnilistVotes(formatCompactCount(anime.crossSource?.anilistPopularity ?? anime.popularity));
      setAnilistRank('');

      const rawMal = anime.crossSource?.malScore ?? null;
      setMalScoreRaw(typeof rawMal === 'number' && rawMal > 0 ? rawMal.toFixed(2) : '');
      setMalVotes(formatCompactCount(anime.crossSource?.malScoredBy));
      setMalRank(anime.crossSource?.malRank ? `#${anime.crossSource.malRank}` : '');

      setImdbScoreRaw('');
      setImdbVotes('');
      setImdbRank('');
      setImdbFoundUrl(null);

      if (shouldFetchAll && (eng || titles.primary)) {
        void handleFetchAllFreeRatings(
          {
            anilistId: anime.id,
            malId: anime.malId ?? null,
            title: eng || titles.primary,
            year: yr,
          },
          true
        );
      }
    },
    [autoFetchImdb, handleFetchAllFreeRatings]
  );

  const applySearchResult = useCallback(
    (res: UnifiedAnimeSearchResult) => {
      if (res.rawInternal) {
        applyAnimeItem(res.rawInternal, autoFetchImdb);
        onToast('success', `تم اختيار "${res.titlePrimary}" وجارٍ تحديث التقييمات المجانية.`);
        return;
      }
      setSelectedAnimeId(res.id);
      setSelectedMalId(res.idMal);
      setAnimeTitle(res.titlePrimary);
      setEnglishTitle(res.titleEnglish || res.titleRomaji || '');
      setPosterUrl(res.coverImage || '');
      setBannerUrl(res.bannerImage || '');
      setFormatLabel(res.format || 'TV');
      setYearLabel(res.year ? String(res.year) : '');
      setStudioName(res.studio || '');
      setEpisodesLabel(res.episodes ? `${res.episodes} حلقة` : '');
      setAnilistScoreRaw(res.anilistScore !== null ? res.anilistScore.toFixed(1) : '');
      setAnilistVotes(formatCompactCount(res.anilistPopularity));
      setAnilistRank('');
      setMalScoreRaw('');
      setMalVotes('');
      setMalRank('');
      setImdbScoreRaw('');
      setImdbVotes('');
      setImdbRank('');
      setImdbFoundUrl(null);

      onToast('success', `تم استيراد "${res.titlePrimary}" من AniList — جارٍ جلب MAL وIMDb...`);
      void handleFetchAllFreeRatings(
        {
          anilistId: res.id,
          malId: res.idMal,
          title: res.titleEnglish || res.titleRomaji || res.titlePrimary,
          year: res.year,
        },
        true
      );
    },
    [applyAnimeItem, autoFetchImdb, handleFetchAllFreeRatings, onToast]
  );

  const applyVersusAnime = useCallback(
    (side: 'A' | 'B', anime: AnimeItem) => {
      const titles = getDisplayTitle(anime);
      const entry: VersusAnimeEntry = {
        title: titles.primary,
        englishTitle: anime.title.english || anime.title.romaji || undefined,
        posterImageUrl: anime.coverImage || null,
        studioName: anime.studios[0] || undefined,
        yearLabel: String(anime.startDate.year || anime.seasonYear || '') || undefined,
        anilist: normalizeAnimeAniListScore(anime),
        mal: anime.crossSource?.malScore ?? null,
        imdb: null,
        crunchyroll: null,
        rottenTomatoes: null,
      };
      if (side === 'A') {
        setVsIdA(anime.id);
        setVsEntryA(entry);
      } else {
        setVsIdB(anime.id);
        setVsEntryB(entry);
      }
    },
    []
  );

  const applyVersusSearchResult = useCallback(
    (side: 'A' | 'B', res: UnifiedAnimeSearchResult) => {
      if (res.rawInternal) {
        applyVersusAnime(side, res.rawInternal);
      } else {
        const entry: VersusAnimeEntry = {
          title: res.titlePrimary,
          englishTitle: res.titleEnglish || res.titleRomaji || undefined,
          posterImageUrl: res.coverImage || null,
          studioName: res.studio || undefined,
          yearLabel: res.year ? String(res.year) : undefined,
          anilist: res.anilistScore,
          mal: res.malScore,
          imdb: null,
          crunchyroll: null,
          rottenTomatoes: null,
        };
        if (side === 'A') {
          setVsIdA(res.id);
          setVsEntryA(entry);
        } else {
          setVsIdB(res.id);
          setVsEntryB(entry);
        }
      }
      // Enrich all 3 free ratings for this side automatically
      const setLoading = side === 'A' ? setVsLoadingImdbA : setVsLoadingImdbB;
      setLoading(true);
      void fetchFreeAnimeRatings({
        anilistId: res.id,
        malId: res.idMal,
        title: res.titleEnglish || res.titleRomaji || res.titlePrimary,
        year: res.year,
      })
        .then((ratings) => {
          const patch: Partial<VersusAnimeEntry> = {};
          if (ratings.anilist.score !== null) patch.anilist = ratings.anilist.score;
          if (ratings.mal.score !== null) patch.mal = ratings.mal.score;
          if (ratings.imdb.rating !== null) patch.imdb = ratings.imdb.rating;
          if (side === 'A') setVsEntryA((p) => ({ ...p, ...patch }));
          else setVsEntryB((p) => ({ ...p, ...patch }));
          onToast('success', `تم تحديث تقييمات "${res.titlePrimary}" من API المجاني.`);
        })
        .catch(() => {
          // keep initial values
        })
        .finally(() => setLoading(false));
    },
    [applyVersusAnime, onToast]
  );

  const handleFetchVersusImdb = async (side: 'A' | 'B') => {
    const target = side === 'A' ? vsEntryA : vsEntryB;
    const setLoading = side === 'A' ? setVsLoadingImdbA : setVsLoadingImdbB;
    const query = (target.englishTitle || target.title || '').trim();
    if (!query) return;
    setLoading(true);
    try {
      const res = await fetchFreeAnimeRatings({
        anilistId: side === 'A' ? vsIdA : vsIdB,
        title: query,
        year: target.yearLabel,
      });
      const patch: Partial<VersusAnimeEntry> = {};
      if (res.anilist.score !== null) patch.anilist = res.anilist.score;
      if (res.mal.score !== null) patch.mal = res.mal.score;
      if (res.imdb.rating !== null) patch.imdb = res.imdb.rating;
      if (Object.keys(patch).length > 0) {
        if (side === 'A') setVsEntryA((p) => ({ ...p, ...patch }));
        else setVsEntryB((p) => ({ ...p, ...patch }));
        onToast('success', `تم تحديث تقييمات "${target.title}" (AniList · MAL · IMDb).`);
      } else {
        onToast('error', `لم يُعثر على تقييمات إضافية لـ "${target.title}".`);
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر جلب التقييمات.');
    } finally {
      setLoading(false);
    }
  };

  // Sorted top anime pool
  const sortedByScore = useMemo(
    () => [...items].sort((a, b) => computeAnimeSortScore(b) - computeAnimeSortScore(a)),
    [items]
  );

  // Initialize defaults once catalog loads
  useEffect(() => {
    if (initializedRef.current || sortedByScore.length === 0) return;
    initializedRef.current = true;
    applyAnimeItem(sortedByScore[0], autoFetchImdb);
    applyVersusAnime('A', sortedByScore[0]);
    applyVersusAnime('B', sortedByScore[1] ?? sortedByScore[0]);
    setTop5CustomIds(sortedByScore.slice(0, 5).map((a) => a.id));
  }, [sortedByScore, applyAnimeItem, applyVersusAnime, autoFetchImdb]);

  // Update default Top-5 title when season changes
  useEffect(() => {
    if (seasonMode === 'all') {
      setTop5Title('أعلى 5 أنميات تقييماً على الإطلاق');
    } else if (selectedSeason?.labelAr) {
      setTop5Title(`أعلى 5 أنميات تقييماً — ${selectedSeason.labelAr}`);
    }
  }, [seasonMode, selectedSeason]);

  const top5Items = useMemo<Top5RatingsItemInput[]>(() => {
    const picked =
      top5CustomIds.length >= 2
        ? top5CustomIds
            .map((id) => itemMap.get(id))
            .filter((x): x is AnimeItem => Boolean(x))
            .slice(0, 5)
        : sortedByScore.slice(0, 5);
    return picked.map((anime) => ({
      ...animeToTop5Input(anime),
      imdbScore: top5ImdbMap[anime.id] ?? null,
    }));
  }, [top5CustomIds, itemMap, sortedByScore, top5ImdbMap]);

  const handleAutoPickTop5 = () => {
    const top = sortedByScore.slice(0, 5).map((a) => a.id);
    setTop5CustomIds(top);
    setTop5SlideIdx(0);
    onToast('success', 'تم اختيار أعلى 5 أنميات تقييماً تلقائياً.');
  };

  const handleFetchTop5Imdb = async () => {
    const pool =
      top5CustomIds.length >= 2
        ? top5CustomIds
            .map((id) => itemMap.get(id))
            .filter((x): x is AnimeItem => Boolean(x))
            .slice(0, 5)
        : sortedByScore.slice(0, 5);
    if (pool.length === 0) return;

    setTop5FetchingImdb(true);
    let foundCount = 0;
    try {
      const nextMap: Record<number, number> = { ...top5ImdbMap };
      for (const a of pool) {
        const q = a.title.english || a.title.romaji || getDisplayTitle(a).primary;
        const yr = String(a.startDate.year || a.seasonYear || '');
        try {
          const res = await fetchLiveImdbRating(q, yr);
          if (res.found && typeof res.rating === 'number' && res.rating > 0) {
            nextMap[a.id] = res.rating;
            foundCount += 1;
          }
        } catch {
          // skip individual failures
        }
      }
      setTop5ImdbMap(nextMap);
      onToast(
        foundCount > 0 ? 'success' : 'error',
        foundCount > 0
          ? `تم تحديث تقييمات IMDb لـ ${foundCount} من أصل ${pool.length} أنميات.`
          : 'لم يتم العثور على تقييمات IMDb إضافية حالياً.'
      );
    } finally {
      setTop5FetchingImdb(false);
    }
  };


  const buildSingleConfig = useCallback(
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
      crunchyroll: {
        enabled: crEnabled,
        score: parseScoreInput(crScoreRaw),
        votesText: crVotes.trim(),
        rankText: crRank.trim(),
      },
      rottenTomatoes: {
        enabled: rtEnabled,
        score: parseScoreInput(rtScoreRaw),
        votesText: rtVotes.trim(),
        rankText: rtRank.trim(),
        displayAsPercent: true,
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
      crEnabled,
      crScoreRaw,
      crVotes,
      crRank,
      rtEnabled,
      rtScoreRaw,
      rtVotes,
      rtRank,
      showAverageCard,
      showProgressBars,
      showVerdictTag,
      verdictOverride,
      style,
      customLogoUrl,
      socialHandle,
    ]
  );

  const buildVersusConfig = useCallback(
    (targetAspect: SocialAspectPreset): RatingsVersusConfig => ({
      badgeText: vsBadge.trim() || 'مقارنة التقييمات وجهاً لوجه',
      headline: vsHeadline.trim() || 'مواجهة التقييمات العالمية',
      ctaText: vsCta.trim(),
      animeA: vsEntryA,
      animeB: vsEntryB,
      includeCrunchyroll: vsIncludeCr,
      includeRottenTomatoes: vsIncludeRt,
      aspect: targetAspect,
      theme: style.theme,
      style,
      brand: {
        customLogoUrl,
        socialHandle,
        socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
      },
    }),
    [vsBadge, vsHeadline, vsCta, vsEntryA, vsEntryB, vsIncludeCr, vsIncludeRt, style, customLogoUrl, socialHandle]
  );

  const buildTop5Config = useCallback(
    (targetAspect: SocialAspectPreset): Top5RatingsCarouselConfig => ({
      seasonTitle: top5Title.trim() || 'أعلى 5 أنميات تقييماً في الموسم',
      subtitle: top5Subtitle.trim() || undefined,
      items: top5Items,
      countdownOrder: top5Countdown,
      aspect: targetAspect,
      theme: style.theme,
      style,
      brand: {
        customLogoUrl,
        socialHandle,
        socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
      },
    }),
    [top5Title, top5Subtitle, top5Items, top5Countdown, style, customLogoUrl, socialHandle]
  );

  // Seed stacked list rows automatically on first catalog load
  useEffect(() => {
    if (stackedSeededRef.current || sortedByScore.length === 0) return;
    stackedSeededRef.current = true;
    const seed = sortedByScore.slice(0, 5).map((anime) => {
      const titles = getDisplayTitle(anime);
      const rawAl = normalizeAnimeAniListScore(anime);
      const mal = anime.crossSource?.malScore ?? null;
      const votesCount = anime.crossSource?.malScoredBy ?? anime.crossSource?.anilistPopularity ?? anime.popularity ?? null;
      return {
        id: `row_${anime.id}`,
        title: titles.primary,
        subtitle: anime.studios[0] || '',
        imageUrl: anime.bannerImage || anime.coverImage || null,
        yearLabel: String(anime.startDate.year || anime.seasonYear || ''),
        score: mal ?? rawAl,
        votesText: formatCompactCount(votesCount).replace(' تقييم', ''),
      };
    });
    setStackedRows(seed);
  }, [sortedByScore]);

  const handleAutoFillStackedFromSeason = (count: number) => {
    const next = sortedByScore.slice(0, count).map((anime) => {
      const titles = getDisplayTitle(anime);
      const al = normalizeAnimeAniListScore(anime);
      const mal = anime.crossSource?.malScore ?? null;
      const votesCount = anime.crossSource?.malScoredBy ?? anime.crossSource?.anilistPopularity ?? anime.popularity ?? null;
      const pickedScore = stackedPlatform === 'anilist' ? al : mal ?? al;
      return {
        id: `row_${anime.id}_${Date.now()}`,
        title: titles.primary,
        subtitle: anime.studios[0] || '',
        imageUrl: anime.bannerImage || anime.coverImage || null,
        yearLabel: String(anime.startDate.year || anime.seasonYear || ''),
        score: pickedScore,
        votesText: formatCompactCount(votesCount).replace(' تقييم', ''),
      };
    });
    setStackedRows(next);
    onToast('success', `تمت تعبئة أعلى ${next.length} أنميات في القائمة.`);
  };

  const handleAddSearchResultToStacked = (res: UnifiedAnimeSearchResult) => {
    const maxAllowed = stackedPreset === 'top10_capsules' ? 10 : stackedPreset === 'year_votes_stack' ? 4 : 5;
    const newId = `row_${res.id}_${Date.now()}`;
    const initialScore = stackedPlatform === 'anilist' ? res.anilistScore : res.malScore ?? res.anilistScore;
    const newRow: StackedRatingsRowItem = {
      id: newId,
      title: res.titlePrimary,
      subtitle: res.studio || '',
      imageUrl: res.bannerImage || res.coverImage || null,
      yearLabel: res.year ? String(res.year) : '',
      score: initialScore,
      votesText: formatCompactCount(res.malScoredBy ?? res.anilistPopularity).replace(' تقييم', ''),
    };
    setStackedRows((prev) => [...prev.slice(0, maxAllowed - 1), newRow]);

    // Auto-fetch live free ratings for the added anime
    void fetchFreeAnimeRatings({
      anilistId: res.id,
      malId: res.idMal,
      title: res.titleEnglish || res.titleRomaji || res.titlePrimary,
      year: res.year,
    })
      .then((ratings) => {
        setStackedRows((prev) =>
          prev.map((row) => {
            if (row.id !== newId) return row;
            const liveScore =
              stackedPlatform === 'imdb'
                ? ratings.imdb.rating ?? row.score
                : stackedPlatform === 'mal'
                  ? ratings.mal.score ?? row.score
                  : stackedPlatform === 'anilist'
                    ? ratings.anilist.score ?? row.score
                    : row.score;
            const liveVotes =
              stackedPlatform === 'imdb'
                ? ratings.imdb.votesFormatted
                : stackedPlatform === 'mal'
                  ? ratings.mal.votesFormatted
                  : ratings.anilist.votesFormatted;
            return {
              ...row,
              score: liveScore,
              votesText: liveVotes ? liveVotes.replace(' تقييم', '') : row.votesText,
            };
          })
        );
      })
      .catch(() => {
        // keep initial values
      });
  };

  const handleFetchStackedRatingsFree = async () => {
    if (stackedRows.length === 0) return;
    setStackedFetchingAll(true);
    let updated = 0;
    try {
      const nextRows = [...stackedRows];
      for (let i = 0; i < nextRows.length; i += 1) {
        const row = nextRows[i];
        try {
          const res = await fetchFreeAnimeRatings({
            title: row.title,
            year: row.yearLabel || null,
          });
          const liveScore =
            stackedPlatform === 'imdb'
              ? res.imdb.rating
              : stackedPlatform === 'mal'
                ? res.mal.score
                : stackedPlatform === 'anilist'
                  ? res.anilist.score
                  : res.mal.score ?? res.anilist.score;
          const liveVotes =
            stackedPlatform === 'imdb'
              ? res.imdb.votesFormatted
              : stackedPlatform === 'mal'
                ? res.mal.votesFormatted
                : res.anilist.votesFormatted;
          if (liveScore !== null && liveScore > 0) {
            nextRows[i] = {
              ...row,
              score: liveScore,
              votesText: liveVotes ? liveVotes.replace(' تقييم', '') : row.votesText,
            };
            updated += 1;
          }
        } catch {
          // continue next row
        }
      }
      setStackedRows(nextRows);
      onToast(
        updated > 0 ? 'success' : 'error',
        updated > 0
          ? `تم تحديث تقييمات ${updated} من ${nextRows.length} صفوف من API المجاني.`
          : 'لم يتم العثور على تقييمات إضافية للصفوف الحالية.'
      );
    } finally {
      setStackedFetchingAll(false);
    }
  };

  const smartFillRatingsMeta = useMemo((): {
    label: string;
    subtitle: string;
  } => {
    switch (studioMode) {
      case 'single':
        return {
          label: 'جلب أنمي عشوائي بتقييماته الحقيقية',
          subtitle: 'يختار أنمي عشوائياً من AniList/الكتالوج ويجلب تقييمات AniList وMAL وIMDb تلقائياً.',
        };
      case 'versus':
        return {
          label: 'مواجهة عشوائية + جلب تقييمات الطرفين',
          subtitle: 'ينتقي عملين متنافسين ويجلب تقييمات المنصات العالمية لكليهما فوراً.',
        };
      case 'top5_carousel':
        return {
          label: 'توليد توب 5 عشوائي + جلب تقييمات IMDb',
          subtitle: 'ينتقي 5 أنميات مميزة في الشرائح ويجلب لها تقييمات IMDb الحقيقية.',
        };
      case 'stacked_list':
        return {
          label: 'ملء قائمة عشوائية وجلب تقييمات المنصة',
          subtitle: 'يملأ القائمة من AniList أو الموسم ويجلب التقييمات والأصوات تلقائياً.',
        };
      case 'season_episodes_chart':
        return {
          label: 'جلب منحنى حلقات أنمي عشوائي',
          subtitle: 'يختار أنمي ويجلب تقييمات الحلقات حلقة بحلقة أو يبني المنحنى حسب تقييمه الفعلي.',
        };
      default:
        return {
          label: 'ملء عشوائي من المصادر',
          subtitle: 'تعبئة تلقائية متكاملة للقالب الحالي.',
        };
    }
  }, [studioMode]);

  const handleSmartFillRatings = useCallback(async () => {
    setSmartFillLoading(true);
    try {
      if (studioMode === 'single') {
        const remotePool = await fetchRandomAniListAnime({
          filter: Math.random() > 0.45 ? 'top_rated' : 'popular',
          excludeIds: selectedAnimeId ? [selectedAnimeId] : [],
          count: 4,
        });
        const pickedRemote = remotePool[0];
        if (pickedRemote) {
          const localMatch = items.find((c) => c.id === pickedRemote.id);
          const primaryTitle = localMatch ? getDisplayTitle(localMatch).primary : pickedRemote.titlePrimary;
          const engTitle = pickedRemote.titleEnglish || pickedRemote.titleRomaji || primaryTitle;
          setSelectedAnimeId(pickedRemote.id);
          setSelectedMalId(pickedRemote.idMal);
          setAnimeTitle(primaryTitle);
          setEnglishTitle(engTitle);
          setPosterUrl(pickedRemote.coverImage || localMatch?.coverImage || '');
          setBannerUrl(pickedRemote.bannerImage || localMatch?.bannerImage || '');
          setFormatLabel(pickedRemote.format || 'TV');
          setYearLabel(pickedRemote.year ? String(pickedRemote.year) : '');
          setStudioName(pickedRemote.studio || localMatch?.studios[0] || '');
          setEpisodesLabel(pickedRemote.episodes ? `${pickedRemote.episodes} حلقة` : '');
          if (pickedRemote.averageScore) {
            setAnilistScoreRaw(pickedRemote.averageScore.toFixed(1));
          }
          setAnilistVotes(formatCompactCount(pickedRemote.popularity));
          await handleFetchAllFreeRatings(
            {
              anilistId: pickedRemote.id,
              malId: pickedRemote.idMal,
              title: engTitle,
              year: pickedRemote.year,
            },
            false
          );
          return;
        }
        const localFallback =
          pickRandomItems(items.slice(0, Math.min(items.length, 40)), 1, (x) => x.id === selectedAnimeId)[0] ??
          items[0];
        if (localFallback) {
          applyAnimeItem(localFallback, true);
          onToast('success', `تم اختيار "${getDisplayTitle(localFallback).primary}" وجلب تقييماته.`);
        }
        return;
      }

      if (studioMode === 'versus') {
        const remotePair = await fetchRandomAniListAnime({
          filter: 'top_rated',
          excludeIds: [vsIdA ?? 0, vsIdB ?? 0].filter(Boolean),
          count: 4,
        });
        let itemA: AnimeItem | null = null;
        let itemB: AnimeItem | null = null;
        if (remotePair.length >= 2) {
          const [a, b] = remotePair;
          const localA = items.find((c) => c.id === a.id);
          const localB = items.find((c) => c.id === b.id);
          const entryA: VersusAnimeEntry = {
            title: localA ? getDisplayTitle(localA).primary : a.titlePrimary,
            englishTitle: a.titleEnglish || a.titleRomaji || undefined,
            posterImageUrl: a.coverImage || localA?.coverImage || null,
            studioName: a.studio || localA?.studios[0] || undefined,
            yearLabel: a.year ? String(a.year) : undefined,
            anilist: a.averageScore,
            mal: localA?.crossSource?.malScore ?? null,
            imdb: null,
          };
          const entryB: VersusAnimeEntry = {
            title: localB ? getDisplayTitle(localB).primary : b.titlePrimary,
            englishTitle: b.titleEnglish || b.titleRomaji || undefined,
            posterImageUrl: b.coverImage || localB?.coverImage || null,
            studioName: b.studio || localB?.studios[0] || undefined,
            yearLabel: b.year ? String(b.year) : undefined,
            anilist: b.averageScore,
            mal: localB?.crossSource?.malScore ?? null,
            imdb: null,
          };
          setVsIdA(a.id);
          setVsIdB(b.id);
          setVsEntryA(entryA);
          setVsEntryB(entryB);

          const [rA, rB] = await Promise.all([
            fetchFreeAnimeRatings({ anilistId: a.id, malId: a.idMal, title: a.titleEnglish || a.titlePrimary, year: a.year }).catch(() => null),
            fetchFreeAnimeRatings({ anilistId: b.id, malId: b.idMal, title: b.titleEnglish || b.titlePrimary, year: b.year }).catch(() => null),
          ]);
          if (rA) {
            setVsEntryA((p) => ({
              ...p,
              anilist: rA.anilist.score ?? p.anilist,
              mal: rA.mal.score ?? p.mal,
              imdb: rA.imdb.rating ?? p.imdb,
            }));
          }
          if (rB) {
            setVsEntryB((p) => ({
              ...p,
              anilist: rB.anilist.score ?? p.anilist,
              mal: rB.mal.score ?? p.mal,
              imdb: rB.imdb.rating ?? p.imdb,
            }));
          }
          onToast('success', `مواجهة جديدة: ${entryA.title} ضد ${entryB.title} مع التقييمات.`);
          return;
        }
        const localPair = pickRandomItems(items.slice(0, Math.min(items.length, 35)), 2);
        itemA = localPair[0] ?? null;
        itemB = localPair[1] ?? null;
        if (itemA && itemB) {
          applyVersusAnime('A', itemA);
          applyVersusAnime('B', itemB);
          onToast('success', 'تم اختيار مواجهة عشوائية من الكتالوج.');
        }
        return;
      }

      if (studioMode === 'top5_carousel') {
        const pool = sortedByScore.slice(0, Math.min(sortedByScore.length, 24));
        const picked = pickRandomItems(pool, 5);
        if (picked.length >= 2) {
          const ordered = [...picked].sort((a, b) => computeAnimeSortScore(b) - computeAnimeSortScore(a));
          setTop5CustomIds(ordered.map((x) => x.id));
          setTop5SlideIdx(0);
          setTop5Title(
            seasonMode === 'all'
              ? 'مختارات التوب 5 — الأعلى تقييماً'
              : `توب 5 مختار — ${selectedSeason?.labelAr || 'الموسم الحالي'}`
          );
          const nextMap: Record<number, number> = { ...top5ImdbMap };
          let found = 0;
          for (const a of ordered) {
            const q = a.title.english || a.title.romaji || getDisplayTitle(a).primary;
            const yr = String(a.startDate.year || a.seasonYear || '');
            try {
              const res = await fetchLiveImdbRating(q, yr);
              if (res.found && typeof res.rating === 'number' && res.rating > 0) {
                nextMap[a.id] = res.rating;
                found += 1;
              }
            } catch {
              // ignore individual failure
            }
          }
          setTop5ImdbMap(nextMap);
          onToast(
            'success',
            found > 0
              ? `تم تجهيز 5 أنميات وتحديث IMDb لـ ${found} منها.`
              : 'تم تجهيز 5 أنميات جديدة في التوب 5.'
          );
        }
        return;
      }

      if (studioMode === 'stacked_list') {
        const targetCount = stackedPreset === 'top10_capsules' ? 10 : stackedPreset === 'year_votes_stack' ? 4 : 5;
        const remoteList = await fetchRandomAniListAnime({
          filter: stackedPlatform === 'anilist' ? 'top_rated' : 'popular',
          count: targetCount,
        });

        let baseRows: Array<{
          row: StackedRatingsRowItem;
          anilistId?: number;
          malId?: number | null;
          searchTitle: string;
          year?: number | null;
        }> = [];

        if (remoteList.length >= Math.min(4, targetCount)) {
          baseRows = remoteList.slice(0, targetCount).map((m, idx) => {
            const localMatch = items.find((c) => c.id === m.id);
            const title = localMatch ? getDisplayTitle(localMatch).primary : m.titlePrimary;
            return {
              row: {
                id: `row_${m.id}_${Date.now()}_${idx}`,
                title,
                subtitle: m.studio || localMatch?.studios[0] || '',
                imageUrl: m.bannerImage || m.coverImage || localMatch?.coverImage || null,
                yearLabel: m.year ? String(m.year) : '',
                score: m.averageScore,
                votesText: formatCompactCount(m.popularity).replace(' تقييم', ''),
              },
              anilistId: m.id,
              malId: m.idMal,
              searchTitle: m.titleEnglish || m.titleRomaji || title,
              year: m.year,
            };
          });
        } else {
          const pickedLocal = pickRandomItems(sortedByScore.slice(0, Math.min(sortedByScore.length, 32)), targetCount);
          baseRows = pickedLocal.map((a, idx) => ({
            row: {
              id: `row_${a.id}_${Date.now()}_${idx}`,
              title: getDisplayTitle(a).primary,
              subtitle: a.studios[0] || '',
              imageUrl: a.bannerImage || a.coverImage || null,
              yearLabel: String(a.startDate.year || a.seasonYear || ''),
              score: stackedPlatform === 'anilist' ? normalizeAnimeAniListScore(a) : a.crossSource?.malScore ?? normalizeAnimeAniListScore(a),
              votesText: formatCompactCount(a.crossSource?.malScoredBy ?? a.popularity).replace(' تقييم', ''),
            },
            anilistId: a.id,
            malId: a.malId,
            searchTitle: a.title.english || a.title.romaji || getDisplayTitle(a).primary,
            year: a.startDate.year || a.seasonYear,
          }));
        }

        const initialRows = baseRows.map((b) => b.row);
        setStackedRows(initialRows);

        const enriched = await Promise.all(
          baseRows.map(async (entry) => {
            try {
              const r = await fetchFreeAnimeRatings({
                anilistId: entry.anilistId,
                malId: entry.malId,
                title: entry.searchTitle,
                year: entry.year,
              });
              const liveScore =
                stackedPlatform === 'imdb'
                  ? r.imdb.rating ?? entry.row.score
                  : stackedPlatform === 'mal'
                    ? r.mal.score ?? entry.row.score
                    : r.anilist.score ?? entry.row.score;
              const liveVotes =
                stackedPlatform === 'imdb'
                  ? r.imdb.votesFormatted
                  : stackedPlatform === 'mal'
                    ? r.mal.votesFormatted
                    : r.anilist.votesFormatted;
              return {
                ...entry.row,
                score: liveScore,
                votesText: liveVotes ? liveVotes.replace(' تقييم', '') : entry.row.votesText,
              };
            } catch {
              return entry.row;
            }
          })
        );

        enriched.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        setStackedRows(enriched);
        onToast('success', `تمت تعبئة ${enriched.length} صفوف وتحديث التقييمات من المصادر.`);
        return;
      }

      if (studioMode === 'season_episodes_chart') {
        const remotePool = await fetchRandomAniListAnime({ filter: 'top_rated', count: 6 });
        const candidate =
          remotePool.find((m) => m.titlePrimary !== chartAnimeTitle && (!m.episodes || m.episodes >= 6)) ??
          remotePool[0];
        if (candidate) {
          const localMatch = items.find((c) => c.id === candidate.id);
          const displayTitle = localMatch ? getDisplayTitle(localMatch).primary : candidate.titlePrimary;
          const epRes = await fetchAnimeEpisodeScoresFree({
            malId: candidate.idMal,
            title: candidate.titleEnglish || candidate.titleRomaji || candidate.titlePrimary,
            anilistScore: candidate.averageScore,
            episodesCount: candidate.episodes,
          });
          setChartAnimeTitle(displayTitle);
          setChartImageUrl(candidate.bannerImage || candidate.coverImage || '');
          setChartPlatform(epRes.fromLiveApi ? 'MyAnimeList' : 'IMDb');
          setChartSubtitle(
            epRes.fromLiveApi ? 'تقييمات الحلقات الفعلية (حلقة بحلقة)' : 'منحنى تقييم الحلقات عبر الموسم'
          );
          setChartEpisodes(epRes.episodes);
          onToast(
            'success',
            epRes.fromLiveApi
              ? `تم جلب تقييمات الحلقات الفعلية لأنمي "${displayTitle}".`
              : `تم تجهيز منحنى حلقات "${displayTitle}".`
          );
          return;
        }
        const fallbackLocal = pickRandomItems(items.slice(0, 30), 1)[0];
        if (fallbackLocal) {
          const displayTitle = getDisplayTitle(fallbackLocal).primary;
          const epRes = await fetchAnimeEpisodeScoresFree({
            malId: fallbackLocal.malId,
            title: fallbackLocal.title.english || fallbackLocal.title.romaji || displayTitle,
            anilistScore: normalizeAnimeAniListScore(fallbackLocal),
            episodesCount: fallbackLocal.episodes,
          });
          setChartAnimeTitle(displayTitle);
          setChartImageUrl(fallbackLocal.bannerImage || fallbackLocal.coverImage || '');
          setChartEpisodes(epRes.episodes);
          onToast('success', `تم تجهيز منحنى حلقات "${displayTitle}".`);
        }
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر الملء العشوائي للتقييمات.');
    } finally {
      setSmartFillLoading(false);
    }
  }, [
    studioMode,
    selectedAnimeId,
    items,
    handleFetchAllFreeRatings,
    applyAnimeItem,
    onToast,
    vsIdA,
    vsIdB,
    applyVersusAnime,
    sortedByScore,
    seasonMode,
    selectedSeason,
    top5ImdbMap,
    stackedPreset,
    stackedPlatform,
    chartAnimeTitle,
  ]);

  const buildStackedConfig = useCallback(
    (targetAspect: SocialAspectPreset): StackedRatingsListConfig => ({
      preset: stackedPreset,
      platformKey: stackedPlatform,
      valueMode: stackedValueMode,
      headerTitle: stackedHeaderTitle.trim() || 'أعلى الأنميات تقييماً',
      headerSubtitle: stackedHeaderSubtitle.trim() || undefined,
      badgeText: stackedBadge.trim() || undefined,
      startRank: stackedStartRank,
      items: stackedRows,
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
      stackedPreset,
      stackedPlatform,
      stackedValueMode,
      stackedHeaderTitle,
      stackedHeaderSubtitle,
      stackedBadge,
      stackedStartRank,
      stackedRows,
      style,
      customLogoUrl,
      socialHandle,
    ]
  );

  const buildEpisodesChartConfig = useCallback(
    (targetAspect: SocialAspectPreset): SeasonEpisodesChartConfig => ({
      animeTitle: chartAnimeTitle.trim() || animeTitle.trim() || 'تقييمات حلقات الموسم',
      seasonSubtitle: chartSubtitle.trim() || 'منحنى تقييم الحلقات حلقة بحلقة',
      platformLabel: chartPlatform.trim() || 'IMDb',
      imageUrl: chartImageUrl.trim() || bannerUrl || posterUrl || null,
      episodes: chartEpisodes,
      aspect: targetAspect,
      theme: style.theme,
      style,
      brand: { customLogoUrl, socialHandle },
    }),
    [chartAnimeTitle, animeTitle, chartSubtitle, chartPlatform, chartImageUrl, bannerUrl, posterUrl, chartEpisodes, style, customLogoUrl, socialHandle]
  );

  const renderForAspect = useCallback(
    async (targetAspect: SocialAspectPreset) => {
      if (studioMode === 'season_episodes_chart') {
        return renderSeasonEpisodesChartCanvas(buildEpisodesChartConfig(targetAspect));
      }
      if (studioMode === 'stacked_list') {
        return renderStackedRatingsListCanvas(buildStackedConfig(targetAspect));
      }
      if (studioMode === 'versus') {
        return renderRatingsVersusCanvas(buildVersusConfig(targetAspect));
      }
      if (studioMode === 'top5_carousel') {
        if (top5Items.length === 0) return null;
        return renderTop5RatingsCarouselSlide(buildTop5Config(targetAspect), top5SlideIdx);
      }
      return renderRatingsCardCanvas(buildSingleConfig(targetAspect));
    },
    [studioMode, buildEpisodesChartConfig, buildStackedConfig, buildVersusConfig, buildTop5Config, top5Items.length, top5SlideIdx, buildSingleConfig]
  );

  const liveAverage = useMemo(() => computeUnifiedAverage(buildSingleConfig(aspect)), [buildSingleConfig, aspect]);
  const liveVerdict = useMemo(() => getVerdictForScore(liveAverage), [liveAverage]);

  const captionText = useMemo(() => {
    if (studioMode === 'season_episodes_chart') {
      return buildSeasonEpisodesCaption(buildEpisodesChartConfig(aspect), socialHandle);
    }
    if (studioMode === 'stacked_list') {
      return buildStackedRatingsListCaption(buildStackedConfig(aspect), socialHandle);
    }
    if (studioMode === 'versus') {
      return buildRatingsVersusCaption(buildVersusConfig(aspect), socialHandle);
    }
    if (studioMode === 'top5_carousel') {
      return buildTop5RatingsCaption(buildTop5Config(aspect), socialHandle);
    }
    return buildRatingsCaption(buildSingleConfig(aspect), socialHandle);
  }, [studioMode, buildEpisodesChartConfig, buildStackedConfig, buildVersusConfig, buildTop5Config, buildSingleConfig, aspect, socialHandle]);

  const handleGenerate = useCallback(async () => {
    setRendering(true);
    try {
      if (multiAspectPreview) {
        const presets: SocialAspectPreset[] = ['portrait_4x5', 'story_9x16', 'square_1x1'];
        const results = await Promise.all(presets.map((p) => renderForAspect(p)));
        const nextMulti: Partial<Record<SocialAspectPreset, string>> = {};
        presets.forEach((p, i) => {
          if (results[i]?.dataUrl) nextMulti[p] = results[i]!.dataUrl;
        });
        setMultiPreviews(nextMulti);
        if (nextMulti[aspect]) setPreviewUrl(nextMulti[aspect]!);
      } else {
        const res = await renderForAspect(aspect);
        if (res) {
          setPreviewUrl(res.dataUrl);
          setMultiPreviews((prev) => ({ ...prev, [aspect]: res.dataUrl }));
        }
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر توليد صورة التقييمات.');
    } finally {
      setRendering(false);
    }
  }, [multiAspectPreview, aspect, renderForAspect, onToast]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void handleGenerate();
    }, 240);
    return () => window.clearTimeout(t);
  }, [handleGenerate]);

  const getExportFilename = useCallback(() => {
    if (studioMode === 'season_episodes_chart') return `otakuflqma-episodes-chart-${aspect}.png`;
    if (studioMode === 'stacked_list') return `otakuflqma-ratings-list-${stackedPreset}-${aspect}.png`;
    if (studioMode === 'versus') return `otakuflqma-ratings-vs-${aspect}.png`;
    if (studioMode === 'top5_carousel') return `otakuflqma-top5-ratings-slide-${top5SlideIdx + 1}-${aspect}.png`;
    return `otakuflqma-ratings-${layout}-${aspect}.png`;
  }, [studioMode, stackedPreset, layout, aspect, top5SlideIdx]);

  const handleDownloadCurrent = () => {
    if (!previewUrl) return;
    triggerPngDownload(previewUrl, getExportFilename());
    onToast('success', 'تم تنزيل صورة التقييمات بجودة عالية.');
  };

  const handleShareNative = async () => {
    if (!previewUrl) return;
    setSharing(true);
    try {
      const blob = dataUrlToBlob(previewUrl);
      const file = new File([blob], getExportFilename(), { type: 'image/png' });
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
        share?: (data: ShareData) => Promise<void>;
      };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({
          files: [file],
          title: animeTitle || 'تقييمات OtakuFlQma',
          text: captionText,
        });
        onToast('success', 'تم فتح قائمة المشاركة.');
      } else {
        triggerPngDownload(previewUrl, getExportFilename());
        onToast('success', 'المشاركة المباشرة غير مدعومة في هذا المتصفح — تم تنزيل الصورة.');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        triggerPngDownload(previewUrl, getExportFilename());
        onToast('error', 'تعذرت المشاركة المباشرة — تم تنزيل الصورة بدلاً منها.');
      }
    } finally {
      setSharing(false);
    }
  };

  const handleBatchExportAllAspects = async () => {
    setBatchExporting(true);
    try {
      const entries: ZipEntryInput[] = [];
      if (studioMode === 'top5_carousel') {
        const totalSlides = top5Items.length + 1;
        for (let i = 0; i < totalSlides; i += 1) {
          const res = await renderTop5RatingsCarouselSlide(buildTop5Config(aspect), i);
          entries.push({
            name: i === 0 ? `00-cover-${aspect}.png` : `0${i}-rank-${aspect}.png`,
            data: res.blob,
          });
        }
        if (captionText) entries.push({ name: 'caption.txt', data: captionText });
        const zipBlob = await createZipBlob(entries);
        triggerBlobDownload(zipBlob, `otakuflqma-top5-ratings-${aspect}.zip`);
        onToast('success', `تم تصدير كاروسيل التوب 5 (${totalSlides} شرائح + النص) في ملف ZIP.`);
        return;
      }

      const presets: SocialAspectPreset[] = ['portrait_4x5', 'story_9x16', 'square_1x1'];
      for (const p of presets) {
        const res = await renderForAspect(p);
        if (res) {
          entries.push({ name: `otakuflqma-ratings-${studioMode}-${p}.png`, data: res.blob });
        }
      }
      if (captionText) entries.push({ name: 'caption.txt', data: captionText });
      const zipBlob = await createZipBlob(entries);
      triggerBlobDownload(zipBlob, `otakuflqma-ratings-${studioMode}-all-sizes.zip`);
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

  // Full draft JSON (strictly non-base64, compact under 12,000 chars)
  const compactConfigJson = useMemo(() => {
    const base = {
      version: 2,
      studioMode,
      aspect,
      style,
      socialHandle,
    };
    if (studioMode === 'versus') {
      return JSON.stringify({
        ...base,
        templateTab: 'ratings_card',
        vsBadge,
        vsHeadline,
        vsCta,
        vsIncludeCr,
        vsIncludeRt,
        vsIdA,
        vsIdB,
        vsEntryA: { ...vsEntryA, posterImageUrl: safeNonDataUrl(vsEntryA.posterImageUrl || '') ?? null },
        vsEntryB: { ...vsEntryB, posterImageUrl: safeNonDataUrl(vsEntryB.posterImageUrl || '') ?? null },
      });
    }
    if (studioMode === 'season_episodes_chart') {
      return JSON.stringify({
        ...base,
        templateTab: 'ratings_card',
        chartAnimeTitle,
        chartSubtitle,
        chartPlatform,
        chartImageUrl: safeNonDataUrl(chartImageUrl) ?? '',
        chartEpisodes,
      });
    }
    if (studioMode === 'stacked_list') {
      return JSON.stringify({
        ...base,
        templateTab: 'ratings_card',
        stackedPreset,
        stackedPlatform,
        stackedValueMode,
        stackedHeaderTitle,
        stackedHeaderSubtitle,
        stackedBadge,
        stackedStartRank,
        stackedRows: stackedRows.map((r) => ({
          ...r,
          imageUrl: safeNonDataUrl(r.imageUrl || '') ?? null,
        })),
      });
    }
    if (studioMode === 'top5_carousel') {
      return JSON.stringify({
        ...base,
        templateTab: 'ratings_card',
        top5Title,
        top5Subtitle,
        top5Countdown,
        top5CustomIds,
        top5ImdbMap,
      });
    }
    return JSON.stringify({
      ...base,
      templateTab: 'ratings_card',
      layout,
      animeId: selectedAnimeId,
      animeTitle: animeTitle.trim().slice(0, 120),
      englishTitle: englishTitle.trim().slice(0, 120),
      posterUrl: safeNonDataUrl(posterUrl),
      bannerUrl: safeNonDataUrl(bannerUrl),
      badgeText,
      subtitleNote,
      formatLabel,
      yearLabel,
      studioName,
      episodesLabel,
      ctaText,
      sourceNote,
      verdictOverride,
      showAverageCard,
      showProgressBars,
      showVerdictTag,
      anilist: { enabled: anilistEnabled, scoreRaw: anilistScoreRaw, asPercent: anilistAsPercent, votes: anilistVotes, rank: anilistRank },
      mal: { enabled: malEnabled, scoreRaw: malScoreRaw, votes: malVotes, rank: malRank },
      imdb: { enabled: imdbEnabled, scoreRaw: imdbScoreRaw, votes: imdbVotes, rank: imdbRank },
      crunchyroll: { enabled: crEnabled, scoreRaw: crScoreRaw, votes: crVotes, rank: crRank },
      rottenTomatoes: { enabled: rtEnabled, scoreRaw: rtScoreRaw, votes: rtVotes, rank: rtRank },
    });
  }, [
    studioMode,
    aspect,
    style,
    socialHandle,
    vsBadge,
    vsHeadline,
    vsCta,
    vsIncludeCr,
    vsIncludeRt,
    vsIdA,
    vsIdB,
    vsEntryA,
    vsEntryB,
    top5Title,
    top5Subtitle,
    top5Countdown,
    top5CustomIds,
    top5ImdbMap,
    chartAnimeTitle,
    chartSubtitle,
    chartPlatform,
    chartImageUrl,
    chartEpisodes,
    layout,
    selectedAnimeId,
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
    verdictOverride,
    showAverageCard,
    showProgressBars,
    showVerdictTag,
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
    crEnabled,
    crScoreRaw,
    crVotes,
    crRank,
    rtEnabled,
    rtScoreRaw,
    rtVotes,
    rtRank,
  ]);

  const handleRestoreQueueItem = (item: StudioQueueItemRecord) => {
    try {
      const parsed = JSON.parse(item.configJson || '{}') as Record<string, any>;
      if (parsed.aspect) setAspect(parsed.aspect as SocialAspectPreset);
      if (parsed.style && typeof parsed.style === 'object') {
        setStyle({ ...DEFAULT_STUDIO_STYLE, ...parsed.style });
      }
      if (typeof parsed.socialHandle === 'string') setSocialHandle(parsed.socialHandle);

      const mode = parsed.studioMode as RatingsStudioMode | undefined;
      if (mode === 'versus') {
        setStudioMode('versus');
        if (typeof parsed.vsBadge === 'string') setVsBadge(parsed.vsBadge);
        if (typeof parsed.vsHeadline === 'string') setVsHeadline(parsed.vsHeadline);
        if (typeof parsed.vsCta === 'string') setVsCta(parsed.vsCta);
        if (typeof parsed.vsIncludeCr === 'boolean') setVsIncludeCr(parsed.vsIncludeCr);
        if (typeof parsed.vsIncludeRt === 'boolean') setVsIncludeRt(parsed.vsIncludeRt);
        if (parsed.vsIdA) setVsIdA(Number(parsed.vsIdA));
        if (parsed.vsIdB) setVsIdB(Number(parsed.vsIdB));
        if (parsed.vsEntryA && typeof parsed.vsEntryA === 'object') setVsEntryA(parsed.vsEntryA);
        if (parsed.vsEntryB && typeof parsed.vsEntryB === 'object') setVsEntryB(parsed.vsEntryB);
      } else if (mode === 'season_episodes_chart') {
        setStudioMode('season_episodes_chart');
        if (typeof parsed.chartAnimeTitle === 'string') setChartAnimeTitle(parsed.chartAnimeTitle);
        if (typeof parsed.chartSubtitle === 'string') setChartSubtitle(parsed.chartSubtitle);
        if (typeof parsed.chartPlatform === 'string') setChartPlatform(parsed.chartPlatform);
        if (typeof parsed.chartImageUrl === 'string') setChartImageUrl(parsed.chartImageUrl);
        if (Array.isArray(parsed.chartEpisodes)) setChartEpisodes(parsed.chartEpisodes);
      } else if (mode === 'stacked_list') {
        setStudioMode('stacked_list');
        if (parsed.stackedPreset) setStackedPreset(parsed.stackedPreset as StackedListVisualPreset);
        if (parsed.stackedPlatform) setStackedPlatform(parsed.stackedPlatform as RatingsPlatformKey);
        if (parsed.stackedValueMode) setStackedValueMode(parsed.stackedValueMode as StackedListValueMode);
        if (typeof parsed.stackedHeaderTitle === 'string') setStackedHeaderTitle(parsed.stackedHeaderTitle);
        if (typeof parsed.stackedHeaderSubtitle === 'string') setStackedHeaderSubtitle(parsed.stackedHeaderSubtitle);
        if (typeof parsed.stackedBadge === 'string') setStackedBadge(parsed.stackedBadge);
        if (typeof parsed.stackedStartRank === 'number') setStackedStartRank(parsed.stackedStartRank);
        if (Array.isArray(parsed.stackedRows)) setStackedRows(parsed.stackedRows);
      } else if (mode === 'top5_carousel') {
        setStudioMode('top5_carousel');
        if (typeof parsed.top5Title === 'string') setTop5Title(parsed.top5Title);
        if (typeof parsed.top5Subtitle === 'string') setTop5Subtitle(parsed.top5Subtitle);
        if (typeof parsed.top5Countdown === 'boolean') setTop5Countdown(parsed.top5Countdown);
        if (Array.isArray(parsed.top5CustomIds)) setTop5CustomIds(parsed.top5CustomIds.map(Number).filter(Number.isFinite));
        if (parsed.top5ImdbMap && typeof parsed.top5ImdbMap === 'object') setTop5ImdbMap(parsed.top5ImdbMap);
        setTop5SlideIdx(0);
      } else {
        setStudioMode('single');
        if (parsed.layout) setLayout(parsed.layout as RatingsCardLayout);
        if (parsed.animeId) setSelectedAnimeId(Number(parsed.animeId));
        if (typeof parsed.animeTitle === 'string') setAnimeTitle(parsed.animeTitle);
        if (typeof parsed.englishTitle === 'string') setEnglishTitle(parsed.englishTitle);
        if (typeof parsed.posterUrl === 'string') setPosterUrl(parsed.posterUrl);
        if (typeof parsed.bannerUrl === 'string') setBannerUrl(parsed.bannerUrl);
        if (typeof parsed.badgeText === 'string') setBadgeText(parsed.badgeText);
        if (typeof parsed.subtitleNote === 'string') setSubtitleNote(parsed.subtitleNote);
        if (typeof parsed.formatLabel === 'string') setFormatLabel(parsed.formatLabel);
        if (typeof parsed.yearLabel === 'string') setYearLabel(parsed.yearLabel);
        if (typeof parsed.studioName === 'string') setStudioName(parsed.studioName);
        if (typeof parsed.episodesLabel === 'string') setEpisodesLabel(parsed.episodesLabel);
        if (typeof parsed.ctaText === 'string') setCtaText(parsed.ctaText);
        if (typeof parsed.sourceNote === 'string') setSourceNote(parsed.sourceNote);
        if (typeof parsed.verdictOverride === 'string') setVerdictOverride(parsed.verdictOverride);
        if (typeof parsed.showAverageCard === 'boolean') setShowAverageCard(parsed.showAverageCard);
        if (typeof parsed.showProgressBars === 'boolean') setShowProgressBars(parsed.showProgressBars);
        if (typeof parsed.showVerdictTag === 'boolean') setShowVerdictTag(parsed.showVerdictTag);

        if (parsed.anilist && typeof parsed.anilist === 'object') {
          setAnilistEnabled(Boolean(parsed.anilist.enabled));
          setAnilistScoreRaw(String(parsed.anilist.scoreRaw ?? ''));
          setAnilistAsPercent(parsed.anilist.asPercent !== false);
          setAnilistVotes(String(parsed.anilist.votes ?? ''));
          setAnilistRank(String(parsed.anilist.rank ?? ''));
        }
        if (parsed.mal && typeof parsed.mal === 'object') {
          setMalEnabled(Boolean(parsed.mal.enabled));
          setMalScoreRaw(String(parsed.mal.scoreRaw ?? ''));
          setMalVotes(String(parsed.mal.votes ?? ''));
          setMalRank(String(parsed.mal.rank ?? ''));
        }
        if (parsed.imdb && typeof parsed.imdb === 'object') {
          setImdbEnabled(Boolean(parsed.imdb.enabled));
          setImdbScoreRaw(String(parsed.imdb.scoreRaw ?? ''));
          setImdbVotes(String(parsed.imdb.votes ?? ''));
          setImdbRank(String(parsed.imdb.rank ?? ''));
        }
        if (parsed.crunchyroll && typeof parsed.crunchyroll === 'object') {
          setCrEnabled(Boolean(parsed.crunchyroll.enabled));
          setCrScoreRaw(String(parsed.crunchyroll.scoreRaw ?? ''));
          setCrVotes(String(parsed.crunchyroll.votes ?? ''));
          setCrRank(String(parsed.crunchyroll.rank ?? ''));
        }
        if (parsed.rottenTomatoes && typeof parsed.rottenTomatoes === 'object') {
          setRtEnabled(Boolean(parsed.rottenTomatoes.enabled));
          setRtScoreRaw(String(parsed.rottenTomatoes.scoreRaw ?? ''));
          setRtVotes(String(parsed.rottenTomatoes.votes ?? ''));
          setRtRank(String(parsed.rottenTomatoes.rank ?? ''));
        }
      }
      onToast('success', `تم فتح المسودة "${item.title}" للتعديل الكامل.`);
    } catch {
      onToast('error', 'تعذر قراءة بيانات المسودة المحفوظة.');
    }
  };

  const suggestedQueueTitle =
    studioMode === 'season_episodes_chart'
      ? `حلقات الموسم: ${chartAnimeTitle.trim() || 'أنمي'}`
      : studioMode === 'versus'
        ? `VS: ${vsEntryA.title} ضد ${vsEntryB.title}`
        : studioMode === 'top5_carousel'
          ? top5Title
          : studioMode === 'stacked_list'
            ? stackedHeaderTitle.trim() || 'قائمة تقييمات متراصة'
            : `تقييمات: ${animeTitle.trim() || 'أنمي'}`;

  const imdbSearchHref =
    imdbFoundUrl ||
    `https://www.imdb.com/find/?q=${encodeURIComponent((englishTitle || animeTitle || 'anime').trim())}&s=tt`;

  const totalTop5Slides = Math.max(1, top5Items.length + 1);

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6 pb-4 md:pb-0">
      {/* Studio Header */}
      <div className="flex flex-col gap-3 sm:gap-4 border-b border-[#101318]/10 pb-3.5 sm:pb-5 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#101318] dark:text-white flex items-center gap-2">
              <Star className="h-5 w-5 shrink-0 text-[#F5C518] fill-[#F5C518]" />
              <span>صانع صور تقييمات الأنمي (AniList · MAL · IMDb)</span>
            </h1>
            <p className="mt-1 hidden text-xs text-[#4B5563] sm:block dark:text-[#BEBBB5]">
              جلب تلقائي لتقييمات IMDb + منصات إضافية (Crunchyroll &amp; Rotten Tomatoes) + مقارنة VS + كاروسيل توب 5.
            </p>
          </div>

          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#101318]/12 bg-[#F6F7F9] p-1 dark:border-white/12 dark:bg-[#101318]">
              <button
                type="button"
                onClick={() => setSeasonMode('single')}
                className={`min-h-[38px] sm:min-h-0 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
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
                className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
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
                className="min-h-[42px] flex-1 sm:flex-none rounded-xl border border-[#101318]/15 bg-white px-3 py-2 text-xs font-semibold text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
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

        {/* Mode Switcher Strip */}
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {MODE_OPTIONS.map(({ id, label, subtitle, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setStudioMode(id);
                if (id === 'top5_carousel') setTop5SlideIdx(0);
              }}
              className={`inline-flex min-h-[48px] shrink-0 items-center gap-2.5 rounded-xl border px-3.5 sm:px-4 py-2 text-right transition-colors ${
                studioMode === id
                  ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#8A6510] dark:text-[#F2D27A]'
                  : 'border-[#101318]/12 bg-white text-[#434956] hover:border-[#D4AF37]/60 dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <div>
                <div className="text-xs font-extrabold whitespace-nowrap">{label}</div>
                <div className="text-[10px] opacity-75 whitespace-nowrap">{subtitle}</div>
              </div>
            </button>
          ))}
        </div>

        {/* Single-mode Layout Strip + Live Average */}
        {studioMode === 'single' && (
          <>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {LAYOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayout(opt.id)}
                  className={`min-h-[44px] shrink-0 rounded-xl border px-3 py-1.5 text-right transition-colors ${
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

            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] px-3 sm:px-3.5 py-2 sm:py-2.5 text-xs dark:border-white/10 dark:bg-[#181B22]">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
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
              <label className="inline-flex min-h-[40px] md:min-h-0 cursor-pointer items-center gap-2 text-[11px] font-bold text-[#434956] dark:text-[#BEBBB5]">
                <input
                  type="checkbox"
                  checked={autoFetchImdb}
                  onChange={(e) => setAutoFetchImdb(e.target.checked)}
                  className="h-4 w-4 accent-[#F5C518]"
                />
                <span>جلب التقييمات تلقائياً (AniList · MAL · IMDb) عند الاختيار</span>
              </label>
            </div>
          </>
        )}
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
            canUndo={styleHistory.canUndo}
            canRedo={styleHistory.canRedo}
            onUndo={styleHistory.undo}
            onRedo={styleHistory.redo}
            contentSlot={
              <div className="space-y-4">
                {/* Per-Mode Contextual Smart Random Fill & Live Ratings Fetch */}
                <div className="rounded-xl border border-[#D4AF37]/45 bg-gradient-to-l from-[#D4AF37]/12 via-[#E60066]/8 to-transparent p-3 dark:from-[#D4AF37]/15 dark:via-[#E60066]/10">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-extrabold text-[#101318] dark:text-white flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
                        <span>ملء عشوائي / جلب ذكي من المصادر</span>
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">
                        {smartFillRatingsMeta.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSmartFillRatings()}
                      disabled={smartFillLoading}
                      className="inline-flex min-h-[42px] sm:min-h-[38px] w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#101318] px-3 py-2 text-[11px] font-extrabold text-[#F2D27A] shadow-sm transition hover:bg-[#1E2430] disabled:opacity-60 dark:bg-[#D4AF37] dark:text-[#101318] dark:hover:bg-[#E7C658]"
                    >
                      {smartFillLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      <span>{smartFillLoading ? 'جارٍ الجلب...' : smartFillRatingsMeta.label}</span>
                    </button>
                  </div>
                </div>

                {/* === MODE: SEASON EPISODES CHART === */}
                {studioMode === 'season_episodes_chart' && (
                  <div className="space-y-3.5">
                    <GlobalAnimeSearchBox
                      internalCatalog={items}
                      placeholder="ابحث عن أنمي لتعبئة الاسم والصورة تلقائياً..."
                      onSelect={async (res) => {
                        const titleText = res.titlePrimary || res.titleEnglish;
                        setChartAnimeTitle(titleText);
                        setChartImageUrl(res.bannerImage || res.coverImage || '');
                        onToast('success', `تم اختيار "${titleText}" — جارٍ جلب منحنى الحلقات...`);
                        const epRes = await fetchAnimeEpisodeScoresFree({
                          malId: res.idMal,
                          title: res.titleEnglish || res.titleRomaji || titleText,
                          anilistScore: res.anilistScore,
                          episodesCount: res.episodes,
                        });
                        setChartEpisodes(epRes.episodes);
                        if (epRes.fromLiveApi) {
                          setChartPlatform('MyAnimeList');
                        }
                      }}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={chartAnimeTitle}
                        onChange={(e) => setChartAnimeTitle(e.target.value)}
                        placeholder="عنوان الأنمي"
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <input
                        type="text"
                        value={chartPlatform}
                        onChange={(e) => setChartPlatform(e.target.value)}
                        placeholder="المنصة (IMDb / MAL)"
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>

                    <input
                      type="text"
                      value={chartSubtitle}
                      onChange={(e) => setChartSubtitle(e.target.value)}
                      placeholder="سطر فرعي (مثال: تقييمات حلقات الموسم الأول)"
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />

                    <input
                      type="url"
                      dir="ltr"
                      value={chartImageUrl}
                      onChange={(e) => setChartImageUrl(e.target.value)}
                      placeholder="رابط صورة الخلفية (أو تلقائي من الأنمي)"
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setChartEpisodes((prev) => [
                            ...prev,
                            { episode: (prev[prev.length - 1]?.episode ?? 0) + 1, score: 8.5 },
                          ])
                        }
                        className="inline-flex min-h-[44px] sm:min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#E60066] px-3 text-xs font-bold text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>إضافة حلقة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setChartEpisodes((prev) => (prev.length > 2 ? prev.slice(0, -1) : prev))
                        }
                        className="inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1 rounded-lg border border-rose-500/40 px-3 text-xs font-bold text-rose-600 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>حذف الأخيرة</span>
                      </button>
                    </div>

                    <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-2 dark:border-white/10 dark:bg-[#101318]">
                      {chartEpisodes.map((ep, idx) => (
                        <div
                          key={`${ep.episode}-${idx}`}
                          className="flex min-h-[44px] items-center gap-2 rounded-lg bg-white px-2.5 py-2 dark:bg-[#181B22]"
                        >
                          <span className="w-10 shrink-0 text-[11px] font-extrabold text-[#E60066]">
                            ح {ep.episode}
                          </span>
                          <input
                            type="range"
                            min={1}
                            max={10}
                            step={0.1}
                            value={ep.score}
                            onChange={(e) => {
                              const nextVal = Number(e.target.value);
                              setChartEpisodes((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, score: nextVal } : item))
                              );
                            }}
                            className="flex-1 accent-[#D4AF37]"
                          />
                          <input
                            type="number"
                            min={0}
                            max={10}
                            step={0.1}
                            value={ep.score}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(10, Number(e.target.value) || 0));
                              setChartEpisodes((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, score: val } : item))
                              );
                            }}
                            className="min-h-[42px] sm:min-h-[38px] w-16 rounded-md border border-[#101318]/15 bg-[#F6F7F9] px-1.5 text-center font-mono-nums text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {/* === MODE: VERSUS === */}
                {studioMode === 'versus' && (
                  <div className="space-y-4">
                    <button
                      type="button"
                      onClick={() => {
                        if (items.length < 2) return;
                        const pool = Math.min(items.length, 30);
                        const i1 = Math.floor(Math.random() * pool);
                        let i2 = Math.floor(Math.random() * pool);
                        if (i2 === i1) i2 = (i1 + 1) % items.length;
                        applyVersusAnime('A', items[i1]);
                        applyVersusAnime('B', items[i2]);
                      }}
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/60 bg-[#D4AF37]/12 text-xs font-extrabold text-[#9A721E] hover:bg-[#D4AF37]/20 dark:text-[#F2D27A]"
                    >
                      <Shuffle className="h-4 w-4" />
                      <span>اختيار مواجهة عشوائية</span>
                    </button>

                    {(['A', 'B'] as const).map((side) => {
                      const entry = side === 'A' ? vsEntryA : vsEntryB;
                      const selectedId = side === 'A' ? vsIdA : vsIdB;
                      const isLoadingImdb = side === 'A' ? vsLoadingImdbA : vsLoadingImdbB;
                      const updateEntry = (patch: Partial<VersusAnimeEntry>) => {
                        if (side === 'A') setVsEntryA((p) => ({ ...p, ...patch }));
                        else setVsEntryB((p) => ({ ...p, ...patch }));
                      };
                      return (
                        <div
                          key={side}
                          className={`rounded-xl border p-3 space-y-2.5 ${
                            side === 'A'
                              ? 'border-[#E60066]/45 bg-[#E60066]/6'
                              : 'border-[#38BDF8]/45 bg-[#38BDF8]/6'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-[#101318] dark:text-white">
                              {side === 'A' ? 'الأنمي الأول (يمين)' : 'الأنمي الثاني (يسار)'}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleFetchVersusImdb(side)}
                              disabled={isLoadingImdb}
                              className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1 rounded-md border border-[#F5C518]/60 bg-[#F5C518]/15 px-2.5 py-1 text-[10px] font-bold text-[#8A6D00] hover:bg-[#F5C518]/25 dark:text-[#F5C518] disabled:opacity-60"
                            >
                              {isLoadingImdb ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                              <span>جلب التقييمات</span>
                            </button>
                          </div>
                          <GlobalAnimeSearchBox
                            internalCatalog={items}
                            compact
                            placeholder="ابحث عن أي أنمي (داخلي أو AniList)..."
                            onSelect={(res) => applyVersusSearchResult(side, res)}
                          />
                          <select
                            value={selectedId ?? ''}
                            onChange={(e) => {
                              const picked = itemMap.get(Number(e.target.value));
                              if (picked) applyVersusAnime(side, picked);
                            }}
                            className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          >
                            <option value="">— أو اختر من الموسم الحالي —</option>
                            {items.slice(0, 80).map((a) => (
                              <option key={a.id} value={a.id}>
                                {formatItemOptionLabel(a)}
                              </option>
                            ))}
                          </select>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-[#02A9FF] mb-0.5">AniList</label>
                              <input
                                type="text"
                                dir="ltr"
                                inputMode="decimal"
                                value={entry.anilist ?? ''}
                                onChange={(e) => updateEntry({ anilist: parseScoreInput(e.target.value) })}
                                placeholder="8.6"
                                className="min-h-[42px] sm:min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-[#4F7DF3] mb-0.5">MAL</label>
                              <input
                                type="text"
                                dir="ltr"
                                inputMode="decimal"
                                value={entry.mal ?? ''}
                                onChange={(e) => updateEntry({ mal: parseScoreInput(e.target.value) })}
                                placeholder="8.8"
                                className="min-h-[42px] sm:min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-[#D9A700] mb-0.5">IMDb</label>
                              <input
                                type="text"
                                dir="ltr"
                                inputMode="decimal"
                                value={entry.imdb ?? ''}
                                onChange={(e) => updateEntry({ imdb: parseScoreInput(e.target.value) })}
                                placeholder="8.9"
                                className="min-h-[42px] sm:min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                              />
                            </div>
                          </div>
                          {(vsIncludeCr || vsIncludeRt) && (
                            <div className="grid grid-cols-2 gap-2">
                              {vsIncludeCr && (
                                <div>
                                  <label className="block text-[10px] font-bold text-[#F47521] mb-0.5">Crunchyroll</label>
                                  <input
                                    type="text"
                                    dir="ltr"
                                    inputMode="decimal"
                                    value={entry.crunchyroll ?? ''}
                                    onChange={(e) => updateEntry({ crunchyroll: parseScoreInput(e.target.value) })}
                                    placeholder="9.0"
                                    className="min-h-[42px] sm:min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                                  />
                                </div>
                              )}
                              {vsIncludeRt && (
                                <div>
                                  <label className="block text-[10px] font-bold text-[#FA320A] mb-0.5">Rotten Tomatoes %</label>
                                  <input
                                    type="text"
                                    dir="ltr"
                                    inputMode="decimal"
                                    value={entry.rottenTomatoes ? Math.round(entry.rottenTomatoes * 10) : ''}
                                    onChange={(e) => updateEntry({ rottenTomatoes: parseScoreInput(e.target.value) })}
                                    placeholder="94"
                                    className="min-h-[42px] sm:min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                                  />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <div className="flex flex-wrap gap-3 text-xs font-semibold text-[#101318] dark:text-[#D4D2CD]">
                      <label className="inline-flex min-h-[42px] md:min-h-0 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={vsIncludeCr}
                          onChange={(e) => setVsIncludeCr(e.target.checked)}
                          className="h-4 w-4 accent-[#F47521]"
                        />
                        <span>إضافة Crunchyroll</span>
                      </label>
                      <label className="inline-flex min-h-[42px] md:min-h-0 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={vsIncludeRt}
                          onChange={(e) => setVsIncludeRt(e.target.checked)}
                          className="h-4 w-4 accent-[#FA320A]"
                        />
                        <span>إضافة Rotten Tomatoes</span>
                      </label>
                    </div>

                    <div className="space-y-2">
                      <input
                        type="text"
                        value={vsHeadline}
                        onChange={(e) => setVsHeadline(e.target.value)}
                        placeholder="عنوان المواجهة..."
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <input
                        type="text"
                        value={vsBadge}
                        onChange={(e) => setVsBadge(e.target.value)}
                        placeholder="الشارة العلوية..."
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <input
                        type="text"
                        value={vsCta}
                        onChange={(e) => setVsCta(e.target.value)}
                        placeholder="سؤال التفاعل..."
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>
                  </div>
                )}

                {/* === MODE: STACKED LIST INFOGRAPHIC === */}
                {studioMode === 'stacked_list' && (
                  <div className="space-y-4">
                    {/* Visual Style Presets */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {STACKED_PRESET_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setStackedPreset(opt.id);
                            if (opt.id === 'top10_capsules' && stackedRows.length < 6) {
                              handleAutoFillStackedFromSeason(10);
                            }
                          }}
                          className={`min-h-[46px] rounded-xl border px-2.5 py-2 text-right transition-colors ${
                            stackedPreset === opt.id
                              ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                              : 'border-[#101318]/12 bg-[#F6F7F9] text-[#434956] hover:border-[#D4AF37]/60 dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                          }`}
                        >
                          <div className="text-[11px] font-extrabold">{opt.label}</div>
                          <div className="text-[9px] opacity-75">{opt.subtitle}</div>
                        </button>
                      ))}
                    </div>

                    {/* Platform Focus + Score/Votes Mode + Start Rank */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5]">المنصة</label>
                        <select
                          value={stackedPlatform}
                          onChange={(e) => setStackedPlatform(e.target.value as RatingsPlatformKey)}
                          className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                        >
                          <option value="imdb">IMDb</option>
                          <option value="anilist">AniList</option>
                          <option value="mal">MyAnimeList</option>
                          <option value="crunchyroll">Crunchyroll</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5]">القيمة الظاهرة</label>
                        <select
                          value={stackedValueMode}
                          onChange={(e) => setStackedValueMode(e.target.value as StackedListValueMode)}
                          className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                        >
                          <option value="score">التقييم (/10)</option>
                          <option value="votes">عدد الأصوات</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5]">يبدأ الترتيب من</label>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={stackedStartRank}
                          onChange={(e) => setStackedStartRank(Math.max(1, Number(e.target.value) || 1))}
                          className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                        />
                      </div>
                    </div>

                    {/* Header Title / Subtitle / Badge */}
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={stackedHeaderTitle}
                        onChange={(e) => setStackedHeaderTitle(e.target.value)}
                        placeholder="عنوان القائمة (مثلاً: أعلى 5 أنميات تقييماً)"
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={stackedHeaderSubtitle}
                          onChange={(e) => setStackedHeaderSubtitle(e.target.value)}
                          placeholder="سطر فرعي (اختياري)"
                          className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                        />
                        <input
                          type="text"
                          value={stackedBadge}
                          onChange={(e) => setStackedBadge(e.target.value)}
                          placeholder="شارة إضافية (اختياري)"
                          className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                        />
                      </div>
                    </div>

                    {/* Quick Action Buttons */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleAutoFillStackedFromSeason(
                            stackedPreset === 'top10_capsules' ? 10 : stackedPreset === 'year_votes_stack' ? 4 : 5
                          )
                        }
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#E60066] px-3 text-xs font-bold text-white hover:bg-[#FF1A75]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>
                          تعبئة تلقائية ({stackedPreset === 'top10_capsules' ? 10 : stackedPreset === 'year_votes_stack' ? 4 : 5})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleFetchStackedRatingsFree()}
                        disabled={stackedFetchingAll || stackedRows.length === 0}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#F5C518]/60 bg-[#F5C518]/15 px-3 text-xs font-bold text-[#8A6D00] hover:bg-[#F5C518]/25 dark:text-[#F5C518] disabled:opacity-60"
                      >
                        {stackedFetchingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Star className="h-3.5 w-3.5" />}
                        <span>{stackedFetchingAll ? 'جارٍ الجلب...' : 'جلب تقييمات الكل مجاناً'}</span>
                      </button>
                    </div>

                    {/* Add ANY anime via Global Search */}
                    <GlobalAnimeSearchBox
                      internalCatalog={items}
                      compact
                      placeholder="ابحث لإضافة أي أنمي للقائمة (داخلي أو AniList)..."
                      onSelect={handleAddSearchResultToStacked}
                    />

                    {/* Editable Rows */}
                    <div className="space-y-2 max-h-[380px] overflow-y-auto pl-1">
                      {stackedRows.map((row, idx) => (
                        <div
                          key={row.id}
                          className="rounded-xl border border-[#101318]/12 bg-[#F6F7F9] p-2.5 space-y-2 dark:border-white/12 dark:bg-[#101318]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-nums rounded bg-[#E60066] px-2 py-0.5 text-[10px] font-black text-white">
                              #{stackedStartRank + idx}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  setStackedRows((prev) => {
                                    const copy = [...prev];
                                    [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                                    return copy;
                                  })
                                }
                                className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-lg sm:rounded p-1 text-[#646B7A] hover:bg-black/10 disabled:opacity-30 dark:hover:bg-white/10"
                                title="تحريك لأعلى"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === stackedRows.length - 1}
                                onClick={() =>
                                  setStackedRows((prev) => {
                                    const copy = [...prev];
                                    [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                                    return copy;
                                  })
                                }
                                className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-lg sm:rounded p-1 text-[#646B7A] hover:bg-black/10 disabled:opacity-30 dark:hover:bg-white/10"
                                title="تحريك لأسفل"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <label className="inline-flex h-9 w-9 sm:h-auto sm:w-auto cursor-pointer items-center justify-center rounded-lg sm:rounded p-1 text-[#02A9FF] hover:bg-[#02A9FF]/15" title="رفع صورة خاصة / لقطة حلقة">
                                <Upload className="h-3.5 w-3.5" />
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (!file) return;
                                    try {
                                      const compressed = await compressPosterFile(file);
                                      setStackedRows((prev) =>
                                        prev.map((r) => (r.id === row.id ? { ...r, imageUrl: compressed } : r))
                                      );
                                    } catch (err) {
                                      onToast('error', (err as Error).message || 'تعذر تحميل الصورة.');
                                    }
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => setStackedRows((prev) => prev.filter((r) => r.id !== row.id))}
                                className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-lg sm:rounded p-1 text-red-500 hover:bg-red-500/15"
                                title="حذف الصف"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={row.title}
                              onChange={(e) =>
                                setStackedRows((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, title: e.target.value } : r))
                                )
                              }
                              placeholder="اسم الأنمي"
                              className="min-h-[40px] sm:min-h-[34px] rounded-lg border border-[#101318]/12 bg-white px-2 text-xs font-bold dark:border-white/12 dark:bg-[#181B22] dark:text-white"
                            />
                            <input
                              type="text"
                              value={row.subtitle || ''}
                              onChange={(e) =>
                                setStackedRows((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, subtitle: e.target.value } : r))
                                )
                              }
                              placeholder="حلقة / وصف (مثلاً: الحلقة 1)"
                              className="min-h-[40px] sm:min-h-[34px] rounded-lg border border-[#101318]/12 bg-white px-2 text-xs dark:border-white/12 dark:bg-[#181B22] dark:text-white"
                            />
                          </div>

                          <div className="grid grid-cols-3 gap-1.5">
                            <input
                              type="text"
                              dir="ltr"
                              inputMode="decimal"
                              value={row.score ?? ''}
                              onChange={(e) =>
                                setStackedRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, score: parseScoreInput(e.target.value) } : r
                                  )
                                )
                              }
                              placeholder="9.1"
                              className="min-h-[40px] sm:min-h-[34px] rounded-lg border border-[#101318]/12 bg-white px-2 text-xs font-bold dark:border-white/12 dark:bg-[#181B22] dark:text-white"
                            />
                            <input
                              type="text"
                              dir="ltr"
                              value={row.votesText || ''}
                              onChange={(e) =>
                                setStackedRows((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, votesText: e.target.value } : r))
                                )
                              }
                              placeholder="220K"
                              className="min-h-[40px] sm:min-h-[34px] rounded-lg border border-[#101318]/12 bg-white px-2 text-xs dark:border-white/12 dark:bg-[#181B22] dark:text-white"
                            />
                            <input
                              type="text"
                              dir="ltr"
                              value={row.yearLabel || ''}
                              onChange={(e) =>
                                setStackedRows((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, yearLabel: e.target.value } : r))
                                )
                              }
                              placeholder="2024"
                              className="min-h-[40px] sm:min-h-[34px] rounded-lg border border-[#101318]/12 bg-white px-2 text-xs dark:border-white/12 dark:bg-[#181B22] dark:text-white"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* === MODE: TOP-5 CAROUSEL === */}
                {studioMode === 'top5_carousel' && (
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleAutoPickTop5}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#E60066] px-3 text-xs font-bold text-white hover:bg-[#FF1A75]"
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>انتقاء أعلى 5 تلقائياً</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleFetchTop5Imdb()}
                        disabled={top5FetchingImdb || top5Items.length === 0}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#F5C518]/60 bg-[#F5C518]/15 px-3 text-xs font-bold text-[#8A6D00] hover:bg-[#F5C518]/25 dark:text-[#F5C518] disabled:opacity-60"
                      >
                        {top5FetchingImdb ? <Loader2 className="h-4 w-4 animate-spin" /> : <Star className="h-4 w-4" />}
                        <span>{top5FetchingImdb ? 'جارٍ جلب IMDb...' : 'جلب IMDb للخمسة'}</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                        عنوان الغلاف
                      </label>
                      <input
                        type="text"
                        value={top5Title}
                        onChange={(e) => setTop5Title(e.target.value)}
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <input
                        type="text"
                        value={top5Subtitle}
                        onChange={(e) => setTop5Subtitle(e.target.value)}
                        placeholder="وصف فرعي للغلاف..."
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <label className="inline-flex min-h-[42px] md:min-h-0 cursor-pointer items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#D4D2CD]">
                        <input
                          type="checkbox"
                          checked={top5Countdown}
                          onChange={(e) => setTop5Countdown(e.target.checked)}
                          className="h-4 w-4 accent-[#E60066]"
                        />
                        <span>ترتيب تنازلي (#5 ← #1 للتشويق)</span>
                      </label>
                    </div>

                    <div className="space-y-2 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                      <div className="text-[11px] font-extrabold text-[#101318] dark:text-white">
                        الأنميات المختارة في الكاروسيل ({top5Items.length}/5):
                      </div>
                      {top5Items.map((entry, idx) => (
                        <div
                          key={`${entry.title}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#101318]/10 bg-white px-2.5 py-2 text-xs dark:border-white/10 dark:bg-[#181B22]"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono-nums rounded bg-[#D4AF37]/20 px-1.5 py-0.5 text-[11px] font-black text-[#9A721E] dark:text-[#F2D27A]">
                              #{idx + 1}
                            </span>
                            <span className="truncate font-bold text-[#101318] dark:text-white">
                              {entry.title}
                            </span>
                          </div>
                          <span className="font-mono-nums shrink-0 text-[10px] text-[#646B7A] dark:text-[#BEBBB5]">
                            AL {entry.anilistScore?.toFixed(1) ?? '—'} · MAL {entry.malScore?.toFixed(1) ?? '—'}
                            {entry.imdbScore ? ` · IMDb ${entry.imdbScore.toFixed(1)}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* === MODE: SINGLE ANIME === */}
                {studioMode === 'single' && (
                  <>
                    {/* Global Anime Search (Internal Catalog + Free AniList API) */}
                    <GlobalAnimeSearchBox
                      internalCatalog={items}
                      onSelect={applySearchResult}
                    />

                    {/* Quick Pick from Current Season + One-Click Free Ratings Fetch */}
                    <div className="space-y-2 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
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
                          {loadingSeason ? 'جارٍ تحميل أنميات الموسم...' : '— أو اختر سريعاً من أنميات الموسم الحالي —'}
                        </option>
                        {items.slice(0, 80).map((a) => (
                          <option key={a.id} value={a.id}>
                            {formatItemOptionLabel(a)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleFetchAllFreeRatings()}
                        disabled={allRatingsLoading}
                        className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#02A9FF] via-[#2E51A2] to-[#E60066] px-4 text-xs font-extrabold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                      >
                        {allRatingsLoading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Sparkles className="h-4 w-4" />
                        )}
                        <span>
                          {allRatingsLoading
                            ? 'جارٍ جلب التقييمات من API المجاني...'
                            : 'جلب كل التقييمات مجاناً (AniList · MAL · IMDb)'}
                        </span>
                      </button>
                    </div>

                    {/* Platform Score Cards */}
                    <div className="space-y-3">
                      {/* AniList */}
                      <div className="rounded-xl border border-[#02A9FF]/45 bg-[#02A9FF]/6 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="inline-flex min-h-[40px] md:min-h-0 cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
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
                          <label className="inline-flex min-h-[40px] md:min-h-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#434956] dark:text-[#BEBBB5]">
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
                            <input
                              type="text"
                              dir="ltr"
                              inputMode="decimal"
                              value={anilistScoreRaw}
                              onChange={(e) => setAnilistScoreRaw(e.target.value)}
                              placeholder="8.6"
                              aria-label="تقييم AniList"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={anilistRank}
                              onChange={(e) => setAnilistRank(e.target.value)}
                              placeholder="الترتيب"
                              aria-label="ترتيب AniList"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={anilistVotes}
                              onChange={(e) => setAnilistVotes(e.target.value)}
                              placeholder="المصوتون"
                              aria-label="عدد مصوتي AniList"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>

                      {/* MyAnimeList */}
                      <div className="rounded-xl border border-[#4F7DF3]/45 bg-[#2E51A2]/8 p-3 space-y-2.5">
                        <label className="inline-flex min-h-[40px] md:min-h-0 cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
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
                        {malEnabled && (
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="text"
                              dir="ltr"
                              inputMode="decimal"
                              value={malScoreRaw}
                              onChange={(e) => setMalScoreRaw(e.target.value)}
                              placeholder="8.85"
                              aria-label="تقييم MAL"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={malRank}
                              onChange={(e) => setMalRank(e.target.value)}
                              placeholder="الترتيب"
                              aria-label="ترتيب MAL"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={malVotes}
                              onChange={(e) => setMalVotes(e.target.value)}
                              placeholder="المصوتون"
                              aria-label="عدد مصوتي MAL"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>

                      {/* IMDb with Live Auto-Fetch */}
                      <div className="rounded-xl border border-[#F5C518]/55 bg-[#F5C518]/8 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex min-h-[40px] md:min-h-0 cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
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
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleFetchAllFreeRatings()}
                              disabled={allRatingsLoading}
                              className="inline-flex min-h-[36px] md:min-h-0 items-center gap-1 rounded-md bg-[#F5C518] px-2.5 py-1 text-[10px] font-black text-[#121212] hover:bg-[#FFD33D] disabled:opacity-60"
                            >
                              {allRatingsLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                              <span>{allRatingsLoading ? 'جارٍ الجلب...' : 'جلب تلقائي'}</span>
                            </button>
                            <a
                              href={imdbSearchHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[36px] md:min-h-0 items-center gap-1 rounded-md border border-[#F5C518]/60 bg-[#F5C518]/15 px-2.5 py-1 text-[10px] font-bold text-[#8A6D00] hover:bg-[#F5C518]/25 dark:text-[#F5C518]"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>{imdbFoundUrl ? 'فتح الصفحة' : 'بحث'}</span>
                            </a>
                          </div>
                        </div>
                        {imdbEnabled && (
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="text"
                              dir="ltr"
                              inputMode="decimal"
                              value={imdbScoreRaw}
                              onChange={(e) => setImdbScoreRaw(e.target.value)}
                              placeholder="8.9"
                              aria-label="تقييم IMDb"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={imdbRank}
                              onChange={(e) => setImdbRank(e.target.value)}
                              placeholder="Top 250"
                              aria-label="ترتيب IMDb"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={imdbVotes}
                              onChange={(e) => setImdbVotes(e.target.value)}
                              placeholder="85K تقييم"
                              aria-label="عدد مصوتي IMDb"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>

                      {/* Optional Crunchyroll */}
                      <div className="rounded-xl border border-[#F47521]/40 bg-[#F47521]/6 p-3 space-y-2">
                        <label className="inline-flex min-h-[40px] md:min-h-0 cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
                          <input
                            type="checkbox"
                            checked={crEnabled}
                            onChange={(e) => {
                              setCrEnabled(e.target.checked);
                              updateDefaultSourceNote(e.target.checked, rtEnabled);
                            }}
                            className="h-4 w-4 accent-[#F47521]"
                          />
                          <span
                            className="rounded px-2 py-0.5 text-[11px] font-black text-white"
                            style={{ backgroundColor: RATINGS_PLATFORM_META.crunchyroll.badgeBg }}
                          >
                            Crunchyroll
                          </span>
                          <span className="text-[10px] font-semibold opacity-75">(اختياري)</span>
                        </label>
                        {crEnabled && (
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="text"
                              dir="ltr"
                              inputMode="decimal"
                              value={crScoreRaw}
                              onChange={(e) => setCrScoreRaw(e.target.value)}
                              placeholder="9.2"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={crRank}
                              onChange={(e) => setCrRank(e.target.value)}
                              placeholder="4.8★"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={crVotes}
                              onChange={(e) => setCrVotes(e.target.value)}
                              placeholder="المصوتون"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>

                      {/* Optional Rotten Tomatoes */}
                      <div className="rounded-xl border border-[#FA320A]/40 bg-[#FA320A]/6 p-3 space-y-2">
                        <label className="inline-flex min-h-[40px] md:min-h-0 cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
                          <input
                            type="checkbox"
                            checked={rtEnabled}
                            onChange={(e) => {
                              setRtEnabled(e.target.checked);
                              updateDefaultSourceNote(crEnabled, e.target.checked);
                            }}
                            className="h-4 w-4 accent-[#FA320A]"
                          />
                          <span
                            className="rounded px-2 py-0.5 text-[11px] font-black text-white"
                            style={{ backgroundColor: RATINGS_PLATFORM_META.rotten_tomatoes.badgeBg }}
                          >
                            Rotten Tomatoes
                          </span>
                          <span className="text-[10px] font-semibold opacity-75">(اختياري)</span>
                        </label>
                        {rtEnabled && (
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="text"
                              dir="ltr"
                              inputMode="decimal"
                              value={rtScoreRaw}
                              onChange={(e) => setRtScoreRaw(e.target.value)}
                              placeholder="94%"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={rtRank}
                              onChange={(e) => setRtRank(e.target.value)}
                              placeholder="Certified"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={rtVotes}
                              onChange={(e) => setRtVotes(e.target.value)}
                              placeholder="مراجعة"
                              className="min-h-[42px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Poster Upload / URL */}
                    <div className="space-y-2 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-[#101318] dark:text-white">بوستر الأنمي</label>
                        {posterUrl && (
                          <button
                            type="button"
                            onClick={() => setPosterUrl('')}
                            className="inline-flex min-h-[36px] md:min-h-0 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold text-red-600 hover:bg-red-500/10 dark:text-red-400"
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
                            className="inline-flex min-h-[42px] sm:min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#E60066]/60 bg-[#E60066]/8 px-3 text-[11px] font-bold text-[#C80058] hover:bg-[#E60066]/14 dark:text-[#FF8AB5]"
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
                            className="min-h-[42px] sm:min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-[11px] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Titles & Metadata */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={animeTitle}
                        onChange={(e) => setAnimeTitle(e.target.value)}
                        placeholder="اسم الأنمي..."
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={englishTitle}
                        onChange={(e) => setEnglishTitle(e.target.value)}
                        placeholder="English Title"
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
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
                      <input
                        type="text"
                        value={badgeText}
                        onChange={(e) => setBadgeText(e.target.value)}
                        placeholder="الشارة العلوية"
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <input
                        type="text"
                        value={verdictOverride}
                        onChange={(e) => setVerdictOverride(e.target.value)}
                        placeholder="حكم مخصص (اختياري)"
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>

                    <input
                      type="text"
                      value={subtitleNote}
                      onChange={(e) => setSubtitleNote(e.target.value)}
                      placeholder="ملاحظة قصيرة (اختياري)"
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={ctaText}
                        onChange={(e) => setCtaText(e.target.value)}
                        placeholder="سؤال التفاعل (CTA)"
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                      <input
                        type="text"
                        value={sourceNote}
                        onChange={(e) => setSourceNote(e.target.value)}
                        placeholder="سطر المصادر"
                        className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1 text-xs font-semibold text-[#101318] dark:text-[#D4D2CD]">
                      <label className="inline-flex min-h-[42px] md:min-h-[36px] cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={showAverageCard}
                          onChange={(e) => setShowAverageCard(e.target.checked)}
                          className="h-4 w-4 accent-[#E60066]"
                        />
                        <span>بطاقة المتوسط الموحّد</span>
                      </label>
                      <label className="inline-flex min-h-[42px] md:min-h-[36px] cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={showProgressBars}
                          onChange={(e) => setShowProgressBars(e.target.checked)}
                          className="h-4 w-4 accent-[#E60066]"
                        />
                        <span>أشرطة التقدم</span>
                      </label>
                      <label className="inline-flex min-h-[42px] md:min-h-[36px] cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={showVerdictTag}
                          onChange={(e) => setShowVerdictTag(e.target.checked)}
                          className="h-4 w-4 accent-[#E60066]"
                        />
                        <span>الحكم النهائي</span>
                      </label>
                    </div>
                  </>
                )}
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
                    <span>
                      {studioMode === 'top5_carousel'
                        ? `تحميل الشريحة (${top5SlideIdx + 1})`
                        : 'تحميل المقاس الحالي'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleBatchExportAllAspects()}
                    disabled={batchExporting}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/12 px-4 py-2.5 text-xs font-bold text-[#9A721E] hover:bg-[#D4AF37]/20 dark:text-[#F2D27A] disabled:opacity-60 whitespace-nowrap"
                  >
                    <FolderArchive className="h-4 w-4 shrink-0" />
                    <span>
                      {batchExporting
                        ? 'جارٍ الضغط...'
                        : studioMode === 'top5_carousel'
                          ? `تصدير كل الشرائح (${totalTop5Slides}) ZIP`
                          : 'تصدير كل المقاسات (ZIP)'}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleShareNative()}
                  disabled={!previewUrl || sharing}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#101318]/15 bg-white px-4 text-xs font-bold text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white disabled:opacity-60"
                >
                  <Share2 className="h-4 w-4 text-[#E60066]" />
                  <span>{sharing ? 'جارٍ التجهيز للمشاركة...' : 'مشاركة مباشرة (الصورة + النص)'}</span>
                </button>

                {captionText && (
                  <MultiPlatformCaptionBox
                    baseCaption={captionText}
                    headline={suggestedQueueTitle}
                    animeTitles={
                      studioMode === 'season_episodes_chart'
                        ? [chartAnimeTitle].filter(Boolean)
                        : studioMode === 'versus'
                          ? [vsEntryA.title, vsEntryB.title].filter(Boolean)
                          : studioMode === 'stacked_list'
                            ? stackedRows.map((r) => r.title).filter(Boolean)
                            : [animeTitle].filter(Boolean)
                    }
                    kindLabel="تقييمات الأنمي"
                    socialHandle={socialHandle}
                    onToast={(_k, m) => onToast(_k === 'error' ? 'error' : 'success', m)}
                  />
                )}

                <StudioPresetsQueuePanel
                  studioKind="post"
                  templateKind="ratings_card"
                  seasonKey={seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey}
                  aspect={aspect}
                  style={style}
                  socialHandle={socialHandle}
                  suggestedTitle={suggestedQueueTitle}
                  caption={captionText}
                  animeTitles={
                    studioMode === 'season_episodes_chart'
                      ? [chartAnimeTitle].filter(Boolean)
                      : studioMode === 'versus'
                        ? [vsEntryA.title, vsEntryB.title].filter(Boolean)
                        : studioMode === 'top5_carousel'
                          ? top5Items.map((i) => i.title)
                          : studioMode === 'stacked_list'
                            ? stackedRows.map((r) => r.title).filter(Boolean)
                            : animeTitle.trim()
                              ? [animeTitle.trim()]
                              : []
                  }
                  configJson={compactConfigJson}
                  onApplyPreset={handleApplyPreset}
                  onRestoreQueueItem={handleRestoreQueueItem}
                  onToast={onToast}
                  onBatchExportAllAspects={handleBatchExportAllAspects}
                  batchExporting={batchExporting}
                  batchExportLabel={
                    studioMode === 'top5_carousel'
                      ? `تصدير كل شرائح التوب 5 (${totalTop5Slides}) ZIP`
                      : 'تصدير دفعي للثلاث مقاسات (4:5 · 9:16 · 1:1)'
                  }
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
          } order-1 xl:order-2 min-w-0 max-w-full flex flex-col items-center justify-center rounded-2xl border border-[#101318]/10 bg-[#EBEEF3] p-2.5 sm:p-5 lg:p-7 dark:border-white/10 dark:bg-[#14171F]`}
        >
          <div className="mb-3 flex flex-wrap w-full items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#101318] dark:text-white flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-[#E60066]" />
              <span>
                {multiAspectPreview
                  ? 'معاينة المقاسات الثلاثة معاً (4:5 · 9:16 · 1:1)'
                  : `معاينة (${SOCIAL_ASPECT_PRESETS[aspect].ratioLabel})`}
              </span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMultiAspectPreview((p) => !p)}
                aria-pressed={multiAspectPreview}
                className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold whitespace-nowrap ${
                  multiAspectPreview
                    ? 'border-[#D4AF37] bg-[#D4AF37]/18 text-[#8A6510] dark:text-[#F2D27A]'
                    : 'border-[#101318]/15 bg-white text-[#101318] hover:border-[#D4AF37] dark:border-white/15 dark:bg-[#181B22] dark:text-white'
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" />
                <span>المقاسات الثلاثة معاً</span>
              </button>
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
                <span>{focusMode ? 'إظهار الأدوات' : 'تركيز'}</span>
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

          {/* Top-5 Carousel Slide Navigator */}
          {studioMode === 'top5_carousel' && (
            <div className="mb-3 flex w-full items-center justify-between gap-2 rounded-xl border border-[#101318]/10 bg-white px-2.5 py-2 dark:border-white/10 dark:bg-[#181B22]">
              <button
                type="button"
                onClick={() => setTop5SlideIdx((i) => Math.max(0, i - 1))}
                disabled={top5SlideIdx === 0}
                className="inline-flex min-h-[40px] sm:min-h-0 shrink-0 items-center gap-1 rounded-lg border border-[#101318]/12 px-2.5 py-1 text-xs font-bold disabled:opacity-40 dark:border-white/12 whitespace-nowrap"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                <span>السابق</span>
              </button>
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
                {Array.from({ length: totalTop5Slides }).map((_, idx) => {
                  const rankNum = top5Countdown ? top5Items.length - idx + 1 : idx;
                  const lbl = idx === 0 ? 'الغلاف' : `#${rankNum}`;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setTop5SlideIdx(idx)}
                      className={`min-h-[38px] sm:min-h-0 shrink-0 font-mono-nums rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${
                        top5SlideIdx === idx
                          ? 'bg-[#E60066] text-white'
                          : 'bg-[#EBEEF3] text-[#434956] hover:bg-[#D4AF37]/20 dark:bg-[#101318] dark:text-[#BEBBB5]'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setTop5SlideIdx((i) => Math.min(totalTop5Slides - 1, i + 1))}
                disabled={top5SlideIdx >= totalTop5Slides - 1}
                className="inline-flex min-h-[40px] sm:min-h-0 shrink-0 items-center gap-1 rounded-lg border border-[#101318]/12 px-2.5 py-1 text-xs font-bold disabled:opacity-40 dark:border-white/12 whitespace-nowrap"
              >
                <span>التالي</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Mobile quick aspect switcher */}
          {!multiAspectPreview && (
            <div className="mb-3 grid w-full grid-cols-3 gap-1.5 md:hidden">
              {(['portrait_4x5', 'story_9x16', 'square_1x1'] as SocialAspectPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAspect(p)}
                  className={`min-h-[44px] rounded-xl border px-2 py-1.5 text-center transition-colors ${
                    aspect === p
                      ? 'border-[#E60066] bg-[#E60066] text-white'
                      : 'border-[#101318]/15 bg-white text-[#434956] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                  }`}
                >
                  <span className="block text-[11px] font-bold whitespace-nowrap">{SOCIAL_ASPECT_PRESETS[p].shortLabel}</span>
                  <span className="block font-mono-nums text-[10px] opacity-85">{SOCIAL_ASPECT_PRESETS[p].ratioLabel}</span>
                </button>
              ))}
            </div>
          )}

          {/* Simultaneous 3-Aspect Side-by-Side Grid */}
          {multiAspectPreview ? (
            <div className="grid w-full grid-cols-1 sm:grid-cols-3 gap-3 items-start">
              {(['portrait_4x5', 'story_9x16', 'square_1x1'] as SocialAspectPreset[]).map((p) => {
                const url = multiPreviews[p];
                const isActive = aspect === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setAspect(p);
                      if (url) setPreviewUrl(url);
                    }}
                    className={`group flex flex-col items-center gap-2 rounded-xl border p-2 transition-colors ${
                      isActive
                        ? 'border-[#E60066] bg-[#E60066]/8'
                        : 'border-[#101318]/12 bg-white/70 hover:border-[#D4AF37] dark:border-white/12 dark:bg-[#181B22]/80'
                    }`}
                  >
                    <span className="text-[11px] font-extrabold text-[#101318] dark:text-white">
                      {SOCIAL_ASPECT_PRESETS[p].ratioLabel} · {SOCIAL_ASPECT_PRESETS[p].shortLabel}
                    </span>
                    <div className="w-full overflow-hidden rounded-lg border border-white/15 bg-black/20">
                      {url ? (
                        <img
                          src={url}
                          alt={`معاينة ${SOCIAL_ASPECT_PRESETS[p].ratioLabel}`}
                          className="block h-auto w-full object-contain"
                        />
                      ) : (
                        <div className="flex h-48 items-center justify-center text-[10px] text-[#646B7A]">
                          جارٍ التوليد...
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : previewUrl ? (
            <div className="relative inline-block max-w-full overflow-hidden rounded-2xl border border-white/15 shadow-2xl leading-none">
              <img
                src={previewUrl}
                alt="معاينة صورة تقييمات الأنمي"
                className={`${focusMode ? 'studio-preview-img-focus' : 'studio-preview-img'} block h-auto max-w-full w-auto object-contain`}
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
            <div className="flex h-[280px] sm:h-[440px] w-full max-w-[420px] items-center justify-center rounded-2xl border border-dashed border-[#101318]/20 text-xs text-[#646B7A] dark:border-white/20">
              جارٍ تجهيز معاينة التقييمات...
            </div>
          )}

          {/* Mobile & Tablet Quick Save, Share, ZIP & Queue Dock (replaces bottom-bar overlap) */}
          <div className="mt-3 w-full space-y-2 border-t border-[#101318]/10 pt-3 xl:hidden dark:border-white/10">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownloadCurrent}
                disabled={!previewUrl || rendering}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#E60066] px-3 py-2 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {studioMode === 'top5_carousel'
                    ? `حفظ الشريحة (${top5SlideIdx + 1})`
                    : 'حفظ التصميم (PNG)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleShareNative()}
                disabled={!previewUrl || sharing}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 bg-white px-3 py-2 text-xs font-extrabold text-[#101318] transition-colors hover:border-[#E60066] disabled:opacity-60 dark:border-white/15 dark:bg-[#181B22] dark:text-white whitespace-nowrap"
              >
                <Share2 className="h-4 w-4 shrink-0 text-[#E60066]" />
                <span>{sharing ? 'جارٍ التجهيز...' : 'مشاركة مباشرة'}</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleBatchExportAllAspects()}
                disabled={batchExporting}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/12 px-3 py-2 text-xs font-bold text-[#9A721E] transition-colors hover:bg-[#D4AF37]/20 disabled:opacity-60 dark:text-[#F2D27A] whitespace-nowrap"
              >
                <FolderArchive className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {batchExporting
                    ? 'جارٍ الضغط...'
                    : studioMode === 'top5_carousel'
                      ? `كل الشرائح (${totalTop5Slides}) ZIP`
                      : 'كل المقاسات (ZIP)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void quickEnqueueRef.current?.()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#101318]/12 bg-white px-3 py-2 text-xs font-bold text-[#434956] transition-colors hover:border-[#D4AF37] dark:border-white/12 dark:bg-[#181B22] dark:text-[#F2D27A] whitespace-nowrap"
              >
                <Plus className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>إضافة للطابور</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
