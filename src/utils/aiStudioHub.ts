import { auth } from '../firebase/index';
import { isFirebaseAdminSignedIn } from '../firebase/firestoreStore';
import type { AnimeItem, SeasonName } from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import {
  buildAutoThreePointsForAnime,
  renderAnimePostCanvas,
  renderExtendedAnimePostCanvas,
  type ExtendedAnimePostConfig,
} from './animePostRenderer';
import { isCloudOnlyToken } from './api';
import {
  renderAnimeQuoteCanvas,
  renderBeforeAfterForecastCanvas,
  renderEpisodeAlertCanvas,
} from './editorialTemplatesRenderer';
import type { LiveAnimeNewsItem } from './freeAnimeNews';
import { shouldBypassServerTranslate, translateTextToArabicFree } from './freeTranslate';
import {
  DEFAULT_STUDIO_STYLE,
  resolveStudioStyle,
  type AnimePostRenderConfig,
  type RenderedImageResult,
  type SocialAspectPreset,
  type StudioBrandOptions,
  type StudioThemeId,
} from './socialStudioTypes';
import {
  buildSmartForecastPointsForAnime,
  fetchRandomAnimeQuote,
  fetchRandomLiveAiringEpisode,
  lookupAniListPosterByTitle,
  pickRandomItems,
} from './studioSmartFill';

export type AiSupportedTemplateKind =
  | 'anime_announcement'
  | 'episode_alert'
  | 'spotlight'
  | 'three_point_summary'
  | 'anime_quote'
  | 'versus'
  | 'before_after_forecast';

export type AiSuggestedTheme =
  | 'crimson'
  | 'gold'
  | 'cyber'
  | 'sunset'
  | 'royal_violet'
  | 'emerald'
  | 'sakura'
  | 'obsidian';

export interface AiTemplateDraft {
  id: string;
  templateKind: AiSupportedTemplateKind;
  templateLabelAr: string;
  hookTitle: string;
  reasonAr: string;
  animeQuery: string;
  secondAnimeQuery?: string;
  badgeText: string;
  headline: string;
  animeTitleAr: string;
  englishTitle?: string;
  details: string;
  releaseDateText?: string;
  previousDateText?: string;
  episodeNumber?: string;
  studioName?: string;
  formatLabel?: string;
  quoteCharacter?: string;
  points?: string[];
  urgencyMode?: 'breaking' | 'new';
  alertMode?: 'release' | 'delay';
  ctaText: string;
  sourceNote?: string;
  ribbonText?: string;
  previousDateLabel?: string;
  primaryDateLabel?: string;
  airTimeLabel?: string;
  textAlign?: 'right' | 'center' | 'left';
  showRibbon?: boolean;
  showEpisodeBadge?: boolean;
  showEnglishTitle?: boolean;
  showDateBox?: boolean;
  showNote?: boolean;
  showCta?: boolean;
  showSource?: boolean;
  showFooter?: boolean;
  showAccentStrip?: boolean;
  showDateChip?: boolean;
  showStudioChip?: boolean;
  footerVariant?: 'classic' | 'compact';
  footerTagline?: string;
  socialCaption: string;
  suggestedTheme: AiSuggestedTheme;
  imageUrl?: string;
}

export const AI_TEMPLATE_OPTIONS: Array<{
  id: 'auto' | AiSupportedTemplateKind;
  label: string;
  description: string;
}> = [
  { id: 'auto', label: 'اختيار تلقائي بالذكاء الاصطناعي', description: 'يختار أفضل قالب لطبيعة الخبر تلقائياً' },
  { id: 'anime_announcement', label: 'خبر / إعلان عاجل', description: 'بوستر مع شارة عاجل وموعد واستوديو' },
  { id: 'episode_alert', label: 'موعد / تأجيل حلقة', description: 'تنبيه حلقة جديدة أو إشعار تأجيل' },
  { id: 'spotlight', label: 'بطاقة أنمي مميز', description: 'ترشيح بصري احترافي مع نبذة وتقييم' },
  { id: 'three_point_summary', label: 'ملخص 3 نقاط', description: '3 أسباب سريعة ومقنعة للمشاهدة' },
  { id: 'before_after_forecast', label: 'توقعات الحلقة / قبل وبعد', description: 'بطاقة توقعات مشوقة أو مقارنة' },
  { id: 'anime_quote', label: 'اقتباس أنمي', description: 'تصميم درامي للاقتباس والشخصية' },
];

async function resolveBearerToken(token: string | null | undefined): Promise<string | null> {
  if (auth.currentUser && isFirebaseAdminSignedIn()) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      if (idToken) return idToken;
    } catch {
      // fall through
    }
  }
  if (token && !isCloudOnlyToken(token)) {
    return token;
  }
  return null;
}

async function generateStaticFreeDailySuggestions(params: {
  seasonLabel: string;
  catalog: AnimeItem[];
  newsItems: LiveAnimeNewsItem[];
  focusTopic?: string;
}): Promise<{ suggestions: AiTemplateDraft[]; dailyAngleAr: string; modelUsed: string }> {
  const { seasonLabel, catalog, newsItems } = params;
  const suggestions: AiTemplateDraft[] = [];

  // 1. News flash from live RSS or top trending
  if (newsItems.length > 0) {
    const news = newsItems[0];
    let arHeadline = news.title;
    let arSummary = news.summary;
    try {
      const [hRes, sRes] = await Promise.all([
        translateTextToArabicFree(news.title, { requireMinimumArabic: false }),
        news.summary
          ? translateTextToArabicFree(news.summary.slice(0, 240), { requireMinimumArabic: false })
          : Promise.resolve({ translated: '', provider: '' }),
      ]);
      if (hRes.translated) arHeadline = hRes.translated;
      if (sRes.translated) arSummary = sRes.translated;
    } catch {
      // keep original if translation network unavailable
    }
    const lower = `${news.title} ${news.summary}`.toLowerCase();
    const isDelay = lower.includes('delay') || lower.includes('hiatus') || lower.includes('postpone');
    suggestions.push({
      id: `static-news-${Date.now()}`,
      templateKind: isDelay ? 'episode_alert' : 'anime_announcement',
      templateLabelAr: isDelay ? 'موعد / تأجيل حلقة' : 'خبر / إعلان عاجل',
      hookTitle: 'خبر اليوم المباشر',
      reasonAr: `مستخرج من أحدث أخبار ${news.source} اليوم.`,
      animeQuery: news.title.slice(0, 60),
      badgeText: isDelay ? 'عاجل · تنبيه تأجيل' : 'خبر عاجل اليوم',
      headline: isDelay ? 'تأجيل رسمي للحلقة القادمة' : arHeadline,
      animeTitleAr: arHeadline,
      englishTitle:
        news.title.trim().toLowerCase() !== arHeadline.trim().toLowerCase()
          ? news.title.slice(0, 80)
          : undefined,
      details: arSummary || 'تغطية سريعة لأحدث مستجدات عالم الأنمي اليوم.',
      alertMode: isDelay ? 'delay' : 'release',
      urgencyMode: 'breaking',
      ctaText: 'ما رأيك بهذا الخبر؟ شاركنا توقعاتك!',
      sourceNote: news.source,
      socialCaption: `📢 ${arHeadline}\n\n${arSummary}\n\n#أخبار_الأنمي #OtakuFlQma`,
      suggestedTheme: isDelay ? 'crimson' : 'cyber',
      imageUrl: news.imageUrl,
    });
  }

  // 2. Live airing episode alert
  try {
    const ep = await fetchRandomLiveAiringEpisode(catalog);
    suggestions.push({
      id: `static-ep-${Date.now()}`,
      templateKind: 'episode_alert',
      templateLabelAr: 'موعد / تأجيل حلقة',
      hookTitle: `تنبيه عرض ${ep.episodeNumberText}`,
      reasonAr: 'من جدول البث المباشر على AniList لزيادة التفاعل قبل العرض.',
      animeQuery: ep.englishTitle || ep.animeTitle,
      badgeText: 'موعد الحلقة القادمة',
      headline: 'ترقبوا عرض الحلقة الجديدة',
      animeTitleAr: ep.animeTitle,
      englishTitle:
        ep.englishTitle && ep.englishTitle.trim().toLowerCase() !== ep.animeTitle.trim().toLowerCase()
          ? ep.englishTitle
          : undefined,
      episodeNumber: ep.episodeNumberText,
      releaseDateText: ep.primaryDateText,
      previousDateText: ep.prevDateText,
      airTimeLabel: ep.airTimeText,
      studioName: ep.studioName,
      details: ep.studioName ? `إنتاج استوديو ${ep.studioName}.` : '',
      alertMode: 'release',
      ctaText: 'هل تتابع هذا الأنمي أسبوعياً؟',
      sourceNote: ep.sourceName,
      socialCaption: `⏰ موعد ${ep.episodeNumberText} من ${ep.animeTitle}\n📅 ${ep.primaryDateText} · ${ep.airTimeText}\n\n#جدول_الأنمي #OtakuFlQma`,
      suggestedTheme: 'gold',
      imageUrl: ep.imageUrl,
    });
  } catch {
    // skip if offline
  }

  // 3. Three-point summary OR Spotlight from catalog
  const topCandidate =
    pickRandomItems(catalog.filter((a) => !a.hidden && Boolean(a.coverImage)), 2);
  if (topCandidate[0]) {
    const a = topCandidate[0];
    const pts = buildAutoThreePointsForAnime(a);
    const title = getDisplayTitle(a).primary;
    suggestions.push({
      id: `static-tps-${Date.now()}`,
      templateKind: 'three_point_summary',
      templateLabelAr: 'ملخص 3 نقاط',
      hookTitle: `ترشيح اليوم: ${title}`,
      reasonAr: 'قالب ملخص سريع بـ 3 نقاط يحقق أعلى نسبة حفظ ومشاركة.',
      animeQuery: a.title.english || a.title.romaji || title,
      badgeText: 'ملخص سريع · 3 نقاط',
      headline: `لماذا تشاهد ${title}؟`,
      animeTitleAr: title,
      englishTitle: a.title.english || a.title.romaji,
      details: pts.join(' — '),
      points: pts,
      studioName: a.studios[0],
      ctaText: 'الخلاصة: يستحق المشاهدة وبقوة ⭐',
      socialCaption: `⚡ 3 أسباب لمشاهدة ${title}:\n1️⃣ ${pts[0]}\n2️⃣ ${pts[1]}\n3️⃣ ${pts[2]}\n\n#ترشيحات_أنمي #OtakuFlQma`,
      suggestedTheme: 'emerald',
      imageUrl: a.coverImage || undefined,
    });
  }

  // 4. Daily quote or Versus
  if (topCandidate.length >= 2) {
    const a1 = topCandidate[0];
    const a2 = topCandidate[1];
    const t1 = getDisplayTitle(a1).primary;
    const t2 = getDisplayTitle(a2).primary;
    suggestions.push({
      id: `static-vs-${Date.now()}`,
      templateKind: 'versus',
      templateLabelAr: 'مواجهة VS',
      hookTitle: `تحدي اليوم: ${t1} ضد ${t2}`,
      reasonAr: 'مواجهة تصويت مباشرة ترفع التعليقات والنقاش اليومي.',
      animeQuery: a1.title.english || a1.title.romaji || t1,
      secondAnimeQuery: a2.title.english || a2.title.romaji || t2,
      badgeText: 'مواجهة اليوم VS',
      headline: 'أيهما تفضل أكثر؟ شاركنا اختيارك!',
      animeTitleAr: `${t1} ضد ${t2}`,
      details: `مواجهة سريعة بين ${t1} و${t2} في ${seasonLabel}.`,
      ctaText: 'اكتب اختيارك (A أو B) بالتعليقات!',
      socialCaption: `⚔️ مواجهة اليوم:\n🅰️ ${t1}\n🅱️ ${t2}\n\nمن تختار؟ 👇 #OtakuFlQma`,
      suggestedTheme: 'royal_violet',
      imageUrl: a1.coverImage || undefined,
    });
  } else {
    const quote = await fetchRandomAnimeQuote({ preferArabic: true, catalog });
    suggestions.push({
      id: `static-quote-${Date.now()}`,
      templateKind: 'anime_quote',
      templateLabelAr: 'اقتباس أنمي',
      hookTitle: `اقتباس اليوم: ${quote.characterName}`,
      reasonAr: 'تصميم اقتباس درامي عالي المشاركة على إنستغرام وإكس.',
      animeQuery: quote.searchTitle,
      badgeText: 'اقتباس اليوم',
      headline: quote.quoteAr,
      animeTitleAr: quote.animeTitle,
      quoteCharacter: quote.characterName,
      episodeNumber: quote.episodeLabel,
      details: quote.quoteAr,
      ctaText: 'هل تتفق مع هذا الاقتباس؟',
      socialCaption: `💬 "${quote.quoteAr}"\n— ${quote.characterName} (${quote.animeTitle})\n\n#اقتباسات_أنمي #OtakuFlQma`,
      suggestedTheme: 'obsidian',
      imageUrl: quote.imageUrl,
    });
  }

  return {
    suggestions,
    dailyAngleAr: `خطة بوستات اليوم — ${seasonLabel} (وضع المتصفح المجاني بدون خادم)`,
    modelUsed: 'الوضع المجاني بدون خادم (GitHub Pages)',
  };
}

const KNOWN_STUDIOS = [
  'polygon pictures',
  'mappa',
  'ufotable',
  'cloverworks',
  'wit studio',
  'kyoto animation',
  'a-1 pictures',
  'bones',
  'madhouse',
  'toei animation',
  'pierrot',
  'david production',
  'j.c.staff',
  'trigger',
  'sunrise',
  'production i.g',
  'doga kobo',
  'troyca',
  'lerche',
  'science saru',
  'white fox',
  'kinema citrus',
  'silver link',
  'shaft',
  'tms entertainment',
  'lidenfilms',
  'olm',
  'p.a. works',
  'orange',
  'studio bind',
  'c-station',
  'studio deen',
  'feel',
  'nexus',
  'passione',
  'geno studio',
  'millepensee',
  'project no.9',
  'emt squared',
  'engi',
  'telecom animation film',
];

function isStudioText(s: string): boolean {
  const lower = s.toLowerCase().trim();
  if (KNOWN_STUDIOS.some((st) => lower === st || lower.includes(st))) return true;
  if (/^(?:استوديو|انتاج|إنتاج|studio)\s*[:：]/i.test(s)) return true;
  if (
    /\b(?:pictures|animation|studio|works|films|entertainment)\b/i.test(lower) &&
    !/committee|production committee/i.test(lower)
  ) {
    return true;
  }
  return false;
}

function cleanStudioName(s: string): string {
  return s.replace(/^(?:استوديو|انتاج|إنتاج|studio)\s*[:：]?\s*/i, '').trim();
}

function isCopyrightOrCommittee(s: string): boolean {
  return /[©&]|copyright|production committee|لجنة الإنتاج|\bcommittee\b|kodansha|shueisha|kadokawa|shogakukan|square enix/i.test(
    s
  );
}

function isAnnouncementBadge(s: string): boolean {
  return /^(?:إعلان|اعلان|الكشف عن|رسمياً|رسميا|موسم|الموسم|تأكيد|حلقة خاصة|فيلم|teaser|announcement|season|movie)(?:\s+|$)/i.test(
    s
  );
}

function isLatinTitle(s: string): boolean {
  return (
    /^[A-Za-z0-9'’:\-., ]+$/.test(s) &&
    s.length <= 50 &&
    !/^(?:news|update|breaking|announcement|official)$/i.test(s.trim())
  );
}

function isArabicShortTitle(s: string): boolean {
  const words = s.trim().split(/\s+/);
  return (
    words.length >= 1 &&
    words.length <= 4 &&
    s.length <= 35 &&
    !/^(?:تحذير|عاجل|المصدر|الموعد|تأجيل|موعد|يبدأ|يعرض)/.test(s)
  );
}

export function parseNewsTextToDraftFields(rawInput: string, translatedInput?: string) {
  const raw = rawInput.trim();
  const translated = (translatedInput ?? rawInput).trim();
  const lowerAll = `${raw.toLowerCase()} ${translated}`;

  const isDelay = /(delay|hiatus|postpone|تأجيل|تأجل|توقف)/i.test(lowerAll);
  const isEpisode = /(episode\s*\d+|الحلقة|موعد عرض|broadcast|airing)/i.test(lowerAll);
  const isQuote = /(quote|قال|يقول|اقتباس|«|"|”)/i.test(lowerAll) && raw.length < 280;

  const epMatch =
    raw.match(/(?:episode|ep\.?|الحلقة)\s*#?(\d+)/i) ||
    translated.match(/(?:الحلقة)\s*#?(\d+)/i);
  const episodeNumber = epMatch ? `الحلقة ${epMatch[1]}` : 'الحلقة القادمة';

  const cleanLine = (s: string) =>
    s
      .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s•·\-–—]+/gu, '')
      .replace(/\s+/g, ' ')
      .trim();

  const rawLines = translated
    .split(/\n+/)
    .map((l) => cleanLine(l))
    .filter(Boolean);

  let previousDateText = '';
  let releaseDateText = '';
  let studioName = '';
  let sourceNote = '';
  let badgeText = '';
  let ctaText = '';
  let englishTitle = '';
  let animeTitleAr = '';
  let headline = '';
  const remainingLines: string[] = [];

  for (const line of rawLines) {
    if (!line) continue;

    // Skip pure handles / hashtags / branding lines
    if (/^(?:@[\w.]+|#\S+(?:\s+#\S+)*|OtakuFlQma)$/i.test(line)) continue;
    if (/من القمة نتابع عالم الأنمي/i.test(line)) continue;

    // Check inline delay dates e.g. "الموعد السابق: X ← الموعد الجديد: Y"
    const prevMatch = line.match(
      /(?:الموعد السابق|القديم|previous date|originally(?:\s+scheduled)?(?:\s+for)?)\s*[:：]\s*([^←→•|\n]+?)(?=(?:\s*(?:←|→|الموعد الجديد|الجديد|new date|•|\||$)))/i
    );
    if (prevMatch?.[1]) {
      const candidate = prevMatch[1].replace(/[←→:：]/g, '').trim();
      if (candidate && candidate !== 'الموعد السابق') {
        previousDateText = candidate.slice(0, 48);
      }
    }
    const newMatch = line.match(
      /(?:الموعد الجديد|الجديد|new date|rescheduled(?:\s+to)?|now airs)\s*[:：]\s*([^←→•|\n]+?)(?=(?:\s*(?:•|\||$)))/i
    );
    if (newMatch?.[1]) {
      const candidate = newMatch[1].replace(/[←→:：]/g, '').trim();
      if (candidate && candidate !== 'الموعد الجديد') {
        releaseDateText = candidate.slice(0, 48);
      }
    }

    // Source extraction
    const srcMatch = line.match(/^(?:المصدر|source)\s*[:：]\s*(.+)$/i);
    if (srcMatch?.[1]) {
      sourceNote = srcMatch[1].replace(/[@#]\S+/g, '').replace(/\s*·\s*$/, '').trim().slice(0, 80);
      continue;
    }

    // Interactive question / CTA extraction
    if (/(?:ما رأيك|شاركنا|اكتب رأيك|هل أنت متحمس|هل تتابع|تعليقك|توقعاتك)/.test(line) && !ctaText) {
      ctaText = line.replace(/@[\w.]+/g, '').replace(/#\S+/g, '').trim().slice(0, 96);
      continue;
    }

    if (/^(?:الموعد السابق|الموعد الجديد|previous date|new date)\s*[:：]/i.test(line)) {
      continue;
    }
    if (/لا توجد حلقة/.test(line)) {
      continue;
    }

    // Studio check
    if (isStudioText(line) && !studioName) {
      studioName = cleanStudioName(line);
      continue;
    }

    // Copyright / Committee check
    if (isCopyrightOrCommittee(line) && !sourceNote) {
      sourceNote = line.replace(/^[©&]\s*/, '').trim().slice(0, 80);
      continue;
    }

    // Announcement badge check
    if (isAnnouncementBadge(line) && !badgeText) {
      badgeText = line.slice(0, 60);
      continue;
    }

    // Release date / year check
    const dateMatch =
      line.match(/(?:يبدأ البث في|موعد العرض|يعرض في|العرض في|البث في|بث|premiere|broadcast|airing)\s*[:：]?\s*([^\n•|]+)/i) ||
      line.match(/^\b(202[4-9]|203\d)\b$/) ||
      line.match(/(?:شتاء|ربيع|صيف|خريف)\s+\d{4}/);
    if (dateMatch) {
      if (!releaseDateText && !isDelay) {
        releaseDateText = (dateMatch[1] || dateMatch[0]).trim().slice(0, 48);
      }
      continue;
    }

    remainingLines.push(line);
  }

  // Look for title from "من أنمي <TITLE>" or "لأنمي <TITLE>"
  for (let i = 0; i < remainingLines.length; i++) {
    const l = remainingLines[i];
    const fromAnime = l.match(/(?:من أنمي|لأنمي|أنمي)\s+(.+)$/i);
    if (fromAnime?.[1]) {
      animeTitleAr = fromAnime[1]
        .replace(/(?:بعد|بسبب|إلى|حتى)\s+.+$/, '')
        .replace(/[@#]\S+/g, '')
        .trim();
      headline = l
        .replace(/^(?:عاجل\s*[:：]\s*)/i, '')
        .replace(
          new RegExp(`\\s*(?:من أنمي|لأنمي|أنمي)\\s+${animeTitleAr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'i'),
          ''
        )
        .trim();
      remainingLines.splice(i, 1);
      break;
    }
  }

  // Find standalone Latin title (e.g., TANK CHAIR) and check if adjacent line is short Arabic title
  const filteredLines: string[] = [];
  for (let i = 0; i < remainingLines.length; i++) {
    const l = remainingLines[i];
    if (isLatinTitle(l) && !englishTitle) {
      englishTitle = l
        .replace(/\s*(?:production committee|committee|لجنة الإنتاج).*/i, '')
        .replace(/^[\s:.,\-–—!]+|[\s:.,\-–—!]+$/g, '')
        .trim();
      if (i > 0 && isArabicShortTitle(remainingLines[i - 1]) && !animeTitleAr) {
        animeTitleAr = remainingLines[i - 1];
      }
    } else {
      filteredLines.push(l);
    }
  }

  // Remove animeTitleAr from filteredLines if it was matched
  if (animeTitleAr) {
    const idx = filteredLines.indexOf(animeTitleAr);
    if (idx !== -1) filteredLines.splice(idx, 1);
  }

  // If animeTitleAr not yet set and we have multiple lines, look for a short Arabic title phrase
  if (!animeTitleAr && filteredLines.length > 1) {
    const shortIdx = filteredLines.findIndex(isArabicShortTitle);
    if (shortIdx !== -1) {
      animeTitleAr = filteredLines[shortIdx];
      filteredLines.splice(shortIdx, 1);
    }
  }

  // First remaining line becomes headline/hook
  if (!headline && filteredLines.length > 0) {
    headline = filteredLines[0];
    filteredLines.shift();
  }

  if (!animeTitleAr && headline) {
    animeTitleAr = headline;
  }

  if (!headline || headline.toLowerCase() === animeTitleAr.toLowerCase()) {
    headline = isDelay
      ? `تأجيل رسمي لـ ${episodeNumber}`
      : isEpisode
        ? `موعد عرض ${episodeNumber}`
        : badgeText || 'الكشف عن إعلان وتفاصيل جديدة';
  }

  const animeQuery = (englishTitle || animeTitleAr).slice(0, 80);

  // Clean details: exclude headline, anime title, studio, year, dates, source, CTA, handles
  const normCmp = (v: string) => v.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  const hlNorm = normCmp(headline);
  const titleNorm = normCmp(animeTitleAr);
  const engNorm = englishTitle ? normCmp(englishTitle) : '';
  const studioNorm = studioName ? normCmp(studioName) : '';

  const detailLines = filteredLines.filter((l) => {
    if (!l || l.length < 3) return false;
    const n = normCmp(l);
    if (!n) return false;
    if (n === hlNorm || n === titleNorm || (engNorm && n === engNorm) || (studioNorm && n === studioNorm)) {
      return false;
    }
    return true;
  });

  const details = detailLines.join(' · ').slice(0, 240);

  return {
    isDelay,
    isEpisode,
    isQuote,
    episodeNumber,
    badgeText: badgeText || (isDelay ? 'عاجل · تنبيه تأجيل' : isEpisode ? 'موعد حلقة' : 'خبر عاجل'),
    headline: headline.slice(0, 120),
    animeTitleAr: animeTitleAr.slice(0, 90),
    englishTitle,
    animeQuery,
    previousDateText: previousDateText || undefined,
    releaseDateText: releaseDateText || undefined,
    studioName: studioName || undefined,
    details,
    ctaText: ctaText || (isDelay ? 'ما رأيك بهذا الخبر؟ شاركنا تعليقك!' : 'ما رأيك بهذا الإعلان؟ شاركنا تعليقك!'),
    sourceNote: sourceNote || '',
  };
}

async function convertNewsStaticFree(params: {
  newsText: string;
  preferredTemplate: 'auto' | AiSupportedTemplateKind;
}): Promise<{ draft: AiTemplateDraft; detectedCategoryAr: string; modelUsed: string }> {
  const raw = params.newsText.trim();
  if (!raw) {
    throw new Error('أدخل نص الخبر أولاً لتحويله إلى صورة قالب.');
  }

  let translated = raw;
  const arabicChars = (raw.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latinChars = (raw.match(/[A-Za-z]/g) ?? []).length;
  if (latinChars > arabicChars * 1.4) {
    try {
      const tr = await translateTextToArabicFree(raw.slice(0, 1200), {
        requireMinimumArabic: false,
      });
      if (tr.translated) translated = tr.translated;
    } catch {
      // keep raw text if offline
    }
  }

  const parsed = parseNewsTextToDraftFields(raw, translated);

  let chosenKind: AiSupportedTemplateKind;
  if (params.preferredTemplate !== 'auto') {
    chosenKind = params.preferredTemplate;
  } else if (parsed.isDelay || parsed.isEpisode) {
    chosenKind = 'episode_alert';
  } else if (parsed.isQuote) {
    chosenKind = 'anime_quote';
  } else {
    chosenKind = 'anime_announcement';
  }

  const draft: AiTemplateDraft = {
    id: `static-news-conv-${Date.now()}`,
    templateKind: chosenKind,
    templateLabelAr:
      AI_TEMPLATE_OPTIONS.find((o) => o.id === chosenKind)?.label || 'خبر / إعلان عاجل',
    hookTitle: parsed.animeTitleAr.slice(0, 110),
    reasonAr: 'تم استخراج اسم الأنمي والبوستر وتفاصيل الإعلان تلقائياً وبأعلى دقة.',
    animeQuery: parsed.animeQuery,
    badgeText: parsed.badgeText,
    ribbonText: parsed.isDelay
      ? '🚨 تنبيه عاجل · تأجيل عرض الحلقة'
      : '🔔 موعد نزول الحلقة الجديدة',
    headline: parsed.headline,
    animeTitleAr: parsed.animeTitleAr,
    englishTitle: parsed.englishTitle,
    details: parsed.details,
    episodeNumber: parsed.episodeNumber,
    previousDateText: parsed.previousDateText,
    releaseDateText: parsed.releaseDateText || (parsed.isDelay ? 'يُعلن لاحقاً' : 'قريباً'),
    studioName: parsed.studioName,
    formatLabel: parsed.badgeText?.includes('موسم') ? 'الموسم الثاني' : 'TV أنمي',
    alertMode: parsed.isDelay ? 'delay' : 'release',
    urgencyMode: parsed.isDelay || /(breaking|urgent|عاجل|رسمي)/i.test(raw + translated) ? 'breaking' : 'new',
    ctaText: parsed.ctaText,
    sourceNote: parsed.sourceNote,
    textAlign: 'right',
    socialCaption: [
      `📢 ${parsed.headline} — ${parsed.animeTitleAr}`,
      parsed.releaseDateText ? `📅 موعد العرض: ${parsed.releaseDateText}` : '',
      parsed.studioName ? `🎬 إنتاج استوديو: ${parsed.studioName}` : '',
      parsed.details,
      parsed.ctaText,
      '#أخبار_الأنمي #OtakuFlQma',
    ]
      .filter(Boolean)
      .join('\n\n'),
    suggestedTheme: parsed.isDelay ? 'crimson' : 'gold',
  };

  return {
    draft,
    detectedCategoryAr: parsed.isDelay ? 'تنبيه تأجيل' : parsed.isEpisode ? 'موعد حلقة' : 'خبر أنمي',
    modelUsed: 'الوضع المجاني بدون خادم (GitHub Pages)',
  };
}

export async function requestDailyAiSuggestions(params: {
  token: string | null | undefined;
  seasonLabel: string;
  catalog: AnimeItem[];
  newsItems: LiveAnimeNewsItem[];
  focusTopic?: string;
}): Promise<{ suggestions: AiTemplateDraft[]; dailyAngleAr: string; modelUsed: string }> {
  const bearer = await resolveBearerToken(params.token);

  if (shouldBypassServerTranslate() || !bearer) {
    return generateStaticFreeDailySuggestions({
      seasonLabel: params.seasonLabel,
      catalog: params.catalog,
      newsItems: params.newsItems,
      focusTopic: params.focusTopic,
    });
  }

  const animeCatalogSummaries = params.catalog
    .filter((a) => !a.hidden)
    .slice(0, 14)
    .map((a) => ({
      id: a.id,
      title: getDisplayTitle(a).primary,
      englishTitle: a.title.english || a.title.romaji,
      score: a.crossSource?.unifiedScore ?? a.score ?? null,
      studio: a.studios?.[0] || '',
      genres: a.genres?.slice(0, 3) ?? [],
      weekday: a.weekday,
      episodes: a.episodes,
    }));

  const newsHeadlines = params.newsItems.slice(0, 8).map((n) => ({
    title: n.title,
    summary: n.summary,
    source: n.source,
    imageUrl: n.imageUrl,
  }));

  let res: Response;
  try {
    res = await fetch('/api/admin/ai/daily-suggestions', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({
        dateLabel: new Date().toLocaleDateString('ar-EG', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        }),
        seasonLabel: params.seasonLabel,
        focusTopic: params.focusTopic,
        animeCatalogSummaries,
        newsHeadlines,
      }),
    });
  } catch {
    return generateStaticFreeDailySuggestions({
      seasonLabel: params.seasonLabel,
      catalog: params.catalog,
      newsItems: params.newsItems,
      focusTopic: params.focusTopic,
    });
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json') || res.status === 404 || res.status === 405) {
    return generateStaticFreeDailySuggestions({
      seasonLabel: params.seasonLabel,
      catalog: params.catalog,
      newsItems: params.newsItems,
      focusTopic: params.focusTopic,
    });
  }

  const data = (await res.json()) as {
    suggestions?: AiTemplateDraft[];
    dailyAngleAr?: string;
    modelUsed?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'تعذر توليد مقترحات بوست اليوم عبر Gemini.');
  }
  return {
    suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
    dailyAngleAr: data.dailyAngleAr || 'مقترحات بوست اليوم',
    modelUsed: data.modelUsed || 'gemini-helium',
  };
}

export async function requestNewsToTemplateAi(params: {
  token: string | null | undefined;
  newsText?: string;
  newsUrl?: string;
  preferredTemplate: 'auto' | AiSupportedTemplateKind;
  seasonLabel: string;
}): Promise<{ draft: AiTemplateDraft; detectedCategoryAr: string; modelUsed: string }> {
  const bearer = await resolveBearerToken(params.token);

  if (shouldBypassServerTranslate() || !bearer) {
    return convertNewsStaticFree({
      newsText: params.newsText || params.newsUrl || '',
      preferredTemplate: params.preferredTemplate,
    });
  }

  let res: Response;
  try {
    res = await fetch('/api/admin/ai/news-to-template', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({
        newsText: params.newsText,
        newsUrl: params.newsUrl,
        preferredTemplate: params.preferredTemplate,
        seasonLabel: params.seasonLabel,
      }),
    });
  } catch {
    return convertNewsStaticFree({
      newsText: params.newsText || params.newsUrl || '',
      preferredTemplate: params.preferredTemplate,
    });
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json') || res.status === 404 || res.status === 405) {
    return convertNewsStaticFree({
      newsText: params.newsText || params.newsUrl || '',
      preferredTemplate: params.preferredTemplate,
    });
  }

  const data = (await res.json()) as {
    draft?: AiTemplateDraft;
    detectedCategoryAr?: string;
    modelUsed?: string;
    error?: string;
  };
  if (!res.ok || !data.draft) {
    throw new Error(data.error || 'تعذر تحويل الخبر إلى قالب عبر Gemini.');
  }
  return {
    draft: data.draft,
    detectedCategoryAr: data.detectedCategoryAr || 'خبر أنمي',
    modelUsed: data.modelUsed || 'gemini-helium',
  };
}

function findMatchingCatalogAnime(query: string, catalog: AnimeItem[]): AnimeItem | null {
  const norm = query.trim().toLowerCase();
  if (!norm) return null;
  const exact = catalog.find((item) => {
    const en = (item.title.english || '').toLowerCase();
    const rom = (item.title.romaji || '').toLowerCase();
    const ar = (item.arabicTitle || '').toLowerCase();
    return en === norm || rom === norm || ar === norm;
  });
  if (exact) return exact;

  return (
    catalog.find((item) => {
      const en = (item.title.english || '').toLowerCase();
      const rom = (item.title.romaji || '').toLowerCase();
      const ar = (item.arabicTitle || '').toLowerCase();
      return (
        (en && (en.includes(norm) || norm.includes(en))) ||
        (rom && (rom.includes(norm) || norm.includes(rom))) ||
        (ar && (ar.includes(norm) || norm.includes(ar)))
      );
    }) ?? null
  );
}

async function resolveAnimeItemForDraft(
  query: string,
  catalog: AnimeItem[],
  draft: AiTemplateDraft,
  imageOverride?: string | null
): Promise<AnimeItem> {
  const matched = findMatchingCatalogAnime(query, catalog);
  if (matched) {
    return {
      ...matched,
      coverImage: imageOverride || draft.imageUrl || matched.coverImage,
      arabicTitle: matched.arabicTitle || draft.animeTitleAr,
      arabicSynopsis: draft.details || matched.arabicSynopsis,
    };
  }

  let cover = imageOverride || draft.imageUrl || '';
  let resolvedTitle = draft.englishTitle || query || draft.animeTitleAr;
  if (!cover && query.trim()) {
    try {
      const lookup = await lookupAniListPosterByTitle(query.trim(), catalog);
      if (lookup.imageUrl) cover = lookup.imageUrl;
      if (lookup.titleArOrEn) resolvedTitle = lookup.titleArOrEn;
    } catch {
      // keep synthetic fallback
    }
  }

  const fallbackPool = catalog[0];
  if (!cover && fallbackPool?.coverImage) {
    cover = fallbackPool.coverImage;
  }

  const nowYear = new Date().getFullYear();
  const syntheticSeason: SeasonName = fallbackPool?.season ?? 'WINTER';
  return {
    id: Math.abs(Date.now() % 900000) + 100000,
    title: {
      romaji: resolvedTitle,
      english: draft.englishTitle || resolvedTitle,
      native: null,
    },
    arabicTitle: draft.animeTitleAr || resolvedTitle,
    arabicSynopsis: draft.details || '',
    description: draft.details || '',
    format: draft.formatLabel || 'TV',
    category: 'new',
    genres: ['Action', 'Drama'],
    studios: draft.studioName ? [draft.studioName] : [],
    startDate: { year: nowYear, month: null, day: null },
    datePrecision: 'year',
    weekday: 'tba',
    episodes: null,
    episodesEstimated: true,
    season: syntheticSeason,
    seasonYear: nowYear,
    status: 'RELEASING',
    coverImage: cover || null,
    bannerImage: cover || null,
    popularity: 10000,
    nextAiringAt: null,
    hidden: false,
    pinned: false,
    broadcastOverride: draft.releaseDateText || null,
  };
}

export async function renderAiDraftToTemplateImage(params: {
  draft: AiTemplateDraft;
  catalog: AnimeItem[];
  aspect: SocialAspectPreset;
  themeOverride?: StudioThemeId;
  imageOverride?: string | null;
  seasonLabelAr: string;
  seasonLabelEn: string;
  brand: StudioBrandOptions;
}): Promise<{
  image: RenderedImageResult;
  resolvedImageUrl: string | null;
  studioConfigJson: string;
}> {
  const { draft, catalog, aspect, brand, seasonLabelAr, seasonLabelEn } = params;
  const theme: StudioThemeId = params.themeOverride || draft.suggestedTheme || 'crimson';
  const style = resolveStudioStyle(theme, { ...DEFAULT_STUDIO_STYLE, theme });

  let resolvedImageUrl: string | null = params.imageOverride || draft.imageUrl || null;
  if (!resolvedImageUrl && draft.animeQuery) {
    const matched = findMatchingCatalogAnime(draft.animeQuery, catalog);
    if (matched?.coverImage) {
      resolvedImageUrl = matched.coverImage;
    } else {
      try {
        const lookup = await lookupAniListPosterByTitle(draft.animeQuery, catalog);
        if (lookup.imageUrl) resolvedImageUrl = lookup.imageUrl;
      } catch {
        // leave null
      }
    }
  }

  if (draft.templateKind === 'anime_announcement') {
    const cfg: ExtendedAnimePostConfig = {
      kind: 'anime_announcement',
      animeTitle: draft.animeTitleAr || draft.headline,
      englishTitle: draft.englishTitle,
      posterImageUrl: resolvedImageUrl,
      urgencyMode: draft.urgencyMode || 'breaking',
      badgeText: draft.badgeText || 'خبر عاجل',
      headline: draft.headline,
      subDetails: draft.details,
      releaseDateText: draft.releaseDateText || 'قريباً · يُعلن لاحقاً',
      studioName: draft.studioName || '',
      formatLabel: draft.formatLabel || 'TV أنمي',
      sourceNote: draft.sourceNote || 'المصدر: أخبار الأنمي الرسمية',
      ctaText: draft.ctaText,
      announcementLayout: 'news_flash',
      showAccentStrip: draft.showAccentStrip ?? true,
      showDateChip: draft.showDateChip ?? Boolean(draft.releaseDateText),
      showStudioChip: draft.showStudioChip ?? Boolean(draft.studioName),
      dateLabelText: new Date().toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }),
      seasonLabelAr,
      seasonLabelEn,
      aspect,
      theme,
      style: {
        ...style,
        showFooter: draft.showFooter ?? style.showFooter,
      },
      brand,
    };
    const image = await renderExtendedAnimePostCanvas(cfg);
    const studioConfigJson = JSON.stringify({
      templateTab: 'anime_announcement',
      aspect,
      style,
      socialHandle: brand.socialHandle || '@OtakuFlQma',
      announcementLayout: 'news_flash',
      urgencyMode: cfg.urgencyMode,
      posterUrl: resolvedImageUrl || '',
      animeTitle: cfg.animeTitle,
      englishTitle: cfg.englishTitle || '',
      badgeText: cfg.badgeText,
      headline: cfg.headline,
      details: cfg.subDetails,
      releaseDate: cfg.releaseDateText,
      studio: cfg.studioName,
      format: cfg.formatLabel,
      source: cfg.sourceNote,
      cta: cfg.ctaText,
      dateLabel: cfg.dateLabelText || '',
      showAccentStrip: true,
      showDateChip: cfg.showDateChip,
      showStudioChip: cfg.showStudioChip,
    });
    return { image, resolvedImageUrl, studioConfigJson };
  }

  if (draft.templateKind === 'episode_alert') {
    const isDelay = draft.alertMode === 'delay';
    const cleanPrev =
      draft.previousDateText &&
      draft.previousDateText.trim() &&
      draft.previousDateText.trim() !== 'الموعد السابق'
        ? draft.previousDateText.trim()
        : '';
    const effectiveStyle = {
      ...style,
      showFooter: draft.showFooter ?? style.showFooter,
    };
    const image = await renderEpisodeAlertCanvas({
      mode: isDelay ? 'delay' : 'release',
      animeTitle: draft.animeTitleAr || draft.headline,
      englishTitle: draft.englishTitle,
      episodeNumber: draft.episodeNumber || 'الحلقة القادمة',
      ribbonText: draft.ribbonText,
      headline: draft.headline,
      primaryDate: draft.releaseDateText || (isDelay ? 'يُعلن لاحقاً' : 'قريباً'),
      previousDate: cleanPrev || undefined,
      previousDateLabel: draft.previousDateLabel,
      primaryDateLabel: draft.primaryDateLabel,
      airTimeLabel:
        draft.airTimeLabel !== undefined
          ? draft.airTimeLabel
          : draft.studioName
            ? `استوديو: ${draft.studioName}`
            : undefined,
      noteText: draft.details,
      sourceText: draft.sourceNote ?? '',
      ctaText: draft.ctaText,
      textAlign: draft.textAlign || 'right',
      showRibbon: draft.showRibbon ?? true,
      showEpisodeBadge: draft.showEpisodeBadge ?? true,
      showEnglishTitle: draft.showEnglishTitle ?? true,
      showDateBox: draft.showDateBox ?? true,
      showNote: draft.showNote ?? true,
      showCta: draft.showCta ?? true,
      showSource: draft.showSource ?? true,
      footerVariant: draft.footerVariant || 'compact',
      footerTagline: draft.footerTagline,
      imageUrl: resolvedImageUrl,
      aspect,
      theme,
      style: effectiveStyle,
      brand,
    });
    const studioConfigJson = JSON.stringify({
      templateTab: 'episode_alert',
      aspect,
      style: effectiveStyle,
      socialHandle: brand.socialHandle || '@OtakuFlQma',
      epAlertMode: isDelay ? 'delay' : 'release',
      epAlertAnimeTitle: draft.animeTitleAr || draft.headline,
      epAlertEnglishTitle: draft.englishTitle || '',
      epAlertNumber: draft.episodeNumber || 'الحلقة القادمة',
      epAlertRibbonText: draft.ribbonText || '',
      epAlertHeadline: draft.headline,
      epAlertPrevDate: cleanPrev,
      epAlertPrimaryDate: draft.releaseDateText || (isDelay ? 'يُعلن لاحقاً' : 'قريباً'),
      epAlertPrevLabel: draft.previousDateLabel || '',
      epAlertPrimaryLabel: draft.primaryDateLabel || '',
      epAlertAirTime: draft.airTimeLabel || '',
      epAlertNote: draft.details,
      epAlertSource: draft.sourceNote || '',
      epAlertCta: draft.ctaText,
      epAlertTextAlign: draft.textAlign || 'right',
      epAlertShowRibbon: draft.showRibbon ?? true,
      epAlertShowBadge: draft.showEpisodeBadge ?? true,
      epAlertShowEnglish: draft.showEnglishTitle ?? true,
      epAlertShowDateBox: draft.showDateBox ?? true,
      epAlertShowNote: draft.showNote ?? true,
      epAlertShowCta: draft.showCta ?? true,
      epAlertShowSource: draft.showSource ?? true,
      epAlertFooterVariant: draft.footerVariant || 'compact',
      epAlertFooterTagline: draft.footerTagline || '',
      epAlertImageUrl: resolvedImageUrl || '',
    });
    return { image, resolvedImageUrl, studioConfigJson };
  }

  if (draft.templateKind === 'anime_quote') {
    const image = await renderAnimeQuoteCanvas({
      quoteText: draft.headline || draft.details,
      characterName: draft.quoteCharacter || 'شخصية الأنمي',
      animeTitle: draft.animeTitleAr || draft.englishTitle || 'أنمي مميز',
      episodeLabel: draft.episodeNumber || 'اقتباس اليوم',
      imageUrl: resolvedImageUrl,
      aspect,
      theme,
      style,
      brand,
    });
    const studioConfigJson = JSON.stringify({
      templateTab: 'anime_quote',
      aspect,
      style,
      socialHandle: brand.socialHandle || '@OtakuFlQma',
      quoteText: draft.headline || draft.details,
      quoteCharName: draft.quoteCharacter || 'شخصية الأنمي',
      quoteAnimeTitle: draft.animeTitleAr || draft.englishTitle || '',
      quoteEpisodeLabel: draft.episodeNumber || 'اقتباس اليوم',
      quoteImageUrl: resolvedImageUrl || '',
    });
    return { image, resolvedImageUrl, studioConfigJson };
  }

  if (draft.templateKind === 'before_after_forecast') {
    const pts =
      draft.points && draft.points.length >= 3
        ? [draft.points[0], draft.points[1], draft.points[2]]
        : buildSmartForecastPointsForAnime([], null);
    const image = await renderBeforeAfterForecastCanvas({
      mode: 'forecast',
      badgeText: draft.badgeText || 'توقعات الحلقة القادمة',
      headline: draft.headline,
      animeTitle: draft.animeTitleAr,
      predictionPoints: pts,
      beforeImageUrl: resolvedImageUrl,
      ctaText: draft.ctaText,
      aspect,
      theme,
      style,
      brand,
    });
    const studioConfigJson = JSON.stringify({
      templateTab: 'before_after_forecast',
      aspect,
      style,
      socialHandle: brand.socialHandle || '@OtakuFlQma',
      bafMode: 'forecast',
      bafBadge: draft.badgeText || 'توقعات الحلقة القادمة',
      bafHeadline: draft.headline,
      bafAnimeTitle: draft.animeTitleAr,
      bafPoints: pts,
      bafBeforeImg: resolvedImageUrl || '',
      bafCta: draft.ctaText,
    });
    return { image, resolvedImageUrl, studioConfigJson };
  }

  const animePrimary = await resolveAnimeItemForDraft(
    draft.animeQuery || draft.animeTitleAr,
    catalog,
    draft,
    resolvedImageUrl
  );
  if (!resolvedImageUrl && animePrimary.coverImage) {
    resolvedImageUrl = animePrimary.coverImage;
  }

  if (draft.templateKind === 'three_point_summary') {
    const fallbackPts = buildAutoThreePointsForAnime(animePrimary);
    const pts: [string, string, string] = [
      draft.points?.[0] || fallbackPts[0],
      draft.points?.[1] || fallbackPts[1],
      draft.points?.[2] || fallbackPts[2],
    ];
    const cfg: ExtendedAnimePostConfig = {
      kind: 'three_point_summary',
      anime: animePrimary,
      badgeText: draft.badgeText || 'ملخص سريع · 3 نقاط',
      headlineOverride: draft.headline,
      points: pts,
      verdictText: draft.ctaText || 'الخلاصة: يستحق المشاهدة ⭐',
      showScore: true,
      showMeta: true,
      seasonLabelAr,
      seasonLabelEn,
      aspect,
      theme,
      style,
      brand,
    };
    const image = await renderExtendedAnimePostCanvas(cfg);
    const studioConfigJson = JSON.stringify({
      templateTab: 'three_point_summary',
      aspect,
      style,
      socialHandle: brand.socialHandle || '@OtakuFlQma',
      animeIds: [animePrimary.id],
      tpsBadge: cfg.badgeText,
      tpsHeadline: draft.headline,
      tpsPoints: pts,
      tpsVerdict: cfg.verdictText,
    });
    return { image, resolvedImageUrl, studioConfigJson };
  }

  if (draft.templateKind === 'versus') {
    const secondCandidate =
      catalog.find((c) => c.id !== animePrimary.id && Boolean(c.coverImage)) ?? animePrimary;
    const animeB = draft.secondAnimeQuery
      ? await resolveAnimeItemForDraft(draft.secondAnimeQuery, catalog, {
          ...draft,
          animeTitleAr: draft.secondAnimeQuery,
          englishTitle: draft.secondAnimeQuery,
        })
      : secondCandidate;
    const cfg: AnimePostRenderConfig = {
      kind: 'versus',
      animeA: animePrimary,
      animeB,
      headerBadge: draft.badgeText || 'مواجهة اليوم',
      promptQuestion: draft.headline || 'أيهما تفضل أكثر؟ شاركنا اختيارك!',
      labelA: 'A',
      labelB: 'B',
      showSpecs: true,
      seasonLabelAr,
      seasonLabelEn,
      aspect,
      theme,
      style,
      brand,
    };
    const image = await renderAnimePostCanvas(cfg);
    const studioConfigJson = JSON.stringify({
      templateTab: 'versus',
      aspect,
      style,
      socialHandle: brand.socialHandle || '@OtakuFlQma',
      animeIds: [animePrimary.id, animeB.id],
      versusBadge: cfg.headerBadge,
      versusPrompt: cfg.promptQuestion,
    });
    return { image, resolvedImageUrl, studioConfigJson };
  }

  // Default: spotlight
  const spotlightCfg: AnimePostRenderConfig = {
    kind: 'spotlight',
    anime: animePrimary,
    kickerBadge: draft.badgeText || 'ترشيح أوتاكو في القمة',
    headlineOverride: draft.animeTitleAr || draft.headline,
    synopsisOverride: draft.details,
    showScore: true,
    showAirDate: true,
    showSynopsis: true,
    ctaText: draft.ctaText,
    seasonLabelAr,
    seasonLabelEn,
    aspect,
    theme,
    style,
    brand,
  };
  const image = await renderAnimePostCanvas(spotlightCfg);
  const studioConfigJson = JSON.stringify({
    templateTab: 'spotlight',
    aspect,
    style,
    socialHandle: brand.socialHandle || '@OtakuFlQma',
    animeIds: [animePrimary.id],
    kickerBadge: spotlightCfg.kickerBadge,
    headlineOverride: spotlightCfg.headlineOverride,
    synopsisOverride: spotlightCfg.synopsisOverride,
    ctaText: spotlightCfg.ctaText,
  });
  return { image, resolvedImageUrl, studioConfigJson };
}
