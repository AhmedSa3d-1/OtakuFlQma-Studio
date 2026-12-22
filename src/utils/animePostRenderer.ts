import type {
  AnimeItem,
  AnimePostLayoutId,
  AnnouncementLayoutStyle,
  AnnouncementUrgencyMode,
  ExtendedAnimePostKind,
  WeekdayKey,
} from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import {
  canvasToPngResult,
  createStudioCanvas,
  drawImageCoverTop,
  drawRoundedRect,
  drawStudioBrandHeader,
  drawStudioFooter,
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
  getAnimeAirLabel,
  getAnimeMetaSummary,
  getAnimeScoreLabel,
  resolveStudioStyle,
  STUDIO_THEME_PALETTES,
  type AnimeCarouselTopConfig,
  type AnimeListPostConfig,
  type AnimePostRenderConfig,
  type AnimeSpotlightPostConfig,
  type AnimeTierListPostConfig,
  type AnimeVersusPostConfig,
  type AnimeWeeklyOverviewConfig,
  type CarouselSlideResult,
  type RenderedImageResult,
  type SocialAspectPreset,
  type StudioBrandOptions,
  type StudioStyleConfig,
  type StudioThemeId,
} from './socialStudioTypes';
import {
  CATEGORY_LABELS_AR,
  FORMAT_LABELS_AR,
  translateGenre,
  WEEKDAY_LABELS_AR,
} from './season';

export type {
  AnimePostLayoutId,
  AnnouncementLayoutStyle,
  AnnouncementUrgencyMode,
  ExtendedAnimePostKind,
} from '../types/anime';

export type ComparisonModePreset = 'anime_vs_anime' | 'season_vs_season' | 'before_after';

export interface AnimePostLayoutRenderOptions {
  carouselSlideIndex?: number;
  layoutId?: AnimePostLayoutId;
  rankNumber?: number;
  comparisonMode?: boolean;
  comparisonPreset?: ComparisonModePreset;
  compareAnime?: AnimeItem | null;
  compareLabelA?: string;
  compareLabelB?: string;
  alertLabel?: string;
  episodeLabel?: string;
  countdownText?: string;
}

const ORDERED_WEEKDAYS: WeekdayKey[] = [
  'saturday',
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
];

function drawBadgeBox(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  options: {
    bg: string;
    border: string;
    textColor: string;
    fontSize?: number;
    padX?: number;
    height?: number;
    maxWidth?: number;
    fontFamily?: string;
  }
): void {
  const fontSize = options.fontSize ?? 22;
  const padX = options.padX ?? 26;
  const h = options.height ?? 46;
  const ff = options.fontFamily || getDisplayFontForPreset('changa');
  ctx.font = `800 ${fontSize}px ${ff}`;
  const textW = Math.min(options.maxWidth ?? 640, ctx.measureText(text).width + padX * 2);
  const x = centerX - textW / 2;
  const y = centerY - h / 2;

  ctx.save();
  drawRoundedRect(ctx, x, y, textW, h, 14);
  ctx.fillStyle = options.bg;
  ctx.fill();
  ctx.strokeStyle = options.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = options.textColor;
  ctx.textBaseline = 'middle';
  fillTextCenteredExact(ctx, text, centerX, centerY + 1, textW - 20);
}

async function renderSpotlightPost(config: AnimeSpotlightPostConfig): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = resolvedStyle.cardRadius;

  const [posterImg, bannerImg] = await Promise.all([
    loadImageSmart(config.anime.coverImage),
    config.anime.bannerImage ? loadImageSmart(config.anime.bannerImage) : Promise.resolve(null),
  ]);

  const ambient = bannerImg || posterImg;
  if (ambient && !resolvedStyle.customBgImageUrl) {
    ctx.save();
    ctx.globalAlpha = 0.14;
    drawImageCoverTop(ctx, ambient, 28, 28, width - 56, height - 56, 0.35);
    ctx.restore();
    const veil = ctx.createLinearGradient(0, 0, 0, height);
    veil.addColorStop(0, 'rgba(16, 19, 24, 0.88)');
    veil.addColorStop(0.5, 'rgba(16, 19, 24, 0.72)');
    veil.addColorStop(1, 'rgba(16, 19, 24, 0.94)');
    ctx.fillStyle = veil;
    ctx.fillRect(28, 28, width - 56, height - 56);
  }

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const kickerY = headerBottomY + (isStory ? 28 : 20);
  drawBadgeBox(ctx, config.kickerBadge || 'عمل يستحق المتابعة', width / 2, kickerY, {
    bg: hexToRgba(accentHex, 0.2),
    border: hexToRgba(accentHex, 0.72),
    textColor: palette.badgeTextHex || '#FFFFFF',
    fontSize: isSquare ? 20 : 22,
    height: isSquare ? 42 : 46,
    fontFamily: displayFont,
  });

  const { primary } = getDisplayTitle(config.anime);
  const titleText = (config.headlineOverride || '').trim() || primary;
  const englishSub =
    config.anime.title.english && config.anime.title.english !== titleText
      ? config.anime.title.english
      : config.anime.title.romaji !== titleText
        ? config.anime.title.romaji
        : '';
  const scoreLabel = config.showScore ? getAnimeScoreLabel(config.anime) : null;
  const metaSummary = getAnimeMetaSummary(config.anime);
  const airLabel = config.showAirDate ? getAnimeAirLabel(config.anime) : null;
  const rawSynopsis = (config.synopsisOverride ?? config.anime.arabicSynopsis ?? '').trim();

  if (isStory) {
    const posterW = 510;
    const posterH = 720;
    const posterX = (width - posterW) / 2;
    const posterY = kickerY + 46;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 16;
    drawRoundedRect(ctx, posterX, posterY, posterW, posterH, cardRadius + 6);
    ctx.fillStyle = '#1E222B';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, posterX, posterY, posterW, posterH, cardRadius + 6);
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, posterX, posterY, posterW, posterH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(posterX, posterY, posterW, posterH);
    }
    ctx.restore();

    ctx.strokeStyle = hexToRgba(palette.secondaryHex, 0.62);
    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, posterX, posterY, posterW, posterH, cardRadius + 6);
    ctx.stroke();

    if (scoreLabel) {
      drawBadgeBox(ctx, `★ ${isolateLtr(scoreLabel)}`, posterX + 94, posterY + 40, {
        bg: 'rgba(16, 19, 24, 0.92)',
        border: 'rgba(212, 175, 55, 0.78)',
        textColor: '#F2D27A',
        fontSize: 22,
        padX: 18,
        height: 44,
        fontFamily: displayFont,
      });
    }

    let cursorY = posterY + posterH + 54;
    ctx.font = `800 48px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    const titleLines = wrapTextLines(ctx, titleText, width - 130, 2);
    for (const line of titleLines) {
      fillTextCenteredExact(ctx, line, width / 2, cursorY, width - 130);
      cursorY += 58;
    }

    if (englishSub) {
      ctx.font = `600 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(
        ctx,
        isolateLtr(truncateTextToWidth(ctx, englishSub, width - 140)),
        width / 2,
        cursorY - 6,
        width - 140
      );
      cursorY += 38;
    }

    ctx.font = `600 24px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, `${metaSummary}${airLabel ? `  ·  ${airLabel}` : ''}`, width - 120),
      width / 2,
      cursorY + 8,
      width - 120
    );
    cursorY += 54;

    if (config.showSynopsis && rawSynopsis) {
      const boxX = 72;
      const boxW = width - 144;
      const boxH = Math.min(270, height - 240 - cursorY);
      if (boxH >= 130) {
        ctx.save();
        drawRoundedRect(ctx, boxX, cursorY, boxW, boxH, cardRadius);
        ctx.fillStyle = palette.cardBg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        ctx.font = `500 24px ${bodyFont}`;
        ctx.fillStyle = '#E5E7EB';
        const synLines = wrapTextLines(ctx, rawSynopsis, boxW - 56, 4);
        let sy = cursorY + 46;
        for (const sl of synLines) {
          fillTextRightExact(ctx, sl, boxX + boxW - 28, sy, boxW - 56);
          sy += 40;
        }
        cursorY += boxH + 28;
      }
    }

    if (config.ctaText.trim()) {
      ctx.font = `700 25px ${displayFont}`;
      ctx.fillStyle = palette.badgeTextHex || '#FF8AB5';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, config.ctaText, width - 120),
        width / 2,
        Math.min(height - 154, cursorY + 26),
        width - 120
      );
    }
  } else {
    const padX = 64;
    const contentTop = kickerY + (isSquare ? 42 : 52);
    const posterW = isSquare ? 360 : 410;
    const posterH = isSquare ? 515 : 595;
    const posterX = width - padX - posterW;
    const posterY = contentTop;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    drawRoundedRect(ctx, posterX, posterY, posterW, posterH, cardRadius + 4);
    ctx.fillStyle = '#1E222B';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, posterX, posterY, posterW, posterH, cardRadius + 4);
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, posterX, posterY, posterW, posterH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(posterX, posterY, posterW, posterH);
    }
    ctx.restore();

    ctx.strokeStyle = hexToRgba(palette.secondaryHex, 0.56);
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, posterX, posterY, posterW, posterH, cardRadius + 4);
    ctx.stroke();

    if (scoreLabel) {
      drawBadgeBox(ctx, `★ ${isolateLtr(scoreLabel)}`, posterX + 82, posterY + 34, {
        bg: 'rgba(16, 19, 24, 0.92)',
        border: 'rgba(212, 175, 55, 0.8)',
        textColor: '#F2D27A',
        fontSize: 20,
        padX: 16,
        height: 40,
        fontFamily: displayFont,
      });
    }

    const textColRight = posterX - 36;
    const textColW = textColRight - padX;
    let ty = posterY + 34;

    ctx.font = `700 20px ${displayFont}`;
    ctx.fillStyle = '#F2D27A';
    ctx.textBaseline = 'middle';
    fillTextRightExact(ctx, config.seasonLabelAr, textColRight, ty, textColW);
    ty += 42;

    ctx.font = `800 ${isSquare ? 38 : 44}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapTextLines(ctx, titleText, textColW, 3);
    for (const line of titleLines) {
      fillTextRightExact(ctx, line, textColRight, ty, textColW);
      ty += isSquare ? 48 : 54;
    }

    if (englishSub) {
      ctx.font = `600 19px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#9297A2';
      fillTextRightExact(
        ctx,
        isolateLtr(truncateTextToWidth(ctx, englishSub, textColW)),
        textColRight,
        ty,
        textColW
      );
      ty += 34;
    }

    const infoBoxY = ty + 8;
    const infoBoxH = airLabel ? 104 : 62;
    ctx.save();
    drawRoundedRect(ctx, padX, infoBoxY, textColW, infoBoxH, Math.max(10, cardRadius - 2));
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.borderTint;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 21px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextRightExact(
      ctx,
      truncateTextToWidth(ctx, metaSummary, textColW - 32),
      textColRight - 16,
      infoBoxY + 30,
      textColW - 32
    );

    if (airLabel) {
      ctx.font = `600 20px ${bodyFont}`;
      ctx.fillStyle = palette.badgeTextHex || '#FF8AB5';
      fillTextRightExact(
        ctx,
        truncateTextToWidth(ctx, `موعد العرض: ${airLabel}`, textColW - 32),
        textColRight - 16,
        infoBoxY + 72,
        textColW - 32
      );
    }

    ty = infoBoxY + infoBoxH + 34;

    if (config.showSynopsis && rawSynopsis) {
      const maxSynLines = isSquare ? 4 : 6;
      ctx.font = `500 ${isSquare ? 21 : 23}px ${bodyFont}`;
      ctx.fillStyle = '#D4D2CD';
      const synLines = wrapTextLines(ctx, rawSynopsis, textColW, maxSynLines);
      for (const sl of synLines) {
        if (ty > posterY + posterH - 10) break;
        fillTextRightExact(ctx, sl, textColRight, ty, textColW);
        ty += isSquare ? 34 : 38;
      }
    }

    const ctaY = posterY + posterH + (isSquare ? 72 : 126);
    if (config.ctaText.trim() && ctaY < height - 138) {
      ctx.save();
      drawRoundedRect(ctx, padX, ctaY - 34, width - padX * 2, 68, cardRadius);
      ctx.fillStyle = hexToRgba(accentHex, 0.16);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(accentHex, 0.45);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      ctx.font = `700 24px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, config.ctaText, width - padX * 2 - 40),
        width / 2,
        ctaY,
        width - padX * 2 - 40
      );
    }
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderAnimeListPost(config: AnimeListPostConfig): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = resolvedStyle.cardRadius;

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 50 : isSquare ? 40 : 44}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.title || 'أبرز أنميات الموسم', width - 120),
    width / 2,
    headerBottomY + (isSquare ? 26 : 34),
    width - 120
  );

  ctx.font = `600 ${isSquare ? 21 : 24}px ${bodyFont}`;
  ctx.fillStyle = '#F2D27A';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(
      ctx,
      config.subtitle || `${config.seasonLabelAr} · ${isolateLtr(config.seasonLabelEn)}`,
      width - 120
    ),
    width / 2,
    headerBottomY + (isSquare ? 68 : 80),
    width - 120
  );

  const items = config.items.slice(0, config.kind === 'ranked_list' ? 10 : 12);
  const loadedPosters = await Promise.all(items.map((item) => loadImageSmart(item.coverImage)));

  const topArea = headerBottomY + (isSquare ? 106 : 124);
  const bottomArea = resolvedStyle.showFooter ? height - 134 : height - 60;
  const padX = 56;
  const availW = width - padX * 2;
  const availH = Math.max(200, bottomArea - topArea);

  if (config.kind === 'ranked_list') {
    const count = Math.max(1, items.length);
    const cols = count >= 6 && !isStory ? 2 : 1;
    const rows = Math.ceil(count / cols);
    const gapX = 22;
    const gapY = rows >= 6 ? 14 : 18;
    const rowW = (availW - gapX * (cols - 1)) / cols;
    const rowH = Math.min(isStory ? 175 : 155, (availH - gapY * (rows - 1)) / rows);
    const totalGridH = rows * rowH + (rows - 1) * gapY;
    const startY = topArea + Math.max(0, (availH - totalGridH) / 2);

    items.forEach((item, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const rx = cols === 2 ? width - padX - (col + 1) * rowW - col * gapX : padX;
      const ry = startY + row * (rowH + gapY);

      ctx.save();
      drawRoundedRect(ctx, rx, ry, rowW, rowH, Math.max(10, cardRadius - 2));
      ctx.fillStyle = index === 0 ? hexToRgba(accentHex, 0.2) : palette.cardBg;
      ctx.fill();
      ctx.strokeStyle =
        index === 0 ? hexToRgba(accentHex, 0.72) : 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = index === 0 ? 2 : 1.2;
      ctx.stroke();
      ctx.restore();

      const thumbH = rowH - 18;
      const thumbW = Math.round(thumbH * 0.72);
      const thumbX = rx + rowW - thumbW - 10;
      const thumbY = ry + 9;

      ctx.save();
      drawRoundedRect(ctx, thumbX, thumbY, thumbW, thumbH, 10);
      ctx.clip();
      const img = loadedPosters[index];
      if (img) {
        drawImageCoverTop(ctx, img, thumbX, thumbY, thumbW, thumbH, 0.16);
      } else {
        ctx.fillStyle = '#252A35';
        ctx.fillRect(thumbX, thumbY, thumbW, thumbH);
      }
      ctx.restore();

      const rankSize = rowH >= 120 ? 44 : 36;
      const rankX = rx + 16;
      const rankY = ry + (rowH - rankSize) / 2;
      if (config.showNumbers) {
        ctx.save();
        drawRoundedRect(ctx, rankX, rankY, rankSize, rankSize, 12);
        ctx.fillStyle = index < 3 ? accentHex : 'rgba(255, 255, 255, 0.08)';
        ctx.fill();
        ctx.restore();

        ctx.font = `800 ${rowH >= 120 ? 22 : 18}px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = '#FFFFFF';
        fillTextCenteredExact(ctx, String(index + 1), rankX + rankSize / 2, rankY + rankSize / 2 + 1);
      }

      const textRight = thumbX - 16;
      const textLeft = config.showNumbers ? rankX + rankSize + 14 : rx + 18;
      const textMaxW = Math.max(80, textRight - textLeft);
      const { primary } = getDisplayTitle(item);
      const score = config.showScore ? getAnimeScoreLabel(item) : null;
      const meta = config.showStudioOrDate ? getAnimeMetaSummary(item) : '';

      ctx.font = `700 ${cols === 2 ? 22 : 26}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextRightExact(
        ctx,
        truncateTextToWidth(ctx, primary, textMaxW),
        textRight,
        ry + rowH * (meta || score ? 0.36 : 0.5),
        textMaxW
      );

      if (meta || score) {
        const subLine = [score ? `★ ${isolateLtr(score)}` : null, meta]
          .filter(Boolean)
          .join('  ·  ');
        ctx.font = `500 ${cols === 2 ? 17 : 20}px ${bodyFont}`;
        ctx.fillStyle = '#F2D27A';
        fillTextRightExact(
          ctx,
          truncateTextToWidth(ctx, subLine, textMaxW),
          textRight,
          ry + rowH * 0.68,
          textMaxW
        );
      }
    });
  } else {
    const count = Math.max(1, items.length);
    let cols = 3;
    if (count === 1) cols = 1;
    else if (count <= 4) cols = 2;
    else if (count <= 9) cols = 3;
    else cols = 4;

    const rows = Math.ceil(count / cols);
    const gap = cols >= 4 ? 14 : 20;
    const maxW = (availW - gap * (cols - 1)) / cols;
    const maxH = (availH - gap * (rows - 1)) / rows;
    const ratio = 0.72;
    let cellW = maxW;
    let cellH = cellW / ratio;
    if (cellH > maxH) {
      cellH = maxH;
      cellW = cellH * ratio;
    }

    const totalW = cols * cellW + (cols - 1) * gap;
    const totalH = rows * cellH + (rows - 1) * gap;
    const startX = (width - totalW) / 2;
    const startY = topArea + Math.max(0, (availH - totalH) / 2);

    items.forEach((item, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const x = startX + col * (cellW + gap);
      const y = startY + row * (cellH + gap);

      ctx.save();
      drawRoundedRect(ctx, x, y, cellW, cellH, Math.max(10, cardRadius - 2));
      ctx.clip();
      const img = loadedPosters[index];
      if (img) {
        drawImageCoverTop(ctx, img, x, y, cellW, cellH, 0.16);
      } else {
        ctx.fillStyle = '#1E222B';
        ctx.fillRect(x, y, cellW, cellH);
      }

      const scrimH = Math.round(cellH * 0.46);
      const grad = ctx.createLinearGradient(0, y + cellH - scrimH, 0, y + cellH);
      grad.addColorStop(0, 'rgba(16, 19, 24, 0)');
      grad.addColorStop(0.55, 'rgba(16, 19, 24, 0.82)');
      grad.addColorStop(1, 'rgba(16, 19, 24, 0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y + cellH - scrimH, cellW, scrimH);

      const { primary } = getDisplayTitle(item);
      ctx.font = `700 ${cols >= 4 ? 17 : cols === 3 ? 20 : 24}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      const titleLines = wrapTextLines(ctx, primary, cellW - 20, 2);
      const lineStep = cols >= 4 ? 22 : 26;
      const baseLineY = y + cellH - (titleLines.length === 2 ? 38 : 22);
      titleLines.forEach((tl, lIdx) => {
        fillTextCenteredExact(ctx, tl, x + cellW / 2, baseLineY + lIdx * lineStep, cellW - 18);
      });
      ctx.restore();

      ctx.strokeStyle = hexToRgba(accentHex, 0.44);
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, x, y, cellW, cellH, Math.max(10, cardRadius - 2));
      ctx.stroke();

      if (config.showNumbers) {
        ctx.save();
        drawRoundedRect(ctx, x + 10, y + 10, 36, 36, 10);
        ctx.fillStyle = accentHex;
        ctx.fill();
        ctx.restore();
        ctx.font = `800 18px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = '#FFFFFF';
        fillTextCenteredExact(ctx, String(index + 1), x + 28, y + 29);
      }
    });
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderVersusPost(config: AnimeVersusPostConfig): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = resolvedStyle.cardRadius + 4;

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const [imgA, imgB] = await Promise.all([
    loadImageSmart(config.animeA.coverImage),
    loadImageSmart(config.animeB.coverImage),
  ]);

  const badgeY = headerBottomY + (isSquare ? 20 : 28);
  drawBadgeBox(ctx, config.headerBadge || 'مواجهة الموسم', width / 2, badgeY, {
    bg: hexToRgba(palette.secondaryHex, 0.16),
    border: hexToRgba(palette.secondaryHex, 0.65),
    textColor: '#F2D27A',
    fontSize: 22,
    height: 44,
    fontFamily: displayFont,
  });

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 44 : isSquare ? 34 : 38}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.promptQuestion || 'أيهما تختار؟', width - 110),
    width / 2,
    badgeY + (isSquare ? 56 : 64),
    width - 110
  );

  const paintFighterCard = (
    item: AnimeItem,
    img: HTMLImageElement | null,
    x: number,
    y: number,
    w: number,
    h: number,
    accent: string,
    tagLabel: string
  ) => {
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, cardRadius);
    ctx.clip();
    if (img) {
      drawImageCoverTop(ctx, img, x, y, w, h, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(x, y, w, h);
    }

    const scrimH = Math.round(h * 0.48);
    const scrim = ctx.createLinearGradient(0, y + h - scrimH, 0, y + h);
    scrim.addColorStop(0, 'rgba(16, 19, 24, 0)');
    scrim.addColorStop(0.5, 'rgba(16, 19, 24, 0.85)');
    scrim.addColorStop(1, 'rgba(16, 19, 24, 0.98)');
    ctx.fillStyle = scrim;
    ctx.fillRect(x, y + h - scrimH, w, scrimH);
    ctx.restore();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, x, y, w, h, cardRadius);
    ctx.stroke();

    drawBadgeBox(ctx, tagLabel, x + w - 58, y + 36, {
      bg: accent,
      border: '#FFFFFF',
      textColor: '#FFFFFF',
      fontSize: 22,
      padX: 16,
      height: 40,
      maxWidth: 110,
      fontFamily: displayFont,
    });

    const { primary } = getDisplayTitle(item);
    ctx.font = `800 ${isSquare ? 26 : 30}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapTextLines(ctx, primary, w - 36, 2);
    const baseY = y + h - (config.showSpecs ? 76 : 42) - (titleLines.length - 1) * 34;
    titleLines.forEach((line, idx) => {
      fillTextCenteredExact(ctx, line, x + w / 2, baseY + idx * 34, w - 32);
    });

    if (config.showSpecs) {
      const score = getAnimeScoreLabel(item);
      const specText = [score ? `★ ${isolateLtr(score)}` : null, getAnimeMetaSummary(item)]
        .filter(Boolean)
        .join('  ·  ');
      ctx.font = `600 18px ${bodyFont}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, specText, w - 32),
        x + w / 2,
        y + h - 30,
        w - 32
      );
    }
  };

  const contentTop = badgeY + (isSquare ? 104 : 118);
  const contentBottom = resolvedStyle.showFooter ? height - 146 : height - 70;

  if (isStory) {
    const cardW = width - 160;
    const cardH = Math.floor((contentBottom - contentTop - 44) / 2);
    const cardX = 80;
    paintFighterCard(config.animeA, imgA, cardX, contentTop, cardW, cardH, accentHex, config.labelA || 'A');
    paintFighterCard(
      config.animeB,
      imgB,
      cardX,
      contentTop + cardH + 44,
      cardW,
      cardH,
      palette.secondaryHex,
      config.labelB || 'B'
    );
  } else {
    const padX = 56;
    const gap = 28;
    const cardW = (width - padX * 2 - gap) / 2;
    const cardH = Math.min(isSquare ? 620 : 810, contentBottom - contentTop);
    const cardY = contentTop + Math.max(0, (contentBottom - contentTop - cardH) / 2);
    paintFighterCard(
      config.animeA,
      imgA,
      width - padX - cardW,
      cardY,
      cardW,
      cardH,
      accentHex,
      config.labelA || 'A'
    );
    paintFighterCard(
      config.animeB,
      imgB,
      padX,
      cardY,
      cardW,
      cardH,
      palette.secondaryHex,
      config.labelB || 'B'
    );
  }

  const vsY = (contentTop + contentBottom) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 24;
  ctx.beginPath();
  ctx.arc(width / 2, vsY, 46, 0, Math.PI * 2);
  ctx.fillStyle = '#101318';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#F2D27A';
  ctx.stroke();
  ctx.restore();

  ctx.font = `900 34px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = accentHex;
  fillTextCenteredExact(ctx, 'VS', width / 2, vsY + 2);

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderTierListPost(config: AnimeTierListPostConfig): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const cardRadius = Math.max(10, resolvedStyle.cardRadius);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 48 : isSquare ? 36 : 42}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.title || 'تقييم أنميات الموسم (Tier List)', width - 110),
    width / 2,
    headerBottomY + (isSquare ? 22 : 28),
    width - 110
  );

  ctx.font = `600 ${isSquare ? 19 : 22}px ${bodyFont}`;
  ctx.fillStyle = '#F2D27A';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(
      ctx,
      config.subtitle || `${config.seasonLabelAr} · ما رأيك في هذا الترتيب؟`,
      width - 110
    ),
    width / 2,
    headerBottomY + (isSquare ? 58 : 68),
    width - 110
  );

  const rows = config.tiers.slice(0, 5);
  const allItems = rows.flatMap((r) => r.items);
  const loadedImgs = await Promise.all(allItems.map((it) => loadImageSmart(it.coverImage)));
  const imgById = new Map<number, HTMLImageElement | null>();
  allItems.forEach((it, idx) => imgById.set(it.id, loadedImgs[idx]));

  const topY = headerBottomY + (isSquare ? 92 : 108);
  const bottomY = resolvedStyle.showFooter ? height - 130 : height - 54;
  const padX = 52;
  const availW = width - padX * 2;
  const availH = Math.max(300, bottomY - topY);
  const gapY = rows.length >= 5 ? 12 : 16;
  const rowH = (availH - gapY * Math.max(0, rows.length - 1)) / Math.max(1, rows.length);

  rows.forEach((tier, rIdx) => {
    const ry = topY + rIdx * (rowH + gapY);

    ctx.save();
    drawRoundedRect(ctx, padX, ry, availW, rowH, cardRadius);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = hexToRgba(tier.colorHex, 0.5);
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();

    // Rank Block on RTL right side
    const rankW = isSquare ? 112 : 128;
    const rankX = padX + availW - rankW;
    ctx.save();
    drawRoundedRect(ctx, rankX, ry, rankW, rowH, cardRadius);
    ctx.fillStyle = tier.colorHex;
    ctx.fill();
    ctx.restore();

    ctx.font = `900 ${rowH >= 170 ? 52 : 42}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(ctx, tier.rank, rankX + rankW / 2, ry + rowH * 0.42);

    ctx.font = `700 ${rowH >= 170 ? 20 : 17}px ${displayFont}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, tier.label, rankW - 16),
      rankX + rankW / 2,
      ry + rowH * 0.72,
      rankW - 14
    );

    // Items area on left of Rank Block
    const itemsAreaX = padX + 14;
    const itemsAreaW = rankX - itemsAreaX - 14;
    const tierItems = tier.items.slice(0, 7);

    if (tierItems.length === 0) {
      ctx.font = `500 18px ${bodyFont}`;
      ctx.fillStyle = '#9297A2';
      fillTextCenteredExact(
        ctx,
        'لا توجد أعمال في هذه المرتبة',
        itemsAreaX + itemsAreaW / 2,
        ry + rowH / 2
      );
      return;
    }

    const slotGap = 10;
    const itemH = rowH - 22;
    const maxCardW = (itemsAreaW - slotGap * Math.max(0, tierItems.length - 1)) / tierItems.length;
    const itemW = Math.min(maxCardW, Math.round(itemH * 0.72));
    const totalUsedW = tierItems.length * itemW + (tierItems.length - 1) * slotGap;
    // Start aligned right next to rank block (RTL flow)
    const startRightX = itemsAreaX + itemsAreaW;

    tierItems.forEach((anime, aIdx) => {
      const cx = startRightX - (aIdx + 1) * itemW - aIdx * slotGap;
      const cy = ry + (rowH - itemH) / 2;
      const safeCx = totalUsedW > itemsAreaW ? itemsAreaX + itemsAreaW - (aIdx + 1) * itemW - aIdx * slotGap : cx;

      ctx.save();
      drawRoundedRect(ctx, safeCx, cy, itemW, itemH, 10);
      ctx.clip();
      const img = imgById.get(anime.id);
      if (img) {
        drawImageCoverTop(ctx, img, safeCx, cy, itemW, itemH, 0.16);
      } else {
        ctx.fillStyle = '#242935';
        ctx.fillRect(safeCx, cy, itemW, itemH);
      }

      if (config.showTitles) {
        const scrimH = Math.round(itemH * 0.44);
        const scrim = ctx.createLinearGradient(0, cy + itemH - scrimH, 0, cy + itemH);
        scrim.addColorStop(0, 'rgba(16, 19, 24, 0)');
        scrim.addColorStop(1, 'rgba(16, 19, 24, 0.95)');
        ctx.fillStyle = scrim;
        ctx.fillRect(safeCx, cy + itemH - scrimH, itemW, scrimH);

        ctx.font = `700 ${itemW < 105 ? 12 : 14}px ${displayFont}`;
        ctx.fillStyle = '#FFFFFF';
        fillTextCenteredExact(
          ctx,
          truncateTextToWidth(ctx, getDisplayTitle(anime).primary, itemW - 10),
          safeCx + itemW / 2,
          cy + itemH - 14,
          itemW - 10
        );
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 1.25;
      drawRoundedRect(ctx, safeCx, cy, itemW, itemH, 10);
      ctx.stroke();
    });
  });

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

export async function renderCarouselTopSlideAt(
  config: AnimeCarouselTopConfig,
  slideIndex: number
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = resolvedStyle.cardRadius + 4;

  const items = config.items.slice(0, 10);
  const totalSlides = items.length + 1;
  const clampedIdx = Math.max(0, Math.min(totalSlides - 1, slideIndex));

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const drawSlideIndicators = (yPos: number) => {
    const dotSize = 10;
    const dotGap = 10;
    const totalW = totalSlides * dotSize + (totalSlides - 1) * dotGap;
    const startX = (width - totalW) / 2;
    for (let i = 0; i < totalSlides; i++) {
      ctx.save();
      ctx.beginPath();
      const dx = startX + i * (dotSize + dotGap) + dotSize / 2;
      ctx.arc(dx, yPos, i === clampedIdx ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = i === clampedIdx ? accentHex : 'rgba(255, 255, 255, 0.25)';
      ctx.fill();
      ctx.restore();
    }
  };

  if (clampedIdx === 0) {
    // Cover Slide
    const previewItems = items.slice(0, 4);
    const loadedImgs = await Promise.all(previewItems.map((i) => loadImageSmart(i.coverImage)));

    const badgeY = headerBottomY + (isSquare ? 22 : 30);
    drawBadgeBox(ctx, `عد تنازلي · TOP ${items.length}`, width / 2, badgeY, {
      bg: hexToRgba(accentHex, 0.22),
      border: hexToRgba(accentHex, 0.78),
      textColor: palette.badgeTextHex || '#FFFFFF',
      fontSize: 22,
      height: 46,
      fontFamily: displayFont,
    });

    ctx.textBaseline = 'middle';
    ctx.font = `800 ${isStory ? 56 : isSquare ? 42 : 48}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapTextLines(ctx, config.title || `أفضل ${items.length} أنميات`, width - 120, 2);
    let ty = badgeY + (isSquare ? 62 : 76);
    for (const line of titleLines) {
      fillTextCenteredExact(ctx, line, width / 2, ty, width - 120);
      ty += isStory ? 66 : 54;
    }

    ctx.font = `600 ${isSquare ? 21 : 24}px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, config.subtitle || config.seasonLabelAr, width - 120),
      width / 2,
      ty + 4,
      width - 120
    );

    // Mini fan/grid of top covers
    const artTop = ty + 48;
    const artBottom = (resolvedStyle.showFooter ? height - 186 : height - 110);
    const artH = Math.min(isStory ? 640 : 470, artBottom - artTop);
    const cols = Math.min(4, Math.max(1, previewItems.length));
    const cardGap = 18;
    const cardW = Math.min(220, (width - 140 - cardGap * (cols - 1)) / cols);
    const totalFanW = cols * cardW + (cols - 1) * cardGap;
    const fanX = (width - totalFanW) / 2;

    previewItems.forEach((_, idx) => {
      const x = fanX + idx * (cardW + cardGap);
      const yOffset = idx % 2 === 0 ? 0 : 24;
      const y = artTop + yOffset;
      const h = artH - 28;
      ctx.save();
      drawRoundedRect(ctx, x, y, cardW, h, cardRadius - 2);
      ctx.clip();
      const img = loadedImgs[idx];
      if (img) {
        drawImageCoverTop(ctx, img, x, y, cardW, h, 0.16);
      } else {
        ctx.fillStyle = '#1E222B';
        ctx.fillRect(x, y, cardW, h);
      }
      ctx.restore();

      ctx.strokeStyle = hexToRgba(palette.secondaryHex, 0.55);
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, x, y, cardW, h, cardRadius - 2);
      ctx.stroke();
    });

    const ctaY = resolvedStyle.showFooter ? height - 166 : height - 92;
    drawBadgeBox(ctx, 'مرر لليسار لاكتشاف المركز الأول ⬅️', width / 2, ctaY, {
      bg: palette.cardBg,
      border: hexToRgba(palette.secondaryHex, 0.65),
      textColor: '#F2D27A',
      fontSize: 22,
      height: 50,
      fontFamily: displayFont,
    });
    drawSlideIndicators(ctaY + 40);
  } else {
    // Individual Countdown Slide
    const listPos = config.countdownOrder
      ? items.length - clampedIdx
      : clampedIdx - 1;
    const item = items[listPos] ?? items[0];
    const rankNumber = listPos + 1;
    const [posterImg, bannerImg] = await Promise.all([
      loadImageSmart(item.coverImage),
      item.bannerImage ? loadImageSmart(item.bannerImage) : Promise.resolve(null),
    ]);

    const ambient = bannerImg || posterImg;
    if (ambient && !resolvedStyle.customBgImageUrl) {
      ctx.save();
      ctx.globalAlpha = 0.12;
      drawImageCoverTop(ctx, ambient, 28, 28, width - 56, height - 56, 0.3);
      ctx.restore();
    }

    const rankBadgeY = headerBottomY + (isSquare ? 22 : 30);
    const rankText = rankNumber === 1 ? '🏆 المركز الأول  #1' : `المركز  #${rankNumber}`;
    drawBadgeBox(ctx, rankText, width / 2, rankBadgeY, {
      bg: rankNumber === 1 ? 'rgba(212, 175, 55, 0.25)' : hexToRgba(accentHex, 0.22),
      border: rankNumber === 1 ? '#F2D27A' : accentHex,
      textColor: rankNumber === 1 ? '#F2D27A' : '#FFFFFF',
      fontSize: 26,
      height: 50,
      fontFamily: displayFont,
    });

    const posterTop = rankBadgeY + 48;
    const posterH = isStory ? 660 : isSquare ? 410 : 540;
    const posterW = Math.round(posterH * 0.72);
    const posterX = (width - posterW) / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    drawRoundedRect(ctx, posterX, posterTop, posterW, posterH, cardRadius);
    ctx.fillStyle = '#1E222B';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, posterX, posterTop, posterW, posterH, cardRadius);
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, posterX, posterTop, posterW, posterH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(posterX, posterTop, posterW, posterH);
    }
    ctx.restore();

    ctx.strokeStyle = rankNumber === 1 ? '#F2D27A' : hexToRgba(accentHex, 0.75);
    ctx.lineWidth = rankNumber === 1 ? 4 : 2.5;
    drawRoundedRect(ctx, posterX, posterTop, posterW, posterH, cardRadius);
    ctx.stroke();

    const scoreLabel = config.showScore ? getAnimeScoreLabel(item) : null;
    if (scoreLabel) {
      drawBadgeBox(ctx, `★ ${isolateLtr(scoreLabel)}`, posterX + 82, posterTop + 34, {
        bg: 'rgba(16, 19, 24, 0.92)',
        border: 'rgba(212, 175, 55, 0.82)',
        textColor: '#F2D27A',
        fontSize: 20,
        padX: 16,
        height: 40,
        fontFamily: displayFont,
      });
    }

    let cursorY = posterTop + posterH + (isSquare ? 36 : 44);
    const { primary } = getDisplayTitle(item);
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${isStory ? 42 : isSquare ? 32 : 38}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapTextLines(ctx, primary, width - 120, 2);
    for (const tl of titleLines) {
      fillTextCenteredExact(ctx, tl, width / 2, cursorY, width - 120);
      cursorY += isSquare ? 40 : 48;
    }

    ctx.font = `600 ${isSquare ? 19 : 22}px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, getAnimeMetaSummary(item), width - 120),
      width / 2,
      cursorY + 6,
      width - 120
    );
    cursorY += 38;

    const syn = (item.arabicSynopsis || '').trim();
    const maxFooterTop = resolvedStyle.showFooter ? height - 155 : height - 80;
    if (config.showSynopsis && syn && cursorY + 75 < maxFooterTop) {
      ctx.font = `500 ${isSquare ? 19 : 21}px ${bodyFont}`;
      ctx.fillStyle = '#D4D2CD';
      const synLines = wrapTextLines(ctx, syn, width - 150, isStory ? 4 : 2);
      for (const sl of synLines) {
        if (cursorY > maxFooterTop - 32) break;
        fillTextCenteredExact(ctx, sl, width / 2, cursorY + 12, width - 150);
        cursorY += 32;
      }
    }

    drawSlideIndicators(resolvedStyle.showFooter ? height - 126 : height - 52);
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

export async function renderCarouselTopSlides(
  config: AnimeCarouselTopConfig
): Promise<CarouselSlideResult[]> {
  await ensureStudioFontsLoaded();
  const items = config.items.slice(0, 10);
  const totalSlides = items.length + 1;
  const results: CarouselSlideResult[] = [];

  for (let i = 0; i < totalSlides; i++) {
    const img = await renderCarouselTopSlideAt(config, i);
    const rankNum = config.countdownOrder ? items.length - i + 1 : i;
    const label = i === 0 ? 'الغلاف (Cover)' : `المركز #${rankNum}`;
    const filename =
      i === 0
        ? `01-cover-${config.aspect}.png`
        : `${String(i + 1).padStart(2, '0')}-rank-${rankNum}-${config.aspect}.png`;
    results.push({
      slideNumber: i + 1,
      totalSlides,
      label,
      filename,
      image: img,
    });
  }

  return results;
}

async function renderWeeklyOverviewPost(
  config: AnimeWeeklyOverviewConfig
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: false,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius - 2);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isSquare ? 36 : 44}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    config.title || 'جدول البث الأسبوعي الكامل',
    width / 2,
    headerBottomY + (isSquare ? 24 : 30),
    width - 100
  );

  ctx.font = `700 ${isSquare ? 20 : 24}px ${bodyFont}`;
  ctx.fillStyle = '#F2D27A';
  fillTextCenteredExact(
    ctx,
    `${config.seasonLabelAr}  ·  ${isolateLtr(config.seasonLabelEn)}`,
    width / 2,
    headerBottomY + (isSquare ? 62 : 72),
    width - 100
  );

  const topY = headerBottomY + (isSquare ? 96 : 112);
  const bottomY = resolvedStyle.showFooter ? height - 132 : height - 56;
  const padX = 52;
  const availW = width - padX * 2;
  const availH = bottomY - topY;

  const cols = isStory ? 1 : 2;
  const gap = 16;
  const rows = cols === 1 ? 7 : 4;
  const cardW = (availW - gap * (cols - 1)) / cols;
  const cardH = (availH - gap * (rows - 1)) / rows;

  ORDERED_WEEKDAYS.forEach((dayKey, index) => {
    const dayItems = (config.itemsByDay[dayKey] ?? []).slice(0, config.maxPerDay);
    const col = cols === 1 ? 0 : index % 2;
    const row = cols === 1 ? index : Math.floor(index / 2);
    const isLastFullSpan = cols === 2 && index === 6;
    const boxW = isLastFullSpan ? availW : cardW;
    const boxX = isLastFullSpan
      ? padX
      : cols === 2
        ? width - padX - (col + 1) * cardW - col * gap
        : padX;
    const boxY = topY + row * (cardH + gap);

    ctx.save();
    drawRoundedRect(ctx, boxX, boxY, boxW, cardH, cardRadius);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.borderTint;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, boxX, boxY, boxW, 40, cardRadius);
    ctx.fillStyle = hexToRgba(accentHex, 0.18);
    ctx.fill();
    ctx.restore();

    ctx.font = `800 20px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextRightExact(ctx, `يوم ${WEEKDAY_LABELS_AR[dayKey]}`, boxX + boxW - 18, boxY + 21, boxW - 90);

    ctx.font = `700 17px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = '#F2D27A';
    ctx.textAlign = 'left';
    ctx.fillText(
      `${(config.itemsByDay[dayKey] ?? []).length} عمل`,
      boxX + 18,
      boxY + 21
    );

    if (dayItems.length === 0) {
      ctx.font = `500 17px ${bodyFont}`;
      ctx.fillStyle = '#9297A2';
      fillTextRightExact(
        ctx,
        'لا توجد أعمال مجدولة لهذا اليوم',
        boxX + boxW - 18,
        boxY + cardH * 0.64,
        boxW - 36
      );
      return;
    }

    const lineStep = Math.min(34, (cardH - 52) / Math.max(1, dayItems.length));
    dayItems.forEach((anime, aIdx) => {
      const ly = boxY + 60 + aIdx * lineStep;
      const { primary } = getDisplayTitle(anime);
      ctx.font = `600 ${isSquare ? 16 : 18}px ${bodyFont}`;
      ctx.fillStyle = '#E5E7EB';
      fillTextRightExact(
        ctx,
        `• ${truncateTextToWidth(ctx, primary, boxW - 42)}`,
        boxX + boxW - 18,
        ly,
        boxW - 36
      );
    });
  });

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

// =========================================================================
// Shared Helpers for Structural Editorial Layouts (No Nested Frame Boxes)
// =========================================================================

async function paintCleanCanvasBg(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  resolved: StudioStyleConfig,
  accentHex: string
): Promise<void> {
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const rad = ((resolved.gradientAngle - 90) * Math.PI) / 180;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.hypot(width, height) / 2;
  const grad = ctx.createLinearGradient(
    cx - Math.cos(rad) * radius,
    cy - Math.sin(rad) * radius,
    cx + Math.cos(rad) * radius,
    cy + Math.sin(rad) * radius
  );
  grad.addColorStop(0, resolved.customBgStart || palette.bgStart);
  grad.addColorStop(1, resolved.customBgEnd || palette.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  if (resolved.customBgImageUrl) {
    const customImg = await loadImageSmart(resolved.customBgImageUrl);
    if (customImg) {
      drawImageCoverTop(ctx, customImg, 0, 0, width, height, 0.5);
      const dim = Math.max(0.1, Math.min(0.92, resolved.overlayOpacity ?? 0.55));
      ctx.fillStyle = `rgba(10, 12, 18, ${dim})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  const ambient = ctx.createRadialGradient(width * 0.82, height * 0.14, 30, width * 0.82, height * 0.14, width * 0.85);
  ambient.addColorStop(0, hexToRgba(accentHex, 0.18));
  ambient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = ambient;
  ctx.fillRect(0, 0, width, height);
}

async function drawCompactBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  maxH: number,
  customLogoUrl: string | null | undefined,
  style: StudioStyleConfig,
  align: 'left' | 'right' | 'center' = 'right'
): Promise<number> {
  if (!style.showLogo) return 0;
  const logoImg = await loadImageSmart(customLogoUrl || OFFICIAL_LOGO_URL);
  if (logoImg && logoImg.width > 0 && logoImg.height > 0) {
    const logoScale = Math.max(0.6, Math.min(1.8, style.logoScale ?? 1));
    const effMaxH = maxH * logoScale;
    const maxW = Math.max(280, Math.round(maxH * 2.4)) * logoScale;
    const scale = Math.min(maxW / logoImg.width, effMaxH / logoImg.height);
    const targetW = logoImg.width * scale;
    const targetH = logoImg.height * scale;
    const drawX =
      align === 'right' ? x - targetW : align === 'center' ? x - targetW / 2 : x;
    const drawY = Math.max(8, y + (maxH - targetH) / 2);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 14;
    ctx.drawImage(logoImg, drawX, drawY, targetW, targetH);
    ctx.restore();
    return targetW;
  }
  const ff = getDisplayFontForPreset(style.fontPreset);
  ctx.save();
  ctx.font = `800 ${Math.round(maxH * 0.52)}px ${ff}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = 12;
  if (align === 'right') {
    fillTextRightExact(ctx, 'OtakuFlQma', x, y + maxH / 2, 220);
  } else if (align === 'center') {
    fillTextCenteredExact(ctx, 'OtakuFlQma', x, y + maxH / 2, 220);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText('OtakuFlQma', x, y + maxH / 2, 220);
  }
  ctx.restore();
  return 160;
}

function drawMinimalFooterLine(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  handle: string | undefined,
  accentHex: string,
  showFooter: boolean,
  isLightPaper = false
): void {
  if (!showFooter) return;
  const safeHandle = (handle || '@OtakuFlQma').trim() || '@OtakuFlQma';
  const y = height - 42;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = `700 18px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = isLightPaper ? '#3A3224' : 'rgba(255, 255, 255, 0.78)';
  fillTextCenteredExact(ctx, isolateLtr(`${safeHandle}  ·  OtakuFlQma`), width / 2, y, width - 120);
  ctx.fillStyle = accentHex;
  ctx.fillRect(width / 2 - 42, y - 24, 84, 2.5);
  ctx.restore();
}

function getRawTenScore(anime: AnimeItem): number | null {
  const unified = anime.crossSource?.unifiedScore;
  const raw =
    typeof unified === 'number' && Number.isFinite(unified) && unified > 0
      ? unified
      : typeof anime.score === 'number' && Number.isFinite(anime.score) && anime.score > 0
        ? anime.score
        : null;
  if (raw === null) return null;
  return raw > 10 ? raw / 10 : raw;
}

function computeAutoCountdownLabel(anime: AnimeItem): string {
  const { year, month, day } = anime.startDate;
  if (year && month && day) {
    const target = new Date(year, month - 1, day);
    target.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays === 0) return 'يعرض اليوم';
    if (diffDays === 1) return 'غدًا';
    if (diffDays > 1 && diffDays <= 120) return `بعد ${diffDays} يوم`;
    if (diffDays < 0 && anime.weekday && anime.weekday !== 'tba') {
      return `كل ${WEEKDAY_LABELS_AR[anime.weekday]}`;
    }
    return `${day}/${month}/${year}`;
  }
  if (anime.weekday && anime.weekday !== 'tba') {
    return `كل ${WEEKDAY_LABELS_AR[anime.weekday]}`;
  }
  if (year && month) return `${month}/${year}`;
  return 'قريبًا';
}

function drawDiagonalHazardStripes(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  stripeColor: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = stripeColor;
  const step = 28;
  for (let i = -h; i < w + h; i += step) {
    ctx.beginPath();
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + 12, y + h);
    ctx.lineTo(x + i + 12 + h * 0.7, y);
    ctx.lineTo(x + i + h * 0.7, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawPlaceholderArtwork(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accentHex: string,
  bgEnd: string
): void {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, hexToRgba(accentHex, 0.35));
  g.addColorStop(1, bgEnd);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

// =========================================================================
// LAYOUT 1: Split Editorial (انقسام مجلة)
// Half angled full-bleed artwork + Half clean editorial typography column
// =========================================================================

async function renderSplitEditorialLayout(
  config: AnimeSpotlightPostConfig,
  _options?: AnimePostLayoutRenderOptions
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const isPaperTheme = resolved.theme === 'parchment';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  const [posterImg, bannerImg] = await Promise.all([
    loadImageSmart(config.anime.coverImage),
    config.anime.bannerImage ? loadImageSmart(config.anime.bannerImage) : Promise.resolve(null),
  ]);

  // Base editorial surface
  if (isPaperTheme) {
    ctx.fillStyle = '#F5EFE2';
    ctx.fillRect(0, 0, width, height);
  } else {
    await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);
  }

  const inkPrimary = isPaperTheme ? '#171411' : '#FFFFFF';
  const inkSecondary = isPaperTheme ? '#4A4236' : '#D4D2CD';
  const inkMuted = isPaperTheme ? '#746858' : '#9297A2';
  const ruleColor = isPaperTheme ? 'rgba(23, 20, 17, 0.16)' : 'rgba(255, 255, 255, 0.14)';

  const { primary } = getDisplayTitle(config.anime);
  const titleText = (config.headlineOverride || '').trim() || primary;
  const englishSub =
    config.anime.title.english && config.anime.title.english !== titleText
      ? config.anime.title.english
      : config.anime.title.romaji !== titleText
        ? config.anime.title.romaji
        : '';
  const scoreNum = config.showScore ? getRawTenScore(config.anime) : null;
  const airLabel = config.showAirDate ? getAnimeAirLabel(config.anime) : null;
  const rawSynopsis = (config.synopsisOverride ?? config.anime.arabicSynopsis ?? '').trim();
  const genresAr = config.anime.genres.slice(0, 2).map(translateGenre).join(' · ');
  const fmt = (config.anime.format && FORMAT_LABELS_AR[config.anime.format]) || config.anime.format || 'TV';
  const studioName = config.anime.studios[0] || CATEGORY_LABELS_AR[config.anime.category];

  if (isStory) {
    // 9:16 Magazine Spread: Top angled full-bleed artwork + Bottom editorial column
    const cutLeftY = 980;
    const cutRightY = 850;
    const heroImg = bannerImg && bannerImg.width / bannerImg.height < 1.35 ? bannerImg : posterImg;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(width, 0);
    ctx.lineTo(width, cutRightY);
    ctx.lineTo(0, cutLeftY);
    ctx.closePath();
    ctx.clip();
    if (heroImg) {
      drawImageCoverTop(ctx, heroImg, 0, 0, width, cutLeftY + 20, 0.16);
    } else {
      drawPlaceholderArtwork(ctx, 0, 0, width, cutLeftY + 20, accentHex, palette.bgEnd);
    }
    const topVig = ctx.createLinearGradient(0, 0, 0, 260);
    topVig.addColorStop(0, 'rgba(10, 12, 18, 0.72)');
    topVig.addColorStop(1, 'rgba(10, 12, 18, 0)');
    ctx.fillStyle = topVig;
    ctx.fillRect(0, 0, width, 260);
    ctx.restore();

    // Sharp diagonal seam line
    ctx.save();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-10, cutLeftY + 1);
    ctx.lineTo(width + 10, cutRightY - 1);
    ctx.stroke();
    ctx.restore();

    // Subtle secondary accent hairline parallel to slash
    ctx.save();
    ctx.strokeStyle = hexToRgba(secondaryHex, 0.65);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-10, cutLeftY + 16);
    ctx.lineTo(width + 10, cutRightY + 14);
    ctx.stroke();
    ctx.restore();

    // Top logo floating on artwork
    await drawCompactBrandMark(ctx, width - 52, 34, 118, config.brand.customLogoUrl, resolved, 'right');

    // Bottom editorial typography column
    const padX = 76;
    const textRight = width - padX;
    const colW = width - padX * 2;
    let ty = cutLeftY + 62;

    // Issue kicker + accent bar
    ctx.fillStyle = accentHex;
    ctx.fillRect(textRight - 46, ty - 2, 46, 4);
    ctx.font = `700 22px ${displayFont}`;
    ctx.fillStyle = isPaperTheme ? '#8C6212' : secondaryHex;
    ctx.textBaseline = 'middle';
    fillTextRightExact(
      ctx,
      `${config.kickerBadge || 'اختيار المحرر'}  ·  ${config.seasonLabelAr}`,
      textRight - 60,
      ty,
      colW - 60
    );
    ty += 64;

    // Dominant display headline
    ctx.font = `800 62px ${displayFont}`;
    ctx.fillStyle = inkPrimary;
    const titleLines = wrapTextLines(ctx, titleText, colW, 2);
    for (const line of titleLines) {
      fillTextRightExact(ctx, line, textRight, ty, colW);
      ty += 76;
    }

    if (englishSub) {
      ctx.font = `600 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = inkMuted;
      fillTextRightExact(ctx, isolateLtr(truncateTextToWidth(ctx, englishSub, colW)), textRight, ty - 4, colW);
      ty += 42;
    }

    // Hairline divider
    ctx.fillStyle = ruleColor;
    ctx.fillRect(padX, ty + 8, colW, 1.5);
    ty += 46;

    // Score + unboxed editorial specs row
    if (scoreNum !== null) {
      ctx.font = `800 72px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = accentHex;
      ctx.textAlign = 'left';
      ctx.fillText(isolateLtr(scoreNum.toFixed(1)), padX, ty + 20);
      ctx.font = `600 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = inkMuted;
      ctx.fillText('/10', padX + 132, ty + 34);
    }

    ctx.font = `700 24px ${bodyFont}`;
    ctx.fillStyle = inkPrimary;
    fillTextRightExact(ctx, `${studioName}  ·  ${fmt}`, textRight, ty + 4, scoreNum !== null ? colW - 210 : colW);

    const specLine2 = [
      config.anime.episodes ? `${config.anime.episodes} حلقة` : null,
      genresAr || null,
      airLabel || null,
    ]
      .filter(Boolean)
      .join('  ·  ');
    ctx.font = `500 21px ${bodyFont}`;
    ctx.fillStyle = inkSecondary;
    fillTextRightExact(
      ctx,
      truncateTextToWidth(ctx, specLine2, scoreNum !== null ? colW - 210 : colW),
      textRight,
      ty + 46,
      scoreNum !== null ? colW - 210 : colW
    );
    ty += 98;

    ctx.fillStyle = ruleColor;
    ctx.fillRect(padX, ty, colW, 1.5);
    ty += 40;

    if (config.showSynopsis && rawSynopsis) {
      ctx.font = `500 25px ${bodyFont}`;
      ctx.fillStyle = inkSecondary;
      const synLines = wrapTextLines(ctx, rawSynopsis, colW, 5);
      for (const sl of synLines) {
        if (ty > height - 150) break;
        fillTextRightExact(ctx, sl, textRight, ty, colW);
        ty += 42;
      }
      ty += 22;
    }

    if (config.ctaText.trim() && ty < height - 100) {
      ctx.font = `700 24px ${displayFont}`;
      ctx.fillStyle = accentHex;
      fillTextRightExact(ctx, truncateTextToWidth(ctx, config.ctaText, colW), textRight, Math.min(height - 108, ty + 20), colW);
    }
  } else {
    // 4:5 and 1:1 Magazine Spread: Left diagonal full-bleed artwork + Right matte editorial column
    const cutTopX = isSquare ? 505 : 535;
    const cutBotX = isSquare ? 435 : 460;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(cutTopX, 0);
    ctx.lineTo(cutBotX, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, 0, 0, cutTopX + 20, height, 0.16);
    } else {
      drawPlaceholderArtwork(ctx, 0, 0, cutTopX + 20, height, accentHex, palette.bgEnd);
    }
    const edgeShade = ctx.createLinearGradient(cutBotX - 100, 0, cutTopX, 0);
    edgeShade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edgeShade.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
    ctx.fillStyle = edgeShade;
    ctx.fillRect(0, 0, cutTopX + 10, height);
    ctx.restore();

    // Diagonal sharp magazine seam
    ctx.save();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cutTopX, -10);
    ctx.lineTo(cutBotX, height + 10);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(secondaryHex, 0.65);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cutTopX + 14, -10);
    ctx.lineTo(cutBotX + 14, height + 10);
    ctx.stroke();
    ctx.restore();

    // Left floating issue number / season tag on bottom of image
    if (scoreNum !== null) {
      ctx.save();
      const badgeX = 40;
      const badgeY = height - (isSquare ? 110 : 126);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 18;
      ctx.fillStyle = accentHex;
      ctx.fillRect(badgeX, badgeY, 138, 72);
      ctx.restore();

      ctx.font = `800 38px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      fillTextCenteredExact(ctx, isolateLtr(scoreNum.toFixed(1)), 40 + 69, badgeY + 30);
      ctx.font = `600 13px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      fillTextCenteredExact(ctx, 'RATING / 10', 40 + 69, badgeY + 57);
    }

    // Right Editorial Text Column
    const colRight = width - 58;
    const colLeftMin = cutTopX + 44;
    const colW = colRight - colLeftMin;
    let ty = isSquare ? 52 : 66;

    // Brand mark right-aligned inside editorial column
    const markH = isSquare ? 88 : 104;
    await drawCompactBrandMark(ctx, colRight, ty, markH, config.brand.customLogoUrl, resolved, 'right');
    ty += markH + (isSquare ? 34 : 50);

    // Kicker with clean underline bar
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${isSquare ? 19 : 21}px ${displayFont}`;
    ctx.fillStyle = isPaperTheme ? '#8C6212' : secondaryHex;
    fillTextRightExact(ctx, truncateTextToWidth(ctx, config.kickerBadge || 'اختيار المجلة', colW), colRight, ty, colW);
    ty += 22;
    ctx.fillStyle = accentHex;
    ctx.fillRect(colRight - 72, ty, 72, 4);
    ty += isSquare ? 46 : 58;

    // Giant editorial headline
    const headlineSize = isSquare ? 46 : 54;
    ctx.font = `800 ${headlineSize}px ${displayFont}`;
    ctx.fillStyle = inkPrimary;
    const titleLines = wrapTextLines(ctx, titleText, colW, 3);
    for (const line of titleLines) {
      fillTextRightExact(ctx, line, colRight, ty, colW);
      ty += isSquare ? 56 : 66;
    }

    if (englishSub) {
      ctx.font = `600 ${isSquare ? 17 : 19}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = inkMuted;
      fillTextRightExact(ctx, isolateLtr(truncateTextToWidth(ctx, englishSub, colW)), colRight, ty - 2, colW);
      ty += 34;
    }

    // Hairline rule + tabular metadata stack
    ctx.fillStyle = ruleColor;
    ctx.fillRect(colLeftMin, ty + 8, colW, 1.5);
    ty += isSquare ? 36 : 44;

    const specPairs: Array<{ label: string; value: string }> = [
      { label: 'الموسم', value: config.seasonLabelAr },
      { label: 'الاستوديو', value: studioName },
      { label: 'النوع / الحلقات', value: config.anime.episodes ? `${fmt} · ${config.anime.episodes} حلقة` : fmt },
    ];
    if (airLabel) {
      specPairs.push({ label: 'موعد البث', value: airLabel });
    }

    for (const pair of specPairs) {
      ctx.font = `600 ${isSquare ? 15 : 16}px ${bodyFont}`;
      ctx.fillStyle = inkMuted;
      fillTextRightExact(ctx, pair.label, colRight, ty, colW * 0.42);
      ctx.font = `700 ${isSquare ? 18 : 20}px ${bodyFont}`;
      ctx.fillStyle = inkPrimary;
      fillTextRightExact(
        ctx,
        truncateTextToWidth(ctx, pair.value, colW * 0.62),
        colRight - (isSquare ? 115 : 128),
        ty,
        colW - (isSquare ? 115 : 128)
      );
      ty += isSquare ? 34 : 40;
    }

    if (genresAr) {
      ty += 4;
      ctx.font = `700 ${isSquare ? 16 : 18}px ${bodyFont}`;
      ctx.fillStyle = accentHex;
      fillTextRightExact(ctx, truncateTextToWidth(ctx, genresAr, colW), colRight, ty, colW);
      ty += isSquare ? 30 : 36;
    }

    ctx.fillStyle = ruleColor;
    ctx.fillRect(colLeftMin, ty, colW, 1.5);
    ty += isSquare ? 28 : 36;

    if (config.showSynopsis && rawSynopsis) {
      const maxSynLines = isSquare ? 4 : 6;
      ctx.font = `500 ${isSquare ? 19 : 21}px ${bodyFont}`;
      ctx.fillStyle = inkSecondary;
      const synLines = wrapTextLines(ctx, rawSynopsis, colW, maxSynLines);
      for (const sl of synLines) {
        if (ty > height - 135) break;
        fillTextRightExact(ctx, sl, colRight, ty, colW);
        ty += isSquare ? 30 : 35;
      }
    }

    if (config.ctaText.trim()) {
      ctx.font = `700 ${isSquare ? 18 : 20}px ${displayFont}`;
      ctx.fillStyle = accentHex;
      fillTextRightExact(ctx, truncateTextToWidth(ctx, config.ctaText, colW), colRight, height - 96, colW);
    }
  }

  drawMinimalFooterLine(ctx, width, height, config.brand.socialHandle, accentHex, resolved.showFooter, isPaperTheme);
  return canvasToPngResult(canvas);
}

// =========================================================================
// LAYOUT 2: Minimal Poster Card (بوستر مينيمال)
// Full-bleed edge-to-edge key visual, deep cinematic scrim, colossal title
// =========================================================================

async function renderMinimalPosterLayout(
  config: AnimeSpotlightPostConfig,
  _options?: AnimePostLayoutRenderOptions
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  const posterImg = await loadImageSmart(config.anime.coverImage || config.anime.bannerImage);

  // Full-bleed edge-to-edge artwork — ZERO borders, ZERO card boxes
  if (posterImg) {
    drawImageCoverTop(ctx, posterImg, 0, 0, width, height, 0.14);
  } else {
    await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);
  }

  // Soft top vignette strictly for clean logo/rating legibility
  const topVig = ctx.createLinearGradient(0, 0, 0, 260);
  topVig.addColorStop(0, 'rgba(8, 10, 14, 0.72)');
  topVig.addColorStop(0.55, 'rgba(8, 10, 14, 0.25)');
  topVig.addColorStop(1, 'rgba(8, 10, 14, 0)');
  ctx.fillStyle = topVig;
  ctx.fillRect(0, 0, width, 260);

  // Cinematic bottom multi-stop scrim
  const scrimStart = isStory ? height * 0.48 : isSquare ? height * 0.36 : height * 0.42;
  const botScrim = ctx.createLinearGradient(0, scrimStart, 0, height);
  botScrim.addColorStop(0, 'rgba(8, 10, 14, 0)');
  botScrim.addColorStop(0.35, 'rgba(8, 10, 14, 0.45)');
  botScrim.addColorStop(0.68, 'rgba(8, 10, 14, 0.86)');
  botScrim.addColorStop(1, 'rgba(8, 10, 14, 0.98)');
  ctx.fillStyle = botScrim;
  ctx.fillRect(0, scrimStart, width, height - scrimStart);

  // Subtle accent wash from bottom corner
  const glow = ctx.createRadialGradient(width * 0.5, height, 40, width * 0.5, height, width * 0.85);
  glow.addColorStop(0, hexToRgba(accentHex, 0.22));
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, height * 0.5, width, height * 0.5);

  // Top quiet elements: logo on right + clean unboxed rating on left
  await drawCompactBrandMark(ctx, width - 50, 32, isSquare ? 96 : 114, config.brand.customLogoUrl, resolved, 'right');

  const scoreLabel = config.showScore ? getAnimeScoreLabel(config.anime) : null;
  if (scoreLabel) {
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 16;
    ctx.font = `800 ${isSquare ? 28 : 34}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = secondaryHex;
    ctx.fillText(`★ ${isolateLtr(scoreLabel.replace('/10', ''))}`, 56, isSquare ? 78 : 84);
    ctx.restore();
  }

  // Ultra-clean bottom typographic block
  const { primary } = getDisplayTitle(config.anime);
  const titleText = (config.headlineOverride || '').trim() || primary;
  const englishSub =
    config.anime.title.english && config.anime.title.english !== titleText
      ? config.anime.title.english
      : config.anime.title.romaji !== titleText
        ? config.anime.title.romaji
        : '';
  const fmt = (config.anime.format && FORMAT_LABELS_AR[config.anime.format]) || config.anime.format || 'TV';
  const airDay =
    config.showAirDate && config.anime.weekday && config.anime.weekday !== 'tba'
      ? WEEKDAY_LABELS_AR[config.anime.weekday]
      : null;
  const compactMeta = [
    config.anime.studios[0] || null,
    fmt,
    config.anime.episodes ? `${config.anime.episodes} حلقة` : null,
    airDay,
  ]
    .filter(Boolean)
    .join('  ·  ');

  const bottomPad = resolved.showFooter ? (isStory ? 118 : 104) : 72;
  const maxW = width - 120;

  // Measure lines from bottom upward so everything rests cleanly at the bottom edge
  const metaY = height - bottomPad;
  const engY = englishSub ? metaY - 40 : metaY;
  const ruleY = engY - (englishSub ? 34 : 38);

  const headlineFontSize = isStory ? 76 : isSquare ? 58 : 68;
  ctx.font = `800 ${headlineFontSize}px ${displayFont}`;
  const titleLines = wrapTextLines(ctx, titleText, maxW, 2);
  const lineStep = headlineFontSize + 14;
  const titleBottomY = ruleY - 36;

  // Quiet single kicker line directly above title
  const kickerY = titleBottomY - (titleLines.length - 1) * lineStep - headlineFontSize * 0.85 - 26;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${isSquare ? 20 : 22}px ${displayFont}`;
  ctx.fillStyle = secondaryHex;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 14;
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, `${config.seasonLabelAr}  ·  ${config.kickerBadge || 'بوستر الموسم'}`, maxW),
    width / 2,
    kickerY,
    maxW
  );

  // Colossal Display Title
  ctx.font = `800 ${headlineFontSize}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 24;
  titleLines.forEach((line, idx) => {
    const ly = titleBottomY - (titleLines.length - 1 - idx) * lineStep;
    fillTextCenteredExact(ctx, line, width / 2, ly, maxW);
  });
  ctx.restore();

  // Single crisp accent hairline rule
  ctx.fillStyle = accentHex;
  ctx.fillRect((width - 104) / 2, ruleY, 104, 4);

  if (englishSub) {
    ctx.font = `600 ${isSquare ? 19 : 22}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.textBaseline = 'middle';
    fillTextCenteredExact(ctx, isolateLtr(truncateTextToWidth(ctx, englishSub, maxW)), width / 2, engY, maxW);
  }

  ctx.font = `600 ${isSquare ? 20 : 23}px ${bodyFont}`;
  ctx.fillStyle = '#E5E7EB';
  fillTextCenteredExact(ctx, truncateTextToWidth(ctx, compactMeta, maxW), width / 2, metaY, maxW);

  if (resolved.showFooter) {
    const safeHandle = (config.brand.socialHandle || '@OtakuFlQma').trim() || '@OtakuFlQma';
    ctx.font = `700 18px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
    fillTextCenteredExact(ctx, isolateLtr(safeHandle), width / 2, height - 38, maxW);
  }

  return canvasToPngResult(canvas);
}

// =========================================================================
// LAYOUT 3: Ranked / Comparison Card (مقارنة / ترتيب)
// Sub-mode A: Giant Rank Numeral Hero Card
// Sub-mode B: Head-to-Head Comparison Arena (Before/After, S1 vs S2, A vs B)
// =========================================================================

async function renderRankedHeroLayout(
  config: AnimeSpotlightPostConfig,
  options?: AnimePostLayoutRenderOptions
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);

  const rankNum = Math.max(1, Math.min(999, Math.round(options?.rankNumber ?? 1)));
  const rankFormatted = String(rankNum).padStart(2, '0');
  const posterImg = await loadImageSmart(config.anime.coverImage || config.anime.bannerImage);

  // Subtle architectural grid lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(64, height);
  ctx.moveTo(width - 64, 0);
  ctx.lineTo(width - 64, height);
  ctx.stroke();
  ctx.restore();

  const { primary } = getDisplayTitle(config.anime);
  const titleText = (config.headlineOverride || '').trim() || primary;
  const englishSub =
    config.anime.title.english && config.anime.title.english !== titleText
      ? config.anime.title.english
      : config.anime.title.romaji !== titleText
        ? config.anime.title.romaji
        : '';
  const scoreNum = config.showScore ? getRawTenScore(config.anime) : null;
  const fmt = (config.anime.format && FORMAT_LABELS_AR[config.anime.format]) || config.anime.format || 'TV';
  const studio = config.anime.studios[0] || '—';
  const episodesText = config.anime.episodes ? `${config.anime.episodes}` : 'TBA';
  const airDay =
    config.anime.weekday && config.anime.weekday !== 'tba'
      ? WEEKDAY_LABELS_AR[config.anime.weekday]
      : 'غير محدد';

  // Top Header Strip
  await drawCompactBrandMark(ctx, width - 54, 26, isSquare ? 86 : 102, config.brand.customLogoUrl, resolved, 'right');
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${isSquare ? 18 : 20}px ${displayFont}`;
  ctx.fillStyle = secondaryHex;
  ctx.textAlign = 'left';
  ctx.fillText(config.kickerBadge || `الترتيب · ${config.seasonLabelAr}`, 64, isSquare ? 70 : 75);

  if (isStory) {
    // 9:16 Giant Rank Band + Offset Tall Poster + Specs Strip
    const numCenterY = 270;
    ctx.fillStyle = accentHex;
    ctx.fillRect(64, 150, 290, 220);

    ctx.font = `900 182px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(ctx, isolateLtr(rankFormatted), 64 + 145, numCenterY + 6, 265);

    ctx.font = `800 30px ${displayFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextRightExact(ctx, `المركز #${rankNum}`, width - 64, 210, 560);
    ctx.font = `600 24px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextRightExact(ctx, config.seasonLabelAr, width - 64, 264, 560);
    ctx.font = `700 22px ${bodyFont}`;
    ctx.fillStyle = '#9297A2';
    fillTextRightExact(ctx, truncateTextToWidth(ctx, studio, 560), width - 64, 314, 560);

    // Tall Offset Poster
    const pW = 680;
    const pH = 880;
    const pX = (width - pW) / 2;
    const pY = 416;
    ctx.save();
    ctx.fillStyle = hexToRgba(accentHex, 0.25);
    ctx.fillRect(pX + 18, pY + 18, pW, pH);
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, pX, pY, pW, pH, Math.min(20, resolved.cardRadius));
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, pX, pY, pW, pH, 0.14);
    } else {
      drawPlaceholderArtwork(ctx, pX, pY, pW, pH, accentHex, palette.bgEnd);
    }
    ctx.restore();

    // Title & English sub
    let ty = pY + pH + 74;
    ctx.font = `800 54px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapTextLines(ctx, titleText, width - 128, 2);
    for (const line of titleLines) {
      fillTextCenteredExact(ctx, line, width / 2, ty, width - 128);
      ty += 66;
    }

    if (englishSub) {
      ctx.font = `600 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = secondaryHex;
      fillTextCenteredExact(ctx, isolateLtr(truncateTextToWidth(ctx, englishSub, width - 128)), width / 2, ty - 2, width - 128);
      ty += 48;
    }

    // 4-Column Metric Strip
    const stripY = Math.min(height - 235, ty + 18);
    const stripH = 114;
    const stripW = width - 128;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(64, stripY, stripW, stripH);
    ctx.fillStyle = accentHex;
    ctx.fillRect(64, stripY, stripW, 4);

    const cols = [
      { label: 'التقييم', val: scoreNum !== null ? `${scoreNum.toFixed(1)}/10` : '—' },
      { label: 'الحلقات', val: episodesText },
      { label: 'النوع', val: fmt },
      { label: 'اليوم', val: airDay },
    ];
    const colW = stripW / 4;
    cols.forEach((c, idx) => {
      const cx = width - 64 - colW * idx - colW / 2;
      if (idx > 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(width - 64 - colW * idx, stripY + 20, 1.5, stripH - 40);
      }
      ctx.font = `600 18px ${bodyFont}`;
      ctx.fillStyle = '#9297A2';
      fillTextCenteredExact(ctx, c.label, cx, stripY + 38, colW - 14);
      ctx.font = `800 28px ${idx < 2 ? STUDIO_MONO_FONT_FAMILY : displayFont}`;
      ctx.fillStyle = idx === 0 ? secondaryHex : '#FFFFFF';
      fillTextCenteredExact(ctx, idx < 2 ? isolateLtr(c.val) : c.val, cx, stripY + 78, colW - 14);
    });
  } else {
    // 4:5 and 1:1 Ranked Hero: Giant Numeral Left Block + Tall Offset Poster Right + Bottom Metric Strip
    const topY = isSquare ? 128 : 148;
    const bodyBottom = isSquare ? height - 210 : height - 245;
    const bodyH = bodyBottom - topY;

    // Giant Rank Numeral Column (Left side)
    const leftW = isSquare ? 405 : 420;
    ctx.fillStyle = accentHex;
    ctx.fillRect(64, topY, leftW, isSquare ? 225 : 275);

    ctx.font = `900 ${isSquare ? 186 : 220}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(
      ctx,
      isolateLtr(rankFormatted),
      64 + leftW / 2,
      topY + (isSquare ? 116 : 142),
      leftW - 24
    );

    // Offset Title & Synopsis under rank block on Left
    let ty = topY + (isSquare ? 268 : 326);
    ctx.font = `700 ${isSquare ? 18 : 20}px ${displayFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextRightExact(ctx, `المرتبة #${rankNum} في ${config.seasonLabelAr}`, 64 + leftW, ty, leftW);
    ty += isSquare ? 44 : 52;

    ctx.font = `800 ${isSquare ? 36 : 44}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapTextLines(ctx, titleText, leftW, 3);
    for (const line of titleLines) {
      fillTextRightExact(ctx, line, 64 + leftW, ty, leftW);
      ty += isSquare ? 46 : 54;
    }

    if (englishSub) {
      ctx.font = `600 ${isSquare ? 16 : 18}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#9297A2';
      fillTextRightExact(ctx, isolateLtr(truncateTextToWidth(ctx, englishSub, leftW)), 64 + leftW, ty, leftW);
      ty += 32;
    }

    const rawSyn = (config.synopsisOverride ?? config.anime.arabicSynopsis ?? '').trim();
    if (config.showSynopsis && rawSyn && ty < bodyBottom - 40) {
      ctx.font = `500 ${isSquare ? 18 : 20}px ${bodyFont}`;
      ctx.fillStyle = '#D4D2CD';
      const maxLines = isSquare ? 3 : 6;
      const lines = wrapTextLines(ctx, rawSyn, leftW, maxLines);
      for (const sl of lines) {
        if (ty > bodyBottom - 20) break;
        fillTextRightExact(ctx, sl, 64 + leftW, ty, leftW);
        ty += isSquare ? 30 : 34;
      }
    }

    // Tall Offset Poster Frame (Right side)
    const posterX = 64 + leftW + 38;
    const posterW = width - 64 - posterX;
    ctx.save();
    ctx.fillStyle = hexToRgba(secondaryHex, 0.25);
    ctx.fillRect(posterX - 14, topY + 14, posterW, bodyH);
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, posterX, topY, posterW, bodyH, Math.min(18, resolved.cardRadius));
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, posterX, topY, posterW, bodyH, 0.14);
    } else {
      drawPlaceholderArtwork(ctx, posterX, topY, posterW, bodyH, accentHex, palette.bgEnd);
    }
    ctx.restore();

    // Bottom Full-Width Architectural Metric Strip
    const stripY = bodyBottom + (isSquare ? 28 : 42);
    const stripH = isSquare ? 98 : 112;
    const stripW = width - 128;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(64, stripY, stripW, stripH);
    ctx.fillStyle = accentHex;
    ctx.fillRect(64, stripY, stripW, 4);

    const metrics = [
      { label: 'التقييم', val: scoreNum !== null ? `${scoreNum.toFixed(1)}/10` : '—' },
      { label: 'الاستوديو', val: studio },
      { label: 'الحلقات / النوع', val: config.anime.episodes ? `${config.anime.episodes} · ${fmt}` : fmt },
      { label: 'موعد العرض', val: airDay },
    ];
    const colW = stripW / 4;
    metrics.forEach((m, idx) => {
      const cx = width - 64 - colW * idx - colW / 2;
      if (idx > 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(width - 64 - colW * idx, stripY + 18, 1.5, stripH - 36);
      }
      ctx.font = `600 16px ${bodyFont}`;
      ctx.fillStyle = '#9297A2';
      fillTextCenteredExact(ctx, m.label, cx, stripY + 34, colW - 14);
      ctx.font = `800 ${isSquare ? 21 : 24}px ${idx === 0 ? STUDIO_MONO_FONT_FAMILY : displayFont}`;
      ctx.fillStyle = idx === 0 ? secondaryHex : '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        idx === 0 ? isolateLtr(m.val) : truncateTextToWidth(ctx, m.val, colW - 18),
        cx,
        stripY + (isSquare ? 70 : 76),
        colW - 14
      );
    });
  }

  drawMinimalFooterLine(ctx, width, height, config.brand.socialHandle, accentHex, resolved.showFooter);
  return canvasToPngResult(canvas);
}

async function renderComparisonArenaLayout(
  params: {
    animeA: AnimeItem;
    animeB: AnimeItem;
    labelA: string;
    labelB: string;
    headerTitle: string;
    subtitle: string;
    aspect: AnimePostRenderConfig['aspect'];
    theme: AnimePostRenderConfig['theme'];
    style?: Partial<StudioStyleConfig>;
    brand: AnimePostRenderConfig['brand'];
    showSpecs: boolean;
  }
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(params.aspect);
  const isStory = params.aspect === 'story_9x16';
  const isSquare = params.aspect === 'square_1x1';

  const resolved = resolveStudioStyle(params.theme, params.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentA = resolved.accentHex || palette.accentHex;
  const accentB = palette.secondaryHex || '#D4AF37';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  const [imgA, imgB] = await Promise.all([
    loadImageSmart(params.animeA.coverImage || params.animeA.bannerImage),
    loadImageSmart(params.animeB.coverImage || params.animeB.bannerImage),
  ]);

  await paintCleanCanvasBg(ctx, width, height, resolved, accentA);

  // Top sharp comparison header band
  const topBandH = isStory ? 190 : isSquare ? 132 : 156;
  ctx.fillStyle = 'rgba(10, 12, 18, 0.92)';
  ctx.fillRect(0, 0, width, topBandH);
  ctx.fillStyle = accentA;
  ctx.fillRect(width / 2, topBandH - 5, width / 2, 5);
  ctx.fillStyle = accentB;
  ctx.fillRect(0, topBandH - 5, width / 2, 5);

  await drawCompactBrandMark(ctx, width - 42, 16, isSquare ? 72 : 86, params.brand.customLogoUrl, resolved, 'right');

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 44 : isSquare ? 34 : 40}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, params.headerTitle || 'مقارنة الموسم', width - 120),
    width / 2,
    isStory ? 96 : isSquare ? 68 : 78,
    width - 120
  );
  ctx.font = `600 ${isSquare ? 18 : 21}px ${bodyFont}`;
  ctx.fillStyle = accentB;
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, params.subtitle || 'من يتفوق؟ شاركنا رأيك', width - 120),
    width / 2,
    isStory ? 148 : isSquare ? 104 : 120,
    width - 120
  );

  // Bottom stat comparison bar
  const statsH = params.showSpecs ? (isStory ? 220 : isSquare ? 164 : 190) : 0;
  const footerReserve = resolved.showFooter ? 78 : 24;
  const arenaTop = topBandH;
  const arenaBottom = height - statsH - footerReserve;
  const arenaH = arenaBottom - arenaTop;

  const paintHalf = (
    item: AnimeItem,
    img: HTMLImageElement | null,
    x: number,
    y: number,
    w: number,
    h: number,
    accent: string,
    tag: string
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    if (img) {
      drawImageCoverTop(ctx, img, x, y, w, h, 0.16);
    } else {
      drawPlaceholderArtwork(ctx, x, y, w, h, accent, palette.bgEnd);
    }

    const grad = ctx.createLinearGradient(0, y + h * 0.45, 0, y + h);
    grad.addColorStop(0, 'rgba(8, 10, 14, 0)');
    grad.addColorStop(0.6, 'rgba(8, 10, 14, 0.72)');
    grad.addColorStop(1, 'rgba(8, 10, 14, 0.96)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y + h * 0.45, w, h * 0.55);
    ctx.restore();

    // Sharp corner tag ribbon
    ctx.fillStyle = accent;
    ctx.fillRect(x + 24, y + 24, Math.min(w - 48, 190), 46);
    ctx.font = `800 22px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, tag, 170), x + 24 + Math.min(w - 48, 190) / 2, y + 47, 170);

    // Title anchored at bottom of half
    const { primary } = getDisplayTitle(item);
    ctx.font = `800 ${isStory ? 38 : isSquare ? 28 : 32}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const lines = wrapTextLines(ctx, primary, w - 56, 2);
    const step = isStory ? 46 : 38;
    const baseY = y + h - 38 - (lines.length - 1) * step;
    lines.forEach((tl, idx) => {
      fillTextCenteredExact(ctx, tl, x + w / 2, baseY + idx * step, w - 48);
    });
  };

  if (isStory) {
    const halfH = arenaH / 2;
    paintHalf(params.animeA, imgA, 0, arenaTop, width, halfH, accentA, params.labelA);
    paintHalf(params.animeB, imgB, 0, arenaTop + halfH, width, halfH, accentB, params.labelB);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, arenaTop + halfH - 3, width, 6);
  } else {
    const halfW = width / 2;
    paintHalf(params.animeA, imgA, halfW, arenaTop, halfW, arenaH, accentA, params.labelA);
    paintHalf(params.animeB, imgB, 0, arenaTop, halfW, arenaH, accentB, params.labelB);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(halfW - 3, arenaTop, 6, arenaH);
  }

  // Sharp Geometric Diamond VS Emblem
  const vsCx = width / 2;
  const vsCy = arenaTop + arenaH / 2;
  const vsSize = isSquare ? 44 : 52;
  ctx.save();
  ctx.translate(vsCx, vsCy);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#0D1016';
  ctx.fillRect(-vsSize, -vsSize, vsSize * 2, vsSize * 2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#FFFFFF';
  ctx.strokeRect(-vsSize, -vsSize, vsSize * 2, vsSize * 2);
  ctx.restore();

  ctx.font = `900 ${isSquare ? 30 : 36}px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = accentB;
  fillTextCenteredExact(ctx, 'VS', vsCx, vsCy + 2);

  // Bottom Head-to-Head Stat Bars
  if (params.showSpecs) {
    const barY = arenaBottom;
    ctx.fillStyle = 'rgba(12, 15, 22, 0.96)';
    ctx.fillRect(0, barY, width, statsH);

    const scoreA = getRawTenScore(params.animeA) ?? 0;
    const scoreB = getRawTenScore(params.animeB) ?? 0;
    const epA = params.animeA.episodes ?? 0;
    const epB = params.animeB.episodes ?? 0;

    const drawCompareRow = (
      label: string,
      valAStr: string,
      valBStr: string,
      numA: number,
      numB: number,
      rowY: number
    ) => {
      const pad = 64;
      const barW = width - pad * 2;
      const total = Math.max(0.01, numA + numB);
      const ratioA = numA > 0 || numB > 0 ? numA / total : 0.5;
      const splitX = pad + barW * (1 - ratioA);

      ctx.font = `800 ${isSquare ? 22 : 25}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = accentA;
      fillTextRightExact(ctx, isolateLtr(valAStr), width - pad, rowY - 18, 160);
      ctx.fillStyle = accentB;
      ctx.textAlign = 'left';
      ctx.fillText(isolateLtr(valBStr), pad, rowY - 18);

      ctx.font = `700 ${isSquare ? 18 : 20}px ${bodyFont}`;
      ctx.fillStyle = '#E5E7EB';
      fillTextCenteredExact(ctx, label, width / 2, rowY - 18, 220);

      // Bar Track
      ctx.fillStyle = accentB;
      ctx.fillRect(pad, rowY + 8, barW, 14);
      ctx.fillStyle = accentA;
      ctx.fillRect(splitX, rowY + 8, pad + barW - splitX, 14);
      ctx.fillStyle = '#0D1016';
      ctx.fillRect(splitX - 2, rowY + 5, 4, 20);
    };

    drawCompareRow(
      'التقييم',
      scoreA > 0 ? scoreA.toFixed(1) : '—',
      scoreB > 0 ? scoreB.toFixed(1) : '—',
      scoreA,
      scoreB,
      barY + (isSquare ? 48 : 58)
    );
    drawCompareRow(
      'الحلقات',
      epA > 0 ? String(epA) : 'TBA',
      epB > 0 ? String(epB) : 'TBA',
      epA,
      epB,
      barY + (isSquare ? 114 : 132)
    );
  }

  drawMinimalFooterLine(ctx, width, height, params.brand.socialHandle, accentA, resolved.showFooter);
  return canvasToPngResult(canvas);
}

async function renderRankedComparisonLayout(
  config: AnimeSpotlightPostConfig,
  options?: AnimePostLayoutRenderOptions
): Promise<RenderedImageResult> {
  if (options?.comparisonMode) {
    const preset = options.comparisonPreset || 'anime_vs_anime';
    const defaultLabelA =
      preset === 'before_after' ? 'قبل' : preset === 'season_vs_season' ? 'الموسم 1' : 'A';
    const defaultLabelB =
      preset === 'before_after' ? 'بعد' : preset === 'season_vs_season' ? 'الموسم 2' : 'B';
    const headerTitle =
      (config.headlineOverride || '').trim() ||
      (preset === 'before_after'
        ? 'مقارنة قبل / بعد'
        : preset === 'season_vs_season'
          ? 'الموسم الأول ضد الثاني'
          : 'مقارنة أنمي ضد أنمي');

    return renderComparisonArenaLayout({
      animeA: config.anime,
      animeB: options.compareAnime ?? config.anime,
      labelA: (options.compareLabelA || '').trim() || defaultLabelA,
      labelB: (options.compareLabelB || '').trim() || defaultLabelB,
      headerTitle,
      subtitle: config.kickerBadge || `${config.seasonLabelAr} · أيهما تتوقع الأفضل؟`,
      aspect: config.aspect,
      theme: config.theme,
      style: config.style,
      brand: config.brand,
      showSpecs: config.showScore,
    });
  }
  return renderRankedHeroLayout(config, options);
}

// =========================================================================
// LAYOUT 4: Release Alert / Schedule Strip (تنبيه حلقة / جدول)
// Prominent alert top ribbon + Broadcast ticket card + Countdown + 7-day strip
// =========================================================================

async function renderReleaseAlertLayout(
  config: AnimeSpotlightPostConfig,
  options?: AnimePostLayoutRenderOptions
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';

  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);

  const [posterImg, bannerImg] = await Promise.all([
    loadImageSmart(config.anime.coverImage),
    config.anime.bannerImage ? loadImageSmart(config.anime.bannerImage) : Promise.resolve(null),
  ]);

  // Subtle ambient background banner wash
  const ambient = bannerImg || posterImg;
  if (ambient) {
    ctx.save();
    ctx.globalAlpha = 0.14;
    drawImageCoverTop(ctx, ambient, 0, 0, width, height, 0.25);
    ctx.restore();
  }

  // 1. Prominent Full-Width Top Broadcast Alert Ribbon
  const ribbonH = isStory ? 118 : isSquare ? 90 : 102;
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, width, ribbonH);
  drawDiagonalHazardStripes(ctx, 0, 0, 120, ribbonH, 'rgba(0, 0, 0, 0.18)');
  drawDiagonalHazardStripes(ctx, width - 120, 0, 120, ribbonH, 'rgba(0, 0, 0, 0.18)');

  const alertHeadline = (options?.alertLabel || config.kickerBadge || 'تنبيه حلقة جديدة').trim();
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 40 : isSquare ? 32 : 36}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(ctx, truncateTextToWidth(ctx, alertHeadline, width - 260), width / 2, ribbonH / 2 + 1, width - 260);

  // Brand mark + season line under ribbon
  const metaBarY = ribbonH + (isSquare ? 36 : 48);
  await drawCompactBrandMark(ctx, width - 50, metaBarY - 36, isSquare ? 78 : 92, config.brand.customLogoUrl, resolved, 'right');
  ctx.font = `700 ${isSquare ? 19 : 22}px ${displayFont}`;
  ctx.fillStyle = secondaryHex;
  ctx.textAlign = 'left';
  ctx.fillText(`${config.seasonLabelAr} · ${isolateLtr(config.seasonLabelEn)}`, 60, metaBarY + 2);

  // Countdown Hero Readout
  const countdownDisplay =
    (options?.countdownText || '').trim() || computeAutoCountdownLabel(config.anime);
  const episodeDisplay = (options?.episodeLabel || '').trim() || (config.anime.episodes ? `من ${config.anime.episodes} حلقة` : 'بث أسبوعي');
  const activeDayKey: WeekdayKey = config.anime.weekday || 'tba';
  const airDayLabel =
    activeDayKey !== 'tba' ? WEEKDAY_LABELS_AR[activeDayKey] : 'سيُعلن لاحقًا';
  const { primary } = getDisplayTitle(config.anime);
  const titleText = (config.headlineOverride || '').trim() || primary;
  const metaLine = getAnimeMetaSummary(config.anime);
  const scoreLabel = config.showScore ? getAnimeScoreLabel(config.anime) : null;

  const padX = 56;
  const cardW = width - padX * 2;
  const stripH = isStory ? 130 : isSquare ? 96 : 114;
  const stripY = height - (resolved.showFooter ? 92 : 38) - stripH;

  if (isStory) {
    // 9:16 Vertical Alert Ticket + Big Countdown Block + Poster Showcase
    const cdY = metaBarY + 72;
    const cdH = 220;
    ctx.fillStyle = 'rgba(10, 12, 18, 0.88)';
    ctx.fillRect(padX, cdY, cardW, cdH);
    ctx.fillStyle = secondaryHex;
    ctx.fillRect(padX, cdY, cardW, 5);
    ctx.fillStyle = accentHex;
    ctx.fillRect(padX, cdY + cdH - 5, cardW, 5);

    ctx.font = `700 24px ${displayFont}`;
    ctx.fillStyle = '#9297A2';
    fillTextCenteredExact(ctx, `موعد العرض: يوم ${airDayLabel}  ·  ${episodeDisplay}`, width / 2, cdY + 54, cardW - 60);

    ctx.font = `900 76px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, countdownDisplay, cardW - 60), width / 2, cdY + 138, cardW - 60);

    // Main Anime Ticket Card
    const ticketY = cdY + cdH + 42;
    const ticketH = Math.min(890, stripY - ticketY - 46);
    const posterH = Math.round(ticketH * 0.62);

    ctx.save();
    drawRoundedRect(ctx, padX, ticketY, cardW, ticketH, Math.min(20, resolved.cardRadius));
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, padX + 16, ticketY + 16, cardW - 32, posterH, Math.max(10, resolved.cardRadius - 4));
    ctx.clip();
    if (bannerImg && bannerImg.width / bannerImg.height > 1.2) {
      drawImageCoverTop(ctx, bannerImg, padX + 16, ticketY + 16, cardW - 32, posterH, 0.25);
    } else if (posterImg) {
      drawImageCoverTop(ctx, posterImg, padX + 16, ticketY + 16, cardW - 32, posterH, 0.16);
    } else {
      drawPlaceholderArtwork(ctx, padX + 16, ticketY + 16, cardW - 32, posterH, accentHex, palette.bgEnd);
    }
    ctx.restore();

    if (scoreLabel) {
      drawBadgeBox(ctx, `★ ${isolateLtr(scoreLabel)}`, padX + 106, ticketY + 56, {
        bg: 'rgba(10,12,18,0.9)',
        border: secondaryHex,
        textColor: secondaryHex,
        fontSize: 22,
        height: 44,
        fontFamily: displayFont,
      });
    }

    let ty = ticketY + posterH + 58;
    ctx.font = `800 46px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapTextLines(ctx, titleText, cardW - 64, 2);
    for (const line of titleLines) {
      fillTextRightExact(ctx, line, padX + cardW - 32, ty, cardW - 64);
      ty += 56;
    }

    ctx.font = `600 23px ${bodyFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextRightExact(ctx, truncateTextToWidth(ctx, metaLine, cardW - 64), padX + cardW - 32, ty + 8, cardW - 64);
    ty += 48;

    const airFull = getAnimeAirLabel(config.anime);
    ctx.font = `600 22px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextRightExact(ctx, truncateTextToWidth(ctx, `📅 ${airFull}`, cardW - 64), padX + cardW - 32, ty + 6, cardW - 64);
  } else {
    // 4:5 and 1:1 Broadcast Ticket Card + Bold Countdown Strip
    const ticketY = metaBarY + (isSquare ? 52 : 70);
    const countdownH = isSquare ? 142 : 172;
    const ticketH = Math.min(isSquare ? 430 : 540, stripY - ticketY - countdownH - (isSquare ? 56 : 72));

    // Ticket Card
    ctx.save();
    drawRoundedRect(ctx, padX, ticketY, cardW, ticketH, Math.min(20, resolved.cardRadius));
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();

    const pH = ticketH - 36;
    const pW = Math.round(pH * 0.72);
    const pX = padX + cardW - pW - 18;
    const pY = ticketY + 18;

    ctx.save();
    drawRoundedRect(ctx, pX, pY, pW, pH, Math.max(10, resolved.cardRadius - 4));
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, pX, pY, pW, pH, 0.14);
    } else {
      drawPlaceholderArtwork(ctx, pX, pY, pW, pH, accentHex, palette.bgEnd);
    }
    ctx.restore();

    // Dashed ticket perforation line
    const perfX = pX - 20;
    ctx.save();
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(perfX, ticketY + 20);
    ctx.lineTo(perfX, ticketY + ticketH - 20);
    ctx.stroke();
    ctx.restore();

    const textRight = perfX - 26;
    const textW = textRight - (padX + 26);
    let ty = ticketY + (isSquare ? 48 : 60);

    // Episode / Day Kicker
    ctx.font = `800 ${isSquare ? 18 : 21}px ${displayFont}`;
    ctx.fillStyle = accentHex;
    fillTextRightExact(ctx, `${episodeDisplay}  ·  يوم ${airDayLabel}`, textRight, ty, textW);
    ty += isSquare ? 44 : 54;

    ctx.font = `800 ${isSquare ? 34 : 42}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapTextLines(ctx, titleText, textW, 3);
    for (const line of titleLines) {
      fillTextRightExact(ctx, line, textRight, ty, textW);
      ty += isSquare ? 42 : 52;
    }

    ctx.font = `600 ${isSquare ? 18 : 20}px ${bodyFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextRightExact(ctx, truncateTextToWidth(ctx, metaLine, textW), textRight, ty + 8, textW);
    ty += isSquare ? 36 : 44;

    if (scoreLabel) {
      ctx.font = `700 ${isSquare ? 20 : 22}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextRightExact(ctx, `★ ${isolateLtr(scoreLabel)}`, textRight, ty + 6, textW);
      ty += 38;
    }

    if (config.showAirDate && ty < ticketY + ticketH - 36) {
      ctx.font = `600 ${isSquare ? 17 : 19}px ${bodyFont}`;
      ctx.fillStyle = '#D4D2CD';
      fillTextRightExact(ctx, truncateTextToWidth(ctx, getAnimeAirLabel(config.anime), textW), textRight, ticketY + ticketH - 38, textW);
    }

    // Giant Countdown Block under ticket
    const cdY = ticketY + ticketH + (isSquare ? 26 : 36);
    ctx.fillStyle = 'rgba(10, 12, 18, 0.9)';
    ctx.fillRect(padX, cdY, cardW, countdownH);
    ctx.fillStyle = accentHex;
    ctx.fillRect(padX + cardW - 12, cdY, 12, countdownH);

    ctx.font = `700 ${isSquare ? 18 : 21}px ${bodyFont}`;
    ctx.fillStyle = '#9297A2';
    fillTextRightExact(ctx, 'موعد البث / العد التنازلي', padX + cardW - 38, cdY + countdownH * 0.34, cardW * 0.5);
    ctx.font = `900 ${isSquare ? 48 : 60}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextRightExact(ctx, truncateTextToWidth(ctx, countdownDisplay, cardW * 0.56), padX + cardW - 38, cdY + countdownH * 0.68, cardW * 0.56);

    ctx.font = `700 ${isSquare ? 20 : 23}px ${displayFont}`;
    ctx.fillStyle = secondaryHex;
    ctx.textAlign = 'left';
    ctx.fillText(truncateTextToWidth(ctx, config.ctaText || 'لا تفوّت الحلقة!', cardW * 0.36), padX + 34, cdY + countdownH * 0.52);
  }

  // 3. Full 7-Day Weekday Schedule Strip highlighting the anime's airing day
  ctx.fillStyle = 'rgba(12, 15, 22, 0.92)';
  ctx.fillRect(padX, stripY, cardW, stripH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padX, stripY, cardW, stripH);

  const dayW = cardW / ORDERED_WEEKDAYS.length;
  ORDERED_WEEKDAYS.forEach((dayKey, idx) => {
    const isHit = dayKey === activeDayKey;
    const dx = width - padX - (idx + 1) * dayW;
    if (isHit) {
      ctx.fillStyle = accentHex;
      ctx.fillRect(dx, stripY, dayW, stripH);
    } else if (idx > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fillRect(dx + dayW, stripY + 14, 1, stripH - 28);
    }
    ctx.font = `800 ${isSquare ? 17 : 20}px ${displayFont}`;
    ctx.fillStyle = isHit ? '#FFFFFF' : '#9297A2';
    fillTextCenteredExact(ctx, WEEKDAY_LABELS_AR[dayKey], dx + dayW / 2, stripY + stripH * (isHit ? 0.42 : 0.5), dayW - 8);
    if (isHit) {
      ctx.font = `700 ${isSquare ? 13 : 15}px ${bodyFont}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, 'يوم البث', dx + dayW / 2, stripY + stripH * 0.72, dayW - 8);
    }
  });

  drawMinimalFooterLine(ctx, width, height, config.brand.socialHandle, accentHex, resolved.showFooter);
  return canvasToPngResult(canvas);
}

// =========================================================================
// Layout-Adapted Variants for List & Weekly Overview Templates
// =========================================================================

async function renderMinimalListLayout(config: AnimeListPostConfig): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);

  const padX = 64;
  await drawCompactBrandMark(ctx, width - padX, 28, isSquare ? 86 : 102, config.brand.customLogoUrl, resolved, 'right');

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 54 : isSquare ? 42 : 48}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextRightExact(ctx, truncateTextToWidth(ctx, config.title || 'قائمة الموسم', width - padX * 2), width - padX, isSquare ? 138 : 158, width - padX * 2);

  ctx.fillStyle = accentHex;
  ctx.fillRect(width - padX - 96, isSquare ? 174 : 198, 96, 4);

  const items = config.items.slice(0, 8);
  const posters = await Promise.all(items.map((it) => loadImageSmart(it.coverImage)));
  const startY = isSquare ? 210 : 240;
  const bottomLimit = height - (resolved.showFooter ? 92 : 40);
  const rowH = (bottomLimit - startY) / Math.max(1, items.length);

  items.forEach((item, idx) => {
    const ry = startY + idx * rowH;
    if (idx > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(padX, ry, width - padX * 2, 1);
    }

    const thumbH = Math.max(54, rowH - 22);
    const thumbW = Math.round(thumbH * 0.72);
    const tx = width - padX - thumbW;
    const ty = ry + (rowH - thumbH) / 2;

    if (posters[idx]) {
      ctx.save();
      drawImageCoverTop(ctx, posters[idx]!, tx, ty, thumbW, thumbH, 0.16);
      ctx.restore();
    } else {
      drawPlaceholderArtwork(ctx, tx, ty, thumbW, thumbH, accentHex, palette.bgEnd);
    }

    // Minimal giant rank numeral on left
    if (config.showNumbers) {
      ctx.font = `900 ${Math.min(54, Math.round(rowH * 0.48))}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = idx === 0 ? accentHex : 'rgba(255, 255, 255, 0.25)';
      ctx.textAlign = 'left';
      ctx.fillText(isolateLtr(String(idx + 1).padStart(2, '0')), padX, ry + rowH / 2);
    }

    const score = config.showScore ? getAnimeScoreLabel(item) : null;
    const textRight = tx - 22;
    const textMaxW = Math.max(120, textRight - (config.showNumbers ? padX + 90 : padX));
    const { primary } = getDisplayTitle(item);
    ctx.font = `700 ${isSquare ? 22 : 26}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextRightExact(ctx, truncateTextToWidth(ctx, primary, textMaxW), textRight, ry + rowH * 0.4, textMaxW);

    const sub = [score ? `★ ${isolateLtr(score)}` : null, getAnimeMetaSummary(item)].filter(Boolean).join(' · ');
    ctx.font = `500 ${isSquare ? 16 : 19}px ${bodyFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextRightExact(ctx, truncateTextToWidth(ctx, sub, textMaxW), textRight, ry + rowH * 0.68, textMaxW);
  });

  drawMinimalFooterLine(ctx, width, height, config.brand.socialHandle, accentHex, resolved.showFooter);
  return canvasToPngResult(canvas);
}

async function renderWeeklyBroadcastStripLayout(
  config: AnimeWeeklyOverviewConfig
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);

  const ribbonH = isStory ? 112 : isSquare ? 84 : 96;
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, width, ribbonH);
  drawDiagonalHazardStripes(ctx, 0, 0, 110, ribbonH, 'rgba(0, 0, 0, 0.18)');
  drawDiagonalHazardStripes(ctx, width - 110, 0, 110, ribbonH, 'rgba(0, 0, 0, 0.18)');

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 38 : isSquare ? 30 : 34}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(ctx, truncateTextToWidth(ctx, config.title || 'جدول البث الأسبوعي', width - 240), width / 2, ribbonH / 2 + 1, width - 240);

  const padX = 48;
  const topY = ribbonH + 28;
  const bottomY = height - (resolved.showFooter ? 86 : 30);
  const stripGap = isSquare ? 10 : 12;
  const stripH = (bottomY - topY - stripGap * (ORDERED_WEEKDAYS.length - 1)) / ORDERED_WEEKDAYS.length;

  ORDERED_WEEKDAYS.forEach((dayKey, idx) => {
    const sy = topY + idx * (stripH + stripGap);
    const dayItems = config.itemsByDay[dayKey] ?? [];
    const shown = dayItems.slice(0, Math.min(config.maxPerDay, 4));
    const badgeW = isSquare ? 165 : 190;

    ctx.fillStyle = idx % 2 === 0 ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.03)';
    ctx.fillRect(padX, sy, width - padX * 2, stripH);

    // Highlighted right day block
    ctx.fillStyle = dayItems.length > 0 ? accentHex : 'rgba(255,255,255,0.12)';
    ctx.fillRect(width - padX - badgeW, sy, badgeW, stripH);

    ctx.font = `800 ${isSquare ? 22 : 26}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(ctx, WEEKDAY_LABELS_AR[dayKey], width - padX - badgeW / 2, sy + stripH * 0.4, badgeW - 14);
    ctx.font = `700 ${isSquare ? 14 : 16}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    fillTextCenteredExact(ctx, `${dayItems.length} عمل`, width - padX - badgeW / 2, sy + stripH * 0.72, badgeW - 14);

    const textRight = width - padX - badgeW - 22;
    const textMaxW = textRight - (padX + 20);
    if (shown.length === 0) {
      ctx.font = `500 18px ${bodyFont}`;
      ctx.fillStyle = '#9297A2';
      fillTextRightExact(ctx, 'لا توجد أعمال مجدولة', textRight, sy + stripH / 2, textMaxW);
    } else {
      const titlesLine = shown.map((a) => getDisplayTitle(a).primary).join('   ·   ');
      ctx.font = `600 ${isSquare ? 18 : 21}px ${bodyFont}`;
      ctx.fillStyle = '#F3F4F6';
      const lines = wrapTextLines(ctx, titlesLine, textMaxW, 2);
      const step = isSquare ? 26 : 30;
      const startLineY = sy + stripH / 2 - ((lines.length - 1) * step) / 2;
      lines.forEach((l, li) => {
        fillTextRightExact(ctx, l, textRight, startLineY + li * step, textMaxW);
      });
      if (dayItems.length > shown.length) {
        ctx.font = `700 15px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = secondaryHex;
        ctx.textAlign = 'left';
        ctx.fillText(`+${dayItems.length - shown.length}`, padX + 18, sy + stripH / 2);
      }
    }
  });

  drawMinimalFooterLine(ctx, width, height, config.brand.socialHandle, accentHex, resolved.showFooter);
  return canvasToPngResult(canvas);
}

export async function renderAnimePostCanvas(
  config: AnimePostRenderConfig,
  options?: AnimePostLayoutRenderOptions
): Promise<RenderedImageResult> {
  await ensureStudioFontsLoaded();
  const layoutId: AnimePostLayoutId = options?.layoutId || 'classic';

  if (config.kind === 'spotlight') {
    if (layoutId === 'split_editorial') {
      return renderSplitEditorialLayout(config, options);
    }
    if (layoutId === 'minimal_poster') {
      return renderMinimalPosterLayout(config, options);
    }
    if (layoutId === 'ranked_comparison') {
      return renderRankedComparisonLayout(config, options);
    }
    if (layoutId === 'release_alert') {
      return renderReleaseAlertLayout(config, options);
    }
    return renderSpotlightPost(config);
  }

  if (config.kind === 'versus') {
    if (layoutId === 'ranked_comparison' || layoutId === 'split_editorial' || layoutId === 'minimal_poster') {
      return renderComparisonArenaLayout({
        animeA: config.animeA,
        animeB: config.animeB,
        labelA: options?.compareLabelA || config.labelA || 'A',
        labelB: options?.compareLabelB || config.labelB || 'B',
        headerTitle: config.headerBadge || 'مقارنة الموسم',
        subtitle: config.promptQuestion || `${config.seasonLabelAr} · أيهما تختار؟`,
        aspect: config.aspect,
        theme: config.theme,
        style: config.style,
        brand: config.brand,
        showSpecs: config.showSpecs,
      });
    }
    return renderVersusPost(config);
  }

  if (config.kind === 'tier_list') {
    return renderTierListPost(config);
  }

  if (config.kind === 'carousel_top') {
    return renderCarouselTopSlideAt(config, options?.carouselSlideIndex ?? 0);
  }

  if (config.kind === 'weekly_overview') {
    if (layoutId === 'release_alert') {
      return renderWeeklyBroadcastStripLayout(config);
    }
    return renderWeeklyOverviewPost(config);
  }

  if (config.kind === 'ranked_list' && (layoutId === 'minimal_poster' || layoutId === 'ranked_comparison' || layoutId === 'split_editorial')) {
    return renderMinimalListLayout(config);
  }

  return renderAnimeListPost(config);
}

// =========================================================================
// Extended Post Types: Hidden Gems & 3-Point Summary (4:5, 9:16, 1:1)
// =========================================================================

interface ExtendedAnimePostBaseConfig {
  seasonLabelAr: string;
  seasonLabelEn: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: StudioStyleConfig;
  brand: StudioBrandOptions;
}

export interface HiddenGemsPostConfig extends ExtendedAnimePostBaseConfig {
  kind: 'hidden_gems';
  items: AnimeItem[];
  title: string;
  subtitle: string;
  badgeText: string;
  gemReasonNote: string;
  showScore: boolean;
  showGenreAndYear: boolean;
}

export interface ThreePointSummaryPostConfig extends ExtendedAnimePostBaseConfig {
  kind: 'three_point_summary';
  anime: AnimeItem;
  badgeText: string;
  headlineOverride?: string;
  points: [string, string, string];
  verdictText: string;
  showScore: boolean;
  showMeta: boolean;
}

export interface AnimeAnnouncementPostConfig extends ExtendedAnimePostBaseConfig {
  kind: 'anime_announcement';
  animeTitle: string;
  englishTitle?: string;
  posterImageUrl: string | null;
  urgencyMode: AnnouncementUrgencyMode;
  badgeText: string;
  headline: string;
  subDetails: string;
  releaseDateText: string;
  studioName: string;
  formatLabel: string;
  sourceNote: string;
  ctaText: string;
  announcementLayout: AnnouncementLayoutStyle;
  showAccentStrip: boolean;
  showDateChip: boolean;
  showStudioChip: boolean;
  dateLabelText?: string;
}

export type ExtendedAnimePostConfig =
  | HiddenGemsPostConfig
  | ThreePointSummaryPostConfig
  | AnimeAnnouncementPostConfig;

export function pickHiddenGemsFromCatalog(pool: AnimeItem[], count = 4): AnimeItem[] {
  if (pool.length === 0) return [];
  const scored = pool.map((item) => {
    const rawScore = item.crossSource?.unifiedScore ?? item.score ?? 0;
    const normalizedScore = rawScore > 10 ? rawScore / 10 : rawScore;
    const pop = Math.max(1, item.popularity || item.crossSource?.unifiedPopularity || 1);
    // Favor high rating with lower mainstream popularity
    const gemRank = normalizedScore > 0 ? normalizedScore * 12 - Math.log10(pop) * 2.1 : 0;
    return { item, normalizedScore, pop, gemRank };
  });

  const ordered = scored
    .sort((a, b) => b.gemRank - a.gemRank || b.normalizedScore - a.normalizedScore || a.pop - b.pop)
    .map((x) => x.item);

  return ordered.slice(0, Math.min(count, ordered.length));
}

export function buildAutoThreePointsForAnime(anime: AnimeItem): [string, string, string] {
  const genres = (anime.genres || []).slice(0, 2).map(translateGenre);
  const studio = anime.studios?.[0];
  const score = getAnimeScoreLabel(anime);
  const year = anime.startDate?.year;
  const epText = anime.episodes ? `${anime.episodes} حلقة` : 'موسم متكامل';
  const synopsisClean = (anime.arabicSynopsis || '').trim();

  const p1 = synopsisClean
    ? synopsisClean.slice(0, 95) + (synopsisClean.length > 95 ? '...' : '')
    : genres.length > 0
      ? `يمزج العمل بين ${genres.join(' و')} بأسلوب قصصي جذاب ومشوّق.`
      : 'عمل ذو فكرة مميزة وأحداث متصاعدة تجذب المتابع من البداية.';

  const p2 = studio
    ? `من إنتاج استوديو ${studio}${year ? ` (${year})` : ''} وبمعدل ${epText}.`
    : `إنتاج متقن وإيقاع سردي مناسب للمشاهدة المتواصلة (${epText}).`;

  const p3 = score
    ? `حقق تقييمًا لافتًا ${score}/10 ويُعد خيارًا ممتازًا لقائمتك القادمة.`
    : genres.length > 0
      ? `مثالي لمحبي ${genres[0]} والباحثين عن تجربة أنمي متجددة وممتعة.`
      : 'خيار رائع لمن يريد اكتشاف عمل ممتع بعيدًا عن الضجة المعتادة.';

  return [p1, p2, p3];
}

async function renderHiddenGemsPost(config: HiddenGemsPostConfig): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);
  const cardRadius = Math.max(12, resolved.cardRadius);

  await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolved
  );

  // Subtle geometric diamond glow backdrop
  ctx.save();
  ctx.fillStyle = hexToRgba(secondaryHex, 0.08);
  ctx.translate(width / 2, headerBottomY + 80);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-130, -130, 260, 260);
  ctx.restore();

  const badgeY = headerBottomY + (isSquare ? 20 : 28);
  drawBadgeBox(ctx, config.badgeText || '💎 جواهر مخفية · HIDDEN GEMS', width / 2, badgeY, {
    bg: hexToRgba(secondaryHex, 0.16),
    border: hexToRgba(secondaryHex, 0.72),
    textColor: '#F2D27A',
    fontSize: isSquare ? 18 : 21,
    height: isSquare ? 40 : 44,
    fontFamily: displayFont,
  });

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 48 : isSquare ? 36 : 42}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.title || 'أنميات مظلومة تستحق المشاهدة', width - 110),
    width / 2,
    badgeY + (isSquare ? 52 : 62),
    width - 110
  );

  ctx.font = `600 ${isSquare ? 18 : 22}px ${bodyFont}`;
  ctx.fillStyle = '#D4D2CD';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.subtitle || config.seasonLabelAr, width - 120),
    width / 2,
    badgeY + (isSquare ? 90 : 106),
    width - 120
  );

  const items = config.items.slice(0, 4);
  const posters = await Promise.all(items.map((item) => loadImageSmart(item.coverImage)));

  const padX = 56;
  const topY = badgeY + (isSquare ? 120 : 142);
  const noteReserve = config.gemReasonNote.trim() ? (isSquare ? 56 : 68) : 0;
  const bottomY = (resolved.showFooter ? height - 134 : height - 56) - noteReserve;
  const availW = width - padX * 2;
  const availH = Math.max(260, bottomY - topY);

  if (isStory || items.length <= 3) {
    // Editorial Horizontal Showcase Rows (ideal for Story 9:16 or 2-3 Gems)
    const count = Math.max(1, items.length);
    const gapY = isStory ? 22 : 16;
    const rowH = (availH - gapY * (count - 1)) / count;

    items.forEach((item, idx) => {
      const ry = topY + idx * (rowH + gapY);
      const posterH = rowH - 24;
      const posterW = Math.min(Math.round(rowH * 0.72), Math.round(availW * 0.3));
      const px = width - padX - posterW - 14;
      const py = ry + 12;

      ctx.save();
      drawRoundedRect(ctx, padX, ry, availW, rowH, cardRadius);
      ctx.fillStyle = palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = idx === 0 ? hexToRgba(secondaryHex, 0.7) : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = idx === 0 ? 2.5 : 1.5;
      ctx.stroke();
      ctx.restore();

      // Right accent bar
      ctx.save();
      ctx.fillStyle = idx === 0 ? secondaryHex : accentHex;
      drawRoundedRect(ctx, width - padX - 6, ry + 18, 6, rowH - 36, 3);
      ctx.fill();
      ctx.restore();

      // Poster
      ctx.save();
      drawRoundedRect(ctx, px, py, posterW, posterH, Math.max(8, cardRadius - 4));
      ctx.clip();
      const img = posters[idx];
      if (img) {
        drawImageCoverTop(ctx, img, px, py, posterW, posterH, 0.16);
      } else {
        drawPlaceholderArtwork(ctx, px, py, posterW, posterH, accentHex, palette.bgEnd);
      }
      ctx.restore();

      // Gem index pill inside corner of poster
      ctx.save();
      drawRoundedRect(ctx, px + 8, py + 8, 42, 34, 8);
      ctx.fillStyle = 'rgba(16, 19, 24, 0.88)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(secondaryHex, 0.75);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      ctx.font = `900 18px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(ctx, `#${idx + 1}`, px + 29, py + 26);

      // Text info on left of poster
      const textRight = px - 24;
      const textLeft = padX + 24;
      const textW = Math.max(120, textRight - textLeft);
      const { primary } = getDisplayTitle(item);
      const scoreLabel = config.showScore ? getAnimeScoreLabel(item) : null;
      const yr = item.startDate?.year;
      const genresAr = (item.genres || []).slice(0, 2).map(translateGenre);

      let ty = ry + 34;
      ctx.font = `700 ${isSquare ? 15 : 17}px ${bodyFont}`;
      ctx.fillStyle = '#F2D27A';
      const topMeta = [
        scoreLabel ? `★ ${isolateLtr(scoreLabel)}` : null,
        config.showGenreAndYear && yr ? String(yr) : null,
        config.showGenreAndYear && genresAr.length > 0 ? genresAr.join(' · ') : null,
      ]
        .filter(Boolean)
        .join('   ·   ');
      if (topMeta) {
        fillTextRightExact(ctx, truncateTextToWidth(ctx, topMeta, textW), textRight, ty, textW);
        ty += isSquare ? 30 : 34;
      }

      ctx.font = `800 ${isStory ? 31 : isSquare ? 23 : 27}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      const titleLines = wrapTextLines(ctx, primary, textW, 2);
      for (const tl of titleLines) {
        fillTextRightExact(ctx, tl, textRight, ty, textW);
        ty += isStory ? 38 : isSquare ? 29 : 34;
      }

      const syn = (item.arabicSynopsis || '').trim();
      const maxSynY = ry + rowH - 22;
      if (syn && ty + 20 < maxSynY) {
        ctx.font = `500 ${isStory ? 20 : isSquare ? 15 : 17}px ${bodyFont}`;
        ctx.fillStyle = '#BEBBB5';
        const maxLines = Math.max(1, Math.min(isStory ? 3 : 2, Math.floor((maxSynY - ty) / (isStory ? 28 : 24))));
        const synLines = wrapTextLines(ctx, syn, textW, maxLines);
        synLines.forEach((sl, sIdx) => {
          fillTextRightExact(ctx, sl, textRight, ty + 8 + sIdx * (isStory ? 28 : 24), textW);
        });
      } else if (item.studios?.[0] && ty + 10 < maxSynY) {
        ctx.font = `600 ${isSquare ? 15 : 17}px ${bodyFont}`;
        ctx.fillStyle = '#9CA3AF';
        fillTextRightExact(
          ctx,
          truncateTextToWidth(ctx, `استوديو: ${item.studios[0]}`, textW),
          textRight,
          ty + 8,
          textW
        );
      }
    });
  } else {
    // 2x2 Magazine Gem Grid for 4 items on Portrait 4:5 / Square 1:1
    const cols = 2;
    const rows = 2;
    const gapX = 20;
    const gapY = 20;
    const cardW = (availW - gapX) / cols;
    const cardH = (availH - gapY) / rows;

    items.forEach((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      // RTL: 0 top-right, 1 top-left, 2 bottom-right, 3 bottom-left
      const cx = padX + (1 - col) * (cardW + gapX);
      const cy = topY + row * (cardH + gapY);

      ctx.save();
      drawRoundedRect(ctx, cx, cy, cardW, cardH, cardRadius);
      ctx.clip();
      const img = posters[idx];
      if (img) {
        drawImageCoverTop(ctx, img, cx, cy, cardW, cardH, 0.16);
      } else {
        drawPlaceholderArtwork(ctx, cx, cy, cardW, cardH, accentHex, palette.bgEnd);
      }

      const scrimH = Math.round(cardH * 0.56);
      const scrim = ctx.createLinearGradient(0, cy + cardH - scrimH, 0, cy + cardH);
      scrim.addColorStop(0, 'rgba(16, 19, 24, 0)');
      scrim.addColorStop(0.55, 'rgba(16, 19, 24, 0.86)');
      scrim.addColorStop(1, 'rgba(16, 19, 24, 0.98)');
      ctx.fillStyle = scrim;
      ctx.fillRect(cx, cy + cardH - scrimH, cardW, scrimH);
      ctx.restore();

      ctx.strokeStyle = idx === 0 ? hexToRgba(secondaryHex, 0.82) : hexToRgba(accentHex, 0.52);
      ctx.lineWidth = idx === 0 ? 2.5 : 1.75;
      drawRoundedRect(ctx, cx, cy, cardW, cardH, cardRadius);
      ctx.stroke();

      // Top diamond badge
      drawBadgeBox(ctx, `💎 #${idx + 1}`, cx + cardW - 54, cy + 32, {
        bg: 'rgba(16, 19, 24, 0.88)',
        border: hexToRgba(secondaryHex, 0.78),
        textColor: '#F2D27A',
        fontSize: 17,
        padX: 12,
        height: 36,
        maxWidth: 92,
        fontFamily: displayFont,
      });

      const scoreLabel = config.showScore ? getAnimeScoreLabel(item) : null;
      if (scoreLabel) {
        drawBadgeBox(ctx, `★ ${isolateLtr(scoreLabel)}`, cx + 58, cy + 32, {
          bg: 'rgba(16, 19, 24, 0.9)',
          border: hexToRgba(accentHex, 0.72),
          textColor: '#FFFFFF',
          fontSize: 17,
          padX: 12,
          height: 36,
          maxWidth: 100,
          fontFamily: displayFont,
        });
      }

      const { primary } = getDisplayTitle(item);
      ctx.font = `800 ${isSquare ? 21 : 24}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      const titleLines = wrapTextLines(ctx, primary, cardW - 28, 2);
      const subText = config.showGenreAndYear
        ? [
            item.startDate?.year ? String(item.startDate.year) : null,
            (item.genres || []).slice(0, 2).map(translateGenre).join(' · ') || null,
          ]
            .filter(Boolean)
            .join(' · ')
        : '';
      const baseTitleY = cy + cardH - (subText ? 54 : 30) - (titleLines.length - 1) * 28;
      titleLines.forEach((tl, li) => {
        fillTextRightExact(ctx, tl, cx + cardW - 16, baseTitleY + li * 28, cardW - 32);
      });

      if (subText) {
        ctx.font = `600 ${isSquare ? 14 : 16}px ${bodyFont}`;
        ctx.fillStyle = '#F2D27A';
        fillTextRightExact(ctx, truncateTextToWidth(ctx, subText, cardW - 32), cx + cardW - 16, cy + cardH - 22, cardW - 32);
      }
    });
  }

  if (config.gemReasonNote.trim()) {
    const noteY = bottomY + (isSquare ? 28 : 34);
    ctx.save();
    drawRoundedRect(ctx, padX, noteY - 22, width - padX * 2, 46, 12);
    ctx.fillStyle = hexToRgba(secondaryHex, 0.14);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(secondaryHex, 0.45);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 ${isSquare ? 17 : 20}px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, config.gemReasonNote, width - padX * 2 - 36),
      width / 2,
      noteY + 1,
      width - padX * 2 - 36
    );
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolved,
  });

  return canvasToPngResult(canvas);
}

async function renderThreePointSummaryPost(
  config: ThreePointSummaryPostConfig
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);
  const cardRadius = Math.max(12, resolved.cardRadius);

  await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);

  const [posterImg, bannerImg] = await Promise.all([
    loadImageSmart(config.anime.coverImage),
    config.anime.bannerImage ? loadImageSmart(config.anime.bannerImage) : Promise.resolve(null),
  ]);

  const ambient = bannerImg || posterImg;
  if (ambient && !resolved.customBgImageUrl) {
    ctx.save();
    ctx.globalAlpha = 0.14;
    drawImageCoverTop(ctx, ambient, 0, 0, width, isStory ? 620 : 460, 0.25);
    ctx.restore();
    const fade = ctx.createLinearGradient(0, 0, 0, isStory ? 620 : 460);
    fade.addColorStop(0, 'rgba(16, 19, 24, 0.45)');
    fade.addColorStop(1, palette.bgEnd);
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, isStory ? 620 : 460);
  }

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolved
  );

  const padX = 60;
  const contentW = width - padX * 2;
  const heroTop = headerBottomY + (isSquare ? 14 : 20);
  const heroH = isStory ? 390 : isSquare ? 255 : 320;
  const posterW = Math.round(heroH * 0.7);
  const posterX = width - padX - posterW;

  // Hero Poster Card
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 24;
  drawRoundedRect(ctx, posterX, heroTop, posterW, heroH, cardRadius);
  ctx.fillStyle = '#1E222B';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, posterX, heroTop, posterW, heroH, cardRadius);
  ctx.clip();
  if (posterImg) {
    drawImageCoverTop(ctx, posterImg, posterX, heroTop, posterW, heroH, 0.16);
  } else {
    drawPlaceholderArtwork(ctx, posterX, heroTop, posterW, heroH, accentHex, palette.bgEnd);
  }
  ctx.restore();

  ctx.strokeStyle = hexToRgba(secondaryHex, 0.7);
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, posterX, heroTop, posterW, heroH, cardRadius);
  ctx.stroke();

  const scoreLabel = config.showScore ? getAnimeScoreLabel(config.anime) : null;
  if (scoreLabel) {
    drawBadgeBox(ctx, `★ ${isolateLtr(scoreLabel)}`, posterX + 64, heroTop + 30, {
      bg: 'rgba(16, 19, 24, 0.92)',
      border: hexToRgba(secondaryHex, 0.8),
      textColor: '#F2D27A',
      fontSize: 18,
      padX: 12,
      height: 36,
      maxWidth: 112,
      fontFamily: displayFont,
    });
  }

  // Hero Text Block (RTL right side next to poster)
  const textRight = posterX - 28;
  const textW = Math.max(200, textRight - padX);
  let hy = heroTop + 26;

  ctx.textBaseline = 'middle';
  drawBadgeBox(ctx, config.badgeText || 'ملخص سريع · 3 نقاط', textRight - Math.min(textW / 2, 145), hy + 14, {
    bg: hexToRgba(accentHex, 0.22),
    border: hexToRgba(accentHex, 0.75),
    textColor: '#FFFFFF',
    fontSize: isSquare ? 16 : 19,
    padX: 16,
    height: isSquare ? 34 : 40,
    maxWidth: textW,
    fontFamily: displayFont,
  });
  hy += isSquare ? 58 : 70;

  const { primary } = getDisplayTitle(config.anime);
  const headline = (config.headlineOverride || '').trim() || primary;
  ctx.font = `800 ${isStory ? 44 : isSquare ? 30 : 38}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  const titleLines = wrapTextLines(ctx, headline, textW, 3);
  for (const tl of titleLines) {
    fillTextRightExact(ctx, tl, textRight, hy, textW);
    hy += isStory ? 54 : isSquare ? 38 : 46;
  }

  if (config.showMeta) {
    ctx.font = `600 ${isSquare ? 17 : 20}px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextRightExact(
      ctx,
      truncateTextToWidth(ctx, getAnimeMetaSummary(config.anime), textW),
      textRight,
      hy + 8,
      textW
    );
  }

  // Divider Rule
  const pointsTop = heroTop + heroH + (isStory ? 44 : isSquare ? 24 : 34);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(padX, pointsTop - (isSquare ? 14 : 18), contentW, 1.5);

  const verdictH = config.verdictText.trim() ? (isSquare ? 68 : 82) : 0;
  const bottomLimit = (resolved.showFooter ? height - 134 : height - 56) - verdictH - (verdictH ? 18 : 0);
  const availPointsH = Math.max(240, bottomLimit - pointsTop);
  const gapY = isStory ? 26 : isSquare ? 14 : 18;
  const cardH = (availPointsH - gapY * 2) / 3;

  const pointColors = [accentHex, secondaryHex, '#34D399'];

  config.points.slice(0, 3).forEach((pointText, idx) => {
    const py = pointsTop + idx * (cardH + gapY);
    const barColor = pointColors[idx] || accentHex;

    ctx.save();
    drawRoundedRect(ctx, padX, py, contentW, cardH, cardRadius);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = hexToRgba(barColor, 0.48);
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();

    // Accent strip on RTL right
    ctx.save();
    drawRoundedRect(ctx, padX + contentW - 10, py + 14, 10, cardH - 28, 5);
    ctx.fillStyle = barColor;
    ctx.fill();
    ctx.restore();

    // Oversized Number Badge
    const numSize = Math.min(isStory ? 96 : 78, cardH - 26);
    const numX = padX + contentW - numSize - 26;
    const numY = py + (cardH - numSize) / 2;
    ctx.save();
    drawRoundedRect(ctx, numX, numY, numSize, numSize, Math.max(12, cardRadius - 2));
    ctx.fillStyle = hexToRgba(barColor, 0.18);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(barColor, 0.65);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `900 ${isStory ? 40 : isSquare ? 30 : 34}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = barColor;
    fillTextCenteredExact(ctx, isolateLtr(`0${idx + 1}`), numX + numSize / 2, numY + numSize / 2 + 2);

    // Point Text
    const pRight = numX - 24;
    const pMaxW = Math.max(160, pRight - (padX + 24));
    ctx.font = `700 ${isStory ? 28 : isSquare ? 21 : 25}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const lines = wrapTextLines(ctx, pointText.trim() || `النقطة رقم ${idx + 1}`, pMaxW, 3);
    const step = isStory ? 38 : isSquare ? 29 : 34;
    const startLY = py + cardH / 2 - ((lines.length - 1) * step) / 2;
    lines.forEach((l, li) => {
      fillTextRightExact(ctx, l, pRight, startLY + li * step, pMaxW);
    });
  });

  if (config.verdictText.trim()) {
    const vy = bottomLimit + 18;
    ctx.save();
    drawRoundedRect(ctx, padX, vy, contentW, verdictH, cardRadius);
    ctx.fillStyle = hexToRgba(accentHex, 0.18);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(accentHex, 0.68);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `800 ${isStory ? 28 : isSquare ? 21 : 25}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, config.verdictText, contentW - 44),
      width / 2,
      vy + verdictH / 2 + 1,
      contentW - 44
    );
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolved,
  });

  return canvasToPngResult(canvas);
}

function drawAnnouncementPosterPlaceholder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accentHex: string,
  secondaryHex: string,
  displayFont: string
): void {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, hexToRgba(accentHex, 0.25));
  grad.addColorStop(0.5, '#1A1F2B');
  grad.addColorStop(1, '#101318');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.save();
  ctx.strokeStyle = hexToRgba(secondaryHex, 0.3);
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  drawRoundedRect(ctx, x + 22, y + 22, w - 44, h - 44, 16);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = hexToRgba(secondaryHex, 0.9);
  ctx.font = `800 ${Math.max(20, Math.round(Math.min(w, h) * 0.065))}px ${displayFont}`;
  fillTextCenteredExact(ctx, 'البوستر الدعائي الرسمي', x + w / 2, y + h / 2 - 18, w - 64);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = `600 ${Math.max(15, Math.round(Math.min(w, h) * 0.042))}px ${displayFont}`;
  fillTextCenteredExact(ctx, 'ارفع صورة أو أضف رابط البوستر من القائمة', x + w / 2, y + h / 2 + 22, w - 64);
  ctx.restore();
}

function drawBadgeBoxAligned(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchorX: number,
  topY: number,
  align: 'left' | 'right' | 'center',
  options: {
    bg: string;
    border: string;
    textColor: string;
    fontSize?: number;
    padX?: number;
    height?: number;
    maxWidth?: number;
    fontFamily?: string;
    radius?: number;
  }
): { width: number; height: number; x: number; y: number } {
  const fontSize = options.fontSize ?? 20;
  const padX = options.padX ?? 22;
  const h = options.height ?? 42;
  const radius = options.radius ?? Math.round(h / 2);
  const ff = options.fontFamily || getDisplayFontForPreset('changa');
  ctx.save();
  ctx.font = `800 ${fontSize}px ${ff}`;
  const safeText = truncateTextToWidth(ctx, text, (options.maxWidth ?? 520) - padX * 2);
  const measured = ctx.measureText(safeText).width;
  const boxW = Math.min(options.maxWidth ?? 520, Math.max(h + 16, measured + padX * 2));
  const x =
    align === 'right' ? anchorX - boxW : align === 'center' ? anchorX - boxW / 2 : anchorX;

  drawRoundedRect(ctx, x, topY, boxW, h, radius);
  ctx.fillStyle = options.bg;
  ctx.fill();
  ctx.strokeStyle = options.border;
  ctx.lineWidth = 1.75;
  ctx.stroke();

  ctx.fillStyle = options.textColor;
  ctx.textBaseline = 'middle';
  fillTextCenteredExact(ctx, safeText, x + boxW / 2, topY + h / 2 + 1, boxW - padX * 1.1);
  ctx.restore();
  return { width: boxW, height: h, x, y: topY };
}

function drawAnnouncementMetaCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  color: string,
  displayFont: string,
  bodyFont: string,
  bgColor: string,
  radius: number,
  isCompact: boolean
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.strokeStyle = hexToRgba(color, 0.55);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Subtle colored top bar accent inside card
  const barW = Math.min(w - 28, 62);
  ctx.fillStyle = color;
  drawRoundedRect(ctx, x + (w - barW) / 2, y + 6, barW, 3, 2);
  ctx.fill();

  ctx.textBaseline = 'middle';
  ctx.font = `700 ${isCompact ? 13 : 14}px ${bodyFont}`;
  ctx.fillStyle = color;
  fillTextCenteredExact(ctx, label, x + w / 2, y + h * 0.36, w - 18);

  ctx.font = `800 ${isCompact ? 17 : 20}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(ctx, truncateTextToWidth(ctx, value, w - 22), x + w / 2, y + h * 0.72, w - 22);
  ctx.restore();
}

function drawAnnouncementMetaRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  color: string,
  displayFont: string,
  bodyFont: string,
  bgColor: string,
  isCompact: boolean
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.strokeStyle = hexToRgba(color, 0.48);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Right vertical accent stripe (RTL start)
  ctx.fillStyle = color;
  drawRoundedRect(ctx, x + w - 7, y + 10, 4, h - 20, 2);
  ctx.fill();

  const innerRight = x + w - 20;
  const innerLeft = x + 16;
  const innerW = innerRight - innerLeft;

  ctx.textBaseline = 'middle';
  ctx.font = `700 ${isCompact ? 13 : 15}px ${bodyFont}`;
  ctx.fillStyle = color;
  fillTextRightExact(ctx, label, innerRight, y + h / 2 + 1, innerW * 0.38);

  ctx.font = `800 ${isCompact ? 16 : 19}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.fillText(truncateTextToWidth(ctx, value, innerW * 0.6), innerLeft, y + h / 2 + 1);
  ctx.restore();
}

function drawAnnouncementFooter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  handle: string | undefined,
  platforms: string[] | undefined,
  accentHex: string,
  showFooter: boolean,
  style?: Partial<StudioStyleConfig>
): void {
  if (!showFooter) return;
  drawStudioFooter(ctx, width, height, {
    handle,
    platforms,
    accentHex,
    variant: style?.footerVariant || 'compact',
    tagline: style?.footerTagline,
    style,
  });
}

function drawBroadcastTopStrip(
  ctx: CanvasRenderingContext2D,
  width: number,
  heightPx: number,
  primaryText: string,
  secondaryText: string,
  isBreaking: boolean,
  accentHex: string,
  secondaryHex: string,
  displayFont: string
): void {
  const stripColor = isBreaking ? '#DC2626' : accentHex;
  const stripColorDark = isBreaking ? '#991B1B' : hexToRgba(accentHex, 0.9);
  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0, stripColorDark);
  grad.addColorStop(0.55, stripColor);
  grad.addColorStop(1, isBreaking ? '#B91C1C' : secondaryHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, heightPx);

  // Subtle diagonal broadcast chevrons
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, heightPx);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = -heightPx; i < width + heightPx; i += 44) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 18, 0);
    ctx.lineTo(i - heightPx * 0.5 + 18, heightPx);
    ctx.lineTo(i - heightPx * 0.5, heightPx);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Pulsing dot emblem on right side (RTL start)
  const dotX = width - 42;
  const dotY = heightPx / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(dotX, dotY, 13, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(dotX, dotY, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = isBreaking ? '#FEF08A' : '#FFFFFF';
  ctx.fill();

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(heightPx * 0.4)}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextRightExact(ctx, primaryText, width - 68, heightPx / 2 + 1, width * 0.62);

  if (secondaryText.trim()) {
    ctx.font = `700 ${Math.round(heightPx * 0.25)}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.textAlign = 'left';
    ctx.fillText(truncateTextToWidth(ctx, secondaryText, width * 0.34), 34, heightPx / 2 + 1);
  }
  ctx.restore();
}

async function renderAnimeAnnouncementPost(
  config: AnimeAnnouncementPostConfig
): Promise<RenderedImageResult> {
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const isBreaking = config.urgencyMode === 'breaking';
  const accentHex = isBreaking ? '#E11D48' : resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#F2D27A';
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);
  const cardRadius = Math.max(12, resolved.cardRadius);

  const posterImg = await loadImageSmart(config.posterImageUrl);

  const normCmp = (s: string) =>
    (s || '')
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}\u064B-\u065F\u0670]+/gu, '')
      .trim();

  let rawTitle = (config.animeTitle || '').trim();
  let rawHeadline = (config.headline || '').trim();
  let rawEng = (config.englishTitle || '').trim();

  // Strip trailing "Production Committee", "Committee", "لجنة الإنتاج", etc.
  rawEng = rawEng
    .replace(/\s*(?:production committee|committee|لجنة الإنتاج|لجنة انتاج).*/i, '')
    .replace(/^[\s:.,\-–—!]+|[\s:.,\-–—!]+$/g, '')
    .trim();

  // Deduplicate between title and headline to avoid duplicate text above & below poster
  const isDuplicateTitleAndHeadline =
    Boolean(rawTitle && rawHeadline) && normCmp(rawTitle) === normCmp(rawHeadline);

  let headlineText = rawHeadline;
  let titleText = rawTitle;

  if (isDuplicateTitleAndHeadline) {
    if (config.badgeText && normCmp(config.badgeText) !== normCmp(rawTitle)) {
      headlineText = config.badgeText;
    } else {
      headlineText = isBreaking
        ? 'رسمياً: الكشف عن تفاصيل وبوستر الأنمي'
        : 'إعلان رسمي جديد وتفاصيل الأنمي';
    }
  }

  if (!titleText) {
    titleText = rawEng || 'عنوان الأنمي الجديد';
  }
  if (!headlineText) {
    headlineText = isBreaking
      ? 'رسمياً: الكشف عن أنمي جديد مع بوستر دعائي!'
      : 'إعلان رسمي جديد عن أنمي منتظر!';
  }

  const badgeText =
    (config.badgeText || '').trim() ||
    (isBreaking ? 'خبر عاجل · إعلان رسمي' : 'خبر جديد · أنمي قادم');

  // English subtitle: keep only if not equal to titleText or headlineText
  const engSub =
    rawEng &&
    normCmp(rawEng) !== normCmp(titleText) &&
    normCmp(rawEng) !== normCmp(headlineText)
      ? rawEng
      : '';
  const detailsText = (config.subDetails || '').trim();
  const releaseText = (config.releaseDateText || '').trim();
  const studioText = (config.studioName || '').trim();
  const formatText = (config.formatLabel || '').trim();
  const sourceText = (config.sourceNote || '').trim();
  const ctaText = (config.ctaText || '').trim();
  const stripTag = isBreaking ? 'BREAKING NEWS' : 'NEW ANNOUNCEMENT';
  const stripRightLabel = isBreaking
    ? 'خبر عاجل · إعلان رسمي'
    : 'خبر جديد · الكشف عن أنمي';
  const stripH = isStory ? 66 : isSquare ? 54 : 58;
  const footerReserve = resolved.showFooter ? 86 : 42;

  // Build metadata chips
  const metaChips: Array<{ label: string; value: string; color: string }> = [];
  if (config.showDateChip && releaseText) {
    metaChips.push({
      label: 'موعد العرض',
      value: releaseText,
      color: isBreaking ? '#FB7185' : secondaryHex,
    });
  }
  if (config.showStudioChip && studioText) {
    metaChips.push({ label: 'الاستوديو', value: studioText, color: '#38BDF8' });
  }
  if (formatText) {
    metaChips.push({ label: 'التصنيف', value: formatText, color: '#34D399' });
  }

  // Shared helper to measure wrapped lines safely
  const measureLines = (
    text: string,
    font: string,
    maxWidth: number,
    maxLines: number
  ): string[] => {
    if (!text) return [];
    ctx.save();
    ctx.font = font;
    const lines = wrapTextLines(ctx, text, maxWidth, maxLines);
    ctx.restore();
    return lines;
  };

  // -----------------------------------------------------------------------
  // LAYOUT 1: poster_hero (Full-bleed Key Visual + Pre-measured Bottom Desk)
  // -----------------------------------------------------------------------
  if (config.announcementLayout === 'poster_hero') {
    await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, 0, 0, width, height, 0.14);
    } else {
      drawAnnouncementPosterPlaceholder(
        ctx,
        40,
        120,
        width - 80,
        height * 0.52,
        accentHex,
        secondaryHex,
        displayFont
      );
    }

    // Top subtle vignette for strip/logo legibility
    const topFade = ctx.createLinearGradient(0, 0, 0, 260);
    topFade.addColorStop(0, 'rgba(8, 10, 16, 0.86)');
    topFade.addColorStop(1, 'rgba(8, 10, 16, 0)');
    ctx.fillStyle = topFade;
    ctx.fillRect(0, 0, width, 260);

    const padX = isSquare ? 48 : 56;
    const textW = width - padX * 2;
    const rightX = width - padX;

    // Typography sizes & generous Arabic line heights (prevent diacritic collisions!)
    const badgeH = isSquare ? 38 : 44;
    const badgeFontSize = isSquare ? 17 : 19;

    const hlFontSize = isStory ? 28 : isSquare ? 22 : 25;
    const hlFont = `800 ${hlFontSize}px ${bodyFont}`;
    const hlLineH = Math.round(hlFontSize * 1.52);
    const hlLines = measureLines(headlineText, hlFont, textW, 2);

    const titleFontSize = isStory ? 54 : isSquare ? 38 : 48;
    const titleFont = `900 ${titleFontSize}px ${displayFont}`;
    const titleLineH = Math.round(titleFontSize * 1.44);
    const titleLines = measureLines(titleText, titleFont, textW, 2);

    const engFontSize = isSquare ? 16 : 19;
    const engLineH = Math.round(engFontSize * 1.45);

    const chipH = isSquare ? 68 : 76;

    const detailsFontSize = isStory ? 22 : isSquare ? 17 : 19;
    const detailsFont = `500 ${detailsFontSize}px ${bodyFont}`;
    const detailsLineH = Math.round(detailsFontSize * 1.54);
    const detailsLines = measureLines(detailsText, detailsFont, textW, isStory ? 3 : 2);

    const ctaFontSize = isSquare ? 18 : 21;
    const ctaLineH = Math.round(ctaFontSize * 1.48);

    const srcFontSize = isSquare ? 14 : 16;
    const srcLineH = Math.round(srcFontSize * 1.45);

    // Pre-measure exact total height of bottom news desk (top -> bottom)
    const gBadgeToHl = isSquare ? 16 : 20;
    const gHlToTitle = isSquare ? 10 : 14;
    const gTitleToEng = engSub ? (isSquare ? 8 : 10) : 0;
    const gHeaderToChips = metaChips.length > 0 ? (isSquare ? 18 : 24) : 0;
    const gChipsToDetails = detailsLines.length > 0 ? (isSquare ? 18 : 24) : 0;
    const gDetailsToCta = ctaText ? (isSquare ? 16 : 20) : 0;
    const gCtaToSource = sourceText ? (isSquare ? 8 : 10) : 0;

    const totalDeskH =
      badgeH +
      gBadgeToHl +
      hlLines.length * hlLineH +
      gHlToTitle +
      titleLines.length * titleLineH +
      (engSub ? gTitleToEng + engLineH : 0) +
      (metaChips.length > 0 ? gHeaderToChips + chipH : 0) +
      (detailsLines.length > 0 ? gChipsToDetails + detailsLines.length * detailsLineH : 0) +
      (ctaText ? gDetailsToCta + ctaLineH : 0) +
      (sourceText ? gCtaToSource + srcLineH : 0);

    const deskBottomLimit = height - footerReserve - (isSquare ? 14 : 20);
    const deskTopY = deskBottomLimit - totalDeskH;

    // Smooth cinematic scrim anchored precisely to the news desk height
    const scrimStart = Math.max(stripH + 80, deskTopY - (isStory ? 260 : isSquare ? 170 : 210));
    const bottomFade = ctx.createLinearGradient(0, scrimStart, 0, height);
    bottomFade.addColorStop(0, 'rgba(10, 12, 18, 0)');
    bottomFade.addColorStop(0.28, 'rgba(10, 12, 18, 0.72)');
    bottomFade.addColorStop(0.54, 'rgba(10, 12, 18, 0.92)');
    bottomFade.addColorStop(1, 'rgba(8, 10, 14, 0.99)');
    ctx.fillStyle = bottomFade;
    ctx.fillRect(0, scrimStart, width, height - scrimStart);

    if (config.showAccentStrip) {
      drawBroadcastTopStrip(
        ctx,
        width,
        stripH,
        stripRightLabel,
        config.dateLabelText ? isolateLtr(config.dateLabelText) : stripTag,
        isBreaking,
        accentHex,
        secondaryHex,
        displayFont
      );
    }

    const markTop = (config.showAccentStrip ? stripH : 0) + (isSquare ? 18 : 22);
    await drawCompactBrandMark(
      ctx,
      rightX,
      markTop,
      isSquare ? 98 : 118,
      config.brand.customLogoUrl,
      resolved,
      'right'
    );

    // Draw news desk strictly top-to-bottom — impossible to overlap!
    let cy = deskTopY;

    drawBadgeBoxAligned(ctx, badgeText, rightX, cy, 'right', {
      bg: isBreaking ? '#DC2626' : accentHex,
      border: isBreaking ? '#FCA5A5' : secondaryHex,
      textColor: '#FFFFFF',
      fontSize: badgeFontSize,
      height: badgeH,
      padX: 22,
      maxWidth: 420,
      fontFamily: displayFont,
    });
    cy += badgeH + gBadgeToHl;

    ctx.textBaseline = 'middle';
    ctx.font = hlFont;
    ctx.fillStyle = isBreaking ? '#FDA4AF' : secondaryHex;
    for (const line of hlLines) {
      fillTextRightExact(ctx, line, rightX, cy + hlLineH / 2, textW);
      cy += hlLineH;
    }
    cy += gHlToTitle;

    ctx.font = titleFont;
    ctx.fillStyle = '#FFFFFF';
    for (const line of titleLines) {
      fillTextRightExact(ctx, line, rightX, cy + titleLineH / 2, textW);
      cy += titleLineH;
    }

    if (engSub) {
      cy += gTitleToEng;
      ctx.font = `700 ${engFontSize}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = 'rgba(242, 210, 122, 0.92)';
      fillTextRightExact(ctx, truncateTextToWidth(ctx, isolateLtr(engSub), textW), rightX, cy + engLineH / 2, textW);
      cy += engLineH;
    }

    if (metaChips.length > 0) {
      cy += gHeaderToChips;
      const chipGap = 14;
      const chipW = (textW - chipGap * (metaChips.length - 1)) / metaChips.length;
      metaChips.forEach((chip, idx) => {
        const cx = rightX - (idx + 1) * chipW - idx * chipGap;
        drawAnnouncementMetaCard(
          ctx,
          cx,
          cy,
          chipW,
          chipH,
          chip.label,
          chip.value,
          chip.color,
          displayFont,
          bodyFont,
          'rgba(16, 19, 24, 0.9)',
          Math.max(10, cardRadius - 2),
          isSquare
        );
      });
      cy += chipH;
    }

    if (detailsLines.length > 0) {
      cy += gChipsToDetails;
      ctx.font = detailsFont;
      ctx.fillStyle = '#E5E7EB';
      for (const line of detailsLines) {
        fillTextRightExact(ctx, line, rightX, cy + detailsLineH / 2, textW);
        cy += detailsLineH;
      }
    }

    if (ctaText) {
      cy += gDetailsToCta;
      ctx.font = `800 ${ctaFontSize}px ${displayFont}`;
      ctx.fillStyle = isBreaking ? '#FDA4AF' : secondaryHex;
      fillTextRightExact(ctx, truncateTextToWidth(ctx, ctaText, textW), rightX, cy + ctaLineH / 2, textW);
      cy += ctaLineH;
    }

    if (sourceText) {
      cy += gCtaToSource;
      ctx.font = `600 ${srcFontSize}px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.66)';
      fillTextRightExact(ctx, truncateTextToWidth(ctx, sourceText, textW), rightX, cy + srcLineH / 2, textW);
    }

    drawAnnouncementFooter(
      ctx,
      width,
      height,
      config.brand.socialHandle,
      config.brand.socialPlatforms,
      accentHex,
      resolved.showFooter !== false,
      resolved
    );
    return canvasToPngResult(canvas);
  }

  // -----------------------------------------------------------------------
  // LAYOUT 2: split_alert (Editorial Split News Card — Balanced & Crisp)
  // -----------------------------------------------------------------------
  if (config.announcementLayout === 'split_alert') {
    await paintCleanCanvasBg(ctx, width, height, resolved, accentHex);

    if (config.showAccentStrip) {
      drawBroadcastTopStrip(
        ctx,
        width,
        stripH,
        stripRightLabel,
        config.dateLabelText ? isolateLtr(config.dateLabelText) : stripTag,
        isBreaking,
        accentHex,
        secondaryHex,
        displayFont
      );
    }

    const contentTop = (config.showAccentStrip ? stripH : 0) + (isSquare ? 22 : 28);
    const contentBottom = height - footerReserve - (isSquare ? 18 : 24);
    const padX = isSquare ? 36 : 44;

    if (isStory) {
      // Vertical Editorial Split for 9:16
      const availH = contentBottom - contentTop;
      const posterH = Math.round(availH * 0.49);
      const posterW = width - padX * 2;
      const rightX = width - padX;

      ctx.save();
      drawRoundedRect(ctx, padX, contentTop, posterW, posterH, cardRadius);
      ctx.clip();
      if (posterImg) {
        drawImageCoverTop(ctx, posterImg, padX, contentTop, posterW, posterH, 0.14);
      } else {
        drawAnnouncementPosterPlaceholder(
          ctx,
          padX,
          contentTop,
          posterW,
          posterH,
          accentHex,
          secondaryHex,
          displayFont
        );
      }
      ctx.restore();

      ctx.strokeStyle = isBreaking ? '#F43F5E' : hexToRgba(secondaryHex, 0.78);
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, padX, contentTop, posterW, posterH, cardRadius);
      ctx.stroke();

      await drawCompactBrandMark(
        ctx,
        padX + 20,
        contentTop + 18,
        112,
        config.brand.customLogoUrl,
        resolved,
        'left'
      );

      // Bottom News Desk (strictly top-to-bottom, zero overlap)
      const infoTop = contentTop + posterH + 28;
      const textW = posterW;
      let cy = infoTop;

      const badgeH = 44;
      drawBadgeBoxAligned(ctx, badgeText, rightX, cy, 'right', {
        bg: isBreaking ? '#DC2626' : accentHex,
        border: isBreaking ? '#FCA5A5' : secondaryHex,
        textColor: '#FFFFFF',
        fontSize: 20,
        height: badgeH,
        padX: 22,
        maxWidth: 400,
        fontFamily: displayFont,
      });
      cy += badgeH + 22;

      const hlFont = `800 28px ${bodyFont}`;
      const hlLineH = 44;
      ctx.textBaseline = 'middle';
      ctx.font = hlFont;
      ctx.fillStyle = isBreaking ? '#FDA4AF' : secondaryHex;
      for (const l of measureLines(headlineText, hlFont, textW, 2)) {
        fillTextRightExact(ctx, l, rightX, cy + hlLineH / 2, textW);
        cy += hlLineH;
      }
      cy += 12;

      const titleFont = `900 50px ${displayFont}`;
      const titleLineH = 72;
      ctx.font = titleFont;
      ctx.fillStyle = '#FFFFFF';
      for (const l of measureLines(titleText, titleFont, textW, 2)) {
        fillTextRightExact(ctx, l, rightX, cy + titleLineH / 2, textW);
        cy += titleLineH;
      }

      if (engSub) {
        cy += 8;
        ctx.font = `700 20px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = secondaryHex;
        fillTextRightExact(ctx, truncateTextToWidth(ctx, isolateLtr(engSub), textW), rightX, cy + 14, textW);
        cy += 34;
      }

      if (metaChips.length > 0 && cy + 78 < contentBottom - 120) {
        cy += 22;
        const chipH = 74;
        const gap = 14;
        const chipW = (textW - gap * (metaChips.length - 1)) / metaChips.length;
        metaChips.forEach((chip, i) => {
          const cx = rightX - (i + 1) * chipW - i * gap;
          drawAnnouncementMetaCard(
            ctx,
            cx,
            cy,
            chipW,
            chipH,
            chip.label,
            chip.value,
            chip.color,
            displayFont,
            bodyFont,
            palette.cardBg,
            12,
            false
          );
        });
        cy += chipH + 22;
      }

      if (detailsText && cy + 36 < contentBottom - 96) {
        const dFont = `500 23px ${bodyFont}`;
        const dLineH = 36;
        ctx.font = dFont;
        ctx.fillStyle = '#E5E7EB';
        for (const l of measureLines(detailsText, dFont, textW, 3)) {
          if (cy + dLineH > contentBottom - 88) break;
          fillTextRightExact(ctx, l, rightX, cy + dLineH / 2, textW);
          cy += dLineH;
        }
      }

      // Bottom CTA & Source anchored cleanly
      const ctaBottomY = contentBottom - (sourceText ? 46 : 16);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, ctaBottomY - 28);
      ctx.lineTo(rightX, ctaBottomY - 28);
      ctx.stroke();

      if (ctaText) {
        ctx.font = `800 22px ${displayFont}`;
        ctx.fillStyle = isBreaking ? '#FDA4AF' : secondaryHex;
        fillTextRightExact(ctx, truncateTextToWidth(ctx, ctaText, textW), rightX, ctaBottomY, textW);
      }
      if (sourceText) {
        ctx.font = `600 17px ${bodyFont}`;
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        fillTextRightExact(ctx, truncateTextToWidth(ctx, sourceText, textW), rightX, contentBottom - 12, textW);
      }
    } else {
      // Side-by-Side Magazine Split for 4:5 and 1:1 (Poster Left, News Desk Right)
      const areaH = contentBottom - contentTop;
      const posterW = Math.round((width - padX * 2) * (isSquare ? 0.45 : 0.48));
      const posterX = padX;
      const dividerGap = 16;
      const infoX = posterX + posterW + dividerGap + 18;
      const infoRight = width - padX;
      const infoW = infoRight - infoX;

      ctx.save();
      drawRoundedRect(ctx, posterX, contentTop, posterW, areaH, cardRadius);
      ctx.clip();
      if (posterImg) {
        drawImageCoverTop(ctx, posterImg, posterX, contentTop, posterW, areaH, 0.14);
      } else {
        drawAnnouncementPosterPlaceholder(
          ctx,
          posterX,
          contentTop,
          posterW,
          areaH,
          accentHex,
          secondaryHex,
          displayFont
        );
      }
      ctx.restore();

      ctx.strokeStyle = isBreaking ? '#F43F5E' : hexToRgba(secondaryHex, 0.78);
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, posterX, contentTop, posterW, areaH, cardRadius);
      ctx.stroke();

      // Clean vertical accent divider
      ctx.save();
      ctx.fillStyle = isBreaking ? '#E11D48' : accentHex;
      drawRoundedRect(ctx, posterX + posterW + 12, contentTop + 28, 5, areaH - 56, 3);
      ctx.fill();
      ctx.restore();

      // Top Brand Mark (bold & clearly readable!)
      const logoH = isSquare ? 96 : 114;
      await drawCompactBrandMark(
        ctx,
        infoRight,
        contentTop,
        logoH,
        config.brand.customLogoUrl,
        resolved,
        'right'
      );

      // Measure middle editorial stack so it centers harmoniously between logo and footer block!
      const headerBottom = contentTop + logoH + (isSquare ? 18 : 22);
      const bottomBlockH = (ctaText ? 34 : 0) + (sourceText ? 26 : 0) + 28;
      const midBottomLimit = contentBottom - bottomBlockH;
      const midAvailH = Math.max(200, midBottomLimit - headerBottom);

      const badgeH = isSquare ? 36 : 42;
      const hlFontSize = isSquare ? 20 : 23;
      const hlFont = `800 ${hlFontSize}px ${bodyFont}`;
      const hlLineH = Math.round(hlFontSize * 1.54);
      const hlLines = measureLines(headlineText, hlFont, infoW, 2);

      const titleFontSize = isSquare ? 32 : 41;
      const titleFont = `900 ${titleFontSize}px ${displayFont}`;
      const titleLineH = Math.round(titleFontSize * 1.44);
      const titleLines = measureLines(titleText, titleFont, infoW, 3);

      const engFontSize = isSquare ? 14 : 17;
      const engLineH = Math.round(engFontSize * 1.45);

      const rowH = isSquare ? 48 : 56;
      const rowGap = 12;
      const rowsTotalH =
        metaChips.length > 0 ? metaChips.length * rowH + (metaChips.length - 1) * rowGap : 0;

      const dFontSize = isSquare ? 16 : 19;
      const dFont = `500 ${dFontSize}px ${bodyFont}`;
      const dLineH = Math.round(dFontSize * 1.56);
      const dLines = measureLines(detailsText, dFont, infoW, isSquare ? 3 : 4);

      const g1 = isSquare ? 18 : 24;
      const g2 = isSquare ? 12 : 16;
      const g3 = engSub ? (isSquare ? 8 : 10) : 0;
      const g4 = metaChips.length > 0 ? (isSquare ? 20 : 28) : 0;
      const g5 = dLines.length > 0 ? (isSquare ? 20 : 26) : 0;

      const midStackH =
        badgeH +
        g1 +
        hlLines.length * hlLineH +
        g2 +
        titleLines.length * titleLineH +
        (engSub ? g3 + engLineH : 0) +
        (metaChips.length > 0 ? g4 + rowsTotalH : 0) +
        (dLines.length > 0 ? g5 + dLines.length * dLineH : 0);

      let cy = headerBottom + Math.max(0, Math.round((midAvailH - midStackH) * 0.38));

      // Right-aligned badge flush with infoRight!
      drawBadgeBoxAligned(ctx, badgeText, infoRight, cy, 'right', {
        bg: isBreaking ? '#DC2626' : accentHex,
        border: isBreaking ? '#FCA5A5' : secondaryHex,
        textColor: '#FFFFFF',
        fontSize: isSquare ? 16 : 18,
        height: badgeH,
        padX: 18,
        maxWidth: infoW,
        fontFamily: displayFont,
      });
      cy += badgeH + g1;

      ctx.textBaseline = 'middle';
      ctx.font = hlFont;
      ctx.fillStyle = isBreaking ? '#FDA4AF' : secondaryHex;
      for (const l of hlLines) {
        fillTextRightExact(ctx, l, infoRight, cy + hlLineH / 2, infoW);
        cy += hlLineH;
      }
      cy += g2;

      ctx.font = titleFont;
      ctx.fillStyle = '#FFFFFF';
      for (const l of titleLines) {
        fillTextRightExact(ctx, l, infoRight, cy + titleLineH / 2, infoW);
        cy += titleLineH;
      }

      if (engSub) {
        cy += g3;
        ctx.font = `700 ${engFontSize}px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = secondaryHex;
        fillTextRightExact(ctx, truncateTextToWidth(ctx, isolateLtr(engSub), infoW), infoRight, cy + engLineH / 2, infoW);
        cy += engLineH;
      }

      if (metaChips.length > 0) {
        cy += g4;
        metaChips.forEach((chip) => {
          if (cy + rowH <= midBottomLimit) {
            drawAnnouncementMetaRow(
              ctx,
              infoX,
              cy,
              infoW,
              rowH,
              chip.label,
              chip.value,
              chip.color,
              displayFont,
              bodyFont,
              palette.cardBg,
              isSquare
            );
            cy += rowH + rowGap;
          }
        });
        cy -= rowGap;
      }

      if (dLines.length > 0) {
        cy += g5;
        ctx.font = dFont;
        ctx.fillStyle = '#E2E4E9';
        for (const l of dLines) {
          if (cy + dLineH > contentBottom - bottomBlockH + 8) break;
          fillTextRightExact(ctx, l, infoRight, cy + dLineH / 2, infoW);
          cy += dLineH;
        }
      }

      // Bottom hairline + CTA + Source
      if (ctaText || sourceText) {
        const divY = contentBottom - (ctaText ? 34 : 0) - (sourceText ? 26 : 0) - 10;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(infoX, divY);
        ctx.lineTo(infoRight, divY);
        ctx.stroke();

        ctx.fillStyle = secondaryHex;
        drawRoundedRect(ctx, infoRight - 58, divY - 1.5, 58, 3, 2);
        ctx.fill();
        ctx.restore();
      }

      let by = contentBottom - (sourceText ? 26 : 0);
      if (ctaText) {
        ctx.font = `800 ${isSquare ? 16 : 19}px ${displayFont}`;
        ctx.fillStyle = isBreaking ? '#FDA4AF' : secondaryHex;
        fillTextRightExact(ctx, truncateTextToWidth(ctx, ctaText, infoW), infoRight, by - 16, infoW);
      }
      if (sourceText) {
        ctx.font = `600 ${isSquare ? 13 : 15}px ${bodyFont}`;
        ctx.fillStyle = 'rgba(255,255,255,0.62)';
        fillTextRightExact(ctx, truncateTextToWidth(ctx, sourceText, infoW), infoRight, contentBottom - 10, infoW);
      }
    }

    drawAnnouncementFooter(
      ctx,
      width,
      height,
      config.brand.socialHandle,
      config.brand.socialPlatforms,
      accentHex,
      resolved.showFooter !== false,
      resolved
    );
    return canvasToPngResult(canvas);
  }

  // -----------------------------------------------------------------------
  // LAYOUT 3 (Default): news_flash (Balanced Broadcast News + Framed Poster)
  // -----------------------------------------------------------------------
  await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });

  if (posterImg && !resolved.customBgImageUrl) {
    ctx.save();
    ctx.globalAlpha = 0.16;
    drawImageCoverTop(ctx, posterImg, 0, 0, width, height, 0.25);
    ctx.restore();
    const veil = ctx.createLinearGradient(0, 0, 0, height);
    veil.addColorStop(0, 'rgba(12, 14, 20, 0.88)');
    veil.addColorStop(0.5, 'rgba(12, 14, 20, 0.78)');
    veil.addColorStop(1, 'rgba(10, 12, 18, 0.96)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, width, height);
  }

  if (config.showAccentStrip) {
    drawBroadcastTopStrip(
      ctx,
      width,
      stripH,
      stripRightLabel,
      config.dateLabelText ? isolateLtr(config.dateLabelText) : stripTag,
      isBreaking,
      accentHex,
      secondaryHex,
      displayFont
    );
  }

  const padX = isSquare ? 48 : 56;
  const textW = width - padX * 2;

  // Header row: Logo (right) + Badge (left) vertically centered together!
  const headerTop = (config.showAccentStrip ? stripH : 0) + (isSquare ? 14 : 18);
  const logoH = isSquare ? 96 : 114;
  const badgeH = isSquare ? 38 : 42;
  const headerMidY = headerTop + logoH / 2;

  await drawCompactBrandMark(
    ctx,
    width - padX,
    headerTop,
    logoH,
    config.brand.customLogoUrl,
    resolved,
    'right'
  );

  drawBadgeBoxAligned(ctx, badgeText, padX, headerMidY - badgeH / 2, 'left', {
    bg: isBreaking ? 'rgba(220, 38, 38, 0.3)' : hexToRgba(accentHex, 0.28),
    border: isBreaking ? '#F43F5E' : hexToRgba(accentHex, 0.85),
    textColor: isBreaking ? '#FECDD3' : '#FFFFFF',
    fontSize: isSquare ? 16 : 19,
    height: badgeH,
    padX: 20,
    maxWidth: 380,
    fontFamily: displayFont,
  });

  // Centered Bold News Headline
  let cursorY = headerTop + logoH + (isSquare ? 14 : 20);
  const hlFontSize = isStory ? 44 : isSquare ? 30 : 38;
  const hlFont = `900 ${hlFontSize}px ${displayFont}`;
  const hlLineH = Math.round(hlFontSize * 1.44);
  const isDuplicateInCard = normCmp(headlineText) === normCmp(titleText);
  const hlLines = isDuplicateInCard ? [] : measureLines(headlineText, hlFont, textW, 2);

  ctx.textBaseline = 'middle';
  ctx.font = hlFont;
  ctx.fillStyle = '#FFFFFF';
  for (const hl of hlLines) {
    fillTextCenteredExact(ctx, hl, width / 2, cursorY + hlLineH / 2, textW);
    cursorY += hlLineH;
  }

  // Pre-measure BOTTOM block accurately so the poster fills the exact remaining vertical space (NO empty void!)
  const titleFontSize = isStory ? 46 : isSquare ? 31 : 40;
  const titleFont = `900 ${titleFontSize}px ${displayFont}`;
  const titleLineH = Math.round(titleFontSize * 1.42);
  const titleLines = measureLines(titleText, titleFont, textW, 2);

  const engFontSize = isSquare ? 15 : 18;
  const engLineH = Math.round(engFontSize * 1.45);

  const chipH = isSquare ? 66 : 74;

  const detailsFontSize = isStory ? 23 : isSquare ? 17 : 20;
  const detailsFont = `500 ${detailsFontSize}px ${bodyFont}`;
  const detailsLineH = Math.round(detailsFontSize * 1.54);
  const detailsLines = measureLines(detailsText, detailsFont, textW - 24, isStory ? 3 : 2);

  const ctaFontSize = isSquare ? 18 : 21;
  const ctaLineH = Math.round(ctaFontSize * 1.45);
  const srcFontSize = isSquare ? 14 : 16;
  const srcLineH = Math.round(srcFontSize * 1.4);

  const gPosterToTitle = isSquare ? 18 : 24;
  const gTitleToEng = engSub ? 8 : 0;
  const gBeforeChips = metaChips.length > 0 ? (isSquare ? 14 : 20) : 0;
  const gBeforeDetails = detailsLines.length > 0 ? (isSquare ? 14 : 18) : 0;
  const gBeforeCta = ctaText || sourceText ? (isSquare ? 16 : 22) : 0;
  const gCtaToSrc = ctaText && sourceText ? 8 : 0;

  const bottomBlockH =
    gPosterToTitle +
    titleLines.length * titleLineH +
    (engSub ? gTitleToEng + engLineH : 0) +
    (metaChips.length > 0 ? gBeforeChips + chipH : 0) +
    (detailsLines.length > 0 ? gBeforeDetails + detailsLines.length * detailsLineH : 0) +
    (ctaText || sourceText
      ? gBeforeCta + (ctaText ? ctaLineH : 0) + gCtaToSrc + (sourceText ? srcLineH : 0)
      : 0);

  const posterTop = cursorY + (isSquare ? 16 : 22);
  const maxPosterBottom = height - footerReserve - 16 - bottomBlockH;
  const posterH = Math.max(
    isSquare ? 260 : 340,
    Math.min(isStory ? 880 : isSquare ? 520 : 660, maxPosterBottom - posterTop)
  );
  const posterW = Math.round(Math.min(width - padX * 2 - 40, posterH * 0.8));
  const posterX = (width - posterW) / 2;

  // Ambient glow behind poster
  ctx.save();
  ctx.shadowColor = isBreaking ? 'rgba(225, 29, 72, 0.45)' : hexToRgba(accentHex, 0.4);
  ctx.shadowBlur = 40;
  drawRoundedRect(ctx, posterX, posterTop, posterW, posterH, cardRadius + 4);
  ctx.fillStyle = '#14171F';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, posterX, posterTop, posterW, posterH, cardRadius + 4);
  ctx.clip();
  if (posterImg) {
    drawImageCoverTop(ctx, posterImg, posterX, posterTop, posterW, posterH, 0.14);
  } else {
    drawAnnouncementPosterPlaceholder(
      ctx,
      posterX,
      posterTop,
      posterW,
      posterH,
      accentHex,
      secondaryHex,
      displayFont
    );
  }
  ctx.restore();

  ctx.strokeStyle = isBreaking ? '#F43F5E' : hexToRgba(secondaryHex, 0.82);
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, posterX, posterTop, posterW, posterH, cardRadius + 4);
  ctx.stroke();

  // Floating corner label inset cleanly from poster top-right edge
  drawBadgeBoxAligned(ctx, 'البوستر الدعائي', posterX + posterW - 14, posterTop + 14, 'right', {
    bg: 'rgba(12, 14, 20, 0.88)',
    border: isBreaking ? '#F43F5E' : secondaryHex,
    textColor: isBreaking ? '#FECDD3' : '#F2D27A',
    fontSize: 15,
    padX: 16,
    height: 34,
    maxWidth: 190,
    fontFamily: displayFont,
  });

  // Draw bottom typography stack strictly top-to-bottom below the poster
  let infoY = posterTop + posterH + gPosterToTitle;

  ctx.font = titleFont;
  ctx.fillStyle = '#FFFFFF';
  for (const tl of titleLines) {
    fillTextCenteredExact(ctx, tl, width / 2, infoY + titleLineH / 2, textW);
    infoY += titleLineH;
  }

  if (engSub) {
    infoY += gTitleToEng;
    ctx.font = `700 ${engFontSize}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = secondaryHex;
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, isolateLtr(engSub), textW),
      width / 2,
      infoY + engLineH / 2,
      textW
    );
    infoY += engLineH;
  }

  if (metaChips.length > 0) {
    infoY += gBeforeChips;
    const chipGap = 14;
    const chipW = (textW - chipGap * (metaChips.length - 1)) / metaChips.length;
    metaChips.forEach((chip, idx) => {
      const cx = width - padX - (idx + 1) * chipW - idx * chipGap;
      drawAnnouncementMetaCard(
        ctx,
        cx,
        infoY,
        chipW,
        chipH,
        chip.label,
        chip.value,
        chip.color,
        displayFont,
        bodyFont,
        palette.cardBg,
        Math.max(10, cardRadius - 2),
        isSquare
      );
    });
    infoY += chipH;
  }

  if (detailsLines.length > 0) {
    infoY += gBeforeDetails;
    ctx.font = detailsFont;
    ctx.fillStyle = '#DCE0E8';
    for (const line of detailsLines) {
      fillTextCenteredExact(ctx, line, width / 2, infoY + detailsLineH / 2, textW - 24);
      infoY += detailsLineH;
    }
  }

  if (ctaText || sourceText) {
    infoY += gBeforeCta;
    if (ctaText) {
      ctx.font = `800 ${ctaFontSize}px ${displayFont}`;
      ctx.fillStyle = isBreaking ? '#FDA4AF' : secondaryHex;
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, ctaText, textW),
        width / 2,
        infoY + ctaLineH / 2,
        textW
      );
      infoY += ctaLineH;
    }
    if (sourceText) {
      if (ctaText) infoY += gCtaToSrc;
      ctx.font = `600 ${srcFontSize}px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, sourceText, textW),
        width / 2,
        infoY + srcLineH / 2,
        textW
      );
    }
  }

  drawAnnouncementFooter(
    ctx,
    width,
    height,
    config.brand.socialHandle,
    config.brand.socialPlatforms,
    accentHex,
    resolved.showFooter !== false,
    resolved
  );

  return canvasToPngResult(canvas);
}

export async function renderExtendedAnimePostCanvas(
  config: ExtendedAnimePostConfig
): Promise<RenderedImageResult> {
  await ensureStudioFontsLoaded();
  if (config.kind === 'hidden_gems') {
    return renderHiddenGemsPost(config);
  }
  if (config.kind === 'anime_announcement') {
    return renderAnimeAnnouncementPost(config);
  }
  return renderThreePointSummaryPost(config);
}

export function buildCaptionForExtendedPost(
  config: ExtendedAnimePostConfig,
  socialHandle: string
): string {
  if (config.kind === 'hidden_gems') {
    const lines = config.items.map((a, i) => `${i + 1}. ${getDisplayTitle(a).primary}`);
    return [
      `💎 ${config.title || 'جواهر مخفية تستحق المشاهدة'} (${config.seasonLabelAr})`,
      config.gemReasonNote || '',
      '',
      ...lines,
      '',
      'أي عمل من هذه القائمة تنصح الآخرين بمشاهدته؟ 👇',
      `تابعنا: ${socialHandle}`,
      '#جواهر_مخفية #ترشيحات_أنمي #OtakuFlQma',
    ]
      .filter((l, i, arr) => !(l === '' && arr[i - 1] === ''))
      .join('\n');
  }

  if (config.kind === 'anime_announcement') {
    const isBreaking = config.urgencyMode === 'breaking';
    const prefix = isBreaking ? '🚨 عاجل |' : '📢 خبر جديد |';
    const metaLines = [
      config.animeTitle ? `🎬 الأنمي: ${config.animeTitle}${config.englishTitle ? ` (${config.englishTitle})` : ''}` : '',
      config.formatLabel ? `📺 الصيغة: ${config.formatLabel}` : '',
      config.studioName ? `🏢 الاستوديو: ${config.studioName}` : '',
      config.releaseDateText ? `📅 موعد العرض: ${config.releaseDateText}` : '',
    ].filter(Boolean);

    return [
      `${prefix} ${config.headline || 'إعلان رسمي عن أنمي جديد مع بوستر دعائي!'}`,
      '',
      ...metaLines,
      config.subDetails ? `\n${config.subDetails}` : '',
      config.sourceNote ? `\n${config.sourceNote}` : '',
      '',
      config.ctaText || 'هل أنت متحمس لهذا العمل؟ شاركنا رأيك! 👇',
      `تابعنا لأحدث أخبار الأنمي: ${socialHandle}`,
      isBreaking
        ? '#خبر_عاجل #إعلان_أنمي #أخبار_الأنمي #OtakuFlQma'
        : '#إعلان_أنمي #أخبار_الأنمي #أنمي_جديد #OtakuFlQma',
    ]
      .filter((l, i, arr) => !(l === '' && arr[i - 1] === ''))
      .join('\n');
  }

  const { primary } = getDisplayTitle(config.anime);
  return [
    `⚡ ملخص في 3 نقاط: ${config.headlineOverride?.trim() || primary}`,
    '',
    `1️⃣ ${config.points[0]}`,
    `2️⃣ ${config.points[1]}`,
    `3️⃣ ${config.points[2]}`,
    '',
    config.verdictText || 'هل يستحق المشاهدة؟ شاركنا تقييمك! 👇',
    `تابعنا: ${socialHandle}`,
    '#ملخص_أنمي #مراجعة_سريعة #OtakuFlQma',
  ].join('\n');
}


