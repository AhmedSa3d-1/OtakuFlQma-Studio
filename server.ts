import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import type {
  AdminRole,
  AnimeCategory,
  AnimeItem,
  CommunityPickRank,
  CommunityStats,
  ContentReviewStatus,
  DatePrecision,
  ExternalLinkItem,
  SeasonLifecycleStatus,
  SeasonName,
  WeekdayKey,
} from './src/types/anime';
import { getDisplayTitle } from './src/utils/animeFilter';
import { deriveWeekday, formatSeasonOption, parseSeasonKey } from './src/utils/season';
import { isSafeRasterDataImage } from './src/utils/urlSanitize';
import { getCachedAnimeLookup, getLocalSeasonSnapshot, getSeasonAnime } from './src/server/anilist';
import { fetchJikanSeasonMedia, mergeAniListAndJikan } from './src/server/jikan';
import {
  authenticateAdminLogin,
  type AuthenticatedRequest,
  claimFirstRunAdminPasscode,
  extractBearerToken,
  hashPasscode,
  issueAdminToken,
  needsAdminSetup,
  requireAdminAuth,
  requireRole,
  verifyAdminTokenSession,
} from './src/server/auth';
import { verifyFirebaseAdminIdToken } from './src/server/firebaseAuth';
import {
  createTranslationRateLimiter,
  MAX_SOURCE_DESCRIPTION_LENGTH,
  translateAnimeMetadataToArabic,
  TranslateServiceError,
} from './src/server/translate';
import {
  convertNewsToTemplateWithGemini,
  generateDailyPostSuggestionsWithGemini,
} from './src/server/aiStudio';
import {
  buildAdminNotifications,
  buildAdminOverview,
  normalizeStartDateAndPrecision,
  runGlobalAdminSearch,
  sanitizeHttpUrl,
  sanitizeLinkUrl,
  scanDataQualityIssues,
} from './src/server/cmsAnalytics';
import {
  allocateNextCustomAnimeId,
  createAdminUser,
  deleteAdminUserById,
  deleteAnimeOverride,
  exportFullDatabaseSnapshot,
  getAdminSettings,
  getAdminUserById,
  getAdminUserByUsername,
  getAnimeRecordsForSeason,
  getDatabaseStats,
  getSeasonMeta,
  getSiteConfig,
  getSiteContent,
  isSeasonVotingOpenNow,
  listAdminUsers,
  listSeasonsMeta,
  markAnimeDeleted,
  queryActivityLogs,
  queryCommunityAggregates,
  recordActivityLog,
  resetCommunityVotingForSeason,
  restoreDatabaseSnapshot,
  saveSiteConfig,
  saveSiteContent,
  setNotificationState,
  syncParticipantPicks,
  updateAdminSettings,
  updateAdminUserRecord,
  upsertAnimeOverride,
  upsertAnimeRecord,
  upsertSeasonMeta,
  saveSeasonCache,
  clearSeasonAnimeData,
} from './src/server/db';
import {
  buildSitemapXml,
  filterPublicSeasonsMeta,
  isSeasonMetaPublic,
  resolvePublicActiveSeasonKey,
} from './src/server/seasonVisibility';

const ALLOWED_IMAGE_HOSTS = new Set([
  's4.anilist.co',
  'img.anili.st',
  'anilist.co',
  'media.kitsu.io',
]);
const MAX_PROXY_IMAGE_BYTES = 5 * 1024 * 1024;
const UNAUTH_REFRESH_COOLDOWN_MS = 60_000;
const unauthRefreshCooldown = new Map<string, number>();
const translateRateLimiter = createTranslationRateLimiter({ maxRequests: 120, windowMs: 60_000 });

const ALLOWED_BULK_ACTIONS = new Set([
  'publish',
  'in_review',
  'needs_update',
  'archive',
  'pin',
  'unpin',
  'hide',
  'show',
  'delete',
  'move',
]);

const VALID_ROLES: AdminRole[] = ['super_admin', 'admin', 'editor', 'viewer'];
const VALID_CATEGORIES: AnimeCategory[] = ['new', 'new_season', 'sequel', 'movie'];
const VALID_REVIEW_STATUSES: ContentReviewStatus[] = [
  'draft',
  'in_review',
  'published',
  'needs_update',
  'archived',
];
const VALID_WEEKDAYS: WeekdayKey[] = [
  'saturday',
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'tba',
];

async function buildCommunityStats(seasonKey: string): Promise<CommunityStats> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const agg = queryCommunityAggregates(normalizedKey);
  const seasonMeta = getSeasonMeta(normalizedKey);
  const votingStatus = isSeasonVotingOpenNow(normalizedKey);

  let lookup = getCachedAnimeLookup(normalizedKey);
  if (lookup.size === 0 && agg.counts.length > 0) {
    try {
      await getSeasonAnime(normalizedKey, { forceRefresh: false });
      lookup = getCachedAnimeLookup(normalizedKey);
    } catch {
      // Keep empty lookup if AniList unreachable
    }
  }

  const allRankings: CommunityPickRank[] = agg.counts.map((entry, idx) => {
    const item = lookup.get(entry.animeId);
    const percentage =
      agg.totalParticipants > 0
        ? Math.round((entry.count / agg.totalParticipants) * 1000) / 10
        : 0;

    return {
      rank: idx + 1,
      animeId: entry.animeId,
      count: entry.count,
      percentage,
      anime: item
        ? {
            id: item.id,
            title: getDisplayTitle(item).primary,
            englishTitle: item.title.english || item.title.romaji,
            coverImage: item.coverImage,
            format: item.format,
            studios: item.studios,
          }
        : null,
    };
  });

  return {
    seasonKey: normalizedKey,
    totalParticipants: agg.totalParticipants,
    totalSelections: agg.totalSelections,
    lastUpdatedAt: agg.lastUpdatedAt,
    votingOpen: votingStatus.open,
    votingStartAt: seasonMeta?.votingStartAt ?? null,
    votingEndAt: seasonMeta?.votingEndAt ?? null,
    topPicks: allRankings.slice(0, 10),
    allRankings,
  };
}

function cleanOptionalText(val: unknown, maxLen: number): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

function cleanStringArray(val: unknown, maxItems = 15, maxLen = 60): string[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) return [];
  return val
    .map((v) => (typeof v === 'string' ? v.trim().slice(0, maxLen) : ''))
    .filter(Boolean)
    .slice(0, maxItems);
}

function cleanExternalLinks(val: unknown): ExternalLinkItem[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) return [];
  const cleaned: ExternalLinkItem[] = [];
  for (const item of val.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as { label?: unknown; url?: unknown };
    const url = sanitizeLinkUrl(raw.url);
    const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 50) : '';
    if (url && label) {
      cleaned.push({ label, url });
    }
  }
  return cleaned;
}

async function resolveOptionalAdminAuth(
  req: express.Request
): Promise<{ isAdmin: boolean; username?: string; role?: AdminRole }> {
  const token = extractBearerToken(req);
  if (!token) return { isAdmin: false };
  const session = verifyAdminTokenSession(token);
  if (session) {
    return { isAdmin: true, username: session.username, role: session.role };
  }
  try {
    const fb = await verifyFirebaseAdminIdToken(token);
    if (fb.status === 'authorized') {
      return { isAdmin: true, username: fb.user.username, role: fb.user.role };
    }
  } catch {
    // Ignore invalid Firebase token
  }
  return { isAdmin: false };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // =========================================================================
  // Public Endpoints
  // =========================================================================

  app.get('/api/bootstrap', async (_req, res) => {
    try {
      const stored = getAdminSettings();
      const settings = {
        activeSeason: stored.activeSeason,
        nextSeason: stored.nextSeason,
        customLogoUrl: stored.customLogoUrl,
        updatedAt: stored.updatedAt,
      };

      const seasonsMeta = filterPublicSeasonsMeta(listSeasonsMeta());
      const availableSeasons = seasonsMeta.map((s) => ({
        key: s.seasonKey,
        season: s.seasonName,
        year: s.year,
        labelAr: s.labelAr,
        labelEn: s.labelEn,
        fullLabel: `${s.labelEn} – ${s.labelAr}`,
        status: s.status,
        votingOpen: s.votingOpen,
        sortOrder: s.sortOrder ?? null,
      }));

      const publicActiveKey = resolvePublicActiveSeasonKey(settings.activeSeason, seasonsMeta);
      const communitySummary = publicActiveKey
        ? await buildCommunityStats(publicActiveKey)
        : {
            seasonKey: settings.activeSeason,
            totalParticipants: 0,
            totalSelections: 0,
            lastUpdatedAt: null,
            votingOpen: false,
            votingStartAt: null,
            votingEndAt: null,
            topPicks: [],
            allRankings: [],
          };
      const siteContent = getSiteContent();
      const siteConfig = getSiteConfig();

      res.json({
        settings,
        availableSeasons,
        communitySummary,
        siteContent,
        siteConfig,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/season/:seasonKey', async (req, res) => {
    try {
      const parsedKey = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${parsedKey.season}_${parsedKey.year}`;
      const adminAuth = await resolveOptionalAdminAuth(req);
      const meta = getSeasonMeta(normalizedKey);
      if (!adminAuth.isAdmin && !isSeasonMetaPublic(meta)) {
        res.status(404).json({ error: 'الموسم غير متاح للعرض العام حاليًا.' });
        return;
      }
      const includeHidden = req.query.includeHidden === '1' && adminAuth.isAdmin;

      const data = await getSeasonAnime(normalizedKey, {
        forceRefresh: false,
        includeHidden,
      });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: 'تعذر جلب بيانات الموسم من AniList حاليًا.',
        detail: (err as Error).message,
      });
    }
  });

  app.post('/api/season/:seasonKey/refresh', async (req, res) => {
    try {
      const adminAuth = await resolveOptionalAdminAuth(req);
      const includeHidden = req.query.includeHidden === '1' && adminAuth.isAdmin;
      const parsedKey = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${parsedKey.season}_${parsedKey.year}`;
      const meta = getSeasonMeta(normalizedKey);

      if (!adminAuth.isAdmin && !isSeasonMetaPublic(meta)) {
        res.status(404).json({ error: 'الموسم غير متاح للعرض العام حاليًا.' });
        return;
      }

      if (!adminAuth.isAdmin) {
        const now = Date.now();
        const lastRefreshAt = unauthRefreshCooldown.get(normalizedKey) ?? 0;
        if (now - lastRefreshAt < UNAUTH_REFRESH_COOLDOWN_MS) {
          res.status(429).json({
            error: 'تم تحديث بيانات هذا الموسم للتو. يرجى الانتظار دقيقة قبل إعادة المحاولة.',
          });
          return;
        }
        unauthRefreshCooldown.set(normalizedKey, now);
      }

      const data = await getSeasonAnime(normalizedKey, {
        forceRefresh: true,
        includeHidden,
      });

      if (adminAuth.isAdmin && adminAuth.username && adminAuth.role) {
        recordActivityLog({
          actorUsername: adminAuth.username,
          actorRole: adminAuth.role,
          actionType: 'import_data',
          entityType: 'season',
          entityId: data.seasonKey,
          summary: `تحديث بيانات موسم ${data.seasonKey} من AniList (${data.items.length} عمل)`,
        });
      }

      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: 'تعذر تحديث بيانات الموسم من AniList.',
        detail: (err as Error).message,
      });
    }
  });

  app.post('/api/admin/season/:seasonKey/fetch-combined', requireAdminAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const parsedKey = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${parsedKey.season}_${parsedKey.year}`;

      const anilistResult = await getSeasonAnime(normalizedKey, { forceRefresh: true, includeHidden: true });
      const jikanMedia = await fetchJikanSeasonMedia(parsedKey.season, parsedKey.year);
      const { items: mergedItems, mergedCount } = mergeAniListAndJikan(anilistResult.items, jikanMedia);

      saveSeasonCache(normalizedKey, JSON.stringify(mergedItems), new Date().toISOString());

      const existingRecords = getAnimeRecordsForSeason(normalizedKey);
      for (const item of mergedItems) {
        const existing = existingRecords.get(item.id);
        if (existing?.is_deleted) continue;

        let cleared = new Set<string>();
        if (existing?.cleared_fields_json) {
          try {
            const parsed = JSON.parse(existing.cleared_fields_json);
            if (Array.isArray(parsed)) {
              cleared = new Set(parsed.filter((v): v is string => typeof v === 'string'));
            }
          } catch {
            cleared = new Set();
          }
        }

        upsertAnimeRecord({
          seasonKey: normalizedKey,
          animeId: item.id,
          titleRomaji: existing?.title_romaji ?? item.title.romaji,
          titleEnglish: cleared.has('titleEnglish')
            ? null
            : (existing?.title_english ?? item.title.english),
          titleNative: cleared.has('titleNative')
            ? null
            : (existing?.title_native ?? item.title.native),
          arabicTitle: cleared.has('arabicTitle')
            ? null
            : (existing?.arabic_title ?? item.arabicTitle),
          arabicSynopsis: cleared.has('arabicSynopsis')
            ? null
            : (existing?.arabic_synopsis ?? item.arabicSynopsis),
          description: cleared.has('description')
            ? null
            : (existing?.description ?? item.description),
          format: existing?.format ?? item.format,
          category: (existing?.category as AnimeCategory) ?? item.category,
          genres: existing?.genres_json ? undefined : item.genres,
          studios: existing?.studios_json ? undefined : item.studios,
          startDate:
            existing &&
            (existing.start_year !== null ||
              existing.start_month !== null ||
              existing.start_day !== null)
              ? undefined
              : item.startDate,
          datePrecision: (existing?.date_precision as DatePrecision) ?? item.datePrecision,
          weekday: (existing?.weekday as WeekdayKey) ?? item.weekday,
          episodes: cleared.has('episodes') ? null : (existing?.episodes ?? item.episodes),
          episodesEstimated:
            existing?.episodes !== null && existing?.episodes !== undefined
              ? Boolean(existing.episodes_estimated)
              : item.episodesEstimated,
          sourceMaterial: existing?.source_material ?? item.sourceMaterial,
          productionStatus: item.productionStatus ?? existing?.production_status ?? null,
          popularity: item.popularity ?? existing?.popularity ?? undefined,
          score: cleared.has('score') ? null : (existing?.score ?? item.score),
          officialSiteUrl: cleared.has('officialSiteUrl')
            ? null
            : (existing?.official_site_url ?? item.officialSiteUrl),
          externalLinks: existing?.external_links_json ? undefined : item.externalLinks,
          reviewStatus: (existing?.review_status as ContentReviewStatus) ?? item.reviewStatus,
          dataSource: (existing?.data_source as 'anilist' | 'manual' | 'imported') ?? item.dataSource,
          hidden: existing ? Boolean(existing.hidden) : item.hidden,
          pinned: existing ? Boolean(existing.pinned) : item.pinned,
          isDeleted: false,
          clearedFields: Array.from(cleared),
        });
      }

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'import_data',
        entityType: 'season',
        entityId: normalizedKey,
        summary: `جلب ودمج بيانات AniList + MAL لموسم ${normalizedKey}: تكملة وتحديث ${mergedCount} عمل`,
      });

      res.json({
        success: true,
        seasonKey: normalizedKey,
        totalItems: mergedItems.length,
        mergedCount,
        fetchedAt: new Date().toISOString(),
        items: mergedItems,
      });
    } catch (err) {
      res.status(502).json({
        error: 'تعذر جلب ودمج البيانات من AniList و MyAnimeList.',
        detail: (err as Error).message,
      });
    }
  });

  app.get('/api/community/stats/:seasonKey', async (req, res) => {
    try {
      const parsedKey = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${parsedKey.season}_${parsedKey.year}`;
      const adminAuth = await resolveOptionalAdminAuth(req);
      const meta = getSeasonMeta(normalizedKey);
      if (!adminAuth.isAdmin && !isSeasonMetaPublic(meta)) {
        res.status(404).json({ error: 'إحصائيات هذا الموسم غير متاحة للعرض العام.' });
        return;
      }
      const stats = await buildCommunityStats(normalizedKey);
      res.json(stats);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/community/sync', async (req, res) => {
    try {
      const body = req.body as {
        participantId?: unknown;
        seasonKey?: unknown;
        animeIds?: unknown;
      };

      if (
        typeof body.participantId !== 'string' ||
        !/^[a-zA-Z0-9_-]{12,64}$/.test(body.participantId)
      ) {
        res.status(400).json({ error: 'معرف مشاركة غير صالح.' });
        return;
      }

      if (typeof body.seasonKey !== 'string') {
        res.status(400).json({ error: 'مفتاح الموسم غير صالح.' });
        return;
      }

      if (!Array.isArray(body.animeIds)) {
        res.status(400).json({ error: 'قائمة الأنميات غير صالحة.' });
        return;
      }

      const { season, year } = parseSeasonKey(body.seasonKey);
      const normalizedKey = `${season}_${year}`;

      const votingCheck = isSeasonVotingOpenNow(normalizedKey);
      if (!votingCheck.open) {
        res.status(403).json({
          error: votingCheck.reason || 'التصويت مغلق حاليًا لهذا الموسم.',
        });
        return;
      }

      const cleanIds = body.animeIds
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n > 0);

      syncParticipantPicks(body.participantId, normalizedKey, cleanIds);
      const stats = await buildCommunityStats(normalizedKey);
      res.json(stats);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/proxy-image', async (req, res) => {
    const rawUrl = req.query.url;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      res.status(400).send('Missing url');
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).send('Invalid url');
      return;
    }

    if (parsed.protocol !== 'https:' || !ALLOWED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
      res.status(403).send('Host not allowed');
      return;
    }

    try {
      const imgRes = await fetch(parsed.toString(), {
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });
      if (!imgRes.ok) {
        res.status(imgRes.status).send('Upstream error');
        return;
      }
      const rawContentType = imgRes.headers.get('content-type') || 'image/jpeg';
      const contentType = rawContentType.split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/') || contentType.includes('svg')) {
        res.status(415).send('Unsupported content type');
        return;
      }
      const contentLengthHeader = Number(imgRes.headers.get('content-length'));
      if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_PROXY_IMAGE_BYTES) {
        res.status(413).send('Image too large');
        return;
      }
      const arrayBuf = await imgRes.arrayBuffer();
      if (arrayBuf.byteLength > MAX_PROXY_IMAGE_BYTES) {
        res.status(413).send('Image too large');
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(Buffer.from(arrayBuf));
    } catch {
      res.status(502).send('Failed to fetch image');
    }
  });

  // =========================================================================
  // Live External Data Endpoints (IMDb Rating Lookup + Anime News RSS)
  // =========================================================================

  interface CachedValue<T> {
    data: T;
    expiresAt: number;
  }

  const imdbRatingCache = new Map<string, CachedValue<Record<string, unknown>>>();
  let animeNewsCache: CachedValue<Array<Record<string, string>>> | null = null;

  function decodeHtmlEntities(input: string): string {
    return input
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, n) => {
        const code = Number(n);
        return Number.isFinite(code) ? String.fromCharCode(code) : '';
      })
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatVotesCompactAr(count: number | null): string {
    if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return '';
    if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M تقييم`;
    if (count >= 1_000) return `${Math.round(count / 1_000)}K تقييم`;
    return `${count} تقييم`;
  }

  app.get('/api/imdb-rating', async (req, res) => {
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const rawYear = typeof req.query.year === 'string' ? req.query.year.trim() : '';
    const targetYear = /^\d{4}$/.test(rawYear) ? Number(rawYear) : null;

    if (!rawTitle || rawTitle.length < 2) {
      res.status(400).json({ found: false, error: 'Missing title query parameter' });
      return;
    }

    const cacheKey = `${rawTitle.toLowerCase()}::${targetYear ?? ''}`;
    const cached = imdbRatingCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.data);
      return;
    }

    try {
      const safeSlug = encodeURIComponent(rawTitle.slice(0, 80));
      const suggestRes = await fetch(`https://v3.sg.media-imdb.com/suggestion/x/${safeSlug}.json`, {
        headers: { 'User-Agent': 'OtakuFlQmaStudio/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!suggestRes.ok) {
        res.json({ found: false, error: 'IMDb suggestion lookup unavailable' });
        return;
      }

      const suggestJson = (await suggestRes.json()) as {
        d?: Array<{
          id?: string;
          l?: string;
          y?: number;
          q?: string;
          qid?: string;
          i?: { imageUrl?: string };
        }>;
      };
      const candidates = (suggestJson.d || []).filter(
        (c) => typeof c.id === 'string' && /^tt\d{5,}$/.test(c.id)
      );

      if (candidates.length === 0) {
        const miss = { found: false };
        imdbRatingCache.set(cacheKey, { data: miss, expiresAt: Date.now() + 60 * 60 * 1000 });
        res.json(miss);
        return;
      }

      // Score candidates preferring exact/close year and TV/Movie types
      const scored = candidates
        .map((c) => {
          let score = 0;
          const qid = (c.qid || '').toLowerCase();
          if (qid.includes('tv') || qid.includes('series')) score += 4;
          else if (qid.includes('movie') || qid.includes('feature')) score += 3;
          if (targetYear && c.y === targetYear) score += 6;
          else if (targetYear && c.y && Math.abs(c.y - targetYear) <= 1) score += 3;
          if ((c.l || '').toLowerCase() === rawTitle.toLowerCase()) score += 5;
          else if ((c.l || '').toLowerCase().includes(rawTitle.toLowerCase())) score += 2;
          return { c, score };
        })
        .sort((a, b) => b.score - a.score);

      const best = scored[0].c;
      const imdbId = best.id!;
      const isMovie = (best.qid || '').toLowerCase().includes('movie');
      const primaryType = isMovie ? 'movie' : 'series';
      const fallbackType = isMovie ? 'series' : 'movie';

      let rating: number | null = null;
      let votesCount: number | null = null;

      // Primary: Cinemeta public JSON metadata
      for (const kind of [primaryType, fallbackType]) {
        try {
          const metaRes = await fetch(`https://v3-cinemeta.strem.io/meta/${kind}/${imdbId}.json`, {
            headers: { 'User-Agent': 'OtakuFlQmaStudio/1.0' },
            signal: AbortSignal.timeout(7000),
          });
          if (!metaRes.ok) continue;
          const metaJson = (await metaRes.json()) as {
            meta?: { imdbRating?: string | number; awards?: string };
          };
          const rawR = Number(metaJson.meta?.imdbRating);
          if (Number.isFinite(rawR) && rawR > 0 && rawR <= 10) {
            rating = Math.round(rawR * 10) / 10;
            break;
          }
        } catch {
          // continue to fallback
        }
      }

      // Secondary: IMDb JSON-LD aggregateRating for exact rating & vote count
      try {
        const pageRes = await fetch(`https://www.imdb.com/title/${imdbId}/`, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; OtakuFlQmaStudio/1.0)',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(7500),
        });
        if (pageRes.ok) {
          const html = await pageRes.text();
          const ldMatch = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
          if (ldMatch) {
            const ld = JSON.parse(ldMatch[1]) as {
              aggregateRating?: { ratingValue?: number | string; ratingCount?: number | string };
            };
            const rVal = Number(ld.aggregateRating?.ratingValue);
            const rCount = Number(ld.aggregateRating?.ratingCount);
            if (Number.isFinite(rVal) && rVal > 0 && rVal <= 10) {
              rating = Math.round(rVal * 10) / 10;
            }
            if (Number.isFinite(rCount) && rCount > 0) {
              votesCount = Math.round(rCount);
            }
          }
        }
      } catch {
        // graceful fallback with Cinemeta rating only
      }

      const payload = {
        found: true,
        imdbId,
        title: best.l || rawTitle,
        year: best.y || null,
        type: best.q || primaryType,
        rating,
        votesCount,
        votesFormatted: formatVotesCompactAr(votesCount),
        imdbUrl: `https://www.imdb.com/title/${imdbId}/`,
      };
      imdbRatingCache.set(cacheKey, {
        data: payload,
        expiresAt: Date.now() + 12 * 60 * 60 * 1000,
      });
      res.json(payload);
    } catch {
      res.status(502).json({ found: false, error: 'Failed to reach IMDb metadata' });
    }
  });

  app.get('/api/anime-news', async (req, res) => {
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.max(3, Math.min(25, Math.round(rawLimit))) : 15;

    if (animeNewsCache && animeNewsCache.expiresAt > Date.now() && animeNewsCache.data.length > 0) {
      res.json({
        items: animeNewsCache.data.slice(0, limit),
        source: animeNewsCache.data[0]?.source || 'MyAnimeList',
        cached: true,
      });
      return;
    }

    const newsSources = [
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
        url: 'https://www.animenewsnetwork.com/all/rss.xml?ann-edition=w',
        sourceName: 'Anime News Network',
        defaultCategory: 'Anime',
      },
      {
        url: 'https://news.google.com/rss/search?q=anime+announcement+OR+trailer&hl=en-US&gl=US&ceid=US:en',
        sourceName: 'Google News',
        defaultCategory: 'Anime',
      },
    ];

    const parseRssXmlItems = (
      xml: string,
      sourceName: string,
      defaultCategory: string
    ): Array<Record<string, string>> => {
      if (!xml || /Security check - Anime News Network|cf_chl_opt/i.test(xml)) {
        return [];
      }
      const itemBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
      const parsed: Array<Record<string, string>> = [];

      for (const block of itemBlocks) {
        const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
        const linkM = block.match(/<link>([\s\S]*?)<\/link>/i);
        const descM = block.match(/<description>([\s\S]*?)<\/description>/i);
        const pubM = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
        const catM = block.match(/<category>([\s\S]*?)<\/category>/i);
        const thumbTagM = block.match(/<media:thumbnail[^>]*>([\s\S]*?)<\/media:thumbnail>/i);
        const thumbAttrM = block.match(/<media:(?:thumbnail|content)[^>]+url=["']([^"']+)["']/i);
        const encAttrM = block.match(/<enclosure[^>]+url=["']([^"']+)["']/i);

        const title = decodeHtmlEntities(titleM?.[1] || '');
        const link = decodeHtmlEntities(linkM?.[1] || '');
        const rawSummary = decodeHtmlEntities(descM?.[1] || '');
        const summary = rawSummary.slice(0, 260);
        const publishedAt = decodeHtmlEntities(pubM?.[1] || '');
        const category = decodeHtmlEntities(catM?.[1] || defaultCategory) || defaultCategory;

        const rawImage =
          decodeHtmlEntities(thumbAttrM?.[1] || '') ||
          decodeHtmlEntities(thumbTagM?.[1] || '') ||
          decodeHtmlEntities(encAttrM?.[1] || '');
        const imageUrl = /^https?:\/\//i.test(rawImage) ? rawImage : '';

        if (!title || !/^https?:\/\//i.test(link)) continue;
        const entry: Record<string, string> = {
          title,
          summary,
          link,
          publishedAt,
          category,
          source: sourceName,
        };
        if (imageUrl) entry.imageUrl = imageUrl;
        parsed.push(entry);
        if (parsed.length >= 25) break;
      }

      return parsed;
    };

    for (const feed of newsSources) {
      try {
        const rssRes = await fetch(feed.url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; OtakuFlQmaStudio/1.0)',
            Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
          },
          signal: AbortSignal.timeout(8000),
        });
        if (!rssRes.ok) continue;

        const xml = await rssRes.text();
        const parsed = parseRssXmlItems(xml, feed.sourceName, feed.defaultCategory);
        if (parsed.length === 0) continue;

        animeNewsCache = {
          data: parsed,
          expiresAt: Date.now() + 20 * 60 * 1000,
        };
        res.json({
          items: parsed.slice(0, limit),
          source: feed.sourceName,
          cached: false,
        });
        return;
      } catch {
        // try next source
      }
    }

    res.status(502).json({ items: [], error: 'Failed to load anime news feeds' });
  });

  // =========================================================================
  // Free Global Anime Search (AniList GraphQL) & Unified Ratings API (AniList + Jikan MAL + IMDb)
  // =========================================================================

  const animeSearchCache = new Map<string, CachedValue<Array<Record<string, unknown>>>>();
  const unifiedRatingsCache = new Map<string, CachedValue<Record<string, unknown>>>();

  app.get('/api/anime-search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const rawLimit = Number(req.query.limit);
    const perPage = Number.isFinite(rawLimit) ? Math.max(4, Math.min(20, Math.round(rawLimit))) : 12;

    if (!q || q.length < 2) {
      res.json({ items: [] });
      return;
    }

    const cacheKey = `${q.toLowerCase()}::${perPage}`;
    const cached = animeSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ items: cached.data, cached: true });
      return;
    }

    try {
      const gqlQuery = `
        query ($search: String, $perPage: Int) {
          Page(page: 1, perPage: $perPage) {
            media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
              id
              idMal
              title {
                romaji
                english
                native
              }
              coverImage {
                extraLarge
                large
              }
              bannerImage
              format
              episodes
              seasonYear
              startDate {
                year
              }
              studios(isMain: true) {
                nodes {
                  name
                }
              }
              averageScore
              popularity
            }
          }
        }
      `;

      const alRes = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'OtakuFlQmaStudio/1.0',
        },
        body: JSON.stringify({ query: gqlQuery, variables: { search: q, perPage } }),
        signal: AbortSignal.timeout(9000),
      });

      if (!alRes.ok) {
        res.status(502).json({ items: [], error: 'AniList API unavailable' });
        return;
      }

      const alJson = (await alRes.json()) as {
        data?: {
          Page?: {
            media?: Array<{
              id: number;
              idMal?: number | null;
              title?: { romaji?: string | null; english?: string | null; native?: string | null };
              coverImage?: { extraLarge?: string | null; large?: string | null };
              bannerImage?: string | null;
              format?: string | null;
              episodes?: number | null;
              seasonYear?: number | null;
              startDate?: { year?: number | null };
              studios?: { nodes?: Array<{ name?: string | null }> };
              averageScore?: number | null;
              popularity?: number | null;
            }>;
          };
        };
      };

      const media = alJson.data?.Page?.media || [];
      const items = media.map((m) => ({
        id: m.id,
        idMal: m.idMal ?? null,
        titleEnglish: m.title?.english || '',
        titleRomaji: m.title?.romaji || '',
        titleNative: m.title?.native || '',
        coverImage: m.coverImage?.extraLarge || m.coverImage?.large || '',
        bannerImage: m.bannerImage || '',
        format: m.format || 'TV',
        episodes: m.episodes ?? null,
        year: m.startDate?.year || m.seasonYear || null,
        studio: m.studios?.nodes?.[0]?.name || '',
        anilistScore:
          typeof m.averageScore === 'number' && m.averageScore > 0
            ? Math.round((m.averageScore / 10) * 10) / 10
            : null,
        anilistPopularity: m.popularity ?? null,
        source: 'anilist',
      }));

      animeSearchCache.set(cacheKey, {
        data: items,
        expiresAt: Date.now() + 15 * 60 * 1000,
      });
      res.json({ items, cached: false });
    } catch {
      res.status(502).json({ items: [], error: 'Failed to search AniList' });
    }
  });

  app.get('/api/anime-ratings', async (req, res) => {
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const rawYear = typeof req.query.year === 'string' ? req.query.year.trim() : '';
    const targetYear = /^\d{4}$/.test(rawYear) ? Number(rawYear) : null;
    const malId = Number(req.query.malId);
    const anilistId = Number(req.query.anilistId);

    const hasMalId = Number.isFinite(malId) && malId > 0;
    const hasAnilistId = Number.isFinite(anilistId) && anilistId > 0;

    if (!rawTitle && !hasMalId && !hasAnilistId) {
      res.status(400).json({ error: 'Provide title, malId, or anilistId' });
      return;
    }

    const cacheKey = `${hasAnilistId ? anilistId : ''}|${hasMalId ? malId : ''}|${rawTitle.toLowerCase()}|${targetYear ?? ''}`;
    const cached = unifiedRatingsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.data);
      return;
    }

    let resolvedTitle = rawTitle;
    let resolvedYear = targetYear;
    let resolvedMalId: number | null = hasMalId ? malId : null;

    let anilistResult: {
      score: number | null;
      popularity: number | null;
      votesFormatted: string;
    } = { score: null, popularity: null, votesFormatted: '' };

    let malResult: {
      malId: number | null;
      score: number | null;
      scoredBy: number | null;
      rank: number | null;
      votesFormatted: string;
      url: string | null;
    } = { malId: resolvedMalId, score: null, scoredBy: null, rank: null, votesFormatted: '', url: null };

    let imdbResult: {
      found: boolean;
      imdbId: string | null;
      rating: number | null;
      votesCount: number | null;
      votesFormatted: string;
      imdbUrl: string | null;
    } = { found: false, imdbId: null, rating: null, votesCount: null, votesFormatted: '', imdbUrl: null };

    // 1) AniList GraphQL (free, no key)
    const anilistPromise = (async () => {
      try {
        const query = hasAnilistId
          ? `query ($id: Int) { Media(id: $id, type: ANIME) { id idMal averageScore popularity title { english romaji } seasonYear startDate { year } } }`
          : `query ($search: String) { Media(search: $search, type: ANIME) { id idMal averageScore popularity title { english romaji } seasonYear startDate { year } } }`;
        const variables = hasAnilistId ? { id: anilistId } : { search: rawTitle };
        const alRes = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'User-Agent': 'OtakuFlQmaStudio/1.0',
          },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(8000),
        });
        if (!alRes.ok) return;
        const json = (await alRes.json()) as {
          data?: {
            Media?: {
              id?: number;
              idMal?: number | null;
              averageScore?: number | null;
              popularity?: number | null;
              title?: { english?: string | null; romaji?: string | null };
              seasonYear?: number | null;
              startDate?: { year?: number | null };
            };
          };
        };
        const m = json.data?.Media;
        if (!m) return;
        if (typeof m.averageScore === 'number' && m.averageScore > 0) {
          anilistResult.score = Math.round((m.averageScore / 10) * 10) / 10;
        }
        if (typeof m.popularity === 'number' && m.popularity > 0) {
          anilistResult.popularity = m.popularity;
          anilistResult.votesFormatted = formatVotesCompactAr(m.popularity);
        }
        if (!resolvedMalId && m.idMal) resolvedMalId = m.idMal;
        if (!resolvedTitle) resolvedTitle = m.title?.english || m.title?.romaji || '';
        if (!resolvedYear) resolvedYear = m.startDate?.year || m.seasonYear || null;
      } catch {
        // graceful skip
      }
    })();

    await anilistPromise;

    // 2) Jikan v4 (free unofficial MAL API) + 3) IMDb (Cinemeta + suggestion + JSON-LD) in parallel
    const malPromise = (async () => {
      try {
        const jikanUrl = resolvedMalId
          ? `https://api.jikan.moe/v4/anime/${resolvedMalId}`
          : `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(resolvedTitle)}&limit=1&sfw=true`;
        const jRes = await fetch(jikanUrl, {
          headers: { 'User-Agent': 'OtakuFlQmaStudio/1.0' },
          signal: AbortSignal.timeout(8500),
        });
        if (!jRes.ok) return;
        const jJson = (await jRes.json()) as { data?: any };
        const entry = Array.isArray(jJson.data) ? jJson.data[0] : jJson.data;
        if (!entry) return;
        const score = Number(entry.score);
        const scoredBy = Number(entry.scored_by);
        const rank = Number(entry.rank);
        malResult = {
          malId: Number(entry.mal_id) || resolvedMalId,
          score: Number.isFinite(score) && score > 0 ? Math.round(score * 100) / 100 : null,
          scoredBy: Number.isFinite(scoredBy) && scoredBy > 0 ? Math.round(scoredBy) : null,
          rank: Number.isFinite(rank) && rank > 0 ? Math.round(rank) : null,
          votesFormatted: Number.isFinite(scoredBy) && scoredBy > 0 ? formatVotesCompactAr(scoredBy) : '',
          url: typeof entry.url === 'string' ? entry.url : null,
        };
      } catch {
        // graceful skip
      }
    })();

    const imdbPromise = (async () => {
      if (!resolvedTitle) return;
      try {
        const safeSlug = encodeURIComponent(resolvedTitle.slice(0, 80));
        const suggestRes = await fetch(`https://v3.sg.media-imdb.com/suggestion/x/${safeSlug}.json`, {
          headers: { 'User-Agent': 'OtakuFlQmaStudio/1.0' },
          signal: AbortSignal.timeout(8000),
        });
        if (!suggestRes.ok) return;
        const suggestJson = (await suggestRes.json()) as {
          d?: Array<{ id?: string; l?: string; y?: number; qid?: string }>;
        };
        const candidates = (suggestJson.d || []).filter(
          (c) => typeof c.id === 'string' && /^tt\d{5,}$/.test(c.id)
        );
        if (candidates.length === 0) return;

        const best = candidates
          .map((c) => {
            let score = 0;
            const qid = (c.qid || '').toLowerCase();
            if (qid.includes('tv') || qid.includes('series')) score += 4;
            else if (qid.includes('movie') || qid.includes('feature')) score += 3;
            if (resolvedYear && c.y === resolvedYear) score += 6;
            else if (resolvedYear && c.y && Math.abs(c.y - resolvedYear) <= 1) score += 3;
            if ((c.l || '').toLowerCase() === resolvedTitle.toLowerCase()) score += 5;
            else if ((c.l || '').toLowerCase().includes(resolvedTitle.toLowerCase())) score += 2;
            return { c, score };
          })
          .sort((a, b) => b.score - a.score)[0].c;

        const imdbId = best.id!;
        const isMovie = (best.qid || '').toLowerCase().includes('movie');
        let rating: number | null = null;
        let votesCount: number | null = null;

        for (const kind of isMovie ? ['movie', 'series'] : ['series', 'movie']) {
          try {
            const metaRes = await fetch(`https://v3-cinemeta.strem.io/meta/${kind}/${imdbId}.json`, {
              headers: { 'User-Agent': 'OtakuFlQmaStudio/1.0' },
              signal: AbortSignal.timeout(7000),
            });
            if (!metaRes.ok) continue;
            const metaJson = (await metaRes.json()) as { meta?: { imdbRating?: string | number } };
            const rawR = Number(metaJson.meta?.imdbRating);
            if (Number.isFinite(rawR) && rawR > 0 && rawR <= 10) {
              rating = Math.round(rawR * 10) / 10;
              break;
            }
          } catch {
            // continue
          }
        }

        try {
          const pageRes = await fetch(`https://www.imdb.com/title/${imdbId}/`, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; OtakuFlQmaStudio/1.0)',
              'Accept-Language': 'en-US,en;q=0.9',
            },
            signal: AbortSignal.timeout(7500),
          });
          if (pageRes.ok) {
            const html = await pageRes.text();
            const ldMatch = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
            if (ldMatch) {
              const ld = JSON.parse(ldMatch[1]) as {
                aggregateRating?: { ratingValue?: number | string; ratingCount?: number | string };
              };
              const rVal = Number(ld.aggregateRating?.ratingValue);
              const rCount = Number(ld.aggregateRating?.ratingCount);
              if (Number.isFinite(rVal) && rVal > 0 && rVal <= 10) {
                rating = Math.round(rVal * 10) / 10;
              }
              if (Number.isFinite(rCount) && rCount > 0) {
                votesCount = Math.round(rCount);
              }
            }
          }
        } catch {
          // graceful skip
        }

        imdbResult = {
          found: true,
          imdbId,
          rating,
          votesCount,
          votesFormatted: formatVotesCompactAr(votesCount),
          imdbUrl: `https://www.imdb.com/title/${imdbId}/`,
        };
      } catch {
        // graceful skip
      }
    })();

    await Promise.all([malPromise, imdbPromise]);

    const payload = {
      title: resolvedTitle,
      year: resolvedYear,
      anilist: anilistResult,
      mal: malResult,
      imdb: imdbResult,
    };

    unifiedRatingsCache.set(cacheKey, {
      data: payload,
      expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    });
    res.json(payload);
  });

  // =========================================================================
  // Admin Auth Endpoints
  // =========================================================================

  app.get('/api/admin/auth-status', (req, res) => {
    const token = extractBearerToken(req);
    const session = token ? verifyAdminTokenSession(token) : null;
    res.json({
      needsSetup: needsAdminSetup(),
      authenticated: Boolean(session),
      user: session,
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    if (!needsAdminSetup()) {
      res.status(409).json({ error: 'تم إعداد حساب الإدارة الرئيسي مسبقًا.' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const username = typeof req.body?.username === 'string' ? req.body.username : 'admin';
    const displayName =
      typeof req.body?.displayName === 'string' ? req.body.displayName : 'المدير الرئيسي';

    const user = claimFirstRunAdminPasscode({ passcode, username, displayName });
    if (!user) {
      res.status(400).json({ error: 'يجب أن يتكون رمز الإدارة من 4 أحرف على الأقل.' });
      return;
    }

    recordActivityLog({
      actorUsername: user.username,
      actorRole: user.role,
      actionType: 'auth_login',
      entityType: 'auth',
      summary: `إعداد حساب المدير الرئيسي (${user.username}) وتسجيل الدخول لأول مرة`,
    });

    res.json({ token: issueAdminToken(user), user });
  });

  app.post('/api/admin/login', (req, res) => {
    if (needsAdminSetup()) {
      res.status(409).json({ error: 'يرجى تعيين رمز الإدارة أولًا.' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const username = typeof req.body?.username === 'string' ? req.body.username : undefined;

    const user = authenticateAdminLogin({ username, passcode });
    if (!user) {
      res.status(401).json({ error: 'بيانات الدخول أو رمز الإدارة غير صحيحة.' });
      return;
    }

    recordActivityLog({
      actorUsername: user.username,
      actorRole: user.role,
      actionType: 'auth_login',
      entityType: 'auth',
      summary: `تسجيل دخول إلى لوحة الإدارة (${user.displayName})`,
    });

    res.json({ token: issueAdminToken(user), user });
  });

  // =========================================================================
  // Admin Overview, Global Search & Quality / Notifications
  // =========================================================================

  app.get(
    '/api/admin/overview',
    requireAdminAuth,
    (req: AuthenticatedRequest, res) => {
      const tf = req.query.timeframe;
      const timeframe =
        tf === '7d' || tf === '30d' || tf === '90d' || tf === 'all' ? tf : '30d';
      res.json(buildAdminOverview(timeframe));
    }
  );

  app.get(
    '/api/admin/search',
    requireAdminAuth,
    (req: AuthenticatedRequest, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      res.json(runGlobalAdminSearch(q));
    }
  );

  app.get('/api/admin/quality-issues', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    const season = typeof req.query?.season === 'string' ? req.query.season : undefined;
    const issues = scanDataQualityIssues(season);
    res.json({ issues, total: issues.length });
  });

  app.get('/api/admin/notifications', requireAdminAuth, (_req, res) => {
    const items = buildAdminNotifications();
    res.json({
      items,
      unreadCount: items.filter((n) => n.state === 'unread').length,
    });
  });

  app.post(
    '/api/admin/notifications/state',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const keys = Array.isArray(req.body?.keys)
        ? req.body.keys.filter((k: unknown): k is string => typeof k === 'string')
        : [];
      const state = req.body?.state === 'archived' ? 'archived' : 'read';
      setNotificationState(keys, state);
      const items = buildAdminNotifications();
      res.json({
        items,
        unreadCount: items.filter((n) => n.state === 'unread').length,
      });
    }
  );

  // =========================================================================
  // Gemini AI Arabic Synopsis Translation (Admin-Only Server Endpoint)
  // =========================================================================

  app.post('/api/admin/translate-synopsis', async (req: AuthenticatedRequest, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول بحساب الإدارة أولاً.' });
      return;
    }

    let adminUser = verifyAdminTokenSession(token);
    if (adminUser) {
      if (adminUser.role !== 'super_admin' && adminUser.role !== 'admin' && adminUser.role !== 'editor') {
        res.status(403).json({ error: 'صلاحيات دورك الحالي لا تسمح باستخدام خدمة الترجمة.' });
        return;
      }
    } else {
      const fbResult = await verifyFirebaseAdminIdToken(token);
      if (fbResult.status === 'forbidden') {
        res.status(403).json({ error: 'الحساب الحالي لا يملك صلاحيات الإدارة لتوليد الترجمات.' });
        return;
      }
      if (fbResult.status === 'invalid') {
        res.status(401).json({ error: 'تعذر التحقق من جلسة الإدارة. يرجى إعادة تسجيل الدخول.' });
        return;
      }
      adminUser = fbResult.user;
    }

    const rateKey = `translate:${adminUser.username}:${req.ip || 'unknown'}`;
    const rate = translateRateLimiter.check(rateKey);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `تم تجاوز الحد المسموح لطلبات الترجمة مؤقتًا. يرجى الانتظار ${rate.retryAfterSeconds} ثانية ثم إعادة المحاولة.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'بيانات الطلب غير صالحة.' });
      return;
    }

    const rawDescription = typeof body.description === 'string' ? body.description.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 300) : null;
    const nativeTitle =
      typeof body.nativeTitle === 'string' ? body.nativeTitle.trim().slice(0, 200) : null;

    if (!rawDescription && !title) {
      res.status(400).json({
        error: 'لا توجد بيانات مصدرية (اسم أو نبذة إنجليزية) للترجمة.',
        code: 'MISSING_DESCRIPTION',
      });
      return;
    }

    if (rawDescription.length > MAX_SOURCE_DESCRIPTION_LENGTH) {
      res.status(400).json({
        error: `النص الإنجليزي المصدر طويل جدًا (الحد الأقصى ${MAX_SOURCE_DESCRIPTION_LENGTH} حرف).`,
        code: 'DESCRIPTION_TOO_LONG',
      });
      return;
    }

    const requestedTarget =
      body.target === 'title' || body.target === 'synopsis' || body.target === 'both'
        ? body.target
        : rawDescription && title
          ? 'both'
          : rawDescription
            ? 'synopsis'
            : 'title';

    const requestedModel =
      typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined;
    const seasonKeyRaw = typeof body.seasonKey === 'string' ? body.seasonKey.trim() : null;
    const saveDirectly = Boolean(body.saveDirectly);

    const genres = Array.isArray(body.genres)
      ? body.genres
          .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
          .map((g) => g.trim().slice(0, 40))
          .slice(0, 10)
      : [];
    const animeIdNum =
      body.animeId !== undefined && Number.isInteger(Number(body.animeId)) && Number(body.animeId) > 0
        ? Number(body.animeId)
        : null;

    try {
      const translated = await translateAnimeMetadataToArabic(
        {
          target: requestedTarget,
          title,
          nativeTitle,
          description: rawDescription,
          genres,
        },
        requestedModel ? { modelOverride: requestedModel } : undefined
      );

      if (!translated.arabicSynopsis && !translated.arabicTitle) {
        res.status(502).json({
          error: 'لم تُعد خدمة الترجمة نصًا عربيًا صالحًا. يرجى إعادة المحاولة.',
          code: 'INVALID_RESPONSE',
        });
        return;
      }

      if (saveDirectly && animeIdNum && seasonKeyRaw) {
        try {
          upsertAnimeOverride({
            seasonKey: seasonKeyRaw,
            animeId: animeIdNum,
            ...(translated.arabicTitle ? { arabicTitle: translated.arabicTitle } : {}),
            ...(translated.arabicSynopsis ? { arabicSynopsis: translated.arabicSynopsis } : {}),
          });

          const existingRec = getAnimeRecordsForSeason(seasonKeyRaw).get(animeIdNum);
          if (existingRec) {
            upsertAnimeRecord({
              seasonKey: seasonKeyRaw,
              animeId: animeIdNum,
              arabicTitle: translated.arabicTitle ?? existingRec.arabic_title,
              arabicSynopsis: translated.arabicSynopsis ?? existingRec.arabic_synopsis,
            });
          }
        } catch (saveErr) {
          console.warn('[translate] auto-save override warning:', saveErr);
        }
      }

      try {
        recordActivityLog({
          actorUsername: adminUser.username,
          actorRole: adminUser.role,
          actionType: 'anime_update',
          entityType: 'anime',
          entityId: animeIdNum ? String(animeIdNum) : undefined,
          summary: `ترجمة بيانات الأنمي عبر Gemini (${translated.modelUsed || requestedModel || 'gemini'})`,
        });
      } catch {
        // Non-blocking audit log fallback
      }

      res.json({
        arabicTitle: translated.arabicTitle,
        arabicSynopsis: translated.arabicSynopsis,
        model: translated.modelUsed,
        sourceDescription: rawDescription,
        saved: saveDirectly,
      });
    } catch (err) {
      if (err instanceof TranslateServiceError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      res.status(502).json({
        error: 'تعذر إتمام الترجمة عبر Gemini حاليًا. يرجى المحاولة مرة أخرى.',
        code: 'UNKNOWN_ERROR',
      });
    }
  });

  // Alias endpoint for full metadata translation
  app.post('/api/admin/translate-metadata', (req, res, next) => {
    (app as any)._router.handle(req, res, next);
  });

  // =========================================================================
  // Free Gemini AI Daily Post & News-to-Template Studio Endpoints
  // =========================================================================

  async function resolveAiAdminUser(
    req: AuthenticatedRequest,
    res: express.Response
  ): Promise<{ username: string; role: AdminRole } | null> {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول بحساب الإدارة أولاً.' });
      return null;
    }

    const adminUser = verifyAdminTokenSession(token);
    if (adminUser) {
      if (adminUser.role !== 'super_admin' && adminUser.role !== 'admin' && adminUser.role !== 'editor') {
        res.status(403).json({ error: 'صلاحيات دورك الحالي لا تسمح باستخدام المساعد الذكي.' });
        return null;
      }
      return adminUser;
    }

    const fbResult = await verifyFirebaseAdminIdToken(token);
    if (fbResult.status === 'forbidden') {
      res.status(403).json({ error: 'الحساب الحالي لا يملك صلاحيات الإدارة لاستخدام المساعد الذكي.' });
      return null;
    }
    if (fbResult.status === 'invalid') {
      res.status(401).json({ error: 'تعذر التحقق من جلسة الإدارة. يرجى إعادة تسجيل الدخول.' });
      return null;
    }
    return fbResult.user;
  }

  app.post('/api/admin/ai/daily-suggestions', async (req: AuthenticatedRequest, res) => {
    const adminUser = await resolveAiAdminUser(req, res);
    if (!adminUser) return;

    const rateKey = `ai_daily:${adminUser.username}:${req.ip || 'unknown'}`;
    const rate = translateRateLimiter.check(rateKey);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `طلبات سريعة متتالية. يرجى الانتظار ${rate.retryAfterSeconds} ثانية ثم إعادة المحاولة.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {}) as Record<string, unknown>;

    try {
      const result = await generateDailyPostSuggestionsWithGemini({
        dateLabel: typeof body.dateLabel === 'string' ? body.dateLabel : undefined,
        seasonLabel: typeof body.seasonLabel === 'string' ? body.seasonLabel : undefined,
        focusTopic: typeof body.focusTopic === 'string' ? body.focusTopic : undefined,
        animeCatalogSummaries: Array.isArray(body.animeCatalogSummaries)
          ? body.animeCatalogSummaries.slice(0, 14)
          : undefined,
        newsHeadlines: Array.isArray(body.newsHeadlines)
          ? body.newsHeadlines.slice(0, 8)
          : undefined,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof TranslateServiceError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      res.status(502).json({
        error: 'تعذر توليد اقتراحات بوست اليوم عبر Gemini حاليًا.',
        code: 'UNKNOWN_ERROR',
      });
    }
  });

  app.post('/api/admin/ai/news-to-template', async (req: AuthenticatedRequest, res) => {
    const adminUser = await resolveAiAdminUser(req, res);
    if (!adminUser) return;

    const rateKey = `ai_news:${adminUser.username}:${req.ip || 'unknown'}`;
    const rate = translateRateLimiter.check(rateKey);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `طلبات سريعة متتالية. يرجى الانتظار ${rate.retryAfterSeconds} ثانية ثم إعادة المحاولة.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {}) as Record<string, unknown>;

    try {
      const result = await convertNewsToTemplateWithGemini({
        newsText: typeof body.newsText === 'string' ? body.newsText : undefined,
        newsUrl: typeof body.newsUrl === 'string' ? body.newsUrl : undefined,
        preferredTemplate:
          typeof body.preferredTemplate === 'string'
            ? (body.preferredTemplate as any)
            : 'auto',
        seasonLabel: typeof body.seasonLabel === 'string' ? body.seasonLabel : undefined,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof TranslateServiceError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      res.status(502).json({
        error: 'تعذر تحويل الخبر إلى قالب عبر Gemini حاليًا.',
        code: 'UNKNOWN_ERROR',
      });
    }
  });

  // =========================================================================
  // Anime Full CRUD & Bulk Actions
  // =========================================================================

  app.post(
    '/api/admin/anime/:seasonKey',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const { season, year } = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${season}_${year}`;
      const body = req.body as Record<string, unknown>;

      const titleRomaji =
        cleanOptionalText(body.titleRomaji, 250) ||
        cleanOptionalText(body.titleEnglish, 250) ||
        cleanOptionalText(body.arabicTitle, 250);
      if (!titleRomaji) {
        res.status(400).json({ error: 'يجب إدخال اسم الأنمي بالإنجليزية أو العربية.' });
        return;
      }

      const animeId = allocateNextCustomAnimeId();
      const { startDate, datePrecision } = normalizeStartDateAndPrecision({
        year: body.startYear ? Number(body.startYear) : year,
        month: body.startMonth ? Number(body.startMonth) : null,
        day: body.startDay ? Number(body.startDay) : null,
      });
      const weekday =
        typeof body.weekday === 'string'
          ? (body.weekday as WeekdayKey)
          : deriveWeekday(startDate, null);

      const category: AnimeCategory = VALID_CATEGORIES.includes(body.category as AnimeCategory)
        ? (body.category as AnimeCategory)
        : 'new';
      const reviewStatus: ContentReviewStatus = VALID_REVIEW_STATUSES.includes(
        body.reviewStatus as ContentReviewStatus
      )
        ? (body.reviewStatus as ContentReviewStatus)
        : 'published';

      const rawCover = typeof body.coverImage === 'string' ? body.coverImage.trim() : '';
      const coverImage = rawCover ? sanitizeHttpUrl(rawCover) : null;
      if (rawCover && !coverImage) {
        res.status(400).json({ error: 'رابط الصورة الرئيسية غير صالح. يجب أن يبدأ بـ http:// أو https:// أو /' });
        return;
      }

      const rawBanner = typeof body.bannerImage === 'string' ? body.bannerImage.trim() : '';
      const bannerImage = rawBanner ? sanitizeHttpUrl(rawBanner) : null;
      if (rawBanner && !bannerImage) {
        res.status(400).json({ error: 'رابط صورة الخلفية غير صالح. يجب أن يبدأ بـ http:// أو https:// أو /' });
        return;
      }

      const rawOfficialUrl =
        typeof body.officialSiteUrl === 'string' ? body.officialSiteUrl.trim() : '';
      const officialSiteUrl = rawOfficialUrl ? sanitizeLinkUrl(rawOfficialUrl) : null;
      if (rawOfficialUrl && !officialSiteUrl) {
        res.status(400).json({ error: 'رابط الموقع الرسمي غير صالح. يجب أن يبدأ بـ https:// أو http://' });
        return;
      }

      upsertAnimeRecord({
        seasonKey: normalizedKey,
        animeId,
        titleRomaji,
        titleEnglish: cleanOptionalText(body.titleEnglish, 250) ?? titleRomaji,
        titleNative: cleanOptionalText(body.titleNative, 250) ?? null,
        arabicTitle: cleanOptionalText(body.arabicTitle, 250) ?? null,
        arabicSynopsis: cleanOptionalText(body.arabicSynopsis, 2500) ?? null,
        description: cleanOptionalText(body.description, 2500) ?? null,
        coverImage,
        bannerImage,
        format: cleanOptionalText(body.format, 40) ?? 'TV',
        category,
        genres: cleanStringArray(body.genres) ?? [],
        studios: cleanStringArray(body.studios) ?? [],
        startDate,
        datePrecision,
        weekday,
        episodes:
          body.episodes !== undefined && body.episodes !== null && body.episodes !== ''
            ? Math.max(1, Number(body.episodes) || 1)
            : null,
        episodesEstimated: Boolean(body.episodesEstimated ?? body.episodes == null),
        sourceMaterial: cleanOptionalText(body.sourceMaterial, 40) ?? 'MANGA',
        productionStatus: cleanOptionalText(body.productionStatus, 40) ?? 'NOT_YET_RELEASED',
        popularity: Number(body.popularity) || 5000,
        score:
          body.score !== undefined && body.score !== null && body.score !== ''
            ? Math.min(100, Math.max(0, Number(body.score)))
            : null,
        officialSiteUrl,
        externalLinks: cleanExternalLinks(body.externalLinks) ?? [],
        broadcastOverride: cleanOptionalText(body.broadcastOverride, 120) ?? null,
        hidden: Boolean(body.hidden),
        pinned: Boolean(body.pinned),
        reviewStatus,
        dataSource: body.clonedFromId ? 'manual' : 'manual',
        lastVerifiedAt: new Date().toISOString(),
        isCustom: true,
        isDeleted: false,
        clearedFields: [],
      });

      const snap = getLocalSeasonSnapshot(normalizedKey, true);
      const created = snap.items.find((i) => i.id === animeId);

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: body.clonedFromId ? 'anime_clone' : 'anime_create',
        entityType: 'anime',
        entityId: String(animeId),
        summary: `${body.clonedFromId ? 'استنساخ' : 'إضافة'} أنمي "${created?.arabicTitle || titleRomaji}" إلى ${normalizedKey}`,
      });

      res.status(201).json({ anime: created });
    }
  );

  app.put(
    '/api/admin/anime/:seasonKey/:animeId',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const { season, year } = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${season}_${year}`;
      const animeId = Number(req.params.animeId);
      if (!Number.isInteger(animeId) || animeId <= 0) {
        res.status(400).json({ error: 'معرف الأنمي غير صالح.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const currentSnap = getLocalSeasonSnapshot(normalizedKey, true);
      const existingItem = currentSnap.items.find((i) => i.id === animeId);

      // Handle moving anime to a different season
      const targetSeasonRaw =
        typeof body.targetSeasonKey === 'string' ? parseSeasonKey(body.targetSeasonKey) : null;
      const targetSeasonKey = targetSeasonRaw
        ? `${targetSeasonRaw.season}_${targetSeasonRaw.year}`
        : normalizedKey;

      const startDatePayload =
        body.startYear !== undefined ||
        body.startMonth !== undefined ||
        body.startDay !== undefined
          ? normalizeStartDateAndPrecision({
              year:
                body.startYear !== undefined
                  ? body.startYear
                    ? Number(body.startYear)
                    : null
                  : (existingItem?.startDate.year ?? null),
              month:
                body.startMonth !== undefined
                  ? body.startMonth
                    ? Number(body.startMonth)
                    : null
                  : (existingItem?.startDate.month ?? null),
              day:
                body.startDay !== undefined
                  ? body.startDay
                    ? Number(body.startDay)
                    : null
                  : (existingItem?.startDate.day ?? null),
            })
          : undefined;

      const nextTitleRomaji =
        cleanOptionalText(body.titleRomaji, 250) ??
        existingItem?.title.romaji ??
        cleanOptionalText(body.titleEnglish, 250) ??
        'Untitled Anime';

      let nextCoverImage: string | null | undefined =
        targetSeasonKey !== normalizedKey ? existingItem?.coverImage : undefined;
      if (body.coverImage !== undefined) {
        const rawCover = typeof body.coverImage === 'string' ? body.coverImage.trim() : '';
        if (rawCover) {
          const parsedCover = sanitizeHttpUrl(rawCover);
          if (!parsedCover) {
            res.status(400).json({
              error: 'رابط الصورة الرئيسية غير صالح. يجب أن يبدأ بـ http:// أو https:// أو /',
            });
            return;
          }
          nextCoverImage = parsedCover;
        } else {
          nextCoverImage = null;
        }
      }

      let nextBannerImage: string | null | undefined =
        targetSeasonKey !== normalizedKey ? existingItem?.bannerImage : undefined;
      if (body.bannerImage !== undefined) {
        const rawBanner = typeof body.bannerImage === 'string' ? body.bannerImage.trim() : '';
        if (rawBanner) {
          const parsedBanner = sanitizeHttpUrl(rawBanner);
          if (!parsedBanner) {
            res.status(400).json({
              error: 'رابط صورة الخلفية غير صالح. يجب أن يبدأ بـ http:// أو https:// أو /',
            });
            return;
          }
          nextBannerImage = parsedBanner;
        } else {
          nextBannerImage = null;
        }
      }

      let nextOfficialSiteUrl: string | null | undefined =
        targetSeasonKey !== normalizedKey ? existingItem?.officialSiteUrl : undefined;
      if (body.officialSiteUrl !== undefined) {
        const rawSite =
          typeof body.officialSiteUrl === 'string' ? body.officialSiteUrl.trim() : '';
        if (rawSite) {
          const parsedSite = sanitizeLinkUrl(rawSite);
          if (!parsedSite) {
            res.status(400).json({
              error: 'رابط الموقع الرسمي غير صالح. يجب أن يبدأ بـ https:// أو http://',
            });
            return;
          }
          nextOfficialSiteUrl = parsedSite;
        } else {
          nextOfficialSiteUrl = null;
        }
      }

      const nextTitleEnglish =
        body.titleEnglish !== undefined
          ? cleanOptionalText(body.titleEnglish, 250)
          : targetSeasonKey !== normalizedKey
            ? existingItem?.title.english
            : undefined;
      const nextTitleNative =
        body.titleNative !== undefined
          ? cleanOptionalText(body.titleNative, 250)
          : targetSeasonKey !== normalizedKey
            ? existingItem?.title.native
            : undefined;
      const nextArabicTitle =
        body.arabicTitle !== undefined
          ? cleanOptionalText(body.arabicTitle, 250)
          : targetSeasonKey !== normalizedKey
            ? existingItem?.arabicTitle
            : undefined;
      const nextArabicSynopsis =
        body.arabicSynopsis !== undefined
          ? cleanOptionalText(body.arabicSynopsis, 2500)
          : targetSeasonKey !== normalizedKey
            ? existingItem?.arabicSynopsis
            : undefined;
      const nextDescription =
        body.description !== undefined
          ? cleanOptionalText(body.description, 2500)
          : targetSeasonKey !== normalizedKey
            ? existingItem?.description
            : undefined;
      const nextEpisodes =
        body.episodes !== undefined
          ? body.episodes !== null && body.episodes !== ''
            ? Math.max(1, Number(body.episodes) || 1)
            : null
          : undefined;
      const nextScore =
        body.score !== undefined
          ? body.score !== null && body.score !== ''
            ? Math.min(100, Math.max(0, Number(body.score)))
            : null
          : undefined;
      const nextBroadcastOverride =
        body.broadcastOverride !== undefined
          ? cleanOptionalText(body.broadcastOverride, 120)
          : undefined;

      const existingRecord = getAnimeRecordsForSeason(targetSeasonKey).get(animeId);
      const clearedSet = new Set<string>();
      if (existingRecord?.cleared_fields_json) {
        try {
          const parsed = JSON.parse(existingRecord.cleared_fields_json);
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              if (typeof entry === 'string') clearedSet.add(entry);
            }
          }
        } catch {
          // Ignore malformed legacy value
        }
      }
      const syncClearedFlag = (field: string, nextVal: unknown) => {
        if (nextVal === undefined) return;
        if (nextVal === null) clearedSet.add(field);
        else clearedSet.delete(field);
      };
      syncClearedFlag('titleEnglish', nextTitleEnglish);
      syncClearedFlag('titleNative', nextTitleNative);
      syncClearedFlag('arabicTitle', nextArabicTitle);
      syncClearedFlag('arabicSynopsis', nextArabicSynopsis);
      syncClearedFlag('description', nextDescription);
      syncClearedFlag('coverImage', nextCoverImage);
      syncClearedFlag('bannerImage', nextBannerImage);
      syncClearedFlag('episodes', nextEpisodes);
      syncClearedFlag('score', nextScore);
      syncClearedFlag('officialSiteUrl', nextOfficialSiteUrl);
      syncClearedFlag('broadcastOverride', nextBroadcastOverride);

      upsertAnimeRecord({
        seasonKey: targetSeasonKey,
        animeId,
        titleRomaji:
          body.titleRomaji !== undefined
            ? nextTitleRomaji
            : targetSeasonKey !== normalizedKey
              ? existingItem?.title.romaji
              : undefined,
        titleEnglish: nextTitleEnglish,
        titleNative: nextTitleNative,
        arabicTitle: nextArabicTitle,
        arabicSynopsis: nextArabicSynopsis,
        description: nextDescription,
        coverImage: nextCoverImage,
        bannerImage: nextBannerImage,
        format:
          body.format !== undefined
            ? cleanOptionalText(body.format, 40)
            : targetSeasonKey !== normalizedKey
              ? existingItem?.format
              : undefined,
        category:
          body.category !== undefined && VALID_CATEGORIES.includes(body.category as AnimeCategory)
            ? (body.category as AnimeCategory)
            : targetSeasonKey !== normalizedKey
              ? existingItem?.category
              : undefined,
        genres:
          body.genres !== undefined
            ? cleanStringArray(body.genres)
            : targetSeasonKey !== normalizedKey
              ? existingItem?.genres
              : undefined,
        studios:
          body.studios !== undefined
            ? cleanStringArray(body.studios)
            : targetSeasonKey !== normalizedKey
              ? existingItem?.studios
              : undefined,
        startDate: startDatePayload?.startDate,
        datePrecision: startDatePayload?.datePrecision,
        weekday:
          typeof body.weekday === 'string'
            ? (body.weekday as WeekdayKey)
            : startDatePayload
              ? deriveWeekday(startDatePayload.startDate, existingItem?.nextAiringAt ?? null)
              : undefined,
        episodes: nextEpisodes,
        episodesEstimated:
          body.episodesEstimated !== undefined ? Boolean(body.episodesEstimated) : undefined,
        sourceMaterial:
          body.sourceMaterial !== undefined
            ? cleanOptionalText(body.sourceMaterial, 40)
            : undefined,
        productionStatus:
          body.productionStatus !== undefined
            ? cleanOptionalText(body.productionStatus, 40)
            : undefined,
        score: nextScore,
        officialSiteUrl: nextOfficialSiteUrl,
        externalLinks:
          body.externalLinks !== undefined ? cleanExternalLinks(body.externalLinks) : undefined,
        broadcastOverride: nextBroadcastOverride,
        hidden: typeof body.hidden === 'boolean' ? body.hidden : undefined,
        pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
        reviewStatus:
          body.reviewStatus !== undefined &&
          VALID_REVIEW_STATUSES.includes(body.reviewStatus as ContentReviewStatus)
            ? (body.reviewStatus as ContentReviewStatus)
            : undefined,
        lastVerifiedAt: new Date().toISOString(),
        isCustom: targetSeasonKey !== normalizedKey ? true : existingItem?.isCustom,
        isDeleted: false,
        clearedFields: Array.from(clearedSet),
      });

      if (targetSeasonKey !== normalizedKey) {
        markAnimeDeleted(normalizedKey, animeId);
      }

      const updatedSnap = getLocalSeasonSnapshot(targetSeasonKey, true);
      const updatedItem = updatedSnap.items.find((i) => i.id === animeId);

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'anime_update',
        entityType: 'anime',
        entityId: String(animeId),
        summary:
          targetSeasonKey !== normalizedKey
            ? `نقل أنمي #${animeId} من ${normalizedKey} إلى ${targetSeasonKey}`
            : `تعديل بيانات أنمي "${updatedItem?.arabicTitle || updatedItem?.title.english || animeId}"`,
      });

      res.json({ anime: updatedItem, seasonKey: targetSeasonKey });
    }
  );

  app.delete(
    '/api/admin/anime/:seasonKey/:animeId',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const { season, year } = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${season}_${year}`;
      const animeId = Number(req.params.animeId);
      if (!Number.isInteger(animeId) || animeId <= 0) {
        res.status(400).json({ error: 'معرف الأنمي غير صالح.' });
        return;
      }
      markAnimeDeleted(normalizedKey, animeId);
      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'anime_delete',
        entityType: 'anime',
        entityId: String(animeId),
        summary: `حذف أنمي #${animeId} من موسم ${normalizedKey}`,
      });
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/admin/anime/:seasonKey/bulk',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const { season, year } = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${season}_${year}`;
      const animeIds = Array.isArray(req.body?.animeIds)
        ? req.body.animeIds.map((n: unknown) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0)
        : [];
      const action = typeof req.body?.action === 'string' ? req.body.action : '';

      if (animeIds.length === 0) {
        res.status(400).json({ error: 'لم يتم تحديد أي أنميات.' });
        return;
      }

      if (!ALLOWED_BULK_ACTIONS.has(action)) {
        res.status(400).json({ error: 'عملية جماعية غير معروفة.' });
        return;
      }

      if (
        (action === 'delete' || action === 'move') &&
        req.adminUser!.role !== 'super_admin' &&
        req.adminUser!.role !== 'admin'
      ) {
        res.status(403).json({ error: 'صلاحياتك لا تسمح بالحذف أو النقل الجماعي.' });
        return;
      }

      let resolvedMoveTargetKey: string | null = null;
      if (action === 'move') {
        if (typeof req.body?.targetSeasonKey !== 'string' || !req.body.targetSeasonKey.trim()) {
          res.status(400).json({ error: 'يرجى تحديد الموسم الهدف للنقل.' });
          return;
        }
        const targetParsed = parseSeasonKey(req.body.targetSeasonKey);
        resolvedMoveTargetKey = `${targetParsed.season}_${targetParsed.year}`;
        if (resolvedMoveTargetKey === normalizedKey) {
          res.status(400).json({ error: 'الموسم الهدف مطابق للموسم الحالي.' });
          return;
        }
      }

      const snap = getLocalSeasonSnapshot(normalizedKey, true);
      const lookup = new Map(snap.items.map((i) => [i.id, i]));

      for (const id of animeIds) {
        const existing = lookup.get(id);
        switch (action) {
          case 'publish':
            upsertAnimeRecord({
              seasonKey: normalizedKey,
              animeId: id,
              reviewStatus: 'published',
              hidden: false,
              lastVerifiedAt: new Date().toISOString(),
            });
            break;
          case 'in_review':
            upsertAnimeRecord({ seasonKey: normalizedKey, animeId: id, reviewStatus: 'in_review' });
            break;
          case 'needs_update':
            upsertAnimeRecord({ seasonKey: normalizedKey, animeId: id, reviewStatus: 'needs_update' });
            break;
          case 'archive':
            upsertAnimeRecord({
              seasonKey: normalizedKey,
              animeId: id,
              reviewStatus: 'archived',
              hidden: true,
            });
            break;
          case 'pin':
            upsertAnimeRecord({ seasonKey: normalizedKey, animeId: id, pinned: true });
            break;
          case 'unpin':
            upsertAnimeRecord({ seasonKey: normalizedKey, animeId: id, pinned: false });
            break;
          case 'hide':
            upsertAnimeRecord({ seasonKey: normalizedKey, animeId: id, hidden: true });
            break;
          case 'show':
            upsertAnimeRecord({ seasonKey: normalizedKey, animeId: id, hidden: false });
            break;
          case 'delete':
            markAnimeDeleted(normalizedKey, id);
            break;
          case 'move': {
            if (!resolvedMoveTargetKey || !existing) break;
            upsertAnimeRecord({
              seasonKey: resolvedMoveTargetKey,
              animeId: id,
              titleRomaji: existing.title.romaji,
              titleEnglish: existing.title.english,
              titleNative: existing.title.native,
              arabicTitle: existing.arabicTitle,
              arabicSynopsis: existing.arabicSynopsis,
              description: existing.description,
              coverImage: existing.coverImage,
              bannerImage: existing.bannerImage,
              format: existing.format,
              category: existing.category,
              genres: existing.genres,
              studios: existing.studios,
              startDate: existing.startDate,
              datePrecision: existing.datePrecision,
              weekday: existing.weekday,
              episodes: existing.episodes,
              episodesEstimated: existing.episodesEstimated,
              sourceMaterial: existing.sourceMaterial ?? null,
              productionStatus: existing.productionStatus ?? existing.status ?? null,
              popularity: existing.popularity,
              score: existing.score ?? null,
              officialSiteUrl: existing.officialSiteUrl ?? null,
              externalLinks: existing.externalLinks ?? [],
              broadcastOverride: existing.broadcastOverride,
              hidden: existing.hidden,
              pinned: existing.pinned,
              reviewStatus: existing.reviewStatus ?? 'published',
              isCustom: true,
              isDeleted: false,
            });
            markAnimeDeleted(normalizedKey, id);
            break;
          }
          default:
            res.status(400).json({ error: 'عملية جماعية غير معروفة.' });
            return;
        }
      }

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'anime_bulk',
        entityType: 'anime',
        entityId: normalizedKey,
        summary: `عملية جماعية (${action}) على ${animeIds.length} أنمي في موسم ${normalizedKey}`,
      });

      res.json({ ok: true, count: animeIds.length });
    }
  );

  // Legacy-compatible Override Routes
  app.put(
    '/api/admin/override/:seasonKey/:animeId',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const { season, year } = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${season}_${year}`;
      const animeId = Number(req.params.animeId);
      if (!Number.isInteger(animeId) || animeId <= 0) {
        res.status(400).json({ error: 'معرف الأنمي غير صالح.' });
        return;
      }

      const body = req.body as {
        hidden?: boolean;
        pinned?: boolean;
        arabicTitle?: string | null;
        arabicSynopsis?: string | null;
        broadcastOverride?: string | null;
      };

      const ovArabicTitle = cleanOptionalText(body.arabicTitle, 200);
      const ovArabicSynopsis = cleanOptionalText(body.arabicSynopsis, 1200);
      const ovBroadcast = cleanOptionalText(body.broadcastOverride, 120);

      const existingRecord = getAnimeRecordsForSeason(normalizedKey).get(animeId);
      const clearedSet = new Set<string>();
      if (existingRecord?.cleared_fields_json) {
        try {
          const parsed = JSON.parse(existingRecord.cleared_fields_json);
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              if (typeof entry === 'string') clearedSet.add(entry);
            }
          }
        } catch {
          // Ignore malformed legacy value
        }
      }
      if (ovArabicTitle !== undefined) {
        if (ovArabicTitle === null) clearedSet.add('arabicTitle');
        else clearedSet.delete('arabicTitle');
      }
      if (ovArabicSynopsis !== undefined) {
        if (ovArabicSynopsis === null) clearedSet.add('arabicSynopsis');
        else clearedSet.delete('arabicSynopsis');
      }
      if (ovBroadcast !== undefined) {
        if (ovBroadcast === null) clearedSet.add('broadcastOverride');
        else clearedSet.delete('broadcastOverride');
      }

      const saved = upsertAnimeOverride({
        seasonKey: normalizedKey,
        animeId,
        hidden: typeof body.hidden === 'boolean' ? body.hidden : undefined,
        pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
        arabicTitle: ovArabicTitle,
        arabicSynopsis: ovArabicSynopsis,
        broadcastOverride: ovBroadcast,
      });

      upsertAnimeRecord({
        seasonKey: normalizedKey,
        animeId,
        hidden: typeof body.hidden === 'boolean' ? body.hidden : undefined,
        pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
        arabicTitle: ovArabicTitle,
        arabicSynopsis: ovArabicSynopsis,
        broadcastOverride: ovBroadcast,
        clearedFields: Array.from(clearedSet),
      });

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'anime_update',
        entityType: 'anime',
        entityId: String(animeId),
        summary: `تعديل سريع لأنمي #${animeId} في موسم ${normalizedKey}`,
      });

      res.json({ override: saved });
    }
  );

  app.delete(
    '/api/admin/override/:seasonKey/:animeId',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const { season, year } = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${season}_${year}`;
      const animeId = Number(req.params.animeId);
      if (!Number.isInteger(animeId) || animeId <= 0) {
        res.status(400).json({ error: 'معرف الأنمي غير صالح.' });
        return;
      }
      deleteAnimeOverride(normalizedKey, animeId);
      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'anime_update',
        entityType: 'anime',
        entityId: String(animeId),
        summary: `استعادة البيانات الأصلية لأنمي #${animeId} في موسم ${normalizedKey}`,
      });
      res.json({ ok: true });
    }
  );

  // =========================================================================
  // Seasons Management
  // =========================================================================

  app.get('/api/admin/seasons', requireAdminAuth, (_req, res) => {
    const metas = listSeasonsMeta();
    const enriched = metas.map((m) => {
      const snap = getLocalSeasonSnapshot(m.seasonKey, true);
      const publishedCount = snap.items.filter((i) => !i.hidden).length;
      const hiddenCount = snap.items.filter((i) => i.hidden).length;
      const agg = queryCommunityAggregates(m.seasonKey);
      return {
        ...m,
        animeCount: snap.items.length,
        publishedCount,
        hiddenCount,
        deletedCount: 0,
        participantsCount: agg.totalParticipants,
        votesCount: agg.totalSelections,
      };
    });
    res.json({ seasons: enriched });
  });

  app.post(
    '/api/admin/seasons',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const seasonNameRaw = String(req.body?.seasonName || 'WINTER').toUpperCase();
      const validSeasons: SeasonName[] = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
      const seasonName: SeasonName = validSeasons.includes(seasonNameRaw as SeasonName)
        ? (seasonNameRaw as SeasonName)
        : 'WINTER';
      const year = Math.min(2040, Math.max(2000, Number(req.body?.year) || 2027));
      const key = `${seasonName}_${year}`;
      const formatted = formatSeasonOption(seasonName, year);
      const rawSortOrder = req.body?.sortOrder;
      const sortOrder =
        rawSortOrder === null || rawSortOrder === ''
          ? null
          : typeof rawSortOrder === 'number' || typeof rawSortOrder === 'string'
            ? Number.isFinite(Number(rawSortOrder))
              ? Math.max(0, Math.min(10000, Math.round(Number(rawSortOrder))))
              : undefined
            : undefined;

      const created = upsertSeasonMeta({
        seasonKey: key,
        seasonName,
        year,
        labelAr: cleanOptionalText(req.body?.labelAr, 60) || formatted.labelAr,
        labelEn: cleanOptionalText(req.body?.labelEn, 60) || formatted.labelEn,
        status: (req.body?.status as SeasonLifecycleStatus) || 'upcoming',
        votingOpen: req.body?.votingOpen !== undefined ? Boolean(req.body.votingOpen) : true,
        votingStartAt: cleanOptionalText(req.body?.votingStartAt, 40) ?? null,
        votingEndAt: cleanOptionalText(req.body?.votingEndAt, 40) ?? null,
        isHidden: req.body?.isHidden !== undefined ? Boolean(req.body.isHidden) : false,
        sortOrder,
      });

      if (req.body?.setAsActive) {
        updateAdminSettings({ activeSeason: created.seasonKey });
      }

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'season_create',
        entityType: 'season',
        entityId: created.seasonKey,
        summary: `إنشاء أو تحديث موسم ${created.labelAr} (${created.seasonKey})`,
      });

      res.status(201).json({ season: created });
    }
  );

  app.put(
    '/api/admin/seasons/:seasonKey',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const { season, year } = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${season}_${year}`;
      const body = req.body as Record<string, unknown>;

      const validStatuses: SeasonLifecycleStatus[] = ['upcoming', 'active', 'finished', 'archived'];
      const status = validStatuses.includes(body.status as SeasonLifecycleStatus)
        ? (body.status as SeasonLifecycleStatus)
        : undefined;

      const sortOrder =
        body.sortOrder === undefined
          ? undefined
          : body.sortOrder === null || body.sortOrder === ''
            ? null
            : Number.isFinite(Number(body.sortOrder))
              ? Math.max(0, Math.min(10000, Math.round(Number(body.sortOrder))))
              : undefined;

      const updated = upsertSeasonMeta({
        seasonKey: normalizedKey,
        labelAr: cleanOptionalText(body.labelAr, 60) ?? undefined,
        labelEn: cleanOptionalText(body.labelEn, 60) ?? undefined,
        status,
        votingOpen: typeof body.votingOpen === 'boolean' ? body.votingOpen : undefined,
        votingStartAt:
          body.votingStartAt !== undefined
            ? cleanOptionalText(body.votingStartAt, 40) ?? null
            : undefined,
        votingEndAt:
          body.votingEndAt !== undefined
            ? cleanOptionalText(body.votingEndAt, 40) ?? null
            : undefined,
        isArchived: typeof body.isArchived === 'boolean' ? body.isArchived : undefined,
        isHidden: typeof body.isHidden === 'boolean' ? body.isHidden : undefined,
        sortOrder,
      });

      if (body.setAsActive === true) {
        for (const s of listSeasonsMeta()) {
          if (s.seasonKey !== normalizedKey && s.status === 'active') {
            upsertSeasonMeta({ seasonKey: s.seasonKey, status: 'upcoming' });
          }
        }
        upsertSeasonMeta({ seasonKey: normalizedKey, status: 'active', isArchived: false });
        updateAdminSettings({ activeSeason: normalizedKey });
      }

      const visibilityActionSummary =
        typeof body.isHidden === 'boolean'
          ? body.isHidden
            ? `إخفاء موسم ${updated.labelAr} (${updated.seasonKey}) عن الزوار`
            : `إظهار موسم ${updated.labelAr} (${updated.seasonKey}) للزوار`
          : `تحديث إعدادات موسم ${updated.labelAr} (${updated.status})`;

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType:
          typeof body.votingOpen === 'boolean' ? 'voting_toggle' : 'season_update',
        entityType: 'season',
        entityId: normalizedKey,
        summary: visibilityActionSummary,
      });

      res.json({ season: getSeasonMeta(normalizedKey) });
    }
  );

  // =========================================================================
  // Community Management (Strictly Anonymous Aggregated Stats)
  // =========================================================================

  app.get('/api/admin/community/summary', requireAdminAuth, async (req, res) => {
    const requestedSeason =
      typeof req.query.seasonKey === 'string'
        ? req.query.seasonKey
        : getAdminSettings().activeSeason;
    const stats = await buildCommunityStats(requestedSeason);
    const seasons = listSeasonsMeta().map((m) => {
      const agg = queryCommunityAggregates(m.seasonKey);
      return {
        seasonKey: m.seasonKey,
        labelAr: m.labelAr,
        votingOpen: m.votingOpen,
        votingStartAt: m.votingStartAt,
        votingEndAt: m.votingEndAt,
        participantsCount: agg.totalParticipants,
        votesCount: agg.totalSelections,
      };
    });
    res.json({ stats, seasons });
  });

  app.post(
    '/api/admin/community/:seasonKey/reset',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const { season, year } = parseSeasonKey(req.params.seasonKey);
      const normalizedKey = `${season}_${year}`;
      const result = resetCommunityVotingForSeason(normalizedKey);

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'voting_reset',
        entityType: 'community',
        entityId: normalizedKey,
        summary: `إعادة ضبط تصويت الجمهور لموسم ${normalizedKey} (${result.deletedPicks} تصويت)`,
      });

      res.json({ ok: true, ...result });
    }
  );

  // =========================================================================
  // Content Pages & Site Settings
  // =========================================================================

  app.get('/api/admin/content', requireAdminAuth, (_req, res) => {
    res.json({ content: getSiteContent() });
  });

  app.put(
    '/api/admin/content',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const body = req.body as Record<string, unknown>;
      const socialLinks = Array.isArray(body.socialLinks)
        ? body.socialLinks
            .map((item: unknown) => {
              const obj = item as { platform?: unknown; label?: unknown; url?: unknown };
              const url = sanitizeLinkUrl(obj?.url) || '';
              return {
                platform: typeof obj?.platform === 'string' ? obj.platform.trim().slice(0, 40) : '',
                label: typeof obj?.label === 'string' ? obj.label.trim().slice(0, 40) : '',
                url,
              };
            })
            .filter((x) => x.platform || x.label)
        : undefined;

      const updated = saveSiteContent({
        ...(typeof body.heroTag === 'string' ? { heroTag: body.heroTag.trim().slice(0, 100) } : {}),
        ...(typeof body.heroTitle === 'string'
          ? { heroTitle: body.heroTitle.trim().slice(0, 180) }
          : {}),
        ...(typeof body.heroSubtitle === 'string'
          ? { heroSubtitle: body.heroSubtitle.trim().slice(0, 400) }
          : {}),
        ...(typeof body.heroPrimaryCta === 'string'
          ? { heroPrimaryCta: body.heroPrimaryCta.trim().slice(0, 80) }
          : {}),
        ...(typeof body.heroSecondaryCta === 'string'
          ? { heroSecondaryCta: body.heroSecondaryCta.trim().slice(0, 80) }
          : {}),
        ...(typeof body.aboutBadge === 'string'
          ? { aboutBadge: body.aboutBadge.trim().slice(0, 80) }
          : {}),
        ...(typeof body.aboutTitle === 'string'
          ? { aboutTitle: body.aboutTitle.trim().slice(0, 180) }
          : {}),
        ...(typeof body.aboutDescription === 'string'
          ? { aboutDescription: body.aboutDescription.trim().slice(0, 800) }
          : {}),
        ...(Array.isArray(body.aboutPillars) ? { aboutPillars: body.aboutPillars } : {}),
        ...(typeof body.privacyTitle === 'string'
          ? { privacyTitle: body.privacyTitle.trim().slice(0, 160) }
          : {}),
        ...(typeof body.privacyBody === 'string'
          ? { privacyBody: body.privacyBody.trim().slice(0, 5000) }
          : {}),
        ...(typeof body.termsTitle === 'string'
          ? { termsTitle: body.termsTitle.trim().slice(0, 160) }
          : {}),
        ...(typeof body.termsBody === 'string'
          ? { termsBody: body.termsBody.trim().slice(0, 5000) }
          : {}),
        ...(typeof body.faqTitle === 'string'
          ? { faqTitle: body.faqTitle.trim().slice(0, 160) }
          : {}),
        ...(Array.isArray(body.faqItems) ? { faqItems: body.faqItems } : {}),
        ...(typeof body.announcementEnabled === 'boolean'
          ? { announcementEnabled: body.announcementEnabled }
          : {}),
        ...(typeof body.announcementText === 'string'
          ? { announcementText: body.announcementText.trim().slice(0, 300) }
          : {}),
        ...(body.announcementType === 'info' ||
        body.announcementType === 'warning' ||
        body.announcementType === 'promo'
          ? { announcementType: body.announcementType }
          : {}),
        ...(typeof body.announcementLink === 'string'
          ? { announcementLink: sanitizeLinkUrl(body.announcementLink) ?? '' }
          : {}),
        ...(typeof body.footerBrandTitle === 'string'
          ? { footerBrandTitle: body.footerBrandTitle.trim().slice(0, 120) }
          : {}),
        ...(typeof body.footerTagline === 'string'
          ? { footerTagline: body.footerTagline.trim().slice(0, 220) }
          : {}),
        ...(typeof body.footerCopyright === 'string'
          ? { footerCopyright: body.footerCopyright.trim().slice(0, 180) }
          : {}),
        ...(socialLinks ? { socialLinks } : {}),
      });

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'content_update',
        entityType: 'content',
        summary: 'تحديث محتوى الصفحات والنصوص والإعلانات',
      });

      res.json({ content: updated });
    }
  );

  app.get('/api/admin/settings', requireAdminAuth, (_req, res) => {
    res.json({
      settings: getAdminSettings(),
      siteConfig: getSiteConfig(),
    });
  });

  app.put(
    '/api/admin/settings',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const body = req.body as {
        activeSeason?: unknown;
        nextSeason?: unknown;
        customLogoUrl?: unknown;
        siteConfig?: Record<string, unknown>;
      };

      const activeParsed =
        typeof body.activeSeason === 'string' ? parseSeasonKey(body.activeSeason) : null;
      const nextParsed =
        typeof body.nextSeason === 'string' ? parseSeasonKey(body.nextSeason) : null;

      let logoUrl: string | null | undefined = undefined;
      if (body.customLogoUrl === null) {
        logoUrl = null;
      } else if (typeof body.customLogoUrl === 'string') {
        const trimmed = body.customLogoUrl.trim();
        if (trimmed === '') {
          logoUrl = null;
        } else if (isSafeRasterDataImage(trimmed, 750_000)) {
          logoUrl = trimmed;
        } else {
          try {
            const parsedLogoUrl = new URL(trimmed);
            if (parsedLogoUrl.protocol === 'https:') {
              logoUrl = parsedLogoUrl.toString();
            } else {
              res.status(400).json({ error: 'صيغة الشعار غير مدعومة.' });
              return;
            }
          } catch {
            res.status(400).json({ error: 'صيغة الشعار غير مدعومة.' });
            return;
          }
        }
      }

      const updated = updateAdminSettings({
        activeSeason: activeParsed ? `${activeParsed.season}_${activeParsed.year}` : undefined,
        nextSeason: nextParsed ? `${nextParsed.season}_${nextParsed.year}` : undefined,
        customLogoUrl: logoUrl,
      });

      let updatedConfig = getSiteConfig();
      if (body.siteConfig && typeof body.siteConfig === 'object') {
        const sc = body.siteConfig;
        updatedConfig = saveSiteConfig({
          ...(typeof sc.siteName === 'string'
            ? { siteName: sc.siteName.trim().slice(0, 120) }
            : {}),
          ...(typeof sc.siteDescription === 'string'
            ? { siteDescription: sc.siteDescription.trim().slice(0, 320) }
            : {}),
          ...(sc.faviconUrl !== undefined
            ? { faviconUrl: sanitizeHttpUrl(sc.faviconUrl) }
            : {}),
          ...(sc.defaultTheme === 'dark' || sc.defaultTheme === 'light'
            ? { defaultTheme: sc.defaultTheme }
            : {}),
          ...(sc.defaultLanguage === 'ar' || sc.defaultLanguage === 'en'
            ? { defaultLanguage: sc.defaultLanguage }
            : {}),
          ...(typeof sc.showEstimatedDates === 'boolean'
            ? { showEstimatedDates: sc.showEstimatedDates }
            : {}),
          ...(typeof sc.communityVotingDefaultOpen === 'boolean'
            ? { communityVotingDefaultOpen: sc.communityVotingDefaultOpen }
            : {}),
          ...(typeof sc.privacyAnonymousNotice === 'string'
            ? { privacyAnonymousNotice: sc.privacyAnonymousNotice.trim().slice(0, 320) }
            : {}),
          ...(typeof sc.seoTitle === 'string'
            ? { seoTitle: sc.seoTitle.trim().slice(0, 140) }
            : {}),
          ...(typeof sc.seoDescription === 'string'
            ? { seoDescription: sc.seoDescription.trim().slice(0, 320) }
            : {}),
          ...(typeof sc.notifyUpcomingDays === 'number'
            ? { notifyUpcomingDays: Math.max(1, Math.min(365, Math.round(sc.notifyUpcomingDays))) }
            : {}),
          ...(typeof sc.notifyIncompleteArabic === 'boolean'
            ? { notifyIncompleteArabic: sc.notifyIncompleteArabic }
            : {}),
        });
      }

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'settings_update',
        entityType: 'settings',
        summary: 'تحديث إعدادات الموقع العامة والمظهر والـ SEO',
      });

      res.json({ settings: updated, siteConfig: updatedConfig });
    }
  );

  // =========================================================================
  // Admin Users & RBAC Management
  // =========================================================================

  app.get('/api/admin/users', requireAdminAuth, (_req, res) => {
    res.json({ users: listAdminUsers() });
  });

  app.post(
    '/api/admin/users',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      const role = VALID_ROLES.includes(req.body?.role) ? (req.body.role as AdminRole) : 'editor';

      if (!/^[a-z0-9_-]{3,32}$/.test(username)) {
        res.status(400).json({ error: 'اسم المستخدم يجب أن يكون 3-32 حرفًا بالإنجليزية أو الأرقام.' });
        return;
      }
      if (displayName.length < 2) {
        res.status(400).json({ error: 'يرجى إدخال الاسم الظاهر.' });
        return;
      }
      if (passcode.length < 4 || passcode.length > 128) {
        res.status(400).json({ error: 'كلمة المرور يجب أن تكون 4 أحرف على الأقل.' });
        return;
      }
      if (role === 'super_admin' && req.adminUser!.role !== 'super_admin') {
        res.status(403).json({ error: 'فقط Super Admin يمكنه إنشاء حساب Super Admin.' });
        return;
      }
      if (getAdminUserByUsername(username)) {
        res.status(409).json({ error: 'اسم المستخدم مسجل مسبقًا.' });
        return;
      }

      const created = createAdminUser({
        username,
        displayName,
        role,
        passcodeHash: hashPasscode(passcode),
      });

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'user_manage',
        entityType: 'user',
        entityId: String(created.id),
        summary: `إنشاء حساب إداري جديد "${created.username}" بصلاحية ${created.role}`,
      });

      res.status(201).json({ user: created });
    }
  );

  app.put(
    '/api/admin/users/:id',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const targetId = Number(req.params.id);
      const target = getAdminUserById(targetId);
      if (!target) {
        res.status(404).json({ error: 'المستخدم غير موجود.' });
        return;
      }
      if (target.role === 'super_admin' && req.adminUser!.role !== 'super_admin') {
        res.status(403).json({ error: 'لا يمكنك تعديل حساب Super Admin.' });
        return;
      }

      const nextRole = VALID_ROLES.includes(req.body?.role)
        ? (req.body.role as AdminRole)
        : undefined;
      if (nextRole === 'super_admin' && req.adminUser!.role !== 'super_admin') {
        res.status(403).json({ error: 'فقط Super Admin يمكنه ترقية مستخدم إلى Super Admin.' });
        return;
      }

      const newPass =
        typeof req.body?.passcode === 'string' && req.body.passcode.trim().length >= 4
          ? hashPasscode(req.body.passcode.trim())
          : undefined;

      const updated = updateAdminUserRecord(targetId, {
        displayName:
          typeof req.body?.displayName === 'string'
            ? req.body.displayName.trim().slice(0, 60)
            : undefined,
        role: nextRole,
        isActive:
          typeof req.body?.isActive === 'boolean' && targetId !== req.adminUser!.userId
            ? req.body.isActive
            : undefined,
        passcodeHash: newPass,
      });

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'user_manage',
        entityType: 'user',
        entityId: String(targetId),
        summary: `تعديل صلاحيات أو حالة الحساب "${target.username}"`,
      });

      res.json({ user: updated });
    }
  );

  app.delete(
    '/api/admin/users/:id',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const targetId = Number(req.params.id);
      const target = getAdminUserById(targetId);
      if (!target) {
        res.status(404).json({ error: 'المستخدم غير موجود.' });
        return;
      }
      if (targetId === req.adminUser!.userId) {
        res.status(400).json({ error: 'لا يمكنك حذف حسابك النشط حاليًا.' });
        return;
      }
      if (target.role === 'super_admin' && req.adminUser!.role !== 'super_admin') {
        res.status(403).json({ error: 'لا تملك صلاحية حذف حساب Super Admin.' });
        return;
      }

      deleteAdminUserById(targetId);
      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'user_manage',
        entityType: 'user',
        entityId: String(targetId),
        summary: `حذف الحساب الإداري "${target.username}"`,
      });

      res.json({ ok: true });
    }
  );

  // =========================================================================
  // Activity Logs & Database Backup / Import / Export
  // =========================================================================

  app.get('/api/admin/logs', requireAdminAuth, (req, res) => {
    const actionType = typeof req.query.actionType === 'string' ? req.query.actionType : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const limit = Number(req.query.limit) || 50;
    const offset = Number(req.query.offset) || 0;
    res.json(queryActivityLogs({ actionType, search, limit, offset }));
  });

  app.get('/api/admin/database/stats', requireAdminAuth, (_req, res) => {
    res.json(getDatabaseStats());
  });

  app.get(
    '/api/admin/database/export',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const snapshot = exportFullDatabaseSnapshot();
      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: 'export_data',
        entityType: 'database',
        summary: 'تصدير نسخة احتياطية كاملة بصيغة JSON',
      });
      res.json(snapshot);
    }
  );

  app.post(
    '/api/admin/database/import-preview',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : null;
      if (!rawItems) {
        res.status(400).json({ error: 'يجب إرسال مصفوفة items صالحة للفحص.' });
        return;
      }

      const seasonRaw =
        typeof req.body?.seasonKey === 'string'
          ? parseSeasonKey(req.body.seasonKey)
          : parseSeasonKey(getAdminSettings().activeSeason);
      const seasonKey = `${seasonRaw.season}_${seasonRaw.year}`;
      const replaceSeasonData = Boolean(req.body?.replaceSeasonData);
      const skipDuplicates = Boolean(req.body?.skipDuplicates);
      const existing = getLocalSeasonSnapshot(seasonKey, true).items;
      const existingById = new Map(existing.map((i) => [i.id, i]));
      const existingByTitle = new Map<string, AnimeItem>();
      for (const item of existing) {
        if (item.title.romaji) existingByTitle.set(item.title.romaji.trim().toLowerCase(), item);
        if (item.title.english) existingByTitle.set(item.title.english.trim().toLowerCase(), item);
      }

      let validCount = 0;
      let duplicateCount = 0;
      let invalidCount = 0;
      const previewRows: Array<{
        index: number;
        title: string;
        status: 'new' | 'duplicate' | 'invalid';
        reason?: string;
      }> = [];

      const seenBatchIds = new Set<number>();
      const seenBatchTitles = new Set<string>();

      rawItems.slice(0, 500).forEach((entry: unknown, idx: number) => {
        const obj = (entry || {}) as Record<string, unknown>;
        const titleObj = obj.title as { romaji?: unknown; english?: unknown } | undefined;
        const romaji =
          (typeof obj.titleRomaji === 'string' && obj.titleRomaji.trim()) ||
          (typeof obj.title_romaji === 'string' && obj.title_romaji.trim()) ||
          (typeof titleObj?.romaji === 'string' && titleObj.romaji.trim()) ||
          (typeof obj.titleEnglish === 'string' && obj.titleEnglish.trim()) ||
          (typeof obj.title_english === 'string' && obj.title_english.trim()) ||
          (typeof titleObj?.english === 'string' && titleObj.english.trim()) ||
          (typeof obj.arabicTitle === 'string' && obj.arabicTitle.trim()) ||
          (typeof obj.arabic_title === 'string' && obj.arabic_title.trim()) ||
          '';

        if (!romaji) {
          invalidCount++;
          previewRows.push({
            index: idx + 1,
            title: `سجل #${idx + 1}`,
            status: 'invalid',
            reason: 'الاسم الإنجليزي أو العربي مفقود.',
          });
          return;
        }

        const candidateId = Number(obj.id ?? obj.animeId ?? obj.anime_id);
        const dupInBatch =
          (Number.isInteger(candidateId) && candidateId > 0 && seenBatchIds.has(candidateId)) ||
          seenBatchTitles.has(romaji.toLowerCase());

        const dupInExisting =
          !replaceSeasonData &&
          ((Number.isInteger(candidateId) && existingById.has(candidateId)) ||
            existingByTitle.has(romaji.toLowerCase()));

        if (dupInBatch) {
          duplicateCount++;
          previewRows.push({
            index: idx + 1,
            title: romaji,
            status: 'duplicate',
            reason: 'سجل مكرر داخل ملف الاستيراد نفسه.',
          });
        } else if (dupInExisting) {
          duplicateCount++;
          previewRows.push({
            index: idx + 1,
            title: romaji,
            status: 'duplicate',
            reason: skipDuplicates
              ? 'سجل مطابق موجود بالفعل في الموسم (سيُتخطى حسب خيار تخطي المكرر).'
              : 'سجل مطابق موجود بالفعل في الموسم (سيُحدّث بالبيانات الجديدة عند التأكيد).',
          });
        } else {
          if (Number.isInteger(candidateId) && candidateId > 0) seenBatchIds.add(candidateId);
          seenBatchTitles.add(romaji.toLowerCase());
          validCount++;
          previewRows.push({
            index: idx + 1,
            title: romaji,
            status: 'new',
          });
        }
      });

      res.json({
        seasonKey,
        totalRows: rawItems.length,
        validCount,
        duplicateCount,
        invalidCount,
        existingCount: existing.length,
        replaceSeasonData,
        previewRows: previewRows.slice(0, 60),
      });
    }
  );

  app.post(
    '/api/admin/database/import-apply',
    requireRole(['super_admin', 'admin', 'editor']),
    (req: AuthenticatedRequest, res) => {
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : null;
      if (!rawItems) {
        res.status(400).json({ error: 'بيانات الاستيراد غير صالحة.' });
        return;
      }

      const seasonRaw =
        typeof req.body?.seasonKey === 'string'
          ? parseSeasonKey(req.body.seasonKey)
          : parseSeasonKey(getAdminSettings().activeSeason);
      const seasonKey = `${seasonRaw.season}_${seasonRaw.year}`;
      const skipDuplicates = Boolean(req.body?.skipDuplicates);
      const replaceSeasonData = Boolean(req.body?.replaceSeasonData);

      if (replaceSeasonData && req.adminUser!.role === 'editor') {
        res.status(403).json({ error: 'لا يملك المحرر صلاحية استبدال بيانات الموسم بالكامل.' });
        return;
      }

      let replacedCount = 0;
      if (replaceSeasonData) {
        const cleared = clearSeasonAnimeData(seasonKey);
        replacedCount = cleared.deletedRecords;
      }

      const existingRecords = replaceSeasonData ? new Map() : getAnimeRecordsForSeason(seasonKey);
      const existing = replaceSeasonData ? [] : getLocalSeasonSnapshot(seasonKey, true).items;
      const existingById = new Map(existing.map((i) => [i.id, i]));
      const existingByTitle = new Map<string, AnimeItem>();
      for (const item of existing) {
        if (item.title.romaji) existingByTitle.set(item.title.romaji.trim().toLowerCase(), item);
        if (item.title.english) existingByTitle.set(item.title.english.trim().toLowerCase(), item);
      }
      const seenBatchIds = new Set<number>();
      const seenBatchTitles = new Set<string>();

      let importedCount = 0;
      let skippedCount = 0;

      for (const entry of rawItems.slice(0, 500)) {
        const obj = (entry || {}) as Record<string, unknown>;
        const titleObj = obj.title as
          | { romaji?: unknown; english?: unknown; native?: unknown }
          | undefined;
        const romaji =
          cleanOptionalText(obj.titleRomaji ?? obj.title_romaji, 250) ||
          cleanOptionalText(titleObj?.romaji, 250) ||
          cleanOptionalText(obj.titleEnglish ?? obj.title_english, 250) ||
          cleanOptionalText(titleObj?.english, 250) ||
          cleanOptionalText(obj.arabicTitle ?? obj.arabic_title, 250);

        if (!romaji) {
          skippedCount++;
          continue;
        }

        const suppliedId = Number(obj.id ?? obj.animeId ?? obj.anime_id);
        if (!replaceSeasonData && Number.isInteger(suppliedId) && suppliedId > 0) {
          const existingDbRow = existingRecords.get(suppliedId);
          if (existingDbRow?.is_deleted) {
            skippedCount++;
            continue;
          }
        }
        const existingMatch =
          (Number.isInteger(suppliedId) && suppliedId > 0 ? existingById.get(suppliedId) : undefined) ||
          existingByTitle.get(romaji.toLowerCase());
        const isExisting = Boolean(existingMatch);
        const isDuplicateInBatch =
          (Number.isInteger(suppliedId) && suppliedId > 0 && seenBatchIds.has(suppliedId)) ||
          seenBatchTitles.has(romaji.toLowerCase());

        if ((isExisting || isDuplicateInBatch) && skipDuplicates) {
          skippedCount++;
          continue;
        }

        if (Number.isInteger(suppliedId) && suppliedId > 0) seenBatchIds.add(suppliedId);
        seenBatchTitles.add(romaji.toLowerCase());

        const animeId =
          Number.isInteger(suppliedId) && suppliedId > 0
            ? suppliedId
            : existingMatch
              ? existingMatch.id
              : allocateNextCustomAnimeId();
        const existingDbRow = !replaceSeasonData ? existingRecords.get(animeId) : undefined;
        if (existingDbRow?.is_deleted) {
          skippedCount++;
          continue;
        }

        const startDateObj = (obj.startDate || {}) as {
          year?: number | null;
          month?: number | null;
          day?: number | null;
        };
        const rawYear = startDateObj.year ?? obj.startYear ?? obj.start_year ?? seasonRaw.year;
        const rawMonth = startDateObj.month ?? obj.startMonth ?? obj.start_month ?? null;
        const rawDay = startDateObj.day ?? obj.startDay ?? obj.start_day ?? null;
        const { startDate, datePrecision } = normalizeStartDateAndPrecision({
          year: rawYear !== null && rawYear !== undefined ? Number(rawYear) : null,
          month: rawMonth !== null && rawMonth !== undefined ? Number(rawMonth) : null,
          day: rawDay !== null && rawDay !== undefined ? Number(rawDay) : null,
        });

        const parsedEpisodes =
          obj.episodes !== null && obj.episodes !== undefined && Number(obj.episodes) > 0
            ? Math.round(Number(obj.episodes))
            : null;
        const rawWeekday = (obj.weekday as WeekdayKey) || undefined;
        const weekday: WeekdayKey =
          rawWeekday && VALID_WEEKDAYS.includes(rawWeekday)
            ? rawWeekday
            : deriveWeekday(startDate, null);
        const rawReview = (obj.reviewStatus ?? obj.review_status) as ContentReviewStatus | undefined;
        const reviewStatus: ContentReviewStatus =
          existingMatch?.reviewStatus ??
          (rawReview && VALID_REVIEW_STATUSES.includes(rawReview) ? rawReview : 'published');

        const titleEnglish =
          cleanOptionalText(obj.titleEnglish ?? obj.title_english, 250) ??
          cleanOptionalText(titleObj?.english, 250) ??
          null;
        const titleNative =
          cleanOptionalText(obj.titleNative ?? obj.title_native, 250) ??
          cleanOptionalText(titleObj?.native, 250) ??
          null;
        const arabicTitle = cleanOptionalText(obj.arabicTitle ?? obj.arabic_title, 250) ?? null;
        const arabicSynopsis =
          cleanOptionalText(obj.arabicSynopsis ?? obj.arabic_synopsis, 2500) ?? null;

        upsertAnimeRecord({
          seasonKey,
          animeId,
          titleRomaji: existingMatch?.title.romaji || romaji,
          titleEnglish: existingMatch?.title.english ?? titleEnglish,
          titleNative: existingMatch?.title.native ?? titleNative,
          arabicTitle: existingMatch?.arabicTitle ?? arabicTitle,
          arabicSynopsis: existingMatch?.arabicSynopsis ?? arabicSynopsis,
          description: existingMatch?.description ?? cleanOptionalText(obj.description, 2500) ?? null,
          coverImage: existingMatch?.coverImage ?? sanitizeHttpUrl(obj.coverImage ?? obj.cover_image),
          bannerImage:
            existingMatch?.bannerImage ?? sanitizeHttpUrl(obj.bannerImage ?? obj.banner_image),
          format: existingMatch?.format ?? cleanOptionalText(obj.format, 40) ?? 'TV',
          category:
            existingMatch?.category ??
            (VALID_CATEGORIES.includes(obj.category as AnimeCategory)
              ? (obj.category as AnimeCategory)
              : 'new'),
          genres: existingMatch?.genres?.length
            ? existingMatch.genres
            : (cleanStringArray(obj.genres) ?? []),
          studios: existingMatch?.studios?.length
            ? existingMatch.studios
            : (cleanStringArray(obj.studios) ?? []),
          startDate:
            existingMatch?.startDate?.year !== null && existingMatch?.startDate?.year !== undefined
              ? existingMatch.startDate
              : startDate,
          datePrecision:
            existingMatch?.datePrecision && existingMatch.datePrecision !== 'tba'
              ? existingMatch.datePrecision
              : datePrecision,
          weekday:
            existingMatch?.weekday && existingMatch.weekday !== 'tba'
              ? existingMatch.weekday
              : weekday,
          episodes: existingMatch?.episodes ?? parsedEpisodes,
          episodesEstimated:
            existingMatch?.episodes !== null && existingMatch?.episodes !== undefined
              ? existingMatch.episodesEstimated
              : typeof obj.episodesEstimated === 'boolean'
                ? obj.episodesEstimated
                : parsedEpisodes === null,
          sourceMaterial:
            existingMatch?.sourceMaterial ??
            cleanOptionalText(obj.sourceMaterial ?? obj.source_material, 40) ??
            'OTHER',
          productionStatus:
            existingMatch?.productionStatus ??
            cleanOptionalText(obj.productionStatus ?? obj.production_status, 40) ??
            'NOT_YET_RELEASED',
          popularity:
            existingMatch?.popularity ??
            (obj.popularity !== null &&
            obj.popularity !== undefined &&
            Number.isFinite(Number(obj.popularity))
              ? Math.max(0, Math.round(Number(obj.popularity)))
              : undefined),
          score:
            existingMatch?.score ??
            (obj.score !== null && obj.score !== undefined && Number.isFinite(Number(obj.score))
              ? Math.min(100, Math.max(0, Number(obj.score)))
              : null),
          officialSiteUrl:
            existingMatch?.officialSiteUrl ??
            sanitizeLinkUrl(obj.officialSiteUrl ?? obj.official_site_url),
          externalLinks: existingMatch?.externalLinks?.length
            ? existingMatch.externalLinks
            : obj.externalLinks !== undefined
              ? cleanExternalLinks(obj.externalLinks)
              : undefined,
          broadcastOverride:
            existingMatch?.broadcastOverride ??
            cleanOptionalText(obj.broadcastOverride ?? obj.broadcast_override, 120) ??
            null,
          hidden: existingMatch?.hidden
            ? true
            : typeof obj.hidden === 'boolean'
              ? obj.hidden
              : false,
          pinned: existingMatch?.pinned
            ? true
            : typeof obj.pinned === 'boolean'
              ? obj.pinned
              : false,
          reviewStatus,
          dataSource:
            obj.dataSource === 'anilist' || obj.dataSource === 'manual' || obj.dataSource === 'imported'
              ? obj.dataSource
              : 'imported',
          lastVerifiedAt:
            cleanOptionalText(obj.lastVerifiedAt ?? obj.last_verified_at, 40) ??
            new Date().toISOString(),
          isCustom:
            typeof obj.isCustom === 'boolean'
              ? obj.isCustom
              : !(Number.isInteger(suppliedId) && suppliedId > 0 && suppliedId < 9_000_000),
          isDeleted: false,
          clearedFields: existingDbRow?.cleared_fields_json ? undefined : [],
        });
        importedCount++;
      }

      if (replaceSeasonData) {
        const updatedSnapshot = getLocalSeasonSnapshot(seasonKey, true);
        saveSeasonCache(seasonKey, JSON.stringify(updatedSnapshot.items), new Date().toISOString());
      }

      recordActivityLog({
        actorUsername: req.adminUser!.username,
        actorRole: req.adminUser!.role,
        actionType: replaceSeasonData ? 'database_reset' : 'import_data',
        entityType: 'database',
        entityId: seasonKey,
        summary: replaceSeasonData
          ? `استبدال بيانات موسم ${seasonKey} بالكامل: حذف ${replacedCount} عمل سابق واستيراد ${importedCount} عمل جديد`
          : `استيراد ${importedCount} أنمي إلى موسم ${seasonKey} (تخطي ${skippedCount})`,
      });

      res.json({ ok: true, importedCount, skippedCount, replaced: replaceSeasonData, deletedCount: replacedCount });
    }
  );

  app.post(
    '/api/admin/database/restore',
    requireRole(['super_admin']),
    (req: AuthenticatedRequest, res) => {
      const snapshot = req.body as Record<string, unknown>;
      if (!snapshot || typeof snapshot !== 'object') {
        res.status(400).json({ error: 'ملف النسخة الاحتياطية غير صالح.' });
        return;
      }

      try {
        type SnapshotPayload = Parameters<typeof restoreDatabaseSnapshot>[0];
        const result = restoreDatabaseSnapshot({
          adminSettings:
            snapshot.adminSettings && typeof snapshot.adminSettings === 'object'
              ? (snapshot.adminSettings as SnapshotPayload['adminSettings'])
              : undefined,
          seasonsMeta: Array.isArray(snapshot.seasonsMeta)
            ? (snapshot.seasonsMeta as SnapshotPayload['seasonsMeta'])
            : undefined,
          siteContent:
            snapshot.siteContent && typeof snapshot.siteContent === 'object'
              ? (snapshot.siteContent as SnapshotPayload['siteContent'])
              : undefined,
          siteConfig:
            snapshot.siteConfig && typeof snapshot.siteConfig === 'object'
              ? (snapshot.siteConfig as SnapshotPayload['siteConfig'])
              : undefined,
          animeRecords: Array.isArray(snapshot.animeRecords)
            ? (snapshot.animeRecords as SnapshotPayload['animeRecords'])
            : undefined,
        });

        recordActivityLog({
          actorUsername: req.adminUser!.username,
          actorRole: req.adminUser!.role,
          actionType: 'backup_restore',
          entityType: 'database',
          summary: `استعادة نسخة احتياطية (${result.restoredRecords} سجل أنمي، ${result.restoredSeasons} موسم)`,
        });

        res.json({ ok: true, ...result });
      } catch (err) {
        recordActivityLog({
          actorUsername: req.adminUser!.username,
          actorRole: req.adminUser!.role,
          actionType: 'import_error',
          entityType: 'database',
          summary: `فشل استعادة النسخة الاحتياطية: ${(err as Error).message}`,
        });
        res.status(400).json({ error: `فشل استعادة النسخة: ${(err as Error).message}` });
      }
    }
  );

  function escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  async function findAnimeByIdAcrossSeasons(
    animeIdNum: number,
    requestedSeasonKey?: string | null
  ): Promise<{ item: AnimeItem; seasonKey: string } | null> {
    const publicSeasons = filterPublicSeasonsMeta(listSeasonsMeta());
    if (requestedSeasonKey) {
      const target = publicSeasons.find((s) => s.seasonKey === requestedSeasonKey);
      if (!target) {
        return null;
      }
      try {
        const resData = await getSeasonAnime(target.seasonKey, {
          forceRefresh: false,
          includeHidden: false,
        });
        const found = resData?.items?.find((item) => item.id === animeIdNum);
        if (
          !found ||
          found.hidden ||
          (found as { isDeleted?: boolean }).isDeleted ||
          found.reviewStatus === 'draft' ||
          found.reviewStatus === 'archived'
        ) {
          return null;
        }
        return { item: found, seasonKey: target.seasonKey };
      } catch {
        return null;
      }
    }

    for (const s of publicSeasons) {
      try {
        const resData = await getSeasonAnime(s.seasonKey, {
          forceRefresh: false,
          includeHidden: false,
        });
        if (resData && Array.isArray(resData.items)) {
          const found = resData.items.find((item) => item.id === animeIdNum);
          if (found) {
            if (
              found.hidden ||
              (found as { isDeleted?: boolean }).isDeleted ||
              found.reviewStatus === 'draft' ||
              found.reviewStatus === 'archived'
            ) {
              return null;
            }
            return { item: found, seasonKey: s.seasonKey };
          }
        }
      } catch {
        // ignore season fetch failure
      }
    }
    return null;
  }

  app.get('/sitemap.xml', (req, res) => {
    const publicSeasons = filterPublicSeasonsMeta(listSeasonsMeta());
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('host');
    const baseUrl = host ? `${proto}://${host}` : '';
    const xml = buildSitemapXml(publicSeasons, baseUrl);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(xml);
  });

  app.get('*', async (req, res, next) => {
    const animeIdParam = req.query.anime;
    if (!animeIdParam) {
      return next();
    }
    const animeIdNum = Number(animeIdParam);
    if (isNaN(animeIdNum) || animeIdNum <= 0) {
      return next();
    }

    let requestedSeasonKey: string | null = null;
    if (typeof req.query.season === 'string' && req.query.season.trim()) {
      const parsedS = parseSeasonKey(req.query.season);
      requestedSeasonKey = `${parsedS.season}_${parsedS.year}`;
      const meta = getSeasonMeta(requestedSeasonKey);
      if (!isSeasonMetaPublic(meta)) {
        return next();
      }
    }

    try {
      const found = await findAnimeByIdAcrossSeasons(animeIdNum, requestedSeasonKey);
      if (!found) {
        return next();
      }
      const { item: anime, seasonKey } = found;

      const isProdEnv = process.env.NODE_ENV === 'production';
      const indexPath = isProdEnv
        ? path.join(path.resolve(process.cwd(), 'dist'), 'index.html')
        : path.resolve(process.cwd(), 'index.html');

      if (!fs.existsSync(indexPath)) {
        return next();
      }

      let html = fs.readFileSync(indexPath, 'utf-8');

      const displayTitle = anime.arabicTitle || anime.title.english || anime.title.romaji || 'أنمي';
      const title = escapeHtml(`${displayTitle} — مواسم الأنمي | OtakuFlQma`);
      const descText = anime.arabicSynopsis || anime.description || 'تفاصيل ومواعيد عرض الأنمي عبر OtakuFlQma Seasons.';
      const description = escapeHtml(descText.slice(0, 180));
      const imageUrl = escapeHtml(anime.coverImage || anime.bannerImage || 'https://otakuflqma.app/og-image.jpg');
      const canonical = escapeHtml(`https://otakuflqma.app/?view=explore&season=${seasonKey}&anime=${anime.id}`);

      html = html.replace(/<title>.*?<\/title>/i, `<title>${title}</title>`);

      if (/<meta name="description" content=".*?"/i.test(html)) {
        html = html.replace(/<meta name="description" content=".*?"/i, `<meta name="description" content="${description}" />`);
      } else {
        html = html.replace('</head>', `<meta name="description" content="${description}" />\n</head>`);
      }

      if (/<link rel="canonical" href=".*?"/i.test(html)) {
        html = html.replace(/<link rel="canonical" href=".*?"/i, `<link rel="canonical" href="${canonical}" />`);
      } else {
        html = html.replace('</head>', `<link rel="canonical" href="${canonical}" />\n</head>`);
      }

      const ogTags = `
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:image" content="${imageUrl}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:type" content="video.other" />
  <meta property="og:locale" content="ar_AR" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${imageUrl}" />
      `.trim();

      const releaseDate =
        anime.startDate &&
        anime.startDate.year &&
        anime.startDate.month &&
        anime.startDate.day
          ? `${anime.startDate.year}-${String(anime.startDate.month).padStart(2, '0')}-${String(anime.startDate.day).padStart(2, '0')}`
          : undefined;

      const jsonLdObj = {
        '@context': 'https://schema.org',
        '@type': anime.format === 'MOVIE' ? 'Movie' : 'TVSeries',
        name: displayTitle,
        alternateName: [
          anime.title.english,
          anime.title.romaji,
          anime.title.native,
        ].filter(Boolean),
        description: descText,
        image: imageUrl,
        url: canonical,
        inLanguage: 'ar',
        genre: anime.genres || [],
        ...(releaseDate ? { startDate: releaseDate } : {}),
        ...(anime.episodes ? { numberOfEpisodes: anime.episodes } : {}),
      };
      const jsonLdString = JSON.stringify(jsonLdObj)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026');
      const jsonLdTag = `<script type="application/ld+json">\n${jsonLdString}\n</script>`;

      html = html.replace('</head>', `${ogTags}\n${jsonLdTag}\n</head>`);

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } catch (err) {
      console.error('SEO pre-injection error:', err);
      next();
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OtakuFlQma server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
