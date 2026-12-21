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
  Search,
  Share2,
  Shuffle,
  Sparkles,
  Star,
  Swords,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioPresetRecord, StudioQueueItemRecord } from '../../firebase/studioStore';
import type { AnimeItem } from '../../types/anime';
import { getDisplayTitle, normalizeSearchText } from '../../utils/animeFilter';
import {
  buildRatingsCaption,
  buildRatingsVersusCaption,
  buildTop5RatingsCaption,
  computeUnifiedAverage,
  getVerdictForScore,
  RATINGS_PLATFORM_META,
  renderRatingsCardCanvas,
  renderRatingsVersusCanvas,
  renderTop5RatingsCarouselSlide,
  type RatingsCardConfig,
  type RatingsCardLayout,
  type RatingsVersusConfig,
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

type RatingsStudioMode = 'single' | 'versus' | 'top5_carousel';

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
  { id: 'single', label: 'تقييم أنمي واحد', subtitle: 'AniList · MAL · IMDb + المزيد', Icon: Star },
  { id: 'versus', label: 'مقارنة أنميين VS', subtitle: 'مواجهة تقييمات وجهاً لوجه', Icon: Swords },
  { id: 'top5_carousel', label: 'كاروسيل توب 5 تلقائي', subtitle: 'غلاف + أعلى 5 أنميات بالموسم', Icon: Images },
];

const LAYOUT_OPTIONS: ReadonlyArray<{
  id: RatingsCardLayout;
  label: string;
  subtitle: string;
}> = [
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
  const [searchTerm, setSearchTerm] = useState('');
  const quickEnqueueRef = useRef<(() => Promise<void>) | null>(null);
  const posterInputRef = useRef<HTMLInputElement | null>(null);
  const initializedRef = useRef(false);

  // Single anime metadata fields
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
  const [imdbLoading, setImdbLoading] = useState(false);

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

  // Live IMDb fetch helper for single mode
  const handleFetchSingleImdb = useCallback(
    async (overrideTitle?: string, overrideYear?: string, silent = false) => {
      const targetTitle = (overrideTitle ?? (englishTitle || animeTitle)).trim();
      const targetYear = (overrideYear ?? yearLabel).trim();
      if (!targetTitle) {
        if (!silent) onToast('error', 'أدخل اسم الأنمي بالإنجليزية أو اختر أنمي أولاً.');
        return;
      }
      setImdbLoading(true);
      try {
        const res = await fetchLiveImdbRating(targetTitle, targetYear);
        if (res.found && typeof res.rating === 'number' && res.rating > 0) {
          setImdbEnabled(true);
          setImdbScoreRaw(res.rating.toFixed(1));
          if (res.votesFormatted) setImdbVotes(`${res.votesFormatted} تقييم`);
          setImdbFoundUrl(res.imdbUrl || null);
          if (!silent) {
            onToast('success', `تم جلب تقييم IMDb تلقائياً: ${res.rating.toFixed(1)} / 10`);
          }
        } else {
          setImdbFoundUrl(res.imdbUrl || null);
          if (!silent) {
            onToast('error', 'لم يُعثر على تقييم IMDb لهذا العنوان — يمكنك إدخاله يدوياً.');
          }
        }
      } catch (err) {
        if (!silent) {
          onToast('error', (err as Error).message || 'تعذر جلب تقييم IMDb.');
        }
      } finally {
        setImdbLoading(false);
      }
    },
    [englishTitle, animeTitle, yearLabel, onToast]
  );

  const applyAnimeItem = useCallback(
    (anime: AnimeItem, shouldFetchImdb = autoFetchImdb) => {
      const titles = getDisplayTitle(anime);
      const eng = anime.title.english || anime.title.romaji || '';
      const yr = String(anime.startDate.year || anime.seasonYear || '');

      setSelectedAnimeId(anime.id);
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

      if (shouldFetchImdb && (eng || titles.primary)) {
        void handleFetchSingleImdb(eng || titles.primary, yr, true);
      }
    },
    [autoFetchImdb, handleFetchSingleImdb]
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

  const handleFetchVersusImdb = async (side: 'A' | 'B') => {
    const target = side === 'A' ? vsEntryA : vsEntryB;
    const setLoading = side === 'A' ? setVsLoadingImdbA : setVsLoadingImdbB;
    const query = (target.englishTitle || target.title || '').trim();
    if (!query) return;
    setLoading(true);
    try {
      const res = await fetchLiveImdbRating(query, target.yearLabel);
      if (res.found && typeof res.rating === 'number' && res.rating > 0) {
        if (side === 'A') setVsEntryA((p) => ({ ...p, imdb: res.rating ?? null }));
        else setVsEntryB((p) => ({ ...p, imdb: res.rating ?? null }));
        onToast('success', `تم جلب IMDb لـ "${target.title}": ${res.rating.toFixed(1)}`);
      } else {
        onToast('error', `لم يُعثر على تقييم IMDb لـ "${target.title}".`);
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر جلب IMDb.');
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

  const renderForAspect = useCallback(
    async (targetAspect: SocialAspectPreset) => {
      if (studioMode === 'versus') {
        return renderRatingsVersusCanvas(buildVersusConfig(targetAspect));
      }
      if (studioMode === 'top5_carousel') {
        if (top5Items.length === 0) return null;
        return renderTop5RatingsCarouselSlide(buildTop5Config(targetAspect), top5SlideIdx);
      }
      return renderRatingsCardCanvas(buildSingleConfig(targetAspect));
    },
    [studioMode, buildVersusConfig, buildTop5Config, top5Items.length, top5SlideIdx, buildSingleConfig]
  );

  const liveAverage = useMemo(() => computeUnifiedAverage(buildSingleConfig(aspect)), [buildSingleConfig, aspect]);
  const liveVerdict = useMemo(() => getVerdictForScore(liveAverage), [liveAverage]);

  const captionText = useMemo(() => {
    if (studioMode === 'versus') {
      return buildRatingsVersusCaption(buildVersusConfig(aspect), socialHandle);
    }
    if (studioMode === 'top5_carousel') {
      return buildTop5RatingsCaption(buildTop5Config(aspect), socialHandle);
    }
    return buildRatingsCaption(buildSingleConfig(aspect), socialHandle);
  }, [studioMode, buildVersusConfig, buildTop5Config, buildSingleConfig, aspect, socialHandle]);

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
    if (studioMode === 'versus') return `otakuflqma-ratings-vs-${aspect}.png`;
    if (studioMode === 'top5_carousel') return `otakuflqma-top5-ratings-slide-${top5SlideIdx + 1}-${aspect}.png`;
    return `otakuflqma-ratings-${layout}-${aspect}.png`;
  }, [studioMode, layout, aspect, top5SlideIdx]);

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
    studioMode === 'versus'
      ? `VS: ${vsEntryA.title} ضد ${vsEntryB.title}`
      : studioMode === 'top5_carousel'
        ? top5Title
        : `تقييمات: ${animeTitle.trim() || 'أنمي'}`;

  const imdbSearchHref =
    imdbFoundUrl ||
    `https://www.imdb.com/find/?q=${encodeURIComponent((englishTitle || animeTitle || 'anime').trim())}&s=tt`;

  const totalTop5Slides = Math.max(1, top5Items.length + 1);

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
              جلب تلقائي لتقييمات IMDb + منصات إضافية (Crunchyroll &amp; Rotten Tomatoes) + مقارنة VS + كاروسيل توب 5.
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

        {/* Mode Switcher Strip */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {MODE_OPTIONS.map(({ id, label, subtitle, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setStudioMode(id);
                if (id === 'top5_carousel') setTop5SlideIdx(0);
              }}
              className={`inline-flex min-h-[48px] shrink-0 items-center gap-2.5 rounded-xl border px-4 py-2 text-right transition-colors ${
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
            <div className="flex gap-2 overflow-x-auto pb-1">
              {LAYOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayout(opt.id)}
                  className={`min-h-[42px] shrink-0 rounded-xl border px-3 py-1.5 text-right transition-colors ${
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

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] px-3.5 py-2.5 text-xs dark:border-white/10 dark:bg-[#181B22]">
              <div className="flex flex-wrap items-center gap-3">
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
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-[#434956] dark:text-[#BEBBB5]">
                <input
                  type="checkbox"
                  checked={autoFetchImdb}
                  onChange={(e) => setAutoFetchImdb(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#F5C518]"
                />
                <span>جلب IMDb تلقائياً عند اختيار الأنمي</span>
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
            contentSlot={
              <div className="space-y-4">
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
                              className="inline-flex items-center gap-1 rounded-md border border-[#F5C518]/60 bg-[#F5C518]/15 px-2 py-1 text-[10px] font-bold text-[#8A6D00] hover:bg-[#F5C518]/25 dark:text-[#F5C518] disabled:opacity-60"
                            >
                              {isLoadingImdb ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                              <span>جلب IMDb</span>
                            </button>
                          </div>
                          <select
                            value={selectedId ?? ''}
                            onChange={(e) => {
                              const picked = itemMap.get(Number(e.target.value));
                              if (picked) applyVersusAnime(side, picked);
                            }}
                            className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          >
                            <option value="">— اختر من الكتالوج —</option>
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
                                className="min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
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
                                className="min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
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
                                className="min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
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
                                    className="min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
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
                                    className="min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-white px-2 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                                  />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <div className="flex flex-wrap gap-3 text-xs font-semibold text-[#101318] dark:text-[#D4D2CD]">
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={vsIncludeCr}
                          onChange={(e) => setVsIncludeCr(e.target.checked)}
                          className="h-4 w-4 accent-[#F47521]"
                        />
                        <span>إضافة Crunchyroll</span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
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
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#D4D2CD]">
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

                    {/* Platform Score Cards */}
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
                            <input
                              type="text"
                              dir="ltr"
                              inputMode="decimal"
                              value={anilistScoreRaw}
                              onChange={(e) => setAnilistScoreRaw(e.target.value)}
                              placeholder="8.6"
                              aria-label="تقييم AniList"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={anilistRank}
                              onChange={(e) => setAnilistRank(e.target.value)}
                              placeholder="الترتيب"
                              aria-label="ترتيب AniList"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={anilistVotes}
                              onChange={(e) => setAnilistVotes(e.target.value)}
                              placeholder="المصوتون"
                              aria-label="عدد مصوتي AniList"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>

                      {/* MyAnimeList */}
                      <div className="rounded-xl border border-[#4F7DF3]/45 bg-[#2E51A2]/8 p-3 space-y-2.5">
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
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={malRank}
                              onChange={(e) => setMalRank(e.target.value)}
                              placeholder="الترتيب"
                              aria-label="ترتيب MAL"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={malVotes}
                              onChange={(e) => setMalVotes(e.target.value)}
                              placeholder="المصوتون"
                              aria-label="عدد مصوتي MAL"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>

                      {/* IMDb with Live Auto-Fetch */}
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
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleFetchSingleImdb()}
                              disabled={imdbLoading}
                              className="inline-flex items-center gap-1 rounded-md bg-[#F5C518] px-2.5 py-1 text-[10px] font-black text-[#121212] hover:bg-[#FFD33D] disabled:opacity-60"
                            >
                              {imdbLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                              <span>{imdbLoading ? 'جارٍ الجلب...' : 'جلب IMDb تلقائياً'}</span>
                            </button>
                            <a
                              href={imdbSearchHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-[#F5C518]/60 bg-[#F5C518]/15 px-2 py-1 text-[10px] font-bold text-[#8A6D00] hover:bg-[#F5C518]/25 dark:text-[#F5C518]"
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
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={imdbRank}
                              onChange={(e) => setImdbRank(e.target.value)}
                              placeholder="Top 250"
                              aria-label="ترتيب IMDb"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={imdbVotes}
                              onChange={(e) => setImdbVotes(e.target.value)}
                              placeholder="85K تقييم"
                              aria-label="عدد مصوتي IMDb"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>

                      {/* Optional Crunchyroll */}
                      <div className="rounded-xl border border-[#F47521]/40 bg-[#F47521]/6 p-3 space-y-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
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
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={crRank}
                              onChange={(e) => setCrRank(e.target.value)}
                              placeholder="4.8★"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={crVotes}
                              onChange={(e) => setCrVotes(e.target.value)}
                              placeholder="المصوتون"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                          </div>
                        )}
                      </div>

                      {/* Optional Rotten Tomatoes */}
                      <div className="rounded-xl border border-[#FA320A]/40 bg-[#FA320A]/6 p-3 space-y-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-extrabold text-[#101318] dark:text-white">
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
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={rtRank}
                              onChange={(e) => setRtRank(e.target.value)}
                              placeholder="Certified"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                            />
                            <input
                              type="text"
                              value={rtVotes}
                              onChange={(e) => setRtVotes(e.target.value)}
                              placeholder="مراجعة"
                              className="min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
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
                  suggestedTitle={suggestedQueueTitle}
                  caption={captionText}
                  animeTitles={
                    studioMode === 'versus'
                      ? [vsEntryA.title, vsEntryB.title].filter(Boolean)
                      : studioMode === 'top5_carousel'
                        ? top5Items.map((i) => i.title)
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
          } order-1 xl:order-2 min-w-0 max-w-full flex flex-col items-center justify-center rounded-2xl border border-[#101318]/10 bg-[#EBEEF3] p-3.5 sm:p-6 dark:border-white/10 dark:bg-[#14171F]`}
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
            <div className="mb-3 flex flex-wrap w-full items-center justify-between gap-2 rounded-xl border border-[#101318]/10 bg-white px-3 py-2 dark:border-white/10 dark:bg-[#181B22]">
              <button
                type="button"
                onClick={() => setTop5SlideIdx((i) => Math.max(0, i - 1))}
                disabled={top5SlideIdx === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-[#101318]/12 px-2.5 py-1 text-xs font-bold disabled:opacity-40 dark:border-white/12"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                <span>السابق</span>
              </button>
              <div className="flex flex-wrap items-center gap-1">
                {Array.from({ length: totalTop5Slides }).map((_, idx) => {
                  const rankNum = top5Countdown ? top5Items.length - idx + 1 : idx;
                  const lbl = idx === 0 ? 'الغلاف' : `#${rankNum}`;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setTop5SlideIdx(idx)}
                      className={`font-mono-nums rounded-md px-2 py-1 text-[11px] font-bold transition-colors ${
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
                className="inline-flex items-center gap-1 rounded-lg border border-[#101318]/12 px-2.5 py-1 text-xs font-bold disabled:opacity-40 dark:border-white/12"
              >
                <span>التالي</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Mobile quick aspect switcher */}
          {!multiAspectPreview && (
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
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E60066] px-3 text-xs font-extrabold text-white active:scale-[0.99] disabled:opacity-55"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>حفظ</span>
        </button>
        <button
          type="button"
          onClick={() => void handleShareNative()}
          disabled={!previewUrl || sharing}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 bg-white px-3 text-xs font-extrabold text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
        >
          <Share2 className="h-4 w-4 shrink-0 text-[#E60066]" />
          <span>مشاركة</span>
        </button>
        <button
          type="button"
          onClick={() => void quickEnqueueRef.current?.()}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/60 bg-[#D4AF37]/15 px-3 text-xs font-extrabold text-[#9A721E] active:scale-[0.99] dark:text-[#F2D27A]"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>للطابور</span>
        </button>
      </div>
    </div>
  );
}
