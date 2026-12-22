import {
  Eye,
  Globe,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Share2,
  CheckCircle2,
  AtSign,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AdminRole, SiteContentData, SocialLinkItem } from '../../types/anime';
import { fetchAdminContent, saveAdminContent } from '../../utils/api';
import { canEditContent } from './adminTypes';

interface AdminContentManagerProps {
  token: string;
  role: AdminRole;
  onContentSaved: () => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type ContentTab = 'branding' | 'social';

const DEFAULT_PLATFORM_SUGGESTIONS = [
  { platform: 'X', label: 'X (تويتر)', url: 'https://x.com/' },
  { platform: 'Instagram', label: 'إنستغرام', url: 'https://instagram.com/' },
  { platform: 'YouTube', label: 'يوتيوب', url: 'https://youtube.com/@' },
  { platform: 'TikTok', label: 'تيك توك', url: 'https://tiktok.com/@' },
  { platform: 'Threads', label: 'ثريدز', url: 'https://threads.net/@' },
];

export function AdminContentManager({
  token,
  role,
  onContentSaved,
  onToast,
}: AdminContentManagerProps) {
  const [content, setContent] = useState<SiteContentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<ContentTab>('branding');
  const [showPreview, setShowPreview] = useState(false);

  const canEdit = canEditContent(role);

  const loadContent = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminContent(token);
      setContent(res.content);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحميل بيانات الاستوديو.');
    } finally {
      setLoading(false);
    }
  }, [token, onToast]);

  useEffect(() => {
    loadContent();
  }, [loadContent]);

  const handleSave = async () => {
    if (!content || !canEdit) return;
    setSaving(true);
    try {
      const res = await saveAdminContent(token, content);
      setContent(res.content);
      onToast('success', 'تم حفظ وتحديث هوية الاستوديو وروابط التواصل بنجاح.');
      onContentSaved();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر حفظ البيانات.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !content) {
    return (
      <div className="h-96 animate-pulse rounded-xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]" />
    );
  }

  if (!content) return null;

  const updateField = <K extends keyof SiteContentData>(key: K, val: SiteContentData[K]) => {
    setContent((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const addPresetSocial = (preset: { platform: string; label: string; url: string }) => {
    const existing = content.socialLinks || [];
    if (existing.some((l) => l.platform.toLowerCase() === preset.platform.toLowerCase())) {
      onToast('error', `منصة ${preset.label} مضافة بالفعل.`);
      return;
    }
    updateField('socialLinks', [...existing, { ...preset }]);
  };

  const tabs: Array<{ id: ContentTab; label: string; icon: typeof Sparkles }> = [
    { id: 'branding', label: 'هوية واستوديو أوتاكو فليما', icon: Sparkles },
    { id: 'social', label: 'قنوات وشبكات النشر الرسمية', icon: Globe },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-base sm:text-lg font-bold text-[#101318] dark:text-[#F5F5F5]">
            هوية الاستوديو وقنوات النشر
          </h3>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            تخصيص اسم الاستوديو والشعار وحقوق النشر وقنوات التواصل المدمجة في تصاميم البوستات والألعاب.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="inline-flex min-h-[42px] sm:min-h-[36px] items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white px-4 py-2 text-xs font-semibold text-[#101318] transition-colors hover:bg-black/5 dark:border-white/15 dark:bg-[#181B22] dark:text-[#F5F5F5] dark:hover:bg-white/5 whitespace-nowrap"
          >
            <Eye className="h-4 w-4 text-[#E60066]" />
            معاينة الهوية
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex min-h-[42px] sm:min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E60066] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
            >
              <Save className="h-4 w-4" />
              {saving ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
            </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="no-scrollbar flex flex-nowrap sm:flex-wrap items-center gap-2 overflow-x-auto">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex min-h-[42px] sm:min-h-[36px] shrink-0 items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#E60066] bg-[#E60066]/10 text-[#C80058] dark:text-[#FF4D94]'
                  : 'border-[#101318]/12 bg-white text-[#4B5563] hover:bg-black/5 dark:border-white/10 dark:bg-[#181B22] dark:text-[#BEBBB5] dark:hover:bg-white/5'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Main Form Body */}
      <div className="rounded-xl border border-[#101318]/10 bg-white p-6 shadow-sm dark:border-white/[0.08] dark:bg-[#181B22] space-y-6">
        {activeTab === 'branding' && (
          <div className="space-y-6">
            <div className="rounded-lg border border-[#E60066]/20 bg-[#E60066]/5 p-4 text-xs text-[#101318] dark:text-[#F5F5F5]">
              <div className="flex items-center gap-2 font-bold text-[#C80058] dark:text-[#FF4D94]">
                <CheckCircle2 className="h-4 w-4" />
                استخدام بيانات الهوية داخل الاستوديو
              </div>
              <p className="mt-1 text-[11px] text-[#4B5563] dark:text-[#BEBBB5] leading-relaxed">
                تظهر هذه النصوص تلقائياً كشعار رسمي وعلامة مائية وتذييل في جميع بوستات الأنمي، بطاقات الألغاز والتحديات،
                ملفات الـ ZIP المصدرة، وقائمة التصدير للنشر على وسائل التواصل.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  اسم الاستوديو / العلامة التجارية (Studio Brand Title)
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={content.footerBrandTitle || ''}
                  onChange={(e) => updateField('footerBrandTitle', e.target.value)}
                  placeholder="OtakuFlQma Studio"
                  className="min-h-[44px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3.5 py-2.5 text-base sm:text-sm text-[#101318] transition-colors focus:border-[#E60066] focus:outline-none dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
                <span className="mt-1 block text-[11px] text-[#4B5563]/70 dark:text-[#BEBBB5]/70">
                  يظهر في رأس البطاقات ومحرر الصور والعلامة المائية.
                </span>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  الشعار اللفظي أو الوصف القصير (Studio Tagline)
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={content.footerTagline || ''}
                  onChange={(e) => updateField('footerTagline', e.target.value)}
                  placeholder="صانع منشورات وألعاب الأنمي الاحترافية"
                  className="min-h-[44px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3.5 py-2.5 text-base sm:text-sm text-[#101318] transition-colors focus:border-[#E60066] focus:outline-none dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
                <span className="mt-1 block text-[11px] text-[#4B5563]/70 dark:text-[#BEBBB5]/70">
                  شعار المنصة المستخدم في التذييل وشاشات التصدير.
                </span>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  نص حقوق الملكية والنشر (Copyright Notice)
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={content.footerCopyright || ''}
                  onChange={(e) => updateField('footerCopyright', e.target.value)}
                  placeholder="جميع الحقوق محفوظة © OtakuFlQma Studio"
                  className="min-h-[44px] sm:min-h-[40px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3.5 py-2.5 text-base sm:text-sm text-[#101318] transition-colors focus:border-[#E60066] focus:outline-none dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5]"
                />
                <span className="mt-1 block text-[11px] text-[#4B5563]/70 dark:text-[#BEBBB5]/70">
                  نص الحقوق الرسمي المرافق لكل تصدير ومطبوع رقمي.
                </span>
              </div>
            </div>

            {/* Live Inline Preview */}
            <div className="rounded-xl border border-[#101318]/10 bg-[#0E1116] p-5 text-white space-y-3">
              <div className="flex items-center justify-between text-xs text-[#BEBBB5]">
                <span className="font-semibold text-[#D4AF65]">معاينة مباشرة لشريط هوية الاستوديو:</span>
                <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80">Watermark Bar</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-white/10 bg-white/5 px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E60066] font-display text-xs font-bold text-white shadow-sm">
                    OF
                  </span>
                  <div>
                    <p className="font-display text-sm font-bold text-white">
                      {content.footerBrandTitle || 'OtakuFlQma Studio'}
                    </p>
                    <p className="text-[11px] text-[#BEBBB5]">
                      {content.footerTagline || 'صانع منشورات وألعاب الأنمي الاحترافية'}
                    </p>
                  </div>
                </div>
                <div className="text-[11px] text-[#BEBBB5] font-mono-nums">
                  {content.footerCopyright || 'جميع الحقوق محفوظة © OtakuFlQma Studio'}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'social' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                  قنوات النشر وحسابات الاستوديو
                </h3>
                <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                  تظهر روابط الحسابات الرسمية على بطاقات التواصل ومقاطع الألعاب لتسهيل توجيه المتابعين.
                </p>
              </div>

              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    updateField('socialLinks', [
                      ...(content.socialLinks || []),
                      { platform: 'X', label: 'X (تويتر)', url: 'https://x.com/OtakuFlQma' },
                    ])
                  }
                  className="inline-flex min-h-[40px] sm:min-h-[34px] items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#101318] transition-colors hover:bg-black/5 dark:border-white/15 dark:bg-[#181B22] dark:text-[#F5F5F5] dark:hover:bg-white/5 whitespace-nowrap"
                >
                  <Plus className="h-4 w-4 text-[#E60066]" />
                  إضافة حساب مخصص
                </button>
              )}
            </div>

            {/* Quick Add Presets */}
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">إضافة سريعة:</span>
                {DEFAULT_PLATFORM_SUGGESTIONS.map((preset) => (
                  <button
                    key={preset.platform}
                    type="button"
                    onClick={() => addPresetSocial(preset)}
                    className="inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded-md border border-[#101318]/10 bg-[#F6F7F9] px-2.5 py-1 text-[11px] font-medium text-[#101318] transition-colors hover:border-[#E60066] hover:bg-[#E60066]/10 dark:border-white/10 dark:bg-[#101318] dark:text-[#F5F5F5] whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3 text-[#E60066]" />
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            {/* Social Links List */}
            <div className="space-y-3">
              {(content.socialLinks || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#101318]/20 p-8 text-center text-xs text-[#4B5563] dark:border-white/20 dark:text-[#BEBBB5]">
                  لم تتم إضافة قنوات تواصل بعد. يمكنك النقر على الإضافة السريعة أعلاه.
                </div>
              ) : (
                (content.socialLinks || []).map((link, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] p-3 dark:border-white/10 dark:bg-[#101318]"
                  >
                    <div className="flex items-center gap-2">
                      <AtSign className="h-4 w-4 shrink-0 text-[#E60066]" />
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={link.platform}
                        onChange={(e) => {
                          const next = [...(content.socialLinks || [])];
                          next[idx] = { ...link, platform: e.target.value };
                          updateField('socialLinks', next);
                        }}
                        placeholder="المنصة (مثل X)"
                        className="min-h-[42px] sm:min-h-[34px] w-full sm:w-28 rounded-lg border border-[#101318]/15 bg-white px-2.5 py-1.5 text-base sm:text-xs font-semibold text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-[#F5F5F5]"
                      />
                    </div>

                    <input
                      type="text"
                      disabled={!canEdit}
                      value={link.label}
                      onChange={(e) => {
                        const next = [...(content.socialLinks || [])];
                        next[idx] = { ...link, label: e.target.value };
                        updateField('socialLinks', next);
                      }}
                      placeholder="اسم المعرف أو الحساب"
                      className="min-h-[42px] sm:min-h-[34px] w-full sm:w-44 rounded-lg border border-[#101318]/15 bg-white px-2.5 py-1.5 text-base sm:text-xs text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-[#F5F5F5]"
                    />

                    <input
                      type="url"
                      dir="ltr"
                      disabled={!canEdit}
                      value={link.url}
                      onChange={(e) => {
                        const next = [...(content.socialLinks || [])];
                        next[idx] = { ...link, url: e.target.value };
                        updateField('socialLinks', next);
                      }}
                      placeholder="https://..."
                      className="min-h-[42px] sm:min-h-[34px] flex-1 rounded-lg border border-[#101318]/15 bg-white px-2.5 py-1.5 text-base sm:text-xs text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-[#F5F5F5]"
                    />

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          updateField(
                            'socialLinks',
                            (content.socialLinks || []).filter((_, i) => i !== idx)
                          )
                        }
                        aria-label="حذف الحساب"
                        className="inline-flex min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center self-end sm:self-auto rounded-lg p-2 text-rose-600 transition-colors hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {showPreview && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setShowPreview(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl border border-[#101318]/15 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#181B22] space-y-5"
          >
            <div className="flex items-center justify-between border-b border-[#101318]/10 pb-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Share2 className="h-5 w-5 text-[#E60066]" />
                <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
                  معاينة هوية الاستوديو في التصاميم
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="rounded-lg p-1 text-[#4B5563] hover:bg-black/5 dark:text-[#BEBBB5] dark:hover:bg-white/5"
              >
                ✕
              </button>
            </div>

            <div className="rounded-xl border border-[#101318]/10 bg-[#0E1116] p-6 text-white space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E60066] font-display text-sm font-bold text-white shadow-md">
                    OF
                  </span>
                  <div>
                    <h4 className="font-display text-base font-bold text-white">
                      {content.footerBrandTitle || 'OtakuFlQma Studio'}
                    </h4>
                    <p className="text-xs text-[#BEBBB5]">
                      {content.footerTagline || 'صانع منشورات وألعاب الأنمي الاحترافية'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-2">
                <p className="text-[11px] font-semibold text-[#D4AF65] mb-2">قنوات النشر الرسمية:</p>
                <div className="flex flex-wrap gap-2">
                  {(content.socialLinks || []).length > 0 ? (
                    content.socialLinks.map((s, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-white"
                      >
                        <span className="font-bold text-[#E60066]">{s.platform}:</span>
                        <span>{s.label}</span>
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-[#BEBBB5]">لا توجد حسابات مضافة.</span>
                  )}
                </div>
              </div>

              <div className="border-t border-white/10 pt-3 text-center text-xs text-[#BEBBB5] font-mono-nums">
                {content.footerCopyright || 'جميع الحقوق محفوظة © OtakuFlQma Studio'}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="rounded-lg bg-[#E60066] px-5 py-2 text-xs font-bold text-white hover:bg-[#FF1A75]"
              >
                إغلاق المعاينة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
