import type { ThemeMode } from './storage';

export type SiteColorThemeId =
  | 'crimson_royal'
  | 'neon_cyber'
  | 'blood_moon'
  | 'silver_crown';

export const DEFAULT_SITE_COLOR_THEME: SiteColorThemeId = 'crimson_royal';
export const SITE_COLOR_THEME_EVENT = 'otakuflqma:color-theme-change';

export interface SiteColorThemeColors {
  background: string;
  surface: string;
  primary: string;
  secondary: string;
  text: string;
}

export interface SiteColorThemeDefinition {
  id: SiteColorThemeId;
  nameEn: string;
  nameAr: string;
  descriptionAr: string;
  isDefault?: boolean;
  colors: SiteColorThemeColors;
  darkTokens: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    primary: string;
    primaryHover: string;
    primaryReadable: string;
    onPrimary: string;
    secondary: string;
    secondaryReadable: string;
    onSecondary: string;
    text: string;
    textSecondary: string;
    textMuted: string;
    border: string;
    borderStrong: string;
  };
  lightTokens: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    primary: string;
    primaryHover: string;
    primaryReadable: string;
    onPrimary: string;
    secondary: string;
    secondaryReadable: string;
    onSecondary: string;
    text: string;
    textSecondary: string;
    textMuted: string;
    border: string;
    borderStrong: string;
  };
}

export const SITE_COLOR_THEMES: ReadonlyArray<SiteColorThemeDefinition> = [
  {
    id: 'crimson_royal',
    nameEn: 'Crimson Royal',
    nameAr: 'قرمزي ملكي',
    descriptionAr: 'تباين ملكي دافئ يجمع القرمزي الجريء مع الذهبي الفاخر.',
    isDefault: true,
    colors: {
      background: '#101116',
      surface: '#1C1E27',
      primary: '#E60046',
      secondary: '#D4AF66',
      text: '#F4F1EC',
    },
    darkTokens: {
      bg: '#101116',
      surface: '#1C1E27',
      surfaceAlt: '#242733',
      primary: '#E60046',
      primaryHover: '#FF1F63',
      primaryReadable: '#FF5C8D',
      onPrimary: '#FFFFFF',
      secondary: '#D4AF66',
      secondaryReadable: '#E2C382',
      onSecondary: '#101116',
      text: '#F4F1EC',
      textSecondary: '#C8C3BA',
      textMuted: '#928E87',
      border: 'rgba(244, 241, 236, 0.1)',
      borderStrong: 'rgba(244, 241, 236, 0.16)',
    },
    lightTokens: {
      bg: '#F6F4F0',
      surface: '#FFFFFF',
      surfaceAlt: '#ECE9E2',
      primary: '#E60046',
      primaryHover: '#C8003D',
      primaryReadable: '#C4003B',
      onPrimary: '#FFFFFF',
      secondary: '#9A721E',
      secondaryReadable: '#8A6510',
      onSecondary: '#FFFFFF',
      text: '#101116',
      textSecondary: '#43413D',
      textMuted: '#68645E',
      border: 'rgba(16, 17, 22, 0.1)',
      borderStrong: 'rgba(16, 17, 22, 0.16)',
    },
  },
  {
    id: 'neon_cyber',
    nameEn: 'Neon Cyber',
    nameAr: 'نيون سايبر',
    descriptionAr: 'طابع مستقبلي نابض يدمج النيون الوردي مع البنفسجي السيبراني.',
    colors: {
      background: '#0B0D14',
      surface: '#171B2B',
      primary: '#FF176B',
      secondary: '#8B5CF6',
      text: '#E8EAF2',
    },
    darkTokens: {
      bg: '#0B0D14',
      surface: '#171B2B',
      surfaceAlt: '#1F253B',
      primary: '#FF176B',
      primaryHover: '#FF3D84',
      primaryReadable: '#FF6B9F',
      onPrimary: '#FFFFFF',
      secondary: '#8B5CF6',
      secondaryReadable: '#A78BFA',
      onSecondary: '#FFFFFF',
      text: '#E8EAF2',
      textSecondary: '#BDC3D8',
      textMuted: '#8890AB',
      border: 'rgba(232, 234, 242, 0.1)',
      borderStrong: 'rgba(232, 234, 242, 0.16)',
    },
    lightTokens: {
      bg: '#F4F5FA',
      surface: '#FFFFFF',
      surfaceAlt: '#E8EBF5',
      primary: '#E00D5C',
      primaryHover: '#FF176B',
      primaryReadable: '#C40A50',
      onPrimary: '#FFFFFF',
      secondary: '#6D28D9',
      secondaryReadable: '#5B21B6',
      onSecondary: '#FFFFFF',
      text: '#0B0D14',
      textSecondary: '#3E445A',
      textMuted: '#636A84',
      border: 'rgba(11, 13, 20, 0.1)',
      borderStrong: 'rgba(11, 13, 20, 0.16)',
    },
  },
  {
    id: 'blood_moon',
    nameEn: 'Blood Moon',
    nameAr: 'قمر الدم',
    descriptionAr: 'عمق سينمائي داكن بدرجات الياقوت القاني والورد الدامي.',
    colors: {
      background: '#0D0D0F',
      surface: '#252124',
      primary: '#D62828',
      secondary: '#9F1239',
      text: '#E5DAD8',
    },
    darkTokens: {
      bg: '#0D0D0F',
      surface: '#252124',
      surfaceAlt: '#302A2E',
      primary: '#D62828',
      primaryHover: '#EA3C3C',
      primaryReadable: '#F87171',
      onPrimary: '#FFFFFF',
      secondary: '#9F1239',
      secondaryReadable: '#FB7185',
      onSecondary: '#FFFFFF',
      text: '#E5DAD8',
      textSecondary: '#C5B6B4',
      textMuted: '#948583',
      border: 'rgba(229, 218, 216, 0.1)',
      borderStrong: 'rgba(229, 218, 216, 0.16)',
    },
    lightTokens: {
      bg: '#F7F3F3',
      surface: '#FFFFFF',
      surfaceAlt: '#ECE5E5',
      primary: '#D62828',
      primaryHover: '#B81F1F',
      primaryReadable: '#B51D1D',
      onPrimary: '#FFFFFF',
      secondary: '#9F1239',
      secondaryReadable: '#881337',
      onSecondary: '#FFFFFF',
      text: '#0D0D0F',
      textSecondary: '#473D40',
      textMuted: '#6E6165',
      border: 'rgba(13, 13, 15, 0.1)',
      borderStrong: 'rgba(13, 13, 15, 0.16)',
    },
  },
  {
    id: 'silver_crown',
    nameEn: 'Silver Crown',
    nameAr: 'التاج الفضي',
    descriptionAr: 'تباين حاد وأنيق يمزج المعدن الفضي الهادئ مع الوهج القرمزي.',
    colors: {
      background: '#111318',
      surface: '#252A32',
      primary: '#E60066',
      secondary: '#B8B9C0',
      text: '#F5F5F5',
    },
    darkTokens: {
      bg: '#111318',
      surface: '#252A32',
      surfaceAlt: '#2E343E',
      primary: '#E60066',
      primaryHover: '#FF1A75',
      primaryReadable: '#FF66A6',
      onPrimary: '#FFFFFF',
      secondary: '#B8B9C0',
      secondaryReadable: '#D4D5DC',
      onSecondary: '#111318',
      text: '#F5F5F5',
      textSecondary: '#C8CAD0',
      textMuted: '#9296A1',
      border: 'rgba(245, 245, 245, 0.1)',
      borderStrong: 'rgba(245, 245, 245, 0.16)',
    },
    lightTokens: {
      bg: '#F5F6F8',
      surface: '#FFFFFF',
      surfaceAlt: '#E9ECEF',
      primary: '#E60066',
      primaryHover: '#C80058',
      primaryReadable: '#C40056',
      onPrimary: '#FFFFFF',
      secondary: '#525866',
      secondaryReadable: '#434956',
      onSecondary: '#FFFFFF',
      text: '#111318',
      textSecondary: '#434956',
      textMuted: '#646B7A',
      border: 'rgba(17, 19, 24, 0.1)',
      borderStrong: 'rgba(17, 19, 24, 0.16)',
    },
  },
];

export function isValidSiteColorThemeId(value: unknown): value is SiteColorThemeId {
  return (
    value === 'crimson_royal' ||
    value === 'neon_cyber' ||
    value === 'blood_moon' ||
    value === 'silver_crown'
  );
}

export function getSiteColorThemeDefinition(
  id: SiteColorThemeId | string | null | undefined
): SiteColorThemeDefinition {
  return (
    SITE_COLOR_THEMES.find((t) => t.id === id) ?? SITE_COLOR_THEMES[0]
  );
}

export function applySiteColorThemeToDocument(
  themeId: SiteColorThemeId,
  mode: ThemeMode
): void {
  if (typeof document === 'undefined') return;
  const def = getSiteColorThemeDefinition(themeId);
  const tokens = mode === 'dark' ? def.darkTokens : def.lightTokens;
  const root = document.documentElement;

  root.dataset.colorTheme = def.id;
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;

  root.style.setProperty('--theme-bg', tokens.bg);
  root.style.setProperty('--theme-surface', tokens.surface);
  root.style.setProperty('--theme-surface-alt', tokens.surfaceAlt);
  root.style.setProperty('--theme-primary', tokens.primary);
  root.style.setProperty('--theme-primary-hover', tokens.primaryHover);
  root.style.setProperty('--theme-primary-readable', tokens.primaryReadable);
  root.style.setProperty('--theme-on-primary', tokens.onPrimary);
  root.style.setProperty('--theme-secondary', tokens.secondary);
  root.style.setProperty('--theme-secondary-readable', tokens.secondaryReadable);
  root.style.setProperty('--theme-on-secondary', tokens.onSecondary);
  root.style.setProperty('--theme-text', tokens.text);
  root.style.setProperty('--theme-text-secondary', tokens.textSecondary);
  root.style.setProperty('--theme-text-muted', tokens.textMuted);
  root.style.setProperty('--theme-border', tokens.border);
  root.style.setProperty('--theme-border-strong', tokens.borderStrong);

  // Sync legacy CSS vars too so older rules stay unified
  root.style.setProperty('--bg-canvas', tokens.bg);
  root.style.setProperty('--bg-section', tokens.surface);
  root.style.setProperty('--bg-card', tokens.surfaceAlt);
  root.style.setProperty('--bg-surface', tokens.surfaceAlt);
  root.style.setProperty('--accent-primary', tokens.primary);
  root.style.setProperty('--accent-hover', tokens.primaryHover);
  root.style.setProperty('--accent-gold', tokens.secondary);
  root.style.setProperty('--accent-gold-light', tokens.secondaryReadable);
  root.style.setProperty('--text-primary', tokens.text);
  root.style.setProperty('--text-secondary', tokens.textSecondary);
  root.style.setProperty('--text-muted', tokens.textMuted);
  root.style.setProperty('--border-subtle', tokens.border);
  root.style.setProperty('--hairline-gold', `color-mix(in oklab, ${tokens.secondary} 38%, transparent)`);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  metaTheme?.setAttribute('content', tokens.bg);
}
