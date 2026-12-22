import { GoogleGenAI } from '@google/genai';
import net from 'node:net';
import { TranslateServiceError } from './translate';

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
  socialCaption: string;
  suggestedTheme: AiSuggestedTheme;
  imageUrl?: string;
}

export interface DailySuggestionsRequest {
  dateLabel?: string;
  seasonLabel?: string;
  animeCatalogSummaries?: Array<{
    id?: number;
    title: string;
    englishTitle?: string;
    score?: number | null;
    studio?: string;
    genres?: string[];
    weekday?: string;
    episodes?: number | null;
  }>;
  newsHeadlines?: Array<{
    title: string;
    summary?: string;
    source?: string;
    imageUrl?: string;
  }>;
  focusTopic?: string;
}

export interface NewsToTemplateRequest {
  newsText?: string;
  newsUrl?: string;
  preferredTemplate?: 'auto' | AiSupportedTemplateKind;
  seasonLabel?: string;
}

export const FREE_GEMINI_AI_MODEL = 'gemini-helium';
export const MAX_NEWS_TEXT_LENGTH = 4500;

const ALLOWED_NEWS_HOSTS = new Set([
  'myanimelist.net',
  'www.myanimelist.net',
  'animecorner.me',
  'www.animecorner.me',
  'animenewsnetwork.com',
  'www.animenewsnetwork.com',
  'crunchyroll.com',
  'www.crunchyroll.com',
  'natalie.mu',
  'comicbook.com',
  'www.comicbook.com',
]);

const VALID_TEMPLATES = new Set<AiSupportedTemplateKind>([
  'anime_announcement',
  'episode_alert',
  'spotlight',
  'three_point_summary',
  'anime_quote',
  'versus',
  'before_after_forecast',
]);

const VALID_THEMES = new Set<AiSuggestedTheme>([
  'crimson',
  'gold',
  'cyber',
  'sunset',
  'royal_violet',
  'emerald',
  'sakura',
  'obsidian',
]);

const TEMPLATE_LABEL_AR: Record<AiSupportedTemplateKind, string> = {
  anime_announcement: 'خبر / إعلان عاجل',
  episode_alert: 'موعد / تأجيل حلقة',
  spotlight: 'أنمي مميز اليوم',
  three_point_summary: 'ملخص 3 نقاط',
  anime_quote: 'اقتباس أنمي',
  versus: 'مواجهة VS',
  before_after_forecast: 'توقعات الحلقة / قبل وبعد',
};

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new TranslateServiceError(
      'مفتاح Gemini API غير مُعد على الخادم. أضفه عبر Settings > Secrets لتشغيل المساعد الذكي.',
      503,
      'MISSING_CONFIG'
    );
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipType = net.isIP(lower);
  if (ipType === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  }
  if (ipType === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

function decodeHtmlMeta(val: string): string {
  return val
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function extractSafeAnimeNewsFromUrl(
  rawUrl: string
): Promise<{ title: string; description: string; imageUrl: string; sourceHost: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new TranslateServiceError('رابط الخبر غير صالح. أدخل رابطاً يبدأ بـ https://', 400, 'INVALID_REQUEST');
  }

  if (parsed.protocol !== 'https:') {
    throw new TranslateServiceError('يُسمح بروابط HTTPS الآمنة فقط.', 400, 'INVALID_REQUEST');
  }

  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrLoopbackHost(host) || !ALLOWED_NEWS_HOSTS.has(host)) {
    throw new TranslateServiceError(
      'يُسمح بجلب الروابط من مواقع أخبار الأنمي المعتمدة فقط (MyAnimeList, AnimeCorner, ANN, Crunchyroll, Natalie). يمكنك نسخ نص الخبر ولصقه مباشرة هنا.',
      400,
      'INVALID_REQUEST'
    );
  }

  const res = await fetch(parsed.toString(), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; OtakuFlQmaStudio/1.0)',
      Accept: 'text/html,application/xhtml+xml',
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new TranslateServiceError(
      'تعذر قراءة صفحة الخبر من الرابط. انسخ نص الخبر والصقه مباشرة.',
      502,
      'NETWORK_ERROR'
    );
  }

  const html = (await res.text()).slice(0, 120_000);
  const ogTitle =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ||
    '';
  const ogDesc =
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    '';
  const ogImage =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || '';

  return {
    title: decodeHtmlMeta(ogTitle),
    description: decodeHtmlMeta(ogDesc),
    imageUrl: /^https:\/\//i.test(ogImage.trim()) ? ogImage.trim() : '',
    sourceHost: host.replace(/^www\./, ''),
  };
}

function extractTextFromInteraction(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const joined = obj.outputs
      .map((o) => (typeof o?.text === 'string' ? o.text : ''))
      .join('')
      .trim();
    if (joined) return joined;
  }
  return '';
}

function mapInteractionError(err: unknown): TranslateServiceError {
  if (err instanceof TranslateServiceError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  console.error('[ai-studio] Gemini error:', msg.replace(/AIza[0-9A-Za-z_-]{15,}/g, '[REDACTED]'));

  if (lower.includes('api_key') || lower.includes('permission_denied') || /\b(401|403)\b/.test(lower)) {
    return new TranslateServiceError(
      'تعذر التحقق من مفتاح Gemini API على الخادم.',
      403,
      'INVALID_API_KEY'
    );
  }
  if (lower.includes('quota') || lower.includes('resource_exhausted')) {
    return new TranslateServiceError(
      'تم الوصول مؤقتاً للحد المجاني لطلبات Gemini API. أعد المحاولة بعد قليل.',
      429,
      'QUOTA_EXCEEDED'
    );
  }
  if (/\b429\b/.test(lower) || lower.includes('rate limit')) {
    return new TranslateServiceError(
      'طلبات كثيرة متتالية. انتظر ثوانٍ قليلة ثم أعد المحاولة.',
      429,
      'RATE_LIMITED'
    );
  }
  return new TranslateServiceError(
    'تعذر توليد المقترح عبر Gemini حاليًا. حاول مرة أخرى.',
    502,
    'SERVICE_UNAVAILABLE'
  );
}

function sanitizeDraft(raw: Record<string, unknown>, idx: number): AiTemplateDraft {
  const kindRaw = String(raw.templateKind || 'anime_announcement') as AiSupportedTemplateKind;
  const templateKind: AiSupportedTemplateKind = VALID_TEMPLATES.has(kindRaw)
    ? kindRaw
    : 'anime_announcement';

  const themeRaw = String(raw.suggestedTheme || 'crimson') as AiSuggestedTheme;
  const suggestedTheme: AiSuggestedTheme = VALID_THEMES.has(themeRaw) ? themeRaw : 'crimson';

  const str = (key: string, maxLen: number, fallback = '') => {
    const v = raw[key];
    return typeof v === 'string' && v.trim() ? v.trim().slice(0, maxLen) : fallback;
  };

  const points = Array.isArray(raw.points)
    ? raw.points
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .map((p) => p.trim().slice(0, 140))
        .slice(0, 3)
    : undefined;

  const rawHeadline = str('headline', 140, 'أبرز أخبار وترشيحات الأنمي اليوم');
  const rawTitle = str('animeTitleAr', 120, rawHeadline);
  let rawEnglish = str('englishTitle', 120);
  if (rawEnglish) {
    rawEnglish = rawEnglish
      .replace(/\s*(?:production committee|committee|لجنة الإنتاج|لجنة انتاج).*/i, '')
      .replace(/^[\s:.,\-–—!]+|[\s:.,\-–—!]+$/g, '')
      .trim();
  }
  const cleanEnglish =
    rawEnglish && rawEnglish.trim().toLowerCase() !== rawTitle.trim().toLowerCase()
      ? rawEnglish
      : undefined;
  const rawPrevDate = str('previousDateText', 60);
  const cleanPrevDate =
    rawPrevDate && rawPrevDate !== 'الموعد السابق' ? rawPrevDate : undefined;

  let rawQuery = str('animeQuery', 120, cleanEnglish || rawTitle || 'Anime');
  if (rawQuery) {
    rawQuery = rawQuery
      .replace(/\s*(?:production committee|committee|لجنة الإنتاج|لجنة انتاج).*/i, '')
      .replace(/^[\s:.,\-–—!]+|[\s:.,\-–—!]+$/g, '')
      .trim();
  }

  return {
    id: `ai-draft-${Date.now()}-${idx}`,
    templateKind,
    templateLabelAr: TEMPLATE_LABEL_AR[templateKind],
    hookTitle: str('hookTitle', 120, 'مقترح بوست اليوم'),
    reasonAr: str('reasonAr', 220, 'محتوى جاهز للنشر بجودة عالية وتفاعل قوي.'),
    animeQuery: rawQuery,
    secondAnimeQuery: str('secondAnimeQuery', 120) || undefined,
    badgeText: str('badgeText', 50, templateKind === 'anime_announcement' ? 'خبر عاجل' : 'بوست اليوم'),
    headline: rawHeadline,
    animeTitleAr: rawTitle,
    englishTitle: cleanEnglish,
    details: str('details', 380, ''),
    releaseDateText: str('releaseDateText', 60) || undefined,
    previousDateText: cleanPrevDate,
    episodeNumber: str('episodeNumber', 40) || undefined,
    studioName: str('studioName', 60) || undefined,
    formatLabel: str('formatLabel', 40) || undefined,
    quoteCharacter: str('quoteCharacter', 60) || undefined,
    points: points && points.length > 0 ? points : undefined,
    urgencyMode: raw.urgencyMode === 'breaking' ? 'breaking' : 'new',
    alertMode: raw.alertMode === 'delay' ? 'delay' : 'release',
    ctaText: str('ctaText', 100, 'ما رأيكم؟ شاركونا توقعاتكم في التعليقات!'),
    sourceNote: str('sourceNote', 100) || undefined,
    socialCaption: str('socialCaption', 900, rawHeadline + '\n\n#أنمي #OtakuFlQma'),
    suggestedTheme,
  };
}

const DRAFT_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    templateKind: {
      type: 'string',
      enum: [
        'anime_announcement',
        'episode_alert',
        'spotlight',
        'three_point_summary',
        'anime_quote',
        'versus',
        'before_after_forecast',
      ],
    },
    hookTitle: { type: 'string' },
    reasonAr: { type: 'string' },
    animeQuery: { type: 'string' },
    secondAnimeQuery: { type: 'string' },
    badgeText: { type: 'string' },
    headline: { type: 'string' },
    animeTitleAr: { type: 'string' },
    englishTitle: { type: 'string' },
    details: { type: 'string' },
    releaseDateText: { type: 'string' },
    previousDateText: { type: 'string' },
    episodeNumber: { type: 'string' },
    studioName: { type: 'string' },
    formatLabel: { type: 'string' },
    quoteCharacter: { type: 'string' },
    points: { type: 'array', items: { type: 'string' } },
    urgencyMode: { type: 'string', enum: ['breaking', 'new'] },
    alertMode: { type: 'string', enum: ['release', 'delay'] },
    ctaText: { type: 'string' },
    sourceNote: { type: 'string' },
    socialCaption: { type: 'string' },
    suggestedTheme: {
      type: 'string',
      enum: ['crimson', 'gold', 'cyber', 'sunset', 'royal_violet', 'emerald', 'sakura', 'obsidian'],
    },
  },
  required: [
    'templateKind',
    'hookTitle',
    'reasonAr',
    'animeQuery',
    'badgeText',
    'headline',
    'animeTitleAr',
    'details',
    'ctaText',
    'socialCaption',
    'suggestedTheme',
  ],
};

export async function generateDailyPostSuggestionsWithGemini(
  reqData: DailySuggestionsRequest
): Promise<{ suggestions: AiTemplateDraft[]; dailyAngleAr: string; modelUsed: string }> {
  const ai = getAiClient();
  const todayLabel = reqData.dateLabel?.trim() || new Date().toLocaleDateString('ar-EG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const seasonLabel = reqData.seasonLabel?.trim() || 'الموسم الحالي';
  const catalogList = (reqData.animeCatalogSummaries || []).slice(0, 14);
  const newsList = (reqData.newsHeadlines || []).slice(0, 8);
  const focusTopic = reqData.focusTopic?.trim().slice(0, 200) || '';

  const systemInstruction = [
    'أنت المدير الإبداعي لمنصة الأنمي العربية «OtakuFlQma – أوتاكو في القمة».',
    'مهمتك اقتراح 4 بوستات يومية جاهزة للتصميم والنشر باستخدام قوالب الاستوديو المتاحة.',
    'نوّع القوالب دائماً ولا تكرر نفس القالب أكثر من مرة في نفس الدفعة (اختر مثلاً: خبر عاجل/إعلان، موعد/تأجيل حلقة، أنمي مميز أو ملخص 3 نقاط، مواجهة VS أو اقتباس أو توقعات).',
    'يجب أن تكون كل النصوص المعروضة على التصميم (badgeText, headline, animeTitleAr, details, ctaText, socialCaption) باللغة العربية المعاصرة الجذابة والمختصرة لتناسب تصميم الصور (1080×1350)، بينما يظل animeQuery و englishTitle بالاسم الإنجليزي الدقيق لتسهيل مطابقة البوستر من قاعدة AniList.',
    'في قالب versus، ضع اسم الأنمي الأول في animeQuery واسم المنافس في secondAnimeQuery.',
    'أعد كائن JSON مطابقاً للمخطط فقط بدون أي نص خارجي.',
  ].join('\n');

  const inputPrompt = [
    `تاريخ اليوم: ${todayLabel}`,
    `الموسم النشط: ${seasonLabel}`,
    focusTopic ? `تفضيل أو فكرة اليوم المطلوبة من المستخدم: ${focusTopic}` : null,
    newsList.length > 0
      ? `أحدث أخبار الأنمي المباشرة:\n${newsList
          .map((n, i) => `${i + 1}. ${n.title}${n.source ? ` (${n.source})` : ''}${n.summary ? ` — ${n.summary.slice(0, 140)}` : ''}`)
          .join('\n')}`
      : null,
    catalogList.length > 0
      ? `أبرز أنميات الكتالوج المتاحة في الموسم:\n${catalogList
          .map(
            (a) =>
              `- ${a.title}${a.englishTitle ? ` (${a.englishTitle})` : ''} | تقييم: ${a.score ?? 'غير محدد'} | استوديو: ${a.studio || 'غير محدد'} | يوم العرض: ${a.weekday || 'غير محدد'}`
          )
          .join('\n')}`
      : null,
    'اقترح 4 أفكار بوستات قوية لليوم مع تعبئة كل الحقول اللازمة لكل قالب مباشرة.',
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: FREE_GEMINI_AI_MODEL,
      system_instruction: systemInstruction,
      input: inputPrompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            dailyAngleAr: { type: 'string' },
            suggestions: {
              type: 'array',
              items: DRAFT_ITEM_SCHEMA,
            },
          },
          required: ['dailyAngleAr', 'suggestions'],
        },
      },
    });

    const rawText = extractTextFromInteraction(interaction);
    const parsed = JSON.parse(rawText) as {
      dailyAngleAr?: unknown;
      suggestions?: Array<Record<string, unknown>>;
    };
    const list = Array.isArray(parsed?.suggestions) ? parsed.suggestions : [];
    if (list.length === 0) {
      throw new TranslateServiceError('لم يُعد المساعد الذكي مقترحات صالحة. أعد المحاولة.', 502, 'INVALID_RESPONSE');
    }

    const suggestions = list.slice(0, 5).map((item, i) => {
      const draft = sanitizeDraft(item, i);
      // Match news image if headline corresponds to a supplied news item
      const matchedNews = newsList.find((n) =>
        draft.animeQuery && n.title.toLowerCase().includes(draft.animeQuery.toLowerCase().split(' ')[0] || '')
      );
      if (matchedNews?.imageUrl && !draft.imageUrl) {
        draft.imageUrl = matchedNews.imageUrl;
      }
      return draft;
    });

    return {
      dailyAngleAr:
        typeof parsed.dailyAngleAr === 'string' && parsed.dailyAngleAr.trim()
          ? parsed.dailyAngleAr.trim()
          : `خطة بوستات اليوم (${todayLabel})`,
      suggestions,
      modelUsed: FREE_GEMINI_AI_MODEL,
    };
  } catch (err) {
    throw mapInteractionError(err);
  }
}

export async function convertNewsToTemplateWithGemini(
  reqData: NewsToTemplateRequest
): Promise<{ draft: AiTemplateDraft; detectedCategoryAr: string; modelUsed: string }> {
  let newsText = (reqData.newsText || '').trim();
  let extractedImageUrl = '';
  let sourceHost = '';

  if (reqData.newsUrl && reqData.newsUrl.trim()) {
    const extracted = await extractSafeAnimeNewsFromUrl(reqData.newsUrl.trim());
    sourceHost = extracted.sourceHost;
    extractedImageUrl = extracted.imageUrl;
    const combinedUrlText = [extracted.title, extracted.description].filter(Boolean).join('\n');
    if (combinedUrlText) {
      newsText = newsText ? `${newsText}\n\n${combinedUrlText}` : combinedUrlText;
    }
  }

  if (!newsText || newsText.length < 6) {
    throw new TranslateServiceError('أدخل نص الخبر أو رابطاً صالحاً لتحويله إلى صورة قالب.', 400, 'MISSING_DESCRIPTION');
  }
  if (newsText.length > MAX_NEWS_TEXT_LENGTH) {
    newsText = newsText.slice(0, MAX_NEWS_TEXT_LENGTH);
  }

  const preferred =
    reqData.preferredTemplate && reqData.preferredTemplate !== 'auto'
      ? reqData.preferredTemplate
      : null;

  const ai = getAiClient();
  const systemInstruction = [
    'أنت محرر أخبار أنمي ومصمم محتوى بصري لمنصة «OtakuFlQma – أوتاكو في القمة».',
    'تستقبل خبراً (بالعربية أو الإنجليزية) وتُحوّله إلى بيانات منظمة جاهزة للرسم فوراً على أحد قوالب الاستوديو.',
    preferred
      ? `يجب أن يكون templateKind هو "${preferred}" حصراً.`
      : 'اختر أنسب قالب تلقائياً: استخدم episode_alert إذا كان الخبر عن موعد حلقة أو تأجيل/توقف؛ واستخدم anime_announcement للأخبار العاجلة والمواسم الجديدة والأفلام والبوسترات؛ واستخدم three_point_summary للتحليلات أو ملخصات الأنمي؛ واستخدم before_after_forecast للتوقعات والمقارنات؛ واستخدم anime_quote إذا كان اقتباساً.',
    'ترجم العنوان والتفاصيل إلى عربية احترافية مختصرة تناسب البطاقات البصرية (عنوان headline في سطر قصير مثل "تأجيل رسمي للحلقة 13" بدون تكرار اسم الأنمي الموجود في animeTitleAr، وتفاصيل details في سطرين موجزين بدون تكرار التواريخ أو المصدر أو السؤال التفاعلي أو اليوزر @OtakuFlQma).',
    'ضع الموعد السابق الفعلي في previousDateText والموعد الجديد الفعلي في releaseDateText (لا تضع أبداً عبارات مثل "الموعد السابق" داخل القيمة).',
    'استخرج animeQuery بالاسم الإنجليزي أو الروماجي الرسمي للأنمي لجلبه تلقائياً من AniList، وضع englishTitle فقط إذا كان مختلفاً عن animeTitleAr.',
    'إذا كان الخبر عن تأجيل، اجعل alertMode = "delay" و urgencyMode = "breaking" واجعل badgeText مثلاً "عاجل · تأجيل".',
    'أعد JSON مطابقاً للمخطط فقط بدون أي نص خارجي.',
  ].join('\n');

  const inputPrompt = [
    reqData.seasonLabel ? `الموسم الحالي للرجوع إليه: ${reqData.seasonLabel}` : null,
    sourceHost ? `مصدر الرابط: ${sourceHost}` : null,
    `نص الخبر المرسل:\n${newsText}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: FREE_GEMINI_AI_MODEL,
      system_instruction: systemInstruction,
      input: inputPrompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detectedCategoryAr: { type: 'string' },
            draft: DRAFT_ITEM_SCHEMA,
          },
          required: ['detectedCategoryAr', 'draft'],
        },
      },
    });

    const rawText = extractTextFromInteraction(interaction);
    const parsed = JSON.parse(rawText) as {
      detectedCategoryAr?: unknown;
      draft?: Record<string, unknown>;
    };
    if (!parsed?.draft || typeof parsed.draft !== 'object') {
      throw new TranslateServiceError('تعذر تحليل الخبر إلى قالب. حاول صياغة الخبر بشكل أوضح.', 502, 'INVALID_RESPONSE');
    }

    const draft = sanitizeDraft(parsed.draft, 0);
    if (preferred) {
      draft.templateKind = preferred;
      draft.templateLabelAr = TEMPLATE_LABEL_AR[preferred];
    }
    if (extractedImageUrl) {
      draft.imageUrl = extractedImageUrl;
    }
    if (sourceHost && !draft.sourceNote) {
      draft.sourceNote = `المصدر: ${sourceHost}`;
    }

    return {
      draft,
      detectedCategoryAr:
        typeof parsed.detectedCategoryAr === 'string' && parsed.detectedCategoryAr.trim()
          ? parsed.detectedCategoryAr.trim()
          : 'خبر أنمي',
      modelUsed: FREE_GEMINI_AI_MODEL,
    };
  } catch (err) {
    throw mapInteractionError(err);
  }
}
