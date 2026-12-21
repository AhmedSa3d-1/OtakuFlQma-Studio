import type { AnimeItem, CommunityStats, WeekdayKey } from '../types/anime';
import { getDisplayTitle } from './animeFilter';
import {
  computeScheduleCanvasHeight,
  computeScheduleCardLayout,
  getScheduleDayHeading,
  getScheduleTimeLabel,
  type ScheduleGraphicFormat,
  type ScheduleGraphicLayout,
} from './scheduleImage';
import { CATEGORY_LABELS_AR } from './season';
import { computeStoryGridLayout, type StoryLayoutMode } from './storyLayout';
import { paintStudioBackground } from './canvasHelpers';
import type { StudioStyleConfig, StudioThemeId } from './socialStudioTypes';

export type StoryBackgroundTheme = 'obsidian' | 'crimson' | 'gold';

export interface StoryRenderOptions {
  items: AnimeItem[];
  seasonLabelAr: string;
  seasonLabelEn: string;
  layoutMode: StoryLayoutMode;
  backgroundTheme: StoryBackgroundTheme;
  showTitles: boolean;
  showCount: boolean;
  customLogoUrl?: string | null;
  socialHandle?: string;
  socialPlatforms?: string[];
}

export interface CommunityGraphicOptions {
  stats: CommunityStats;
  seasonLabelAr: string;
  seasonLabelEn: string;
  format: 'post_1080x1350' | 'story_1080x1920';
  customLogoUrl?: string | null;
  socialHandle?: string;
  socialPlatforms?: string[];
}

export interface DayScheduleGraphicOptions {
  dayKey: WeekdayKey;
  items: AnimeItem[];
  seasonLabelAr: string;
  seasonLabelEn: string;
  format: ScheduleGraphicFormat;
  layoutMode: ScheduleGraphicLayout;
  backgroundTheme: StoryBackgroundTheme;
  studioTheme?: StudioThemeId;
  studioStyle?: Partial<StudioStyleConfig>;
  showTime: boolean;
  showCount: boolean;
  maxDisplay?: number;
  customLogoUrl?: string | null;
  socialHandle?: string;
  socialPlatforms?: string[];
}

const STORY_BG_IMAGES: Record<Exclude<StoryBackgroundTheme, 'obsidian'>, string> = {
  crimson: './src/assets/images/story_bg_crimson_1795393451107.jpg',
  gold: './src/assets/images/story_bg_gold_1795393451037.jpg',
};

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

let proxyImageEndpointAvailable: boolean | null = null;

async function fetchImageViaCors(url: string): Promise<HTMLImageElement | null> {
  try {
    const res = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (res.ok) {
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const img = await loadImage(objUrl);
      URL.revokeObjectURL(objUrl);
      if (img) return img;
    }
  } catch {
    // Fallback below
  }
  return loadImage(url);
}

async function fetchImageViaLocalProxy(url: string): Promise<HTMLImageElement | null> {
  if (proxyImageEndpointAvailable === false) return null;
  const proxyUrl = `./api/proxy-image?url=${encodeURIComponent(url)}`;
  try {
    const res = await fetch(proxyUrl, { cache: 'no-store' });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.startsWith('image/')) {
      if (res.status === 404 || res.status === 405 || contentType.includes('text/html')) {
        proxyImageEndpointAvailable = false;
      }
      return null;
    }
    proxyImageEndpointAvailable = true;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const img = await loadImage(objUrl);
    URL.revokeObjectURL(objUrl);
    return img;
  } catch {
    return null;
  }
}

async function loadImageSmart(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return null;
  if (url.startsWith('https://')) {
    const isGithubPagesHost =
      typeof window !== 'undefined' && /\.github\.io$/i.test(window.location.hostname);

    if (isGithubPagesHost || proxyImageEndpointAvailable === false) {
      const direct = await fetchImageViaCors(url);
      if (direct) return direct;
      return fetchImageViaLocalProxy(url);
    }

    const proxied = await fetchImageViaLocalProxy(url);
    if (proxied) return proxied;
    return fetchImageViaCors(url);
  }
  return loadImage(url);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Draws an image filling target box while anchoring near top-center (yBias=0.18)
 * so character faces and upper heads in anime posters are never cropped off.
 */
function drawImageCoverTop(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  yBias = 0.16
): void {
  const imgRatio = img.width / img.height;
  const targetRatio = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgRatio > targetRatio) {
    sw = img.height * targetRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / targetRatio;
    sy = (img.height - sh) * yBias;
  }

  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawWrappedTitle(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  bottomY: number,
  maxWidth: number,
  fontSize: number,
  maxLines = 2,
  fontFamily = 'Cairo, Tajawal, sans-serif',
  fontWeight = '700'
): void {
  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const testLine = current ? `${current} ${word}` : word;
    if (ctx.measureText(testLine).width <= maxWidth) {
      current = testLine;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  const clipped = lines.slice(0, maxLines);
  if (lines.length > maxLines) {
    let last = clipped[maxLines - 1];
    while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    clipped[maxLines - 1] = `${last}…`;
  }

  const lineHeight = Math.round(fontSize * 1.28);
  const startY = bottomY - (clipped.length - 1) * lineHeight;
  ctx.fillStyle = '#F5F5F5';
  clipped.forEach((line, idx) => {
    fillTextCenteredExact(ctx, line, centerX, startY + idx * lineHeight);
  });
}

const OFFICIAL_LOGO_URL =
  './assets/aistudio/file_000000009c288246bfcd7daae0e8cb8e_372f86d9.png';

function paintBrandHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  logoImg: HTMLImageElement | null,
  logoScale = 1
): number {
  const safeScale = Math.max(0.6, Math.min(1.8, logoScale));
  if (logoImg && logoImg.width > 0 && logoImg.height > 0) {
    const maxH = 148 * safeScale;
    const maxW = 400 * safeScale;
    const scale = Math.min(maxW / logoImg.width, maxH / logoImg.height);
    const targetW = logoImg.width * scale;
    const targetH = logoImg.height * scale;
    const topY = 36;
    ctx.drawImage(logoImg, (width - targetW) / 2, topY, targetW, targetH);
    return topY + targetH + 18;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 34px Cairo, sans-serif';
  ctx.fillStyle = '#F5F5F5';
  ctx.fillText('OtakuFlQma', width / 2, 76);

  // Subtle crimson + gold accent rule
  const ruleW = 140;
  const ruleY = 104;
  const grad = ctx.createLinearGradient(width / 2 - ruleW / 2, ruleY, width / 2 + ruleW / 2, ruleY);
  grad.addColorStop(0, '#D4AF65');
  grad.addColorStop(0.5, '#E60066');
  grad.addColorStop(1, '#D4AF65');
  ctx.fillStyle = grad;
  ctx.fillRect(width / 2 - ruleW / 2, ruleY, ruleW, 3);

  return 134;
}

async function drawBrandHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  customLogoUrl?: string | null
): Promise<number> {
  const logoSrc = customLogoUrl || OFFICIAL_LOGO_URL;
  const logoImg = await loadImageSmart(logoSrc);
  return paintBrandHeader(ctx, width, logoImg);
}

export async function renderStoryWishlistCanvas(
  options: StoryRenderOptions
): Promise<{ blob: Blob; dataUrl: string }> {
  const WIDTH = 1080;
  const HEIGHT = 1920;

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة لوحة الرسم.');
  }

  // 1. Background Layer
  ctx.fillStyle = '#101318';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  if (options.backgroundTheme === 'obsidian') {
    const radTop = ctx.createRadialGradient(WIDTH * 0.8, 120, 40, WIDTH * 0.8, 120, 720);
    radTop.addColorStop(0, 'rgba(230, 0, 102, 0.22)');
    radTop.addColorStop(1, 'rgba(16, 19, 24, 0)');
    ctx.fillStyle = radTop;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const radBottom = ctx.createRadialGradient(WIDTH * 0.2, HEIGHT - 140, 40, WIDTH * 0.2, HEIGHT - 140, 680);
    radBottom.addColorStop(0, 'rgba(212, 175, 101, 0.16)');
    radBottom.addColorStop(1, 'rgba(16, 19, 24, 0)');
    ctx.fillStyle = radBottom;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  } else {
    const bgImg = await loadImage(STORY_BG_IMAGES[options.backgroundTheme]);
    if (bgImg) {
      drawImageCoverTop(ctx, bgImg, 0, 0, WIDTH, HEIGHT, 0.5);
      ctx.fillStyle = 'rgba(16, 19, 24, 0.35)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
  }

  // Subtle architectural outer hairline + gold corner ticks
  ctx.strokeStyle = 'rgba(212, 175, 101, 0.24)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 28, 28, WIDTH - 56, HEIGHT - 56, 28);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(212, 175, 101, 0.65)';
  ctx.lineWidth = 3;
  const cornerLen = 34;
  // Top-left & top-right subtle architectural accents
  ctx.beginPath();
  ctx.moveTo(46, 80);
  ctx.lineTo(46, 46);
  ctx.lineTo(80, 46);
  ctx.moveTo(WIDTH - 80, 46);
  ctx.lineTo(WIDTH - 46, 46);
  ctx.lineTo(WIDTH - 46, 80);
  ctx.moveTo(46, HEIGHT - 80);
  ctx.lineTo(46, HEIGHT - 46);
  ctx.lineTo(80, HEIGHT - 46);
  ctx.moveTo(WIDTH - 80, HEIGHT - 46);
  ctx.lineTo(WIDTH - 46, HEIGHT - 46);
  ctx.lineTo(WIDTH - 46, HEIGHT - 80);
  ctx.stroke();

  // 2. Top Editorial Header
  const headerBottomY = await drawBrandHeader(ctx, WIDTH, options.customLogoUrl);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 58px Cairo, sans-serif';
  ctx.fillStyle = '#F5F5F5';
  ctx.fillText('أنمياتي المنتظرة', WIDTH / 2, headerBottomY + 42);

  ctx.font = '600 28px Tajawal, sans-serif';
  ctx.fillStyle = '#D4AF65';
  ctx.fillText(`${options.seasonLabelAr}  ·  ${options.seasonLabelEn}`, WIDTH / 2, headerBottomY + 100);

  // 3. Poster Grid
  const topSafeArea = headerBottomY + 150;
  const bottomSafeArea = 250;
  const layout = computeStoryGridLayout({
    count: options.items.length,
    canvasWidth: WIDTH,
    canvasHeight: HEIGHT,
    topSafeArea,
    bottomSafeArea,
    horizontalPadding: 64,
    layoutMode: options.layoutMode,
  });

  const loadedPosters = await Promise.all(
    options.items.map((item) => loadImageSmart(item.coverImage))
  );

  options.items.forEach((item, index) => {
    const cell = layout.cells[index];
    if (!cell) return;
    const posterImg = loadedPosters[index];
    const { primary } = getDisplayTitle(item);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 12;
    drawRoundedRect(ctx, cell.x, cell.y, cell.width, cell.height, cell.radius);
    ctx.fillStyle = '#1E222B';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, cell.x, cell.y, cell.width, cell.height, cell.radius);
    ctx.clip();

    // Card surface fallback
    ctx.fillStyle = '#1E222B';
    ctx.fillRect(cell.x, cell.y, cell.width, cell.height);

    if (posterImg) {
      drawImageCoverTop(ctx, posterImg, cell.x, cell.y, cell.width, cell.height, 0.16);
    } else {
      const mesh = ctx.createLinearGradient(cell.x, cell.y, cell.x + cell.width, cell.y + cell.height);
      mesh.addColorStop(0, '#1E222B');
      mesh.addColorStop(1, '#2D1724');
      ctx.fillStyle = mesh;
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
    }

    if (options.showTitles) {
      const scrimH = Math.round(cell.height * 0.44);
      const scrimGrad = ctx.createLinearGradient(0, cell.y + cell.height - scrimH, 0, cell.y + cell.height);
      scrimGrad.addColorStop(0, 'rgba(16, 19, 24, 0)');
      scrimGrad.addColorStop(0.55, 'rgba(16, 19, 24, 0.78)');
      scrimGrad.addColorStop(1, 'rgba(16, 19, 24, 0.96)');
      ctx.fillStyle = scrimGrad;
      ctx.fillRect(cell.x, cell.y + cell.height - scrimH, cell.width, scrimH);

      drawWrappedTitle(
        ctx,
        primary,
        cell.x + cell.width / 2,
        cell.y + cell.height - (layout.compact ? 12 : 18),
        cell.width - 20,
        layout.titleFontSize,
        2
      );
    }
    ctx.restore();

    // Subtle crisp frame around each poster
    ctx.strokeStyle = 'rgba(245, 245, 245, 0.16)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cell.x, cell.y, cell.width, cell.height, cell.radius);
    ctx.stroke();
  });

  // 4. Footer Area
  const footerTop = HEIGHT - 205;
  ctx.strokeStyle = 'rgba(212, 175, 101, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(140, footerTop);
  ctx.lineTo(WIDTH - 140, footerTop);
  ctx.stroke();

  if (options.showCount) {
    ctx.font = '700 26px Cairo, sans-serif';
    ctx.fillStyle = '#E60066';
    ctx.textAlign = 'center';
    ctx.fillText(`عدد اختياراتي: ${options.items.length} أنمي`, WIDTH / 2, footerTop + 44);
  }

  ctx.font = '700 30px Cairo, sans-serif';
  ctx.fillStyle = '#F5F5F5';
  ctx.textAlign = 'center';
  ctx.fillText('إيه أكتر أنمي متحمس له؟', WIDTH / 2, footerTop + (options.showCount ? 92 : 66));

  const platformsText = (
    options.socialPlatforms && options.socialPlatforms.length > 0
      ? options.socialPlatforms
      : ['Facebook', 'Instagram', 'Threads']
  ).join('  •  ');
  const handleText = options.socialHandle || '@OtakuFlQma';

  ctx.font = '500 21px Tajawal, sans-serif';
  ctx.fillStyle = '#BEBBB5';
  ctx.fillText(platformsText, WIDTH / 2, footerTop + 134);

  ctx.font = '600 22px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#D4AF65';
  ctx.fillText(handleText, WIDTH / 2, footerTop + 170);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('فشل إنشاء ملف الصورة.'))),
      'image/png',
      1.0
    );
  });

  return {
    blob,
    dataUrl: canvas.toDataURL('image/png'),
  };
}

export async function renderCommunityRankingsCanvas(
  options: CommunityGraphicOptions
): Promise<{ blob: Blob; dataUrl: string }> {
  const WIDTH = 1080;
  const HEIGHT = options.format === 'story_1080x1920' ? 1920 : 1350;
  const isStory = options.format === 'story_1080x1920';

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر تهيئة لوحة الرسم.');

  ctx.fillStyle = '#101318';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const rad = ctx.createRadialGradient(WIDTH * 0.5, 160, 40, WIDTH * 0.5, 160, 760);
  rad.addColorStop(0, 'rgba(230, 0, 102, 0.20)');
  rad.addColorStop(1, 'rgba(16, 19, 24, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.strokeStyle = 'rgba(212, 175, 101, 0.25)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 26, 26, WIDTH - 52, HEIGHT - 52, 24);
  ctx.stroke();

  const headerBottomY = await drawBrandHeader(ctx, WIDTH, options.customLogoUrl);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 46px Cairo, sans-serif';
  ctx.fillStyle = '#F5F5F5';
  ctx.fillText('اختيارات جمهور أوتاكو في القمة', WIDTH / 2, headerBottomY + 34);

  ctx.font = '600 24px Tajawal, sans-serif';
  ctx.fillStyle = '#D4AF65';
  ctx.fillText(
    `${options.seasonLabelAr} (${options.seasonLabelEn})  ·  ${options.stats.totalParticipants} مشارك`,
    WIDTH / 2,
    headerBottomY + 84
  );

  const topItems = options.stats.topPicks.slice(0, 10);
  const posters = await Promise.all(
    topItems.map((entry) => loadImageSmart(entry.anime?.coverImage ?? null))
  );

  const listTop = headerBottomY + (isStory ? 140 : 124);
  const listBottom = HEIGHT - (isStory ? 185 : 135);
  const availH = listBottom - listTop;
  const rowCount = Math.max(topItems.length, 1);
  const gap = isStory ? 16 : 11;
  const rowH = Math.min(isStory ? 132 : 94, (availH - gap * (rowCount - 1)) / rowCount);
  const startY = listTop + Math.max(0, (availH - (rowCount * rowH + (rowCount - 1) * gap)) / 2);

  topItems.forEach((entry, idx) => {
    const y = startY + idx * (rowH + gap);
    const x = 60;
    const w = WIDTH - 120;
    const isTop3 = idx < 3;

    ctx.save();
    drawRoundedRect(ctx, x, y, w, rowH, 14);
    ctx.fillStyle = isTop3 ? '#1E222B' : '#181B22';
    ctx.fill();
    ctx.strokeStyle =
      idx === 0
        ? 'rgba(212, 175, 101, 0.7)'
        : isTop3
          ? 'rgba(230, 0, 102, 0.45)'
          : 'rgba(245, 245, 245, 0.10)';
    ctx.lineWidth = idx === 0 ? 2 : 1;
    ctx.stroke();
    ctx.restore();

    // Rank on right (RTL)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${isStory ? 30 : 24}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = idx === 0 ? '#D4AF65' : isTop3 ? '#FF1A75' : '#BEBBB5';
    ctx.fillText(`#${entry.rank}`, x + w - 42, y + rowH / 2);

    // Poster thumbnail
    const thumbH = rowH - 16;
    const thumbW = Math.round(thumbH * 0.72);
    const thumbX = x + w - 82 - thumbW;
    const thumbY = y + 8;

    ctx.save();
    drawRoundedRect(ctx, thumbX, thumbY, thumbW, thumbH, 8);
    ctx.clip();
    ctx.fillStyle = '#101318';
    ctx.fillRect(thumbX, thumbY, thumbW, thumbH);
    const img = posters[idx];
    if (img) {
      drawImageCoverTop(ctx, img, thumbX, thumbY, thumbW, thumbH, 0.16);
    }
    ctx.restore();

    // Title + percentage
    const textRightX = thumbX - 18;
    const maxTitleW = textRightX - (x + 190);
    const title = entry.anime?.title || `Anime #${entry.animeId}`;

    ctx.textAlign = 'right';
    ctx.font = `700 ${isStory ? 24 : 20}px Cairo, Tajawal, sans-serif`;
    ctx.fillStyle = '#F5F5F5';

    let clippedTitle = title;
    while (clippedTitle.length > 4 && ctx.measureText(clippedTitle).width > maxTitleW) {
      clippedTitle = clippedTitle.slice(0, -1);
    }
    if (clippedTitle !== title) clippedTitle = `${clippedTitle.trim()}…`;
    ctx.fillText(clippedTitle, textRightX, y + rowH * 0.38);

    const subText = entry.anime?.studios?.[0] || entry.anime?.format || 'أنمي الموسم';
    ctx.font = `500 ${isStory ? 18 : 15}px Tajawal, sans-serif`;
    ctx.fillStyle = '#BEBBB5';
    ctx.fillText(subText, textRightX, y + rowH * 0.7);

    // Count & percentage on left
    ctx.textAlign = 'left';
    ctx.font = `700 ${isStory ? 24 : 20}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = '#F5F5F5';
    ctx.fillText(`${entry.percentage}%`, x + 22, y + rowH * 0.38);

    ctx.font = `500 ${isStory ? 17 : 14}px Tajawal, sans-serif`;
    ctx.fillStyle = '#BEBBB5';
    ctx.fillText(`${entry.count} اختيار`, x + 22, y + rowH * 0.7);
  });

  const footerY = HEIGHT - (isStory ? 115 : 78);
  const platformsStr = (
    options.socialPlatforms && options.socialPlatforms.length > 0
      ? options.socialPlatforms
      : ['Facebook', 'Instagram', 'Threads']
  ).join(' • ');
  const handleStr = options.socialHandle || '@OtakuFlQma';
  ctx.textAlign = 'center';
  ctx.font = '600 22px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#D4AF65';
  ctx.fillText(`${handleStr}  ·  ${platformsStr}`, WIDTH / 2, footerY);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('فشل إنشاء ملف الصورة.'))),
      'image/png',
      1.0
    );
  });

  return {
    blob,
    dataUrl: canvas.toDataURL('image/png'),
  };
}

const SCHEDULE_FONT_FAMILY = '"Changa", "Alexandria", "IBM Plex Sans Arabic", sans-serif';
const SCHEDULE_MONO_FONT_FAMILY = '"Changa", "IBM Plex Mono", "Alexandria", sans-serif';

function isolateLtr(text: string): string {
  return `\u2066${text}\u2069`;
}

function measureVisualWidth(ctx: CanvasRenderingContext2D, text: string): number {
  const m = ctx.measureText(text);
  const bboxW =
    Number.isFinite(m.actualBoundingBoxLeft) && Number.isFinite(m.actualBoundingBoxRight)
      ? m.actualBoundingBoxLeft + m.actualBoundingBoxRight
      : 0;
  return Math.max(m.width, bboxW);
}

function fillTextCenteredExact(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  maxWidth?: number
): void {
  ctx.textAlign = 'center';
  const m = ctx.measureText(text);
  const leftExtent = Number.isFinite(m.actualBoundingBoxLeft) ? m.actualBoundingBoxLeft : 0;
  const rightExtent = Number.isFinite(m.actualBoundingBoxRight) ? m.actualBoundingBoxRight : 0;
  const offset = leftExtent > 0 || rightExtent > 0 ? (leftExtent - rightExtent) / 2 : 0;
  const drawX = centerX + offset;
  if (maxWidth !== undefined) {
    ctx.fillText(text, drawX, y, maxWidth);
  } else {
    ctx.fillText(text, drawX, y);
  }
}

function fillTextRightExact(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightX: number,
  y: number,
  maxWidth: number
): void {
  ctx.textAlign = 'right';
  const m = ctx.measureText(text);
  const overhangRight =
    Number.isFinite(m.actualBoundingBoxRight) && m.actualBoundingBoxRight > 0
      ? m.actualBoundingBoxRight
      : 0;
  ctx.fillText(text, rightX - overhangRight, y, Math.max(20, maxWidth));
}

function truncateTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  const clean = text.trim();
  if (maxWidth <= 0 || !clean) return '';
  if (measureVisualWidth(ctx, clean) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 2 && measureVisualWidth(ctx, `${out.trim()}…`) > maxWidth) {
    out = out.slice(0, -1);
  }
  const trimmed = out.trim();
  return trimmed === clean ? trimmed : `${trimmed}…`;
}

async function ensureScheduleFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.allSettled([
      document.fonts.load(`800 54px "Changa"`),
      document.fonts.load(`800 22px "Changa"`),
      document.fonts.load(`700 24px "Changa"`),
      document.fonts.load(`600 18px "Changa"`),
    ]);
    await document.fonts.ready;
  } catch {
    // Proceed with available fallback fonts
  }
}

function paintScheduleBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: StoryBackgroundTheme
): void {
  ctx.fillStyle = '#101318';
  ctx.fillRect(0, 0, width, height);

  if (theme === 'crimson') {
    const topGlow = ctx.createRadialGradient(width * 0.85, 140, 40, width * 0.85, 140, 820);
    topGlow.addColorStop(0, 'rgba(230, 0, 102, 0.30)');
    topGlow.addColorStop(0.55, 'rgba(110, 13, 54, 0.14)');
    topGlow.addColorStop(1, 'rgba(16, 19, 24, 0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, width, height);

    const botGlow = ctx.createRadialGradient(width * 0.15, height - 160, 40, width * 0.15, height - 160, 740);
    botGlow.addColorStop(0, 'rgba(212, 175, 55, 0.16)');
    botGlow.addColorStop(1, 'rgba(16, 19, 24, 0)');
    ctx.fillStyle = botGlow;
    ctx.fillRect(0, 0, width, height);
  } else if (theme === 'gold') {
    const topGlow = ctx.createRadialGradient(width * 0.5, 130, 40, width * 0.5, 130, 820);
    topGlow.addColorStop(0, 'rgba(212, 175, 55, 0.28)');
    topGlow.addColorStop(0.55, 'rgba(110, 86, 36, 0.14)');
    topGlow.addColorStop(1, 'rgba(16, 19, 24, 0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, width, height);

    const botGlow = ctx.createRadialGradient(width * 0.82, height - 160, 40, width * 0.82, height - 160, 680);
    botGlow.addColorStop(0, 'rgba(230, 0, 102, 0.16)');
    botGlow.addColorStop(1, 'rgba(16, 19, 24, 0)');
    ctx.fillStyle = botGlow;
    ctx.fillRect(0, 0, width, height);
  } else {
    const topGlow = ctx.createRadialGradient(width * 0.25, 120, 40, width * 0.25, 120, 700);
    topGlow.addColorStop(0, 'rgba(52, 59, 75, 0.34)');
    topGlow.addColorStop(1, 'rgba(16, 19, 24, 0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, width, height);

    const botGlow = ctx.createRadialGradient(width * 0.8, height - 140, 40, width * 0.8, height - 140, 680);
    botGlow.addColorStop(0, 'rgba(212, 175, 55, 0.10)');
    botGlow.addColorStop(1, 'rgba(16, 19, 24, 0)');
    ctx.fillStyle = botGlow;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle architectural outer hairline + gold corner ticks
  const frameBorder = theme === 'gold' ? 'rgba(212, 175, 55, 0.38)' : 'rgba(212, 175, 55, 0.24)';
  ctx.strokeStyle = frameBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 26, 26, width - 52, height - 52, 26);
  ctx.stroke();

  ctx.strokeStyle = theme === 'crimson' ? 'rgba(255, 26, 117, 0.62)' : 'rgba(212, 175, 55, 0.68)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(44, 78);
  ctx.lineTo(44, 44);
  ctx.lineTo(78, 44);
  ctx.moveTo(width - 78, 44);
  ctx.lineTo(width - 44, 44);
  ctx.lineTo(width - 44, 78);
  ctx.moveTo(44, height - 78);
  ctx.lineTo(44, height - 44);
  ctx.lineTo(78, height - 44);
  ctx.moveTo(width - 78, height - 44);
  ctx.lineTo(width - 44, height - 44);
  ctx.lineTo(width - 44, height - 78);
  ctx.stroke();
}

export async function renderDayScheduleCanvas(
  options: DayScheduleGraphicOptions
): Promise<{ blob: Blob; dataUrl: string }> {
  const WIDTH = 1080;
  const isStory = options.format === 'story_1080x1920';

  await ensureScheduleFontsLoaded();

  // Load brand logo before creating canvas so dynamic height accounts for exact header size
  const logoImg = await loadImageSmart(options.customLogoUrl || OFFICIAL_LOGO_URL);
  const estimatedHeaderBottomY = logoImg ? 202 : 134;
  const topSafeArea = estimatedHeaderBottomY + (isStory ? 160 : 138);
  const bottomSafeArea = isStory ? 200 : 148;
  const horizontalPadding = 58;

  const HEIGHT = computeScheduleCanvasHeight({
    totalCount: options.items.length,
    maxDisplay: options.maxDisplay,
    format: options.format,
    layoutMode: options.layoutMode,
    canvasWidth: WIDTH,
    topSafeArea,
    bottomSafeArea,
    horizontalPadding,
  });

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر تهيئة لوحة الرسم.');

  // Detached canvases default to 'ltr' even inside <html dir="rtl"> — set RTL explicitly.
  ctx.direction = 'rtl';

  if (options.studioStyle || options.studioTheme) {
    await paintStudioBackground(
      ctx,
      WIDTH,
      HEIGHT,
      options.studioTheme || options.backgroundTheme,
      { useTextureImage: false, style: options.studioStyle }
    );
  } else {
    paintScheduleBackground(ctx, WIDTH, HEIGHT, options.backgroundTheme);
  }

  // Header
  const headerBottomY = paintBrandHeader(ctx, WIDTH, logoImg);
  const heading = getScheduleDayHeading(options.dayKey);

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${isStory ? 56 : 48}px ${SCHEDULE_FONT_FAMILY}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    heading,
    WIDTH / 2,
    headerBottomY + (isStory ? 44 : 38),
    WIDTH - 120
  );

  // Accent bar under day heading
  const barW = 210;
  const barY = headerBottomY + (isStory ? 88 : 76);
  const barGrad = ctx.createLinearGradient(WIDTH / 2 - barW / 2, barY, WIDTH / 2 + barW / 2, barY);
  barGrad.addColorStop(0, 'rgba(212, 175, 55, 0)');
  barGrad.addColorStop(0.25, '#D4AF37');
  barGrad.addColorStop(0.5, '#E60066');
  barGrad.addColorStop(0.75, '#D4AF37');
  barGrad.addColorStop(1, 'rgba(212, 175, 55, 0)');
  ctx.fillStyle = barGrad;
  ctx.fillRect(WIDTH / 2 - barW / 2, barY, barW, 3);

  const countSegment = options.showCount ? `  ·  ${options.items.length} أنمي` : '';
  ctx.font = `700 ${isStory ? 26 : 23}px ${SCHEDULE_FONT_FAMILY}`;
  ctx.fillStyle = '#F2D27A';
  fillTextCenteredExact(
    ctx,
    `${options.seasonLabelAr} ${isolateLtr(`(${options.seasonLabelEn})`)}${countSegment}`,
    WIDTH / 2,
    headerBottomY + (isStory ? 122 : 104),
    WIDTH - 120
  );

  // Layout computation (no default maximum cap — include all anime for the day)
  const layout = computeScheduleCardLayout({
    totalCount: options.items.length,
    maxDisplay: options.maxDisplay,
    canvasWidth: WIDTH,
    canvasHeight: HEIGHT,
    topSafeArea,
    bottomSafeArea,
    horizontalPadding,
    layoutMode: options.layoutMode,
  });

  const visibleItems = options.items.slice(0, layout.displayCount);
  const loadedPosters = await Promise.all(
    visibleItems.map((item) => loadImageSmart(item.coverImage))
  );

  if (options.layoutMode === 'grid') {
    visibleItems.forEach((item, index) => {
      const box = layout.boxes[index];
      if (!box) return;
      const posterImg = loadedPosters[index];
      const { primary } = getDisplayTitle(item);
      const timeLabel = getScheduleTimeLabel(item);

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 10;
      drawRoundedRect(ctx, box.x, box.y, box.width, box.height, box.radius);
      ctx.fillStyle = '#1E222B';
      ctx.fill();
      ctx.restore();

      ctx.save();
      drawRoundedRect(ctx, box.x, box.y, box.width, box.height, box.radius);
      ctx.clip();

      ctx.fillStyle = '#1E222B';
      ctx.fillRect(box.x, box.y, box.width, box.height);
      if (posterImg) {
        drawImageCoverTop(ctx, posterImg, box.x, box.y, box.width, box.height, 0.16);
      } else {
        const mesh = ctx.createLinearGradient(box.x, box.y, box.x + box.width, box.y + box.height);
        mesh.addColorStop(0, '#1E222B');
        mesh.addColorStop(1, '#2D1724');
        ctx.fillStyle = mesh;
        ctx.fillRect(box.x, box.y, box.width, box.height);
      }

      // Top-right airing time badge
      if (options.showTime) {
        ctx.font = `700 ${layout.timeFontSize}px ${SCHEDULE_MONO_FONT_FAMILY}`;
        const padX = box.compact ? 10 : 14;
        const badgeH = box.compact ? 30 : 36;
        const clippedTime = truncateTextToWidth(ctx, timeLabel, box.width - 28);
        const badgeW = Math.min(box.width - 20, measureVisualWidth(ctx, clippedTime) + padX * 2);
        const badgeX = box.x + box.width - badgeW - 10;
        const badgeY = box.y + 10;

        ctx.save();
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 10);
        ctx.fillStyle = 'rgba(16, 19, 24, 0.86)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 26, 117, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFFFFF';
        fillTextCenteredExact(ctx, clippedTime, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1, badgeW - 8);
        ctx.restore();
      }

      // Bottom scrim + title
      const scrimH = Math.round(box.height * 0.42);
      const scrimGrad = ctx.createLinearGradient(0, box.y + box.height - scrimH, 0, box.y + box.height);
      scrimGrad.addColorStop(0, 'rgba(16, 19, 24, 0)');
      scrimGrad.addColorStop(0.55, 'rgba(16, 19, 24, 0.82)');
      scrimGrad.addColorStop(1, 'rgba(16, 19, 24, 0.96)');
      ctx.fillStyle = scrimGrad;
      ctx.fillRect(box.x, box.y + box.height - scrimH, box.width, scrimH);

      drawWrappedTitle(
        ctx,
        primary,
        box.x + box.width / 2,
        box.y + box.height - (box.compact ? 14 : 18),
        box.width - 18,
        layout.titleFontSize,
        2,
        SCHEDULE_FONT_FAMILY,
        '800'
      );
      ctx.restore();

      ctx.strokeStyle = 'rgba(245, 245, 245, 0.16)';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, box.x, box.y, box.width, box.height, box.radius);
      ctx.stroke();
    });
  } else {
    visibleItems.forEach((item, index) => {
      const box = layout.boxes[index];
      if (!box) return;
      const posterImg = loadedPosters[index];
      const { primary } = getDisplayTitle(item);
      const secondary = (item.title.english || item.title.romaji || '').trim();
      const timeLabel = getScheduleTimeLabel(item);
      const studioLabel = item.studios[0] ? isolateLtr(item.studios[0]) : '';
      const metaParts = [
        CATEGORY_LABELS_AR[item.category],
        studioLabel,
        item.episodes ? `${item.episodes} حلقة` : '',
      ].filter(Boolean);
      const metaLine = metaParts.join('  ·  ');

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 8;
      drawRoundedRect(ctx, box.x, box.y, box.width, box.height, box.radius);
      ctx.fillStyle = index < 2 && layout.columns === 1 ? '#252A35' : '#1E222B';
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle =
        options.backgroundTheme === 'gold'
          ? 'rgba(212, 175, 55, 0.34)'
          : index === 0
            ? 'rgba(230, 0, 102, 0.60)'
            : 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = index === 0 ? 2 : 1.5;
      drawRoundedRect(ctx, box.x, box.y, box.width, box.height, box.radius);
      ctx.stroke();

      // Portrait thumbnail on the right (RTL)
      const pad = box.compact ? 10 : 12;
      const thumbH = box.height - pad * 2;
      const thumbW = Math.round(thumbH * 0.72);
      const thumbX = box.x + box.width - pad - thumbW;
      const thumbY = box.y + pad;

      ctx.save();
      drawRoundedRect(ctx, thumbX, thumbY, thumbW, thumbH, 10);
      ctx.clip();
      ctx.fillStyle = '#101318';
      ctx.fillRect(thumbX, thumbY, thumbW, thumbH);
      if (posterImg) {
        drawImageCoverTop(ctx, posterImg, thumbX, thumbY, thumbW, thumbH, 0.16);
      }
      ctx.restore();

      const textRightX = thumbX - (box.compact ? 14 : 20);

      if (layout.columns === 1) {
        // Dedicated airing time badge on the left
        let timeReservedW = 16;
        if (options.showTime) {
          ctx.font = `700 ${layout.timeFontSize}px ${SCHEDULE_MONO_FONT_FAMILY}`;
          const maxBadgeW = Math.round(box.width * 0.25);
          const clippedTime = truncateTextToWidth(ctx, timeLabel, maxBadgeW - 28);
          const badgeW = Math.max(146, Math.min(maxBadgeW, measureVisualWidth(ctx, clippedTime) + 32));
          const badgeH = Math.min(54, Math.max(42, box.height * 0.36));
          const badgeX = box.x + pad + 4;
          const badgeY = box.y + (box.height - badgeH) / 2;
          timeReservedW = badgeW + pad + 26;

          ctx.save();
          drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 12);
          ctx.fillStyle = 'rgba(230, 0, 102, 0.18)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 26, 117, 0.58)';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#FFFFFF';
          fillTextCenteredExact(ctx, clippedTime, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1, badgeW - 12);
          ctx.restore();
        }

        const textLeftX = box.x + timeReservedW;
        const maxTitleW = Math.max(40, textRightX - textLeftX);

        // Strictly clip card text area so glyphs can never bleed onto the poster thumbnail.
        ctx.save();
        ctx.beginPath();
        ctx.rect(textLeftX - 2, box.y + 4, maxTitleW + 4, box.height - 8);
        ctx.clip();
        ctx.textBaseline = 'middle';

        const showSub = Boolean(secondary && secondary !== primary && box.height >= 120);
        const titleY = box.y + box.height * (showSub ? 0.31 : 0.38);

        ctx.font = `800 ${layout.titleFontSize}px ${SCHEDULE_FONT_FAMILY}`;
        ctx.fillStyle = '#FFFFFF';
        fillTextRightExact(ctx, truncateTextToWidth(ctx, primary, maxTitleW), textRightX, titleY, maxTitleW);

        if (showSub) {
          ctx.save();
          ctx.direction = 'ltr';
          ctx.font = `600 ${Math.max(14, layout.subFontSize - 1)}px "Barlow Condensed", "IBM Plex Sans Arabic", sans-serif`;
          ctx.fillStyle = '#9297A2';
          fillTextRightExact(
            ctx,
            truncateTextToWidth(ctx, secondary, maxTitleW),
            textRightX,
            box.y + box.height * 0.54,
            maxTitleW
          );
          ctx.restore();
        }

        ctx.font = `700 ${layout.subFontSize}px ${SCHEDULE_FONT_FAMILY}`;
        ctx.fillStyle = '#D4AF37';
        fillTextRightExact(
          ctx,
          truncateTextToWidth(ctx, metaLine, maxTitleW),
          textRightX,
          box.y + box.height * (showSub ? 0.76 : 0.67),
          maxTitleW
        );
        ctx.restore();
      } else {
        // 2-column compact RTL card with strict clip separating text from poster
        const textLeftX = box.x + pad + 4;
        const maxTitleW = Math.max(40, textRightX - textLeftX);

        ctx.save();
        ctx.beginPath();
        ctx.rect(textLeftX - 2, box.y + 4, maxTitleW + 4, box.height - 8);
        ctx.clip();
        ctx.textBaseline = 'middle';

        if (options.showTime) {
          ctx.font = `700 ${Math.max(14, layout.timeFontSize - 1)}px ${SCHEDULE_MONO_FONT_FAMILY}`;
          ctx.fillStyle = '#FF2A85';
          fillTextRightExact(
            ctx,
            truncateTextToWidth(ctx, timeLabel, maxTitleW),
            textRightX,
            box.y + box.height * 0.27,
            maxTitleW
          );
        }

        ctx.font = `800 ${Math.max(17, layout.titleFontSize - 1)}px ${SCHEDULE_FONT_FAMILY}`;
        ctx.fillStyle = '#FFFFFF';
        fillTextRightExact(
          ctx,
          truncateTextToWidth(ctx, primary, maxTitleW),
          textRightX,
          box.y + box.height * (options.showTime ? 0.53 : 0.42),
          maxTitleW
        );

        ctx.font = `600 ${Math.max(12, layout.subFontSize - 1)}px ${SCHEDULE_FONT_FAMILY}`;
        ctx.fillStyle = '#D4AF37';
        fillTextRightExact(
          ctx,
          truncateTextToWidth(ctx, metaLine, maxTitleW),
          textRightX,
          box.y + box.height * (options.showTime ? 0.78 : 0.68),
          maxTitleW
        );
        ctx.restore();
      }
    });
  }

  // Overflow note when day has more anime than displayed cap
  const footerTop = HEIGHT - (isStory ? 168 : 118);
  if (layout.hiddenOverflowCount > 0) {
    ctx.textBaseline = 'middle';
    ctx.font = `700 20px ${SCHEDULE_FONT_FAMILY}`;
    ctx.fillStyle = '#F2D27A';
    fillTextCenteredExact(
      ctx,
      `+ ${layout.hiddenOverflowCount} أنمي إضافي متاح في جدول البث على الموقع`,
      WIDTH / 2,
      footerTop - 22,
      WIDTH - 120
    );
  }

  // Branded footer
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(140, footerTop);
  ctx.lineTo(WIDTH - 140, footerTop);
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.font = `700 ${isStory ? 26 : 22}px ${SCHEDULE_FONT_FAMILY}`;
  ctx.fillStyle = '#FFFFFF';
  fillTextCenteredExact(
    ctx,
    `تابع جدول البث الأسبوعي كاملًا على ${isolateLtr('OtakuFlQma')}`,
    WIDTH / 2,
    footerTop + (isStory ? 44 : 34),
    WIDTH - 120
  );

  const platformsStr = (
    options.socialPlatforms && options.socialPlatforms.length > 0
      ? options.socialPlatforms
      : ['Facebook', 'Instagram', 'Threads']
  ).join('  •  ');
  const handleStr = options.socialHandle || '@OtakuFlQma';

  ctx.save();
  ctx.direction = 'ltr';
  ctx.font = `700 ${isStory ? 21 : 18}px "IBM Plex Mono", ${SCHEDULE_FONT_FAMILY}`;
  ctx.fillStyle = '#D4AF37';
  fillTextCenteredExact(
    ctx,
    `${handleStr}  ·  ${platformsStr}`,
    WIDTH / 2,
    footerTop + (isStory ? 92 : 70),
    WIDTH - 120
  );
  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('فشل إنشاء ملف الصورة.'))),
      'image/png',
      1.0
    );
  });

  return {
    blob,
    dataUrl: canvas.toDataURL('image/png'),
  };
}
