export interface LiveAnimeNewsItem {
  title: string;
  summary: string;
  link: string;
  publishedAt: string;
  category: string;
  source: string;
  imageUrl?: string;
}

interface RssFeedSource {
  url: string;
  sourceName: string;
  defaultCategory: string;
}

const RSS_FEED_SOURCES: RssFeedSource[] = [
  {
    url: 'https://myanimelist.net/rss/news.xml',
    sourceName: 'MyAnimeList',
    defaultCategory: 'Anime News',
  },
  {
    url: 'https://animecorner.me/feed/',
    sourceName: 'Anime Corner',
    defaultCategory: 'Anime News',
  },
  {
    url: 'https://news.google.com/rss/search?q=anime+announcement+OR+trailer&hl=en-US&gl=US&ceid=US:en',
    sourceName: 'Google News',
    defaultCategory: 'Anime',
  },
];

function shouldBypassServerNews(): boolean {
  if (typeof window === 'undefined') return false;
  const host = (window.location.hostname || '').toLowerCase();
  return host.endsWith('.github.io') || host === 'github.io' || window.location.protocol === 'file:';
}

function cleanFeedText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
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
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function extractImageFromRss2JsonItem(item: Record<string, unknown>): string {
  const directThumb = safeHttpUrl(item.thumbnail);
  if (directThumb) return directThumb;

  const enclosure = item.enclosure;
  if (enclosure && typeof enclosure === 'object') {
    const encLink = safeHttpUrl((enclosure as Record<string, unknown>).link);
    if (encLink) return encLink;
    const encUrl = safeHttpUrl((enclosure as Record<string, unknown>).thumbnail);
    if (encUrl) return encUrl;
  }

  const content = typeof item.content === 'string' ? item.content : '';
  const description = typeof item.description === 'string' ? item.description : '';
  const imgMatch = (content || description).match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch?.[1]) {
    return safeHttpUrl(imgMatch[1]);
  }
  return '';
}

async function fetchViaRss2Json(feed: RssFeedSource, limit: number): Promise<LiveAnimeNewsItem[]> {
  const endpoint = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feed.url)}`;
  const res = await fetch(endpoint, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`rss2json HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    status?: string;
    items?: Array<Record<string, unknown>>;
  };
  if (data?.status !== 'ok' || !Array.isArray(data.items) || data.items.length === 0) {
    throw new Error(`rss2json empty for ${feed.sourceName}`);
  }

  const parsed: LiveAnimeNewsItem[] = [];
  for (const item of data.items) {
    const title = cleanFeedText(typeof item.title === 'string' ? item.title : '');
    const link = safeHttpUrl(item.link);
    if (!title || !link) continue;

    const rawDesc =
      typeof item.description === 'string'
        ? item.description
        : typeof item.content === 'string'
          ? item.content
          : '';
    const summary = cleanFeedText(rawDesc).slice(0, 260);
    const publishedAt = cleanFeedText(typeof item.pubDate === 'string' ? item.pubDate : '');
    const cats = Array.isArray(item.categories) ? item.categories : [];
    const category =
      cats.length > 0 && typeof cats[0] === 'string'
        ? cleanFeedText(cats[0])
        : feed.defaultCategory;
    const imageUrl = extractImageFromRss2JsonItem(item);

    parsed.push({
      title,
      summary,
      link,
      publishedAt,
      category: category || feed.defaultCategory,
      source: feed.sourceName,
      ...(imageUrl ? { imageUrl } : {}),
    });

    if (parsed.length >= limit) break;
  }

  if (parsed.length === 0) {
    throw new Error(`no valid items from ${feed.sourceName}`);
  }
  return parsed;
}

/**
 * Fetches live anime news:
 *  - Tries the Express server endpoint ./api/anime-news first (skipped on GitHub Pages static hosts).
 *  - Falls back to CORS-enabled api.rss2json.com reading MyAnimeList, Anime Corner, and Google News RSS.
 */
export async function fetchFreeAnimeNews(
  limit = 12
): Promise<{ items: LiveAnimeNewsItem[]; sourceLabel: string }> {
  const safeLimit = Math.max(3, Math.min(25, Math.round(limit)));

  if (!shouldBypassServerNews()) {
    try {
      const resp = await fetch(`./api/anime-news?limit=${safeLimit}`, { cache: 'no-store' });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.includes('application/json')) {
        const data = (await resp.json()) as {
          items?: LiveAnimeNewsItem[];
          source?: string;
        };
        const items = Array.isArray(data.items) ? data.items.filter((i) => i && i.title && i.link) : [];
        if (items.length > 0) {
          const sourceLabel =
            (typeof data.source === 'string' && data.source.trim()) ||
            items[0].source ||
            'Anime News';
          return { items: items.slice(0, safeLimit), sourceLabel };
        }
      }
    } catch {
      // fall through to browser-direct RSS2JSON fallback
    }
  }

  for (const feed of RSS_FEED_SOURCES) {
    try {
      const items = await fetchViaRss2Json(feed, safeLimit);
      if (items.length > 0) {
        return { items, sourceLabel: feed.sourceName };
      }
    } catch {
      // try next feed source
    }
  }

  throw new Error('تعذر جلب أحدث أخبار الأنمي حالياً. يرجى المحاولة مرة أخرى بعد قليل.');
}
