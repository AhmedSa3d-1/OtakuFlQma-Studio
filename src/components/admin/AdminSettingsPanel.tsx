import { Globe, ImagePlus, Save, Settings as SettingsIcon, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AdminRole, AdminSettings, SiteConfigSettings } from '../../types/anime';
import { fetchAdminSettingsApi, saveAdminSettingsApi } from '../../utils/api';
import type { SeasonOption } from '../../utils/season';
import { isSafeLogoUploadMime, sanitizeMediaUrl } from '../../utils/urlSanitize';
import { canManageAdmin } from './adminTypes';

interface AdminSettingsPanelProps {
  token: string;
  role: AdminRole;
  seasons: SeasonOption[];
  onSettingsSaved: (settings: AdminSettings, siteConfig?: SiteConfigSettings) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export function AdminSettingsPanel({
  token,
  role,
  seasons,
  onSettingsSaved,
  onToast,
}: AdminSettingsPanelProps) {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [config, setConfig] = useState<SiteConfigSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const canManage = canManageAdmin(role);

  const loadSettings = useCallback(async () => {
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
  }, [token, onToast]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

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

  if (loading && (!settings || !config)) {
    return (
      <div className="h-96 animate-pulse rounded-xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]" />
    );
  }

  if (!settings || !config) return null;

  return (
    <form noValidate onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            الإعدادات العامة والهوية و SEO
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            تهيئة المواسم الافتراضية، الشعار، المظهر الافتراضي، التنبيهات، وإعدادات محركات البحث.
          </p>
        </div>

        {canManage && (
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E60066] px-5 py-2 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? 'جارٍ الحفظ...' : 'حفظ جميع الإعدادات'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Identity & Seasons */}
        <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-[#101318]/10 dark:border-white/10 pb-3">
            <SettingsIcon className="h-4 w-4 text-[#E60066]" />
            <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
              الهوية والمواسم الافتراضية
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
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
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
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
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
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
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
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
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
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] px-3 py-1.5 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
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
                    className="rounded-md border border-rose-500/35 p-1.5 text-rose-600"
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
        <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-4">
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
              className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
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
              className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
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
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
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
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
              >
                <option value="ar">العربية (RTL)</option>
                <option value="en">English (LTR)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={config.showEstimatedDates}
                onChange={(e) => setConfig({ ...config, showEstimatedDates: e.target.checked })}
                className="accent-[#E60066]"
              />
              إظهار تواريخ البث التقديرية في البطاقات العامة
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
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
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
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
    </form>
  );
}
