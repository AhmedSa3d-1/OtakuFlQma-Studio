import { useEffect, useState } from 'react';
import type { AnimeItem } from '../types/anime';

export type PosterMoodKey =
  | 'action'
  | 'fantasy'
  | 'romance'
  | 'mystery'
  | 'comedy'
  | 'editorial';

export interface PosterMoodProfile {
  mood: PosterMoodKey;
  variant: 0 | 1 | 2;
  objectPositionClass: string;
}

export interface ExtractedPosterColors {
  accentHex: string;
  glowRgba: string;
  tintRgba: string;
  badgeBgRgba: string;
  badgeBorderRgba: string;
}

const colorCache = new Map<string, ExtractedPosterColors | null>();
const inflightRequests = new Map<string, Promise<ExtractedPosterColors | null>>();

const PROXY_ALLOWED_HOSTS = new Set([
  's4.anilist.co',
  'img.anili.st',
  'anilist.co',
  'media.kitsu.io',
]);

export function getPosterMood(anime: Pick<AnimeItem, 'id' | 'genres' | 'category'>): PosterMoodProfile {
  const genresLower = anime.genres.map((g) => g.toLowerCase());
  let mood: PosterMoodKey = 'editorial';

  if (genresLower.some((g) => g === 'mystery' || g === 'psychological' || g === 'thriller' || g === 'horror')) {
    mood = 'mystery';
  } else if (genresLower.some((g) => g === 'action' || g === 'mecha' || g === 'adventure')) {
    mood = 'action';
  } else if (genresLower.some((g) => g === 'fantasy' || g === 'supernatural' || g === 'mahou shoujo' || g === 'sci-fi')) {
    mood = 'fantasy';
  } else if (genresLower.some((g) => g === 'romance' || g === 'drama' || g === 'music')) {
    mood = 'romance';
  } else if (genresLower.some((g) => g === 'comedy' || g === 'slice of life' || g === 'sports')) {
    mood = 'comedy';
  }

  const variant = (anime.id % 3) as 0 | 1 | 2;
  const objectPositionClass =
    variant === 0
      ? 'object-top'
      : variant === 1
        ? 'object-[50%_18%]'
        : 'object-[50%_12%]';

  return { mood, variant, objectPositionClass };
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return [h * 360, s * 100, l * 100];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (h < 60) {
    r1 = c;
    g1 = x;
  } else if (h < 120) {
    r1 = x;
    g1 = c;
  } else if (h < 180) {
    g1 = c;
    b1 = x;
  } else if (h < 240) {
    g1 = x;
    b1 = c;
  } else if (h < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

function toHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
      .join('')
  );
}

function resolveSamplableUrl(imageUrl: string): string | null {
  if (imageUrl.startsWith('data:') || imageUrl.startsWith('/')) {
    return imageUrl;
  }
  try {
    const parsed = new URL(imageUrl);
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return imageUrl;
    }
    if (parsed.protocol === 'https:' && PROXY_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return `/api/proxy-image?url=${encodeURIComponent(imageUrl)}`;
    }
  } catch {
    return null;
  }
  return null;
}

function sampleImagePalette(imageUrl: string): Promise<ExtractedPosterColors | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (colorCache.has(imageUrl)) {
    return Promise.resolve(colorCache.get(imageUrl) ?? null);
  }
  const existingPromise = inflightRequests.get(imageUrl);
  if (existingPromise) {
    return existingPromise;
  }

  const samplableSrc = resolveSamplableUrl(imageUrl);
  if (!samplableSrc) {
    colorCache.set(imageUrl, null);
    return Promise.resolve(null);
  }

  const task = new Promise<ExtractedPosterColors | null>((resolve) => {
    const img = new Image();

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          colorCache.set(imageUrl, null);
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 16, 16);
        const { data } = ctx.getImageData(0, 0, 16, 16);

        let bestScore = -1;
        let bestH = 38;
        let bestS = 62;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 200) continue;
          const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
          if (l < 16 || l > 84 || s < 18) continue;
          const vibrance = s * (1 - Math.abs(l - 52) / 52);
          if (vibrance > bestScore) {
            bestScore = vibrance;
            bestH = h;
            bestS = Math.min(82, Math.max(48, s));
          }
        }

        if (bestScore < 0) {
          colorCache.set(imageUrl, null);
          resolve(null);
          return;
        }

        const [ar, ag, ab] = hslToRgb(bestH, bestS, 66);
        const [tr, tg, tb] = hslToRgb(bestH, Math.min(35, bestS * 0.45), 6);
        const [br, bg, bb] = hslToRgb(bestH, Math.min(32, bestS * 0.4), 10);

        const extracted: ExtractedPosterColors = {
          accentHex: toHex(ar, ag, ab),
          glowRgba: `rgba(${ar}, ${ag}, ${ab}, 0.28)`,
          tintRgba: `rgba(${tr}, ${tg}, ${tb}, 0.97)`,
          badgeBgRgba: `rgba(${br}, ${bg}, ${bb}, 0.66)`,
          badgeBorderRgba: `rgba(${ar}, ${ag}, ${ab}, 0.48)`,
        };

        colorCache.set(imageUrl, extracted);
        resolve(extracted);
      } catch {
        colorCache.set(imageUrl, null);
        resolve(null);
      } finally {
        inflightRequests.delete(imageUrl);
      }
    };

    img.onerror = () => {
      inflightRequests.delete(imageUrl);
      colorCache.set(imageUrl, null);
      resolve(null);
    };

    img.src = samplableSrc;
  });

  inflightRequests.set(imageUrl, task);
  return task;
}

export function usePosterExtractedColors(
  imageUrl: string | null,
  enabled = true
): ExtractedPosterColors | null {
  const [colors, setColors] = useState<ExtractedPosterColors | null>(() =>
    imageUrl ? colorCache.get(imageUrl) ?? null : null
  );

  useEffect(() => {
    if (!imageUrl || !enabled) {
      if (!imageUrl) setColors(null);
      return;
    }
    if (colorCache.has(imageUrl)) {
      setColors(colorCache.get(imageUrl) ?? null);
      return;
    }
    let cancelled = false;
    sampleImagePalette(imageUrl).then((res) => {
      if (!cancelled && res) {
        setColors(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [imageUrl, enabled]);

  return colors;
}
