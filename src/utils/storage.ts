const PARTICIPANT_KEY = 'otakuflqma_participant_id_v1';
const WISHLIST_PREFIX = 'otakuflqma_wishlist_v1_';
export const THEME_STORAGE_KEY = 'otakuflqma_theme_v1';
export const COLOR_THEME_STORAGE_KEY = 'otakuflqma_color_theme_v1';

export type ThemeMode = 'dark' | 'light';
export type ColorThemeId = 'crimson_royal' | 'neon_cyber' | 'blood_moon' | 'silver_crown';

export function loadThemePreference(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    return 'dark';
  } catch {
    return 'dark';
  }
}

export function saveThemePreference(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadColorThemePreference(): ColorThemeId {
  try {
    const saved = localStorage.getItem(COLOR_THEME_STORAGE_KEY);
    if (
      saved === 'crimson_royal' ||
      saved === 'neon_cyber' ||
      saved === 'blood_moon' ||
      saved === 'silver_crown'
    ) {
      return saved;
    }
    return 'crimson_royal';
  } catch {
    return 'crimson_royal';
  }
}

export function saveColorThemePreference(colorTheme: ColorThemeId): void {
  try {
    localStorage.setItem(COLOR_THEME_STORAGE_KEY, colorTheme);
  } catch {
    // Ignore storage quota errors
  }
}

export function getOrCreateParticipantId(): string {
  try {
    const existing = localStorage.getItem(PARTICIPANT_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `anon_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    localStorage.setItem(PARTICIPANT_KEY, generated);
    return generated;
  } catch {
    return `anon_${Date.now().toString(36)}`;
  }
}

export function loadSeasonWishlist(seasonKey: string): number[] {
  try {
    const raw = localStorage.getItem(`${WISHLIST_PREFIX}${seasonKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))
    );
  } catch {
    return [];
  }
}

export function saveSeasonWishlist(seasonKey: string, ids: number[]): void {
  try {
    localStorage.setItem(`${WISHLIST_PREFIX}${seasonKey}`, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}
