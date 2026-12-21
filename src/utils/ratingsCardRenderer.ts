import {
  canvasToPngResult,
  createStudioCanvas,
  drawImageCoverTop,
  drawRoundedRect,
  ensureStudioFontsLoaded,
  fillTextCenteredExact,
  fillTextRightExact,
  getBodyFontForPreset,
  getDisplayFontForPreset,
  hexToRgba,
  isolateLtr,
  loadImageSmart,
  OFFICIAL_LOGO_URL,
  paintStudioBackground,
  STUDIO_MONO_FONT_FAMILY,
  truncateTextToWidth,
  wrapTextLines,
} from './canvasHelpers';
import {
  resolveStudioStyle,
  STUDIO_THEME_PALETTES,
  type SocialAspectPreset,
  type StudioStyleConfig,
  type StudioThemeId,
} from './socialStudioTypes';

export type RatingsCardLayout =
  | 'scoreboard'
  | 'hero_overlay'
  | 'editorial_split'
  | 'comparison_bars';

export type RatingsPlatformKey = 'anilist' | 'mal' | 'imdb' | 'crunchyroll' | 'rotten_tomatoes';

export interface PlatformRatingEntry {
  enabled: boolean;
  /** Score normalized out of 10 (e.g., 8.7). For Rotten Tomatoes, 0..100 or 0..10 both supported. */
  score: number | null;
  /** Optional vote count label (e.g., "145K تقييم"). */
  votesText?: string;
  /** Optional rank label (e.g., "#12"). */
  rankText?: string;
  /** AniList / Rotten Tomatoes: render as percentage (e.g., "87%") instead of "8.7 / 10". */
  displayAsPercent?: boolean;
}

export interface RatingsCardConfig {
  layout: RatingsCardLayout;
  animeTitle: string;
  englishTitle?: string;
  posterImageUrl: string | null;
  bannerImageUrl?: string | null;
  badgeText: string;
  subtitleNote?: string;
  formatLabel?: string;
  yearLabel?: string;
  studioName?: string;
  episodesLabel?: string;
  ctaText?: string;
  sourceNote?: string;
  anilist: PlatformRatingEntry;
  mal: PlatformRatingEntry;
  imdb: PlatformRatingEntry;
  crunchyroll?: PlatformRatingEntry;
  rottenTomatoes?: PlatformRatingEntry;
  showAverageCard: boolean;
  showProgressBars: boolean;
  showVerdictTag: boolean;
  verdictOverride?: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style: StudioStyleConfig;
  brand: {
    customLogoUrl?: string | null;
    socialHandle?: string;
    socialPlatforms?: string[];
  };
}

export interface RatingsPlatformMeta {
  key: RatingsPlatformKey;
  shortName: string;
  fullName: string;
  color: string;
  accentBg: string;
  badgeBg: string;
  badgeTextColor: string;
}

export const RATINGS_PLATFORM_META: Record<RatingsPlatformKey, RatingsPlatformMeta> = {
  anilist: {
    key: 'anilist',
    shortName: 'AniList',
    fullName: 'AniList',
    color: '#02A9FF',
    accentBg: 'rgba(2, 169, 255, 0.14)',
    badgeBg: '#02A9FF',
    badgeTextColor: '#FFFFFF',
  },
  mal: {
    key: 'mal',
    shortName: 'MAL',
    fullName: 'MyAnimeList',
    color: '#4F7DF3',
    accentBg: 'rgba(46, 81, 162, 0.24)',
    badgeBg: '#2E51A2',
    badgeTextColor: '#FFFFFF',
  },
  imdb: {
    key: 'imdb',
    shortName: 'IMDb',
    fullName: 'IMDb',
    color: '#F5C518',
    accentBg: 'rgba(245, 197, 24, 0.16)',
    badgeBg: '#F5C518',
    badgeTextColor: '#121212',
  },
  crunchyroll: {
    key: 'crunchyroll',
    shortName: 'CR',
    fullName: 'Crunchyroll',
    color: '#F47521',
    accentBg: 'rgba(244, 117, 33, 0.16)',
    badgeBg: '#F47521',
    badgeTextColor: '#FFFFFF',
  },
  rotten_tomatoes: {
    key: 'rotten_tomatoes',
    shortName: 'RT',
    fullName: 'Rotten Tomatoes',
    color: '#FA320A',
    accentBg: 'rgba(250, 50, 10, 0.16)',
    badgeBg: '#FA320A',
    badgeTextColor: '#FFFFFF',
  },
};

export interface ActivePlatformItem {
  meta: RatingsPlatformMeta;
  score: number | null;
  displayValue: string;
  scaleLabel: string;
  votesText: string;
  rankText: string;
}

function clampScore(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  const normalized = value > 10 ? value / 10 : value;
  return Math.max(0.1, Math.min(10, Math.round(normalized * 100) / 100));
}

export function getActivePlatforms(config: RatingsCardConfig): ActivePlatformItem[] {
  const list: Array<{ key: RatingsPlatformKey; entry: PlatformRatingEntry | undefined }> = [
    { key: 'anilist', entry: config.anilist },
    { key: 'mal', entry: config.mal },
    { key: 'imdb', entry: config.imdb },
    { key: 'crunchyroll', entry: config.crunchyroll },
    { key: 'rotten_tomatoes', entry: config.rottenTomatoes },
  ];

  return list
    .filter((x): x is { key: RatingsPlatformKey; entry: PlatformRatingEntry } =>
      Boolean(x.entry && x.entry.enabled)
    )
    .map(({ key, entry }) => {
      const meta = RATINGS_PLATFORM_META[key];
      const score = clampScore(entry.score);
      const asPercent =
        key === 'rotten_tomatoes'
          ? entry.displayAsPercent !== false
          : key === 'anilist' && Boolean(entry.displayAsPercent);
      return {
        meta,
        score,
        displayValue:
          score === null
            ? '—'
            : asPercent
              ? `${Math.round(score * 10)}%`
              : score.toFixed(1),
        scaleLabel:
          score === null
            ? 'قيد التقييم'
            : asPercent
              ? key === 'rotten_tomatoes'
                ? 'الطماطم'
                : 'نسبة الرضا'
              : 'من 10',
        votesText: (entry.votesText || '').trim(),
        rankText: (entry.rankText || '').trim(),
      };
    });
}

export function computeUnifiedAverage(config: RatingsCardConfig): number | null {
  const active = getActivePlatforms(config)
    .map((p) => p.score)
    .filter((s): s is number => s !== null && Number.isFinite(s));
  if (active.length === 0) return null;
  const avg = active.reduce((acc, v) => acc + v, 0) / active.length;
  return Math.round(avg * 100) / 100;
}

export function getVerdictForScore(score: number | null): { label: string; color: string } {
  if (score === null) return { label: 'بانتظار اكتمال التقييمات', color: '#94A3B8' };
  if (score >= 9.0) return { label: 'تحفة فنية استثنائية 👑', color: '#F5C518' };
  if (score >= 8.5) return { label: 'أسطوري · لا يُفوّت 🔥', color: '#FB7185' };
  if (score >= 8.0) return { label: 'ممتاز جداً · يستحق المشاهدة ⭐', color: '#34D399' };
  if (score >= 7.2) return { label: 'جيد جداً وممتع 👍', color: '#38BDF8' };
  if (score >= 6.5) return { label: 'مقبول للمهتمين بالتصنيف', color: '#FBBF24' };
  return { label: 'متوسط · شاهد الحكم قبل المتابعة', color: '#F87171' };
}

function measureLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
  maxWidth: number,
  maxLines: number
): string[] {
  if (!text.trim()) return [];
  ctx.save();
  ctx.font = font;
  const lines = wrapTextLines(ctx, text, maxWidth, maxLines);
  ctx.restore();
  return lines;
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchorX: number,
  topY: number,
  align: 'left' | 'right' | 'center',
  options: {
    bg: string;
    border: string;
    textColor: string;
    fontSize: number;
    height: number;
    padX?: number;
    maxWidth?: number;
    fontFamily: string;
  }
): { x: number; w: number } {
  const padX = options.padX ?? 20;
  ctx.save();
  ctx.font = `800 ${options.fontSize}px ${options.fontFamily}`;
  const safe = truncateTextToWidth(ctx, text, (options.maxWidth ?? 460) - padX * 2);
  const w = Math.min(options.maxWidth ?? 460, Math.max(options.height + 20, ctx.measureText(safe).width + padX * 2));
  const x = align === 'right' ? anchorX - w : align === 'center' ? anchorX - w / 2 : anchorX;

  drawRoundedRect(ctx, x, topY, w, options.height, options.height / 2);
  ctx.fillStyle = options.bg;
  ctx.fill();
  ctx.strokeStyle = options.border;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = options.textColor;
  fillTextCenteredExact(ctx, safe, x + w / 2, topY + options.height / 2 + 1, w - padX);
  ctx.restore();
  return { x, w };
}

function drawPlatformBrandTag(
  ctx: CanvasRenderingContext2D,
  meta: RatingsPlatformMeta,
  x: number,
  y: number,
  h: number
): number {
  ctx.save();
  const isImdb = meta.key === 'imdb';
  ctx.font = `${isImdb ? '900' : '800'} ${Math.round(h * 0.52)}px ${STUDIO_MONO_FONT_FAMILY}`;
  const label = meta.shortName;
  const padX = isImdb ? 14 : 16;
  const w = Math.max(isImdb ? 76 : 86, ctx.measureText(label).width + padX * 2);

  drawRoundedRect(ctx, x, y, w, h, isImdb ? 8 : Math.round(h / 2));
  ctx.fillStyle = meta.badgeBg;
  ctx.fill();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = meta.badgeTextColor;
  fillTextCenteredExact(ctx, isolateLtr(label), x + w / 2, y + h / 2 + 1, w - 10);
  ctx.restore();
  return w;
}

async function drawRatingsBrandMark(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  topY: number,
  maxH: number,
  customLogoUrl: string | null | undefined,
  style: StudioStyleConfig,
  align: 'left' | 'right' = 'right'
): Promise<number> {
  if (!style.showLogo) return 0;
  const logoImg = await loadImageSmart(customLogoUrl || OFFICIAL_LOGO_URL);
  if (logoImg && logoImg.height > 0) {
    const targetW = Math.min(200, (logoImg.width / logoImg.height) * maxH);
    const drawX = align === 'right' ? anchorX - targetW : anchorX;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 14;
    ctx.drawImage(logoImg, drawX, topY, targetW, maxH);
    ctx.restore();
    return targetW;
  }
  const ff = getDisplayFontForPreset(style.fontPreset);
  ctx.save();
  ctx.font = `800 ${Math.round(maxH * 0.46)}px ${ff}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  if (align === 'right') {
    fillTextRightExact(ctx, 'OtakuFlQma', anchorX, topY + maxH / 2, 220);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText('OtakuFlQma', anchorX, topY + maxH / 2, 220);
  }
  ctx.restore();
  return 150;
}

function drawPosterPlaceholder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accentHex: string,
  secondaryHex: string,
  displayFont: string
): void {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, hexToRgba(accentHex, 0.25));
  g.addColorStop(0.55, '#1A1F2A');
  g.addColorStop(1, '#0F1218');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);

  ctx.save();
  ctx.strokeStyle = hexToRgba(secondaryHex, 0.3);
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  drawRoundedRect(ctx, x + 18, y + 18, w - 36, h - 36, 14);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = hexToRgba(secondaryHex, 0.9);
  ctx.font = `800 ${Math.max(18, Math.round(Math.min(w, h) * 0.08))}px ${displayFont}`;
  fillTextCenteredExact(ctx, 'بوستر الأنمي', x + w / 2, y + h / 2 - 14, w - 40);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = `600 ${Math.max(14, Math.round(Math.min(w, h) * 0.05))}px ${displayFont}`;
  fillTextCenteredExact(ctx, 'اختر أنمي أو ارفع صورة', x + w / 2, y + h / 2 + 20, w - 40);
  ctx.restore();
}

function drawRatingsFooter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  handle: string | undefined,
  platforms: string[] | undefined,
  accentHex: string,
  showFooter: boolean
): void {
  if (!showFooter) return;
  const safeHandle = (handle || '@OtakuFlQma').trim() || '@OtakuFlQma';
  const safePlatforms = (
    platforms && platforms.length > 0 ? platforms : ['Facebook', 'Instagram', 'Threads']
  ).join('  ·  ');
  const y = height - 40;

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(54, y - 28);
  ctx.lineTo(width - 54, y - 28);
  ctx.stroke();

  ctx.fillStyle = accentHex;
  drawRoundedRect(ctx, width / 2 - 44, y - 30, 88, 3.5, 2);
  ctx.fill();

  ctx.textBaseline = 'middle';
  ctx.font = `700 17px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  fillTextCenteredExact(
    ctx,
    isolateLtr(`${safeHandle}   ·   ${safePlatforms}`),
    width / 2,
    y + 2,
    width - 108
  );
  ctx.restore();
}

function drawAverageSummaryBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  average: number | null,
  verdictLabel: string,
  verdictColor: string,
  showVerdict: boolean,
  displayFont: string,
  bodyFont: string,
  accentHex: string,
  radius: number
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, hexToRgba(accentHex, 0.24));
  g.addColorStop(0.55, 'rgba(20, 24, 34, 0.94)');
  g.addColorStop(1, hexToRgba(verdictColor, 0.2));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = hexToRgba(verdictColor, 0.68);
  ctx.lineWidth = 2;
  ctx.stroke();

  const scoreStr = average !== null ? average.toFixed(2) : '—';
  // Left side score box
  const scoreBoxW = Math.min(180, w * 0.34);
  drawRoundedRect(ctx, x + 12, y + 10, scoreBoxW, h - 20, Math.max(10, radius - 4));
  ctx.fillStyle = 'rgba(10, 12, 18, 0.78)';
  ctx.fill();
  ctx.strokeStyle = hexToRgba(verdictColor, 0.55);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(Math.min(44, h * 0.52))}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = verdictColor;
  fillTextCenteredExact(ctx, isolateLtr(scoreStr), x + 12 + scoreBoxW / 2, y + h * 0.45, scoreBoxW - 14);

  ctx.font = `700 ${Math.max(12, Math.round(h * 0.17))}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  fillTextCenteredExact(ctx, isolateLtr('/ 10.0'), x + 12 + scoreBoxW / 2, y + h * 0.78, scoreBoxW - 14);

  // Right side Arabic label & verdict
  const textRight = x + w - 22;
  const textMaxW = w - scoreBoxW - 50;
  if (showVerdict && verdictLabel) {
    ctx.font = `800 ${Math.max(17, Math.round(h * 0.27))}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextRightExact(ctx, 'المتوسط الموحّد للمنصات', textRight, y + h * 0.34, textMaxW);

    ctx.font = `700 ${Math.max(15, Math.round(h * 0.24))}px ${bodyFont}`;
    ctx.fillStyle = verdictColor;
    fillTextRightExact(ctx, truncateTextToWidth(ctx, verdictLabel, textMaxW), textRight, y + h * 0.69, textMaxW);
  } else {
    ctx.font = `800 ${Math.max(20, Math.round(h * 0.31))}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextRightExact(ctx, 'المتوسط الموحّد للمنصات', textRight, y + h / 2 + 1, textMaxW);
  }
  ctx.restore();
}

function drawPlatformCard(
  ctx: CanvasRenderingContext2D,
  item: ActivePlatformItem,
  x: number,
  y: number,
  w: number,
  h: number,
  displayFont: string,
  bodyFont: string,
  cardBg: string,
  radius: number,
  showProgressBar: boolean
): void {
  const { meta, score, displayValue, scaleLabel, votesText, rankText } = item;
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = hexToRgba(meta.color, 0.65);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Top colored stripe
  ctx.fillStyle = meta.color;
  drawRoundedRect(ctx, x + 16, y + 6, w - 32, 4, 2);
  ctx.fill();

  // Brand tag centered at top
  const tagH = Math.min(34, Math.max(26, Math.round(h * 0.17)));
  const tagTopY = y + 20;
  ctx.font = `${meta.key === 'imdb' ? '900' : '800'} ${Math.round(tagH * 0.56)}px ${STUDIO_MONO_FONT_FAMILY}`;
  const tagW = Math.min(w - 28, Math.max(82, ctx.measureText(meta.shortName).width + 32));
  drawRoundedRect(ctx, x + (w - tagW) / 2, tagTopY, tagW, tagH, meta.key === 'imdb' ? 8 : tagH / 2);
  ctx.fillStyle = meta.badgeBg;
  ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = meta.badgeTextColor;
  fillTextCenteredExact(ctx, isolateLtr(meta.shortName), x + w / 2, tagTopY + tagH / 2 + 1, tagW - 12);

  // Giant score number
  const scoreFontSize = Math.round(Math.min(62, Math.max(38, h * 0.3)));
  const scoreY = y + h * (showProgressBar ? 0.49 : 0.54);
  ctx.font = `900 ${scoreFontSize}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(ctx, isolateLtr(displayValue), x + w / 2, scoreY, w - 24);

  // Scale caption
  ctx.font = `700 ${Math.max(13, Math.round(h * 0.085))}px ${bodyFont}`;
  ctx.fillStyle = meta.color;
  fillTextCenteredExact(ctx, scaleLabel, x + w / 2, scoreY + scoreFontSize * 0.52 + 8, w - 24);

  // Progress bar
  if (showProgressBar) {
    const barW = w - 38;
    const barH = 8;
    const barX = x + 19;
    const barY = y + h - (votesText || rankText ? 48 : 26);
    drawRoundedRect(ctx, barX, barY, barW, barH, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    if (score !== null) {
      const pct = Math.max(0.04, Math.min(1, score / 10));
      drawRoundedRect(ctx, barX, barY, Math.max(barH, barW * pct), barH, 4);
      ctx.fillStyle = meta.color;
      ctx.fill();
    }
  }

  // Optional votes / rank line
  const subParts = [rankText, votesText].filter(Boolean);
  if (subParts.length > 0) {
    ctx.font = `600 ${Math.max(12, Math.round(h * 0.075))}px ${displayFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, subParts.join(' · '), w - 22),
      x + w / 2,
      y + h - 22,
      w - 22
    );
  }
  ctx.restore();
}

function drawHorizontalPlatformRow(
  ctx: CanvasRenderingContext2D,
  item: ActivePlatformItem,
  x: number,
  y: number,
  w: number,
  h: number,
  displayFont: string,
  bodyFont: string,
  cardBg: string,
  radius: number,
  showProgressBar: boolean
): void {
  const { meta, score, displayValue, votesText, rankText } = item;
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = hexToRgba(meta.color, 0.58);
  ctx.lineWidth = 1.75;
  ctx.stroke();

  // Left side colored score accent strip
  ctx.fillStyle = meta.color;
  drawRoundedRect(ctx, x + w - 7, y + 10, 4, h - 20, 2);
  ctx.fill();

  const tagH = Math.min(34, Math.max(26, Math.round(h * 0.42)));
  const topRowY = y + (showProgressBar ? Math.round(h * 0.14) : Math.round((h - tagH) / 2));

  // Right-side brand badge
  const tempFont = `${meta.key === 'imdb' ? '900' : '800'} ${Math.round(tagH * 0.52)}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.font = tempFont;
  const estTagW = Math.max(meta.key === 'imdb' ? 76 : 86, ctx.measureText(meta.shortName).width + 30);
  drawPlatformBrandTag(ctx, meta, x + w - 20 - estTagW, topRowY, tagH);

  // Full platform name + optional meta next to tag
  const metaRight = x + w - 32 - estTagW;
  const scoreAreaW = Math.min(148, w * 0.3);
  const subText = [rankText, votesText].filter(Boolean).join(' · ');

  ctx.textBaseline = 'middle';
  if (subText) {
    ctx.font = `700 ${Math.max(13, Math.round(h * 0.19))}px ${bodyFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    fillTextRightExact(
      ctx,
      truncateTextToWidth(ctx, subText, Math.max(60, metaRight - (x + scoreAreaW + 18))),
      metaRight,
      topRowY + tagH / 2 + 1,
      Math.max(60, metaRight - (x + scoreAreaW + 18))
    );
  }

  // Left-side Score
  ctx.font = `900 ${Math.round(Math.min(40, Math.max(26, h * 0.45)))}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  const scoreLabel =
    meta.key === 'anilist' && displayValue.endsWith('%') ? displayValue : `${displayValue}`;
  ctx.fillText(isolateLtr(scoreLabel), x + 20, topRowY + tagH / 2 + 1);

  if (!displayValue.endsWith('%') && score !== null) {
    const numW = ctx.measureText(isolateLtr(scoreLabel)).width;
    ctx.font = `700 ${Math.max(13, Math.round(h * 0.18))}px ${displayFont}`;
    ctx.fillStyle = meta.color;
    ctx.fillText('/10', x + 24 + numW, topRowY + tagH / 2 + 5);
  }

  // Bottom progress bar
  if (showProgressBar) {
    const barW = w - 42;
    const barH = 9;
    const barX = x + 20;
    const barY = y + h - 22;
    drawRoundedRect(ctx, barX, barY, barW, barH, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    if (score !== null) {
      const pct = Math.max(0.04, Math.min(1, score / 10));
      drawRoundedRect(ctx, barX, barY, Math.max(barH, barW * pct), barH, 5);
      ctx.fillStyle = meta.color;
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawScoreGaugeRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  score: number | null,
  ringColor: string,
  bodyFont: string
): void {
  const strokeW = Math.max(12, Math.round(radius * 0.16));
  ctx.save();
  // Outer soft glow
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(12, 16, 24, 0.88)';
  ctx.fill();
  ctx.lineWidth = strokeW;
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.stroke();

  if (score !== null) {
    const pct = Math.max(0.03, Math.min(1, score / 10));
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
    ctx.strokeStyle = ringColor;
    ctx.lineCap = 'round';
    ctx.lineWidth = strokeW;
    ctx.shadowColor = hexToRgba(ringColor, 0.5);
    ctx.shadowBlur = 18;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(radius * 0.54)}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(ctx, isolateLtr(score !== null ? score.toFixed(1) : '—'), cx, cy - radius * 0.08, radius * 1.45);

  ctx.font = `700 ${Math.max(13, Math.round(radius * 0.17))}px ${bodyFont}`;
  ctx.fillStyle = ringColor;
  fillTextCenteredExact(ctx, 'المتوسط / 10', cx, cy + radius * 0.36, radius * 1.4);
  ctx.restore();
}

export async function renderRatingsCardCanvas(
  config: RatingsCardConfig
): Promise<{ blob: Blob; dataUrl: string }> {
  await ensureStudioFontsLoaded();
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#F2D27A';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);
  const cardRadius = Math.max(12, resolved.cardRadius);

  const [posterImg, bannerImg] = await Promise.all([
    loadImageSmart(config.posterImageUrl),
    config.bannerImageUrl ? loadImageSmart(config.bannerImageUrl) : Promise.resolve(null),
  ]);

  const activePlatforms = getActivePlatforms(config);
  const average = computeUnifiedAverage(config);
  const autoVerdict = getVerdictForScore(average);
  const verdictLabel = (config.verdictOverride || '').trim() || autoVerdict.label;
  const verdictColor = autoVerdict.color;

  const titleText = (config.animeTitle || '').trim() || 'اسم الأنمي';
  const engSub = (config.englishTitle || '').trim();
  const badgeText = (config.badgeText || '').trim() || 'تقييمات الأنمي · AniList · MAL · IMDb';
  const subtitleNote = (config.subtitleNote || '').trim();
  const metaLine = [
    (config.formatLabel || '').trim(),
    (config.yearLabel || '').trim(),
    (config.studioName || '').trim(),
    (config.episodesLabel || '').trim(),
  ]
    .filter(Boolean)
    .join('  ·  ');
  const ctaText = (config.ctaText || '').trim();
  const sourceNote = (config.sourceNote || '').trim();

  const footerReserve = resolved.showFooter ? 88 : 42;
  const padX = isSquare ? 48 : 56;
  const contentW = width - padX * 2;
  const rightX = width - padX;

  // -----------------------------------------------------------------------
  // LAYOUT 1: hero_overlay (Full-Bleed Poster + Floating Glass Scoreboard)
  // -----------------------------------------------------------------------
  if (config.layout === 'hero_overlay') {
    await paintStudioBackground(ctx, width, height, config.theme, {
      useTextureImage: false,
      style: config.style,
    });
    const bgHero = posterImg || bannerImg;
    if (bgHero) {
      drawImageCoverTop(ctx, bgHero, 0, 0, width, height, 0.14);
    } else {
      drawPosterPlaceholder(ctx, 40, 120, width - 80, height * 0.48, accentHex, secondaryHex, displayFont);
    }

    // Top fade for logo & badge
    const topFade = ctx.createLinearGradient(0, 0, 0, 220);
    topFade.addColorStop(0, 'rgba(8, 10, 16, 0.85)');
    topFade.addColorStop(1, 'rgba(8, 10, 16, 0)');
    ctx.fillStyle = topFade;
    ctx.fillRect(0, 0, width, 220);

    // Pre-measure bottom stack strictly top-to-bottom
    const titleSize = isStory ? 54 : isSquare ? 36 : 46;
    const titleFont = `900 ${titleSize}px ${displayFont}`;
    const titleLineH = Math.round(titleSize * 1.44);
    const titleLines = measureLines(ctx, titleText, titleFont, contentW, 2);

    const engH = engSub ? (isSquare ? 26 : 30) : 0;
    const metaH = metaLine ? (isSquare ? 26 : 30) : 0;
    const cardsH = activePlatforms.length > 0 ? (isStory ? 200 : isSquare ? 156 : 186) : 0;
    const avgH = config.showAverageCard ? (isSquare ? 78 : 92) : 0;
    const ctaH = ctaText ? (isSquare ? 28 : 34) : 0;
    const srcH = sourceNote ? 24 : 0;

    const g1 = engSub ? 6 : 0;
    const g2 = metaLine ? 8 : 0;
    const g3 = cardsH > 0 ? (isSquare ? 18 : 24) : 0;
    const g4 = avgH > 0 ? (isSquare ? 14 : 18) : 0;
    const g5 = ctaText ? (isSquare ? 16 : 20) : 0;
    const g6 = sourceNote && ctaText ? 6 : 0;

    const totalH =
      titleLines.length * titleLineH +
      g1 + engH +
      g2 + metaH +
      g3 + cardsH +
      g4 + avgH +
      g5 + ctaH +
      g6 + srcH;

    const stackTop = height - footerReserve - (isSquare ? 16 : 22) - totalH;
    const scrimStart = Math.max(120, stackTop - (isStory ? 240 : isSquare ? 150 : 190));
    const botFade = ctx.createLinearGradient(0, scrimStart, 0, height);
    botFade.addColorStop(0, 'rgba(8, 10, 16, 0)');
    botFade.addColorStop(0.28, 'rgba(8, 10, 16, 0.78)');
    botFade.addColorStop(0.55, 'rgba(8, 10, 16, 0.94)');
    botFade.addColorStop(1, 'rgba(8, 10, 16, 0.99)');
    ctx.fillStyle = botFade;
    ctx.fillRect(0, scrimStart, width, height - scrimStart);

    // Header row
    const headerTop = isSquare ? 24 : 30;
    const logoH = isSquare ? 56 : 68;
    const badgeH = isSquare ? 38 : 42;
    await drawRatingsBrandMark(ctx, rightX, headerTop, logoH, config.brand.customLogoUrl, resolved, 'right');
    drawBadgePill(ctx, badgeText, padX, headerTop + (logoH - badgeH) / 2, 'left', {
      bg: 'rgba(12, 16, 24, 0.85)',
      border: secondaryHex,
      textColor: '#FFFFFF',
      fontSize: isSquare ? 15 : 17,
      height: badgeH,
      maxWidth: 420,
      fontFamily: displayFont,
    });

    let cy = stackTop;
    ctx.textBaseline = 'middle';
    ctx.font = titleFont;
    ctx.fillStyle = '#FFFFFF';
    for (const line of titleLines) {
      fillTextRightExact(ctx, line, rightX, cy + titleLineH / 2, contentW);
      cy += titleLineH;
    }

    if (engSub) {
      cy += g1;
      ctx.font = `700 ${isSquare ? 16 : 19}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = secondaryHex;
      fillTextRightExact(ctx, truncateTextToWidth(ctx, isolateLtr(engSub), contentW), rightX, cy + engH / 2, contentW);
      cy += engH;
    }

    if (metaLine) {
      cy += g2;
      ctx.font = `600 ${isSquare ? 15 : 18}px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      fillTextRightExact(ctx, truncateTextToWidth(ctx, metaLine, contentW), rightX, cy + metaH / 2, contentW);
      cy += metaH;
    }

    if (cardsH > 0) {
      cy += g3;
      const gap = 16;
      const cw = (contentW - gap * (activePlatforms.length - 1)) / activePlatforms.length;
      activePlatforms.forEach((p, idx) => {
        const cx = rightX - (idx + 1) * cw - idx * gap;
        drawPlatformCard(
          ctx,
          p,
          cx,
          cy,
          cw,
          cardsH,
          displayFont,
          bodyFont,
          'rgba(16, 20, 29, 0.9)',
          cardRadius,
          config.showProgressBars
        );
      });
      cy += cardsH;
    }

    if (avgH > 0) {
      cy += g4;
      drawAverageSummaryBar(
        ctx,
        padX,
        cy,
        contentW,
        avgH,
        average,
        verdictLabel,
        verdictColor,
        config.showVerdictTag,
        displayFont,
        bodyFont,
        accentHex,
        cardRadius
      );
      cy += avgH;
    }

    if (ctaText) {
      cy += g5;
      ctx.font = `800 ${isSquare ? 17 : 20}px ${displayFont}`;
      ctx.fillStyle = secondaryHex;
      fillTextRightExact(ctx, truncateTextToWidth(ctx, ctaText, contentW), rightX, cy + ctaH / 2, contentW);
      cy += ctaH;
    }

    if (sourceNote) {
      cy += g6;
      ctx.font = `600 14px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      fillTextRightExact(ctx, truncateTextToWidth(ctx, sourceNote, contentW), rightX, cy + srcH / 2, contentW);
    }

    drawRatingsFooter(ctx, width, height, config.brand.socialHandle, config.brand.socialPlatforms, accentHex, resolved.showFooter);
    return canvasToPngResult(canvas);
  }

  // Paint common studio background for the remaining 3 layouts
  await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });

  if ((bannerImg || posterImg) && !resolved.customBgImageUrl) {
    ctx.save();
    ctx.globalAlpha = 0.14;
    drawImageCoverTop(ctx, (bannerImg || posterImg)!, 0, 0, width, height, 0.25);
    ctx.restore();
    const veil = ctx.createLinearGradient(0, 0, 0, height);
    veil.addColorStop(0, 'rgba(12, 14, 20, 0.88)');
    veil.addColorStop(0.5, 'rgba(12, 14, 20, 0.82)');
    veil.addColorStop(1, 'rgba(10, 12, 18, 0.96)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, width, height);
  }

  // Common Header Row
  const headerTop = isSquare ? 40 : 48;
  const logoH = isSquare ? 56 : 68;
  const badgeH = isSquare ? 36 : 42;
  await drawRatingsBrandMark(ctx, rightX, headerTop, logoH, config.brand.customLogoUrl, resolved, 'right');
  drawBadgePill(ctx, badgeText, padX, headerTop + (logoH - badgeH) / 2, 'left', {
    bg: hexToRgba(accentHex, 0.26),
    border: secondaryHex,
    textColor: '#FFFFFF',
    fontSize: isSquare ? 15 : 17,
    height: badgeH,
    maxWidth: 440,
    fontFamily: displayFont,
  });

  const bodyTop = headerTop + logoH + (isSquare ? 18 : 26);
  const bodyBottom = height - footerReserve - (isSquare ? 14 : 20);

  // -----------------------------------------------------------------------
  // LAYOUT 2: editorial_split (Poster + Stacked Platform Meter Rows)
  // -----------------------------------------------------------------------
  if (config.layout === 'editorial_split') {
    if (isStory) {
      const availH = bodyBottom - bodyTop;
      const posterH = Math.round(availH * 0.36);
      const posterW = Math.round(Math.min(contentW, posterH * 0.78));
      const posterX = (width - posterW) / 2;

      ctx.save();
      drawRoundedRect(ctx, posterX, bodyTop, posterW, posterH, cardRadius);
      ctx.clip();
      if (posterImg) drawImageCoverTop(ctx, posterImg, posterX, bodyTop, posterW, posterH, 0.14);
      else drawPosterPlaceholder(ctx, posterX, bodyTop, posterW, posterH, accentHex, secondaryHex, displayFont);
      ctx.restore();
      ctx.strokeStyle = hexToRgba(secondaryHex, 0.75);
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, posterX, bodyTop, posterW, posterH, cardRadius);
      ctx.stroke();

      let cy = bodyTop + posterH + 26;
      const titleFont = `900 46px ${displayFont}`;
      const titleLines = measureLines(ctx, titleText, titleFont, contentW, 2);
      ctx.textBaseline = 'middle';
      ctx.font = titleFont;
      ctx.fillStyle = '#FFFFFF';
      for (const l of titleLines) {
        fillTextCenteredExact(ctx, l, width / 2, cy + 32, contentW);
        cy += 64;
      }
      if (engSub) {
        ctx.font = `700 19px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = secondaryHex;
        fillTextCenteredExact(ctx, truncateTextToWidth(ctx, isolateLtr(engSub), contentW), width / 2, cy + 12, contentW);
        cy += 34;
      }
      if (metaLine) {
        ctx.font = `600 18px ${bodyFont}`;
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        fillTextCenteredExact(ctx, truncateTextToWidth(ctx, metaLine, contentW), width / 2, cy + 12, contentW);
        cy += 38;
      }
      cy += 12;

      const rowH = 92;
      const rowGap = 16;
      activePlatforms.forEach((p) => {
        if (cy + rowH <= bodyBottom - 160) {
          drawHorizontalPlatformRow(ctx, p, padX, cy, contentW, rowH, displayFont, bodyFont, palette.cardBg, cardRadius, config.showProgressBars);
          cy += rowH + rowGap;
        }
      });

      if (config.showAverageCard && cy + 92 <= bodyBottom - 62) {
        cy += 8;
        drawAverageSummaryBar(ctx, padX, cy, contentW, 96, average, verdictLabel, verdictColor, config.showVerdictTag, displayFont, bodyFont, accentHex, cardRadius);
      }

      if (ctaText) {
        ctx.font = `800 22px ${displayFont}`;
        ctx.fillStyle = secondaryHex;
        fillTextCenteredExact(ctx, truncateTextToWidth(ctx, ctaText, contentW), width / 2, bodyBottom - (sourceNote ? 36 : 12), contentW);
      }
      if (sourceNote) {
        ctx.font = `600 15px ${bodyFont}`;
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        fillTextCenteredExact(ctx, truncateTextToWidth(ctx, sourceNote, contentW), width / 2, bodyBottom - 10, contentW);
      }
    } else {
      const areaH = bodyBottom - bodyTop;
      const posterW = Math.round(contentW * (isSquare ? 0.42 : 0.45));
      const posterX = padX;
      const infoX = posterX + posterW + 30;
      const infoW = rightX - infoX;

      ctx.save();
      drawRoundedRect(ctx, posterX, bodyTop, posterW, areaH, cardRadius);
      ctx.clip();
      if (posterImg) drawImageCoverTop(ctx, posterImg, posterX, bodyTop, posterW, areaH, 0.14);
      else drawPosterPlaceholder(ctx, posterX, bodyTop, posterW, areaH, accentHex, secondaryHex, displayFont);
      ctx.restore();
      ctx.strokeStyle = hexToRgba(secondaryHex, 0.78);
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, posterX, bodyTop, posterW, areaH, cardRadius);
      ctx.stroke();

      // Right column pre-measured stack
      const titleSize = isSquare ? 31 : 39;
      const titleFont = `900 ${titleSize}px ${displayFont}`;
      const titleLineH = Math.round(titleSize * 1.44);
      const titleLines = measureLines(ctx, titleText, titleFont, infoW, 2);

      const engH = engSub ? 28 : 0;
      const metaH = metaLine ? 28 : 0;
      const noteFont = `500 ${isSquare ? 15 : 18}px ${bodyFont}`;
      const noteLineH = isSquare ? 24 : 28;
      const noteLines = measureLines(ctx, subtitleNote, noteFont, infoW, 2);

      const rowH = isSquare ? 78 : 88;
      const rowGap = isSquare ? 12 : 16;
      const rowsH = activePlatforms.length > 0 ? activePlatforms.length * rowH + (activePlatforms.length - 1) * rowGap : 0;
      const avgH = config.showAverageCard ? (isSquare ? 78 : 92) : 0;

      const totalH =
        titleLines.length * titleLineH +
        (engSub ? 6 + engH : 0) +
        (metaLine ? 8 + metaH : 0) +
        (noteLines.length > 0 ? 12 + noteLines.length * noteLineH : 0) +
        (rowsH > 0 ? 22 + rowsH : 0) +
        (avgH > 0 ? 18 + avgH : 0);

      const bottomReserve = (ctaText ? 34 : 0) + (sourceNote ? 24 : 0) + 12;
      let cy = bodyTop + Math.max(0, Math.round((areaH - bottomReserve - totalH) * 0.42));

      ctx.textBaseline = 'middle';
      ctx.font = titleFont;
      ctx.fillStyle = '#FFFFFF';
      for (const l of titleLines) {
        fillTextRightExact(ctx, l, rightX, cy + titleLineH / 2, infoW);
        cy += titleLineH;
      }
      if (engSub) {
        cy += 6;
        ctx.font = `700 ${isSquare ? 14 : 17}px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = secondaryHex;
        fillTextRightExact(ctx, truncateTextToWidth(ctx, isolateLtr(engSub), infoW), rightX, cy + engH / 2, infoW);
        cy += engH;
      }
      if (metaLine) {
        cy += 8;
        ctx.font = `600 ${isSquare ? 13 : 15}px ${bodyFont}`;
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        fillTextRightExact(ctx, truncateTextToWidth(ctx, metaLine, infoW), rightX, cy + metaH / 2, infoW);
        cy += metaH;
      }
      if (noteLines.length > 0) {
        cy += 12;
        ctx.font = noteFont;
        ctx.fillStyle = '#D1D5DB';
        for (const l of noteLines) {
          fillTextRightExact(ctx, l, rightX, cy + noteLineH / 2, infoW);
          cy += noteLineH;
        }
      }
      if (rowsH > 0) {
        cy += 22;
        activePlatforms.forEach((p) => {
          drawHorizontalPlatformRow(ctx, p, infoX, cy, infoW, rowH, displayFont, bodyFont, palette.cardBg, 12, config.showProgressBars);
          cy += rowH + rowGap;
        });
        cy -= rowGap;
      }
      if (avgH > 0) {
        cy += 18;
        drawAverageSummaryBar(ctx, infoX, cy, infoW, avgH, average, verdictLabel, verdictColor, config.showVerdictTag, displayFont, bodyFont, accentHex, 14);
      }

      if (ctaText) {
        ctx.font = `800 ${isSquare ? 15 : 18}px ${displayFont}`;
        ctx.fillStyle = secondaryHex;
        fillTextRightExact(ctx, truncateTextToWidth(ctx, ctaText, infoW), rightX, bodyBottom - (sourceNote ? 30 : 10), infoW);
      }
      if (sourceNote) {
        ctx.font = `600 ${isSquare ? 12 : 14}px ${bodyFont}`;
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        fillTextRightExact(ctx, truncateTextToWidth(ctx, sourceNote, infoW), rightX, bodyBottom - 8, infoW);
      }
    }

    drawRatingsFooter(ctx, width, height, config.brand.socialHandle, config.brand.socialPlatforms, accentHex, resolved.showFooter);
    return canvasToPngResult(canvas);
  }

  // -----------------------------------------------------------------------
  // LAYOUT 3: comparison_bars (Giant Average Gauge + Analytical Bars)
  // -----------------------------------------------------------------------
  if (config.layout === 'comparison_bars') {
    const heroCardH = isStory ? 340 : isSquare ? 240 : 286;
    ctx.save();
    drawRoundedRect(ctx, padX, bodyTop, contentW, heroCardH, cardRadius + 4);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = hexToRgba(secondaryHex, 0.45);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Left: Circular Average Ring Gauge
    const ringR = isStory ? 96 : isSquare ? 74 : 88;
    const ringCX = padX + 34 + ringR;
    const ringCY = bodyTop + heroCardH / 2;
    drawScoreGaugeRing(ctx, ringCX, ringCY, ringR, average, verdictColor, bodyFont);

    // Right: Anime Poster Thumb + Title + Meta
    const thumbH = heroCardH - 44;
    const thumbW = Math.round(thumbH * 0.72);
    const thumbX = rightX - 22 - thumbW;
    const thumbY = bodyTop + 22;

    ctx.save();
    drawRoundedRect(ctx, thumbX, thumbY, thumbW, thumbH, 12);
    ctx.clip();
    if (posterImg) drawImageCoverTop(ctx, posterImg, thumbX, thumbY, thumbW, thumbH, 0.14);
    else drawPosterPlaceholder(ctx, thumbX, thumbY, thumbW, thumbH, accentHex, secondaryHex, displayFont);
    ctx.restore();
    ctx.strokeStyle = hexToRgba(secondaryHex, 0.65);
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, thumbX, thumbY, thumbW, thumbH, 12);
    ctx.stroke();

    // Middle text block between gauge and poster thumb
    const midRight = thumbX - 26;
    const midLeft = ringCX + ringR + 26;
    const midW = Math.max(180, midRight - midLeft);

    const tSize = isStory ? 40 : isSquare ? 28 : 34;
    const tFont = `900 ${tSize}px ${displayFont}`;
    const tLineH = Math.round(tSize * 1.44);
    const tLines = measureLines(ctx, titleText, tFont, midW, 2);

    const midH =
      tLines.length * tLineH +
      (engSub ? 30 : 0) +
      (metaLine ? 28 : 0) +
      (config.showVerdictTag ? 46 : 0);

    let my = bodyTop + Math.max(24, Math.round((heroCardH - midH) / 2));
    ctx.textBaseline = 'middle';
    ctx.font = tFont;
    ctx.fillStyle = '#FFFFFF';
    for (const l of tLines) {
      fillTextRightExact(ctx, l, midRight, my + tLineH / 2, midW);
      my += tLineH;
    }
    if (engSub) {
      ctx.font = `700 ${isSquare ? 14 : 17}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = secondaryHex;
      fillTextRightExact(ctx, truncateTextToWidth(ctx, isolateLtr(engSub), midW), midRight, my + 14, midW);
      my += 30;
    }
    if (metaLine) {
      ctx.font = `600 ${isSquare ? 13 : 16}px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      fillTextRightExact(ctx, truncateTextToWidth(ctx, metaLine, midW), midRight, my + 14, midW);
      my += 28;
    }
    if (config.showVerdictTag) {
      my += 10;
      drawBadgePill(ctx, verdictLabel, midRight, my, 'right', {
        bg: hexToRgba(verdictColor, 0.18),
        border: verdictColor,
        textColor: verdictColor,
        fontSize: isSquare ? 14 : 16,
        height: 36,
        padX: 16,
        maxWidth: midW,
        fontFamily: bodyFont,
      });
    }

    // Section heading above bars
    let cy = bodyTop + heroCardH + (isSquare ? 26 : 38);
    ctx.font = `800 ${isSquare ? 22 : 26}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextRightExact(ctx, 'مقارنة التقييمات عبر المنصات العالمية', rightX, cy + 16, contentW);
    cy += isSquare ? 48 : 58;

    // Thick analytical comparison bars
    const availBarsH = bodyBottom - cy - (subtitleNote ? 74 : 20) - (ctaText ? 42 : 0) - (sourceNote ? 28 : 0);
    const barCount = Math.max(1, activePlatforms.length);
    const rowGap = isStory ? 34 : isSquare ? 20 : 28;
    const rowH = Math.min(isStory ? 170 : isSquare ? 120 : 148, Math.max(96, Math.floor((availBarsH - rowGap * (barCount - 1)) / barCount)));

    activePlatforms.forEach((p) => {
      ctx.save();
      drawRoundedRect(ctx, padX, cy, contentW, rowH, cardRadius);
      ctx.fillStyle = palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = hexToRgba(p.meta.color, 0.55);
      ctx.lineWidth = 2;
      ctx.stroke();

      // Top row inside bar card: brand badge right, score left
      const tagH = isSquare ? 34 : 40;
      const topPad = Math.round(rowH * 0.16);
      ctx.font = `800 ${Math.round(tagH * 0.52)}px ${STUDIO_MONO_FONT_FAMILY}`;
      const tagW = Math.max(94, ctx.measureText(p.meta.shortName).width + 34);
      drawPlatformBrandTag(ctx, p.meta, rightX - 24 - tagW, cy + topPad, tagH);

      const metaExtra = [p.meta.fullName !== p.meta.shortName ? p.meta.fullName : '', p.rankText, p.votesText]
        .filter(Boolean)
        .join('  ·  ');
      if (metaExtra) {
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${isSquare ? 15 : 18}px ${bodyFont}`;
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        fillTextRightExact(ctx, truncateTextToWidth(ctx, metaExtra, contentW - tagW - 220), rightX - 38 - tagW, cy + topPad + tagH / 2 + 1, contentW - tagW - 220);
      }

      ctx.textBaseline = 'middle';
      ctx.font = `900 ${isSquare ? 38 : 48}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      const valText = isolateLtr(p.displayValue);
      ctx.fillText(valText, padX + 24, cy + topPad + tagH / 2 + 1);
      if (!p.displayValue.endsWith('%') && p.score !== null) {
        const vw = ctx.measureText(valText).width;
        ctx.font = `700 ${isSquare ? 16 : 19}px ${displayFont}`;
        ctx.fillStyle = p.meta.color;
        ctx.fillText('/ 10', padX + 32 + vw, cy + topPad + tagH / 2 + 6);
      }

      // Full-width thick bar track
      const trackX = padX + 24;
      const trackW = contentW - 48;
      const trackH = isSquare ? 22 : 28;
      const trackY = cy + rowH - trackH - Math.round(rowH * 0.16);
      drawRoundedRect(ctx, trackX, trackY, trackW, trackH, trackH / 2);
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fill();

      if (p.score !== null) {
        const pct = Math.max(0.05, Math.min(1, p.score / 10));
        const fillW = Math.max(trackH, trackW * pct);
        const bg = ctx.createLinearGradient(trackX, trackY, trackX + fillW, trackY);
        bg.addColorStop(0, hexToRgba(p.meta.color, 0.72));
        bg.addColorStop(1, p.meta.color);
        drawRoundedRect(ctx, trackX, trackY, fillW, trackH, trackH / 2);
        ctx.fillStyle = bg;
        ctx.fill();
      }
      ctx.restore();
      cy += rowH + rowGap;
    });

    // Bottom note + CTA + source
    if (subtitleNote) {
      ctx.font = `500 ${isSquare ? 16 : 19}px ${bodyFont}`;
      ctx.fillStyle = '#D4D2CD';
      fillTextCenteredExact(ctx, truncateTextToWidth(ctx, subtitleNote, contentW), width / 2, bodyBottom - (ctaText ? 68 : 34), contentW);
    }
    if (ctaText) {
      ctx.font = `800 ${isSquare ? 18 : 21}px ${displayFont}`;
      ctx.fillStyle = secondaryHex;
      fillTextCenteredExact(ctx, truncateTextToWidth(ctx, ctaText, contentW), width / 2, bodyBottom - (sourceNote ? 34 : 10), contentW);
    }
    if (sourceNote) {
      ctx.font = `600 15px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      fillTextCenteredExact(ctx, truncateTextToWidth(ctx, sourceNote, contentW), width / 2, bodyBottom - 8, contentW);
    }

    drawRatingsFooter(ctx, width, height, config.brand.socialHandle, config.brand.socialPlatforms, accentHex, resolved.showFooter);
    return canvasToPngResult(canvas);
  }

  // -----------------------------------------------------------------------
  // LAYOUT 4 (Default): scoreboard (Poster + 3 Branded Platform Cards + Avg)
  // -----------------------------------------------------------------------
  const bottomStackH =
    (activePlatforms.length > 0 ? (isStory ? 236 : isSquare ? 174 : 212) : 0) +
    (config.showAverageCard ? (isSquare ? 82 : 96) + (isSquare ? 14 : 20) : 0) +
    (ctaText ? (isSquare ? 36 : 42) : 0) +
    (sourceNote ? 26 : 0);

  // Measure title & metadata block below poster
  const titleSize = isStory ? 46 : isSquare ? 32 : 40;
  const titleFont = `900 ${titleSize}px ${displayFont}`;
  const titleLineH = Math.round(titleSize * 1.42);
  const titleLines = measureLines(ctx, titleText, titleFont, contentW, 2);

  const engH = engSub ? (isSquare ? 26 : 30) : 0;
  const metaH = metaLine ? (isSquare ? 26 : 30) : 0;
  const noteFont = `500 ${isSquare ? 16 : 19}px ${bodyFont}`;
  const noteLineH = isSquare ? 24 : 28;
  const noteLines = measureLines(ctx, subtitleNote, noteFont, contentW - 24, 2);

  const titleBlockH =
    titleLines.length * titleLineH +
    (engSub ? 6 + engH : 0) +
    (metaLine ? 8 + metaH : 0) +
    (noteLines.length > 0 ? 10 + noteLines.length * noteLineH : 0);

  const gPosterToTitle = isSquare ? 16 : 22;
  const gTitleToCards = isSquare ? 18 : 26;

  // Dynamic poster height filling the exact remaining canvas space cleanly!
  const availPosterH = bodyBottom - bodyTop - bottomStackH - titleBlockH - gPosterToTitle - gTitleToCards;
  const posterH = Math.max(
    isSquare ? 210 : 280,
    Math.min(isStory ? 740 : isSquare ? 380 : 490, availPosterH)
  );
  const posterW = Math.round(Math.min(contentW - 60, posterH * 0.78));
  const posterX = (width - posterW) / 2;

  ctx.save();
  ctx.shadowColor = hexToRgba(accentHex, 0.36);
  ctx.shadowBlur = 36;
  drawRoundedRect(ctx, posterX, bodyTop, posterW, posterH, cardRadius + 4);
  ctx.fillStyle = '#14171F';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, posterX, bodyTop, posterW, posterH, cardRadius + 4);
  ctx.clip();
  if (posterImg) drawImageCoverTop(ctx, posterImg, posterX, bodyTop, posterW, posterH, 0.14);
  else drawPosterPlaceholder(ctx, posterX, bodyTop, posterW, posterH, accentHex, secondaryHex, displayFont);
  ctx.restore();

  ctx.strokeStyle = hexToRgba(secondaryHex, 0.8);
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, posterX, bodyTop, posterW, posterH, cardRadius + 4);
  ctx.stroke();

  // Optional corner unified score pill directly on poster
  if (average !== null) {
    drawBadgePill(ctx, `★ ${average.toFixed(1)}`, posterX + 14, bodyTop + 14, 'left', {
      bg: 'rgba(12, 16, 24, 0.92)',
      border: verdictColor,
      textColor: verdictColor,
      fontSize: isSquare ? 18 : 22,
      height: isSquare ? 38 : 44,
      padX: 16,
      fontFamily: STUDIO_MONO_FONT_FAMILY,
    });
  }

  let cy = bodyTop + posterH + gPosterToTitle;

  ctx.textBaseline = 'middle';
  ctx.font = titleFont;
  ctx.fillStyle = '#FFFFFF';
  for (const l of titleLines) {
    fillTextCenteredExact(ctx, l, width / 2, cy + titleLineH / 2, contentW);
    cy += titleLineH;
  }

  if (engSub) {
    cy += 6;
    ctx.font = `700 ${isSquare ? 15 : 18}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = secondaryHex;
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, isolateLtr(engSub), contentW), width / 2, cy + engH / 2, contentW);
    cy += engH;
  }

  if (metaLine) {
    cy += 8;
    ctx.font = `600 ${isSquare ? 14 : 17}px ${bodyFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, metaLine, contentW), width / 2, cy + metaH / 2, contentW);
    cy += metaH;
  }

  if (noteLines.length > 0) {
    cy += 10;
    ctx.font = noteFont;
    ctx.fillStyle = '#D4D2CD';
    for (const l of noteLines) {
      fillTextCenteredExact(ctx, l, width / 2, cy + noteLineH / 2, contentW - 24);
      cy += noteLineH;
    }
  }

  // 3 Branded Platform Score Cards
  if (activePlatforms.length > 0) {
    cy += gTitleToCards;
    const cardH = isStory ? 232 : isSquare ? 170 : 208;
    const gap = 16;
    const cw = (contentW - gap * (activePlatforms.length - 1)) / activePlatforms.length;
    activePlatforms.forEach((p, idx) => {
      const cx = rightX - (idx + 1) * cw - idx * gap;
      drawPlatformCard(
        ctx,
        p,
        cx,
        cy,
        cw,
        cardH,
        displayFont,
        bodyFont,
        palette.cardBg,
        cardRadius,
        config.showProgressBars
      );
    });
    cy += cardH;
  }

  if (config.showAverageCard) {
    cy += isSquare ? 14 : 20;
    drawAverageSummaryBar(
      ctx,
      padX,
      cy,
      contentW,
      isSquare ? 80 : 94,
      average,
      verdictLabel,
      verdictColor,
      config.showVerdictTag,
      displayFont,
      bodyFont,
      accentHex,
      cardRadius
    );
    cy += isSquare ? 80 : 94;
  }

  if (ctaText) {
    cy += isSquare ? 14 : 18;
    ctx.font = `800 ${isSquare ? 17 : 20}px ${displayFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, ctaText, contentW), width / 2, cy + 14, contentW);
    cy += 32;
  }

  if (sourceNote) {
    ctx.font = `600 14px ${bodyFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, sourceNote, contentW), width / 2, bodyBottom - 6, contentW);
  }

  drawRatingsFooter(ctx, width, height, config.brand.socialHandle, config.brand.socialPlatforms, accentHex, resolved.showFooter);
  return canvasToPngResult(canvas);
}

export function buildRatingsCaption(config: RatingsCardConfig, socialHandle: string): string {
  const active = getActivePlatforms(config);
  const avg = computeUnifiedAverage(config);
  const verdict = (config.verdictOverride || '').trim() || getVerdictForScore(avg).label;
  const title = (config.animeTitle || '').trim() || 'أنمي';
  const eng = (config.englishTitle || '').trim();

  const lines: string[] = [
    `⭐ تقييمات أنمي: ${title}${eng ? ` (${eng})` : ''}`,
    '',
  ];

  active.forEach((p) => {
    const scorePart = p.score === null ? 'قيد التقييم' : p.displayValue.endsWith('%') ? p.displayValue : `${p.displayValue} / 10`;
    const extra = [p.rankText, p.votesText].filter(Boolean).join(' · ');
    lines.push(`• ${p.meta.fullName}: ${scorePart}${extra ? ` (${extra})` : ''}`);
  });

  if (config.showAverageCard && avg !== null) {
    lines.push('');
    lines.push(`📊 المتوسط الموحّد: ${avg.toFixed(2)} / 10`);
    if (config.showVerdictTag) {
      lines.push(`🎯 الخلاصة: ${verdict}`);
    }
  }

  if ((config.ctaText || '').trim()) {
    lines.push('');
    lines.push((config.ctaText || '').trim());
  }

  lines.push('');
  lines.push(`تابعنا للمزيد: ${socialHandle}`);
  const tags = ['#تقييمات_الأنمي', '#AniList', '#MyAnimeList', '#IMDb'];
  if (config.crunchyroll?.enabled) tags.push('#Crunchyroll');
  if (config.rottenTomatoes?.enabled) tags.push('#RottenTomatoes');
  tags.push('#OtakuFlQma');
  lines.push(tags.join(' '));
  return lines.join('\n');
}

// =========================================================================
// HEAD-TO-HEAD RATINGS COMPARISON (ANIME A vs ANIME B)
// =========================================================================

export interface VersusAnimeEntry {
  title: string;
  englishTitle?: string;
  posterImageUrl: string | null;
  studioName?: string;
  yearLabel?: string;
  anilist: number | null;
  mal: number | null;
  imdb: number | null;
  crunchyroll?: number | null;
  rottenTomatoes?: number | null;
}

export interface RatingsVersusConfig {
  badgeText: string;
  headline: string;
  ctaText: string;
  animeA: VersusAnimeEntry;
  animeB: VersusAnimeEntry;
  includeCrunchyroll?: boolean;
  includeRottenTomatoes?: boolean;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style: StudioStyleConfig;
  brand: {
    customLogoUrl?: string | null;
    socialHandle?: string;
    socialPlatforms?: string[];
  };
}

function avgOfNumbers(vals: Array<number | null | undefined>): number | null {
  const valid = vals
    .map((v) => clampScore(v))
    .filter((v): v is number => v !== null);
  if (valid.length === 0) return null;
  return Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 100) / 100;
}

export async function renderRatingsVersusCanvas(
  config: RatingsVersusConfig
): Promise<{ blob: Blob; dataUrl: string }> {
  await ensureStudioFontsLoaded();
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#F2D27A';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);
  const cardRadius = Math.max(12, resolved.cardRadius);

  const [imgA, imgB] = await Promise.all([
    loadImageSmart(config.animeA.posterImageUrl),
    loadImageSmart(config.animeB.posterImageUrl),
  ]);

  await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });

  const padX = isSquare ? 42 : 50;
  const contentW = width - padX * 2;
  const rightX = width - padX;
  const footerReserve = resolved.showFooter ? 88 : 42;

  // Header row
  const headerTop = isSquare ? 36 : 46;
  const logoH = isSquare ? 54 : 66;
  const badgeH = isSquare ? 36 : 40;
  await drawRatingsBrandMark(ctx, rightX, headerTop, logoH, config.brand.customLogoUrl, resolved, 'right');
  drawBadgePill(ctx, config.badgeText || 'مقارنة التقييمات وجهاً لوجه', padX, headerTop + (logoH - badgeH) / 2, 'left', {
    bg: hexToRgba(accentHex, 0.28),
    border: secondaryHex,
    textColor: '#FFFFFF',
    fontSize: isSquare ? 15 : 17,
    height: badgeH,
    maxWidth: 420,
    fontFamily: displayFont,
  });

  // Headline
  let cy = headerTop + logoH + (isSquare ? 16 : 24);
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 42 : isSquare ? 29 : 36}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(ctx, truncateTextToWidth(ctx, config.headline || 'مواجهة التقييمات العالمية', contentW), width / 2, cy + 20, contentW);
  cy += isSquare ? 48 : 58;

  // Dual Posters Row (Anime A on right, Anime B on left, VS emblem center)
  const posterH = isStory ? 430 : isSquare ? 260 : 340;
  const vsGap = isSquare ? 56 : 70;
  const posterW = Math.round((contentW - vsGap) / 2);
  const rightPosterX = rightX - posterW;
  const leftPosterX = padX;

  const avgA = avgOfNumbers([
    config.animeA.anilist,
    config.animeA.mal,
    config.animeA.imdb,
    config.includeCrunchyroll ? config.animeA.crunchyroll : null,
    config.includeRottenTomatoes ? config.animeA.rottenTomatoes : null,
  ]);
  const avgB = avgOfNumbers([
    config.animeB.anilist,
    config.animeB.mal,
    config.animeB.imdb,
    config.includeCrunchyroll ? config.animeB.crunchyroll : null,
    config.includeRottenTomatoes ? config.animeB.rottenTomatoes : null,
  ]);

  const drawFighterPoster = (
    x: number,
    img: HTMLImageElement | null,
    entry: VersusAnimeEntry,
    isWinner: boolean,
    colorHex: string
  ) => {
    ctx.save();
    drawRoundedRect(ctx, x, cy, posterW, posterH, cardRadius);
    ctx.clip();
    if (img) drawImageCoverTop(ctx, img, x, cy, posterW, posterH, 0.14);
    else drawPosterPlaceholder(ctx, x, cy, posterW, posterH, colorHex, secondaryHex, displayFont);
    ctx.restore();

    ctx.strokeStyle = isWinner ? '#F5C518' : hexToRgba(colorHex, 0.72);
    ctx.lineWidth = isWinner ? 4 : 2.5;
    drawRoundedRect(ctx, x, cy, posterW, posterH, cardRadius);
    ctx.stroke();

    if (isWinner) {
      drawBadgePill(ctx, '👑 الأعلى', x + posterW / 2, cy + 12, 'center', {
        bg: 'rgba(18, 16, 12, 0.92)',
        border: '#F5C518',
        textColor: '#F5C518',
        fontSize: 15,
        height: 32,
        padX: 14,
        fontFamily: displayFont,
      });
    }

    // Bottom title below poster
    ctx.font = `800 ${isSquare ? 18 : 22}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, entry.title || 'أنمي', posterW), x + posterW / 2, cy + posterH + 28, posterW);
    const meta = [entry.studioName, entry.yearLabel].filter(Boolean).join(' · ');
    if (meta) {
      ctx.font = `600 ${isSquare ? 13 : 15}px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      fillTextCenteredExact(ctx, truncateTextToWidth(ctx, meta, posterW), x + posterW / 2, cy + posterH + 54, posterW);
    }
  };

  const aWins = avgA !== null && avgB !== null && avgA > avgB;
  const bWins = avgA !== null && avgB !== null && avgB > avgA;
  drawFighterPoster(rightPosterX, imgA, config.animeA, aWins, accentHex);
  drawFighterPoster(leftPosterX, imgB, config.animeB, bWins, '#38BDF8');

  // Center VS Medallion
  const vsR = isSquare ? 30 : 38;
  ctx.save();
  ctx.beginPath();
  ctx.arc(width / 2, cy + posterH / 2, vsR, 0, Math.PI * 2);
  ctx.fillStyle = '#12151E';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = secondaryHex;
  ctx.stroke();
  ctx.font = `900 ${isSquare ? 22 : 28}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = secondaryHex;
  fillTextCenteredExact(ctx, 'VS', width / 2, cy + posterH / 2 + 2, vsR * 1.6);
  ctx.restore();

  cy += posterH + (isSquare ? 82 : 92);

  // Platform Comparison Rows
  const rows: Array<{
    key: RatingsPlatformKey;
    a: number | null;
    b: number | null;
    percent?: boolean;
  }> = [
    { key: 'anilist', a: clampScore(config.animeA.anilist), b: clampScore(config.animeB.anilist) },
    { key: 'mal', a: clampScore(config.animeA.mal), b: clampScore(config.animeB.mal) },
    { key: 'imdb', a: clampScore(config.animeA.imdb), b: clampScore(config.animeB.imdb) },
  ];
  if (config.includeCrunchyroll) {
    rows.push({ key: 'crunchyroll', a: clampScore(config.animeA.crunchyroll), b: clampScore(config.animeB.crunchyroll) });
  }
  if (config.includeRottenTomatoes) {
    rows.push({
      key: 'rotten_tomatoes',
      a: clampScore(config.animeA.rottenTomatoes),
      b: clampScore(config.animeB.rottenTomatoes),
      percent: true,
    });
  }

  const bodyBottom = height - footerReserve - 16;
  const rowsAvailH = bodyBottom - cy - (isSquare ? 120 : 146);
  const rowGap = isSquare ? 10 : 14;
  const rowH = Math.min(isStory ? 96 : isSquare ? 60 : 72, Math.max(48, Math.floor((rowsAvailH - rowGap * (rows.length - 1)) / rows.length)));

  rows.forEach((r) => {
    const meta = RATINGS_PLATFORM_META[r.key];
    const fmt = (v: number | null) =>
      v === null ? '—' : r.percent ? `${Math.round(v * 10)}%` : v.toFixed(1);
    const winA = r.a !== null && r.b !== null && r.a > r.b;
    const winB = r.a !== null && r.b !== null && r.b > r.a;

    ctx.save();
    drawRoundedRect(ctx, padX, cy, contentW, rowH, 12);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = hexToRgba(meta.color, 0.48);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Center platform badge
    const tagH = Math.min(34, rowH - 16);
    ctx.font = `900 ${Math.round(tagH * 0.5)}px ${STUDIO_MONO_FONT_FAMILY}`;
    const tagW = Math.max(88, ctx.measureText(meta.shortName).width + 28);
    drawPlatformBrandTag(ctx, meta, width / 2 - tagW / 2, cy + (rowH - tagH) / 2, tagH);

    // Right side (Anime A score)
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${isSquare ? 24 : 30}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = winA ? '#F5C518' : '#FFFFFF';
    fillTextCenteredExact(ctx, isolateLtr(fmt(r.a)), (width / 2 + tagW / 2 + rightX) / 2, cy + rowH / 2 + 1, 180);

    // Left side (Anime B score)
    ctx.fillStyle = winB ? '#F5C518' : '#FFFFFF';
    fillTextCenteredExact(ctx, isolateLtr(fmt(r.b)), (padX + width / 2 - tagW / 2) / 2, cy + rowH / 2 + 1, 180);
    ctx.restore();
    cy += rowH + rowGap;
  });

  // Final Overall Average Comparison Strip
  const avgH = isSquare ? 68 : 78;
  cy += 6;
  ctx.save();
  drawRoundedRect(ctx, padX, cy, contentW, avgH, cardRadius);
  const ag = ctx.createLinearGradient(padX, cy, rightX, cy);
  ag.addColorStop(0, hexToRgba('#38BDF8', 0.22));
  ag.addColorStop(0.5, 'rgba(16, 20, 29, 0.94)');
  ag.addColorStop(1, hexToRgba(accentHex, 0.26));
  ctx.fillStyle = ag;
  ctx.fill();
  ctx.strokeStyle = '#F5C518';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isSquare ? 16 : 19}px ${displayFont}`;
  ctx.fillStyle = '#F5C518';
  fillTextCenteredExact(ctx, 'المتوسط الموحّد', width / 2, cy + avgH / 2 + 1, 220);

  ctx.font = `900 ${isSquare ? 28 : 34}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = aWins ? '#F5C518' : '#FFFFFF';
  fillTextCenteredExact(ctx, isolateLtr(avgA !== null ? avgA.toFixed(2) : '—'), padX + contentW * 0.78, cy + avgH / 2 + 1, 180);

  ctx.fillStyle = bWins ? '#F5C518' : '#FFFFFF';
  fillTextCenteredExact(ctx, isolateLtr(avgB !== null ? avgB.toFixed(2) : '—'), padX + contentW * 0.22, cy + avgH / 2 + 1, 180);
  ctx.restore();

  // Bottom CTA
  if (config.ctaText) {
    ctx.font = `800 ${isSquare ? 17 : 20}px ${displayFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, config.ctaText, contentW), width / 2, bodyBottom - 10, contentW);
  }

  drawRatingsFooter(ctx, width, height, config.brand.socialHandle, config.brand.socialPlatforms, accentHex, resolved.showFooter);
  return canvasToPngResult(canvas);
}

export function buildRatingsVersusCaption(config: RatingsVersusConfig, socialHandle: string): string {
  const avgA = avgOfNumbers([config.animeA.anilist, config.animeA.mal, config.animeA.imdb]);
  const avgB = avgOfNumbers([config.animeB.anilist, config.animeB.mal, config.animeB.imdb]);
  return [
    `⚔️ مواجهة التقييمات: ${config.animeA.title} VS ${config.animeB.title}`,
    '',
    `• ${config.animeA.title}: AniList ${config.animeA.anilist?.toFixed(1) ?? '—'} | MAL ${config.animeA.mal?.toFixed(1) ?? '—'} | IMDb ${config.animeA.imdb?.toFixed(1) ?? '—'} (المتوسط: ${avgA?.toFixed(2) ?? '—'})`,
    `• ${config.animeB.title}: AniList ${config.animeB.anilist?.toFixed(1) ?? '—'} | MAL ${config.animeB.mal?.toFixed(1) ?? '—'} | IMDb ${config.animeB.imdb?.toFixed(1) ?? '—'} (المتوسط: ${avgB?.toFixed(2) ?? '—'})`,
    '',
    config.ctaText || 'أيهما تتفق مع تقييمه أكثر؟ شاركنا برأيك!',
    '',
    `تابعنا: ${socialHandle}`,
    '#تقييمات_الأنمي #مقارنة_أنمي #AniList #MyAnimeList #IMDb #OtakuFlQma',
  ].join('\n');
}

// =========================================================================
// AUTO TOP-5 HIGHEST-RATED ANIME CAROUSEL (Cover + 5 Ranked Score Slides)
// =========================================================================

export interface Top5RatingsItemInput {
  title: string;
  englishTitle?: string;
  posterImageUrl: string | null;
  bannerImageUrl?: string | null;
  studioName?: string;
  yearLabel?: string;
  formatLabel?: string;
  episodesLabel?: string;
  anilistScore: number | null;
  malScore: number | null;
  imdbScore?: number | null;
  malVotesText?: string;
  malRankText?: string;
}

export interface Top5RatingsCarouselConfig {
  seasonTitle: string;
  subtitle?: string;
  items: Top5RatingsItemInput[];
  countdownOrder?: boolean;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style: StudioStyleConfig;
  brand: {
    customLogoUrl?: string | null;
    socialHandle?: string;
    socialPlatforms?: string[];
  };
}

export async function renderTop5RatingsCarouselSlide(
  config: Top5RatingsCarouselConfig,
  slideIndex: number
): Promise<{ blob: Blob; dataUrl: string }> {
  await ensureStudioFontsLoaded();
  const top = config.items.slice(0, 5);
  const ordered = config.countdownOrder ? [...top].reverse() : top;

  // Slide 0 = Cover Slide
  if (slideIndex === 0) {
    const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
    const isStory = config.aspect === 'story_9x16';
    const isSquare = config.aspect === 'square_1x1';
    const resolved = resolveStudioStyle(config.theme, config.style);
    const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
    const accentHex = resolved.accentHex || palette.accentHex;
    const secondaryHex = palette.secondaryHex || '#F2D27A';
    const displayFont = getDisplayFontForPreset(resolved.fontPreset);
    const bodyFont = getBodyFontForPreset(resolved.fontPreset);

    await paintStudioBackground(ctx, width, height, config.theme, {
      useTextureImage: true,
      style: config.style,
    });

    const padX = isSquare ? 48 : 56;
    const rightX = width - padX;
    const contentW = width - padX * 2;
    const logoH = isSquare ? 56 : 70;
    await drawRatingsBrandMark(ctx, rightX, isSquare ? 40 : 52, logoH, config.brand.customLogoUrl, resolved, 'right');

    drawBadgePill(ctx, 'كاروسيل التقييمات · TOP 5', padX, (isSquare ? 40 : 52) + (logoH - 40) / 2, 'left', {
      bg: hexToRgba(accentHex, 0.3),
      border: '#F5C518',
      textColor: '#F5C518',
      fontSize: 16,
      height: 40,
      fontFamily: displayFont,
    });

    // Collage of 5 posters neatly fanned/lined in middle
    const posters = await Promise.all(top.map((t) => loadImageSmart(t.posterImageUrl)));
    const stripY = isStory ? 340 : isSquare ? 190 : 250;
    const cardW = Math.round((contentW - 4 * 12) / 5);
    const cardH = Math.round(cardW * 1.48);

    posters.forEach((img, idx) => {
      const x = padX + idx * (cardW + 12);
      const yOffset = idx === 2 ? -24 : idx === 1 || idx === 3 ? -10 : 8;
      ctx.save();
      drawRoundedRect(ctx, x, stripY + yOffset, cardW, cardH, 12);
      ctx.clip();
      if (img) drawImageCoverTop(ctx, img, x, stripY + yOffset, cardW, cardH, 0.14);
      else drawPosterPlaceholder(ctx, x, stripY + yOffset, cardW, cardH, accentHex, secondaryHex, displayFont);
      ctx.restore();
      ctx.strokeStyle = idx === 2 ? '#F5C518' : hexToRgba(secondaryHex, 0.55);
      ctx.lineWidth = idx === 2 ? 3 : 2;
      drawRoundedRect(ctx, x, stripY + yOffset, cardW, cardH, 12);
      ctx.stroke();
    });

    let ty = stripY + cardH + (isStory ? 96 : isSquare ? 56 : 74);
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${isStory ? 60 : isSquare ? 42 : 52}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    for (const l of measureLines(ctx, config.seasonTitle || 'أعلى 5 أنميات تقييماً في الموسم', ctx.font, contentW, 2)) {
      fillTextCenteredExact(ctx, l, width / 2, ty + 34, contentW);
      ty += isStory ? 78 : isSquare ? 56 : 68;
    }

    ctx.font = `600 ${isSquare ? 19 : 23}px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, config.subtitle || 'مرتبة حسب متوسط تقييمات AniList وMyAnimeList وIMDb', contentW),
      width / 2,
      ty + 22,
      contentW
    );

    drawBadgePill(ctx, 'اسحب لليسار لاستعراض القائمة ⟵', width / 2, height - (resolved.showFooter ? 176 : 112), 'center', {
      bg: accentHex,
      border: '#FFFFFF',
      textColor: '#FFFFFF',
      fontSize: isSquare ? 18 : 22,
      height: isSquare ? 46 : 54,
      padX: 30,
      maxWidth: contentW,
      fontFamily: displayFont,
    });

    drawRatingsFooter(ctx, width, height, config.brand.socialHandle, config.brand.socialPlatforms, accentHex, resolved.showFooter);
    return canvasToPngResult(canvas);
  }

  // Slide 1..5 = Individual Ranked Score Cards reusing scoreboard renderer!
  const idx = Math.max(0, Math.min(ordered.length - 1, slideIndex - 1));
  const entry = ordered[idx];
  const rankNum = config.countdownOrder ? top.length - idx : idx + 1;

  return renderRatingsCardCanvas({
    layout: 'scoreboard',
    animeTitle: entry.title,
    englishTitle: entry.englishTitle,
    posterImageUrl: entry.posterImageUrl,
    bannerImageUrl: entry.bannerImageUrl,
    badgeText: `المركز #${rankNum} من ${top.length} · ${config.seasonTitle}`,
    formatLabel: entry.formatLabel,
    yearLabel: entry.yearLabel,
    studioName: entry.studioName,
    episodesLabel: entry.episodesLabel,
    ctaText: rankNum === 1 ? '👑 صاحب المركز الأول في تقييمات الموسم!' : `اسحب لمتابعة المركز #${Math.max(1, config.countdownOrder ? rankNum - 1 : rankNum + 1)}`,
    sourceNote: 'المصادر: AniList · MyAnimeList · IMDb',
    anilist: {
      enabled: true,
      score: entry.anilistScore,
      displayAsPercent: true,
    },
    mal: {
      enabled: true,
      score: entry.malScore,
      rankText: entry.malRankText,
      votesText: entry.malVotesText,
    },
    imdb: {
      enabled: Boolean(entry.imdbScore && entry.imdbScore > 0),
      score: entry.imdbScore ?? null,
    },
    showAverageCard: true,
    showProgressBars: true,
    showVerdictTag: true,
    aspect: config.aspect,
    theme: config.theme,
    style: config.style,
    brand: config.brand,
  });
}

export function buildTop5RatingsCaption(config: Top5RatingsCarouselConfig, socialHandle: string): string {
  const lines = [
    `🏆 ${config.seasonTitle || 'أعلى 5 أنميات تقييماً في الموسم'}`,
    '',
    ...config.items.slice(0, 5).map((item, idx) => {
      const avg = avgOfNumbers([item.anilistScore, item.malScore, item.imdbScore]);
      return `${idx + 1}. ${item.title} — المتوسط: ${avg !== null ? avg.toFixed(2) : '—'}/10`;
    }),
    '',
    'اسحب الشرائح لمشاهدة تقييم كل أنمي بالتفصيل!',
    `تابعنا: ${socialHandle}`,
    '#تقييمات_الأنمي #توب_5 #AniList #MyAnimeList #IMDb #OtakuFlQma',
  ];
  return lines.join('\n');
}
