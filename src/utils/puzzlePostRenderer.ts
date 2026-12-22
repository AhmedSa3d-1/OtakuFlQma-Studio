import type {
  AnimeItem,
  EmojiHintType,
  ExtraPuzzleGameKind,
  NewPuzzleGameKind,
  OddOneOutCriterion,
  QuickTriviaStyle,
  RankThreeMetric,
  SilhouetteCropMode,
} from '../types/anime';
import type { BudgetSquadTier } from './studioSmartFill';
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
  paintStudioBackground,
  STUDIO_MONO_FONT_FAMILY,
  truncateTextToWidth,
  wrapTextLines,
} from './canvasHelpers';
import { translateGenre } from './season';
import {
  getAnimeMetaSummary,
  STUDIO_THEME_PALETTES,
  type Bingo3x3PuzzleConfig,
  type ClueRiddlePuzzleConfig,
  type OddOneOutPuzzleConfig,
  type PairedPuzzleRenderResult,
  type PosterGuessPuzzleConfig,
  type PuzzleRenderConfig,
  type PuzzleSlideRole,
  type RenderedImageResult,
  type SocialAspectPreset,
  type StudioBrandOptions,
  type StudioStyleConfig,
  type StudioThemeId,
  type ThisOrThatPuzzleConfig,
  type TournamentBracketPuzzleConfig,
  type TriviaQuizPuzzleConfig,
} from './socialStudioTypes';

export type {
  EmojiHintType,
  ExtraPuzzleGameKind,
  NewPuzzleGameKind,
  OddOneOutCriterion,
  QuickTriviaStyle,
  RankThreeMetric,
  SilhouetteCropMode,
} from '../types/anime';

function drawSlideBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  isAnswer: boolean,
  accentHex = '#E60066',
  fontFamily?: string
): void {
  const bg = isAnswer ? 'rgba(16, 185, 129, 0.22)' : hexToRgba(accentHex, 0.2);
  const border = isAnswer ? 'rgba(52, 211, 153, 0.78)' : hexToRgba(accentHex, 0.74);
  const color = isAnswer ? '#6EE7B7' : '#FFFFFF';
  ctx.font = `800 21px ${fontFamily || getDisplayFontForPreset('changa')}`;
  const w = Math.min(580, ctx.measureText(text).width + 52);
  const h = 44;
  ctx.save();
  drawRoundedRect(ctx, centerX - w / 2, centerY - h / 2, w, h, 14);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.75;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  fillTextCenteredExact(ctx, text, centerX, centerY + 1, w - 20);
}

function drawBlurredPoster(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  intensity: number
): void {
  const factor = Math.max(0.03, Math.min(0.28, (105 - intensity) / 360));
  const smallW = Math.max(12, Math.round(dw * factor));
  const smallH = Math.max(16, Math.round(dh * factor));

  const off = document.createElement('canvas');
  off.width = smallW;
  off.height = smallH;
  const octx = off.getContext('2d');
  if (!octx) {
    drawImageCoverTop(ctx, img, dx, dy, dw, dh, 0.22);
    return;
  }
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'low';
  drawImageCoverTop(octx as unknown as CanvasRenderingContext2D, img, 0, 0, smallW, smallH, 0.22);

  ctx.save();
  if ('filter' in ctx) {
    const pxBlur = Math.round(8 + (intensity / 100) * 26);
    ctx.filter = `blur(${pxBlur}px)`;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, dx - 16, dy - 16, dw + 32, dh + 32);
  ctx.restore();
}

function drawPixelatedPoster(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  intensity: number
): void {
  const blocksX = Math.max(8, Math.round(34 - (intensity / 100) * 24));
  const blocksY = Math.max(10, Math.round(blocksX * (dh / dw)));
  const off = document.createElement('canvas');
  off.width = blocksX;
  off.height = blocksY;
  const octx = off.getContext('2d');
  if (!octx) {
    drawImageCoverTop(ctx, img, dx, dy, dw, dh, 0.22);
    return;
  }
  drawImageCoverTop(octx as unknown as CanvasRenderingContext2D, img, 0, 0, blocksX, blocksY, 0.22);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, dx, dy, dw, dh);
  ctx.restore();
}

function drawZoomCroppedPoster(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  intensity: number,
  anchorX: number,
  anchorY: number
): void {
  const zoomFactor = 2.0 + (intensity / 100) * 2.6;
  const sw = Math.max(36, img.width / zoomFactor);
  const sh = Math.min(img.height, sw * (dh / dw));
  const sx = Math.max(0, Math.min(img.width - sw, img.width * anchorX - sw / 2));
  const sy = Math.max(0, Math.min(img.height - sh, img.height * anchorY - sh / 2));
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawSilhouettePoster(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  intensity: number
): void {
  const off = document.createElement('canvas');
  off.width = Math.round(dw);
  off.height = Math.round(dh);
  const octx = off.getContext('2d');
  if (!octx) {
    drawImageCoverTop(ctx, img, dx, dy, dw, dh, 0.16);
    return;
  }
  drawImageCoverTop(octx as unknown as CanvasRenderingContext2D, img, 0, 0, off.width, off.height, 0.16);

  try {
    const imgData = octx.getImageData(0, 0, off.width, off.height);
    const data = imgData.data;
    const threshold = Math.round(95 + (intensity / 100) * 85);
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum > threshold) {
        data[i] = 230;
        data[i + 1] = 0;
        data[i + 2] = 102;
      } else {
        data[i] = 14;
        data[i + 1] = 17;
        data[i + 2] = 24;
      }
    }
    octx.putImageData(imgData, 0, 0);
    ctx.drawImage(off, dx, dy, dw, dh);
  } catch {
    drawImageCoverTop(ctx, img, dx, dy, dw, dh, 0.16);
    ctx.fillStyle = 'rgba(16, 19, 24, 0.85)';
    ctx.fillRect(dx, dy, dw, dh);
  }
}

async function renderPosterGuessSlide(
  config: PosterGuessPuzzleConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius + 4);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeText = isAnswer
    ? 'الإجابة الصحيحة ✓'
    : `تحدي تخمين البوستر · ${config.difficultyLabel || 'متوسط'}`;
  const badgeY = headerBottomY + (isSquare ? 18 : 26);
  drawSlideBadge(ctx, badgeText, width / 2, badgeY, isAnswer, accentHex, displayFont);

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 44 : isSquare ? 34 : 38}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  const headingText = isAnswer
    ? getDisplayTitle(config.anime).primary
    : config.promptQuestion || 'هل يمكنك تخمين اسم هذا الأنمي؟';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, headingText, width - 110),
    width / 2,
    badgeY + (isSquare ? 54 : 62),
    width - 110
  );

  const posterImg = await loadImageSmart(config.anime.coverImage);
  const frameTop = badgeY + (isSquare ? 96 : 108);
  const bottomLimit = resolvedStyle.showFooter ? height - 138 : height - 58;

  const boxH = isStory ? 760 : isSquare ? 450 : 620;
  const boxW = Math.min(width - 150, Math.round(boxH * 0.72));
  const boxX = (width - boxW) / 2;
  const boxY = frameTop;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, cardRadius);
  ctx.fillStyle = '#1E222B';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, cardRadius);
  ctx.clip();
  if (posterImg) {
    if (isAnswer) {
      drawImageCoverTop(ctx, posterImg, boxX, boxY, boxW, boxH, 0.16);
    } else if (config.distortionMode === 'pixelate') {
      drawPixelatedPoster(ctx, posterImg, boxX, boxY, boxW, boxH, config.intensity);
    } else if (config.distortionMode === 'zoom_crop') {
      drawZoomCroppedPoster(
        ctx,
        posterImg,
        boxX,
        boxY,
        boxW,
        boxH,
        config.intensity,
        config.cropAnchorX,
        config.cropAnchorY
      );
    } else if (config.distortionMode === 'silhouette') {
      drawSilhouettePoster(ctx, posterImg, boxX, boxY, boxW, boxH, config.intensity);
    } else {
      drawBlurredPoster(ctx, posterImg, boxX, boxY, boxW, boxH, config.intensity);
    }
  } else {
    ctx.fillStyle = '#1E222B';
    ctx.fillRect(boxX, boxY, boxW, boxH);
  }
  ctx.restore();

  ctx.strokeStyle = isAnswer ? 'rgba(52, 211, 153, 0.8)' : hexToRgba(palette.secondaryHex, 0.65);
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, cardRadius);
  ctx.stroke();

  if (!isAnswer) {
    if (config.distortionMode === 'zoom_crop' || config.distortionMode === 'silhouette') {
      drawCornerTicks(ctx, boxX - 8, boxY - 8, boxW + 16, boxH + 16, 28, accentHex, 4);
    }

    if (config.distortionMode === 'zoom_crop') {
      drawReticleOverlay(ctx, boxX, boxY, boxW, boxH, accentHex);
      const zoomTag = `${(2.0 + (config.intensity / 100) * 2.6).toFixed(1)}× ZOOM`;
      ctx.save();
      drawRoundedRect(ctx, boxX + 18, boxY + 18, 128, 36, 8);
      ctx.fillStyle = 'rgba(10, 12, 18, 0.84)';
      ctx.fill();
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      ctx.font = `800 16px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, isolateLtr(zoomTag), boxX + 82, boxY + 37);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(boxX + boxW / 2, boxY + boxH / 2, 46, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 19, 24, 0.78)';
      ctx.fill();
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();

      ctx.font = `900 48px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, '؟', boxX + boxW / 2, boxY + boxH / 2 + 2);
    }
  }

  const lowerY = boxY + boxH + 34;
  if (lowerY < bottomLimit - 60) {
    if (isAnswer) {
      const english = config.anime.title.english || config.anime.title.romaji;
      if (english) {
        ctx.font = `600 23px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = '#F2D27A';
        fillTextCenteredExact(
          ctx,
          isolateLtr(truncateTextToWidth(ctx, english, width - 140)),
          width / 2,
          lowerY + 12,
          width - 140
        );
      }
      ctx.font = `600 24px ${bodyFont}`;
      ctx.fillStyle = '#D4D2CD';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(
          ctx,
          `${getAnimeMetaSummary(config.anime)}  ·  ${config.seasonLabelAr}`,
          width - 120
        ),
        width / 2,
        lowerY + 56,
        width - 120
      );
    } else if (config.showHintsOnQuestion && config.hintLines.length > 0) {
      const boxHintW = width - 144;
      const boxHintH = Math.min(180, bottomLimit - lowerY - 12);
      if (boxHintH >= 84) {
        ctx.save();
        drawRoundedRect(ctx, 72, lowerY, boxHintW, boxHintH, Math.max(10, cardRadius - 4));
        ctx.fillStyle = palette.cardBg;
        ctx.fill();
        ctx.strokeStyle = palette.borderTint;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        const shownHints = config.hintLines.slice(0, isSquare ? 2 : 3);
        const step = Math.floor((boxHintH - 22) / shownHints.length);
        shownHints.forEach((hint, idx) => {
          ctx.font = `600 ${isSquare ? 20 : 22}px ${bodyFont}`;
          ctx.fillStyle = idx === 0 ? '#F2D27A' : '#E5E7EB';
          fillTextCenteredExact(
            ctx,
            truncateTextToWidth(ctx, hint, boxHintW - 44),
            width / 2,
            lowerY + 26 + idx * step,
            boxHintW - 44
          );
        });
      }
    } else {
      ctx.font = `700 25px ${displayFont}`;
      ctx.fillStyle = palette.badgeTextHex || '#FF8AB5';
      fillTextCenteredExact(
        ctx,
        'اكتب إجابتك في التعليقات ومرّر للشريحة التالية!',
        width / 2,
        lowerY + 28,
        width - 120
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

async function renderClueRiddleSlide(
  config: ClueRiddlePuzzleConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius + 2);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 18 : 26);
  drawSlideBadge(
    ctx,
    isAnswer ? 'الحل الصحيح ✓' : `لغز الرموز والتلميحات · ${config.difficultyLabel || 'متوسط'}`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 44 : isSquare ? 34 : 38}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    isAnswer
      ? getDisplayTitle(config.anime).primary
      : truncateTextToWidth(ctx, config.promptQuestion || 'خمن الأنمي من الرموز والتلميحات', width - 100),
    width / 2,
    badgeY + (isSquare ? 54 : 62),
    width - 100
  );

  let cursorY = badgeY + (isSquare ? 104 : 118);
  const padX = 72;
  const contentW = width - padX * 2;

  if (isAnswer) {
    const posterImg = await loadImageSmart(config.anime.coverImage);
    const posterH = isStory ? 660 : isSquare ? 430 : 540;
    const posterW = Math.round(posterH * 0.71);
    const px = (width - posterW) / 2;

    ctx.save();
    drawRoundedRect(ctx, px, cursorY, posterW, posterH, cardRadius);
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, px, cursorY, posterW, posterH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(px, cursorY, posterW, posterH);
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.8)';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, px, cursorY, posterW, posterH, cardRadius);
    ctx.stroke();

    cursorY += posterH + 42;
    const english = config.anime.title.english || config.anime.title.romaji;
    if (english) {
      ctx.font = `600 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(
        ctx,
        isolateLtr(truncateTextToWidth(ctx, english, contentW)),
        width / 2,
        cursorY,
        contentW
      );
      cursorY += 36;
    }

    ctx.font = `600 24px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, `${config.emojis.join('  ')}   ·   ${getAnimeMetaSummary(config.anime)}`, contentW),
      width / 2,
      cursorY + 6,
      contentW
    );
  } else {
    const emojiBoxH = isStory ? 190 : 155;
    ctx.save();
    drawRoundedRect(ctx, padX, cursorY, contentW, emojiBoxH, cardRadius + 4);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.borderTint;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    const emojis = config.emojis.length > 0 ? config.emojis.slice(0, 6) : ['⚔️', '🔥', '📺'];
    ctx.font = `700 ${isStory ? 84 : 72}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    fillTextCenteredExact(ctx, emojis.join('   '), width / 2, cursorY + emojiBoxH / 2 + 6, contentW - 40);

    cursorY += emojiBoxH + 26;

    const bullets = config.clueBullets.slice(0, 3);
    if (bullets.length > 0) {
      const bH = isSquare ? 64 : 74;
      for (const bullet of bullets) {
        ctx.save();
        drawRoundedRect(ctx, padX, cursorY, contentW, bH, Math.max(10, cardRadius - 4));
        ctx.fillStyle = palette.cardBg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();

        ctx.font = `700 ${isSquare ? 22 : 24}px ${bodyFont}`;
        ctx.fillStyle = '#F2D27A';
        fillTextCenteredExact(
          ctx,
          truncateTextToWidth(ctx, bullet, contentW - 44),
          width / 2,
          cursorY + bH / 2,
          contentW - 44
        );
        cursorY += bH + 14;
      }
    }

    const remainingH = (resolvedStyle.showFooter ? height - 142 : height - 60) - cursorY;
    if (config.redactedSynopsis.trim() && remainingH >= 130) {
      const synBoxH = Math.min(isStory ? 340 : 250, remainingH - 12);
      ctx.save();
      drawRoundedRect(ctx, padX, cursorY + 6, contentW, synBoxH, cardRadius);
      ctx.fillStyle = hexToRgba(accentHex, 0.12);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(accentHex, 0.45);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      ctx.font = `700 19px ${displayFont}`;
      ctx.fillStyle = palette.badgeTextHex || '#FF8AB5';
      fillTextRightExact(ctx, 'تلميح القصة:', padX + contentW - 26, cursorY + 38, contentW - 52);

      ctx.font = `500 ${isSquare ? 21 : 23}px ${bodyFont}`;
      ctx.fillStyle = '#F5F5F5';
      const lines = wrapTextLines(ctx, config.redactedSynopsis, contentW - 52, isSquare ? 3 : 4);
      let sy = cursorY + 78;
      for (const line of lines) {
        fillTextRightExact(ctx, line, padX + contentW - 26, sy, contentW - 52);
        sy += 38;
      }
    }
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderOddOneOutSlide(
  config: OddOneOutPuzzleConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 18 : 24);
  drawSlideBadge(
    ctx,
    isAnswer ? `الإجابة: رقم ${config.oddIndex + 1} هو المختلف ✓` : 'تحدي استخرج المختلف',
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 42 : isSquare ? 32 : 36}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.promptQuestion || 'استخرج الأنمي المختلف بين الأربعة!', width - 100),
    width / 2,
    badgeY + (isSquare ? 50 : 58),
    width - 100
  );

  if (!isAnswer && config.hintText.trim()) {
    ctx.font = `600 20px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, config.hintText, width - 110),
      width / 2,
      badgeY + (isSquare ? 88 : 98),
      width - 110
    );
  }

  const posters = await Promise.all(config.items.map((item) => loadImageSmart(item.coverImage)));

  const gridTop = badgeY + (isSquare ? 116 : 132);
  const gridBottom = isAnswer
    ? height - (resolvedStyle.showFooter ? 245 : 175)
    : height - (resolvedStyle.showFooter ? 134 : 64);
  const padX = 76;
  const gap = 22;
  const availW = width - padX * 2;
  const availH = Math.max(240, gridBottom - gridTop);

  const maxCellW = (availW - gap) / 2;
  const maxCellH = (availH - gap) / 2;
  const ratio = 0.72;
  let cellW = maxCellW;
  let cellH = cellW / ratio;
  if (cellH > maxCellH) {
    cellH = maxCellH;
    cellW = cellH * ratio;
  }

  const totalW = cellW * 2 + gap;
  const totalH = cellH * 2 + gap;
  const startX = (width - totalW) / 2;
  const startY = gridTop + Math.max(0, (availH - totalH) / 2);

  config.items.forEach((item, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const cx = startX + (1 - col) * (cellW + gap);
    const cy = startY + row * (cellH + gap);
    const isOdd = index === config.oddIndex;

    ctx.save();
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cardRadius);
    ctx.clip();
    const img = posters[index];
    if (img) {
      drawImageCoverTop(ctx, img, cx, cy, cellW, cellH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(cx, cy, cellW, cellH);
    }

    if (isAnswer && !isOdd) {
      ctx.fillStyle = 'rgba(16, 19, 24, 0.68)';
      ctx.fillRect(cx, cy, cellW, cellH);
    }

    if (config.showTitlesOnQuestion || isAnswer) {
      const scrimH = Math.round(cellH * 0.42);
      const grad = ctx.createLinearGradient(0, cy + cellH - scrimH, 0, cy + cellH);
      grad.addColorStop(0, 'rgba(16, 19, 24, 0)');
      grad.addColorStop(0.55, 'rgba(16, 19, 24, 0.84)');
      grad.addColorStop(1, 'rgba(16, 19, 24, 0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx, cy + cellH - scrimH, cellW, scrimH);

      const { primary } = getDisplayTitle(item);
      ctx.font = `700 ${isSquare ? 18 : 21}px ${displayFont}`;
      ctx.fillStyle = isAnswer && !isOdd ? '#9297A2' : '#FFFFFF';
      fillTextCenteredExact(ctx, truncateTextToWidth(ctx, primary, cellW - 22), cx + cellW / 2, cy + cellH - 26, cellW - 22);
    }
    ctx.restore();

    ctx.strokeStyle = isAnswer
      ? isOdd
        ? '#34D399'
        : 'rgba(255, 255, 255, 0.12)'
      : hexToRgba(palette.secondaryHex, 0.5);
    ctx.lineWidth = isAnswer && isOdd ? 5 : 2;
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cardRadius);
    ctx.stroke();

    ctx.save();
    drawRoundedRect(ctx, cx + 12, cy + 12, 42, 42, 12);
    ctx.fillStyle = isAnswer && isOdd ? '#10B981' : accentHex;
    ctx.fill();
    ctx.restore();

    ctx.font = `800 22px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(ctx, String(index + 1), cx + 33, cy + 34);

    if (isAnswer && isOdd) {
      drawSlideBadge(ctx, 'المختلف ✓', cx + cellW / 2, cy + 33, true, accentHex, displayFont);
    }
  });

  if (isAnswer) {
    const expY = resolvedStyle.showFooter ? height - 226 : height - 150;
    ctx.save();
    drawRoundedRect(ctx, 64, expY, width - 128, 96, cardRadius);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.font = `600 21px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const reasonLines = wrapTextLines(ctx, config.answerReason, width - 168, 2);
    const startLineY = expY + (reasonLines.length === 2 ? 32 : 48);
    reasonLines.forEach((rl, i) => {
      fillTextCenteredExact(ctx, rl, width / 2, startLineY + i * 32, width - 168);
    });
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderBingo3x3Slide(
  config: Bingo3x3PuzzleConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(8, resolvedStyle.cardRadius - 2);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 44 : isSquare ? 34 : 38}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.title || 'تحدي لوحة 3×3', width - 100),
    width / 2,
    headerBottomY + (isSquare ? 24 : 30),
    width - 100
  );

  ctx.font = `600 ${isSquare ? 20 : 23}px ${bodyFont}`;
  ctx.fillStyle = isAnswer ? '#6EE7B7' : '#F2D27A';
  fillTextCenteredExact(
    ctx,
    isAnswer
      ? 'اختيارات صفحة أوتاكو في القمة من اللوحة ✓'
      : truncateTextToWidth(
          ctx,
          config.subtitle || 'احفظ 3 أعمال فقط والباقي يُحذف!',
          width - 100
        ),
    width / 2,
    headerBottomY + (isSquare ? 64 : 74),
    width - 100
  );

  const items = config.items.slice(0, 9);
  const posters = await Promise.all(items.map((item) => loadImageSmart(item.coverImage)));
  const pickSet = new Set(config.highlightedIndices);

  const gridTop = headerBottomY + (isSquare ? 98 : 112);
  const gridBottom = resolvedStyle.showFooter ? height - 134 : height - 60;
  const padX = 76;
  const gap = 16;
  const availW = width - padX * 2;
  const availH = Math.max(240, gridBottom - gridTop);

  const maxCellW = (availW - gap * 2) / 3;
  const maxCellH = (availH - gap * 2) / 3;
  const ratio = 0.74;
  let cellW = maxCellW;
  let cellH = cellW / ratio;
  if (cellH > maxCellH) {
    cellH = maxCellH;
    cellW = cellH * ratio;
  }

  const totalW = cellW * 3 + gap * 2;
  const totalH = cellH * 3 + gap * 2;
  const startX = (width - totalW) / 2;
  const startY = gridTop + Math.max(0, (availH - totalH) / 2);

  items.forEach((item, index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    const cx = startX + (2 - col) * (cellW + gap);
    const cy = startY + row * (cellH + gap);
    const isPicked = isAnswer && pickSet.has(index);

    ctx.save();
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cardRadius);
    ctx.clip();
    const img = posters[index];
    if (img) {
      drawImageCoverTop(ctx, img, cx, cy, cellW, cellH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(cx, cy, cellW, cellH);
    }

    if (isAnswer && !isPicked) {
      ctx.fillStyle = 'rgba(16, 19, 24, 0.62)';
      ctx.fillRect(cx, cy, cellW, cellH);
    }

    if (config.showTitles) {
      const scrimH = Math.round(cellH * 0.44);
      const grad = ctx.createLinearGradient(0, cy + cellH - scrimH, 0, cy + cellH);
      grad.addColorStop(0, 'rgba(16, 19, 24, 0)');
      grad.addColorStop(0.55, 'rgba(16, 19, 24, 0.82)');
      grad.addColorStop(1, 'rgba(16, 19, 24, 0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx, cy + cellH - scrimH, cellW, scrimH);

      const { primary } = getDisplayTitle(item);
      ctx.font = `700 ${isSquare ? 15 : 17}px ${displayFont}`;
      ctx.fillStyle = isAnswer && !isPicked ? '#9297A2' : '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, primary, cellW - 16),
        cx + cellW / 2,
        cy + cellH - 18,
        cellW - 16
      );
    }
    ctx.restore();

    ctx.strokeStyle = isPicked ? '#34D399' : palette.borderTint;
    ctx.lineWidth = isPicked ? 4 : 1.5;
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cardRadius);
    ctx.stroke();

    if (config.showNumbers || isPicked) {
      ctx.save();
      drawRoundedRect(ctx, cx + 8, cy + 8, 32, 32, 9);
      ctx.fillStyle = isPicked ? '#10B981' : accentHex;
      ctx.fill();
      ctx.restore();

      ctx.font = `800 16px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        isPicked ? '✓' : String(index + 1),
        cx + 24,
        cy + 25
      );
    }
  });

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderThisOrThatSlide(
  config: ThisOrThatPuzzleConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 44 : isSquare ? 34 : 38}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.title || 'تحدي: هذا أو ذاك؟', width - 100),
    width / 2,
    headerBottomY + (isSquare ? 24 : 30),
    width - 100
  );

  ctx.font = `600 ${isSquare ? 20 : 23}px ${bodyFont}`;
  ctx.fillStyle = isAnswer ? '#6EE7B7' : '#F2D27A';
  fillTextCenteredExact(
    ctx,
    isAnswer
      ? 'اختياراتنا في كل جولة ✓'
      : truncateTextToWidth(ctx, config.subtitle || 'اختر أنميك المفضل في كل جولة!', width - 100),
    width / 2,
    headerBottomY + (isSquare ? 62 : 72),
    width - 100
  );

  const matchups = config.matchups.slice(0, 4);
  const allImgs = await Promise.all(
    matchups.flatMap((m) => [loadImageSmart(m.animeA.coverImage), loadImageSmart(m.animeB.coverImage)])
  );

  const topY = headerBottomY + (isSquare ? 96 : 112);
  const bottomY = resolvedStyle.showFooter ? height - 134 : height - 60;
  const padX = 56;
  const availW = width - padX * 2;
  const availH = bottomY - topY;
  const gapY = matchups.length >= 4 ? 14 : 20;
  const rowH = (availH - gapY * Math.max(0, matchups.length - 1)) / Math.max(1, matchups.length);

  matchups.forEach((m, idx) => {
    const ry = topY + idx * (rowH + gapY);
    const halfW = (availW - 76) / 2;
    const imgA = allImgs[idx * 2];
    const imgB = allImgs[idx * 2 + 1];

    const drawHalf = (
      item: AnimeItem,
      img: HTMLImageElement | null,
      hx: number,
      accent: string,
      picked: boolean,
      dimmed: boolean
    ) => {
      ctx.save();
      drawRoundedRect(ctx, hx, ry, halfW, rowH, cardRadius);
      ctx.fillStyle = picked ? 'rgba(16, 185, 129, 0.16)' : palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = picked ? '#34D399' : accent;
      ctx.lineWidth = picked ? 3 : 1.5;
      ctx.stroke();
      ctx.restore();

      const thumbH = rowH - 18;
      const thumbW = Math.round(thumbH * 0.72);
      const tx = hx + halfW - thumbW - 9;
      const ty = ry + 9;

      ctx.save();
      drawRoundedRect(ctx, tx, ty, thumbW, thumbH, 10);
      ctx.clip();
      if (img) {
        drawImageCoverTop(ctx, img, tx, ty, thumbW, thumbH, 0.16);
      } else {
        ctx.fillStyle = '#252A35';
        ctx.fillRect(tx, ty, thumbW, thumbH);
      }
      if (dimmed) {
        ctx.fillStyle = 'rgba(16, 19, 24, 0.55)';
        ctx.fillRect(tx, ty, thumbW, thumbH);
      }
      ctx.restore();

      const textRight = tx - 14;
      const textMaxW = Math.max(60, textRight - (hx + 12));
      const { primary } = getDisplayTitle(item);
      ctx.font = `700 ${isSquare ? 18 : 21}px ${displayFont}`;
      ctx.fillStyle = dimmed ? '#9297A2' : '#FFFFFF';
      const lines = wrapTextLines(ctx, primary, textMaxW, 2);
      const baseLY = ry + rowH / 2 - (lines.length === 2 ? 12 : 0);
      lines.forEach((l, li) => {
        fillTextRightExact(ctx, l, textRight, baseLY + li * 26, textMaxW);
      });
    };

    const pickA = isAnswer && m.creatorPick === 'A';
    const pickB = isAnswer && m.creatorPick === 'B';
    const dimA = isAnswer && m.creatorPick === 'B';
    const dimB = isAnswer && m.creatorPick === 'A';

    drawHalf(m.animeA, imgA, width - padX - halfW, hexToRgba(accentHex, 0.55), pickA, dimA);
    drawHalf(m.animeB, imgB, padX, hexToRgba(palette.secondaryHex, 0.55), pickB, dimB);

    const cy = ry + rowH / 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(width / 2, cy, 26, 0, Math.PI * 2);
    ctx.fillStyle = '#101318';
    ctx.fill();
    ctx.strokeStyle = '#F2D27A';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();

    ctx.font = `800 18px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = palette.badgeTextHex || '#FF8AB5';
    fillTextCenteredExact(ctx, `${idx + 1}`, width / 2, cy + 1);
  });

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderTournamentBracketSlide(
  config: TournamentBracketPuzzleConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.78)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(8, Math.min(18, resolvedStyle.cardRadius));

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 16 : 22);
  drawSlideBadge(
    ctx,
    isAnswer ? 'شجرة البطولة + البطل المتوّج 🏆' : `بطولة خروج المغلوب · ${config.size} أنمي`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 42 : isSquare ? 32 : 36}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.title || 'بطولة الأنمي الكبرى', width - 100),
    width / 2,
    badgeY + (isSquare ? 48 : 56),
    width - 100
  );

  ctx.font = `600 ${isSquare ? 18 : 20}px ${bodyFont}`;
  ctx.fillStyle = '#F2D27A';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(
      ctx,
      isAnswer
        ? `البطل: ${config.items[config.championSlot] ? getDisplayTitle(config.items[config.championSlot]).primary : ''}`
        : config.subtitle || 'من يتأهل للنهائي ويفوز باللقب؟',
      width - 100
    ),
    width / 2,
    badgeY + (isSquare ? 82 : 94),
    width - 100
  );

  const count = config.size;
  const items = config.items.slice(0, count);
  const imgs = await Promise.all(items.map((it) => loadImageSmart(it.coverImage)));

  const topY = badgeY + (isSquare ? 110 : 126);
  const bottomY = resolvedStyle.showFooter ? height - 132 : height - 56;
  const availH = Math.max(420, bottomY - topY);
  const padX = 36;
  const availW = width - padX * 2;
  const halfItems = count / 2; // 4 for 8-team, 8 for 16-team

  const centerColW = isStory ? 196 : 186;
  const seedCardW = count === 16 ? 192 : 244;
  const innerNodeW = count === 16 ? 104 : 138;
  const wingW = (availW - centerColW - 24) / 2;

  const drawMiniNode = (
    slotIdx: number | null,
    x: number,
    y: number,
    w: number,
    h: number,
    highlighted: boolean,
    withPoster: boolean
  ) => {
    const item = slotIdx !== null && slotIdx >= 0 ? items[slotIdx] : undefined;
    const img = slotIdx !== null && slotIdx >= 0 ? imgs[slotIdx] : undefined;

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, Math.min(cardRadius, 12));
    ctx.fillStyle = highlighted ? 'rgba(16, 185, 129, 0.22)' : palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = highlighted
      ? '#34D399'
      : item
        ? hexToRgba(palette.secondaryHex, 0.42)
        : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = highlighted ? 2.5 : 1.25;
    ctx.stroke();
    ctx.restore();

    if (!item || (slotIdx === null)) {
      ctx.font = `800 18px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      fillTextCenteredExact(ctx, '؟', x + w / 2, y + h / 2 + 1);
      return;
    }

    if (withPoster && h >= 44) {
      const thumbH = h - 10;
      const thumbW = Math.round(thumbH * 0.72);
      const tx = x + w - thumbW - 5;
      const ty = y + 5;
      ctx.save();
      drawRoundedRect(ctx, tx, ty, thumbW, thumbH, 6);
      ctx.clip();
      if (img) {
        drawImageCoverTop(ctx, img, tx, ty, thumbW, thumbH, 0.16);
      } else {
        ctx.fillStyle = '#242935';
        ctx.fillRect(tx, ty, thumbW, thumbH);
      }
      ctx.restore();

      const maxTW = Math.max(40, tx - x - 12);
      ctx.font = `700 ${count === 16 ? 13 : 16}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextRightExact(
        ctx,
        truncateTextToWidth(ctx, getDisplayTitle(item).primary, maxTW),
        tx - 7,
        y + h / 2 + 1,
        maxTW
      );
    } else {
      ctx.font = `700 ${count === 16 ? 12 : 14}px ${displayFont}`;
      ctx.fillStyle = highlighted ? '#A7F3D0' : '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, getDisplayTitle(item).primary, w - 12),
        x + w / 2,
        y + h / 2 + 1,
        w - 10
      );
    }
  };

  const drawConnector = (x1: number, y1: number, x2: number, y2: number, active: boolean) => {
    const midX = (x1 + x2) / 2;
    ctx.save();
    ctx.strokeStyle = active ? '#34D399' : 'rgba(212, 175, 55, 0.28)';
    ctx.lineWidth = active ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(midX, y1);
    ctx.lineTo(midX, y2);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  };

  const renderWing = (isRightWing: boolean) => {
    const slotOffset = isRightWing ? halfItems : 0;
    const r1Gap = count === 16 ? 10 : 18;
    const r1H = Math.min(count === 16 ? 78 : 118, (availH - r1Gap * (halfItems - 1)) / halfItems);
    const totalR1H = halfItems * r1H + (halfItems - 1) * r1Gap;
    const startR1Y = topY + (availH - totalR1H) / 2;

    const r1X = isRightWing ? width - padX - seedCardW : padX;
    const r1Centers: number[] = [];

    for (let i = 0; i < halfItems; i++) {
      const slot = slotOffset + i;
      const cy = startR1Y + i * (r1H + r1Gap);
      r1Centers.push(cy + r1H / 2);
      const isWinner = isAnswer && config.round1Winners.includes(slot);
      drawMiniNode(slot, r1X, cy, seedCardW, r1H, isWinner, true);
    }

    // Round 2 column (Quarterfinals for 16, Semifinals for 8)
    const r2Count = halfItems / 2; // 2 for 8-team, 4 for 16-team
    const r2Offset = isRightWing ? r2Count : 0;
    const r2H = Math.min(64, r1H * 0.9);
    const stepX = (wingW - seedCardW) / (count === 16 ? 2 : 1.05);
    const r2X = isRightWing
      ? r1X - innerNodeW - Math.max(12, stepX - innerNodeW)
      : r1X + seedCardW + Math.max(12, stepX - innerNodeW);

    const r2Centers: number[] = [];
    for (let i = 0; i < r2Count; i++) {
      const midY = (r1Centers[i * 2] + r1Centers[i * 2 + 1]) / 2;
      r2Centers.push(midY);
      const winSlot = isAnswer ? (config.round1Winners[r2Offset + i] ?? null) : null;
      const advancesR2 = isAnswer && winSlot !== null && config.round2Winners.includes(winSlot);
      drawMiniNode(winSlot, r2X, midY - r2H / 2, innerNodeW, r2H, advancesR2, false);

      const xFrom = isRightWing ? r1X : r1X + seedCardW;
      const xTo = isRightWing ? r2X + innerNodeW : r2X;
      drawConnector(xFrom, r1Centers[i * 2], xTo, midY, isAnswer && config.round1Winners[r2Offset + i] === slotOffset + i * 2);
      drawConnector(xFrom, r1Centers[i * 2 + 1], xTo, midY, isAnswer && config.round1Winners[r2Offset + i] === slotOffset + i * 2 + 1);
    }

    if (count === 16) {
      // Extra SF column for 16-team bracket
      const r3Count = 2;
      const r3Offset = isRightWing ? 2 : 0;
      const r3X = isRightWing
        ? r2X - innerNodeW - 14
        : r2X + innerNodeW + 14;
      const r3Centers: number[] = [];
      for (let i = 0; i < r3Count; i++) {
        const midY = (r2Centers[i * 2] + r2Centers[i * 2 + 1]) / 2;
        r3Centers.push(midY);
        const winSlot = isAnswer ? (config.round2Winners[r3Offset + i] ?? null) : null;
        const advancesR3 = isAnswer && winSlot !== null && config.round3Winners.includes(winSlot);
        drawMiniNode(winSlot, r3X, midY - 26, innerNodeW, 52, advancesR3, false);

        const xFrom = isRightWing ? r2X : r2X + innerNodeW;
        const xTo = isRightWing ? r3X + innerNodeW : r3X;
        drawConnector(xFrom, r2Centers[i * 2], xTo, midY, isAnswer && winSlot === config.round1Winners[r2Offset + i * 2]);
        drawConnector(xFrom, r2Centers[i * 2 + 1], xTo, midY, isAnswer && winSlot === config.round1Winners[r2Offset + i * 2 + 1]);
      }

      // Wing finalist -> center trophy
      const finalY = (r3Centers[0] + r3Centers[1]) / 2;
      const winFinalist = isAnswer ? (config.round3Winners[isRightWing ? 1 : 0] ?? null) : null;
      const edgeX = isRightWing ? r3X : r3X + innerNodeW;
      const centerX = isRightWing ? width / 2 + centerColW / 2 - 8 : width / 2 - centerColW / 2 + 8;
      drawConnector(edgeX, r3Centers[0], centerX, finalY, isAnswer && winFinalist !== null);
      drawConnector(edgeX, r3Centers[1], centerX, finalY, isAnswer && winFinalist !== null);
    } else {
      const centerY = topY + availH / 2;
      const finalistSlot = isAnswer ? (config.round2Winners[isRightWing ? 1 : 0] ?? null) : null;
      const edgeX = isRightWing ? r2X : r2X + innerNodeW;
      const centerEdge = isRightWing ? width / 2 + centerColW / 2 - 6 : width / 2 - centerColW / 2 + 6;
      drawConnector(edgeX, r2Centers[0], centerEdge, centerY, isAnswer && finalistSlot !== null && finalistSlot === config.round1Winners[r2Offset]);
      drawConnector(edgeX, r2Centers[1], centerEdge, centerY, isAnswer && finalistSlot !== null && finalistSlot === config.round1Winners[r2Offset + 1]);
    }
  };

  renderWing(false);
  renderWing(true);

  // Center Trophy / Champion Node
  const champBoxW = centerColW - 12;
  const champBoxH = isStory ? 280 : 250;
  const champX = (width - champBoxW) / 2;
  const champY = topY + (availH - champBoxH) / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = 26;
  drawRoundedRect(ctx, champX, champY, champBoxW, champBoxH, cardRadius + 4);
  ctx.fillStyle = isAnswer ? 'rgba(16, 185, 129, 0.22)' : palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = isAnswer ? '#34D399' : '#F2D27A';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  if (isAnswer && items[config.championSlot]) {
    const champ = items[config.championSlot];
    const cImg = imgs[config.championSlot];
    const pW = champBoxW - 34;
    const pH = champBoxH - 92;
    const px = champX + 17;
    const py = champY + 42;

    ctx.font = `800 17px ${displayFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(ctx, '🏆 البطل', width / 2, champY + 22);

    ctx.save();
    drawRoundedRect(ctx, px, py, pW, pH, 10);
    ctx.clip();
    if (cImg) {
      drawImageCoverTop(ctx, cImg, px, py, pW, pH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(px, py, pW, pH);
    }
    ctx.restore();

    ctx.font = `800 17px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, getDisplayTitle(champ).primary, champBoxW - 20),
      width / 2,
      champY + champBoxH - 22,
      champBoxW - 18
    );
  } else {
    ctx.font = `700 58px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    fillTextCenteredExact(ctx, '🏆', width / 2, champY + champBoxH * 0.42);
    ctx.font = `800 22px ${displayFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(ctx, 'البطل؟', width / 2, champY + champBoxH * 0.72);
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderTriviaQuizSlide(
  config: TriviaQuizPuzzleConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.75)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 18 : 26);
  const modeLabel = config.mode === 'true_false' ? 'صح أم خطأ' : 'اختيار من متعدد';
  drawSlideBadge(
    ctx,
    isAnswer ? 'الإجابة والشرح ✓' : `اختبار معلومات الأنمي · ${modeLabel}`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  const padX = 64;
  const contentW = width - padX * 2;
  let cursorY = badgeY + (isSquare ? 46 : 56);

  const showPoster = Boolean(config.anime?.coverImage) && (isAnswer || config.showPosterOnQuestion);
  const posterImg = showPoster && config.anime ? await loadImageSmart(config.anime.coverImage) : null;

  // Question Panel (with optional poster inset)
  const qBoxH = isStory ? 310 : isSquare ? 220 : 265;
  ctx.save();
  drawRoundedRect(ctx, padX, cursorY, contentW, qBoxH, cardRadius + 4);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = isAnswer ? 'rgba(52, 211, 153, 0.5)' : palette.borderTint;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  let qTextRight = padX + contentW - 28;
  let qTextMaxW = contentW - 56;

  if (posterImg) {
    const pH = qBoxH - 32;
    const pW = Math.round(pH * 0.72);
    const pX = padX + 18;
    const pY = cursorY + 16;

    ctx.save();
    drawRoundedRect(ctx, pX, pY, pW, pH, 12);
    ctx.clip();
    drawImageCoverTop(ctx, posterImg, pX, pY, pW, pH, 0.16);
    ctx.restore();

    ctx.strokeStyle = hexToRgba(palette.secondaryHex, 0.5);
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, pX, pY, pW, pH, 12);
    ctx.stroke();

    qTextMaxW = contentW - pW - 72;
    qTextRight = padX + contentW - 28;
  }

  ctx.textBaseline = 'middle';
  ctx.font = `700 20px ${displayFont}`;
  ctx.fillStyle = '#F2D27A';
  if (posterImg) {
    fillTextRightExact(
      ctx,
      `مستوى السؤال: ${config.difficultyLabel || 'متوسط'}`,
      qTextRight,
      cursorY + 34,
      qTextMaxW
    );
  } else {
    fillTextCenteredExact(
      ctx,
      `مستوى السؤال: ${config.difficultyLabel || 'متوسط'}`,
      width / 2,
      cursorY + 34,
      qTextMaxW
    );
  }

  ctx.font = `800 ${isSquare ? 28 : 34}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  const qLines = wrapTextLines(ctx, config.question, qTextMaxW, 4);
  const qStep = isSquare ? 38 : 44;
  const qStartY = cursorY + Math.max(84, (qBoxH + 24 - qLines.length * qStep) / 2);
  qLines.forEach((line, idx) => {
    if (posterImg) {
      fillTextRightExact(ctx, line, qTextRight, qStartY + idx * qStep, qTextMaxW);
    } else {
      fillTextCenteredExact(ctx, line, width / 2, qStartY + idx * qStep, qTextMaxW);
    }
  });

  cursorY += qBoxH + 26;
  const bottomLimit = resolvedStyle.showFooter ? height - 134 : height - 56;
  const expReserveH = isAnswer && config.explanation.trim() ? 136 : 0;
  const optionsAreaH = Math.max(180, bottomLimit - cursorY - expReserveH - 16);

  if (config.mode === 'true_false') {
    const opts = config.options.slice(0, 2);
    const gap = 24;
    const cardW = (contentW - gap) / 2;
    const cardH = Math.min(isStory ? 280 : 230, optionsAreaH);
    const cardY = cursorY + (optionsAreaH - cardH) / 2;

    opts.forEach((optLabel, idx) => {
      // RTL: True (0) on right, False (1) on left
      const cx = idx === 0 ? width - padX - cardW : padX;
      const isCorrect = idx === config.correctIndex;
      const isWinnerShown = isAnswer && isCorrect;
      const isDimmed = isAnswer && !isCorrect;

      const baseAccent = idx === 0 ? '#10B981' : '#F43F5E';

      ctx.save();
      drawRoundedRect(ctx, cx, cardY, cardW, cardH, cardRadius + 4);
      ctx.fillStyle = isWinnerShown
        ? 'rgba(16, 185, 129, 0.24)'
        : isDimmed
          ? 'rgba(20, 23, 30, 0.7)'
          : hexToRgba(baseAccent, 0.14);
      ctx.fill();
      ctx.strokeStyle = isWinnerShown
        ? '#34D399'
        : isDimmed
          ? 'rgba(255,255,255,0.1)'
          : hexToRgba(baseAccent, 0.65);
      ctx.lineWidth = isWinnerShown ? 4 : 2;
      ctx.stroke();
      ctx.restore();

      ctx.font = `900 ${isSquare ? 40 : 48}px ${displayFont}`;
      ctx.fillStyle = isDimmed ? '#6B7280' : isWinnerShown ? '#6EE7B7' : '#FFFFFF';
      fillTextCenteredExact(ctx, optLabel, cx + cardW / 2, cardY + cardH / 2, cardW - 36);
    });
  } else {
    const opts = config.options.slice(0, 4);
    const letters = ['A', 'B', 'C', 'D'];
    const gapY = 14;
    const rowH = Math.min(isStory ? 124 : 96, (optionsAreaH - gapY * Math.max(0, opts.length - 1)) / Math.max(1, opts.length));
    const totalH = opts.length * rowH + Math.max(0, opts.length - 1) * gapY;
    const startOY = cursorY + (optionsAreaH - totalH) / 2;

    opts.forEach((optText, idx) => {
      const oy = startOY + idx * (rowH + gapY);
      const isCorrect = idx === config.correctIndex;
      const isWinner = isAnswer && isCorrect;
      const isDimmed = isAnswer && !isCorrect;

      ctx.save();
      drawRoundedRect(ctx, padX, oy, contentW, rowH, cardRadius);
      ctx.fillStyle = isWinner
        ? 'rgba(16, 185, 129, 0.22)'
        : isDimmed
          ? 'rgba(20, 23, 30, 0.65)'
          : palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = isWinner
        ? '#34D399'
        : isDimmed
          ? 'rgba(255,255,255,0.08)'
          : palette.borderTint;
      ctx.lineWidth = isWinner ? 3 : 1.5;
      ctx.stroke();
      ctx.restore();

      // Letter badge on RTL right
      const lSize = Math.min(54, rowH - 20);
      const lX = padX + contentW - lSize - 16;
      const lY = oy + (rowH - lSize) / 2;
      ctx.save();
      drawRoundedRect(ctx, lX, lY, lSize, lSize, 12);
      ctx.fillStyle = isWinner ? '#10B981' : isDimmed ? 'rgba(255,255,255,0.08)' : accentHex;
      ctx.fill();
      ctx.restore();

      ctx.font = `800 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, letters[idx] || String(idx + 1), lX + lSize / 2, lY + lSize / 2 + 1);

      const textRight = lX - 18;
      const textMaxW = textRight - (padX + 20);
      ctx.font = `700 ${isSquare ? 22 : 25}px ${bodyFont}`;
      ctx.fillStyle = isDimmed ? '#9297A2' : '#FFFFFF';
      fillTextRightExact(
        ctx,
        truncateTextToWidth(ctx, optText, textMaxW),
        textRight,
        oy + rowH / 2 + 1,
        textMaxW
      );
    });
  }

  if (isAnswer && config.explanation.trim()) {
    const expH = 122;
    const expY = bottomLimit - expH;
    ctx.save();
    drawRoundedRect(ctx, padX, expY, contentW, expH, cardRadius);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 21px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const expLines = wrapTextLines(ctx, config.explanation, contentW - 48, 3);
    const startEY = expY + (expLines.length === 1 ? 61 : expLines.length === 2 ? 44 : 28);
    expLines.forEach((el, i) => {
      fillTextCenteredExact(ctx, el, width / 2, startEY + i * 32, contentW - 48);
    });
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

export async function renderPuzzleSlideCanvas(
  config: PuzzleRenderConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  await ensureStudioFontsLoaded();
  if (config.kind === 'poster_guess') {
    return renderPosterGuessSlide(config, role);
  }
  if (config.kind === 'clue_riddle') {
    return renderClueRiddleSlide(config, role);
  }
  if (config.kind === 'odd_one_out') {
    return renderOddOneOutSlide(config, role);
  }
  if (config.kind === 'bingo_3x3') {
    return renderBingo3x3Slide(config, role);
  }
  if (config.kind === 'tournament_bracket') {
    return renderTournamentBracketSlide(config, role);
  }
  if (config.kind === 'trivia_quiz') {
    return renderTriviaQuizSlide(config, role);
  }
  return renderThisOrThatSlide(config, role);
}

export async function renderPairedPuzzleCanvases(
  config: PuzzleRenderConfig
): Promise<PairedPuzzleRenderResult> {
  const [question, answer] = await Promise.all([
    renderPuzzleSlideCanvas(config, 'question'),
    renderPuzzleSlideCanvas(config, 'answer'),
  ]);
  return { question, answer };
}

// ===========================================================================
// 4 New Interactive Game Modes (Silhouette/Crop, Emoji Riddle, Odd One Out
// Detective Grid, Quick Trivia/Quote Quiz) — Supporting 4:5, 9:16, 1:1
// ===========================================================================

interface ExtendedPuzzleBaseConfig {
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: StudioStyleConfig;
  brand: StudioBrandOptions;
  seasonLabelAr: string;
}

export interface SilhouetteCropGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'silhouette_crop';
  anime: AnimeItem;
  mode: SilhouetteCropMode;
  intensity: number; // 20..95
  cropAnchorX: number; // 0.15..0.85
  cropAnchorY: number; // 0.15..0.85
  difficultyLabel: string;
  promptQuestion: string;
  showHintOnQuestion: boolean;
  hintText?: string;
}

export interface EmojiRiddleGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'emoji_riddle';
  anime: AnimeItem;
  emojis: string[]; // 3..5 story emojis
  hintType: EmojiHintType;
  customHint?: string;
  promptQuestion: string;
  difficultyLabel: string;
}

export interface OddOneOutGridGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'odd_one_out_grid';
  criterion: OddOneOutCriterion;
  items: [AnimeItem, AnimeItem, AnimeItem, AnimeItem];
  oddIndex: 0 | 1 | 2 | 3;
  sharedValueLabel: string;
  promptQuestion: string;
  answerReason: string;
  showTitlesOnQuestion: boolean;
}

export interface QuickTriviaGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'quick_trivia';
  quizStyle: QuickTriviaStyle;
  anime: AnimeItem | null;
  question: string;
  quoteSpeaker?: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  difficultyLabel: string;
  showPosterOnQuestion: boolean;
}

export interface RankThreeGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'rank_three';
  metric: RankThreeMetric;
  items: [AnimeItem, AnimeItem, AnimeItem];
  // Indices into `items` ordered from #1 (top) to #3
  correctOrder: [number, number, number];
  promptQuestion: string;
  answerNote: string;
  showMetricOnAnswer: boolean;
  showTitlesOnQuestion: boolean;
}

export interface BudgetSquadGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'budget_squad';
  headline: string;
  budgetTotal: number;
  tiers: [BudgetSquadTier, BudgetSquadTier, BudgetSquadTier, BudgetSquadTier, BudgetSquadTier];
  pickedSlots: Array<{ tierIndex: number; colIndex: number }>;
  synergyNote: string;
}

export interface PerkVsCurseGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'perk_vs_curse';
  anime: AnimeItem | null;
  promptTitle: string;
  perkText: string;
  curseText: string;
  pressPct: number; // 10..90
  verdictNote: string;
}

export interface HotTakeTrialGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'hot_take_trial';
  anime: AnimeItem;
  hotTake: string;
  meterScore: number; // 1..10
  defenseNote: string;
  prosecutionNote: string;
  verdictLabel: string;
}

export interface WhoAmICardsGameConfig extends ExtendedPuzzleBaseConfig {
  kind: 'who_am_i_cards';
  anime: AnimeItem;
  clues: [string, string, string, string, string];
  promptQuestion: string;
}

export type ExtendedPuzzleGameConfig =
  | SilhouetteCropGameConfig
  | EmojiRiddleGameConfig
  | OddOneOutGridGameConfig
  | QuickTriviaGameConfig
  | RankThreeGameConfig
  | BudgetSquadGameConfig
  | PerkVsCurseGameConfig
  | HotTakeTrialGameConfig
  | WhoAmICardsGameConfig;

const CRITERION_LABELS_AR: Record<OddOneOutCriterion, string> = {
  studio: 'نفس الاستوديو',
  genre: 'نفس التصنيف',
  year: 'نفس سنة الإصدار',
  custom: 'تحدي خاص',
};

function getPrimaryGenreAr(anime: AnimeItem): string {
  const first = anime.genres?.[0];
  return first ? translateGenre(first) : 'أكشن';
}

function getAnimeYearValue(anime: AnimeItem): number | null {
  return anime.startDate?.year ?? null;
}

export function resolveEmojiHintText(
  anime: AnimeItem,
  hintType: EmojiHintType,
  customHint?: string
): string {
  if (hintType === 'none') return '';
  if (hintType === 'custom') return (customHint || '').trim();
  if (hintType === 'year') {
    const yr = getAnimeYearValue(anime);
    return yr ? `تلميح السنة: صدر عام ${yr}` : 'تلميح السنة: إصدار موسمي حديث';
  }
  if (hintType === 'studio') {
    const st = anime.studios?.[0];
    return st ? `تلميح الاستوديو: من إنتاج ${st}` : 'تلميح الاستوديو: من أبرز استوديوهات اليابان';
  }
  const genresAr = (anime.genres || []).slice(0, 2).map(translateGenre);
  return genresAr.length > 0
    ? `تلميح التصنيف: ${genresAr.join(' · ')}`
    : 'تلميح التصنيف: أنمي موسمي مميز';
}

export function buildOddOneOutByCriterion(
  pool: AnimeItem[],
  criterion: OddOneOutCriterion
): {
  items: [AnimeItem, AnimeItem, AnimeItem, AnimeItem];
  oddIndex: 0 | 1 | 2 | 3;
  sharedValueLabel: string;
  promptQuestion: string;
  answerReason: string;
} | null {
  if (pool.length < 4) return null;

  const extractKeys = (item: AnimeItem): string[] => {
    if (criterion === 'studio') {
      return (item.studios || []).map((s) => s.trim()).filter(Boolean);
    }
    if (criterion === 'year') {
      const yr = getAnimeYearValue(item);
      return yr ? [String(yr)] : [];
    }
    return (item.genres || []).map((g) => g.trim()).filter(Boolean);
  };

  const buckets = new Map<string, AnimeItem[]>();
  for (const anime of pool) {
    for (const key of extractKeys(anime)) {
      const arr = buckets.get(key) ?? [];
      if (!arr.some((x) => x.id === anime.id)) {
        arr.push(anime);
        buckets.set(key, arr);
      }
    }
  }

  const eligible = Array.from(buckets.entries()).filter(([, list]) => list.length >= 3);

  let matching3: AnimeItem[] = [];
  let oddCandidate: AnimeItem | undefined;
  let sharedKey = '';

  if (eligible.length > 0) {
    const shuffledGroups = [...eligible].sort(() => Math.random() - 0.5);
    for (const [key, list] of shuffledGroups) {
      const outsiders = pool.filter((item) => !extractKeys(item).includes(key));
      if (outsiders.length > 0) {
        sharedKey = key;
        matching3 = [...list].sort(() => Math.random() - 0.5).slice(0, 3);
        oddCandidate = outsiders[Math.floor(Math.random() * outsiders.length)];
        break;
      }
    }
  }

  if (matching3.length < 3 || !oddCandidate) {
    const fallback = [...pool].sort(() => Math.random() - 0.5).slice(0, 4);
    matching3 = fallback.slice(0, 3);
    oddCandidate = fallback[3];
    sharedKey = criterion === 'studio' ? 'مجموعة الاستوديو' : criterion === 'year' ? 'نفس السنة' : 'مجموعة التصنيف';
  }

  const sharedLabel = criterion === 'genre' ? translateGenre(sharedKey) : sharedKey;
  const oddIndex = Math.floor(Math.random() * 4) as 0 | 1 | 2 | 3;
  const combined: AnimeItem[] = [];
  let matchCursor = 0;
  for (let i = 0; i < 4; i++) {
    if (i === oddIndex) {
      combined.push(oddCandidate);
    } else {
      combined.push(matching3[matchCursor++]);
    }
  }

  const oddTitle = getDisplayTitle(oddCandidate).primary;
  const oddValueRaw = extractKeys(oddCandidate)[0];
  const oddValueLabel = oddValueRaw
    ? criterion === 'genre'
      ? translateGenre(oddValueRaw)
      : oddValueRaw
    : 'مختلف';

  const promptQuestion =
    criterion === 'studio'
      ? 'اكتشف الدخيل! أي أنمي من استوديو مختلف؟'
      : criterion === 'year'
        ? 'اكتشف الدخيل! أي أنمي صدر في سنة مختلفة؟'
        : 'اكتشف الدخيل! أي أنمي ينتمي لتصنيف مختلف؟';

  const answerReason =
    criterion === 'studio'
      ? `الدخيل هو "${oddTitle}" (استوديو ${oddValueLabel})، بينما الثلاثة الآخرون من إنتاج ${sharedLabel}.`
      : criterion === 'year'
        ? `الدخيل هو "${oddTitle}" (إصدار ${oddValueLabel})، بينما الثلاثة الآخرون صدروا عام ${sharedLabel}.`
        : `الدخيل هو "${oddTitle}" (تصنيف ${oddValueLabel})، بينما الثلاثة الآخرون يشتركون في تصنيف ${sharedLabel}.`;

  return {
    items: combined as [AnimeItem, AnimeItem, AnimeItem, AnimeItem],
    oddIndex,
    sharedValueLabel: sharedLabel,
    promptQuestion,
    answerReason,
  };
}

export function buildQuickTriviaQuestion(
  anime: AnimeItem,
  quizStyle: QuickTriviaStyle,
  pool: AnimeItem[]
): {
  question: string;
  quoteSpeaker: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
} {
  const titleAr = getDisplayTitle(anime).primary;
  const distractorPool = pool.filter((x) => x.id !== anime.id);

  const pickDistinctTitles = (count: number): string[] => {
    const out: string[] = [];
    const seen = new Set<string>([titleAr]);
    const shuffled = [...distractorPool].sort(() => Math.random() - 0.5);
    for (const candidate of shuffled) {
      const t = getDisplayTitle(candidate).primary;
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
      if (out.length >= count) break;
    }
    const fallbacks = ['Attack on Titan', 'Jujutsu Kaisen', 'Frieren', 'Vinland Saga'];
    for (const f of fallbacks) {
      if (out.length >= count) break;
      if (!seen.has(f)) {
        seen.add(f);
        out.push(f);
      }
    }
    return out;
  };

  const shuffleWithAnswer = (
    correct: string,
    wrongs: string[]
  ): { options: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3 } => {
    const raw = [correct, ...wrongs.slice(0, 3)].slice(0, 4);
    while (raw.length < 4) raw.push('غير متاح');
    const correctIdx = Math.floor(Math.random() * 4) as 0 | 1 | 2 | 3;
    const shuffledWrongs = raw.slice(1).sort(() => Math.random() - 0.5);
    const placed: string[] = [];
    let wCursor = 0;
    for (let i = 0; i < 4; i++) {
      if (i === correctIdx) placed.push(correct);
      else placed.push(shuffledWrongs[wCursor++]);
    }
    return { options: placed as [string, string, string, string], correctIndex: correctIdx };
  };

  if (quizStyle === 'quote') {
    const snippetSource = (anime.arabicSynopsis || anime.description || '').trim();
    const firstSentence = snippetSource
      ? snippetSource
          .replace(new RegExp(titleAr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '...')
          .slice(0, 125)
          .trim()
      : '';
    const quoteText = firstSentence
      ? `"${firstSentence}${snippetSource.length > 125 ? '...' : ''}"`
      : `"قصة مشوّقة من تصنيف ${getPrimaryGenreAr(anime)} خطفت أنظار محبي الأنمي!"`;
    const wrongs = pickDistinctTitles(3);
    const { options, correctIndex } = shuffleWithAnswer(titleAr, wrongs);
    return {
      question: quoteText,
      quoteSpeaker: `تلميح: ${getPrimaryGenreAr(anime)}${getAnimeYearValue(anime) ? ` · ${getAnimeYearValue(anime)}` : ''}`,
      options,
      correctIndex,
      explanation: `هذه المعلومة/اللقطة تعود إلى أنمي "${titleAr}"${anime.studios?.[0] ? ` من إنتاج ${anime.studios[0]}` : ''}.`,
    };
  }

  if (quizStyle === 'true_false') {
    const studio = anime.studios?.[0]?.trim();
    if (studio) {
      const altStudios = ['MAPPA', 'Ufotable', 'Madhouse', 'Bones', 'Wit Studio', 'Kyoto Animation'].filter(
        (s) => s.toLowerCase() !== studio.toLowerCase()
      );
      const makeFalse = Math.random() > 0.5 && altStudios.length > 0;
      const shownStudio = makeFalse ? altStudios[Math.floor(Math.random() * altStudios.length)] : studio;
      return {
        question: `تم إنتاج أنمي "${titleAr}" بواسطة استوديو ${shownStudio}.`,
        quoteSpeaker: '',
        options: ['صح ✓', 'خطأ ✕', '', ''],
        correctIndex: makeFalse ? 1 : 0,
        explanation: makeFalse
          ? `المعلومة خاطئة — الاستوديو الفعلي هو ${studio}.`
          : `إجابة صحيحة! استوديو ${studio} هو المنتج الرئيسي لـ "${titleAr}".`,
      };
    }
    if (anime.episodes && anime.episodes > 0) {
      const makeFalse = Math.random() > 0.5;
      const shownEps = makeFalse ? anime.episodes + 12 : anime.episodes;
      return {
        question: `عدد حلقات أنمي "${titleAr}" المعلن هو ${shownEps} حلقة.`,
        quoteSpeaker: '',
        options: ['صح ✓', 'خطأ ✕', '', ''],
        correctIndex: makeFalse ? 1 : 0,
        explanation: makeFalse
          ? `المعلومة خاطئة — العدد الفعلي هو ${anime.episodes} حلقة.`
          : `صحيح! عدد الحلقات هو ${anime.episodes} حلقة.`,
      };
    }
    const isSequel = anime.category === 'sequel' || anime.category === 'new_season';
    return {
      question: `يُعد أنمي "${titleAr}" عملاً جديداً كلياً وليس موسماً مكملاً لسلسلة سابقة.`,
      quoteSpeaker: '',
      options: ['صح ✓', 'خطأ ✕', '', ''],
      correctIndex: isSequel ? 1 : 0,
      explanation: isSequel
        ? `خطأ — هذا العمل موسم مكمل أو جزء تابع لسلسلة سابقة.`
        : `صحيح — يُصنف "${titleAr}" كعمل أصلي/جديد.`,
    };
  }

  // Trivia mode: ask about studio, year, or genre based on available real metadata
  const studio = anime.studios?.[0];
  if (studio) {
    const wrongStudios: string[] = [];
    const seen = new Set<string>([studio]);
    for (const d of [...distractorPool].sort(() => Math.random() - 0.5)) {
      const s = d.studios?.[0];
      if (s && !seen.has(s)) {
        seen.add(s);
        wrongStudios.push(s);
      }
      if (wrongStudios.length >= 3) break;
    }
    const studioFallbacks = ['MAPPA', 'Ufotable', 'Madhouse', 'Bones', 'Wit Studio'];
    for (const sf of studioFallbacks) {
      if (wrongStudios.length >= 3) break;
      if (!seen.has(sf)) {
        seen.add(sf);
        wrongStudios.push(sf);
      }
    }
    const { options, correctIndex } = shuffleWithAnswer(studio, wrongStudios);
    return {
      question: `ما الاستوديو الذي أنتج أنمي "${titleAr}"؟`,
      quoteSpeaker: '',
      options,
      correctIndex,
      explanation: `تم إنتاج أنمي "${titleAr}" بواسطة استوديو ${studio}.`,
    };
  }

  const yr = getAnimeYearValue(anime) ?? 2025;
  const wrongYears = [String(yr - 1), String(yr - 2), String(yr + 1)];
  const { options, correctIndex } = shuffleWithAnswer(String(yr), wrongYears);
  return {
    question: `في أي عام صدر أنمي "${titleAr}"؟`,
    quoteSpeaker: '',
    options,
    correctIndex,
    explanation: `صدر أنمي "${titleAr}" في عام ${yr}.`,
  };
}

function drawReticleOverlay(
  ctx: CanvasRenderingContext2D,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  accentHex: string
): void {
  const cx = boxX + boxW / 2;
  const cy = boxY + boxH / 2;
  const r = Math.min(boxW, boxH) * 0.24;

  ctx.save();
  ctx.strokeStyle = hexToRgba(accentHex, 0.88);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.62)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.arc(cx, cy, r + 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Crosshair ticks
  const tickLen = 22;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - r - tickLen, cy);
  ctx.lineTo(cx - r + 8, cy);
  ctx.moveTo(cx + r - 8, cy);
  ctx.lineTo(cx + r + tickLen, cy);
  ctx.moveTo(cx, cy - r - tickLen);
  ctx.lineTo(cx, cy - r + 8);
  ctx.moveTo(cx, cy + r - 8);
  ctx.lineTo(cx, cy + r + tickLen);
  ctx.stroke();
  ctx.restore();
}

function drawCornerTicks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  len: number,
  color: string,
  lineWidth = 4
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'square';
  ctx.beginPath();
  // Top-left
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  // Top-right
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  // Bottom-left
  ctx.moveTo(x, y + h - len);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x + len, y + h);
  // Bottom-right
  ctx.moveTo(x + w - len, y + h);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w, y + h - len);
  ctx.stroke();
  ctx.restore();
}

async function renderSilhouetteCropSlide(
  config: SilhouetteCropGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(8, resolvedStyle.cardRadius + 2);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const modeLabelAr =
    config.mode === 'silhouette'
      ? 'تحدي الظل الغامض'
      : config.mode === 'crop_zoom'
        ? 'تحدي القص المكبّر (Zoom)'
        : 'تحدي الضبابية والظل';

  const badgeY = headerBottomY + (isSquare ? 18 : 26);
  drawSlideBadge(
    ctx,
    isAnswer ? 'الإجابة الصحيحة ✓' : `${modeLabelAr} · ${config.difficultyLabel || 'متوسط'}`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 44 : isSquare ? 34 : 40}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  const heading = isAnswer
    ? getDisplayTitle(config.anime).primary
    : config.promptQuestion || 'هل تعرف اسم هذا الأنمي؟';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, heading, width - 96),
    width / 2,
    badgeY + (isSquare ? 54 : 64),
    width - 96
  );

  const posterImg = await loadImageSmart(config.anime.coverImage);
  const bottomLimit = resolvedStyle.showFooter ? height - 134 : height - 56;
  const frameTop = badgeY + (isSquare ? 96 : 114);
  const infoReserve = isAnswer ? 116 : config.showHintOnQuestion ? 98 : 76;
  const boxH = Math.max(300, Math.min(isStory ? 960 : isSquare ? 520 : 720, bottomLimit - frameTop - infoReserve));
  const boxW = Math.min(width - 112, Math.round(boxH * 0.78));
  const boxX = (width - boxW) / 2;
  const boxY = frameTop;

  // Dramatic drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.72)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, cardRadius);
  ctx.fillStyle = '#0F1218';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, cardRadius);
  ctx.clip();
  if (posterImg) {
    if (isAnswer) {
      drawImageCoverTop(ctx, posterImg, boxX, boxY, boxW, boxH, 0.16);
    } else if (config.mode === 'silhouette') {
      drawSilhouettePoster(ctx, posterImg, boxX, boxY, boxW, boxH, config.intensity);
    } else if (config.mode === 'crop_zoom') {
      // Stronger macro zoom for dedicated game mode
      const boostedIntensity = Math.min(100, config.intensity + 18);
      drawZoomCroppedPoster(
        ctx,
        posterImg,
        boxX,
        boxY,
        boxW,
        boxH,
        boostedIntensity,
        config.cropAnchorX,
        config.cropAnchorY
      );
      // Slight contrast vignette
      const vGrad = ctx.createRadialGradient(
        boxX + boxW / 2,
        boxY + boxH / 2,
        Math.min(boxW, boxH) * 0.22,
        boxX + boxW / 2,
        boxY + boxH / 2,
        Math.max(boxW, boxH) * 0.72
      );
      vGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vGrad.addColorStop(1, 'rgba(10,12,18,0.62)');
      ctx.fillStyle = vGrad;
      ctx.fillRect(boxX, boxY, boxW, boxH);
    } else {
      drawBlurredPoster(ctx, posterImg, boxX, boxY, boxW, boxH, config.intensity);
      ctx.fillStyle = 'rgba(10, 12, 18, 0.34)';
      ctx.fillRect(boxX, boxY, boxW, boxH);
    }
  } else {
    ctx.fillStyle = '#1E222B';
    ctx.fillRect(boxX, boxY, boxW, boxH);
  }
  ctx.restore();

  ctx.strokeStyle = isAnswer ? '#34D399' : hexToRgba(accentHex, 0.65);
  ctx.lineWidth = isAnswer ? 4 : 2;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, cardRadius);
  ctx.stroke();

  if (!isAnswer) {
    drawCornerTicks(ctx, boxX - 8, boxY - 8, boxW + 16, boxH + 16, 28, accentHex, 4);
    if (config.mode === 'crop_zoom') {
      drawReticleOverlay(ctx, boxX, boxY, boxW, boxH, accentHex);
    } else {
      // Mystery stamp at bottom corner
      ctx.save();
      ctx.beginPath();
      ctx.arc(boxX + boxW / 2, boxY + boxH / 2, 46, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(12, 15, 22, 0.82)';
      ctx.fill();
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();

      ctx.font = `900 50px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, '؟', boxX + boxW / 2, boxY + boxH / 2 + 2);
    }

    if (config.mode === 'crop_zoom') {
      const zoomTag = `${(2.0 + (Math.min(100, config.intensity + 18) / 100) * 2.6).toFixed(1)}× ZOOM`;
      ctx.save();
      drawRoundedRect(ctx, boxX + 18, boxY + 18, 128, 36, 8);
      ctx.fillStyle = 'rgba(10, 12, 18, 0.82)';
      ctx.fill();
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      ctx.font = `800 16px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, isolateLtr(zoomTag), boxX + 82, boxY + 37);
    }
  }

  const lowerY = boxY + boxH + 34;
  if (isAnswer) {
    const english = config.anime.title.english || config.anime.title.romaji;
    if (english) {
      ctx.font = `700 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(
        ctx,
        isolateLtr(truncateTextToWidth(ctx, english, width - 120)),
        width / 2,
        lowerY + 8,
        width - 120
      );
    }
    ctx.font = `600 22px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, `${getAnimeMetaSummary(config.anime)}  ·  ${config.seasonLabelAr}`, width - 110),
      width / 2,
      lowerY + 48,
      width - 110
    );
  } else if (config.showHintOnQuestion) {
    const hintStr =
      (config.hintText || '').trim() ||
      `تلميح: ${getPrimaryGenreAr(config.anime)}${config.anime.studios?.[0] ? ` · ${config.anime.studios[0]}` : ''}`;
    ctx.save();
    drawRoundedRect(ctx, 72, lowerY - 6, width - 144, 62, 12);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.borderTint;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 ${isSquare ? 20 : 22}px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(ctx, truncateTextToWidth(ctx, hintStr, width - 180), width / 2, lowerY + 25, width - 180);
  } else {
    ctx.font = `700 23px ${displayFont}`;
    ctx.fillStyle = palette.badgeTextHex || '#FF8AB5';
    fillTextCenteredExact(ctx, 'اكتب تخمينك في التعليقات قبل أن تمرّر للشريحة التالية!', width / 2, lowerY + 22, width - 110);
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderEmojiRiddleSlide(
  config: EmojiRiddleGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius + 4);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 18 : 26);
  drawSlideBadge(
    ctx,
    isAnswer ? 'الحل الصحيح ✓' : `خمن من الإيموجي · ${config.difficultyLabel || 'متوسط'}`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  const emojis = config.emojis.filter(Boolean).slice(0, 5);
  const displayEmojis = emojis.length >= 3 ? emojis : [...emojis, '⚔️', '🔥', '📺'].slice(0, 3);
  const padX = 68;
  const contentW = width - padX * 2;

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 46 : isSquare ? 34 : 42}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    isAnswer
      ? truncateTextToWidth(ctx, getDisplayTitle(config.anime).primary, width - 96)
      : truncateTextToWidth(ctx, config.promptQuestion || 'ما هو الأنمي الذي تصفه هذه الإيموجي؟', width - 96),
    width / 2,
    badgeY + (isSquare ? 56 : 68),
    width - 96
  );

  let cursorY = badgeY + (isSquare ? 104 : 124);
  const bottomLimit = resolvedStyle.showFooter ? height - 134 : height - 56;

  if (isAnswer) {
    const posterImg = await loadImageSmart(config.anime.coverImage);
    const posterH = isStory ? 740 : isSquare ? 430 : 580;
    const posterW = Math.round(posterH * 0.71);
    const px = (width - posterW) / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.68)';
    ctx.shadowBlur = 32;
    drawRoundedRect(ctx, px, cursorY, posterW, posterH, cardRadius);
    ctx.fillStyle = '#14171F';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, px, cursorY, posterW, posterH, cardRadius);
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, px, cursorY, posterW, posterH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(px, cursorY, posterW, posterH);
    }
    ctx.restore();

    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 4;
    drawRoundedRect(ctx, px, cursorY, posterW, posterH, cardRadius);
    ctx.stroke();

    cursorY += posterH + 34;

    // Emoji recap line
    ctx.font = `700 ${isSquare ? 40 : 48}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    fillTextCenteredExact(ctx, displayEmojis.join('  '), width / 2, cursorY + 12, contentW);
    cursorY += 54;

    const english = config.anime.title.english || config.anime.title.romaji;
    if (english) {
      ctx.font = `700 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(ctx, isolateLtr(truncateTextToWidth(ctx, english, contentW)), width / 2, cursorY, contentW);
      cursorY += 34;
    }

    ctx.font = `600 22px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, getAnimeMetaSummary(config.anime), contentW),
      width / 2,
      cursorY + 6,
      contentW
    );
  } else {
    // Giant individual emoji pedestal tiles
    const availH = bottomLimit - cursorY;
    const hintText = resolveEmojiHintText(config.anime, config.hintType, config.customHint);
    const tileCount = displayEmojis.length;
    const gap = tileCount >= 5 ? 16 : 22;
    const plusReserve = 0;
    const tileW = Math.min(isStory ? 182 : 172, Math.floor((contentW - gap * (tileCount - 1) - plusReserve) / tileCount));
    const tileH = Math.round(tileW * 1.18);
    const totalW = tileCount * tileW + (tileCount - 1) * gap;
    const startX = (width - totalW) / 2;
    const centerBlockH = tileH + (hintText ? 165 : 95);
    const tileY = cursorY + Math.max(24, (availH - centerBlockH) / 2);

    // Subtle accent band behind pedestals
    ctx.save();
    ctx.fillStyle = hexToRgba(accentHex, 0.08);
    ctx.fillRect(0, tileY + tileH * 0.2, width, tileH * 0.6);
    ctx.restore();

    displayEmojis.forEach((em, idx) => {
      const tx = startX + idx * (tileW + gap);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.52)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      drawRoundedRect(ctx, tx, tileY, tileW, tileH, Math.max(14, cardRadius));
      ctx.fillStyle = palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = idx % 2 === 0 ? hexToRgba(accentHex, 0.68) : hexToRgba(palette.secondaryHex, 0.58);
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();

      // Index numeral at top
      ctx.font = `800 16px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      fillTextCenteredExact(ctx, `0${idx + 1}`, tx + tileW / 2, tileY + 24);

      const emojiSize = tileCount >= 5 ? (isSquare ? 68 : 78) : isSquare ? 82 : 94;
      ctx.font = `700 ${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      fillTextCenteredExact(ctx, em, tx + tileW / 2, tileY + tileH / 2 + 10, tileW - 14);
    });

    let infoY = tileY + tileH + 56;
    if (hintText) {
      ctx.save();
      drawRoundedRect(ctx, padX + 20, infoY, contentW - 40, 82, cardRadius);
      ctx.fillStyle = hexToRgba(palette.secondaryHex, 0.12);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(palette.secondaryHex, 0.55);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      ctx.font = `800 ${isSquare ? 22 : 25}px ${displayFont}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, hintText, contentW - 90),
        width / 2,
        infoY + 42,
        contentW - 90
      );
      infoY += 116;
    }

    ctx.font = `700 ${isSquare ? 22 : 26}px ${displayFont}`;
    ctx.fillStyle = palette.badgeTextHex || '#FF8AB5';
    fillTextCenteredExact(
      ctx,
      'كم ثانية احتجت لتخمين الأنمي؟ اكتب اسمك في التعليقات!',
      width / 2,
      Math.min(bottomLimit - 28, infoY + 20),
      contentW
    );
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderOddOneOutGridSlide(
  config: OddOneOutGridGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 16 : 24);
  const critLabel = CRITERION_LABELS_AR[config.criterion];
  drawSlideBadge(
    ctx,
    isAnswer ? `الدخيل هو رقم ${config.oddIndex + 1} ✓` : `اكتشف الدخيل · ${critLabel}`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 42 : isSquare ? 31 : 36}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(ctx, config.promptQuestion || 'اكتشف الأنمي الدخيل بين الأربعة!', width - 88),
    width / 2,
    badgeY + (isSquare ? 50 : 60),
    width - 88
  );

  if (!isAnswer && config.sharedValueLabel) {
    ctx.font = `700 ${isSquare ? 19 : 21}px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, `3 أعمال تشترك في: ${critLabel}`, width - 100),
      width / 2,
      badgeY + (isSquare ? 86 : 98),
      width - 100
    );
  }

  const posters = await Promise.all(config.items.map((item) => loadImageSmart(item.coverImage)));

  const gridTop = badgeY + (isSquare ? 112 : 132);
  const bottomLimit = resolvedStyle.showFooter ? height - 134 : height - 56;
  const gridBottom = isAnswer ? bottomLimit - 122 : bottomLimit;
  const padX = 68;
  const gap = 22;
  const availW = width - padX * 2;
  const availH = Math.max(240, gridBottom - gridTop);

  const maxCellW = (availW - gap) / 2;
  const maxCellH = (availH - gap) / 2;
  const ratio = 0.72;
  let cellW = maxCellW;
  let cellH = cellW / ratio;
  if (cellH > maxCellH) {
    cellH = maxCellH;
    cellW = cellH * ratio;
  }

  const totalW = cellW * 2 + gap;
  const totalH = cellH * 2 + gap;
  const startX = (width - totalW) / 2;
  const startY = gridTop + Math.max(0, (availH - totalH) / 2);

  config.items.forEach((item, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    // RTL reading order: 1 top-right, 2 top-left, 3 bottom-right, 4 bottom-left
    const cx = startX + (1 - col) * (cellW + gap);
    const cy = startY + row * (cellH + gap);
    const isOdd = index === config.oddIndex;

    ctx.save();
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cardRadius);
    ctx.clip();
    const img = posters[index];
    if (img) {
      drawImageCoverTop(ctx, img, cx, cy, cellW, cellH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(cx, cy, cellW, cellH);
    }

    if (isAnswer && !isOdd) {
      ctx.fillStyle = 'rgba(12, 15, 22, 0.66)';
      ctx.fillRect(cx, cy, cellW, cellH);
    }

    if (config.showTitlesOnQuestion || isAnswer) {
      const scrimH = Math.round(cellH * 0.44);
      const grad = ctx.createLinearGradient(0, cy + cellH - scrimH, 0, cy + cellH);
      grad.addColorStop(0, 'rgba(16, 19, 24, 0)');
      grad.addColorStop(0.55, 'rgba(16, 19, 24, 0.86)');
      grad.addColorStop(1, 'rgba(16, 19, 24, 0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx, cy + cellH - scrimH, cellW, scrimH);

      const { primary } = getDisplayTitle(item);
      ctx.font = `800 ${isSquare ? 18 : 21}px ${displayFont}`;
      ctx.fillStyle = isAnswer && !isOdd ? '#A6ACB8' : '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, primary, cellW - 22),
        cx + cellW / 2,
        cy + cellH - 26,
        cellW - 22
      );
    }
    ctx.restore();

    ctx.strokeStyle = isAnswer
      ? isOdd
        ? '#34D399'
        : 'rgba(255,255,255,0.16)'
      : hexToRgba(palette.secondaryHex, 0.55);
    ctx.lineWidth = isAnswer && isOdd ? 5 : 2;
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cardRadius);
    ctx.stroke();

    // Number badge top-right of each tile
    const badgeSize = 44;
    ctx.save();
    drawRoundedRect(ctx, cx + cellW - badgeSize - 12, cy + 12, badgeSize, badgeSize, 12);
    ctx.fillStyle = isAnswer && isOdd ? '#10B981' : isAnswer ? 'rgba(16,19,24,0.8)' : accentHex;
    ctx.fill();
    ctx.restore();

    ctx.font = `900 22px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(ctx, String(index + 1), cx + cellW - badgeSize / 2 - 12, cy + 34);

    if (isAnswer && isOdd) {
      drawSlideBadge(ctx, 'الدخيل! ✓', cx + (cellW - badgeSize) / 2, cy + 34, true, accentHex, displayFont);
    } else if (isAnswer && !isOdd && config.sharedValueLabel) {
      ctx.save();
      drawRoundedRect(ctx, cx + 12, cy + 12, Math.min(cellW - 76, 170), 34, 8);
      ctx.fillStyle = 'rgba(16, 19, 24, 0.82)';
      ctx.fill();
      ctx.restore();
      ctx.font = `700 14px ${bodyFont}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, config.sharedValueLabel, Math.min(cellW - 88, 156)),
        cx + 12 + Math.min(cellW - 76, 170) / 2,
        cy + 30,
        Math.min(cellW - 88, 156)
      );
    }
  });

  if (isAnswer) {
    const expH = 104;
    const expY = bottomLimit - expH;
    ctx.save();
    drawRoundedRect(ctx, 64, expY, width - 128, expH, cardRadius);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.58)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 ${isSquare ? 19 : 21}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const reasonLines = wrapTextLines(ctx, config.answerReason, width - 168, 2);
    const startRY = expY + (reasonLines.length === 2 ? 36 : 52);
    reasonLines.forEach((line, idx) => {
      fillTextCenteredExact(ctx, line, width / 2, startRY + idx * 32, width - 168);
    });
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

async function renderQuickTriviaSlide(
  config: QuickTriviaGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const isQuote = config.quizStyle === 'quote';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const isTrueFalse = config.quizStyle === 'true_false';
  const badgeY = headerBottomY + (isSquare ? 18 : 26);
  drawSlideBadge(
    ctx,
    isAnswer
      ? 'الإجابة الصحيحة ✓'
      : isQuote
        ? 'كويز اقتباس وقصة · A / B / C / D'
        : isTrueFalse
          ? `صح أم خطأ ✓✕ · ${config.difficultyLabel || 'متوسط'}`
          : `تحدي سريع · ${config.difficultyLabel || 'متوسط'}`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  const padX = 64;
  const contentW = width - padX * 2;
  let cursorY = badgeY + (isSquare ? 48 : 58);

  const showPoster = Boolean(config.anime?.coverImage) && (isAnswer || config.showPosterOnQuestion);
  const posterImg = showPoster && config.anime ? await loadImageSmart(config.anime.coverImage) : null;

  // Question / Quote Hero Card
  const qBoxH = isStory ? 350 : isSquare ? 245 : 300;
  ctx.save();
  drawRoundedRect(ctx, padX, cursorY, contentW, qBoxH, cardRadius + 4);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = isAnswer ? '#34D399' : hexToRgba(accentHex, 0.6);
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  // Accent top bar inside hero box
  ctx.save();
  drawRoundedRect(ctx, padX + 24, cursorY + 18, 92, 6, 3);
  ctx.fillStyle = isAnswer ? '#34D399' : accentHex;
  ctx.fill();
  ctx.restore();

  let qMaxW = contentW - 60;
  let qCenterX = width / 2;
  let qRightX = padX + contentW - 30;

  if (posterImg) {
    const pH = qBoxH - 42;
    const pW = Math.round(pH * 0.72);
    const pX = padX + 20;
    const pY = cursorY + 21;
    ctx.save();
    drawRoundedRect(ctx, pX, pY, pW, pH, 12);
    ctx.clip();
    drawImageCoverTop(ctx, posterImg, pX, pY, pW, pH, 0.16);
    ctx.restore();
    ctx.strokeStyle = isAnswer ? '#34D399' : hexToRgba(palette.secondaryHex, 0.55);
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, pX, pY, pW, pH, 12);
    ctx.stroke();

    qMaxW = contentW - pW - 76;
    qRightX = padX + contentW - 30;
    qCenterX = pX + pW + (padX + contentW - (pX + pW)) / 2;
  }

  if (isQuote) {
    ctx.font = `900 72px Georgia, serif`;
    ctx.fillStyle = hexToRgba(accentHex, 0.45);
    if (posterImg) {
      fillTextRightExact(ctx, '“', qRightX, cursorY + 52, 60);
    } else {
      fillTextCenteredExact(ctx, '“', width / 2, cursorY + 46);
    }
  }

  const qFontSize = isQuote ? (isSquare ? 24 : 28) : isSquare ? 28 : 34;
  ctx.font = `800 ${qFontSize}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  const qLines = wrapTextLines(ctx, config.question, qMaxW, isQuote ? 4 : 3);
  const qStep = qFontSize + 10;
  const qStartY = cursorY + Math.max(isQuote ? 92 : 76, (qBoxH - qLines.length * qStep) / 2 + 18);
  qLines.forEach((line, idx) => {
    if (posterImg) {
      fillTextRightExact(ctx, line, qRightX, qStartY + idx * qStep, qMaxW);
    } else {
      fillTextCenteredExact(ctx, line, qCenterX, qStartY + idx * qStep, qMaxW);
    }
  });

  if (config.quoteSpeaker?.trim()) {
    ctx.font = `600 18px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    if (posterImg) {
      fillTextRightExact(ctx, truncateTextToWidth(ctx, config.quoteSpeaker, qMaxW), qRightX, cursorY + qBoxH - 26, qMaxW);
    } else {
      fillTextCenteredExact(ctx, truncateTextToWidth(ctx, config.quoteSpeaker, qMaxW), width / 2, cursorY + qBoxH - 26, qMaxW);
    }
  }

  cursorY += qBoxH + 26;
  const bottomLimit = resolvedStyle.showFooter ? height - 134 : height - 56;
  const expReserveH = isAnswer && config.explanation.trim() ? 120 : 0;
  const optionsAreaH = Math.max(220, bottomLimit - cursorY - expReserveH - 12);

  // 2 giant cards if true_false; otherwise 2x2 Grid / 4 stacked cards
  const letters: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  const useGrid = !isStory && contentW >= 820;

  if (isTrueFalse) {
    const tfOpts = [config.options[0] || 'صح ✓', config.options[1] || 'خطأ ✕'];
    const tfSymbols = ['✓', '✕'];
    const tfAccents = ['#10B981', '#F43F5E'];
    const gapX = 24;
    const cardW = (contentW - gapX) / 2;
    const cardH = Math.min(isStory ? 340 : 270, optionsAreaH - 16);
    const cardY = cursorY + (optionsAreaH - cardH) / 2;

    tfOpts.forEach((optText, idx) => {
      // RTL: True (idx 0) on right, False (idx 1) on left
      const ox = padX + (1 - idx) * (cardW + gapX);
      const isWinner = isAnswer && idx === config.correctIndex;
      const isDimmed = isAnswer && idx !== config.correctIndex;
      const baseColor = tfAccents[idx];

      ctx.save();
      drawRoundedRect(ctx, ox, cardY, cardW, cardH, cardRadius + 6);
      ctx.fillStyle = isWinner
        ? 'rgba(16, 185, 129, 0.28)'
        : isDimmed
          ? 'rgba(16, 19, 24, 0.62)'
          : hexToRgba(baseColor, 0.14);
      ctx.fill();
      ctx.strokeStyle = isWinner ? '#34D399' : isDimmed ? 'rgba(255,255,255,0.08)' : hexToRgba(baseColor, 0.68);
      ctx.lineWidth = isWinner ? 4.5 : 2.25;
      ctx.stroke();
      ctx.restore();

      const cRadius = isSquare ? 36 : 44;
      const cx = ox + cardW / 2;
      const cy = cardY + cardH * 0.37;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, cRadius, 0, Math.PI * 2);
      ctx.fillStyle = isDimmed ? 'rgba(255,255,255,0.08)' : baseColor;
      ctx.fill();
      ctx.restore();

      ctx.font = `900 ${isSquare ? 40 : 48}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, tfSymbols[idx], cx, cy + 2);

      ctx.font = `900 ${isSquare ? 30 : 34}px ${displayFont}`;
      ctx.fillStyle = isDimmed ? '#8C929F' : '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, optText, cardW - 40),
        cx,
        cardY + cardH * 0.74,
        cardW - 40
      );
    });
  } else if (useGrid) {
    const gapX = 18;
    const gapY = 18;
    const cardW = (contentW - gapX) / 2;
    const cardH = Math.min(138, (optionsAreaH - gapY) / 2);
    const totalGridH = cardH * 2 + gapY;
    const startGY = cursorY + (optionsAreaH - totalGridH) / 2;

    config.options.forEach((optText, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      // RTL: A top-right, B top-left, C bottom-right, D bottom-left
      const ox = padX + (1 - col) * (cardW + gapX);
      const oy = startGY + row * (cardH + gapY);
      const isWinner = isAnswer && idx === config.correctIndex;
      const isDimmed = isAnswer && idx !== config.correctIndex;

      ctx.save();
      drawRoundedRect(ctx, ox, oy, cardW, cardH, cardRadius);
      ctx.fillStyle = isWinner
        ? 'rgba(16, 185, 129, 0.24)'
        : isDimmed
          ? 'rgba(16, 19, 24, 0.62)'
          : palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = isWinner ? '#34D399' : isDimmed ? 'rgba(255,255,255,0.08)' : palette.borderTint;
      ctx.lineWidth = isWinner ? 4 : 1.75;
      ctx.stroke();
      ctx.restore();

      const lSize = 48;
      const lX = ox + cardW - lSize - 16;
      const lY = oy + (cardH - lSize) / 2;
      ctx.save();
      drawRoundedRect(ctx, lX, lY, lSize, lSize, 12);
      ctx.fillStyle = isWinner ? '#10B981' : isDimmed ? 'rgba(255,255,255,0.08)' : accentHex;
      ctx.fill();
      ctx.restore();

      ctx.font = `900 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, isWinner ? '✓' : letters[idx], lX + lSize / 2, lY + lSize / 2 + 1);

      const textRight = lX - 16;
      const textMaxW = textRight - (ox + 16);
      ctx.font = `700 ${isSquare ? 21 : 23}px ${bodyFont}`;
      ctx.fillStyle = isDimmed ? '#8C929F' : '#FFFFFF';
      const optLines = wrapTextLines(ctx, optText, textMaxW, 2);
      const lineStep = 28;
      const startLY = oy + cardH / 2 - ((optLines.length - 1) * lineStep) / 2;
      optLines.forEach((ol, li) => {
        fillTextRightExact(ctx, ol, textRight, startLY + li * lineStep, textMaxW);
      });
    });
  } else {
    const gapY = 16;
    const rowH = Math.min(126, (optionsAreaH - gapY * 3) / 4);
    const totalH = rowH * 4 + gapY * 3;
    const startOY = cursorY + (optionsAreaH - totalH) / 2;

    config.options.forEach((optText, idx) => {
      const oy = startOY + idx * (rowH + gapY);
      const isWinner = isAnswer && idx === config.correctIndex;
      const isDimmed = isAnswer && idx !== config.correctIndex;

      ctx.save();
      drawRoundedRect(ctx, padX, oy, contentW, rowH, cardRadius);
      ctx.fillStyle = isWinner
        ? 'rgba(16, 185, 129, 0.24)'
        : isDimmed
          ? 'rgba(16, 19, 24, 0.62)'
          : palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = isWinner ? '#34D399' : isDimmed ? 'rgba(255,255,255,0.08)' : palette.borderTint;
      ctx.lineWidth = isWinner ? 4 : 1.75;
      ctx.stroke();
      ctx.restore();

      const lSize = 56;
      const lX = padX + contentW - lSize - 18;
      const lY = oy + (rowH - lSize) / 2;
      ctx.save();
      drawRoundedRect(ctx, lX, lY, lSize, lSize, 12);
      ctx.fillStyle = isWinner ? '#10B981' : isDimmed ? 'rgba(255,255,255,0.08)' : accentHex;
      ctx.fill();
      ctx.restore();

      ctx.font = `900 24px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(ctx, isWinner ? '✓' : letters[idx], lX + lSize / 2, lY + lSize / 2 + 1);

      const textRight = lX - 20;
      const textMaxW = textRight - (padX + 20);
      ctx.font = `700 26px ${bodyFont}`;
      ctx.fillStyle = isDimmed ? '#8C929F' : '#FFFFFF';
      fillTextRightExact(ctx, truncateTextToWidth(ctx, optText, textMaxW), textRight, oy + rowH / 2 + 1, textMaxW);
    });
  }

  if (isAnswer && config.explanation.trim()) {
    const expH = 104;
    const expY = bottomLimit - expH;
    ctx.save();
    drawRoundedRect(ctx, padX, expY, contentW, expH, cardRadius);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.58)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 ${isSquare ? 19 : 21}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const expLines = wrapTextLines(ctx, config.explanation, contentW - 48, 2);
    const startEY = expY + (expLines.length === 2 ? 36 : 52);
    expLines.forEach((line, i) => {
      fillTextCenteredExact(ctx, line, width / 2, startEY + i * 32, contentW - 48);
    });
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

// ===========================================================================
// Extra Game: Rank 3 Anime (ترتيب 3 أنميات) — Supporting 4:5, 9:16, 1:1
// ===========================================================================

const RANK_METRIC_LABELS_AR: Record<RankThreeMetric, string> = {
  score: 'الأعلى تقييمًا',
  popularity: 'الأكثر شعبية',
  year: 'الأحدث إصدارًا',
  custom: 'ترتيب الصفحة',
};

function getMetricNumericValue(anime: AnimeItem, metric: RankThreeMetric): number {
  if (metric === 'year') {
    return anime.startDate?.year ?? 0;
  }
  if (metric === 'popularity') {
    return anime.crossSource?.unifiedPopularity ?? anime.popularity ?? 0;
  }
  const rawScore = anime.crossSource?.unifiedScore ?? anime.score ?? 0;
  return rawScore > 10 ? rawScore / 10 : rawScore;
}

function formatMetricBadge(anime: AnimeItem, metric: RankThreeMetric): string {
  if (metric === 'year') {
    const yr = anime.startDate?.year;
    return yr ? String(yr) : 'غير محدد';
  }
  if (metric === 'popularity') {
    const pop = anime.crossSource?.unifiedPopularity ?? anime.popularity ?? 0;
    if (pop >= 1000) return `${(pop / 1000).toFixed(1)}K`;
    return pop > 0 ? String(pop) : '—';
  }
  const rawScore = anime.crossSource?.unifiedScore ?? anime.score ?? 0;
  const normalized = rawScore > 10 ? rawScore / 10 : rawScore;
  return normalized > 0 ? `★ ${normalized.toFixed(1)}` : '—';
}

export function buildAutoRankThreeSet(
  pool: AnimeItem[],
  metric: RankThreeMetric
): {
  items: [AnimeItem, AnimeItem, AnimeItem];
  correctOrder: [number, number, number];
  promptQuestion: string;
  answerNote: string;
} | null {
  if (pool.length < 3) return null;

  const eligible = pool.filter((it) => {
    if (metric === 'year') return Boolean(it.startDate?.year);
    if (metric === 'popularity') return (it.crossSource?.unifiedPopularity ?? it.popularity ?? 0) > 0;
    const sc = it.crossSource?.unifiedScore ?? it.score ?? 0;
    return sc > 0;
  });

  const sourcePool = eligible.length >= 3 ? eligible : pool;
  const shuffled = [...sourcePool.slice(0, 60)].sort(() => Math.random() - 0.5);
  const picked: AnimeItem[] = [];
  const seenIds = new Set<number>();
  for (const cand of shuffled) {
    if (!seenIds.has(cand.id)) {
      seenIds.add(cand.id);
      picked.push(cand);
    }
    if (picked.length === 3) break;
  }
  while (picked.length < 3) {
    picked.push(pool[picked.length % pool.length]);
  }

  const rankedIndices = [0, 1, 2].sort(
    (ia, ib) =>
      getMetricNumericValue(picked[ib], metric) - getMetricNumericValue(picked[ia], metric)
  ) as [number, number, number];

  const promptQuestion =
    metric === 'score'
      ? 'رتّب الأنميات الثلاثة من الأعلى تقييمًا إلى الأقل!'
      : metric === 'popularity'
        ? 'رتّب الأنميات الثلاثة من الأكثر شعبية إلى الأقل!'
        : metric === 'year'
          ? 'رتّب الأنميات الثلاثة من الأحدث إصدارًا إلى الأقدم!'
          : 'رتّب الأنميات الثلاثة حسب رأيك من الأفضل للأقل!';

  const topTitle = getDisplayTitle(picked[rankedIndices[0]]).primary;
  const secondTitle = getDisplayTitle(picked[rankedIndices[1]]).primary;
  const thirdTitle = getDisplayTitle(picked[rankedIndices[2]]).primary;
  const answerNote = `الترتيب الصحيح (${RANK_METRIC_LABELS_AR[metric]}): #1 ${topTitle} · #2 ${secondTitle} · #3 ${thirdTitle}`;

  return {
    items: picked as [AnimeItem, AnimeItem, AnimeItem],
    correctOrder: rankedIndices,
    promptQuestion,
    answerNote,
  };
}

async function renderRankThreeSlide(
  config: RankThreeGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius + 2);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 18 : 26);
  drawSlideBadge(
    ctx,
    isAnswer
      ? `الترتيب الصحيح (${RANK_METRIC_LABELS_AR[config.metric]}) ✓`
      : `تحدي الترتيب · ${RANK_METRIC_LABELS_AR[config.metric]}`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 44 : isSquare ? 32 : 38}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  const promptLines = wrapTextLines(
    ctx,
    isAnswer
      ? 'هل تطابق ترتيبك مع النتيجة؟'
      : config.promptQuestion || 'رتّب الأنميات الثلاثة من #1 إلى #3!',
    width - 110,
    2
  );
  let pyCursor = badgeY + (isSquare ? 50 : 60);
  for (const pl of promptLines) {
    fillTextCenteredExact(ctx, pl, width / 2, pyCursor, width - 110);
    pyCursor += isSquare ? 40 : 48;
  }

  const posters = await Promise.all(config.items.map((item) => loadImageSmart(item.coverImage)));
  const letters = ['أ', 'ب', 'ج'];
  const rankBadges = ['#1', '#2', '#3'];
  const rankColors = ['#F2D27A', '#CBD5E1', '#D97706'];

  const padX = 56;
  const contentW = width - padX * 2;
  const topY = pyCursor + (isSquare ? 16 : 24);
  const noteReserve = isAnswer && config.answerNote.trim() ? (isSquare ? 88 : 104) : 0;
  const bottomLimit = (resolvedStyle.showFooter ? height - 134 : height - 56) - noteReserve;
  const availH = Math.max(260, bottomLimit - topY);

  if (!isAnswer) {
    // Question Slide: 3 Unranked Choices (Side-by-side on 4:5/1:1, stacked on 9:16)
    if (isStory) {
      const gapY = 24;
      const cardH = (availH - gapY * 2) / 3;
      config.items.forEach((item, idx) => {
        const cy = topY + idx * (cardH + gapY);
        ctx.save();
        drawRoundedRect(ctx, padX, cy, contentW, cardH, cardRadius);
        ctx.fillStyle = palette.cardBg;
        ctx.fill();
        ctx.strokeStyle = hexToRgba(accentHex, 0.55);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        const thumbH = cardH - 28;
        const thumbW = Math.round(thumbH * 0.72);
        const tx = width - padX - thumbW - 14;
        const ty = cy + 14;

        ctx.save();
        drawRoundedRect(ctx, tx, ty, thumbW, thumbH, 12);
        ctx.clip();
        if (posters[idx]) {
          drawImageCoverTop(ctx, posters[idx]!, tx, ty, thumbW, thumbH, 0.16);
        } else {
          ctx.fillStyle = '#1E222B';
          ctx.fillRect(tx, ty, thumbW, thumbH);
        }
        ctx.restore();

        // Big Arabic Letter Chip
        const chipSize = 68;
        const chipX = padX + 22;
        const chipY = cy + (cardH - chipSize) / 2;
        ctx.save();
        drawRoundedRect(ctx, chipX, chipY, chipSize, chipSize, 16);
        ctx.fillStyle = accentHex;
        ctx.fill();
        ctx.restore();
        ctx.font = `900 34px ${displayFont}`;
        ctx.fillStyle = '#FFFFFF';
        fillTextCenteredExact(ctx, letters[idx], chipX + chipSize / 2, chipY + chipSize / 2 + 2);

        const textRight = tx - 22;
        const textMaxW = Math.max(120, textRight - (chipX + chipSize + 18));
        if (config.showTitlesOnQuestion) {
          ctx.font = `800 30px ${displayFont}`;
          ctx.fillStyle = '#FFFFFF';
          const lines = wrapTextLines(ctx, getDisplayTitle(item).primary, textMaxW, 2);
          const startLY = cy + cardH / 2 - ((lines.length - 1) * 38) / 2 - 14;
          lines.forEach((l, li) => {
            fillTextRightExact(ctx, l, textRight, startLY + li * 38, textMaxW);
          });
        }
        ctx.font = `700 22px ${bodyFont}`;
        ctx.fillStyle = '#F2D27A';
        fillTextRightExact(ctx, 'الترتيب: ؟', textRight, cy + cardH - 36, textMaxW);
      });
    } else {
      const gap = 20;
      const cardW = (contentW - gap * 2) / 3;
      const cardH = Math.min(isSquare ? 520 : 660, availH);
      const cardY = topY + Math.max(0, (availH - cardH) / 2);

      config.items.forEach((item, idx) => {
        // RTL: أ on right, ب center, ج left
        const cx = padX + (2 - idx) * (cardW + gap);
        ctx.save();
        drawRoundedRect(ctx, cx, cardY, cardW, cardH, cardRadius);
        ctx.clip();
        if (posters[idx]) {
          drawImageCoverTop(ctx, posters[idx]!, cx, cardY, cardW, cardH, 0.16);
        } else {
          ctx.fillStyle = '#1E222B';
          ctx.fillRect(cx, cardY, cardW, cardH);
        }

        const scrimH = Math.round(cardH * 0.44);
        const scrim = ctx.createLinearGradient(0, cardY + cardH - scrimH, 0, cardY + cardH);
        scrim.addColorStop(0, 'rgba(16, 19, 24, 0)');
        scrim.addColorStop(0.5, 'rgba(16, 19, 24, 0.85)');
        scrim.addColorStop(1, 'rgba(16, 19, 24, 0.98)');
        ctx.fillStyle = scrim;
        ctx.fillRect(cx, cardY + cardH - scrimH, cardW, scrimH);
        ctx.restore();

        ctx.strokeStyle = hexToRgba(accentHex, 0.62);
        ctx.lineWidth = 2.5;
        drawRoundedRect(ctx, cx, cardY, cardW, cardH, cardRadius);
        ctx.stroke();

        // Top corner letter badge
        ctx.save();
        drawRoundedRect(ctx, cx + cardW - 64, cardY + 14, 50, 50, 12);
        ctx.fillStyle = accentHex;
        ctx.fill();
        ctx.restore();
        ctx.font = `900 28px ${displayFont}`;
        ctx.fillStyle = '#FFFFFF';
        fillTextCenteredExact(ctx, letters[idx], cx + cardW - 39, cardY + 40);

        if (config.showTitlesOnQuestion) {
          ctx.font = `800 ${isSquare ? 20 : 23}px ${displayFont}`;
          ctx.fillStyle = '#FFFFFF';
          const lines = wrapTextLines(ctx, getDisplayTitle(item).primary, cardW - 24, 2);
          const baseY = cardY + cardH - 64 - (lines.length - 1) * 26;
          lines.forEach((l, li) => {
            fillTextCenteredExact(ctx, l, cx + cardW / 2, baseY + li * 26, cardW - 24);
          });
        }

        // Empty rank slot badge
        ctx.save();
        drawRoundedRect(ctx, cx + cardW / 2 - 42, cardY + cardH - 42, 84, 30, 8);
        ctx.fillStyle = 'rgba(16, 19, 24, 0.9)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(242, 210, 122, 0.72)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
        ctx.font = `800 16px ${bodyFont}`;
        ctx.fillStyle = '#F2D27A';
        fillTextCenteredExact(ctx, 'المرتبة ؟', cx + cardW / 2, cardY + cardH - 27);
      });
    }
  } else {
    // Answer Slide: Ordered #1 / #2 / #3 Reveal with Gold/Silver/Bronze styling
    const order = config.correctOrder.slice(0, 3);
    const gapY = isStory ? 24 : isSquare ? 14 : 18;
    const rowH = (availH - gapY * 2) / 3;

    order.forEach((itemIdx, rankPos) => {
      const item = config.items[itemIdx] ?? config.items[0];
      const img = posters[itemIdx];
      const ry = topY + rankPos * (rowH + gapY);
      const rColor = rankColors[rankPos] || '#34D399';
      const isChamp = rankPos === 0;

      ctx.save();
      drawRoundedRect(ctx, padX, ry, contentW, rowH, cardRadius);
      ctx.fillStyle = isChamp ? 'rgba(212, 175, 55, 0.16)' : palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = isChamp ? '#F2D27A' : hexToRgba(rColor, 0.65);
      ctx.lineWidth = isChamp ? 3.5 : 2;
      ctx.stroke();
      ctx.restore();

      const thumbH = rowH - 24;
      const thumbW = Math.round(thumbH * 0.72);
      const tx = width - padX - thumbW - 16;
      const ty = ry + 12;

      ctx.save();
      drawRoundedRect(ctx, tx, ty, thumbW, thumbH, 10);
      ctx.clip();
      if (img) {
        drawImageCoverTop(ctx, img, tx, ty, thumbW, thumbH, 0.16);
      } else {
        ctx.fillStyle = '#1E222B';
        ctx.fillRect(tx, ty, thumbW, thumbH);
      }
      ctx.restore();

      // Big Rank Medal Box on Left
      const badgeSize = Math.min(isStory ? 110 : 92, rowH - 28);
      const bx = padX + 20;
      const by = ry + (rowH - badgeSize) / 2;
      ctx.save();
      drawRoundedRect(ctx, bx, by, badgeSize, badgeSize, 16);
      ctx.fillStyle = isChamp ? '#F2D27A' : rColor;
      ctx.fill();
      ctx.restore();

      ctx.font = `900 ${isStory ? 44 : 36}px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#101318';
      fillTextCenteredExact(ctx, isolateLtr(rankBadges[rankPos]), bx + badgeSize / 2, by + badgeSize / 2 + 2);

      // Anime info
      const textRight = tx - 22;
      const textMaxW = Math.max(120, textRight - (bx + badgeSize + 20));
      const metricText = config.showMetricOnAnswer ? formatMetricBadge(item, config.metric) : '';

      ctx.font = `800 ${isStory ? 34 : isSquare ? 24 : 28}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      const titleLines = wrapTextLines(ctx, getDisplayTitle(item).primary, textMaxW, 2);
      const baseLY = ry + rowH * (metricText ? 0.36 : 0.5) - ((titleLines.length - 1) * 32) / 2;
      titleLines.forEach((l, li) => {
        fillTextRightExact(ctx, l, textRight, baseLY + li * 34, textMaxW);
      });

      const subParts = [
        `الرمز الأصلي: ${letters[itemIdx] || ''}`,
        metricText ? `${RANK_METRIC_LABELS_AR[config.metric]}: ${isolateLtr(metricText)}` : null,
      ].filter(Boolean);
      ctx.font = `700 ${isStory ? 22 : isSquare ? 17 : 20}px ${bodyFont}`;
      ctx.fillStyle = isChamp ? '#F2D27A' : '#6EE7B7';
      fillTextRightExact(
        ctx,
        truncateTextToWidth(ctx, subParts.join('   ·   '), textMaxW),
        textRight,
        ry + rowH * 0.72,
        textMaxW
      );
    });
  }

  if (isAnswer && config.answerNote.trim()) {
    const noteH = isSquare ? 72 : 84;
    const noteY = bottomLimit + 18;
    ctx.save();
    drawRoundedRect(ctx, padX, noteY, contentW, noteH, cardRadius);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.58)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 ${isSquare ? 17 : 19}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const noteLines = wrapTextLines(ctx, config.answerNote, contentW - 40, 2);
    const startNY = noteY + (noteLines.length === 2 ? 26 : noteH / 2);
    noteLines.forEach((nl, i) => {
      fillTextCenteredExact(ctx, nl, width / 2, startNY + i * 28, contentW - 40);
    });
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

// ===========================================================================
// Creative Game 1: Budget Squad ($15 Draft Board — كوّن فريقك بـ 15$)
// ===========================================================================

async function renderBudgetSquadSlide(
  config: BudgetSquadGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const totalSpent = config.pickedSlots.reduce(
    (sum, slot) => sum + (config.tiers[slot.tierIndex]?.price ?? 0),
    0
  );

  const badgeY = headerBottomY + (isSquare ? 14 : 22);
  drawSlideBadge(
    ctx,
    isAnswer
      ? `تشكيلة الاستوديو: $${totalSpent} / $${config.budgetTotal} ✓`
      : `تحدي الميزانية · معك $${config.budgetTotal} فقط!`,
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 40 : isSquare ? 29 : 34}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(
      ctx,
      isAnswer ? 'تشكيلة الاستوديو المختارة — هل تتفق؟' : config.headline,
      width - 88
    ),
    width / 2,
    badgeY + (isSquare ? 46 : 56),
    width - 88
  );

  // Load 15 posters
  const allFlatItems = config.tiers.flatMap((t) => t.items);
  const allPosters = await Promise.all(allFlatItems.map((it) => loadImageSmart(it.coverImage)));

  const padX = 48;
  const contentW = width - padX * 2;
  const topY = badgeY + (isSquare ? 82 : 98);
  const noteReserve = isAnswer && config.synergyNote.trim() ? (isSquare ? 72 : 86) : 0;
  const bottomLimit = (resolvedStyle.showFooter ? height - 124 : height - 48) - noteReserve;
  const availH = Math.max(360, bottomLimit - topY);

  const gapY = isStory ? 16 : isSquare ? 8 : 11;
  const rowH = Math.floor((availH - gapY * 4) / 5);
  const priceColW = isSquare ? 84 : 96;
  const cardsAreaW = contentW - priceColW - 12;
  const cardGapX = 10;
  const cardW = Math.floor((cardsAreaW - cardGapX * 2) / 3);

  const tierColors: Record<number, string> = {
    5: '#F2D27A',
    4: '#C084FC',
    3: '#38BDF8',
    2: '#34D399',
    1: '#CBD5E1',
  };

  const pickedSet = new Set(config.pickedSlots.map((s) => `${s.tierIndex}-${s.colIndex}`));

  config.tiers.forEach((tier, tIdx) => {
    const ry = topY + tIdx * (rowH + gapY);
    const tierColor = tierColors[tier.price] ?? '#F2D27A';
    // Price badge on the RIGHT (RTL start)
    const px = padX + contentW - priceColW;

    ctx.save();
    drawRoundedRect(ctx, px, ry, priceColW, rowH, Math.min(14, cardRadius));
    ctx.fillStyle = hexToRgba(tierColor, 0.16);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(tierColor, 0.72);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `900 ${isStory ? 38 : isSquare ? 28 : 34}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = tierColor;
    fillTextCenteredExact(ctx, isolateLtr(`$${tier.price}`), px + priceColW / 2, ry + rowH / 2 + 1);

    tier.items.forEach((item, cIdx) => {
      // RTL: col 0 on right near price badge, col 2 on far left
      const cx = padX + (2 - cIdx) * (cardW + cardGapX);
      const isPicked = isAnswer && pickedSet.has(`${tIdx}-${cIdx}`);
      const isDimmed = isAnswer && !isPicked;

      ctx.save();
      drawRoundedRect(ctx, cx, ry, cardW, rowH, Math.min(14, cardRadius));
      ctx.fillStyle = isPicked
        ? 'rgba(16, 185, 129, 0.25)'
        : isDimmed
          ? 'rgba(12, 15, 22, 0.74)'
          : palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = isPicked
        ? '#34D399'
        : isDimmed
          ? 'rgba(255,255,255,0.08)'
          : palette.borderTint;
      ctx.lineWidth = isPicked ? 3.5 : 1.5;
      ctx.stroke();
      ctx.restore();

      const img = allPosters[tIdx * 3 + cIdx];
      const thumbH = rowH - 14;
      const thumbW = Math.min(isSquare ? 72 : 84, Math.round(thumbH * 0.72));
      const tx = cx + cardW - thumbW - 8;
      const ty = ry + 7;

      ctx.save();
      drawRoundedRect(ctx, tx, ty, thumbW, thumbH, 8);
      ctx.clip();
      if (img) {
        drawImageCoverTop(ctx, img, tx, ty, thumbW, thumbH, 0.16);
      } else {
        ctx.fillStyle = '#1E222B';
        ctx.fillRect(tx, ty, thumbW, thumbH);
      }
      if (isDimmed) {
        ctx.fillStyle = 'rgba(10, 12, 18, 0.65)';
        ctx.fillRect(tx, ty, thumbW, thumbH);
      }
      ctx.restore();

      const titleRight = tx - 10;
      const titleMaxW = Math.max(60, titleRight - (cx + 10));
      ctx.font = `800 ${isStory ? 21 : isSquare ? 16 : 18}px ${displayFont}`;
      ctx.fillStyle = isDimmed ? '#8C929F' : '#FFFFFF';
      const lines = wrapTextLines(ctx, getDisplayTitle(item).primary, titleMaxW, 3);
      const step = isStory ? 26 : isSquare ? 20 : 22;
      const startTY = ry + rowH / 2 - ((lines.length - 1) * step) / 2;
      lines.forEach((l, li) => {
        fillTextRightExact(ctx, l, titleRight, startTY + li * step, titleMaxW);
      });

      if (isPicked) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx + 18, ry + 18, 13, 0, Math.PI * 2);
        ctx.fillStyle = '#10B981';
        ctx.fill();
        ctx.restore();
        ctx.font = `900 15px ${STUDIO_MONO_FONT_FAMILY}`;
        ctx.fillStyle = '#FFFFFF';
        fillTextCenteredExact(ctx, '✓', cx + 18, ry + 19);
      }
    });
  });

  if (isAnswer && config.synergyNote.trim()) {
    const noteH = isSquare ? 64 : 74;
    const noteY = bottomLimit + 10;
    ctx.save();
    drawRoundedRect(ctx, padX, noteY, contentW, noteH, cardRadius);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.58)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 ${isSquare ? 17 : 19}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, config.synergyNote, contentW - 36),
      width / 2,
      noteY + noteH / 2 + 1,
      contentW - 36
    );
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

// ===========================================================================
// Creative Game 2: Perk vs Curse (تضغط الزر؟ ميزة × لعنة)
// ===========================================================================

async function renderPerkVsCurseSlide(
  config: PerkVsCurseGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(12, resolvedStyle.cardRadius + 4);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 16 : 24);
  drawSlideBadge(
    ctx,
    isAnswer ? 'تصويت الجمهور ورأي الاستوديو ⚖️' : 'تحدي الزر الأحمر · ميزة × لعنة',
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 44 : isSquare ? 34 : 40}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(
      ctx,
      isAnswer ? 'كم بالمئة ضغطوا الزر؟' : config.promptTitle || 'هل تضغط الزر؟ 🔴',
      width - 96
    ),
    width / 2,
    badgeY + (isSquare ? 50 : 60),
    width - 96
  );

  const posterImg = config.anime?.coverImage ? await loadImageSmart(config.anime.coverImage) : null;
  const padX = 64;
  const contentW = width - padX * 2;
  const topY = badgeY + (isSquare ? 88 : 106);
  const bottomLimit = resolvedStyle.showFooter ? height - 134 : height - 56;
  const availH = Math.max(360, bottomLimit - topY);

  if (!isAnswer) {
    const gapBetween = isStory ? 62 : isSquare ? 42 : 52;
    const cardH = Math.floor((availH - gapBetween - 48) / 2);

    // Top Card: Perk (Emerald)
    ctx.save();
    drawRoundedRect(ctx, padX, topY, contentW, cardH, cardRadius);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
    ctx.fill();
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    drawSlideBadge(ctx, 'الميزة الخارقة ✨', width / 2, topY + 34, true, '#10B981', displayFont);
    ctx.font = `800 ${isStory ? 33 : isSquare ? 25 : 29}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const perkLines = wrapTextLines(ctx, config.perkText, contentW - 72, 4);
    const pStep = isStory ? 44 : isSquare ? 34 : 38;
    const pStartY = topY + cardH * 0.56 - ((perkLines.length - 1) * pStep) / 2;
    perkLines.forEach((line, i) => {
      fillTextCenteredExact(ctx, line, width / 2, pStartY + i * pStep, contentW - 72);
    });

    // Bottom Card: Curse (Crimson)
    const curseY = topY + cardH + gapBetween;
    ctx.save();
    drawRoundedRect(ctx, padX, curseY, contentW, cardH, cardRadius);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
    ctx.fill();
    ctx.strokeStyle = '#FB7185';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    drawSlideBadge(ctx, 'لكن في المقابل ⚠️', width / 2, curseY + 34, false, '#F43F5E', displayFont);
    ctx.font = `800 ${isStory ? 33 : isSquare ? 25 : 29}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    const curseLines = wrapTextLines(ctx, config.curseText, contentW - 72, 4);
    const cStartY = curseY + cardH * 0.56 - ((curseLines.length - 1) * pStep) / 2;
    curseLines.forEach((line, i) => {
      fillTextCenteredExact(ctx, line, width / 2, cStartY + i * pStep, contentW - 72);
    });

    // Center Red Button Medallion bridging the two cards
    const btnY = topY + cardH + gapBetween / 2;
    const btnR = isSquare ? 42 : 50;
    ctx.save();
    ctx.shadowColor = 'rgba(244, 63, 94, 0.72)';
    ctx.shadowBlur = 28;
    ctx.beginPath();
    ctx.arc(width / 2, btnY, btnR, 0, Math.PI * 2);
    ctx.fillStyle = '#E11D48';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    ctx.font = `900 ${isSquare ? 20 : 22}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(ctx, 'تضغط؟', width / 2, btnY + 1);

    ctx.font = `700 ${isSquare ? 20 : 22}px ${bodyFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      'اكتب (نعم 🔴) أو (لا 🛡️) في التعليقات مع السبب!',
      width / 2,
      bottomLimit - 20,
      contentW
    );
  } else {
    // Answer Slide: Vote split bar + recap + verdict + optional anime card
    const pressPct = Math.max(10, Math.min(90, Math.round(config.pressPct)));
    const refusePct = 100 - pressPct;

    // 1. Vote Bar Card
    const voteH = isStory ? 290 : isSquare ? 210 : 240;
    ctx.save();
    drawRoundedRect(ctx, padX, topY, contentW, voteH, cardRadius);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.borderTint;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `900 ${isStory ? 44 : isSquare ? 34 : 38}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = '#FB7185';
    fillTextRightExact(ctx, `${pressPct}%  نعم أضغط 🔴`, padX + contentW - 30, topY + 52, Math.floor(contentW * 0.46));
    ctx.fillStyle = '#6EE7B7';
    fillTextCenteredExact(ctx, `${refusePct}%  لا أرفض 🛡️`, padX + 160, topY + 52, 280);

    const barX = padX + 28;
    const barW = contentW - 56;
    const barY = topY + (isSquare ? 96 : 112);
    const barH = isSquare ? 48 : 56;
    const splitW = Math.round((barW * pressPct) / 100);

    ctx.save();
    drawRoundedRect(ctx, barX, barY, barW, barH, 16);
    ctx.clip();
    // Right side = pressPct (RTL feel), Left side = refusePct
    ctx.fillStyle = '#E11D48';
    ctx.fillRect(barX + barW - splitW, barY, splitW, barH);
    ctx.fillStyle = '#10B981';
    ctx.fillRect(barX, barY, barW - splitW, barH);
    ctx.restore();

    ctx.font = `700 ${isSquare ? 18 : 20}px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextCenteredExact(
      ctx,
      pressPct >= 50 ? 'الأغلبية قررت المخاطرة وضغطت الزر!' : 'الأغلبية فضلت السلامة ورفضت الشرط!',
      width / 2,
      barY + barH + 34,
      contentW - 48
    );

    // 2. Compact Perk & Curse Recap
    let curY = topY + voteH + 22;
    const recapH = isStory ? 160 : isSquare ? 118 : 136;
    const halfW = (contentW - 18) / 2;

    // Perk mini box (Right)
    ctx.save();
    drawRoundedRect(ctx, padX + halfW + 18, curY, halfW, recapH, cardRadius - 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();
    ctx.font = `700 ${isSquare ? 17 : 19}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const pMini = wrapTextLines(ctx, `✨ ${config.perkText}`, halfW - 32, 3);
    pMini.forEach((l, i) => {
      fillTextRightExact(ctx, l, padX + contentW - 16, curY + 34 + i * 28, halfW - 32);
    });

    // Curse mini box (Left)
    ctx.save();
    drawRoundedRect(ctx, padX, curY, halfW, recapH, cardRadius - 2);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.65)';
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();
    const cMini = wrapTextLines(ctx, `⚠️ ${config.curseText}`, halfW - 32, 3);
    cMini.forEach((l, i) => {
      fillTextRightExact(ctx, l, padX + halfW - 16, curY + 34 + i * 28, halfW - 32);
    });

    curY += recapH + 22;

    // 3. Verdict + Linked Anime Strip
    const verdictH = Math.max(116, bottomLimit - curY);
    ctx.save();
    drawRoundedRect(ctx, padX, curY, contentW, verdictH, cardRadius);
    ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(242, 210, 122, 0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    let vTextRight = padX + contentW - 28;
    let vTextMaxW = contentW - 56;
    if (posterImg && config.anime) {
      const pH = Math.min(130, verdictH - 24);
      const pW = Math.round(pH * 0.72);
      const px = padX + 18;
      const py = curY + (verdictH - pH) / 2;
      ctx.save();
      drawRoundedRect(ctx, px, py, pW, pH, 10);
      ctx.clip();
      drawImageCoverTop(ctx, posterImg, px, py, pW, pH, 0.16);
      ctx.restore();
      vTextMaxW = contentW - pW - 68;
    }

    ctx.font = `800 20px ${displayFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextRightExact(ctx, 'خلاصة الموقف:', vTextRight, curY + 34, vTextMaxW);
    ctx.font = `700 ${isSquare ? 19 : 22}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const vLines = wrapTextLines(ctx, config.verdictNote, vTextMaxW, 3);
    vLines.forEach((l, i) => {
      fillTextRightExact(ctx, l, vTextRight, curY + 72 + i * 32, vTextMaxW);
    });
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

// ===========================================================================
// Creative Game 3: Hot Take Trial (محاكمة رأي أوتاكو 1..10)
// ===========================================================================

async function renderHotTakeTrialSlide(
  config: HotTakeTrialGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(12, resolvedStyle.cardRadius + 4);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 16 : 24);
  drawSlideBadge(
    ctx,
    isAnswer ? `حكم المحكمة: ${config.verdictLabel}` : 'محاكمة رأي أوتاكو جريء 🔥',
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  const posterImg = await loadImageSmart(config.anime.coverImage);
  const padX = 58;
  const contentW = width - padX * 2;
  let curY = badgeY + (isSquare ? 42 : 52);

  // Top Hero: Poster + Hot Take Statement Card
  const heroH = isStory ? 440 : isSquare ? 310 : 370;
  ctx.save();
  drawRoundedRect(ctx, padX, curY, contentW, heroH, cardRadius);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = isAnswer ? '#34D399' : '#FB7185';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  const pH = heroH - 36;
  const pW = Math.round(pH * 0.7);
  const px = padX + contentW - pW - 18;
  const py = curY + 18;
  ctx.save();
  drawRoundedRect(ctx, px, py, pW, pH, 12);
  ctx.clip();
  if (posterImg) {
    drawImageCoverTop(ctx, posterImg, px, py, pW, pH, 0.16);
  } else {
    ctx.fillStyle = '#1E222B';
    ctx.fillRect(px, py, pW, pH);
  }
  ctx.restore();

  const tRight = px - 22;
  const tMaxW = tRight - (padX + 24);
  ctx.font = `800 19px ${bodyFont}`;
  ctx.fillStyle = '#F2D27A';
  fillTextRightExact(
    ctx,
    truncateTextToWidth(ctx, `القضية حول: ${getDisplayTitle(config.anime).primary}`, tMaxW),
    tRight,
    curY + 40,
    tMaxW
  );

  ctx.font = `900 ${isStory ? 31 : isSquare ? 24 : 28}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  const takeLines = wrapTextLines(ctx, `"${config.hotTake}"`, tMaxW, 5);
  const tStep = isStory ? 42 : isSquare ? 33 : 38;
  const tStartY = curY + Math.max(96, heroH * 0.54 - ((takeLines.length - 1) * tStep) / 2);
  takeLines.forEach((l, i) => {
    fillTextRightExact(ctx, l, tRight, tStartY + i * tStep, tMaxW);
  });

  curY += heroH + 24;
  const bottomLimit = resolvedStyle.showFooter ? height - 134 : height - 56;

  // 1..10 Meter Scale
  const meterH = isStory ? 220 : isSquare ? 168 : 190;
  ctx.save();
  drawRoundedRect(ctx, padX, curY, contentW, meterH, cardRadius);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = palette.borderTint;
  ctx.lineWidth = 1.75;
  ctx.stroke();
  ctx.restore();

  ctx.font = `800 ${isSquare ? 20 : 23}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    isAnswer
      ? `درجة الاتفاق في المحكمة: ${config.meterScore} / 10`
      : 'أين تقف على المقياس؟ (1 أرفض تماماً ← 10 أتفق 100%)',
    width / 2,
    curY + 34,
    contentW - 40
  );

  const nodeGap = 10;
  const nodeAreaW = contentW - 48;
  const nodeW = Math.floor((nodeAreaW - nodeGap * 9) / 10);
  const nodeH = isSquare ? 62 : 74;
  const nodeStartX = padX + 24;
  const nodeY = curY + (isSquare ? 68 : 76);
  const meterVal = Math.max(1, Math.min(10, Math.round(config.meterScore)));

  for (let n = 1; n <= 10; n += 1) {
    const nx = nodeStartX + (n - 1) * (nodeW + nodeGap);
    const active = isAnswer && n === meterVal;
    const filled = isAnswer && n <= meterVal;
    const nodeColor =
      n <= 3 ? '#38BDF8' : n <= 6 ? '#F2D27A' : '#FB7185';

    ctx.save();
    drawRoundedRect(ctx, nx, nodeY, nodeW, nodeH, 10);
    ctx.fillStyle = active
      ? nodeColor
      : filled
        ? hexToRgba(nodeColor, 0.35)
        : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = active ? '#FFFFFF' : hexToRgba(nodeColor, isAnswer ? 0.55 : 0.35);
    ctx.lineWidth = active ? 3.5 : 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.font = `900 ${isSquare ? 22 : 26}px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = active ? '#101318' : '#FFFFFF';
    fillTextCenteredExact(ctx, String(n), nx + nodeW / 2, nodeY + nodeH / 2 + 1);
  }

  ctx.font = `700 17px ${bodyFont}`;
  ctx.fillStyle = '#38BDF8';
  fillTextCenteredExact(ctx, '1 · أرفض بشدة', nodeStartX + 70, nodeY + nodeH + 22);
  ctx.fillStyle = '#FB7185';
  fillTextCenteredExact(ctx, '10 · أتفق تماماً', nodeStartX + nodeAreaW - 70, nodeY + nodeH + 22);

  curY += meterH + 22;
  const remH = bottomLimit - curY;

  if (!isAnswer) {
    ctx.save();
    drawRoundedRect(ctx, padX, curY, contentW, Math.min(120, Math.max(82, remH)), cardRadius);
    ctx.fillStyle = hexToRgba(accentHex, 0.14);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(accentHex, 0.55);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `800 ${isSquare ? 21 : 25}px ${displayFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      'اكتب رقمك من 1 إلى 10 في التعليقات ودافع عن موقفك! ⚖️👇',
      width / 2,
      curY + Math.min(120, Math.max(82, remH)) / 2,
      contentW - 40
    );
  } else {
    // Defense & Prosecution cards side by side
    const halfW = (contentW - 18) / 2;
    const cardH = Math.max(150, remH);

    // Defense (Agree) on Right
    ctx.save();
    drawRoundedRect(ctx, padX + halfW + 18, curY, halfW, cardH, cardRadius);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `800 20px ${displayFont}`;
    ctx.fillStyle = '#6EE7B7';
    fillTextRightExact(ctx, 'حجة المؤيدين 👍', padX + contentW - 22, curY + 34, halfW - 44);
    ctx.font = `600 ${isSquare ? 18 : 20}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const defLines = wrapTextLines(ctx, config.defenseNote, halfW - 44, 4);
    defLines.forEach((l, i) => {
      fillTextRightExact(ctx, l, padX + contentW - 22, curY + 74 + i * 30, halfW - 44);
    });

    // Prosecution (Disagree) on Left
    ctx.save();
    drawRoundedRect(ctx, padX, curY, halfW, cardH, cardRadius);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.font = `800 20px ${displayFont}`;
    ctx.fillStyle = '#FDA4AF';
    fillTextRightExact(ctx, 'رد المعارضين 👎', padX + halfW - 22, curY + 34, halfW - 44);
    ctx.font = `600 ${isSquare ? 18 : 20}px ${bodyFont}`;
    ctx.fillStyle = '#FFFFFF';
    const proLines = wrapTextLines(ctx, config.prosecutionNote, halfW - 44, 4);
    proLines.forEach((l, i) => {
      fillTextRightExact(ctx, l, padX + halfW - 22, curY + 74 + i * 30, halfW - 44);
    });
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

// ===========================================================================
// Creative Game 4: Who Am I? 5 Progressive Clues (من أنا؟ 5 تلميحات متدرجة)
// ===========================================================================

async function renderWhoAmICardsSlide(
  config: WhoAmICardsGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  const isAnswer = role === 'answer';
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const { canvas, ctx, width, height } = createStudioCanvas(config.aspect);

  const resolvedStyle = await paintStudioBackground(ctx, width, height, config.theme, {
    useTextureImage: true,
    accentHex: isAnswer ? 'rgba(52, 211, 153, 0.72)' : undefined,
    style: config.style,
  });
  const palette = STUDIO_THEME_PALETTES[resolvedStyle.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const displayFont = getDisplayFontForPreset(resolvedStyle.fontPreset);
  const bodyFont = getBodyFontForPreset(resolvedStyle.fontPreset);
  const accentHex = resolvedStyle.accentHex || palette.accentHex;
  const cardRadius = Math.max(10, resolvedStyle.cardRadius + 2);

  const headerBottomY = await drawStudioBrandHeader(
    ctx,
    width,
    config.brand.customLogoUrl,
    isSquare,
    resolvedStyle
  );

  const badgeY = headerBottomY + (isSquare ? 16 : 24);
  drawSlideBadge(
    ctx,
    isAnswer ? 'تم كشف الملف السري ✓' : 'ملف سري · من أنا؟ (5 تلميحات)',
    width / 2,
    badgeY,
    isAnswer,
    accentHex,
    displayFont
  );

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${isStory ? 42 : isSquare ? 31 : 36}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    truncateTextToWidth(
      ctx,
      isAnswer ? getDisplayTitle(config.anime).primary : config.promptQuestion || 'من أي تلميح ستعرف الأنمي؟',
      width - 96
    ),
    width / 2,
    badgeY + (isSquare ? 48 : 58),
    width - 96
  );

  const padX = 58;
  const contentW = width - padX * 2;
  const topY = badgeY + (isSquare ? 86 : 104);
  const bottomLimit = resolvedStyle.showFooter ? height - 134 : height - 56;

  if (!isAnswer) {
    const availH = Math.max(360, bottomLimit - topY - 56);
    const gapY = isStory ? 18 : isSquare ? 10 : 14;
    const rowH = Math.floor((availH - gapY * 4) / 5);
    const pointLabels = ['5 نقاط', '4 نقاط', '3 نقاط', 'نقطتان', 'نقطة 1'];
    const tierColors = ['#F43F5E', '#F59E0B', '#A855F7', '#38BDF8', '#10B981'];

    config.clues.forEach((clueText, idx) => {
      const ry = topY + idx * (rowH + gapY);
      const tColor = tierColors[idx] ?? accentHex;

      ctx.save();
      drawRoundedRect(ctx, padX, ry, contentW, rowH, cardRadius);
      ctx.fillStyle = palette.cardBg;
      ctx.fill();
      ctx.strokeStyle = hexToRgba(tColor, 0.6);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      const badgeW = isSquare ? 124 : 138;
      const bx = padX + contentW - badgeW - 14;
      const by = ry + 12;
      const bh = rowH - 24;
      ctx.save();
      drawRoundedRect(ctx, bx, by, badgeW, bh, 10);
      ctx.fillStyle = tColor;
      ctx.fill();
      ctx.restore();

      ctx.font = `900 ${isSquare ? 18 : 21}px ${displayFont}`;
      ctx.fillStyle = idx === 1 || idx === 3 || idx === 4 ? '#101318' : '#FFFFFF';
      fillTextCenteredExact(ctx, pointLabels[idx], bx + badgeW / 2, by + bh / 2 + 1);

      const textRight = bx - 18;
      const textMaxW = Math.max(120, textRight - (padX + 20));
      ctx.font = `700 ${isStory ? 25 : isSquare ? 19 : 22}px ${bodyFont}`;
      ctx.fillStyle = '#FFFFFF';
      const lines = wrapTextLines(ctx, clueText, textMaxW, 2);
      const step = isStory ? 32 : isSquare ? 24 : 28;
      const startTY = ry + rowH / 2 - ((lines.length - 1) * step) / 2;
      lines.forEach((l, li) => {
        fillTextRightExact(ctx, l, textRight, startTY + li * step, textMaxW);
      });
    });

    ctx.font = `700 ${isSquare ? 19 : 22}px ${displayFont}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      'كلما خمنت أسرع زادت نقاطك! اكتب نتيجتك (مثلاً: عرفته من 4 نقاط) 👇',
      width / 2,
      bottomLimit - 20,
      contentW
    );
  } else {
    const posterImg = await loadImageSmart(config.anime.coverImage);
    const posterH = isStory ? 740 : isSquare ? 430 : 580;
    const posterW = Math.round(posterH * 0.72);
    const px = (width - posterW) / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 32;
    drawRoundedRect(ctx, px, topY, posterW, posterH, cardRadius);
    ctx.fillStyle = '#14171F';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, px, topY, posterW, posterH, cardRadius);
    ctx.clip();
    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, px, topY, posterW, posterH, 0.16);
    } else {
      ctx.fillStyle = '#1E222B';
      ctx.fillRect(px, topY, posterW, posterH);
    }
    ctx.restore();

    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 4;
    drawRoundedRect(ctx, px, topY, posterW, posterH, cardRadius);
    ctx.stroke();

    let curY = topY + posterH + 34;
    const enTitle = config.anime.title.english || config.anime.title.romaji;
    if (enTitle) {
      ctx.font = `700 22px ${STUDIO_MONO_FONT_FAMILY}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(ctx, isolateLtr(truncateTextToWidth(ctx, enTitle, contentW)), width / 2, curY, contentW);
      curY += 34;
    }

    ctx.font = `600 21px ${bodyFont}`;
    ctx.fillStyle = '#D4D2CD';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, `${getAnimeMetaSummary(config.anime)}  ·  ${config.seasonLabelAr}`, contentW),
      width / 2,
      curY + 6,
      contentW
    );
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolvedStyle,
  });

  return canvasToPngResult(canvas);
}

export async function renderExtendedPuzzleSlideCanvas(
  config: ExtendedPuzzleGameConfig,
  role: PuzzleSlideRole
): Promise<RenderedImageResult> {
  await ensureStudioFontsLoaded();
  if (config.kind === 'silhouette_crop') {
    return renderSilhouetteCropSlide(config, role);
  }
  if (config.kind === 'emoji_riddle') {
    return renderEmojiRiddleSlide(config, role);
  }
  if (config.kind === 'odd_one_out_grid') {
    return renderOddOneOutGridSlide(config, role);
  }
  if (config.kind === 'rank_three') {
    return renderRankThreeSlide(config, role);
  }
  if (config.kind === 'budget_squad') {
    return renderBudgetSquadSlide(config, role);
  }
  if (config.kind === 'perk_vs_curse') {
    return renderPerkVsCurseSlide(config, role);
  }
  if (config.kind === 'hot_take_trial') {
    return renderHotTakeTrialSlide(config, role);
  }
  if (config.kind === 'who_am_i_cards') {
    return renderWhoAmICardsSlide(config, role);
  }
  return renderQuickTriviaSlide(config, role);
}

export async function renderPairedExtendedPuzzleCanvases(
  config: ExtendedPuzzleGameConfig
): Promise<PairedPuzzleRenderResult> {
  const [question, answer] = await Promise.all([
    renderExtendedPuzzleSlideCanvas(config, 'question'),
    renderExtendedPuzzleSlideCanvas(config, 'answer'),
  ]);
  return { question, answer };
}

export function buildCaptionForExtendedPuzzle(
  config: ExtendedPuzzleGameConfig,
  socialHandle: string
): string {
  if (config.kind === 'silhouette_crop') {
    const modeTitle = config.mode === 'silhouette' ? 'الظل الغامض' : config.mode === 'crop_zoom' ? 'القص المكبّر' : 'البوستر المخفي';
    return [
      `🕵️ تحدي ${modeTitle} من OtakuFlQma!`,
      config.promptQuestion,
      '',
      'اكتب اسم الأنمي في التعليقات قبل التمرير لشريحة الإجابة! 👇',
      '',
      `تابعنا: ${socialHandle}`,
      '#خمن_الأنمي #تحديات_أنمي #OtakuFlQma',
    ].join('\n');
  }
  if (config.kind === 'emoji_riddle') {
    return [
      `🧩 خمن الأنمي من الإيموجي: ${config.emojis.join(' ')}`,
      config.promptQuestion,
      '',
      'مرّر للشريحة الثانية لتعرف الحل الصحيح 👇',
      '',
      `تابعنا: ${socialHandle}`,
      '#خمن_من_الإيموجي #ألغاز_أنمي #OtakuFlQma',
    ].join('\n');
  }
  if (config.kind === 'odd_one_out_grid') {
    return [
      `🔍 تحدي اكتشف الدخيل (${CRITERION_LABELS_AR[config.criterion]})!`,
      config.promptQuestion,
      'اكتب الرقم (1 / 2 / 3 / 4) في التعليقات 👇',
      '',
      `تابعنا: ${socialHandle}`,
      '#اكتشف_الدخيل #تحدي_الأوتاكو #OtakuFlQma',
    ].join('\n');
  }
  if (config.kind === 'rank_three') {
    return [
      `🏆 تحدي ترتيب 3 أنميات (${RANK_METRIC_LABELS_AR[config.metric]})!`,
      config.promptQuestion,
      '',
      `أ) ${getDisplayTitle(config.items[0]).primary}`,
      `ب) ${getDisplayTitle(config.items[1]).primary}`,
      `ج) ${getDisplayTitle(config.items[2]).primary}`,
      '',
      'اكتب ترتيبك في التعليقات (مثال: ب ← أ ← ج) قبل التمرير للحل! 👇',
      `تابعنا: ${socialHandle}`,
      '#ترتيب_الأنمي #تحدي_أوتاكو #OtakuFlQma',
    ].join('\n');
  }
  if (config.kind === 'budget_squad') {
    return [
      `🪙 ${config.headline}`,
      `لديك ميزانية ${config.budgetTotal}$ فقط لتختار فريقك من الفئات (5$ ← 1$)!`,
      '',
      'اكتب تشكيلتك الـ 15$ في التعليقات ثم مرّر لرؤية تشكيلة الاستوديو! 👇',
      `تابعنا: ${socialHandle}`,
      '#تحدي_الميزانية #كوّن_فريقك #ألعاب_أنمي #OtakuFlQma',
    ].join('\n');
  }
  if (config.kind === 'perk_vs_curse') {
    return [
      `🔴 ${config.promptTitle || 'هل تضغط الزر؟'}`,
      `✨ الميزة: ${config.perkText}`,
      `⚠️ الشرط: ${config.curseText}`,
      '',
      'هل تضغط الزر أم ترفض؟ شاركنا قرارك في التعليقات! 👇',
      `تابعنا: ${socialHandle}`,
      '#هل_تضغط_الزر #تحدي_الأوتاكو #OtakuFlQma',
    ].join('\n');
  }
  if (config.kind === 'hot_take_trial') {
    return [
      `🔥 محاكمة رأي حول "${getDisplayTitle(config.anime).primary}"`,
      `"${config.hotTake}"`,
      '',
      'أين تقف من 1 (أرفض بشدة) إلى 10 (أتفق تماماً)؟ اكتب رقمك في التعليقات! ⚖️👇',
      `تابعنا: ${socialHandle}`,
      '#محاكمة_الأنمي #آراء_أوتاكو #OtakuFlQma',
    ].join('\n');
  }
  if (config.kind === 'who_am_i_cards') {
    return [
      `🕵️ من أنا؟ تحدي الـ 5 تلميحات المتدرجة!`,
      config.promptQuestion,
      '',
      'من أي تلميح عرفت اسم الأنمي (5 نقاط / 4 / 3 / نقطتان / نقطة)؟ 👇',
      `تابعنا: ${socialHandle}`,
      '#من_أنا #ألغاز_الأنمي #OtakuFlQma',
    ].join('\n');
  }
  if (config.quizStyle === 'true_false') {
    return [
      `✓✕ تحدي صح أم خطأ للأوتاكو!`,
      config.question,
      '',
      'اكتب (صح) أو (خطأ) في التعليقات قبل التمرير للحل! 👇',
      `تابعنا: ${socialHandle}`,
      '#صح_أم_خطأ #كويز_أنمي #OtakuFlQma',
    ].join('\n');
  }
  return [
    `⚡ سؤال سريع للأوتاكو (${config.quizStyle === 'quote' ? 'اقتباس / قصة' : 'معلومات'})!`,
    config.question,
    '',
    'A) ' + config.options[0],
    'B) ' + config.options[1],
    'C) ' + config.options[2],
    'D) ' + config.options[3],
    '',
    'شاركنا إجابتك في التعليقات 👇',
    `تابعنا: ${socialHandle}`,
    '#كويز_أنمي #مسابقات_أنمي #OtakuFlQma',
  ].join('\n');
}


