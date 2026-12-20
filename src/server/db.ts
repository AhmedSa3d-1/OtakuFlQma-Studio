import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ActivityLogEntry,
  AdminRole,
  AdminSettings,
  AdminUserProfile,
  AnimeCategory,
  AnimeItem,
  AnimeOverride,
  ContentReviewStatus,
  DatePrecision,
  ExternalLinkItem,
  SeasonLifecycleStatus,
  SeasonMetaRecord,
  SeasonName,
  SiteConfigSettings,
  SiteContentData,
  WeekdayKey,
} from '../types/anime';
import { buildAvailableSeasons, formatSeasonOption, parseSeasonKey } from '../utils/season';
import {
  sanitizeExternalLinkUrl,
  sanitizeLinkOrRelativeUrl,
  sanitizeMediaUrl,
} from '../utils/urlSanitize';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'otakuflqma.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS admin_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    active_season TEXT NOT NULL DEFAULT 'WINTER_2027',
    next_season TEXT NOT NULL DEFAULT 'SPRING_2027',
    custom_logo_url TEXT,
    admin_passcode_hash TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS seasons_cache (
    season_key TEXT PRIMARY KEY,
    data_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS mal_cache (
    cache_key TEXT PRIMARY KEY,
    data_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS anime_overrides (
    season_key TEXT NOT NULL,
    anime_id INTEGER NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    arabic_title TEXT,
    arabic_synopsis TEXT,
    broadcast_override TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (season_key, anime_id)
  );

  CREATE TABLE IF NOT EXISTS anime_records (
    season_key TEXT NOT NULL,
    anime_id INTEGER NOT NULL,
    title_romaji TEXT,
    title_english TEXT,
    title_native TEXT,
    arabic_title TEXT,
    arabic_synopsis TEXT,
    description TEXT,
    cover_image TEXT,
    banner_image TEXT,
    format TEXT,
    category TEXT,
    genres_json TEXT,
    studios_json TEXT,
    start_year INTEGER,
    start_month INTEGER,
    start_day INTEGER,
    date_precision TEXT,
    weekday TEXT,
    episodes INTEGER,
    episodes_estimated INTEGER,
    source_material TEXT,
    production_status TEXT,
    popularity INTEGER,
    score REAL,
    official_site_url TEXT,
    external_links_json TEXT,
    broadcast_override TEXT,
    hidden INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    review_status TEXT NOT NULL DEFAULT 'published',
    data_source TEXT NOT NULL DEFAULT 'anilist',
    last_verified_at TEXT,
    is_custom INTEGER NOT NULL DEFAULT 0,
    is_deleted INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (season_key, anime_id)
  );

  CREATE TABLE IF NOT EXISTS seasons_meta (
    season_key TEXT PRIMARY KEY,
    season_name TEXT NOT NULL,
    year INTEGER NOT NULL,
    label_ar TEXT NOT NULL,
    label_en TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'upcoming',
    voting_open INTEGER NOT NULL DEFAULT 1,
    voting_start_at TEXT,
    voting_end_at TEXT,
    is_archived INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS site_cms_store (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'editor',
    passcode_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_username TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    summary TEXT NOT NULL,
    details_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_activity_logs_created
    ON activity_logs (created_at DESC);

  CREATE TABLE IF NOT EXISTS notification_states (
    notification_key TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS community_participants (
    participant_id TEXT NOT NULL,
    season_key TEXT NOT NULL,
    last_synced_at TEXT NOT NULL,
    PRIMARY KEY (participant_id, season_key)
  );

  CREATE TABLE IF NOT EXISTS community_picks (
    participant_id TEXT NOT NULL,
    season_key TEXT NOT NULL,
    anime_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (participant_id, season_key, anime_id)
  );

  CREATE INDEX IF NOT EXISTS idx_community_picks_season
    ON community_picks (season_key, anime_id);
`);

const settingsCols = db.prepare('PRAGMA table_info(admin_settings)').all() as Array<{ name: string }>;
if (!settingsCols.some((c) => c.name === 'customized')) {
  db.exec('ALTER TABLE admin_settings ADD COLUMN customized INTEGER NOT NULL DEFAULT 0');
}

const animeRecordCols = db.prepare('PRAGMA table_info(anime_records)').all() as Array<{ name: string }>;
if (!animeRecordCols.some((c) => c.name === 'cleared_fields_json')) {
  db.exec('ALTER TABLE anime_records ADD COLUMN cleared_fields_json TEXT');
}

const seasonsMetaCols = db.prepare('PRAGMA table_info(seasons_meta)').all() as Array<{ name: string }>;
if (!seasonsMetaCols.some((c) => c.name === 'sort_order')) {
  db.exec('ALTER TABLE seasons_meta ADD COLUMN sort_order INTEGER');
}
if (!seasonsMetaCols.some((c) => c.name === 'is_hidden')) {
  db.exec('ALTER TABLE seasons_meta ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0');
}

const existingSettings = db.prepare('SELECT id FROM admin_settings WHERE id = 1').get();
if (!existingSettings) {
  db.prepare(
    `INSERT INTO admin_settings (id, active_season, next_season, custom_logo_url, admin_passcode_hash, updated_at, customized)
     VALUES (1, 'WINTER_2027', 'SPRING_2027', NULL, NULL, ?, 0)`
  ).run(new Date().toISOString());
}

// Ensure default seasons exist in seasons_meta
{
  const existingSeasonCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM seasons_meta').get() as { cnt: number }
  ).cnt;
  if (existingSeasonCount === 0) {
    const defaults = buildAvailableSeasons(2027, 3);
    const now = new Date().toISOString();
    const insertSeason = db.prepare(
      `INSERT OR IGNORE INTO seasons_meta
       (season_key, season_name, year, label_ar, label_en, status, voting_open, is_archived, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    );
    for (const s of defaults) {
      const status: SeasonLifecycleStatus = s.key === 'WINTER_2027' ? 'active' : 'upcoming';
      insertSeason.run(s.key, s.season, s.year, s.labelAr, s.labelEn, status, 1, now);
    }
  }
}

export const DEFAULT_SITE_CONTENT: SiteContentData = {
  heroTag: 'الموسم القادم',
  heroTitle: 'إيه الأنميات اللي مستنيها الموسم الجاي؟',
  heroSubtitle:
    'اكتشف أنميات الموسم الجديد، اختار الأعمال اللي ناوي تتابعها، وشارك قائمتك مع أصحابك!',
  heroPrimaryCta: 'ابدأ اختيار أنمياتك',
  heroSecondaryCta: 'شاهد ترتيب الجمهور',
  aboutBadge: 'عن التجربة',
  aboutTitle: 'اختار أنمياتك.. وشارك حماسك للموسم الجديد!',
  aboutDescription:
    'منصة OtakuFlQma (أوتاكو في القمة) صُممت لتكون مساحة اجتماعية تفاعلية تجمع عشاق الأنمي قبل انطلاق كل موسم جديد، بعيدًا عن قوائم المشاهدة المعقدة أو إجبارك على إنشاء حساب.',
  aboutPillars: [
    {
      index: '01',
      title: 'استعراض منظم وموثوق',
      description:
        'بيانات رسمية محدثة مباشرة من AniList مع تمييز واضح بين مواعيد العرض المؤكدة والتقديرية دون أي تواريخ مختلقة.',
    },
    {
      index: '02',
      title: 'صورة ستوري جاهزة للنشر',
      description:
        'صمّم بطاقة 1080×1920 تضم بوسترات أعمالك المنتظرة بتوزيع تلقائي يحافظ على وضوح الشخصيات والأسماء.',
    },
    {
      index: '03',
      title: 'تصويت مجهول وشفاف',
      description:
        'اختياراتك تساهم تلقائيًا في إحصائيات جمهور أوتاكو في القمة باستخدام معرف عشوائي دون أي حساب أو بيانات شخصية.',
    },
  ],
  privacyTitle: 'سياسة الخصوصية – OtakuFlQma',
  privacyBody:
    'نحن نحترم خصوصيتك بالكامل. التصويت وبناء قائمة الانتظار في OtakuFlQma يتم بشكل مجهول تمامًا دون طلب تسجيل دخول أو بريد إلكتروني أو أسماء شخصية. نستخدم معرفًا عشوائيًا محليًا لحفظ اختياراتك في متصفحك ومزامنة الإحصائيات المجمعة فقط.',
  termsTitle: 'شروط الاستخدام – OtakuFlQma',
  termsBody:
    'تُعرض بيانات الأنمي ومواعيد العرض لأغراض إعلامية ومجتمعية اعتمادًا على المصادر الرسمية (مثل AniList) والتحديثات الإدارية المعتمدة. يحق لإدارة المنصة تحديث أو تصحيح البيانات أو إغلاق التصويت الموسمي عند انتهاء فترة الاستفتاء.',
  faqTitle: 'الأسئلة الشائعة',
  faqItems: [
    {
      q: 'هل أحتاج إلى إنشاء حساب لاختيار أنمياتي أو التصويت؟',
      a: 'لا، جميع الميزات متاحة مجانًا وبشكل فوري ومجهول دون أي تسجيل دخول.',
    },
    {
      q: 'كيف تُحتسب نتائج ترتيب جمهور أوتاكو في القمة؟',
      a: 'بمجرد إضافتك أو إزالتك لأي أنمي في قائمتك، يتحدث الترتيب المجتمعي مباشرة بأرقام حقيقية ومجمعة.',
    },
    {
      q: 'كيف يمكنني نشر قائمتي كصورة ستوري؟',
      a: 'انتقل إلى صفحة "قائمتي" واضغط على إنشاء بطاقة الستوري لتحميل صورة عالية الدقة جاهزة للنشر.',
    },
  ],
  announcementEnabled: false,
  announcementText: 'استفتاء موسم شتاء 2027 مفتوح الآن — شاركنا اختياراتك!',
  announcementType: 'info',
  announcementLink: '',
  footerBrandTitle: 'OtakuFlQma – أوتاكو في القمة',
  footerTagline: 'اختار أنمياتك.. وشارك حماسك للموسم الجديد! · @OtakuFlQma',
  footerCopyright: '© 2027 OtakuFlQma. جميع الحقوق محفوظة.',
  socialLinks: [
    { platform: 'Facebook', label: 'فيسبوك', url: 'https://facebook.com' },
    { platform: 'Instagram', label: 'إنستغرام', url: 'https://instagram.com' },
    { platform: 'Threads', label: 'ثريدز', url: 'https://threads.net' },
  ],
  updatedAt: new Date().toISOString(),
};

export const DEFAULT_SITE_CONFIG: SiteConfigSettings = {
  siteName: 'OtakuFlQma – أنمياتي المنتظرة',
  siteDescription:
    'اكتشف أنميات الموسم القادم، أنشئ قائمتك الخاصة، وشارك اختياراتك مع جمهور أوتاكو في القمة.',
  faviconUrl: null,
  defaultTheme: 'dark',
  defaultLanguage: 'ar',
  showEstimatedDates: true,
  communityVotingDefaultOpen: true,
  privacyAnonymousNotice:
    'المشاركة مجهولة تمامًا بدون تسجيل دخول ولا يتم جمع أو عرض أي بيانات شخصية للمشاركين.',
  seoTitle: 'OtakuFlQma – Anime Wishlist | أنمياتي المنتظرة',
  seoDescription: 'دليل أنميات الموسم التفاعلي واستفتاء جمهور أوتاكو في القمة.',
  notifyUpcomingDays: 45,
  notifyIncompleteArabic: true,
  updatedAt: new Date().toISOString(),
};

export function getAdminSettings(): AdminSettings & { customized?: boolean } {
  const row = db
    .prepare(
      'SELECT active_season, next_season, custom_logo_url, updated_at, customized FROM admin_settings WHERE id = 1'
    )
    .get() as {
    active_season: string;
    next_season: string;
    custom_logo_url: string | null;
    updated_at: string;
    customized: number;
  };
  return {
    activeSeason: row.active_season,
    nextSeason: row.next_season,
    customLogoUrl: row.custom_logo_url,
    updatedAt: row.updated_at,
    customized: Boolean(row.customized),
  };
}

export function updateAdminSettings(params: {
  activeSeason?: string;
  nextSeason?: string;
  customLogoUrl?: string | null;
}): AdminSettings {
  const current = getAdminSettings();
  const nextActive = params.activeSeason ?? current.activeSeason;
  const nextNext = params.nextSeason ?? current.nextSeason;
  const nextLogo =
    params.customLogoUrl === undefined ? current.customLogoUrl : params.customLogoUrl;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE admin_settings
     SET active_season = ?, next_season = ?, custom_logo_url = ?, updated_at = ?, customized = 1
     WHERE id = 1`
  ).run(nextActive, nextNext, nextLogo, now);

  return getAdminSettings();
}

export function getStoredPasscodeHash(): string | null {
  const row = db
    .prepare('SELECT admin_passcode_hash FROM admin_settings WHERE id = 1')
    .get() as { admin_passcode_hash: string | null } | undefined;
  return row?.admin_passcode_hash ?? null;
}

export function saveAdminPasscodeHash(hash: string): void {
  db.prepare('UPDATE admin_settings SET admin_passcode_hash = ?, updated_at = ? WHERE id = 1').run(
    hash,
    new Date().toISOString()
  );
}

export function getSeasonCache(seasonKey: string): { dataJson: string; fetchedAt: string } | null {
  const row = db
    .prepare('SELECT data_json, fetched_at FROM seasons_cache WHERE season_key = ?')
    .get(seasonKey) as { data_json: string; fetched_at: string } | undefined;
  if (!row) return null;
  return { dataJson: row.data_json, fetchedAt: row.fetched_at };
}

export function saveSeasonCache(seasonKey: string, dataJson: string, fetchedAt: string): void {
  db.prepare(
    `INSERT INTO seasons_cache (season_key, data_json, fetched_at)
     VALUES (?, ?, ?)
     ON CONFLICT(season_key) DO UPDATE SET data_json = excluded.data_json, fetched_at = excluded.fetched_at`
  ).run(seasonKey, dataJson, fetchedAt);
}

export function getMalCache(cacheKey: string): { dataJson: string; fetchedAt: string } | null {
  const row = db
    .prepare('SELECT data_json, fetched_at FROM mal_cache WHERE cache_key = ?')
    .get(cacheKey) as { data_json: string; fetched_at: string } | undefined;
  if (!row) return null;
  return { dataJson: row.data_json, fetchedAt: row.fetched_at };
}

export function saveMalCache(cacheKey: string, dataJson: string, fetchedAt: string): void {
  db.prepare(
    `INSERT INTO mal_cache (cache_key, data_json, fetched_at)
     VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET data_json = excluded.data_json, fetched_at = excluded.fetched_at`
  ).run(cacheKey, dataJson, fetchedAt);
}

export function getOverridesForSeason(seasonKey: string): Map<number, AnimeOverride> {
  const rows = db
    .prepare(
      `SELECT season_key, anime_id, hidden, pinned, arabic_title, arabic_synopsis, broadcast_override, updated_at
       FROM anime_overrides
       WHERE season_key = ?`
    )
    .all(seasonKey) as Array<{
    season_key: string;
    anime_id: number;
    hidden: number;
    pinned: number;
    arabic_title: string | null;
    arabic_synopsis: string | null;
    broadcast_override: string | null;
    updated_at: string;
  }>;

  const map = new Map<number, AnimeOverride>();
  for (const r of rows) {
    map.set(r.anime_id, {
      seasonKey: r.season_key,
      animeId: r.anime_id,
      hidden: Boolean(r.hidden),
      pinned: Boolean(r.pinned),
      arabicTitle: r.arabic_title ?? undefined,
      arabicSynopsis: r.arabic_synopsis ?? undefined,
      broadcastOverride: r.broadcast_override ?? undefined,
      updatedAt: r.updated_at,
    });
  }
  return map;
}

export function upsertAnimeOverride(input: {
  seasonKey: string;
  animeId: number;
  hidden?: boolean;
  pinned?: boolean;
  arabicTitle?: string | null;
  arabicSynopsis?: string | null;
  broadcastOverride?: string | null;
}): AnimeOverride {
  const existing = getOverridesForSeason(input.seasonKey).get(input.animeId);
  const hidden = input.hidden !== undefined ? (input.hidden ? 1 : 0) : existing?.hidden ? 1 : 0;
  const pinned = input.pinned !== undefined ? (input.pinned ? 1 : 0) : existing?.pinned ? 1 : 0;
  const arabicTitle =
    input.arabicTitle !== undefined ? input.arabicTitle : (existing?.arabicTitle ?? null);
  const arabicSynopsis =
    input.arabicSynopsis !== undefined
      ? input.arabicSynopsis
      : (existing?.arabicSynopsis ?? null);
  const broadcastOverride =
    input.broadcastOverride !== undefined
      ? input.broadcastOverride
      : (existing?.broadcastOverride ?? null);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO anime_overrides (season_key, anime_id, hidden, pinned, arabic_title, arabic_synopsis, broadcast_override, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(season_key, anime_id) DO UPDATE SET
       hidden = excluded.hidden,
       pinned = excluded.pinned,
       arabic_title = excluded.arabic_title,
       arabic_synopsis = excluded.arabic_synopsis,
       broadcast_override = excluded.broadcast_override,
       updated_at = excluded.updated_at`
  ).run(
    input.seasonKey,
    input.animeId,
    hidden,
    pinned,
    arabicTitle,
    arabicSynopsis,
    broadcastOverride,
    now
  );

  return {
    seasonKey: input.seasonKey,
    animeId: input.animeId,
    hidden: Boolean(hidden),
    pinned: Boolean(pinned),
    arabicTitle: arabicTitle ?? undefined,
    arabicSynopsis: arabicSynopsis ?? undefined,
    broadcastOverride: broadcastOverride ?? undefined,
    updatedAt: now,
  };
}

export function deleteAnimeOverride(seasonKey: string, animeId: number): void {
  db.prepare('DELETE FROM anime_overrides WHERE season_key = ? AND anime_id = ?').run(
    seasonKey,
    animeId
  );
  db.prepare('DELETE FROM anime_records WHERE season_key = ? AND anime_id = ?').run(
    seasonKey,
    animeId
  );
}

// =========================================================================
// Full CMS Anime Records (Custom + Edited + Review Workflow + Deletion)
// =========================================================================

export interface StoredAnimeRecordRow {
  season_key: string;
  anime_id: number;
  title_romaji: string | null;
  title_english: string | null;
  title_native: string | null;
  arabic_title: string | null;
  arabic_synopsis: string | null;
  description: string | null;
  cover_image: string | null;
  banner_image: string | null;
  format: string | null;
  category: string | null;
  genres_json: string | null;
  studios_json: string | null;
  start_year: number | null;
  start_month: number | null;
  start_day: number | null;
  date_precision: string | null;
  weekday: string | null;
  episodes: number | null;
  episodes_estimated: number | null;
  source_material: string | null;
  production_status: string | null;
  popularity: number | null;
  score: number | null;
  official_site_url: string | null;
  external_links_json: string | null;
  broadcast_override: string | null;
  hidden: number;
  pinned: number;
  review_status: string;
  data_source: string;
  last_verified_at: string | null;
  is_custom: number;
  is_deleted: number;
  cleared_fields_json: string | null;
  updated_at: string;
}

export function getAnimeRecordsForSeason(seasonKey: string): Map<number, StoredAnimeRecordRow> {
  const rows = db
    .prepare('SELECT * FROM anime_records WHERE season_key = ?')
    .all(seasonKey) as unknown as StoredAnimeRecordRow[];
  const map = new Map<number, StoredAnimeRecordRow>();
  for (const row of rows) {
    map.set(row.anime_id, row);
  }
  return map;
}

export function storedRowToAnimeItem(
  row: StoredAnimeRecordRow,
  season: SeasonName,
  year: number
): AnimeItem {
  let genres: string[] = [];
  let studios: string[] = [];
  let externalLinks: ExternalLinkItem[] = [];
  try {
    if (row.genres_json) genres = JSON.parse(row.genres_json);
  } catch {
    genres = [];
  }
  try {
    if (row.studios_json) studios = JSON.parse(row.studios_json);
  } catch {
    studios = [];
  }
  try {
    if (row.external_links_json) externalLinks = JSON.parse(row.external_links_json);
  } catch {
    externalLinks = [];
  }

  return {
    id: row.anime_id,
    title: {
      romaji: row.title_romaji || row.title_english || 'Untitled Anime',
      english: row.title_english ?? null,
      native: row.title_native ?? null,
    },
    arabicTitle: row.arabic_title ?? null,
    arabicSynopsis: row.arabic_synopsis ?? null,
    description: row.description ?? null,
    format: row.format ?? 'TV',
    category: (row.category as AnimeCategory) || 'new',
    genres,
    studios,
    startDate: {
      year: row.start_year ?? null,
      month: row.start_month ?? null,
      day: row.start_day ?? null,
    },
    datePrecision: (row.date_precision as DatePrecision) || 'tba',
    weekday: (row.weekday as WeekdayKey) || 'tba',
    episodes: row.episodes ?? null,
    episodesEstimated: row.episodes_estimated === null ? true : Boolean(row.episodes_estimated),
    season,
    seasonYear: year,
    status: row.production_status ?? null,
    coverImage: row.cover_image ?? null,
    bannerImage: row.banner_image ?? null,
    popularity: row.popularity ?? 1000,
    nextAiringAt: null,
    hidden: Boolean(row.hidden),
    pinned: Boolean(row.pinned),
    broadcastOverride: row.broadcast_override ?? null,
    sourceMaterial: row.source_material ?? null,
    productionStatus: row.production_status ?? null,
    officialSiteUrl: row.official_site_url ?? null,
    externalLinks,
    score: row.score ?? null,
    reviewStatus: (row.review_status as ContentReviewStatus) || 'published',
    dataSource: (row.data_source as 'anilist' | 'manual' | 'imported') || 'manual',
    lastVerifiedAt: row.last_verified_at ?? null,
    isCustom: Boolean(row.is_custom),
    updatedAt: row.updated_at,
  };
}

export function allocateNextCustomAnimeId(): number {
  const row = db
    .prepare('SELECT MAX(anime_id) AS max_id FROM anime_records WHERE anime_id >= 9000000')
    .get() as { max_id: number | null };
  return Math.max(9000001, (row?.max_id ?? 9000000) + 1);
}

export function upsertAnimeRecord(input: {
  seasonKey: string;
  animeId: number;
  titleRomaji?: string | null;
  titleEnglish?: string | null;
  titleNative?: string | null;
  arabicTitle?: string | null;
  arabicSynopsis?: string | null;
  description?: string | null;
  coverImage?: string | null;
  bannerImage?: string | null;
  format?: string | null;
  category?: AnimeCategory | null;
  genres?: string[];
  studios?: string[];
  startDate?: { year: number | null; month: number | null; day: number | null };
  datePrecision?: DatePrecision;
  weekday?: WeekdayKey;
  episodes?: number | null;
  episodesEstimated?: boolean;
  sourceMaterial?: string | null;
  productionStatus?: string | null;
  popularity?: number;
  score?: number | null;
  officialSiteUrl?: string | null;
  externalLinks?: ExternalLinkItem[];
  broadcastOverride?: string | null;
  hidden?: boolean;
  pinned?: boolean;
  reviewStatus?: ContentReviewStatus;
  dataSource?: 'anilist' | 'manual' | 'imported';
  lastVerifiedAt?: string | null;
  isCustom?: boolean;
  isDeleted?: boolean;
  clearedFields?: string[];
}): StoredAnimeRecordRow {
  const existing = getAnimeRecordsForSeason(input.seasonKey).get(input.animeId);
  const now = new Date().toISOString();

  const row: StoredAnimeRecordRow = {
    season_key: input.seasonKey,
    anime_id: input.animeId,
    title_romaji:
      input.titleRomaji !== undefined ? input.titleRomaji : (existing?.title_romaji ?? null),
    title_english:
      input.titleEnglish !== undefined ? input.titleEnglish : (existing?.title_english ?? null),
    title_native:
      input.titleNative !== undefined ? input.titleNative : (existing?.title_native ?? null),
    arabic_title:
      input.arabicTitle !== undefined ? input.arabicTitle : (existing?.arabic_title ?? null),
    arabic_synopsis:
      input.arabicSynopsis !== undefined
        ? input.arabicSynopsis
        : (existing?.arabic_synopsis ?? null),
    description:
      input.description !== undefined ? input.description : (existing?.description ?? null),
    cover_image:
      input.coverImage !== undefined ? input.coverImage : (existing?.cover_image ?? null),
    banner_image:
      input.bannerImage !== undefined ? input.bannerImage : (existing?.banner_image ?? null),
    format: input.format !== undefined ? input.format : (existing?.format ?? null),
    category: input.category !== undefined ? input.category : (existing?.category ?? null),
    genres_json:
      input.genres !== undefined ? JSON.stringify(input.genres) : (existing?.genres_json ?? null),
    studios_json:
      input.studios !== undefined
        ? JSON.stringify(input.studios)
        : (existing?.studios_json ?? null),
    start_year:
      input.startDate !== undefined ? input.startDate.year : (existing?.start_year ?? null),
    start_month:
      input.startDate !== undefined ? input.startDate.month : (existing?.start_month ?? null),
    start_day:
      input.startDate !== undefined ? input.startDate.day : (existing?.start_day ?? null),
    date_precision:
      input.datePrecision !== undefined ? input.datePrecision : (existing?.date_precision ?? null),
    weekday: input.weekday !== undefined ? input.weekday : (existing?.weekday ?? null),
    episodes: input.episodes !== undefined ? input.episodes : (existing?.episodes ?? null),
    episodes_estimated:
      input.episodesEstimated !== undefined
        ? input.episodesEstimated
          ? 1
          : 0
        : (existing?.episodes_estimated ?? null),
    source_material:
      input.sourceMaterial !== undefined
        ? input.sourceMaterial
        : (existing?.source_material ?? null),
    production_status:
      input.productionStatus !== undefined
        ? input.productionStatus
        : (existing?.production_status ?? null),
    popularity:
      input.popularity !== undefined ? input.popularity : (existing?.popularity ?? null),
    score: input.score !== undefined ? input.score : (existing?.score ?? null),
    official_site_url:
      input.officialSiteUrl !== undefined
        ? input.officialSiteUrl
        : (existing?.official_site_url ?? null),
    external_links_json:
      input.externalLinks !== undefined
        ? JSON.stringify(input.externalLinks)
        : (existing?.external_links_json ?? null),
    broadcast_override:
      input.broadcastOverride !== undefined
        ? input.broadcastOverride
        : (existing?.broadcast_override ?? null),
    hidden: input.hidden !== undefined ? (input.hidden ? 1 : 0) : (existing?.hidden ?? 0),
    pinned: input.pinned !== undefined ? (input.pinned ? 1 : 0) : (existing?.pinned ?? 0),
    review_status:
      input.reviewStatus !== undefined
        ? input.reviewStatus
        : (existing?.review_status ?? 'published'),
    data_source:
      input.dataSource !== undefined ? input.dataSource : (existing?.data_source ?? 'anilist'),
    last_verified_at:
      input.lastVerifiedAt !== undefined
        ? input.lastVerifiedAt
        : (existing?.last_verified_at ?? now),
    is_custom:
      input.isCustom !== undefined ? (input.isCustom ? 1 : 0) : (existing?.is_custom ?? 0),
    is_deleted:
      input.isDeleted !== undefined ? (input.isDeleted ? 1 : 0) : (existing?.is_deleted ?? 0),
    cleared_fields_json: (() => {
      const baseCleared = (() => {
        if (input.clearedFields !== undefined) return input.clearedFields;
        if (!existing?.cleared_fields_json) return [] as string[];
        try {
          const parsed = JSON.parse(existing.cleared_fields_json);
          return Array.isArray(parsed)
            ? parsed.filter((v): v is string => typeof v === 'string')
            : [];
        } catch {
          return [] as string[];
        }
      })();

      if (baseCleared.length === 0) return null;

      const blockedRemovals = new Set<string>();
      if (input.titleEnglish !== undefined && input.titleEnglish !== null) blockedRemovals.add('titleEnglish');
      if (input.titleNative !== undefined && input.titleNative !== null) blockedRemovals.add('titleNative');
      if (input.arabicTitle !== undefined && input.arabicTitle !== null) blockedRemovals.add('arabicTitle');
      if (input.arabicSynopsis !== undefined && input.arabicSynopsis !== null) blockedRemovals.add('arabicSynopsis');
      if (input.description !== undefined && input.description !== null) blockedRemovals.add('description');
      if (input.coverImage !== undefined && input.coverImage !== null) blockedRemovals.add('coverImage');
      if (input.bannerImage !== undefined && input.bannerImage !== null) blockedRemovals.add('bannerImage');
      if (input.episodes !== undefined && input.episodes !== null) blockedRemovals.add('episodes');
      if (input.score !== undefined && input.score !== null) blockedRemovals.add('score');
      if (input.officialSiteUrl !== undefined && input.officialSiteUrl !== null) blockedRemovals.add('officialSiteUrl');
      if (input.broadcastOverride !== undefined && input.broadcastOverride !== null) blockedRemovals.add('broadcastOverride');

      const finalCleared = Array.from(
        new Set(baseCleared.filter((f) => !blockedRemovals.has(f)))
      );
      return finalCleared.length > 0 ? JSON.stringify(finalCleared) : null;
    })(),
    updated_at: now,
  };

  db.prepare(
    `INSERT INTO anime_records (
      season_key, anime_id, title_romaji, title_english, title_native,
      arabic_title, arabic_synopsis, description, cover_image, banner_image,
      format, category, genres_json, studios_json,
      start_year, start_month, start_day, date_precision, weekday,
      episodes, episodes_estimated, source_material, production_status,
      popularity, score, official_site_url, external_links_json, broadcast_override,
      hidden, pinned, review_status, data_source, last_verified_at,
      is_custom, is_deleted, cleared_fields_json, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?
    )
    ON CONFLICT(season_key, anime_id) DO UPDATE SET
      title_romaji = excluded.title_romaji,
      title_english = excluded.title_english,
      title_native = excluded.title_native,
      arabic_title = excluded.arabic_title,
      arabic_synopsis = excluded.arabic_synopsis,
      description = excluded.description,
      cover_image = excluded.cover_image,
      banner_image = excluded.banner_image,
      format = excluded.format,
      category = excluded.category,
      genres_json = excluded.genres_json,
      studios_json = excluded.studios_json,
      start_year = excluded.start_year,
      start_month = excluded.start_month,
      start_day = excluded.start_day,
      date_precision = excluded.date_precision,
      weekday = excluded.weekday,
      episodes = excluded.episodes,
      episodes_estimated = excluded.episodes_estimated,
      source_material = excluded.source_material,
      production_status = excluded.production_status,
      popularity = excluded.popularity,
      score = excluded.score,
      official_site_url = excluded.official_site_url,
      external_links_json = excluded.external_links_json,
      broadcast_override = excluded.broadcast_override,
      hidden = excluded.hidden,
      pinned = excluded.pinned,
      review_status = excluded.review_status,
      data_source = excluded.data_source,
      last_verified_at = excluded.last_verified_at,
      is_custom = excluded.is_custom,
      is_deleted = excluded.is_deleted,
      cleared_fields_json = excluded.cleared_fields_json,
      updated_at = excluded.updated_at`
  ).run(
    row.season_key,
    row.anime_id,
    row.title_romaji,
    row.title_english,
    row.title_native,
    row.arabic_title,
    row.arabic_synopsis,
    row.description,
    row.cover_image,
    row.banner_image,
    row.format,
    row.category,
    row.genres_json,
    row.studios_json,
    row.start_year,
    row.start_month,
    row.start_day,
    row.date_precision,
    row.weekday,
    row.episodes,
    row.episodes_estimated,
    row.source_material,
    row.production_status,
    row.popularity,
    row.score,
    row.official_site_url,
    row.external_links_json,
    row.broadcast_override,
    row.hidden,
    row.pinned,
    row.review_status,
    row.data_source,
    row.last_verified_at,
    row.is_custom,
    row.is_deleted,
    row.cleared_fields_json,
    row.updated_at
  );

  // Sync core flags to legacy anime_overrides for compatibility
  upsertAnimeOverride({
    seasonKey: input.seasonKey,
    animeId: input.animeId,
    hidden: Boolean(row.hidden),
    pinned: Boolean(row.pinned),
    arabicTitle: row.arabic_title,
    arabicSynopsis: row.arabic_synopsis,
    broadcastOverride: row.broadcast_override,
  });

  return row;
}

export function markAnimeDeleted(seasonKey: string, animeId: number): void {
  upsertAnimeRecord({
    seasonKey,
    animeId,
    hidden: true,
    isDeleted: true,
    reviewStatus: 'archived',
  });
}

export function clearSeasonAnimeData(seasonKey: string): {
  deletedRecords: number;
  deletedOverrides: number;
} {
  const { season, year } = parseSeasonKey(seasonKey);
  const normalizedKey = `${season}_${year}`;
  const delRecords = db.prepare('DELETE FROM anime_records WHERE season_key = ?').run(normalizedKey);
  const delOverrides = db.prepare('DELETE FROM anime_overrides WHERE season_key = ?').run(normalizedKey);
  saveSeasonCache(normalizedKey, '[]', new Date().toISOString());
  return {
    deletedRecords: Number(delRecords.changes || 0),
    deletedOverrides: Number(delOverrides.changes || 0),
  };
}

// =========================================================================
// Seasons Meta Management
// =========================================================================

export function listSeasonsMeta(): SeasonMetaRecord[] {
  const rows = db
    .prepare(
      `SELECT season_key, season_name, year, label_ar, label_en, status, voting_open, voting_start_at, voting_end_at, is_archived, is_hidden, sort_order, updated_at
       FROM seasons_meta
       ORDER BY COALESCE(sort_order, 9999) ASC, year ASC, CASE season_name WHEN 'WINTER' THEN 1 WHEN 'SPRING' THEN 2 WHEN 'SUMMER' THEN 3 WHEN 'FALL' THEN 4 ELSE 5 END ASC`
    )
    .all() as Array<{
    season_key: string;
    season_name: SeasonName;
    year: number;
    label_ar: string;
    label_en: string;
    status: SeasonLifecycleStatus;
    voting_open: number;
    voting_start_at: string | null;
    voting_end_at: string | null;
    is_archived: number;
    is_hidden: number;
    sort_order: number | null;
    updated_at: string;
  }>;

  return rows.map((r) => ({
    seasonKey: r.season_key,
    seasonName: r.season_name,
    year: r.year,
    labelAr: r.label_ar,
    labelEn: r.label_en,
    status: r.status,
    votingOpen: Boolean(r.voting_open),
    votingStartAt: r.voting_start_at,
    votingEndAt: r.voting_end_at,
    isArchived: Boolean(r.is_archived),
    isHidden: Boolean(r.is_hidden),
    sortOrder: typeof r.sort_order === 'number' ? r.sort_order : null,
    updatedAt: r.updated_at,
  }));
}

export function getSeasonMeta(seasonKey: string): SeasonMetaRecord | null {
  const parsed = parseSeasonKey(seasonKey);
  const normalized = `${parsed.season}_${parsed.year}`;
  const row = db
    .prepare(
      `SELECT season_key, season_name, year, label_ar, label_en, status, voting_open, voting_start_at, voting_end_at, is_archived, is_hidden, sort_order, updated_at
       FROM seasons_meta WHERE season_key = ?`
    )
    .get(normalized) as
    | {
        season_key: string;
        season_name: SeasonName;
        year: number;
        label_ar: string;
        label_en: string;
        status: SeasonLifecycleStatus;
        voting_open: number;
        voting_start_at: string | null;
        voting_end_at: string | null;
        is_archived: number;
        is_hidden: number;
        sort_order: number | null;
        updated_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    seasonKey: row.season_key,
    seasonName: row.season_name,
    year: row.year,
    labelAr: row.label_ar,
    labelEn: row.label_en,
    status: row.status,
    votingOpen: Boolean(row.voting_open),
    votingStartAt: row.voting_start_at,
    votingEndAt: row.voting_end_at,
    isArchived: Boolean(row.is_archived),
    isHidden: Boolean(row.is_hidden),
    sortOrder: typeof row.sort_order === 'number' ? row.sort_order : null,
    updatedAt: row.updated_at,
  };
}

export function upsertSeasonMeta(input: {
  seasonKey: string;
  seasonName?: SeasonName;
  year?: number;
  labelAr?: string;
  labelEn?: string;
  status?: SeasonLifecycleStatus;
  votingOpen?: boolean;
  votingStartAt?: string | null;
  votingEndAt?: string | null;
  isArchived?: boolean;
  isHidden?: boolean;
  sortOrder?: number | null;
}): SeasonMetaRecord {
  const parsed = parseSeasonKey(input.seasonKey);
  const normalizedKey = `${parsed.season}_${parsed.year}`;
  const existing = getSeasonMeta(normalizedKey);
  const formatted = formatSeasonOption(
    input.seasonName ?? parsed.season,
    input.year ?? parsed.year
  );
  const now = new Date().toISOString();

  const status: SeasonLifecycleStatus =
    input.status ?? existing?.status ?? 'upcoming';
  const isArchived =
    input.isArchived !== undefined
      ? input.isArchived
      : status === 'archived'
        ? true
        : (existing?.isArchived ?? false);
  const isHidden =
    input.isHidden !== undefined
      ? Boolean(input.isHidden)
      : Boolean(existing?.isHidden ?? false);
  const votingOpen =
    input.votingOpen !== undefined ? input.votingOpen : (existing?.votingOpen ?? true);
  const votingStartAt =
    input.votingStartAt !== undefined
      ? input.votingStartAt
      : (existing?.votingStartAt ?? null);
  const votingEndAt =
    input.votingEndAt !== undefined
      ? input.votingEndAt
      : (existing?.votingEndAt ?? null);
  const sortOrder =
    input.sortOrder !== undefined
      ? input.sortOrder === null
        ? null
        : Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder))))
      : (existing?.sortOrder ?? null);

  db.prepare(
    `INSERT INTO seasons_meta
     (season_key, season_name, year, label_ar, label_en, status, voting_open, voting_start_at, voting_end_at, is_archived, is_hidden, sort_order, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(season_key) DO UPDATE SET
       season_name = excluded.season_name,
       year = excluded.year,
       label_ar = excluded.label_ar,
       label_en = excluded.label_en,
       status = excluded.status,
       voting_open = excluded.voting_open,
       voting_start_at = excluded.voting_start_at,
       voting_end_at = excluded.voting_end_at,
       is_archived = excluded.is_archived,
       is_hidden = excluded.is_hidden,
       sort_order = excluded.sort_order,
       updated_at = excluded.updated_at`
  ).run(
    normalizedKey,
    formatted.season,
    formatted.year,
    input.labelAr?.trim() || existing?.labelAr || formatted.labelAr,
    input.labelEn?.trim() || existing?.labelEn || formatted.labelEn,
    status,
    votingOpen ? 1 : 0,
    votingStartAt,
    votingEndAt,
    isArchived ? 1 : 0,
    isHidden ? 1 : 0,
    sortOrder,
    now
  );

  return getSeasonMeta(normalizedKey)!;
}

export function isSeasonVotingOpenNow(seasonKey: string): {
  open: boolean;
  reason?: string;
} {
  const meta = getSeasonMeta(seasonKey);
  if (!meta) return { open: true };
  if (meta.isArchived || meta.isHidden || !meta.votingOpen) {
    return { open: false, reason: 'تم إغلاق التصويت لهذا الموسم من قبل الإدارة.' };
  }
  const nowMs = Date.now();
  if (meta.votingStartAt) {
    const startMs = new Date(meta.votingStartAt).getTime();
    if (!Number.isNaN(startMs) && nowMs < startMs) {
      return { open: false, reason: 'لم تبدأ فترة التصويت لهذا الموسم بعد.' };
    }
  }
  if (meta.votingEndAt) {
    const endMs = new Date(meta.votingEndAt).getTime();
    if (!Number.isNaN(endMs) && nowMs > endMs) {
      return { open: false, reason: 'انتهت فترة التصويت المحددة لهذا الموسم.' };
    }
  }
  return { open: true };
}

// =========================================================================
// Site Content & Config Store
// =========================================================================

export function getSiteContent(): SiteContentData {
  const row = db
    .prepare("SELECT value_json FROM site_cms_store WHERE key = 'content'")
    .get() as { value_json: string } | undefined;
  if (!row) return DEFAULT_SITE_CONTENT;
  try {
    return { ...DEFAULT_SITE_CONTENT, ...(JSON.parse(row.value_json) as Partial<SiteContentData>) };
  } catch {
    return DEFAULT_SITE_CONTENT;
  }
}

export function saveSiteContent(patch: Partial<SiteContentData>): SiteContentData {
  const merged: SiteContentData = {
    ...getSiteContent(),
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO site_cms_store (key, value_json, updated_at)
     VALUES ('content', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(JSON.stringify(merged), merged.updatedAt);
  return merged;
}

export function getSiteConfig(): SiteConfigSettings {
  const row = db
    .prepare("SELECT value_json FROM site_cms_store WHERE key = 'config'")
    .get() as { value_json: string } | undefined;
  if (!row) return DEFAULT_SITE_CONFIG;
  try {
    return {
      ...DEFAULT_SITE_CONFIG,
      ...(JSON.parse(row.value_json) as Partial<SiteConfigSettings>),
    };
  } catch {
    return DEFAULT_SITE_CONFIG;
  }
}

export function saveSiteConfig(patch: Partial<SiteConfigSettings>): SiteConfigSettings {
  const merged: SiteConfigSettings = {
    ...getSiteConfig(),
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO site_cms_store (key, value_json, updated_at)
     VALUES ('config', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(JSON.stringify(merged), merged.updatedAt);
  return merged;
}

let cachedSessionSecret: string | null = null;

export function getOrCreatePersistentSessionSecret(): string {
  if (cachedSessionSecret) return cachedSessionSecret;
  const row = db
    .prepare("SELECT value_json FROM site_cms_store WHERE key = 'session_secret'")
    .get() as { value_json: string } | undefined;
  if (row?.value_json) {
    try {
      const parsed = JSON.parse(row.value_json) as { secret?: unknown };
      if (typeof parsed.secret === 'string' && parsed.secret.length >= 32) {
        cachedSessionSecret = parsed.secret;
        return cachedSessionSecret;
      }
    } catch {
      // Fall through to regenerate
    }
  }
  const secret = crypto.randomBytes(32).toString('hex');
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO site_cms_store (key, value_json, updated_at)
     VALUES ('session_secret', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(JSON.stringify({ secret }), now);
  cachedSessionSecret = secret;
  return secret;
}

// =========================================================================
// Admin Users & Roles (RBAC)
// =========================================================================

export interface StoredAdminUserRow {
  id: number;
  username: string;
  display_name: string;
  role: AdminRole;
  passcode_hash: string;
  is_active: number;
  created_at: string;
  last_login_at: string | null;
}

export function countAdminUsers(): number {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM admin_users').get() as { cnt: number };
  return row.cnt || 0;
}

export function listAdminUsers(): AdminUserProfile[] {
  const rows = db
    .prepare(
      'SELECT id, username, display_name, role, is_active, created_at, last_login_at FROM admin_users ORDER BY id ASC'
    )
    .all() as Array<Omit<StoredAdminUserRow, 'passcode_hash'>>;

  return rows.map((r) => ({
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    role: r.role,
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
    lastLoginAt: r.last_login_at,
  }));
}

export function getAdminUserByUsername(username: string): StoredAdminUserRow | null {
  const row = db
    .prepare('SELECT * FROM admin_users WHERE LOWER(username) = LOWER(?)')
    .get(username.trim()) as StoredAdminUserRow | undefined;
  return row ?? null;
}

export function getAdminUserById(id: number): StoredAdminUserRow | null {
  const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id) as
    | StoredAdminUserRow
    | undefined;
  return row ?? null;
}

export function createAdminUser(input: {
  username: string;
  displayName: string;
  role: AdminRole;
  passcodeHash: string;
}): AdminUserProfile {
  const now = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO admin_users (username, display_name, role, passcode_hash, is_active, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    )
    .run(input.username.trim().toLowerCase(), input.displayName.trim(), input.role, input.passcodeHash, now);

  const created = getAdminUserById(Number(res.lastInsertRowid))!;
  return {
    id: created.id,
    username: created.username,
    displayName: created.display_name,
    role: created.role,
    isActive: Boolean(created.is_active),
    createdAt: created.created_at,
    lastLoginAt: created.last_login_at,
  };
}

export function updateAdminUserRecord(
  id: number,
  patch: {
    displayName?: string;
    role?: AdminRole;
    isActive?: boolean;
    passcodeHash?: string;
    lastLoginAt?: string;
  }
): AdminUserProfile | null {
  const existing = getAdminUserById(id);
  if (!existing) return null;

  db.prepare(
    `UPDATE admin_users
     SET display_name = ?, role = ?, is_active = ?, passcode_hash = ?, last_login_at = ?
     WHERE id = ?`
  ).run(
    patch.displayName ?? existing.display_name,
    patch.role ?? existing.role,
    patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.is_active,
    patch.passcodeHash ?? existing.passcode_hash,
    patch.lastLoginAt ?? existing.last_login_at,
    id
  );

  const updated = getAdminUserById(id)!;
  return {
    id: updated.id,
    username: updated.username,
    displayName: updated.display_name,
    role: updated.role,
    isActive: Boolean(updated.is_active),
    createdAt: updated.created_at,
    lastLoginAt: updated.last_login_at,
  };
}

export function deleteAdminUserById(id: number): void {
  db.prepare('DELETE FROM admin_users WHERE id = ?').run(id);
}

// =========================================================================
// Activity Logs & Notification States
// =========================================================================

export function recordActivityLog(entry: {
  actorUsername: string;
  actorRole: string;
  actionType: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  details?: unknown;
}): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO activity_logs
     (actor_username, actor_role, action_type, entity_type, entity_id, summary, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.actorUsername,
    entry.actorRole,
    entry.actionType,
    entry.entityType,
    entry.entityId ?? null,
    entry.summary,
    entry.details !== undefined ? JSON.stringify(entry.details) : null,
    now
  );
}

export function queryActivityLogs(options?: {
  actionType?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): { items: ActivityLogEntry[]; total: number } {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (options?.actionType && options.actionType !== 'all') {
    conditions.push('action_type = ?');
    params.push(options.actionType);
  }
  if (options?.search && options.search.trim().length > 0) {
    conditions.push('(summary LIKE ? OR actor_username LIKE ? OR entity_id LIKE ?)');
    const q = `%${options.search.trim()}%`;
    params.push(q, q, q);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);

  const countRow = db
    .prepare(`SELECT COUNT(*) AS total FROM activity_logs ${whereClause}`)
    .get(...params) as { total: number };

  const rows = db
    .prepare(
      `SELECT id, actor_username, actor_role, action_type, entity_type, entity_id, summary, details_json, created_at
       FROM activity_logs ${whereClause}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as Array<{
    id: number;
    actor_username: string;
    actor_role: string;
    action_type: string;
    entity_type: string;
    entity_id: string | null;
    summary: string;
    details_json: string | null;
    created_at: string;
  }>;

  return {
    total: countRow.total || 0,
    items: rows.map((r) => ({
      id: r.id,
      actorUsername: r.actor_username,
      actorRole: r.actor_role,
      actionType: r.action_type,
      entityType: r.entity_type,
      entityId: r.entity_id,
      summary: r.summary,
      detailsJson: r.details_json,
      createdAt: r.created_at,
    })),
  };
}

export function getNotificationStates(): Map<string, 'read' | 'archived'> {
  const rows = db
    .prepare('SELECT notification_key, state FROM notification_states')
    .all() as Array<{ notification_key: string; state: 'read' | 'archived' }>;
  const map = new Map<string, 'read' | 'archived'>();
  for (const r of rows) {
    map.set(r.notification_key, r.state);
  }
  return map;
}

export function setNotificationState(
  keys: string[],
  state: 'read' | 'archived'
): void {
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO notification_states (notification_key, state, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(notification_key) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`
  );
  for (const k of keys) {
    if (k.trim()) stmt.run(k.trim(), state, now);
  }
}

// =========================================================================
// Community Voting (Strictly Anonymous Aggregated Stats)
// =========================================================================

export function syncParticipantPicks(
  participantId: string,
  seasonKey: string,
  animeIds: number[]
): void {
  const uniqueIds = Array.from(
    new Set(animeIds.filter((id) => Number.isInteger(id) && id > 0))
  ).slice(0, 100);
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM community_picks WHERE participant_id = ? AND season_key = ?').run(
      participantId,
      seasonKey
    );

    if (uniqueIds.length === 0) {
      db.prepare(
        'DELETE FROM community_participants WHERE participant_id = ? AND season_key = ?'
      ).run(participantId, seasonKey);
    } else {
      db.prepare(
        `INSERT INTO community_participants (participant_id, season_key, last_synced_at)
         VALUES (?, ?, ?)
         ON CONFLICT(participant_id, season_key) DO UPDATE SET last_synced_at = excluded.last_synced_at`
      ).run(participantId, seasonKey, now);

      const insertPick = db.prepare(
        `INSERT INTO community_picks (participant_id, season_key, anime_id, created_at)
         VALUES (?, ?, ?, ?)`
      );
      for (const animeId of uniqueIds) {
        insertPick.run(participantId, seasonKey, animeId, now);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function resetCommunityVotingForSeason(seasonKey: string): {
  deletedPicks: number;
  deletedParticipants: number;
} {
  db.exec('BEGIN IMMEDIATE');
  try {
    const picksRes = db
      .prepare('DELETE FROM community_picks WHERE season_key = ?')
      .run(seasonKey);
    const participantsRes = db
      .prepare('DELETE FROM community_participants WHERE season_key = ?')
      .run(seasonKey);
    db.exec('COMMIT');
    return {
      deletedPicks: Number(picksRes.changes || 0),
      deletedParticipants: Number(participantsRes.changes || 0),
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function queryCommunityAggregates(seasonKey: string): {
  totalParticipants: number;
  totalSelections: number;
  lastUpdatedAt: string | null;
  counts: Array<{ animeId: number; count: number }>;
} {
  const participantsRow = db
    .prepare(
      `SELECT COUNT(DISTINCT participant_id) AS total_participants, MAX(last_synced_at) AS last_synced
       FROM community_participants
       WHERE season_key = ?`
    )
    .get(seasonKey) as { total_participants: number; last_synced: string | null };

  const selectionsRow = db
    .prepare(
      `SELECT COUNT(*) AS total_selections, MAX(created_at) AS last_pick
       FROM community_picks
       WHERE season_key = ?`
    )
    .get(seasonKey) as { total_selections: number; last_pick: string | null };

  const countsRows = db
    .prepare(
      `SELECT anime_id, COUNT(*) AS pick_count
       FROM community_picks
       WHERE season_key = ?
       GROUP BY anime_id
       ORDER BY pick_count DESC, anime_id ASC`
    )
    .all(seasonKey) as Array<{ anime_id: number; pick_count: number }>;

  return {
    totalParticipants: participantsRow.total_participants || 0,
    totalSelections: selectionsRow.total_selections || 0,
    lastUpdatedAt: selectionsRow.last_pick ?? participantsRow.last_synced ?? null,
    counts: countsRows.map((r) => ({ animeId: r.anime_id, count: r.pick_count })),
  };
}

export function queryVotingTimeline(days = 30): Array<{ date: string; votes: number }> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const rows = db
    .prepare(
      `SELECT SUBSTR(created_at, 1, 10) AS day, COUNT(*) AS votes
       FROM community_picks
       WHERE created_at >= ?
       GROUP BY SUBSTR(created_at, 1, 10)
       ORDER BY day ASC`
    )
    .all(cutoff) as Array<{ day: string; votes: number }>;
  return rows.map((r) => ({ date: r.day, votes: r.votes }));
}

export function getDatabaseStats(): {
  dbFileSizeBytes: number;
  tables: Array<{ name: string; rows: number }>;
} {
  let dbFileSizeBytes = 0;
  try {
    dbFileSizeBytes = fs.statSync(DB_PATH).size;
  } catch {
    dbFileSizeBytes = 0;
  }

  const tableNames = [
    'anime_records',
    'anime_overrides',
    'seasons_meta',
    'seasons_cache',
    'community_participants',
    'community_picks',
    'admin_users',
    'activity_logs',
    'site_cms_store',
  ];

  const tables = tableNames.map((name) => {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${name}`).get() as { cnt: number };
    return { name, rows: row.cnt || 0 };
  });

  return { dbFileSizeBytes, tables };
}

export function exportFullDatabaseSnapshot(): Record<string, unknown> {
  return {
    exportedAt: new Date().toISOString(),
    version: 2,
    adminSettings: getAdminSettings(),
    seasonsMeta: listSeasonsMeta(),
    siteContent: getSiteContent(),
    siteConfig: getSiteConfig(),
    animeRecords: db.prepare('SELECT * FROM anime_records').all(),
    animeOverrides: db.prepare('SELECT * FROM anime_overrides').all(),
    seasonsCache: db.prepare('SELECT season_key, data_json, fetched_at FROM seasons_cache').all(),
    communityStatsBySeason: listSeasonsMeta().map((s) => ({
      seasonKey: s.seasonKey,
      ...queryCommunityAggregates(s.seasonKey),
    })),
    activityLogs: queryActivityLogs({ limit: 200 }).items,
  };
}

export function restoreDatabaseSnapshot(snapshot: {
  adminSettings?: Partial<AdminSettings>;
  seasonsMeta?: SeasonMetaRecord[];
  siteContent?: Partial<SiteContentData>;
  siteConfig?: Partial<SiteConfigSettings>;
  animeRecords?: Array<StoredAnimeRecordRow | Record<string, unknown>>;
}): { restoredRecords: number; restoredSeasons: number } {
  let restoredRecords = 0;
  let restoredSeasons = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    if (snapshot.adminSettings) {
      updateAdminSettings({
        activeSeason: snapshot.adminSettings.activeSeason,
        nextSeason: snapshot.adminSettings.nextSeason,
        customLogoUrl:
          snapshot.adminSettings.customLogoUrl === undefined
            ? undefined
            : sanitizeMediaUrl(snapshot.adminSettings.customLogoUrl, 750_000),
      });
    }
    if (snapshot.siteContent) {
      const sanitizedContent: Partial<SiteContentData> = {
        ...snapshot.siteContent,
        ...(snapshot.siteContent.announcementLink !== undefined
          ? {
              announcementLink:
                sanitizeLinkOrRelativeUrl(snapshot.siteContent.announcementLink, 500) ?? '',
            }
          : {}),
        ...(Array.isArray(snapshot.siteContent.socialLinks)
          ? {
              socialLinks: snapshot.siteContent.socialLinks
                .map((link) => {
                  const safeUrl = sanitizeExternalLinkUrl(link?.url, 400);
                  if (!safeUrl) return null;
                  return {
                    platform: String(link?.platform || 'link').slice(0, 40),
                    label: String(link?.label || '').slice(0, 60),
                    url: safeUrl,
                  };
                })
                .filter((x): x is { platform: string; label: string; url: string } => Boolean(x)),
            }
          : {}),
      };
      saveSiteContent(sanitizedContent);
    }
    if (snapshot.siteConfig) {
      saveSiteConfig({
        ...snapshot.siteConfig,
        ...(snapshot.siteConfig.faviconUrl !== undefined
          ? { faviconUrl: sanitizeMediaUrl(snapshot.siteConfig.faviconUrl, 500_000) }
          : {}),
      });
    }
    if (Array.isArray(snapshot.seasonsMeta)) {
      for (const sm of snapshot.seasonsMeta) {
        if (!sm?.seasonKey) continue;
        upsertSeasonMeta({
          seasonKey: sm.seasonKey,
          seasonName: sm.seasonName,
          year: sm.year,
          labelAr: sm.labelAr,
          labelEn: sm.labelEn,
          status: sm.status,
          votingOpen: sm.votingOpen,
          votingStartAt: sm.votingStartAt,
          votingEndAt: sm.votingEndAt,
          isArchived: sm.isArchived,
          isHidden: sm.isHidden,
          sortOrder: sm.sortOrder,
        });
        restoredSeasons++;
      }
    }
    if (Array.isArray(snapshot.animeRecords)) {
      for (const rawRec of snapshot.animeRecords) {
        const rec = (rawRec || {}) as unknown as Record<string, unknown>;
        const seasonFromPair =
          typeof rec.season === 'string' && rec.seasonYear
            ? `${rec.season}_${rec.seasonYear}`
            : '';
        const rawSeasonKey = String(
          rec.season_key || rec.seasonKey || seasonFromPair || ''
        ).trim();
        const animeId = Number(rec.anime_id ?? rec.animeId ?? rec.id);
        if (!rawSeasonKey || !Number.isInteger(animeId) || animeId <= 0) continue;

        const parsedSeason = parseSeasonKey(rawSeasonKey);
        const seasonKey = `${parsedSeason.season}_${parsedSeason.year}`;

        const titleObj =
          rec.title && typeof rec.title === 'object'
            ? (rec.title as { romaji?: unknown; english?: unknown; native?: unknown })
            : null;
        const startDateObj =
          rec.startDate && typeof rec.startDate === 'object'
            ? (rec.startDate as { year?: unknown; month?: unknown; day?: unknown })
            : null;

        let genres: string[] = [];
        let studios: string[] = [];
        let links: ExternalLinkItem[] = [];
        if (Array.isArray(rec.genres)) {
          genres = rec.genres.filter((g): g is string => typeof g === 'string');
        } else if (typeof rec.genres_json === 'string') {
          try {
            genres = JSON.parse(rec.genres_json);
          } catch {
            genres = [];
          }
        }
        if (Array.isArray(rec.studios)) {
          studios = rec.studios.filter((s): s is string => typeof s === 'string');
        } else if (typeof rec.studios_json === 'string') {
          try {
            studios = JSON.parse(rec.studios_json);
          } catch {
            studios = [];
          }
        }
        try {
          const parsedLinks = Array.isArray(rec.externalLinks)
            ? rec.externalLinks
            : typeof rec.external_links_json === 'string'
              ? JSON.parse(rec.external_links_json)
              : [];
          links = Array.isArray(parsedLinks)
            ? parsedLinks
                .map((item) => {
                  const safeUrl = sanitizeExternalLinkUrl(item?.url, 500);
                  if (!safeUrl || typeof item?.label !== 'string') return null;
                  return { label: item.label.trim().slice(0, 50), url: safeUrl };
                })
                .filter((x): x is ExternalLinkItem => Boolean(x))
            : [];
        } catch {
          links = [];
        }

        let clearedFields: string[] | undefined;
        if (Array.isArray(rec.clearedFields)) {
          clearedFields = rec.clearedFields.filter((v): v is string => typeof v === 'string');
        } else if (typeof rec.cleared_fields_json === 'string') {
          try {
            const parsedCleared = JSON.parse(rec.cleared_fields_json);
            if (Array.isArray(parsedCleared)) {
              clearedFields = parsedCleared.filter((v): v is string => typeof v === 'string');
            }
          } catch {
            clearedFields = undefined;
          }
        }

        const rawCover = (rec.cover_image !== undefined ? rec.cover_image : rec.coverImage) as
          | string
          | null
          | undefined;
        const rawBanner = (rec.banner_image !== undefined ? rec.banner_image : rec.bannerImage) as
          | string
          | null
          | undefined;
        const rawOfficial = (
          rec.official_site_url !== undefined ? rec.official_site_url : rec.officialSiteUrl
        ) as string | null | undefined;

        const startYearRaw = rec.start_year ?? rec.startYear ?? startDateObj?.year ?? null;
        const startMonthRaw = rec.start_month ?? rec.startMonth ?? startDateObj?.month ?? null;
        const startDayRaw = rec.start_day ?? rec.startDay ?? startDateObj?.day ?? null;

        upsertAnimeRecord({
          seasonKey,
          animeId,
          titleRomaji: (rec.title_romaji ?? rec.titleRomaji ?? titleObj?.romaji ?? null) as
            | string
            | null,
          titleEnglish: (rec.title_english ?? rec.titleEnglish ?? titleObj?.english ?? null) as
            | string
            | null,
          titleNative: (rec.title_native ?? rec.titleNative ?? titleObj?.native ?? null) as
            | string
            | null,
          arabicTitle: (rec.arabic_title ?? rec.arabicTitle ?? null) as string | null,
          arabicSynopsis: (rec.arabic_synopsis ?? rec.arabicSynopsis ?? null) as string | null,
          description: (rec.description ?? null) as string | null,
          coverImage: rawCover === undefined ? undefined : sanitizeMediaUrl(rawCover, 1000),
          bannerImage: rawBanner === undefined ? undefined : sanitizeMediaUrl(rawBanner, 1000),
          format: (rec.format ?? null) as string | null,
          category: ((rec.category as AnimeCategory) || undefined),
          genres,
          studios,
          startDate: {
            year: startYearRaw !== null && Number.isFinite(Number(startYearRaw)) ? Number(startYearRaw) : null,
            month: startMonthRaw !== null && Number.isFinite(Number(startMonthRaw)) ? Number(startMonthRaw) : null,
            day: startDayRaw !== null && Number.isFinite(Number(startDayRaw)) ? Number(startDayRaw) : null,
          },
          datePrecision: ((rec.date_precision ?? rec.datePrecision) as DatePrecision) || undefined,
          weekday: ((rec.weekday as WeekdayKey) || undefined),
          episodes:
            rec.episodes !== null && rec.episodes !== undefined && Number.isFinite(Number(rec.episodes))
              ? Number(rec.episodes)
              : null,
          episodesEstimated: Boolean(
            rec.episodes_estimated ?? rec.episodesEstimated ?? rec.episodes == null
          ),
          sourceMaterial: (rec.source_material ?? rec.sourceMaterial ?? null) as string | null,
          productionStatus: (rec.production_status ?? rec.productionStatus ?? null) as
            | string
            | null,
          popularity:
            rec.popularity !== null && rec.popularity !== undefined && Number.isFinite(Number(rec.popularity))
              ? Number(rec.popularity)
              : undefined,
          score:
            rec.score !== null && rec.score !== undefined && Number.isFinite(Number(rec.score))
              ? Number(rec.score)
              : null,
          officialSiteUrl:
            rawOfficial === undefined ? undefined : sanitizeExternalLinkUrl(rawOfficial, 500),
          externalLinks: links,
          broadcastOverride: (rec.broadcast_override ?? rec.broadcastOverride ?? null) as
            | string
            | null,
          hidden: Boolean(rec.hidden),
          pinned: Boolean(rec.pinned),
          reviewStatus:
            ((rec.review_status ?? rec.reviewStatus) as ContentReviewStatus) || 'published',
          dataSource:
            ((rec.data_source ?? rec.dataSource) as 'anilist' | 'manual' | 'imported') ||
            'imported',
          lastVerifiedAt: (rec.last_verified_at ?? rec.lastVerifiedAt ?? null) as string | null,
          isCustom:
            rec.is_custom !== undefined || rec.isCustom !== undefined
              ? Boolean(rec.is_custom ?? rec.isCustom)
              : animeId >= 9_000_000,
          isDeleted: Boolean(rec.is_deleted ?? rec.isDeleted),
          clearedFields,
        });
        restoredRecords++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { restoredRecords, restoredSeasons };
}
