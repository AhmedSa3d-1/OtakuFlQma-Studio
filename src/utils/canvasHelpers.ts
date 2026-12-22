import {
  DEFAULT_STUDIO_STYLE,
  getCanvasDimensions,
  resolveStudioStyle,
  STUDIO_THEME_PALETTES,
  type SocialAspectPreset,
  type StudioFontPreset,
  type StudioLogoPosition,
  type StudioStyleConfig,
  type StudioThemeId,
} from './socialStudioTypes';

export const STUDIO_FONT_FAMILY = '"Changa", "Alexandria", "IBM Plex Sans Arabic", sans-serif';
export const STUDIO_BODY_FONT_FAMILY = '"IBM Plex Sans Arabic", "Tajawal", "Changa", sans-serif';
export const STUDIO_MONO_FONT_FAMILY = '"IBM Plex Mono", "Changa", monospace';

export function getDisplayFontForPreset(preset: StudioFontPreset = 'changa'): string {
  if (preset === 'alexandria') {
    return '"Alexandria", "Changa", "IBM Plex Sans Arabic", sans-serif';
  }
  if (preset === 'ibm_arabic') {
    return '"IBM Plex Sans Arabic", "Alexandria", "Changa", sans-serif';
  }
  return STUDIO_FONT_FAMILY;
}

export function getBodyFontForPreset(preset: StudioFontPreset = 'changa'): string {
  if (preset === 'alexandria') {
    return '"Alexandria", "IBM Plex Sans Arabic", sans-serif';
  }
  if (preset === 'ibm_arabic') {
    return '"IBM Plex Sans Arabic", "Tajawal", sans-serif';
  }
  return STUDIO_BODY_FONT_FAMILY;
}

export const OFFICIAL_LOGO_URL =
  './assets/aistudio/file_000000009c288246bfcd7daae0e8cb8e_372f86d9.png';

const STORY_BG_IMAGES: Partial<Record<StudioThemeId, string>> = {
  crimson: './src/assets/images/story_bg_crimson_1795393451107.jpg',
  gold: './src/assets/images/story_bg_gold_1795393451037.jpg',
};

let proxyImageEndpointAvailable: boolean | null = null;

export function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function fetchImageViaCors(url: string): Promise<HTMLImageElement | null> {
  try {
    const res = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (res.ok) {
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const img = await loadImageElement(objUrl);
      URL.revokeObjectURL(objUrl);
      if (img) return img;
    }
  } catch {
    // Fallback below
  }
  return loadImageElement(url);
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
    const img = await loadImageElement(objUrl);
    URL.revokeObjectURL(objUrl);
    return img;
  } catch {
    return null;
  }
}

export async function loadImageSmart(url: string | null | undefined): Promise<HTMLImageElement | null> {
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
  return loadImageElement(url);
}

export async function ensureStudioFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.allSettled([
      document.fonts.load('800 54px "Changa"'),
      document.fonts.load('700 28px "Changa"'),
      document.fonts.load('800 48px "Alexandria"'),
      document.fonts.load('600 22px "IBM Plex Sans Arabic"'),
      document.fonts.load('700 24px "IBM Plex Mono"'),
    ]);
    await document.fonts.ready;
  } catch {
    // Proceed with loaded fonts
  }
}

export function createStudioCanvas(preset: SocialAspectPreset): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
} {
  const { width, height } = getCanvasDimensions(preset);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة لوحة الرسم.');
  }
  ctx.direction = 'rtl';
  return { canvas, ctx, width, height };
}

export async function canvasToPngResult(
  canvas: HTMLCanvasElement
): Promise<{ blob: Blob; dataUrl: string }> {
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

export function isolateLtr(text: string): string {
  return `\u2066${text}\u2069`;
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function drawImageCoverTop(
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

export function drawImageCoverFocal(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  style?: Partial<StudioStyleConfig>,
  defaultYBias = 0.16
): void {
  const zoom = Math.max(1, Math.min(2.2, style?.imageZoom ?? 1));
  const offsetX = Math.max(-100, Math.min(100, style?.imageOffsetX ?? 0));
  const offsetY = Math.max(-100, Math.min(100, style?.imageOffsetY ?? 0));

  const imgRatio = img.width / img.height;
  const targetRatio = dw / dh;

  let baseSw = img.width;
  let baseSh = img.height;
  if (imgRatio > targetRatio) {
    baseSw = img.height * targetRatio;
  } else {
    baseSh = img.width / targetRatio;
  }

  const sw = baseSw / zoom;
  const sh = baseSh / zoom;
  const maxShiftX = Math.max(0, img.width - sw);
  const maxShiftY = Math.max(0, img.height - sh);

  const fx = 0.5 + offsetX / 200; // 0..1
  const fy =
    offsetY === 0
      ? Math.max(0, Math.min(1, defaultYBias))
      : Math.max(0, Math.min(1, 0.5 + offsetY / 200));

  const sx = Math.max(0, Math.min(maxShiftX, maxShiftX * fx));
  const sy = Math.max(0, Math.min(maxShiftY, maxShiftY * fy));

  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

export function measureVisualWidth(ctx: CanvasRenderingContext2D, text: string): number {
  const m = ctx.measureText(text);
  const bboxW =
    Number.isFinite(m.actualBoundingBoxLeft) && Number.isFinite(m.actualBoundingBoxRight)
      ? m.actualBoundingBoxLeft + m.actualBoundingBoxRight
      : 0;
  return Math.max(m.width, bboxW);
}

export function fillTextCenteredExact(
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

export function fillTextRightExact(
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

export function truncateTextToWidth(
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

export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureVisualWidth(ctx, candidate) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  if (lines.length <= maxLines) return lines;
  const clipped = lines.slice(0, maxLines);
  clipped[maxLines - 1] = truncateTextToWidth(ctx, `${clipped[maxLines - 1]}…`, maxWidth);
  return clipped;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(230, 0, 102, ${alpha})`;
}

export async function paintStudioBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: StudioThemeId,
  options?: {
    useTextureImage?: boolean;
    accentHex?: string;
    style?: Partial<StudioStyleConfig>;
  }
): Promise<StudioStyleConfig> {
  const resolved = resolveStudioStyle(theme, options?.style);
  const palette = STUDIO_THEME_PALETTES[resolved.theme] ?? STUDIO_THEME_PALETTES.crimson;
  const accentHex = options?.accentHex?.startsWith('#')
    ? options.accentHex
    : resolved.accentHex || palette.accentHex;

  // Base gradient fill
  if (resolved.theme === 'custom' || (resolved.customBgStart && resolved.customBgEnd)) {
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
  } else {
    ctx.fillStyle = '#101318';
  }
  ctx.fillRect(0, 0, width, height);

  // Custom uploaded/URL image OR built-in theme texture
  if (resolved.customBgImageUrl) {
    const customImg = await loadImageSmart(resolved.customBgImageUrl);
    if (customImg) {
      drawImageCoverTop(ctx, customImg, 0, 0, width, height, 0.5);
      const dim = Math.max(0, Math.min(0.9, resolved.overlayOpacity ?? 0.45));
      ctx.fillStyle = `rgba(10, 12, 18, ${dim})`;
      ctx.fillRect(0, 0, width, height);
    }
  } else if (options?.useTextureImage) {
    const texSrc = STORY_BG_IMAGES[resolved.theme];
    if (texSrc) {
      const bgImg = await loadImageElement(texSrc);
      if (bgImg) {
        drawImageCoverTop(ctx, bgImg, 0, 0, width, height, 0.5);
        const dim = Math.max(0.15, Math.min(0.9, resolved.overlayOpacity ?? 0.44));
        ctx.fillStyle = `rgba(16, 19, 24, ${dim})`;
        ctx.fillRect(0, 0, width, height);
      }
    }
  }

  // Ambient glows tuned to resolved accent + secondary palette colors
  const topGlow = ctx.createRadialGradient(width * 0.85, 130, 40, width * 0.85, 130, 820);
  topGlow.addColorStop(0, hexToRgba(accentHex, 0.28));
  topGlow.addColorStop(0.55, hexToRgba(accentHex, 0.1));
  topGlow.addColorStop(1, 'rgba(16, 19, 24, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, width, height);

  const botGlow = ctx.createRadialGradient(width * 0.15, height - 150, 40, width * 0.15, height - 150, 740);
  botGlow.addColorStop(0, hexToRgba(palette.secondaryHex, 0.18));
  botGlow.addColorStop(1, 'rgba(16, 19, 24, 0)');
  ctx.fillStyle = botGlow;
  ctx.fillRect(0, 0, width, height);

  // Outer architectural frame + corner ticks
  ctx.strokeStyle = options?.accentHex
    ? options.accentHex
    : hexToRgba(palette.secondaryHex, 0.34);
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 26, 26, width - 52, height - 52, Math.max(12, resolved.cardRadius + 4));
  ctx.stroke();

  ctx.strokeStyle = options?.accentHex || hexToRgba(accentHex, 0.72);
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

  return resolved;
}

export async function drawStudioBrandHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  customLogoUrl?: string | null,
  compact = false,
  style?: Partial<StudioStyleConfig>
): Promise<number> {
  const showLogo = style?.showLogo ?? DEFAULT_STUDIO_STYLE.showLogo;
  if (!showLogo) {
    return compact ? 48 : 56;
  }
  const logoPosition: StudioLogoPosition = style?.logoPosition ?? 'top_center';
  const fontFamily = getDisplayFontForPreset(style?.fontPreset);

  const logoScale = Math.max(0.6, Math.min(1.8, style?.logoScale ?? 1));
  const logoImg = await loadImageSmart(customLogoUrl || OFFICIAL_LOGO_URL);
  if (logoImg && logoImg.width > 0 && logoImg.height > 0) {
    const maxH = (compact ? 116 : 138) * logoScale;
    const maxW = (compact ? 320 : 380) * logoScale;
    const scale = Math.min(maxW / logoImg.width, maxH / logoImg.height);
    const targetW = logoImg.width * scale;
    const targetH = logoImg.height * scale;
    const topY = Math.max(12, compact ? 26 : 32);
    const drawX =
      logoPosition === 'top_right'
        ? width - targetW - 56
        : logoPosition === 'top_left'
          ? 56
          : (width - targetW) / 2;
    ctx.drawImage(logoImg, drawX, topY, targetW, targetH);
    return topY + targetH + 14;
  }

  ctx.textBaseline = 'middle';
  ctx.font = `800 ${compact ? 36 : 42}px ${fontFamily}`;
  ctx.fillStyle = '#F5F5F5';
  const anchorX =
    logoPosition === 'top_right'
      ? width - 165
      : logoPosition === 'top_left'
        ? 165
        : width / 2;
  fillTextCenteredExact(ctx, 'OtakuFlQma', anchorX, compact ? 66 : 74);

  const ruleW = 160;
  const ruleY = compact ? 96 : 108;
  const grad = ctx.createLinearGradient(anchorX - ruleW / 2, ruleY, anchorX + ruleW / 2, ruleY);
  grad.addColorStop(0, '#D4AF65');
  grad.addColorStop(0.5, style?.accentHex || '#E60066');
  grad.addColorStop(1, '#D4AF65');
  ctx.fillStyle = grad;
  ctx.fillRect(anchorX - ruleW / 2, ruleY, ruleW, 3);

  return compact ? 120 : 134;
}

export function drawStudioFooter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options?: {
    handle?: string;
    platforms?: string[];
    tagline?: string;
    accentHex?: string;
    variant?: 'classic' | 'compact';
    style?: Partial<StudioStyleConfig>;
  }
): void {
  if (options?.style?.showFooter === false) return;

  const handleStr = (options?.handle || '@OtakuFlQma').trim() || '@OtakuFlQma';
  const platforms =
    options?.platforms && options.platforms.length > 0
      ? options.platforms
      : ['Facebook', 'Instagram', 'Threads'];

  if (options?.variant === 'compact') {
    const y = height - 40;
    const accent = options.accentHex || options?.style?.accentHex || '#E60066';
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(56, y - 28);
    ctx.lineTo(width - 56, y - 28);
    ctx.stroke();

    ctx.fillStyle = accent;
    drawRoundedRect(ctx, width / 2 - 44, y - 30, 88, 3.5, 2);
    ctx.fill();

    ctx.textBaseline = 'middle';
    ctx.font = `700 17px ${STUDIO_MONO_FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    fillTextCenteredExact(
      ctx,
      isolateLtr(`${handleStr}   ·   ${platforms.join('  ·  ')}`),
      width / 2,
      y + 2,
      width - 112
    );
    ctx.restore();
    return;
  }

  const fontFamily = getDisplayFontForPreset(options?.style?.fontPreset);
  const footerDividerY = height - 108;
  const divGrad = ctx.createLinearGradient(72, footerDividerY, width - 72, footerDividerY);
  divGrad.addColorStop(0, 'rgba(212, 175, 55, 0)');
  divGrad.addColorStop(0.5, 'rgba(212, 175, 55, 0.45)');
  divGrad.addColorStop(1, 'rgba(212, 175, 55, 0)');
  ctx.fillStyle = divGrad;
  ctx.fillRect(72, footerDividerY, width - 144, 1.5);

  ctx.textBaseline = 'middle';
  ctx.font = `700 21px ${STUDIO_MONO_FONT_FAMILY}`;
  ctx.fillStyle = '#F2D27A';
  fillTextCenteredExact(
    ctx,
    isolateLtr(`${handleStr}  ·  ${platforms.join(' • ')}`),
    width / 2,
    height - 74,
    width - 140
  );

  ctx.font = `600 18px ${fontFamily}`;
  ctx.fillStyle = '#9297A2';
  fillTextCenteredExact(
    ctx,
    options?.tagline || 'من القمة نتابع عالم الأنمي · OtakuFlQma',
    width / 2,
    height - 44,
    width - 140
  );
}
