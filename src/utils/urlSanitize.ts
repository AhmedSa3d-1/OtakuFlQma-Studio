const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i;

const SAFE_LOGO_UPLOAD_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function isSafeLogoUploadMime(mimeType: string): boolean {
  return SAFE_LOGO_UPLOAD_MIMES.has(mimeType.trim().toLowerCase());
}

export function isSafeRasterDataImage(value: string, maxLen = 750_000): boolean {
  return value.length <= maxLen && SAFE_RASTER_DATA_IMAGE_RE.test(value);
}

export function isSafeRelativeUrl(value: string): boolean {
  return (
    ((value.startsWith('/') && !value.startsWith('//')) || value.startsWith('./')) &&
    !value.includes('..') &&
    !/[\r\n\0]/.test(value)
  );
}

/**
 * Sanitizes image/media URLs: permits http/https, safe relative paths,
 * and strictly raster base64 data URIs (png, jpeg, webp). Blocks svg, html, javascript, etc.
 */
export function sanitizeMediaUrl(raw: unknown, maxLen = 750_000): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase().startsWith('data:')) {
    return isSafeRasterDataImage(trimmed, maxLen) ? trimmed : null;
  }

  if (isSafeRelativeUrl(trimmed)) {
    return trimmed.slice(0, maxLen);
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, maxLen);
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Sanitizes external links: permits strictly http: and https: URLs.
 */
export function sanitizeExternalLinkUrl(raw: unknown, maxLen = 1000): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, maxLen);
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Sanitizes navigation/announcement links: permits http/https or safe relative paths.
 */
export function sanitizeLinkOrRelativeUrl(raw: unknown, maxLen = 500): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (isSafeRelativeUrl(trimmed)) {
    return trimmed.slice(0, maxLen);
  }

  return sanitizeExternalLinkUrl(trimmed, maxLen);
}
