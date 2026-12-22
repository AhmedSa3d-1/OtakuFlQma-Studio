import {
  Check,
  FileEdit,
  Globe,
  ImagePlus,
  Moon,
  Palette,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  Sun,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AdminRole, AdminSettings, SiteConfigSettings } from '../../types/anime';
import { fetchAdminSettingsApi, isLocalStudioToken, saveAdminSettingsApi } from '../../utils/api';
import type { SeasonOption } from '../../utils/season';
import {
  DEFAULT_SITE_COLOR_THEME,
  SITE_COLOR_THEMES,
  type SiteColorThemeDefinition,
  type SiteColorThemeId,
} from '../../utils/siteThemes';
import type { ThemeMode } from '../../utils/storage';
import { isSafeLogoUploadMime, sanitizeMediaUrl } from '../../utils/urlSanitize';
import { AdminContentManager } from './AdminContentManager';
import { AdminSubTabBar } from './StudioSharedUI';
import { canManageAdmin } from './adminTypes';

export type SettingsSubTab = 'appearance' | 'identity' | 'system';

interface AdminSettingsPanelProps {
  token: string;
  role: AdminRole;
  seasons: SeasonOption[];
  isLocalStudioOnly?: boolean;
  colorTheme: SiteColorThemeId;
  themeMode: ThemeMode;
  activeSubTab?: SettingsSubTab;
  onSubTabChange?: (tab: SettingsSubTab) => void;
  onSelectColorTheme: (themeId: SiteColorThemeId, opts?: { switchToDark?: boolean }) => void;
  onToggleThemeMode: () => void;
  onSettingsSaved: (settings: AdminSettings, siteConfig?: SiteConfigSettings) => void;
  onContentSaved?: () => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const SWATCH_LABELS: Array<{
  key: keyof SiteColorThemeDefinition['colors'];
  labelAr: string;
}> = [
  { key: 'background', labelAr: 'الخلفية' },
  { key: 'surface', labelAr: 'السطح' },
  { key: 'primary', labelAr: 'الأساسي' },
  { key: 'secondary', labelAr: 'الثانوي' },
  { key: 'text', labelAr: 'النص' },
];

export function AdminSettingsPanel({
  token,
  role,
  seasons,
  isLocalStudioOnly,
  colorTheme,
  themeMode,
  activeSubTab,
  onSubTabChange,
  onSelectColorTheme,
  onToggleThemeMode,
  onSettingsSaved,
  onContentSaved,
  onToast,
}: AdminSettingsPanelProps) {
  const [internalTab, setInternalTab] = useState<SettingsSubTab>('appearance');
  const currentTab: SettingsSubTab = activeSubTab ?? internalTab;
  const setCurrentTab = (tab: SettingsSubTab) => {
    if (onSubTabChange) {
      onSubTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [config, setConfig] = useState<SiteConfigSettings | null>(null);
  const [loading, setLoading] = useState(!isLocalStudioOnly);
  const [saving, setSaving] = useState(false);

  const localOnly = Boolean(isLocalStudioOnly) || isLocalStudioToken(token);
  const canManage = !localOnly && canManageAdmin(role);

  const loadSettings = useCallback(async () => {
    if (localOnly) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchAdminSettingsApi(token);
      setSettings(res.settings);
      setConfig(res.siteConfig);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحميل الإعدادات.');
    } finally {
      setLoading(false);
    }
  }, [token, onToast, localOnly]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleChoosePalette = (palette: SiteColorThemeDefinition) => {
    onSelectColorTheme(palette.id, { switchToDark: true });
    onToast('success', `تم تفعيل ثيم ${palette.nameEn} (${palette.nameAr}) وحفظه تلقائياً.`);
  };

  const handleResetDefaultPalette = () => {
    const def = SITE_COLOR_THEMES.find((t) => t.id === DEFAULT_SITE_COLOR_THEME) ?? SITE_COLOR_THEMES[0];
    onSelectColorTheme(def.id, { switchToDark: true });
    onToast('success', `تمت استعادة الثيم الافتراضي ${def.nameEn} (${def.nameAr}).`);
  };

  const handleLogoUpload = (file: File | undefined) => {
    if (!file) return;
    if (!isSafeLogoUploadMime(file.type)) {
      onToast('error', 'يُسمح فقط بصور PNG أو JPEG أو WebP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      onToast('error', 'حجم الشعار كبير جدًا. الحد الأقصى 2 ميجابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const safeUrl = sanitizeMediaUrl(reader.result, 750_000);
        if (!safeUrl) {
          onToast('error', 'ملف الصورة غير صالح أو يتجاوز الحد المسموح.');
          return;
        }
        setSettings((prev) => (prev ? { ...prev, customLogoUrl: safeUrl } : prev));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || !config || !canManage) return;
    const days = Number(config.notifyUpcomingDays);
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      onToast('error', 'عدد أيام التنبيه قبل العرض يجب أن يكون بين 1 و 90.');
      return;
    }
    setSaving(true);
    try {
      const res = await saveAdminSettingsApi(token, {
        activeSeason: settings.activeSeason,
        nextSeason: settings.nextSeason,
        customLogoUrl: settings.customLogoUrl,
        siteConfig: { ...config, notifyUpcomingDays: days },
      });
      setSettings(res.settings);
      if (res.siteConfig) setConfig(res.siteConfig);
      onToast('success', 'تم حفظ إعدادات الموقع والنظام بنجاح.');
      onSettingsSaved(res.settings, res.siteConfig);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  };

  const activePalette =
    SITE_COLOR_THEMES.find((t) => t.id === colorTheme) ?? SITE_COLOR_THEMES[0];

  const renderThemeCustomizerSection = () => (
    <section
      aria-labelledby="site-themes-heading"
      data-testid="site-theme-selector-section"
      className="rounded-2xl border border-[#101318]/12 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#101318]/10 dark:border-white/10 pb-3.5">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E60066]/12 text-[#E60066]">
            <Palette className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h3
              id="site-themes-heading"
              className="font-display text-base font-extrabold text-[#101318] dark:text-[#F5F5F5]"
            >
              ثيمات وألوان الموقع
            </h3>
            <p className="mt-0.5 text-xs text-[#4B5563] dark:text-[#BEBBB5]">
              الثيم النشط حالياً: <strong className="text-[#101318] dark:text-[#F5F5F5]">{activePalette.nameEn}</strong> · {activePalette.nameAr} — يتبدّل فورياً ويُحفظ تلقائياً بعد إغلاق الموقع.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleThemeMode}
            data-testid="settings-light-dark-toggle"
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3.5 py-2 text-xs font-bold text-[#101318] transition-colors hover:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5] whitespace-nowrap"
          >
            {themeMode === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden="true" />
                <span>تجربة الوضع الفاتح</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-[#E60066]" aria-hidden="true" />
                <span>العودة للوضع الداكن</span>
              </>
            )}
          </button>

          {colorTheme !== DEFAULT_SITE_COLOR_THEME && (
            <button
              type="button"
              onClick={handleResetDefaultPalette}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/10 px-3.5 py-2 text-xs font-bold text-[#9A721E] transition-colors hover:bg-[#D4AF37]/20 dark:text-[#F2D27A] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>استعادة الافتراضي</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 Theme Visual Preview Cards */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">
        {SITE_COLOR_THEMES.map((palette) => {
          const isSelected = colorTheme === palette.id;
          return (
            <button
              key={palette.id}
              type="button"
              data-theme-preview={palette.id}
              data-testid={`theme-card-${palette.id}`}
              aria-pressed={isSelected}
              onClick={() => handleChoosePalette(palette)}
              className="group relative flex flex-col justify-between gap-3 rounded-2xl p-3.5 text-right transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{
                backgroundColor: palette.colors.surface,
                color: palette.colors.text,
                border: isSelected
                  ? `2px solid ${palette.colors.primary}`
                  : `1px solid ${palette.darkTokens.borderStrong}`,
                boxShadow: isSelected
                  ? `0 12px 28px -14px ${palette.colors.primary}`
                  : '0 8px 20px -16px rgba(0, 0, 0, 0.55)',
              }}
            >
              {/* Visual Live Mini UI Mockup rendered in the palette's exact 5 colors */}
              <div
                className="w-full overflow-hidden rounded-xl p-2.5 space-y-2"
                style={{
                  backgroundColor: palette.colors.background,
                  border: `1px solid ${palette.darkTokens.border}`,
                }}
              >
                {/* Mini Top Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: palette.colors.primary }}
                    />
                    <span
                      className="h-1.5 w-14 rounded-full opacity-90"
                      style={{ backgroundColor: palette.colors.text }}
                    />
                  </div>
                  <span
                    className="h-2 w-8 rounded-full"
                    style={{ backgroundColor: palette.colors.secondary }}
                  />
                </div>

                {/* Mini Surface Card + CTA Preview */}
                <div
                  className="rounded-lg p-2 space-y-1.5"
                  style={{ backgroundColor: palette.colors.surface }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[11px] font-extrabold leading-none"
                      style={{ color: palette.colors.text }}
                    >
                      معاينة العنوان
                    </span>
                    <span
                      className="text-[10px] font-bold leading-none"
                      style={{ color: palette.darkTokens.secondaryReadable }}
                    >
                      شارة ثانوية
                    </span>
                  </div>
                  <div
                    className="h-1.5 w-4/5 rounded-full opacity-55"
                    style={{ backgroundColor: palette.colors.text }}
                  />
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span
                      className="inline-flex h-5 items-center rounded-md px-2 text-[9px] font-extrabold"
                      style={{
                        backgroundColor: palette.colors.primary,
                        color: palette.darkTokens.onPrimary,
                      }}
                    >
                      زر أساسي
                    </span>
                    <span
                      className="inline-flex h-5 items-center rounded-md px-2 text-[9px] font-bold"
                      style={{
                        backgroundColor: palette.colors.secondary,
                        color: palette.darkTokens.onSecondary,
                      }}
                    >
                      ثانوي
                    </span>
                  </div>
                </div>
              </div>

              {/* Theme Identity + Status */}
              <div className="w-full space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      dir="ltr"
                      className="block font-display text-sm font-extrabold truncate"
                      style={{ color: palette.colors.text }}
                    >
                      {palette.nameEn}
                    </span>
                    <span
                      className="block text-[11px] font-semibold opacity-80"
                      style={{ color: palette.darkTokens.textSecondary }}
                    >
                      {palette.nameAr}
                      {palette.isDefault ? ' · الافتراضي' : ''}
                    </span>
                  </div>

                  <span
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-extrabold"
                    style={
                      isSelected
                        ? {
                            backgroundColor: palette.colors.primary,
                            color: palette.darkTokens.onPrimary,
                          }
                        : {
                            backgroundColor: palette.colors.background,
                            color: palette.darkTokens.textSecondary,
                            border: `1px solid ${palette.darkTokens.border}`,
                          }
                    }
                  >
                    {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span>{isSelected ? 'نشط' : 'تفعيل'}</span>
                  </span>
                </div>

                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: palette.darkTokens.textSecondary }}
                >
                  {palette.descriptionAr}
                </p>
              </div>

              {/* 5 Color Swatches & Exact Hex Codes */}
              <div
                className="grid w-full grid-cols-5 gap-1 pt-2"
                style={{ borderTop: `1px solid ${palette.darkTokens.border}` }}
              >
                {SWATCH_LABELS.map((sw) => {
                  const hex = palette.colors[sw.key];
                  return (
                    <div key={sw.key} className="flex flex-col items-center gap-1 text-center min-w-0">
                      <span
                        aria-hidden="true"
                        className="h-5 w-full rounded-md"
                        style={{
                          backgroundColor: hex,
                          border: `1px solid ${palette.darkTokens.borderStrong}`,
                        }}
                        title={`${sw.labelAr}: ${hex}`}
                      />
                      <span
                        className="text-[9px] font-bold truncate max-w-full"
                        style={{ color: palette.darkTokens.textSecondary }}
                      >
                        {sw.labelAr}
                      </span>
                      <span
                        dir="ltr"
                        className="font-mono-nums text-[8.5px] opacity-80 truncate max-w-full"
                        style={{ color: palette.colors.text }}
                      >
                        {hex}
                      </span>
                    </div>
                  );
                })}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            المظهر والهوية والإعدادات
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            تخصيص ثيمات الألوان للموقع، هوية الاستوديو وقنوات النشر، وإعدادات المواسم و SEO.
          </p>
        </div>
      </div>

      {!localOnly && (
        <AdminSubTabBar
          ariaLabel="أقسام الإعدادات والهوية"
          activeTab={currentTab}
          onChange={setCurrentTab}
          tabs={[
            { id: 'appearance', label: 'المظهر والثيمات', Icon: Palette },
            { id: 'identity', label: 'هوية الاستوديو والقنوات', Icon: FileEdit },
            { id: 'system', label: 'النظام والمواسم و SEO', Icon: SettingsIcon },
          ]}
        />
      )}

      {/* Tab 1: Appearance & Site Themes (Always available, even in Local Studio mode) */}
      {(localOnly || currentTab === 'appearance') && (
        <div className="space-y-4">
          {renderThemeCustomizerSection()}
          {localOnly && (
            <div className="rounded-2xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 p-4 text-xs leading-relaxed text-[#101318] dark:text-[#F5F5F5]">
              <strong>ملاحظة وضع الاستوديو المحلي:</strong> اختيارات الثيم والمظهر تُحفظ تلقائياً في هذا المتصفح وتستمر عند إغلاق الموقع وإعادة فتحه. لتعديل هوية الاستوديو أو إعدادات SEO أو الشعار السحابي، سجّل الدخول عبر Google.
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Studio Identity & Social Channels */}
      {!localOnly && currentTab === 'identity' && (
        <AdminContentManager
          token={token}
          role={role}
          onContentSaved={onContentSaved ?? (() => {})}
          onToast={onToast}
        />
      )}

      {/* Tab 3: System, Seasons & SEO */}
      {!localOnly && currentTab === 'system' && (
        <form noValidate onSubmit={handleSave} className="space-y-5">
          {canManage && settings && config && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#E60066] px-5 py-2 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="h-4 w-4" />
                {saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات النظام و SEO'}
              </button>
            </div>
          )}

          {loading && (!settings || !config) ? (
            <div className="h-72 animate-pulse rounded-xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]" />
          ) : !settings || !config ? null : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Identity & Seasons */}
              <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2 border-b border-[#101318]/10 dark:border-white/10 pb-3">
                  <SettingsIcon className="h-4 w-4 text-[#E60066]" />
                  <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                    المواسم الافتراضية والشعار
                  </h3>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                      اسم الموقع
                    </label>
                    <input
                      type="text"
                      disabled={!canManage}
                      value={config.siteName}
                      onChange={(e) => setConfig({ ...config, siteName: e.target.value })}
                      className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                      المظهر الافتراضي
                    </label>
                    <select
                      disabled={!canManage}
                      value={config.defaultTheme}
                      onChange={(e) =>
                        setConfig({ ...config, defaultTheme: e.target.value as 'dark' | 'light' })
                      }
                      className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                    >
                      <option value="dark">الوضع الداكن (Dark)</option>
                      <option value="light">الوضع الفاتح (Light)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                    وصف الموقع العام
                  </label>
                  <textarea
                    rows={2}
                    disabled={!canManage}
                    value={config.siteDescription}
                    onChange={(e) => setConfig({ ...config, siteDescription: e.target.value })}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                      الموسم النشط الافتراضي
                    </label>
                    <select
                      disabled={!canManage}
                      value={settings.activeSeason}
                      onChange={(e) => setSettings({ ...settings, activeSeason: e.target.value })}
                      className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                    >
                      {seasons.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.labelAr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                      الموسم القادم
                    </label>
                    <select
                      disabled={!canManage}
                      value={settings.nextSeason}
                      onChange={(e) => setSettings({ ...settings, nextSeason: e.target.value })}
                      className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                    >
                      {seasons.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.labelAr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Logo Upload */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#101318]/10 bg-[#F6F7F9] dark:border-white/10 dark:bg-[#101318] p-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={
                        settings.customLogoUrl ||
                        './assets/aistudio/file_000000009c288246bfcd7daae0e8cb8e_372f86d9.png'
                      }
                      alt="شعار الموقع"
                      className="h-10 w-auto object-contain rounded"
                    />
                    <div>
                      <p className="text-xs font-bold text-[#101318] dark:text-[#F5F5F5]">شعار الموقع</p>
                      <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                        PNG أو WebP حتى 2MB
                      </p>
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-2">
                      <label className="inline-flex min-h-[40px] sm:min-h-0 cursor-pointer items-center gap-1 rounded-md border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] px-3 py-1.5 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                        <ImagePlus className="h-3.5 w-3.5" />
                        تغيير الشعار
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => handleLogoUpload(e.target.files?.[0])}
                        />
                      </label>
                      {settings.customLogoUrl && (
                        <button
                          type="button"
                          onClick={() => setSettings({ ...settings, customLogoUrl: null })}
                          className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center rounded-md border border-rose-500/35 px-2.5 py-1.5 text-rose-600"
                          title="استعادة الشعار الافتراضي"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* SEO, Notifications & Privacy */}
              <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2 border-b border-[#101318]/10 dark:border-white/10 pb-3">
                  <Globe className="h-4 w-4 text-[#9A721E] dark:text-[#D4AF65]" />
                  <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                    تحسين محركات البحث (SEO) والخصوصية والتنبيهات
                  </h3>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                    عنوان SEO (Page Title)
                  </label>
                  <input
                    type="text"
                    disabled={!canManage}
                    value={config.seoTitle}
                    onChange={(e) => setConfig({ ...config, seoTitle: e.target.value })}
                    className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                    وصف SEO (Meta Description)
                  </label>
                  <textarea
                    rows={2}
                    disabled={!canManage}
                    value={config.seoDescription}
                    onChange={(e) => setConfig({ ...config, seoDescription: e.target.value })}
                    className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                    إشعار الخصوصية للمجتمع المجهول
                  </label>
                  <input
                    type="text"
                    disabled={!canManage}
                    value={config.privacyAnonymousNotice}
                    onChange={(e) => setConfig({ ...config, privacyAnonymousNotice: e.target.value })}
                    className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                      التنبيه قبل العرض بـ (أيام)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      disabled={!canManage}
                      value={config.notifyUpcomingDays}
                      onChange={(e) =>
                        setConfig({ ...config, notifyUpcomingDays: Number(e.target.value) || 7 })
                      }
                      className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                      اللغة الافتراضية
                    </label>
                    <select
                      disabled={!canManage}
                      value={config.defaultLanguage}
                      onChange={(e) =>
                        setConfig({ ...config, defaultLanguage: e.target.value as 'ar' | 'en' })
                      }
                      className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                    >
                      <option value="ar">العربية (RTL)</option>
                      <option value="en">English (LTR)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <label className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={config.showEstimatedDates}
                      onChange={(e) => setConfig({ ...config, showEstimatedDates: e.target.checked })}
                      className="accent-[#E60066]"
                    />
                    إظهار تواريخ البث التقديرية في البطاقات العامة
                  </label>
                  <label className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={config.communityVotingDefaultOpen}
                      onChange={(e) =>
                        setConfig({ ...config, communityVotingDefaultOpen: e.target.checked })
                      }
                      className="accent-[#E60066]"
                    />
                    فتح التصويت تلقائيًا عند إنشاء موسم جديد
                  </label>
                  <label className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={config.notifyIncompleteArabic}
                      onChange={(e) => setConfig({ ...config, notifyIncompleteArabic: e.target.checked })}
                      className="accent-[#E60066]"
                    />
                    تنبيه الإدارة عند نقص العنوان أو النبذة العربية
                  </label>
                </div>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
