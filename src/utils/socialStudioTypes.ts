import type { AnimeItem, SeasonName, WeekdayKey } from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import {
  CATEGORY_LABELS_AR,
  FORMAT_LABELS_AR,
  getReleaseStatusMeta,
  translateGenre,
  WEEKDAY_LABELS_AR,
} from './season';

export type SocialAspectPreset = 'portrait_4x5' | 'story_9x16' | 'square_1x1';

export type StudioThemeId =
  | 'crimson'
  | 'gold'
  | 'obsidian'
  | 'sakura'
  | 'emerald'
  | 'cyber'
  | 'sunset'
  | 'royal_violet'
  | 'parchment'
  | 'custom';

export type StudioFontPreset = 'changa' | 'alexandria' | 'ibm_arabic';
export type StudioLogoPosition = 'top_center' | 'top_right' | 'top_left';

export interface StudioStyleConfig {
  theme: StudioThemeId;
  accentHex: string;
  customBgStart: string;
  customBgEnd: string;
  gradientAngle: number; // 0..360
  customBgImageUrl: string | null;
  overlayOpacity: number; // 0..0.9
  fontPreset: StudioFontPreset;
  cardRadius: number; // 0..40
  showLogo: boolean;
  logoPosition: StudioLogoPosition;
  logoScale?: number; // 0.6..1.8
  imageZoom?: number; // 1.0..2.2
  imageOffsetX?: number; // -100..100
  imageOffsetY?: number; // -100..100
  scrimOpacity?: number; // 0.2..1.0
  showFooter: boolean;
  footerVariant?: 'classic' | 'compact';
  footerTagline?: string;
}

export interface StudioThemePalette {
  id: StudioThemeId;
  label: string;
  accentHex: string;
  secondaryHex: string;
  bgStart: string;
  bgEnd: string;
  cardBg: string;
  borderTint: string;
  badgeTextHex: string;
}

export const STUDIO_THEME_PALETTES: Record<StudioThemeId, StudioThemePalette> = {
  crimson: {
    id: 'crimson',
    label: 'وهج قرمزي',
    accentHex: '#E60066',
    secondaryHex: '#D4AF37',
    bgStart: '#1D0E18',
    bgEnd: '#101318',
    cardBg: 'rgba(30, 34, 43, 0.88)',
    borderTint: 'rgba(212, 175, 55, 0.36)',
    badgeTextHex: '#FF8AB5',
  },
  gold: {
    id: 'gold',
    label: 'فخامة ذهبية',
    accentHex: '#D4AF37',
    secondaryHex: '#E60066',
    bgStart: '#221C10',
    bgEnd: '#101318',
    cardBg: 'rgba(28, 25, 20, 0.88)',
    borderTint: 'rgba(212, 175, 55, 0.48)',
    badgeTextHex: '#F2D27A',
  },
  obsidian: {
    id: 'obsidian',
    label: 'أوبسيديان',
    accentHex: '#64748B',
    secondaryHex: '#D4AF37',
    bgStart: '#1A1E26',
    bgEnd: '#0D1015',
    cardBg: 'rgba(26, 30, 38, 0.9)',
    borderTint: 'rgba(255, 255, 255, 0.16)',
    badgeTextHex: '#E2E8F0',
  },
  sakura: {
    id: 'sakura',
    label: 'ساكورا ربيعي',
    accentHex: '#F472B6',
    secondaryHex: '#FBCFE8',
    bgStart: '#2B1326',
    bgEnd: '#130F1A',
    cardBg: 'rgba(38, 22, 37, 0.86)',
    borderTint: 'rgba(244, 114, 182, 0.42)',
    badgeTextHex: '#FBCFE8',
  },
  emerald: {
    id: 'emerald',
    label: 'زمردي',
    accentHex: '#10B981',
    secondaryHex: '#F2D27A',
    bgStart: '#0D2620',
    bgEnd: '#0B1316',
    cardBg: 'rgba(18, 36, 33, 0.88)',
    borderTint: 'rgba(52, 211, 153, 0.4)',
    badgeTextHex: '#6EE7B7',
  },
  cyber: {
    id: 'cyber',
    label: 'سايبر نيون',
    accentHex: '#06B6D4',
    secondaryHex: '#F43F5E',
    bgStart: '#0A1E2E',
    bgEnd: '#090D16',
    cardBg: 'rgba(14, 27, 42, 0.9)',
    borderTint: 'rgba(34, 211, 238, 0.44)',
    badgeTextHex: '#67E8F9',
  },
  sunset: {
    id: 'sunset',
    label: 'غروب ناري',
    accentHex: '#F97316',
    secondaryHex: '#FACC15',
    bgStart: '#2C1510',
    bgEnd: '#120E14',
    cardBg: 'rgba(38, 24, 20, 0.88)',
    borderTint: 'rgba(251, 146, 60, 0.42)',
    badgeTextHex: '#FDBA74',
  },
  royal_violet: {
    id: 'royal_violet',
    label: 'بنفسجي ملكي',
    accentHex: '#8B5CF6',
    secondaryHex: '#F2D27A',
    bgStart: '#1D1233',
    bgEnd: '#0F0D18',
    cardBg: 'rgba(28, 20, 48, 0.88)',
    borderTint: 'rgba(167, 139, 250, 0.44)',
    badgeTextHex: '#C4B5FD',
  },
  parchment: {
    id: 'parchment',
    label: 'مخطوطة برديّة ذهبية',
    accentHex: '#C59B27',
    secondaryHex: '#8C6212',
    bgStart: '#2A2418',
    bgEnd: '#14120D',
    cardBg: 'rgba(244, 234, 213, 0.94)',
    borderTint: 'rgba(197, 155, 39, 0.8)',
    badgeTextHex: '#5A3E08',
  },
  custom: {
    id: 'custom',
    label: 'تخصيص كامل',
    accentHex: '#E60066',
    secondaryHex: '#D4AF37',
    bgStart: '#1B1124',
    bgEnd: '#101318',
    cardBg: 'rgba(26, 28, 36, 0.86)',
    borderTint: 'rgba(212, 175, 55, 0.38)',
    badgeTextHex: '#FFFFFF',
  },
};

export const DEFAULT_STUDIO_STYLE: StudioStyleConfig = {
  theme: 'crimson',
  accentHex: '#E60066',
  customBgStart: '#1D0E18',
  customBgEnd: '#101318',
  gradientAngle: 135,
  customBgImageUrl: null,
  overlayOpacity: 0.44,
  fontPreset: 'changa',
  cardRadius: 18,
  showLogo: true,
  logoPosition: 'top_center',
  logoScale: 1.0,
  imageZoom: 1.0,
  imageOffsetX: 0,
  imageOffsetY: 0,
  scrimOpacity: 0.8,
  showFooter: true,
};

export function resolveStudioStyle(
  theme: StudioThemeId,
  override?: Partial<StudioStyleConfig>
): StudioStyleConfig {
  const palette = STUDIO_THEME_PALETTES[theme] ?? STUDIO_THEME_PALETTES.crimson;
  return {
    ...DEFAULT_STUDIO_STYLE,
    theme,
    accentHex: override?.accentHex || palette.accentHex,
    customBgStart: override?.customBgStart || palette.bgStart,
    customBgEnd: override?.customBgEnd || palette.bgEnd,
    ...override,
  };
}

export interface AspectPresetSpec {
  id: SocialAspectPreset;
  width: number;
  height: number;
  labelAr: string;
  shortLabel: string;
  ratioLabel: string;
}

export const SOCIAL_ASPECT_PRESETS: Record<SocialAspectPreset, AspectPresetSpec> = {
  portrait_4x5: {
    id: 'portrait_4x5',
    width: 1080,
    height: 1350,
    labelAr: 'بوست عمودي (4:5)',
    shortLabel: 'بوست 4:5',
    ratioLabel: '1080×1350',
  },
  story_9x16: {
    id: 'story_9x16',
    width: 1080,
    height: 1920,
    labelAr: 'ستوري / ريلز (9:16)',
    shortLabel: 'ستوري 9:16',
    ratioLabel: '1080×1920',
  },
  square_1x1: {
    id: 'square_1x1',
    width: 1080,
    height: 1080,
    labelAr: 'بوست مربع (1:1)',
    shortLabel: 'مربع 1:1',
    ratioLabel: '1080×1080',
  },
};

export function getCanvasDimensions(preset: SocialAspectPreset): AspectPresetSpec {
  return SOCIAL_ASPECT_PRESETS[preset] ?? SOCIAL_ASPECT_PRESETS.portrait_4x5;
}

export type AnimePostTemplateKind =
  | 'spotlight'
  | 'ranked_list'
  | 'grid_picks'
  | 'versus'
  | 'tier_list'
  | 'carousel_top'
  | 'weekly_overview';

export type PuzzleTemplateKind =
  | 'poster_guess'
  | 'clue_riddle'
  | 'odd_one_out'
  | 'bingo_3x3'
  | 'this_or_that'
  | 'tournament_bracket'
  | 'trivia_quiz';

export type PosterDistortionMode = 'blur' | 'zoom_crop' | 'pixelate' | 'silhouette';

export interface StudioBrandOptions {
  customLogoUrl?: string | null;
  socialHandle?: string;
  socialPlatforms?: string[];
}

export interface AnimeSpotlightPostConfig {
  kind: 'spotlight';
  anime: AnimeItem;
  kickerBadge: string;
  headlineOverride?: string;
  synopsisOverride?: string;
  showScore: boolean;
  showAirDate: boolean;
  showSynopsis: boolean;
  ctaText: string;
  seasonLabelAr: string;
  seasonLabelEn: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface AnimeListPostConfig {
  kind: 'ranked_list' | 'grid_picks';
  items: AnimeItem[];
  title: string;
  subtitle: string;
  showNumbers: boolean;
  showScore: boolean;
  showStudioOrDate: boolean;
  seasonLabelAr: string;
  seasonLabelEn: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface AnimeVersusPostConfig {
  kind: 'versus';
  animeA: AnimeItem;
  animeB: AnimeItem;
  headerBadge: string;
  promptQuestion: string;
  labelA: string;
  labelB: string;
  showSpecs: boolean;
  seasonLabelAr: string;
  seasonLabelEn: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export type TierRankKey = 'S' | 'A' | 'B' | 'C' | 'D';

export interface TierListRow {
  rank: TierRankKey;
  label: string;
  colorHex: string;
  items: AnimeItem[];
}

export interface AnimeTierListPostConfig {
  kind: 'tier_list';
  title: string;
  subtitle: string;
  tiers: TierListRow[];
  showTitles: boolean;
  seasonLabelAr: string;
  seasonLabelEn: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface AnimeCarouselTopConfig {
  kind: 'carousel_top';
  items: AnimeItem[]; // ranked best first (#1..#N)
  title: string;
  subtitle: string;
  countdownOrder: boolean; // Cover -> #N -> ... -> #1
  showScore: boolean;
  showSynopsis: boolean;
  seasonLabelAr: string;
  seasonLabelEn: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface AnimeWeeklyOverviewConfig {
  kind: 'weekly_overview';
  itemsByDay: Record<WeekdayKey, AnimeItem[]>;
  title: string;
  maxPerDay: number;
  seasonLabelAr: string;
  seasonLabelEn: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export type AnimePostRenderConfig =
  | AnimeSpotlightPostConfig
  | AnimeListPostConfig
  | AnimeVersusPostConfig
  | AnimeTierListPostConfig
  | AnimeCarouselTopConfig
  | AnimeWeeklyOverviewConfig;

export interface PosterGuessPuzzleConfig {
  kind: 'poster_guess';
  anime: AnimeItem;
  distortionMode: PosterDistortionMode;
  intensity: number; // 1..100
  cropAnchorX: number; // 0.15..0.85
  cropAnchorY: number; // 0.15..0.85
  difficultyLabel: string;
  promptQuestion: string;
  hintLines: string[];
  showHintsOnQuestion: boolean;
  seasonLabelAr: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface ClueRiddlePuzzleConfig {
  kind: 'clue_riddle';
  anime: AnimeItem;
  emojis: string[];
  clueBullets: string[];
  redactedSynopsis: string;
  difficultyLabel: string;
  promptQuestion: string;
  seasonLabelAr: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface OddOneOutPuzzleConfig {
  kind: 'odd_one_out';
  items: [AnimeItem, AnimeItem, AnimeItem, AnimeItem];
  oddIndex: 0 | 1 | 2 | 3;
  promptQuestion: string;
  hintText: string;
  answerReason: string;
  showTitlesOnQuestion: boolean;
  seasonLabelAr: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface Bingo3x3PuzzleConfig {
  kind: 'bingo_3x3';
  items: AnimeItem[]; // up to 9
  title: string;
  subtitle: string;
  showTitles: boolean;
  showNumbers: boolean;
  highlightedIndices: number[]; // Creator picks for reveal slide
  seasonLabelAr: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface ThisOrThatMatchup {
  animeA: AnimeItem;
  animeB: AnimeItem;
  creatorPick?: 'A' | 'B' | null;
}

export interface ThisOrThatPuzzleConfig {
  kind: 'this_or_that';
  matchups: ThisOrThatMatchup[]; // 2..4 rounds
  title: string;
  subtitle: string;
  seasonLabelAr: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export type TournamentBracketSize = 8 | 16;

export interface TournamentBracketPuzzleConfig {
  kind: 'tournament_bracket';
  size: TournamentBracketSize;
  items: AnimeItem[]; // length 8 or 16
  round1Winners: number[]; // slot indices advancing from Round 1 (len 4 for 8-team, 8 for 16-team)
  round2Winners: number[]; // slot indices advancing from QF/SF (len 2 for 8-team, 4 for 16-team)
  round3Winners: number[]; // slot indices advancing to Final if 16-team (len 2)
  championSlot: number; // winning slot index 0..(size-1)
  title: string;
  subtitle: string;
  seasonLabelAr: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export type TriviaQuizMode = 'mcq' | 'true_false';

export interface TriviaQuizPuzzleConfig {
  kind: 'trivia_quiz';
  mode: TriviaQuizMode;
  anime: AnimeItem | null;
  showPosterOnQuestion: boolean;
  question: string;
  options: string[]; // 4 options for mcq, or 2 ['صح', 'خطأ'] for true_false
  correctIndex: number;
  explanation: string;
  difficultyLabel: string;
  seasonLabelAr: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export type PuzzleRenderConfig =
  | PosterGuessPuzzleConfig
  | ClueRiddlePuzzleConfig
  | OddOneOutPuzzleConfig
  | Bingo3x3PuzzleConfig
  | ThisOrThatPuzzleConfig
  | TournamentBracketPuzzleConfig
  | TriviaQuizPuzzleConfig;

export type PuzzleSlideRole = 'question' | 'answer';

export interface RenderedImageResult {
  blob: Blob;
  dataUrl: string;
}

export interface PairedPuzzleRenderResult {
  question: RenderedImageResult;
  answer: RenderedImageResult;
}

export interface CarouselSlideResult {
  slideNumber: number;
  totalSlides: number;
  label: string;
  filename: string;
  image: RenderedImageResult;
}

const GENRE_EMOJI_MAP: Record<string, string[]> = {
  Action: ['⚔️', '🔥', '💥'],
  Adventure: ['🧭', '🗺️', '⛰️'],
  Comedy: ['😂', '🎭', '✨'],
  Drama: ['🎬', '💔', '🌧️'],
  Ecchi: ['💋', '🌶️'],
  Fantasy: ['🪄', '🐉', '🏰'],
  Horror: ['👁️', '🩸', '🌑'],
  'Mahou Shoujo': ['🌟', '💖', '🪄'],
  Mecha: ['🤖', '⚙️', '🚀'],
  Music: ['🎵', '🎤', '🎸'],
  Mystery: ['🔍', '🕵️', '🧩'],
  Psychological: ['🧠', '🌀', '🎭'],
  Romance: ['💞', '🌸', '💌'],
  'Sci-Fi': ['🚀', '🛸', '⚡'],
  'Slice of Life': ['☕', '🌿', '🏡'],
  Sports: ['⚽', '🏆', '🥇'],
  Supernatural: ['👻', '🔮', '🌙'],
  Thriller: ['⏳', '🎯', '🔪'],
};

export function getAnimeScoreLabel(anime: AnimeItem): string | null {
  const unified = anime.crossSource?.unifiedScore;
  const raw =
    typeof unified === 'number' && Number.isFinite(unified) && unified > 0
      ? unified
      : typeof anime.score === 'number' && Number.isFinite(anime.score) && anime.score > 0
        ? anime.score
        : null;
  if (raw === null) return null;
  const tenScale = raw > 10 ? raw / 10 : raw;
  return `${tenScale.toFixed(1)}/10`;
}

export function getAnimeMetaSummary(anime: AnimeItem): string {
  const parts: string[] = [];
  if (anime.studios.length > 0) parts.push(anime.studios[0]);
  const fmt = (anime.format && FORMAT_LABELS_AR[anime.format]) || anime.format;
  if (fmt) parts.push(fmt);
  if (anime.episodes) parts.push(`${anime.episodes} حلقة`);
  return parts.join(' · ') || CATEGORY_LABELS_AR[anime.category];
}

export function getAnimeAirLabel(anime: AnimeItem): string {
  const release = getReleaseStatusMeta(
    anime.startDate,
    anime.datePrecision,
    anime.broadcastOverride
  );
  const weekday = anime.weekday && anime.weekday !== 'tba' ? WEEKDAY_LABELS_AR[anime.weekday] : null;
  return weekday ? `${weekday} · ${release.dateText}` : release.dateText;
}

export function suggestEmojiCluesForAnime(anime: AnimeItem): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (emoji: string) => {
    if (!seen.has(emoji) && out.length < 5) {
      seen.add(emoji);
      out.push(emoji);
    }
  };

  for (const genre of anime.genres || []) {
    const candidates = GENRE_EMOJI_MAP[genre];
    if (candidates && candidates.length > 0) {
      push(candidates[0]);
    }
  }
  for (const genre of anime.genres || []) {
    const candidates = GENRE_EMOJI_MAP[genre];
    if (candidates && candidates.length > 1) {
      push(candidates[1]);
    }
  }

  if (anime.format === 'MOVIE') push('🎬');
  if (anime.category === 'sequel' || anime.category === 'new_season') push('🔄');
  if (anime.studios.length > 0) push('🎨');

  const fallbacks = ['📺', '⭐', '🌸', '🔥'];
  for (const fb of fallbacks) {
    if (out.length >= 4) break;
    push(fb);
  }
  return out;
}

export function redactTitleWordsFromSynopsis(synopsis: string | null | undefined, anime: AnimeItem): string {
  const clean = (synopsis || '').replace(/\s+/g, ' ').trim();
  if (!clean) {
    const genresAr = anime.genres.slice(0, 3).map(translateGenre).join('، ');
    return genresAr
      ? `عمل أنمي من تصنيف ${genresAr} أُنتج بواسطة ${anime.studios[0] || 'استوديو مشهور'} في عام ${anime.seasonYear}.`
      : `عمل أنمي صدر في عام ${anime.seasonYear}، حاول تخمينه من التلميحات!`;
  }

  const candidates = [
    anime.arabicTitle,
    anime.title.english,
    anime.title.romaji,
    anime.title.native,
  ]
    .filter((v): v is string => Boolean(v && v.trim().length >= 3))
    .flatMap((t) => {
      const words = t
        .split(/[\s:–—\-/()]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 4);
      return [t.trim(), ...words];
    });

  let redacted = clean;
  for (const token of candidates) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    redacted = redacted.replace(new RegExp(escaped, 'gi'), '••••');
  }

  if (redacted.length > 185) {
    redacted = `${redacted.slice(0, 182).trim()}…`;
  }
  return redacted;
}

export function buildAutoClueBulletsForAnime(anime: AnimeItem): string[] {
  const bullets: string[] = [];
  if (anime.genres.length > 0) {
    bullets.push(`التصنيف: ${anime.genres.slice(0, 3).map(translateGenre).join('، ')}`);
  }
  if (anime.studios.length > 0) {
    bullets.push(`الاستوديو: ${anime.studios[0]}`);
  }
  const fmt = (anime.format && FORMAT_LABELS_AR[anime.format]) || anime.format || 'TV';
  bullets.push(
    anime.episodes ? `النوع: ${fmt} (${anime.episodes} حلقة)` : `سنة العرض: ${anime.seasonYear}`
  );
  return bullets;
}

export interface SmartOddOneOutSuggestion {
  items: [AnimeItem, AnimeItem, AnimeItem, AnimeItem];
  oddIndex: 0 | 1 | 2 | 3;
  hintText: string;
  answerReason: string;
}

export function pickSmartOddOneOutSet(pool: AnimeItem[]): SmartOddOneOutSuggestion | null {
  const valid = pool.filter((i) => Boolean(i.coverImage) && !i.hidden);
  if (valid.length < 4) return null;

  const byStudio = new Map<string, AnimeItem[]>();
  for (const item of valid) {
    const studio = item.studios[0]?.trim();
    if (!studio) continue;
    const list = byStudio.get(studio) ?? [];
    list.push(item);
    byStudio.set(studio, list);
  }

  for (const [studio, group] of byStudio.entries()) {
    if (group.length >= 3) {
      const others = valid.filter((c) => !c.studios.includes(studio));
      if (others.length > 0) {
        const picked3 = group.slice(0, 3);
        const odd = others[Math.floor(Math.random() * others.length)];
        const oddPos = Math.floor(Math.random() * 4) as 0 | 1 | 2 | 3;
        const ordered: AnimeItem[] = [];
        let commonIdx = 0;
        for (let i = 0; i < 4; i++) {
          if (i === oddPos) ordered.push(odd);
          else ordered.push(picked3[commonIdx++]);
        }
        return {
          items: ordered as [AnimeItem, AnimeItem, AnimeItem, AnimeItem],
          oddIndex: oddPos,
          hintText: 'ركّز على الاستوديو المُنتج لكل عمل!',
          answerReason: `العمل المختلف هو "${getDisplayTitle(odd).primary}" (${odd.studios[0] || 'استوديو آخر'})، بينما الأعمال الثلاثة الأخرى كلها من إنتاج استوديو ${studio}.`,
        };
      }
    }
  }

  const byGenre = new Map<string, AnimeItem[]>();
  for (const item of valid) {
    for (const g of item.genres.slice(0, 2)) {
      const list = byGenre.get(g) ?? [];
      list.push(item);
      byGenre.set(g, list);
    }
  }
  for (const [genre, group] of byGenre.entries()) {
    if (group.length >= 3) {
      const others = valid.filter((c) => !c.genres.includes(genre));
      if (others.length > 0) {
        const picked3 = group.slice(0, 3);
        const odd = others[Math.floor(Math.random() * others.length)];
        const oddPos = Math.floor(Math.random() * 4) as 0 | 1 | 2 | 3;
        const ordered: AnimeItem[] = [];
        let commonIdx = 0;
        for (let i = 0; i < 4; i++) {
          if (i === oddPos) ordered.push(odd);
          else ordered.push(picked3[commonIdx++]);
        }
        const genreAr = translateGenre(genre);
        return {
          items: ordered as [AnimeItem, AnimeItem, AnimeItem, AnimeItem],
          oddIndex: oddPos,
          hintText: 'التلميح: قارن التصنيف الرئيسي المشترك!',
          answerReason: `العمل المختلف هو "${getDisplayTitle(odd).primary}" لأنه لا ينتمي لتصنيف ${genreAr} المشترك بين الأعمال الثلاثة الأخرى.`,
        };
      }
    }
  }

  const sliced = valid.slice(0, 4) as [AnimeItem, AnimeItem, AnimeItem, AnimeItem];
  return {
    items: sliced,
    oddIndex: 3,
    hintText: 'قارن التصنيف أو الاستوديو أو نوع العرض!',
    answerReason: `المختلف هو "${getDisplayTitle(sliced[3]).primary}" عن بقية القائمة.`,
  };
}

export interface AutoTriviaSuggestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

const FALLBACK_STUDIOS = ['MAPPA', 'Ufotable', 'Madhouse', 'Kyoto Animation', 'Wit Studio', 'Bones', 'A-1 Pictures', 'CloverWorks'];

export function buildAutoTriviaForAnime(
  anime: AnimeItem,
  mode: TriviaQuizMode,
  pool: AnimeItem[] = []
): AutoTriviaSuggestion {
  const title = getDisplayTitle(anime).primary;
  const studio = anime.studios[0]?.trim();

  if (mode === 'true_false') {
    if (studio) {
      const altStudios = FALLBACK_STUDIOS.filter((s) => s.toLowerCase() !== studio.toLowerCase());
      const makeFalse = Math.random() > 0.5 && altStudios.length > 0;
      const shownStudio = makeFalse
        ? altStudios[Math.floor(Math.random() * altStudios.length)]
        : studio;
      return {
        question: `أُنتج أنمي "${title}" بواسطة استوديو ${shownStudio}.`,
        options: ['صح ✓', 'خطأ ✕'],
        correctIndex: makeFalse ? 1 : 0,
        explanation: makeFalse
          ? `المعلومة خاطئة — الاستوديو الفعلي المُنتج هو ${studio}.`
          : `إجابة صحيحة! استوديو ${studio} هو المنتج الرئيسي لـ "${title}".`,
      };
    }

    if (anime.episodes && anime.episodes > 0) {
      const makeFalse = Math.random() > 0.5;
      const shownCount = makeFalse ? anime.episodes + 12 : anime.episodes;
      return {
        question: `عدد حلقات أنمي "${title}" المعلن هو ${shownCount} حلقة.`,
        options: ['صح ✓', 'خطأ ✕'],
        correctIndex: makeFalse ? 1 : 0,
        explanation: makeFalse
          ? `المعلومة خاطئة — العدد المعلن للعمل هو ${anime.episodes} حلقة.`
          : `صحيح! عدد الحلقات هو ${anime.episodes} حلقة.`,
      };
    }

    const isSequel = anime.category === 'sequel' || anime.category === 'new_season';
    return {
      question: `يُعد أنمي "${title}" عملاً جديدًا كليًا وليس جزءًا مكملًا أو موسمًا جديدًا.`,
      options: ['صح ✓', 'خطأ ✕'],
      correctIndex: isSequel ? 1 : 0,
      explanation: isSequel
        ? `خطأ — هذا العمل موسم مكمل أو جزء تابع لسلسلة سابقة.`
        : `صحيح — يُصنف كعمل جديد في موسم ${getSeasonShortYearLabel(anime.season, anime.seasonYear)}.`,
    };
  }

  // MCQ Mode (4 choices)
  if (studio) {
    const poolStudios = Array.from(
      new Set([
        ...pool.flatMap((p) => p.studios),
        ...FALLBACK_STUDIOS,
      ])
    ).filter((s) => s && s.toLowerCase() !== studio.toLowerCase());
    const distractors = poolStudios.slice(0, 3);
    while (distractors.length < 3) {
      distractors.push(`استوديو رقم ${distractors.length + 1}`);
    }
    const correctIdx = Math.floor(Math.random() * 4);
    const options: string[] = [];
    let dIdx = 0;
    for (let i = 0; i < 4; i++) {
      options.push(i === correctIdx ? studio : distractors[dIdx++]);
    }
    return {
      question: `ما هو الاستوديو المسؤول عن إنتاج أنمي "${title}"؟`,
      options,
      correctIndex: correctIdx,
      explanation: `الاستوديو المسؤول عن إنتاج "${title}" هو ${studio}.`,
    };
  }

  if (anime.genres.length > 0) {
    const mainGenreAr = translateGenre(anime.genres[0]);
    const allCommon = ['أكشن', 'رومانسية', 'كوميديا', 'خيال علمي', 'رعب', 'رياضة'].filter(
      (g) => g !== mainGenreAr
    );
    const correctIdx = Math.floor(Math.random() * 4);
    const options: string[] = [];
    let dIdx = 0;
    for (let i = 0; i < 4; i++) {
      options.push(i === correctIdx ? mainGenreAr : allCommon[dIdx++]);
    }
    return {
      question: `أي من التصنيفات التالية ينتمي إليه أنمي "${title}"؟`,
      options,
      correctIndex: correctIdx,
      explanation: `ينتمي "${title}" لتصنيف ${mainGenreAr}.`,
    };
  }

  const seasonAr = getSeasonShortYearLabel(anime.season, anime.seasonYear);
  return {
    question: `في أي عام وموسم يُعرض أنمي "${title}"؟`,
    options: [
      seasonAr,
      `شتاء ${anime.seasonYear - 2}`,
      `صيف ${anime.seasonYear + 2}`,
      `خريف ${anime.seasonYear - 3}`,
    ],
    correctIndex: 0,
    explanation: `تاريخ عرض "${title}" هو ${seasonAr}.`,
  };
}

export interface AutoTournamentSetup {
  items: AnimeItem[];
  round1Winners: number[];
  round2Winners: number[];
  round3Winners: number[];
  championSlot: number;
}

export function buildAutoTournamentWinners(
  items: AnimeItem[],
  size: TournamentBracketSize
): Omit<AutoTournamentSetup, 'items'> {
  const safeCount = Math.min(size, items.length);
  const scoreForSlot = (slot: number) => {
    const item = items[slot];
    if (!item) return -1;
    const score = item.crossSource?.unifiedScore ?? item.score ?? 0;
    return score * 1000 + (item.popularity || 0);
  };

  const r1: number[] = [];
  for (let i = 0; i < size; i += 2) {
    const sA = i < safeCount ? scoreForSlot(i) : -1;
    const sB = i + 1 < safeCount ? scoreForSlot(i + 1) : -1;
    r1.push(sB > sA ? i + 1 : i);
  }

  const r2: number[] = [];
  for (let i = 0; i < r1.length; i += 2) {
    const slotA = r1[i];
    const slotB = r1[i + 1];
    r2.push(scoreForSlot(slotB) > scoreForSlot(slotA) ? slotB : slotA);
  }

  if (size === 8) {
    const champ = scoreForSlot(r2[1]) > scoreForSlot(r2[0]) ? r2[1] : r2[0];
    return { round1Winners: r1, round2Winners: r2, round3Winners: [], championSlot: champ };
  }

  const r3: number[] = [];
  for (let i = 0; i < r2.length; i += 2) {
    const slotA = r2[i];
    const slotB = r2[i + 1];
    r3.push(scoreForSlot(slotB) > scoreForSlot(slotA) ? slotB : slotA);
  }
  const champ = scoreForSlot(r3[1]) > scoreForSlot(r3[0]) ? r3[1] : r3[0];
  return { round1Winners: r1, round2Winners: r2, round3Winners: r3, championSlot: champ };
}

export function buildSocialCaptionForPost(config: AnimePostRenderConfig, handle = '@OtakuFlQma'): string {
  if (config.kind === 'spotlight') {
    const title = getDisplayTitle(config.anime).primary;
    const english = config.anime.title.english || config.anime.title.romaji;
    const date = getAnimeAirLabel(config.anime);
    const meta = getAnimeMetaSummary(config.anime);
    const syn = (config.synopsisOverride ?? config.anime.arabicSynopsis ?? '').trim();
    return [
      `${config.kickerBadge || 'ترشيح أوتاكو في القمة'} ✨`,
      `${title}${english && english !== title ? ` (${english})` : ''}`,
      '',
      syn ? `📖 ${syn.slice(0, 220)}${syn.length > 220 ? '…' : ''}` : null,
      `📅 ${date}`,
      `🎬 ${meta}`,
      '',
      `${config.ctaText || 'هل هذا الأنمي في قائمة مشاهدتك؟ شاركنا رأيك في التعليقات!'}`,
      `تابعنا للمزيد: ${handle}`,
      '#أنمي #أوتاكو_في_القمة #OtakuFlQma',
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  }

  if (config.kind === 'versus') {
    const nameA = getDisplayTitle(config.animeA).primary;
    const nameB = getDisplayTitle(config.animeB).primary;
    return [
      `⚔️ ${config.headerBadge || 'مواجهة الأنمي'}: ${config.promptQuestion}`,
      '',
      `🅰️ ${nameA}`,
      `🅱️ ${nameB}`,
      '',
      `اكتب اختيارك (${config.labelA} أو ${config.labelB}) في التعليقات وسبب اختيارك! 👇`,
      `تابعنا للمزيد: ${handle}`,
      '#أنمي #تحدي_الأنمي #أوتاكو_في_القمة #OtakuFlQma',
    ].join('\n');
  }

  if (config.kind === 'tier_list') {
    const summary = config.tiers
      .filter((t) => t.items.length > 0)
      .map((t) => `${t.rank} (${t.label}): ${t.items.slice(0, 4).map((i) => getDisplayTitle(i).primary).join('، ')}`);
    return [
      `🏆 ${config.title} — ${config.seasonLabelAr}`,
      config.subtitle || '',
      '',
      ...summary,
      '',
      'هل تتفق مع الترتيب أم ستغيّر مواقع بعض الأعمال؟ شاركنا رأيك بالتعليقات! 👇',
      `تابعنا للمزيد: ${handle}`,
      '#تير_ليست #تقييم_الأنمي #أوتاكو_في_القمة #OtakuFlQma',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (config.kind === 'carousel_top') {
    const lines = config.items
      .slice(0, 10)
      .map((item, idx) => `#${idx + 1} ${getDisplayTitle(item).primary}`);
    return [
      `🔥 ${config.title} — عد تنازلي لأفضل ${config.items.length} أنميات`,
      config.subtitle || config.seasonLabelAr,
      '',
      'مرر الشرائح لليسار لاكتشاف المركز الأول! ⬅️',
      '',
      ...lines,
      '',
      'ما هو ترتيبك الشخصي للمركز الأول؟ 👇',
      `تابعنا للمزيد: ${handle}`,
      '#توب_أنمي #كاروسيل_أنمي #OtakuFlQma',
    ].join('\n');
  }

  if (config.kind === 'weekly_overview') {
    return [
      `📅 ${config.title} — ${config.seasonLabelAr}`,
      '',
      'أي يوم هو الأقوى برأيك هذا الأسبوع؟ اكتب أنميك المفضل من الجدول! 🍿',
      `تابعنا للمزيد: ${handle}`,
      '#جدول_الأنمي #أنميات_الموسم #OtakuFlQma',
    ].join('\n');
  }

  const lines = config.items
    .slice(0, 8)
    .map((item, idx) => `${idx + 1}. ${getDisplayTitle(item).primary}`);
  return [
    `🔥 ${config.title} (${config.seasonLabelAr})`,
    config.subtitle ? config.subtitle : null,
    '',
    ...lines,
    '',
    'كم أنمي شاهدته أو تنتظره من هذه القائمة؟ شاركنا في التعليقات! 👇',
    `تابعنا للمزيد: ${handle}`,
    '#أنمي #قائمة_الأنمي #أوتاكو_في_القمة #OtakuFlQma',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function buildSocialCaptionForPuzzle(config: PuzzleRenderConfig, handle = '@OtakuFlQma'): string {
  if (config.kind === 'poster_guess') {
    const answerTitle = getDisplayTitle(config.anime).primary;
    return [
      `🎯 ${config.promptQuestion} (${config.difficultyLabel})`,
      '',
      'اكتب اسم الأنمي في التعليقات قبل أن تمرر للشريحة الثانية! 👇',
      `الإجابة موجودة في الشريحة التالية ⬅️`,
      '',
      `•`,
      `•`,
      `•`,
      `(اسم الإجابة للنسخ السريع: ${answerTitle})`,
      `تابعنا لتحديات يومية: ${handle}`,
      '#لغز_الأنمي #خمن_الأنمي #OtakuFlQma',
    ].join('\n');
  }

  if (config.kind === 'clue_riddle') {
    const answerTitle = getDisplayTitle(config.anime).primary;
    return [
      `🧩 ${config.promptQuestion}`,
      `الرموز: ${config.emojis.join(' ')}`,
      '',
      'هل عرفت اسم الأنمي من الرموز والتلميحات؟ 🤔👇',
      `مرر لليسار لمشاهدة الإجابة الصحيحة! ⬅️`,
      '',
      `(الإجابة: ${answerTitle})`,
      `تابعنا يوميًا: ${handle}`,
      '#تحدي_الإيموجي #لغز_الأنمي #OtakuFlQma',
    ].join('\n');
  }

  if (config.kind === 'odd_one_out') {
    return [
      `🔎 ${config.promptQuestion}`,
      config.hintText ? `💡 ${config.hintText}` : null,
      '',
      'اكتب رقم الأنمي المختلف (1 - 2 - 3 - 4) مع السبب في التعليقات! 👇',
      'الإجابة مع الشرح في الشريحة الثانية ⬅️',
      '',
      `(${config.answerReason})`,
      `تابعنا: ${handle}`,
      '#استخرج_المختلف #ألعاب_أنمي #OtakuFlQma',
    ]
      .filter((l): l is string => l !== null)
      .join('\n');
  }

  if (config.kind === 'bingo_3x3') {
    return [
      `🎲 ${config.title}`,
      config.subtitle || 'احفظ 3 أعمال فقط والباقي يُحذف للأبد! ماذا تختار؟',
      '',
      'اكتب أرقام اختياراتك الـ 3 في التعليقات! 👇',
      `تابعنا للمزيد: ${handle}`,
      '#تحدي_الأنمي #بينجو_الأنمي #OtakuFlQma',
    ].join('\n');
  }

  if (config.kind === 'tournament_bracket') {
    const champ = config.items[config.championSlot];
    const champTitle = champ ? getDisplayTitle(champ).primary : '';
    return [
      `🏆 ${config.title} (${config.size} أعمال)`,
      config.subtitle || 'من سيفوز باللقب ويتوج بالمركز الأول؟',
      '',
      'اكتب توقعك للنهائي والبطل في التعليقات! 👇',
      'شجرة البطولة الكاملة مع البطل في الشريحة الثانية ⬅️',
      champTitle ? `\n(بطل البطولة المتوقع: ${champTitle})` : '',
      `تابعنا للمزيد: ${handle}`,
      '#بطولة_الأنمي #تحدي_الأنمي #OtakuFlQma',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (config.kind === 'trivia_quiz') {
    const answerLetter = config.mode === 'true_false'
      ? config.options[config.correctIndex] || 'صح'
      : `${['A', 'B', 'C', 'D'][config.correctIndex] || 'A'}: ${config.options[config.correctIndex] || ''}`;
    return [
      `🧠 اختبار معلومات الأنمي (${config.difficultyLabel || 'متوسط'})`,
      config.question,
      '',
      ...config.options.map((opt, idx) =>
        config.mode === 'true_false' ? `• ${opt}` : `${['A', 'B', 'C', 'D'][idx]}) ${opt}`
      ),
      '',
      'اكتب إجابتك في التعليقات ثم مرّر للتأكد! ⬅️👇',
      `(الإجابة الصحيحة: ${answerLetter})`,
      `تابعنا للمزيد: ${handle}`,
      '#كويز_الأنمي #معلومات_الأنمي #OtakuFlQma',
    ].join('\n');
  }

  return [
    `⚡ ${config.title} — ${config.subtitle}`,
    '',
    'شاركنا اختياراتك في كل جولة (أو ب) بالتعليقات! 👇',
    `تابعنا للمزيد: ${handle}`,
    '#هذا_أو_ذاك #تحدي_الأنمي #OtakuFlQma',
  ].join('\n');
}

export function getSeasonShortYearLabel(season: SeasonName, year: number): string {
  const names: Record<SeasonName, string> = {
    WINTER: 'شتاء',
    SPRING: 'ربيع',
    SUMMER: 'صيف',
    FALL: 'خريف',
  };
  return `${names[season]} ${year}`;
}
