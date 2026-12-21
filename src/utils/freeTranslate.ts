export interface FreeTranslateMetadataResult {
  arabicTitle?: string;
  arabicSynopsis?: string;
  model: string;
  sourceDescription?: string;
  saved: boolean;
}

const GOOGLE_CHUNK_LIMIT = 1400;
const MYMEMORY_CHUNK_LIMIT = 450;

/**
 * Returns true when running on a static host (like GitHub Pages) that has no Express /api backend.
 */
export function shouldBypassServerTranslate(): boolean {
  if (typeof window === 'undefined') return false;
  const host = (window.location.hostname || '').toLowerCase();
  return host.endsWith('.github.io') || host === 'github.io' || window.location.protocol === 'file:';
}

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  return false;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

/**
 * Cleans HTML markup and AniList/MAL trailing "(Source: ...)" boilerplate while keeping paragraphs.
 */
export function cleanSourceTextForTranslate(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/\s*p\s*>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');

  text = decodeHtmlEntities(text);

  // Strip trailing "(Source: AniList)" / "[Written by MAL Rewrite]" style attributions.
  text = text
    .replace(/\s*\(\s*Source\s*:[^)]*\)\s*$/i, '')
    .replace(/\s*\[\s*Written\s+by\s+[^\]]*\]\s*$/i, '');

  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitParagraphIntoChunks(paragraph: string, maxLen: number): string[] {
  if (paragraph.length <= maxLen) return [paragraph];

  const chunks: string[] = [];
  const sentences = paragraph.split(/(?<=[.!?؟!。])\s+/);
  let current = '';

  for (const sentence of sentences) {
    if (!sentence) continue;
    if (sentence.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = sentence.split(/\s+/);
      let wordBuf = '';
      for (const word of words) {
        const candidate = wordBuf ? `${wordBuf} ${word}` : word;
        if (candidate.length > maxLen && wordBuf) {
          chunks.push(wordBuf);
          wordBuf = word;
        } else {
          wordBuf = candidate;
        }
      }
      if (wordBuf) chunks.push(wordBuf);
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > maxLen && current) {
      chunks.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

function countArabicChars(text: string): number {
  return (text.match(/[\u0600-\u06FF]/g) ?? []).length;
}

async function translateParagraphsWith(
  text: string,
  maxLen: number,
  translateChunk: (chunk: string, signal?: AbortSignal) => Promise<string>,
  signal?: AbortSignal
): Promise<string> {
  const paragraphs = text.split(/\n+/);
  const translatedParagraphs: string[] = [];

  for (const rawPara of paragraphs) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const para = rawPara.trim();
    if (!para) continue;
    const chunks = splitParagraphIntoChunks(para, maxLen);
    const translatedChunks: string[] = [];
    for (const chunk of chunks) {
      const part = await translateChunk(chunk, signal);
      if (part.trim()) translatedChunks.push(part.trim());
    }
    if (translatedChunks.length > 0) {
      translatedParagraphs.push(translatedChunks.join(' '));
    }
  }

  return translatedParagraphs.join('\n\n').trim();
}

async function fetchGoogleChunk(chunk: string, signal?: AbortSignal): Promise<string> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ar&dt=t&q=${encodeURIComponent(chunk)}`;
  const res = await fetch(url, { method: 'GET', signal });
  if (!res.ok) {
    throw new Error(`Google Translate HTTP ${res.status}`);
  }
  const data = (await res.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error('Google Translate unexpected payload');
  }
  const parts = data[0] as unknown[];
  const out = parts
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('')
    .trim();
  if (!out) {
    throw new Error('Google Translate returned empty output');
  }
  return out;
}

async function fetchMyMemoryChunk(chunk: string, signal?: AbortSignal): Promise<string> {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=en|ar`;
  const res = await fetch(url, { method: 'GET', signal });
  if (!res.ok) {
    throw new Error(`MyMemory HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    responseStatus?: number;
    responseData?: { translatedText?: string };
  };
  const translated =
    typeof data?.responseData?.translatedText === 'string'
      ? data.responseData.translatedText.trim()
      : '';
  if (
    data?.responseStatus !== 200 ||
    !translated ||
    translated.toUpperCase().includes('MYMEMORY WARNING')
  ) {
    throw new Error('MyMemory returned unavailable or quota response');
  }
  return decodeHtmlEntities(translated);
}

/**
 * Translates text into Arabic directly from the browser using free CORS-enabled endpoints
 * (Google Translate gtx primary, MyMemory secondary). Requires no API keys.
 */
export async function translateTextToArabicFree(
  text: string,
  options?: { signal?: AbortSignal; requireMinimumArabic?: boolean }
): Promise<{ translated: string; provider: string }> {
  const cleaned = cleanSourceTextForTranslate(text);
  if (!cleaned) {
    throw new Error('لا يوجد نص صالح للترجمة.');
  }

  const minArabic = options?.requireMinimumArabic ? 4 : 1;

  // Skip remote call if the text is already overwhelmingly Arabic
  const alreadyArabic = countArabicChars(cleaned);
  const latinChars = (cleaned.match(/[A-Za-z]/g) ?? []).length;
  if (alreadyArabic >= 4 && latinChars < 3) {
    return { translated: cleaned, provider: 'النص عربي بالفعل' };
  }

  const providers: Array<{
    name: string;
    maxLen: number;
    fn: (chunk: string, signal?: AbortSignal) => Promise<string>;
  }> = [
    { name: 'Google Translate (مجاني)', maxLen: GOOGLE_CHUNK_LIMIT, fn: fetchGoogleChunk },
    { name: 'MyMemory (مجاني)', maxLen: MYMEMORY_CHUNK_LIMIT, fn: fetchMyMemoryChunk },
  ];

  let lastError: unknown = null;
  for (const provider of providers) {
    try {
      const translated = await translateParagraphsWith(
        cleaned,
        provider.maxLen,
        provider.fn,
        options?.signal
      );
      if (translated && countArabicChars(translated) >= minArabic) {
        return { translated, provider: provider.name };
      }
    } catch (err) {
      if (isAbortError(err)) throw err;
      lastError = err;
    }
  }

  if (lastError instanceof Error) {
    throw new Error(
      'تعذر إتمام الترجمة المجانية حاليًا من المتصفح. تحقق من الاتصال بالإنترنت أو حاول مجددًا بعد لحظات.'
    );
  }
  throw new Error('لم تُعد خدمة الترجمة المجانية نصًا عربيًا صالحًا. يرجى المحاولة مرة أخرى.');
}

export async function translateAnimeMetadataFree(
  payload: {
    title?: string | null;
    description?: string | null;
    target?: 'title' | 'synopsis' | 'both';
  },
  options?: { signal?: AbortSignal }
): Promise<FreeTranslateMetadataResult> {
  const cleanTitle = typeof payload.title === 'string' ? payload.title.trim() : '';
  const cleanDescription =
    typeof payload.description === 'string' ? payload.description.trim() : '';

  const target =
    payload.target ||
    (cleanTitle && cleanDescription ? 'both' : cleanDescription ? 'synopsis' : 'title');

  let arabicTitle: string | undefined;
  let arabicSynopsis: string | undefined;
  let providerLabel = 'Google Translate (مجاني)';

  if ((target === 'title' || target === 'both') && cleanTitle) {
    const titleRes = await translateTextToArabicFree(cleanTitle, {
      signal: options?.signal,
      requireMinimumArabic: false,
    });
    arabicTitle = titleRes.translated;
    providerLabel = titleRes.provider;
  }

  if ((target === 'synopsis' || target === 'both') && cleanDescription) {
    const synRes = await translateTextToArabicFree(cleanDescription, {
      signal: options?.signal,
      requireMinimumArabic: true,
    });
    arabicSynopsis = synRes.translated;
    providerLabel = synRes.provider;
  }

  if (!arabicTitle && !arabicSynopsis) {
    throw new Error('لا توجد بيانات مصدرية كافية لإتمام الترجمة.');
  }

  return {
    arabicTitle,
    arabicSynopsis,
    model: providerLabel,
    sourceDescription: cleanDescription || undefined,
    saved: false,
  };
}
