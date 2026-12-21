import {
  allocateCloudAnimeId,
  buildFirestoreOverviewAnalytics,
  buildSeasonResponseFromFirestore,
  bulkUpdateAnimeInFirestore,
  clearFirestoreSeasonAnimeRecords,
  exportFirestoreSnapshot,
  fetchFirestoreActivityLogs,
  fetchFirestoreAdminSeasonCounts,
  fetchFirestoreBootstrapOverlay,
  fetchFirestoreCommunityStats,
  fetchFirestoreSeasonRecords,
  fixAnimeWeekdaysInFirestore,
  isFirebaseAdminSignedIn,
  listAllFirestoreSeasons,
  mergeFetchedAnimeSafelyToFirestore,
  restoreFirestoreSnapshot,
  saveAnimeRecordToFirestore,
  saveCommunityStatsToFirestore,
  saveSeasonMetaToFirestore,
  saveSiteConfigToFirestore,
  saveSiteContentToFirestore,
  saveSiteSettingsToFirestore,
  syncAnimeSchedulesToFirestore,
  type FirestoreAnimeDoc,
} from '../firebase/firestoreStore';
import { auth } from '../firebase';
import { invalidateFirestoreCache } from '../firebase/firestoreCache';
import type {
  ActivityLogEntry,
  AdminNotificationItem,
  AdminOverviewAnalytics,
  AdminRole,
  AdminSessionUser,
  AdminSettings,
  AdminUserProfile,
  AnimeCategory,
  AnimeItem,
  AnimeOverride,
  BootstrapResponse,
  CommunityStats,
  ContentReviewStatus,
  DataQualityIssue,
  ExternalLinkItem,
  SeasonDataResponse,
  SeasonLifecycleStatus,
  SeasonMetaRecord,
  SeasonName,
  SiteConfigSettings,
  SiteContentData,
  WeekdayKey,
} from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import { deriveWeekday, parseSeasonKey, sortSeasonOptions } from './season';
import { fetchSeasonFromAniListDirect } from './anilistClient';
import { detectWeekdayMismatches, formatWeekdayMismatchMessage } from './scheduleAudit';
import {
  shouldBypassServerTranslate,
  translateAnimeMetadataFree,
} from './freeTranslate';

export class StaticBackendUnavailableError extends Error {
  constructor(message = 'خدمة التصويت الفوري غير متاحة على الاستضافة الثابتة، وتم حفظ قائمتك محليًا.') {
    super(message);
    this.name = 'StaticBackendUnavailableError';
  }
}

function isStaticApiUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('HTTP 404') ||
    msg.includes('HTTP 405') ||
    msg.includes('Failed to fetch')
  );
}

export const FIREBASE_CLOUD_TOKEN = 'firebase-cloud-session';
export const LOCAL_STUDIO_TOKEN = 'local-studio-session';

export function isLocalStudioToken(token: string | null | undefined): boolean {
  return token === LOCAL_STUDIO_TOKEN;
}

export function isCloudOnlyToken(token: string | null | undefined): boolean {
  return !token || token === FIREBASE_CLOUD_TOKEN || token === LOCAL_STUDIO_TOKEN;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!res.ok) {
    const message =
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `HTTP ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

function authHeaders(token: string, json = false): Record<string, string> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (json) headers['Content-Type'] = 'application/json';
  return headers;
}

function payloadToFirestorePatch(
  payload: AnimeUpsertPayload,
  seasonYear: number
): Partial<FirestoreAnimeDoc> {
  const patch: Partial<FirestoreAnimeDoc> = {};
  if (payload.titleRomaji !== undefined) patch.titleRomaji = payload.titleRomaji ?? null;
  if (payload.titleEnglish !== undefined) patch.titleEnglish = payload.titleEnglish ?? null;
  if (payload.titleNative !== undefined) patch.titleNative = payload.titleNative ?? null;
  if (payload.arabicTitle !== undefined) patch.arabicTitle = payload.arabicTitle ?? null;
  if (payload.arabicSynopsis !== undefined) patch.arabicSynopsis = payload.arabicSynopsis ?? null;
  if (payload.description !== undefined) patch.description = payload.description ?? null;
  if (payload.coverImage !== undefined) patch.coverImage = payload.coverImage ?? null;
  if (payload.bannerImage !== undefined) patch.bannerImage = payload.bannerImage ?? null;
  if (payload.format !== undefined) patch.format = payload.format ?? 'TV';
  if (payload.category !== undefined) patch.category = payload.category;
  if (payload.genres !== undefined) patch.genres = payload.genres;
  if (payload.studios !== undefined) patch.studios = payload.studios;
  if (payload.startYear !== undefined) patch.startYear = payload.startYear ?? seasonYear;
  if (payload.startMonth !== undefined) patch.startMonth = payload.startMonth ?? null;
  if (payload.startDay !== undefined) patch.startDay = payload.startDay ?? null;
  if (payload.startYear !== undefined || payload.startMonth !== undefined || payload.startDay !== undefined) {
    if (payload.startYear && payload.startMonth && payload.startDay) patch.datePrecision = 'exact';
    else if (payload.startYear && payload.startMonth) patch.datePrecision = 'month';
    else if (payload.startYear) patch.datePrecision = 'year';
    else patch.datePrecision = 'tba';
  }
  if (payload.weekday !== undefined) patch.weekday = payload.weekday;
  if (payload.episodes !== undefined) patch.episodes = payload.episodes ?? null;
  if (payload.episodesEstimated !== undefined) patch.episodesEstimated = payload.episodesEstimated;
  if (payload.sourceMaterial !== undefined) patch.sourceMaterial = payload.sourceMaterial ?? null;
  if (payload.productionStatus !== undefined) patch.productionStatus = payload.productionStatus ?? null;
  if (payload.score !== undefined) patch.score = payload.score ?? null;
  if (payload.officialSiteUrl !== undefined) patch.officialSiteUrl = payload.officialSiteUrl ?? null;
  if (payload.externalLinks !== undefined) patch.externalLinks = payload.externalLinks;
  if (payload.broadcastOverride !== undefined) patch.broadcastOverride = payload.broadcastOverride ?? null;
  if (payload.hidden !== undefined) patch.hidden = payload.hidden;
  if (payload.pinned !== undefined) patch.pinned = payload.pinned;
  if (payload.reviewStatus !== undefined) patch.reviewStatus = payload.reviewStatus;
  patch.lastVerifiedAt = new Date().toISOString();
  return patch;
}

// =========================================================================
// Public Endpoints (Hybrid Express + Cloud Firestore Overlay)
// =========================================================================

export async function fetchBootstrap(options?: {
  forceServer?: boolean;
}): Promise<BootstrapResponse> {
  const fsOverlay = await fetchFirestoreBootstrapOverlay(options);

  let serverRes: BootstrapResponse | null = null;
  if (!fsOverlay.settings || !fsOverlay.siteContent || !fsOverlay.siteConfig) {
    serverRes = await requestJson<BootstrapResponse>('/api/bootstrap').catch((): BootstrapResponse => ({
      settings: {
        activeSeason: 'WINTER_2027',
        nextSeason: 'SPRING_2027',
        customLogoUrl: null,
        updatedAt: new Date().toISOString(),
      },
      availableSeasons: [],
      communitySummary: {
        seasonKey: 'WINTER_2027',
        totalParticipants: 0,
        totalSelections: 0,
        lastUpdatedAt: null,
        topPicks: [],
        allRankings: [],
      },
    }));
  }

  const settings = fsOverlay.settings ?? serverRes!.settings;
  const siteContent = fsOverlay.siteContent ?? serverRes?.siteContent;
  const siteConfig = fsOverlay.siteConfig ?? serverRes?.siteConfig;

  // Firestore seasons_meta is the sole authority for public seasons when Firestore responds cleanly.
  // Archived and hidden seasons are strictly excluded from visitor navigation.
  const availableSeasons = sortSeasonOptions(
    fsOverlay.seasonsMeta
      .filter((sm) => !sm.isArchived && !sm.isHidden && sm.status !== 'archived')
      .map((sm) => ({
        key: sm.seasonKey,
        season: sm.seasonName,
        year: sm.year,
        labelAr: sm.labelAr,
        labelEn: sm.labelEn,
        fullLabel: `${sm.labelEn} – ${sm.labelAr}`,
        status: sm.status,
        votingOpen: sm.votingOpen,
        sortOrder: sm.sortOrder ?? null,
      }))
  );

  const publicActiveSeasonKey = availableSeasons.some((s) => s.key === settings.activeSeason)
    ? settings.activeSeason
    : (availableSeasons[0]?.key || '');

  const fsStats = publicActiveSeasonKey
    ? await fetchFirestoreCommunityStats(publicActiveSeasonKey, options)
    : null;
  const communitySummary =
    fsStats ??
    (publicActiveSeasonKey && serverRes?.communitySummary.seasonKey === publicActiveSeasonKey
      ? serverRes.communitySummary
      : {
          seasonKey: publicActiveSeasonKey || settings.activeSeason,
          totalParticipants: 0,
          totalSelections: 0,
          lastUpdatedAt: null,
          topPicks: [],
          allRankings: [],
        });

  return {
    settings,
    availableSeasons,
    communitySummary,
    siteContent,
    siteConfig,
  };
}

export async function fetchSeasonData(
  seasonKey: string,
  options?: { includeHidden?: boolean; token?: string | null; forceServer?: boolean }
): Promise<SeasonDataResponse> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const hasRealServerToken = Boolean(options?.token && !isCloudOnlyToken(options.token));
  const canQueryCloudHidden = Boolean(options?.includeHidden && isFirebaseAdminSignedIn());

  if (options?.includeHidden && hasRealServerToken && !isFirebaseAdminSignedIn() && options?.token) {
    return requestJson<SeasonDataResponse>(
      `/api/season/${encodeURIComponent(normalizedKey)}?includeHidden=1`,
      { headers: authHeaders(options.token) }
    );
  }

  if (!canQueryCloudHidden) {
    const fsOverlay = await fetchFirestoreBootstrapOverlay({ forceServer: options?.forceServer });
    if (
      fsOverlay.settings !== null &&
      !fsOverlay.seasonsMeta.some(
        (sm) => sm.seasonKey === normalizedKey && !sm.isArchived && !sm.isHidden && sm.status !== 'archived'
      )
    ) {
      throw new Error('هذا الموسم غير متاح للعرض العام حاليًا.');
    }
  }
  const fsRecords = await fetchFirestoreSeasonRecords(normalizedKey, canQueryCloudHidden, {
    forceServer: options?.forceServer,
  });
  return buildSeasonResponseFromFirestore(normalizedKey, fsRecords, canQueryCloudHidden);
}

async function refreshSeasonWithFallback(
  normalizedKey: string,
  qs: string,
  headers: Record<string, string>
): Promise<SeasonDataResponse> {
  try {
    return await requestJson<SeasonDataResponse>(
      `/api/season/${encodeURIComponent(normalizedKey)}/refresh${qs}`,
      { method: 'POST', headers }
    );
  } catch (err) {
    if (isStaticApiUnavailableError(err)) {
      return fetchSeasonFromAniListDirect(normalizedKey);
    }
    throw err;
  }
}

export async function refreshSeasonData(
  seasonKey: string,
  options?: { includeHidden?: boolean; token?: string | null }
): Promise<SeasonDataResponse> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const hasRealServerToken = Boolean(options?.token && !isCloudOnlyToken(options.token));
  const includeHidden = Boolean(
    options?.includeHidden && (hasRealServerToken || isFirebaseAdminSignedIn())
  );
  const qs = hasRealServerToken && includeHidden ? '?includeHidden=1' : '';
  const headers: Record<string, string> = {};
  if (hasRealServerToken && options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const fetched = await refreshSeasonWithFallback(normalizedKey, qs, headers);

  if (isFirebaseAdminSignedIn() && Array.isArray(fetched.items) && fetched.items.length > 0) {
    await mergeFetchedAnimeSafelyToFirestore(normalizedKey, fetched.items);
  }

  return fetchSeasonData(normalizedKey, { includeHidden, token: options?.token });
}

export interface ScheduleUpdateSummary {
  success: boolean;
  seasonKey: string;
  fetchedAt: string;
  items: AnimeItem[];
  totalFetched: number;
  updatedCount: number;
  unchangedCount: number;
  persistedToCloud: boolean;
}

export async function updateSeasonSchedules(
  seasonKey: string,
  options?: { includeHidden?: boolean; token?: string | null }
): Promise<ScheduleUpdateSummary> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const hasRealServerToken = Boolean(options?.token && !isCloudOnlyToken(options.token));
  const includeHidden = Boolean(
    options?.includeHidden && (hasRealServerToken || isFirebaseAdminSignedIn())
  );
  const qs = hasRealServerToken && includeHidden ? '?includeHidden=1' : '';
  const headers: Record<string, string> = {};
  if (hasRealServerToken && options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const fetched = await refreshSeasonWithFallback(normalizedKey, qs, headers);

  let updatedCount = 0;
  let unchangedCount = 0;
  let persistedToCloud = false;

  if (isFirebaseAdminSignedIn() && Array.isArray(fetched.items) && fetched.items.length > 0) {
    const syncRes = await syncAnimeSchedulesToFirestore(normalizedKey, fetched.items);
    updatedCount = syncRes.updatedCount;
    unchangedCount = syncRes.unchangedCount;
    persistedToCloud = true;
  }

  return {
    success: true,
    seasonKey: normalizedKey,
    fetchedAt: fetched.fetchedAt || new Date().toISOString(),
    items: Array.isArray(fetched.items) ? fetched.items : [],
    totalFetched: Array.isArray(fetched.items) ? fetched.items.length : 0,
    updatedCount,
    unchangedCount,
    persistedToCloud,
  };
}

export async function fetchCombinedSeasonData(
  seasonKey: string,
  token?: string | null
): Promise<{ success: boolean; seasonKey: string; totalItems: number; mergedCount: number; fetchedAt: string; items: AnimeItem[] }> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const hasRealServerToken = Boolean(token && !isCloudOnlyToken(token));

  let result: {
    success: boolean;
    seasonKey: string;
    totalItems: number;
    mergedCount: number;
    fetchedAt: string;
    items: AnimeItem[];
  };

  if (hasRealServerToken && token) {
    result = await requestJson<{
      success: boolean;
      seasonKey: string;
      totalItems: number;
      mergedCount: number;
      fetchedAt: string;
      items: AnimeItem[];
    }>(`/api/admin/season/${encodeURIComponent(normalizedKey)}/fetch-combined`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  } else if (isFirebaseAdminSignedIn()) {
    const refreshed = await refreshSeasonWithFallback(normalizedKey, '', {
      'Content-Type': 'application/json',
    });
    const enrichedCount = refreshed.items.filter((i) => Boolean(i.malId || i.crossSource?.malId)).length;
    result = {
      success: true,
      seasonKey: normalizedKey,
      totalItems: refreshed.items.length,
      mergedCount: enrichedCount,
      fetchedAt: refreshed.fetchedAt,
      items: refreshed.items,
    };
  } else {
    throw new Error('يرجى تسجيل الدخول كمسؤول أولاً لتنفيذ الجلب والدمج.');
  }

  if (isFirebaseAdminSignedIn() && Array.isArray(result.items) && result.items.length > 0) {
    const cloudStats = await mergeFetchedAnimeSafelyToFirestore(normalizedKey, result.items);
    const syncedSeason = await fetchSeasonData(normalizedKey, { includeHidden: true, token });
    return {
      ...result,
      totalItems: syncedSeason.items.length,
      mergedCount: Math.max(result.mergedCount, cloudStats.createdCount + cloudStats.updatedCount),
      items: syncedSeason.items,
    };
  }

  return result;
}

export async function mergeSeasonWithMal(
  seasonKey: string,
  token?: string | null
): Promise<{ success: boolean; seasonKey: string; totalItems: number; mergedCount: number; fetchedAt: string; items: AnimeItem[] }> {
  return fetchCombinedSeasonData(seasonKey, token);
}

export async function enrichAnimeWithMal(seasonKey: string, animeId: number): Promise<AnimeItem | null> {
  const res = await fetchSeasonData(seasonKey, { includeHidden: true });
  return res.items.find((i) => i.id === animeId) || null;
}

export async function fetchCommunityStats(
  seasonKey: string,
  options?: { forceServer?: boolean; allowHidden?: boolean }
): Promise<CommunityStats> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;

  if (!options?.allowHidden && !isFirebaseAdminSignedIn()) {
    const fsOverlay = await fetchFirestoreBootstrapOverlay({ forceServer: options?.forceServer });
    if (
      fsOverlay.settings !== null &&
      !fsOverlay.seasonsMeta.some(
        (sm) => sm.seasonKey === normalizedKey && !sm.isArchived && !sm.isHidden && sm.status !== 'archived'
      )
    ) {
      throw new Error('إحصائيات هذا الموسم غير متاحة للعرض العام.');
    }
  }

  // Read live from Firestore first so offline/unreachable failures throw cleanly
  // rather than returning misleading 0-participant empty stats.
  const fsStats = await fetchFirestoreCommunityStats(normalizedKey, options);
  if (fsStats) {
    return fsStats;
  }

  return requestJson<CommunityStats>(
    `/api/community/stats/${encodeURIComponent(normalizedKey)}`
  ).catch((): CommunityStats => ({
    seasonKey: normalizedKey,
    totalParticipants: 0,
    totalSelections: 0,
    lastUpdatedAt: null,
    topPicks: [],
    allRankings: [],
  }));
}

export async function syncCommunityPicks(params: {
  participantId: string;
  seasonKey: string;
  animeIds: number[];
}): Promise<CommunityStats> {
  try {
    const stats = await requestJson<CommunityStats>('/api/community/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    invalidateFirestoreCache(`community:${stats.seasonKey}`);
    if (isFirebaseAdminSignedIn()) {
      void saveCommunityStatsToFirestore(stats);
    }
    return stats;
  } catch (err) {
    if (isStaticApiUnavailableError(err)) {
      throw new StaticBackendUnavailableError();
    }
    throw err;
  }
}

// =========================================================================
// Admin Auth
// =========================================================================

export async function fetchAdminAuthStatus(token: string | null): Promise<{
  needsSetup: boolean;
  authenticated: boolean;
  user?: AdminSessionUser | null;
  backendAvailable: boolean;
}> {
  if (shouldBypassServerTranslate()) {
    return { needsSetup: false, authenticated: false, user: null, backendAvailable: false };
  }
  const headers: Record<string, string> = {};
  if (token && !isCloudOnlyToken(token)) {
    headers.Authorization = `Bearer ${token}`;
  }
  try {
    const data = await requestJson<{
      needsSetup: boolean;
      authenticated: boolean;
      user?: AdminSessionUser | null;
    }>('/api/admin/auth-status', { headers });
    return { ...data, backendAvailable: true };
  } catch (err) {
    if (isStaticApiUnavailableError(err)) {
      return { needsSetup: false, authenticated: false, user: null, backendAvailable: false };
    }
    throw err;
  }
}

export async function claimAdminPasscode(
  passcode: string,
  username?: string,
  displayName?: string
): Promise<{ token: string; user: AdminSessionUser }> {
  if (shouldBypassServerTranslate()) {
    throw new Error(
      'الدخول برمز المرور (Passcode) غير متاح على GitHub Pages لأنه يتطلب خادماً محلياً. استخدم تسجيل الدخول عبر Google (Firebase Cloud).'
    );
  }
  try {
    return await requestJson('/api/admin/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode, username, displayName }),
    });
  } catch (err) {
    if (isStaticApiUnavailableError(err)) {
      throw new Error(
        'الدخول برمز المرور (Passcode) يتطلب خادم Express غير المتاح على الاستضافة الثابتة. استخدم تسجيل الدخول عبر Google (Firebase Cloud).'
      );
    }
    throw err;
  }
}

export async function loginAdminPasscode(
  passcode: string,
  username?: string
): Promise<{ token: string; user: AdminSessionUser }> {
  if (shouldBypassServerTranslate()) {
    throw new Error(
      'الدخول برمز المرور (Passcode) غير متاح على GitHub Pages لأنه يتطلب خادماً محلياً. استخدم تسجيل الدخول عبر Google (Firebase Cloud).'
    );
  }
  try {
    return await requestJson('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, passcode }),
    });
  } catch (err) {
    if (isStaticApiUnavailableError(err)) {
      throw new Error(
        'الدخول برمز المرور (Passcode) يتطلب خادم Express غير المتاح على الاستضافة الثابتة. استخدم تسجيل الدخول عبر Google (Firebase Cloud).'
      );
    }
    throw err;
  }
}

// =========================================================================
// Overview, Global Search, Quality & Notifications
// =========================================================================

export async function fetchAdminOverview(
  token: string,
  timeframe: '7d' | '30d' | '90d' | 'all' = '30d'
): Promise<AdminOverviewAnalytics> {
  if (isCloudOnlyToken(token)) {
    const bootstrap = await fetchBootstrap();
    const seasonData = await fetchSeasonData(bootstrap.settings.activeSeason, {
      includeHidden: true,
      token,
    });
    const seasonsMeta = await listAllFirestoreSeasons();
    return buildFirestoreOverviewAnalytics(
      timeframe,
      bootstrap.settings.activeSeason,
      seasonData.items,
      seasonsMeta
    );
  }
  return requestJson(`/api/admin/overview?timeframe=${timeframe}`, {
    headers: authHeaders(token),
  });
}

export interface GlobalSearchResponse {
  anime: Array<{
    id: number;
    seasonKey: string;
    title: string;
    subtitle: string;
    coverImage: string | null;
    reviewStatus: ContentReviewStatus;
  }>;
  seasons: SeasonMetaRecord[];
  pages: Array<{ id: string; title: string; snippet: string }>;
  genres: Array<{ key: string; labelAr: string }>;
  logs: ActivityLogEntry[];
}

export async function fetchGlobalAdminSearch(
  token: string,
  queryStr: string
): Promise<GlobalSearchResponse> {
  if (isCloudOnlyToken(token)) {
    const term = queryStr.trim().toLowerCase();
    const bootstrap = await fetchBootstrap();
    const seasonData = await fetchSeasonData(bootstrap.settings.activeSeason, {
      includeHidden: true,
      token,
    });
    const matchedAnime = seasonData.items
      .filter(
        (i) =>
          getDisplayTitle(i).primary.toLowerCase().includes(term) ||
          (i.title.english || '').toLowerCase().includes(term) ||
          i.title.romaji.toLowerCase().includes(term)
      )
      .slice(0, 10)
      .map((i) => ({
        id: i.id,
        seasonKey: `${i.season}_${i.seasonYear}`,
        title: getDisplayTitle(i).primary,
        subtitle: i.title.english || i.title.romaji,
        coverImage: i.coverImage,
        reviewStatus: i.reviewStatus || 'published',
      }));
    const seasons = (await listAllFirestoreSeasons()).filter(
      (s) => s.labelAr.toLowerCase().includes(term) || s.seasonKey.toLowerCase().includes(term)
    );
    return { anime: matchedAnime, seasons, pages: [], genres: [], logs: [] };
  }
  return requestJson(`/api/admin/search?q=${encodeURIComponent(queryStr)}`, {
    headers: authHeaders(token),
  });
}

export async function fetchQualityIssues(
  token: string,
  seasonKey?: string
): Promise<{ issues: DataQualityIssue[]; total: number }> {
  if (isCloudOnlyToken(token)) {
    const [bootstrap, allSeasons] = await Promise.all([
      fetchBootstrap(),
      listAllFirestoreSeasons().catch(() => []),
    ]);
    let targetSeasonKeys = Array.from(
      new Set([
        bootstrap.settings.activeSeason,
        ...allSeasons.map((s) => s.seasonKey),
      ].filter(Boolean))
    );

    if (seasonKey && seasonKey !== '__all__') {
      targetSeasonKeys = targetSeasonKeys.filter((k) => k === seasonKey);
    }

    const issues: DataQualityIssue[] = [];
    for (const sKey of targetSeasonKeys) {
      let seasonData: SeasonDataResponse;
      try {
        seasonData = await fetchSeasonData(sKey, {
          includeHidden: true,
          token,
        });
      } catch {
        continue;
      }

      const mismatches = detectWeekdayMismatches(seasonData.seasonKey, seasonData.items);
      for (const rec of mismatches) {
        issues.push({
          animeId: rec.animeId,
          seasonKey: rec.seasonKey,
          title: rec.title,
          reviewStatus: rec.reviewStatus,
          issueType: 'weekday_mismatch',
          severity: 'warning',
          message: formatWeekdayMismatchMessage(rec),
          currentWeekday: rec.currentWeekday,
          expectedWeekday: rec.expectedWeekday,
          formattedDate: rec.formattedDate,
        });
      }

      for (const item of seasonData.items) {
        if (!item.arabicTitle || !item.arabicTitle.trim()) {
          issues.push({
            animeId: item.id,
            seasonKey: seasonData.seasonKey,
            title: getDisplayTitle(item).primary,
            reviewStatus: item.reviewStatus || 'published',
            issueType: 'missing_arabic_title',
            severity: 'warning',
            message: 'الاسم العربي غير مضاف بعد.',
          });
        }
        if (!item.arabicSynopsis || !item.arabicSynopsis.trim()) {
          const hasEnglishDesc = Boolean(item.description && item.description.trim());
          issues.push({
            animeId: item.id,
            seasonKey: seasonData.seasonKey,
            title: getDisplayTitle(item).primary,
            reviewStatus: item.reviewStatus || 'published',
            issueType: 'missing_synopsis',
            severity: 'info',
            message: hasEnglishDesc
              ? 'النبذة العربية غير مضافة بعد (يتوفر وصف بالإنجليزية يمكن ترجمته).'
              : 'لا يوجد وصف أو نبذة قصة للعمل.',
          });
        }
      }
    }
    return { issues: issues.slice(0, 300), total: issues.length };
  }
  const queryParam = seasonKey && seasonKey !== '__all__' ? `?season=${encodeURIComponent(seasonKey)}` : '';
  return requestJson(`/api/admin/quality-issues${queryParam}`, {
    headers: authHeaders(token),
  });
}

export async function fixWeekdayMismatches(
  token: string,
  fixes: Array<{ seasonKey: string; animeId: number; expectedWeekday: WeekdayKey }>
): Promise<{ fixedCount: number }> {
  if (fixes.length === 0) return { fixedCount: 0 };

  const bySeason = new Map<string, Array<{ animeId: number; weekday: WeekdayKey }>>();
  for (const fix of fixes) {
    const bucket = bySeason.get(fix.seasonKey) ?? [];
    bucket.push({ animeId: fix.animeId, weekday: fix.expectedWeekday });
    bySeason.set(fix.seasonKey, bucket);
  }

  let fixedCount = 0;
  if (isFirebaseAdminSignedIn()) {
    for (const [seasonKey, seasonFixes] of bySeason.entries()) {
      const res = await fixAnimeWeekdaysInFirestore(seasonKey, seasonFixes);
      fixedCount += res.fixedCount;
    }
    return { fixedCount };
  }

  for (const fix of fixes) {
    await updateAdminAnime(token, fix.seasonKey, fix.animeId, {
      weekday: fix.expectedWeekday,
    });
    fixedCount++;
  }
  return { fixedCount };
}

export async function fetchAdminNotifications(
  token: string
): Promise<{ items: AdminNotificationItem[]; unreadCount: number }> {
  if (isCloudOnlyToken(token)) {
    return { items: [], unreadCount: 0 };
  }
  return requestJson('/api/admin/notifications', {
    headers: authHeaders(token),
  });
}

export async function updateNotificationsState(
  token: string,
  keys: string[],
  state: 'read' | 'archived'
): Promise<{ items: AdminNotificationItem[]; unreadCount: number }> {
  if (isCloudOnlyToken(token)) {
    return { items: [], unreadCount: 0 };
  }
  return requestJson('/api/admin/notifications/state', {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify({ keys, state }),
  });
}

// =========================================================================
// Full Anime CRUD & Bulk (Express + Cloud Firestore Persistence)
// =========================================================================

export interface AnimeUpsertPayload {
  titleRomaji?: string | null;
  titleEnglish?: string | null;
  titleNative?: string | null;
  arabicTitle?: string | null;
  arabicSynopsis?: string | null;
  description?: string | null;
  coverImage?: string | null;
  bannerImage?: string | null;
  format?: string | null;
  category?: AnimeCategory;
  genres?: string[];
  studios?: string[];
  startYear?: number | null;
  startMonth?: number | null;
  startDay?: number | null;
  weekday?: WeekdayKey;
  episodes?: number | null;
  episodesEstimated?: boolean;
  sourceMaterial?: string | null;
  productionStatus?: string | null;
  score?: number | null;
  officialSiteUrl?: string | null;
  externalLinks?: ExternalLinkItem[];
  broadcastOverride?: string | null;
  hidden?: boolean;
  pinned?: boolean;
  reviewStatus?: ContentReviewStatus;
  targetSeasonKey?: string;
  clonedFromId?: number;
}

export async function createAdminAnime(
  token: string,
  seasonKey: string,
  payload: AnimeUpsertPayload
): Promise<{ anime: AnimeItem }> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;

  let createdAnime: AnimeItem | null = null;
  if (!isCloudOnlyToken(token)) {
    const res = await requestJson<{ anime: AnimeItem }>(
      `/api/admin/anime/${encodeURIComponent(normalizedKey)}`,
      {
        method: 'POST',
        headers: authHeaders(token, true),
        body: JSON.stringify(payload),
      }
    );
    createdAnime = res.anime;
  }

  if (isFirebaseAdminSignedIn()) {
    const animeId = createdAnime?.id ?? allocateCloudAnimeId();
    const startDate = {
      year: payload.startYear ?? year,
      month: payload.startMonth ?? null,
      day: payload.startDay ?? null,
    };
    const fsPatch: Partial<FirestoreAnimeDoc> = {
      ...payloadToFirestorePatch(payload, year),
      titleRomaji:
        payload.titleRomaji ||
        payload.titleEnglish ||
        payload.arabicTitle ||
        createdAnime?.title.romaji ||
        `Anime #${animeId}`,
      titleEnglish: payload.titleEnglish ?? payload.titleRomaji ?? null,
      isCustom: true,
      isDeleted: false,
      dataSource: 'manual',
      hidden: Boolean(payload.hidden),
      pinned: Boolean(payload.pinned),
      reviewStatus: payload.reviewStatus ?? 'published',
      weekday: payload.weekday ?? deriveWeekday(startDate, null),
    };

    await saveAnimeRecordToFirestore(
      normalizedKey,
      animeId,
      fsPatch,
      `إضافة أنمي "${payload.arabicTitle || payload.titleEnglish || payload.titleRomaji}" إلى ${normalizedKey}`
    );

    if (!createdAnime) {
      createdAnime = {
        id: animeId,
        title: {
          romaji: fsPatch.titleRomaji || '',
          english: fsPatch.titleEnglish ?? null,
          native: payload.titleNative ?? null,
        },
        arabicTitle: payload.arabicTitle ?? null,
        arabicSynopsis: payload.arabicSynopsis ?? null,
        description: payload.description ?? null,
        format: payload.format ?? 'TV',
        category: payload.category ?? 'new',
        genres: payload.genres ?? [],
        studios: payload.studios ?? [],
        startDate,
        datePrecision: fsPatch.datePrecision ?? 'tba',
        weekday: fsPatch.weekday ?? 'tba',
        episodes: payload.episodes ?? null,
        episodesEstimated: Boolean(payload.episodesEstimated ?? payload.episodes == null),
        season,
        seasonYear: year,
        status: payload.productionStatus ?? 'NOT_YET_RELEASED',
        coverImage: payload.coverImage ?? null,
        bannerImage: payload.bannerImage ?? null,
        popularity: 5000,
        nextAiringAt: null,
        hidden: Boolean(payload.hidden),
        pinned: Boolean(payload.pinned),
        broadcastOverride: payload.broadcastOverride ?? null,
        sourceMaterial: payload.sourceMaterial ?? 'MANGA',
        productionStatus: payload.productionStatus ?? 'NOT_YET_RELEASED',
        officialSiteUrl: payload.officialSiteUrl ?? null,
        externalLinks: payload.externalLinks ?? [],
        score: payload.score ?? null,
        reviewStatus: payload.reviewStatus ?? 'published',
        dataSource: 'manual',
        lastVerifiedAt: new Date().toISOString(),
        isCustom: true,
        updatedAt: new Date().toISOString(),
      };
    }
  }

  if (!createdAnime) {
    throw new Error('يرجى تسجيل الدخول بحساب الإدارة لحفظ البيانات.');
  }
  return { anime: createdAnime };
}

export async function updateAdminAnime(
  token: string,
  seasonKey: string,
  animeId: number,
  payload: AnimeUpsertPayload
): Promise<{ anime: AnimeItem; seasonKey: string }> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const targetParsed = payload.targetSeasonKey
    ? parseSeasonKey(payload.targetSeasonKey)
    : { season, year };
  const targetKey = `${targetParsed.season}_${targetParsed.year}`;

  let serverAnime: AnimeItem | null = null;
  if (!isCloudOnlyToken(token)) {
    const res = await requestJson<{ anime: AnimeItem; seasonKey: string }>(
      `/api/admin/anime/${encodeURIComponent(normalizedKey)}/${animeId}`,
      {
        method: 'PUT',
        headers: authHeaders(token, true),
        body: JSON.stringify(payload),
      }
    );
    serverAnime = res.anime;
  }

  if (isFirebaseAdminSignedIn()) {
    const clearedFields: string[] = [];
    const nullableKeys = [
      'titleEnglish',
      'titleNative',
      'arabicTitle',
      'arabicSynopsis',
      'description',
      'coverImage',
      'bannerImage',
      'episodes',
      'score',
      'officialSiteUrl',
      'broadcastOverride',
    ] as const;
    for (const k of nullableKeys) {
      if (payload[k] === null || payload[k] === '') {
        clearedFields.push(k);
      }
    }

    const fsPatch: Partial<FirestoreAnimeDoc> = {
      ...payloadToFirestorePatch(payload, targetParsed.year),
      isDeleted: false,
      clearedFields,
    };

    await saveAnimeRecordToFirestore(
      targetKey,
      animeId,
      fsPatch,
      `تحديث بيانات الأنمي #${animeId} (${payload.arabicTitle || payload.titleEnglish || payload.titleRomaji || targetKey})`
    );

    if (targetKey !== normalizedKey) {
      await saveAnimeRecordToFirestore(
        normalizedKey,
        animeId,
        { isDeleted: true, hidden: true },
        `نقل الأنمي #${animeId} من ${normalizedKey} إلى ${targetKey}`
      );
    }

    if (!serverAnime) {
      const snap = await fetchSeasonData(targetKey, { includeHidden: true, token });
      serverAnime = snap.items.find((i) => i.id === animeId) ?? null;
    }
  }

  if (!serverAnime) {
    throw new Error('تعذر تحديث بيانات الأنمي.');
  }
  return { anime: serverAnime, seasonKey: targetKey };
}

export async function deleteAdminAnime(
  token: string,
  seasonKey: string,
  animeId: number
): Promise<{ ok: boolean }> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;

  if (!isCloudOnlyToken(token)) {
    await requestJson(`/api/admin/anime/${encodeURIComponent(normalizedKey)}/${animeId}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
  }

  if (isFirebaseAdminSignedIn()) {
    await saveAnimeRecordToFirestore(
      normalizedKey,
      animeId,
      { isDeleted: true, hidden: true },
      `حذف أنمي #${animeId} من موسم ${normalizedKey}`
    );
  }

  return { ok: true };
}

export async function bulkAnimeAction(
  token: string,
  seasonKey: string,
  animeIds: number[],
  action:
    | 'publish'
    | 'in_review'
    | 'needs_update'
    | 'archive'
    | 'pin'
    | 'unpin'
    | 'hide'
    | 'show'
    | 'move'
    | 'delete',
  targetSeasonKey?: string
): Promise<{ ok: boolean; count: number }> {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;

  if (!isCloudOnlyToken(token)) {
    await requestJson(`/api/admin/anime/${encodeURIComponent(normalizedKey)}/bulk`, {
      method: 'POST',
      headers: authHeaders(token, true),
      body: JSON.stringify({ animeIds, action, targetSeasonKey }),
    });
  }

  if (isFirebaseAdminSignedIn()) {
    const patches: Array<{ animeId: number; patch: Partial<FirestoreAnimeDoc> }> = [];
    for (const id of animeIds) {
      switch (action) {
        case 'publish':
          patches.push({ animeId: id, patch: { reviewStatus: 'published', hidden: false } });
          break;
        case 'in_review':
          patches.push({ animeId: id, patch: { reviewStatus: 'in_review' } });
          break;
        case 'needs_update':
          patches.push({ animeId: id, patch: { reviewStatus: 'needs_update' } });
          break;
        case 'archive':
          patches.push({ animeId: id, patch: { reviewStatus: 'archived', hidden: true } });
          break;
        case 'pin':
          patches.push({ animeId: id, patch: { pinned: true } });
          break;
        case 'unpin':
          patches.push({ animeId: id, patch: { pinned: false } });
          break;
        case 'hide':
          patches.push({ animeId: id, patch: { hidden: true } });
          break;
        case 'show':
          patches.push({ animeId: id, patch: { hidden: false } });
          break;
        case 'delete':
          patches.push({ animeId: id, patch: { isDeleted: true, hidden: true } });
          break;
        case 'move':
          patches.push({ animeId: id, patch: { isDeleted: true, hidden: true } });
          break;
      }
    }
    if (action === 'move' && targetSeasonKey) {
      const sourceSnap = await fetchSeasonData(normalizedKey, { includeHidden: true, token });
      const lookup = new Map(sourceSnap.items.map((i) => [i.id, i]));
      const movePatches: Array<{ animeId: number; patch: Partial<FirestoreAnimeDoc> }> = [];
      for (const id of animeIds) {
        const existing = lookup.get(id);
        if (!existing) continue;
        movePatches.push({
          animeId: id,
          patch: {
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
            startYear: existing.startDate.year,
            startMonth: existing.startDate.month,
            startDay: existing.startDate.day,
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
          },
        });
      }
      if (movePatches.length > 0) {
        await bulkUpdateAnimeInFirestore(
          targetSeasonKey,
          movePatches,
          `نقل ${movePatches.length} أنمي إلى ${targetSeasonKey}`
        );
      }
    }
    if (patches.length > 0) {
      await bulkUpdateAnimeInFirestore(
        normalizedKey,
        patches,
        `عملية جماعية (${action}) على ${animeIds.length} أنمي في ${normalizedKey}`
      );
    }
  }

  return { ok: true, count: animeIds.length };
}

export async function saveAnimeOverrideApi(
  token: string,
  seasonKey: string,
  animeId: number,
  payload: {
    hidden?: boolean;
    pinned?: boolean;
    arabicTitle?: string | null;
    arabicSynopsis?: string | null;
    broadcastOverride?: string | null;
  }
): Promise<{ override: AnimeOverride }> {
  let override: AnimeOverride | null = null;
  if (!isCloudOnlyToken(token)) {
    const res = await requestJson<{ override: AnimeOverride }>(
      `/api/admin/override/${encodeURIComponent(seasonKey)}/${animeId}`,
      {
        method: 'PUT',
        headers: authHeaders(token, true),
        body: JSON.stringify(payload),
      }
    );
    override = res.override;
  }

  if (isFirebaseAdminSignedIn()) {
    await saveAnimeRecordToFirestore(
      seasonKey,
      animeId,
      {
        hidden: payload.hidden,
        pinned: payload.pinned,
        arabicTitle: payload.arabicTitle,
        arabicSynopsis: payload.arabicSynopsis,
        broadcastOverride: payload.broadcastOverride,
      },
      `تعديل سريع لأنمي #${animeId} في ${seasonKey}`
    );
  }

  return {
    override: override ?? {
      seasonKey,
      animeId,
      hidden: Boolean(payload.hidden),
      pinned: Boolean(payload.pinned),
      arabicTitle: payload.arabicTitle ?? undefined,
      arabicSynopsis: payload.arabicSynopsis ?? undefined,
      broadcastOverride: payload.broadcastOverride ?? undefined,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function resetAnimeOverrideApi(
  token: string,
  seasonKey: string,
  animeId: number
): Promise<{ ok: boolean }> {
  if (!isCloudOnlyToken(token)) {
    await requestJson(`/api/admin/override/${encodeURIComponent(seasonKey)}/${animeId}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
  }

  if (isFirebaseAdminSignedIn()) {
    await saveAnimeRecordToFirestore(
      seasonKey,
      animeId,
      {
        arabicTitle: null,
        arabicSynopsis: null,
        broadcastOverride: null,
        hidden: false,
        pinned: false,
        clearedFields: ['arabicTitle', 'arabicSynopsis', 'broadcastOverride'],
      },
      `استعادة البيانات الأصلية لأنمي #${animeId} في ${seasonKey}`
    );
  }

  return { ok: true };
}

// =========================================================================
// Seasons, Community, Content, Settings, Users, Logs, Backup
// =========================================================================

export interface AdminSeasonEnriched extends SeasonMetaRecord {
  animeCount: number;
  publishedCount?: number;
  hiddenCount?: number;
  deletedCount?: number;
  participantsCount: number;
  votesCount: number;
}

export async function fetchAdminSeasons(
  token: string
): Promise<{ seasons: AdminSeasonEnriched[] }> {
  if (isCloudOnlyToken(token)) {
    const metas = await listAllFirestoreSeasons();
    const countsMap = await fetchFirestoreAdminSeasonCounts(metas.map((m) => m.seasonKey));
    const enriched: AdminSeasonEnriched[] = metas.map((m) => {
      const agg = countsMap.get(m.seasonKey);
      return {
        ...m,
        animeCount: agg?.animeCount ?? 0,
        publishedCount: agg?.publishedCount ?? 0,
        hiddenCount: agg?.hiddenCount ?? 0,
        deletedCount: agg?.deletedCount ?? 0,
        participantsCount: agg?.participantsCount ?? 0,
        votesCount: agg?.votesCount ?? 0,
      };
    });
    return { seasons: enriched };
  }

  const serverRes = await requestJson<{ seasons: AdminSeasonEnriched[] }>('/api/admin/seasons', {
    headers: authHeaders(token),
  });
  if (isFirebaseAdminSignedIn()) {
    const fsMetas = await listAllFirestoreSeasons();
    const countsMap = await fetchFirestoreAdminSeasonCounts(fsMetas.map((m) => m.seasonKey));
    const map = new Map(serverRes.seasons.map((s) => [s.seasonKey, s]));
    for (const fm of fsMetas) {
      const agg = countsMap.get(fm.seasonKey);
      const existing = map.get(fm.seasonKey);
      map.set(fm.seasonKey, {
        ...fm,
        animeCount: agg ? agg.animeCount : (existing?.animeCount ?? 0),
        publishedCount: agg ? agg.publishedCount : (existing?.publishedCount ?? 0),
        hiddenCount: agg ? agg.hiddenCount : (existing?.hiddenCount ?? 0),
        deletedCount: agg ? agg.deletedCount : (existing?.deletedCount ?? 0),
        participantsCount: agg ? agg.participantsCount : (existing?.participantsCount ?? 0),
        votesCount: agg ? agg.votesCount : (existing?.votesCount ?? 0),
      });
    }
    const sorted = sortSeasonOptions(
      Array.from(map.values()).map((s) => ({ ...s, season: s.seasonName }))
    ).map(({ season: _season, ...rest }) => rest);
    return { seasons: sorted };
  }
  return serverRes;
}

export async function createAdminSeason(
  token: string,
  payload: {
    seasonName: SeasonName;
    year: number;
    labelAr?: string;
    labelEn?: string;
    status?: SeasonLifecycleStatus;
    votingOpen?: boolean;
    votingStartAt?: string | null;
    votingEndAt?: string | null;
    isHidden?: boolean;
    sortOrder?: number | null;
    setAsActive?: boolean;
  }
): Promise<{ season: SeasonMetaRecord }> {
  let seasonMeta: SeasonMetaRecord | null = null;
  if (!isCloudOnlyToken(token)) {
    const res = await requestJson<{ season: SeasonMetaRecord }>('/api/admin/seasons', {
      method: 'POST',
      headers: authHeaders(token, true),
      body: JSON.stringify(payload),
    });
    seasonMeta = res.season;
  }

  if (isFirebaseAdminSignedIn()) {
    const seasonKey = `${payload.seasonName}_${payload.year}`;
    seasonMeta = await saveSeasonMetaToFirestore(
      {
        seasonKey,
        seasonName: payload.seasonName,
        year: payload.year,
        labelAr: payload.labelAr,
        labelEn: payload.labelEn,
        status: payload.status,
        votingOpen: payload.votingOpen,
        votingStartAt: payload.votingStartAt,
        votingEndAt: payload.votingEndAt,
        isHidden: payload.isHidden,
        sortOrder: payload.sortOrder,
      },
      Boolean(payload.setAsActive)
    );
  }

  if (!seasonMeta) throw new Error('تعذر إنشاء الموسم.');
  return { season: seasonMeta };
}

export async function updateAdminSeason(
  token: string,
  seasonKey: string,
  payload: {
    labelAr?: string;
    labelEn?: string;
    status?: SeasonLifecycleStatus;
    votingOpen?: boolean;
    votingStartAt?: string | null;
    votingEndAt?: string | null;
    isArchived?: boolean;
    isHidden?: boolean;
    sortOrder?: number | null;
    setAsActive?: boolean;
  }
): Promise<{ season: SeasonMetaRecord }> {
  let seasonMeta: SeasonMetaRecord | null = null;
  if (!isCloudOnlyToken(token)) {
    const res = await requestJson<{ season: SeasonMetaRecord }>(
      `/api/admin/seasons/${encodeURIComponent(seasonKey)}`,
      {
        method: 'PUT',
        headers: authHeaders(token, true),
        body: JSON.stringify(payload),
      }
    );
    seasonMeta = res.season;
  }

  if (isFirebaseAdminSignedIn()) {
    seasonMeta = await saveSeasonMetaToFirestore(
      {
        seasonKey,
        labelAr: payload.labelAr,
        labelEn: payload.labelEn,
        status: payload.status,
        votingOpen: payload.votingOpen,
        votingStartAt: payload.votingStartAt,
        votingEndAt: payload.votingEndAt,
        isArchived: payload.isArchived,
        isHidden: payload.isHidden,
        sortOrder: payload.sortOrder,
      },
      Boolean(payload.setAsActive)
    );
  }

  if (!seasonMeta) throw new Error('تعذر تحديث الموسم.');
  return { season: seasonMeta };
}

export async function fetchAdminCommunitySummary(
  token: string,
  seasonKey?: string
): Promise<{
  stats: CommunityStats;
  seasons: Array<{
    seasonKey: string;
    labelAr: string;
    votingOpen: boolean;
    votingStartAt: string | null;
    votingEndAt: string | null;
    participantsCount: number;
    votesCount: number;
  }>;
}> {
  if (isCloudOnlyToken(token)) {
    const bootstrap = await fetchBootstrap();
    const targetKey = seasonKey || bootstrap.settings.activeSeason;
    const [stats, allMetas] = await Promise.all([
      fetchCommunityStats(targetKey, { allowHidden: true }),
      listAllFirestoreSeasons(),
    ]);
    const countsMap = await fetchFirestoreAdminSeasonCounts(allMetas.map((m) => m.seasonKey));
    const seasons = allMetas.map((s) => {
      const agg = countsMap.get(s.seasonKey);
      return {
        seasonKey: s.seasonKey,
        labelAr: s.labelAr,
        votingOpen: s.votingOpen,
        votingStartAt: s.votingStartAt,
        votingEndAt: s.votingEndAt,
        participantsCount: agg?.participantsCount ?? (s.seasonKey === targetKey ? stats.totalParticipants : 0),
        votesCount: agg?.votesCount ?? (s.seasonKey === targetKey ? stats.totalSelections : 0),
      };
    });
    return { stats, seasons };
  }
  const qs = seasonKey ? `?seasonKey=${encodeURIComponent(seasonKey)}` : '';
  return requestJson(`/api/admin/community/summary${qs}`, {
    headers: authHeaders(token),
  });
}

export function resetCommunityVotingApi(
  token: string,
  seasonKey: string
): Promise<{ ok: boolean; deletedPicks: number; deletedParticipants: number }> {
  if (isCloudOnlyToken(token)) {
    return saveCommunityStatsToFirestore({
      seasonKey,
      totalParticipants: 0,
      totalSelections: 0,
      lastUpdatedAt: new Date().toISOString(),
      topPicks: [],
      allRankings: [],
    }).then(() => ({ ok: true, deletedPicks: 0, deletedParticipants: 0 }));
  }
  return requestJson(`/api/admin/community/${encodeURIComponent(seasonKey)}/reset`, {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function fetchAdminContent(
  token: string
): Promise<{ content: SiteContentData }> {
  const fsOverlay = await fetchFirestoreBootstrapOverlay();
  if (fsOverlay.siteContent) {
    return { content: fsOverlay.siteContent };
  }
  if (isCloudOnlyToken(token)) {
    const boot = await fetchBootstrap();
    if (boot.siteContent) return { content: boot.siteContent };
    throw new Error('تعذر تحميل محتوى الموقع.');
  }
  return requestJson('/api/admin/content', { headers: authHeaders(token) });
}

export async function saveAdminContent(
  token: string,
  payload: Partial<SiteContentData>
): Promise<{ content: SiteContentData }> {
  let content: SiteContentData | null = null;
  if (!isCloudOnlyToken(token)) {
    const res = await requestJson<{ content: SiteContentData }>('/api/admin/content', {
      method: 'PUT',
      headers: authHeaders(token, true),
      body: JSON.stringify(payload),
    });
    content = res.content;
  }

  if (isFirebaseAdminSignedIn()) {
    content = await saveSiteContentToFirestore(content ?? payload);
  }

  if (!content) throw new Error('تعذر حفظ المحتوى.');
  return { content };
}

export async function fetchAdminSettingsApi(
  token: string
): Promise<{ settings: AdminSettings; siteConfig: SiteConfigSettings }> {
  const fsOverlay = await fetchFirestoreBootstrapOverlay();
  if (isCloudOnlyToken(token)) {
    const boot = await fetchBootstrap();
    return {
      settings: fsOverlay.settings ?? boot.settings,
      siteConfig: fsOverlay.siteConfig ??
        boot.siteConfig ?? {
          siteName: 'OtakuFlQma',
          siteDescription: '',
          faviconUrl: null,
          defaultTheme: 'dark',
          defaultLanguage: 'ar',
          showEstimatedDates: true,
          communityVotingDefaultOpen: true,
          privacyAnonymousNotice: '',
          seoTitle: 'OtakuFlQma',
          seoDescription: '',
          notifyUpcomingDays: 7,
          notifyIncompleteArabic: true,
          updatedAt: new Date().toISOString(),
        },
    };
  }
  const serverRes = await requestJson<{ settings: AdminSettings; siteConfig: SiteConfigSettings }>(
    '/api/admin/settings',
    { headers: authHeaders(token) }
  );
  return {
    settings: fsOverlay.settings ?? serverRes.settings,
    siteConfig: fsOverlay.siteConfig ?? serverRes.siteConfig,
  };
}

export async function saveAdminSettingsApi(
  token: string,
  payload: {
    activeSeason?: string;
    nextSeason?: string;
    customLogoUrl?: string | null;
    siteConfig?: Partial<SiteConfigSettings>;
  }
): Promise<{ settings: AdminSettings; siteConfig?: SiteConfigSettings }> {
  let serverRes: { settings: AdminSettings; siteConfig?: SiteConfigSettings } | null = null;
  if (!isCloudOnlyToken(token)) {
    serverRes = await requestJson<{ settings: AdminSettings; siteConfig?: SiteConfigSettings }>(
      '/api/admin/settings',
      {
        method: 'PUT',
        headers: authHeaders(token, true),
        body: JSON.stringify(payload),
      }
    );
  }

  if (isFirebaseAdminSignedIn()) {
    const settings = await saveSiteSettingsToFirestore({
      activeSeason: payload.activeSeason ?? serverRes?.settings.activeSeason,
      nextSeason: payload.nextSeason ?? serverRes?.settings.nextSeason,
      customLogoUrl:
        payload.customLogoUrl !== undefined
          ? payload.customLogoUrl
          : serverRes?.settings.customLogoUrl,
    });
    const siteConfig =
      payload.siteConfig || serverRes?.siteConfig
        ? await saveSiteConfigToFirestore(serverRes?.siteConfig ?? payload.siteConfig ?? {})
        : undefined;
    return { settings, siteConfig };
  }

  if (!serverRes) throw new Error('تعذر حفظ الإعدادات.');
  return serverRes;
}

export async function fetchAdminUsers(
  token: string
): Promise<{ users: AdminUserProfile[] }> {
  if (isCloudOnlyToken(token)) {
    return { users: [] };
  }
  return requestJson('/api/admin/users', { headers: authHeaders(token) });
}

export function createAdminUserApi(
  token: string,
  payload: { username: string; displayName: string; role: AdminRole; passcode: string }
): Promise<{ user: AdminUserProfile }> {
  return requestJson('/api/admin/users', {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function updateAdminUserApi(
  token: string,
  id: number,
  payload: {
    displayName?: string;
    role?: AdminRole;
    isActive?: boolean;
    passcode?: string;
  }
): Promise<{ user: AdminUserProfile }> {
  return requestJson(`/api/admin/users/${id}`, {
    method: 'PUT',
    headers: authHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function deleteAdminUserApi(token: string, id: number): Promise<{ ok: boolean }> {
  return requestJson(`/api/admin/users/${id}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchActivityLogs(
  token: string,
  options?: { actionType?: string; search?: string; limit?: number; offset?: number }
): Promise<{ items: ActivityLogEntry[]; total: number }> {
  if (isCloudOnlyToken(token)) {
    return fetchFirestoreActivityLogs({
      actionType: options?.actionType,
      search: options?.search,
      limitCount: options?.limit,
    });
  }
  const qs = new URLSearchParams();
  if (options?.actionType) qs.set('actionType', options.actionType);
  if (options?.search) qs.set('search', options.search);
  if (options?.limit) qs.set('limit', String(options.limit));
  if (options?.offset) qs.set('offset', String(options.offset));
  return requestJson(`/api/admin/logs?${qs.toString()}`, {
    headers: authHeaders(token),
  });
}

export async function fetchDatabaseStats(
  token: string
): Promise<{ dbFileSizeBytes: number; tables: Array<{ name: string; rows: number }> }> {
  if (isCloudOnlyToken(token)) {
    const snap = await exportFirestoreSnapshot();
    const seasons = Array.isArray(snap.seasonsMeta) ? snap.seasonsMeta.length : 0;
    const anime = Array.isArray(snap.animeRecords) ? snap.animeRecords.length : 0;
    const logs = await fetchFirestoreActivityLogs({ limitCount: 100 });
    return {
      dbFileSizeBytes: 0,
      tables: [
        { name: 'anime_records', rows: anime },
        { name: 'seasons_meta', rows: seasons },
        { name: 'activity_logs', rows: logs.total },
      ],
    };
  }
  return requestJson('/api/admin/database/stats', {
    headers: authHeaders(token),
  });
}

export async function exportFullDatabaseApi(token: string): Promise<Record<string, unknown>> {
  if (isCloudOnlyToken(token)) {
    return exportFirestoreSnapshot();
  }
  const serverSnap = await requestJson<Record<string, unknown>>('/api/admin/database/export', {
    headers: authHeaders(token),
  });
  if (isFirebaseAdminSignedIn()) {
    const fsSnap = await exportFirestoreSnapshot();
    return {
      ...serverSnap,
      cloudFirestoreSnapshot: fsSnap,
    };
  }
  return serverSnap;
}

export async function previewImportDatabaseApi(
  token: string,
  seasonKey: string,
  items: unknown[],
  replaceSeasonData = false,
  skipDuplicates = false
): Promise<{
  seasonKey: string;
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  invalidCount: number;
  existingCount?: number;
  replaceSeasonData?: boolean;
  previewRows: Array<{
    index: number;
    title: string;
    status: 'new' | 'duplicate' | 'invalid';
    reason?: string;
  }>;
}> {
  if (isCloudOnlyToken(token)) {
    const parsed = parseSeasonKey(seasonKey);
    const normalizedKey = `${parsed.season}_${parsed.year}`;
    const snap = await fetchSeasonData(normalizedKey, { includeHidden: true, token });
    const existingById = new Map(snap.items.map((i) => [i.id, i]));
    const existingByTitle = new Map<string, AnimeItem>();
    for (const item of snap.items) {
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

    items.slice(0, 500).forEach((entry: unknown, idx: number) => {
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

    return {
      seasonKey: normalizedKey,
      totalRows: items.length,
      validCount,
      duplicateCount,
      invalidCount,
      existingCount: snap.items.length,
      replaceSeasonData,
      previewRows: previewRows.slice(0, 60),
    };
  }

  return requestJson('/api/admin/database/import-preview', {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify({ seasonKey, items, replaceSeasonData, skipDuplicates }),
  });
}

export async function applyImportDatabaseApi(
  token: string,
  seasonKey: string,
  items: unknown[],
  skipDuplicates = false,
  replaceSeasonData = false
): Promise<{
  ok: boolean;
  importedCount: number;
  skippedCount: number;
  replaced?: boolean;
  deletedCount?: number;
}> {
  const parsed = parseSeasonKey(seasonKey);
  const normalizedKey = `${parsed.season}_${parsed.year}`;

  let res: {
    ok: boolean;
    importedCount: number;
    skippedCount: number;
    replaced?: boolean;
    deletedCount?: number;
  } = {
    ok: true,
    importedCount: 0,
    skippedCount: 0,
  };
  if (!isCloudOnlyToken(token)) {
    res = await requestJson('/api/admin/database/import-apply', {
      method: 'POST',
      headers: authHeaders(token, true),
      body: JSON.stringify({ seasonKey: normalizedKey, items, skipDuplicates, replaceSeasonData }),
    });
  }
  if (isFirebaseAdminSignedIn()) {
    let deletedCloudCount = 0;
    if (replaceSeasonData) {
      deletedCloudCount = await clearFirestoreSeasonAnimeRecords(normalizedKey);
    }

    // Resolve IDs for title-only records if needed
    let existingByTitle: Map<string, number> | null = null;
    const needsLookup = items.slice(0, 500).some((entry) => {
      const obj = (entry || {}) as Record<string, unknown>;
      const cid = Number(obj.id ?? obj.animeId ?? obj.anime_id);
      return !(Number.isInteger(cid) && cid > 0);
    });
    if (needsLookup && !replaceSeasonData) {
      const snap = await fetchSeasonData(normalizedKey, { includeHidden: true, token });
      existingByTitle = new Map<string, number>();
      for (const item of snap.items) {
        if (item.title.romaji) existingByTitle.set(item.title.romaji.trim().toLowerCase(), item.id);
        if (item.title.english) existingByTitle.set(item.title.english.trim().toLowerCase(), item.id);
      }
    }

    const normalized = items.slice(0, 500).map((entry) => {
      const obj = { ...(entry as Record<string, unknown>) };
      const existingCid = Number(obj.id ?? obj.animeId ?? obj.anime_id);
      if (!(Number.isInteger(existingCid) && existingCid > 0)) {
        const titleObj = obj.title as { romaji?: unknown; english?: unknown } | undefined;
        const candidateTitle = String(
          obj.titleRomaji ||
            obj.title_romaji ||
            titleObj?.romaji ||
            obj.titleEnglish ||
            obj.title_english ||
            titleObj?.english ||
            ''
        )
          .trim()
          .toLowerCase();
        const matchedId = candidateTitle && existingByTitle ? existingByTitle.get(candidateTitle) : undefined;
        obj.id = matchedId ?? allocateCloudAnimeId();
      }
      return {
        ...obj,
        seasonKey: normalizedKey,
      };
    });

    const restored = await restoreFirestoreSnapshot(
      { animeRecords: normalized },
      {
        skipDuplicates,
        replaceSeasonData,
        defaultSeasonKey: normalizedKey,
      }
    );
    if (isCloudOnlyToken(token)) {
      res = {
        ok: true,
        importedCount: restored.restoredRecords,
        skippedCount: restored.skippedRecords,
        replaced: replaceSeasonData,
        deletedCount: deletedCloudCount,
      };
    }
  }
  return res;
}

export async function restoreDatabaseBackupApi(
  token: string,
  snapshot: Record<string, unknown>
): Promise<{ ok: boolean; restoredRecords: number; restoredSeasons: number }> {
  let serverResult = { ok: true, restoredRecords: 0, restoredSeasons: 0 };
  if (!isCloudOnlyToken(token)) {
    serverResult = await requestJson<{
      ok: boolean;
      restoredRecords: number;
      restoredSeasons: number;
    }>('/api/admin/database/restore', {
      method: 'POST',
      headers: authHeaders(token, true),
      body: JSON.stringify(snapshot),
    });
  }

  if (isFirebaseAdminSignedIn()) {
    const fsResult = await restoreFirestoreSnapshot(
      snapshot as Parameters<typeof restoreFirestoreSnapshot>[0]
    );
    if (isCloudOnlyToken(token)) {
      return { ok: true, restoredRecords: fsResult.restoredRecords, restoredSeasons: fsResult.restoredSeasons };
    }
  }

  return serverResult;
}

export async function syncLocalDatabaseToFirestore(token: string): Promise<{
  restoredRecords: number;
  restoredSeasons: number;
}> {
  if (!isFirebaseAdminSignedIn()) {
    throw new Error('يرجى تسجيل الدخول بحساب Google الإداري أولًا.');
  }
  if (!isCloudOnlyToken(token)) {
    const serverSnapshot = await requestJson<Record<string, unknown>>(
      '/api/admin/database/export',
      { headers: authHeaders(token) }
    );
    return restoreFirestoreSnapshot(
      serverSnapshot as Parameters<typeof restoreFirestoreSnapshot>[0]
    );
  }
  // If no local Express token, push bootstrap settings/content/seasons currently loaded
  const boot = await requestJson<BootstrapResponse>('/api/bootstrap');
  await saveSiteSettingsToFirestore(boot.settings);
  if (boot.siteContent) await saveSiteContentToFirestore(boot.siteContent);
  if (boot.siteConfig) await saveSiteConfigToFirestore(boot.siteConfig);
  let restoredSeasons = 0;
  for (const s of boot.availableSeasons) {
    await saveSeasonMetaToFirestore({
      seasonKey: s.key,
      seasonName: s.season,
      year: s.year,
      labelAr: s.labelAr,
      labelEn: s.labelEn,
      status: s.status || 'upcoming',
      votingOpen: s.votingOpen ?? true,
      isArchived: false,
    });
    restoredSeasons++;
  }
  return { restoredRecords: 0, restoredSeasons };
}

export interface TranslateSynopsisResponse {
  arabicSynopsis: string;
  arabicTitle?: string;
  model?: string;
  sourceDescription: string;
  saved?: boolean;
}

export interface TranslateMetadataResponse {
  arabicTitle?: string;
  arabicSynopsis?: string;
  model?: string;
  sourceDescription?: string;
  saved?: boolean;
}

export async function translateAnimeMetadataWithGemini(
  token: string | null | undefined,
  payload: {
    animeId?: number;
    seasonKey?: string;
    title?: string | null;
    nativeTitle?: string | null;
    description?: string | null;
    genres?: string[];
    target?: 'title' | 'synopsis' | 'both';
    model?: string;
    saveDirectly?: boolean;
  },
  options?: { signal?: AbortSignal }
): Promise<TranslateMetadataResponse> {
  const cleanDescription = typeof payload.description === 'string' ? payload.description.trim() : '';
  const cleanTitle = typeof payload.title === 'string' ? payload.title.trim() : '';

  if (!cleanDescription && !cleanTitle) {
    throw new Error('لا توجد بيانات مصدرية (اسم أو نبذة) للترجمة.');
  }

  const target =
    payload.target ||
    (cleanTitle && cleanDescription ? 'both' : cleanDescription ? 'synopsis' : 'title');

  let bearerToken: string | null = null;
  if (auth.currentUser && isFirebaseAdminSignedIn()) {
    try {
      bearerToken = await auth.currentUser.getIdToken();
    } catch {
      bearerToken = null;
    }
  }
  if (!bearerToken && token && !isCloudOnlyToken(token)) {
    bearerToken = token;
  }

  const hasAuth = Boolean(
    bearerToken ||
      isFirebaseAdminSignedIn() ||
      (isLocalStudioToken(token) && !payload.saveDirectly)
  );
  if (!hasAuth) {
    throw new Error('غير مصرح. يرجى تسجيل الدخول بحساب الإدارة أولاً لاستخدام الترجمة الذكية.');
  }

  const syncSavedResultToFirestore = async (
    result: TranslateMetadataResponse,
    usedFallback: boolean
  ): Promise<TranslateMetadataResponse> => {
    if (payload.saveDirectly && payload.animeId && payload.seasonKey && isFirebaseAdminSignedIn()) {
      const updatePatch: { arabicTitle?: string; arabicSynopsis?: string } = {};
      if (result.arabicTitle) updatePatch.arabicTitle = result.arabicTitle;
      if (result.arabicSynopsis) updatePatch.arabicSynopsis = result.arabicSynopsis;
      if (Object.keys(updatePatch).length > 0) {
        try {
          await updateAdminAnime(
            usedFallback ? FIREBASE_CLOUD_TOKEN : (token ?? FIREBASE_CLOUD_TOKEN),
            payload.seasonKey,
            payload.animeId,
            updatePatch
          );
          if (usedFallback) {
            return { ...result, saved: true };
          }
        } catch (fsErr) {
          console.warn('[translate] Firestore sync warning:', fsErr);
          if (usedFallback) {
            throw new Error('تمت الترجمة ولكن تعذر حفظها في قاعدة البيانات السحابية. يرجى المحاولة مجدداً.');
          }
        }
      }
    }
    return result;
  };

  const runFreeFallback = async (): Promise<TranslateMetadataResponse> => {
    const freeRes = await translateAnimeMetadataFree(
      {
        title: cleanTitle || null,
        description: cleanDescription || null,
        target,
      },
      options
    );
    return syncSavedResultToFirestore(freeRes, true);
  };

  // GitHub Pages and static hosts have no Express /api backend — go straight to free browser translation.
  if (shouldBypassServerTranslate() || !bearerToken) {
    return runFreeFallback();
  }

  let res: Response;
  try {
    res = await fetch('/api/admin/translate-synopsis', {
      method: 'POST',
      cache: 'no-store',
      signal: options?.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({
        animeId: payload.animeId,
        seasonKey: payload.seasonKey,
        title: cleanTitle || null,
        nativeTitle: payload.nativeTitle ?? null,
        description: cleanDescription,
        genres: payload.genres ?? [],
        target,
        model: payload.model || 'gemini-3.5-flash-lite',
        saveDirectly: payload.saveDirectly,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    return runFreeFallback();
  }

  const contentType = res.headers.get('content-type') || '';
  if (
    !contentType.includes('application/json') ||
    res.status === 404 ||
    res.status === 405 ||
    res.status === 502 ||
    res.status === 503 ||
    res.status === 504
  ) {
    return runFreeFallback();
  }

  const data = (await res.json()) as {
    arabicTitle?: unknown;
    arabicSynopsis?: unknown;
    model?: unknown;
    sourceDescription?: unknown;
    saved?: unknown;
    error?: unknown;
  };

  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error.trim()
        ? data.error.trim()
        : 'تعذر إتمام الترجمة عبر Gemini حاليًا. يرجى المحاولة مرة أخرى.';
    throw new Error(message);
  }

  const result: TranslateMetadataResponse = {
    arabicTitle: typeof data.arabicTitle === 'string' ? data.arabicTitle.trim() : undefined,
    arabicSynopsis: typeof data.arabicSynopsis === 'string' ? data.arabicSynopsis.trim() : undefined,
    model: typeof data.model === 'string' ? data.model : undefined,
    sourceDescription: typeof data.sourceDescription === 'string' ? data.sourceDescription : undefined,
    saved: Boolean(data.saved),
  };

  return syncSavedResultToFirestore(result, false);
}

export async function translateAnimeSynopsisWithGemini(
  token: string | null | undefined,
  payload: {
    animeId?: number;
    title?: string | null;
    nativeTitle?: string | null;
    description: string;
    genres?: string[];
    model?: string;
  },
  options?: { signal?: AbortSignal }
): Promise<TranslateSynopsisResponse> {
  const metaRes = await translateAnimeMetadataWithGemini(
    token,
    {
      animeId: payload.animeId,
      title: payload.title,
      nativeTitle: payload.nativeTitle,
      description: payload.description,
      genres: payload.genres,
      target: 'synopsis',
      model: payload.model,
    },
    options
  );

  if (!metaRes.arabicSynopsis) {
    throw new Error('لم تُعد خدمة الترجمة نصًا عربيًا صالحًا للنبذة. يرجى إعادة المحاولة.');
  }

  return {
    arabicSynopsis: metaRes.arabicSynopsis,
    arabicTitle: metaRes.arabicTitle,
    model: metaRes.model,
    sourceDescription: metaRes.sourceDescription ?? payload.description,
  };
}

