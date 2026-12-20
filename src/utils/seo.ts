import type { AnimeItem, CommunityStats, SiteConfigSettings } from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import { parseSeasonKey, translateGenre, type SeasonOption } from './season';

export type PublicAppView = 'home' | 'explore' | 'schedule' | 'wishlist' | 'rankings' | 'about' | 'admin';

const VALID_VIEWS = new Set<PublicAppView>([
  'home',
  'explore',
  'schedule',
  'wishlist',
  'rankings',
  'about',
  'admin',
]);

export interface ParsedUrlState {
  view: PublicAppView | null;
  seasonKey: string | null;
  animeId: number | null;
  hasSharedPicks: boolean;
}

export function parseAppUrlState(search: string): ParsedUrlState {
  try {
    const params = new URLSearchParams(search);
    const rawView = params.get('view');
    const view =
      rawView && VALID_VIEWS.has(rawView as PublicAppView)
        ? (rawView as PublicAppView)
        : null;

    const rawSeason = params.get('season');
    let seasonKey: string | null = null;
    if (rawSeason) {
      const parsed = parseSeasonKey(rawSeason);
      seasonKey = `${parsed.season}_${parsed.year}`;
    }

    const rawAnime = params.get('anime');
    const animeNum = rawAnime ? Number(rawAnime.trim()) : NaN;
    const animeId =
      Number.isInteger(animeNum) && animeNum > 0 ? animeNum : null;

    const hasSharedPicks = Boolean(params.get('picks'));

    return { view, seasonKey, animeId, hasSharedPicks };
  } catch {
    return { view: null, seasonKey: null, animeId: null, hasSharedPicks: false };
  }
}

export function syncUrlQueryParams(params: {
  view: PublicAppView;
  seasonKey: string;
  activeSeasonKey?: string;
  animeId?: number | null;
  historyMode?: 'replace' | 'push';
}): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    const hasPicks = url.searchParams.has('picks');

    if (params.view === 'home' && !params.animeId && !hasPicks) {
      url.searchParams.delete('view');
    } else if (params.view !== 'home') {
      url.searchParams.set('view', params.view);
    } else {
      url.searchParams.delete('view');
    }

    if (
      params.animeId ||
      hasPicks ||
      (params.activeSeasonKey && params.seasonKey !== params.activeSeasonKey) ||
      params.view === 'explore' ||
      params.view === 'schedule' ||
      params.view === 'rankings' ||
      params.view === 'wishlist'
    ) {
      url.searchParams.set('season', params.seasonKey);
    } else {
      url.searchParams.delete('season');
    }

    if (params.animeId && Number.isInteger(params.animeId) && params.animeId > 0) {
      url.searchParams.set('anime', String(params.animeId));
    } else {
      url.searchParams.delete('anime');
    }

    const nextRelative = `${url.pathname}${url.search}${url.hash}`;
    const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextRelative !== currentRelative) {
      if (params.historyMode === 'push' && typeof window.history.pushState === 'function') {
        window.history.pushState(null, '', nextRelative);
      } else {
        window.history.replaceState(null, '', nextRelative);
      }
    }
  } catch {
    // Ignore history API restrictions
  }
}

export interface ComputedSeoMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  ogImage: string;
  jsonLd: Record<string, unknown>;
}

const DEFAULT_OG_IMAGE_PATH =
  'assets/aistudio/file_000000009c288246bfcd7daae0e8cb8e_372f86d9.png';

function resolveAbsoluteUrl(origin: string, pathOrUrl: string, basePathname = '/'): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const cleanOrigin = origin.replace(/\/+$/, '');
  if (pathOrUrl.startsWith('/')) {
    return `${cleanOrigin}${pathOrUrl}`;
  }
  const cleanBase = basePathname && basePathname !== '/'
    ? `/${basePathname.replace(/^\/+|\/+$/g, '')}/`
    : '/';
  const cleanPath = pathOrUrl.replace(/^\.\//, '');
  return `${cleanOrigin}${cleanBase}${cleanPath}`;
}

export function buildViewSeoMetadata(params: {
  view: PublicAppView;
  seasonOption: SeasonOption;
  siteConfig?: SiteConfigSettings;
  inspectedAnime?: AnimeItem | null;
  seasonItems?: AnimeItem[];
  communityStats?: CommunityStats;
  origin: string;
  pathname: string;
}): ComputedSeoMetadata {
  const {
    view,
    seasonOption,
    siteConfig,
    inspectedAnime,
    seasonItems = [],
    communityStats,
    origin,
    pathname,
  } = params;

  const baseTitle = siteConfig?.seoTitle || 'OtakuFlQma – Anime Wishlist | أنمياتي المنتظرة';
  const baseDesc =
    siteConfig?.seoDescription ||
    'اكتشف أنميات الموسم الجديد، اختر الأعمال التي تخطط لمشاهدتها، أنشئ صورة قائمتك للستوري، وشاهد اختيارات جمهور أوتاكو في القمة.';
  const defaultImage = resolveAbsoluteUrl(origin, DEFAULT_OG_IMAGE_PATH, pathname);

  const canonicalObj = new URL(resolveAbsoluteUrl(origin, pathname || '/'));
  if (inspectedAnime) {
    canonicalObj.searchParams.set('view', view === 'home' ? 'explore' : view);
    canonicalObj.searchParams.set('season', seasonOption.key);
    canonicalObj.searchParams.set('anime', String(inspectedAnime.id));
  } else if (view !== 'home') {
    canonicalObj.searchParams.set('view', view);
    if (view === 'explore' || view === 'schedule' || view === 'rankings') {
      canonicalObj.searchParams.set('season', seasonOption.key);
    }
  }
  const canonicalUrl = canonicalObj.toString();

  if (inspectedAnime) {
    const titles = getDisplayTitle(inspectedAnime);
    const title = `${titles.primary} – أنميات ${seasonOption.labelAr} | OtakuFlQma`;
    const rawSynopsis =
      inspectedAnime.arabicSynopsis?.trim() ||
      inspectedAnime.description?.trim() ||
      `تعرف على موعد عرض واستوديو وتفاصيل ${titles.primary} ضمن موسم ${seasonOption.labelAr} على OtakuFlQma.`;
    const description =
      rawSynopsis.length > 160 ? `${rawSynopsis.slice(0, 157).trimEnd()}...` : rawSynopsis;
    const ogImage = inspectedAnime.coverImage
      ? resolveAbsoluteUrl(origin, inspectedAnime.coverImage)
      : defaultImage;

    const releaseDate =
      inspectedAnime.startDate.year &&
      inspectedAnime.startDate.month &&
      inspectedAnime.startDate.day
        ? `${inspectedAnime.startDate.year}-${String(inspectedAnime.startDate.month).padStart(2, '0')}-${String(inspectedAnime.startDate.day).padStart(2, '0')}`
        : undefined;

    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': inspectedAnime.format === 'MOVIE' ? 'Movie' : 'TVSeries',
      name: titles.primary,
      alternateName: [
        inspectedAnime.title.english,
        inspectedAnime.title.romaji,
        inspectedAnime.title.native,
      ].filter(Boolean),
      description,
      image: ogImage,
      url: canonicalUrl,
      inLanguage: 'ar',
      genre: inspectedAnime.genres.map(translateGenre),
      ...(releaseDate ? { startDate: releaseDate } : {}),
      ...(inspectedAnime.episodes ? { numberOfEpisodes: inspectedAnime.episodes } : {}),
    };

    return { title, description, canonicalUrl, ogImage, jsonLd };
  }

  if (view === 'explore') {
    const visibleItems = seasonItems.filter((i) => !i.hidden);
    const title = `استكشف أنميات ${seasonOption.labelAr} (${seasonOption.labelEn}) – OtakuFlQma`;
    const description = `تصفح جميع أنميات ${seasonOption.labelAr} (${visibleItems.length} عمل)، صفّي حسب التصنيف والاستوديو ويوم العرض، وأضف أعمالك المنتظرة إلى قائمتك.`;
    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url: canonicalUrl,
      inLanguage: 'ar',
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: visibleItems.length,
        itemListElement: visibleItems.slice(0, 12).map((item, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: getDisplayTitle(item).primary,
          url: `${resolveAbsoluteUrl(origin, pathname || '/')}?view=explore&season=${seasonOption.key}&anime=${item.id}`,
        })),
      },
    };
    return { title, description, canonicalUrl, ogImage: defaultImage, jsonLd };
  }

  if (view === 'rankings') {
    const ranked = communityStats?.allRankings ?? [];
    const title = `ترتيب الأنميات الأكثر انتظارًا لموسم ${seasonOption.labelAr} – OtakuFlQma`;
    const description = `شاهد اختيارات جمهور أوتاكو في القمة لموسم ${seasonOption.labelAr} حسب عدد المشاركات والاهتمام الفعلي بدون بيانات وهمية.`;
    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url: canonicalUrl,
      inLanguage: 'ar',
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: ranked.length,
        itemListElement: ranked.slice(0, 10).map((entry) => ({
          '@type': 'ListItem',
          position: entry.rank,
          name: entry.anime?.title || `Anime #${entry.animeId}`,
        })),
      },
    };
    return { title, description, canonicalUrl, ogImage: defaultImage, jsonLd };
  }

  if (view === 'schedule') {
    const visibleItems = seasonItems.filter((i) => !i.hidden);
    const title = `جدول بث أنميات ${seasonOption.labelAr} الأسبوعي – OtakuFlQma`;
    const description = `تابع مواعيد البث الأسبوعية لجميع أنميات ${seasonOption.labelAr} (${visibleItems.length} عمل) مرتبة حسب أيام الأسبوع وتوقيت العرض.`;
    return {
      title,
      description,
      canonicalUrl,
      ogImage: defaultImage,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: title,
        description,
        url: canonicalUrl,
        inLanguage: 'ar',
      },
    };
  }

  if (view === 'wishlist') {
    const title = `قائمتي وتصميم صورة الستوري (${seasonOption.labelAr}) – OtakuFlQma`;
    const description = `رتّب أنمياتك المنتظرة لموسم ${seasonOption.labelAr} وصمّم بطاقة ستوري 1080×1920 احترافية جاهزة للنشر.`;
    return {
      title,
      description,
      canonicalUrl,
      ogImage: defaultImage,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: title,
        description,
        url: canonicalUrl,
        inLanguage: 'ar',
      },
    };
  }

  if (view === 'about') {
    const title = 'عن منصة OtakuFlQma – أوتاكو في القمة';
    const description =
      'تعرف على فكرة منصة OtakuFlQma لاستعراض أنميات المواسم الجديدة، إنشاء بطاقات الستوري، واستفتاء مجتمع الأنمي العربي.';
    return {
      title,
      description,
      canonicalUrl,
      ogImage: defaultImage,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'AboutPage',
        name: title,
        description,
        url: canonicalUrl,
        inLanguage: 'ar',
      },
    };
  }

  return {
    title: baseTitle,
    description: baseDesc,
    canonicalUrl,
    ogImage: defaultImage,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'OtakuFlQma – Anime Wishlist',
      alternateName: 'أوتاكو في القمة',
      applicationCategory: 'EntertainmentApplication',
      operatingSystem: 'All',
      inLanguage: 'ar',
      url: canonicalUrl,
      description: baseDesc,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    },
  };
}

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  if (typeof document === 'undefined') return;
  let el = document.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertDynamicJsonLd(payload: Record<string, unknown>): void {
  if (typeof document === 'undefined') return;
  let script = document.getElementById('otakuflqma-dynamic-jsonld');
  if (!script) {
    script = document.createElement('script');
    script.id = 'otakuflqma-dynamic-jsonld';
    script.setAttribute('type', 'application/ld+json');
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(payload);
}

export function applySeoMetadataToDocument(meta: ComputedSeoMetadata): void {
  if (typeof document === 'undefined') return;
  document.title = meta.title;
  upsertMetaTag('name', 'description', meta.description);
  upsertMetaTag('property', 'og:title', meta.title);
  upsertMetaTag('property', 'og:description', meta.description);
  upsertMetaTag('property', 'og:url', meta.canonicalUrl);
  upsertMetaTag('property', 'og:image', meta.ogImage);
  upsertMetaTag('name', 'twitter:title', meta.title);
  upsertMetaTag('name', 'twitter:description', meta.description);
  upsertMetaTag('name', 'twitter:image', meta.ogImage);
  upsertCanonicalLink(meta.canonicalUrl);
  upsertDynamicJsonLd(meta.jsonLd);
}
