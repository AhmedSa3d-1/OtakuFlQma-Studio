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
  loadImageSmart,
  OFFICIAL_LOGO_URL,
  paintStudioBackground,
  truncateTextToWidth,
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

export interface EpisodeScorePoint {
  episode: number;
  score: number; // 0..10
  note?: string;
}

export interface SeasonEpisodesChartConfig {
  animeTitle: string;
  seasonSubtitle?: string;
  platformLabel: string;
  imageUrl?: string | null;
  episodes: EpisodeScorePoint[];
  aspect: SocialAspectPreset;
  theme: StudioThemeId;
  style?: Partial<StudioStyleConfig>;
  brand: StudioBrandOptions;
}

function drawGoldStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  fill: string
): void {
  const innerR = outerR * 0.45;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

export function buildSeasonEpisodesCaption(
  config: SeasonEpisodesChartConfig,
  socialHandle = '@OtakuFlQma'
): string {
  const valid = config.episodes.filter((e) => Number.isFinite(e.score) && e.score > 0);
  const avg =
    valid.length > 0
      ? (valid.reduce((acc, e) => acc + e.score, 0) / valid.length).toFixed(2)
      : '—';
  const best = valid.reduce<EpisodeScorePoint | null>(
    (max, cur) => (!max || cur.score > max.score ? cur : max),
    null
  );
  return [
    `📈 منحنى تقييمات حلقات: ${config.animeTitle} (${config.platformLabel})`,
    best ? `🏆 أعلى حلقة تقييماً: الحلقة ${best.episode} بتقييم ${best.score.toFixed(1)}/10` : '',
    `⭐ متوسط الموسم: ${avg}/10 (${valid.length} حلقة)`,
    '',
    'ما أفضل حلقة شاهدتموها في هذا الموسم؟ شاركونا رأيكم!',
    `${socialHandle} · #تقييمات_الأنمي #حلقات_الأسبوع`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function renderSeasonEpisodesChartCanvas(
  config: SeasonEpisodesChartConfig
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

  const heroImg = await loadImageSmart(config.imageUrl || undefined);
  if (heroImg && heroImg.width > 0 && heroImg.height > 0) {
    drawImageCoverFocal(ctx, heroImg, 0, 0, width, height, resolved, 0.22);
    const fade = ctx.createLinearGradient(0, 0, 0, height);
    fade.addColorStop(0, `rgba(9, 11, 16, ${0.58 * scrimPower})`);
    fade.addColorStop(0.4, `rgba(9, 11, 16, ${0.84 * scrimPower})`);
    fade.addColorStop(1, 'rgba(9, 11, 16, 0.98)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, height);
  }

  const padX = isSquare ? 48 : 56;
  const contentW = width - padX * 2;
  const rightX = width - padX;
  const footerReserve = resolved.showFooter ? 90 : 36;

  // Header Logo
  let headerBottom = isSquare ? 50 : 64;
  if (resolved.showLogo) {
    const logoImg = await loadImageSmart(config.brand.customLogoUrl || OFFICIAL_LOGO_URL);
    const logoScale = Math.max(0.6, Math.min(1.8, resolved.logoScale ?? 1));
    const baseH = isSquare ? 88 : 108;
    const effH = baseH * logoScale;
    const effW = 280 * logoScale;
    if (logoImg && logoImg.width > 0 && logoImg.height > 0) {
      const sc = Math.min(effW / logoImg.width, effH / logoImg.height);
      const dw = logoImg.width * sc;
      const dh = logoImg.height * sc;
      const topY = isSquare ? 20 : 28;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 14;
      ctx.drawImage(logoImg, width - padX - dw, Math.max(8, topY + (baseH - dh) / 2), dw, dh);
      ctx.restore();
      headerBottom = topY + Math.max(baseH, dh) + 14;
    }
  }

  // Platform Tag on left
  ctx.save();
  ctx.font = `800 ${isSquare ? 16 : 18}px ${displayFont}`;
  const platText = config.platformLabel || 'IMDb';
  const pw = Math.max(118, ctx.measureText(platText).width + 40);
  ctx.fillStyle = hexToRgba(accentHex, 0.34);
  ctx.strokeStyle = secondaryHex;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, padX, isSquare ? 42 : 58, pw, 40, 20);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  fillTextCenteredExact(ctx, platText, padX + pw / 2, (isSquare ? 42 : 58) + 21, pw - 14);
  ctx.restore();

  let cy = headerBottom + 8;

  // Title + Subtitle
  ctx.font = `900 ${isSquare ? 32 : isStory ? 44 : 38}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  fillTextRightExact(
    ctx,
    truncateTextToWidth(ctx, config.animeTitle || 'تقييمات حلقات الموسم', contentW),
    rightX,
    cy + 20,
    contentW
  );
  cy += isSquare ? 42 : 50;

  ctx.font = `700 ${isSquare ? 17 : 20}px ${bodyFont}`;
  ctx.fillStyle = secondaryHex;
  fillTextRightExact(
    ctx,
    truncateTextToWidth(ctx, config.seasonSubtitle || 'منحنى تقييم الحلقات حلقة بحلقة', contentW),
    rightX,
    cy + 12,
    contentW
  );
  cy += isSquare ? 36 : 46;

  // Compute Stats
  const eps = config.episodes.slice(0, 24);
  const valid = eps.filter((e) => Number.isFinite(e.score) && e.score > 0);
  const avgVal = valid.length > 0 ? valid.reduce((a, b) => a + b.score, 0) / valid.length : 0;
  const bestEp = valid.reduce<EpisodeScorePoint | null>(
    (m, c) => (!m || c.score > m.score ? c : m),
    null
  );
  const minEp = valid.reduce<EpisodeScorePoint | null>(
    (m, c) => (!m || c.score < m.score ? c : m),
    null
  );

  // 3-stat strip
  const statsH = isSquare ? 82 : 96;
  const statGap = 14;
  const statW = (contentW - statGap * 2) / 3;
  const statCards = [
    {
      label: 'متوسط الموسم',
      value: valid.length > 0 ? avgVal.toFixed(2) : '—',
      color: '#FFFFFF',
      border: 'rgba(255,255,255,0.2)',
    },
    {
      label: bestEp ? `الأعلى (ح ${bestEp.episode})` : 'أعلى حلقة',
      value: bestEp ? bestEp.score.toFixed(1) : '—',
      color: '#F2D27A',
      border: secondaryHex,
    },
    {
      label: minEp ? `الأقل (ح ${minEp.episode})` : 'أقل حلقة',
      value: minEp ? minEp.score.toFixed(1) : '—',
      color: '#FB7185',
      border: hexToRgba(accentHex, 0.72),
    },
  ];
  statCards.forEach((s, idx) => {
    const sx = rightX - (idx + 1) * statW - idx * statGap;
    ctx.save();
    ctx.fillStyle = 'rgba(13, 17, 26, 0.88)';
    ctx.strokeStyle = s.border;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, sx, cy, statW, statsH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.font = `700 ${isSquare ? 14 : 16}px ${bodyFont}`;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    fillTextCenteredExact(ctx, s.label, sx + statW / 2, cy + statsH * 0.3, statW - 14);

    ctx.font = `900 ${isSquare ? 30 : 36}px ${displayFont}`;
    ctx.fillStyle = s.color;
    fillTextCenteredExact(ctx, s.value, sx + statW / 2, cy + statsH * 0.68, statW - 14);
    ctx.restore();
  });
  cy += statsH + (isSquare ? 20 : 28);

  // Chart Card Container
  const chartBoxH = Math.max(300, height - footerReserve - cy - (isStory ? 60 : 18));
  ctx.save();
  ctx.fillStyle = 'rgba(11, 14, 22, 0.9)';
  ctx.strokeStyle = hexToRgba(secondaryHex, 0.35);
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, padX, cy, contentW, chartBoxH, Math.min(24, resolved.cardRadius + 4));
  ctx.fill();
  ctx.stroke();

  const innerLeft = padX + 64;
  const innerRight = padX + contentW - 36;
  const innerTop = cy + 54;
  const innerBottom = cy + chartBoxH - 66;
  const plotW = Math.max(120, innerRight - innerLeft);
  const plotH = Math.max(120, innerBottom - innerTop);

  // Dynamic Y axis bounds (keep zoomed in so variations pop!)
  const rawMin = minEp ? minEp.score : 6;
  const rawMax = bestEp ? bestEp.score : 10;
  const yMin = Math.max(0, Math.floor((rawMin - 0.8) * 2) / 2);
  const yMax = Math.min(10, Math.max(yMin + 1.5, Math.ceil((rawMax + 0.4) * 2) / 2));

  const yForScore = (s: number) => {
    const ratio = (s - yMin) / Math.max(0.1, yMax - yMin);
    return innerBottom - Math.max(0, Math.min(1, ratio)) * plotH;
  };

  // Horizontal grid lines
  const gridSteps = 4;
  ctx.font = `700 15px ${bodyFont}`;
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= gridSteps; i++) {
    const val = yMin + ((yMax - yMin) * i) / gridSteps;
    const gy = yForScore(val);
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(innerLeft, gy);
    ctx.lineTo(innerRight, gy);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.textAlign = 'right';
    ctx.fillText(val.toFixed(1), innerLeft - 14, gy);
  }

  // Average dashed line
  if (valid.length > 0) {
    const avgY = yForScore(avgVal);
    ctx.save();
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = hexToRgba(secondaryHex, 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(innerLeft, avgY);
    ctx.lineTo(innerRight, avgY);
    ctx.stroke();
    ctx.restore();
  }

  // Compute point coords (LTR chronological episode order)
  const pts = eps.map((ep, idx) => {
    const x =
      eps.length === 1
        ? innerLeft + plotW / 2
        : innerLeft + (idx / (eps.length - 1)) * plotW;
    return {
      ...ep,
      x,
      y: yForScore(ep.score),
    };
  });

  if (pts.length >= 2) {
    // Glowing area fill under curve
    const areaGrad = ctx.createLinearGradient(0, innerTop, 0, innerBottom);
    areaGrad.addColorStop(0, hexToRgba(accentHex, 0.45));
    areaGrad.addColorStop(1, hexToRgba(accentHex, 0.02));
    ctx.beginPath();
    ctx.moveTo(pts[0].x, innerBottom);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(pts[pts.length - 1].x, innerBottom);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Glowing line stroke
    ctx.save();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // Episode dots, scores & X labels
  const showAllScoreLabels = pts.length <= 14;
  pts.forEach((p, idx) => {
    const isBest = bestEp && p.episode === bestEp.episode && p.score === bestEp.score;
    const isMin = minEp && p.episode === minEp.episode && p.score === minEp.score;

    // Outer glow dot
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, isBest ? 11 : 7.5, 0, Math.PI * 2);
    ctx.fillStyle = isBest ? secondaryHex : isMin ? '#FB7185' : '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0D111A';
    ctx.stroke();
    ctx.restore();

    if (isBest) {
      drawGoldStar(ctx, p.x, p.y - 26, 11, '#F2D27A');
    }

    if (showAllScoreLabels || isBest || isMin || idx === 0 || idx === pts.length - 1) {
      ctx.font = `800 ${isBest ? 19 : 15}px ${displayFont}`;
      ctx.fillStyle = isBest ? '#F2D27A' : isMin ? '#FDA4AF' : '#FFFFFF';
      fillTextCenteredExact(ctx, p.score.toFixed(1), p.x, p.y + (isBest ? -44 : -22), 54);
    }

    // X-axis label
    if (pts.length <= 14 || idx % 2 === 0 || idx === pts.length - 1) {
      ctx.font = `700 14px ${bodyFont}`;
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      fillTextCenteredExact(ctx, `ح${p.episode}`, p.x, innerBottom + 28, 44);
    }
  });

  ctx.font = `700 14px ${bodyFont}`;
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  fillTextCenteredExact(ctx, 'رقم الحلقة ←', innerLeft + plotW / 2, cy + chartBoxH - 18, 220);
  ctx.restore();

  drawStudioFooter(ctx, width, height, {
    handle: config.brand.socialHandle,
    platforms: config.brand.socialPlatforms,
    style: resolved,
  });

  return canvasToPngResult(canvas);
}
