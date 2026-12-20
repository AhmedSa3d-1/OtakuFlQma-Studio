import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export type TranslateTarget = 'title' | 'synopsis' | 'both';

export const DEFAULT_GEMINI_TRANSLATE_MODEL = 'gemini-4-hydrogen';
export const LIGHTEST_GEMINI_TRANSLATE_MODEL = 'gemini-3.5-flash-lite';
export const FAST_GEMINI_TRANSLATE_MODEL = 'gemini-helium';
export const FALLBACK_GEMINI_TRANSLATE_MODEL = 'gemini-3.1-flash-lite';
export const MAX_SOURCE_DESCRIPTION_LENGTH = 4000;
export const MAX_ARABIC_SYNOPSIS_LENGTH = 2400;

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

export interface TranslateAnimeInput {
  target: TranslateTarget;
  title?: string | null;
  nativeTitle?: string | null;
  description?: string | null;
  genres?: string[];
}

export interface TranslateAnimeResult {
  arabicTitle?: string;
  arabicSynopsis?: string;
  modelUsed?: string;
  sourceDescription?: string;
}

export type TranslateErrorCode =
  | 'MISSING_DESCRIPTION'
  | 'DESCRIPTION_TOO_LONG'
  | 'MISSING_CONFIG'
  | 'INVALID_API_KEY'
  | 'INVALID_REQUEST'
  | 'QUOTA_EXCEEDED'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'UNKNOWN_ERROR';

export interface TranslateDeps {
  generateContentFn?: (params: {
    model: string;
    prompt: string;
    systemInstruction: string;
    properties: Record<string, { type: Type; description: string }>;
  }) => Promise<string>;
  sleepFn?: (ms: number) => Promise<void>;
  modelOverride?: string;
}

export class TranslateServiceError extends Error {
  status: number;
  code: TranslateErrorCode;

  constructor(message: string, status = 500, code: TranslateErrorCode = 'UNKNOWN_ERROR') {
    super(message);
    this.name = 'TranslateServiceError';
    this.status = status;
    this.code = code;
  }
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

export function resolveConfiguredTranslationModel(override?: string): string {
  const candidate = (override ?? process.env.GEMINI_TRANSLATE_MODEL ?? '').trim();
  if (!candidate) return DEFAULT_GEMINI_TRANSLATE_MODEL;
  const lower = candidate.toLowerCase();
  if (DEPRECATED_MODELS.has(lower) || lower.startsWith('gemini-1.') || lower.startsWith('gemini-2.0')) {
    return DEFAULT_GEMINI_TRANSLATE_MODEL;
  }
  if (/^gemini-[a-z0-9.-]+$/i.test(candidate)) {
    return candidate;
  }
  return DEFAULT_GEMINI_TRANSLATE_MODEL;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new TranslateServiceError(
      'مفتاح Gemini API غير مُعد على الخادم. يرجى إضافته عبر Settings > Secrets في Google AI Studio.',
      503,
      'MISSING_CONFIG'
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export function stripResidualHtml(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function validateArabicSynopsisOutput(
  rawText: unknown,
  sourceDescription: string
): string {
  if (typeof rawText !== 'string') {
    throw new TranslateServiceError(
      'استجابة خدمة الترجمة غير صالحة أو غير مكتملة. يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new TranslateServiceError(
      'لم تُعد خدمة الترجمة نصًا عربيًا صالحًا. يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  const minLen = sourceDescription.length >= 30 ? 12 : 4;
  if (trimmed.length < minLen || trimmed.length > MAX_ARABIC_SYNOPSIS_LENGTH) {
    throw new TranslateServiceError(
      'جاءت الترجمة بطول غير منطقي مقارنة بالنص الأصلي. يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  const reasonableMaxBySource = Math.max(MAX_ARABIC_SYNOPSIS_LENGTH, sourceDescription.length * 4 + 300);
  if (trimmed.length > reasonableMaxBySource) {
    throw new TranslateServiceError(
      'تجاوز النص المترجم الطول المتوقع للنبذة. يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  // Reject unexpected JSON payloads or code/Markdown wrappers inside the synopsis string
  if (
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    /```/.test(trimmed) ||
    /"arabicSynopsis"\s*:/.test(trimmed) ||
    /(^|\n)\s*#{1,6}\s+/.test(trimmed) ||
    /\*\*[^*]+\*\*/.test(trimmed) ||
    /\[[^\]]+\]\(https?:\/\/[^)]+\)/i.test(trimmed)
  ) {
    throw new TranslateServiceError(
      'أعادت خدمة الترجمة تنسيقًا غير متوقع (JSON أو Markdown). يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  // Reject leaked upstream API error strings
  const lower = trimmed.toLowerCase();
  const errorPatterns = [
    'api_key',
    'permission_denied',
    'resource_exhausted',
    'quota exceeded',
    'rate limit',
    'internal server error',
    'traceback',
    'status code 4',
    'status code 5',
    'unauthenticated',
  ];
  if (errorPatterns.some((pat) => lower.includes(pat))) {
    throw new TranslateServiceError(
      'أعادت خدمة الترجمة رسالة خطأ غير صالحة بدلاً من النبذة. يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  // Verify meaningful Arabic content
  const arabicChars = trimmed.match(/[\u0600-\u06FF]/g) ?? [];
  const latinChars = trimmed.match(/[A-Za-z]/g) ?? [];
  const totalLetters = arabicChars.length + latinChars.length;
  if (arabicChars.length < 6 || (totalLetters > 0 && arabicChars.length / totalLetters < 0.35)) {
    throw new TranslateServiceError(
      'النص الناتج لا يحتوي على ترجمة عربية واضحة وكافية. يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  return trimmed;
}

function sanitizeServerErrorMessage(msg: string): string {
  let clean = msg.replace(/AIza[0-9A-Za-z_-]{15,}/g, '[REDACTED_KEY]');
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey) {
    clean = clean.split(apiKey).join('[REDACTED_KEY]');
  }
  return clean;
}

function isAuthError(err: unknown): boolean {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid_api_key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('unauthorized') ||
    /\b401\b/.test(lower) ||
    /\b403\b/.test(lower)
  );
}

function isQuotaError(err: unknown): boolean {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('insufficient_quota')
  );
}

function isInvalidRequestError(err: unknown): boolean {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    lower.includes('invalid_argument') ||
    lower.includes('bad_request') ||
    lower.includes('malformed') ||
    lower.includes('not_found') ||
    /\b400\b/.test(lower) ||
    /\b404\b/.test(lower)
  );
}

function isRateLimitError(err: unknown): boolean {
  if (isAuthError(err) || isQuotaError(err) || isInvalidRequestError(err)) {
    return false;
  }
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    /\b429\b/.test(lower) ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  );
}

function isHighDemandOrUnavailableError(err: unknown): boolean {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    /\b503\b/.test(lower) ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  );
}

function isNetworkError(err: unknown): boolean {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    lower.includes('network') ||
    lower.includes('fetch failed') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('timeout') ||
    lower.includes('socket hang up')
  );
}

function isTransientFailure(err: unknown): boolean {
  if (isAuthError(err) || isQuotaError(err) || isInvalidRequestError(err)) {
    return false;
  }
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    isRateLimitError(err) ||
    isHighDemandOrUnavailableError(err) ||
    isNetworkError(err) ||
    /\b500\b/.test(lower) ||
    /\b502\b/.test(lower) ||
    /\b504\b/.test(lower) ||
    lower.includes('internal server error')
  );
}

function mapGeminiError(err: unknown): TranslateServiceError {
  if (err instanceof TranslateServiceError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  console.error('[translate] Gemini API error:', sanitizeServerErrorMessage(msg));

  if (isAuthError(err)) {
    return new TranslateServiceError(
      'تعذر التحقق من إعدادات Gemini API على الخادم. يرجى مراجعة المفتاح في Settings > Secrets.',
      403,
      'INVALID_API_KEY'
    );
  }
  if (isQuotaError(err)) {
    return new TranslateServiceError(
      'تم استنفاد حصة الاستخدام المتاحة حاليًا لخدمة Gemini API. يرجى المحاولة لاحقًا أو مراجعة حصة الحساب.',
      429,
      'QUOTA_EXCEEDED'
    );
  }
  if (isInvalidRequestError(err)) {
    return new TranslateServiceError(
      'تعذر تنفيذ طلب الترجمة لعدم توافق البيانات أو النموذج المطلوب مع Gemini API.',
      400,
      'INVALID_REQUEST'
    );
  }
  if (isRateLimitError(err)) {
    return new TranslateServiceError(
      'تم تجاوز حد الطلبات المسموح حاليًا في Gemini API. يرجى الانتظار لحظات ثم إعادة المحاولة.',
      429,
      'RATE_LIMITED'
    );
  }
  if (isHighDemandOrUnavailableError(err)) {
    return new TranslateServiceError(
      'تشهد خدمة الترجمة ضغطًا مؤقتًا حاليًا. يرجى إعادة المحاولة بعد ثوانٍ قليلة.',
      503,
      'SERVICE_UNAVAILABLE'
    );
  }
  if (isNetworkError(err)) {
    return new TranslateServiceError(
      'تعذر الاتصال بخدمة Gemini بسبب خطأ في الشبكة أو انتهاء المهلة. يرجى التحقق والمحاولة مجددًا.',
      502,
      'NETWORK_ERROR'
    );
  }
  return new TranslateServiceError(
    'تعذر إتمام الترجمة عبر Gemini حاليًا. يرجى المحاولة مرة أخرى.',
    502,
    'UNKNOWN_ERROR'
  );
}

async function callTranslationModel(
  ai: GoogleGenAI,
  model: string,
  prompt: string,
  systemInstruction: string,
  properties: Record<string, { type: Type; description: string }>
): Promise<string> {
  const isHydrogen = model === 'gemini-4-hydrogen';
  const isHelium = model === 'gemini-helium';
  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties,
      },
      ...(isHydrogen
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : isHelium
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
          : {}),
    },
  });

  return (response.text ?? '{}').trim();
}

export async function translateAnimeMetadataToArabic(
  input: TranslateAnimeInput,
  deps?: TranslateDeps
): Promise<TranslateAnimeResult> {
  const cleanTitle = input.title?.trim() ?? '';
  const cleanNative = input.nativeTitle?.trim() ?? '';
  const rawDescription = typeof input.description === 'string' ? input.description.trim() : '';

  if ((input.target === 'synopsis' || input.target === 'both') && rawDescription.length > MAX_SOURCE_DESCRIPTION_LENGTH) {
    throw new TranslateServiceError(
      `النص الإنجليزي المصدر طويل جدًا (الحد الأقصى ${MAX_SOURCE_DESCRIPTION_LENGTH} حرف).`,
      400,
      'DESCRIPTION_TOO_LONG'
    );
  }

  const cleanDescription = stripResidualHtml(rawDescription);
  const genresText = (input.genres ?? []).slice(0, 6).join(', ');

  if (input.target === 'title' && !cleanTitle) {
    throw new TranslateServiceError('لا يوجد اسم مصدر لترجمته.', 400, 'MISSING_DESCRIPTION');
  }
  if (input.target === 'synopsis' && !cleanDescription) {
    throw new TranslateServiceError(
      'لا توجد نبذة إنجليزية مصدرية للترجمة. يرجى إدخال الوصف الإنجليزي أولاً.',
      400,
      'MISSING_DESCRIPTION'
    );
  }
  if (input.target === 'both' && !cleanTitle && !cleanDescription) {
    throw new TranslateServiceError('لا توجد بيانات مصدرية لترجمتها.', 400, 'MISSING_DESCRIPTION');
  }

  const ai = deps?.generateContentFn ? null : getGeminiClient();

  const properties: Record<string, { type: Type; description: string }> = {};
  const promptLines: string[] = [
    'أنت محرر ومترجم متخصص في الأنمي لمنصة «OtakuFlQma – أوتاكو في القمة».',
    [
      'المطلوب ترجمة البيانات التالية إلى العربية الفصحى المعاصرة الطبيعية والسلسة وفق الضوابط الصارمة التالية:',
      '1. حافظ على المعنى الأصلي بدقة وتجنب الترجمة الحرفية الركيكة.',
      '2. حافظ على أسماء الشخصيات والأماكن والمنظمات والمصطلحات الخاصة دون تحريف أو تغيير معناها.',
      '3. لا تضف أي معلومات مختلقة أو غير موجودة في النص الأصلي.',
      '4. تجنب إضافة أي حرق للأحداث (Spoilers) غير مذكور في النص الأصلي.',
      '5. تجنب اللغة الدعائية أو المبالغات الإنشائية غير الموجودة في النص الأصلي.',
      '6. أعد النبذة العربية الصافية فقط دون أي مقدمات أو شروحات أو علامات Markdown أو تنسيقات إضافية.',
    ].join('\n'),
  ];

  if (genresText) {
    promptLines.push(`التصنيفات المرجعية (للسياق فقط): ${genresText}`);
  }

  const wantTitle = (input.target === 'title' || input.target === 'both') && Boolean(cleanTitle);
  const wantSynopsis =
    (input.target === 'synopsis' || input.target === 'both') && Boolean(cleanDescription);

  if (wantTitle) {
    properties.arabicTitle = {
      type: Type.STRING,
      description:
        'Arabic localized anime title, concise, natural, without surrounding quotes or extra notes.',
    };
    promptLines.push(`الاسم الأصلي المرجعي: ${cleanTitle.slice(0, 300)}`);
    if (cleanNative) {
      promptLines.push(`الاسم الياباني المرجعي: ${cleanNative.slice(0, 200)}`);
    }
  } else if (cleanTitle) {
    promptLines.push(`اسم الأنمي المرجعي (للسياق فقط): ${cleanTitle.slice(0, 300)}`);
  }

  if (wantSynopsis) {
    properties.arabicSynopsis = {
      type: Type.STRING,
      description:
        'Natural Modern Standard Arabic synopsis faithful to the original English description, preserving character and location names, free of literal awkwardness, fabricated details, spoilers, promotional hype, markdown, or extra notes.',
    };
    promptLines.push(`النبذة الإنجليزية الأصلية:\n${cleanDescription}`);
  }

  const prompt = promptLines.join('\n\n');
  const systemInstruction =
    'You are a professional Arabic anime editor and translator. Translate the provided English anime synopsis into natural Modern Standard Arabic. Preserve exact meaning as well as character and location names. Avoid literal translation, fabricated information, unmentioned spoilers, promotional language, Markdown, or commentary. Return only the requested JSON schema object.';

  const primaryModel = resolveConfiguredTranslationModel(deps?.modelOverride);
  const secondaryModel =
    primaryModel === FALLBACK_GEMINI_TRANSLATE_MODEL
      ? DEFAULT_GEMINI_TRANSLATE_MODEL
      : FALLBACK_GEMINI_TRANSLATE_MODEL;

  const attempts: Array<{ model: string; delayMs: number }> = [
    { model: primaryModel, delayMs: 0 },
    { model: secondaryModel, delayMs: 700 },
    { model: secondaryModel, delayMs: 1400 },
  ];

  const sleep = deps?.sleepFn ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let rawJson: string | null = null;
  let modelUsed = primaryModel;
  let lastError: unknown = null;

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      rawJson = deps?.generateContentFn
        ? await deps.generateContentFn({
            model: attempt.model,
            prompt,
            systemInstruction,
            properties,
          })
        : await callTranslationModel(ai!, attempt.model, prompt, systemInstruction, properties);
      modelUsed = attempt.model;
      break;
    } catch (err) {
      lastError = err;
      if (!isTransientFailure(err)) {
        throw mapGeminiError(err);
      }
    }
  }

  if (rawJson === null) {
    throw mapGeminiError(lastError);
  }

  let parsed: { arabicTitle?: unknown; arabicSynopsis?: unknown };
  try {
    parsed = JSON.parse(rawJson) as { arabicTitle?: unknown; arabicSynopsis?: unknown };
  } catch {
    throw new TranslateServiceError(
      'استجابة خدمة الترجمة غير صالحة أو غير متوافقة. يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TranslateServiceError(
      'استجابة خدمة الترجمة غير صالحة. يرجى إعادة المحاولة.',
      502,
      'INVALID_RESPONSE'
    );
  }

  const result: TranslateAnimeResult = {
    modelUsed,
    sourceDescription: rawDescription,
  };

  if (wantTitle) {
    if (typeof parsed.arabicTitle !== 'string' || !parsed.arabicTitle.trim()) {
      throw new TranslateServiceError(
        'لم تُعد خدمة الترجمة عنوانًا عربيًا صالحًا. يرجى إعادة المحاولة.',
        502,
        'INVALID_RESPONSE'
      );
    }
    result.arabicTitle = parsed.arabicTitle.trim().slice(0, 200);
  }

  if (wantSynopsis) {
    result.arabicSynopsis = validateArabicSynopsisOutput(parsed.arabicSynopsis, cleanDescription);
  }

  return result;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function createTranslationRateLimiter(options?: {
  maxRequests?: number;
  windowMs?: number;
  nowFn?: () => number;
}) {
  const maxRequests = options?.maxRequests ?? 10;
  const windowMs = options?.windowMs ?? 60_000;
  const nowFn = options?.nowFn ?? (() => Date.now());
  const buckets = new Map<string, number[]>();

  return {
    check(key: string): RateLimitCheckResult {
      const now = nowFn();
      const cutoff = now - windowMs;
      const existing = buckets.get(key) ?? [];
      const active = existing.filter((ts) => ts > cutoff);

      if (active.length >= maxRequests) {
        const oldest = active[0] ?? now;
        const retryAfterMs = Math.max(1000, oldest + windowMs - now);
        buckets.set(key, active);
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        };
      }

      active.push(now);
      buckets.set(key, active);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

