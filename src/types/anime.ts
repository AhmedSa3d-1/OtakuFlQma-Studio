export type SeasonName = 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL';

export type SeasonKey = `${SeasonName}_${number}`;

export type AnimeCategory = 'new' | 'new_season' | 'sequel' | 'movie';

export type WeekdayKey =
  | 'saturday'
  | 'sunday'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'tba';

export type DatePrecision = 'exact' | 'month' | 'year' | 'tba';

export type ContentReviewStatus =
  | 'draft'
  | 'in_review'
  | 'published'
  | 'needs_update'
  | 'archived';

export type SourceMaterial =
  | 'MANGA'
  | 'LIGHT_NOVEL'
  | 'WEB_NOVEL'
  | 'VISUAL_NOVEL'
  | 'VIDEO_GAME'
  | 'ORIGINAL'
  | 'OTHER';

export type ProductionStatus =
  | 'NOT_YET_RELEASED'
  | 'RELEASING'
  | 'FINISHED'
  | 'CANCELLED'
  | 'HIATUS';

export type AdminRole = 'super_admin' | 'admin' | 'editor' | 'viewer';

export type SeasonLifecycleStatus = 'upcoming' | 'active' | 'finished' | 'archived';

export interface ExternalLinkItem {
  label: string;
  url: string;
}

export interface AnimeOverride {
  seasonKey: string;
  animeId: number;
  hidden: boolean;
  pinned: boolean;
  arabicTitle?: string;
  arabicSynopsis?: string;
  broadcastOverride?: string;
  updatedAt: string;
}

export interface SourcePlatformRatings {
  anilistScore: number | null;
  anilistPopularity: number | null;
  malId: number | null;
  malUrl: string | null;
  malScore: number | null;
  malScoredBy: number | null;
  malRank: number | null;
  malMembers: number | null;
  malFavorites: number | null;
  malBroadcast?: string | null;
  malDuration?: string | null;
  malRating?: string | null;
  unifiedScore: number | null;
  unifiedPopularity: number;
  matchMethod: 'id_mal' | 'title_exact' | 'title_fuzzy' | 'anilist_only';
  matchConfidence: number;
  mergedFields: string[];
  lastSyncedAt?: string | null;
}

export interface AnimeItem {
  id: number;
  malId?: number | null;
  title: {
    romaji: string;
    english: string | null;
    native: string | null;
  };
  arabicTitle: string | null;
  arabicSynopsis: string | null;
  description: string | null;
  format: string | null;
  category: AnimeCategory;
  genres: string[];
  studios: string[];
  startDate: {
    year: number | null;
    month: number | null;
    day: number | null;
  };
  datePrecision: DatePrecision;
  weekday: WeekdayKey;
  episodes: number | null;
  episodesEstimated: boolean;
  season: SeasonName;
  seasonYear: number;
  status: string | null;
  coverImage: string | null;
  bannerImage: string | null;
  popularity: number;
  nextAiringAt: number | null;
  hidden: boolean;
  pinned: boolean;
  broadcastOverride: string | null;
  // Extended CMS metadata (optional on raw seeds, populated when managed in DB)
  sourceMaterial?: SourceMaterial | string | null;
  productionStatus?: ProductionStatus | string | null;
  officialSiteUrl?: string | null;
  externalLinks?: ExternalLinkItem[];
  score?: number | null;
  crossSource?: SourcePlatformRatings;
  reviewStatus?: ContentReviewStatus;
  dataSource?: 'anilist' | 'manual' | 'imported';
  lastVerifiedAt?: string | null;
  isCustom?: boolean;
  updatedAt?: string | null;
}

export interface SeasonDataResponse {
  seasonKey: string;
  season: SeasonName;
  year: number;
  items: AnimeItem[];
  fetchedAt: string;
  isLive: boolean;
  totalBeforeOverrides: number;
}

export interface CommunityPickRank {
  rank: number;
  animeId: number;
  count: number;
  percentage: number;
  anime: {
    id: number;
    title: string;
    englishTitle: string;
    coverImage: string | null;
    format: string | null;
    studios: string[];
    genres?: string[];
  } | null;
}

export interface CommunityStats {
  seasonKey: string;
  totalParticipants: number;
  totalSelections: number;
  lastUpdatedAt: string | null;
  votingOpen?: boolean;
  votingStartAt?: string | null;
  votingEndAt?: string | null;
  topPicks: CommunityPickRank[];
  allRankings: CommunityPickRank[];
}

export interface AdminSettings {
  activeSeason: string;
  nextSeason: string;
  customLogoUrl: string | null;
  updatedAt: string;
}

export interface SeasonMetaRecord {
  seasonKey: string;
  seasonName: SeasonName;
  year: number;
  labelAr: string;
  labelEn: string;
  status: SeasonLifecycleStatus;
  votingOpen: boolean;
  votingStartAt: string | null;
  votingEndAt: string | null;
  isArchived: boolean;
  isHidden?: boolean;
  sortOrder?: number | null;
  animeCount?: number;
  publishedCount?: number;
  hiddenCount?: number;
  deletedCount?: number;
  updatedAt: string;
}

export interface SiteFaqItem {
  q: string;
  a: string;
}

export interface SitePillarItem {
  index: string;
  title: string;
  description: string;
}

export interface SocialLinkItem {
  platform: string;
  label: string;
  url: string;
}

export interface SiteContentData {
  heroTag: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  aboutBadge: string;
  aboutTitle: string;
  aboutDescription: string;
  aboutPillars: SitePillarItem[];
  privacyTitle: string;
  privacyBody: string;
  termsTitle: string;
  termsBody: string;
  faqTitle: string;
  faqItems: SiteFaqItem[];
  announcementEnabled: boolean;
  announcementText: string;
  announcementType: 'info' | 'warning' | 'promo';
  announcementLink: string;
  footerBrandTitle: string;
  footerTagline: string;
  footerCopyright: string;
  socialLinks: SocialLinkItem[];
  updatedAt: string;
}

export interface SiteConfigSettings {
  siteName: string;
  siteDescription: string;
  faviconUrl: string | null;
  defaultTheme: 'dark' | 'light';
  defaultLanguage: 'ar' | 'en';
  showEstimatedDates: boolean;
  communityVotingDefaultOpen: boolean;
  privacyAnonymousNotice: string;
  seoTitle: string;
  seoDescription: string;
  notifyUpcomingDays: number;
  notifyIncompleteArabic: boolean;
  updatedAt: string;
}

export interface AdminUserProfile {
  id: number;
  username: string;
  displayName: string;
  role: AdminRole;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AdminSessionUser {
  userId: number;
  username: string;
  displayName: string;
  role: AdminRole;
}

export interface ActivityLogEntry {
  id: number;
  actorUsername: string;
  actorRole: AdminRole | string;
  actionType: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  detailsJson: string | null;
  createdAt: string;
}

export interface AdminNotificationItem {
  key: string;
  type: 'needs_update' | 'upcoming_season' | 'pending_review' | 'data_quality' | 'system';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  seasonKey?: string;
  animeId?: number;
  state: 'unread' | 'read' | 'archived';
  createdAt: string;
}

export interface DataQualityIssue {
  animeId: number;
  seasonKey: string;
  title: string;
  reviewStatus: ContentReviewStatus;
  issueType:
    | 'missing_arabic_title'
    | 'missing_synopsis'
    | 'missing_image'
    | 'missing_studio'
    | 'invalid_url'
    | 'duplicate_title'
    | 'imminent_premiere'
    | 'schedule_conflict'
    | 'weekday_mismatch';
  severity: 'warning' | 'critical' | 'info';
  message: string;
  currentWeekday?: WeekdayKey;
  expectedWeekday?: WeekdayKey;
  formattedDate?: string;
}

export interface AdminOverviewAnalytics {
  timeframe: '7d' | '30d' | '90d' | 'all';
  kpis: {
    totalAnime: number;
    currentSeasonAnime: number;
    upcomingAnime: number;
    completedAnime: number;
    postponedOrCancelledAnime: number;
    totalCommunityVotes: number;
    totalParticipants: number;
    pendingReviewCount: number;
    needsUpdateCount: number;
  };
  charts: {
    categoryDistribution: Array<{ key: string; label: string; count: number }>;
    statusDistribution: Array<{ key: string; label: string; count: number }>;
    seasonComparison: Array<{
      seasonKey: string;
      label: string;
      animeCount: number;
      votesCount: number;
      participantsCount: number;
    }>;
    votingTimeline: Array<{ date: string; votes: number }>;
    databaseGrowth: Array<{ label: string; count: number }>;
  };
  latestAnime: AnimeItem[];
  latestEdits: ActivityLogEntry[];
  mostPopularAnime: AnimeItem[];
  mostWishlistedAnime: CommunityPickRank[];
}

export interface BootstrapResponse {
  settings: AdminSettings;
  availableSeasons: Array<{
    key: string;
    season: SeasonName;
    year: number;
    labelAr: string;
    labelEn: string;
    fullLabel: string;
    status?: SeasonLifecycleStatus;
    votingOpen?: boolean;
    sortOrder?: number | null;
  }>;
  communitySummary: CommunityStats;
  siteContent?: SiteContentData;
  siteConfig?: SiteConfigSettings;
}

export type AnimePostLayoutId =
  | 'classic'
  | 'split_editorial'
  | 'minimal_poster'
  | 'ranked_comparison'
  | 'release_alert';

export interface StudioLayoutSelection {
  layoutId?: AnimePostLayoutId;
}

export type NewPuzzleGameKind =
  | 'silhouette_crop'
  | 'emoji_riddle'
  | 'odd_one_out_grid'
  | 'quick_trivia';

export type SilhouetteCropMode = 'silhouette' | 'crop_zoom' | 'blur_shadow';

export type OddOneOutCriterion = 'studio' | 'genre' | 'year' | 'custom';

export type EmojiHintType = 'none' | 'year' | 'studio' | 'genre' | 'custom';

export type QuickTriviaStyle = 'trivia' | 'true_false' | 'quote';

export type ExtendedAnimePostKind =
  | 'hidden_gems'
  | 'three_point_summary'
  | 'anime_announcement';

export type AnnouncementUrgencyMode = 'breaking' | 'new';

export type AnnouncementLayoutStyle = 'news_flash' | 'poster_hero' | 'split_alert';

export type RankThreeMetric = 'score' | 'popularity' | 'year' | 'custom';

export type ExtraPuzzleGameKind =
  | 'rank_three'
  | 'budget_squad'
  | 'perk_vs_curse'
  | 'hot_take_trial'
  | 'who_am_i_cards';


