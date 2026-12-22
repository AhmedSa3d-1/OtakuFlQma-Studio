import {
  canvasToPngResult,
  createStudioCanvas,
  drawImageCoverFocal,
  drawRoundedRect,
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
  truncateTextToWidth,
  wrapTextLines,
} from './canvasHelpers';
import {
  getCanvasDimensions,
  resolveStudioStyle,
  STUDIO_THEME_PALETTES,
  type SocialAspectPreset,
  type StudioBrandOptions,
  type StudioStyleConfig,
  type StudioThemeId,
} from './socialStudioTypes';

export interface AnimeQuoteCardConfig {
  quoteText: string;
  characterName: string;
  animeTitle: string;
  episodeLabel?: string;
  imageUrl?: string | null;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface EpisodeAlertCardConfig {
  mode: 'release' | 'delay';
  animeTitle: string;
  englishTitle?: string;
  episodeNumber: string;
  ribbonText?: string;
  headline: string;
  primaryDate: string; // new date when delayed, air date when release
  previousDate?: string; // old date when delayed
  previousDateLabel?: string; // label for right column
  primaryDateLabel?: string; // label for left column
  airTimeLabel?: string;
  noteText?: string;
  sourceText?: string;
  ctaText?: string;
  textAlign?: 'right' | 'center' | 'left';
  showRibbon?: boolean;
  showEpisodeBadge?: boolean;
  showEnglishTitle?: boolean;
  showDateBox?: boolean;
  showNote?: boolean;
  showCta?: boolean;
  showSource?: boolean;
  footerVariant?: 'classic' | 'compact';
  footerTagline?: string;
  imageUrl?: string | null;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

export interface BeforeAfterForecastConfig {
  mode: 'before_after' | 'forecast';
  badgeText: string;
  headline: string;
  animeTitle: string;
  beforeLabel?: string;
  afterLabel?: string;
  beforeText?: string;
  afterText?: string;
  beforeImageUrl?: string | null;
  afterImageUrl?: string | null;
  predictionPoints?: string[];
  ctaText?: string;
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

async function drawEditorialBrandLogo(
  ctx: CanvasRenderingContext2D,
  width: number,
  topY: number,
  baseMaxH: number,
  customLogoUrl: string | null | undefined,
  style: StudioStyleConfig
): Promise<number> {
  if (!style.showLogo) return 0;
  const logoImg = await loadImageSmart(customLogoUrl || OFFICIAL_LOGO_URL);
  const logoScale = Math.max(0.6, Math.min(1.8, style.logoScale ?? 1));
  const effH = baseMaxH * logoScale;
  const effW = Math.max(280, Math.round(baseMaxH * 2.4)) * logoScale;

  if (logoImg && logoImg.width > 0 && logoImg.height > 0) {
    const scale = Math.min(effW / logoImg.width, effH / logoImg.height);
    const drawW = logoImg.width * scale;
    const drawH = logoImg.height * scale;
    const pos = style.logoPosition ?? 'top_right';
    const drawX =
      pos === 'top_left'
        ? 48
        : pos === 'top_center'
          ? (width - drawW) / 2
          : width - drawW - 48;
    const drawY = Math.max(10, topY + (baseMaxH - drawH) / 2);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.68)';
    ctx.shadowBlur = 16;
    ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
    ctx.restore();
    return drawH;
  }

  const ff = getDisplayFontForPreset(style.fontPreset);
  const pos = style.logoPosition ?? 'top_right';
  ctx.save();
  ctx.font = `800 ${Math.round(effH * 0.44)}px ${ff}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  if (pos === 'top_left') {
    ctx.textAlign = 'left';
    ctx.fillText('OtakuFlQma', 52, topY + baseMaxH / 2, 240);
  } else if (pos === 'top_center') {
    fillTextCenteredExact(ctx, 'OtakuFlQma', width / 2, topY + baseMaxH / 2, 240);
  } else {
    fillTextRightExact(ctx, 'OtakuFlQma', width - 52, topY + baseMaxH / 2, 240);
  }
  ctx.restore();
  return baseMaxH;
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchorX: number,
  y: number,
  align: 'left' | 'right' | 'center',
  opts: {
    bg: string;
    border: string;
    textColor: string;
    fontSize: number;
    height: number;
    fontFamily: string;
    padX?: number;
    maxWidth?: number;
  }
): void {
  const padX = opts.padX ?? 22;
  ctx.save();
  ctx.font = `800 ${opts.fontSize}px ${opts.fontFamily}`;
  const clean = truncateTextToWidth(ctx, text.trim(), (opts.maxWidth ?? 460) - padX * 2);
  const tw = ctx.measureText(clean).width;
  const boxW = Math.min(opts.maxWidth ?? 460, Math.max(110, tw + padX * 2));
  const boxX =
    align === 'right' ? anchorX - boxW : align === 'center' ? anchorX - boxW / 2 : anchorX;

  ctx.fillStyle = opts.bg;
  ctx.strokeStyle = opts.border;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, boxX, y, boxW, opts.height, opts.height / 2);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.textColor;
  fillTextCenteredExact(ctx, clean, boxX + boxW / 2, y + opts.height / 2 + 1, boxW - 14);
  ctx.restore();
}

function drawDiagonalAlertBand(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  primary: string,
  stripeColor: string
): void {
  ctx.save();
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, width, height);
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.fillStyle = stripeColor;
  for (let x = -height; x < width + height; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 22, 0);
    ctx.lineTo(x - height + 22, height);
    ctx.lineTo(x - height, height);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export async function renderAnimeQuoteCanvas(
  config: AnimeQuoteCardConfig
): Promise<{ blob: Blob; dataUrl: string }> {
  await ensureStudioFontsLoaded();
  const { width, height } = getCanvasDimensions(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const scrimPower = Math.max(0.2, Math.min(1, resolved.scrimOpacity ?? 0.8));
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  const { canvas, ctx } = createStudioCanvas(config.aspect);
  const heroImg = await loadImageSmart(config.imageUrl || undefined);

  await paintStudioBackground(ctx, width, height, resolved.theme, resolved);

  if (heroImg && heroImg.width > 0 && heroImg.height > 0) {
    drawImageCoverFocal(ctx, heroImg, 0, 0, width, height, resolved, 0.22);
    // Cinematic dramatic vignette controlled by scrimOpacity
    const vGrad = ctx.createLinearGradient(0, 0, 0, height);
    vGrad.addColorStop(0, `rgba(7, 9, 14, ${0.38 * scrimPower})`);
    vGrad.addColorStop(0.35, `rgba(7, 9, 14, ${0.52 * scrimPower})`);
    vGrad.addColorStop(0.72, `rgba(7, 9, 14, ${0.86 * scrimPower})`);
    vGrad.addColorStop(1, `rgba(7, 9, 14, ${Math.min(0.98, 0.96 * scrimPower + 0.08)})`);
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, width, height);

    const glow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.62,
      40,
      width * 0.5,
      height * 0.62,
      width * 0.72
    );
    glow.addColorStop(0, hexToRgba(accentHex, 0.22));
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle editorial outer frame
  ctx.save();
  ctx.strokeStyle = hexToRgba(secondaryHex, 0.28);
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 26, 26, width - 52, height - 52, Math.max(10, resolved.cardRadius));
  ctx.stroke();
  ctx.restore();

  await drawEditorialBrandLogo(
    ctx,
    width,
    isSquare ? 36 : 48,
    isSquare ? 92 : 112,
    config.brand.customLogoUrl,
    resolved
  );

  // Subtle top-left badge if logo isn't there
  if (resolved.logoPosition !== 'top_left') {
    drawBadgePill(ctx, 'اقتباس أيقوني', 52, isSquare ? 58 : 74, 'left', {
      bg: hexToRgba(accentHex, 0.28),
      border: secondaryHex,
      textColor: '#FFFFFF',
      fontSize: isSquare ? 15 : 17,
      height: 38,
      fontFamily: displayFont,
    });
  }

  const footerReserve = resolved.showFooter ? 98 : 48;
  const padX = isSquare ? 68 : 78;
  const maxTextW = width - padX * 2;

  // Giant decorative opening quote mark
  const quoteText = (config.quoteText || 'أحياناً نضطر للتضحية بأكثر ما نحب لنحمي من تبقى.').trim();
  const quoteFontSize =
    quoteText.length > 130
      ? isSquare ? 30 : 35
      : quoteText.length > 75
        ? isSquare ? 36 : 42
        : isSquare ? 42 : 50;
  const quoteFont = `900 ${quoteFontSize}px ${displayFont}`;
  const lineH = Math.round(quoteFontSize * 1.56);
  ctx.font = quoteFont;
  const qLines = wrapTextLines(ctx, `« ${quoteText} »`, maxTextW, isStory ? 6 : 5);

  const metaBlockH = 112;
  const quoteBlockH = qLines.length * lineH;
  const totalH = 92 + quoteBlockH + 46 + metaBlockH;
  const anchorBottom = height - footerReserve - (isStory ? 90 : 48);
  let cy = Math.max(isSquare ? 190 : 260, anchorBottom - totalH);

  // Decorative giant quote glyph
  ctx.save();
  ctx.font = `900 ${isSquare ? 120 : 148}px ${displayFont}`;
  ctx.fillStyle = hexToRgba(accentHex, 0.42);
  ctx.textBaseline = 'middle';
  fillTextCenteredExact(ctx, '“', width / 2, cy + 44, 220);
  ctx.restore();
  cy += 90;

  // Glowing horizontal accent divider above quote
  const divGrad = ctx.createLinearGradient(width / 2 - 120, cy, width / 2 + 120, cy);
  divGrad.addColorStop(0, 'rgba(0,0,0,0)');
  divGrad.addColorStop(0.5, secondaryHex);
  divGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = divGrad;
  ctx.fillRect(width / 2 - 120, cy, 240, 3);
  cy += 28;

  // Quote lines
  ctx.save();
  ctx.font = quoteFont;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 18;
  for (const line of qLines) {
    fillTextCenteredExact(ctx, line, width / 2, cy + lineH / 2, maxTextW);
    cy += lineH;
  }
  ctx.restore();

  cy += 26;

  // Character attribution pill + anime name
  const charName = (config.characterName || 'شخصية الأنمي').trim();
  ctx.save();
  ctx.font = `900 ${isSquare ? 26 : 31}px ${displayFont}`;
  ctx.fillStyle = secondaryHex;
  ctx.textBaseline = 'middle';
  fillTextCenteredExact(ctx, `— ${truncateTextToWidth(ctx, charName, maxTextW - 60)}`, width / 2, cy + 20, maxTextW);
  ctx.restore();
  cy += 46;

  const animeMeta = [config.animeTitle.trim(), config.episodeLabel?.trim()]
    .filter(Boolean)
    .join(' · ');
  if (animeMeta) {
    ctx.save();
    ctx.font = `700 ${isSquare ? 19 : 22}px ${bodyFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.84)';
    ctx.textBaseline = 'middle';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, animeMeta, maxTextW - 40),
      width / 2,
      cy + 16,
      maxTextW
    );
    ctx.restore();
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolved,
  });

  return canvasToPngResult(canvas);
}

export async function renderEpisodeAlertCanvas(
  config: EpisodeAlertCardConfig
): Promise<{ blob: Blob; dataUrl: string }> {
  await ensureStudioFontsLoaded();
  const { width, height } = getCanvasDimensions(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const isDelay = config.mode === 'delay';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const accentHex = isDelay ? '#DC2626' : '#10B981';
  const highlightHex = isDelay ? '#FCA5A5' : '#F2D27A';
  const scrimPower = Math.max(0.2, Math.min(1, resolved.scrimOpacity ?? 0.8));
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  const { canvas, ctx } = createStudioCanvas(config.aspect);
  const heroImg = await loadImageSmart(config.imageUrl || undefined);

  await paintStudioBackground(ctx, width, height, resolved.theme, resolved);

  if (heroImg && heroImg.width > 0 && heroImg.height > 0) {
    drawImageCoverFocal(ctx, heroImg, 0, 0, width, height, resolved, 0.2);
    const fade = ctx.createLinearGradient(0, 0, 0, height);
    fade.addColorStop(0, `rgba(9, 11, 16, ${0.42 * scrimPower})`);
    fade.addColorStop(0.45, `rgba(9, 11, 16, ${0.65 * scrimPower})`);
    fade.addColorStop(0.75, `rgba(9, 11, 16, ${Math.min(0.96, 0.92 * scrimPower + 0.06)})`);
    fade.addColorStop(1, 'rgba(9, 11, 16, 0.98)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, height);
  }

  // Top Alert Ribbon (editable and hideable)
  const showRibbon = config.showRibbon !== false;
  const ribbonH = showRibbon ? (isSquare ? 68 : 78) : 0;
  if (showRibbon) {
    drawDiagonalAlertBand(
      ctx,
      width,
      ribbonH,
      isDelay ? '#B91C1C' : '#047857',
      isDelay ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.1)'
    );
    const defaultRibbon = isDelay
      ? '🚨 تنبيه عاجل · تأجيل عرض الحلقة'
      : '🔔 موعد نزول الحلقة الجديدة';
    const ribbonLabel = config.ribbonText?.trim() || defaultRibbon;
    ctx.save();
    ctx.font = `900 ${isSquare ? 26 : 30}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    fillTextCenteredExact(ctx, ribbonLabel, width / 2, ribbonH / 2 + 1, width - 60);
    ctx.restore();
  }

  await drawEditorialBrandLogo(
    ctx,
    width,
    ribbonH + (isSquare ? 18 : 26),
    isSquare ? 88 : 108,
    config.brand.customLogoUrl,
    resolved
  );

  // Episode giant pill on opposite side of logo
  const showEpisodeBadge = config.showEpisodeBadge !== false && Boolean(config.episodeNumber.trim());
  if (showEpisodeBadge && resolved.logoPosition !== 'top_left') {
    const epBadgeText = config.episodeNumber.trim();
    drawBadgePill(ctx, epBadgeText, 48, ribbonH + (isSquare ? 38 : 54), 'left', {
      bg: hexToRgba(accentHex, 0.9),
      border: highlightHex,
      textColor: '#FFFFFF',
      fontSize: isSquare ? 19 : 22,
      height: 46,
      fontFamily: displayFont,
    });
  } else if (showEpisodeBadge && resolved.logoPosition === 'top_left') {
    const epBadgeText = config.episodeNumber.trim();
    drawBadgePill(ctx, epBadgeText, width - 48, ribbonH + (isSquare ? 38 : 54), 'right', {
      bg: hexToRgba(accentHex, 0.9),
      border: highlightHex,
      textColor: '#FFFFFF',
      fontSize: isSquare ? 19 : 22,
      height: 46,
      fontFamily: displayFont,
    });
  }

  const footerVariant = config.footerVariant ?? 'compact';
  const footerReserve = resolved.showFooter ? (footerVariant === 'compact' ? 76 : 104) : 40;
  const padX = isSquare ? 52 : 62;
  const maxW = width - padX * 2;
  const rightX = width - padX;
  const align = config.textAlign ?? 'right';

  const drawAlignedLine = (text: string, y: number, limitW = maxW) => {
    if (align === 'center') {
      fillTextCenteredExact(ctx, text, width / 2, y, limitW);
    } else if (align === 'left') {
      ctx.save();
      ctx.textAlign = 'left';
      ctx.fillText(truncateTextToWidth(ctx, text, limitW), padX, y, limitW);
      ctx.restore();
    } else {
      fillTextRightExact(ctx, text, rightX, y, limitW);
    }
  };

  // Deduplication guards so identical strings never repeat on the card
  const normCmp = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  const rawTitle = config.animeTitle.trim() || 'عنوان الأنمي';
  const rawHeadline = config.headline.trim();
  const effectiveHeadline =
    rawHeadline && normCmp(rawHeadline) !== normCmp(rawTitle) ? rawHeadline : '';

  const rawEnglish = config.englishTitle?.trim() || '';
  const showEnglish =
    config.showEnglishTitle !== false &&
    Boolean(rawEnglish) &&
    normCmp(rawEnglish) !== normCmp(rawTitle) &&
    !/^[:\d\s]+$/.test(rawEnglish);

  const showDateBox = config.showDateBox !== false;
  const showNote = config.showNote !== false;
  const showCta = config.showCta !== false && Boolean(config.ctaText?.trim());
  const rawSource = config.sourceText?.trim() || '';
  const showSource = config.showSource !== false && Boolean(rawSource);

  const hlLines = effectiveHeadline ? wrapTextLines(ctx, effectiveHeadline, maxW, 2) : [];
  const titleLines = wrapTextLines(ctx, rawTitle, maxW, 2);

  const bottomLimit = height - footerReserve - 24;
  const hlFontSize = isSquare ? 30 : isStory ? 44 : 36;
  const titleFontSize = isSquare ? 38 : isStory ? 54 : 46;
  const hlLineH = Math.round(hlFontSize * 1.38);
  const titleLineH = Math.round(titleFontSize * 1.32);

  const cardH = showDateBox ? (isDelay ? (isSquare ? 148 : 172) : isSquare ? 124 : 146) : 0;
  const cleanedNote = showNote ? (config.noteText?.trim() || '') : '';
  const noteLines =
    cleanedNote &&
    (!showCta || normCmp(cleanedNote) !== normCmp(config.ctaText?.trim() || ''))
      ? wrapTextLines(ctx, cleanedNote, maxW - 24, 3)
      : [];

  const totalBlockH =
    (hlLines.length > 0 ? hlLines.length * hlLineH + 12 : 0) +
    titleLines.length * titleLineH +
    (showEnglish ? 34 : 0) +
    (showDateBox ? 24 + cardH + 20 : 20) +
    (noteLines.length > 0 ? noteLines.length * 32 + 10 : 0) +
    (showCta ? 40 : 0) +
    (showSource ? 26 : 0);

  let cy = Math.max(ribbonH + 140, bottomLimit - totalBlockH);
  ctx.textBaseline = 'middle';

  // Kicker headline
  if (hlLines.length > 0) {
    ctx.font = `800 ${hlFontSize}px ${displayFont}`;
    ctx.fillStyle = highlightHex;
    for (const line of hlLines) {
      drawAlignedLine(line, cy + hlLineH / 2, maxW);
      cy += hlLineH;
    }
    cy += 10;
  }

  // Anime Title
  ctx.font = `900 ${titleFontSize}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  for (const line of titleLines) {
    drawAlignedLine(line, cy + titleLineH / 2, maxW);
    cy += titleLineH;
  }

  // Optional English / Subtitle (only if distinct from main title)
  if (showEnglish) {
    ctx.font = `600 ${isSquare ? 18 : 21}px ${bodyFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    const engDisplay = isolateLtr(truncateTextToWidth(ctx, rawEnglish, maxW));
    drawAlignedLine(engDisplay, cy + 16, maxW);
    cy += 34;
  }

  cy += showDateBox ? 22 : 16;

  // Date Comparison / Schedule Box
  if (showDateBox) {
    ctx.save();
    ctx.fillStyle = 'rgba(13, 17, 25, 0.9)';
    ctx.strokeStyle = hexToRgba(accentHex, 0.95);
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, padX, cy, maxW, cardH, Math.min(20, resolved.cardRadius + 2));
    ctx.fill();
    ctx.stroke();

    if (isDelay) {
      const colW = (maxW - 84) / 2;
      const rightColCenter = padX + maxW - 24 - colW / 2;
      const leftColCenter = padX + 24 + colW / 2;
      const prevLabel = config.previousDateLabel?.trim() || 'الموعد السابق';
      const newLabel = config.primaryDateLabel?.trim() || 'الموعد الجديد';

      // Right column: Old date crossed out
      ctx.font = `700 ${isSquare ? 16 : 19}px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      fillTextCenteredExact(ctx, prevLabel, rightColCenter, cy + cardH * 0.28, colW);

      const rawPrev = config.previousDate?.trim() || '';
      const oldStr = rawPrev && rawPrev !== prevLabel ? rawPrev : 'غير محدد';
      ctx.font = `800 ${isSquare ? 24 : 29}px ${displayFont}`;
      ctx.fillStyle = '#94A3B8';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, oldStr, colW - 16),
        rightColCenter,
        cy + cardH * 0.62,
        colW
      );
      if (oldStr !== 'غير محدد') {
        const oldW = Math.min(colW - 20, ctx.measureText(oldStr).width + 14);
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(rightColCenter - oldW / 2, cy + cardH * 0.62);
        ctx.lineTo(rightColCenter + oldW / 2, cy + cardH * 0.62);
        ctx.stroke();
      }

      // Arrow center
      ctx.font = `900 ${isSquare ? 34 : 42}px ${displayFont}`;
      ctx.fillStyle = '#FCA5A5';
      fillTextCenteredExact(ctx, '←', width / 2, cy + cardH * 0.56, 60);

      // Left column: New date glowing
      ctx.font = `700 ${isSquare ? 16 : 19}px ${bodyFont}`;
      ctx.fillStyle = '#FCA5A5';
      fillTextCenteredExact(ctx, newLabel, leftColCenter, cy + cardH * 0.28, colW);
      ctx.font = `900 ${isSquare ? 26 : 31}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, config.primaryDate.trim() || 'يُعلن لاحقاً', colW - 12),
        leftColCenter,
        cy + cardH * 0.62,
        colW
      );
    } else {
      const halfW = maxW / 2;
      const rightLabel = config.previousDateLabel?.trim() || 'يوم وموعد العرض';
      const leftLabel = config.primaryDateLabel?.trim() || 'التوقيت / الحالة';

      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(width / 2, cy + 20);
      ctx.lineTo(width / 2, cy + cardH - 20);
      ctx.stroke();

      ctx.font = `700 ${isSquare ? 16 : 19}px ${bodyFont}`;
      ctx.fillStyle = '#6EE7B7';
      fillTextCenteredExact(ctx, rightLabel, padX + halfW * 1.5, cy + cardH * 0.3, halfW - 24);
      ctx.font = `900 ${isSquare ? 27 : 32}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, config.primaryDate.trim() || 'الأحد القادم', halfW - 28),
        padX + halfW * 1.5,
        cy + cardH * 0.66,
        halfW - 28
      );

      ctx.font = `700 ${isSquare ? 16 : 19}px ${bodyFont}`;
      ctx.fillStyle = '#F2D27A';
      fillTextCenteredExact(ctx, leftLabel, padX + halfW * 0.5, cy + cardH * 0.3, halfW - 24);
      ctx.font = `900 ${isSquare ? 25 : 30}px ${displayFont}`;
      ctx.fillStyle = '#FFFFFF';
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, config.airTimeLabel?.trim() || 'متاح فور الصدور', halfW - 28),
        padX + halfW * 0.5,
        cy + cardH * 0.66,
        halfW - 28
      );
    }
    ctx.restore();
    cy += cardH + 20;
  }

  if (noteLines.length > 0) {
    ctx.font = `600 ${isSquare ? 18 : 21}px ${bodyFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (const line of noteLines) {
      drawAlignedLine(line, cy + 16, maxW);
      cy += 32;
    }
    cy += 8;
  }

  if (showCta) {
    ctx.font = `800 ${isSquare ? 18 : 21}px ${displayFont}`;
    ctx.fillStyle = highlightHex;
    drawAlignedLine(config.ctaText!.trim(), cy + 18, maxW);
    cy += 40;
  }

  if (showSource) {
    const formattedSource = /^المصدر\s*[:：]/.test(rawSource)
      ? rawSource
      : `المصدر: ${rawSource}`;
    ctx.font = `600 ${isSquare ? 14 : 16}px ${bodyFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    drawAlignedLine(formattedSource, cy + 12, maxW);
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    tagline: config.footerTagline,
    accentHex,
    variant: footerVariant,
    style: resolved,
  });

  return canvasToPngResult(canvas);
}

export async function renderBeforeAfterForecastCanvas(
  config: BeforeAfterForecastConfig
): Promise<{ blob: Blob; dataUrl: string }> {
  await ensureStudioFontsLoaded();
  const { width, height } = getCanvasDimensions(config.aspect);
  const isStory = config.aspect === 'story_9x16';
  const isSquare = config.aspect === 'square_1x1';
  const resolved = resolveStudioStyle(config.theme, config.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = resolved.accentHex || palette.accentHex;
  const secondaryHex = palette.secondaryHex || '#D4AF37';
  const scrimPower = Math.max(0.2, Math.min(1, resolved.scrimOpacity ?? 0.8));
  const displayFont = getDisplayFontForPreset(resolved.fontPreset);
  const bodyFont = getBodyFontForPreset(resolved.fontPreset);

  const { canvas, ctx } = createStudioCanvas(config.aspect);
  await paintStudioBackground(ctx, width, height, resolved.theme, resolved);

  const [imgBefore, imgAfter] = await Promise.all([
    loadImageSmart(config.beforeImageUrl || undefined),
    loadImageSmart(config.afterImageUrl || config.beforeImageUrl || undefined),
  ]);

  const footerReserve = resolved.showFooter ? 92 : 36;
  const padX = isSquare ? 44 : 52;
  const contentW = width - padX * 2;
  const rightX = width - padX;

  if (config.mode === 'forecast') {
    // Hero full-bleed backdrop + 3 numbered prediction points
    const bgImg = imgAfter || imgBefore;
    if (bgImg && bgImg.width > 0 && bgImg.height > 0) {
      drawImageCoverFocal(ctx, bgImg, 0, 0, width, height, resolved, 0.22);
      const fade = ctx.createLinearGradient(0, 0, 0, height);
      fade.addColorStop(0, `rgba(9,11,16,${0.48 * scrimPower})`);
      fade.addColorStop(0.38, `rgba(9,11,16,${0.72 * scrimPower})`);
      fade.addColorStop(1, 'rgba(9,11,16,0.97)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, width, height);
    }

    const logoH = await drawEditorialBrandLogo(
      ctx,
      width,
      isSquare ? 24 : 36,
      isSquare ? 88 : 108,
      config.brand.customLogoUrl,
      resolved
    );
    if (resolved.logoPosition !== 'top_left') {
      drawBadgePill(
        ctx,
        config.badgeText || 'توقعات الحلقة القادمة',
        padX,
        isSquare ? 46 : 64,
        'left',
        {
          bg: hexToRgba(accentHex, 0.34),
          border: secondaryHex,
          textColor: '#FFFFFF',
          fontSize: isSquare ? 16 : 18,
          height: 40,
          fontFamily: displayFont,
        }
      );
    }

    let cy = Math.max(isSquare ? 142 : 176, (isSquare ? 24 : 36) + logoH + 26);

    ctx.font = `900 ${isSquare ? 34 : isStory ? 48 : 42}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    const hlLines = wrapTextLines(ctx, config.headline || 'ماذا سيحدث في الحلقة القادمة؟', contentW, 2);
    for (const line of hlLines) {
      fillTextRightExact(ctx, line, rightX, cy + 26, contentW);
      cy += isSquare ? 48 : 58;
    }

    ctx.font = `700 ${isSquare ? 20 : 24}px ${bodyFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextRightExact(ctx, truncateTextToWidth(ctx, config.animeTitle || 'عنوان الأنمي', contentW), rightX, cy + 16, contentW);
    cy += isSquare ? 44 : 58;

    const points = (config.predictionPoints ?? []).filter((p) => p.trim()).slice(0, 4);
    const activePoints =
      points.length > 0
        ? points
        : ['ظهور شخصية جديدة قد تقلب موازين القتال', 'كشف سر مهم عن ماضي البطل', 'نهاية صادمة تمهد للآرك القادم'];

    const availH = height - footerReserve - cy - (config.ctaText ? 70 : 24);
    const gap = isSquare ? 16 : 22;
    const cardH = Math.min(isStory ? 180 : 148, Math.floor((availH - gap * (activePoints.length - 1)) / activePoints.length));

    activePoints.forEach((pt, idx) => {
      const y = cy + idx * (cardH + gap);
      ctx.save();
      ctx.fillStyle = 'rgba(15, 20, 30, 0.88)';
      ctx.strokeStyle = hexToRgba(idx === 0 ? secondaryHex : accentHex, 0.72);
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, padX, y, contentW, cardH, Math.min(18, resolved.cardRadius));
      ctx.fill();
      ctx.stroke();

      // Number circle on right
      const circleR = isSquare ? 28 : 34;
      const cx = rightX - 24 - circleR;
      const midY = y + cardH / 2;
      ctx.beginPath();
      ctx.arc(cx, midY, circleR, 0, Math.PI * 2);
      ctx.fillStyle = idx === 0 ? secondaryHex : accentHex;
      ctx.fill();

      ctx.font = `900 ${isSquare ? 24 : 28}px ${displayFont}`;
      ctx.fillStyle = idx === 0 ? '#101318' : '#FFFFFF';
      fillTextCenteredExact(ctx, String(idx + 1), cx, midY + 1, circleR * 2);

      // Prediction text
      const textRight = cx - circleR - 22;
      const textW = textRight - (padX + 24);
      const ptFontSize = isSquare ? 21 : isStory ? 26 : 24;
      ctx.font = `800 ${ptFontSize}px ${bodyFont}`;
      ctx.fillStyle = '#FFFFFF';
      const pLines = wrapTextLines(ctx, pt, textW, 2);
      const pLineH = Math.round(ptFontSize * 1.44);
      let py = midY - ((pLines.length - 1) * pLineH) / 2;
      for (const pl of pLines) {
        fillTextRightExact(ctx, pl, textRight, py, textW);
        py += pLineH;
      }
      ctx.restore();
    });

    if (config.ctaText?.trim()) {
      ctx.font = `800 ${isSquare ? 20 : 23}px ${displayFont}`;
      ctx.fillStyle = secondaryHex;
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, config.ctaText.trim(), contentW),
        width / 2,
        height - footerReserve - 28,
        contentW
      );
    }
  } else {
    // BEFORE / AFTER split comparison
    const logoH = await drawEditorialBrandLogo(
      ctx,
      width,
      isSquare ? 20 : 30,
      isSquare ? 82 : 102,
      config.brand.customLogoUrl,
      resolved
    );
    if (resolved.logoPosition !== 'top_left') {
      drawBadgePill(
        ctx,
        config.badgeText || 'مقارنة قبل / بعد',
        padX,
        isSquare ? 38 : 54,
        'left',
        {
          bg: hexToRgba(accentHex, 0.34),
          border: secondaryHex,
          textColor: '#FFFFFF',
          fontSize: isSquare ? 16 : 18,
          height: 40,
          fontFamily: displayFont,
        }
      );
    }

    let cy = Math.max(isSquare ? 120 : 152, (isSquare ? 20 : 30) + logoH + 14);
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${isSquare ? 32 : 40}px ${displayFont}`;
    ctx.fillStyle = '#FFFFFF';
    fillTextCenteredExact(
      ctx,
      truncateTextToWidth(ctx, config.headline || config.animeTitle || 'تطور مذهل', contentW),
      width / 2,
      cy + 20,
      contentW
    );
    cy += isSquare ? 46 : 56;

    const noteReserve = (config.beforeText || config.afterText ? 110 : 18) + (config.ctaText ? 48 : 0);
    const frameH = Math.max(300, height - footerReserve - cy - noteReserve);
    const colGap = 16;
    const colW = (contentW - colGap) / 2;

    // Right column: BEFORE
    const beforeX = padX + colW + colGap;
    ctx.save();
    drawRoundedRect(ctx, beforeX, cy, colW, frameH, Math.min(20, resolved.cardRadius));
    ctx.clip();
    if (imgBefore) {
      drawImageCoverFocal(ctx, imgBefore, beforeX, cy, colW, frameH, resolved, 0.22);
    } else {
      ctx.fillStyle = '#1E2430';
      ctx.fillRect(beforeX, cy, colW, frameH);
    }
    const bShade = ctx.createLinearGradient(0, cy + frameH * 0.55, 0, cy + frameH);
    bShade.addColorStop(0, 'rgba(0,0,0,0)');
    bShade.addColorStop(1, `rgba(10,12,18,${Math.min(0.95, 0.85 * scrimPower + 0.1)})`);
    ctx.fillStyle = bShade;
    ctx.fillRect(beforeX, cy, colW, frameH);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, beforeX, cy, colW, frameH, Math.min(20, resolved.cardRadius));
    ctx.stroke();

    drawBadgePill(ctx, config.beforeLabel || 'قبل', beforeX + colW - 16, cy + 16, 'right', {
      bg: 'rgba(15, 23, 42, 0.9)',
      border: '#94A3B8',
      textColor: '#E2E8F0',
      fontSize: isSquare ? 18 : 20,
      height: 40,
      fontFamily: displayFont,
    });

    // Left column: AFTER
    const afterX = padX;
    ctx.save();
    drawRoundedRect(ctx, afterX, cy, colW, frameH, Math.min(20, resolved.cardRadius));
    ctx.clip();
    if (imgAfter) {
      drawImageCoverFocal(ctx, imgAfter, afterX, cy, colW, frameH, resolved, 0.22);
    } else {
      ctx.fillStyle = '#261420';
      ctx.fillRect(afterX, cy, colW, frameH);
    }
    const aShade = ctx.createLinearGradient(0, cy + frameH * 0.55, 0, cy + frameH);
    aShade.addColorStop(0, 'rgba(0,0,0,0)');
    aShade.addColorStop(1, `rgba(10,12,18,${Math.min(0.95, 0.85 * scrimPower + 0.1)})`);
    ctx.fillStyle = aShade;
    ctx.fillRect(afterX, cy, colW, frameH);
    ctx.restore();
    ctx.strokeStyle = secondaryHex;
    ctx.lineWidth = 3.5;
    drawRoundedRect(ctx, afterX, cy, colW, frameH, Math.min(20, resolved.cardRadius));
    ctx.stroke();

    drawBadgePill(ctx, config.afterLabel || 'بعد', afterX + 16, cy + 16, 'left', {
      bg: accentHex,
      border: secondaryHex,
      textColor: '#FFFFFF',
      fontSize: isSquare ? 18 : 20,
      height: 40,
      fontFamily: displayFont,
    });

    // Central glowing arrow emblem
    const emblemR = isSquare ? 34 : 40;
    ctx.save();
    ctx.beginPath();
    ctx.arc(width / 2, cy + frameH / 2, emblemR, 0, Math.PI * 2);
    ctx.fillStyle = '#101318';
    ctx.fill();
    ctx.strokeStyle = secondaryHex;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.font = `900 ${isSquare ? 30 : 36}px ${displayFont}`;
    ctx.fillStyle = secondaryHex;
    fillTextCenteredExact(ctx, '←', width / 2, cy + frameH / 2 + 2, emblemR * 2);
    ctx.restore();

    // Captions below each frame
    const capY = cy + frameH + 18;
    if (config.beforeText?.trim()) {
      ctx.font = `700 ${isSquare ? 18 : 21}px ${bodyFont}`;
      ctx.fillStyle = '#CBD5E1';
      const bLines = wrapTextLines(ctx, config.beforeText.trim(), colW - 12, 2);
      bLines.forEach((l, i) =>
        fillTextCenteredExact(ctx, l, beforeX + colW / 2, capY + 18 + i * 28, colW - 12)
      );
    }
    if (config.afterText?.trim()) {
      ctx.font = `800 ${isSquare ? 18 : 21}px ${bodyFont}`;
      ctx.fillStyle = '#FFFFFF';
      const aLines = wrapTextLines(ctx, config.afterText.trim(), colW - 12, 2);
      aLines.forEach((l, i) =>
        fillTextCenteredExact(ctx, l, afterX + colW / 2, capY + 18 + i * 28, colW - 12)
      );
    }

    if (config.ctaText?.trim()) {
      ctx.font = `800 ${isSquare ? 19 : 22}px ${displayFont}`;
      ctx.fillStyle = secondaryHex;
      fillTextCenteredExact(
        ctx,
        truncateTextToWidth(ctx, config.ctaText.trim(), contentW),
        width / 2,
        height - footerReserve - 26,
        contentW
      );
    }
  }

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolved,
  });

  return canvasToPngResult(canvas);
}
