import { Crown, Moon, RefreshCw, Sun } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { testConnection } from './firebase';
import type { AdminSettings, SiteConfigSettings, SiteContentData } from './types/anime';
import { fetchBootstrap } from './utils/api';
import { OFFICIAL_LOGO_URL } from './utils/canvasHelpers';
import { formatSeasonOption, parseSeasonKey, type SeasonOption } from './utils/season';
import {
  applySiteColorThemeToDocument,
  SITE_COLOR_THEME_EVENT,
  type SiteColorThemeId,
} from './utils/siteThemes';
import {
  loadColorThemePreference,
  loadThemePreference,
  saveColorThemePreference,
  saveThemePreference,
  type ThemeMode,
} from './utils/storage';
import { sanitizeMediaUrl } from './utils/urlSanitize';

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  chunkKey: string
) {
  return lazy(async () => {
    try {
      const mod = await factory();
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(`lazy_retry_${chunkKey}`);
        } catch {
          // Ignore storage errors
        }
      }
      return mod;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isChunkError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('Loading chunk') ||
        msg.includes('ChunkLoadError');

      if (isChunkError && typeof window !== 'undefined') {
        const storageKey = `lazy_retry_${chunkKey}`;
        let alreadyRetried = false;
        try {
          alreadyRetried = window.sessionStorage.getItem(storageKey) === '1';
          if (!alreadyRetried) {
            window.sessionStorage.setItem(storageKey, '1');
            window.location.reload();
            return await new Promise<{ default: T }>(() => {});
          }
        } catch {
          // Fall through to rethrow
        }
      }
      throw err;
    }
  });
}

const LazyAdminDashboardView = lazyWithRetry(
  () => Promise.resolve({ default: AdminDashboardView }),
  'admin-studio'
);

const DEFAULT_SEASONS = [formatSeasonOption('WINTER', 2027)];
const DEFAULT_SETTINGS: AdminSettings = {
  activeSeason: 'WINTER_2027',
  nextSeason: 'WINTER_2027',
  customLogoUrl: null,
  updatedAt: new Date().toISOString(),
};

export default function App() {
  const [seasons, setSeasons] = useState<SeasonOption[]>(DEFAULT_SEASONS);
  const [settings, setSettings] = useState<AdminSettings>(DEFAULT_SETTINGS);
  const [siteContent, setSiteContent] = useState<SiteContentData | undefined>(undefined);
  const [siteConfig, setSiteConfig] = useState<SiteConfigSettings | undefined>(undefined);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [bootstrapReady, setBootstrapReady] = useState(false);

  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemePreference());
  const [colorTheme, setColorTheme] = useState<SiteColorThemeId>(() => loadColorThemePreference());

  useEffect(() => {
    applySiteColorThemeToDocument(colorTheme, theme);
    saveThemePreference(theme);
    saveColorThemePreference(colorTheme);
  }, [theme, colorTheme]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ colorTheme?: SiteColorThemeId; mode?: ThemeMode }>).detail;
      if (detail?.colorTheme) setColorTheme(detail.colorTheme);
      if (detail?.mode) setTheme(detail.mode);
    };
    window.addEventListener(SITE_COLOR_THEME_EVENT, handler);
    return () => window.removeEventListener(SITE_COLOR_THEME_EVENT, handler);
  }, []);

  useEffect(() => {
    document.title = siteConfig?.seoTitle
      ? `${siteConfig.seoTitle} | Studio`
      : 'OtakuFlQma Studio – استوديو تصميم بوستات وألغاز الأنمي';
    const desc = document.querySelector('meta[name="description"]');
    if (desc) {
      desc.setAttribute(
        'content',
        siteConfig?.seoDescription ||
          'استوديو أوتاكو في القمة الإداري — تصميم بوستات الأنمي، جداول البث، وألغاز التفاعل بمقاسات 4:5 و9:16 و1:1.'
      );
    }
  }, [siteConfig]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleChangeColorTheme = useCallback(
    (nextColorTheme: SiteColorThemeId, opts?: { switchToDark?: boolean }) => {
      setColorTheme(nextColorTheme);
      saveColorThemePreference(nextColorTheme);
      if (opts?.switchToDark !== false) {
        setTheme('dark');
        saveThemePreference('dark');
      }
    },
    []
  );

  const currentSeasonOption = useMemo(() => {
    const found = seasons.find((s) => s.key === settings.activeSeason);
    if (found) return found;
    if (bootstrapReady && seasons.length === 0) {
      return {
        key: '',
        season: 'WINTER' as const,
        year: 2027,
        labelAr: 'لا توجد مواسم مفعّلة',
        labelEn: 'No Active Seasons',
        fullLabel: 'No Active Seasons – لا توجد مواسم مفعّلة',
      };
    }
    const parsed = parseSeasonKey(settings.activeSeason || 'WINTER_2027');
    return formatSeasonOption(parsed.season, parsed.year);
  }, [seasons, settings.activeSeason, bootstrapReady]);

  const reloadBootstrap = useCallback(() => {
    setBootstrapError(null);
    return fetchBootstrap()
      .then((res) => {
        setBootstrapError(null);
        setSettings(res.settings);
        setSeasons(res.availableSeasons);
        if (res.siteContent) setSiteContent(res.siteContent);
        if (res.siteConfig) setSiteConfig(res.siteConfig);
      })
      .catch((err: Error) => {
        setBootstrapError(
          err?.message || 'تعذر الاتصال بقاعدة البيانات السحابية (Firestore) لتحميل إعدادات الاستوديو.'
        );
      })
      .finally(() => {
        setBootstrapReady(true);
      });
  }, []);

  useEffect(() => {
    reloadBootstrap();
  }, [reloadBootstrap, reloadTick]);

  const handleRetryFirestore = useCallback(() => {
    void testConnection(true);
    setReloadTick((t) => t + 1);
  }, []);

  const handleSettingsUpdated = useCallback(
    (updated: AdminSettings, updatedCfg?: SiteConfigSettings) => {
      setSettings(updated);
      if (updatedCfg) setSiteConfig(updatedCfg);
    },
    []
  );

  const handleOverridesChanged = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  const logoSrc = sanitizeMediaUrl(settings.customLogoUrl) || OFFICIAL_LOGO_URL;
  const isDark = theme === 'dark';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#F5F6F8] text-[#101318] dark:bg-[#101318] dark:text-[#FFFFFF] transition-colors duration-200">
        {/* Clean 3-Zone Admin Studio Top Bar (scrolls away cleanly on <lg so workspace header + bottom nav stay under 15% cap; sticky on desktop) */}
        <header className="relative lg:sticky lg:top-0 z-40 border-b border-[#9A721E]/25 bg-white/85 backdrop-blur-[16px] dark:border-[#D4AF37]/25 dark:bg-[#101318]/90 shadow-[0_6px_24px_-14px_rgba(16,19,24,0.14)] dark:shadow-[0_12px_36px_-16px_rgba(0,0,0,0.75)] transition-colors duration-200">
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-2 sm:gap-3 px-3 py-1.5 sm:px-6 sm:py-2.5">
            {/* Zone 1: Brand Identity */}
            <div className="flex items-center gap-2 sm:gap-2.5 whitespace-nowrap shrink-0 min-w-0">
              <img
                src={logoSrc}
                alt="شعار أوتاكو في القمة - OtakuFlQma"
                className="h-8 sm:h-10 w-auto max-w-[116px] sm:max-w-[136px] object-contain"
              />
              <span
                aria-hidden="true"
                className="inline-flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-lg border border-[#9A721E]/35 bg-[#D4AF37]/12 text-[#9A721E] dark:border-[#D4AF37]/40 dark:bg-[#D4AF37]/15 dark:text-[#F2D27A] shrink-0"
              >
                <Crown className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-[#D4AF37]/25" />
              </span>
              <div className="hidden sm:flex flex-col leading-tight">
                <span className="font-display text-sm font-extrabold text-[#101318] dark:text-[#FFFFFF]">
                  OtakuFlQma Studio
                </span>
                <span className="text-[11px] font-medium text-[#646B7A] dark:text-[#A5A7AE]">
                  استوديو الإدارة وصناعة البوستات
                </span>
              </div>
            </div>

            {/* Zone 2: Active Season Indicator */}
            <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-semibold text-[#434956] dark:text-[#D4D2CD] whitespace-nowrap min-w-0">
              <span className="hidden md:inline text-[#646B7A] dark:text-[#9297A2]">الموسم النشط:</span>
              <span className="font-display font-bold text-[#9A721E] dark:text-[#F2D27A] truncate">
                {currentSeasonOption.labelAr}
              </span>
            </div>

            {/* Zone 3: Theme Toggle */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="theme-toggle-btn"
                onClick={handleToggleTheme}
                aria-label={isDark ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
                title={isDark ? 'الوضع الفاتح (Light)' : 'الوضع الداكن (Dark)'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#101318]/12 bg-white/80 text-[#101318] transition-colors duration-150 hover:border-[#9A721E]/70 hover:text-[#9A721E] dark:border-white/[0.1] dark:bg-[#1E222B]/80 dark:text-[#FFFFFF] dark:hover:border-[#D4AF37]/70 dark:hover:text-[#F2D27A] focus-visible:outline-2 focus-visible:outline-[#D4AF37] shrink-0"
              >
                {isDark ? (
                  <Sun className="h-[17px] w-[17px]" aria-hidden="true" />
                ) : (
                  <Moon className="h-[17px] w-[17px]" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
          <div aria-hidden="true" className="gold-hairline opacity-80" />
        </header>

        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:right-3 focus:z-[999] focus:rounded-lg focus:bg-[#E60066] focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:text-white focus:shadow-xl focus:outline-none"
        >
          الانتقال إلى مساحة العمل
        </a>

        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          {bootstrapError && (
            <div
              role="alert"
              className="border-b border-[#E60066]/35 bg-[#E60066]/10 px-4 py-3 text-xs sm:text-sm font-semibold text-[#101318] dark:text-[#F5F5F5]"
            >
              <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3">
                <span>{bootstrapError}</span>
                <button
                  type="button"
                  onClick={handleRetryFirestore}
                  className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#E60066] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#FF1A75]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>إعادة المحاولة</span>
                </button>
              </div>
            </div>
          )}

          <Suspense
            fallback={
              <div className="flex h-64 items-center justify-center text-sm font-semibold text-[#4B5563] dark:text-[#A5A7AE]">
                جارٍ تجهيز الاستوديو...
              </div>
            }
          >
            <LazyAdminDashboardView
              seasons={seasons}
              settings={settings}
              adminToken={adminToken}
              onTokenChange={setAdminToken}
              onSettingsUpdated={handleSettingsUpdated}
              onOverridesChanged={handleOverridesChanged}
              colorTheme={colorTheme}
              themeMode={theme}
              onSelectColorTheme={handleChangeColorTheme}
              onToggleThemeMode={handleToggleTheme}
            />
          </Suspense>
        </main>

        <footer className="bg-[#F5F6F8] dark:bg-[#101318] pb-20 lg:pb-0 transition-colors duration-200">
          <div aria-hidden="true" className="gold-hairline" />
          <div className="mx-auto flex max-w-[1600px] flex-col gap-2 sm:gap-3 px-4 py-4 sm:py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 text-xs text-[#434956] dark:text-[#D4D2CD]">
            <div className="flex items-center gap-2.5">
              <Crown className="h-3.5 w-3.5 text-[#9A721E] dark:text-[#D4AF37]" aria-hidden="true" />
              <span className="font-display font-bold text-[#101318] dark:text-[#FFFFFF]">
                {siteContent?.footerBrandTitle || 'OtakuFlQma Studio – أوتاكو في القمة'}
              </span>
            </div>
            <span className="text-[#646B7A] dark:text-[#9297A2]">
              استوديو خاص لصناعة بوستات وألغاز الأنمي · Facebook · Instagram · Threads
            </span>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
