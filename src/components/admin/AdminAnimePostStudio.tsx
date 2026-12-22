import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  Download,
  ExternalLink,
  FolderArchive,
  Gem,
  Globe,
  Image as ImageIcon,
  Images,
  Languages,
  Layers,
  ListChecks,
  ListOrdered,
  Loader2,
  Maximize2,
  Megaphone,
  Minimize2,
  Newspaper,
  Plus,
  Quote,
  RefreshCw,
  Scan,
  Search,
  Share2,
  Sparkles,
  SplitSquareHorizontal,
  Swords,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioPresetRecord, StudioQueueItemRecord } from '../../firebase/studioStore';
import type {
  AnimeItem,
  AnimePostLayoutId,
  AnnouncementLayoutStyle,
  AnnouncementUrgencyMode,
  ExtendedAnimePostKind,
  WeekdayKey,
} from '../../types/anime';
import { getDisplayTitle, normalizeSearchText } from '../../utils/animeFilter';
import {
  buildAutoThreePointsForAnime,
  buildCaptionForExtendedPost,
  pickHiddenGemsFromCatalog,
  renderAnimePostCanvas,
  renderCarouselTopSlides,
  renderExtendedAnimePostCanvas,
  type ComparisonModePreset,
  type ExtendedAnimePostConfig,
} from '../../utils/animePostRenderer';
import { renderDayScheduleCanvas, type StoryBackgroundTheme } from '../../utils/canvasRenderer';
import {
  compareScheduleByAirDate,
  type ScheduleGraphicFormat,
  type ScheduleGraphicLayout,
} from '../../utils/scheduleImage';
import {
  buildSocialCaptionForPost,
  DEFAULT_STUDIO_STYLE,
  SOCIAL_ASPECT_PRESETS,
  type AnimePostRenderConfig,
  type AnimePostTemplateKind,
  type SocialAspectPreset,
  type StudioStyleConfig,
  type TierListRow,
  type TierRankKey,
} from '../../utils/socialStudioTypes';
import { WEEKDAY_LABELS_AR, type SeasonOption } from '../../utils/season';
import { createZipBlob, triggerBlobDownload, type ZipEntryInput } from '../../utils/zipBuilder';
import { GlobalAnimeSearchBox } from './GlobalAnimeSearchBox';
import { MultiPlatformCaptionBox } from './MultiPlatformCaptionBox';
import { StudioPresetsQueuePanel } from './StudioPresetsQueuePanel';
import { StudioStyleControls } from './StudioStyleControls';
import { fetchFreeAnimeNews, type LiveAnimeNewsItem } from '../../utils/freeAnimeNews';
import { translateAnimeMetadataWithGemini } from '../../utils/api';
import { translateTextToArabicFree } from '../../utils/freeTranslate';
import {
  buildSmartForecastPointsForAnime,
  fetchRandomAniListAnime,
  fetchRandomAnimeQuote,
  fetchRandomLiveAiringEpisode,
  lookupAniListPosterByTitle,
  pickRandomItems,
} from '../../utils/studioSmartFill';
import { useStudioAnimeCatalog } from './useStudioAnimeCatalog';
import { useStudioUndoHistory } from '../../hooks/useStudioUndoHistory';
import {
  renderAnimeQuoteCanvas,
  renderBeforeAfterForecastCanvas,
  renderEpisodeAlertCanvas,
} from '../../utils/editorialTemplatesRenderer';

interface AdminAnimePostStudioProps {
  seasons: SeasonOption[];
  activeSeasonKey: string;
  customLogoUrl?: string | null;
  token: string | null;
  pendingDraft?: { nonce: number; configJson: string } | null;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type StudioTemplateTab =
  | AnimePostTemplateKind
  | 'day_schedule'
  | ExtendedAnimePostKind
  | 'anime_quote'
  | 'episode_alert'
  | 'before_after_forecast';

function isStandaloneEditorialTab(tab: StudioTemplateTab): boolean {
  return (
    tab === 'anime_announcement' ||
    tab === 'anime_quote' ||
    tab === 'episode_alert' ||
    tab === 'before_after_forecast'
  );
}

function isExtendedPostTab(tab: StudioTemplateTab): tab is ExtendedAnimePostKind {
  return (
    tab === 'hidden_gems' ||
    tab === 'three_point_summary' ||
    tab === 'anime_announcement'
  );
}

const TEMPLATE_TABS: Array<{ id: StudioTemplateTab; label: string; Icon: typeof Sparkles }> = [
  { id: 'anime_announcement', label: 'خبر / إعلان عاجل', Icon: Megaphone },
  { id: 'anime_quote', label: 'اقتباس أنمي', Icon: Quote },
  { id: 'episode_alert', label: 'موعد / تأجيل حلقة', Icon: CalendarClock },
  { id: 'before_after_forecast', label: 'قبل وبعد / توقعات', Icon: SplitSquareHorizontal },
  { id: 'spotlight', label: 'أنمي مميز / خبر', Icon: Sparkles },
  { id: 'hidden_gems', label: 'جواهر مخفية', Icon: Gem },
  { id: 'three_point_summary', label: 'ملخص 3 نقاط', Icon: ListChecks },
  { id: 'ranked_list', label: 'قائمة مرقمة', Icon: ListOrdered },
  { id: 'grid_picks', label: 'شبكة بوسترات', Icon: Layers },
  { id: 'versus', label: 'مواجهة VS', Icon: Swords },
  { id: 'tier_list', label: 'تير ليست S-A-B-C', Icon: Crown },
  { id: 'carousel_top', label: 'كاروسيل توب 5/10', Icon: Images },
  { id: 'weekly_overview', label: 'جدول الأسبوع', Icon: CalendarDays },
  { id: 'day_schedule', label: 'جدول يوم محدد', Icon: CalendarDays },
];

const WEEKDAYS_LIST: Array<{ key: WeekdayKey; label: string }> = [
  { key: 'saturday', label: 'السبت' },
  { key: 'sunday', label: 'الأحد' },
  { key: 'monday', label: 'الاثنين' },
  { key: 'tuesday', label: 'الثلاثاء' },
  { key: 'wednesday', label: 'الأربعاء' },
  { key: 'thursday', label: 'الخميس' },
  { key: 'friday', label: 'الجمعة' },
  { key: 'tba', label: 'غير محدد' },
];

const KICKER_PRESETS = [
  'ترشيح أوتاكو في القمة',
  'خبر حصري',
  'موعد العرض الرسمي',
  'أنمي يستحق المشاهدة',
  'تذكير حلقة جديدة',
];

const TIER_DEFAULTS: Array<{ rank: TierRankKey; label: string; colorHex: string }> = [
  { rank: 'S', label: 'أسطوري', colorHex: '#EF4444' },
  { rank: 'A', label: 'ممتاز', colorHex: '#F97316' },
  { rank: 'B', label: 'جيد جداً', colorHex: '#EAB308' },
  { rank: 'C', label: 'مقبول', colorHex: '#10B981' },
  { rank: 'D', label: 'عادي', colorHex: '#64748B' },
];

const POST_LAYOUT_OPTIONS: ReadonlyArray<{
  id: AnimePostLayoutId;
  label: string;
  subtitle: string;
}> = [
  { id: 'classic', label: 'الكلاسيكي', subtitle: 'الإطار المعتاد' },
  { id: 'split_editorial', label: 'انقسام مجلة', subtitle: 'صورة مائلة + نص' },
  { id: 'minimal_poster', label: 'بوستر مينيمال', subtitle: 'كامل + تدرج سفلي' },
  { id: 'ranked_comparison', label: 'مقارنة / ترتيب', subtitle: 'رقم ضخم أو VS' },
  { id: 'release_alert', label: 'تنبيه حلقة / جدول', subtitle: 'شريط علوي + عداد' },
];

const COMPARISON_PRESET_OPTIONS: ReadonlyArray<{
  id: ComparisonModePreset;
  label: string;
}> = [
  { id: 'anime_vs_anime', label: 'أنمي ضد أنمي' },
  { id: 'season_vs_season', label: 'موسم 1 ضد 2' },
  { id: 'before_after', label: 'قبل / بعد' },
];

const ANNOUNCEMENT_LAYOUT_OPTIONS: ReadonlyArray<{
  id: AnnouncementLayoutStyle;
  label: string;
  subtitle: string;
}> = [
  { id: 'news_flash', label: 'نشرة عاجلة', subtitle: 'بوستر مؤطر + تفاصيل' },
  { id: 'poster_hero', label: 'بوستر دعائي كامل', subtitle: 'خلفية كاملة + عنوان ضخم' },
  { id: 'split_alert', label: 'انقسام إخباري', subtitle: 'بوستر + لوحة معلومات' },
];

const ANNOUNCEMENT_BADGE_PRESETS_BREAKING = [
  'خبر عاجل',
  'إعلان رسمي الآن',
  'عاجل · بوستر دعائي',
  'تم التأكيد رسمياً',
];

const ANNOUNCEMENT_BADGE_PRESETS_NEW = [
  'إعلان أنمي جديد',
  'بوستر تشويقي جديد',
  'الكشف الرسمي',
  'قريباً · أنمي جديد',
];

const ANNOUNCEMENT_FORMAT_PRESETS = [
  'TV أنمي',
  'فيلم سينمائي',
  'موسم جديد',
  'ONA / بث مباشر',
  'OVA / حلقة خاصة',
];

async function compressAnnouncementPosterFile(file: File): Promise<string> {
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
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let encoded = canvas.toDataURL('image/jpeg', 0.86);
  if (encoded.length > 1_200_000) {
    encoded = canvas.toDataURL('image/jpeg', 0.72);
  }
  return encoded;
}

function triggerPngDownload(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function mapAspectToScheduleFormat(aspect: SocialAspectPreset): ScheduleGraphicFormat {
  if (aspect === 'story_9x16') return 'story_1080x1920';
  if (aspect === 'square_1x1') return 'square_1080x1080';
  return 'post_1080x1350';
}

function mapLegacyScheduleTheme(theme: StudioStyleConfig['theme']): StoryBackgroundTheme {
  if (theme === 'gold' || theme === 'obsidian' || theme === 'crimson') return theme;
  return 'crimson';
}

export function AdminAnimePostStudio({
  seasons,
  activeSeasonKey,
  customLogoUrl,
  token,
  pendingDraft,
  onToast,
}: AdminAnimePostStudioProps) {
  const handleCatalogError = useCallback(
    (msg: string) => onToast('error', msg),
    [onToast]
  );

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

  const [templateTab, setTemplateTab] = useState<StudioTemplateTab>('spotlight');
  const [aspect, setAspect] = useState<SocialAspectPreset>('portrait_4x5');
  const [style, setStyle] = useState<StudioStyleConfig>({ ...DEFAULT_STUDIO_STYLE });
  const [socialHandle, setSocialHandle] = useState('@OtakuFlQma');
  const [searchTerm, setSearchTerm] = useState('');
  const [focusMode, setFocusMode] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const quickEnqueueRef = useRef<(() => Promise<void>) | null>(null);

  const [layoutId, setLayoutId] = useState<AnimePostLayoutId>('classic');
  const [rankNumber, setRankNumber] = useState<number>(1);
  const [comparisonMode, setComparisonMode] = useState<boolean>(false);
  const [comparisonPreset, setComparisonPreset] = useState<ComparisonModePreset>('anime_vs_anime');
  const [compareAnimeId, setCompareAnimeId] = useState<number | null>(null);
  const [compareLabelA, setCompareLabelA] = useState<string>('');
  const [compareLabelB, setCompareLabelB] = useState<string>('');
  const [alertLabel, setAlertLabel] = useState<string>('');
  const [episodeLabel, setEpisodeLabel] = useState<string>('');
  const [countdownText, setCountdownText] = useState<string>('');

  // Spotlight state
  const [spotlightId, setSpotlightId] = useState<number | null>(null);
  const [kickerBadge, setKickerBadge] = useState('ترشيح أوتاكو في القمة');
  const [headlineOverride, setHeadlineOverride] = useState('');
  const [synopsisOverride, setSynopsisOverride] = useState('');
  const [ctaText, setCtaText] = useState('هل هذا الأنمي في قائمتك؟ شاركنا رأيك!');
  const [showScore, setShowScore] = useState(true);
  const [showAirDate, setShowAirDate] = useState(true);
  const [showSynopsis, setShowSynopsis] = useState(true);

  // List / Grid state
  const [selectedListIds, setSelectedListIds] = useState<number[]>([]);
  const [listTitle, setListTitle] = useState('أبرز أنميات الموسم المنتظرة');
  const [listSubtitle, setListSubtitle] = useState('');
  const [showNumbers, setShowNumbers] = useState(true);

  // Versus state
  const [versusIdA, setVersusIdA] = useState<number | null>(null);
  const [versusIdB, setVersusIdB] = useState<number | null>(null);
  const [versusBadge, setVersusBadge] = useState('مواجهة الموسم');
  const [versusPrompt, setVersusPrompt] = useState('أيهما تفضل أكثر؟ شاركنا اختيارك!');
  const [labelA, setLabelA] = useState('A');
  const [labelB, setLabelB] = useState('B');

  // Tier List state
  const [tierTitle, setTierTitle] = useState('تقييم أنميات الموسم (Tier List)');
  const [tierSubtitle, setTierSubtitle] = useState('');
  const [tierShowTitles, setTierShowTitles] = useState(false);
  const [tierIncludeD, setTierIncludeD] = useState(false);
  const [activeTierTarget, setActiveTierTarget] = useState<TierRankKey>('S');
  const [tierIdsByRank, setTierIdsByRank] = useState<Record<TierRankKey, number[]>>({
    S: [],
    A: [],
    B: [],
    C: [],
    D: [],
  });

  // Carousel Top 5 / Top 10 state
  const [carouselCount, setCarouselCount] = useState<5 | 10>(5);
  const [carouselIds, setCarouselIds] = useState<number[]>([]);
  const [carouselTitle, setCarouselTitle] = useState('أفضل 5 أنميات في الموسم');
  const [carouselSubtitle, setCarouselSubtitle] = useState('');
  const [countdownOrder, setCountdownOrder] = useState(true);
  const [carouselSlideIdx, setCarouselSlideIdx] = useState(0);

  // Schedule state
  const [selectedDay, setSelectedDay] = useState<WeekdayKey>('saturday');
  const [dayLayoutMode, setDayLayoutMode] = useState<ScheduleGraphicLayout>('list');
  const [weeklyMaxPerDay, setWeeklyMaxPerDay] = useState(4);
  const [weeklyTitle, setWeeklyTitle] = useState('جدول البث الأسبوعي الكامل');

  // New Post Type 1: Hidden Gems state
  const [gemsIds, setGemsIds] = useState<number[]>([]);
  const [gemsTitle, setGemsTitle] = useState('جواهر مخفية تستحق المشاهدة');
  const [gemsSubtitle, setGemsSubtitle] = useState('');
  const [gemsBadge, setGemsBadge] = useState('💎 جواهر مخفية · HIDDEN GEMS');
  const [gemsReasonNote, setGemsReasonNote] = useState('أعمال بتقييمات ممتازة وشعبية أقل من حقها!');
  const [gemsShowGenreYear, setGemsShowGenreYear] = useState(true);

  // New Post Type 2: 3-Point Summary state
  const [tpsAnimeId, setTpsAnimeId] = useState<number | null>(null);
  const [tpsBadge, setTpsBadge] = useState('ملخص سريع · 3 نقاط');
  const [tpsHeadline, setTpsHeadline] = useState('');
  const [tpsPoints, setTpsPoints] = useState<[string, string, string]>([
    'قصة مميزة وأحداث متصاعدة من الحلقة الأولى.',
    'إنتاج متقن وإيقاع سردي مناسب للمشاهدة المتواصلة.',
    'تقييم رائع ويستحق أن تضيفه لقائمتك القادمة.',
  ]);
  const [tpsVerdict, setTpsVerdict] = useState('الخلاصة: يستحق المشاهدة وبقوة ⭐');
  const [tpsShowMeta, setTpsShowMeta] = useState(true);

  // New Editorial Template 1: Anime Quote
  const [quoteText, setQuoteText] = useState('أحياناً نضطر للتضحية بأكثر ما نحب لنحمي من تبقى.');
  const [quoteCharName, setQuoteCharName] = useState('إيرين ييغر');
  const [quoteAnimeTitle, setQuoteAnimeTitle] = useState('');
  const [quoteEpisodeLabel, setQuoteEpisodeLabel] = useState('');
  const [quoteImageUrl, setQuoteImageUrl] = useState('');

  // New Editorial Template 2: Episode Release / Delay Alert
  const [epAlertMode, setEpAlertMode] = useState<'release' | 'delay'>('delay');
  const [epAlertAnimeTitle, setEpAlertAnimeTitle] = useState('');
  const [epAlertEnglishTitle, setEpAlertEnglishTitle] = useState('');
  const [epAlertNumber, setEpAlertNumber] = useState('الحلقة 12');
  const [epAlertHeadline, setEpAlertHeadline] = useState('تأجيل رسمي للحلقة القادمة');
  const [epAlertPrevDate, setEpAlertPrevDate] = useState('الأحد 22 ديسمبر');
  const [epAlertPrimaryDate, setEpAlertPrimaryDate] = useState('الأحد 29 ديسمبر');
  const [epAlertAirTime, setEpAlertAirTime] = useState('الساعة 6:00 مساءً');
  const [epAlertNote, setEpAlertNote] = useState('بسبب ظروف إنتاجية خاصة حسب إعلان الاستوديو الرسمي.');
  const [epAlertSource, setEpAlertSource] = useState('الحساب الرسمي للأنمي');
  const [epAlertCta, setEpAlertCta] = useState('هل أنت متحمس للحلقة رغم التأجيل؟');
  const [epAlertImageUrl, setEpAlertImageUrl] = useState('');

  // New Editorial Template 3: Before/After OR Next Episode Forecast
  const [bafMode, setBafMode] = useState<'before_after' | 'forecast'>('forecast');
  const [bafBadge, setBafBadge] = useState('توقعات الحلقة القادمة');
  const [bafHeadline, setBafHeadline] = useState('ماذا سيحدث في الحلقة القادمة؟');
  const [bafAnimeTitle, setBafAnimeTitle] = useState('');
  const [bafBeforeLabel, setBafBeforeLabel] = useState('قبل');
  const [bafAfterLabel, setBafAfterLabel] = useState('بعد');
  const [bafBeforeText, setBafBeforeText] = useState('الموسم الأول / البداية');
  const [bafAfterText, setBafAfterText] = useState('التطور الحالي الأسطوري');
  const [bafBeforeImg, setBafBeforeImg] = useState('');
  const [bafAfterImg, setBafAfterImg] = useState('');
  const [bafPoints, setBafPoints] = useState<[string, string, string]>([
    'تصاعد كبير في الأحداث وكشف مفاجئ عن خطة العدو.',
    'قتال منتظر قد يكون أفضل مشهد في الموسم.',
    'نهاية مشوقة تمهد لأكبر تحول في القصة.',
  ]);
  const [bafCta, setBafCta] = useState('شاركنا توقعك للحلقة القادمة في التعليقات!');

  const styleHistory = useStudioUndoHistory(style, setStyle, { limit: 25 });

  // Breaking / New Anime Announcement state
  const [annUrgencyMode, setAnnUrgencyMode] = useState<AnnouncementUrgencyMode>('breaking');
  const [annLayout, setAnnLayout] = useState<AnnouncementLayoutStyle>('news_flash');
  const [annBadge, setAnnBadge] = useState('خبر عاجل');
  const [annHeadline, setAnnHeadline] = useState('رسمياً: الإعلان عن أنمي جديد مع بوستر دعائي!');
  const [annAnimeTitle, setAnnAnimeTitle] = useState('');
  const [annEnglishTitle, setAnnEnglishTitle] = useState('');
  const [annPosterUrl, setAnnPosterUrl] = useState('');
  const [annPosterUploading, setAnnPosterUploading] = useState(false);
  const [annReleaseDate, setAnnReleaseDate] = useState('قريباً · يُعلن لاحقاً');
  const [annStudio, setAnnStudio] = useState('');
  const [annFormat, setAnnFormat] = useState('TV أنمي');
  const [annDetails, setAnnDetails] = useState(
    'تم الكشف رسمياً عن البوستر الدعائي الأول وموعد العرض المبدئي للعمل الجديد المنتظر.'
  );
  const [annSource, setAnnSource] = useState('المصدر: الحساب الرسمي للعمل');
  const [annCta, setAnnCta] = useState('ما رأيك بالبوستر الأول؟ هل أنت متحمس للعرض؟');
  const [annDateLabel, setAnnDateLabel] = useState('');
  const [annShowAccentStrip, setAnnShowAccentStrip] = useState(true);
  const [annShowDateChip, setAnnShowDateChip] = useState(true);
  const [annShowStudioChip, setAnnShowStudioChip] = useState(true);
  const annPosterInputRef = useRef<HTMLInputElement | null>(null);

  // Live Anime News RSS state
  const [liveNewsItems, setLiveNewsItems] = useState<LiveAnimeNewsItem[]>([]);
  const [liveNewsLoading, setLiveNewsLoading] = useState(false);
  const [liveNewsLoaded, setLiveNewsLoaded] = useState(false);
  const [translatingAnnField, setTranslatingAnnField] = useState<'headline' | 'details' | 'both' | null>(null);
  const [smartFillLoading, setSmartFillLoading] = useState(false);
  const smartFillNewsCursorRef = useRef(0);

  // Preview state
  const [rendering, setRendering] = useState(false);
  const [batchExporting, setBatchExporting] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [sharing, setSharing] = useState(false);

  const translateStringToArabic = useCallback(
    async (text: string, kind: 'title' | 'synopsis'): Promise<string> => {
      const trimmed = text.trim();
      if (!trimmed) throw new Error('النص فارغ ولا يمكن ترجمته.');
      try {
        const res = await translateAnimeMetadataWithGemini(
          token,
          kind === 'title'
            ? { title: trimmed, target: 'title' }
            : { description: trimmed, target: 'synopsis' }
        );
        const translated = kind === 'title' ? res.arabicTitle : res.arabicSynopsis;
        if (translated && translated.trim()) {
          return translated.trim();
        }
      } catch {
        // Fall back to direct browser translation so quick studio headline translation always works.
      }
      const fallback = await translateTextToArabicFree(trimmed, {
        requireMinimumArabic: false,
      });
      return fallback.translated;
    },
    [token]
  );

  const handleTranslateAnnField = useCallback(
    async (
      mode: 'headline' | 'details' | 'both',
      overrides?: { headline?: string; details?: string }
    ) => {
      const headlineSrc = (overrides?.headline ?? annHeadline).trim();
      const detailsSrc = (overrides?.details ?? annDetails).trim();

      if (mode === 'headline' && !headlineSrc) {
        onToast('error', 'اكتب عنوان الخبر الرئيسي أولاً لترجمته.');
        return;
      }
      if (mode === 'details' && !detailsSrc) {
        onToast('error', 'اكتب تفاصيل الخبر أولاً لترجمتها.');
        return;
      }
      if (mode === 'both' && !headlineSrc && !detailsSrc) {
        onToast('error', 'لا يوجد نص خبر لترجمته.');
        return;
      }

      setTranslatingAnnField(mode);
      try {
        if ((mode === 'headline' || mode === 'both') && headlineSrc) {
          const translatedHeadline = await translateStringToArabic(headlineSrc, 'title');
          setAnnHeadline(translatedHeadline);
        }
        if ((mode === 'details' || mode === 'both') && detailsSrc) {
          const translatedDetails = await translateStringToArabic(detailsSrc, 'synopsis');
          setAnnDetails(translatedDetails);
        }
        onToast(
          'success',
          mode === 'headline'
            ? 'تمت ترجمة عنوان الخبر الرئيسي للعربية.'
            : mode === 'details'
              ? 'تمت ترجمة تفاصيل الخبر للعربية.'
              : 'تمت تعبئة وترجمة عنوان وتفاصيل الخبر للعربية.'
        );
      } catch (err) {
        onToast('error', (err as Error).message || 'تعذر ترجمة نص الخبر حالياً.');
      } finally {
        setTranslatingAnnField(null);
      }
    },
    [annDetails, annHeadline, onToast, translateStringToArabic]
  );

  const handleFetchLiveNews = useCallback(async () => {
    setLiveNewsLoading(true);
    try {
      const { items: list, sourceLabel } = await fetchFreeAnimeNews(12);
      setLiveNewsItems(list);
      setLiveNewsLoaded(true);
      if (list.length === 0) {
        onToast('error', 'لم تتوفر أخبار جديدة حالياً.');
      } else {
        onToast('success', `تم جلب ${list.length} خبراً مباشراً من ${sourceLabel}.`);
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر جلب أخبار الأنمي المباشرة.');
    } finally {
      setLiveNewsLoading(false);
    }
  }, [onToast]);

  const autoDistributeTiers = useCallback((pool: AnimeItem[]) => {
    const scored = [...pool].sort((a, b) => {
      const sa = a.crossSource?.unifiedScore ?? a.score ?? 0;
      const sb = b.crossSource?.unifiedScore ?? b.score ?? 0;
      return sb - sa || (b.popularity || 0) - (a.popularity || 0);
    });
    setTierIdsByRank({
      S: scored.slice(0, 3).map((i) => i.id),
      A: scored.slice(3, 7).map((i) => i.id),
      B: scored.slice(7, 11).map((i) => i.id),
      C: scored.slice(11, 14).map((i) => i.id),
      D: scored.slice(14, 17).map((i) => i.id),
    });
  }, []);

  const smartFillActionMeta = useMemo((): {
    label: string;
    subtitle: string;
  } => {
    switch (templateTab) {
      case 'anime_announcement':
        return {
          label: 'جلب خبر مباشر وترجمته وتعبئة البوست',
          subtitle: 'يسحب آخر خبر أنمي متاح مع الترجمة العربية والبوستر تلقائياً.',
        };
      case 'anime_quote':
        return {
          label: 'جلب اقتباس عشوائي وترجمته مع الخلفية',
          subtitle: 'يجلب اقتباساً حقيقياً مع اسم الشخصية وبوستر الأنمي تلقائياً.',
        };
      case 'episode_alert':
        return {
          label: 'جلب موعد حلقة حية من جدول AniList',
          subtitle: 'يسحب أنمي يعرض حالياً مع رقم الحلقة القادمة واليوم والساعة.',
        };
      case 'before_after_forecast':
        return {
          label: bafMode === 'forecast' ? 'توليد توقعات ذكية لأنمي عشوائي' : 'جلب مقارنة قبل/بعد لأنمي عشوائي',
          subtitle: 'يملأ نقاط التوقعات أو المقارنة البصرية مع الخلفيات المناسبة.',
        };
      case 'spotlight':
        return {
          label: 'اختيار أنمي مميز عشوائي وتنسيق البطاقة',
          subtitle: 'ينتقي عملاً مختلفاً مع شارة ترشيح وعبارة تفاعل مناسبة.',
        };
      case 'hidden_gems':
        return {
          label: 'انتقاء 4 جواهر مخفية عشوائية جديدة',
          subtitle: 'يختار أعمالاً بتقييم مرتفع وشعبية أقل من حقها.',
        };
      case 'three_point_summary':
        return {
          label: 'اختيار أنمي وتوليد 3 نقاط ملخص تلقائياً',
          subtitle: 'يحلل تقييم ونوع العمل لبناء 3 نقاط وخلاصة جاهزة.',
        };
      case 'ranked_list':
      case 'grid_picks':
        return {
          label: 'ملء قائمة مختارات عشوائية متناسقة',
          subtitle: 'يرتب مجموعة مختارة من الأنميات بعنوان مخصص تلقائياً.',
        };
      case 'versus':
        return {
          label: 'توليد مواجهة متقاربة عشوائية',
          subtitle: 'يختار عملين متقاربين في النوع أو التقييم لإشعال التصويت.',
        };
      case 'tier_list':
        return {
          label: 'توزيع عشوائي متوازن على فئات التير ليست',
          subtitle: 'يوزع أعمال الموسم على S / A / B / C / D بلمسة واحدة.',
        };
      case 'carousel_top':
        return {
          label: `تعبئة كاروسيل (${carouselCount}) بمختارات جديدة`,
          subtitle: 'ينشئ ترتيباً جديداً لشرائح الكاروسيل مع عنوان مناسب.',
        };
      case 'day_schedule':
        return {
          label: 'التبديل ليوم بث مليء بالعروض',
          subtitle: 'ينتقل ليوم نشط في الجدول مع تخطيط واضح.',
        };
      case 'weekly_overview':
        return {
          label: 'تحديث تنسيق وعنوان الجدول الأسبوعي',
          subtitle: 'يضبط الكثافة والعنوان الترويجي للجدول الكامل.',
        };
      default:
        return {
          label: 'ملء عشوائي ذكي للقالب',
          subtitle: 'يملأ القالب بمحتوى متكامل من المصادر والكتالوج.',
        };
    }
  }, [templateTab, bafMode, carouselCount]);

  const handleSmartFillTemplate = useCallback(async () => {
    setSmartFillLoading(true);
    try {
      if (templateTab === 'anime_announcement') {
        let pool = liveNewsItems;
        let sourceLabel = 'أخبار الأنمي المباشرة';
        if (pool.length === 0) {
          const fetched = await fetchFreeAnimeNews(12);
          pool = fetched.items;
          sourceLabel = fetched.sourceLabel;
          setLiveNewsItems(pool);
          setLiveNewsLoaded(true);
        }
        if (pool.length > 0) {
          const picked = pool[smartFillNewsCursorRef.current % pool.length];
          smartFillNewsCursorRef.current += 1;

          const lower = `${picked.title} ${picked.summary}`.toLowerCase();
          const detectedMode: AnnouncementUrgencyMode =
            lower.includes('new') || lower.includes('announce') || lower.includes('film') || lower.includes('season')
              ? 'new'
              : 'breaking';
          setAnnUrgencyMode(detectedMode);
          setAnnBadge(detectedMode === 'new' ? 'إعلان أنمي جديد' : 'خبر عاجل');
          setAnnSource(`المصدر: ${picked.source || sourceLabel}`);
          setAnnDateLabel(
            picked.publishedAt
              ? new Date(picked.publishedAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })
              : 'تحديث اليوم'
          );

          const [trHeadline, trDetails] = await Promise.all([
            translateStringToArabic(picked.title, 'title').catch(() => picked.title),
            picked.summary
              ? translateStringToArabic(picked.summary, 'synopsis').catch(() => picked.summary)
              : Promise.resolve(''),
          ]);

          setAnnHeadline(trHeadline || picked.title);
          if (trDetails) setAnnDetails(trDetails);
          setAnnAnimeTitle('');
          setAnnEnglishTitle('');

          if (picked.imageUrl) {
            setAnnPosterUrl(picked.imageUrl);
          } else {
            const media = await lookupAniListPosterByTitle(picked.title.slice(0, 50), items);
            if (media.imageUrl) setAnnPosterUrl(media.imageUrl);
          }
          onToast('success', `تم جلب وترجمة خبر جديد من ${picked.source || sourceLabel}.`);
          return;
        }

        // Fallback to AniList trending/upcoming anime announcement
        const randomList = await fetchRandomAniListAnime({ filter: 'airing', count: 5 });
        const pickedAnime = randomList[0];
        if (pickedAnime) {
          setAnnUrgencyMode('new');
          setAnnBadge('تسليط الضوء · خبر أنمي');
          setAnnAnimeTitle(pickedAnime.titlePrimary);
          setAnnEnglishTitle(pickedAnime.titleEnglish);
          setAnnStudio(pickedAnime.studio);
          setAnnFormat(pickedAnime.format || 'TV أنمي');
          setAnnPosterUrl(pickedAnime.coverImage || pickedAnime.bannerImage);
          setAnnHeadline(`متابعة خاصة لأنمي ${pickedAnime.titlePrimary}!`);
          setAnnDetails(
            pickedAnime.description
              ? await translateStringToArabic(pickedAnime.description.slice(0, 320), 'synopsis').catch(() => pickedAnime.description.slice(0, 260))
              : 'عمل منتظر يحظى بتفاعل واسع بين متابعي الأنمي هذا الموسم.'
          );
          setAnnSource('المصدر: قاعدة بيانات AniList');
          onToast('success', `تمت تعبئة خبر من AniList لـ "${pickedAnime.titlePrimary}".`);
        } else {
          onToast('error', 'لم تتوفر أخبار مباشرة حالياً.');
        }
        return;
      }

      if (templateTab === 'anime_quote') {
        const q = await fetchRandomAnimeQuote({
          preferArabic: true,
          excludeText: quoteText,
          catalog: items,
        });
        setQuoteText(q.quoteAr);
        setQuoteCharName(q.characterName);
        setQuoteAnimeTitle(q.animeTitle);
        setQuoteEpisodeLabel(q.episodeLabel);
        if (q.imageUrl) setQuoteImageUrl(q.imageUrl);
        onToast('success', `تم جلب اقتباس من ${q.sourceLabel} (${q.characterName}).`);
        return;
      }

      if (templateTab === 'episode_alert') {
        const alertData = await fetchRandomLiveAiringEpisode(items, epAlertAnimeTitle);
        setEpAlertAnimeTitle(alertData.animeTitle);
        setEpAlertEnglishTitle(alertData.englishTitle);
        setEpAlertNumber(alertData.episodeNumberText);
        setEpAlertPrimaryDate(alertData.primaryDateText);
        setEpAlertPrevDate(alertData.prevDateText);
        setEpAlertAirTime(alertData.airTimeText);
        if (alertData.imageUrl) setEpAlertImageUrl(alertData.imageUrl);
        setEpAlertSource(alertData.sourceName);
        if (epAlertMode === 'delay') {
          setEpAlertHeadline(`تأجيل عرض ${alertData.episodeNumberText}`);
          setEpAlertNote(
            `أعلن الاستوديو${alertData.studioName ? ` (${alertData.studioName})` : ''} عن ترحيل موعد البث للأسبوع التالي لضمان أفضل جودة إنتاج.`
          );
          setEpAlertCta('هل تستحق الجودة الإضافية الانتظار؟ شاركنا رأيك!');
        } else {
          setEpAlertHeadline(`موعد عرض ${alertData.episodeNumberText} رسمياً!`);
          setEpAlertNote(
            `ترقبوا البث المباشر لـ ${alertData.animeTitle} في الموعد المحدد${alertData.studioName ? ` من إنتاج ${alertData.studioName}` : ''}.`
          );
          setEpAlertCta('متحمس للحلقة الجديدة؟ تقييمك للحلقات السابقة؟');
        }
        onToast(
          'success',
          alertData.fromLiveApi
            ? `تم جلب موعد البث الحي لـ "${alertData.animeTitle}" من AniList.`
            : `تمت تعبئة تنبيه الحلقة لـ "${alertData.animeTitle}".`
        );
        return;
      }

      if (templateTab === 'before_after_forecast') {
        const remotePool = await fetchRandomAniListAnime({
          filter: bafMode === 'forecast' ? 'airing' : 'popular',
          count: 8,
        });
        const chosenRemote =
          remotePool.find((r) => r.titlePrimary !== bafAnimeTitle && (r.bannerImage || r.coverImage)) ??
          remotePool[0];
        if (chosenRemote) {
          const local = items.find((c) => c.id === chosenRemote.id);
          const titleDisplay = local ? getDisplayTitle(local).primary : chosenRemote.titlePrimary;
          setBafAnimeTitle(titleDisplay);
          if (bafMode === 'forecast') {
            setBafBadge('توقعات الحلقة القادمة');
            setBafHeadline(`ماذا ينتظرنا في ${titleDisplay}؟`);
            setBafPoints(
              buildSmartForecastPointsForAnime(
                chosenRemote.genres,
                chosenRemote.nextAiringEpisode?.episode ?? null
              )
            );
            setBafAfterImg(chosenRemote.bannerImage || chosenRemote.coverImage);
            setBafBeforeImg(chosenRemote.coverImage);
            setBafCta('ما أقوى توقع لك للحلقة القادمة؟');
          } else {
            setBafBadge('تحول أسطوري · قبل وبعد');
            setBafHeadline(`رحلة التطور في ${titleDisplay}`);
            setBafBeforeLabel('البداية');
            setBafAfterLabel('الحالي');
            setBafBeforeText(chosenRemote.relatedTitle ? `${chosenRemote.relatedTitle}` : 'الانطلاقة الأولى للقصة');
            setBafAfterText(
              chosenRemote.year ? `الموسم الحالي (${chosenRemote.year})` : 'أعلى ذروة إنتاجية للعمل'
            );
            setBafBeforeImg(chosenRemote.relatedCover || chosenRemote.coverImage);
            setBafAfterImg(chosenRemote.bannerImage || chosenRemote.coverImage);
            setBafCta('أي مرحلة فضلتها أكثر؟ قبل أم بعد؟');
          }
          onToast('success', `تمت تعبئة القالب لأنمي "${titleDisplay}".`);
          return;
        }
        const fallbackLocal = pickRandomItems(items, 1, (x) => getDisplayTitle(x).primary === bafAnimeTitle)[0];
        if (fallbackLocal) {
          const t = getDisplayTitle(fallbackLocal).primary;
          setBafAnimeTitle(t);
          setBafPoints(buildSmartForecastPointsForAnime(fallbackLocal.genres, null));
          setBafBeforeImg(fallbackLocal.coverImage || '');
          setBafAfterImg(fallbackLocal.bannerImage || fallbackLocal.coverImage || '');
          onToast('success', `تمت تعبئة القالب لـ "${t}".`);
        }
        return;
      }

      if (templateTab === 'spotlight') {
        const pool = items.slice(0, Math.min(items.length, 45));
        const picked = pickRandomItems(pool, 1, (x) => x.id === spotlightId)[0] ?? items[0];
        if (picked) {
          setSpotlightId(picked.id);
          setHeadlineOverride('');
          setSynopsisOverride('');
          const randomKicker = KICKER_PRESETS[Math.floor(Math.random() * KICKER_PRESETS.length)];
          setKickerBadge(randomKicker);
          const sc = picked.crossSource?.unifiedScore ?? picked.score ?? 0;
          setCtaText(
            sc >= 8
              ? 'هل يستحق هذا التقييم العالي؟ شاركنا رأيك!'
              : 'هل تابعت هذا الأنمي أو تنوي إضافته لقائمتك؟'
          );
          onToast('success', `تم اختيار "${getDisplayTitle(picked).primary}" عشوائياً.`);
        }
        return;
      }

      if (templateTab === 'hidden_gems') {
        const pool = pickHiddenGemsFromCatalog(items, 12);
        const picked = pickRandomItems(pool, 4, (x) => gemsIds.includes(x.id));
        if (picked.length > 0) {
          setGemsIds(picked.map((x) => x.id));
          const titles = ['جواهر مخفية مظلومة إعلامياً', '4 أعمال ممتازة لم يأخذها الضجيج حقها', 'ترشيحات ذهبية خارج الأضواء'];
          setGemsTitle(titles[Math.floor(Math.random() * titles.length)]);
          onToast('success', 'تم انتقاء 4 جواهر مخفية جديدة عشوائياً.');
        }
        return;
      }

      if (templateTab === 'three_point_summary') {
        const pool = items.slice(0, Math.min(items.length, 45));
        const picked = pickRandomItems(pool, 1, (x) => x.id === tpsAnimeId)[0] ?? items[0];
        if (picked) {
          setTpsAnimeId(picked.id);
          setTpsHeadline('');
          setTpsPoints(buildAutoThreePointsForAnime(picked));
          const sc = picked.crossSource?.unifiedScore ?? picked.score ?? 0;
          setTpsVerdict(
            sc >= 8.2
              ? 'الخلاصة: عمل استثنائي لا يُفوّت ⭐'
              : sc >= 7.3
                ? 'الخلاصة: تجربة ممتعة وتستحق المشاهدة 👍'
                : 'الخلاصة: مناسب لمحبي هذا التصنيف 🎯'
          );
          onToast('success', `تم توليد ملخص 3 نقاط لـ "${getDisplayTitle(picked).primary}".`);
        }
        return;
      }

      if (templateTab === 'ranked_list' || templateTab === 'grid_picks') {
        const presets: Array<{ title: string; subtitle: string; filter: (a: AnimeItem) => boolean }> = [
          {
            title: 'مختارات عالية التقييم في الموسم',
            subtitle: 'الأكثر تميزاً حسب تقييمات الجمهور',
            filter: (a) => (a.crossSource?.unifiedScore ?? a.score ?? 0) >= 7.4,
          },
          {
            title: 'أقوى أنميات الأكشن والخيال',
            subtitle: 'جرعة حماس ومعارك بصرية لا تتوقف',
            filter: (a) => a.genres.some((g) => /action|fantasy|adventure/i.test(g)),
          },
          {
            title: 'مختارات سريعة للمشاهدة الآن',
            subtitle: 'تشكيلة متنوعة تستحق أن تبدأ بها',
            filter: () => true,
          },
        ];
        const chosenPreset = presets[Math.floor(Math.random() * presets.length)];
        const matching = items.filter(chosenPreset.filter);
        const picked = pickRandomItems(matching.length >= 5 ? matching : items, templateTab === 'grid_picks' ? 8 : 6);
        setSelectedListIds(picked.map((x) => x.id));
        setListTitle(chosenPreset.title);
        setListSubtitle(chosenPreset.subtitle);
        onToast('success', `تمت تعبئة القائمة بـ ${picked.length} أنميات عشوائية.`);
        return;
      }

      if (templateTab === 'versus') {
        if (items.length >= 2) {
          const pool = items.slice(0, Math.min(items.length, 36));
          const first = pickRandomItems(pool, 1, (x) => x.id === versusIdA)[0] ?? pool[0];
          const sameGenre = pool.filter(
            (x) => x.id !== first.id && x.genres.some((g) => first.genres.includes(g))
          );
          const second =
            pickRandomItems(sameGenre.length > 0 ? sameGenre : pool, 1, (x) => x.id === first.id)[0] ??
            pool[1];
          setVersusIdA(first.id);
          setVersusIdB(second.id);
          const prompts = [
            'أيهما تتفوق قصته وإنتاجه برأيك؟',
            'لو اخترت عملاً واحداً فقط للمتابعة الآن؟',
            'مواجهة صعبة — صوتك يذهب لمن؟',
          ];
          setVersusPrompt(prompts[Math.floor(Math.random() * prompts.length)]);
          onToast(
            'success',
            `مواجهة جديدة: ${getDisplayTitle(first).primary} ضد ${getDisplayTitle(second).primary}.`
          );
        }
        return;
      }

      if (templateTab === 'tier_list') {
        const shuffledTop = pickRandomItems(items.slice(0, Math.min(items.length, 40)), 18).sort((a, b) => {
          const sa = a.crossSource?.unifiedScore ?? a.score ?? 0;
          const sb = b.crossSource?.unifiedScore ?? b.score ?? 0;
          return sb - sa;
        });
        setTierIdsByRank({
          S: shuffledTop.slice(0, 3).map((i) => i.id),
          A: shuffledTop.slice(3, 7).map((i) => i.id),
          B: shuffledTop.slice(7, 11).map((i) => i.id),
          C: shuffledTop.slice(11, 14).map((i) => i.id),
          D: shuffledTop.slice(14, 17).map((i) => i.id),
        });
        onToast('success', 'تم توليد توزيع Tier List عشوائي متوازن.');
        return;
      }

      if (templateTab === 'carousel_top') {
        const pool = items.slice(0, Math.min(items.length, 30));
        const picked = pickRandomItems(pool, carouselCount);
        setCarouselIds(picked.map((x) => x.id));
        setCarouselSlideIdx(0);
        setCarouselTitle(`أبرز ${carouselCount} أنميات مقترحة للمشاهدة`);
        onToast('success', `تم تجهيز كاروسيل من ${picked.length} أنميات جديدة.`);
        return;
      }

      if (templateTab === 'day_schedule') {
        const dayCounts = (['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as WeekdayKey[]).filter(
          (k) => items.some((it) => (it.weekday || 'tba') === k)
        );
        const candidates = dayCounts.filter((d) => d !== selectedDay);
        const nextDay =
          candidates.length > 0
            ? candidates[Math.floor(Math.random() * candidates.length)]
            : dayCounts[0] ?? 'saturday';
        setSelectedDay(nextDay);
        setDayLayoutMode((prev) => (prev === 'list' ? 'grid' : 'list'));
        onToast('success', `تم الانتقال إلى جدول يوم ${WEEKDAY_LABELS_AR[nextDay]}.`);
        return;
      }

      if (templateTab === 'weekly_overview') {
        const titles = ['جدول البث الأسبوعي الكامل', 'خريطة حلقات الأسبوع', 'مواعيد عرض أنميات الموسم'];
        setWeeklyTitle(titles[(titles.indexOf(weeklyTitle) + 1) % titles.length]);
        setWeeklyMaxPerDay((prev) => (prev === 4 ? 5 : 4));
        onToast('success', 'تم تحديث تنسيق الجدول الأسبوعي.');
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر الملء العشوائي للقالب.');
    } finally {
      setSmartFillLoading(false);
    }
  }, [
    templateTab,
    liveNewsItems,
    translateStringToArabic,
    items,
    onToast,
    quoteText,
    epAlertAnimeTitle,
    epAlertMode,
    bafMode,
    bafAnimeTitle,
    spotlightId,
    gemsIds,
    tpsAnimeId,
    versusIdA,
    carouselCount,
    selectedDay,
    weeklyTitle,
  ]);

  // Initialize selection defaults when catalog changes
  useEffect(() => {
    if (items.length === 0) return;
    setSpotlightId((prev) => (prev && itemMap.has(prev) ? prev : items[0].id));
    setSelectedListIds((prev) => {
      const valid = prev.filter((id) => itemMap.has(id));
      return valid.length > 0 ? valid : items.slice(0, 6).map((i) => i.id);
    });
    setVersusIdA((prev) => (prev && itemMap.has(prev) ? prev : items[0].id));
    setVersusIdB((prev) => (prev && itemMap.has(prev) ? prev : items[1]?.id ?? items[0].id));
    setCarouselIds((prev) => {
      const valid = prev.filter((id) => itemMap.has(id));
      return valid.length >= 3 ? valid : items.slice(0, carouselCount).map((i) => i.id);
    });
    setTierIdsByRank((prev) => {
      const existingCount = Object.values(prev).reduce((sum, arr) => sum + arr.filter((id) => itemMap.has(id)).length, 0);
      if (existingCount > 0) return prev;
      const scored = [...items].sort((a, b) => {
        const sa = a.crossSource?.unifiedScore ?? a.score ?? 0;
        const sb = b.crossSource?.unifiedScore ?? b.score ?? 0;
        return sb - sa || (b.popularity || 0) - (a.popularity || 0);
      });
      return {
        S: scored.slice(0, 3).map((i) => i.id),
        A: scored.slice(3, 7).map((i) => i.id),
        B: scored.slice(7, 11).map((i) => i.id),
        C: scored.slice(11, 14).map((i) => i.id),
        D: scored.slice(14, 17).map((i) => i.id),
      };
    });
    setGemsIds((prev) => {
      const valid = prev.filter((id) => itemMap.has(id));
      return valid.length >= 2 ? valid : pickHiddenGemsFromCatalog(items, 4).map((i) => i.id);
    });
    setTpsAnimeId((prev) => {
      if (prev && itemMap.has(prev)) return prev;
      const first = items[0];
      setTpsPoints(buildAutoThreePointsForAnime(first));
      return first.id;
    });
  }, [items, itemMap, carouselCount]);

  const filteredSearchItems = useMemo(() => {
    const q = normalizeSearchText(searchTerm);
    if (!q) return items.slice(0, 30);
    return items
      .filter((item) => {
        const hay = normalizeSearchText(
          `${item.arabicTitle || ''} ${item.title.english || ''} ${item.title.romaji || ''} ${item.studios.join(' ')}`
        );
        return hay.includes(q);
      })
      .slice(0, 30);
  }, [items, searchTerm]);

  const groupedByDay = useMemo(() => {
    const map: Record<WeekdayKey, AnimeItem[]> = {
      saturday: [],
      sunday: [],
      monday: [],
      tuesday: [],
      wednesday: [],
      thursday: [],
      friday: [],
      tba: [],
    };
    items.forEach((item) => {
      map[item.weekday || 'tba'].push(item);
    });
    (Object.keys(map) as WeekdayKey[]).forEach((k) => {
      map[k].sort(compareScheduleByAirDate);
    });
    return map;
  }, [items]);

  const spotlightAnime = useMemo(
    () => (spotlightId ? itemMap.get(spotlightId) ?? items[0] : items[0]) ?? null,
    [spotlightId, itemMap, items]
  );

  const compareAnime = useMemo(() => {
    if (comparisonPreset !== 'anime_vs_anime') {
      return spotlightAnime;
    }
    if (compareAnimeId && itemMap.has(compareAnimeId)) {
      return itemMap.get(compareAnimeId) ?? null;
    }
    return items.find((a) => a.id !== spotlightAnime?.id) ?? items[1] ?? items[0] ?? null;
  }, [comparisonPreset, compareAnimeId, itemMap, items, spotlightAnime]);

  const availableLayoutOptions = useMemo(() => {
    if (templateTab === 'spotlight') return POST_LAYOUT_OPTIONS;
    if (templateTab === 'versus') {
      return POST_LAYOUT_OPTIONS.filter((o) =>
        o.id === 'classic' || o.id === 'ranked_comparison' || o.id === 'split_editorial' || o.id === 'minimal_poster'
      );
    }
    if (templateTab === 'ranked_list') {
      return POST_LAYOUT_OPTIONS.filter((o) =>
        o.id === 'classic' || o.id === 'minimal_poster' || o.id === 'ranked_comparison' || o.id === 'split_editorial'
      );
    }
    if (templateTab === 'weekly_overview') {
      return POST_LAYOUT_OPTIONS.filter((o) => o.id === 'classic' || o.id === 'release_alert');
    }
    return undefined;
  }, [templateTab]);

  const activeLayoutId: AnimePostLayoutId = useMemo(() => {
    if (!availableLayoutOptions) return 'classic';
    return availableLayoutOptions.some((o) => o.id === layoutId) ? layoutId : 'classic';
  }, [availableLayoutOptions, layoutId]);

  const listAnimes = useMemo(
    () => selectedListIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x)),
    [selectedListIds, itemMap]
  );

  const carouselAnimes = useMemo(
    () =>
      carouselIds
        .slice(0, carouselCount)
        .map((id) => itemMap.get(id))
        .filter((x): x is AnimeItem => Boolean(x)),
    [carouselIds, carouselCount, itemMap]
  );

  const totalCarouselSlides = Math.max(1, carouselAnimes.length + 1);
  const clampedCarouselSlide = Math.min(carouselSlideIdx, totalCarouselSlides - 1);

  const versusA = useMemo(
    () => (versusIdA ? itemMap.get(versusIdA) ?? items[0] : items[0]) ?? null,
    [versusIdA, itemMap, items]
  );
  const versusB = useMemo(
    () => (versusIdB ? itemMap.get(versusIdB) ?? items[1] ?? items[0] : items[1] ?? items[0]) ?? null,
    [versusIdB, itemMap, items]
  );

  const gemsAnimes = useMemo(
    () => gemsIds.map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x)).slice(0, 4),
    [gemsIds, itemMap]
  );

  const tpsAnime = useMemo(
    () => (tpsAnimeId ? itemMap.get(tpsAnimeId) ?? items[0] : items[0]) ?? null,
    [tpsAnimeId, itemMap, items]
  );

  const activeSeasonLabelAr =
    seasonMode === 'all' ? 'مختارات كل المواسم' : selectedSeason?.labelAr || seasonKey;
  const activeSeasonLabelEn =
    seasonMode === 'all' ? 'ALL SEASONS' : selectedSeason?.labelEn || seasonKey;

  const buildPostConfig = useCallback(
    (targetAspect: SocialAspectPreset): AnimePostRenderConfig | null => {
      const brand = {
        customLogoUrl,
        socialHandle,
        socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
      };

      if (templateTab === 'spotlight') {
        if (!spotlightAnime) return null;
        return {
          kind: 'spotlight',
          anime: spotlightAnime,
          kickerBadge,
          headlineOverride,
          synopsisOverride,
          showScore,
          showAirDate,
          showSynopsis,
          ctaText,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (templateTab === 'ranked_list' || templateTab === 'grid_picks') {
        if (listAnimes.length === 0) return null;
        return {
          kind: templateTab,
          items: listAnimes,
          title: listTitle,
          subtitle: listSubtitle || `${activeSeasonLabelAr} · ${activeSeasonLabelEn}`,
          showNumbers,
          showScore,
          showStudioOrDate: true,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (templateTab === 'versus') {
        if (!versusA || !versusB) return null;
        return {
          kind: 'versus',
          animeA: versusA,
          animeB: versusB,
          headerBadge: versusBadge,
          promptQuestion: versusPrompt,
          labelA,
          labelB,
          showSpecs: showScore,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (templateTab === 'tier_list') {
        const activeMeta = tierIncludeD ? TIER_DEFAULTS : TIER_DEFAULTS.slice(0, 4);
        const tiers: TierListRow[] = activeMeta.map((row) => ({
          rank: row.rank,
          label: row.label,
          colorHex: row.colorHex,
          items: (tierIdsByRank[row.rank] ?? [])
            .map((id) => itemMap.get(id))
            .filter((x): x is AnimeItem => Boolean(x)),
        }));
        return {
          kind: 'tier_list',
          title: tierTitle,
          subtitle: tierSubtitle || `${activeSeasonLabelAr} · ما رأيك في هذا الترتيب؟`,
          tiers,
          showTitles: tierShowTitles,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (templateTab === 'carousel_top') {
        if (carouselAnimes.length === 0) return null;
        return {
          kind: 'carousel_top',
          items: carouselAnimes,
          title: carouselTitle,
          subtitle: carouselSubtitle || activeSeasonLabelAr,
          countdownOrder,
          showScore,
          showSynopsis,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (templateTab === 'weekly_overview') {
        return {
          kind: 'weekly_overview',
          itemsByDay: groupedByDay,
          title: weeklyTitle,
          maxPerDay: weeklyMaxPerDay,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      return null;
    },
    [
      customLogoUrl,
      socialHandle,
      templateTab,
      spotlightAnime,
      kickerBadge,
      headlineOverride,
      synopsisOverride,
      showScore,
      showAirDate,
      showSynopsis,
      ctaText,
      activeSeasonLabelAr,
      activeSeasonLabelEn,
      style,
      listAnimes,
      listTitle,
      listSubtitle,
      showNumbers,
      versusA,
      versusB,
      versusBadge,
      versusPrompt,
      labelA,
      labelB,
      tierIncludeD,
      tierIdsByRank,
      itemMap,
      tierTitle,
      tierSubtitle,
      tierShowTitles,
      carouselAnimes,
      carouselTitle,
      carouselSubtitle,
      countdownOrder,
      groupedByDay,
      weeklyTitle,
      weeklyMaxPerDay,
    ]
  );

  const buildExtendedPostConfig = useCallback(
    (targetAspect: SocialAspectPreset): ExtendedAnimePostConfig | null => {
      const brand = {
        customLogoUrl,
        socialHandle,
        socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
      };

      if (templateTab === 'hidden_gems') {
        if (gemsAnimes.length === 0) return null;
        return {
          kind: 'hidden_gems',
          items: gemsAnimes,
          title: gemsTitle,
          subtitle: gemsSubtitle || `${activeSeasonLabelAr} · ${activeSeasonLabelEn}`,
          badgeText: gemsBadge,
          gemReasonNote: gemsReasonNote,
          showScore,
          showGenreAndYear: gemsShowGenreYear,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (templateTab === 'three_point_summary') {
        if (!tpsAnime) return null;
        return {
          kind: 'three_point_summary',
          anime: tpsAnime,
          badgeText: tpsBadge,
          headlineOverride: tpsHeadline,
          points: tpsPoints,
          verdictText: tpsVerdict,
          showScore,
          showMeta: tpsShowMeta,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      if (templateTab === 'anime_announcement') {
        return {
          kind: 'anime_announcement',
          animeTitle: annAnimeTitle.trim() || 'أنمي جديد مُعلن عنه',
          englishTitle: annEnglishTitle.trim() || undefined,
          posterImageUrl: annPosterUrl.trim() || null,
          urgencyMode: annUrgencyMode,
          badgeText: annBadge.trim() || (annUrgencyMode === 'breaking' ? 'خبر عاجل' : 'إعلان أنمي جديد'),
          headline: annHeadline.trim() || 'رسمياً: الإعلان عن أنمي جديد!',
          subDetails: annDetails.trim(),
          releaseDateText: annReleaseDate.trim(),
          studioName: annStudio.trim(),
          formatLabel: annFormat.trim(),
          sourceNote: annSource.trim(),
          ctaText: annCta.trim(),
          announcementLayout: annLayout,
          showAccentStrip: annShowAccentStrip,
          showDateChip: annShowDateChip,
          showStudioChip: annShowStudioChip,
          dateLabelText: annDateLabel.trim() || undefined,
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand,
        };
      }

      return null;
    },
    [
      customLogoUrl,
      socialHandle,
      templateTab,
      gemsAnimes,
      gemsTitle,
      gemsSubtitle,
      gemsBadge,
      gemsReasonNote,
      gemsShowGenreYear,
      showScore,
      activeSeasonLabelAr,
      activeSeasonLabelEn,
      style,
      tpsAnime,
      tpsBadge,
      tpsHeadline,
      tpsPoints,
      tpsVerdict,
      tpsShowMeta,
      annAnimeTitle,
      annEnglishTitle,
      annPosterUrl,
      annUrgencyMode,
      annBadge,
      annHeadline,
      annDetails,
      annReleaseDate,
      annStudio,
      annFormat,
      annSource,
      annCta,
      annLayout,
      annShowAccentStrip,
      annShowDateChip,
      annShowStudioChip,
      annDateLabel,
    ]
  );

  const renderForAspect = useCallback(
    async (targetAspect: SocialAspectPreset) => {
      if (isExtendedPostTab(templateTab)) {
        const extCfg = buildExtendedPostConfig(targetAspect);
        if (!extCfg) return null;
        return renderExtendedAnimePostCanvas(extCfg);
      }
      if (templateTab === 'day_schedule') {
        return renderDayScheduleCanvas({
          dayKey: selectedDay,
          items: groupedByDay[selectedDay] ?? [],
          seasonLabelAr: activeSeasonLabelAr,
          seasonLabelEn: activeSeasonLabelEn,
          format: mapAspectToScheduleFormat(targetAspect),
          layoutMode: dayLayoutMode,
          backgroundTheme: mapLegacyScheduleTheme(style.theme),
          studioTheme: style.theme,
          studioStyle: style,
          showTime: showAirDate,
          showCount: true,
          customLogoUrl,
          socialHandle,
          socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
        });
      }
      if (templateTab === 'anime_quote') {
        return renderAnimeQuoteCanvas({
          quoteText,
          characterName: quoteCharName,
          animeTitle: quoteAnimeTitle,
          episodeLabel: quoteEpisodeLabel,
          imageUrl: quoteImageUrl.trim() || null,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand: {
            customLogoUrl,
            socialHandle,
            socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
          },
        });
      }
      if (templateTab === 'episode_alert') {
        return renderEpisodeAlertCanvas({
          mode: epAlertMode,
          animeTitle: epAlertAnimeTitle || 'عنوان الأنمي',
          englishTitle: epAlertEnglishTitle,
          episodeNumber: epAlertNumber,
          headline: epAlertHeadline,
          previousDate: epAlertPrevDate,
          primaryDate: epAlertPrimaryDate,
          airTimeLabel: epAlertAirTime,
          noteText: epAlertNote,
          sourceText: epAlertSource,
          ctaText: epAlertCta,
          imageUrl: epAlertImageUrl.trim() || null,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand: {
            customLogoUrl,
            socialHandle,
            socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
          },
        });
      }
      if (templateTab === 'before_after_forecast') {
        return renderBeforeAfterForecastCanvas({
          mode: bafMode,
          badgeText: bafBadge,
          headline: bafHeadline,
          animeTitle: bafAnimeTitle,
          beforeLabel: bafBeforeLabel,
          afterLabel: bafAfterLabel,
          beforeText: bafBeforeText,
          afterText: bafAfterText,
          beforeImageUrl: bafBeforeImg.trim() || null,
          afterImageUrl: bafAfterImg.trim() || null,
          predictionPoints: bafPoints,
          ctaText: bafCta,
          aspect: targetAspect,
          theme: style.theme,
          style,
          brand: {
            customLogoUrl,
            socialHandle,
            socialPlatforms: ['Facebook', 'Instagram', 'Threads'],
          },
        });
      }
      const cfg = buildPostConfig(targetAspect);
      if (!cfg) return null;
      return renderAnimePostCanvas(cfg, {
        carouselSlideIndex: clampedCarouselSlide,
        layoutId: activeLayoutId,
        rankNumber,
        comparisonMode,
        comparisonPreset,
        compareAnime,
        compareLabelA,
        compareLabelB,
        alertLabel,
        episodeLabel,
        countdownText,
      });
    },
    [
      templateTab,
      buildExtendedPostConfig,
      selectedDay,
      groupedByDay,
      activeSeasonLabelAr,
      activeSeasonLabelEn,
      dayLayoutMode,
      style,
      showAirDate,
      customLogoUrl,
      socialHandle,
      buildPostConfig,
      clampedCarouselSlide,
      activeLayoutId,
      rankNumber,
      comparisonMode,
      comparisonPreset,
      compareAnime,
      compareLabelA,
      compareLabelB,
      alertLabel,
      episodeLabel,
      countdownText,
      quoteText,
      quoteCharName,
      quoteAnimeTitle,
      quoteEpisodeLabel,
      quoteImageUrl,
      epAlertMode,
      epAlertAnimeTitle,
      epAlertEnglishTitle,
      epAlertNumber,
      epAlertHeadline,
      epAlertPrevDate,
      epAlertPrimaryDate,
      epAlertAirTime,
      epAlertNote,
      epAlertSource,
      epAlertCta,
      epAlertImageUrl,
      bafMode,
      bafBadge,
      bafHeadline,
      bafAnimeTitle,
      bafBeforeLabel,
      bafAfterLabel,
      bafBeforeText,
      bafAfterText,
      bafBeforeImg,
      bafAfterImg,
      bafPoints,
      bafCta,
    ]
  );

  const handleGenerate = useCallback(async () => {
    setRendering(true);
    try {
      const res = await renderForAspect(aspect);
      if (res) {
        setPreviewUrl(res.dataUrl);
      }
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر توليد التصميم.');
    } finally {
      setRendering(false);
    }
  }, [aspect, renderForAspect, onToast]);

  useEffect(() => {
    if (!isStandaloneEditorialTab(templateTab) && (loadingSeason || items.length === 0)) return;
    const t = window.setTimeout(() => {
      void handleGenerate();
    }, 220);
    return () => window.clearTimeout(t);
  }, [templateTab, loadingSeason, items.length, handleGenerate]);

  const captionText = useMemo(() => {
    if (templateTab === 'anime_quote') {
      return [
        `« ${quoteText.trim()} »`,
        `— ${quoteCharName.trim()} (${quoteAnimeTitle.trim()}${quoteEpisodeLabel.trim() ? ` · ${quoteEpisodeLabel.trim()}` : ''})`,
        '',
        'هل تتفق مع هذا الاقتباس؟ شاركنا اقتباسك المفضل!',
        `${socialHandle} · #اقتباسات_أنمي`,
      ].join('\n');
    }
    if (templateTab === 'episode_alert') {
      return [
        epAlertMode === 'delay'
          ? `🚨 عاجل: تأجيل ${epAlertNumber} من أنمي ${epAlertAnimeTitle}`
          : `🔔 موعد نزول ${epAlertNumber} من أنمي ${epAlertAnimeTitle}`,
        epAlertHeadline,
        epAlertMode === 'delay'
          ? `الموعد السابق: ${epAlertPrevDate} ← الموعد الجديد: ${epAlertPrimaryDate}`
          : `موعد العرض: ${epAlertPrimaryDate} (${epAlertAirTime})`,
        epAlertNote,
        epAlertSource ? `المصدر: ${epAlertSource}` : '',
        '',
        epAlertCta,
        `${socialHandle}`,
      ]
        .filter(Boolean)
        .join('\n');
    }
    if (templateTab === 'before_after_forecast') {
      if (bafMode === 'forecast') {
        return [
          `🔮 ${bafHeadline} — ${bafAnimeTitle}`,
          '',
          ...bafPoints.map((p, i) => `${i + 1}. ${p}`).filter(Boolean),
          '',
          bafCta,
          `${socialHandle}`,
        ].join('\n');
      }
      return [
        `⚡ ${bafHeadline} — ${bafAnimeTitle}`,
        `${bafBeforeLabel}: ${bafBeforeText}`,
        `${bafAfterLabel}: ${bafAfterText}`,
        '',
        bafCta,
        `${socialHandle}`,
      ].join('\n');
    }
    if (isExtendedPostTab(templateTab)) {
      const extCfg = buildExtendedPostConfig(aspect);
      if (!extCfg) return '';
      return buildCaptionForExtendedPost(extCfg, socialHandle);
    }
    if (templateTab === 'day_schedule') {
      const dayItems = groupedByDay[selectedDay] ?? [];
      const lines = dayItems.slice(0, 12).map((a, idx) => `${idx + 1}. ${getDisplayTitle(a).primary}`);
      return [
        `📅 جدول أنميات يوم ${WEEKDAY_LABELS_AR[selectedDay]} (${activeSeasonLabelAr})`,
        '',
        ...lines,
        '',
        `تابعنا يوميًا: ${socialHandle}`,
        '#جدول_الأنمي #OtakuFlQma',
      ].join('\n');
    }
    const cfg = buildPostConfig(aspect);
    if (!cfg) return '';
    return buildSocialCaptionForPost(cfg, socialHandle);
  }, [
    templateTab,
    quoteText,
    quoteCharName,
    quoteAnimeTitle,
    quoteEpisodeLabel,
    epAlertMode,
    epAlertNumber,
    epAlertAnimeTitle,
    epAlertHeadline,
    epAlertPrevDate,
    epAlertPrimaryDate,
    epAlertAirTime,
    epAlertNote,
    epAlertSource,
    epAlertCta,
    bafMode,
    bafHeadline,
    bafAnimeTitle,
    bafPoints,
    bafBeforeLabel,
    bafBeforeText,
    bafAfterLabel,
    bafAfterText,
    bafCta,
    buildExtendedPostConfig,
    groupedByDay,
    selectedDay,
    activeSeasonLabelAr,
    socialHandle,
    buildPostConfig,
    aspect,
  ]);

  const handleDownloadCurrent = () => {
    if (!previewUrl) return;
    const layoutSuffix =
      templateTab === 'anime_announcement'
        ? `-${annLayout}`
        : activeLayoutId !== 'classic'
          ? `-${activeLayoutId}`
          : '';
    const suffix =
      templateTab === 'carousel_top' ? `-slide-${clampedCarouselSlide + 1}` : '';
    triggerPngDownload(previewUrl, `otakuflqma-${templateTab}${layoutSuffix}${suffix}-${aspect}.png`);
    onToast('success', 'تم تنزيل صورة البوست بجودة عالية.');
  };

  const handleShareNative = async () => {
    if (!previewUrl) return;
    setSharing(true);
    const filename = `otakuflqma-${templateTab}-${aspect}.png`;
    try {
      const [header, base64] = previewUrl.split(',');
      const mime = /data:([^;]+);/.exec(header || '')?.[1] || 'image/png';
      const bin = atob(base64 || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], filename, { type: mime });
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
        share?: (data: ShareData) => Promise<void>;
      };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({
          files: [file],
          title: 'OtakuFlQma Studio',
          text: captionText,
        });
        onToast('success', 'تم فتح قائمة المشاركة.');
      } else {
        triggerPngDownload(previewUrl, filename);
        onToast('success', 'المشاركة المباشرة غير مدعومة هنا — تم تنزيل الصورة.');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        triggerPngDownload(previewUrl, filename);
        onToast('error', 'تعذرت المشاركة — تم تنزيل الصورة بدلاً منها.');
      }
    } finally {
      setSharing(false);
    }
  };

  const handleBatchExportAllAspects = async () => {
    setBatchExporting(true);
    try {
      const entries: ZipEntryInput[] = [];
      const layoutSuffix =
        templateTab === 'anime_announcement'
          ? `-${annLayout}`
          : activeLayoutId !== 'classic'
            ? `-${activeLayoutId}`
            : '';
      const presets: SocialAspectPreset[] = ['portrait_4x5', 'story_9x16', 'square_1x1'];
      for (const p of presets) {
        const res = await renderForAspect(p);
        if (res) {
          entries.push({ name: `otakuflqma-${templateTab}${layoutSuffix}-${p}.png`, data: res.blob });
        }
      }
      if (captionText) {
        entries.push({ name: 'caption.txt', data: captionText });
      }
      if (entries.length === 0) return;

      const zipBlob = await createZipBlob(entries);
      triggerBlobDownload(zipBlob, `otakuflqma-${templateTab}${layoutSuffix}-all-sizes.zip`);
      onToast('success', 'تم تصدير المقاسات الثلاثة (4:5 + 9:16 + 1:1) والنص في ملف ZIP.');
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تصدير المقاسات الثلاثة.');
    } finally {
      setBatchExporting(false);
    }
  };

  const handleExportZipBundle = async () => {
    if (templateTab !== 'carousel_top') {
      await handleBatchExportAllAspects();
      return;
    }
    setBatchExporting(true);
    try {
      const entries: ZipEntryInput[] = [];
      const layoutSuffix = activeLayoutId !== 'classic' ? `-${activeLayoutId}` : '';
      const cfg = buildPostConfig(aspect);
      if (!cfg || cfg.kind !== 'carousel_top') return;
      const slides = await renderCarouselTopSlides(cfg);
      slides.forEach((s) => {
        entries.push({ name: s.filename, data: s.image.blob });
      });

      if (captionText) {
        entries.push({ name: 'caption.txt', data: captionText });
      }
      if (entries.length === 0) return;

      const zipBlob = await createZipBlob(entries);
      triggerBlobDownload(zipBlob, `otakuflqma-${templateTab}${layoutSuffix}-pack.zip`);
      onToast(
        'success',
        `تم تصدير حزمة الكاروسيل (${entries.length - (captionText ? 1 : 0)} شرائح + النص) في ملف ZIP.`
      );
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر إنشاء ملف ZIP.');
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

  const toggleListAnime = (animeId: number) => {
    if (templateTab === 'carousel_top') {
      setCarouselIds((prev) =>
        prev.includes(animeId) ? prev.filter((id) => id !== animeId) : [...prev, animeId].slice(0, carouselCount)
      );
      return;
    }
    setSelectedListIds((prev) =>
      prev.includes(animeId) ? prev.filter((id) => id !== animeId) : [...prev, animeId].slice(0, 12)
    );
  };

  const moveListAnime = (idx: number, dir: 'up' | 'down') => {
    const updater = (prev: number[]) => {
      const next = [...prev];
      const target = dir === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    };
    if (templateTab === 'carousel_top') setCarouselIds(updater);
    else setSelectedListIds(updater);
  };

  const toggleAnimeInTier = (animeId: number, targetRank: TierRankKey) => {
    setTierIdsByRank((prev) => {
      const next: Record<TierRankKey, number[]> = {
        S: prev.S.filter((id) => id !== animeId),
        A: prev.A.filter((id) => id !== animeId),
        B: prev.B.filter((id) => id !== animeId),
        C: prev.C.filter((id) => id !== animeId),
        D: prev.D.filter((id) => id !== animeId),
      };
      if (!prev[targetRank].includes(animeId)) {
        next[targetRank] = [...next[targetRank], animeId].slice(0, 10);
      }
      return next;
    });
  };

  const randomizeVersus = () => {
    if (items.length < 2) return;
    const poolSize = Math.min(items.length, 32);
    const i1 = Math.floor(Math.random() * poolSize);
    let i2 = Math.floor(Math.random() * poolSize);
    if (i2 === i1) i2 = (i1 + 1) % items.length;
    setVersusIdA(items[i1].id);
    setVersusIdB(items[i2].id);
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

  const { suggestedQueueTitle, queueAnimeTitles, compactConfigJson } = useMemo(() => {
    let title = 'بوست استوديو OtakuFlQma';
    let picked: AnimeItem[] = [];
    if (templateTab === 'spotlight' && spotlightAnime) {
      title = headlineOverride || getDisplayTitle(spotlightAnime).primary;
      picked = [spotlightAnime];
    } else if (templateTab === 'anime_announcement') {
      title = annHeadline.trim() || annAnimeTitle.trim() || 'خبر أنمي جديد';
    } else if (templateTab === 'anime_quote') {
      title = `اقتباس: ${quoteCharName.trim() || quoteAnimeTitle.trim() || 'أنمي'}`;
    } else if (templateTab === 'episode_alert') {
      title = `${epAlertMode === 'delay' ? 'تأجيل' : 'موعد'}: ${epAlertAnimeTitle.trim() || 'أنمي'} (${epAlertNumber})`;
    } else if (templateTab === 'before_after_forecast') {
      title = `${bafMode === 'forecast' ? 'توقعات' : 'قبل/بعد'}: ${bafAnimeTitle.trim() || bafHeadline.trim() || 'أنمي'}`;
    } else if (templateTab === 'hidden_gems') {
      title = gemsTitle;
      picked = gemsAnimes;
    } else if (templateTab === 'three_point_summary' && tpsAnime) {
      title = tpsHeadline || `ملخص 3 نقاط: ${getDisplayTitle(tpsAnime).primary}`;
      picked = [tpsAnime];
    } else if (templateTab === 'versus' && versusA && versusB) {
      title = `${getDisplayTitle(versusA).primary} ضد ${getDisplayTitle(versusB).primary}`;
      picked = [versusA, versusB];
    } else if (templateTab === 'tier_list') {
      title = tierTitle;
      picked = (['S', 'A', 'B'] as TierRankKey[]).flatMap((r) =>
        tierIdsByRank[r].map((id) => itemMap.get(id)).filter((x): x is AnimeItem => Boolean(x))
      );
    } else if (templateTab === 'carousel_top') {
      title = carouselTitle;
      picked = carouselAnimes;
    } else if (templateTab === 'weekly_overview') {
      title = weeklyTitle;
    } else if (templateTab === 'day_schedule') {
      title = `جدول يوم ${WEEKDAY_LABELS_AR[selectedDay]}`;
      picked = groupedByDay[selectedDay] ?? [];
    } else {
      title = listTitle;
      picked = listAnimes;
    }

    const safePosterUrl =
      annPosterUrl.trim() && !annPosterUrl.trim().startsWith('data:') && annPosterUrl.trim().length <= 400
        ? annPosterUrl.trim()
        : undefined;

    const safeNonData = (u: string) =>
      u.trim() && !u.trim().startsWith('data:') && u.trim().length <= 400 ? u.trim() : undefined;

    const configSummary =
      templateTab === 'anime_announcement'
        ? {
            version: 2,
            templateTab,
            announcementLayout: annLayout,
            urgencyMode: annUrgencyMode,
            hasCustomPoster: Boolean(annPosterUrl.trim()),
            posterUrl: safePosterUrl,
            animeTitle: annAnimeTitle.trim().slice(0, 120),
            englishTitle: annEnglishTitle.trim().slice(0, 120),
            badgeText: annBadge.trim().slice(0, 80),
            headline: annHeadline.trim().slice(0, 220),
            details: annDetails.trim().slice(0, 600),
            releaseDate: annReleaseDate.trim().slice(0, 100),
            studio: annStudio.trim().slice(0, 80),
            format: annFormat.trim().slice(0, 60),
            source: annSource.trim().slice(0, 120),
            cta: annCta.trim().slice(0, 160),
            dateLabel: annDateLabel.trim().slice(0, 80),
            showAccentStrip: annShowAccentStrip,
            showDateChip: annShowDateChip,
            showStudioChip: annShowStudioChip,
            aspect,
            seasonMode,
            seasonKey: seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey,
            style,
            socialHandle,
            theme: style.theme,
            fontPreset: style.fontPreset,
          }
        : templateTab === 'anime_quote'
          ? {
              version: 2,
              templateTab,
              quoteText: quoteText.trim().slice(0, 360),
              quoteCharName: quoteCharName.trim().slice(0, 100),
              quoteAnimeTitle: quoteAnimeTitle.trim().slice(0, 120),
              quoteEpisodeLabel: quoteEpisodeLabel.trim().slice(0, 60),
              quoteImageUrl: safeNonData(quoteImageUrl),
              aspect,
              seasonMode,
              seasonKey: seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey,
              style,
              socialHandle,
              theme: style.theme,
              fontPreset: style.fontPreset,
            }
          : templateTab === 'episode_alert'
            ? {
                version: 2,
                templateTab,
                epAlertMode,
                epAlertAnimeTitle: epAlertAnimeTitle.trim().slice(0, 120),
                epAlertEnglishTitle: epAlertEnglishTitle.trim().slice(0, 120),
                epAlertNumber: epAlertNumber.trim().slice(0, 60),
                epAlertHeadline: epAlertHeadline.trim().slice(0, 180),
                epAlertPrevDate: epAlertPrevDate.trim().slice(0, 80),
                epAlertPrimaryDate: epAlertPrimaryDate.trim().slice(0, 80),
                epAlertAirTime: epAlertAirTime.trim().slice(0, 80),
                epAlertNote: epAlertNote.trim().slice(0, 300),
                epAlertSource: epAlertSource.trim().slice(0, 120),
                epAlertCta: epAlertCta.trim().slice(0, 160),
                epAlertImageUrl: safeNonData(epAlertImageUrl),
                aspect,
                seasonMode,
                seasonKey: seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey,
                style,
                socialHandle,
                theme: style.theme,
                fontPreset: style.fontPreset,
              }
            : templateTab === 'before_after_forecast'
              ? {
                  version: 2,
                  templateTab,
                  bafMode,
                  bafBadge: bafBadge.trim().slice(0, 80),
                  bafHeadline: bafHeadline.trim().slice(0, 180),
                  bafAnimeTitle: bafAnimeTitle.trim().slice(0, 120),
                  bafBeforeLabel: bafBeforeLabel.trim().slice(0, 40),
                  bafAfterLabel: bafAfterLabel.trim().slice(0, 40),
                  bafBeforeText: bafBeforeText.trim().slice(0, 140),
                  bafAfterText: bafAfterText.trim().slice(0, 140),
                  bafBeforeImg: safeNonData(bafBeforeImg),
                  bafAfterImg: safeNonData(bafAfterImg),
                  bafPoints: bafPoints.map((p) => p.trim().slice(0, 160)),
                  bafCta: bafCta.trim().slice(0, 160),
                  aspect,
                  seasonMode,
                  seasonKey: seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey,
                  style,
                  socialHandle,
                  theme: style.theme,
                  fontPreset: style.fontPreset,
                }
              : {
                  templateTab,
                  layoutId: activeLayoutId,
                  aspect,
                  seasonMode,
                  seasonKey: seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey,
                  style,
                  socialHandle,
                  theme: style.theme,
                  fontPreset: style.fontPreset,
                  animeIds: picked.map((p) => p.id).slice(0, 16),
                };

    return {
      suggestedQueueTitle: title,
      queueAnimeTitles:
        templateTab === 'anime_announcement'
          ? annAnimeTitle.trim()
            ? [annAnimeTitle.trim().slice(0, 80)]
            : []
          : templateTab === 'anime_quote'
            ? quoteAnimeTitle.trim()
              ? [quoteAnimeTitle.trim().slice(0, 80)]
              : []
            : templateTab === 'episode_alert'
              ? epAlertAnimeTitle.trim()
                ? [epAlertAnimeTitle.trim().slice(0, 80)]
                : []
              : templateTab === 'before_after_forecast'
                ? bafAnimeTitle.trim()
                  ? [bafAnimeTitle.trim().slice(0, 80)]
                  : []
                : picked.slice(0, 10).map((a) => getDisplayTitle(a).primary),
      compactConfigJson: JSON.stringify(configSummary),
    };
  }, [
    templateTab,
    activeLayoutId,
    spotlightAnime,
    headlineOverride,
    annHeadline,
    annAnimeTitle,
    annEnglishTitle,
    annBadge,
    annDetails,
    annReleaseDate,
    annStudio,
    annFormat,
    annSource,
    annCta,
    annDateLabel,
    annShowAccentStrip,
    annShowDateChip,
    annShowStudioChip,
    annLayout,
    annUrgencyMode,
    annPosterUrl,
    gemsTitle,
    gemsAnimes,
    tpsAnime,
    tpsHeadline,
    versusA,
    versusB,
    tierTitle,
    tierIdsByRank,
    itemMap,
    carouselTitle,
    carouselAnimes,
    weeklyTitle,
    selectedDay,
    groupedByDay,
    listTitle,
    listAnimes,
    aspect,
    seasonMode,
    seasonKey,
    style,
    socialHandle,
    quoteText,
    quoteCharName,
    quoteAnimeTitle,
    quoteEpisodeLabel,
    quoteImageUrl,
    epAlertMode,
    epAlertAnimeTitle,
    epAlertEnglishTitle,
    epAlertNumber,
    epAlertHeadline,
    epAlertPrevDate,
    epAlertPrimaryDate,
    epAlertAirTime,
    epAlertNote,
    epAlertSource,
    epAlertCta,
    epAlertImageUrl,
    bafMode,
    bafBadge,
    bafHeadline,
    bafAnimeTitle,
    bafBeforeLabel,
    bafAfterLabel,
    bafBeforeText,
    bafAfterText,
    bafBeforeImg,
    bafAfterImg,
    bafPoints,
    bafCta,
  ]);

  const handleRestoreQueueItem = useCallback(
    (item: StudioQueueItemRecord) => {
      try {
        const parsed = JSON.parse(item.configJson || '{}') as Record<string, any>;
        if (parsed.aspect) setAspect(parsed.aspect as SocialAspectPreset);
        if (parsed.style && typeof parsed.style === 'object') {
          setStyle({ ...DEFAULT_STUDIO_STYLE, ...parsed.style });
        }
        if (typeof parsed.socialHandle === 'string') setSocialHandle(parsed.socialHandle);

        if (parsed.templateTab === 'anime_announcement') {
          setTemplateTab('anime_announcement');
          if (parsed.announcementLayout) setAnnLayout(parsed.announcementLayout as AnnouncementLayoutStyle);
          if (parsed.urgencyMode) setAnnUrgencyMode(parsed.urgencyMode as AnnouncementUrgencyMode);
          if (typeof parsed.posterUrl === 'string') setAnnPosterUrl(parsed.posterUrl);
          if (typeof parsed.animeTitle === 'string') setAnnAnimeTitle(parsed.animeTitle);
          if (typeof parsed.englishTitle === 'string') setAnnEnglishTitle(parsed.englishTitle);
          if (typeof parsed.badgeText === 'string') setAnnBadge(parsed.badgeText);
          if (typeof parsed.headline === 'string') setAnnHeadline(parsed.headline);
          if (typeof parsed.details === 'string') setAnnDetails(parsed.details);
          if (typeof parsed.releaseDate === 'string') setAnnReleaseDate(parsed.releaseDate);
          if (typeof parsed.studio === 'string') setAnnStudio(parsed.studio);
          if (typeof parsed.format === 'string') setAnnFormat(parsed.format);
          if (typeof parsed.source === 'string') setAnnSource(parsed.source);
          if (typeof parsed.cta === 'string') setAnnCta(parsed.cta);
          if (typeof parsed.dateLabel === 'string') setAnnDateLabel(parsed.dateLabel);
          if (typeof parsed.showAccentStrip === 'boolean') setAnnShowAccentStrip(parsed.showAccentStrip);
          if (typeof parsed.showDateChip === 'boolean') setAnnShowDateChip(parsed.showDateChip);
          if (typeof parsed.showStudioChip === 'boolean') setAnnShowStudioChip(parsed.showStudioChip);
          onToast('success', `تم فتح مسودة الخبر "${item.title}" للتعديل الكامل.`);
          return;
        }
        if (parsed.templateTab === 'anime_quote') {
          setTemplateTab('anime_quote');
          if (typeof parsed.quoteText === 'string') setQuoteText(parsed.quoteText);
          if (typeof parsed.quoteCharName === 'string') setQuoteCharName(parsed.quoteCharName);
          if (typeof parsed.quoteAnimeTitle === 'string') setQuoteAnimeTitle(parsed.quoteAnimeTitle);
          if (typeof parsed.quoteEpisodeLabel === 'string') setQuoteEpisodeLabel(parsed.quoteEpisodeLabel);
          if (typeof parsed.quoteImageUrl === 'string') setQuoteImageUrl(parsed.quoteImageUrl);
          onToast('success', `تم فتح مسودة الاقتباس "${item.title}" للتعديل.`);
          return;
        }
        if (parsed.templateTab === 'episode_alert') {
          setTemplateTab('episode_alert');
          if (parsed.epAlertMode === 'release' || parsed.epAlertMode === 'delay') setEpAlertMode(parsed.epAlertMode);
          if (typeof parsed.epAlertAnimeTitle === 'string') setEpAlertAnimeTitle(parsed.epAlertAnimeTitle);
          if (typeof parsed.epAlertEnglishTitle === 'string') setEpAlertEnglishTitle(parsed.epAlertEnglishTitle);
          if (typeof parsed.epAlertNumber === 'string') setEpAlertNumber(parsed.epAlertNumber);
          if (typeof parsed.epAlertHeadline === 'string') setEpAlertHeadline(parsed.epAlertHeadline);
          if (typeof parsed.epAlertPrevDate === 'string') setEpAlertPrevDate(parsed.epAlertPrevDate);
          if (typeof parsed.epAlertPrimaryDate === 'string') setEpAlertPrimaryDate(parsed.epAlertPrimaryDate);
          if (typeof parsed.epAlertAirTime === 'string') setEpAlertAirTime(parsed.epAlertAirTime);
          if (typeof parsed.epAlertNote === 'string') setEpAlertNote(parsed.epAlertNote);
          if (typeof parsed.epAlertSource === 'string') setEpAlertSource(parsed.epAlertSource);
          if (typeof parsed.epAlertCta === 'string') setEpAlertCta(parsed.epAlertCta);
          if (typeof parsed.epAlertImageUrl === 'string') setEpAlertImageUrl(parsed.epAlertImageUrl);
          onToast('success', `تم فتح مسودة التنبيه "${item.title}" للتعديل.`);
          return;
        }
        if (parsed.templateTab === 'before_after_forecast') {
          setTemplateTab('before_after_forecast');
          if (parsed.bafMode === 'before_after' || parsed.bafMode === 'forecast') setBafMode(parsed.bafMode);
          if (typeof parsed.bafBadge === 'string') setBafBadge(parsed.bafBadge);
          if (typeof parsed.bafHeadline === 'string') setBafHeadline(parsed.bafHeadline);
          if (typeof parsed.bafAnimeTitle === 'string') setBafAnimeTitle(parsed.bafAnimeTitle);
          if (typeof parsed.bafBeforeLabel === 'string') setBafBeforeLabel(parsed.bafBeforeLabel);
          if (typeof parsed.bafAfterLabel === 'string') setBafAfterLabel(parsed.bafAfterLabel);
          if (typeof parsed.bafBeforeText === 'string') setBafBeforeText(parsed.bafBeforeText);
          if (typeof parsed.bafAfterText === 'string') setBafAfterText(parsed.bafAfterText);
          if (typeof parsed.bafBeforeImg === 'string') setBafBeforeImg(parsed.bafBeforeImg);
          if (typeof parsed.bafAfterImg === 'string') setBafAfterImg(parsed.bafAfterImg);
          if (Array.isArray(parsed.bafPoints) && parsed.bafPoints.length >= 3) {
            setBafPoints([String(parsed.bafPoints[0]), String(parsed.bafPoints[1]), String(parsed.bafPoints[2])]);
          }
          if (typeof parsed.bafCta === 'string') setBafCta(parsed.bafCta);
          onToast('success', `تم فتح مسودة "${item.title}" للتعديل.`);
          return;
        }

        if (parsed.templateTab) {
          setTemplateTab(parsed.templateTab as StudioTemplateTab);
        }
        if (parsed.layoutId) setLayoutId(parsed.layoutId as AnimePostLayoutId);
        if (typeof parsed.kickerBadge === 'string') setKickerBadge(parsed.kickerBadge);
        if (typeof parsed.headlineOverride === 'string') setHeadlineOverride(parsed.headlineOverride);
        if (typeof parsed.synopsisOverride === 'string') setSynopsisOverride(parsed.synopsisOverride);
        if (typeof parsed.ctaText === 'string') setCtaText(parsed.ctaText);
        if (typeof parsed.tpsBadge === 'string') setTpsBadge(parsed.tpsBadge);
        if (typeof parsed.tpsHeadline === 'string') setTpsHeadline(parsed.tpsHeadline);
        if (Array.isArray(parsed.tpsPoints) && parsed.tpsPoints.length >= 3) {
          setTpsPoints([
            String(parsed.tpsPoints[0]),
            String(parsed.tpsPoints[1]),
            String(parsed.tpsPoints[2]),
          ]);
        }
        if (typeof parsed.tpsVerdict === 'string') setTpsVerdict(parsed.tpsVerdict);
        if (typeof parsed.versusBadge === 'string') setVersusBadge(parsed.versusBadge);
        if (typeof parsed.versusPrompt === 'string') setVersusPrompt(parsed.versusPrompt);
        if (Array.isArray(parsed.animeIds) && parsed.animeIds.length > 0) {
          const ids = parsed.animeIds.map(Number).filter(Number.isFinite);
          if (parsed.templateTab === 'spotlight') setSpotlightId(ids[0]);
          else if (parsed.templateTab === 'versus' && ids.length >= 2) {
            setVersusIdA(ids[0]);
            setVersusIdB(ids[1]);
          } else if (parsed.templateTab === 'carousel_top') setCarouselIds(ids);
          else if (parsed.templateTab === 'hidden_gems') setGemsIds(ids);
          else if (parsed.templateTab === 'three_point_summary') setTpsAnimeId(ids[0]);
          else setSelectedListIds(ids);
        }
        onToast('success', `تم استرجاع المسودة "${item.title}".`);
      } catch {
        onToast('error', 'تعذر قراءة بيانات المسودة.');
      }
    },
    [onToast]
  );

  const lastPendingDraftNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!pendingDraft || !pendingDraft.configJson) return;
    if (lastPendingDraftNonceRef.current === pendingDraft.nonce) return;
    lastPendingDraftNonceRef.current = pendingDraft.nonce;
    const nowIso = new Date().toISOString();
    handleRestoreQueueItem({
      itemId: `ai_draft_${pendingDraft.nonce}`,
      title: 'مسودة الصفحة الرئيسية الذكية',
      studioKind: 'post',
      templateKind: 'ai_home',
      seasonKey,
      aspect: 'portrait_4x5',
      status: 'draft',
      scheduledDate: null,
      caption: '',
      animeTitles: [],
      configJson: pendingDraft.configJson,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }, [pendingDraft, handleRestoreQueueItem, seasonKey]);

  const activeListSelection = templateTab === 'carousel_top' ? carouselAnimes : listAnimes;
  const activeListIds = templateTab === 'carousel_top' ? carouselIds : selectedListIds;

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6 pb-4 md:pb-0">
      {/* Studio Header & Template Switcher */}
      <div className="flex flex-col gap-3 sm:gap-4 border-b border-[#101318]/10 pb-3.5 sm:pb-5 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#101318] dark:text-white">
              صانع بوستات الأنمي الاحترافية
            </h1>
            <p className="mt-1 hidden text-xs text-[#4B5563] sm:block dark:text-[#BEBBB5]">
              ثيمات متعددة، خطوط عربية مخصصة، تير ليست، كاروسيل توب 5/10 مع تصدير ZIP وحفظ القوالب والطابور.
            </p>
          </div>

          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
            {/* Single-Season vs All-Seasons Toggle */}
            <div className="inline-flex items-center rounded-lg border border-[#101318]/15 bg-[#EBEEF3] p-0.5 dark:border-white/15 dark:bg-[#181B22]">
              <button
                type="button"
                onClick={() => setSeasonMode('single')}
                className={`min-h-[38px] sm:min-h-0 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  seasonMode === 'single'
                    ? 'bg-white text-[#101318] shadow-sm dark:bg-[#E60066] dark:text-white'
                    : 'text-[#4B5563] dark:text-[#BEBBB5]'
                }`}
              >
                موسم محدد
              </button>
              <button
                type="button"
                onClick={() => setSeasonMode('all')}
                className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  seasonMode === 'all'
                    ? 'bg-white text-[#101318] shadow-sm dark:bg-[#E60066] dark:text-white'
                    : 'text-[#4B5563] dark:text-[#BEBBB5]'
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
                aria-label="اختيار الموسم"
                className="min-h-[40px] sm:min-h-0 flex-1 sm:flex-initial rounded-lg border border-[#101318]/15 bg-white px-3 py-2 text-xs font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
              >
                {seasons.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.labelAr} ({s.labelEn})
                  </option>
                ))}
              </select>
            )}

            <span className="font-mono-nums inline-flex min-h-[38px] sm:min-h-0 items-center rounded-lg border border-[#101318]/12 bg-white px-2.5 py-1.5 sm:py-2 text-[11px] font-bold text-[#4B5563] dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]">
              {items.length} أنمي
            </span>
          </div>
        </div>

        {/* Template Mode Tabs */}
        <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto overscroll-x-contain rounded-xl bg-[#EBEEF3] p-1.5 md:flex-wrap dark:bg-[#181B22]">
          {TEMPLATE_TABS.map(({ id, label, Icon }) => {
            const active = templateTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTemplateTab(id)}
                className={`inline-flex min-h-[44px] md:min-h-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#E60066] text-white shadow-sm'
                    : 'text-[#434956] hover:bg-white/70 hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:bg-white/[0.06] dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Studio Grid */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-12 items-start">
        {/* Controls Column */}
        <div
          className={
            focusMode
              ? 'hidden'
              : 'order-2 xl:order-1 xl:col-span-5 min-w-0 space-y-5 rounded-2xl border border-[#101318]/10 bg-white p-3.5 sm:p-5 dark:border-white/10 dark:bg-[#181B22]'
          }
        >
          <StudioStyleControls
            aspect={aspect}
            onAspectChange={setAspect}
            style={style}
            onStyleChange={setStyle}
            socialHandle={socialHandle}
            onSocialHandleChange={setSocialHandle}
            onError={(msg) => onToast('error', msg)}
            layoutId={activeLayoutId}
            onLayoutChange={setLayoutId}
            layoutOptions={availableLayoutOptions}
            canUndo={styleHistory.canUndo}
            canRedo={styleHistory.canRedo}
            onUndo={styleHistory.undo}
            onRedo={styleHistory.redo}
            contentSlot={
              <div className="space-y-4">
                {/* Per-Template Contextual Smart Random Fill / Live Source Fetch */}
                <div className="rounded-xl border border-[#D4AF37]/45 bg-gradient-to-l from-[#D4AF37]/12 via-[#E60066]/8 to-transparent p-3 dark:from-[#D4AF37]/15 dark:via-[#E60066]/10">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-extrabold text-[#101318] dark:text-white flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
                        <span>ملء عشوائي / جلب ذكي للقالب</span>
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">
                        {smartFillActionMeta.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSmartFillTemplate()}
                      disabled={smartFillLoading}
                      className="inline-flex min-h-[42px] sm:min-h-[38px] w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#101318] px-3 py-2 text-[11px] font-extrabold text-[#F2D27A] shadow-sm transition hover:bg-[#1E2430] disabled:opacity-60 dark:bg-[#D4AF37] dark:text-[#101318] dark:hover:bg-[#E7C658]"
                    >
                      {smartFillLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      <span>{smartFillLoading ? 'جارٍ الجلب والتعبئة...' : smartFillActionMeta.label}</span>
                    </button>
                  </div>
                </div>
          {/* Template-Specific Controls */}
          {templateTab === 'spotlight' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#101318] dark:text-white">
                  اختر الأنمي {seasonMode === 'all' ? '(بحث عبر كل المواسم)' : ''}
                </label>
                <div className="relative mb-2">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#646B7A]" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="ابحث بالعربي أو الإنجليزي أو الاستوديو..."
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] pr-8 pl-3 py-2 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
                <select
                  value={spotlightAnime?.id ?? ''}
                  onChange={(e) => {
                    setSpotlightId(Number(e.target.value));
                    setHeadlineOverride('');
                    setSynopsisOverride('');
                  }}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                >
                  {filteredSearchItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {formatItemOptionLabel(item)}
                    </option>
                  ))}
                </select>
              </div>

              {activeLayoutId === 'ranked_comparison' && (
                <div className="space-y-3 rounded-xl border border-[#D4AF37]/35 bg-[#D4AF37]/8 p-3.5 dark:bg-[#D4AF37]/10">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setComparisonMode(false)}
                      className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                        !comparisonMode
                          ? 'border-[#E60066] bg-[#E60066] text-white'
                          : 'border-[#101318]/12 bg-white text-[#434956] dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                      }`}
                    >
                      رقم ترتيب
                    </button>
                    <button
                      type="button"
                      onClick={() => setComparisonMode(true)}
                      className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                        comparisonMode
                          ? 'border-[#E60066] bg-[#E60066] text-white'
                          : 'border-[#101318]/12 bg-white text-[#434956] dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                      }`}
                    >
                      مقارنة (قبل/بعد أو ضد)
                    </button>
                  </div>

                  {!comparisonMode ? (
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                        رقم الترتيب (#)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={rankNumber}
                        onChange={(e) => setRankNumber(Math.max(1, Math.min(999, Number(e.target.value) || 1)))}
                        className="w-full rounded-lg border border-[#101318]/15 bg-white px-3 py-2 font-mono-nums text-xs font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-3 gap-1.5">
                        {COMPARISON_PRESET_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setComparisonPreset(opt.id)}
                            className={`min-h-[40px] sm:min-h-0 rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                              comparisonPreset === opt.id
                                ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#9A721E] dark:text-[#F2D27A]'
                                : 'border-[#101318]/12 bg-white text-[#434956] dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {comparisonPreset === 'anime_vs_anime' && (
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                            الأنمي المقارن (الثاني)
                          </label>
                          <select
                            value={compareAnime?.id ?? ''}
                            onChange={(e) => setCompareAnimeId(Number(e.target.value))}
                            className="w-full rounded-lg border border-[#101318]/15 bg-white px-3 py-2 text-xs font-semibold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          >
                            {items.slice(0, 120).map((item) => (
                              <option key={item.id} value={item.id}>
                                {formatItemOptionLabel(item)}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                            تسمية الطرف الأول
                          </label>
                          <input
                            type="text"
                            value={compareLabelA}
                            onChange={(e) => setCompareLabelA(e.target.value)}
                            placeholder={comparisonPreset === 'before_after' ? 'قبل' : comparisonPreset === 'season_vs_season' ? 'الموسم 1' : 'الطرف A'}
                            className="w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 py-1.5 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                            تسمية الطرف الثاني
                          </label>
                          <input
                            type="text"
                            value={compareLabelB}
                            onChange={(e) => setCompareLabelB(e.target.value)}
                            placeholder={comparisonPreset === 'before_after' ? 'بعد' : comparisonPreset === 'season_vs_season' ? 'الموسم 2' : 'الطرف B'}
                            className="w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 py-1.5 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeLayoutId === 'release_alert' && (
                <div className="space-y-2.5 rounded-xl border border-[#E60066]/30 bg-[#E60066]/5 p-3.5 dark:bg-[#E60066]/10">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                      عنوان الشريط العلوي
                    </label>
                    <input
                      type="text"
                      value={alertLabel}
                      onChange={(e) => setAlertLabel(e.target.value)}
                      placeholder="تنبيه حلقة جديدة · موعد العرض"
                      className="w-full rounded-lg border border-[#101318]/15 bg-white px-3 py-1.5 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                        رقم الحلقة / وصف البث
                      </label>
                      <input
                        type="text"
                        value={episodeLabel}
                        onChange={(e) => setEpisodeLabel(e.target.value)}
                        placeholder="الحلقة القادمة"
                        className="w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 py-1.5 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
                        العد التنازلي / اليوم
                      </label>
                      <input
                        type="text"
                        value={countdownText}
                        onChange={(e) => setCountdownText(e.target.value)}
                        placeholder="تلقائي من موعد البث"
                        className="w-full rounded-lg border border-[#101318]/15 bg-white px-2.5 py-1.5 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#101318] dark:text-white">
                  شارة التصنيف العليا
                </label>
                <input
                  type="text"
                  value={kickerBadge}
                  onChange={(e) => setKickerBadge(e.target.value)}
                  className="mb-2 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
                <div className="flex flex-wrap gap-1.5">
                  {KICKER_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setKickerBadge(preset)}
                      className="min-h-[38px] sm:min-h-0 rounded-md border border-[#101318]/12 bg-[#F6F7F9] px-2.5 sm:px-2 py-1.5 sm:py-1 text-[11px] font-semibold text-[#434956] hover:border-[#E60066] dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-[#101318] dark:text-white">
                  عنوان مخصص (اختياري)
                </label>
                <input
                  type="text"
                  value={headlineOverride}
                  onChange={(e) => setHeadlineOverride(e.target.value)}
                  placeholder={spotlightAnime ? getDisplayTitle(spotlightAnime).primary : ''}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-[#101318] dark:text-white">
                  نبذة القصة على البوست (اختياري)
                </label>
                <textarea
                  rows={3}
                  value={synopsisOverride}
                  onChange={(e) => setSynopsisOverride(e.target.value)}
                  placeholder={spotlightAnime?.arabicSynopsis || 'تستخدم النبذة العربية التلقائية عند الترك فارغًا...'}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-[#101318] dark:text-white">
                  عبارة التفاعل السفلية
                </label>
                <input
                  type="text"
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs font-semibold text-[#101318] dark:text-white">
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showScore} onChange={(e) => setShowScore(e.target.checked)} />
                  <span>عرض التقييم</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showAirDate} onChange={(e) => setShowAirDate(e.target.checked)} />
                  <span>موعد العرض</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showSynopsis} onChange={(e) => setShowSynopsis(e.target.checked)} />
                  <span>نبذة القصة</span>
                </label>
              </div>
            </div>
          )}

          {/* Template-Specific Controls */}
          {templateTab === 'hidden_gems' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#101318] dark:text-white">
                  أعمال الجواهر المخفية ({gemsAnimes.length}/4)
                </label>
                <button
                  type="button"
                  onClick={() => setGemsIds(pickHiddenGemsFromCatalog(items, 4).map((i) => i.id))}
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1.5 sm:py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>اختيار ذكي تلقائي</span>
                </button>
              </div>

              <div className="space-y-2">
                {[0, 1, 2, 3].map((slot) => (
                  <select
                    key={slot}
                    value={gemsIds[slot] ?? ''}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setGemsIds((prev) => {
                        const next = [...prev];
                        if (!val) {
                          next.splice(slot, 1);
                        } else {
                          next[slot] = val;
                        }
                        return next.slice(0, 4);
                      });
                    }}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
                  >
                    <option value="">-- بدون (#{slot + 1}) --</option>
                    {items.slice(0, 120).map((it) => (
                      <option key={it.id} value={it.id}>
                        {formatItemOptionLabel(it)}
                      </option>
                    ))}
                  </select>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                <input
                  type="text"
                  value={gemsTitle}
                  onChange={(e) => setGemsTitle(e.target.value)}
                  placeholder="العنوان الرئيسي"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
                <input
                  type="text"
                  value={gemsSubtitle}
                  onChange={(e) => setGemsSubtitle(e.target.value)}
                  placeholder="عنوان فرعي (اختياري)"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
                <input
                  type="text"
                  value={gemsBadge}
                  onChange={(e) => setGemsBadge(e.target.value)}
                  placeholder="نص الشارة العليا"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
                <input
                  type="text"
                  value={gemsReasonNote}
                  onChange={(e) => setGemsReasonNote(e.target.value)}
                  placeholder="ملاحظة سفلية لماذا هذه الأعمال مميزة"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              <div className="flex flex-wrap gap-4 text-xs font-semibold">
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showScore} onChange={(e) => setShowScore(e.target.checked)} />
                  <span>عرض التقييم</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={gemsShowGenreYear} onChange={(e) => setGemsShowGenreYear(e.target.checked)} />
                  <span>التصنيف والسنة</span>
                </label>
              </div>
            </div>
          )}

          {templateTab === 'three_point_summary' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#101318] dark:text-white">
                  اختر الأنمي لتلخيصه
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (tpsAnime) setTpsPoints(buildAutoThreePointsForAnime(tpsAnime));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>توليد 3 نقاط تلقائيًا</span>
                </button>
              </div>

              <select
                value={tpsAnime?.id ?? ''}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setTpsAnimeId(id);
                  setTpsHeadline('');
                  const found = itemMap.get(id);
                  if (found) setTpsPoints(buildAutoThreePointsForAnime(found));
                }}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
              >
                {items.slice(0, 120).map((it) => (
                  <option key={it.id} value={it.id}>
                    {formatItemOptionLabel(it)}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  value={tpsBadge}
                  onChange={(e) => setTpsBadge(e.target.value)}
                  placeholder="الشارة (مثل: ملخص سريع · 3 نقاط)"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
                <input
                  type="text"
                  value={tpsHeadline}
                  onChange={(e) => setTpsHeadline(e.target.value)}
                  placeholder="عنوان بديل (اختياري)"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              <div className="space-y-2">
                {([0, 1, 2] as const).map((idx) => (
                  <div key={idx}>
                    <label className="mb-1 block text-[11px] font-bold">
                      النقطة {idx + 1} (0{idx + 1})
                    </label>
                    <textarea
                      rows={2}
                      value={tpsPoints[idx]}
                      onChange={(e) =>
                        setTpsPoints((prev) => {
                          const next: [string, string, string] = [...prev] as [string, string, string];
                          next[idx] = e.target.value;
                          return next;
                        })
                      }
                      className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                    />
                  </div>
                ))}
              </div>

              <input
                type="text"
                value={tpsVerdict}
                onChange={(e) => setTpsVerdict(e.target.value)}
                placeholder="الخلاصة النهائية / الدعوة للتفاعل"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
              />

              <div className="flex flex-wrap gap-4 text-xs font-semibold">
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showScore} onChange={(e) => setShowScore(e.target.checked)} />
                  <span>عرض التقييم</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={tpsShowMeta} onChange={(e) => setTpsShowMeta(e.target.checked)} />
                  <span>بيانات الأنمي (النوع/الحلقات)</span>
                </label>
              </div>
            </div>
          )}

          {(templateTab === 'ranked_list' || templateTab === 'grid_picks' || templateTab === 'carousel_top') && (
            <div className="space-y-4">
              {templateTab === 'carousel_top' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/35 bg-[#D4AF37]/10 p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold">عدد المراكز:</span>
                    {([5, 10] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => {
                          setCarouselCount(cnt);
                          setCarouselTitle(`أفضل ${cnt} أنميات في ${activeSeasonLabelAr}`);
                          setCarouselSlideIdx(0);
                          setCarouselIds((prev) =>
                            prev.length < cnt
                              ? [...prev, ...items.map((i) => i.id).filter((id) => !prev.includes(id))].slice(0, cnt)
                              : prev.slice(0, cnt)
                          );
                        }}
                        className={`rounded-lg px-3 py-1 text-xs font-bold font-mono-nums ${
                          carouselCount === cnt
                            ? 'bg-[#E60066] text-white'
                            : 'bg-white text-[#101318] dark:bg-[#181B22] dark:text-white'
                        }`}
                      >
                        Top {cnt}
                      </button>
                    ))}
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={countdownOrder}
                      onChange={(e) => setCountdownOrder(e.target.checked)}
                    />
                    <span>عد تنازلي للـ #1</span>
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#101318] dark:text-white">
                    {templateTab === 'carousel_top' ? 'عنوان شريحة الغلاف' : 'عنوان القائمة'}
                  </label>
                  <input
                    type="text"
                    value={templateTab === 'carousel_top' ? carouselTitle : listTitle}
                    onChange={(e) =>
                      templateTab === 'carousel_top'
                        ? setCarouselTitle(e.target.value)
                        : setListTitle(e.target.value)
                    }
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#101318] dark:text-white">
                    عنوان فرعي (اختياري)
                  </label>
                  <input
                    type="text"
                    value={templateTab === 'carousel_top' ? carouselSubtitle : listSubtitle}
                    onChange={(e) =>
                      templateTab === 'carousel_top'
                        ? setCarouselSubtitle(e.target.value)
                        : setListSubtitle(e.target.value)
                    }
                    placeholder={activeSeasonLabelAr}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const limit = templateTab === 'carousel_top' ? carouselCount : 6;
                    const picked = items.slice(0, limit).map((i) => i.id);
                    if (templateTab === 'carousel_top') setCarouselIds(picked);
                    else setSelectedListIds(picked);
                  }}
                  className="min-h-[38px] sm:min-h-0 rounded-lg border border-[#101318]/15 px-3 sm:px-2.5 py-1.5 text-[11px] font-bold hover:border-[#E60066] dark:border-white/15"
                >
                  الأشهر ({templateTab === 'carousel_top' ? carouselCount : 6})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const limit = templateTab === 'carousel_top' ? carouselCount : 8;
                    const picked = [...items]
                      .sort((a, b) => (b.score || 0) - (a.score || 0))
                      .slice(0, limit)
                      .map((i) => i.id);
                    if (templateTab === 'carousel_top') setCarouselIds(picked);
                    else setSelectedListIds(picked);
                  }}
                  className="min-h-[38px] sm:min-h-0 rounded-lg border border-[#101318]/15 px-3 sm:px-2.5 py-1.5 text-[11px] font-bold hover:border-[#E60066] dark:border-white/15"
                >
                  الأعلى تقييمًا ({templateTab === 'carousel_top' ? carouselCount : 8})
                </button>
                {templateTab !== 'carousel_top' ? (
                  <label className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 text-xs font-semibold mr-auto">
                    <input type="checkbox" checked={showNumbers} onChange={(e) => setShowNumbers(e.target.checked)} />
                    <span>ترقيم العناصر</span>
                  </label>
                ) : (
                  <label className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 text-xs font-semibold mr-auto">
                    <input type="checkbox" checked={showSynopsis} onChange={(e) => setShowSynopsis(e.target.checked)} />
                    <span>نبذة في الشرائح</span>
                  </label>
                )}
              </div>

              <div className="space-y-1.5 max-h-52 overflow-y-auto rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-2.5 dark:border-white/10 dark:bg-[#101318]">
                <p className="text-[11px] font-bold text-[#646B7A] dark:text-[#9297A2]">
                  {templateTab === 'carousel_top'
                    ? `ترتيب المراكز #1 إلى #${carouselCount} (${activeListSelection.length}/${carouselCount})`
                    : `العناصر المختارة (${activeListSelection.length}/12)`}
                </p>
                {activeListSelection.map((a, idx) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs dark:bg-[#181B22]"
                  >
                    <span className="font-mono-nums font-bold text-[#E60066] w-6">
                      {templateTab === 'carousel_top' ? `#${idx + 1}` : `${idx + 1}.`}
                    </span>
                    <span className="flex-1 truncate font-semibold">{formatItemOptionLabel(a)}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button type="button" onClick={() => moveListAnime(idx, 'up')} aria-label="تحريك لأعلى" className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md p-1 opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5">
                        <ArrowUp className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      </button>
                      <button type="button" onClick={() => moveListAnime(idx, 'down')} aria-label="تحريك لأسفل" className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md p-1 opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5">
                        <ArrowDown className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      </button>
                      <button type="button" onClick={() => toggleListAnime(a.id)} aria-label="إزالة" className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md p-1 text-rose-500 hover:bg-rose-500/10">
                        <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="ابحث لإضافة أنمي..."
                  className="mb-2 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318]"
                />
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {filteredSearchItems.slice(0, 12).map((item) => {
                    const picked = activeListIds.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleListAnime(item.id)}
                        className={`flex min-h-[42px] sm:min-h-0 w-full items-center justify-between rounded-lg px-2.5 py-2 sm:py-1.5 text-right text-xs transition-colors ${
                          picked
                            ? 'bg-[#E60066]/10 font-bold text-[#C80058] dark:text-[#FF8AB5]'
                            : 'hover:bg-[#F6F7F9] dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <span className="truncate">{formatItemOptionLabel(item)}</span>
                        {picked ? <Check className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" /> : <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0 opacity-60" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {templateTab === 'tier_list' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold">إعداد لوحة Tier List (S / A / B / C)</span>
                <button
                  type="button"
                  onClick={() => autoDistributeTiers(items)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>توزيع ذكي حسب التقييم</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  value={tierTitle}
                  onChange={(e) => setTierTitle(e.target.value)}
                  placeholder="عنوان التير ليست"
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
                <input
                  type="text"
                  value={tierSubtitle}
                  onChange={(e) => setTierSubtitle(e.target.value)}
                  placeholder={`${activeSeasonLabelAr} · ما رأيك في هذا الترتيب؟`}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-semibold">
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={tierShowTitles} onChange={(e) => setTierShowTitles(e.target.checked)} />
                  <span>عرض أسماء الأنمي</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-0 items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={tierIncludeD} onChange={(e) => setTierIncludeD(e.target.checked)} />
                  <span>إضافة صف D</span>
                </label>
              </div>

              {/* Active Target Rank Selector + Current Tiers */}
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {(tierIncludeD ? TIER_DEFAULTS : TIER_DEFAULTS.slice(0, 4)).map((row) => {
                  const assigned = (tierIdsByRank[row.rank] ?? [])
                    .map((id) => itemMap.get(id))
                    .filter((x): x is AnimeItem => Boolean(x));
                  const isTarget = activeTierTarget === row.rank;
                  return (
                    <div
                      key={row.rank}
                      onClick={() => setActiveTierTarget(row.rank)}
                      className={`cursor-pointer rounded-xl border p-2.5 transition-colors ${
                        isTarget
                          ? 'border-[#E60066] bg-[#E60066]/5'
                          : 'border-[#101318]/12 bg-[#F6F7F9] dark:border-white/12 dark:bg-[#101318]'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md font-mono-nums text-xs font-black text-white"
                            style={{ backgroundColor: row.colorHex }}
                          >
                            {row.rank}
                          </span>
                          <span className="text-xs font-bold">{row.label}</span>
                        </div>
                        <span className="font-mono-nums text-[10px] text-[#646B7A]">
                          {isTarget ? 'نشط للإضافة · ' : ''}({assigned.length})
                        </span>
                      </div>

                      {assigned.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                          {assigned.map((anime) => (
                            <span
                              key={anime.id}
                              className="inline-flex items-center gap-1 rounded-md border border-[#101318]/12 bg-white pr-2 pl-1 py-1 sm:px-2 sm:py-0.5 text-[11px] font-semibold dark:border-white/12 dark:bg-[#181B22]"
                            >
                              <span className="max-w-[130px] truncate">{getDisplayTitle(anime).primary}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleAnimeInTier(anime.id, row.rank);
                                }}
                                aria-label={`إزالة ${getDisplayTitle(anime).primary}`}
                                className="inline-flex h-6 w-6 sm:h-auto sm:w-auto items-center justify-center rounded text-rose-500 hover:text-rose-600"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={`ابحث لإضافة أو نقل إلى صف ${activeTierTarget}...`}
                  className="mb-2 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318]"
                />
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {filteredSearchItems.slice(0, 12).map((item) => {
                    const currentRank = (['S', 'A', 'B', 'C', 'D'] as TierRankKey[]).find((r) =>
                      tierIdsByRank[r].includes(item.id)
                    );
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleAnimeInTier(item.id, activeTierTarget)}
                        className="flex min-h-[42px] sm:min-h-0 w-full items-center justify-between rounded-lg px-2.5 py-2 sm:py-1.5 text-right text-xs hover:bg-[#F6F7F9] dark:hover:bg-white/[0.04]"
                      >
                        <span className="truncate">{formatItemOptionLabel(item)}</span>
                        <span className="font-mono-nums text-[10px] font-bold text-[#E60066] shrink-0">
                          {currentRank ? `في ${currentRank}` : `+ ${activeTierTarget}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {templateTab === 'versus' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#101318] dark:text-white">أطراف المواجهة</span>
                <button
                  type="button"
                  onClick={randomizeVersus}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/45 px-2.5 py-1 text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/10 dark:text-[#F2D27A]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>مواجهة عشوائية</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#E60066]">الأنمي الأول (A)</label>
                  <select
                    value={versusA?.id ?? ''}
                    onChange={(e) => setVersusIdA(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
                  >
                    {items.slice(0, 120).map((item) => (
                      <option key={item.id} value={item.id}>
                        {formatItemOptionLabel(item)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#D4AF37]">الأنمي الثاني (B)</label>
                  <select
                    value={versusB?.id ?? ''}
                    onChange={(e) => setVersusIdB(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold dark:border-white/15 dark:bg-[#101318]"
                  >
                    {items.slice(0, 120).map((item) => (
                      <option key={item.id} value={item.id}>
                        {formatItemOptionLabel(item)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">سؤال المواجهة</label>
                <input
                  type="text"
                  value={versusPrompt}
                  onChange={(e) => setVersusPrompt(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">الشارة</label>
                  <input
                    type="text"
                    value={versusBadge}
                    onChange={(e) => setVersusBadge(e.target.value)}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">رمز A</label>
                  <input
                    type="text"
                    value={labelA}
                    onChange={(e) => setLabelA(e.target.value)}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">رمز B</label>
                  <input
                    type="text"
                    value={labelB}
                    onChange={(e) => setLabelB(e.target.value)}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#101318]"
                  />
                </div>
              </div>
            </div>
          )}

          {templateTab === 'weekly_overview' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-bold">عنوان لوحة الأسبوع</label>
                <input
                  type="text"
                  value={weeklyTitle}
                  onChange={(e) => setWeeklyTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">
                  الحد الأقصى للأنميات في كل يوم ({weeklyMaxPerDay})
                </label>
                <input
                  type="range"
                  min={2}
                  max={6}
                  value={weeklyMaxPerDay}
                  onChange={(e) => setWeeklyMaxPerDay(Number(e.target.value))}
                  className="w-full accent-[#E60066]"
                />
              </div>
            </div>
          )}

          {templateTab === 'day_schedule' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-bold">اختر اليوم</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {WEEKDAYS_LIST.map((d) => (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => setSelectedDay(d.key)}
                      className={`min-h-[44px] sm:min-h-0 rounded-lg border px-2 py-2 text-xs font-bold transition-colors ${
                        selectedDay === d.key
                          ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                          : 'border-[#101318]/12 text-[#4B5563] dark:border-white/12 dark:text-[#BEBBB5]'
                      }`}
                    >
                      <span>{d.label}</span>
                      <span className="mr-1 font-mono-nums text-[10px] opacity-70">
                        ({(groupedByDay[d.key] ?? []).length})
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDayLayoutMode('list')}
                  className={`min-h-[44px] sm:min-h-0 flex-1 rounded-lg border py-2 text-xs font-bold ${
                    dayLayoutMode === 'list'
                      ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                      : 'border-[#101318]/12 dark:border-white/12'
                  }`}
                >
                  قائمة تفصيلية
                </button>
                <button
                  type="button"
                  onClick={() => setDayLayoutMode('grid')}
                  className={`min-h-[44px] sm:min-h-0 flex-1 rounded-lg border py-2 text-xs font-bold ${
                    dayLayoutMode === 'grid'
                      ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                      : 'border-[#101318]/12 dark:border-white/12'
                  }`}
                >
                  شبكة بوسترات
                </button>
              </div>
            </div>
          )}

          {/* New Editorial Template 1: Anime Quote */}
          {templateTab === 'anime_quote' && (
            <div className="space-y-3.5">
              <GlobalAnimeSearchBox
                internalCatalog={items}
                placeholder="ابحث عن أنمي لتعبئة الاسم والصورة تلقائياً..."
                onSelect={(res) => {
                  setQuoteAnimeTitle(res.titlePrimary || res.titleEnglish);
                  setQuoteImageUrl(res.bannerImage || res.coverImage || '');
                  onToast('success', `تم اختيار "${res.titlePrimary || res.titleEnglish}" للاقتباس.`);
                }}
              />
              <div>
                <label className="mb-1 block text-[11px] font-bold">نص الاقتباس الدرامي</label>
                <textarea
                  rows={3}
                  value={quoteText}
                  onChange={(e) => setQuoteText(e.target.value)}
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold leading-relaxed dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={quoteCharName}
                  onChange={(e) => setQuoteCharName(e.target.value)}
                  placeholder="اسم الشخصية"
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
                <input
                  type="text"
                  value={quoteAnimeTitle}
                  onChange={(e) => setQuoteAnimeTitle(e.target.value)}
                  placeholder="اسم الأنمي"
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>
              <input
                type="text"
                value={quoteEpisodeLabel}
                onChange={(e) => setQuoteEpisodeLabel(e.target.value)}
                placeholder="رقم الحلقة أو الفصل (اختياري)"
                className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
              />
              <input
                type="url"
                dir="ltr"
                value={quoteImageUrl}
                onChange={(e) => setQuoteImageUrl(e.target.value)}
                placeholder="رابط صورة الشخصية / المشهد (URL)"
                className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
              />
            </div>
          )}

          {/* New Editorial Template 2: Episode Release / Delay Alert */}
          {templateTab === 'episode_alert' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEpAlertMode('delay');
                    setEpAlertHeadline('تأجيل رسمي للحلقة القادمة');
                  }}
                  className={`min-h-[44px] rounded-xl border text-xs font-extrabold ${
                    epAlertMode === 'delay'
                      ? 'border-rose-500 bg-rose-500 text-white'
                      : 'border-[#101318]/15 bg-white text-[#434956] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                  }`}
                >
                  🚨 تأجيل عاجل
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEpAlertMode('release');
                    setEpAlertHeadline('ترقبوا عرض الحلقة الجديدة');
                  }}
                  className={`min-h-[44px] rounded-xl border text-xs font-extrabold ${
                    epAlertMode === 'release'
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : 'border-[#101318]/15 bg-white text-[#434956] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                  }`}
                >
                  🔔 موعد نزول حلقة
                </button>
              </div>
              <GlobalAnimeSearchBox
                internalCatalog={items}
                placeholder="ابحث عن أنمي لتعبئة البيانات والبوستر..."
                onSelect={(res) => {
                  setEpAlertAnimeTitle(res.titlePrimary || res.titleEnglish);
                  setEpAlertEnglishTitle(res.titleEnglish);
                  setEpAlertImageUrl(res.bannerImage || res.coverImage || '');
                  onToast('success', `تم اختيار "${res.titlePrimary || res.titleEnglish}".`);
                }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={epAlertAnimeTitle}
                  onChange={(e) => setEpAlertAnimeTitle(e.target.value)}
                  placeholder="اسم الأنمي"
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
                <input
                  type="text"
                  value={epAlertNumber}
                  onChange={(e) => setEpAlertNumber(e.target.value)}
                  placeholder="مثال: الحلقة 12"
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>
              <input
                type="text"
                value={epAlertHeadline}
                onChange={(e) => setEpAlertHeadline(e.target.value)}
                placeholder="العنوان الرئيسي"
                className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {epAlertMode === 'delay' ? (
                  <input
                    type="text"
                    value={epAlertPrevDate}
                    onChange={(e) => setEpAlertPrevDate(e.target.value)}
                    placeholder="الموعد السابق"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                ) : (
                  <input
                    type="text"
                    value={epAlertAirTime}
                    onChange={(e) => setEpAlertAirTime(e.target.value)}
                    placeholder="توقيت العرض"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                )}
                <input
                  type="text"
                  value={epAlertPrimaryDate}
                  onChange={(e) => setEpAlertPrimaryDate(e.target.value)}
                  placeholder={epAlertMode === 'delay' ? 'الموعد الجديد' : 'يوم وتاريخ العرض'}
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>
              <textarea
                rows={2}
                value={epAlertNote}
                onChange={(e) => setEpAlertNote(e.target.value)}
                placeholder="سبب التأجيل أو ملاحظة للمتابعين..."
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
              />
              <input
                type="url"
                dir="ltr"
                value={epAlertImageUrl}
                onChange={(e) => setEpAlertImageUrl(e.target.value)}
                placeholder="رابط صورة الأنمي (URL)"
                className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
              />
            </div>
          )}

          {/* New Editorial Template 3: Before/After OR Next Episode Forecast */}
          {templateTab === 'before_after_forecast' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBafMode('forecast');
                    setBafBadge('توقعات الحلقة القادمة');
                    setBafHeadline('ماذا سيحدث في الحلقة القادمة؟');
                  }}
                  className={`min-h-[44px] rounded-xl border text-xs font-extrabold ${
                    bafMode === 'forecast'
                      ? 'border-[#E60066] bg-[#E60066] text-white'
                      : 'border-[#101318]/15 bg-white text-[#434956] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                  }`}
                >
                  🔮 توقعات الحلقة القادمة
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBafMode('before_after');
                    setBafBadge('مقارنة قبل / بعد');
                    setBafHeadline('تطور مذهل في القصة والرسم');
                  }}
                  className={`min-h-[44px] rounded-xl border text-xs font-extrabold ${
                    bafMode === 'before_after'
                      ? 'border-[#D4AF37] bg-[#D4AF37] text-[#101318]'
                      : 'border-[#101318]/15 bg-white text-[#434956] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                  }`}
                >
                  ⚡ مقارنة قبل / بعد
                </button>
              </div>
              <GlobalAnimeSearchBox
                internalCatalog={items}
                placeholder="ابحث عن أنمي لتعبئة الاسم والصورة..."
                onSelect={(res) => {
                  setBafAnimeTitle(res.titlePrimary || res.titleEnglish);
                  setBafAfterImg(res.coverImage || res.bannerImage || '');
                  if (!bafBeforeImg) setBafBeforeImg(res.bannerImage || res.coverImage || '');
                  onToast('success', `تم اختيار "${res.titlePrimary || res.titleEnglish}".`);
                }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={bafAnimeTitle}
                  onChange={(e) => setBafAnimeTitle(e.target.value)}
                  placeholder="اسم الأنمي"
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
                <input
                  type="text"
                  value={bafBadge}
                  onChange={(e) => setBafBadge(e.target.value)}
                  placeholder="نص الشارة"
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>
              <input
                type="text"
                value={bafHeadline}
                onChange={(e) => setBafHeadline(e.target.value)}
                placeholder="العنوان الرئيسي"
                className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs font-bold dark:border-white/15 dark:bg-[#101318] dark:text-white"
              />
              {bafMode === 'forecast' ? (
                <div className="space-y-2">
                  {bafPoints.map((pt, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={pt}
                      onChange={(e) => {
                        const next = [...bafPoints] as [string, string, string];
                        next[idx] = e.target.value;
                        setBafPoints(next);
                      }}
                      placeholder={`التوقع رقم ${idx + 1}`}
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  ))}
                  <input
                    type="url"
                    dir="ltr"
                    value={bafAfterImg}
                    onChange={(e) => setBafAfterImg(e.target.value)}
                    placeholder="رابط صورة الخلفية (URL)"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={bafBeforeLabel}
                      onChange={(e) => setBafBeforeLabel(e.target.value)}
                      placeholder="شارة اليمين (قبل)"
                      className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                    <input
                      type="text"
                      value={bafAfterLabel}
                      onChange={(e) => setBafAfterLabel(e.target.value)}
                      placeholder="شارة اليسار (بعد)"
                      className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={bafBeforeText}
                      onChange={(e) => setBafBeforeText(e.target.value)}
                      placeholder="وصف قبل"
                      className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                    <input
                      type="text"
                      value={bafAfterText}
                      onChange={(e) => setBafAfterText(e.target.value)}
                      placeholder="وصف بعد"
                      className="min-h-[40px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-2.5 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                  <input
                    type="url"
                    dir="ltr"
                    value={bafBeforeImg}
                    onChange={(e) => setBafBeforeImg(e.target.value)}
                    placeholder="رابط صورة (قبل)"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                  <input
                    type="url"
                    dir="ltr"
                    value={bafAfterImg}
                    onChange={(e) => setBafAfterImg(e.target.value)}
                    placeholder="رابط صورة (بعد)"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
              )}
              <input
                type="text"
                value={bafCta}
                onChange={(e) => setBafCta(e.target.value)}
                placeholder="سؤال التفاعل للمتابعين"
                className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
              />
            </div>
          )}

          {/* Breaking / New Anime Announcement Controls */}
          {templateTab === 'anime_announcement' && (
            <div className="space-y-4">
              {/* Urgency Mode Switcher */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#101318] dark:text-white">
                  نوع المنشور الإخباري
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAnnUrgencyMode('breaking');
                      if (
                        !annBadge.trim() ||
                        ANNOUNCEMENT_BADGE_PRESETS_NEW.includes(annBadge.trim())
                      ) {
                        setAnnBadge('خبر عاجل');
                      }
                    }}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-extrabold transition-colors ${
                      annUrgencyMode === 'breaking'
                        ? 'border-red-500 bg-red-600/15 text-red-700 dark:border-red-400 dark:text-red-300'
                        : 'border-[#101318]/12 bg-[#F6F7F9] text-[#434956] hover:border-red-400/60 dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                    }`}
                  >
                    🚨 خبر عاجل (Breaking)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAnnUrgencyMode('new');
                      if (
                        !annBadge.trim() ||
                        ANNOUNCEMENT_BADGE_PRESETS_BREAKING.includes(annBadge.trim())
                      ) {
                        setAnnBadge('إعلان أنمي جديد');
                      }
                    }}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-extrabold transition-colors ${
                      annUrgencyMode === 'new'
                        ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#9A721E] dark:text-[#F2D27A]'
                        : 'border-[#101318]/12 bg-[#F6F7F9] text-[#434956] hover:border-[#D4AF37]/60 dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                    }`}
                  >
                    ✨ خبر جديد / إعلان رسمي
                  </button>
                </div>
              </div>

              {/* Announcement Layout Style */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#101318] dark:text-white">
                  تخطيط تصميم الخبر
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {ANNOUNCEMENT_LAYOUT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAnnLayout(opt.id)}
                      className={`min-h-[44px] rounded-xl border px-2.5 py-2 text-right transition-colors ${
                        annLayout === opt.id
                          ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                          : 'border-[#101318]/12 bg-[#F6F7F9] text-[#434956] hover:border-[#D4AF37]/60 dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                      }`}
                    >
                      <div className="text-[11px] font-extrabold">{opt.label}</div>
                      <div className="mt-0.5 text-[10px] opacity-75">{opt.subtitle}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Promotional Poster Upload / URL */}
              <div className="space-y-2.5 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#101318] dark:text-white">
                    البوستر الدعائي الرسمي (Key Visual)
                  </label>
                  {annPosterUrl && (
                    <button
                      type="button"
                      onClick={() => setAnnPosterUrl('')}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-red-600 hover:bg-red-500/10 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>إزالة</span>
                    </button>
                  )}
                </div>

                <input
                  ref={annPosterInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    if (!file.type.startsWith('image/')) {
                      onToast('error', 'الرجاء اختيار ملف صورة صالح.');
                      return;
                    }
                    setAnnPosterUploading(true);
                    try {
                      const compressed = await compressAnnouncementPosterFile(file);
                      setAnnPosterUrl(compressed);
                      onToast('success', 'تم تحميل البوستر الدعائي بنجاح.');
                    } catch (err) {
                      onToast('error', (err as Error).message || 'تعذر تحميل البوستر.');
                    } finally {
                      setAnnPosterUploading(false);
                    }
                  }}
                />

                <div className="flex items-center gap-2.5">
                  <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-[#101318]/15 bg-[#E5E7EB] dark:border-white/15 dark:bg-[#181B22] flex items-center justify-center">
                    {annPosterUrl ? (
                      <img
                        src={annPosterUrl}
                        alt="معاينة البوستر الدعائي"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="h-5 w-5 text-[#9CA3AF]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <button
                      type="button"
                      onClick={() => annPosterInputRef.current?.click()}
                      disabled={annPosterUploading}
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#E60066]/60 bg-[#E60066]/8 px-3 py-2 text-xs font-bold text-[#C80058] hover:bg-[#E60066]/14 disabled:opacity-60 dark:text-[#FF8AB5]"
                    >
                      <Upload className="h-4 w-4 shrink-0" />
                      <span>
                        {annPosterUploading ? 'جارٍ ضغط وتحميل البوستر...' : 'رفع بوستر من الجهاز'}
                      </span>
                    </button>
                    <input
                      type="url"
                      dir="ltr"
                      value={annPosterUrl.startsWith('data:') ? '' : annPosterUrl}
                      onChange={(e) => setAnnPosterUrl(e.target.value)}
                      placeholder="أو الصق رابط البوستر المباشر https://..."
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-white px-3 py-2 text-[11px] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
                    />
                  </div>
                </div>
                {annPosterUrl.startsWith('data:') && (
                  <p className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                    تم إرفاق صورة محلية مباشرة في المعاينة والتصدير (لا تُرفع لقاعدة البيانات).
                  </p>
                )}
              </div>

              {/* Live Anime News RSS Picker */}
              <div className="space-y-2.5 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/8 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#8A6510] dark:text-[#F2D27A]">
                    <Newspaper className="h-4 w-4" />
                    <span>أحدث أخبار الأنمي المباشرة (MAL / Anime Corner)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleFetchLiveNews()}
                    disabled={liveNewsLoading}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#E60066] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
                  >
                    {liveNewsLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>{liveNewsLoading ? 'جارٍ الجلب...' : liveNewsLoaded ? 'تحديث الأخبار' : 'جلب آخر الأخبار'}</span>
                  </button>
                </div>

                {liveNewsItems.length > 0 && (
                  <div className="max-h-56 space-y-2 overflow-y-auto pl-1">
                    {liveNewsItems.map((news, idx) => (
                      <div
                        key={`${news.link}-${idx}`}
                        className="rounded-lg border border-[#101318]/10 bg-white p-2.5 text-xs dark:border-white/10 dark:bg-[#181B22]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              {news.category && (
                                <span className="rounded bg-[#E60066]/12 px-1.5 py-0.5 text-[9px] font-extrabold text-[#C80058] dark:text-[#FF8AB5]">
                                  {news.category}
                                </span>
                              )}
                              {news.publishedAt && (
                                <span className="font-mono-nums text-[9px] text-[#646B7A] dark:text-[#BEBBB5]">
                                  {news.publishedAt.slice(0, 10)}
                                </span>
                              )}
                            </div>
                            <p dir="ltr" className="text-left text-[11px] font-bold leading-snug text-[#101318] dark:text-white">
                              {news.title}
                            </p>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setAnnHeadline(news.title);
                                setAnnDetails(news.summary || news.title);
                                setAnnSource(`المصدر: ${news.source || 'MyAnimeList'}`);
                                setAnnDateLabel(news.publishedAt ? news.publishedAt.slice(0, 10) : 'اليوم');
                                setAnnUrgencyMode('breaking');
                                if (news.imageUrl && !annPosterUrl.trim()) {
                                  setAnnPosterUrl(news.imageUrl);
                                }
                                onToast('success', 'تمت تعبئة تفاصيل الخبر — يمكنك ترجمته أو تعديل بوستر الأنمي.');
                              }}
                              className="inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded-md border border-[#D4AF37]/60 bg-[#D4AF37]/15 px-3 sm:px-2.5 text-[11px] sm:text-[10px] font-extrabold text-[#8A6510] hover:bg-[#D4AF37]/25 dark:text-[#F2D27A]"
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>استخدام هذا الخبر</span>
                            </button>
                            <button
                              type="button"
                              disabled={translatingAnnField !== null}
                              onClick={() => {
                                const nextDetails = news.summary || news.title;
                                setAnnHeadline(news.title);
                                setAnnDetails(nextDetails);
                                setAnnSource(`المصدر: ${news.source || 'MyAnimeList'}`);
                                setAnnDateLabel(news.publishedAt ? news.publishedAt.slice(0, 10) : 'اليوم');
                                setAnnUrgencyMode('breaking');
                                if (news.imageUrl && !annPosterUrl.trim()) {
                                  setAnnPosterUrl(news.imageUrl);
                                }
                                void handleTranslateAnnField('both', {
                                  headline: news.title,
                                  details: nextDetails,
                                });
                              }}
                              className="inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded-md border border-[#E60066]/45 bg-[#E60066]/10 px-3 sm:px-2.5 text-[11px] sm:text-[10px] font-extrabold text-[#C80058] hover:bg-[#E60066]/20 disabled:opacity-60 dark:text-[#FF8AB5]"
                            >
                              <Languages className="h-3 w-3" />
                              <span>استخدام وترجمة للعربية</span>
                            </button>
                          </div>
                          {news.link && (
                            <a
                              href={news.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-[#4B5563] hover:text-[#E60066] dark:text-[#BEBBB5]"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>الخبر الأصلي</span>
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Global Anime Search (Internal Catalog + Free AniList API) */}
              <GlobalAnimeSearchBox
                internalCatalog={items}
                label="بحث عام عن أي أنمي لجلب البوستر والبيانات (داخلي + AniList API)"
                onSelect={(res) => {
                  setAnnAnimeTitle(res.titlePrimary);
                  setAnnEnglishTitle(res.titleEnglish || res.titleRomaji || '');
                  if (res.coverImage) setAnnPosterUrl(res.coverImage);
                  if (res.studio) setAnnStudio(res.studio);
                  if (res.format) setAnnFormat(`${res.format} أنمي`);
                  if (res.year) setAnnReleaseDate(String(res.year));
                  setAnnHeadline(`رسمياً: تفاصيل جديدة حول أنمي ${res.titlePrimary}!`);
                  onToast(
                    'success',
                    `تم جلب بيانات وبوستر "${res.titlePrimary}" (${res.source === 'internal' ? 'الكتالوج الداخلي' : 'AniList API'}).`
                  );
                }}
              />

              {/* Optional Auto-Fill from Catalog */}
              {items.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-[#646B7A] dark:text-[#BEBBB5]">
                    تعبئة سريعة اختيارية من أنمي بالموسم الحالي
                  </label>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const pickedId = Number(e.target.value);
                      const picked = itemMap.get(pickedId);
                      if (!picked) return;
                      const titles = getDisplayTitle(picked);
                      setAnnAnimeTitle(titles.primary);
                      setAnnEnglishTitle(
                        picked.title.english || picked.title.romaji || ''
                      );
                      setAnnPosterUrl(picked.coverImage || '');
                      setAnnStudio(picked.studios[0] || '');
                      setAnnFormat(picked.format ? `${picked.format} أنمي` : 'TV أنمي');
                      const yearText = picked.startDate.year || picked.seasonYear;
                      setAnnReleaseDate(
                        picked.broadcastOverride ||
                          (picked.startDate.year && picked.startDate.month
                            ? `${picked.startDate.year}/${picked.startDate.month}${picked.startDate.day ? `/${picked.startDate.day}` : ''}`
                            : yearText
                              ? `${yearText}`
                              : 'قريباً · يُعلن لاحقاً')
                      );
                      setAnnHeadline(`رسمياً: تفاصيل جديدة حول أنمي ${titles.primary}!`);
                      onToast('success', `تمت تعبئة بيانات "${titles.primary}".`);
                    }}
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  >
                    <option value="">— اختر أنمي لتعبئة البيانات تلقائياً (اختياري) —</option>
                    {items.slice(0, 80).map((a) => (
                      <option key={a.id} value={a.id}>
                        {formatItemOptionLabel(a)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Badge Text & Presets */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#101318] dark:text-white">
                  شارة الخبر العلوية
                </label>
                <input
                  type="text"
                  value={annBadge}
                  onChange={(e) => setAnnBadge(e.target.value)}
                  placeholder="خبر عاجل / إعلان أنمي جديد"
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {(annUrgencyMode === 'breaking'
                    ? ANNOUNCEMENT_BADGE_PRESETS_BREAKING
                    : ANNOUNCEMENT_BADGE_PRESETS_NEW
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAnnBadge(preset)}
                      className={`rounded-md border px-2 py-1 text-[10px] font-bold transition-colors ${
                        annBadge === preset
                          ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                          : 'border-[#101318]/12 bg-white text-[#434956] hover:border-[#D4AF37]/60 dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Headline */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-[#101318] dark:text-white">
                    عنوان الخبر الرئيسي
                  </label>
                  <button
                    type="button"
                    data-testid="translate-ann-headline-btn"
                    disabled={translatingAnnField !== null || !annHeadline.trim()}
                    onClick={() => void handleTranslateAnnField('headline')}
                    className="inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1.5 rounded-lg border border-[#E60066]/40 bg-[#E60066]/10 px-3 sm:px-2.5 py-1.5 sm:py-1 text-[11px] font-bold text-[#C80058] hover:bg-[#E60066]/20 disabled:opacity-50 dark:text-[#FF8AB5]"
                  >
                    {translatingAnnField === 'headline' || translatingAnnField === 'both' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Languages className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {translatingAnnField === 'headline' || translatingAnnField === 'both'
                        ? 'جارٍ ترجمة العنوان...'
                        : 'ترجمة العنوان للعربية'}
                    </span>
                  </button>
                </div>
                <input
                  type="text"
                  value={annHeadline}
                  onChange={(e) => setAnnHeadline(e.target.value)}
                  placeholder="مثال: رسمياً: الإعلان عن الموسم الثالث مع بوستر جديد!"
                  className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>

              {/* Anime Title AR & EN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                    اسم الأنمي
                  </label>
                  <input
                    type="text"
                    value={annAnimeTitle}
                    onChange={(e) => setAnnAnimeTitle(e.target.value)}
                    placeholder="اكتب اسم الأنمي..."
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                    الاسم الإنجليزي / الياباني (اختياري)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={annEnglishTitle}
                    onChange={(e) => setAnnEnglishTitle(e.target.value)}
                    placeholder="Official English Title"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
              </div>

              {/* Release Date & Studio */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                    موعد العرض المتوقع
                  </label>
                  <input
                    type="text"
                    value={annReleaseDate}
                    onChange={(e) => setAnnReleaseDate(e.target.value)}
                    placeholder="مثال: خريف 2026 / أكتوبر القادم"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                    الاستوديو (اختياري)
                  </label>
                  <input
                    type="text"
                    value={annStudio}
                    onChange={(e) => setAnnStudio(e.target.value)}
                    placeholder="مثال: MAPPA / ufotable"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
              </div>

              {/* Format & Date Label */}
              <div className="space-y-1.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                      نوع العمل (Format)
                    </label>
                    <input
                      type="text"
                      value={annFormat}
                      onChange={(e) => setAnnFormat(e.target.value)}
                      placeholder="TV أنمي / فيلم"
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                      تاريخ الخبر على الشريط (اختياري)
                    </label>
                    <input
                      type="text"
                      value={annDateLabel}
                      onChange={(e) => setAnnDateLabel(e.target.value)}
                      placeholder="مثال: اليوم · عاجل"
                      className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ANNOUNCEMENT_FORMAT_PRESETS.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setAnnFormat(fmt)}
                      className={`rounded-md border px-2 py-1 text-[10px] font-bold ${
                        annFormat === fmt
                          ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                          : 'border-[#101318]/12 bg-white text-[#434956] hover:border-[#D4AF37]/60 dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Details */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-[#101318] dark:text-white">
                    تفاصيل الإعلان (ملخص قصير)
                  </label>
                  <button
                    type="button"
                    data-testid="translate-ann-details-btn"
                    disabled={translatingAnnField !== null || !annDetails.trim()}
                    onClick={() => void handleTranslateAnnField('details')}
                    className="inline-flex min-h-[38px] sm:min-h-[28px] items-center gap-1 rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/12 px-3 sm:px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-[10px] font-bold text-[#8A6510] hover:bg-[#D4AF37]/20 disabled:opacity-50 dark:text-[#F2D27A]"
                  >
                    {translatingAnnField === 'details' || translatingAnnField === 'both' ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Languages className="h-3 w-3" />
                    )}
                    <span>
                      {translatingAnnField === 'details' || translatingAnnField === 'both'
                        ? 'جارٍ ترجمة التفاصيل...'
                        : 'ترجمة التفاصيل للعربية'}
                    </span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={annDetails}
                  onChange={(e) => setAnnDetails(e.target.value)}
                  placeholder="أهم تفاصيل الإعلان: طاقم العمل، تاريخ العرض، العرض التشويقي..."
                  className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs leading-relaxed dark:border-white/15 dark:bg-[#101318] dark:text-white"
                />
              </div>

              {/* Source & CTA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                    المصدر
                  </label>
                  <input
                    type="text"
                    value={annSource}
                    onChange={(e) => setAnnSource(e.target.value)}
                    placeholder="المصدر: الحساب الرسمي"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                    سؤال التفاعل (CTA)
                  </label>
                  <input
                    type="text"
                    value={annCta}
                    onChange={(e) => setAnnCta(e.target.value)}
                    placeholder="هل أنت متحمس للعمل؟"
                    className="min-h-[42px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#101318] dark:text-white"
                  />
                </div>
              </div>

              {/* Display Toggles */}
              <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1 text-xs font-semibold text-[#101318] dark:text-[#D4D2CD]">
                <label className="inline-flex min-h-[42px] md:min-h-[36px] cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={annShowAccentStrip}
                    onChange={(e) => setAnnShowAccentStrip(e.target.checked)}
                    className="h-4 w-4 accent-[#E60066]"
                  />
                  <span>شريط العاجل العلوي</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-[36px] cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={annShowDateChip}
                    onChange={(e) => setAnnShowDateChip(e.target.checked)}
                    className="h-4 w-4 accent-[#E60066]"
                  />
                  <span>إظهار موعد العرض</span>
                </label>
                <label className="inline-flex min-h-[42px] md:min-h-[36px] cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={annShowStudioChip}
                    onChange={(e) => setAnnShowStudioChip(e.target.checked)}
                    className="h-4 w-4 accent-[#E60066]"
                  />
                  <span>إظهار الاستوديو</span>
                </label>
              </div>
            </div>
          )}

              </div>
            }
            exportSlot={
              <div className="space-y-4">
          {/* Export Actions */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownloadCurrent}
                disabled={!previewUrl || rendering}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#E60066] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>
                  {templateTab === 'carousel_top'
                    ? `تحميل الشريحة (${clampedCarouselSlide + 1})`
                    : 'تحميل المقاس الحالي'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleExportZipBundle}
                disabled={batchExporting || (items.length === 0 && !isStandaloneEditorialTab(templateTab))}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/12 px-4 py-2.5 text-xs font-bold text-[#9A721E] hover:bg-[#D4AF37]/20 dark:text-[#F2D27A] disabled:opacity-60 whitespace-nowrap"
              >
                <FolderArchive className="h-4 w-4 shrink-0" />
                <span>
                  {batchExporting
                    ? 'جارٍ الضغط...'
                    : templateTab === 'carousel_top'
                      ? `تصدير كل الشرائح (${totalCarouselSlides}) ZIP`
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
                animeTitles={queueAnimeTitles}
                kindLabel={
                  templateTab === 'anime_quote'
                    ? 'اقتباس أنمي'
                    : templateTab === 'episode_alert'
                      ? epAlertMode === 'delay'
                        ? 'تأجيل حلقة'
                        : 'موعد حلقة'
                      : templateTab === 'before_after_forecast'
                        ? 'مقارنة وتوقعات'
                        : templateTab === 'anime_announcement'
                          ? 'خبر أنمي'
                          : 'أنمي'
                }
                socialHandle={socialHandle}
                onToast={(_k, m) => onToast(_k === 'error' ? 'error' : 'success', m)}
              />
            )}
          </div>

          <StudioPresetsQueuePanel
            studioKind="post"
            templateKind={templateTab}
            seasonKey={seasonMode === 'all' ? 'ALL_SEASONS' : seasonKey}
            aspect={aspect}
            style={style}
            socialHandle={socialHandle}
            suggestedTitle={suggestedQueueTitle}
            caption={captionText}
            animeTitles={queueAnimeTitles}
            configJson={compactConfigJson}
            onApplyPreset={handleApplyPreset}
            onRestoreQueueItem={handleRestoreQueueItem}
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
          } order-1 xl:order-2 min-w-0 max-w-full flex flex-col items-center justify-center rounded-2xl border border-[#101318]/10 bg-[#EBEEF3] p-2.5 sm:p-5 lg:p-7 dark:border-white/10 dark:bg-[#14171F]`}
        >
          <div className="mb-3 flex flex-wrap w-full items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#101318] dark:text-white flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-[#E60066]" />
              <span>معاينة التصميم المباشرة ({SOCIAL_ASPECT_PRESETS[aspect].ratioLabel})</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSafeZones((prev) => !prev)}
                aria-pressed={showSafeZones}
                title="دليل بصري لحدود الأمان فوق المعاينة فقط — لا يظهر في الصورة المصدّرة"
                className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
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
                onClick={() => setFocusMode((prev) => !prev)}
                aria-pressed={focusMode}
                title={focusMode ? 'إظهار لوحة التحكم' : 'طي لوحة التحكم وتكبير المعاينة'}
                className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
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
                <span>تحديث المعاينة</span>
              </button>
            </div>
          </div>

          {/* Interactive Carousel Slide Navigator */}
          {templateTab === 'carousel_top' && (
            <div className="mb-3 sm:mb-4 flex w-full items-center justify-between gap-2 rounded-xl border border-[#101318]/10 bg-white px-2.5 sm:px-3 py-2 dark:border-white/10 dark:bg-[#181B22]">
              <button
                type="button"
                onClick={() => setCarouselSlideIdx((i) => Math.max(0, i - 1))}
                disabled={clampedCarouselSlide === 0}
                className="inline-flex min-h-[40px] sm:min-h-0 shrink-0 items-center gap-1 rounded-lg border border-[#101318]/12 px-2.5 py-1 text-xs font-bold disabled:opacity-40 dark:border-white/12"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">السابق</span>
              </button>

              <div className="no-scrollbar flex flex-1 items-center gap-1 overflow-x-auto sm:flex-wrap sm:justify-center">
                {Array.from({ length: totalCarouselSlides }).map((_, idx) => {
                  const rankNum = countdownOrder ? carouselAnimes.length - idx + 1 : idx;
                  const lbl = idx === 0 ? 'الغلاف' : `#${rankNum}`;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCarouselSlideIdx(idx)}
                      className={`font-mono-nums min-h-[38px] sm:min-h-0 shrink-0 rounded-md px-2.5 sm:px-2 py-1 text-[11px] font-bold transition-colors ${
                        clampedCarouselSlide === idx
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
                onClick={() => setCarouselSlideIdx((i) => Math.min(totalCarouselSlides - 1, i + 1))}
                disabled={clampedCarouselSlide >= totalCarouselSlides - 1}
                className="inline-flex min-h-[40px] sm:min-h-0 shrink-0 items-center gap-1 rounded-lg border border-[#101318]/12 px-2.5 py-1 text-xs font-bold disabled:opacity-40 dark:border-white/12"
              >
                <span className="hidden sm:inline">التالي</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {loadingSeason && !isStandaloneEditorialTab(templateTab) ? (
            <div className="flex h-[280px] sm:h-[460px] w-full max-w-[440px] animate-pulse items-center justify-center rounded-2xl bg-white/60 dark:bg-white/[0.04]">
              <span className="text-xs font-semibold text-[#646B7A]">
                {seasonMode === 'all' ? 'جارٍ تجميع أنميات كل المواسم...' : 'جارٍ تحميل بيانات الموسم...'}
              </span>
            </div>
          ) : previewUrl ? (
            <div className="relative inline-block max-w-full overflow-hidden rounded-2xl border border-white/15 shadow-2xl leading-none">
              <img
                src={previewUrl}
                alt="معاينة بوست الأنمي"
                className={`${focusMode ? 'studio-preview-img-focus' : 'studio-preview-img'} block h-auto max-w-full w-auto object-contain`}
              />
              {showSafeZones && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0"
                >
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
                      <div className="absolute left-0 top-[42%] bottom-[19%] w-[13%] border-r border-dashed border-amber-300/85 bg-amber-500/18 flex items-center justify-center">
                        <span className="-rotate-90 whitespace-nowrap rounded bg-black/70 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                          أزرار التفاعل
                        </span>
                      </div>
                      <div className="absolute inset-x-[6%] top-[13.5%] bottom-[19%] rounded-md border-2 border-dashed border-emerald-400/85">
                        <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                          المنطقة الآمنة (9:16)
                        </span>
                      </div>
                    </>
                  ) : aspect === 'portrait_4x5' ? (
                    <div className="absolute inset-[6%] rounded-md border-2 border-dashed border-emerald-400/85">
                      <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        منطقة الأمان (4:5)
                      </span>
                    </div>
                  ) : (
                    <div className="absolute inset-[7%] rounded-md border-2 border-dashed border-emerald-400/85">
                      <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        منطقة الأمان (1:1)
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-[280px] sm:h-[440px] w-full max-w-[440px] flex-col items-center justify-center rounded-2xl border border-dashed border-[#101318]/20 text-xs text-[#646B7A] dark:border-white/15">
              <span>اختر أنميًا أو قالبًا لبدء المعاينة</span>
            </div>
          )}

          {/* Mobile Quick Aspect Ratio Switcher */}
          <div className="mt-3 grid w-full grid-cols-3 gap-1.5 md:hidden">
            {(Object.keys(SOCIAL_ASPECT_PRESETS) as SocialAspectPreset[]).map((pKey) => {
              const spec = SOCIAL_ASPECT_PRESETS[pKey];
              const active = aspect === pKey;
              return (
                <button
                  key={pKey}
                  type="button"
                  onClick={() => setAspect(pKey)}
                  className={`min-h-[44px] rounded-xl border px-2 py-2 text-center transition-colors ${
                    active
                      ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                      : 'border-[#101318]/12 bg-white text-[#4B5563] dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                  }`}
                >
                  <span className="block text-[11px] font-bold whitespace-nowrap">{spec.shortLabel}</span>
                  <span className="block font-mono-nums text-[10px] opacity-80">{spec.ratioLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Mobile & Tablet Quick Save, Share & Queue Dock (replaces bottom-bar overlap) */}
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
                  {templateTab === 'carousel_top'
                    ? `حفظ الشريحة (${clampedCarouselSlide + 1})`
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
                onClick={handleExportZipBundle}
                disabled={batchExporting || (items.length === 0 && !isStandaloneEditorialTab(templateTab))}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/12 px-3 py-2 text-xs font-bold text-[#9A721E] transition-colors hover:bg-[#D4AF37]/20 disabled:opacity-60 dark:text-[#F2D27A] whitespace-nowrap"
              >
                <FolderArchive className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {batchExporting
                    ? 'جارٍ الضغط...'
                    : templateTab === 'carousel_top'
                      ? `كل الشرائح (${totalCarouselSlides}) ZIP`
                      : 'كل المقاسات (ZIP)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void quickEnqueueRef.current?.()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#101318]/12 bg-white px-3 py-2 text-xs font-bold text-[#434956] transition-colors hover:border-[#D4AF37] dark:border-white/12 dark:bg-[#181B22] dark:text-[#F2D27A] whitespace-nowrap"
              >
                <CalendarClock className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>إضافة للطابور</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
